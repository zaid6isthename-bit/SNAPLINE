import RAPIER from '@dimforge/rapier3d-compat';
import { PHYSICS } from '@/config/constants';
import type { Entity } from '@/core/types';

export type StaticKind = 'floor' | 'wall';

export type CollisionHandler = (
  a: Entity | undefined,
  b: Entity | undefined,
  staticKind: StaticKind | null
) => void;

const MAX_SPEED_SQ = PHYSICS.MAX_BODY_SPEED * PHYSICS.MAX_BODY_SPEED;

/**
 * Decoupled Rapier 3D physics world: fixed 60 Hz timestep, arena floor + walls,
 * entity transform sync, and collision-event dispatch.
 */
export class PhysicsManager {
  public readonly world: RAPIER.World;
  private readonly eventQueue: RAPIER.EventQueue;
  private readonly byBodyHandle = new Map<number, Entity>();
  private readonly staticKind = new Map<number, StaticKind>();
  private accumulator = 0;
  private handler: CollisionHandler | null = null;

  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: -PHYSICS.GRAVITY, z: 0 });
    this.world.timestep = PHYSICS.FIXED_DT_SEC;
    this.eventQueue = new RAPIER.EventQueue(true);
    this.buildStatics();
  }

  public static async create(): Promise<PhysicsManager> {
    await RAPIER.init();
    return new PhysicsManager();
  }

  private buildStatics(): void {
    const h = PHYSICS.ARENA_HALF_SIZE;
    const t = PHYSICS.WALL_THICKNESS;
    const wh = PHYSICS.WALL_HEIGHT;

    // Arena floor (top surface at y = 0)
    const floorBody = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(0, -PHYSICS.FLOOR_THICKNESS * 0.5, 0)
    );
    this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(PHYSICS.FLOOR_HALF, PHYSICS.FLOOR_THICKNESS * 0.5, PHYSICS.FLOOR_HALF)
        .setFriction(0.3)
        .setRestitution(0.3),
      floorBody
    );
    this.staticKind.set(floorBody.handle, 'floor');

    // Four containment walls
    const span = h + t;
    const walls: [number, number, number, number][] = [
      [0, -h - t * 0.5, span, t * 0.5],
      [0, h + t * 0.5, span, t * 0.5],
      [-h - t * 0.5, 0, t * 0.5, span],
      [h + t * 0.5, 0, t * 0.5, span],
    ];
    for (const [x, z, hx, hz] of walls) {
      const body = this.world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(x, wh * 0.5, z)
      );
      this.world.createCollider(
        RAPIER.ColliderDesc.cuboid(hx, wh * 0.5, hz).setFriction(0.2).setRestitution(0.5),
        body
      );
      this.staticKind.set(body.handle, 'wall');
    }
  }

  public setCollisionHandler(handler: CollisionHandler | null): void {
    this.handler = handler;
  }

  public register(entity: Entity): void {
    this.byBodyHandle.set(entity.body.handle, entity);
  }

  public unregister(entity: Entity): void {
    this.byBodyHandle.delete(entity.body.handle);
  }

  public getStaticBodyCount(): number {
    return this.staticKind.size;
  }

  // ---- Force / velocity helpers (all validate NaNs and clamp top speed) ----

  public applyImpulse(e: Entity, fx: number, fy: number, fz: number, dt: number): void {
    if (e.isStatic || !Number.isFinite(fx) || !Number.isFinite(fy) || !Number.isFinite(fz)) return;
    e.body.applyImpulse({ x: fx * dt, y: fy * dt, z: fz * dt }, true);
  }

  public accelerate(e: Entity, ax: number, ay: number, az: number, dt: number): void {
    if (e.isStatic || !Number.isFinite(ax) || !Number.isFinite(ay) || !Number.isFinite(az)) return;
    const m = e.mass;
    e.body.applyImpulse({ x: ax * m * dt, y: ay * m * dt, z: az * m * dt }, true);
  }

  public addVelocity(e: Entity, dvx: number, dvy: number, dvz: number): void {
    if (e.isStatic || !Number.isFinite(dvx) || !Number.isFinite(dvy) || !Number.isFinite(dvz)) return;
    const v = e.body.linvel();
    this.setVelocity(e, v.x + dvx, v.y + dvy, v.z + dvz);
  }

  public setVelocity(e: Entity, vx: number, vy: number, vz: number): void {
    if (e.isStatic) return;
    let x = Number.isFinite(vx) ? vx : 0;
    let y = Number.isFinite(vy) ? vy : 0;
    let z = Number.isFinite(vz) ? vz : 0;
    const sSq = x * x + y * y + z * z;
    if (sSq > MAX_SPEED_SQ) {
      const s = PHYSICS.MAX_BODY_SPEED / Math.sqrt(sSq);
      x *= s;
      y *= s;
      z *= s;
    }
    e.body.setLinvel({ x, y, z }, true);
  }

  /** Steers horizontal velocity toward a target by at most maxDelta (responsive arcade control). */
  public moveTowardXZ(e: Entity, tx: number, tz: number, maxDelta: number): void {
    if (e.isStatic) return;
    const v = e.body.linvel();
    let dx = tx - v.x;
    let dz = tz - v.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d > maxDelta && d > 1e-6) {
      dx = (dx / d) * maxDelta;
      dz = (dz / d) * maxDelta;
    }
    e.body.setLinvel({ x: v.x + dx, y: v.y, z: v.z + dz }, true);
  }

  /**
   * Advances simulation using a deterministic fixed timestep (1/60s).
   * `beforeStep` runs game logic (forces, AI, tethers) before each physics tick.
   */
  public step(frameDtSec: number, beforeStep: (dtSec: number) => void): number {
    this.accumulator += Math.min(Math.max(frameDtSec, 0), PHYSICS.MAX_FRAME_DT_SEC);

    let steps = 0;
    while (this.accumulator >= PHYSICS.FIXED_DT_SEC && steps < PHYSICS.MAX_SUBSTEPS) {
      this.preStep();
      beforeStep(PHYSICS.FIXED_DT_SEC);
      this.world.step(this.eventQueue);
      this.postStep();
      this.accumulator -= PHYSICS.FIXED_DT_SEC;
      steps++;
    }

    if (steps === PHYSICS.MAX_SUBSTEPS) {
      this.accumulator = 0;
    }
    return steps;
  }

  private preStep(): void {
    this.byBodyHandle.forEach((e) => {
      e.pvx = e.vx;
      e.pvy = e.vy;
      e.pvz = e.vz;
    });
  }

  private postStep(): void {
    const limit = PHYSICS.ARENA_HALF_SIZE - 0.2;

    this.byBodyHandle.forEach((e) => {
      if (e.isStatic || e.isRemote) return;
      const t = e.body.translation();
      const v = e.body.linvel();
      let x = t.x;
      let y = t.y;
      let z = t.z;
      let vx = v.x;
      let vy = v.y;
      let vz = v.z;

      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        x = 0;
        y = e.restY + 4;
        z = 0;
        vx = 0;
        vy = 0;
        vz = 0;
      } else {
        let moved = false;
        if (x < -limit) {
          x = -limit;
          vx = Math.abs(vx) * 0.6;
          moved = true;
        } else if (x > limit) {
          x = limit;
          vx = -Math.abs(vx) * 0.6;
          moved = true;
        }
        if (z < -limit) {
          z = -limit;
          vz = Math.abs(vz) * 0.6;
          moved = true;
        } else if (z > limit) {
          z = limit;
          vz = -Math.abs(vz) * 0.6;
          moved = true;
        }
        if (y < e.restY - 1.5) {
          y = e.restY + 0.5;
          vy = Math.abs(vy) * 0.3;
          moved = true;
        }
        if (moved) {
          e.body.setTranslation({ x, y, z }, true);
        }
      }

      if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) {
        vx = 0;
        vy = 0;
        vz = 0;
      } else {
        const sSq = vx * vx + vy * vy + vz * vz;
        if (sSq > MAX_SPEED_SQ) {
          const s = PHYSICS.MAX_BODY_SPEED / Math.sqrt(sSq);
          vx *= s;
          vy *= s;
          vz *= s;
        }
      }
      if (vx !== v.x || vy !== v.y || vz !== v.z) {
        e.body.setLinvel({ x: vx, y: vy, z: vz }, true);
      }

      e.x = x;
      e.y = y;
      e.z = z;
      e.vx = vx;
      e.vy = vy;
      e.vz = vz;
    });

    if (this.handler) {
      const handler = this.handler;
      this.eventQueue.drainCollisionEvents((h1, h2, started) => {
        if (!started) return;
        const c1 = this.world.getCollider(h1);
        const c2 = this.world.getCollider(h2);
        const b1 = c1 ? c1.parent() : null;
        const b2 = c2 ? c2.parent() : null;
        if (!b1 || !b2) return;
        const e1 = this.byBodyHandle.get(b1.handle);
        const e2 = this.byBodyHandle.get(b2.handle);
        if (!e1 && !e2) return;
        const s1 = this.staticKind.get(b1.handle) ?? null;
        const s2 = this.staticKind.get(b2.handle) ?? null;
        handler(e1, e2, s1 ?? s2);
      });
    } else {
      this.eventQueue.clear();
    }
  }

  public reset(): void {
    this.accumulator = 0;
    const list = Array.from(this.byBodyHandle.values());
    for (const e of list) {
      this.world.removeRigidBody(e.body);
    }
    this.byBodyHandle.clear();
    this.eventQueue.clear();
  }

  public destroy(): void {
    this.handler = null;
    this.byBodyHandle.clear();
    this.staticKind.clear();
    this.eventQueue.free();
    this.world.free();
  }
}
