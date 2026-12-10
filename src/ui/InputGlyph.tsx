import type { GamepadBrand, InputDevice } from '@/core/types';

export type PadButtonId =
  | 'A'
  | 'B'
  | 'X'
  | 'Y'
  | 'LB'
  | 'RB'
  | 'LT'
  | 'RT'
  | 'LS'
  | 'RS'
  | 'L3'
  | 'R3'
  | 'DPAD'
  | 'START'
  | 'SELECT';

/** Raised physical keyboard / mouse keycap badge */
export function KeyCap({
  label,
  size = 'sm',
}: {
  label: string;
  size?: 'xs' | 'sm' | 'md';
}) {
  const cls =
    size === 'xs'
      ? 'min-w-[19px] h-[17px] px-1 text-[9px]'
      : size === 'md'
        ? 'min-w-[28px] h-[24px] px-2 text-xs'
        : 'min-w-[22px] h-[20px] px-1.5 text-[10px]';

  return (
    <span
      className={`not-italic inline-flex items-center justify-center rounded-[3px] border-[1.5px] border-[#090D16] bg-[#F4F1EA] font-mono-num font-extrabold uppercase leading-none text-[#090D16] shadow-[0_2px_0_#7A8294,0_3px_0_#090D16] ${cls}`}
    >
      {label}
    </span>
  );
}

/** Authentic console gamepad button glyph supporting Xbox, PlayStation, and Switch layouts */
export function PadGlyph({
  button,
  brand = 'xbox',
  size = 'sm',
}: {
  button: PadButtonId;
  brand?: GamepadBrand;
  size?: 'xs' | 'sm' | 'md';
}) {
  const dim = size === 'xs' ? 'w-[18px] h-[18px] text-[9.5px]' : size === 'md' ? 'w-6 h-6 text-xs' : 'w-[21px] h-[21px] text-[10.5px]';
  const pill = size === 'xs' ? 'h-[17px] px-1 text-[9px]' : size === 'md' ? 'h-6 px-2 text-[11px]' : 'h-[20px] px-1.5 text-[10px]';

  // Face buttons
  if (button === 'A' || button === 'B' || button === 'X' || button === 'Y') {
    if (brand === 'playstation') {
      const symbol =
        button === 'A' ? (
          <svg viewBox="0 0 16 16" className="w-[11px] h-[11px]" aria-hidden="true">
            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="#60B6FF" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        ) : button === 'B' ? (
          <svg viewBox="0 0 16 16" className="w-[11px] h-[11px]" aria-hidden="true">
            <circle cx="8" cy="8" r="4.8" fill="none" stroke="#FF5E74" strokeWidth="2.3" />
          </svg>
        ) : button === 'X' ? (
          <svg viewBox="0 0 16 16" className="w-[11px] h-[11px]" aria-hidden="true">
            <rect x="3.5" y="3.5" width="9" height="9" fill="none" stroke="#F48FB1" strokeWidth="2.2" />
          </svg>
        ) : (
          <svg viewBox="0 0 16 16" className="w-[11px] h-[11px]" aria-hidden="true">
            <path d="M8 3.2L13 12.2H3L8 3.2Z" fill="none" stroke="#45E3B5" strokeWidth="2.1" strokeLinejoin="round" />
          </svg>
        );
      return (
        <span
          className={`inline-flex items-center justify-center rounded-full border-[1.5px] border-[#090D16] bg-[#1D2534] shadow-[0_2px_0_#090D16,inset_0_1px_0_rgba(255,255,255,0.22)] ${dim}`}
          aria-hidden="true"
        >
          {symbol}
        </span>
      );
    }

    if (brand === 'nintendo') {
      // Physical bottom/right/left/top labels on Switch Pro controller
      const map = { A: 'B', B: 'A', X: 'Y', Y: 'X' };
      return (
        <span
          className={`not-italic inline-flex items-center justify-center rounded-full border-[1.5px] border-[#090D16] bg-[#F4F1EA] font-mono-num font-extrabold leading-none text-[#090D16] shadow-[0_2px_0_#090D16] ${dim}`}
          aria-hidden="true"
        >
          {map[button]}
        </span>
      );
    }

    // Xbox classic colored face buttons
    const palette = {
      A: 'bg-[#2ED573] text-[#071A0F]',
      B: 'bg-[#F23E5C] text-white',
      X: 'bg-[#2E9BFF] text-[#051424]',
      Y: 'bg-[#FFB020] text-[#1A1000]',
    }[button];
    return (
      <span
        className={`not-italic inline-flex items-center justify-center rounded-full border-[1.5px] border-[#090D16] font-mono-num font-extrabold leading-none shadow-[0_2px_0_#090D16,inset_0_1px_0_rgba(255,255,255,0.45)] ${palette} ${dim}`}
        aria-hidden="true"
      >
        {button}
      </span>
    );
  }

  // Shoulder bumpers
  if (button === 'LB' || button === 'RB') {
    const text =
      brand === 'playstation'
        ? button === 'LB'
          ? 'L1'
          : 'R1'
        : brand === 'nintendo'
          ? button === 'LB'
            ? 'L'
            : 'R'
          : button;
    const radius = button === 'LB' ? 'rounded-tl-[7px] rounded-tr-[3px] rounded-b-[3px]' : 'rounded-tr-[7px] rounded-tl-[3px] rounded-b-[3px]';
    return (
      <span
        className={`not-italic inline-flex items-center justify-center ${radius} border-[1.5px] border-[#090D16] bg-[#E8E4DA] font-mono-num font-extrabold leading-none text-[#090D16] shadow-[0_2px_0_#090D16] ${pill}`}
        aria-hidden="true"
      >
        {text}
      </span>
    );
  }

  // Analog triggers
  if (button === 'LT' || button === 'RT') {
    const text =
      brand === 'playstation'
        ? button === 'LT'
          ? 'L2'
          : 'R2'
        : brand === 'nintendo'
          ? button === 'LT'
            ? 'ZL'
            : 'ZR'
          : button;
    const radius = button === 'LT' ? 'rounded-bl-[7px] rounded-br-[3px] rounded-t-[3px]' : 'rounded-br-[7px] rounded-bl-[3px] rounded-t-[3px]';
    return (
      <span
        className={`not-italic inline-flex items-center justify-center ${radius} border-[1.5px] border-[#090D16] bg-[#FFB020] font-mono-num font-extrabold leading-none text-[#090D16] shadow-[0_2px_0_#090D16,inset_0_1px_0_rgba(255,255,255,0.55)] ${pill}`}
        aria-hidden="true"
      >
        {text}
      </span>
    );
  }

  // D-Pad
  if (button === 'DPAD') {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-[4px] border-[1.5px] border-[#090D16] bg-[#1D2534] shadow-[0_2px_0_#090D16] ${dim}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 16 16" className="w-[12px] h-[12px]">
          <path d="M6 2h4v4h4v4h-4v4H6v-4H2V6h4V2Z" fill="#F4F1EA" />
        </svg>
      </span>
    );
  }

  // Sticks & Menu buttons
  const text =
    button === 'START'
      ? brand === 'playstation'
        ? 'OPT'
        : brand === 'nintendo'
          ? '+'
          : '☰'
      : button === 'SELECT'
        ? brand === 'playstation'
          ? 'SHR'
          : brand === 'nintendo'
            ? '−'
            : '⧉'
        : button;

  const isStick = button === 'LS' || button === 'RS' || button === 'L3' || button === 'R3';
  return (
    <span
      className={`not-italic inline-flex items-center justify-center ${isStick ? 'rounded-full' : 'rounded-[4px]'} border-[1.5px] border-[#090D16] bg-[#2B364B] font-mono-num font-extrabold leading-none text-[#F4F1EA] shadow-[0_2px_0_#090D16,inset_0_1px_0_rgba(255,255,255,0.2)] ${pill}`}
      aria-hidden="true"
    >
      {text}
    </span>
  );
}

/** Adaptive prompt: displays a controller glyph when using a gamepad, or a keycap otherwise. */
export function PromptGlyph({
  device,
  brand = 'xbox',
  pad,
  kbm,
  size = 'sm',
}: {
  device: InputDevice;
  brand?: GamepadBrand;
  pad: PadButtonId;
  kbm: string;
  size?: 'xs' | 'sm' | 'md';
}) {
  if (device === 'gamepad') {
    return <PadGlyph button={pad} brand={brand} size={size} />;
  }
  return <KeyCap label={kbm} size={size} />;
}
