import { Client, type Room } from '@colyseus/sdk';
import type { ArenaId } from '@/core/types';
import { VoiceChatManager } from '@/multiplayer/VoiceChatManager';
import type { CrazyGamesAdapter } from '@/platform/CrazyGamesAdapter';

export type MultiplayerMode = 'COOP_CHAOS' | 'TETHER_WARS';

export interface RemotePlayerState {
  sessionId: string;
  name: string;
  skinId: string;
  slot: number;
  ready: boolean;
  isHost: boolean;
  micEnabled?: boolean;
  spectator?: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  facingAngle: number;
  hp: number;
  alive: boolean;
  score: number;
  eliminations: number;
}

export interface RoomSnapshot {
  roomId: string;
  roomCode: string;
  mode: MultiplayerMode;
  arenaId: ArenaId;
  status: 'lobby' | 'playing' | 'results';
  hostId: string;
  maxPlayers: number;
  players: Record<string, RemotePlayerState>;
}

export interface RemoteTetherEvent {
  id: number;
  ownerId: string;
  sourceKey: string;
  targetKey: string;
  typeId: string;
  restLength: number;
}

export interface WorldObjectSnapshot {
  key: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface ScorecardEntry {
  sessionId: string;
  name: string;
  skinId: string;
  slot: number;
  alive: boolean;
  hp: number;
  score: number;
  eliminations: number;
  isWinner: boolean;
}

export interface MatchEndedData {
  matchId?: string;
  mode: MultiplayerMode;
  isDraw?: boolean;
  winnerId: string | null;
  winnerPlayerId?: string | null;
  winnerUsername?: string;
  winnerCharacterId?: string;
  serverTimestamp?: number;
  victoryAnimationId?: string;
  scorecard: ScorecardEntry[];
}

export interface MultiplayerCallbacks {
  onRoomState?: (state: RoomSnapshot | null) => void;
  onMatchStarted?: (data: { mode: MultiplayerMode; arenaId: ArenaId; seed: number; players: Record<string, RemotePlayerState> }) => void;
  onMatchLobby?: () => void;
  onMatchEnded?: (data: MatchEndedData) => void;
  onPlayerSync?: (player: RemotePlayerState) => void;
  onTetherCreated?: (t: RemoteTetherEvent) => void;
  onTetherBroken?: (id: number) => void;
  onWorldSnapshot?: (objects: WorldObjectSnapshot[]) => void;
  onFxEvent?: (ev: Record<string, unknown>) => void;
  onError?: (msg: string) => void;
}

function getServerEndpoints(): { ws: string; http: string } {
  const customWs = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_COLYSEUS_URL;
  if (customWs) {
    const cleanWs = customWs.replace(/\/+$/, '');
    const http = cleanWs.replace(/^ws(s?):\/\//, 'http$1://');
    return { ws: cleanWs, http };
  }
  const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
  if (host === 'localhost' || host === '127.0.0.1') {
    return { ws: 'ws://localhost:2567', http: 'http://localhost:2567' };
  }
  return {
    ws: 'wss://snapline-skdu.onrender.com',
    http: 'https://snapline-skdu.onrender.com',
  };
}

export class MultiplayerClient {
  private readonly sdk: CrazyGamesAdapter;
  private readonly callbacks: MultiplayerCallbacks;
  public readonly voice = new VoiceChatManager();
  private room: Room | null = null;
  private roomState: RoomSnapshot | null = null;
  private opSeq = 0;
  private pendingAbort: AbortController | null = null;
  private lastEndedMatchId: string | null = null;
  private readonly playerId: string;

  constructor(sdk: CrazyGamesAdapter, callbacks: MultiplayerCallbacks) {
    this.sdk = sdk;
    this.callbacks = callbacks;
    let stored = '';
    try {
      stored = window.sessionStorage.getItem('snapline_player_id') || '';
      if (!stored) {
        stored = `p_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
        window.sessionStorage.setItem('snapline_player_id', stored);
      }
    } catch {
      stored = `p_${Math.random().toString(36).slice(2, 10)}`;
    }
    this.playerId = stored;
  }

  public cancelPendingOperations(): void {
    ++this.opSeq;
    this.pendingAbort?.abort();
    this.pendingAbort = null;
  }

  private beginConnectOp(externalSignal?: AbortSignal): { opId: number; signal: AbortSignal } {
    this.pendingAbort?.abort();
    const ac = new AbortController();
    this.pendingAbort = ac;
    if (externalSignal) {
      if (externalSignal.aborted) ac.abort();
      else externalSignal.addEventListener('abort', () => ac.abort(), { once: true });
    }
    return { opId: ++this.opSeq, signal: ac.signal };
  }

  private isOpCancelled(opId: number, signal: AbortSignal): boolean {
    return opId !== this.opSeq || signal.aborted;
  }

  public isConnected(): boolean {
    return this.room !== null;
  }

  public getSessionId(): string {
    return this.room?.sessionId ?? '';
  }

  public getRoomState(): RoomSnapshot | null {
    return this.roomState;
  }

  public isHost(): boolean {
    return !!this.room && !!this.roomState && this.room.sessionId === this.roomState.hostId;
  }

  public async createRoom(
    mode: MultiplayerMode,
    arenaId: ArenaId,
    name: string,
    skinId: string,
    externalSignal?: AbortSignal
  ): Promise<RoomSnapshot> {
    this.leaveRoomImmediate();
    const { opId, signal } = this.beginConnectOp(externalSignal);
    const { ws } = getServerEndpoints();
    const client = new Client(ws);
    const room = await client.create('physics', { mode, arenaId, name, skinId, playerId: this.playerId });
    if (this.isOpCancelled(opId, signal)) {
      void room.leave(true).catch(() => {});
      throw new DOMException('Cancelled', 'AbortError');
    }
    this.attachRoom(room);
    return this.roomState!;
  }

  public async quickMatch(
    mode: MultiplayerMode,
    arenaId: ArenaId,
    name: string,
    skinId: string,
    externalSignal?: AbortSignal
  ): Promise<RoomSnapshot> {
    this.leaveRoomImmediate();
    const { opId, signal } = this.beginConnectOp(externalSignal);
    const { ws } = getServerEndpoints();
    const client = new Client(ws);
    const room = await client.joinOrCreate('physics', { mode, arenaId, name, skinId, playerId: this.playerId });
    if (this.isOpCancelled(opId, signal)) {
      void room.leave(true).catch(() => {});
      throw new DOMException('Cancelled', 'AbortError');
    }
    this.attachRoom(room);
    return this.roomState!;
  }

  public async joinByCode(
    code: string,
    name: string,
    skinId: string,
    externalSignal?: AbortSignal
  ): Promise<RoomSnapshot> {
    this.leaveRoomImmediate();
    const clean = code.trim().toUpperCase().replace(/^SNAP-/, '').replace(/[^A-Z0-9]/g, '');
    if (!clean) throw new Error('Enter a valid 6-character room code');
    const { opId, signal } = this.beginConnectOp(externalSignal);
    const { ws, http } = getServerEndpoints();
    const res = await fetch(`${http}/api/room/${encodeURIComponent(clean)}`, { signal });
    if (this.isOpCancelled(opId, signal)) {
      throw new DOMException('Cancelled', 'AbortError');
    }
    if (!res.ok) throw new Error('Room not found or expired');
    const { roomId } = (await res.json()) as { roomId: string };
    if (this.isOpCancelled(opId, signal)) {
      throw new DOMException('Cancelled', 'AbortError');
    }
    const client = new Client(ws);
    const room = await client.joinById(roomId, { name, skinId, playerId: this.playerId });
    if (this.isOpCancelled(opId, signal)) {
      void room.leave(true).catch(() => {});
      throw new DOMException('Cancelled', 'AbortError');
    }
    this.attachRoom(room);
    return this.roomState!;
  }

  public async joinByRoomId(
    roomId: string,
    name: string,
    skinId: string,
    externalSignal?: AbortSignal
  ): Promise<RoomSnapshot> {
    this.leaveRoomImmediate();
    const { opId, signal } = this.beginConnectOp(externalSignal);
    const { ws } = getServerEndpoints();
    const client = new Client(ws);
    const room = await client.joinById(roomId, { name, skinId, playerId: this.playerId });
    if (this.isOpCancelled(opId, signal)) {
      void room.leave(true).catch(() => {});
      throw new DOMException('Cancelled', 'AbortError');
    }
    this.attachRoom(room);
    return this.roomState!;
  }

  private attachRoom(room: Room): void {
    this.room = room;
    this.voice.setDisabledByPlatform(this.sdk.isChatDisabled());
    this.voice.attach(room, room.sessionId);
    room.onMessage('room:state', (state: RoomSnapshot) => {
      this.roomState = state;
      const count = Object.keys(state.players).length;
      this.sdk.updateRoom(state.roomId, state.status === 'lobby' && count < state.maxPlayers, state.roomCode);
      this.voice.syncPeers(Object.keys(state.players));
      this.callbacks.onRoomState?.(state);
    });
    room.onMessage('match:started', (data) => {
      this.lastEndedMatchId = null;
      this.callbacks.onMatchStarted?.(data);
    });
    room.onMessage('match:lobby', () => {
      this.lastEndedMatchId = null;
      this.callbacks.onMatchLobby?.();
    });
    const handleEnded = (data: MatchEndedData) => {
      if (data?.matchId && this.lastEndedMatchId === data.matchId) return;
      if (data?.matchId) this.lastEndedMatchId = data.matchId;
      this.callbacks.onMatchEnded?.(data);
    };
    room.onMessage('match:victory', handleEnded);
    room.onMessage('match:ended', handleEnded);
    room.onMessage('player:sync', (p: RemotePlayerState) => {
      if (this.roomState && this.roomState.players[p.sessionId]) {
        this.roomState.players[p.sessionId] = p;
        this.callbacks.onRoomState?.({ ...this.roomState, players: { ...this.roomState.players } });
      }
      this.callbacks.onPlayerSync?.(p);
    });
    room.onMessage('tether:created', (t: RemoteTetherEvent) => {
      this.callbacks.onTetherCreated?.(t);
    });
    room.onMessage('tether:broken', (d: { id: number }) => {
      this.callbacks.onTetherBroken?.(d.id);
    });
    room.onMessage('world:snapshot', (objs: WorldObjectSnapshot[]) => {
      this.callbacks.onWorldSnapshot?.(objs);
    });
    room.onMessage('fx:event', (ev: Record<string, unknown>) => {
      this.callbacks.onFxEvent?.(ev);
    });
    room.onLeave(() => {
      this.voice.detach();
      this.room = null;
      this.roomState = null;
      this.sdk.leftRoom();
      this.callbacks.onRoomState?.(null);
    });
    room.onError((_code, message) => {
      this.callbacks.onError?.(message || 'Connection error');
    });
    room.send('room:sync');
  }

  public setConfig(mode: MultiplayerMode, arenaId: ArenaId): void {
    this.room?.send('lobby:config', { mode, arenaId });
  }

  public setReady(ready: boolean): void {
    this.room?.send('player:ready', { ready });
  }

  public startMatch(): void {
    this.room?.send('match:start');
  }

  public rematch(): void {
    this.room?.send('match:rematch');
  }

  public sendPlayerState(data: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vz: number;
    facingAngle: number;
    hp: number;
    alive: boolean;
    score: number;
  }): void {
    this.room?.send('player:state', data);
  }

  public requestTether(sourceKey: string, targetKey: string, typeId: string, restLength: number): void {
    this.room?.send('tether:request', { sourceKey, targetKey, typeId, restLength });
  }

  public removeTether(id: number): void {
    this.room?.send('tether:remove', { id });
  }

  public sendWorldSnapshot(objects: WorldObjectSnapshot[]): void {
    this.room?.send('world:snapshot', objects);
  }

  public sendFxEvent(ev: Record<string, unknown>): void {
    this.room?.send('fx:event', ev);
  }

  public leaveRoomImmediate(): void {
    this.cancelPendingOperations();
    this.voice.detach();
    const r = this.room;
    this.room = null;
    this.roomState = null;
    this.sdk.leftRoom();
    this.callbacks.onRoomState?.(null);
    if (r) {
      void r.leave(true).catch(() => {});
    }
  }

  public async leaveRoom(): Promise<void> {
    this.leaveRoomImmediate();
  }
}
