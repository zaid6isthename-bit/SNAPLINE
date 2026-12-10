import { useEffect, useState } from 'react';
import type { GatePhase } from '@/core/EventBus';

interface LoadingGateProps {
  phase: GatePhase;
}

function Rivet({ className = '' }: { className?: string }) {
  return (
    <span
      className={`block h-3 w-3 sm:h-3.5 sm:w-3.5 rounded-full border-2 border-[#090D16] bg-[radial-gradient(circle_at_35%_30%,#8a9bb8_0%,#42526e_55%,#1b2333_100%)] shadow-[0_1.5px_0_rgba(255,255,255,0.16)] ${className}`}
    />
  );
}

function GatePanel({ side }: { side: 'left' | 'right' }) {
  const isLeft = side === 'left';
  return (
    <div
      className="relative h-full w-full overflow-hidden border-[#090D16]"
      style={{
        background:
          'linear-gradient(165deg, #273347 0%, #192130 48%, #111724 100%)',
        boxShadow: isLeft
          ? 'inset -18px 0 36px rgba(5, 8, 15, 0.72), inset 0 2px 0 rgba(255, 255, 255, 0.14)'
          : 'inset 18px 0 36px rgba(5, 8, 15, 0.72), inset 0 2px 0 rgba(255, 255, 255, 0.14)',
      }}
    >
      {/* Subtle brushed steel diagonal sheen */}
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'repeating-linear-gradient(125deg, rgba(255,255,255,0.06) 0 2px, transparent 2px 14px)',
        }}
      />

      {/* Recessed upper & lower armor plates */}
      <div
        className={`absolute top-6 bottom-6 ${
          isLeft ? 'left-5 right-10 sm:right-14' : 'right-5 left-10 sm:left-14'
        } flex flex-col gap-5 pointer-events-none`}
      >
        <div className="flex-1 rounded-[4px] border-[3px] border-[#090D16] bg-[#131a26]/75 shadow-[inset_0_4px_12px_rgba(0,0,0,0.65),0_2px_0_rgba(255,255,255,0.08)]" />
        {/* Horizontal structural steel cross-beam */}
        <div className="relative flex h-12 sm:h-16 items-center justify-between rounded-[3px] border-[3px] border-[#090D16] bg-gradient-to-b from-[#2f3d54] to-[#1b2434] px-4 shadow-[0_4px_0_#090D16,inset_0_2px_0_rgba(255,255,255,0.16)]">
          <Rivet />
          <Rivet />
          <Rivet className="hidden sm:block" />
          <Rivet className="hidden md:block" />
          <Rivet />
        </div>
        <div className="flex-1 rounded-[4px] border-[3px] border-[#090D16] bg-[#131a26]/75 shadow-[inset_0_4px_12px_rgba(0,0,0,0.65),0_2px_0_rgba(255,255,255,0.08)]" />
      </div>

      {/* Top & bottom rivet rows */}
      <div
        className={`pointer-events-none absolute top-2 ${
          isLeft ? 'left-4 right-10 sm:right-14' : 'right-4 left-10 sm:left-14'
        } flex justify-between`}
      >
        {Array.from({ length: 6 }).map((_, i) => (
          <Rivet key={i} className={i % 2 === 1 ? 'hidden sm:block' : ''} />
        ))}
      </div>
      <div
        className={`pointer-events-none absolute bottom-2 ${
          isLeft ? 'left-4 right-10 sm:right-14' : 'right-4 left-10 sm:left-14'
        } flex justify-between`}
      >
        {Array.from({ length: 6 }).map((_, i) => (
          <Rivet key={i} className={i % 2 === 1 ? 'hidden sm:block' : ''} />
        ))}
      </div>

      {/* Vertical rivet column adjacent to the hazard seam */}
      <div
        className={`pointer-events-none absolute top-10 bottom-10 ${
          isLeft ? 'right-6 sm:right-9' : 'left-6 sm:left-9'
        } flex flex-col justify-between`}
      >
        {Array.from({ length: 8 }).map((_, i) => (
          <Rivet key={i} />
        ))}
      </div>

      {/* Alternating yellow & black hazard-striped meeting border */}
      <div
        className={`pointer-events-none absolute top-0 bottom-0 w-4 sm:w-6 border-[#090D16] ${
          isLeft ? 'right-0 border-l-[3px] border-r-[2px]' : 'left-0 border-r-[3px] border-l-[2px]'
        }`}
        style={{
          backgroundImage:
            'repeating-linear-gradient(-45deg, #FFB020 0 14px, #090D16 14px 28px)',
          boxShadow: isLeft
            ? 'inset 2px 0 0 rgba(255,255,255,0.22)'
            : 'inset -2px 0 0 rgba(255,255,255,0.22)',
        }}
      />
    </div>
  );
}

export function LoadingGate({ phase }: LoadingGateProps) {
  const [slammed, setSlammed] = useState(false);

  useEffect(() => {
    if (phase === 'closing') {
      setSlammed(false);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setSlammed(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    if (phase === 'closed') {
      setSlammed(true);
    } else if (phase === 'opening') {
      setSlammed(false);
    }
  }, [phase]);

  if (phase === 'idle') return null;

  const isClosed = slammed;
  const timing =
    phase === 'opening'
      ? 'duration-[450ms] ease-[cubic-bezier(0.4,0,0.2,1)]'
      : 'duration-[410ms] ease-[cubic-bezier(0.22,1,0.36,1)]';

  return (
    <div className="pointer-events-auto fixed inset-0 z-50 overflow-hidden select-none">
      {/* Left Massive Steel Gate */}
      <div
        className={`absolute inset-y-0 left-0 w-1/2 transition-transform ${timing}`}
        style={{ transform: isClosed ? 'translateX(0%)' : 'translateX(-100%)' }}
      >
        <GatePanel side="left" />
      </div>

      {/* Right Massive Steel Gate */}
      <div
        className={`absolute inset-y-0 right-0 w-1/2 transition-transform ${timing}`}
        style={{ transform: isClosed ? 'translateX(0%)' : 'translateX(100%)' }}
      >
        <GatePanel side="right" />
      </div>

      {/* Center Lock Plate (visible once slammed shut, fades as gates open) */}
      <div
        className={`pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-150 ${
          phase === 'closed' ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <div className="plate-heavy flex flex-col items-center gap-2 px-6 py-3.5 sm:px-8 sm:py-4">
          <div className="font-arcade text-lg sm:text-2xl font-black italic uppercase tracking-[0.16em] text-[#FFB020] text-ink-sm">
            DEPLOYING ARENA
          </div>
          <div className="h-2 w-40 sm:w-52 overflow-hidden rounded-[2px] border-2 border-[#090D16] bg-[#0B101A]">
            <div
              className="h-full bg-[#18E6FF] transition-all duration-[460ms] ease-out"
              style={{ width: phase === 'closed' ? '100%' : '0%' }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
