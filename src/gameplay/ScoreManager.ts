import { COMBO } from '@/config/constants';
import type { ScoreBreakdown } from '@/core/types';

export class ScoreManager {
  public score = 0;
  public comboCount = 0;
  public bestCombo = 0;
  public comboTimer = 0;
  public comboLabel = '';

  public enemiesEliminated = 0;
  public tethersCreated = 0;
  public tethersSnapped = 0;
  public explosionsTriggered = 0;
  public wavesCompleted = 0;

  private readonly usedObjectIds = new Set<number>();

  public breakdown: ScoreBreakdown = {
    eliminations: 0,
    chainReactions: 0,
    objectCollisions: 0,
    environmentalKills: 0,
    wavesSurvived: 0,
    creativeBonus: 0,
  };

  public reset(): void {
    this.score = 0;
    this.comboCount = 0;
    this.bestCombo = 0;
    this.comboTimer = 0;
    this.comboLabel = '';
    this.enemiesEliminated = 0;
    this.tethersCreated = 0;
    this.tethersSnapped = 0;
    this.explosionsTriggered = 0;
    this.wavesCompleted = 0;
    this.usedObjectIds.clear();
    this.breakdown = {
      eliminations: 0,
      chainReactions: 0,
      objectCollisions: 0,
      environmentalKills: 0,
      wavesSurvived: 0,
      creativeBonus: 0,
    };
  }

  public markObjectUsed(id: number): void {
    this.usedObjectIds.add(id);
  }

  public getObjectsUsedCount(): number {
    return this.usedObjectIds.size;
  }

  public getComboRatio(): number {
    return this.comboCount > 0 ? Math.max(0, Math.min(1, this.comboTimer / COMBO.WINDOW_SEC)) : 0;
  }

  public update(dtSec: number): void {
    if (this.comboTimer > 0) {
      this.comboTimer -= dtSec;
      if (this.comboTimer <= 0) {
        this.comboTimer = 0;
        this.comboCount = 0;
        this.comboLabel = '';
      }
    }
  }

  public bumpCombo(label?: string): number {
    this.comboCount += 1;
    this.comboTimer = COMBO.WINDOW_SEC;
    if (this.comboCount > this.bestCombo) {
      this.bestCombo = this.comboCount;
    }
    this.comboLabel = label ?? this.getComboCallout(this.comboCount);

    if (this.comboCount >= 2) {
      const bonus = Math.round(75 * Math.min(12, this.comboCount));
      this.breakdown.chainReactions += bonus;
      this.score += bonus;
    }
    return this.comboCount;
  }

  public addCollision(intensity: number): number {
    const pts = Math.round(Math.min(140, 25 + intensity * 9));
    this.breakdown.objectCollisions += pts;
    this.score += pts;
    return pts;
  }

  public addElimination(
    basePoints: number,
    cause: 'explosion' | 'collision' | 'hazard' | 'enemy_slam' | 'volatile'
  ): { total: number; combo: number; label: string } {
    this.enemiesEliminated += 1;
    const label =
      cause === 'explosion'
        ? 'BLAST KO!'
        : cause === 'enemy_slam'
          ? 'BOWLING KO!'
          : cause === 'hazard'
            ? 'HAZARD KO!'
            : cause === 'volatile'
              ? 'VOLATILE KO!'
              : 'SMASH KO!';

    const combo = this.bumpCombo(label);
    const mult = 1 + Math.min(3.5, (combo - 1) * 0.25);
    const elimPts = Math.round(basePoints * mult);

    this.breakdown.eliminations += elimPts;
    this.score += elimPts;

    let extra = 0;
    if (cause === 'explosion' || cause === 'hazard' || cause === 'volatile') {
      extra = Math.round(140 * mult);
      this.breakdown.environmentalKills += extra;
      this.score += extra;
    } else if (cause === 'enemy_slam') {
      extra = Math.round(180 * mult);
      this.breakdown.creativeBonus += extra;
      this.score += extra;
    }

    return { total: elimPts + extra, combo, label: this.getComboCallout(combo) || label };
  }

  public addCreativeBonus(points: number): void {
    this.breakdown.creativeBonus += points;
    this.score += points;
  }

  public addWaveBonus(waveNumber: number): number {
    this.wavesCompleted = Math.max(this.wavesCompleted, waveNumber);
    const pts = 350 + waveNumber * 150;
    this.breakdown.wavesSurvived += pts;
    this.score += pts;
    return pts;
  }

  public getComboCallout(count: number): string {
    if (count >= 10) return 'CHAOS OVERLORD!';
    if (count >= 7) return 'CHAOS ENGINEER!';
    if (count >= 5) return 'CHAIN REACTION!';
    if (count >= 3) return 'COMBO SURGE!';
    if (count === 2) return 'DOUBLE HIT!';
    return '';
  }

  public getBestComboTitle(): string {
    const c = this.bestCombo;
    if (c >= 10) return 'PHYSICS MENACE';
    if (c >= 7) return 'CHAOS ENGINEER';
    if (c >= 5) return 'CHAIN ARCHITECT';
    if (c >= 3) return 'SNAP SPECIALIST';
    if (c >= 1) return 'WIRE RUNNER';
    return 'SCRAP TINKERER';
  }
}
