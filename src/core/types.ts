import type { Collider, RigidBody } from '@dimforge/rapier3d-compat';

export type ScreenPhase = 'menu' | 'playing' | 'paused' | 'results';

export type GameMode = 'survival' | 'puzzle' | 'sandbox';

export type InputDevice = 'mouse' | 'gamepad' | 'touch';

export type GamepadBrand = 'xbox' | 'playstation' | 'nintendo';

export type PadNavAction =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'confirm'
  | 'cancel'
  | 'lb'
  | 'rb'
  | 'x'
  | 'y'
  | 'start'
  | 'select';

export interface InputStatus {
  device: InputDevice;
  gamepadConnected: boolean;
  gamepadBrand: GamepadBrand;
  gamepadName: string;
}

export type ArenaId =
  | 'scrapyard'
  | 'neon_lab'
  | 'construction'
  | 'kinetic_spire'
  | 'magnet_ball_pit'
  | 'shatter_bridge_archipelago'
  | 'pressure_cooker'
  | 'pendulum_promenade';

export type TetherTypeId = 'standard' | 'bouncy' | 'magnetic' | 'chain' | 'volatile';

export type ObjectKind =
  | 'crate'
  | 'barrel'
  | 'bowling_ball'
  | 'metal_block'
  | 'rubber_ball'
  | 'tnt'
  | 'ice_block'
  | 'balloon'
  | 'rocket'
  | 'wrecking_ball'
  | 'shield_block'
  | 'pylon';

export type EnemyKind = 'grunt' | 'tank' | 'drone' | 'runner' | 'bomber';

export type EnemyAIState =
  | 'IDLE'
  | 'PATROL'
  | 'DETECT_PLAYER'
  | 'CHASE'
  | 'ATTACK'
  | 'RECOVER'
  | 'STRUGGLE'
  | 'STAGGER'
  | 'LAUNCHED';

export type DeviceKind = 'spring_pad' | 'fan' | 'magnet' | 'conveyor' | 'shock_pad' | 'target_zone';

export type EntityCategory = 'player' | 'object' | 'enemy';

export interface Entity {
  id: number;
  category: EntityCategory;
  body: RigidBody;
  collider: Collider;
  // Cached world transform synced from the physics engine (y is up)
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  // Previous-step velocity used to estimate impact strength
  pvx: number;
  pvy: number;
  pvz: number;
  radius: number;
  height: number;
  restY: number;
  mass: number;
  hp: number;
  maxHp: number;
  isStatic: boolean;
  isMagnetic: boolean;
  tetherable: boolean;
  tetherLocked?: boolean;
  destroyed: boolean;
  spawnTime: number;
  hitFlash: number;
  squash: number;
  squashVel: number;
  // Optional subtype tags
  objectKind?: ObjectKind;
  enemyKind?: EnemyKind;
  // Multiplayer sync metadata
  netKey?: string;
  isRemote?: boolean;
  remoteSkinId?: string;
  remoteName?: string;
  // Object-specific runtime state
  fuseTimer?: number;
  fuseMax?: number;
  rocketActive?: boolean;
  rocketTimer?: number;
  dirX?: number;
  dirY?: number;
  dirZ?: number;
  // Enemy-specific runtime state
  aiState?: EnemyAIState;
  aiTimer?: number;
  patrolX?: number;
  patrolZ?: number;
  attackCooldown?: number;
  stunTimer?: number;
  facingAngle?: number;
  walkPhase?: number;
  lastTetheredByPlayer?: number;
  lastHitByObjectTime?: number;
  lastHitCause?: 'explosion' | 'collision' | 'hazard' | 'enemy_slam' | 'volatile';
  // Player-specific runtime state
  dodgeTimer?: number;
  dodgeCooldown?: number;
  dodgeDirX?: number;
  dodgeDirZ?: number;
  invulnTimer?: number;
  spoolAngle?: number;
}

export interface ArenaDevice {
  id: string;
  kind: DeviceKind;
  x: number;
  z: number;
  radius: number;
  width?: number;
  depth?: number;
  dirX?: number;
  dirZ?: number;
  strength: number;
  phase: number;
  cooldown: number;
  active: boolean;
}

export interface TetherTypeConfig {
  id: TetherTypeId;
  name: string;
  shortName: string;
  color: string;
  colorHex: number;
  glowHex: number;
  restLength: number;
  restRatio: number;
  stiffness: number;
  preload: number; // constant pre-tension (N) that makes even short pulls snap objects together
  damping: number;
  maxTension: number;
  breakThreshold: number;
  maxLength: number;
  energyTransfer: number;
  magneticBonus: number;
  repelWhenCompressed: boolean;
  volatileBurst: boolean;
  unlockRank: number;
  description: string;
}

export interface TetherInstance {
  id: number;
  typeId: TetherTypeId;
  entityAId: number;
  entityBId: number;
  restLength: number;
  currentLength: number;
  tension: number;
  tensionRatio: number;
  overloadTimer: number;
  charge: number;
  age: number;
  pulseProgress: number;
  permanent?: boolean;
  isHovered?: boolean;
}

export interface ScoreBreakdown {
  eliminations: number;
  chainReactions: number;
  objectCollisions: number;
  environmentalKills: number;
  wavesSurvived: number;
  creativeBonus: number;
}

export interface ReplayEntitySample {
  id: number;
  cat: EntityCategory;
  kind: string;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  r: number;
  h: number;
  hpRatio: number;
  primed: boolean;
}

export interface ReplayTetherSample {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  typeId: TetherTypeId;
  tensionRatio: number;
}

export interface ReplayEventSample {
  t: number;
  x: number;
  y: number;
  z: number;
  kind: 'explosion' | 'snap' | 'ko' | 'combo' | 'connect';
  label?: string;
  radius?: number;
  color: string;
}

export interface ReplayFrame {
  t: number;
  chaosIntensity: number;
  entities: ReplayEntitySample[];
  tethers: ReplayTetherSample[];
  events: ReplayEventSample[];
}

export interface ReplayClip {
  arenaId: ArenaId;
  frames: ReplayFrame[];
  peakCombo: number;
  headline: string;
  durationSec: number;
}

export interface PuzzleObjectiveState {
  puzzleId: string;
  title: string;
  objectiveText: string;
  constraintText: string;
  current: number;
  target: number;
  completed: boolean;
  failed: boolean;
  failReason?: string;
  index: number;
  total: number;
}

export interface HudSnapshot {
  phase: ScreenPhase;
  mode: GameMode;
  arenaId: ArenaId;
  wave: number;
  waveBanner: string | null;
  enemiesRemaining: number;
  score: number;
  bestScore: number;
  comboCount: number;
  comboTimerRatio: number;
  bestCombo: number;
  comboLabel: string;
  playerHp: number;
  playerMaxHp: number;
  dodgeReadyRatio: number;
  activeTethers: number;
  maxTethers: number;
  peakTensionRatio: number;
  selectedTetherType: TetherTypeId;
  unlockedTethers: TetherTypeId[];
  hasSourceSelected: boolean;
  hasHoveredTether: boolean;
  reticleLocked: boolean;
  totalTethersMade: number;
  sandboxInvincible: boolean;
  sandboxPadFocus: boolean;
  inputDevice: InputDevice;
  gamepadConnected: boolean;
  gamepadBrand: GamepadBrand;
  puzzle: PuzzleObjectiveState | null;
  reviveAvailable: boolean;
  fps: number;
  statusToast: string | null;
  spectating?: boolean;
  spectatingTargetId?: string | null;
  spectatingName?: string | null;
}

export interface RunResultSnapshot {
  mode: GameMode;
  arenaId: ArenaId;
  victory: boolean;
  score: number;
  bestScore: number;
  isNewBest: boolean;
  bestCombo: number;
  bestComboTitle: string;
  wavesSurvived: number;
  enemiesEliminated: number;
  objectsUsed: number;
  tethersCreated: number;
  tethersSnapped: number;
  explosionsTriggered: number;
  durationSec: number;
  breakdown: ScoreBreakdown;
  xpEarned: number;
  totalXp: number;
  rankBefore: number;
  rankAfter: number;
  rankTitle: string;
  nextRankXp: number;
  prevRankXp: number;
  newlyUnlocked: string[];
  canRevive: boolean;
  canDoubleXp: boolean;
  doubleXpClaimed: boolean;
  puzzleIndex?: number;
  hasNextPuzzle?: boolean;
  replay: ReplayClip | null;
}

export interface GameSettings {
  muted: boolean;
  sfxVolume: number;
  musicVolume: number;
  screenShake: boolean;
  lowParticles: boolean;
  rumble: boolean;
  stickDeadzone: number;
}

export interface ArenaMastery {
  bestScore: number;
  bestWave: number;
  runs: number;
}

export interface SaveData {
  xp: number;
  bestScore: number;
  bestCombo: number;
  totalRuns: number;
  totalEliminations: number;
  totalTethers: number;
  selectedSkin: string;
  selectedTether: TetherTypeId;
  selectedArena: ArenaId;
  completedPuzzles: string[];
  arenaMastery: Record<ArenaId, ArenaMastery>;
  tutorialDone: boolean;
  settings: GameSettings;
}

export interface ArenaConfig {
  id: ArenaId;
  number: string;
  name: string;
  subtitle: string;
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  floorBase: string;
  floorAlt: string;
  floorGrid: string;
  slabColor: string;
  wallColor: string;
  accent: string;
  accentHex: number;
  hazardColor: string;
  hazardHex: number;
  fogHex: number;
  devices: Omit<ArenaDevice, 'phase' | 'cooldown' | 'active'>[];
  initialObjects: { kind: ObjectKind; x: number; z: number }[];
  permanentLinks?: { aIndex: number; bIndex: number; typeId: TetherTypeId; restLength: number }[];
  dropPool: ObjectKind[];
}

export interface PuzzleConfig {
  id: string;
  number: string;
  title: string;
  arenaId: ArenaId;
  objectiveText: string;
  constraintText: string;
  maxTethers: number;
  allowedTethers: TetherTypeId[];
  goalType: 'eliminate_all' | 'tank_in_zone' | 'chain_count';
  goalTarget: number;
  playerSpawn: { x: number; z: number };
  devices: Omit<ArenaDevice, 'phase' | 'cooldown' | 'active'>[];
  objects: { kind: ObjectKind; x: number; z: number; tetherLocked?: boolean }[];
  permanentLinks?: { aIndex: number; bIndex: number; typeId: TetherTypeId; restLength: number }[];
  enemies: { kind: EnemyKind; x: number; z: number }[];
}
