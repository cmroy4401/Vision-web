import { useEffect, useRef, useState } from 'react';
import type { AttachedFile } from '../lib/attachments';
import type { ChatMessage } from '../lib/chatHistoryStore';
import { formatChatForCopy } from '../lib/chatHistoryStore';
import type { OrbState } from '../lib/liveVoiceClient';
import type { VisionPalette } from './SettingsComponents';
import { VisionOrb } from './VisionOrb';

interface HomeScreenProps {
  orbState: OrbState;
  audioLevel: number;
  transientError: string | null;
  readyLink: string | null;
  palette: VisionPalette;
  bubbles: ChatMessage[];
  activeAttachment: AttachedFile | null;
  attachmentStatus: string | null;
  chatBusy: boolean;
  onOrbTap: () => void;
  onDismissLink: () => void;
  onOpenSettings: () => void;
  onOpenDashboard: () => void;
  onAttachFile: (file: File) => void;
  onClearAttachment: () => void;
  onSendMessage: (text: string) => void;
  onClearChat: () => void;
}

const ORB_STATES: OrbState[] = ['STANDBY', 'LISTENING', 'THINKING', 'SPEAKING'];

const accentSolid = 'rgb(var(--vision-accent-rgb, 0, 229, 255))';
const accentAlpha = (a: number) => `rgba(var(--vision-accent-rgb, 0, 229, 255), ${a})`;

export function HomeScreen({
  orbState,
  audioLevel,
  transientError,
  readyLink,
  palette,
  bubbles,
  activeAttachment,
  attachmentStatus,
  chatBusy,
  onOrbTap,
  onDismissLink,
  onOpenSettings,
  onOpenDashboard,
  onAttachFile,
  onClearAttachment,
  onSendMessage,
  onClearChat,
}: HomeScreenProps) {
  const [showChat, setShowChat] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [copied, setCopied] = useState(false);
  const [debugVisible, setDebugVisible] = useState(false);
  const [debugState, setDebugState] = useState<OrbState | null>(null);
  const [debugAudio, setDebugAudio] = useState(0.4);
  const [pulseEnabled, setPulseEnabled] = useState(true);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const longPressRef = useRef<number | null>(null);

  useEffect(() => {
    if (showChat) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [bubbles.length, showChat]);

  useEffect(() => {
    if (!showChat) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowChat(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showChat]);

  const effectiveState = debugState ?? orbState;
  const effectiveAudio = debugState ? debugAudio : audioLevel;
  const isDark = palette.isDark;

  const statusText = transientError?.trim()
    ? transientError
    : effectiveState.toLowerCase();

  const handleCopyChat = async () => {
    try {
      await navigator.clipboard.writeText(formatChatForCopy());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSubmit = () => {
    if (chatBusy) return;
    if (!draftText.trim() && !activeAttachment) return;
    const msg = draftText;
    setDraftText('');
    onSendMessage(msg);
  };

  const bgGradient = isDark
    ? 'linear-gradient(180deg, #040811 0%, #07101C 50%, #040811 100%)'
    : 'linear-gradient(180deg, #F6F8FB 0%, #EBF0F6 50%, #F6F8FB 100%)';
  const barBg = isDark ? 'rgba(14, 23, 38, 0.85)' : 'rgba(255, 255, 255, 0.9)';
  const subtleBtnBg = isDark ? '#162436' : '#E7EDF5';
  const primaryBtnText = isDark ? '#040811' : '#FFFFFF';
  const accentTextColor = isDark ? accentSolid : '#0A4D68';
  const accentBg = isDark ? accentAlpha(0.92) : '#0A4D68';
  const accentBorder = isDark ? accentAlpha(0.35) : 'rgba(10, 77, 104, 0.25)';

  return (
    <div
      ref={rootRef}
      data-orb-state={effectiveState}
      data-theme={isDark ? 'dark' : 'light'}
      className="relative h-full w-full overflow-hidden flex flex-col items-center justify-between px-5 py-4"
      style={{
        background: bgGradient,
        color: palette.primary,
      }}
    >
      {/* Hidden file picker */}
      <input
        ref={fileInputRef}
        type="file"
        aria-label="Attach file"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onAttachFile(file);
          e.target.value = '';
        }}
      />

      {/* 1. Top Bar Pill: VISION + CHAT + TOOLS */}
      <div
        className="w-full max-w-2xl flex items-center justify-between rounded-[28px] pl-5 pr-2 py-[7px] shrink-0 z-10"
        style={{
          backgroundColor: barBg,
          border: `1px solid ${accentBorder}`,
        }}
      >
        <span
          className="text-[18px] font-bold tracking-[2px] whitespace-nowrap"
          style={{ color: accentTextColor }}
        >
          VISION
        </span>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowChat(true)}
            className="rounded-[20px] px-4 py-2 text-[12px] font-bold tracking-[1.4px] cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: subtleBtnBg,
              border: `1px solid ${isDark ? accentAlpha(0.45) : 'rgba(10, 77, 104, 0.3)'}`,
              color: accentTextColor,
            }}
          >
            CHAT
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="rounded-[20px] px-[18px] py-2 text-[12px] font-bold tracking-[1.4px] cursor-pointer border-0 whitespace-nowrap"
            style={{
              backgroundColor: accentBg,
              color: primaryBtnText,
            }}
          >
            TOOLS
          </button>
        </div>
      </div>

      {/* 1b. Live floating last-2 chat bubbles (hidden in STANDBY) */}
      {effectiveState !== 'STANDBY' && bubbles.length > 0 && (
        <div className="absolute top-[78px] left-1/2 -translate-x-1/2 w-full max-w-xl px-4 flex flex-col gap-2.5 z-10 pointer-events-none">
          {bubbles.slice(-2).map((bubble, i) => (
            <div
              key={`${bubble.timestamp}-${bubble.isUser ? 'u' : 'v'}-${i}`}
              className={`flex w-full ${bubble.isUser ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className="rounded-[22px] px-[18px] py-2.5 text-[14px] font-medium max-w-[85%] line-clamp-2"
                style={{
                  color: isDark ? '#FFFFFF' : '#0F172A',
                  backgroundColor: bubble.isUser
                    ? isDark
                      ? 'rgba(34, 54, 68, 0.85)'
                      : 'rgba(220, 238, 248, 0.95)'
                    : isDark
                      ? 'rgba(51, 43, 36, 0.85)'
                      : 'rgba(241, 245, 249, 0.95)',
                  border: `1px solid ${
                    bubble.isUser ? accentBorder : isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(15, 23, 42, 0.12)'
                  }`,
                }}
              >
                {bubble.text}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 2. Centered HUD Reactor Orb + status line + clickable open_url banner */}
      <div className="flex flex-col items-center justify-center my-auto z-0">
        <VisionOrb
          state={effectiveState}
          audioLevel={effectiveAudio}
          pulseEnabled={pulseEnabled}
          size={270}
          onClick={onOrbTap}
          accentHostRef={rootRef}
        />

        <div className="h-[18px]" />

        <button
          type="button"
          aria-label={`Vision status: ${statusText}`}
          onDoubleClick={() => {
            setDebugVisible((prev) => {
              if (prev) setDebugState(null);
              return !prev;
            });
          }}
          onPointerDown={() => {
            longPressRef.current = window.setTimeout(() => {
              setDebugVisible((prev) => {
                if (prev) setDebugState(null);
                return !prev;
              });
            }, 600);
          }}
          onPointerUp={() => {
            if (longPressRef.current !== null) {
              window.clearTimeout(longPressRef.current);
              longPressRef.current = null;
            }
          }}
          onPointerLeave={() => {
            if (longPressRef.current !== null) {
              window.clearTimeout(longPressRef.current);
              longPressRef.current = null;
            }
          }}
          className="vision-mono lowercase px-3 py-1.5 bg-transparent border-0 text-center cursor-default max-w-md"
          style={{
            color: transientError ? (isDark ? '#FFFFFF' : '#B91C1C') : isDark ? accentAlpha(0.85) : '#0A4D68',
          }}
        >
          {statusText}
        </button>

        {readyLink && (
          <div
            className="mt-3 flex items-center gap-3 rounded-2xl px-4 py-2 max-w-md"
            style={{
              backgroundColor: barBg,
              border: `1px solid ${accentBorder}`,
            }}
          >
            <a
              href={readyLink}
              target="_blank"
              rel="noopener noreferrer"
              className="vision-mono lowercase truncate underline"
              style={{ color: accentTextColor }}
            >
              open {readyLink.replace(/^https?:\/\//i, '')}
            </a>
            <button
              type="button"
              aria-label="Dismiss link"
              onClick={onDismissLink}
              className="text-[12px] bg-transparent border-0 cursor-pointer"
              style={{ color: palette.secondary }}
            >
              ✕
            </button>
          </div>
        )}
      </div>

      {/* 3. Bottom circular TALK / STOP button + hidden debug row */}
      <div className="w-full max-w-xl flex flex-col items-center pb-[18px] z-10 shrink-0">
        {debugVisible && (
          <div className="w-full flex flex-col items-center gap-2 mb-3">
            <div className="flex items-center gap-3 flex-wrap justify-center">
              {ORB_STATES.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setDebugState((cur) => (cur === st ? null : st))}
                  className="vision-mono lowercase py-1 bg-transparent border-0 cursor-pointer"
                  style={{
                    color: effectiveState === st ? accentTextColor : palette.secondary,
                  }}
                >
                  {st.toLowerCase()}
                </button>
              ))}
            </div>
            <div className="w-full flex items-center gap-3 px-4">
              <input
                type="range"
                aria-label="Preview audio level"
                min={0}
                max={1}
                step={0.01}
                value={debugAudio}
                onChange={(e) => setDebugAudio(Number(e.target.value))}
                className="flex-1 accent-cyan-400"
              />
              <button
                type="button"
                onClick={() => setPulseEnabled((p) => !p)}
                className="vision-mono lowercase bg-transparent border-0 cursor-pointer whitespace-nowrap"
                style={{ color: palette.primary }}
              >
                {pulseEnabled ? 'pulse:on' : 'pulse:off'}
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onOrbTap}
          aria-label={effectiveState === 'STANDBY' ? 'Start live voice session' : 'Stop live voice session'}
          className="w-[84px] h-[84px] rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-95"
          style={{
            background: isDark
              ? `radial-gradient(circle, ${accentAlpha(0.95)}, ${accentAlpha(0.65)})`
              : 'radial-gradient(circle, #0A4D68, #083344)',
            border: isDark ? '2px solid rgba(255, 255, 255, 0.4)' : '2px solid rgba(10, 77, 104, 0.25)',
          }}
        >
          <span className="text-[14px] font-bold tracking-[1.6px]" style={{ color: primaryBtnText }}>
            {effectiveState === 'STANDBY' ? 'TALK' : 'STOP'}
          </span>
        </button>
      </div>

      {/* 4. Full scrollable Interactive Chat Overlay */}
      {showChat && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Vision Chat"
          className="fixed inset-0 z-50 flex flex-col px-4 py-3.5"
          style={{
            backgroundColor: isDark ? 'rgba(7, 11, 18, 0.96)' : 'rgba(248, 250, 252, 0.97)',
            color: palette.primary,
          }}
        >
          <div className="w-full max-w-2xl mx-auto flex flex-col h-full">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <span
                className="text-[15px] font-bold tracking-[1.6px]"
                style={{ color: accentTextColor }}
              >
                CHAT
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowChat(false);
                    onOpenDashboard();
                  }}
                  className="rounded-2xl px-2.5 py-1.5 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: subtleBtnBg,
                    border: `1px solid ${accentBorder}`,
                    color: accentTextColor,
                  }}
                >
                  DASH
                </button>
                <button
                  type="button"
                  onClick={handleCopyChat}
                  className="rounded-2xl px-2.5 py-1.5 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: subtleBtnBg,
                    border: `1px solid ${accentBorder}`,
                    color: accentTextColor,
                  }}
                >
                  {copied ? 'COPIED' : 'COPY'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearChat();
                    setCopied(false);
                  }}
                  className="rounded-2xl px-2.5 py-1.5 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: isDark ? '#3A1E24' : '#FEE2E2',
                    border: isDark ? '1px solid rgba(255, 107, 122, 0.55)' : '1px solid rgba(185, 28, 28, 0.35)',
                    color: isDark ? '#FF8A96' : '#B91C1C',
                  }}
                >
                  CLEAR
                </button>
                <button
                  type="button"
                  onClick={() => setShowChat(false)}
                  className="rounded-2xl px-3 py-1.5 text-[11px] font-bold cursor-pointer border-0 whitespace-nowrap"
                  style={{
                    backgroundColor: accentBg,
                    color: primaryBtnText,
                  }}
                >
                  BACK
                </button>
              </div>
            </div>

            <div className="h-3 shrink-0" />

            <div className="flex-1 overflow-y-auto vision-scrollbar flex flex-col gap-2.5 pr-1">
              {bubbles.length === 0 ? (
                <div className="flex-1 flex items-center justify-center px-6">
                  <span className="vision-mono lowercase text-center" style={{ color: palette.secondary }}>
                    type, talk, or attach files (inline media max 16mb · text/code max 512kb · larger files send metadata)
                  </span>
                </div>
              ) : (
                bubbles.map((msg, idx) => (
                  <div
                    key={`${msg.timestamp}-${msg.isUser ? 'u' : 'v'}-${idx}`}
                    className={`flex w-full ${msg.isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className="rounded-[18px] px-3.5 py-2.5 text-[14px] max-w-[85%] whitespace-pre-wrap break-words"
                      style={{
                        color: isDark ? '#FFFFFF' : '#0F172A',
                        backgroundColor: msg.isUser
                          ? isDark
                            ? '#223644'
                            : '#DCEEF8'
                          : isDark
                            ? '#332B24'
                            : '#FFFFFF',
                        border: `1px solid ${
                          msg.isUser ? accentBorder : isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(15, 23, 42, 0.12)'
                        }`,
                      }}
                    >
                      {msg.text}
                    </div>
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>

            {readyLink && (
              <div
                className="mt-2 flex items-center justify-between gap-2 rounded-[14px] px-3 py-2 shrink-0"
                style={{
                  backgroundColor: isDark ? '#132030' : '#E7EDF5',
                  border: `1px solid ${accentBorder}`,
                }}
              >
                <a
                  href={readyLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="vision-mono lowercase truncate underline"
                  style={{ color: accentTextColor }}
                >
                  open {readyLink.replace(/^https?:\/\//i, '')}
                </a>
                <button
                  type="button"
                  aria-label="Dismiss link"
                  onClick={onDismissLink}
                  className="text-[12px] bg-transparent border-0 px-1.5 cursor-pointer"
                  style={{ color: palette.secondary }}
                >
                  ✕
                </button>
              </div>
            )}

            {(activeAttachment || attachmentStatus) && (
              <div
                className="mt-2 flex items-center justify-between gap-2 rounded-[14px] px-3 py-2 shrink-0"
                style={{
                  backgroundColor: isDark ? '#132030' : '#E7EDF5',
                  border: `1px solid ${accentBorder}`,
                }}
              >
                <span className="text-[12px] truncate" style={{ color: accentTextColor }}>
                  {activeAttachment
                    ? `${activeAttachment.categoryLabel}: ${activeAttachment.name} (${activeAttachment.formattedSize}) — ${activeAttachment.statusNote}`
                    : attachmentStatus}
                </span>
                {activeAttachment && (
                  <button
                    type="button"
                    aria-label="Remove attached file"
                    onClick={onClearAttachment}
                    className="text-[13px] font-bold bg-transparent border-0 px-1.5 cursor-pointer"
                    style={{ color: isDark ? '#FF8A96' : '#B91C1C' }}
                  >
                    ✕
                  </button>
                )}
              </div>
            )}

            <div className="mt-2 flex items-center gap-2 shrink-0">
              <button
                type="button"
                aria-label="Attach file"
                disabled={chatBusy}
                onClick={() => fileInputRef.current?.click()}
                className="w-[42px] h-[42px] rounded-full flex items-center justify-center text-[20px] font-bold cursor-pointer shrink-0 disabled:opacity-50"
                style={{
                  backgroundColor: subtleBtnBg,
                  border: `1px solid ${accentBorder}`,
                  color: accentTextColor,
                }}
              >
                +
              </button>

              <div
                className="flex-1 rounded-[22px] px-3.5 py-2.5 flex items-center"
                style={{
                  backgroundColor: isDark ? '#101926' : '#FFFFFF',
                  border: `1px solid ${accentBorder}`,
                }}
              >
                <input
                  aria-label="Chat message"
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSubmit();
                    }
                  }}
                  placeholder={
                    activeAttachment ? 'Ask about attached file...' : 'Type message or attach file...'
                  }
                  className="w-full bg-transparent outline-none text-[14px]"
                  style={{ color: isDark ? '#FFFFFF' : '#0F172A' }}
                />
              </div>

              <button
                type="button"
                disabled={chatBusy || (!draftText.trim() && !activeAttachment)}
                onClick={handleSubmit}
                className="rounded-[22px] px-4 py-2.5 text-[12px] font-bold cursor-pointer border-0 shrink-0 disabled:opacity-60"
                style={{
                  backgroundColor: chatBusy ? (isDark ? '#283546' : '#CBD5E1') : accentBg,
                  color: chatBusy ? '#FFFFFF' : primaryBtnText,
                }}
              >
                {chatBusy ? '...' : 'SEND'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
