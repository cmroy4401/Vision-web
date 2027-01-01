import { HairlineDivider, SettingsTopBar, type VisionPalette } from './SettingsComponents';

interface AccessibilityExplainerViewProps {
  palette: VisionPalette;
  onBack: () => void;
}

export function AccessibilityExplainerView({ palette, onBack }: AccessibilityExplainerViewProps) {
  return (
    <div
      className="h-full w-full flex flex-col px-6 py-3"
      style={{ backgroundColor: palette.bg, color: palette.primary }}
    >
      <div className="max-w-xl w-full mx-auto flex flex-col h-full">
        <SettingsTopBar title="phone control" backLabel="back" palette={palette} onBack={onBack} />

        <div className="h-6 shrink-0" />

        <p className="vision-body-light m-0" style={{ color: palette.primary }}>
          Vision enforces strict safety guardrails across all tool actions. Banking, payment,
          wallet, authenticator, and password-manager sites and sensitive inputs (passwords, PINs,
          OTPs, card numbers) are automatically blocked.
        </p>

        <div className="h-6 shrink-0" />

        <span className="vision-mono lowercase" style={{ color: palette.secondary }}>
          web runtime permissions
        </span>

        <div className="h-3 shrink-0" />

        <p className="vision-body-light m-0 whitespace-pre-line" style={{ color: palette.secondary }}>
          {'1. Microphone access is used only for live voice sessions, wake word detection, and voice lock enrollment.\n2. Device-level Android accessibility screen tapping is unavailable in browsers; Vision runs its workspace, memory, notes, routines, weather, GitHub, and MCP tools directly.'}
        </p>

        <div className="h-8 shrink-0" />
        <HairlineDivider palette={palette} />

        <div className="flex items-center justify-between py-[22px]">
          <span className="vision-body-light lowercase" style={{ color: palette.primary }}>
            blocked apps & cards guard
          </span>
          <span className="vision-mono lowercase" style={{ color: palette.secondary }}>
            active
          </span>
        </div>
        <HairlineDivider palette={palette} />

        <div className="flex items-center justify-between py-[22px]">
          <span className="vision-body-light lowercase" style={{ color: palette.primary }}>
            github confirmation gate
          </span>
          <span className="vision-mono lowercase" style={{ color: palette.secondary }}>
            active
          </span>
        </div>
        <HairlineDivider palette={palette} />
      </div>
    </div>
  );
}
