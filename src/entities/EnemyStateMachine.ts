import { PHYSICS } from '@/config/constants';
import type { Entity } from '@/core/types';
import { ENEMY_SPECS } from '@/physics/PhysicsMaterials';
import type { PhysicsManager } from '@/physics/PhysicsManager';

/**
 * Finite-state machine for enemies with physics-aware reactions (true 3D):
 *   IDLE -> PATROL -> DETECT_PLAYER -> CHASE -> ATTACK -> RECOVER -> PATROL
 * Physics overrides:
 *   STRUGGLE (actively pulled by tether)
 *   STAGGER  (struck hard by object/enemy)
 *   LAUNCHED (airborne or high-speed fling)
 */
export function updateEnemyAI(
  enemy: Entity,
  player: Entity | null,
  physics: PhysicsManager,
  isTethered: boolean,
  pullX: number,
  pullZ: number,
  dtSec: number,
  simTime: number,
  /** 0 = active AI, 1 = wander only (attract mode), 2 = frozen in place (puzzle trials) */
  passiveLevel: number
): void {
  if (enemy.destroyed || !enemy.enemyKind) return;
  const spec = ENEMY_SPECS[enemy.enemyKind];
  const px = enemy.x;
  const pz = enemy.z;
  const speedH = Math.sqrt(enemy.vx * enemy.vx + enemy.vz * enemy.vz);
  const isDrone = enemy.enemyKind === 'drone';

  enemy.aiTimer = (enemy.aiTimer ?? 0) - dtSec;
  enemy.attackCooldown = Math.max(0, (enemy.attackCooldown ?? 0) - dtSec);
  enemy.stunTimer = Math.max(0, (enemy.stunTimer ?? 0) - dtSec);

  const airborne = enemy.y > enemy.restY + 0.9;

  // Flung / tethered bots lose their heavy ground drag so ropes can really launch them
  const flung = isTethered || enemy.aiState === "LAUNCHED" || enemy.aiState === "STAGGER";
  const wantDamp = flung ? 0.45 : isDrone ? 0.9 : 1.6;
  if (Math.abs(enemy.body.linearDamping() - wantDamp) > 0.01) {
    enemy.body.setLinearDamping(wantDamp);
  }

  // Drone hover controller: holds altitude until knocked out of the sky
  if (isDrone) {
    const stunned =
      enemy.stunTimer > 0 || enemy.aiState === 'LAUNCHED' || enemy.aiState === 'STAGGER';
    enemy.body.setGravityScale(stunned ? 1 : 0, true);
    if (!stunned) {
      const lift = 30 * (enemy.restY - enemy.y) - 8 * enemy.vy;
      physics.accelerate(enemy, 0, Math.max(-20, Math.min(45, lift)), 0, dtSec);
    }
  }

  // --- Physics-aware overrides ---
  if (airborne || speedH > spec.maxSpeed * 2.3) {
    enemy.aiState = 'LAUNCHED';
    enemy.aiTimer = Math.max(enemy.aiTimer, 0.25);
    if (isDrone) enemy.stunTimer = Math.max(enemy.stunTimer, 0.9);
    return;
  }

  if (enemy.aiState === 'LAUNCHED') {
    if (speedH < spec.maxSpeed * 1.15 && !airborne) {
      enemy.aiState = 'STAGGER';
      enemy.aiTimer = 0.55;
    }
    return;
  }

  if (enemy.aiState === 'STAGGER') {
    if (enemy.aiTimer <= 0) {
      enemy.aiState = 'RECOVER';
      enemy.aiTimer = 0.35;
    }
    return;
  }

  if (isTethered) {
    enemy.aiState = 'STRUGGLE';
    // Struggle against the tether pull direction so enemies feel alive & physically rooted
    const pullMag = Math.sqrt(pullX * pullX + pullZ * pullZ);
    if (pullMag > 0.001) {
      // Resistance is capped at 25% of the rope force so strong lines can still drag heavy bots
      const resist = Math.min(
        spec.accel * (enemy.enemyKind === 'tank' ? 0.55 : 0.3),
        (pullMag * 0.25) / enemy.mass
      );
      const rx = -(pullX / pullMag) * resist;
      const rz = -(pullZ / pullMag) * resist;
      physics.accelerate(enemy, rx, 0, rz, dtSec);
      enemy.facingAngle = Math.atan2(rx, rz);
      enemy.walkPhase = (enemy.walkPhase ?? 0) + dtSec * 14;
    }
    return;
  } else if (enemy.aiState === 'STRUGGLE') {
    enemy.aiState = 'RECOVER';
    enemy.aiTimer = 0.28;
  }

  // In Puzzle / attract situations enemies idle & patrol gently until disrupted
  const canTargetPlayer = passiveLevel === 0 && player !== null && !player.destroyed && player.hp > 0;
  let distToPlayer = Infinity;
  let toPlayerX = 0;
  let toPlayerZ = 0;
  if (canTargetPlayer && player) {
    toPlayerX = player.x - px;
    toPlayerZ = player.z - pz;
    distToPlayer = Math.sqrt(toPlayerX * toPlayerX + toPlayerZ * toPlayerZ);
  }

  switch (enemy.aiState) {
    case 'IDLE': {
      if (canTargetPlayer && distToPlayer < spec.detectRange) {
        enemy.aiState = 'DETECT_PLAYER';
        enemy.aiTimer = 0.28;
      } else if (enemy.aiTimer <= 0 && passiveLevel < 2) {
        const bound = PHYSICS.ARENA_HALF_SIZE - 4.5;
        enemy.patrolX = Math.max(-bound, Math.min(bound, px + (Math.random() - 0.5) * 13));
        enemy.patrolZ = Math.max(-bound, Math.min(bound, pz + (Math.random() - 0.5) * 13));
        enemy.aiState = 'PATROL';
        enemy.aiTimer = 2.0 + Math.random() * 1.4;
      }
      break;
    }

    case 'PATROL': {
      if (canTargetPlayer && distToPlayer < spec.detectRange) {
        enemy.aiState = 'DETECT_PLAYER';
        enemy.aiTimer = 0.25;
        break;
      }
      const tx = (enemy.patrolX ?? 0) - px;
      const tz = (enemy.patrolZ ?? 0) - pz;
      const td = Math.sqrt(tx * tx + tz * tz);
      if (td < 1.4 || enemy.aiTimer <= 0) {
        enemy.aiState = 'IDLE';
        enemy.aiTimer = 0.6 + Math.random() * 0.8;
      } else if (speedH < spec.maxSpeed * 0.65) {
        const nx = tx / td;
        const nz = tz / td;
        physics.accelerate(enemy, nx * spec.accel * 0.55, 0, nz * spec.accel * 0.55, dtSec);
        enemy.facingAngle = Math.atan2(nx, nz);
        enemy.walkPhase = (enemy.walkPhase ?? 0) + dtSec * 6;
      }
      break;
    }

    case 'DETECT_PLAYER': {
      if (!canTargetPlayer) {
        enemy.aiState = 'IDLE';
        enemy.aiTimer = 0.4;
        break;
      }
      if (distToPlayer > 0.01) {
        enemy.facingAngle = Math.atan2(toPlayerX, toPlayerZ);
      }
      if (enemy.aiTimer <= 0) {
        enemy.aiState = 'CHASE';
        enemy.aiTimer = 3.5;
      }
      break;
    }

    case 'CHASE': {
      if (!canTargetPlayer || distToPlayer > spec.detectRange * 1.45) {
        enemy.aiState = 'PATROL';
        enemy.aiTimer = 1.8;
        break;
      }
      if (distToPlayer <= spec.attackRange && enemy.attackCooldown <= 0) {
        enemy.aiState = 'ATTACK';
        enemy.aiTimer = 0.34;
        if (distToPlayer > 0.01) {
          const nx = toPlayerX / distToPlayer;
          const nz = toPlayerZ / distToPlayer;
          const lunge = enemy.enemyKind === 'runner' ? 9 : enemy.enemyKind === 'tank' ? 5 : 6.5;
          physics.addVelocity(enemy, nx * lunge, isDrone ? -4 : 4.5, nz * lunge);
          enemy.squash = 0.22;
        }
        break;
      }

      if (distToPlayer > 0.01 && speedH < spec.maxSpeed) {
        let nx = toPlayerX / distToPlayer;
        let nz = toPlayerZ / distToPlayer;

        // Archetype-specific steering flavor
        if (enemy.enemyKind === 'drone') {
          // Unpredictable weaving hover arc
          const weave = Math.sin(simTime * 2.9 + enemy.id * 2.1) * 0.72;
          const wx = nx - nz * weave;
          const wz = nz + nx * weave;
          const wLen = Math.sqrt(wx * wx + wz * wz) || 1;
          nx = wx / wLen;
          nz = wz / wLen;
        } else if (enemy.enemyKind === 'runner') {
          // Slight flank burst
          const flank = Math.sin(simTime * 4.2 + enemy.id) * 0.28;
          const fx = nx - nz * flank;
          const fz = nz + nx * flank;
          const fLen = Math.sqrt(fx * fx + fz * fz) || 1;
          nx = fx / fLen;
          nz = fz / fLen;
        }

        physics.accelerate(enemy, nx * spec.accel, 0, nz * spec.accel, dtSec);
        enemy.facingAngle = Math.atan2(nx, nz);
        enemy.walkPhase = (enemy.walkPhase ?? 0) + dtSec * (enemy.enemyKind === 'runner' ? 14 : 9);
      }
      break;
    }

    case 'ATTACK': {
      if (enemy.aiTimer <= 0) {
        enemy.aiState = 'RECOVER';
        enemy.aiTimer = 0.65;
        enemy.attackCooldown = 1.25;
      }
      break;
    }

    case 'RECOVER':
    default: {
      if (enemy.aiTimer <= 0) {
        enemy.aiState =
          canTargetPlayer && distToPlayer < spec.detectRange
            ? 'CHASE'
            : passiveLevel < 2
              ? 'PATROL'
              : 'IDLE';
        enemy.aiTimer = 1.5;
      }
      break;
    }
  }
}

export function triggerEnemyStagger(enemy: Entity, duration = 0.75): void {
  if (enemy.destroyed || enemy.category !== 'enemy') return;
  enemy.aiState = 'STAGGER';
  enemy.aiTimer = Math.max(enemy.aiTimer ?? 0, duration);
  if (enemy.enemyKind === 'drone') {
    enemy.stunTimer = Math.max(enemy.stunTimer ?? 0, duration);
  }
}
