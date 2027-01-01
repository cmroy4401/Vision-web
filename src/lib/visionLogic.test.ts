import test from 'node:test';
import assert from 'node:assert/strict';
import { containsLuhnCardNumber, isBlockedAppOrUrl, isSensitiveTextInput } from './blockedApps';
import { renderInlinedHtml, resolveRelativeAssetPath } from './codeWorkspace';
import { resampleTo16k } from './liveVoiceClient';
import { computeNextAlarmTimestamp } from './offlineCommands';
import { findRoutine, validateRoutineSteps } from './routineStore';
import {
  compareVoiceFingerprints,
  isVoiceMatch,
  normalizeVector,
  type VoiceFingerprint,
} from './voiceProfile';

test('resampleTo16k preserves identity at 16kHz and downsamples 48kHz accurately', () => {
  const input = new Float32Array([0, 0.5, 1, -0.5]);
  assert.equal(resampleTo16k(input, 16000), input);

  const tone48k = new Float32Array(480);
  for (let i = 0; i < tone48k.length; i++) tone48k[i] = Math.sin((2 * Math.PI * i) / 48);
  const resampled = resampleTo16k(tone48k, 48000);
  assert.equal(resampled.length, 160);
  assert.ok(Math.abs(resampled[0]) < 1e-6);
});

test('voiceProfile cosine fingerprint verification matches similar voice and rejects dissimilar voice', () => {
  const baseBands = normalizeVector([1, 2, 4, 8, 6, 4, 2, 1, 0.8, 0.5, 0.4, 0.3, 0.2, 0.1, 0.05, 0.02]);
  const enrolled: VoiceFingerprint[] = [
    { bands: baseBands, zcr: 0.08, rms: 0.12 },
    { bands: baseBands, zcr: 0.085, rms: 0.11 },
    { bands: baseBands, zcr: 0.075, rms: 0.13 },
  ];
  const sameSpeaker: VoiceFingerprint = { bands: baseBands, zcr: 0.082, rms: 0.1 };
  const otherSpeaker: VoiceFingerprint = {
    bands: normalizeVector([0.1, 0.1, 0.2, 0.3, 0.5, 1, 3, 6, 8, 9, 7, 5, 4, 3, 2, 1]),
    zcr: 0.26,
    rms: 0.12,
  };

  assert.equal(isVoiceMatch(sameSpeaker, enrolled), true);
  assert.ok(compareVoiceFingerprints(sameSpeaker, enrolled) > 0.95);
  assert.equal(isVoiceMatch(otherSpeaker, enrolled), false);
});

test('resolveRelativeAssetPath and renderInlinedHtml handle nested paths, $ tokens, and closing script tags', () => {
  assert.equal(resolveRelativeAssetPath('pages/index.html', '../assets/app.js'), 'assets/app.js');
  assert.equal(resolveRelativeAssetPath('index.html', './styles/main.css?v=2'), 'styles/main.css');
  assert.equal(resolveRelativeAssetPath('index.html', 'https://cdn.example.com/a.js'), null);
  assert.equal(resolveRelativeAssetPath('index.html', '../../escape.js'), null);

  const html = renderInlinedHtml(
    '<html><head><link rel="stylesheet" href="./style.css"></head><body><script src="app.js"></script></body></html>',
    'index.html',
    {
      'style.css': 'body::after { content: "$& $1"; } /* </style> */',
      'app.js': 'const s = "</script>"; const price = "$100";',
    }
  );
  assert.ok(html.includes('content: "$& $1";'));
  assert.ok(html.includes('<\\/style>'));
  assert.ok(html.includes('const price = "$100";'));
  assert.ok(html.includes('<\\/script>'));
});

test('computeNextAlarmTimestamp rolls over to next day when target time has passed', () => {
  const fixedNow = new Date(2027, 0, 1, 10, 30, 0, 0).getTime();
  const sameDay = computeNextAlarmTimestamp(11, 0, fixedNow);
  assert.equal(sameDay.displayTime, '11:00');
  assert.ok(sameDay.fireAtMs > fixedNow);
  assert.equal(new Date(sameDay.fireAtMs).getDate(), 1);

  const nextDay = computeNextAlarmTimestamp(9, 15, fixedNow);
  assert.equal(nextDay.displayTime, '09:15');
  assert.equal(new Date(nextDay.fireAtMs).getDate(), 2);
});

test('blockedApps safety helpers catch banking URLs and Luhn card numbers', () => {
  assert.equal(isBlockedAppOrUrl('https://paypal.com/checkout'), true);
  assert.equal(isBlockedAppOrUrl('https://developer.mozilla.org'), false);
  assert.equal(containsLuhnCardNumber('4532 0151 1283 0366'), true);
  assert.equal(isSensitiveTextInput(false, 'OTP code', '123456'), true);
});

test('routineStore validates step rules and finds built-in routines', () => {
  assert.equal(validateRoutineSteps('[]').error !== null, true);
  assert.equal(validateRoutineSteps('[{"tool":"run_routine","args":{}}]').error !== null, true);
  const valid = validateRoutineSteps('[{"tool":"battery_status","args":{}}]');
  assert.equal(valid.error, null);
  assert.equal(valid.steps.length, 1);
  assert.equal(findRoutine('morning briefing')?.builtIn, true);
});
