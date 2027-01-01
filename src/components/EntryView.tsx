import { useState } from 'react';
import { HairlineDivider, SettingsTopBar, type VisionPalette } from './SettingsComponents';

interface EntryViewProps {
  title: string;
  subtitle: string;
  placeholder: string;
  initialValue: string;
  maskInput?: boolean;
  palette: VisionPalette;
  onTest?: (value: string) => Promise<string>;
  onSave: (value: string) => void;
  onClear: () => void;
  onCancel: () => void;
}

export function EntryView({
  title,
  subtitle,
  placeholder,
  initialValue,
  maskInput = true,
  palette,
  onTest,
  onSave,
  onClear,
  onCancel,
}: EntryViewProps) {
  const [draft, setDraft] = useState(initialValue);
  const [testStatus, setTestStatus] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  const handlePaste = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (text) {
        setDraft(text);
        setTestStatus(null);
      }
    } catch {
      setTestStatus('paste blocked');
    }
  };

  const handleTest = async () => {
    if (testing) return;
    if (!draft.trim()) {
      setTestStatus('failed');
      return;
    }
    if (!onTest) return;
    setTesting(true);
    setTestStatus(null);
    try {
      const res = await onTest(draft.trim());
      setTestStatus(res);
    } catch {
      setTestStatus('failed');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      className="h-full w-full flex flex-col px-6 py-3"
      style={{ backgroundColor: palette.bg, color: palette.primary }}
    >
      <div className="max-w-xl w-full mx-auto flex flex-col h-full">
        <SettingsTopBar title={title} backLabel="cancel" palette={palette} onBack={onCancel} />

        <div className="h-7 shrink-0" />

        <p className="vision-body-light m-0" style={{ color: palette.secondary }}>
          {subtitle}
        </p>

        <div className="h-5 shrink-0" />

        <div className="w-full px-3.5 py-4" style={{ border: `1px solid ${palette.divider}` }}>
          <input
            type={maskInput ? 'password' : 'text'}
            aria-label={title}
            value={draft}
            placeholder={placeholder}
            onChange={(e) => {
              setDraft(e.target.value);
              setTestStatus(null);
            }}
            className="w-full bg-transparent outline-none vision-body-light"
            style={{ color: palette.primary }}
          />
        </div>

        <div className="h-4 shrink-0" />

        <div className="flex items-center gap-6 flex-wrap">
          <button
            type="button"
            onClick={handlePaste}
            className="vision-mono lowercase py-1.5 cursor-pointer bg-transparent border-0"
            style={{ color: palette.primary }}
          >
            paste
          </button>

          <button
            type="button"
            onClick={() => {
              setDraft('');
              setTestStatus(null);
              onClear();
            }}
            className="vision-mono lowercase py-1.5 cursor-pointer bg-transparent border-0"
            style={{ color: palette.primary }}
          >
            clear
          </button>

          {onTest && (
            <button
              type="button"
              onClick={handleTest}
              className="vision-mono lowercase py-1.5 cursor-pointer bg-transparent border-0"
              style={{ color: palette.primary }}
            >
              {testing ? 'testing...' : 'test'}
            </button>
          )}

          {testStatus && (
            <span className="vision-mono lowercase" style={{ color: palette.primary }}>
              {testStatus}
            </span>
          )}
        </div>

        <div className="flex-1" />

        <HairlineDivider palette={palette} />
        <div className="flex items-center justify-between py-[18px]">
          <button
            type="button"
            onClick={onCancel}
            className="vision-mono lowercase py-1.5 cursor-pointer bg-transparent border-0"
            style={{ color: palette.secondary }}
          >
            cancel
          </button>
          <button
            type="button"
            onClick={() => onSave(draft.trim())}
            className="vision-mono lowercase py-1.5 cursor-pointer bg-transparent border-0"
            style={{ color: palette.primary }}
          >
            save
          </button>
        </div>
      </div>
    </div>
  );
}
