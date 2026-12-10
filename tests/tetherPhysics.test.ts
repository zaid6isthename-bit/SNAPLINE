/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import { EventBus } from '../src/core/EventBus';
import type { Entity, RunResultSnapshot } from '../src/core/types';
import { GameWorld } from '../src/game/GameWorld';
import { ScoreManager } from '../src/gameplay/ScoreManager';
import { WaveManager } from '../src/gameplay/WaveManager';
import { PhysicsManager } from '../src/physics/PhysicsManager';
import { computeTetherForce } from '../src/physics/TetherPhysics';
import { CrazyGamesAdapter } from '../src/platform/CrazyGamesAdapter';
import { AudioManager } from '../src/systems/AudioManager';
import { SaveManager } from '../src/systems/SaveManager';
import { TetherManager } from '../src/tether/TetherManager';
import { TETHER_TYPES } from '../src/tether/TetherTypes';
import { EntityManager } from '../src/entities/EntityManager';
import { updateEnemyAI } from '../src/entities/EnemyStateMachine';
import {
  applyRadialDeadzone,
  detectGamepadBrand,
  GamepadManager,
  PAD_BTN,
} from '../src/systems/GamepadManager';

// Minimal browser stubs for headless Node execution
const store = new Map<string, string>();
(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  },
  setInterval: setInterval.bind(globalThis),
  clearInterval: clearInterval.bind(globalThis),
  // Rapier's WASM timing helper reads window.performance when a window object exists
  performance: globalThis.performance,
};

const noop = () => undefined;
const viewStub: any = new Proxy(
  {
    effects: new Proxy({}, { get: () => noop }),
    getPickRay: () => ({ ox: 0, oy: 60, oz: 0, dx: 0, dy: -1, dz: 0 }),
    groundPoint: () => null,
    getAspect: () => 1.78,
  },
  {
    get: (t, p) => (p in t ? (t as any)[p] : noop),
    set: (t, p, v) => {
      (t as any)[p] = v;
      return true;
    },
  }
);

function makeDeps() {
  return {
    bus: new EventBus(),
    audio: new AudioManager(),
    save: new SaveManager(),
    sdk: new CrazyGamesAdapter(),
  };
}

function stepWorld(world: GameWorld, seconds: number): void {
  const frames = Math.round(seconds * 60);
  for (let i = 0; i < frames; i++) world.update(1 / 60);
}

// 1. Spring-damper math
{
  const std = TETHER_TYPES.standard;
  const zero = computeTetherForce(1, 1, 1, 0, 0, 0, false, false, 1, 1, 1, 0, 0, 0, false, false, 2, std);
  assert.equal(zero.valid, false, 'Zero distance must be rejected cleanly');

  const res = computeTetherForce(0, 1, 0, 0, 0, 0, false, false, 10, 1, 0, 0, 0, 0, false, false, 1.7, std);
  assert.equal(res.valid, true);
  assert.ok(res.fxA > 0, 'A should be pulled toward +X (toward B)');
  assert.ok(Math.abs(res.fxA + res.fxB) < 1e-9, 'Forces must be equal and opposite (X)');
  assert.ok(Math.abs(res.fzA + res.fzB) < 1e-9, 'Forces must be equal and opposite (Z)');

  const mag = TETHER_TYPES.magnetic;
  const nonMetal = computeTetherForce(0, 1, 0, 0, 0, 0, false, false, 10, 1, 0, 0, 0, 0, false, false, 1.5, mag);
  const fNon = nonMetal.fxA; // scratch result object is reused — copy before the next call
  const metal = computeTetherForce(0, 1, 0, 0, 0, 0, false, true, 10, 1, 0, 0, 0, 0, false, true, 1.5, mag);
  assert.ok(metal.fxA > fNon * 1.8, 'Magnetic pull on metal should strongly exceed non-metal');

  const bouncy = TETHER_TYPES.bouncy;
  const compressed = computeTetherForce(0, 1, 0, 0, 0, 0, false, false, 2, 1, 0, 0, 0, 0, false, false, 4.2, bouncy);
  assert.ok(compressed.fxA < 0, 'Bouncy Line should repel when compressed below rest length');
  console.log('[PASS] 1. 3D spring-damper math, zero-dist guard, magnetic bonus, bouncy rebound');
}

// 2. Real Rapier 3D tether pull -> collision timing & impact speed
{
  const phys = await PhysicsManager.create();
  const ents = new EntityManager(phys);
  const tethers = new TetherManager(phys, ents);

  let maxImpactSpeed = 0;
  let firstCollisionTick = -1;
  let tick = 0;
  phys.setCollisionHandler((a, b) => {
    if (a && b) {
      if (firstCollisionTick === -1) firstCollisionTick = tick;
      const s = Math.hypot(b.pvx - a.pvx, b.pvy - a.pvy, b.pvz - a.pvz);
      if (s > maxImpactSpeed) maxImpactSpeed = s;
    }
  });

  const crate = ents.createObject('crate', -6.5, 0, 0);
  const barrel = ents.createObject('barrel', 6.5, 0, 0);
  assert.ok(tethers.createTether(crate, barrel, 'standard', 0) !== null);

  for (let i = 0; i < 90; i++) {
    tick = i;
    phys.step(1 / 60, (dt) => tethers.step(dt, i * dt));
  }

  assert.ok(firstCollisionTick > 0 && firstCollisionTick < 60, `Expected crisp collision within 1s, got tick=${firstCollisionTick}`);
  assert.ok(maxImpactSpeed > 12, `Expected satisfying high-speed collision (>12 u/s), got ${maxImpactSpeed.toFixed(2)}`);
  console.log(`[PASS] 2. Crate <-> Barrel 3D collision at tick ${firstCollisionTick} (${(firstCollisionTick / 60).toFixed(2)}s), impact speed = ${maxImpactSpeed.toFixed(2)} u/s`);
  phys.destroy();
}

// 3. Validation edge cases, 6-tether cap, cleanup, break threshold & reset
{
  const phys = await PhysicsManager.create();
  const ents = new EntityManager(phys);
  const tethers = new TetherManager(phys, ents);
  let breakReason = '';
  tethers.setOnBreak((e) => {
    breakReason = e.reason;
  });

  const p1 = ents.createObject('pylon', -10, 0, 0);
  const p2 = ents.createObject('pylon', 10, 0, 0);
  assert.equal(tethers.validateConnection(p1, p1, 'standard').reason, 'same');
  assert.equal(tethers.validateConnection(p1, p2, 'standard').reason, 'both_static');
  const locked = ents.createObject('barrel', 0, 0, 0, { tetherLocked: true });
  assert.equal(tethers.validateConnection(p1, locked, 'standard').reason, 'locked');

  const balls: Entity[] = [];
  for (let i = 0; i < 7; i++) balls.push(ents.createObject('rubber_ball', -9 + i * 3, 6, 0));
  for (let i = 0; i < 6; i++) assert.ok(tethers.createTether(balls[i], balls[i + 1], 'standard', 0) !== null);
  assert.equal(tethers.getPlayerTetherCount(), 6);
  assert.equal(tethers.validateConnection(balls[0], balls[2], 'standard').reason, 'max_cap');

  for (let i = 0; i < 180; i++) phys.step(1 / 60, (dt) => tethers.step(dt, i * dt));
  for (const b of balls) {
    assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.z), 'positions must stay finite');
    assert.ok(Math.abs(b.x) <= 23 && Math.abs(b.z) <= 23, 'objects must remain inside the arena');
  }

  const countBefore = tethers.getPlayerTetherCount();
  tethers.removeTethersForEntity(balls[1].id);
  ents.remove(balls[1]);
  assert.ok(tethers.getPlayerTetherCount() < countBefore, 'tethers attached to destroyed entity must be cleaned up');

  // Force an overload / max-length break by blasting the two ends apart
  tethers.clear();
  const a = ents.createObject('metal_block', -3, -5, 0);
  const b = ents.createObject('metal_block', 3, -5, 0);
  tethers.createTether(a, b, 'volatile', 0);
  for (let i = 0; i < 60; i++) {
    phys.step(1 / 60, (dt) => {
      phys.setVelocity(a, -20, 0, 0);
      phys.setVelocity(b, 20, 0, 0);
      tethers.step(dt, i * dt);
    });
  }
  assert.equal(tethers.getPlayerTetherCount(), 0, 'Overloaded tether must snap');
  assert.ok(breakReason === 'overload' || breakReason === 'max_length', `Unexpected break reason: ${breakReason}`);

  tethers.clear();
  ents.clear();
  phys.reset();
  assert.equal(ents.getAll().length, 0);
  assert.equal(phys.getStaticBodyCount(), 5, 'floor + 4 walls remain after reset');
  console.log(`[PASS] 3. Edge-case validation, 6-tether stability, break (${breakReason}), cleanup & reset`);
  phys.destroy();
}

// 4. Enemy FSM, WaveManager, ScoreManager
{
  const phys = await PhysicsManager.create();
  const ents = new EntityManager(phys);
  const player = ents.createPlayer(0, 5, 0);
  const grunt = ents.createEnemy('grunt', 0, -2.5, 0);
  updateEnemyAI(grunt, player, phys, false, 0, 0, 1 / 60, 0.1, 0);
  assert.equal(grunt.aiState, 'DETECT_PLAYER');
  updateEnemyAI(grunt, player, phys, true, 10, 0, 1 / 60, 0.2, 0);
  assert.equal(grunt.aiState, 'STRUGGLE');

  const sm = new ScoreManager();
  sm.addElimination(200, 'explosion');
  const r2 = sm.addElimination(200, 'enemy_slam');
  assert.equal(r2.combo, 2);
  assert.ok(sm.score > 600);
  assert.equal(sm.addWaveBonus(1), 500);

  const wm = new WaveManager();
  assert.equal(wm.nextWave(['crate']).enemies.length, 3);
  assert.equal(wm.nextWave(['crate']).enemies.length, 5);
  assert.ok(wm.nextWave(['crate']).enemies.includes('tank'));
  console.log('[PASS] 4. Enemy FSM (DETECT_PLAYER / STRUGGLE), ScoreManager combos & WaveManager progression');
  phys.destroy();
}

// 5. Full headless game: Survival run with scripted tethers
{
  const phys = await PhysicsManager.create();
  const deps = makeDeps();
  let result: RunResultSnapshot | null = null;
  deps.bus.on('results', (r) => {
    if (r) result = r;
  });
  const world = new GameWorld(deps, phys, viewStub);
  const w = world as any;

  world.startGame('survival', 'scrapyard');
  for (let s = 0; s < 40; s++) {
    stepWorld(world, 1);
    if (w.phase !== 'playing') break;
    // Every second: link a barrel/TNT to the nearest enemy (player-style action)
    const enemies = w.entities.getAll().filter((e: Entity) => e.category === 'enemy');
    const explosives = w.entities
      .getAll()
      .filter((e: Entity) => e.objectKind === 'barrel' || e.objectKind === 'tnt');
    if (enemies.length > 0 && explosives.length > 0) {
      const en = enemies[0];
      const ex = explosives.sort(
        (p: Entity, q: Entity) => Math.hypot(p.x - en.x, p.z - en.z) - Math.hypot(q.x - en.x, q.z - en.z)
      )[0];
      w.tethers.createTether(ex, en, 'standard', w.simTime);
    }
  }

  const eliminated = w.score.enemiesEliminated as number;
  const wave = w.waves.currentWave as number;
  assert.ok(eliminated >= 3, `Expected scripted tethers to eliminate enemies, got ${eliminated}`);
  assert.ok(wave >= 2, `Expected waves to progress, got wave ${wave}`);
  assert.ok((w.score.score as number) > 0);
  if (result) assert.ok((result as RunResultSnapshot).score > 0);
  console.log(`[PASS] 5. Headless Survival: ${eliminated} KOs, wave ${wave}, score ${w.score.score}, best combo x${w.score.bestCombo}`);
  world.shutdown();
}

// 6. Puzzle Trials: The Unfortunate Barrel
{
  const phys = await PhysicsManager.create();
  const deps = makeDeps();
  let result: RunResultSnapshot | null = null;
  deps.bus.on('results', (r) => {
    if (r) result = r;
  });
  const world = new GameWorld(deps, phys, viewStub);
  const w = world as any;
  world.startGame('puzzle', undefined, 0);
  const barrel = w.entities.getAll().find((e: Entity) => e.objectKind === 'barrel');
  const grunts = w.entities.getAll().filter((e: Entity) => e.category === 'enemy');
  w.tethers.createTether(barrel, grunts[0], 'standard', 0);
  stepWorld(world, 6);
  assert.ok(result !== null, 'Puzzle should finish');
  assert.equal((result as RunResultSnapshot).victory, true, 'Barrel slam should clear all three grunts');
  console.log(`[PASS] 6. Puzzle 1 solved: 3 KOs with one barrel blast (combo x${(result as RunResultSnapshot).bestCombo})`);
  world.shutdown();
}

// 7. Puzzle Trials: The Flying Tank (heavy chain slingshot through zone)
{
  const phys = await PhysicsManager.create();
  const deps = makeDeps();
  let result: RunResultSnapshot | null = null;
  deps.bus.on('results', (r) => {
    if (r) result = r;
  });
  const world = new GameWorld(deps, phys, viewStub);
  const w = world as any;
  world.startGame('puzzle', undefined, 1);
  const pylon = w.entities.getAll().find((e: Entity) => e.objectKind === 'pylon' && e.x > 5 && e.z < -5);
  const tank = w.entities.getAll().find((e: Entity) => e.enemyKind === 'tank');
  const made = w.tethers.createTether(tank, pylon, 'chain', 0);
  assert.ok(made, 'Chain should link heavy tank to pylon');
  stepWorld(world, 7);
  assert.ok(result !== null && (result as RunResultSnapshot).victory, 'Tank should be slingshotted through target zone');
  console.log('[PASS] 7. Puzzle 2 solved: heavy Tank slingshotted through Target Zone');
  world.shutdown();
}

// 8. Puzzle Trials: Domino Disaster (chain reaction)
{
  const phys = await PhysicsManager.create();
  const deps = makeDeps();
  let result: RunResultSnapshot | null = null;
  deps.bus.on('results', (r) => {
    if (r) result = r;
  });
  const world = new GameWorld(deps, phys, viewStub);
  const w = world as any;
  world.startGame('puzzle', undefined, 2);
  const ball = w.entities.getAll().find((e: Entity) => e.objectKind === 'bowling_ball');
  const firstCrate = w.entities
    .getAll()
    .filter((e: Entity) => e.objectKind === 'crate')
    .sort((p: Entity, q: Entity) => p.x - q.x)[0];
  w.tethers.createTether(ball, firstCrate, 'standard', 0);
  stepWorld(world, 9);
  assert.ok(result !== null && (result as RunResultSnapshot).victory, `Domino chain should reach 5+ combo (got x${w.score.bestCombo})`);
  console.log(`[PASS] 8. Puzzle 3 solved: chain reaction combo x${(result as RunResultSnapshot).bestCombo}`);
  world.shutdown();
}

// 9. Sandbox: spawn props, detonate everything
{
  const phys = await PhysicsManager.create();
  const deps = makeDeps();
  const world = new GameWorld(deps, phys, viewStub);
  const w = world as any;
  world.startGame('sandbox', 'neon_lab');
  world.spawnSandboxObject('barrel');
  world.spawnSandboxObject('tnt');
  world.spawnSandboxObject('rocket');
  world.spawnSandboxEnemy('tank');
  stepWorld(world, 2);
  world.detonateAllSandbox();
  stepWorld(world, 5);
  assert.ok((w.score.explosionsTriggered as number) >= 2, 'Detonate-all should trigger explosions');
  console.log(`[PASS] 9. Sandbox: ${w.score.explosionsTriggered} explosions, ${w.score.enemiesEliminated} KOs`);
  world.shutdown();
}

// 10. GamepadManager: brand detection, deadzone, trigger hysteresis, menu nav & rumble
{
  assert.equal(detectGamepadBrand('Xbox 360 Controller (XInput STANDARD GAMEPAD)'), 'xbox');
  assert.equal(detectGamepadBrand('Sony Interactive Entertainment DualSense Wireless Controller (054c)'), 'playstation');
  assert.equal(detectGamepadBrand('Nintendo Switch Pro Controller (057e)'), 'nintendo');

  const dzZero = applyRadialDeadzone(0.08, -0.08, 0.16, 1.0);
  assert.equal(dzZero.mag, 0, 'Stick inside radial deadzone must return 0');
  const dzFull = applyRadialDeadzone(1, 0, 0.16, 1.0);
  assert.ok(Math.abs(dzFull.x - 1) < 1e-6, 'Full deflection must map to 1.0');

  let rumbleCount = 0;
  const mockPad: any = {
    index: 0,
    id: 'DualSense Wireless Controller',
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 })),
    vibrationActuator: {
      playEffect: async () => {
        rumbleCount++;
      },
    },
  };
  const gm = new GamepadManager(() => [mockPad]);
  gm.poll();
  assert.equal(gm.connected, true);
  assert.equal(gm.brand, 'playstation');

  // Analog trigger hysteresis
  mockPad.buttons[PAD_BTN.RT] = { pressed: false, touched: true, value: 0.45 };
  gm.poll();
  assert.equal(gm.justPressed(PAD_BTN.RT), true);
  mockPad.buttons[PAD_BTN.RT] = { pressed: false, touched: true, value: 0.28 };
  gm.poll();
  assert.equal(gm.isHeld(PAD_BTN.RT), true, 'Trigger stays held above release threshold');
  mockPad.buttons[PAD_BTN.RT] = { pressed: false, touched: false, value: 0.1 };
  gm.poll();
  assert.equal(gm.justReleased(PAD_BTN.RT), true);

  // Menu nav & repeat
  mockPad.buttons[PAD_BTN.DOWN] = { pressed: true, touched: true, value: 1 };
  gm.poll();
  assert.deepEqual(gm.consumeMenuNav(1 / 60), ['down']);
  gm.poll();
  assert.deepEqual(gm.consumeMenuNav(0.1), []);
  gm.poll();
  assert.deepEqual(gm.consumeMenuNav(0.3), ['down']);
  mockPad.buttons[PAD_BTN.DOWN] = { pressed: false, touched: false, value: 0 };

  gm.rumble(80, 0.4, 0.5);
  assert.equal(rumbleCount, 1);
  gm.rumbleEnabled = false;
  gm.rumble(80, 0.4, 0.5);
  assert.equal(rumbleCount, 1, 'Disabled rumble must not fire actuator');
  console.log('[PASS] 10. GamepadManager: brand detection, radial deadzone, trigger hysteresis, nav repeat & rumble');
}

// 11. Full GameWorld controller integration: movement, rope cycle, D-pad target hop, RT hold-release link, B cut, Start pause
{
  const mockPad: any = {
    index: 0,
    id: 'Xbox Wireless Controller',
    connected: true,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 16 }, () => ({ pressed: false, touched: false, value: 0 })),
  };
  const setBtn = (idx: number, down: boolean) => {
    mockPad.buttons[idx] = { pressed: down, touched: down, value: down ? 1 : 0 };
  };
  const gamepad = new GamepadManager(() => [mockPad]);
  const phys = await PhysicsManager.create();
  const deps = { ...makeDeps(), gamepad };
  const world = new GameWorld(deps, phys, viewStub);
  const w = world as any;

  // Start in menu: press A emits 'confirm' padNav
  const navSeen: string[] = [];
  deps.bus.on('padNav', (a) => navSeen.push(a));
  setBtn(PAD_BTN.A, true);
  world.update(1 / 60);
  setBtn(PAD_BTN.A, false);
  assert.ok(navSeen.includes('confirm'), 'Menu A press should emit confirm nav event');

  // Enter gameplay and verify left-stick movement
  world.startGame('survival', 'scrapyard');
  const startX = w.entities.player.x;
  const startZ = w.entities.player.z;
  mockPad.axes[0] = 1; // move right
  stepWorld(world, 0.4);
  mockPad.axes[0] = 0;
  const movedDist = Math.hypot(w.entities.player.x - startX, w.entities.player.z - startZ);
  assert.ok(movedDist > 2.0, `Left stick should move player in 3D, moved=${movedDist.toFixed(2)}`);

  // Cycle rope with RB
  const initialRope = w.selectedTetherType;
  setBtn(PAD_BTN.RB, true);
  world.update(1 / 60);
  setBtn(PAD_BTN.RB, false);
  assert.notEqual(w.selectedTetherType, initialRope, 'RB should cycle tether type');

  // Place reticle on barrel, hold RT, sweep reticle to bowling ball, release RT -> connects!
  const barrel = w.entities.getAll().find((e: Entity) => e.objectKind === 'barrel')!;
  const ball = w.entities.getAll().find((e: Entity) => e.objectKind === 'bowling_ball')!;
  w.padReticleX = barrel.x;
  w.padReticleZ = barrel.z;
  world.update(1 / 60);
  setBtn(PAD_BTN.RT, true);
  world.update(1 / 60);
  assert.equal(w.selectedSourceId, barrel.id, 'RT press should lock onto hovered barrel');

  w.padReticleX = ball.x;
  w.padReticleZ = ball.z;
  world.update(1 / 60);
  setBtn(PAD_BTN.RT, false);
  world.update(1 / 60);
  assert.equal(w.tethers.getPlayerTetherCount(), 1, 'RT hold-sweep-release should connect tether');

  // Press B to cut tether
  setBtn(PAD_BTN.B, true);
  world.update(1 / 60);
  setBtn(PAD_BTN.B, false);
  assert.equal(w.tethers.getPlayerTetherCount(), 0, 'B button should cut active tether');

  // Press Start to pause
  setBtn(PAD_BTN.START, true);
  world.update(1 / 60);
  setBtn(PAD_BTN.START, false);
  assert.equal(w.phase, 'paused', 'Start button should pause gameplay');

  console.log(`[PASS] 11. GameWorld controller play: moved ${movedDist.toFixed(1)}u, RB cycle, RT hold-release link, B cut, Start pause`);
  world.shutdown();
}

console.log('\nALL 3D PHYSICS & GAMEPLAY TESTS PASSED!');
process.exit(0);
