interface ArcadeToggleProps {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  focused?: boolean;
  accent?: string;
}

/** Chunky industrial rocker switch replacing generic HTML checkboxes */
export function ArcadeToggle({
  label,
  checked,
  onChange,
  focused = false,
  accent = '#2ED573',
}: ArcadeToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`flex w-full items-center justify-between gap-3 rounded-[4px] border-2 border-[#090D16] bg-[#131A26] px-3 py-2 text-left transition hover:bg-[#1A2333] cursor-pointer ${
        focused ? 'pad-focus' : ''
      }`}
    >
      <span className="font-arcade text-base font-extrabold uppercase tracking-wider text-[#F4F1EA]">
        {label}
      </span>
      <span className="inline-flex items-center gap-2">
        <span
          className="font-mono-num text-[11px] font-bold uppercase"
          style={{ color: checked ? accent : '#7F8B9E' }}
        >
          {checked ? 'ON' : 'OFF'}
        </span>
        <span
          className="relative inline-flex h-6 w-11 items-center rounded-[3px] border-2 border-[#090D16] bg-[#0A0F18] p-0.5 transition"
          style={checked ? { backgroundColor: accent } : undefined}
        >
          <span
            className={`h-full w-4 rounded-[2px] border border-[#090D16] bg-[#F4F1EA] shadow-[0_1px_0_#090D16] transition-transform duration-100 ${
              checked ? 'translate-x-[18px]' : 'translate-x-0'
            }`}
          />
        </span>
      </span>
    </button>
  );
}

interface ArcadeSliderProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  segments?: number;
  format?: (v: number) => string;
  onChange: (next: number) => void;
  focused?: boolean;
  color?: string;
}

/** Tactile segmented mechanical bar slider replacing default browser range inputs */
export function ArcadeSlider({
  label,
  value,
  min = 0,
  max = 1,
  step = 0.05,
  segments = 12,
  format = (v) => `${Math.round(v * 100)}%`,
  onChange,
  focused = false,
  color = '#FFB020',
}: ArcadeSliderProps) {
  const ratio = Math.max(0, Math.min(1, (value - min) / Math.max(0.0001, max - min)));
  const activeCount = Math.round(ratio * segments);

  const clampStep = (raw: number) => {
    const clamped = Math.max(min, Math.min(max, raw));
    const stepped = Math.round((clamped - min) / step) * step + min;
    return Number(Math.max(min, Math.min(max, stepped)).toFixed(3));
  };

  const handleTrackPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const u = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    onChange(clampStep(min + u * (max - min)));
  };

  return (
    <div
      className={`rounded-[4px] border-2 border-[#090D16] bg-[#131A26] px-3 py-2 ${
        focused ? 'pad-focus' : ''
      }`}
    >
      <div className="mb-1.5 flex items-center justify-between">
        <span className="font-arcade text-base font-extrabold uppercase tracking-wider text-[#F4F1EA]">
          {label}
        </span>
        <span className="font-mono-num text-xs font-bold text-[#FFD66B]">{format(value)}</span>
      </div>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onChange(clampStep(value - step))}
          aria-label={`Decrease ${label}`}
          className="btn-arcade btn-steel flex h-6 w-6 shrink-0 items-center justify-center text-sm leading-none"
        >
          −
        </button>
        <div
          role="slider"
          aria-label={label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          tabIndex={0}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            handleTrackPointer(e);
          }}
          onPointerMove={(e) => {
            if (e.buttons === 1) handleTrackPointer(e);
          }}
          className="flex h-6 flex-1 cursor-pointer items-center gap-[3px] rounded-[3px] border-2 border-[#090D16] bg-[#0A0E17] px-1"
        >
          {Array.from({ length: segments }).map((_, i) => {
            const on = i < activeCount;
            return (
              <span
                key={i}
                className="h-3 flex-1 rounded-[1px] transition-colors duration-75"
                style={{
                  backgroundColor: on ? color : '#222C3D',
                }}
              />
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => onChange(clampStep(value + step))}
          aria-label={`Increase ${label}`}
          className="btn-arcade btn-steel flex h-6 w-6 shrink-0 items-center justify-center text-sm leading-none"
        >
          +
        </button>
      </div>
    </div>
  );
}
