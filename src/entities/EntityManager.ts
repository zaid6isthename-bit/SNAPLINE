import RAPIER from '@dimforge/rapier3d-compat';
import { PLAYER } from '@/config/constants';
import type { EnemyKind, Entity, ObjectKind } from '@/core/types';
import { ENEMY_SPECS, OBJECT_SPECS } from '@/physics/PhysicsMaterials';
import type { PhysicsManager } from '@/physics/PhysicsManager';

export interface EntityHooks {
  added?: (e: Entity) => void;
  removed?: (e: Entity) => void;
}

const EVENTS = RAPIER.ActiveEvents.COLLISION_EVENTS;

export class EntityManager {
  private nextId = 1;
  private readonly entities = new Map<number, Entity>();
  private readonly physics: PhysicsManager;
  private readonly hooks: EntityHooks;
  public player: Entity | null = null;

  constructor(physics: PhysicsManager, hooks: EntityHooks = {}) {
    this.physics = physics;
    this.hooks = hooks;
  }

  public getById(id: number): Entity | undefined {
    const e = this.entities.get(id);
    if (!e || e.destroyed) return undefined;
    return e;
  }

  public getAll(): Entity[] {
    return Array.from(this.entities.values());
  }

  public forEach(fn: (entity: Entity) => void): void {
    this.entities.forEach((e) => {
      if (!e.destroyed) fn(e);
    });
  }

  public getEnemyCount(): number {
    let count = 0;
    this.entities.forEach((e) => {
      if (!e.destroyed && e.category === 'enemy') count++;
    });
    return count;
  }

  public getDynamicObjectCount(): number {
    let count = 0;
    this.entities.forEach((e) => {
      if (!e.destroyed && e.category === 'object' && !e.isStatic) count++;
    });
    return count;
  }

  private register(entity: Entity): void {
    this.entities.set(entity.id, entity);
    this.physics.register(entity);
    this.hooks.added?.(entity);
  }

  private baseEntity(
    id: number,
    category: Entity['category'],
    body: RAPIER.RigidBody,
    collider: RAPIER.Collider,
    x: number,
    y: number,
    z: number,
    simTime: number
  ): Entity {
    return {
      id,
      category,
      body,
      collider,
      x,
      y,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      pvx: 0,
      pvy: 0,
      pvz: 0,
      radius: 1,
      height: 2,
      restY: 1,
      mass: 1,
      hp: 1,
      maxHp: 1,
      isStatic: false,
      isMagnetic: false,
      tetherable: true,
      destroyed: false,
      spawnTime: simTime,
      hitFlash: 0,
      squash: 0,
      squashVel: 0,
      facingAngle: 0,
      walkPhase: 0,
      lastTetheredByPlayer: -10,
      lastHitByObjectTime: -10,
    };
  }

  public createPlayer(x: number, z: number, simTime: number): Entity {
    const world = this.physics.world;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, PLAYER.RADIUS, z)
        .setLinearDamping(0.12)
        .enabledRotations(false, false, false)
        .setCanSleep(false)
    );
    const collider = world.createCollider(
      RAPIER.ColliderDesc.ball(PLAYER.RADIUS)
        .setMass(PLAYER.MASS)
        .setFriction(0.05)
        .setRestitution(0.3)
        .setActiveEvents(EVENTS),
      body
    );

    const entity = this.baseEntity(this.nextId++, 'player', body, collider, x, PLAYER.RADIUS, z, simTime);
    entity.radius = PLAYER.RADIUS;
    entity.height = 2.4;
    entity.restY = PLAYER.RADIUS;
    entity.mass = PLAYER.MASS;
    entity.hp = PLAYER.MAX_HP;
    entity.maxHp = PLAYER.MAX_HP;
    entity.facingAngle = Math.PI;
    entity.dodgeTimer = 0;
    entity.dodgeCooldown = 0;
    entity.dodgeDirX = 0;
    entity.dodgeDirZ = 0;
    entity.invulnTimer = 0;
    entity.spoolAngle = 0;

    this.register(entity);
    this.player = entity;
    return entity;
  }

  public createRemotePlayer(
    x: number,
    z: number,
    simTime: number,
    skinId: string,
    name: string,
    netKey: string
  ): Entity {
    const world = this.physics.world;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, PLAYER.RADIUS, z)
    );
    const collider = world.createCollider(
      RAPIER.ColliderDesc.ball(PLAYER.RADIUS).setActiveEvents(EVENTS),
      body
    );

    const entity = this.baseEntity(this.nextId++, 'player', body, collider, x, PLAYER.RADIUS, z, simTime);
    entity.radius = PLAYER.RADIUS;
    entity.height = 2.4;
    entity.restY = PLAYER.RADIUS;
    entity.mass = PLAYER.MASS;
    entity.hp = PLAYER.MAX_HP;
    entity.maxHp = PLAYER.MAX_HP;
    entity.isRemote = true;
    entity.remoteSkinId = skinId;
    entity.remoteName = name;
    entity.netKey = netKey;
    entity.spoolAngle = 0;

    this.register(entity);
    return entity;
  }

  public createObject(
    kind: ObjectKind,
    x: number,
    z: number,
    simTime: number,
    options?: { dropHeight?: number; tetherLocked?: boolean }
  ): Entity {
    const spec = OBJECT_SPECS[kind];
    const world = this.physics.world;
    const y = spec.restY + (options?.dropHeight ?? 0);
    const yaw = Math.random() * Math.PI * 2;

    const desc = spec.isStatic ? RAPIER.RigidBodyDesc.fixed() : RAPIER.RigidBodyDesc.dynamic();
    desc.setTranslation(x, y, z).setCanSleep(false);
    if (!spec.isStatic) {
      desc.setLinearDamping(spec.linearDamping).setAngularDamping(spec.angularDamping);
      if (spec.shape === 'box') {
        desc.setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) });
      }
      if (kind === 'balloon') {
        desc.setGravityScale(0);
      }
    }
    const body = world.createRigidBody(desc);

    let colDesc: RAPIER.ColliderDesc;
    if (spec.shape === 'ball') {
      colDesc = RAPIER.ColliderDesc.ball(spec.radius);
    } else if (spec.shape === 'cylinder') {
      colDesc = RAPIER.ColliderDesc.cylinder(spec.halfHeight, spec.radius);
    } else {
      const h = spec.radius * 0.86;
      colDesc = RAPIER.ColliderDesc.cuboid(h, spec.halfHeight, h);
    }
    colDesc
      .setMass(spec.mass)
      .setFriction(spec.friction)
      .setRestitution(spec.restitution)
      .setActiveEvents(EVENTS);
    if (kind === 'rubber_ball' || kind === 'shield_block') {
      colDesc.setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max);
    }
    const collider = world.createCollider(colDesc, body);

    const entity = this.baseEntity(this.nextId++, 'object', body, collider, x, y, z, simTime);
    entity.objectKind = kind;
    entity.radius = spec.radius;
    entity.height = spec.height;
    entity.restY = spec.restY;
    entity.mass = spec.mass;
    entity.hp = spec.hp;
    entity.maxHp = spec.hp;
    entity.isStatic = spec.isStatic;
    entity.isMagnetic = spec.isMagnetic;
    entity.tetherLocked = options?.tetherLocked ?? false;
    entity.fuseTimer = 0;
    entity.fuseMax = kind === 'tnt' ? 1.55 : kind === 'barrel' ? 0.45 : 0;
    entity.rocketActive = false;
    entity.rocketTimer = 0;
    entity.dirX = Math.cos(yaw);
    entity.dirY = 0;
    entity.dirZ = Math.sin(yaw);

    this.register(entity);
    return entity;
  }

  public createEnemy(
    kind: EnemyKind,
    x: number,
    z: number,
    simTime: number,
    dropHeight = 0
  ): Entity {
    const spec = ENEMY_SPECS[kind];
    const world = this.physics.world;
    const y = spec.restY + dropHeight;

    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setLinearDamping(kind === 'drone' ? 0.9 : 1.6)
      .enabledRotations(false, false, false)
      .setCanSleep(false);
    if (kind === 'drone') {
      desc.setGravityScale(0);
    }
    const body = world.createRigidBody(desc);
    const collider = world.createCollider(
      RAPIER.ColliderDesc.ball(spec.radius)
        .setMass(spec.mass)
        .setFriction(0.12)
        .setRestitution(0.45)
        .setActiveEvents(EVENTS),
      body
    );

    const entity = this.baseEntity(this.nextId++, 'enemy', body, collider, x, y, z, simTime);
    entity.enemyKind = kind;
    entity.radius = spec.radius;
    entity.height = spec.height;
    entity.restY = spec.restY;
    entity.mass = spec.mass;
    entity.hp = spec.hp;
    entity.maxHp = spec.hp;
    entity.isMagnetic = spec.isMagnetic;
    entity.aiState = 'IDLE';
    entity.aiTimer = 0.35 + Math.random() * 0.45;
    entity.patrolX = x + (Math.random() - 0.5) * 11;
    entity.patrolZ = z + (Math.random() - 0.5) * 11;
    entity.attackCooldown = 0;
    entity.stunTimer = 0;
    entity.walkPhase = Math.random() * Math.PI * 2;

    this.register(entity);
    return entity;
  }

  public remove(entity: Entity): void {
    if (entity.destroyed) return;
    entity.destroyed = true;
    this.entities.delete(entity.id);
    this.physics.unregister(entity);
    this.physics.world.removeRigidBody(entity.body);
    if (this.player === entity) {
      this.player = null;
    }
    this.hooks.removed?.(entity);
  }

  /** Secondary presentation dynamics: hit-flash decay and squash-and-stretch springs. */
  public updateDynamics(dtSec: number): void {
    this.entities.forEach((e) => {
      if (e.destroyed) return;
      if (e.hitFlash > 0) {
        e.hitFlash = Math.max(0, e.hitFlash - dtSec * 5.2);
      }
      e.squashVel += (-160 * e.squash - 14 * e.squashVel) * dtSec;
      e.squash += e.squashVel * dtSec;
      if (Math.abs(e.squash) < 0.002 && Math.abs(e.squashVel) < 0.01) {
        e.squash = 0;
        e.squashVel = 0;
      }
    });
  }

  public clear(): void {
    const list = Array.from(this.entities.values());
    for (const e of list) {
      e.destroyed = true;
      this.hooks.removed?.(e);
    }
    this.entities.clear();
    this.player = null;
    this.nextId = 1;
  }
}
