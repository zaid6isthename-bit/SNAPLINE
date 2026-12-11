import { useEffect, useRef, useState } from 'react';
import type { GatePhase } from '@/core/EventBus';
import { GameManager } from '@/core/GameManager';
import type { HudSnapshot, InputStatus, RunResultSnapshot, SaveData } from '@/core/types';
import type { MatchEndedData, RoomSnapshot } from '@/multiplayer/MultiplayerClient';
import { HUD } from '@/ui/HUD';
import { LoadingGate } from '@/ui/LoadingGate';
import { MainMenu } from '@/ui/MainMenu';
import { enterFullscreenAndLockLandscape, MobileLandscapeGuard } from '@/ui/MobileLandscapeGuard';
import { PauseMenu } from '@/ui/PauseMenu';
import { ResultsUI } from '@/ui/ResultsUI';
import { TetherWarsVictory } from '@/ui/TetherWarsVictory';

const DEFAULT_INPUT: InputStatus = {
  device: 'mouse',
  gamepadConnected: false,
  gamepadBrand: 'xbox',
  gamepadName: '',
};

export function App() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [manager, setManager] = useState<GameManager | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [result, setResult] = useState<RunResultSnapshot | null>(null);
  const [save, setSave] = useState<SaveData | null>(null);
  const [input, setInput] = useState<InputStatus>(DEFAULT_INPUT);
  const [lobby, setLobby] = useState<RoomSnapshot | null>(null);
  const [matchEnded, setMatchEnded] = useState<MatchEndedData | null>(null);
  const [gatePhase, setGatePhase] = useState<GatePhase>('idle');
  const [bootError, setBootError] = useState<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let cancelled = false;
    const gm = new GameManager();
    const unsubHud = gm.bus.on('hud', setHud);
    const unsubResults = gm.bus.on('results', setResult);
    const unsubSave = gm.bus.on('save', setSave);
    const unsubInput = gm.bus.on('input', setInput);
    const unsubGate = gm.bus.on('gate', setGatePhase);
    const unsubLobby = gm.bus.on('lobby', setLobby);
    const unsubMatchEnded = gm.bus.on('matchEnded', setMatchEnded);

    setSave(gm.save.getData());
    setManager(gm);

    const isTouchMobile =
      (window.matchMedia?.('(pointer: coarse)').matches ?? false) ||
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

    // Attempt fullscreen (and landscape lock on mobile) immediately on load, and on first user gesture
    void enterFullscreenAndLockLandscape(isTouchMobile);
    const onFirstGesture = () => {
      void enterFullscreenAndLockLandscape(isTouchMobile);
    };
    window.addEventListener('pointerdown', onFirstGesture, { once: true, passive: true });
    window.addEventListener('keydown', onFirstGesture, { once: true, passive: true });

    gm.mount(el).catch((err: unknown) => {
      console.error('SNAPLINE failed to start', err);
      if (!cancelled) setBootError('WebGL or WebAssembly is unavailable in this browser.');
    });

    return () => {
      cancelled = true;
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
      unsubHud();
      unsubResults();
      unsubSave();
      unsubInput();
      unsubGate();
      unsubLobby();
      unsubMatchEnded();
      gm.destroy();
      setManager(null);
    };
  }, []);

  const phase = hud?.phase ?? 'menu';

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-[#0B101B]">
      {/* Full-viewport Three.js WebGL game world (decoupled from React render loop) */}
      <div
        ref={containerRef}
        className={`h-full w-full ${input.device === 'gamepad' && phase === 'playing' ? 'cursor-none' : 'cursor-crosshair'}`}
        onContextMenu={(e) => e.preventDefault()}
      />

      {bootError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B101B] p-6 text-center">
          <div className="plate-heavy max-w-md overflow-hidden">
            <div className="hazard-stripe-coral h-2.5 w-full border-b-2 border-[#090D16]" />
            <div className="p-6">
              <div className="font-arcade text-2xl font-black uppercase tracking-wider text-[#F23E5C]">
                Unable to start
              </div>
              <p className="mt-2 text-sm text-[#C4CCD9]">{bootError}</p>
            </div>
          </div>
        </div>
      )}

      {manager && save && phase === 'menu' && (
        <MainMenu manager={manager} save={save} input={input} lobby={lobby} />
      )}
      {manager && save && hud && phase === 'playing' && !matchEnded && (
        <HUD manager={manager} hud={hud} save={save} lobby={lobby} />
      )}
      {manager && matchEnded && <TetherWarsVictory manager={manager} data={matchEnded} />}
      {manager && save && phase === 'paused' && (
        <PauseMenu manager={manager} save={save} input={input} />
      )}
      {manager && result && phase === 'results' && (
        <ResultsUI manager={manager} result={result} input={input} />
      )}
      <LoadingGate phase={gatePhase} />
      <MobileLandscapeGuard />
    </div>
  );
}

export default App;
