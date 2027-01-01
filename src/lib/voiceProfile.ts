export const MIN_VOICE_SAMPLES = 3;
export const VOICE_MATCH_THRESHOLD = 0.82;
const STORAGE_KEY = 'vision_voice_profile_v2';
const FINGERPRINT_BANDS = 16;

export interface VoiceFingerprint {
  bands: number[]; // Normalized 16-band speech spectrum (80Hz - 4000Hz)
  zcr: number; // Average zero-crossing rate
  rms: number; // Average RMS energy
}

interface VoiceProfileData {
  enabled: boolean;
  samples: VoiceFingerprint[];
}

export function normalizeVector(vec: number[]): number[] {
  let sq = 0;
  for (let i = 0; i < vec.length; i++) sq += vec[i] * vec[i];
  const norm = Math.sqrt(sq);
  if (norm <= 1e-8) return vec.map(() => 0);
  return vec.map((v) => Number((v / norm).toFixed(5)));
}

export function computeCosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA <= 1e-8 || normB <= 1e-8) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function averageFingerprints(samples: VoiceFingerprint[]): VoiceFingerprint | null {
  if (samples.length === 0) return null;
  const bands = new Array<number>(FINGERPRINT_BANDS).fill(0);
  let zcrSum = 0;
  let rmsSum = 0;
  for (const s of samples) {
    for (let i = 0; i < FINGERPRINT_BANDS; i++) {
      bands[i] += s.bands[i] ?? 0;
    }
    zcrSum += s.zcr;
    rmsSum += s.rms;
  }
  return {
    bands: normalizeVector(bands.map((v) => v / samples.length)),
    zcr: Number((zcrSum / samples.length).toFixed(4)),
    rms: Number((rmsSum / samples.length).toFixed(4)),
  };
}

export function compareVoiceFingerprints(candidate: VoiceFingerprint, enrolled: VoiceFingerprint[]): number {
  const centroid = averageFingerprints(enrolled);
  if (!centroid) return 0;
  const spectralSim = computeCosineSimilarity(candidate.bands, centroid.bands);
  const zcrDiff = Math.min(1, Math.abs(candidate.zcr - centroid.zcr) * 4);
  const zcrScore = 1 - zcrDiff;
  return Number((spectralSim * 0.8 + zcrScore * 0.2).toFixed(4));
}

export function isVoiceMatch(
  candidate: VoiceFingerprint,
  enrolled: VoiceFingerprint[],
  threshold = VOICE_MATCH_THRESHOLD
): boolean {
  if (enrolled.length < MIN_VOICE_SAMPLES) return true;
  return compareVoiceFingerprints(candidate, enrolled) >= threshold;
}

function loadProfile(): VoiceProfileData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { enabled: false, samples: [] };
    const parsed = JSON.parse(raw) as Partial<VoiceProfileData>;
    const validSamples = Array.isArray(parsed.samples)
      ? parsed.samples.filter(
          (s): s is VoiceFingerprint =>
            Boolean(s) &&
            Array.isArray(s.bands) &&
            s.bands.length === FINGERPRINT_BANDS &&
            typeof s.zcr === 'number' &&
            typeof s.rms === 'number'
        )
      : [];
    return {
      enabled: Boolean(parsed.enabled),
      samples: validSamples,
    };
  } catch {
    return { enabled: false, samples: [] };
  }
}

function saveProfile(data: VoiceProfileData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export function getVoiceProfileState(): { enabled: boolean; sampleCount: number } {
  const data = loadProfile();
  return { enabled: data.enabled, sampleCount: data.samples.length };
}

export function setVoiceLockEnabled(enabled: boolean): void {
  const data = loadProfile();
  saveProfile({ ...data, enabled });
}

export function resetVoiceProfile(): void {
  saveProfile({ enabled: false, samples: [] });
}

async function captureFingerprint(durationMs: number): Promise<VoiceFingerprint | null> {
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new AudioCtx();
    await ctx.resume().catch(() => {});
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.5;
    source.connect(analyser);

    const timeBuf = new Float32Array(analyser.fftSize);
    const freqBuf = new Float32Array(analyser.frequencyBinCount);
    const bandSums = new Array<number>(FINGERPRINT_BANDS).fill(0);
    const nyquist = ctx.sampleRate / 2;
    const minFreq = 80;
    const maxFreq = Math.min(4000, nyquist);

    let peakEnergy = 0;
    let rmsSum = 0;
    let zcrSum = 0;
    let activeFrames = 0;

    await new Promise<void>((resolve) => {
      const start = Date.now();
      const interval = window.setInterval(() => {
        analyser.getFloatTimeDomainData(timeBuf);
        analyser.getFloatFrequencyData(freqBuf);

        let sq = 0;
        let crossings = 0;
        for (let i = 0; i < timeBuf.length; i++) {
          sq += timeBuf[i] * timeBuf[i];
          if (i > 0 && ((timeBuf[i - 1] >= 0 && timeBuf[i] < 0) || (timeBuf[i - 1] < 0 && timeBuf[i] >= 0))) {
            crossings++;
          }
        }
        const rms = Math.sqrt(sq / timeBuf.length);
        if (rms > peakEnergy) peakEnergy = rms;

        if (rms >= 0.012) {
          rmsSum += rms;
          zcrSum += crossings / timeBuf.length;
          activeFrames++;

          for (let b = 0; b < FINGERPRINT_BANDS; b++) {
            const fLow = minFreq * Math.pow(maxFreq / minFreq, b / FINGERPRINT_BANDS);
            const fHigh = minFreq * Math.pow(maxFreq / minFreq, (b + 1) / FINGERPRINT_BANDS);
            const iLow = Math.max(0, Math.floor((fLow / nyquist) * freqBuf.length));
            const iHigh = Math.min(freqBuf.length - 1, Math.ceil((fHigh / nyquist) * freqBuf.length));
            let sum = 0;
            let cnt = 0;
            for (let k = iLow; k <= iHigh; k++) {
              // Convert dBFS (-100..0) to positive energy weight
              sum += Math.max(0, freqBuf[k] + 100);
              cnt++;
            }
            bandSums[b] += cnt > 0 ? sum / cnt : 0;
          }
        }

        if (Date.now() - start >= durationMs) {
          window.clearInterval(interval);
          resolve();
        }
      }, 60);
    });

    if (peakEnergy < 0.015 || activeFrames < 2) {
      return null;
    }

    return {
      bands: normalizeVector(bandSums.map((v) => v / activeFrames)),
      zcr: Number((zcrSum / activeFrames).toFixed(4)),
      rms: Number((rmsSum / activeFrames).toFixed(4)),
    };
  } catch {
    return null;
  } finally {
    stream?.getTracks().forEach((t) => t.stop());
    ctx?.close().catch(() => {});
  }
}

export async function recordAndEnrollVoiceSample(): Promise<{ ok: boolean; sampleCount: number }> {
  const fp = await captureFingerprint(2000);
  if (!fp) {
    return { ok: false, sampleCount: loadProfile().samples.length };
  }
  const data = loadProfile();
  const nextSamples = [...data.samples, fp].slice(-6);
  const enabled = nextSamples.length >= MIN_VOICE_SAMPLES ? true : data.enabled;
  saveProfile({ enabled, samples: nextSamples });
  return { ok: true, sampleCount: nextSamples.length };
}

export async function verifySpeakerIfLocked(): Promise<{ allowed: boolean; score?: number }> {
  const data = loadProfile();
  if (!data.enabled || data.samples.length < MIN_VOICE_SAMPLES) {
    return { allowed: true };
  }
  const candidate = await captureFingerprint(900);
  if (!candidate) {
    return { allowed: false, score: 0 };
  }
  const score = compareVoiceFingerprints(candidate, data.samples);
  return { allowed: score >= VOICE_MATCH_THRESHOLD, score };
}
