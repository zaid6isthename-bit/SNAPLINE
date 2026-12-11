import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Mic,
  MicOff,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { PLAYER_SKINS } from '@/config/constants';
import type { GameManager } from '@/core/GameManager';
import type { HudSnapshot, SaveData } from '@/core/types';
import type { RoomSnapshot } from '@/multiplayer/MultiplayerClient';
import type { VoiceSnapshot } from '@/multiplayer/VoiceChatManager';
import { TETHER_ORDER, TETHER_TYPES } from '@/tether/TetherTypes';
import {
  IconBotHead,
  IconCutters,
  IconDash,
  IconGamepad,
  IconHook,
  TetherIcon,
} from '@/ui/GameIcons';
import { KeyCap, PadGlyph, PromptGlyph } from '@/ui/InputGlyph';

interface HudProps {
  manager: GameManager;
  hud: HudSnapshot;
  save: SaveData;
  lobby?: RoomSnapshot | null;
}

export function HUD({ manager, hud, save, lobby }: HudProps) {
  const [isTouch, setIsTouch] = useState(false);
  const joyRef = useRef<{ active: boolean; id: number; ox: number; oy: number }>({
    active: false,
    id: -1,
    ox: 0,
    oy: 0,
  });
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)');
    setIsTouch(mq.matches || 'ontouchstart' in window);
  }, []);

  useEffect(() => {
    if (!hud.spectating) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        manager.cycleSpectateTarget(-1);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        manager.cycleSpectateTarget(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hud.spectating, manager]);

  const isPad = hud.inputDevice === 'gamepad';
  const [voice, setVoice] = useState<VoiceSnapshot>(() => manager.mp.voice.getSnapshot());
  useEffect(() => {
    return manager.mp.voice.subscribe(setVoice);
  }, [manager]);
  const isMultiplayer = manager.mp.isConnected();
  const myId = manager.mp.getSessionId();
  const mpPlayers = lobby
    ? Object.values(lobby.players)
        .filter((p) => !p.spectator)
        .sort((a, b) => a.slot - b.slot)
    : [];
  const aliveMpCount = mpPlayers.filter((p) => p.alive).length;
  const isTetherWars = isMultiplayer && lobby?.mode === 'TETHER_WARS';
  const brand = hud.gamepadBrand;
  const isGod = hud.mode === 'sandbox' && hud.sandboxInvincible;
  const hpRatio = isGod ? 1 : Math.max(0, Math.min(1, hud.playerHp / Math.max(1, hud.playerMaxHp)));
  const hpCells = 10;
  const hpFilled = isGod ? hpCells : Math.ceil(hpRatio * hpCells);
  const hpColor = isGod ? '#18E6FF' : hpRatio > 0.55 ? '#2ED573' : hpRatio > 0.28 ? '#FFB020' : '#F23E5C';
  const activeCfg = TETHER_TYPES[hud.selectedTetherType];
  const unlockedTethers = TETHER_ORDER.filter((id) => hud.unlockedTethers.includes(id));
  const visibleTethers = unlockedTethers.length > 0 ? unlockedTethers : [hud.selectedTetherType];
  const activeTetherIdx = Math.max(0, visibleTethers.indexOf(hud.selectedTetherType));
  const cycleTether = (delta: number) => {
    if (visibleTethers.length <= 1) return;
    const nextIdx = (activeTetherIdx + delta + visibleTethers.length) % visibleTethers.length;
    manager.selectTetherType(visibleTethers[nextIdx]);
  };

  const tensionPct = Math.max(0, Math.min(100, Math.round(hud.peakTensionRatio * 100)));
  const tensionColor =
    hud.peakTensionRatio > 0.85 ? '#F23E5C' : hud.peakTensionRatio > 0.55 ? '#FFB020' : activeCfg.color;
  const tensionCritical = hud.peakTensionRatio > 0.85 && hud.activeTethers > 0;

  const handleJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const ox = rect.left + rect.width * 0.5;
    const oy = rect.top + rect.height * 0.5;
    joyRef.current = { active: true, id: e.pointerId, ox, oy };
    e.currentTarget.setPointerCapture(e.pointerId);
    updateJoy(e.clientX, e.clientY);
  };

  const updateJoy = (cx: number, cy: number) => {
    const j = joyRef.current;
    if (!j.active) return;
    const maxR = 36;
    let dx = cx - j.ox;
    let dy = cy - j.oy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    setKnob({ x: dx, y: dy });
    manager.setTouchMove(dx / maxR, dy / maxR);
  };

  const endJoy = () => {
    joyRef.current.active = false;
    setKnob({ x: 0, y: 0 });
    manager.setTouchMove(0, 0);
  };

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-2.5 sm:p-4 landscape-compact-pad">
      {/* TOP ROW — Three clean, non-colliding clusters */}
      <div className="flex items-start justify-between gap-2">
        {/* Top Left: Stamped Wave Plate / Trial Job Ticket / Sandbox Tag */}
        <div className="shrink-0 max-w-[44vw] sm:max-w-[270px]">
          {hud.mode === 'survival' && (
            <div className="plate-steel skew-hud flex items-stretch overflow-hidden">
              <div className="flex flex-col items-center justify-center border-r-2 border-[#090D16] bg-[#FFB020] px-2.5 sm:px-3 py-1 text-[#090D16]">
                <span className="unskew-hud font-mono-num text-[8px] sm:text-[9px] font-extrabold leading-none">
                  WAVE
                </span>
                <span className="unskew-hud font-arcade text-2xl sm:text-3xl font-black leading-none">
                  {String(hud.wave).padStart(2, '0')}
                </span>
              </div>
              <div className="unskew-hud flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1">
                <IconBotHead className="h-5 w-5 sm:h-6 sm:w-6 shrink-0" />
                <span className="font-arcade text-xl sm:text-2xl font-black leading-none text-[#F4F1EA]">
                  ×{hud.enemiesRemaining}
                </span>
              </div>
            </div>
          )}

          {hud.mode === 'puzzle' && hud.puzzle && (
            <div className="plate-steel overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b-2 border-[#090D16] bg-[#FFB020] px-2.5 py-0.5 text-[#090D16]">
                <span className="font-arcade text-xs sm:text-sm font-black uppercase tracking-wider">
                  TRIAL {hud.puzzle.index + 1}/{hud.puzzle.total}
                </span>
                <span className="rounded-[2px] bg-[#090D16] px-1.5 font-mono-num text-[10px] font-extrabold text-[#2ED573]">
                  {hud.puzzle.current}/{hud.puzzle.target}
                </span>
              </div>
              <div className="px-2.5 py-1.5 text-[11px] sm:text-xs font-bold leading-snug text-[#F4F1EA]">
                {hud.puzzle.objectiveText}
              </div>
            </div>
          )}

          {hud.mode === 'sandbox' && (
            <div className="plate-steel skew-hud flex items-stretch overflow-hidden">
              <div
                className={`flex flex-col items-center justify-center border-r-2 border-[#090D16] px-2.5 py-1 ${
                  isTetherWars ? 'bg-[#F23E5C]' : 'bg-[#B86BFF]'
                }`}
              >
                <span className="unskew-hud font-mono-num text-[8px] font-extrabold leading-none text-[#110620]">
                  {isTetherWars ? 'TETHER' : 'LAB'}
                </span>
                <span className="unskew-hud font-arcade text-xl sm:text-2xl font-black leading-none text-[#110620]">
                  {isTetherWars ? 'WARS' : `W${String(hud.wave).padStart(2, '0')}`}
                </span>
              </div>
              <div className="unskew-hud flex items-center gap-1.5 px-2.5 py-1">
                <IconBotHead className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
                <span className="font-arcade text-lg sm:text-xl font-black leading-none text-[#F4F1EA]">
                  ×{isTetherWars ? aliveMpCount : hud.enemiesRemaining}
                </span>
              </div>
            </div>
          )}

          {/* Multiplayer All-Players Health & Mute Roster */}
          {isMultiplayer && mpPlayers.length > 0 && (
            <div className="pointer-events-auto mt-2 space-y-1 w-[170px] sm:w-[225px]">
              {mpPlayers.map((p) => {
                const skin = PLAYER_SKINS.find((s) => s.id === p.skinId) ?? PLAYER_SKINS[0];
                const isMe = p.sessionId === myId;
                const liveHp = isMe ? hud.playerHp : Math.max(0, Math.round(p.hp));
                const hpPct = p.alive ? Math.max(0, Math.min(100, liveHp)) : 0;
                const isMutedPeer = voice.mutedPeerIds.includes(p.sessionId);
                const isSpeaking = voice.speakingIds.includes(p.sessionId);
                const isSpecTarget = hud.spectating && hud.spectatingTargetId === p.sessionId;
                const canClickSpectate = hud.spectating && !isMe && p.alive;
                return (
                  <div
                    key={p.sessionId}
                    onClick={() => {
                      if (canClickSpectate) manager.setSpectateTarget(p.sessionId);
                    }}
                    className={`flex items-center gap-1.5 rounded-[4px] border-2 px-2 py-1 bg-[#0E1420]/90 shadow-[0_2px_0_#090D16] ${
                      isSpecTarget
                        ? 'border-[#18E6FF]'
                        : isSpeaking
                          ? 'border-[#2ED573]'
                          : 'border-[#090D16]'
                    } ${canClickSpectate ? 'cursor-pointer hover:bg-[#172133]' : ''} ${
                      !p.alive ? 'opacity-55' : ''
                    }`}
                  >
                    <span
                      className="h-3 w-3 shrink-0 rounded-[2px] border border-[#090D16]"
                      style={{ backgroundColor: `#${skin.accent.toString(16).padStart(6, '0')}` }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1 leading-none">
                        <span className="truncate font-arcade text-[11px] font-black uppercase text-[#F4F1EA]">
                          {p.name}
                          {isMe ? ' (YOU)' : ''}
                        </span>
                        <span className="font-mono-num text-[9px] font-extrabold text-[#C4CCD9]">
                          {p.alive ? `${hpPct}` : 'KO'}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 w-full overflow-hidden rounded-[1px] bg-[#1C2536]">
                        <div
                          className="h-full transition-all duration-100"
                          style={{
                            width: `${hpPct}%`,
                            backgroundColor:
                              hpPct > 55 ? '#2ED573' : hpPct > 28 ? '#FFB020' : '#F23E5C',
                          }}
                        />
                      </div>
                    </div>
                    {!isMe && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          manager.mp.voice.togglePeerMute(p.sessionId);
                        }}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[3px] border border-[#090D16] bg-[#1A2232] hover:bg-[#27334A] cursor-pointer"
                        title={isMutedPeer ? `Unmute ${p.name}` : `Mute ${p.name}`}
                        aria-label={isMutedPeer ? `Unmute ${p.name}` : `Mute ${p.name}`}
                      >
                        {isMutedPeer ? (
                          <VolumeX className="h-3.5 w-3.5 text-[#F23E5C]" />
                        ) : (
                          <Volume2
                            className={`h-3.5 w-3.5 ${
                              isSpeaking ? 'text-[#2ED573]' : 'text-[#C4CCD9]'
                            }`}
                          />
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Top Center: Bold Outlined Arcade Score Counter + Slanted Combo Stamp */}
        <div className="flex flex-col items-center">
          <div className="plate-steel skew-hud px-3.5 sm:px-6 py-1">
            <div className="unskew-hud flex flex-col items-center">
              <span className="font-mono-num text-[8px] font-extrabold uppercase tracking-[0.2em] text-[#9AA6BA] leading-none">
                SCORE
              </span>
              <span className="font-arcade text-2xl sm:text-4xl font-black italic leading-none tracking-wide text-[#F4F1EA]">
                {hud.score.toLocaleString()}
              </span>
            </div>
          </div>

          {hud.comboCount >= 2 && (
            <div
              key={hud.comboCount}
              className="animate-combo-pop mt-1.5 overflow-hidden rounded-[3px] border-2 border-[#090D16] bg-[#FFB020] shadow-[3px_3px_0_#090D16]"
            >
              <div className="unskew-hud flex items-center gap-1.5 px-2.5 py-0.5 font-arcade text-xs sm:text-sm font-black italic uppercase tracking-wider text-[#090D16]">
                <span className="rounded-[2px] bg-[#090D16] px-1 text-[#FFD66B]">
                  ×{hud.comboCount}
                </span>
                <span>{hud.comboLabel}</span>
              </div>
              <div className="h-1 w-full bg-[#090D16]">
                <div
                  className="h-full bg-[#F23E5C]"
                  style={{ width: `${Math.round(hud.comboTimerRatio * 100)}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Top Right: Compact Tactile Utility Buttons */}
        <div className="pointer-events-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
          {hud.gamepadConnected && (
            <div
              className="flex h-8 sm:h-9 items-center gap-1 rounded-[4px] border-2 border-[#090D16] bg-[#131A26] px-2 text-[#2ED573] shadow-[0_3px_0_#090D16]"
              title="Controller Connected"
            >
              <IconGamepad className="h-4 w-4" />
            </div>
          )}
          {isMultiplayer && (
            <button
              type="button"
              disabled={voice.busy || voice.disabledByPlatform || !voice.supported}
              onClick={() => void manager.mp.voice.toggleMic()}
              className={`btn-arcade flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center ${
                voice.micEnabled ? 'btn-emerald' : 'btn-steel'
              }`}
              title={
                voice.disabledByPlatform
                  ? 'Voice Chat Disabled'
                  : voice.micEnabled
                    ? 'Mute Mic'
                    : 'Unmute Mic'
              }
              aria-label={voice.micEnabled ? 'Mute Mic' : 'Unmute Mic'}
            >
              {voice.micEnabled ? (
                <Mic className="h-4 w-4 text-[#090D16]" />
              ) : (
                <MicOff className="h-4 w-4 text-[#F23E5C]" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => manager.toggleMute()}
            className="btn-arcade btn-steel flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center"
            title="Mute / Unmute"
            aria-label={save.settings.muted ? 'Unmute' : 'Mute'}
          >
            {save.settings.muted ? (
              <VolumeX className="h-4 w-4 text-[#F23E5C]" />
            ) : (
              <Volume2 className="h-4 w-4 text-[#18E6FF]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => manager.restartGame()}
            className="btn-arcade btn-steel flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center"
            title="Restart (R)"
            aria-label="Restart"
          >
            <RotateCcw className="h-4 w-4 text-[#FFB020]" />
          </button>
          <button
            type="button"
            onClick={() => manager.togglePause()}
            className="btn-arcade btn-steel flex h-8 sm:h-9 items-center justify-center gap-1 px-2 sm:px-2.5"
            title="Pause (ESC)"
            aria-label="Pause"
          >
            <Pause className="h-4 w-4 fill-current" />
            {isPad && (
              <span className="hidden sm:inline-flex">
                <PadGlyph button="START" brand={brand} size="xs" />
              </span>
            )}
          </button>
        </div>
      </div>

      {/* FLOATING BANNER & TOAST LAYER (detached from top flex row so it never squeezes mobile HUD) */}
      <div className="pointer-events-none fixed inset-x-0 top-[68px] sm:top-[84px] flex flex-col items-center gap-2 px-3">
        {hud.waveBanner && (
          <div
            key={hud.waveBanner}
            className="animate-banner-slam flex items-stretch overflow-hidden rounded-[4px] border-[3px] border-[#090D16] bg-[#161E2C] shadow-[5px_5px_0_#090D16]"
          >
            <span className="hazard-stripe w-3 sm:w-4 border-r-2 border-[#090D16]" />
            <span className="unskew-hud whitespace-nowrap px-3.5 sm:px-6 py-1 sm:py-1.5 font-arcade text-base sm:text-2xl font-black italic uppercase tracking-[0.12em] text-[#FFD66B]">
              {hud.waveBanner}
            </span>
            <span className="hazard-stripe w-3 sm:w-4 border-l-2 border-[#090D16]" />
          </div>
        )}

        {/* Adaptive first-time micro-cue until player snaps their very first tether */}
        {!hud.waveBanner &&
          hud.totalTethersMade === 0 &&
          !save.tutorialDone &&
          hud.mode !== 'sandbox' && (
            <div className="plate-steel inline-flex items-center gap-2 px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#F4F1EA]">
              {isPad ? (
                <>
                  <PadGlyph button="RS" brand={brand} size="xs" />
                  <span>{hud.hasSourceSelected ? 'Aim 2nd object ·' : 'Aim object ·'}</span>
                  <PadGlyph button="RT" brand={brand} size="xs" />
                  <span className="text-[#18E6FF]">{hud.hasSourceSelected ? 'SNAP!' : 'GRAB'}</span>
                </>
              ) : isTouch ? (
                <span className="text-[#7AF4FF]">
                  {hud.hasSourceSelected ? 'Tap a 2nd object to SNAP!' : 'Tap or drag between two objects'}
                </span>
              ) : (
                <>
                  <KeyCap label="LMB" size="xs" />
                  <span className="text-[#7AF4FF]">
                    {hud.hasSourceSelected ? 'Click a 2nd object to SNAP!' : 'Click or drag two objects to link'}
                  </span>
                </>
              )}
            </div>
          )}

        {/* Status Toast */}
        {hud.statusToast && (
          <div className="skew-hud rounded-[3px] border-2 border-[#090D16] bg-[#FFB020] px-3 py-0.5 shadow-[3px_3px_0_#090D16]">
            <span className="unskew-hud inline-block font-arcade text-sm font-black uppercase tracking-wider text-[#090D16]">
              {hud.statusToast}
            </span>
          </div>
        )}
      </div>

      {/* BOTTOM ROW (Spectator bar when eliminated in Tether Wars, else normal combat HUD) */}
      {hud.spectating ? (
        <div className="mx-auto pointer-events-auto">
          <div className="plate-heavy flex items-center gap-3 px-4 py-2.5">
            <button
              type="button"
              onClick={() => manager.cycleSpectateTarget(-1)}
              className="btn-arcade btn-steel flex h-8 w-8 items-center justify-center"
              title="Previous Player"
              aria-label="Previous Player"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="text-center min-w-[160px]">
              <div className="font-mono-num text-[9px] font-extrabold uppercase tracking-widest text-[#F23E5C]">
                SPECTATING · ALIVE: {aliveMpCount}
              </div>
              <div className="font-arcade text-lg font-black uppercase tracking-wider text-[#F4F1EA]">
                {hud.spectatingName ?? 'ARENA OVERVIEW'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => manager.cycleSpectateTarget(1)}
              className="btn-arcade btn-steel flex h-8 w-8 items-center justify-center"
              title="Next Player"
              aria-label="Next Player"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : (
      <div className="flex items-end justify-between gap-1.5 sm:gap-3">
        {/* Bottom Left: Industrial Virtual Joystick (touch) + Single-Tile Scrollable Linkage Selector */}
        <div className="flex flex-col items-start gap-2.5">
          {isTouch && !isPad && (
            <div
              onPointerDown={handleJoyDown}
              onPointerMove={(e) => {
                if (e.pointerId === joyRef.current.id) updateJoy(e.clientX, e.clientY);
              }}
              onPointerUp={(e) => {
                if (e.pointerId === joyRef.current.id) endJoy();
              }}
              onPointerCancel={(e) => {
                if (e.pointerId === joyRef.current.id) endJoy();
              }}
              className="pointer-events-auto relative flex h-24 w-24 items-center justify-center rounded-full border-[3px] border-[#090D16] bg-[#161E2C]/85 shadow-[0_4px_0_#090D16,inset_0_0_0_3px_#2D3950] touch-none select-none"
            >
              <span className="pointer-events-none absolute top-1.5 h-1.5 w-1.5 rounded-full bg-[#FFB020]/70" />
              <span className="pointer-events-none absolute bottom-1.5 h-1.5 w-1.5 rounded-full bg-[#FFB020]/70" />
              <span className="pointer-events-none absolute left-1.5 h-1.5 w-1.5 rounded-full bg-[#FFB020]/70" />
              <span className="pointer-events-none absolute right-1.5 h-1.5 w-1.5 rounded-full bg-[#FFB020]/70" />
              <div
                className="h-10 w-10 rounded-full border-2 border-[#090D16] bg-[#FFB020] shadow-[0_3px_0_#9E5700,inset_0_2px_0_rgba(255,255,255,0.6)]"
                style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
              />
            </div>
          )}

          {/* Single-Tile Side-Scrollable Linkage Box */}
          <div
            className={`pointer-events-auto plate-steel flex flex-col items-center gap-1 px-2 sm:px-2.5 py-1.5 w-[154px] sm:w-[216px] ${
              tensionCritical ? 'animate-tension-jitter' : ''
            }`}
          >
            <div className="flex w-full items-center gap-1">
              <button
                type="button"
                onClick={() => cycleTether(-1)}
                disabled={visibleTethers.length <= 1}
                className={`flex h-8 w-7 shrink-0 items-center justify-center rounded-[3px] border-2 border-[#090D16] bg-[#121926] text-[#C8D0DE] transition ${
                  visibleTethers.length > 1
                    ? 'hover:bg-[#1E283B] hover:text-[#F4F1EA] active:translate-y-0.5 cursor-pointer'
                    : 'opacity-40 cursor-default'
                }`}
                title="Previous Linkage"
                aria-label="Previous Linkage"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <div className="min-w-0 flex-1 overflow-hidden rounded-[3px] border-2 border-[#090D16] bg-[#0B101A]">
                <div
                  className="flex transition-transform duration-200 ease-out"
                  style={{ transform: `translateX(-${activeTetherIdx * 100}%)` }}
                >
                  {visibleTethers.map((id) => {
                    const cfg = TETHER_TYPES[id];
                    return (
                      <div
                        key={id}
                        className="flex h-7 w-full shrink-0 items-center justify-center gap-1.5 px-2 font-arcade text-xs sm:text-sm font-black uppercase tracking-wider text-[#090D16] shadow-[inset_0_1px_0_rgba(255,255,255,0.5)]"
                        style={{ backgroundColor: cfg.color }}
                        title={cfg.name}
                      >
                        <TetherIcon id={id} className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{cfg.shortName}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => cycleTether(1)}
                disabled={visibleTethers.length <= 1}
                className={`flex h-8 w-7 shrink-0 items-center justify-center rounded-[3px] border-2 border-[#090D16] bg-[#121926] text-[#C8D0DE] transition ${
                  visibleTethers.length > 1
                    ? 'hover:bg-[#1E283B] hover:text-[#F4F1EA] active:translate-y-0.5 cursor-pointer'
                    : 'opacity-40 cursor-default'
                }`}
                title="Next Linkage (Q)"
                aria-label="Next Linkage"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Anchor slot pips + live peak rope tension bar + cycle hint */}
            <div className="flex w-full items-center justify-between gap-1.5 px-0.5">
              <div className="flex items-center gap-1">
                {Array.from({ length: hud.maxTethers }).map((_, i) => {
                  const filled = i < hud.activeTethers;
                  return (
                    <span
                      key={i}
                      className="h-2 w-2 sm:w-2.5 rounded-[1px] border border-[#090D16]"
                      style={{ backgroundColor: filled ? activeCfg.color : '#0E1420' }}
                    />
                  );
                })}
                <span className="ml-0.5 font-mono-num text-[10px] font-extrabold text-[#F4F1EA]">
                  {hud.activeTethers}/{hud.maxTethers}
                </span>
              </div>

              <div className="flex items-center gap-1">
                {hud.activeTethers > 0 && (
                  <div
                    className="hidden sm:flex items-center gap-1"
                    title="Peak Rope Tension"
                  >
                    <div className="h-2 w-9 overflow-hidden rounded-[1px] border border-[#090D16] bg-[#0B101A]">
                      <div
                        className="h-full transition-all duration-75"
                        style={{ width: `${tensionPct}%`, backgroundColor: tensionColor }}
                      />
                    </div>
                  </div>
                )}
                {isPad ? (
                  <span className="inline-flex items-center gap-0.5">
                    <PadGlyph button="LB" brand={brand} size="xs" />
                    <PadGlyph button="RB" brand={brand} size="xs" />
                  </span>
                ) : (
                  !isTouch && (
                    <span className="hidden md:inline-flex">
                      <KeyCap label="Q" size="xs" />
                    </span>
                  )
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Center: Segmented HP Gauge */}
        <div
          className={`plate-steel skew-hud px-3 sm:px-4 py-1.5 sm:py-2 w-[132px] sm:w-[232px] ${
            !isGod && hpRatio <= 0.28 ? 'animate-hp-warn' : ''
          }`}
        >
          <div className="unskew-hud">
            <div className="flex items-baseline justify-between leading-none">
              <span className="font-arcade text-xs sm:text-sm font-black uppercase tracking-wider text-[#B4BCCB]">
                HULL
              </span>
              <span className="font-arcade text-base sm:text-xl font-black text-[#F4F1EA]">
                {isGod ? '∞' : hud.playerHp}
                {!isGod && (
                  <span className="font-mono-num text-[9px] sm:text-[10px] font-bold text-[#8E9AB0]">
                    /{hud.playerMaxHp}
                  </span>
                )}
              </span>
            </div>
            <div className="mt-1 flex gap-[2px] sm:gap-[3px] rounded-[2px] border-[1.5px] border-[#090D16] bg-[#0B101A] p-[2px]">
              {Array.from({ length: hpCells }).map((_, i) => (
                <span
                  key={i}
                  className="h-2 sm:h-2.5 flex-1 rounded-[1px] transition-colors duration-100"
                  style={{ backgroundColor: i < hpFilled ? hpColor : '#1E2738' }}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Bottom Right: Physical Action Switches (LINK on gamepad, CUT, DASH) */}
        <div className="pointer-events-auto flex items-end gap-1.5 sm:gap-2 touch-none select-none">
          {isPad && (
            <div
              className={`hidden sm:flex h-[54px] min-w-[50px] flex-col items-center justify-center gap-1 rounded-[5px] border-[2.5px] border-[#090D16] px-2.5 shadow-[0_4px_0_#0D131D,0_6px_0_#090D16] ${
                hud.hasSourceSelected
                  ? 'bg-[#18E6FF] text-[#090D16]'
                  : hud.reticleLocked
                    ? 'bg-[#2A3750] text-[#18E6FF]'
                    : 'bg-[#1A2232] text-[#8E9AB0]'
              }`}
            >
              <IconHook className="h-[18px] w-[18px]" />
              <PadGlyph button="RT" brand={brand} size="xs" />
            </div>
          )}

          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              if (hud.activeTethers > 0 || hud.hasSourceSelected) {
                manager.triggerSnapTether(false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                manager.triggerSnapTether(false);
              }
            }}
            disabled={hud.activeTethers === 0 && !hud.hasSourceSelected}
            className={`btn-arcade touch-none select-none flex h-[50px] sm:h-[54px] min-w-[46px] sm:min-w-[50px] flex-col items-center justify-center gap-1 px-2.5 sm:px-3 ${
              hud.activeTethers > 0 || hud.hasSourceSelected
                ? 'btn-coral'
                : 'btn-steel opacity-55 cursor-default'
            }`}
            title="Cut Tether (E / Right Click / B)"
            aria-label="Cut Tether"
          >
            <IconCutters className="h-[17px] w-[17px] sm:h-[18px] sm:w-[18px]" />
            {isTouch && !isPad ? (
              <span className="font-mono-num text-[9px] font-extrabold leading-none">CUT</span>
            ) : (
              <PromptGlyph device={hud.inputDevice} brand={brand} pad="B" kbm="E" size="xs" />
            )}
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              manager.triggerDodge();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                manager.triggerDodge();
              }
            }}
            className={`btn-arcade touch-none select-none relative overflow-hidden flex h-[50px] sm:h-[54px] min-w-[48px] sm:min-w-[54px] flex-col items-center justify-center gap-1 px-2.5 sm:px-3.5 ${
              hud.dodgeReadyRatio >= 1 ? 'btn-cyan' : 'btn-steel text-[#9AA6BA]'
            }`}
            title="Dodge Dash (SPACE / LT)"
            aria-label="Dodge Dash"
          >
            {hud.dodgeReadyRatio < 1 && (
              <div
                className="pointer-events-none absolute bottom-0 left-0 right-0 bg-[#18E6FF]/35 transition-all duration-75"
                style={{ height: `${Math.round(hud.dodgeReadyRatio * 100)}%` }}
              />
            )}
            <IconDash className="relative h-[17px] w-[17px] sm:h-[18px] sm:w-[18px]" />
            <span className="relative flex">
              {isTouch && !isPad ? (
                <span className="font-mono-num text-[9px] font-extrabold leading-none">DASH</span>
              ) : (
                <PromptGlyph device={hud.inputDevice} brand={brand} pad="LT" kbm="SPC" size="xs" />
              )}
            </span>
          </button>
        </div>
      </div>
      )}
    </div>
  );
}
