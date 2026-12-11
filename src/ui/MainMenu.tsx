import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Flame,
  Lock,
  Map as MapIcon,
  Play,
  Puzzle,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import { ARENA_ORDER, ARENAS } from '@/config/arenas';
import { PLAYER_SKINS } from '@/config/constants';
import { PUZZLES } from '@/config/puzzles';
import type { GameManager } from '@/core/GameManager';
import type { ArenaId, GameMode, InputStatus, PadNavAction, SaveData } from '@/core/types';
import type { RoomSnapshot } from '@/multiplayer/MultiplayerClient';
import { TETHER_ORDER, TETHER_TYPES } from '@/tether/TetherTypes';
import { ArcadeSlider, ArcadeToggle } from '@/ui/ArcadeControls';
import { IconGamepad, IconGear, IconSpool, SnaplineLogo, TetherIcon } from '@/ui/GameIcons';
import { KeyCap, PadGlyph } from '@/ui/InputGlyph';
import { MultiplayerLobby } from '@/ui/MultiplayerLobby';
import previewConstruction from '@/assets/arenas/construction.jpg';
import previewKineticSpire from '@/assets/arenas/kinetic_spire.jpg';
import previewMagnetBallPit from '@/assets/arenas/magnet_ball_pit.jpg';
import previewNeonLab from '@/assets/arenas/neon_lab.jpg';
import previewPendulumPromenade from '@/assets/arenas/pendulum_promenade.jpg';
import previewPressureCooker from '@/assets/arenas/pressure_cooker.jpg';
import previewScrapyard from '@/assets/arenas/scrapyard.jpg';
import previewShatterBridge from '@/assets/arenas/shatter_bridge_archipelago.jpg';

const ARENA_PREVIEWS: Record<ArenaId, string> = {
  scrapyard: previewScrapyard,
  neon_lab: previewNeonLab,
  construction: previewConstruction,
  kinetic_spire: previewKineticSpire,
  magnet_ball_pit: previewMagnetBallPit,
  shatter_bridge_archipelago: previewShatterBridge,
  pressure_cooker: previewPressureCooker,
  pendulum_promenade: previewPendulumPromenade,
};

interface MainMenuProps {
  manager: GameManager;
  save: SaveData;
  input: InputStatus;
  lobby: RoomSnapshot | null;
}

type DrawerType = null | 'collection' | 'settings' | 'howto' | 'maps' | 'multiplayer' | 'playmode';
type MenuRow = 'play' | 'mode' | 'actions' | 'stage';

const MODES: GameMode[] = ['survival', 'puzzle', 'sandbox'];
const MENU_ROWS: MenuRow[] = ['play', 'mode', 'actions', 'stage'];

// Visual 1..5 arcade stat ratings derived from the real TetherTypes physics
const TETHER_STATS: Record<string, { pull: number; tough: number; bounce: number }> = {
  standard: { pull: 3, tough: 3, bounce: 2 },
  bouncy: { pull: 4, tough: 4, bounce: 5 },
  magnetic: { pull: 5, tough: 3, bounce: 2 },
  chain: { pull: 5, tough: 5, bounce: 1 },
  volatile: { pull: 4, tough: 2, bounce: 3 },
};

function StatPips({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="flex items-center gap-1">
      <span className="font-mono-num text-[9px] font-bold uppercase text-[#9AA6BA]">{label}</span>
      <span className="inline-flex gap-[2px]">
        {[1, 2, 3, 4, 5].map((n) => (
          <span
            key={n}
            className="h-2 w-2 rounded-[1px] border border-[#090D16]"
            style={{ backgroundColor: n <= value ? color : '#1F2838' }}
          />
        ))}
      </span>
    </div>
  );
}

export function MainMenu({ manager, save, input, lobby }: MainMenuProps) {
  const [mode, setMode] = useState<GameMode>('survival');
  const [playScope, setPlayScope] = useState<'solo' | 'multiplayer'>('solo');
  const [puzzleIdx, setPuzzleIdx] = useState(0);
  const [drawer, setDrawer] = useState<DrawerType>(null);
  const [controlsTab, setControlsTab] = useState<'pad' | 'kbm'>(
    input.gamepadConnected ? 'pad' : 'kbm'
  );

  // Gamepad focus state
  const [focusRow, setFocusRow] = useState<MenuRow>('play');
  const [actionCol, setActionCol] = useState<number>(0); // 0 = Gear, 1 = Options, 2 = Mute
  const [gearIdx, setGearIdx] = useState<number>(0); // 0..4 tethers, 5..8 skins
  const [settingIdx, setSettingIdx] = useState<number>(0); // 0..6 settings rows

  const isPad = input.device === 'gamepad';
  const brand = input.gamepadBrand;

  const rankInfo = manager.save.getRankInfo(save.xp);
  const xpRatio = Math.max(
    0,
    Math.min(1, (save.xp - rankInfo.prevXp) / Math.max(1, rankInfo.nextXp - rankInfo.prevXp))
  );
  const selectedArena = save.selectedArena;

  // Keep latest state inside ref for stable EventBus listener
  const stateRef = useRef({
    mode,
    puzzleIdx,
    drawer,
    focusRow,
    actionCol,
    gearIdx,
    settingIdx,
    selectedArena,
    save,
    rank: rankInfo.rank,
  });
  stateRef.current = {
    mode,
    puzzleIdx,
    drawer,
    focusRow,
    actionCol,
    gearIdx,
    settingIdx,
    selectedArena,
    save,
    rank: rankInfo.rank,
  };

  useEffect(() => {
    if (input.gamepadConnected && input.device === 'gamepad') {
      setControlsTab('pad');
    }
  }, [input.gamepadConnected, input.device]);

  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') setDrawer(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer]);

  // Auto-scroll focused item into view when browsing drawers with a controller
  useEffect(() => {
    if (!drawer || !isPad) return;
    const el = document.querySelector('[data-pad-active="true"]');
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [drawer, isPad, gearIdx, settingIdx]);

  useEffect(() => {
    const handleNav = (act: PadNavAction) => {
      const s = stateRef.current;

      // Inside Maps drawer
      if (s.drawer === 'maps') {
        if (act === 'cancel' || act === 'x' || act === 'y') {
          setDrawer(null);
          return;
        }
        const idx = ARENA_ORDER.indexOf(s.selectedArena);
        if (act === 'right' || act === 'down') {
          const next = ARENA_ORDER[(idx + 1) % ARENA_ORDER.length];
          manager.previewArena(next);
        } else if (act === 'left' || act === 'up') {
          const prev = ARENA_ORDER[(idx - 1 + ARENA_ORDER.length) % ARENA_ORDER.length];
          manager.previewArena(prev);
        } else if (act === 'confirm') {
          setDrawer(null);
        }
        return;
      }

      // Inside How to Play drawer
      if (s.drawer === 'howto') {
        if (act === 'cancel' || act === 'confirm' || act === 'x' || act === 'y') {
          setDrawer(null);
        }
        return;
      }

      // Inside Gear (Tethers & Suits) drawer
      if (s.drawer === 'collection') {
        const totalItems = TETHER_ORDER.length + PLAYER_SKINS.length;
        if (act === 'cancel' || act === 'x') {
          setDrawer(null);
          return;
        }
        if (act === 'down' || act === 'right') {
          setGearIdx((prev) => (prev + 1) % totalItems);
        } else if (act === 'up' || act === 'left') {
          setGearIdx((prev) => (prev - 1 + totalItems) % totalItems);
        } else if (act === 'confirm') {
          if (s.gearIdx < TETHER_ORDER.length) {
            const id = TETHER_ORDER[s.gearIdx];
            if (s.rank >= TETHER_TYPES[id].unlockRank) {
              manager.selectDefaultTether(id);
            } else {
              manager.audio.playReject();
            }
          } else {
            const skin = PLAYER_SKINS[s.gearIdx - TETHER_ORDER.length];
            if (skin && s.rank >= skin.unlockRank) {
              manager.selectSkin(skin.id);
            } else {
              manager.audio.playReject();
            }
          }
        }
        return;
      }

      // Inside Options (Settings) drawer
      if (s.drawer === 'settings') {
        const numRows = 7; // 0: mute, 1: sfx, 2: music, 3: shake, 4: rumble, 5: deadzone, 6: lowParticles
        if (act === 'cancel' || act === 'y') {
          setDrawer(null);
          return;
        }
        if (act === 'lb' || act === 'rb') {
          setControlsTab((prev) => (prev === 'pad' ? 'kbm' : 'pad'));
          manager.playUiTick();
          return;
        }
        if (act === 'down') {
          setSettingIdx((prev) => (prev + 1) % numRows);
          return;
        }
        if (act === 'up') {
          setSettingIdx((prev) => (prev - 1 + numRows) % numRows);
          return;
        }
        const st = s.save.settings;
        const stepDir = act === 'right' ? 1 : act === 'left' ? -1 : 0;
        if (s.settingIdx === 0 && (act === 'confirm' || stepDir !== 0)) {
          manager.updateSettings({ muted: !st.muted });
        } else if (s.settingIdx === 1 && stepDir !== 0) {
          manager.updateSettings({
            sfxVolume: Number(Math.max(0, Math.min(1, st.sfxVolume + stepDir * 0.05)).toFixed(2)),
          });
        } else if (s.settingIdx === 2 && stepDir !== 0) {
          manager.updateSettings({
            musicVolume: Number(Math.max(0, Math.min(1, st.musicVolume + stepDir * 0.05)).toFixed(2)),
          });
        } else if (s.settingIdx === 3 && (act === 'confirm' || stepDir !== 0)) {
          manager.updateSettings({ screenShake: !st.screenShake });
        } else if (s.settingIdx === 4 && (act === 'confirm' || stepDir !== 0)) {
          manager.updateSettings({ rumble: !st.rumble });
        } else if (s.settingIdx === 5 && stepDir !== 0) {
          manager.updateSettings({
            stickDeadzone: Number(
              Math.max(0.06, Math.min(0.36, st.stickDeadzone + stepDir * 0.02)).toFixed(2)
            ),
          });
        } else if (s.settingIdx === 6 && (act === 'confirm' || stepDir !== 0)) {
          manager.updateSettings({ lowParticles: !st.lowParticles });
        }
        return;
      }

      // Main Menu root
      if (act === 'start') {
        manager.startGame(s.mode, s.selectedArena, s.puzzleIdx);
        return;
      }
      if (act === 'x') {
        setGearIdx(0);
        setDrawer('collection');
        manager.playUiTick();
        return;
      }
      if (act === 'y') {
        setSettingIdx(0);
        setDrawer('settings');
        manager.playUiTick();
        return;
      }
      if (act === 'lb' || act === 'rb') {
        const dir = act === 'rb' ? 1 : -1;
        const idx = MODES.indexOf(s.mode);
        setMode(MODES[(idx + dir + MODES.length) % MODES.length]);
        manager.playUiTick();
        return;
      }

      if (act === 'down' || act === 'up') {
        const idx = MENU_ROWS.indexOf(s.focusRow);
        const next = MENU_ROWS[(idx + (act === 'down' ? 1 : -1) + MENU_ROWS.length) % MENU_ROWS.length];
        setFocusRow(next);
        return;
      }

      if (act === 'left' || act === 'right') {
        const dir = act === 'right' ? 1 : -1;
        if (s.focusRow === 'mode') {
          const idx = MODES.indexOf(s.mode);
          setMode(MODES[(idx + dir + MODES.length) % MODES.length]);
        } else if (s.focusRow === 'actions') {
          setActionCol((prev) => (prev + dir + 4) % 4);
        } else if (s.focusRow === 'stage') {
          if (s.mode === 'puzzle') {
            setPuzzleIdx((prev) => (prev + dir + PUZZLES.length) % PUZZLES.length);
          } else {
            const idx = ARENA_ORDER.indexOf(s.selectedArena);
            const nextArena = ARENA_ORDER[(idx + dir + ARENA_ORDER.length) % ARENA_ORDER.length];
            manager.previewArena(nextArena);
          }
        }
        return;
      }

      if (act === 'confirm') {
        if (s.focusRow === 'play') {
          manager.startGame(s.mode, s.selectedArena, s.puzzleIdx);
        } else if (s.focusRow === 'stage') {
          if (s.mode === 'puzzle') {
            manager.startGame(s.mode, s.selectedArena, s.puzzleIdx);
          } else {
            setDrawer('maps');
          }
        } else if (s.focusRow === 'mode') {
          const idx = MODES.indexOf(s.mode);
          setMode(MODES[(idx + 1) % MODES.length]);
          manager.playUiTick();
        } else if (s.focusRow === 'actions') {
          if (s.actionCol === 0) {
            setGearIdx(0);
            setDrawer('collection');
          } else if (s.actionCol === 1) {
            setSettingIdx(0);
            setDrawer('settings');
          } else if (s.actionCol === 2) {
            setDrawer('howto');
          } else {
            manager.toggleMute();
          }
        }
      }
    };

    return manager.bus.on('padNav', handleNav);
  }, [manager]);

  const handlePlay = () => {
    if (playScope === 'multiplayer') {
      setDrawer('multiplayer');
      return;
    }
    manager.startGame(mode, selectedArena, puzzleIdx);
  };

  const handleArenaPick = (id: ArenaId) => {
    manager.previewArena(id);
  };

  const xpSegments = 8;
  const filledXp = Math.round(xpRatio * xpSegments);

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-3.5 sm:p-6 landscape-compact-pad overflow-y-auto">
      {/* Subtle left vignette on desktop so bold left-anchored menu pops while keeping 3D arena bright */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'linear-gradient(95deg, rgba(8,12,22,0.72) 0%, rgba(8,12,22,0.34) 38%, rgba(8,12,22,0) 68%)',
        }}
      />

      {/* TOP BAR: Mechanic Rank Tag (left on mobile, right on desktop) & Quick Mute */}
      <div className="flex items-start justify-between gap-2">
        {/* Controller status stamp when connected */}
        <div className="flex items-center gap-2">
          {input.gamepadConnected && (
            <div className="plate-steel skew-hud inline-flex items-center gap-1.5 px-2.5 py-1">
              <span className="unskew-hud inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#2ED573] border border-[#090D16]" />
                <IconGamepad className="h-4 w-4 text-[#FFB020]" />
                <span className="font-arcade text-xs sm:text-sm font-extrabold uppercase tracking-wider text-[#F4F1EA]">
                  {input.gamepadName || 'PAD 1'}
                </span>
              </span>
            </div>
          )}
        </div>

        {/* Right: Riveted Rank Plate + Best Score + Mute Switch */}
        <div className="pointer-events-auto flex items-center gap-2">
          <div className="plate-steel flex items-stretch overflow-hidden">
            {/* Brass / Amber stamped rank box */}
            <div className="flex flex-col items-center justify-center border-r-2 border-[#090D16] bg-[#FFB020] px-2.5 py-1 text-[#090D16]">
              <span className="font-mono-num text-[8px] font-extrabold leading-none tracking-wider">
                LVL
              </span>
              <span className="font-arcade text-2xl font-black leading-none">{rankInfo.rank}</span>
            </div>
            <div className="flex flex-col justify-center px-2.5 sm:px-3 py-1.5 min-w-[112px]">
              <div className="font-arcade text-sm font-extrabold uppercase leading-tight tracking-wider text-[#F4F1EA]">
                {rankInfo.title}
              </div>
              <div className="mt-1 flex gap-[3px]">
                {Array.from({ length: xpSegments }).map((_, i) => (
                  <span
                    key={i}
                    className="h-1.5 flex-1 rounded-[1px] border border-[#090D16]"
                    style={{ backgroundColor: i < filledXp ? '#18E6FF' : '#0E1420' }}
                  />
                ))}
              </div>
            </div>
            {save.bestScore > 0 && (
              <div className="hidden sm:flex flex-col items-end justify-center border-l-2 border-[#090D16] bg-[#121926] px-3 py-1">
                <span className="inline-flex items-center gap-1 font-mono-num text-[9px] font-bold uppercase text-[#9AA6BA]">
                  <Trophy className="h-3 w-3 text-[#FFB020]" /> Best
                </span>
                <span className="font-arcade text-lg font-black leading-none text-[#FFD66B]">
                  {save.bestScore.toLocaleString()}
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => manager.toggleMute()}
            className={`btn-arcade btn-steel flex h-[44px] w-[44px] items-center justify-center ${
              isPad && !drawer && focusRow === 'actions' && actionCol === 3 ? 'pad-focus' : ''
            }`}
            aria-label={save.settings.muted ? 'Unmute' : 'Mute'}
            title={save.settings.muted ? 'Unmute' : 'Mute'}
          >
            {save.settings.muted ? (
              <VolumeX className="h-5 w-5 text-[#F23E5C]" />
            ) : (
              <Volume2 className="h-5 w-5 text-[#18E6FF]" />
            )}
          </button>
        </div>
      </div>

      {/* MAIN TITLE BLOCK — Left-anchored on desktop so the live 3D arena shines on the right */}
      <div className="my-auto flex flex-col items-center sm:items-start text-center sm:text-left sm:pl-2 md:pl-4 max-w-full sm:max-w-[460px] landscape-compact-logo">
        <SnaplineLogo />

        <p className="mt-2 font-arcade text-base sm:text-[17px] font-extrabold uppercase leading-snug tracking-[0.09em] text-[#F4F1EA] text-ink-sm landscape-compact-hide">
          Everything is connected.<br />
          <span className="text-[#FFD66B]">Everything can go wrong.</span>
        </p>

        {/* Primary chunky PLAY arcade trigger */}
        <button
          type="button"
          onClick={handlePlay}
          className={`pointer-events-auto btn-arcade btn-amber skew-hud mt-5 flex w-full max-w-[320px] items-center justify-between overflow-hidden px-6 py-3 sm:py-3.5 text-2xl sm:text-3xl font-black italic tracking-[0.08em] ${
            isPad && !drawer && focusRow === 'play' ? 'pad-focus' : ''
          }`}
        >
          <span className="unskew-hud inline-flex items-center gap-3">
            <Play className="h-6 w-6 sm:h-7 sm:w-7 fill-current" aria-hidden="true" />
            <span>{mode === 'puzzle' ? `PLAY TRIAL ${PUZZLES[puzzleIdx].number}` : 'PLAY'}</span>
          </span>
          {isPad ? (
            <span className="unskew-hud">
              <PadGlyph button="A" brand={brand} size="md" />
            </span>
          ) : (
            <span className="hazard-stripe -my-4 -mr-6 h-16 w-5 border-l-2 border-[#090D16]" aria-hidden="true" />
          )}
        </button>

        {/* Riveted Mode Selector Switch Bar */}
        <div
          className={`pointer-events-auto mt-3.5 flex w-full max-w-[320px] items-center gap-1.5 ${
            isPad && !drawer && focusRow === 'mode' ? 'pad-focus rounded-[5px]' : ''
          }`}
        >
          {isPad && <PadGlyph button="LB" brand={brand} size="xs" />}
          <div className="plate-recess grid flex-1 grid-cols-3 gap-1 p-1">
            {(
              [
                { id: 'survival', label: 'Survival', icon: Flame, color: '#18E6FF', ink: '#08121B' },
                { id: 'puzzle', label: 'Trials', icon: Puzzle, color: '#FFB020', ink: '#140E00' },
                { id: 'sandbox', label: 'Sandbox', icon: Wrench, color: '#B86BFF', ink: '#140822' },
              ] as const
            ).map((m) => {
              const Icon = m.icon;
              const active = mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setMode(m.id);
                    manager.playUiTick();
                  }}
                  className={`flex items-center justify-center gap-1 rounded-[3px] border-2 px-2 py-1.5 font-arcade text-sm font-extrabold uppercase tracking-wider transition cursor-pointer ${
                    active
                      ? 'border-[#090D16] shadow-[inset_0_1.5px_0_rgba(255,255,255,0.45)]'
                      : 'border-transparent bg-transparent text-[#B4BCCB] hover:bg-white/5 hover:text-[#F4F1EA]'
                  }`}
                  style={active ? { backgroundColor: m.color, color: m.ink } : undefined}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>
          {isPad && <PadGlyph button="RB" brand={brand} size="xs" />}
        </div>

        {/* Secondary Hardware Buttons: GEAR & OPTIONS */}
        <div className="pointer-events-auto mt-3 grid w-full max-w-[320px] grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setGearIdx(0);
              setDrawer('collection');
            }}
            className={`btn-arcade btn-steel flex items-center justify-center gap-2 px-3 py-2 text-base font-extrabold ${
              isPad && !drawer && focusRow === 'actions' && actionCol === 0 ? 'pad-focus' : ''
            }`}
          >
            <IconSpool className="h-4 w-4 text-[#FFB020]" />
            <span>Gear</span>
            {isPad && <PadGlyph button="X" brand={brand} size="xs" />}
          </button>

          <button
            type="button"
            onClick={() => {
              setSettingIdx(0);
              setDrawer('settings');
            }}
            className={`btn-arcade btn-steel flex items-center justify-center gap-2 px-3 py-2 text-base font-extrabold ${
              isPad && !drawer && focusRow === 'actions' && actionCol === 1 ? 'pad-focus' : ''
            }`}
          >
            <IconGear className="h-4 w-4 text-[#F4F1EA]" />
            <span>Options</span>
            {isPad && <PadGlyph button="Y" brand={brand} size="xs" />}
          </button>
        </div>

        {/* How to Play & Mode (Solo / Multiplayer) Buttons */}
        <div className="pointer-events-auto mt-2 grid w-full max-w-[320px] grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setDrawer('howto')}
            className={`btn-arcade btn-steel flex items-center justify-center gap-2 px-3 py-1.5 text-sm sm:text-base font-extrabold ${
              isPad && !drawer && focusRow === 'actions' && actionCol === 2 ? 'pad-focus' : ''
            }`}
          >
            <BookOpen className="h-4 w-4 text-[#18E6FF]" />
            <span>How to Play</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDrawer('playmode');
              manager.playUiTick();
            }}
            className={`btn-arcade flex items-center justify-center gap-2 px-3 py-1.5 text-sm sm:text-base font-extrabold ${
              playScope === 'multiplayer' ? 'btn-cyan' : 'btn-steel'
            }`}
          >
            <Users className="h-4 w-4 shrink-0" />
            <span>Mode</span>
            <span
              className={`rounded-[2px] border border-[#090D16] px-1.5 py-0.5 font-mono-num text-[9px] font-extrabold leading-none ${
                playScope === 'multiplayer'
                  ? 'bg-[#090D16] text-[#18E6FF]'
                  : 'bg-[#FFB020] text-[#090D16]'
              }`}
            >
              {playScope === 'multiplayer' ? 'MULTI' : 'SOLO'}
            </span>
          </button>
        </div>
      </div>

      {/* BOTTOM BAR: Stenciled Arena Bay Plates / Trial Job Cards + Console Legend */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5">
        {mode === 'puzzle' ? (
          <div
            className={`pointer-events-auto flex max-w-full flex-wrap items-center justify-center sm:justify-start gap-2 ${
              isPad && !drawer && focusRow === 'stage' ? 'pad-focus rounded-[5px] p-0.5' : ''
            }`}
          >
            {PUZZLES.map((p, idx) => {
              const done = save.completedPuzzles.includes(p.id);
              const active = idx === puzzleIdx;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setPuzzleIdx(idx);
                    manager.playUiTick();
                  }}
                  className={`btn-arcade flex items-center gap-2 overflow-hidden px-3 py-1.5 text-sm ${
                    active ? 'btn-steel-active' : 'btn-steel text-[#B4BCCB]'
                  }`}
                >
                  <span
                    className={`rounded-[2px] border border-[#090D16] px-1.5 py-0.5 font-mono-num text-[10px] font-extrabold leading-none ${
                      active ? 'bg-[#FFB020] text-[#090D16]' : 'bg-[#0F1520] text-[#B4BCCB]'
                    }`}
                  >
                    {p.number}
                  </span>
                  <span className="font-arcade font-extrabold tracking-wide">{p.title}</span>
                  {done && <Check className="h-4 w-4 text-[#2ED573]" strokeWidth={3} />}
                </button>
              );
            })}
          </div>
        ) : (
          <div
            className={`pointer-events-auto flex items-center justify-center sm:justify-start ${
              isPad && !drawer && focusRow === 'stage' ? 'pad-focus rounded-[5px] p-0.5' : ''
            }`}
          >
            {(() => {
              const curArena = ARENAS[selectedArena] ?? ARENAS[ARENA_ORDER[0]];
              return (
                <button
                  type="button"
                  onClick={() => {
                    setDrawer('maps');
                    manager.playUiTick();
                  }}
                  className="btn-arcade btn-steel-active flex items-center gap-2.5 overflow-hidden px-3.5 py-2 text-left"
                >
                  <MapIcon className="h-4 w-4 shrink-0 text-[#FFB020]" />
                  <span className="font-arcade text-base font-black uppercase tracking-wider text-[#F4F1EA]">
                    Maps
                  </span>
                  <span className="rounded-[2px] border border-[#090D16] bg-[#0F1520] px-2 py-0.5 font-mono-num text-[11px] font-extrabold text-[#18E6FF]">
                    {curArena.number} · {curArena.name}
                  </span>
                </button>
              );
            })()}
          </div>
        )}

        {/* Console-style footer legend when using a gamepad */}
        {isPad && !drawer && (
          <div className="plate-steel hidden md:flex items-center gap-3 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-[#F4F1EA]">
            <span className="inline-flex items-center gap-1.5">
              <PadGlyph button="DPAD" brand={brand} size="xs" /> Move
            </span>
            <span className="inline-flex items-center gap-1.5">
              <PadGlyph button="A" brand={brand} size="xs" /> Select
            </span>
            <span className="inline-flex items-center gap-1.5">
              <PadGlyph button="START" brand={brand} size="xs" /> Play
            </span>
          </div>
        )}
      </div>

      {/* PLAY MODE DIALOG (SOLO vs MULTIPLAYER) */}
      {drawer === 'playmode' && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#060911]/78 p-3 sm:p-5">
          <div className="plate-heavy flex w-full max-w-md flex-col overflow-hidden">
            <div className="hazard-stripe h-2.5 w-full border-b-2 border-[#090D16]" />
            <div className="flex items-center justify-between border-b-2 border-[#090D16] bg-[#161E2C] px-5 py-3">
              <div className="flex items-center gap-2.5">
                <Users className="h-6 w-6 text-[#FFB020]" />
                <h2 className="font-arcade text-2xl font-black italic uppercase tracking-wider text-[#F4F1EA]">
                  Play Mode
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                className="btn-arcade btn-steel flex h-9 w-9 items-center justify-center"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-3">
              <button
                type="button"
                onClick={() => {
                  setPlayScope('solo');
                  manager.playUiTick();
                  setDrawer(null);
                }}
                className={`w-full rounded-[5px] border-2 p-3.5 text-left transition cursor-pointer ${
                  playScope === 'solo'
                    ? 'border-[#FFB020] bg-[#1E2A3E] shadow-[0_4px_0_#090D16]'
                    : 'border-[#090D16] bg-[#121926] hover:bg-[#192233]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-arcade text-xl font-black uppercase tracking-wider text-[#F4F1EA]">
                    Solo
                  </span>
                  {playScope === 'solo' && (
                    <span className="rounded-[2px] border border-[#090D16] bg-[#FFB020] px-2 py-0.5 font-mono-num text-[10px] font-extrabold text-[#090D16]">
                      ACTIVE
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-[#9AA6BA]">
                  Play Survival waves, Puzzle Trials, or Sandbox Lab on your own.
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPlayScope('multiplayer');
                  manager.playUiTick();
                  setDrawer('multiplayer');
                }}
                className={`w-full rounded-[5px] border-2 p-3.5 text-left transition cursor-pointer ${
                  playScope === 'multiplayer'
                    ? 'border-[#18E6FF] bg-[#1E2A3E] shadow-[0_4px_0_#090D16]'
                    : 'border-[#090D16] bg-[#121926] hover:bg-[#192233]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-arcade text-xl font-black uppercase tracking-wider text-[#F4F1EA]">
                    Multiplayer
                  </span>
                  <span className="rounded-[2px] border border-[#090D16] bg-[#18E6FF] px-2 py-0.5 font-mono-num text-[10px] font-extrabold text-[#090D16]">
                    2–4 PLAYERS
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#9AA6BA]">
                  Create or join a room with friends for Chaos Co-op or Tether Wars.
                </p>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MULTIPLAYER LOBBY MODAL */}
      {(drawer === 'multiplayer' || lobby !== null) && (
        <MultiplayerLobby
          manager={manager}
          save={save}
          lobby={lobby}
          onClose={() => setDrawer(null)}
        />
      )}

      {/* MAPS DIALOGUE MODAL */}
      {drawer === 'maps' && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#060911]/78 p-3 sm:p-5">
          <div className="plate-heavy flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden">
            <div className="hazard-stripe h-2.5 w-full border-b-2 border-[#090D16]" />
            <div className="flex items-center justify-between border-b-2 border-[#090D16] bg-[#161E2C] px-5 py-3">
              <div className="flex items-center gap-2.5">
                <MapIcon className="h-6 w-6 text-[#FFB020]" />
                <h2 className="font-arcade text-2xl sm:text-3xl font-black italic uppercase tracking-wider text-[#F4F1EA]">
                  Select Map
                </h2>
                <span className="rounded-[2px] border border-[#090D16] bg-[#0B101A] px-2 py-0.5 font-mono-num text-xs font-extrabold text-[#18E6FF]">
                  {ARENA_ORDER.length} ARENAS
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                className="btn-arcade btn-steel flex h-9 w-9 items-center justify-center"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-4 sm:p-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {ARENA_ORDER.map((id) => {
                  const a = ARENAS[id];
                  const active = selectedArena === id;
                  const mastery = save.arenaMastery[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      data-pad-active={active ? 'true' : undefined}
                      onClick={() => {
                        handleArenaPick(id);
                        setDrawer(null);
                      }}
                      className={`group flex flex-col overflow-hidden rounded-[5px] border-[2.5px] text-left transition cursor-pointer ${
                        active
                          ? 'border-[#18E6FF] bg-[#1E2A3E] shadow-[0_0_0_2px_rgba(24,230,255,0.35),0_4px_0_#090D16]'
                          : 'border-[#090D16] bg-[#121926] hover:border-[#4A5D7E] hover:bg-[#192233] shadow-[0_4px_0_#090D16]'
                      }`}
                    >
                      <div className="relative aspect-video w-full overflow-hidden border-b-2 border-[#090D16] bg-[#090D16]">
                        <img
                          src={ARENA_PREVIEWS[id]}
                          alt={a.name}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          draggable={false}
                        />
                        <span
                          className="absolute top-0 left-0 right-0 h-1"
                          style={{ backgroundColor: a.accent }}
                        />
                        <span className="absolute top-2 left-2 rounded-[2px] border border-[#090D16] bg-[#0B101A]/90 px-1.5 py-0.5 font-mono-num text-[11px] font-extrabold text-[#FFB020]">
                          {a.number}
                        </span>
                        <div className="absolute top-2 right-2 flex items-center gap-1.5">
                          {mastery && mastery.bestWave > 0 && (
                            <span className="rounded-[2px] border border-[#090D16] bg-[#FFB020] px-1.5 py-0.5 font-mono-num text-[10px] font-extrabold text-[#090D16]">
                              BEST W{mastery.bestWave}
                            </span>
                          )}
                          {active && (
                            <span className="inline-flex items-center gap-1 rounded-[2px] border border-[#090D16] bg-[#18E6FF] px-1.5 py-0.5 font-mono-num text-[10px] font-extrabold text-[#090D16]">
                              <Check className="h-3 w-3" strokeWidth={3} /> ACTIVE
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="p-2.5 sm:p-3">
                        <div className="font-arcade text-lg font-black uppercase tracking-wider text-[#F4F1EA]">
                          {a.name}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-[#9AA6BA]">
                          {a.subtitle}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* HOW TO PLAY MODAL */}
      {drawer === 'howto' && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#060911]/78 p-3 sm:p-5">
          <div className="plate-heavy flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden">
            <div className="hazard-stripe h-2.5 w-full border-b-2 border-[#090D16]" />
            <div className="flex items-center justify-between border-b-2 border-[#090D16] bg-[#161E2C] px-5 py-3">
              <div className="flex items-center gap-2.5">
                <BookOpen className="h-6 w-6 text-[#18E6FF]" />
                <h2 className="font-arcade text-2xl sm:text-3xl font-black italic uppercase tracking-wider text-[#F4F1EA]">
                  How to Play
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                className="btn-arcade btn-steel flex h-9 w-9 items-center justify-center"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-4 sm:p-5 space-y-4">
              {/* 3-Step Core Loop */}
              <div className="grid gap-2.5 sm:grid-cols-3">
                {[
                  {
                    step: '01',
                    title: 'Grab & Link',
                    color: '#18E6FF',
                    desc: 'Click or aim between any two objects, enemies, or pylons to snap an elastic tether.',
                  },
                  {
                    step: '02',
                    title: 'Stretch & Smash',
                    color: '#FFB020',
                    desc: 'Pull explosives, heavy crates, and bots into each other or into arena hazards for combos.',
                  },
                  {
                    step: '03',
                    title: 'Cut & Dash',
                    color: '#F23E5C',
                    desc: 'Cut lines to sling objects at high speed, and Dash to dodge incoming bot attacks.',
                  },
                ].map((item) => (
                  <div
                    key={item.step}
                    className="rounded-[4px] border-2 border-[#090D16] bg-[#121926] p-3"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="rounded-[2px] border border-[#090D16] px-1.5 py-0.5 font-mono-num text-[10px] font-extrabold text-[#090D16]"
                        style={{ backgroundColor: item.color }}
                      >
                        {item.step}
                      </span>
                      <span className="font-arcade text-base font-black uppercase tracking-wide text-[#F4F1EA]">
                        {item.title}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#B4BCCB]">{item.desc}</p>
                  </div>
                ))}
              </div>

              {/* Linkage Types */}
              <div className="rounded-[4px] border-2 border-[#090D16] bg-[#121926] p-3">
                <div className="mb-2 font-mono-num text-[10px] font-extrabold uppercase tracking-wider text-[#FFB020]">
                  // Linkage Types
                </div>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {TETHER_ORDER.map((id) => {
                    const cfg = TETHER_TYPES[id];
                    return (
                      <div
                        key={id}
                        className="flex items-center gap-2 rounded-[3px] border border-[#090D16] bg-[#0B101A] px-2.5 py-1.5"
                      >
                        <span
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[2px] border border-[#090D16] text-[#090D16]"
                          style={{ backgroundColor: cfg.color }}
                        >
                          <TetherIcon id={id} className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="font-arcade text-xs font-black uppercase tracking-wider text-[#F4F1EA]">
                            {cfg.name}
                          </div>
                          <div className="truncate text-[11px] text-[#9AA6BA]">{cfg.description}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Controls Quick Reference */}
              <div className="rounded-[4px] border-2 border-[#090D16] bg-[#121926] p-3">
                <div className="mb-2 font-mono-num text-[10px] font-extrabold uppercase tracking-wider text-[#18E6FF]">
                  // Controls
                </div>
                <div className="grid gap-2 sm:grid-cols-2 text-xs text-[#C8D0DE]">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span>Move</span>
                      <span className="inline-flex items-center gap-1">
                        <KeyCap label="WASD" size="xs" /> / <KeyCap label="ARROWS" size="xs" />
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Snap Tether</span>
                      <KeyCap label="LMB" size="xs" />
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Cycle Linkage</span>
                      <KeyCap label="Q" size="xs" />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span>Cut Tether</span>
                      <span className="inline-flex items-center gap-1">
                        <KeyCap label="E" size="xs" /> / <KeyCap label="RMB" size="xs" />
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Dodge Dash</span>
                      <KeyCap label="SPACE" size="xs" />
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Restart / Pause</span>
                      <span className="inline-flex items-center gap-1">
                        <KeyCap label="R" size="xs" /> / <KeyCap label="ESC" size="xs" />
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* GEAR LOCKER MODAL (Tethers & Suits) */}
      {drawer === 'collection' && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#060911]/78 p-3 sm:p-5">
          <div className="plate-heavy flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden">
            <div className="hazard-stripe h-2.5 w-full border-b-2 border-[#090D16]" />
            <div className="flex items-center justify-between border-b-2 border-[#090D16] bg-[#161E2C] px-5 py-3">
              <div className="flex items-center gap-2.5">
                <IconSpool className="h-6 w-6 text-[#FFB020]" />
                <h2 className="font-arcade text-2xl sm:text-3xl font-black italic uppercase tracking-wider text-[#F4F1EA]">
                  Gear Locker
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                aria-label="Close Gear Locker"
                className="btn-arcade btn-steel flex h-8 w-8 items-center justify-center"
              >
                <X className="h-4 w-4" strokeWidth={3} />
              </button>
            </div>

            <div className="snap-scroll overflow-y-auto p-4 sm:p-5 space-y-5">
              {/* Tether Spools */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-arcade text-sm font-black uppercase tracking-[0.14em] text-[#FFB020]">
                    // Rope Cartridges
                  </span>
                  <span className="font-mono-num text-[10px] font-bold uppercase text-[#9AA6BA]">
                    All unlocked in Sandbox
                  </span>
                </div>
                <div className="space-y-2">
                  {TETHER_ORDER.map((id, idx) => {
                    const t = TETHER_TYPES[id];
                    const unlocked = rankInfo.rank >= t.unlockRank;
                    const equipped = save.selectedTether === id;
                    const stats = TETHER_STATS[id];
                    const focused = isPad && gearIdx === idx;
                    return (
                      <button
                        key={id}
                        type="button"
                        data-pad-active={focused ? 'true' : undefined}
                        disabled={!unlocked}
                        onClick={() => manager.selectDefaultTether(id)}
                        className={`flex w-full items-center justify-between gap-3 rounded-[4px] border-2 border-[#090D16] p-2.5 text-left transition ${
                          focused ? 'pad-focus' : ''
                        } ${
                          unlocked
                            ? equipped
                              ? 'bg-[#2A3750] shadow-[0_3px_0_#090D16,inset_4px_0_0_#FFB020] cursor-pointer'
                              : 'bg-[#141C29] hover:bg-[#1E283B] shadow-[0_2px_0_#090D16] cursor-pointer'
                            : 'bg-[#0E131D] opacity-60 cursor-not-allowed'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[4px] border-2 border-[#090D16] bg-[#0B101A]"
                            style={{ color: t.color }}
                          >
                            <TetherIcon id={id} className="h-6 w-6" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-arcade text-lg font-black uppercase leading-none text-[#F4F1EA]">
                                {t.name}
                              </span>
                            </div>
                            <div className="mt-1 text-[11px] leading-tight text-[#B4BCCB]">
                              {t.description}
                            </div>
                            <div className="mt-1.5 flex flex-wrap items-center gap-3">
                              <StatPips label="PULL" value={stats.pull} color={t.color} />
                              <StatPips label="TOUGH" value={stats.tough} color="#F4F1EA" />
                              <StatPips label="BOUNCE" value={stats.bounce} color="#FFB020" />
                            </div>
                          </div>
                        </div>

                        {unlocked ? (
                          equipped ? (
                            <span className="shrink-0 skew-hud border-2 border-[#090D16] bg-[#FFB020] px-2 py-0.5 font-arcade text-xs font-black uppercase text-[#090D16]">
                              <span className="unskew-hud inline-block">EQUIPPED</span>
                            </span>
                          ) : (
                            <span className="shrink-0 font-mono-num text-[10px] font-bold uppercase text-[#9AA6BA]">
                              Equip
                            </span>
                          )
                        ) : (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-[3px] border-2 border-[#090D16] bg-[#1B2230] px-2 py-0.5 font-mono-num text-[10px] font-bold uppercase text-[#B4BCCB]">
                            <Lock className="h-3 w-3" /> LVL {t.unlockRank}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Inventor Suits */}
              <div>
                <div className="mb-2 font-arcade text-sm font-black uppercase tracking-[0.14em] text-[#18E6FF]">
                  // Mechanic Suits
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {PLAYER_SKINS.map((s, sIdx) => {
                    const unlocked = rankInfo.rank >= s.unlockRank;
                    const active = save.selectedSkin === s.id;
                    const suitCss = `#${s.suit.toString(16).padStart(6, '0')}`;
                    const accCss = `#${s.accent.toString(16).padStart(6, '0')}`;
                    const focused = isPad && gearIdx === TETHER_ORDER.length + sIdx;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        data-pad-active={focused ? 'true' : undefined}
                        disabled={!unlocked}
                        onClick={() => manager.selectSkin(s.id)}
                        className={`flex items-center gap-2.5 rounded-[4px] border-2 border-[#090D16] p-2.5 text-left transition ${
                          focused ? 'pad-focus' : ''
                        } ${
                          unlocked
                            ? active
                              ? 'bg-[#2A3750] shadow-[0_3px_0_#090D16,inset_0_0_0_2px_#18E6FF] cursor-pointer'
                              : 'bg-[#141C29] hover:bg-[#1E283B] cursor-pointer'
                            : 'bg-[#0E131D] opacity-55 cursor-not-allowed'
                        }`}
                      >
                        <span
                          className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[4px] border-2 border-[#090D16]"
                          style={{ backgroundColor: suitCss }}
                        >
                          <span
                            className="h-3 w-5 rounded-[2px] border border-[#090D16]"
                            style={{ backgroundColor: accCss }}
                          />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-arcade text-base font-black uppercase leading-tight text-[#F4F1EA]">
                            {s.name}
                          </div>
                          <div className="font-mono-num text-[10px] font-bold uppercase text-[#9AA6BA]">
                            {unlocked ? (active ? 'WORN' : 'READY') : `LVL ${s.unlockRank}`}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t-2 border-[#090D16] bg-[#111722] px-5 py-2 text-[11px] font-bold uppercase text-[#B4BCCB]">
              {isPad ? (
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <PadGlyph button="A" brand={brand} size="xs" /> Equip
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <PadGlyph button="B" brand={brand} size="xs" /> Back
                  </span>
                </div>
              ) : (
                <span>Swap ropes mid-run with Q or scroll wheel</span>
              )}
              <button
                type="button"
                onClick={() => setDrawer(null)}
                className="btn-arcade btn-steel px-3 py-1 text-xs"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OPTIONS & CONTROLS PANEL */}
      {drawer === 'settings' && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#060911]/78 p-3 sm:p-5">
          <div className="plate-heavy flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden">
            <div className="hazard-stripe h-2.5 w-full border-b-2 border-[#090D16]" />
            <div className="flex items-center justify-between border-b-2 border-[#090D16] bg-[#161E2C] px-5 py-3">
              <div className="flex items-center gap-2.5">
                <IconGear className="h-6 w-6 text-[#FFB020]" />
                <h2 className="font-arcade text-2xl sm:text-3xl font-black italic uppercase tracking-wider text-[#F4F1EA]">
                  Options & Controls
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                aria-label="Close Options"
                className="btn-arcade btn-steel flex h-8 w-8 items-center justify-center"
              >
                <X className="h-4 w-4" strokeWidth={3} />
              </button>
            </div>

            <div className="snap-scroll overflow-y-auto p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Left Column: Audio, Display & Pad Tuning */}
              <div className="space-y-2">
                <ArcadeToggle
                  label="Master Mute"
                  checked={save.settings.muted}
                  accent="#F23E5C"
                  focused={isPad && settingIdx === 0}
                  onChange={(v) => manager.updateSettings({ muted: v })}
                />

                <ArcadeSlider
                  label="SFX Volume"
                  value={save.settings.sfxVolume}
                  segments={10}
                  color="#FFB020"
                  focused={isPad && settingIdx === 1}
                  onChange={(v) => manager.updateSettings({ sfxVolume: v })}
                />

                <ArcadeSlider
                  label="Music Volume"
                  value={save.settings.musicVolume}
                  segments={10}
                  color="#18E6FF"
                  focused={isPad && settingIdx === 2}
                  onChange={(v) => manager.updateSettings({ musicVolume: v })}
                />

                <ArcadeToggle
                  label="Camera Shake"
                  checked={save.settings.screenShake}
                  focused={isPad && settingIdx === 3}
                  onChange={(v) => manager.updateSettings({ screenShake: v })}
                />

                <ArcadeToggle
                  label="Controller Rumble"
                  checked={save.settings.rumble}
                  focused={isPad && settingIdx === 4}
                  onChange={(v) => manager.updateSettings({ rumble: v })}
                />

                <ArcadeSlider
                  label="Stick Deadzone"
                  value={save.settings.stickDeadzone}
                  min={0.06}
                  max={0.36}
                  step={0.02}
                  segments={10}
                  color="#B86BFF"
                  focused={isPad && settingIdx === 5}
                  onChange={(v) => manager.updateSettings({ stickDeadzone: v })}
                />

                <ArcadeToggle
                  label="Low Particles"
                  checked={save.settings.lowParticles}
                  focused={isPad && settingIdx === 6}
                  onChange={(v) => manager.updateSettings({ lowParticles: v })}
                />
              </div>

              {/* Right Column: Live Controller Status + Full Controls Diagram */}
              <div className="flex flex-col gap-2.5">
                <div className="plate-recess flex items-center justify-between px-3 py-2.5">
                  <span className="inline-flex items-center gap-2 font-arcade text-sm font-extrabold uppercase tracking-wider">
                    <IconGamepad
                      className={`h-4 w-4 ${input.gamepadConnected ? 'text-[#2ED573]' : 'text-[#6B768B]'}`}
                    />
                    <span className={input.gamepadConnected ? 'text-[#F4F1EA]' : 'text-[#9AA6BA]'}>
                      {input.gamepadConnected ? input.gamepadName : 'No Controller'}
                    </span>
                  </span>
                  <span
                    className={`rounded-[2px] border border-[#090D16] px-1.5 py-0.5 font-mono-num text-[9px] font-extrabold uppercase ${
                      input.gamepadConnected ? 'bg-[#2ED573] text-[#071A0F]' : 'bg-[#1D2534] text-[#8B97AC]'
                    }`}
                  >
                    {input.gamepadConnected ? 'ACTIVE' : 'PRESS BTN'}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-0.5">
                  <span className="font-arcade text-sm font-black uppercase tracking-[0.14em] text-[#FFB020]">
                    // Key Bindings
                  </span>
                  <div className="plate-recess inline-flex items-center gap-1 p-0.5">
                    {isPad && <PadGlyph button="LB" brand={brand} size="xs" />}
                    <button
                      type="button"
                      onClick={() => setControlsTab('kbm')}
                      className={`rounded-[2px] px-2 py-0.5 font-arcade text-xs font-extrabold uppercase cursor-pointer ${
                        controlsTab === 'kbm' ? 'bg-[#FFB020] text-[#090D16]' : 'text-[#9AA6BA]'
                      }`}
                    >
                      Key / Mouse
                    </button>
                    <button
                      type="button"
                      onClick={() => setControlsTab('pad')}
                      className={`rounded-[2px] px-2 py-0.5 font-arcade text-xs font-extrabold uppercase cursor-pointer ${
                        controlsTab === 'pad' ? 'bg-[#18E6FF] text-[#090D16]' : 'text-[#9AA6BA]'
                      }`}
                    >
                      Controller
                    </button>
                    {isPad && <PadGlyph button="RB" brand={brand} size="xs" />}
                  </div>
                </div>

                {controlsTab === 'kbm' ? (
                  <div className="plate-recess flex-1 space-y-2.5 p-3.5 text-xs font-bold uppercase text-[#F4F1EA]">
                    <div className="flex items-center justify-between border-b border-dotted border-[#2B364B] pb-1.5">
                      <span className="text-[#C4CCD9]">Move</span>
                      <KeyCap label="WASD" size="xs" />
                    </div>
                    <div className="flex items-center justify-between border-b border-dotted border-[#2B364B] pb-1.5">
                      <span className="text-[#C4CCD9]">Link / Drag</span>
                      <KeyCap label="LMB" size="xs" />
                    </div>
                    <div className="flex items-center justify-between border-b border-dotted border-[#2B364B] pb-1.5">
                      <span className="text-[#C4CCD9]">Cut Rope</span>
                      <span className="inline-flex gap-1">
                        <KeyCap label="E" size="xs" />
                        <KeyCap label="RMB" size="xs" />
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-b border-dotted border-[#2B364B] pb-1.5">
                      <span className="text-[#C4CCD9]">Cut All Ropes</span>
                      <KeyCap label="SHIFT+E" size="xs" />
                    </div>
                    <div className="flex items-center justify-between border-b border-dotted border-[#2B364B] pb-1.5">
                      <span className="text-[#C4CCD9]">Dodge Dash</span>
                      <KeyCap label="SPACE" size="xs" />
                    </div>
                    <div className="flex items-center justify-between border-b border-dotted border-[#2B364B] pb-1.5">
                      <span className="text-[#C4CCD9]">Cycle Rope</span>
                      <KeyCap label="Q / 1-5" size="xs" />
                    </div>
                    <div className="flex items-center justify-between border-b border-dotted border-[#2B364B] pb-1.5">
                      <span className="text-[#C4CCD9]">Quick Restart</span>
                      <KeyCap label="R" size="xs" />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#C4CCD9]">Pause</span>
                      <KeyCap label="ESC" size="xs" />
                    </div>
                  </div>
                ) : (
                  <div className="plate-recess flex-1 space-y-2.5 p-3.5 text-xs font-bold uppercase text-[#F4F1EA]">
                    <div className="flex items-center justify-between border-b border-dotted border-[#2B364B] pb-1.5">
                      <span className="text-[#C4CCD9]">Move</span>
                      <PadGlyph button="LS" brand={brand} size="xs" />
                    </div>
                    <div className="flex items-center justify-between border-b border-dotted border-[#2B364B] pb-1.5">
                      <span className="text-[#C4CCD9]">Aim / Target Hop</span>
                      <span className="inline-flex gap-1">
                        <PadGlyph button="RS" brand={brand} size="xs" />
                        <PadGlyph button="DPAD" brand={brand} size="xs" />
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-b border-dotted border-[#2B364B] pb-1.5">
                      <span className="text-[#C4CCD9]">Link (Tap or Hold)</span>
                      <span className="inline-flex gap-1">
                        <PadGlyph button="RT" brand={brand} size="xs" />
                        <PadGlyph button="A" brand={brand} size="xs" />
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-b border-dotted border-[#2B364B] pb-1.5">
                      <span className="text-[#C4CCD9]">Dodge Dash</span>
                      <span className="inline-flex gap-1">
                        <PadGlyph button="LT" brand={brand} size="xs" />
                        <PadGlyph button="X" brand={brand} size="xs" />
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-b border-dotted border-[#2B364B] pb-1.5">
                      <span className="text-[#C4CCD9]">Cut / Cancel</span>
                      <PadGlyph button="B" brand={brand} size="xs" />
                    </div>
                    <div className="flex items-center justify-between border-b border-dotted border-[#2B364B] pb-1.5">
                      <span className="text-[#C4CCD9]">Cut All Ropes</span>
                      <PadGlyph button="Y" brand={brand} size="xs" />
                    </div>
                    <div className="flex items-center justify-between border-b border-dotted border-[#2B364B] pb-1.5">
                      <span className="text-[#C4CCD9]">Cycle Rope</span>
                      <span className="inline-flex gap-1">
                        <PadGlyph button="LB" brand={brand} size="xs" />
                        <PadGlyph button="RB" brand={brand} size="xs" />
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-b border-dotted border-[#2B364B] pb-1.5">
                      <span className="text-[#C4CCD9]">Recenter Aim</span>
                      <PadGlyph button="R3" brand={brand} size="xs" />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#C4CCD9]">Pause / Restart</span>
                      <span className="inline-flex gap-1">
                        <PadGlyph button="START" brand={brand} size="xs" />
                        <PadGlyph button="SELECT" brand={brand} size="xs" />
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between border-t-2 border-[#090D16] bg-[#111722] px-5 py-2 text-[11px] font-bold uppercase text-[#B4BCCB]">
              {isPad ? (
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <PadGlyph button="DPAD" brand={brand} size="xs" /> Adjust
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <PadGlyph button="B" brand={brand} size="xs" /> Back
                  </span>
                </div>
              ) : (
                <span>Xbox · PlayStation · Switch pads supported</span>
              )}
              <button
                type="button"
                onClick={() => setDrawer(null)}
                className="btn-arcade btn-steel px-3 py-1 text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
