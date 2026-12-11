import { ARENA_ORDER, ARENAS } from '@/config/arenas';
import { PLAYER_SKINS, RANKS } from '@/config/constants';
import type { ArenaId, GameSettings, SaveData, TetherTypeId } from '@/core/types';
import { TETHER_ORDER, TETHER_TYPES } from '@/tether/TetherTypes';

const STORAGE_KEY = 'snapline_save_v1';

function createDefaultMastery(): SaveData['arenaMastery'] {
  const m = {} as SaveData['arenaMastery'];
  for (const id of ARENA_ORDER) {
    m[id] = { bestScore: 0, bestWave: 0, runs: 0 };
  }
  return m;
}

function createDefaultSave(): SaveData {
  return {
    xp: 0,
    bestScore: 0,
    bestCombo: 0,
    totalRuns: 0,
    totalEliminations: 0,
    totalTethers: 0,
    selectedSkin: 'inventor',
    selectedTether: 'standard',
    selectedArena: ARENA_ORDER[0],
    completedPuzzles: [],
    arenaMastery: createDefaultMastery(),
    tutorialDone: false,
    settings: {
      muted: false,
      sfxVolume: 0.78,
      musicVolume: 0.36,
      screenShake: true,
      lowParticles: false,
      rumble: true,
      stickDeadzone: 0.16,
    },
  };
}

export class SaveManager {
  private data: SaveData;

  constructor() {
    this.data = this.load();
  }

  private load(): SaveData {
    const def = createDefaultSave();
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return def;
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      const selectedArena =
        parsed.selectedArena && parsed.selectedArena in ARENAS
          ? parsed.selectedArena
          : def.selectedArena;
      return {
        ...def,
        ...parsed,
        selectedArena,
        arenaMastery: {
          ...def.arenaMastery,
          ...(parsed.arenaMastery ?? {}),
        },
        settings: {
          ...def.settings,
          ...(parsed.settings ?? {}),
        },
        completedPuzzles: Array.isArray(parsed.completedPuzzles) ? parsed.completedPuzzles : [],
      };
    } catch {
      return def;
    }
  }

  public save(): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      // Ignore storage quota or sandboxed iframe errors
    }
  }

  public getData(): SaveData {
    const mastery = createDefaultMastery();
    for (const id of ARENA_ORDER) {
      if (this.data.arenaMastery[id]) {
        mastery[id] = { ...this.data.arenaMastery[id] };
      }
    }
    return {
      ...this.data,
      completedPuzzles: [...this.data.completedPuzzles],
      arenaMastery: mastery,
      settings: { ...this.data.settings },
    };
  }

  public getRankInfo(xp: number = this.data.xp): {
    rank: number;
    title: string;
    prevXp: number;
    nextXp: number;
  } {
    let idx = 0;
    for (let i = 0; i < RANKS.length; i++) {
      if (xp >= RANKS[i].xp) idx = i;
    }
    const cur = RANKS[idx];
    const next = RANKS[Math.min(RANKS.length - 1, idx + 1)];
    return {
      rank: cur.rank,
      title: cur.title,
      prevXp: cur.xp,
      nextXp: idx === RANKS.length - 1 ? cur.xp + 5000 : next.xp,
    };
  }

  public getUnlockedTethers(forceAll = false): TetherTypeId[] {
    if (forceAll) return [...TETHER_ORDER];
    const { rank } = this.getRankInfo();
    return TETHER_ORDER.filter((id) => TETHER_TYPES[id].unlockRank <= rank);
  }

  public getUnlocksBetween(rankBefore: number, rankAfter: number): string[] {
    if (rankAfter <= rankBefore) return [];
    const list: string[] = [];
    for (const id of TETHER_ORDER) {
      const cfg = TETHER_TYPES[id];
      if (cfg.unlockRank > rankBefore && cfg.unlockRank <= rankAfter) {
        list.push(`${cfg.name} Tether`);
      }
    }
    for (const skin of PLAYER_SKINS) {
      if (skin.unlockRank > rankBefore && skin.unlockRank <= rankAfter) {
        list.push(`${skin.name} Skin`);
      }
    }
    return list;
  }

  public recordRun(params: {
    arenaId: ArenaId;
    score: number;
    bestCombo: number;
    wavesSurvived: number;
    eliminations: number;
    tethers: number;
    xpEarned: number;
    completedPuzzleId?: string;
    countForBestScore: boolean;
  }): {
    isNewBest: boolean;
    rankBefore: number;
    rankAfter: number;
    newlyUnlocked: string[];
  } {
    const rankBefore = this.getRankInfo(this.data.xp).rank;
    this.data.xp += Math.max(0, Math.round(params.xpEarned));
    this.data.totalRuns += 1;
    this.data.totalEliminations += params.eliminations;
    this.data.totalTethers += params.tethers;
    if (params.bestCombo > this.data.bestCombo) {
      this.data.bestCombo = params.bestCombo;
    }

    let isNewBest = false;
    if (params.countForBestScore && params.score > this.data.bestScore) {
      this.data.bestScore = params.score;
      isNewBest = true;
    }

    const m = this.data.arenaMastery[params.arenaId];
    if (m) {
      m.runs += 1;
      if (params.countForBestScore && params.score > m.bestScore) {
        m.bestScore = params.score;
      }
      if (params.wavesSurvived > m.bestWave) {
        m.bestWave = params.wavesSurvived;
      }
    }

    if (
      params.completedPuzzleId &&
      !this.data.completedPuzzles.includes(params.completedPuzzleId)
    ) {
      this.data.completedPuzzles.push(params.completedPuzzleId);
    }

    const rankAfter = this.getRankInfo(this.data.xp).rank;
    const newlyUnlocked = this.getUnlocksBetween(rankBefore, rankAfter);
    this.save();
    return { isNewBest, rankBefore, rankAfter, newlyUnlocked };
  }

  public addBonusXp(amount: number): {
    rankBefore: number;
    rankAfter: number;
    newlyUnlocked: string[];
  } {
    const rankBefore = this.getRankInfo(this.data.xp).rank;
    this.data.xp += Math.max(0, Math.round(amount));
    const rankAfter = this.getRankInfo(this.data.xp).rank;
    const newlyUnlocked = this.getUnlocksBetween(rankBefore, rankAfter);
    this.save();
    return { rankBefore, rankAfter, newlyUnlocked };
  }

  public updateSettings(patch: Partial<GameSettings>): GameSettings {
    this.data.settings = { ...this.data.settings, ...patch };
    this.save();
    return { ...this.data.settings };
  }

  public setSelectedArena(arenaId: ArenaId): void {
    this.data.selectedArena = arenaId;
    this.save();
  }

  public setSelectedSkin(skinId: string): void {
    const skin = PLAYER_SKINS.find((s) => s.id === skinId);
    if (!skin) return;
    if (skin.unlockRank > this.getRankInfo().rank) return;
    this.data.selectedSkin = skinId;
    this.save();
  }

  public setSelectedTether(tetherId: TetherTypeId): void {
    if (!this.getUnlockedTethers().includes(tetherId)) return;
    this.data.selectedTether = tetherId;
    this.save();
  }

  public getSelectedSkin(): string {
    return this.data.selectedSkin;
  }

  public isTutorialDone(): boolean {
    return this.data.tutorialDone;
  }

  public markTutorialDone(): void {
    if (!this.data.tutorialDone) {
      this.data.tutorialDone = true;
      this.save();
    }
  }
}
