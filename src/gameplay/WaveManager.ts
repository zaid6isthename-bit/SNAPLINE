import type { EnemyKind, ObjectKind } from '@/core/types';

export interface WavePlan {
  wave: number;
  banner: string;
  enemies: EnemyKind[];
  bonusObjects: ObjectKind[];
  activateExtraHazards: boolean;
}

export class WaveManager {
  public currentWave = 0;

  public reset(): void {
    this.currentWave = 0;
  }

  public nextWave(dropPool: ObjectKind[]): WavePlan {
    this.currentWave += 1;
    const w = this.currentWave;

    if (w === 1) {
      return {
        wave: 1,
        banner: 'WAVE 1 · FIRST SNAP',
        enemies: ['grunt', 'grunt', 'grunt'],
        bonusObjects: ['barrel', 'crate'],
        activateExtraHazards: false,
      };
    }

    if (w === 2) {
      return {
        wave: 2,
        banner: 'WAVE 2 · RUNNER PACK',
        enemies: ['grunt', 'grunt', 'grunt', 'runner', 'runner'],
        bonusObjects: ['barrel', 'crate', 'rubber_ball'],
        activateExtraHazards: false,
      };
    }

    if (w === 3) {
      return {
        wave: 3,
        banner: 'WAVE 3 · HEAVY TANK',
        enemies: ['tank', 'grunt', 'grunt', 'runner', 'runner'],
        bonusObjects: ['tnt', 'barrel', 'rocket', 'crate'],
        activateExtraHazards: false,
      };
    }

    if (w === 4) {
      return {
        wave: 4,
        banner: 'WAVE 4 · AIRBORNE & HAZARDS',
        enemies: ['drone', 'drone', 'grunt', 'runner', 'tank', 'runner'],
        bonusObjects: ['barrel', 'bowling_ball', 'balloon', 'ice_block', 'tnt'],
        activateExtraHazards: true,
      };
    }

    if (w === 5) {
      return {
        wave: 5,
        banner: 'WAVE 5 · VOLATILE CHALLENGE',
        enemies: ['bomber', 'bomber', 'tank', 'drone', 'runner', 'runner', 'grunt'],
        bonusObjects: ['tnt', 'barrel', 'barrel', 'rocket', 'bowling_ball', 'crate'],
        activateExtraHazards: true,
      };
    }

    // Wave 6+: Escalating bots & parts wave by wave (capped for smooth 60 FPS)
    const totalEnemies = Math.min(14, 5 + Math.floor(w * 0.9));
    const enemies: EnemyKind[] = [];
    const archetypes: EnemyKind[] = ['grunt', 'runner', 'drone', 'tank', 'bomber'];
    const eliteShift = Math.min(0.18, (w - 5) * 0.02);
    const weights = [
      Math.max(0.1, 0.28 - eliteShift),
      0.24,
      0.18 + eliteShift * 0.35,
      0.16 + eliteShift * 0.35,
      0.14 + eliteShift * 0.3,
    ];

    for (let i = 0; i < totalEnemies; i++) {
      let r = Math.random();
      let picked: EnemyKind = 'grunt';
      for (let j = 0; j < archetypes.length; j++) {
        r -= weights[j];
        if (r <= 0) {
          picked = archetypes[j];
          break;
        }
      }
      enemies.push(picked);
    }

    const bonusObjects: ObjectKind[] = ['barrel'];
    if (w % 2 === 0) bonusObjects.push('tnt');
    const extras = Math.min(6, 2 + Math.floor(w / 2));
    for (let i = 0; i < extras; i++) {
      const pick = dropPool[Math.floor(Math.random() * dropPool.length)] ?? 'crate';
      bonusObjects.push(pick);
    }

    const tags = ['CHAOS SURGE', 'CHAIN STORM', 'HEAVY METAL', 'MAX TENSION'];
    return {
      wave: w,
      banner: `WAVE ${w} · ${tags[w % tags.length]}`,
      enemies,
      bonusObjects,
      activateExtraHazards: true,
    };
  }
}
