import { useEffect, useRef, useState } from 'react';
import { ALL_VOICES } from '../lib/constants';
import { parseJsonResponse } from '../lib/toolDispatcher';
import { HairlineDivider, SettingsTopBar, type VisionPalette } from './SettingsComponents';

interface VoicePickerScreenProps {
  selectedVoice: string;
  palette: VisionPalette;
  onSelectVoice: (voice: string) => void;
  onBack: () => void;
}

export function VoicePickerScreen({
  selectedVoice,
  palette,
  onSelectVoice,
  onBack,
}: VoicePickerScreenProps) {
  const [playingVoice, setPlayingVoice] = useState<string | null>(null);
  const [loadingVoice, setLoadingVoice] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stopPlayback = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    setPlayingVoice(null);
    setLoadingVoice(null);
  };

  useEffect(() => {
    return () => stopPlayback();
  }, []);

  const handlePreview = async (voice: string) => {
    setPreviewError(null);
    if (playingVoice === voice || loadingVoice === voice) {
      stopPlayback();
      return;
    }
    stopPlayback();
    setLoadingVoice(voice);

    try {
      const resp = await fetch('/api/voice-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ voice }),
      });
      const data = (await parseJsonResponse(resp)) as {
        ok?: boolean;
        mimeType?: string;
        data?: string;
        hint?: string;
      };
      if (!resp.ok || !data.ok || !data.data) {
        setPreviewError(data.hint || 'voice preview failed');
        setLoadingVoice(null);
        return;
      }

      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.data}`);
      audioRef.current = audio;
      setLoadingVoice(null);
      setPlayingVoice(voice);
      audio.onended = () => setPlayingVoice(null);
      audio.onerror = () => {
        setPlayingVoice(null);
        setPreviewError('could not play audio');
      };
      await audio.play();
    } catch {
      setLoadingVoice(null);
      setPlayingVoice(null);
      setPreviewError('preview request failed');
    }
  };

  return (
    <div
      className="h-full w-full flex flex-col px-6 py-3"
      style={{ backgroundColor: palette.bg, color: palette.primary }}
    >
      <div className="max-w-xl w-full mx-auto flex flex-col h-full">
        <SettingsTopBar title="voice" backLabel="back" palette={palette} onBack={onBack} />

        {previewError ? (
          <p className="vision-mono lowercase pb-2 m-0" style={{ color: palette.secondary }}>
            {previewError}
          </p>
        ) : (
          <div className="h-3 shrink-0" />
        )}

        <HairlineDivider palette={palette} />

        <div className="flex-1 overflow-y-auto vision-scrollbar">
          {ALL_VOICES.map((voice) => {
            const isSelected = voice.toLowerCase() === selectedVoice.toLowerCase();
            const isPlaying = playingVoice === voice;
            const isLoading = loadingVoice === voice;
            return (
              <div key={voice}>
                <div
                  className="flex items-center justify-between py-[18px] cursor-pointer"
                  onClick={() => onSelectVoice(voice)}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="vision-body-light lowercase"
                      style={{ color: isSelected ? palette.primary : palette.secondary }}
                    >
                      {voice.toLowerCase()}
                    </span>
                    {isSelected && (
                      <span className="vision-mono lowercase" style={{ color: palette.secondary }}>
                        selected
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePreview(voice);
                    }}
                    className="vision-mono lowercase px-1.5 py-1 cursor-pointer bg-transparent border-0"
                    style={{ color: palette.primary }}
                  >
                    {isLoading ? '...' : isPlaying ? 'stop' : 'play'}
                  </button>
                </div>
                <HairlineDivider palette={palette} />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
