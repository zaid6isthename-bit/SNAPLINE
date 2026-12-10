import { PHYSICS } from '@/config/constants';
import type { Entity, TetherInstance, TetherTypeId } from '@/core/types';
import type { EntityManager } from '@/entities/EntityManager';
import type { PhysicsManager } from '@/physics/PhysicsManager';
import { computeTetherForce } from '@/physics/TetherPhysics';
import { TETHER_TYPES } from '@/tether/TetherTypes';

export interface TetherValidationResult {
  valid: boolean;
  reason?: 'same' | 'invalid' | 'locked' | 'both_static' | 'duplicate' | 'max_cap' | 'too_far';
  message?: string;
}

export interface TetherBreakEvent {
  tether: TetherInstance;
  midX: number;
  midY: number;
  midZ: number;
  reason: 'overload' | 'max_length' | 'manual' | 'entity_destroyed';
}

export class TetherManager {
  private nextId = 1;
  private readonly tethers: TetherInstance[] = [];
  private maxPlayerTethers: number = PHYSICS.MAX_ACTIVE_TETHERS_DEFAULT;

  // Per-step force accumulation for enemy STRUGGLE feedback
  private readonly pullX = new Map<number, number>();
  private readonly pullZ = new Map<number, number>();

  private readonly physics: PhysicsManager;
  private readonly entities: EntityManager;
  private onBreak: ((evt: TetherBreakEvent) => void) | null = null;

  public peakTensionRatio = 0;

  constructor(physics: PhysicsManager, entities: EntityManager) {
    this.physics = physics;
    this.entities = entities;
  }

  public setOnBreak(cb: ((evt: TetherBreakEvent) => void) | null): void {
    this.onBreak = cb;
  }

  public setMaxTethers(limit: number): void {
    this.maxPlayerTethers = Math.max(1, limit);
  }

  public getMaxTethers(): number {
    return this.maxPlayerTethers;
  }

  public getAll(): readonly TetherInstance[] {
    return this.tethers;
  }

  public getPlayerTetherCount(): number {
    let count = 0;
    for (let i = 0; i < this.tethers.length; i++) {
      if (!this.tethers[i].permanent) count++;
    }
    return count;
  }

  public isEntityTethered(entityId: number): boolean {
    return this.pullX.has(entityId);
  }

  public getEntityPullX(entityId: number): number {
    return this.pullX.get(entityId) ?? 0;
  }

  public getEntityPullZ(entityId: number): number {
    return this.pullZ.get(entityId) ?? 0;
  }

  public validateConnection(
    a: Entity | undefined,
    b: Entity | undefined,
    typeId: TetherTypeId,
    permanent = false
  ): TetherValidationResult {
    if (!a || !b || a.destroyed || b.destroyed) {
      return { valid: false, reason: 'invalid' };
    }
    if (a.id === b.id) {
      return { valid: false, reason: 'same' };
    }
    if (!a.tetherable || !b.tetherable || (!permanent && (a.tetherLocked || b.tetherLocked))) {
      return { valid: false, reason: 'locked', message: 'LOCKED TARGET' };
    }
    if (a.isStatic && b.isStatic) {
      return { valid: false, reason: 'both_static', message: 'BOTH ANCHORED' };
    }
    if (!permanent && this.getPlayerTetherCount() >= this.maxPlayerTethers) {
      return {
        valid: false,
        reason: 'max_cap',
        message: `MAX ${this.maxPlayerTethers} TETHERS · [E] SNAP`,
      };
    }

    // Prevent exact duplicate pair
    for (let i = 0; i < this.tethers.length; i++) {
      const t = this.tethers[i];
      if (
        (t.entityAId === a.id && t.entityBId === b.id) ||
        (t.entityAId === b.id && t.entityBId === a.id)
      ) {
        return { valid: false, reason: 'duplicate', message: 'ALREADY LINKED' };
      }
    }

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const cfg = TETHER_TYPES[typeId];
    if (!permanent && dist > Math.min(PHYSICS.MAX_TETHER_CONNECT_RANGE, cfg.maxLength)) {
      return { valid: false, reason: 'too_far', message: 'OUT OF RANGE' };
    }

    return { valid: true };
  }

  public createTether(
    a: Entity,
    b: Entity,
    typeId: TetherTypeId,
    simTime: number,
    options?: { permanent?: boolean; customRestLength?: number }
  ): TetherInstance | null {
    const permanent = options?.permanent ?? false;
    const check = this.validateConnection(a, b, typeId, permanent);
    if (!check.valid) return null;

    const cfg = TETHER_TYPES[typeId];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const dist = Math.max(PHYSICS.MIN_TETHER_DIST, Math.sqrt(dx * dx + dy * dy + dz * dz));

    // Short elastic resting length makes newly linked objects immediately snap toward each other
    const restLength =
      options?.customRestLength ??
      Math.max(1.1, Math.min(cfg.restLength, Math.max(1.3, dist * cfg.restRatio)));

    const tether: TetherInstance = {
      id: this.nextId++,
      typeId,
      entityAId: a.id,
      entityBId: b.id,
      restLength,
      currentLength: dist,
      tension: 0,
      tensionRatio: 0,
      overloadTimer: 0,
      charge: 0,
      age: 0,
      pulseProgress: 0,
      permanent,
      isHovered: false,
    };

    this.tethers.push(tether);

    // Subtle snappy initial yank impulse for tactile arcade feel
    if (!permanent && dist > restLength + 1) {
      const nx = dx / dist;
      const ny = dy / dist;
      const nz = dz / dist;
      const kick = Math.min(2.6, (dist - restLength) * 0.14);
      const aKick = kick * (2.5 / Math.max(1, a.mass));
      const bKick = kick * (2.5 / Math.max(1, b.mass));
      if (!a.isStatic) {
        const k = Math.min(3.4, aKick);
        this.physics.addVelocity(a, nx * k, ny * k, nz * k);
        a.squash = 0.14;
      }
      if (!b.isStatic) {
        const k = Math.min(3.4, bKick);
        this.physics.addVelocity(b, -nx * k, -ny * k, -nz * k);
        b.squash = 0.14;
      }
      if (a.category === 'enemy') a.lastTetheredByPlayer = simTime;
      if (b.category === 'enemy') b.lastTetheredByPlayer = simTime;

      // Ignite rockets when tethered (heading toward the other object)
      if (a.objectKind === 'rocket' && !a.rocketActive) {
        a.rocketActive = true;
        a.rocketTimer = 2.6;
        a.dirX = nx;
        a.dirY = 0;
        a.dirZ = nz;
      }
      if (b.objectKind === 'rocket' && !b.rocketActive) {
        b.rocketActive = true;
        b.rocketTimer = 2.6;
        b.dirX = -nx;
        b.dirY = 0;
        b.dirZ = -nz;
      }
    }

    return tether;
  }

  public removeTetherById(id: number, reason: TetherBreakEvent['reason'] = 'manual'): boolean {
    for (let i = 0; i < this.tethers.length; i++) {
      const t = this.tethers[i];
      if (t.id === id) {
        if (t.permanent && reason === 'manual') return false;
        this.tethers.splice(i, 1);
        this.emitBreak(t, reason);
        return true;
      }
    }
    return false;
  }

  public removeNewestPlayerTether(): boolean {
    for (let i = this.tethers.length - 1; i >= 0; i--) {
      const t = this.tethers[i];
      if (!t.permanent) {
        this.tethers.splice(i, 1);
        this.emitBreak(t, 'manual');
        return true;
      }
    }
    return false;
  }

  public removeAllPlayerTethers(): void {
    const toRemove: TetherInstance[] = [];
    for (let i = this.tethers.length - 1; i >= 0; i--) {
      if (!this.tethers[i].permanent) {
        toRemove.push(this.tethers[i]);
        this.tethers.splice(i, 1);
      }
    }
    for (let i = 0; i < toRemove.length; i++) {
      this.emitBreak(toRemove[i], 'manual');
    }
  }

  public removeTethersForEntity(entityId: number): void {
    const removed: TetherInstance[] = [];
    for (let i = this.tethers.length - 1; i >= 0; i--) {
      const t = this.tethers[i];
      if (t.entityAId === entityId || t.entityBId === entityId) {
        removed.push(t);
        this.tethers.splice(i, 1);
      }
    }
    for (let i = 0; i < removed.length; i++) {
      this.emitBreak(removed[i], 'entity_destroyed');
    }
  }

  /**
   * Fixed-timestep 3D spring-damper integration across all active tethers.
   */
  public step(dtSec: number, simTime: number): void {
    this.pullX.clear();
    this.pullZ.clear();
    this.peakTensionRatio = 0;

    const broken: { tether: TetherInstance; reason: TetherBreakEvent['reason'] }[] = [];

    for (let i = 0; i < this.tethers.length; i++) {
      const t = this.tethers[i];
      const a = this.entities.getById(t.entityAId);
      const b = this.entities.getById(t.entityBId);

      if (!a || !b || a.destroyed || b.destroyed) {
        broken.push({ tether: t, reason: 'entity_destroyed' });
        continue;
      }

      const cfg = TETHER_TYPES[t.typeId];
      t.age += dtSec;
      if (t.pulseProgress < 1) {
        t.pulseProgress = Math.min(1, t.pulseProgress + dtSec * 3.2);
      }

      const res = computeTetherForce(
        a.x,
        a.y,
        a.z,
        a.vx,
        a.vy,
        a.vz,
        a.isStatic,
        a.isMagnetic,
        b.x,
        b.y,
        b.z,
        b.vx,
        b.vy,
        b.vz,
        b.isStatic,
        b.isMagnetic,
        t.restLength,
        cfg
      );

      if (!res.valid) continue;

      t.currentLength = res.distance;
      t.tension = res.rawTension;
      const extRatio = cfg.breakThreshold > 0 ? res.rawTension / cfg.breakThreshold : 0;
      const lenRatio = res.distance / cfg.maxLength;
      t.tensionRatio = Math.max(extRatio, lenRatio * 0.9);

      if (!t.permanent && t.tensionRatio > this.peakTensionRatio) {
        this.peakTensionRatio = t.tensionRatio;
      }

      // Apply equal and opposite spring-damper forces
      if (!a.isStatic) {
        this.physics.applyImpulse(a, res.fxA, res.fyA, res.fzA, dtSec);
        this.pullX.set(a.id, (this.pullX.get(a.id) ?? 0) + res.fxA);
        this.pullZ.set(a.id, (this.pullZ.get(a.id) ?? 0) + res.fzA);
        if (a.category === 'enemy') a.lastTetheredByPlayer = simTime;
      }
      if (!b.isStatic) {
        this.physics.applyImpulse(b, res.fxB, res.fyB, res.fzB, dtSec);
        this.pullX.set(b.id, (this.pullX.get(b.id) ?? 0) + res.fxB);
        this.pullZ.set(b.id, (this.pullZ.get(b.id) ?? 0) + res.fzB);
        if (b.category === 'enemy') b.lastTetheredByPlayer = simTime;
      }

      // Volatile line builds explosive charge under stretch
      if (cfg.volatileBurst && t.tensionRatio > 0.25) {
        t.charge = Math.min(1, t.charge + dtSec * (0.45 + t.tensionRatio * 0.85));
      }

      // Break threshold evaluation (skip permanent crane chains)
      if (!t.permanent) {
        if (res.distance > cfg.maxLength * 1.25 && t.age > 0.15) {
          broken.push({ tether: t, reason: 'max_length' });
          continue;
        }
        if (extRatio >= 1.65 && t.age > 0.2) {
          broken.push({ tether: t, reason: 'overload' });
          continue;
        }
        if (extRatio >= 1.0 && t.age > 0.25) {
          t.overloadTimer += dtSec;
          if (t.overloadTimer >= 0.36) {
            broken.push({ tether: t, reason: 'overload' });
            continue;
          }
        } else {
          t.overloadTimer = Math.max(0, t.overloadTimer - dtSec * 1.8);
        }
      }
    }

    if (broken.length > 0) {
      for (let i = 0; i < broken.length; i++) {
        const idx = this.tethers.indexOf(broken[i].tether);
        if (idx !== -1) {
          this.tethers.splice(idx, 1);
          this.emitBreak(broken[i].tether, broken[i].reason);
        }
      }
    }
  }

  private emitBreak(tether: TetherInstance, reason: TetherBreakEvent['reason']): void {
    if (!this.onBreak) return;
    const a = this.entities.getById(tether.entityAId);
    const b = this.entities.getById(tether.entityBId);
    let midX = 0;
    let midY = 1;
    let midZ = 0;
    if (a && b) {
      midX = (a.x + b.x) * 0.5;
      midY = (a.y + b.y) * 0.5;
      midZ = (a.z + b.z) * 0.5;
    } else if (a) {
      midX = a.x;
      midY = a.y;
      midZ = a.z;
    } else if (b) {
      midX = b.x;
      midY = b.y;
      midZ = b.z;
    }
    this.onBreak({ tether, midX, midY, midZ, reason });
  }

  public clear(): void {
    this.tethers.length = 0;
    this.pullX.clear();
    this.pullZ.clear();
    this.peakTensionRatio = 0;
    this.nextId = 1;
  }
}
