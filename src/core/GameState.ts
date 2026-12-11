import type {
  ArenaId,
  Entity,
  GameMode,
  InputStatus,
  ObjectKind,
  EnemyKind,
  TetherTypeId,
  ArenaDevice,
  PuzzleObjectiveState,
  ScreenPhase
} from '@/core/types';

export interface GameState {
  phase: ScreenPhase;
  mode: GameMode;
  arenaId: ArenaId;
  simTime: number;
  entities: Entity[];
  tethers: any[]; // Ideally defined in TetherTypes
  devices: ArenaDevice[];
  score: number;
  bestScore: number;
  comboCount: number;
  bestCombo: number;
  comboLabel: string;
  comboTimerRatio: number;
  playerHp: number;
  playerMaxHp: number;
  dodgeReadyRatio: number;
  activeTethers: number;
  maxTethers: number;
  peakTensionRatio: number;
  selectedTetherType: TetherTypeId;
  hasSourceSelected: boolean;
  reticleLocked: boolean;
  puzzle: PuzzleObjectiveState | null;
  inputStatus: InputStatus;
}
