import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Heart, Home, RotateCcw, Trophy, Zap } from 'lucide-react';
import { ARENA_ORDER, ARENAS } from '@/config/arenas';
import type { GameManager } from '@/core/GameManager';
import type { InputStatus, PadNavAction, RunResultSnapshot } from '@/core/types';
import { PadGlyph } from '@/ui/InputGlyph';
import { ReplayCanvas } from '@/ui/ReplayCanvas';

interface ResultsUIProps {
  manager: GameManager;
  result: RunResultSnapshot;
  input: InputStatus;
}

type ActionKey = 'primary' | 'revive' | 'doubleXp' | 'menu';

export function ResultsUI({ manager, result, input }: ResultsUIProps) {
  const arena = ARENAS[result.arenaId] ?? ARENAS[ARENA_ORDER[0]];
  const isPad = input.device === 'gamepad';
  const brand = input.gamepadBrand;
  const isNextTrial = result.mode === 'puzzle' && result.victory && !!result.hasNextPuzzle;

  const actions = useMemo<ActionKey[]>(() => {
    const list: ActionKey[] = ['primary'];
    if (result.canRevive) list.push('revive');
    if (result.canDoubleXp && !result.doubleXpClaimed) list.push('doubleXp');
    list.push('menu');
    return list;
  }, [result.canRevive, result.canDoubleXp, result.doubleXpClaimed]);

  const [focusIdx, setFocusIdx] = useState(0);
  const clampedIdx = Math.min(focusIdx, actions.length - 1);

  const ref = useRef({ actions, clampedIdx, isNextTrial, result });
  ref.current = { actions, clampedIdx, isNextTrial, result };

  useEffect(() => {
    const runAction = (key: ActionKey) => {
      if (key === 'primary') {
        if (ref.current.isNextTrial) manager.nextPuzzle();
        else manager.restartGame();
      } else if (key === 'revive') {
        manager.revivePlayer();
      } else if (key === 'doubleXp') {
        manager.claimDoubleXp();
      } else {
        manager.returnToMenu();
      }
    };

    return manager.bus.on('padNav', (act: PadNavAction) => {
      const { actions: list, clampedIdx: idx, result: r } = ref.current;
      if (act === 'right' || act === 'down') {
        setFocusIdx((idx + 1) % list.length);
      } else if (act === 'left' || act === 'up') {
        setFocusIdx((idx - 1 + list.length) % list.length);
      } else if (act === 'confirm') {
        runAction(list[idx]);
      } else if (act === 'start') {
        runAction('primary');
      } else if (act === 'cancel') {
        manager.returnToMenu();
      } else if (act === 'x' && r.canRevive) {
        manager.revivePlayer();
      } else if (act === 'y' && r.canDoubleXp && !r.doubleXpClaimed) {
        manager.claimDoubleXp();
      }
    });
  }, [manager]);

  const xpRatio = Math.max(
    0,
    Math.min(1, (result.totalXp - result.prevRankXp) / Math.max(1, result.nextRankXp - result.prevRankXp))
  );
  const xpSegs = 12;
  const xpFilled = Math.round(xpRatio * xpSegs);

  const rows = [
    { label: 'Eliminations', val: result.breakdown.eliminations },
    { label: 'Chain reactions', val: result.breakdown.chainReactions },
    { label: 'Object impacts', val: result.breakdown.objectCollisions },
    { label: 'Hazard kills', val: result.breakdown.environmentalKills },
    { label: 'Waves cleared', val: result.breakdown.wavesSurvived },
    { label: 'Combo bonus', val: result.breakdown.creativeBonus },
  ];

  const focusedKey = isPad ? actions[clampedIdx] : null;

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#060911]/78 p-3 sm:p-5">
      <div className="plate-heavy flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden">
        <div
          className={`${result.victory ? 'hazard-stripe-lime' : 'hazard-stripe-coral'} h-3 w-full border-b-2 border-[#090D16]`}
        />

        <div className="snap-scroll overflow-y-auto p-4 sm:p-6">
          {/* Header: Big Arcade Score + Tilted Rubber-Stamp NEW BEST + Combo Badge */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#090D16] pb-3.5">
            <div>
              <div className="flex items-center gap-2">
                <span className="skew-hud border-2 border-[#090D16] bg-[#111722] px-2 py-0.5 font-mono-num text-[10px] font-extrabold uppercase text-[#B4BCCB]">
                  <span className="unskew-hud inline-block">{arena.name}</span>
                </span>
                <span
                  className={`skew-hud border-2 border-[#090D16] px-2 py-0.5 font-arcade text-xs font-black uppercase ${
                    result.victory ? 'bg-[#2ED573] text-[#071A0F]' : 'bg-[#F23E5C] text-white'
                  }`}
                >
                  <span className="unskew-hud inline-block">
                    {result.victory ? 'TRIAL CLEARED' : 'WRECKED'}
                  </span>
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-3">
                <span className="font-arcade text-5xl sm:text-6xl font-black italic leading-none tracking-wide text-[#F4F1EA] text-ink-shadow">
                  {result.score.toLocaleString()}
                </span>
                {result.isNewBest && (
                  <span className="-rotate-6 inline-flex items-center gap-1 rounded-[3px] border-2 border-[#090D16] bg-[#FFB020] px-2 py-0.5 font-arcade text-sm font-black uppercase tracking-wider text-[#090D16] shadow-[3px_3px_0_#090D16]">
                    <Trophy className="h-3.5 w-3.5" aria-hidden="true" /> NEW BEST!
                  </span>
                )}
              </div>
            </div>

            {/* Stamped Combo Plaque */}
            <div className="plate-recess skew-hud flex flex-col items-end px-3.5 py-2">
              <div className="unskew-hud text-right">
                <div className="font-mono-num text-[9px] font-bold uppercase tracking-wider text-[#9AA6BA]">
                  PEAK COMBO
                </div>
                <div className="font-arcade text-3xl font-black italic leading-none text-[#FFB020]">
                  ×{result.bestCombo}
                </div>
                <div className="mt-0.5 font-arcade text-xs font-black uppercase tracking-wider text-[#18E6FF]">
                  {result.bestComboTitle}
                </div>
              </div>
            </div>
          </div>

          {/* Two-column body: Arena Cam Replay + Demolition Tally Ledger */}
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex flex-col gap-2.5">
              {result.replay ? (
                <ReplayCanvas clip={result.replay} />
              ) : (
                <div className="plate-recess flex h-[180px] items-center justify-center font-mono-num text-xs font-bold uppercase tracking-widest text-[#6B768B]">
                  NO TAPE RECORDED
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="plate-recess py-2 px-1">
                  <div className="font-arcade text-2xl font-black leading-none text-[#F4F1EA]">
                    {result.mode === 'survival' ? result.wavesSurvived : result.tethersCreated}
                  </div>
                  <div className="mt-0.5 font-mono-num text-[9px] font-bold uppercase text-[#9AA6BA]">
                    {result.mode === 'survival' ? 'WAVE' : 'ROPES'}
                  </div>
                </div>
                <div className="plate-recess py-2 px-1">
                  <div className="font-arcade text-2xl font-black leading-none text-[#F23E5C]">
                    {result.enemiesEliminated}
                  </div>
                  <div className="mt-0.5 font-mono-num text-[9px] font-bold uppercase text-[#9AA6BA]">
                    BOT KOs
                  </div>
                </div>
                <div className="plate-recess py-2 px-1">
                  <div className="font-arcade text-2xl font-black leading-none text-[#18E6FF]">
                    {result.objectsUsed}
                  </div>
                  <div className="mt-0.5 font-mono-num text-[9px] font-bold uppercase text-[#9AA6BA]">
                    PROPS
                  </div>
                </div>
              </div>
            </div>

            {/* Demolition Tally Ledger */}
            <div className="plate-recess flex flex-col justify-between p-3.5">
              <div>
                <div className="mb-2 border-b-2 border-dashed border-[#2C384D] pb-1 font-arcade text-sm font-black uppercase tracking-[0.14em] text-[#FFB020]">
                  // Damage Tally
                </div>
                <div className="space-y-1.5 text-xs">
                  {rows.map((r) => (
                    <div key={r.label} className="flex items-baseline gap-2">
                      <span className="font-bold uppercase tracking-wide text-[#C4CCD9] shrink-0">
                        {r.label}
                      </span>
                      <span className="flex-1 border-b border-dotted border-[#344259]" />
                      <span className="font-mono-num font-extrabold text-[#F4F1EA] shrink-0">
                        {r.val.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Segmented Rank XP Gauge */}
              <div className="mt-4 border-t-2 border-dashed border-[#2C384D] pt-2.5">
                <div className="flex items-baseline justify-between">
                  <span className="font-arcade text-sm font-black uppercase text-[#F4F1EA]">
                    LVL {result.rankAfter} · {result.rankTitle}
                  </span>
                  <span className="font-mono-num text-xs font-extrabold text-[#FFB020]">
                    +{result.xpEarned} XP
                  </span>
                </div>
                <div className="mt-1.5 flex gap-[3px] rounded-[2px] border border-[#090D16] bg-[#090D16] p-[2px]">
                  {Array.from({ length: xpSegs }).map((_, i) => (
                    <span
                      key={i}
                      className="h-2.5 flex-1 rounded-[1px] transition-colors"
                      style={{ backgroundColor: i < xpFilled ? '#18E6FF' : '#1E2738' }}
                    />
                  ))}
                </div>
                {result.newlyUnlocked.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {result.newlyUnlocked.map((u) => (
                      <span
                        key={u}
                        className="skew-hud border-2 border-[#090D16] bg-[#2ED573] px-2 py-0.5 font-arcade text-xs font-black uppercase text-[#071A0F]"
                      >
                        <span className="unskew-hud inline-block">NEW: {u}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Action Row — Dominant chunky arcade trigger */}
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            {isNextTrial ? (
              <button
                type="button"
                onClick={() => manager.nextPuzzle()}
                className={`btn-arcade btn-amber flex flex-1 min-w-[180px] items-center justify-center gap-2.5 py-3 text-2xl font-black italic ${
                  focusedKey === 'primary' ? 'pad-focus' : ''
                }`}
              >
                <span>Next Trial</span>
                <ArrowRight className="h-5 w-5" strokeWidth={3} aria-hidden="true" />
                {isPad && <PadGlyph button="A" brand={brand} size="sm" />}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => manager.restartGame()}
                className={`btn-arcade btn-amber flex flex-1 min-w-[180px] items-center justify-center gap-2.5 py-3 text-2xl font-black italic ${
                  focusedKey === 'primary' ? 'pad-focus' : ''
                }`}
              >
                <RotateCcw className="h-5 w-5" strokeWidth={3} aria-hidden="true" />
                <span>Play Again</span>
                {isPad && <PadGlyph button="A" brand={brand} size="sm" />}
              </button>
            )}

            {result.canRevive && (
              <button
                type="button"
                onClick={() => manager.revivePlayer()}
                className={`btn-arcade btn-lime flex items-center justify-center gap-1.5 px-4 py-3 text-lg font-black ${
                  focusedKey === 'revive' ? 'pad-focus' : ''
                }`}
              >
                <Heart className="h-4 w-4 fill-current" aria-hidden="true" />
                <span>Revive</span>
                {isPad && <PadGlyph button="X" brand={brand} size="xs" />}
              </button>
            )}

            {result.canDoubleXp && !result.doubleXpClaimed && (
              <button
                type="button"
                onClick={() => manager.claimDoubleXp()}
                className={`btn-arcade btn-cyan flex items-center justify-center gap-1.5 px-4 py-3 text-lg font-black ${
                  focusedKey === 'doubleXp' ? 'pad-focus' : ''
                }`}
              >
                <Zap className="h-4 w-4 fill-current" aria-hidden="true" />
                <span>2× XP</span>
                {isPad && <PadGlyph button="Y" brand={brand} size="xs" />}
              </button>
            )}

            <button
              type="button"
              onClick={() => manager.returnToMenu()}
              className={`btn-arcade btn-steel flex items-center justify-center gap-1.5 px-4 py-3 text-lg font-extrabold ${
                focusedKey === 'menu' ? 'pad-focus' : ''
              }`}
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              <span>Menu</span>
              {isPad && <PadGlyph button="B" brand={brand} size="xs" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
