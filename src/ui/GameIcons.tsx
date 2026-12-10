import type { TetherTypeId } from '@/core/types';
import snaplineLogo from '@/assets/snapline-logo.png';

interface IconProps {
  className?: string;
}

export function TetherIcon({ id, className = 'w-4 h-4' }: { id: TetherTypeId; className?: string }) {
  switch (id) {
    case 'standard':
      // Taut snapline with dual anchor nodes
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path d="M5 19L19 5" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
          <circle cx="5.5" cy="18.5" r="3.2" fill="currentColor" stroke="#090D16" strokeWidth="1.4" />
          <circle cx="18.5" cy="5.5" r="3.2" fill="currentColor" stroke="#090D16" strokeWidth="1.4" />
        </svg>
      );
    case 'bouncy':
      // Coiled arcade spring
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path
            d="M4 12h2.5l2-5.5 3.5 11 3.5-11 2 5.5H20"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'magnetic':
      // Heavy horseshoe magnet
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path
            d="M6 5v6.5a6 6 0 0 0 12 0V5"
            stroke="currentColor"
            strokeWidth="3.6"
            strokeLinecap="butt"
          />
          <rect x="4" y="3" width="4" height="3.5" rx="0.8" fill="#F4F1EA" />
          <rect x="16" y="3" width="4" height="3.5" rx="0.8" fill="#F4F1EA" />
        </svg>
      );
    case 'chain':
      // Interlocking heavy iron chain links
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <rect
            x="3.5"
            y="10.5"
            width="10"
            height="7"
            rx="3.5"
            transform="rotate(-40 8.5 14)"
            stroke="currentColor"
            strokeWidth="3"
          />
          <rect
            x="10.5"
            y="6.5"
            width="10"
            height="7"
            rx="3.5"
            transform="rotate(-40 15.5 10)"
            stroke="currentColor"
            strokeWidth="3"
          />
        </svg>
      );
    case 'volatile':
      // Fuse bomb / blast spark
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="10.5" cy="14" r="6.5" fill="currentColor" />
          <path d="M14.5 9.2L17.2 6.2" stroke="#F4F1EA" strokeWidth="2.6" strokeLinecap="round" />
          <path
            d="M19 3v2.4M21.5 5.5H19.2M19.8 8l-1.5-1.4"
            stroke="#FFD66B"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

export function IconSpool({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="3" y="4" width="18" height="3.2" rx="1" fill="currentColor" />
      <rect x="3" y="16.8" width="18" height="3.2" rx="1" fill="currentColor" />
      <rect x="6" y="7.2" width="12" height="9.6" fill="#18E6FF" />
      <path d="M6 10.2h12M6 13.6h12" stroke="#090D16" strokeWidth="1.8" />
    </svg>
  );
}

export function IconCutters({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M5 19l5.5-6.5M19 19l-5.5-6.5"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <path
        d="M12 11.5L7.5 4.5 12 6.8 16.5 4.5 12 11.5Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="2" fill="#090D16" />
    </svg>
  );
}

export function IconDash({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M4 6l5.5 6L4 18M11 6l5.5 6L11 18"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M18.5 8l3 4-3 4" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" opacity="0.6" />
    </svg>
  );
}

export function IconHook({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="5.5" r="2.6" stroke="currentColor" strokeWidth="2.8" />
      <path
        d="M12 8.2v3.6c0 1.4 3.8 1.5 3.8 4.8a4.2 4.2 0 0 1-8.2 1.2l1.8-1.4"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Matches our actual 3D Grunt bot silhouette (cylindrical coral chassis + dark visor + yellow eye) */
export function IconBotHead({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="4" y="5" width="16" height="14" rx="3.5" fill="#F23E5C" stroke="#090D16" strokeWidth="2.2" />
      <rect x="7" y="9" width="10" height="5.2" rx="1.8" fill="#090D16" />
      <circle cx="12" cy="11.6" r="2" fill="#FFD66B" />
      <rect x="8.5" y="2.6" width="7" height="2.4" rx="1" fill="#98182E" stroke="#090D16" strokeWidth="1.2" />
    </svg>
  );
}

export function IconGamepad({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M6.2 7h11.6a3.5 3.5 0 0 1 3.4 2.8l1 5.4A2.6 2.6 0 0 1 19.6 18a2.5 2.5 0 0 1-1.9-.9l-1.9-2.1H8.2l-1.9 2.1A2.5 2.5 0 0 1 4.4 18a2.6 2.6 0 0 1-2.6-2.8l1-5.4A3.5 3.5 0 0 1 6.2 7Z"
        fill="currentColor"
      />
      <path d="M7.5 10.2v3.6M5.7 12h3.6" stroke="#090D16" strokeWidth="2" strokeLinecap="round" />
      <circle cx="15.4" cy="11" r="1.15" fill="#090D16" />
      <circle cx="17.8" cy="12.6" r="1.15" fill="#090D16" />
    </svg>
  );
}

export function IconDetonator({ className = 'w-4 h-4' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M7 5h10M12 5v5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      <rect x="5" y="10" width="14" height="10" rx="2" fill="currentColor" />
      <path d="M12 12.6l1.2 2.2 2.4.4-1.7 1.7.4 2.4-2.3-1.2-2.3 1.2.4-2.4-1.7-1.7 2.4-.4 1.2-2.2Z" fill="#090D16" />
    </svg>
  );
}

export function IconGear({ className = 'w-5 h-5' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 3l1.7 2.1 2.7-.4.7 2.6 2.5 1.1-.8 2.6.8 2.6-2.5 1.1-.7 2.6-2.7-.4L12 21l-1.7-2.1-2.7.4-.7-2.6-2.5-1.1.8-2.6-.8-2.6 2.5-1.1.7-2.6 2.7.4L12 3Z"
        fill="currentColor"
      />
      <circle cx="12" cy="12" r="3.4" fill="#090D16" />
    </svg>
  );
}

/**
 * Custom hand-crafted industrial arcade title emblem.
 * Features heavy block-extruded comic/arcade lettering, two bolted steel
 * winch anchors, and a live taut elastic Snapline stretched between them.
 */
export function SnaplineLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="relative inline-flex flex-col items-center sm:items-start select-none">
      {/* Small riveted workshop serial stamp above logo */}
      <div className="mb-1.5 inline-flex items-center gap-2 skew-hud bg-[#FFB020] border-2 border-[#090D16] px-2.5 py-0.5 shadow-[3px_3px_0_#090D16]">
        <span className="unskew-hud inline-flex items-center gap-1.5 font-arcade text-xs sm:text-sm font-black uppercase tracking-[0.14em] text-[#090D16]">
          <span className="inline-block h-2 w-2 rounded-full bg-[#090D16]" />
          PHYSICS ARENA · 3D
        </span>
      </div>

      {/* Game logo image */}
      <img
        src={snaplineLogo}
        alt="SNAPLINE"
        draggable={false}
        className={`${
          compact ? 'w-[280px] sm:w-[390px]' : 'w-[305px] sm:w-[410px]'
        } h-auto drop-shadow-[0_6px_12px_rgba(5,8,15,0.75)] select-none`}
      />
    </div>
  );
}
