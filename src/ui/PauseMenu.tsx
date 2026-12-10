import { useEffect, useRef, useState } from 'react';
import { Home, Play, RotateCcw } from 'lucide-react';
import type { GameManager } from '@/core/GameManager';
import type { InputStatus, PadNavAction, SaveData } from '@/core/types';
import { ArcadeSlider } from '@/ui/ArcadeControls';
import { KeyCap, PadGlyph } from '@/ui/InputGlyph';

interface PauseMenuProps {
  manager: GameManager;
  save: SaveData;
  input: InputStatus;
}

export function PauseMenu({ manager, save, input }: PauseMenuProps) {
  const [focusIdx, setFocusIdx] = useState(0); // 0: Resume, 1: Restart, 2: Menu, 3: SFX, 4: Music
  const isPad = input.device === 'gamepad';
  const brand = input.gamepadBrand;

  const ref = useRef({ focusIdx, save });
  ref.current = { focusIdx, save };

  useEffect(() => {
    return manager.bus.on('padNav', (act: PadNavAction) => {
      const { focusIdx: idx, save: s } = ref.current;
      if (act === 'cancel' || act === 'start') {
        manager.togglePause();
        return;
      }
      if (act === 'down') {
        setFocusIdx((idx + 1) % 5);
        return;
      }
      if (act === 'up') {
        setFocusIdx((idx + 4) % 5);
        return;
      }
      if (act === 'left' || act === 'right') {
        const d = act === 'right' ? 0.05 : -0.05;
        if (idx === 3) {
          manager.updateSettings({
            sfxVolume: Number(Math.max(0, Math.min(1, s.settings.sfxVolume + d)).toFixed(2)),
          });
        } else if (idx === 4) {
          manager.updateSettings({
            musicVolume: Number(Math.max(0, Math.min(1, s.settings.musicVolume + d)).toFixed(2)),
          });
        }
        return;
      }
      if (act === 'confirm') {
        if (idx === 0) manager.togglePause();
        else if (idx === 1) manager.restartGame();
        else if (idx === 2) manager.returnToMenu();
      }
    });
  }, [manager]);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#060911]/72 p-4">
      <div className="plate-heavy w-full max-w-sm overflow-hidden">
        <div className="hazard-stripe h-3 w-full border-b-2 border-[#090D16]" />

        <div className="p-5 sm:p-6">
          <div className="text-center">
            <span className="inline-block skew-hud border-2 border-[#090D16] bg-[#111722] px-2.5 py-0.5 font-mono-num text-[10px] font-bold uppercase tracking-widest text-[#FFB020]">
              <span className="unskew-hud inline-block">WORKSHOP HALT</span>
            </span>
            <h2 className="mt-1 font-arcade text-5xl font-black italic uppercase leading-none tracking-[0.08em] text-[#F4F1EA] text-ink-shadow">
              PAUSED
            </h2>
          </div>

          <div className="mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => manager.togglePause()}
              className={`btn-arcade btn-amber flex items-center justify-center gap-2 py-2.5 text-xl font-black italic ${
                isPad && focusIdx === 0 ? 'pad-focus' : ''
              }`}
            >
              <Play className="h-5 w-5 fill-current" aria-hidden="true" />
              <span>Resume</span>
              {isPad && focusIdx === 0 && <PadGlyph button="A" brand={brand} size="xs" />}
            </button>
            <button
              type="button"
              onClick={() => manager.restartGame()}
              className={`btn-arcade btn-steel flex items-center justify-center gap-2 py-2 text-lg font-extrabold ${
                isPad && focusIdx === 1 ? 'pad-focus' : ''
              }`}
            >
              <RotateCcw className="h-4 w-4 text-[#FFB020]" aria-hidden="true" />
              <span>Restart</span>
            </button>
            <button
              type="button"
              onClick={() => manager.returnToMenu()}
              className={`btn-arcade btn-steel flex items-center justify-center gap-2 py-2 text-lg font-extrabold text-[#CBD2DF] ${
                isPad && focusIdx === 2 ? 'pad-focus' : ''
              }`}
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              <span>Main Menu</span>
            </button>
          </div>

          <div className="mt-5 space-y-2 border-t-2 border-[#090D16] pt-4">
            <ArcadeSlider
              label="SFX"
              value={save.settings.sfxVolume}
              segments={10}
              color="#FFB020"
              focused={isPad && focusIdx === 3}
              onChange={(v) => manager.updateSettings({ sfxVolume: v })}
            />
            <ArcadeSlider
              label="Music"
              value={save.settings.musicVolume}
              segments={10}
              color="#18E6FF"
              focused={isPad && focusIdx === 4}
              onChange={(v) => manager.updateSettings({ musicVolume: v })}
            />
          </div>

          {/* Adaptive key/controller legend */}
          <div className="mt-4 plate-recess flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 px-2.5 py-2 text-[10px] font-bold uppercase text-[#C4CCD9]">
            {isPad ? (
              <>
                <span className="inline-flex items-center gap-1">
                  <PadGlyph button="LS" brand={brand} size="xs" /> Move
                </span>
                <span className="inline-flex items-center gap-1">
                  <PadGlyph button="RS" brand={brand} size="xs" /> Aim
                </span>
                <span className="inline-flex items-center gap-1">
                  <PadGlyph button="RT" brand={brand} size="xs" /> Link
                </span>
                <span className="inline-flex items-center gap-1">
                  <PadGlyph button="LT" brand={brand} size="xs" /> Dash
                </span>
                <span className="inline-flex items-center gap-1">
                  <PadGlyph button="B" brand={brand} size="xs" /> Cut
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1">
                  <KeyCap label="WASD" size="xs" /> Move
                </span>
                <span className="inline-flex items-center gap-1">
                  <KeyCap label="LMB" size="xs" /> Link
                </span>
                <span className="inline-flex items-center gap-1">
                  <KeyCap label="Q" size="xs" /> Rope
                </span>
                <span className="inline-flex items-center gap-1">
                  <KeyCap label="E" size="xs" /> Cut
                </span>
                <span className="inline-flex items-center gap-1">
                  <KeyCap label="SPC" size="xs" /> Dash
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
