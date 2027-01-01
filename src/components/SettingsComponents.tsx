export interface VisionPalette {
  bg: string;
  primary: string;
  secondary: string;
  divider: string;
  isDark: boolean;
}

export const DARK_PALETTE: VisionPalette = {
  bg: '#000000',
  primary: '#FFFFFF',
  secondary: '#808080',
  divider: '#262626',
  isDark: true,
};

export const LIGHT_PALETTE: VisionPalette = {
  bg: '#FFFFFF',
  primary: '#000000',
  secondary: '#808080',
  divider: '#D9D9D9',
  isDark: false,
};

export function getPalette(isDark: boolean): VisionPalette {
  return isDark ? DARK_PALETTE : LIGHT_PALETTE;
}

export function HairlineDivider({ palette }: { palette: VisionPalette }) {
  return <div className="w-full h-px shrink-0" style={{ backgroundColor: palette.divider }} />;
}

export function SettingsTopBar({
  title,
  backLabel = 'back',
  palette,
  onBack,
}: {
  title: string;
  backLabel?: string;
  palette: VisionPalette;
  onBack: () => void;
}) {
  return (
    <div className="flex items-center justify-between py-4 w-full shrink-0">
      <span className="vision-mono lowercase" style={{ color: palette.primary }}>
        {title}
      </span>
      <button
        type="button"
        onClick={onBack}
        className="vision-mono lowercase p-1 cursor-pointer bg-transparent border-0 whitespace-nowrap"
        style={{ color: palette.secondary }}
      >
        {backLabel}
      </button>
    </div>
  );
}

export function MonochromeSwitch({
  checked,
  palette,
  onChange,
}: {
  checked: boolean;
  palette: VisionPalette;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className="relative w-[42px] h-[22px] p-[3px] flex items-center cursor-pointer transition-colors shrink-0"
      style={{
        border: `1px solid ${checked ? palette.primary : palette.secondary}`,
        backgroundColor: checked ? palette.primary : palette.bg,
      }}
    >
      <span
        className="block w-[16px] h-[16px] transition-transform duration-150"
        style={{
          backgroundColor: checked ? palette.bg : palette.secondary,
          transform: checked ? 'translateX(18px)' : 'translateX(0px)',
        }}
      />
    </button>
  );
}
