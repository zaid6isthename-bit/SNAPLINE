import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Crown, Flame, Mic, MicOff, Play, Swords, Users, Volume2, VolumeX, X } from 'lucide-react';
import { ARENA_ORDER, ARENAS } from '@/config/arenas';
import { PLAYER_SKINS } from '@/config/constants';
import type { GameManager } from '@/core/GameManager';
import type { ArenaId, SaveData } from '@/core/types';
import type { MultiplayerMode, RoomSnapshot } from '@/multiplayer/MultiplayerClient';
import { MultiplayerDialogController } from '@/multiplayer/MultiplayerDialogController';
import type { VoiceSnapshot } from '@/multiplayer/VoiceChatManager';

interface MultiplayerLobbyProps {
  manager: GameManager;
  save: SaveData;
  lobby: RoomSnapshot | null;
  onClose: () => void;
}

export function MultiplayerLobby({ manager, save, lobby, onClose }: MultiplayerLobbyProps) {
  const [playerName, setPlayerName] = useState('Player');
  const [joinCode, setJoinCode] = useState('');
  const [selectedMode, setSelectedMode] = useState<MultiplayerMode>('COOP_CHAOS');
  const [selectedArena, setSelectedArena] = useState<ArenaId>(save.selectedArena);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [voice, setVoice] = useState<VoiceSnapshot>(() => manager.mp.voice.getSnapshot());
  const dialogCtrlRef = useRef<MultiplayerDialogController | null>(null);
  if (!dialogCtrlRef.current) {
    dialogCtrlRef.current = new MultiplayerDialogController();
  }

  useEffect(() => {
    const ctrl = dialogCtrlRef.current!;
    ctrl.openDialog();
    const unsubVoice = manager.mp.voice.subscribe(setVoice);
    return () => {
      ctrl.resetDialogState();
      unsubVoice();
    };
  }, [manager]);

  const myId = manager.mp.getSessionId();
  const isHost = !!lobby && lobby.hostId === myId;
  const me = lobby ? lobby.players[myId] : undefined;
  const playersList = lobby
    ? Object.values(lobby.players).sort((a, b) => a.slot - b.slot)
    : [];

  const isAbortError = (err: unknown): boolean =>
    err instanceof DOMException && err.name === 'AbortError';

  const handleCreate = async () => {
    const ctrl = dialogCtrlRef.current!;
    if (ctrl.getIsClosing()) return;
    const { opId, signal } = ctrl.beginOperation();
    setBusy(true);
    setError(null);
    try {
      await manager.mp.createRoom(selectedMode, selectedArena, playerName, save.selectedSkin, signal);
    } catch (e) {
      if (isAbortError(e) || ctrl.isStale(opId, signal)) return;
      setError('Could not connect to multiplayer server. Please try again.');
    } finally {
      if (!ctrl.isStale(opId, signal)) setBusy(false);
    }
  };

  const handleQuick = async () => {
    const ctrl = dialogCtrlRef.current!;
    if (ctrl.getIsClosing()) return;
    const { opId, signal } = ctrl.beginOperation();
    setBusy(true);
    setError(null);
    try {
      await manager.mp.quickMatch(selectedMode, selectedArena, playerName, save.selectedSkin, signal);
    } catch (e) {
      if (isAbortError(e) || ctrl.isStale(opId, signal)) return;
      setError('Could not connect to multiplayer server. Please try again.');
    } finally {
      if (!ctrl.isStale(opId, signal)) setBusy(false);
    }
  };

  const handleJoinCode = async () => {
    const ctrl = dialogCtrlRef.current!;
    if (ctrl.getIsClosing()) return;
    const { opId, signal } = ctrl.beginOperation();
    setBusy(true);
    setError(null);
    try {
      await manager.mp.joinByCode(joinCode, playerName, save.selectedSkin, signal);
    } catch (e) {
      if (isAbortError(e) || ctrl.isStale(opId, signal)) return;
      setError(e instanceof Error ? e.message : 'Room not found or server offline.');
    } finally {
      if (!ctrl.isStale(opId, signal)) setBusy(false);
    }
  };

  const handleCopyCode = () => {
    if (!lobby) return;
    const text = `SNAP-${lobby.roomCode}`;
    void navigator.clipboard?.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleLeave = () => {
    dialogCtrlRef.current?.cancelMatchmaking(() => manager.mp.leaveRoomImmediate());
    setBusy(false);
  };

  const handleCancelDialog = () => {
    setBusy(false);
    dialogCtrlRef.current?.cancelDialog(onClose, () => {
      if (lobby) {
        manager.mp.leaveRoomImmediate();
      } else {
        manager.mp.cancelPendingOperations();
      }
    });
  };

  return (
    <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-[#060911]/82 p-3 sm:p-5">
      <div className="plate-heavy flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden">
        <div className="hazard-stripe h-2.5 w-full border-b-2 border-[#090D16]" />

        {/* Header */}
        <div className="flex items-center justify-between border-b-2 border-[#090D16] bg-[#161E2C] px-5 py-3">
          <div className="flex items-center gap-2.5">
            <Users className="h-6 w-6 text-[#18E6FF]" />
            <h2 className="font-arcade text-2xl sm:text-3xl font-black italic uppercase tracking-wider text-[#F4F1EA]">
              Multiplayer
            </h2>
            <span className="rounded-[2px] border border-[#090D16] bg-[#0B101A] px-2 py-0.5 font-mono-num text-[11px] font-extrabold text-[#FFB020]">
              2–4 PLAYERS
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCancelDialog}
              className="btn-arcade btn-steel px-3 py-1.5 text-xs font-black uppercase"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleCancelDialog}
              className="btn-arcade btn-steel flex h-9 w-9 items-center justify-center"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-4 sm:p-5 space-y-4">
          {error && (
            <div className="rounded-[4px] border-2 border-[#F23E5C] bg-[#2D1219] px-3 py-2 text-xs font-bold text-[#FFD6DC]">
              {error}
            </div>
          )}

          {!lobby ? (
            <>
              {/* Player Name */}
              <div className="rounded-[4px] border-2 border-[#090D16] bg-[#121926] p-3">
                <label className="block font-mono-num text-[10px] font-extrabold uppercase tracking-wider text-[#9AA6BA]">
                  // Pilot Callsign
                </label>
                <input
                  type="text"
                  maxLength={18}
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Enter your name"
                  className="mt-1.5 w-full rounded-[3px] border-2 border-[#090D16] bg-[#0B101A] px-3 py-2 font-arcade text-lg font-bold tracking-wide text-[#F4F1EA] outline-none focus:border-[#18E6FF]"
                />
              </div>

              {/* Mode Pick */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(
                  [
                    {
                      id: 'COOP_CHAOS' as const,
                      title: 'Chaos Co-op',
                      icon: Flame,
                      color: '#18E6FF',
                      desc: '2–4 players team up against escalating waves & chain reactions.',
                    },
                    {
                      id: 'TETHER_WARS' as const,
                      title: 'Tether Wars',
                      icon: Swords,
                      color: '#F23E5C',
                      desc: '2–4 players fight to be the last robot standing.',
                    },
                  ]
                ).map((m) => {
                  const Icon = m.icon;
                  const active = selectedMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedMode(m.id)}
                      className={`rounded-[4px] border-2 p-3 text-left transition cursor-pointer ${
                        active
                          ? 'border-[#18E6FF] bg-[#1E2A3E]'
                          : 'border-[#090D16] bg-[#121926] hover:bg-[#192233]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Icon className="h-4 w-4" style={{ color: m.color }} />
                        <span className="font-arcade text-lg font-black uppercase tracking-wider text-[#F4F1EA]">
                          {m.title}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#9AA6BA]">{m.desc}</p>
                    </button>
                  );
                })}
              </div>

              {/* Create / Quick Match */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCreate}
                  className="btn-arcade btn-amber flex items-center justify-center gap-2 py-2.5 text-lg font-black uppercase"
                >
                  <Users className="h-5 w-5" />
                  <span>{busy ? 'Connecting...' : 'Create Room'}</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleQuick}
                  className="btn-arcade btn-cyan flex items-center justify-center gap-2 py-2.5 text-lg font-black uppercase"
                >
                  <Play className="h-5 w-5 fill-current" />
                  <span>{busy ? 'Joining...' : 'Quick Match'}</span>
                </button>
              </div>

              {/* Join by Room Code */}
              <div className="rounded-[4px] border-2 border-[#090D16] bg-[#121926] p-3">
                <div className="font-mono-num text-[10px] font-extrabold uppercase tracking-wider text-[#FFB020]">
                  // Join Private Room
                </div>
                <div className="mt-1.5 flex gap-2">
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="SNAP-7K4P9M"
                    className="flex-1 rounded-[3px] border-2 border-[#090D16] bg-[#0B101A] px-3 py-1.5 font-mono-num text-sm font-extrabold uppercase tracking-widest text-[#F4F1EA] outline-none focus:border-[#FFB020]"
                  />
                  <button
                    type="button"
                    disabled={busy || !joinCode.trim()}
                    onClick={handleJoinCode}
                    className="btn-arcade btn-steel px-4 py-1.5 font-arcade text-base font-black uppercase"
                  >
                    Join
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Room Code & Invite Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border-2 border-[#090D16] bg-[#121926] px-3.5 py-2.5">
                <div>
                  <div className="font-mono-num text-[10px] font-extrabold uppercase tracking-wider text-[#9AA6BA]">
                    ROOM CODE
                  </div>
                  <div className="font-mono-num text-xl sm:text-2xl font-black tracking-widest text-[#FFB020]">
                    SNAP-{lobby.roomCode}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={voice.busy || voice.disabledByPlatform || !voice.supported}
                    onClick={() => void manager.mp.voice.toggleMic()}
                    className={`btn-arcade flex items-center gap-1.5 px-3 py-1.5 text-sm font-black uppercase ${
                      voice.micEnabled ? 'btn-emerald' : 'btn-steel'
                    }`}
                    title={
                      voice.disabledByPlatform
                        ? 'Voice chat disabled by platform settings'
                        : voice.micEnabled
                          ? 'Mute Microphone'
                          : 'Enable Live Voice Chat'
                    }
                  >
                    {voice.micEnabled ? (
                      <Mic className="h-4 w-4 text-[#090D16]" />
                    ) : (
                      <MicOff className="h-4 w-4 text-[#F23E5C]" />
                    )}
                    <span>
                      {voice.disabledByPlatform
                        ? 'Voice Off'
                        : voice.busy
                          ? 'Starting...'
                          : voice.micEnabled
                            ? 'Mic On'
                            : 'Mic Off'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="btn-arcade btn-cyan flex items-center gap-1.5 px-3 py-1.5 text-sm font-black uppercase"
                  >
                    {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    <span>{copied ? 'Copied!' : 'Copy Code'}</span>
                  </button>
                </div>
              </div>
              {voice.error && (
                <div className="rounded-[4px] border-2 border-[#090D16] bg-[#3B1722] px-3 py-1.5 text-xs font-semibold text-[#FF7A90]">
                  {voice.error}
                </div>
              )}

              {/* 4 Player Slots */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {[0, 1, 2, 3].map((slotIdx) => {
                  const p = playersList.find((x) => x.slot === slotIdx);
                  if (!p) {
                    return (
                      <div
                        key={slotIdx}
                        className="flex items-center justify-between rounded-[4px] border-2 border-dashed border-[#2C374D] bg-[#0E1420]/60 px-3 py-3 text-xs font-mono-num uppercase text-[#66738A]"
                      >
                        <span>Slot 0{slotIdx + 1}</span>
                        <span>Open</span>
                      </div>
                    );
                  }
                  const skin = PLAYER_SKINS.find((s) => s.id === p.skinId) ?? PLAYER_SKINS[0];
                  const isMe = p.sessionId === myId;
                  const isSpeaking = voice.speakingIds.includes(p.sessionId);
                  const isMutedPeer = voice.mutedPeerIds.includes(p.sessionId);
                  const micLive = isMe ? voice.micEnabled : !!p.micEnabled;
                  return (
                    <div
                      key={p.sessionId}
                      className={`flex items-center justify-between rounded-[4px] border-2 px-3 py-2.5 transition ${
                        isSpeaking
                          ? 'border-[#2ED573] bg-[#162C25]'
                          : isMe
                            ? 'border-[#18E6FF] bg-[#1A2638]'
                            : 'border-[#090D16] bg-[#121926]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="h-6 w-6 shrink-0 rounded-[3px] border-2 border-[#090D16]"
                          style={{ backgroundColor: `#${skin.accent.toString(16).padStart(6, '0')}` }}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-arcade text-base font-black uppercase text-[#F4F1EA]">
                              {p.name}
                            </span>
                            {p.isHost && <Crown className="h-3.5 w-3.5 shrink-0 text-[#FFB020]" />}
                            {isMe && (
                              <span className="rounded-[2px] bg-[#18E6FF] px-1 font-mono-num text-[9px] font-extrabold text-[#090D16]">
                                YOU
                              </span>
                            )}
                            {micLive && (
                              <Mic
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  isSpeaking ? 'text-[#2ED573] animate-pulse' : 'text-[#18E6FF]'
                                }`}
                              />
                            )}
                          </div>
                          <div className="font-mono-num text-[10px] text-[#9AA6BA]">
                            SLOT 0{slotIdx + 1}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {!isMe && (
                          <button
                            type="button"
                            onClick={() => manager.mp.voice.togglePeerMute(p.sessionId)}
                            className="flex h-6 w-6 items-center justify-center rounded-[3px] border border-[#090D16] bg-[#1D2534] hover:bg-[#273247] cursor-pointer"
                            title={isMutedPeer ? `Unmute ${p.name}` : `Mute ${p.name}`}
                          >
                            {isMutedPeer ? (
                              <VolumeX className="h-3.5 w-3.5 text-[#F23E5C]" />
                            ) : (
                              <Volume2 className="h-3.5 w-3.5 text-[#C4CCD9]" />
                            )}
                          </button>
                        )}
                        <span
                          className={`rounded-[2px] border border-[#090D16] px-2 py-0.5 font-mono-num text-[10px] font-extrabold uppercase ${
                            p.ready
                              ? 'bg-[#2ED573] text-[#090D16]'
                              : 'bg-[#1D2534] text-[#9AA6BA]'
                          }`}
                        >
                          {p.ready ? 'Ready' : 'Waiting'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Match Config (Host Editable) */}
              <div className="rounded-[4px] border-2 border-[#090D16] bg-[#121926] p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono-num text-[10px] font-extrabold uppercase tracking-wider text-[#9AA6BA]">
                    // Match Settings {isHost ? '(Host)' : '(Host Controlled)'}
                  </span>
                  <div className="flex gap-1.5">
                    {(['COOP_CHAOS', 'TETHER_WARS'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        disabled={!isHost}
                        onClick={() => manager.mp.setConfig(m, lobby.arenaId)}
                        className={`rounded-[3px] border-2 border-[#090D16] px-2.5 py-1 font-arcade text-xs font-black uppercase ${
                          lobby.mode === m
                            ? 'bg-[#FFB020] text-[#090D16]'
                            : 'bg-[#1D2534] text-[#9AA6BA]'
                        } ${isHost ? 'cursor-pointer' : 'opacity-75 cursor-default'}`}
                      >
                        {m === 'COOP_CHAOS' ? 'Chaos Co-op' : 'Tether Wars'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {ARENA_ORDER.map((id) => {
                    const a = ARENAS[id];
                    const active = lobby.arenaId === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        disabled={!isHost}
                        onClick={() => manager.mp.setConfig(lobby.mode, id)}
                        className={`rounded-[3px] border border-[#090D16] px-2 py-1 font-mono-num text-[10px] font-extrabold uppercase ${
                          active
                            ? 'bg-[#18E6FF] text-[#090D16]'
                            : 'bg-[#0B101A] text-[#9AA6BA]'
                        } ${isHost ? 'cursor-pointer hover:text-[#F4F1EA]' : 'opacity-75 cursor-default'}`}
                      >
                        {a.number} · {a.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Bottom Lobby Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleLeave}
                  className="btn-arcade btn-coral px-4 py-2 text-sm font-black uppercase"
                >
                  Leave Room
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => manager.mp.setReady(!me?.ready)}
                    className={`btn-arcade px-4 py-2 text-sm font-black uppercase ${
                      me?.ready ? 'btn-cyan' : 'btn-steel'
                    }`}
                  >
                    {me?.ready ? 'Ready ✓' : 'Ready Up'}
                  </button>
                  {isHost && (
                    <button
                      type="button"
                      onClick={() => manager.mp.startMatch()}
                      className="btn-arcade btn-amber flex items-center gap-1.5 px-5 py-2 text-base font-black uppercase"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      <span>Start Match</span>
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
