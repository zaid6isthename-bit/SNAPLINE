import { useEffect, useState } from 'react';

type LockableOrientation = ScreenOrientation & {
  lock?: (orientation: 'landscape' | 'landscape-primary' | 'landscape-secondary' | 'portrait' | 'any') => Promise<void>;
};

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

function detectMobileTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const mobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  return coarsePointer || mobileUa;
}

function isPortraitViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerHeight > window.innerWidth;
}

export async function enterFullscreenAndLockLandscape(lockLandscape: boolean): Promise<void> {
  const root = document.documentElement as FullscreenElement;

  if (!document.fullscreenElement) {
    try {
      if (root.requestFullscreen) {
        await root.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
      } else if (root.webkitRequestFullscreen) {
        await root.webkitRequestFullscreen();
      }
    } catch {
      // Ignore fullscreen restrictions (e.g. before user gesture or unsupported on iOS Safari)
    }
  }

  if (lockLandscape) {
    try {
      const orientation = screen.orientation as LockableOrientation | undefined;
      if (orientation?.lock) {
        await orientation.lock('landscape');
      }
    } catch {
      // Ignore if browser does not allow orientation lock
    }
  }
}

export function MobileLandscapeGuard() {
  const [isMobile, setIsMobile] = useState<boolean>(() => detectMobileTouchDevice());
  const [isPortrait, setIsPortrait] = useState<boolean>(() => isPortraitViewport());

  useEffect(() => {
    const update = () => {
      setIsMobile(detectMobileTouchDevice());
      setIsPortrait(isPortraitViewport());
    };

    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  useEffect(() => {
    if (!isMobile) return;

    const ensureMobileFullscreenLandscape = () => {
      if (!document.fullscreenElement) {
        void enterFullscreenAndLockLandscape(true);
      } else {
        const orientation = screen.orientation as LockableOrientation | undefined;
        if (orientation?.lock) {
          void orientation.lock('landscape').catch(() => {});
        }
      }
    };

    window.addEventListener('pointerdown', ensureMobileFullscreenLandscape, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', ensureMobileFullscreenLandscape);
    };
  }, [isMobile]);

  if (!isMobile || !isPortrait) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-[#0B101B]/96 p-5 text-center backdrop-blur-md pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Landscape mode required"
    >
      <div className="plate-heavy w-full max-w-sm overflow-hidden">
        <div className="hazard-stripe h-2.5 w-full border-b-2 border-[#090D16]" />
        <div className="flex flex-col items-center p-6">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-xl border-2 border-[#3E648F] bg-[#162238] text-[#1CE6D8] shadow-inner">
            <svg
              viewBox="0 0 24 24"
              className="h-9 w-9 animate-pulse"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="2" y="7" width="20" height="10" rx="2" />
              <path d="M18 11v2" />
              <path d="M7 4l-2 2 2 2" />
              <path d="M17 20l2-2-2-2" />
            </svg>
          </div>
          <h2 className="font-arcade text-2xl font-black uppercase tracking-wider text-[#F4F1EA]">
            Landscape Mode Only
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#C4CCD9]">
            Rotate your phone sideways to play SNAPLINE in fullscreen landscape.
          </p>
          <button
            type="button"
            onClick={() => void enterFullscreenAndLockLandscape(true)}
            className="btn-cta mt-5 w-full px-4 py-3 text-sm font-black uppercase tracking-wider"
          >
            Enter Fullscreen Landscape
          </button>
        </div>
      </div>
    </div>
  );
}
