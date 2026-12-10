// Core simulation, world, palette, and gameplay constants (true 3D — Y is up, arena plane is X/Z)

export const PHYSICS = {
  FIXED_DT_SEC: 1 / 60,
  MAX_FRAME_DT_SEC: 0.05,
  MAX_SUBSTEPS: 4,
  ARENA_HALF_SIZE: 23,
  WALL_HEIGHT: 44,
  WALL_THICKNESS: 2,
  FLOOR_HALF: 34,
  FLOOR_THICKNESS: 2,
  GRAVITY: 30,
  MAX_BODY_SPEED: 38,
  MIN_TETHER_DIST: 0.001,
  MAX_ACTIVE_TETHERS_DEFAULT: 6,
  MAX_TETHER_CONNECT_RANGE: 31,
  COLLISION_COOLDOWN_MS: 120,
} as const;

export const PLAYER = {
  RADIUS: 1.0,
  MASS: 3.6,
  MAX_HP: 100,
  MAX_SPEED: 17,
  ACCEL: 95,
  AIR_CONTROL: 0.42,
  DODGE_SPEED: 31,
  DODGE_HOP: 9.5,
  DODGE_DURATION_SEC: 0.22,
  DODGE_COOLDOWN_SEC: 1.25,
  INVULN_AFTER_HIT_SEC: 0.85,
} as const;

export const COMBO = {
  WINDOW_SEC: 3.4,
  SLOWMO_SCALE: 0.34,
  SLOWMO_DURATION_SEC: 0.32,
  HITSTOP_HEAVY_SEC: 0.038,
  HITSTOP_EXPLOSION_SEC: 0.058,
  HITSTOP_SNAP_SEC: 0.028,
} as const;

export const REPLAY = {
  SAMPLE_INTERVAL_SEC: 1 / 15,
  BUFFER_DURATION_SEC: 12,
  HIGHLIGHT_WINDOW_SEC: 6.5,
  MAX_SAMPLES: 180,
} as const;

export const PALETTE = {
  navy: '#090F1D',
  navyHex: 0x090f1d,
  navyMid: '#101A30',
  navyMidHex: 0x101a30,
  slate: '#23324D',
  slateHex: 0x23324d,
  slateLight: '#3B5175',
  slateLightHex: 0x3b5175,
  cyan: '#18E6FF',
  cyanHex: 0x18e6ff,
  cyanSoft: '#7AF4FF',
  cyanSoftHex: 0x7af4ff,
  amber: '#FFB020',
  amberHex: 0xffb020,
  amberSoft: '#FFD97D',
  amberSoftHex: 0xffd97d,
  coral: '#FF4D6D',
  coralHex: 0xff4d6d,
  coralWarm: '#FF6B4A',
  coralWarmHex: 0xff6b4a,
  violet: '#A855F7',
  violetHex: 0xa855f7,
  violetSoft: '#D8B4FE',
  violetSoftHex: 0xd8b4fe,
  lime: '#34D399',
  limeHex: 0x34d399,
  white: '#F5F7FA',
  whiteHex: 0xf5f7fa,
} as const;

// Rapier interaction-group membership bits (upper 16 bits of the group word)
export const COLLISION_CAT = {
  WALL: 0x0001,
  PLAYER: 0x0002,
  OBJECT: 0x0004,
  ENEMY: 0x0008,
} as const;

export const RANKS = [
  { rank: 1, title: 'Scrap Tinkerer', xp: 0 },
  { rank: 2, title: 'Wire Runner', xp: 700 },
  { rank: 3, title: 'Snap Specialist', xp: 1800 },
  { rank: 4, title: 'Momentum Hacker', xp: 3400 },
  { rank: 5, title: 'Chain Architect', xp: 5800 },
  { rank: 6, title: 'Chaos Engineer', xp: 9000 },
  { rank: 7, title: 'Elastic Overlord', xp: 14000 },
] as const;

export const PLAYER_SKINS = [
  {
    id: 'inventor',
    name: 'Cyan Inventor',
    suit: 0xf1f5f9,
    accent: 0x18e6ff,
    pack: 0x1e293b,
    unlockRank: 1,
  },
  {
    id: 'hazard',
    name: 'Amber Foreman',
    suit: 0xffb020,
    accent: 0xfff3c4,
    pack: 0x262626,
    unlockRank: 1,
  },
  {
    id: 'volt',
    name: 'Violet Spark',
    suit: 0x312e81,
    accent: 0xc084fc,
    pack: 0x0f172a,
    unlockRank: 2,
  },
  {
    id: 'crimson',
    name: 'Coral Demolition',
    suit: 0xff4d6d,
    accent: 0xffd166,
    pack: 0x1e1b2e,
    unlockRank: 3,
  },
] as const;
