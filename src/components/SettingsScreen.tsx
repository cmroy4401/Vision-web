import { useState } from 'react';
import { getAllMemories, clearMemories } from '../lib/memoryStore';
import { maskSecret, formatUrlDisplay, type VisionPrefsState } from '../lib/preferences';
import {
  getVoiceProfileState,
  MIN_VOICE_SAMPLES,
  recordAndEnrollVoiceSample,
  resetVoiceProfile,
  setVoiceLockEnabled,
} from '../lib/voiceProfile';
import {
  HairlineDivider,
  MonochromeSwitch,
  SettingsTopBar,
  type VisionPalette,
} from './SettingsComponents';

interface SettingsScreenProps {
  prefs: VisionPrefsState;
  chatCount: number;
  palette: VisionPalette;
  onUpdatePrefs: (patch: Partial<VisionPrefsState>) => void;
  onClearChat: () => void;
  onBack: () => void;
  onOpenGithubToken: () => void;
  onOpenMcpServer: () => void;
  onOpenRulesUrl: () => void;
  onOpenVoicePicker: () => void;
  onOpenPhoneControlExplainer: () => void;
  onOpenWorkspace: () => void;
}

function ActionRow({
  label,
  value,
  palette,
  onClick,
}: {
  label: string;
  value: string;
  palette: VisionPalette;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center justify-between py-[22px] bg-transparent border-0 cursor-pointer text-left"
    >
      <span className="vision-body-light lowercase" style={{ color: palette.primary }}>
        {label}
      </span>
      <span className="vision-mono lowercase truncate max-w-[55%]" style={{ color: palette.secondary }}>
        {value}
      </span>
    </button>
  );
}

export function SettingsScreen({
  prefs,
  chatCount,
  palette,
  onUpdatePrefs,
  onClearChat,
  onBack,
  onOpenGithubToken,
  onOpenMcpServer,
  onOpenRulesUrl,
  onOpenVoicePicker,
  onOpenPhoneControlExplainer,
  onOpenWorkspace,
}: SettingsScreenProps) {
  const initialVoiceProfile = getVoiceProfileState();
  const [voiceSamples, setVoiceSamples] = useState(initialVoiceProfile.sampleCount);
  const [voiceLockOn, setVoiceLockOn] = useState(initialVoiceProfile.enabled);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('');
  const [memoryCount, setMemoryCount] = useState(() => getAllMemories().length);

  const handleRecordVoice = async () => {
    if (recordingVoice) return;
    setRecordingVoice(true);
    setVoiceStatus('');
    const res = await recordAndEnrollVoiceSample();
    setVoiceSamples(res.sampleCount);
    setVoiceLockOn(getVoiceProfileState().enabled);
    setVoiceStatus(res.ok ? `saved (${res.sampleCount})` : 'retry');
    setRecordingVoice(false);
  };

  return (
    <div
      className="h-full w-full overflow-y-auto vision-scrollbar px-6 py-3"
      style={{ backgroundColor: palette.bg, color: palette.primary }}
    >
      <div className="max-w-xl w-full mx-auto pb-8">
        <SettingsTopBar title="settings" backLabel="done" palette={palette} onBack={onBack} />

        <div className="h-6" />

        <HairlineDivider palette={palette} />

        <ActionRow
          label="github token"
          value={maskSecret(prefs.githubToken)}
          palette={palette}
          onClick={onOpenGithubToken}
        />
        <HairlineDivider palette={palette} />

        <ActionRow
          label="mcp server"
          value={formatUrlDisplay(prefs.mcpServerUrl)}
          palette={palette}
          onClick={onOpenMcpServer}
        />
        <HairlineDivider palette={palette} />

        <ActionRow
          label="rules url"
          value={formatUrlDisplay(prefs.cloudRulesUrl)}
          palette={palette}
          onClick={onOpenRulesUrl}
        />
        <HairlineDivider palette={palette} />

        <ActionRow
          label="voice"
          value={prefs.voice.toLowerCase()}
          palette={palette}
          onClick={onOpenVoicePicker}
        />
        <HairlineDivider palette={palette} />

        <div
          className="w-full flex items-center justify-between py-[22px] cursor-pointer"
          onClick={() => onUpdatePrefs({ wakeWordEnabled: !prefs.wakeWordEnabled })}
        >
          <span className="vision-body-light lowercase" style={{ color: palette.primary }}>
            wake word
          </span>
          <MonochromeSwitch
            checked={prefs.wakeWordEnabled}
            palette={palette}
            onChange={(next) => onUpdatePrefs({ wakeWordEnabled: next })}
          />
        </div>
        <HairlineDivider palette={palette} />

        <ActionRow
          label="theme"
          value={prefs.isDarkTheme ? 'black' : 'white'}
          palette={palette}
          onClick={() => onUpdatePrefs({ isDarkTheme: !prefs.isDarkTheme })}
        />
        <HairlineDivider palette={palette} />

        <ActionRow
          label="phone control"
          value="guarded"
          palette={palette}
          onClick={onOpenPhoneControlExplainer}
        />
        <HairlineDivider palette={palette} />

        <div
          className="w-full flex items-center justify-between py-[22px] cursor-pointer"
          onClick={() => {
            const next = !voiceLockOn;
            setVoiceLockOn(next);
            setVoiceLockEnabled(next);
          }}
        >
          <span className="vision-body-light lowercase" style={{ color: palette.primary }}>
            {voiceSamples < MIN_VOICE_SAMPLES
              ? `my voice lock (record ${MIN_VOICE_SAMPLES - voiceSamples} more)`
              : 'my voice lock'}
          </span>
          <MonochromeSwitch
            checked={voiceLockOn}
            palette={palette}
            onChange={(next) => {
              setVoiceLockOn(next);
              setVoiceLockEnabled(next);
            }}
          />
        </div>
        <HairlineDivider palette={palette} />

        <div
          className="w-full flex items-center justify-between py-[22px] cursor-pointer"
          onClick={() => onUpdatePrefs({ deepThinkingEnabled: !prefs.deepThinkingEnabled })}
        >
          <span className="vision-body-light lowercase" style={{ color: palette.primary }}>
            deep thinking · high
          </span>
          <MonochromeSwitch
            checked={prefs.deepThinkingEnabled}
            palette={palette}
            onChange={(next) => onUpdatePrefs({ deepThinkingEnabled: next })}
          />
        </div>
        <HairlineDivider palette={palette} />

        <ActionRow
          label={recordingVoice ? 'recording... speak hey vision' : 'record my voice'}
          value={
            recordingVoice
              ? '2s'
              : voiceStatus
                ? voiceStatus
                : `${voiceSamples}/${MIN_VOICE_SAMPLES}`
          }
          palette={palette}
          onClick={handleRecordVoice}
        />

        {voiceSamples > 0 && (
          <>
            <HairlineDivider palette={palette} />
            <ActionRow
              label="reset voice profile"
              value="clear"
              palette={palette}
              onClick={() => {
                resetVoiceProfile();
                setVoiceSamples(0);
                setVoiceLockOn(false);
                setVoiceStatus('cleared');
              }}
            />
          </>
        )}
        <HairlineDivider palette={palette} />

        <ActionRow
          label="workspace"
          value="memory · projects · routines"
          palette={palette}
          onClick={onOpenWorkspace}
        />
        <HairlineDivider palette={palette} />

        <ActionRow
          label="vision memory"
          value={memoryCount === 0 ? 'empty' : `${memoryCount} saved (clear)`}
          palette={palette}
          onClick={() => {
            if (memoryCount > 0) {
              clearMemories();
              setMemoryCount(0);
            }
          }}
        />
        <HairlineDivider palette={palette} />

        <ActionRow
          label="clear chat"
          value={chatCount === 0 ? 'empty' : `${chatCount} msgs (clear)`}
          palette={palette}
          onClick={() => {
            if (chatCount > 0) onClearChat();
          }}
        />
        <HairlineDivider palette={palette} />

        <div
          className="w-full flex items-center justify-between py-[22px] cursor-pointer"
          onClick={() => onUpdatePrefs({ floatingOrbEnabled: !prefs.floatingOrbEnabled })}
        >
          <span className="vision-body-light lowercase" style={{ color: palette.primary }}>
            floating orb
          </span>
          <MonochromeSwitch
            checked={prefs.floatingOrbEnabled}
            palette={palette}
            onChange={(next) => onUpdatePrefs({ floatingOrbEnabled: next })}
          />
        </div>
        <HairlineDivider palette={palette} />
      </div>
    </div>
  );
}
