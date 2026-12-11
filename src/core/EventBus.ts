import type {
  HudSnapshot,
  InputStatus,
  PadNavAction,
  RunResultSnapshot,
  SaveData,
} from '@/core/types';
import type { MatchEndedData, RoomSnapshot } from '@/multiplayer/MultiplayerClient';

export type GatePhase = 'idle' | 'closing' | 'closed' | 'opening';

export interface GameEvents {
  hud: HudSnapshot;
  results: RunResultSnapshot | null;
  save: SaveData;
  input: InputStatus;
  padNav: PadNavAction;
  gate: GatePhase;
  lobby: RoomSnapshot | null;
  matchEnded: MatchEndedData | null;
}

type Listener<T> = (payload: T) => void;

export class EventBus {
  private listeners: { [K in keyof GameEvents]?: Set<Listener<GameEvents[K]>> } = {};

  public on<K extends keyof GameEvents>(event: K, listener: Listener<GameEvents[K]>): () => void {
    let set = this.listeners[event] as Set<Listener<GameEvents[K]>> | undefined;
    if (!set) {
      set = new Set();
      this.listeners[event] = set as never;
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
    };
  }

  public emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    const set = this.listeners[event] as Set<Listener<GameEvents[K]>> | undefined;
    if (!set) return;
    set.forEach((fn) => fn(payload));
  }

  public clear(): void {
    this.listeners = {};
  }
}
