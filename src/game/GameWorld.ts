import { ARENA_ORDER, ARENAS } from '@/config/arenas';
import { COMBO, PHYSICS, PLAYER } from '@/config/constants';
import { PUZZLES } from '@/config/puzzles';
import type { EventBus } from '@/core/EventBus';
import type { GameState } from '@/core/GameState';
import type {
  MatchEndedData,
  MultiplayerClient,
  MultiplayerMode,
  RemotePlayerState,
  RemoteTetherEvent,
  WorldObjectSnapshot,
} from '@/multiplayer/MultiplayerClient';
import type {
  ArenaConfig,
  ArenaDevice,
  ArenaId,
  EnemyKind,
  Entity,
  GameMode,
  InputDevice,
  InputStatus,
  ObjectKind,
  PuzzleConfig,
  RunResultSnapshot,
  ScreenPhase,
  TetherTypeId,
  PuzzleObjectiveState
} from '@/core/types';
import { triggerEnemyStagger, updateEnemyAI } from '@/entities/EnemyStateMachine';
import { EntityManager } from '@/entities/EntityManager';
import { ReplayBuffer } from '@/gameplay/ReplayBuffer';
import { ScoreManager } from '@/gameplay/ScoreManager';
import { WaveManager } from '@/gameplay/WaveManager';
import { ENEMY_SPECS, OBJECT_SPECS } from '@/physics/PhysicsMaterials';
import type { PhysicsManager, StaticKind } from '@/physics/PhysicsManager';
import type { CrazyGamesAdapter } from '@/platform/CrazyGamesAdapter';
import type { PickRay, ViewFrame, WorldView } from '@/render3d/WorldView';
import type { AudioManager } from '@/systems/AudioManager';
import { CameraController } from '@/systems/CameraController';
import { GamepadManager, PAD_BTN } from '@/systems/GamepadManager';
import type { SaveManager } from '@/systems/SaveManager';
import { type TetherBreakEvent, TetherManager } from '@/tether/TetherManager';
import { TETHER_ORDER, TETHER_TYPES } from '@/tether/TetherTypes';

export interface GameDeps {
  bus: EventBus;
  audio: AudioManager;
  save: SaveManager;
  sdk: CrazyGamesAdapter;
  gamepad?: GamepadManager;
}

interface PendingExplosion {
  x: number;
  y: number;
  z: number;
  radius: number;
  force: number;
  damage: number;
  large: boolean;
  colorHex: number;
  cause: 'explosion' | 'volatile';
}

export class GameWorld {
  private readonly deps: GameDeps;
  private readonly physics: PhysicsManager;
  private readonly entities: EntityManager;
  private readonly tethers: TetherManager;
  private readonly score = new ScoreManager();
  private readonly waves = new WaveManager();
  private readonly replay = new ReplayBuffer();
  private readonly cam = new CameraController();
  private readonly gamepad: GamepadManager;
  private readonly view: WorldView;

  // Game state
  private phase: ScreenPhase = 'menu';
  private mode: GameMode = 'survival';
  private arenaId: ArenaId = ARENA_ORDER[0];
  private arenaConfig: ArenaConfig = ARENAS[ARENA_ORDER[0]];
  private puzzleIndex = 0;
  private activePuzzle: PuzzleConfig | null = null;
  private puzzleDone = false;
  private puzzleFailed = false;
  private puzzleFailReason = '';
  private puzzleFinishTimer = 0;

  private devices: ArenaDevice[] = [];
  private simTime = 0;
  private runDuration = 0;
  private waveIntermission = 0;
  private waveBanner: string | null = null;
  private waveBannerTimer = 0;
  private toastText: string | null = null;
  private toastTimer = 0;
  private attractTimer = 1.1;
  private hudEmitAccum = 0;
  private afterimageAccum = 0;
  private reviveUsed = false;
  private lastResult: RunResultSnapshot | null = null;
  private sandboxInvincible = true;
  private extraHazardsActive = false;
  private fps = 60;

  // Multiplayer runtime sync
  private mpClient: MultiplayerClient | null = null;
  private mpMode: MultiplayerMode = 'COOP_CHAOS';
  private mpSessionId = '';
  private remotePlayers = new Map<string, Entity>();
  private remoteTargets = new Map<string, { x: number; y: number; z: number; facingAngle: number }>();
  private netKeyToEntity = new Map<string, Entity>();
  private mpTetherNetToLocal = new Map<number, number>();
  private mpSyncAccum = 0;
  private mpWorldAccum = 0;
  private isSpectating = false;
  private spectateTargetId: string | null = null;
  private mpVictoryWinnerId: string | null = null;
  private mpVictoryTimer = 0;
  private mpVictoryFxAccum = 0;
  private mpMatchEnded = false;

  // Input & targeting state
  private readonly keysDown = new Set<string>();
  private touchMoveX = 0;
  private touchMoveY = 0;
  private pointerNdcX = 0;
  private pointerNdcY = 0;
  private pointerIsTouch = false;
  private pointerActive = false;
  private selectedSourceId: number | null = null;
  private hoveredEntityId: number | null = null;
  private hoveredTetherId: number | null = null;
  private dragStartEntityId: number | null = null;
  private dragStartClientX = 0;
  private dragStartClientY = 0;
  private inputDevice: InputDevice = 'mouse';
  private padReticleX = 0;
  private padReticleZ = 0;
  private padHoldSourceId: number | null = null;
  private sandboxPadFocus = false;
  private selectedTetherType: TetherTypeId = 'standard';
  private tutorialHintA: number | null = null;
  private tutorialHintB: number | null = null;
  private hasMadeFirstTetherThisRun = false;

  // Deferred destruction & explosion queues (keeps the physics step strictly safe)
  private readonly pendingExplosions: PendingExplosion[] = [];
  private readonly pendingRemovals = new Set<number>();
  private readonly collisionCooldowns = new Map<string, number>();

  private canvas: HTMLCanvasElement | null = null;
  private rafId = 0;
  private lastFrameMs = 0;

  constructor(deps: GameDeps, physics: PhysicsManager, view: WorldView) {
    this.deps = deps;
    this.physics = physics;
    this.view = view;
    this.gamepad = deps.gamepad ?? new GamepadManager();

    this.entities = new EntityManager(physics, {
      added: (e) => this.view.addEntity(e, this.deps.save.getSelectedSkin()),
      removed: (e) => this.view.removeEntity(e),
    });
    this.tethers = new TetherManager(physics, this.entities);

    this.physics.setCollisionHandler((a, b, kind) => this.handleCollision(a, b, kind));
    this.tethers.setOnBreak((evt) => this.handleTetherBreak(evt));
    this.gamepad.setConnectionListener((connected, label) => {
      if (connected) {
        this.setInputDevice('gamepad', true);
        if (this.phase === 'playing') {
          this.showToast(`PAD READY · ${label.toUpperCase()}`, 1.9);
          this.snapReticleToNearest();
        }
      } else {
        if (this.inputDevice === 'gamepad') {
          this.inputDevice = 'mouse';
        }
        this.sandboxPadFocus = false;
        this.padHoldSourceId = null;
        if (this.phase === 'playing') {
          this.showToast('PAD DISCONNECTED', 1.8);
        }
        this.emitInputStatus();
      }
      this.emitHud();
    });

    const save = this.deps.save.getData();
    this.arenaId = save.selectedArena;
    this.selectedTetherType = save.selectedTether;
    this.applySettings();
    this.setupAttractScene(this.arenaId);
    this.emitInputStatus();
  }

  public applySettings(): void {
    const s = this.deps.save.getData().settings;
    this.cam.screenShakeEnabled = s.screenShake;
    this.view.effects.lowParticles = s.lowParticles;
    this.gamepad.rumbleEnabled = s.rumble;
    this.gamepad.deadzone = s.stickDeadzone;
    this.deps.audio.applySettings(s);
  }

  public getInputStatus(): InputStatus {
    return {
      device: this.inputDevice,
      gamepadConnected: this.gamepad.connected,
      gamepadBrand: this.gamepad.brand,
      gamepadName: this.gamepad.label,
    };
  }

  public setSandboxPadFocus(focused: boolean): void {
    this.sandboxPadFocus = focused && this.mode === 'sandbox';
    this.emitHud();
  }

  private setInputDevice(device: InputDevice, forceEmit = false): void {
    if (this.inputDevice === device && !forceEmit) return;
    this.inputDevice = device;
    if (device !== 'gamepad') {
      this.sandboxPadFocus = false;
      this.padHoldSourceId = null;
    }
    this.emitInputStatus();
  }

  private emitInputStatus(): void {
    this.deps.bus.emit('input', this.getInputStatus());
  }

  // ------------------------------------------------------------------
  // Loop & input
  // ------------------------------------------------------------------

  public startLoop(): void {
    if (this.rafId) return;
    this.lastFrameMs = performance.now();
    const tick = (now: number) => {
      const dt = (now - this.lastFrameMs) / 1000;
      this.lastFrameMs = now;
      this.update(dt);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stopLoop(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  public attachInput(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('wheel', this.onWheel, { passive: true });
    canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  public detachInput(): void {
    const c = this.canvas;
    if (!c) {
      this.keysDown.clear();
      return;
    }
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    {
      c.removeEventListener('pointerdown', this.onPointerDown);
      c.removeEventListener('pointermove', this.onPointerMove);
      c.removeEventListener('pointerup', this.onPointerUp);
      c.removeEventListener('pointercancel', this.onPointerUp);
      c.removeEventListener('pointerleave', this.onPointerLeave);
      c.removeEventListener('wheel', this.onWheel);
      c.removeEventListener('contextmenu', this.onContextMenu);
    }
    this.canvas = null;
  }

  private readonly onBlur = (): void => {
    this.keysDown.clear();
  };

  private readonly onContextMenu = (evt: Event): void => {
    evt.preventDefault();
  };

  private readonly onKeyDown = (evt: KeyboardEvent): void => {
    if (evt.repeat) return;
    const tag = (evt.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    this.deps.audio.unlock();
    this.setInputDevice('mouse');
    const code = evt.code;
    this.keysDown.add(code);

    if (code === 'Escape' || code === 'KeyP') {
      if (this.phase === 'playing' || this.phase === 'paused') this.togglePause();
    } else if (code === 'KeyR') {
      if (this.phase === 'playing' || this.phase === 'results') this.restartGame();
    } else if (code === 'Space') {
      if (this.phase === 'playing') {
        evt.preventDefault();
        this.triggerDodge();
      }
    } else if (code === 'KeyQ') {
      if (this.phase === 'playing') this.cycleTetherType(1);
    } else if (code === 'KeyE') {
      if (this.phase === 'playing') this.triggerSnapTether(evt.shiftKey);
    } else if (code.startsWith('Digit') && this.phase === 'playing') {
      const n = Number(code.replace('Digit', '')) - 1;
      if (n >= 0 && n < TETHER_ORDER.length) this.selectTetherType(TETHER_ORDER[n]);
    }
  };

  private readonly onKeyUp = (evt: KeyboardEvent): void => {
    this.keysDown.delete(evt.code);
  };

  private updatePointer(evt: PointerEvent, forceSwitch = true): void {
    const c = this.canvas;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    const nx = ((evt.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = -(((evt.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
    const deltaNdc = Math.hypot(nx - this.pointerNdcX, ny - this.pointerNdcY);
    this.pointerNdcX = nx;
    this.pointerNdcY = ny;
    this.pointerIsTouch = evt.pointerType === 'touch';
    const moved = Math.abs(evt.movementX) + Math.abs(evt.movementY) > 1 || deltaNdc > 0.006;
    if (forceSwitch || moved) {
      this.pointerActive = true;
      this.setInputDevice(this.pointerIsTouch ? 'touch' : 'mouse');
    }
  }

  private readonly onPointerMove = (evt: PointerEvent): void => {
    this.updatePointer(evt, false);
  };

  private readonly onPointerLeave = (): void => {
    if (!this.pointerIsTouch) this.pointerActive = false;
  };

  private readonly onWheel = (evt: WheelEvent): void => {
    if (this.phase !== 'playing') return;
    if (Math.abs(evt.deltaY) > 4) this.cycleTetherType(evt.deltaY > 0 ? 1 : -1);
  };

  private readonly onPointerDown = (evt: PointerEvent): void => {
    this.deps.audio.unlock();
    if (this.phase !== 'playing') return;
    this.updatePointer(evt);

    // Right-click: cancel selection or sever hovered / nearest tether
    if (evt.button === 2) {
      if (this.selectedSourceId !== null) {
        this.selectedSourceId = null;
        this.dragStartEntityId = null;
        this.emitHud();
        return;
      }
      const nearTether = this.pickTetherAtRay(this.view.getPickRay(this.pointerNdcX, this.pointerNdcY), 0.9);
      if (nearTether !== null) {
        this.tethers.removeTetherById(nearTether, 'manual');
      } else {
        this.tethers.removeNewestPlayerTether();
      }
      this.emitHud();
      return;
    }

    const ray = this.view.getPickRay(this.pointerNdcX, this.pointerNdcY);
    const hit = this.pickEntityAtRay(ray, this.pointerIsTouch);
    if (!hit) {
      if (this.selectedSourceId !== null) {
        this.selectedSourceId = null;
        this.dragStartEntityId = null;
        this.emitHud();
      }
      return;
    }

    if (hit.tetherLocked) {
      this.showToast('LOCKED TARGET');
      this.deps.audio.playReject();
      return;
    }

    if (this.selectedSourceId === null) {
      this.selectedSourceId = hit.id;
      this.dragStartEntityId = hit.id;
      this.dragStartClientX = evt.clientX;
      this.dragStartClientY = evt.clientY;
      this.deps.audio.playSelect();
      this.view.effects.shockwave(hit.x, 0, hit.z, hit.radius * 2, 0x18e6ff, 0.22, 0.4);
      this.emitHud();
    } else if (this.selectedSourceId === hit.id) {
      this.selectedSourceId = null;
      this.dragStartEntityId = null;
      this.emitHud();
    } else {
      const source = this.entities.getById(this.selectedSourceId);
      this.tryPlayerConnect(source, hit);
      this.selectedSourceId = null;
      this.dragStartEntityId = null;
      this.emitHud();
    }
  };

  private readonly onPointerUp = (evt: PointerEvent): void => {
    if (this.phase === 'playing' && this.dragStartEntityId !== null) {
      const moved = Math.hypot(evt.clientX - this.dragStartClientX, evt.clientY - this.dragStartClientY);
      if (moved > 26) {
        this.updatePointer(evt);
        const ray = this.view.getPickRay(this.pointerNdcX, this.pointerNdcY);
        const target = this.pickEntityAtRay(ray, this.pointerIsTouch);
        const source = this.entities.getById(this.dragStartEntityId);
        if (source && target && target.id !== source.id) {
          this.tryPlayerConnect(source, target);
          this.selectedSourceId = null;
          this.emitHud();
        }
      }
    }
    this.dragStartEntityId = null;
    if (evt.pointerType === 'touch') this.pointerActive = false;
  };

  // ------------------------------------------------------------------
  // Game flow
  // ------------------------------------------------------------------

  private resetSimulation(): void {
    this.pendingExplosions.length = 0;
    this.pendingRemovals.clear();
    this.collisionCooldowns.clear();
    this.tethers.clear();
    this.entities.clear();
    this.physics.reset();
    this.view.effects.clear();
    this.score.reset();
    this.waves.reset();
    this.replay.reset();
    this.cam.reset();

    this.devices = [];
    this.view.setDevices([]);
    this.simTime = 0;
    this.runDuration = 0;
    this.waveIntermission = 0;
    this.waveBanner = null;
    this.waveBannerTimer = 0;
    this.toastText = null;
    this.toastTimer = 0;
    this.selectedSourceId = null;
    this.hoveredEntityId = null;
    this.hoveredTetherId = null;
    this.dragStartEntityId = null;
    this.padHoldSourceId = null;
    this.sandboxPadFocus = false;
    this.padReticleX = 0;
    this.padReticleZ = 0;
    this.tutorialHintA = null;
    this.tutorialHintB = null;
    this.hasMadeFirstTetherThisRun = false;
    this.reviveUsed = false;
    this.puzzleDone = false;
    this.puzzleFailed = false;
    this.puzzleFailReason = '';
    this.puzzleFinishTimer = 0;
    this.extraHazardsActive = false;
    this.remotePlayers.clear();
    this.remoteTargets.clear();
    this.netKeyToEntity.clear();
    this.mpTetherNetToLocal.clear();
    this.deps.audio.updateTensionHum(0);
  }

  public setupAttractScene(arenaId: ArenaId): void {
    this.mpClient = null;
    const arena = ARENAS[arenaId] ?? ARENAS[ARENA_ORDER[0]];
    this.arenaId = arena.id;
    this.phase = 'menu';
    this.resetSimulation();
    this.view.setArena(arena);
    this.arenaConfig = arena;
    this.deps.audio.startMusic(0);
    this.deps.sdk.gameplayStop();

    this.devices = arena.devices.map((d) => ({ ...d, phase: 0, cooldown: 0, active: true }));
    this.view.setDevices(this.devices);

    const spawned: Entity[] = [];
    for (const obj of arena.initialObjects) {
      spawned.push(this.entities.createObject(obj.kind, obj.x, obj.z, this.simTime));
    }
    if (arena.permanentLinks) {
      for (const link of arena.permanentLinks) {
        const a = spawned[link.aIndex];
        const b = spawned[link.bIndex];
        if (a && b) {
          this.tethers.createTether(a, b, link.typeId, this.simTime, {
            permanent: true,
            customRestLength: link.restLength,
          });
        }
      }
    }

    // A couple of lively bots for attract-mode visual storytelling
    this.entities.createEnemy('grunt', -4, 6, this.simTime);
    this.entities.createEnemy('drone', 6, -7, this.simTime);
    this.entities.createEnemy('runner', -8, -9, this.simTime);

    // Immediately link two visible objects so the very first frame showcases a glowing Snapline
    if (spawned.length >= 5) {
      this.tethers.createTether(spawned[0], spawned[4], 'standard', this.simTime);
    }
    this.attractTimer = 1.4;
    this.deps.bus.emit('results', null);
    this.emitHud();
  }

  public startGame(mode: GameMode, arenaId?: ArenaId, puzzleIndex = 0): void {
    this.mpClient = null;
    this.deps.audio.unlock();
    this.mode = mode;
    this.puzzleIndex = Math.max(0, Math.min(PUZZLES.length - 1, puzzleIndex));
    this.activePuzzle = mode === 'puzzle' ? PUZZLES[this.puzzleIndex] : null;
    this.arenaId = this.activePuzzle ? this.activePuzzle.arenaId : (arenaId ?? this.arenaId);
    const arena = ARENAS[this.arenaId] ?? ARENAS[ARENA_ORDER[0]];
    this.arenaId = arena.id;

    this.deps.save.setSelectedArena(this.arenaId);
    this.resetSimulation();
    this.view.setArena(arena);
    this.arenaConfig = arena;
    this.phase = 'playing';
    this.lastResult = null;
    this.deps.bus.emit('results', null);

    const savedTether = this.deps.save.getData().selectedTether;
    const allowed = this.getAvailableTethers();
    if (allowed.includes(savedTether)) {
      this.selectedTetherType = savedTether;
    } else if (!allowed.includes(this.selectedTetherType)) {
      this.selectedTetherType = allowed[0] ?? 'standard';
    }

    if (mode === 'puzzle' && this.activePuzzle) {
      const p = this.activePuzzle;
      this.tethers.setMaxTethers(p.maxTethers);
      this.selectedTetherType = p.allowedTethers[0] ?? 'standard';
      this.devices = p.devices.map((d) => ({ ...d, phase: 0, cooldown: 0, active: true }));
      this.view.setDevices(this.devices);
      this.entities.createPlayer(p.playerSpawn.x, p.playerSpawn.z, this.simTime);

      const spawned: Entity[] = [];
      for (const obj of p.objects) {
        spawned.push(
          this.entities.createObject(obj.kind, obj.x, obj.z, this.simTime, {
            tetherLocked: obj.tetherLocked,
          })
        );
      }
      if (p.permanentLinks) {
        for (const link of p.permanentLinks) {
          const a = spawned[link.aIndex];
          const b = spawned[link.bIndex];
          if (a && b) {
            this.tethers.createTether(a, b, link.typeId, this.simTime, {
              permanent: true,
              customRestLength: link.restLength,
            });
          }
        }
      }
      for (const en of p.enemies) {
        const created = this.entities.createEnemy(en.kind, en.x, en.z, this.simTime);
        if (p.goalType === 'tank_in_zone' && en.kind === 'tank') {
          // Give the puzzle tank extra durability so slingshotting doesn't accidentally kill it
          created.hp = 9999;
          created.maxHp = 9999;
        }
      }
      this.showWaveBanner(`TRIAL ${p.number} · ${p.title.toUpperCase()}`, 2.4);
    } else {
      this.tethers.setMaxTethers(PHYSICS.MAX_ACTIVE_TETHERS_DEFAULT);
      this.devices = arena.devices.map((d) => ({ ...d, phase: 0, cooldown: 0, active: true }));
      this.view.setDevices(this.devices);
      this.entities.createPlayer(0, 10.75, this.simTime);

      const spawned: Entity[] = [];
      for (const obj of arena.initialObjects) {
        spawned.push(this.entities.createObject(obj.kind, obj.x, obj.z, this.simTime));
      }
      if (arena.permanentLinks) {
        for (const link of arena.permanentLinks) {
          const a = spawned[link.aIndex];
          const b = spawned[link.bIndex];
          if (a && b) {
            this.tethers.createTether(a, b, link.typeId, this.simTime, {
              permanent: true,
              customRestLength: link.restLength,
            });
          }
        }
      }

      if (mode === 'survival') {
        this.spawnNextWave();
        const barrel = spawned.find((s) => s.objectKind === 'barrel');
        const ball = spawned.find((s) => s.id !== barrel?.id && s.objectKind === 'bowling_ball');
        if (barrel && ball) {
          this.tutorialHintA = barrel.id;
          this.tutorialHintB = ball.id;
        }
      } else {
        // Sandbox: all tethers unlocked with escalating wave-wise bots & parts
        this.spawnNextWave();
        this.showWaveBanner('SANDBOX LAB · WAVE 1', 2.2);
      }
    }

    this.snapReticleToNearest();
    this.deps.audio.startMusic(mode === 'puzzle' ? puzzleIndex : 0, true);
    this.deps.sdk.gameplayStart();
    this.emitHud();
  }

  public startMultiplayerMatch(
    mpMode: MultiplayerMode,
    arenaId: ArenaId,
    players: Record<string, RemotePlayerState>,
    mySessionId: string,
    mp: MultiplayerClient
  ): void {
    this.deps.audio.unlock();
    this.mpClient = mp;
    this.mpMode = mpMode;
    this.mpSessionId = mySessionId;
    this.isSpectating = false;
    this.spectateTargetId = null;
    this.mpVictoryWinnerId = null;
    this.mpVictoryTimer = 0;
    this.mpVictoryFxAccum = 0;
    this.mpMatchEnded = false;
    this.mode = mpMode === 'COOP_CHAOS' ? 'survival' : 'sandbox';
    this.activePuzzle = null;

    const arena = ARENAS[arenaId] ?? ARENAS[ARENA_ORDER[0]];
    this.arenaId = arena.id;
    this.resetSimulation();
    this.view.setArena(arena);
    this.arenaConfig = arena;
    this.phase = 'playing';
    this.sandboxInvincible = false;

    this.devices = arena.devices.map((d) => ({ ...d, phase: 0, cooldown: 0, active: true }));
    this.view.setDevices(this.devices);

    const spawned: Entity[] = [];
    arena.initialObjects.forEach((obj, idx) => {
      const ent = this.entities.createObject(obj.kind, obj.x, obj.z, this.simTime);
      ent.netKey = `obj_${idx}`;
      this.netKeyToEntity.set(ent.netKey, ent);
      spawned.push(ent);
    });
    if (arena.permanentLinks) {
      for (const link of arena.permanentLinks) {
        const a = spawned[link.aIndex];
        const b = spawned[link.bIndex];
        if (a && b) {
          this.tethers.createTether(a, b, link.typeId, this.simTime, {
            permanent: true,
            customRestLength: link.restLength,
          });
        }
      }
    }

    const me = players[mySessionId];
    const myX = me?.x ?? 0;
    const myZ = me?.z ?? 10;
    const localPlayer = this.entities.createPlayer(myX, myZ, this.simTime);
    localPlayer.netKey = `player_${mySessionId}`;
    this.netKeyToEntity.set(localPlayer.netKey, localPlayer);

    for (const p of Object.values(players)) {
      if (p.sessionId === mySessionId || p.spectator || !p.alive) continue;
      const remote = this.entities.createRemotePlayer(
        p.x,
        p.z,
        this.simTime,
        p.skinId,
        p.name,
        `player_${p.sessionId}`
      );
      this.remotePlayers.set(p.sessionId, remote);
      this.netKeyToEntity.set(remote.netKey!, remote);
      this.remoteTargets.set(p.sessionId, { x: p.x, y: p.y, z: p.z, facingAngle: p.facingAngle });
    }

    if (me?.spectator || me?.alive === false) {
      this.enterSpectatorMode();
    }

    if (mpMode === 'COOP_CHAOS') {
      this.spawnNextWave();
      this.showWaveBanner('CHAOS CO-OP · WORK TOGETHER', 2.4);
    } else {
      this.spawnNextWave();
      this.showWaveBanner('TETHER WARS · LAST BOT STANDING', 2.4);
    }

    this.snapReticleToNearest();
    this.deps.audio.startMusic(0, true);
    this.deps.sdk.gameplayStart();
    this.emitHud();
  }

  public onRemotePlayerSync(p: RemotePlayerState): void {
    if (!this.mpClient || p.sessionId === this.mpSessionId) return;
    this.remoteTargets.set(p.sessionId, {
      x: p.x,
      y: p.y,
      z: p.z,
      facingAngle: p.facingAngle,
    });
    const ent = this.remotePlayers.get(p.sessionId);
    if (ent) {
      ent.hp = p.hp;
      ent.vx = p.vx;
      ent.vz = p.vz;
      if (!p.alive && !ent.destroyed) {
        ent.hp = 0;
        this.view.effects.burst(ent.x, ent.y + 0.6, ent.z, 0xff4d6d, 22, 9.5, 'spark', 0.75);
        this.view.effects.burst(ent.x, ent.y + 0.4, ent.z, 0xffb020, 12, 6.5, 'glow', 0.65);
        this.deps.audio.playEnemyKO();
        this.entities.remove(ent);
        this.remotePlayers.delete(p.sessionId);
        if (this.isSpectating && this.spectateTargetId === p.sessionId) {
          this.cycleSpectateTarget(1);
        }
      }
    }
  }

  private enterSpectatorMode(): void {
    this.isSpectating = true;
    const player = this.entities.player;
    const px = player?.x ?? 0;
    const py = player?.y ?? 0;
    const pz = player?.z ?? 0;
    if (player && !player.destroyed) {
      player.hp = 0;
      this.view.effects.burst(px, py + 0.6, pz, 0xff4d6d, 22, 9.5, 'spark', 0.75);
      this.view.effects.burst(px, py + 0.4, pz, 0xffb020, 12, 6.5, 'glow', 0.65);
      this.entities.remove(player);
    }
    this.selectedSourceId = null;
    this.dragStartEntityId = null;
    this.mpClient?.sendPlayerState({
      x: px,
      y: py,
      z: pz,
      vx: 0,
      vz: 0,
      facingAngle: 0,
      hp: 0,
      alive: false,
      score: this.score.score,
    });
    this.cycleSpectateTarget(1);
    this.showToast('ELIMINATED · SPECTATING', 2.4);
    this.emitHud();
  }

  public cycleSpectateTarget(delta: number): void {
    const aliveIds = Array.from(this.remotePlayers.entries())
      .filter(([, ent]) => !ent.destroyed && ent.hp > 0)
      .map(([id]) => id);
    if (aliveIds.length === 0) {
      this.spectateTargetId = null;
      this.emitHud();
      return;
    }
    const idx = this.spectateTargetId ? aliveIds.indexOf(this.spectateTargetId) : -1;
    const nextIdx =
      idx === -1 ? 0 : (idx + (delta >= 0 ? 1 : -1) + aliveIds.length) % aliveIds.length;
    this.spectateTargetId = aliveIds[nextIdx];
    this.emitHud();
  }

  public setSpectateTarget(sessionId: string): void {
    const ent = this.remotePlayers.get(sessionId);
    if (!ent || ent.destroyed) return;
    this.spectateTargetId = sessionId;
    this.emitHud();
  }

  public onMatchEnded(data: MatchEndedData): void {
    if (this.mpMatchEnded) return;
    this.mpMatchEnded = true;
    this.mpVictoryWinnerId = data.winnerId;
    this.mpVictoryTimer = data.serverTimestamp
      ? Math.max(0, (Date.now() - data.serverTimestamp) / 1000)
      : 0;
    this.mpVictoryFxAccum = 0;
    this.isSpectating = false;
    this.selectedSourceId = null;
    this.dragStartEntityId = null;
    this.deps.audio.playWaveClear();
    this.deps.sdk.happytime();
    this.emitHud();
  }

  private handleLocalPlayerDefeated(): void {
    if (this.mpClient && this.mpMode === 'TETHER_WARS') {
      if (!this.isSpectating) this.enterSpectatorMode();
      return;
    }
    this.finishRun(false);
  }

  public onRemoteTetherCreated(t: RemoteTetherEvent): void {
    if (!this.mpClient || t.ownerId === this.mpSessionId) return;
    const a = this.netKeyToEntity.get(t.sourceKey);
    const b = this.netKeyToEntity.get(t.targetKey);
    if (!a || !b || a.destroyed || b.destroyed) return;
    const created = this.tethers.createTether(a, b, t.typeId as TetherTypeId, this.simTime, {
      customRestLength: t.restLength,
    });
    if (created) {
      this.mpTetherNetToLocal.set(t.id, created.id);
      this.deps.audio.playTetherConnect();
    }
  }

  public onRemoteTetherBroken(netId: number): void {
    const localId = this.mpTetherNetToLocal.get(netId);
    if (localId !== undefined) {
      this.tethers.removeTether(localId);
      this.mpTetherNetToLocal.delete(netId);
    }
  }

  public onRemoteWorldSnapshot(objs: WorldObjectSnapshot[]): void {
    if (!this.mpClient || this.mpClient.isHost()) return;
    for (const o of objs) {
      const ent = this.netKeyToEntity.get(o.key);
      if (!ent || ent.destroyed || ent.isStatic) continue;
      const nx = ent.x + (o.x - ent.x) * 0.45;
      const ny = ent.y + (o.y - ent.y) * 0.45;
      const nz = ent.z + (o.z - ent.z) * 0.45;
      ent.body.setTranslation({ x: nx, y: ny, z: nz }, true);
      ent.body.setLinvel({ x: o.vx, y: o.vy, z: o.vz }, true);
    }
  }

  public onRemoteFxEvent(_ev: Record<string, unknown>): void {
    // Reserved for synced explosion/callout effects
  }

  private updateMultiplayerSync(realDt: number): void {
    if (!this.mpClient || this.phase !== 'playing') return;

    // Smoothly interpolate remote players (direct body translation prevents physics substep jitter/flicker)
    this.remotePlayers.forEach((ent, sid) => {
      const target = this.remoteTargets.get(sid);
      if (!target || ent.destroyed) return;
      const alpha = 1 - Math.exp(-16 * realDt);
      const nx = ent.x + (target.x - ent.x) * alpha;
      const ny = Math.max(ent.restY, ent.y + (target.y - ent.y) * alpha);
      const nz = ent.z + (target.z - ent.z) * alpha;
      ent.body.setTranslation({ x: nx, y: ny, z: nz }, true);
      ent.x = nx;
      ent.y = ny;
      ent.z = nz;
      // Shortest-angle interpolation for smooth rotation
      const curAngle = ent.facingAngle ?? 0;
      let diff = (target.facingAngle - curAngle) % (Math.PI * 2);
      if (diff > Math.PI) diff -= Math.PI * 2;
      if (diff < -Math.PI) diff += Math.PI * 2;
      ent.facingAngle = curAngle + diff * alpha;
      const spd = Math.hypot(ent.vx, ent.vz);
      if (spd > 0.3) ent.walkPhase = (ent.walkPhase ?? 0) + realDt * spd * 1.4;
    });

    this.mpSyncAccum += realDt;
    if (this.mpSyncAccum >= 0.05) {
      this.mpSyncAccum = 0;
      const p = this.entities.player;
      if (p && !p.destroyed && !this.isSpectating) {
        this.mpClient.sendPlayerState({
          x: p.x,
          y: p.y,
          z: p.z,
          vx: p.vx,
          vz: p.vz,
          facingAngle: p.facingAngle ?? 0,
          hp: p.hp,
          alive: !p.destroyed,
          score: this.score.score,
        });
      }
    }

    if (this.mpClient.isHost()) {
      this.mpWorldAccum += realDt;
      if (this.mpWorldAccum >= 0.066) {
        this.mpWorldAccum = 0;
        const objs: WorldObjectSnapshot[] = [];
        this.netKeyToEntity.forEach((ent, key) => {
          if (ent.category === 'object' && !ent.destroyed && !ent.isStatic) {
            objs.push({
              key,
              x: ent.x,
              y: ent.y,
              z: ent.z,
              vx: ent.vx,
              vy: ent.vy,
              vz: ent.vz,
            });
          }
        });
        if (objs.length > 0) this.mpClient.sendWorldSnapshot(objs);
      }
    }
  }

  public restartGame(): void {
    this.startGame(this.mode, this.arenaId, this.puzzleIndex);
  }

  public nextPuzzle(): void {
    this.startGame('puzzle', undefined, (this.puzzleIndex + 1) % PUZZLES.length);
  }

  public returnToMenu(): void {
    this.setupAttractScene(this.arenaId);
  }

  public togglePause(): void {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.deps.audio.updateTensionHum(0);
      this.deps.sdk.gameplayStop();
      this.emitHud();
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.deps.audio.unlock();
      this.deps.sdk.gameplayStart();
      this.emitHud();
    }
  }

  public selectTetherType(typeId: TetherTypeId): void {
    const allowed = this.getAvailableTethers();
    if (!allowed.includes(typeId)) {
      this.showToast(`UNLOCKS AT RANK ${TETHER_TYPES[typeId].unlockRank}`);
      this.deps.audio.playReject();
      return;
    }
    this.selectedTetherType = typeId;
    if (this.mode !== 'puzzle') {
      this.deps.save.setSelectedTether(typeId);
    }
    this.deps.audio.playSelect();
    this.emitHud();
  }

  public cycleTetherType(dir = 1): void {
    const allowed = this.getAvailableTethers();
    if (allowed.length <= 1) return;
    const idx = Math.max(0, allowed.indexOf(this.selectedTetherType));
    this.selectedTetherType = allowed[(idx + dir + allowed.length) % allowed.length];
    this.deps.audio.playSelect();
    this.showToast(TETHER_TYPES[this.selectedTetherType].name.toUpperCase());
    this.emitHud();
  }

  public triggerSnapTether(all = false): void {
    if (this.phase !== 'playing' || this.isSpectating || this.mpMatchEnded) return;
    if (all) {
      this.tethers.removeAllPlayerTethers();
      this.emitHud();
      return;
    }
    if (this.hoveredTetherId !== null) {
      if (this.tethers.removeTetherById(this.hoveredTetherId, 'manual')) {
        this.hoveredTetherId = null;
        this.emitHud();
        return;
      }
    }
    if (this.tethers.removeNewestPlayerTether()) {
      this.emitHud();
    }
  }

  public triggerDodge(): void {
    if (this.phase !== 'playing' || this.isSpectating || this.mpMatchEnded) return;
    const player = this.entities.player;
    if (!player || player.destroyed) return;
    if ((player.dodgeCooldown ?? 0) > 0) return;

    const mv = this.getMoveWorldVector();
    let dx = mv.x;
    let dz = mv.z;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len < 0.05) {
      const gp = this.inputDevice === 'mouse' ? this.view.groundPoint(this.pointerNdcX, this.pointerNdcY) : null;
      if (this.inputDevice === 'gamepad') {
        dx = this.padReticleX - player.x;
        dz = this.padReticleZ - player.z;
      } else if (gp && this.pointerActive) {
        dx = gp.x - player.x;
        dz = gp.z - player.z;
      } else {
        dx = Math.sin(player.facingAngle ?? 0);
        dz = Math.cos(player.facingAngle ?? 0);
      }
      const dLen = Math.sqrt(dx * dx + dz * dz);
      if (dLen > 0.01) {
        dx /= dLen;
        dz /= dLen;
      } else {
        dx = 0;
        dz = -1;
      }
    } else {
      dx /= len;
      dz /= len;
    }

    player.dodgeDirX = dx;
    player.dodgeDirZ = dz;
    player.dodgeTimer = PLAYER.DODGE_DURATION_SEC;
    player.dodgeCooldown = PLAYER.DODGE_COOLDOWN_SEC;
    player.invulnTimer = Math.max(player.invulnTimer ?? 0, PLAYER.DODGE_DURATION_SEC + 0.12);
    player.squash = 0.28;
    this.physics.setVelocity(player, dx * PLAYER.DODGE_SPEED, PLAYER.DODGE_HOP, dz * PLAYER.DODGE_SPEED);
    this.view.effects.burst(player.x, player.y, player.z, 0x18e6ff, 9, 5, 'glow', 0.8);
    this.deps.audio.playDodge();
    this.gamepad.rumble(65, 0.28, 0.12);
  }

  public setTouchMove(nx: number, ny: number): void {
    this.touchMoveX = Math.max(-1, Math.min(1, nx));
    this.touchMoveY = Math.max(-1, Math.min(1, ny));
  }

  public spawnSandboxObject(kind: ObjectKind): void {
    if (this.phase !== 'playing' || this.mode !== 'sandbox') return;
    if (this.entities.getAll().length >= 60) {
      this.showToast('ARENA FULL · CLEAR FIRST');
      return;
    }
    const pos = this.findSpawnSpot(4.5);
    this.entities.createObject(kind, pos.x, pos.z, this.simTime, { dropHeight: 9 });
    this.view.effects.shockwave(pos.x, 0, pos.z, 2.2, 0x18e6ff, 0.26, 0.4);
    this.deps.audio.playSelect();
  }

  public spawnSandboxEnemy(kind: EnemyKind): void {
    if (this.phase !== 'playing' || this.mode !== 'sandbox') return;
    if (this.entities.getEnemyCount() >= 18) {
      this.showToast('MAX ENEMIES REACHED');
      return;
    }
    const pos = this.findSpawnSpot(7.5);
    this.entities.createEnemy(kind, pos.x, pos.z, this.simTime, 8);
    this.view.effects.shockwave(pos.x, 0, pos.z, 2.3, 0xff4d6d, 0.28, 0.4);
    this.deps.audio.playSelect();
  }

  public detonateAllSandbox(): void {
    if (this.phase !== 'playing' || this.mode !== 'sandbox') return;
    let count = 0;
    this.entities.forEach((e) => {
      if (e.objectKind === 'barrel' || e.objectKind === 'tnt') {
        e.fuseTimer = 0.08 + count * 0.12;
        count++;
      } else if (e.objectKind === 'rocket' && !e.rocketActive) {
        e.rocketActive = true;
        e.rocketTimer = 2.4;
        count++;
      }
    });
    if (count === 0) {
      this.showToast('SPAWN BARRELS OR TNT FIRST');
    } else {
      this.showToast('IGNITION!');
    }
  }

  public toggleSandboxInvincible(): void {
    this.sandboxInvincible = !this.sandboxInvincible;
    this.showToast(this.sandboxInvincible ? 'GOD MODE ON' : 'DAMAGE ENABLED');
    this.emitHud();
  }

  public async revivePlayer(): Promise<void> {
    if (this.phase !== 'results' || this.reviveUsed || this.mode !== 'survival') return;
    const ok = await this.deps.sdk.requestRewardedAd((m) => this.deps.audio.setAdMuted(m));
    if (!ok) return;

    this.reviveUsed = true;
    this.phase = 'playing';
    this.lastResult = null;
    this.deps.bus.emit('results', null);

    let player = this.entities.player;
    if (!player || player.destroyed) {
      player = this.entities.createPlayer(0, 9.5, this.simTime);
    }
    player.hp = Math.round(player.maxHp * 0.65);
    player.invulnTimer = 2.4;

    this.entities.forEach((e) => {
      if (e.category === 'enemy') {
        const dx = e.x - player!.x;
        const dz = e.z - player!.z;
        const d = Math.sqrt(dx * dx + dz * dz) || 1;
        if (d < 13) {
          this.physics.addVelocity(e, (dx / d) * 14, 7, (dz / d) * 14);
          triggerEnemyStagger(e, 1.1);
        }
      }
    });

    this.view.effects.shockwave(player.x, 0, player.z, 12, 0x18e6ff, 0.45, 0.7);
    this.deps.audio.playWaveClear();
    this.deps.audio.startMusic();
    this.deps.sdk.gameplayStart();
    this.showWaveBanner('SECOND CHANCE!', 1.5);
    this.emitHud();
  }

  public async claimDoubleXp(): Promise<void> {
    if (!this.lastResult || this.lastResult.doubleXpClaimed || this.lastResult.xpEarned <= 0) return;
    const ok = await this.deps.sdk.requestRewardedAd((m) => this.deps.audio.setAdMuted(m));
    if (!ok) return;

    const bonus = this.lastResult.xpEarned;
    const res = this.deps.save.addBonusXp(bonus);
    const info = this.deps.save.getRankInfo();
    this.lastResult = {
      ...this.lastResult,
      xpEarned: this.lastResult.xpEarned * 2,
      totalXp: this.deps.save.getData().xp,
      rankAfter: res.rankAfter,
      rankTitle: info.title,
      prevRankXp: info.prevXp,
      nextRankXp: info.nextXp,
      newlyUnlocked: [...this.lastResult.newlyUnlocked, ...res.newlyUnlocked],
      doubleXpClaimed: true,
    };
    this.deps.audio.playWaveClear();
    this.deps.bus.emit('results', this.lastResult);
    this.deps.bus.emit('save', this.deps.save.getData());
  }

  // ------------------------------------------------------------------
  // Helpers
  // ------------------------------------------------------------------

  private getAvailableTethers(): TetherTypeId[] {
    if (this.mode === 'sandbox') return [...TETHER_ORDER];
    if (this.mode === 'puzzle' && this.activePuzzle) return [...this.activePuzzle.allowedTethers];
    return this.deps.save.getUnlockedTethers(false);
  }

  private showWaveBanner(text: string, duration = 2.1): void {
    this.waveBanner = text;
    this.waveBannerTimer = duration;
  }

  private showToast(text: string, duration = 1.35): void {
    this.toastText = text;
    this.toastTimer = duration;
  }

  private spawnNextWave(): void {
    const plan = this.waves.nextWave(this.arenaConfig.dropPool);
    this.deps.audio.setMusicIntensity(plan.wave - 1);
    this.showWaveBanner(plan.banner, 2.2);

    if (plan.activateExtraHazards && !this.extraHazardsActive) {
      this.extraHazardsActive = true;
      if (!this.devices.some((d) => d.id === 'wave4-shock')) {
        this.devices.push({
          id: 'wave4-shock',
          kind: 'shock_pad',
          x: 0,
          z: -7.75,
          radius: 2.6,
          strength: 24,
          phase: 0,
          cooldown: 0,
          active: true,
        });
        this.view.setDevices(this.devices);
      }
    }

    if (plan.wave === 1) {
      // Wave 1 puts 3 Grunts in clear tactical sightlines near barrels
      const spots = [
        { x: -10.5, z: -11.5 },
        { x: 15, z: -5.5 },
        { x: -9, z: -16.5 },
      ];
      plan.enemies.forEach((kind, i) => {
        const s = spots[i] ?? this.findSpawnSpot(11);
        this.entities.createEnemy(kind, s.x, s.z, this.simTime, 5 + i * 1.3);
      });
    } else {
      plan.enemies.forEach((kind, i) => {
        const s = this.findSpawnSpot(11);
        this.entities.createEnemy(kind, s.x, s.z, this.simTime, 6 + i * 1.1);
      });
    }

    // Replenish dynamic objects cleanly without exceeding smooth performance cap
    const currentObjs = this.entities.getDynamicObjectCount();
    const maxObjs = 22;
    let added = 0;
    for (const kind of plan.bonusObjects) {
      if (currentObjs + added >= maxObjs) break;
      const s = this.findSpawnSpot(5.5);
      this.entities.createObject(kind, s.x, s.z, this.simTime, { dropHeight: 8 + added * 1.5 });
      added++;
    }
    let explosives = 0;
    this.entities.forEach((e) => {
      if (e.objectKind === 'barrel' || e.objectKind === 'tnt') explosives++;
    });
    if (explosives < 2 && currentObjs + added < maxObjs + 2) {
      const s = this.findSpawnSpot(6);
      this.entities.createObject('barrel', s.x, s.z, this.simTime, { dropHeight: 9 });
    }
  }

  private findSpawnSpot(minDistFromPlayer: number): { x: number; z: number } {
    const bound = PHYSICS.ARENA_HALF_SIZE - 4;
    const player = this.entities.player;
    for (let attempt = 0; attempt < 18; attempt++) {
      const x = (Math.random() * 2 - 1) * bound;
      const z = (Math.random() * 2 - 1) * bound;
      if (player && !player.destroyed) {
        const dx = x - player.x;
        const dz = z - player.z;
        if (dx * dx + dz * dz < minDistFromPlayer * minDistFromPlayer) continue;
      }
      let blocked = false;
      this.entities.forEach((e) => {
        const dx = x - e.x;
        const dz = z - e.z;
        if (dx * dx + dz * dz < 9) blocked = true;
      });
      if (!blocked) return { x, z };
    }
    return {
      x: (Math.random() - 0.5) * bound * 1.4,
      y: 0,
      z: -bound * 0.65 + (Math.random() - 0.5) * 7,
    } as { x: number; z: number };
  }

  private tryPlayerConnect(a: Entity | undefined, b: Entity | undefined): void {
    const check = this.tethers.validateConnection(a, b, this.selectedTetherType, false);
    if (!check.valid || !a || !b) {
      if (check.message) this.showToast(check.message);
      this.deps.audio.playReject();
      return;
    }

    const created = this.tethers.createTether(a, b, this.selectedTetherType, this.simTime);
    if (!created) return;
    if (this.mpClient && a.netKey && b.netKey) {
      this.mpClient.requestTether(a.netKey, b.netKey, this.selectedTetherType, created.restLength);
    }

    this.score.tethersCreated += 1;
    if (a.category === 'object') this.score.markObjectUsed(a.id);
    if (b.category === 'object') this.score.markObjectUsed(b.id);

    if (!this.hasMadeFirstTetherThisRun) {
      this.hasMadeFirstTetherThisRun = true;
      this.tutorialHintA = null;
      this.tutorialHintB = null;
      this.deps.save.markTutorialDone();
    }

    const cfg = TETHER_TYPES[this.selectedTetherType];
    const player = this.entities.player;
    if (player && !player.destroyed) {
      player.spoolAngle = (player.spoolAngle ?? 0) + 2.4;
      this.view.effects.burst(player.x, player.y, player.z, cfg.colorHex, 5, 4, 'glow', 0.6);
    }

    this.view.effects.burst(a.x, a.y, a.z, cfg.colorHex, 6, 4, 'glow', 0.7);
    this.view.effects.burst(b.x, b.y, b.z, cfg.colorHex, 6, 4, 'glow', 0.7);
    this.deps.audio.playTetherConnect();
    this.gamepad.rumble(75, 0.38, 0.22);

    if (a.objectKind === 'rocket' || b.objectKind === 'rocket') {
      this.deps.audio.playRocket();
      this.view.effects.callout((a.x + b.x) * 0.5, (a.y + b.y) * 0.5 + 2, (a.z + b.z) * 0.5, 'IGNITION!', '#FFB020', 0.95);
    }

    this.replay.recordEvent(this.simTime, (a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5, 'connect', cfg.color, 0.6);
  }

  private pickEntityAtRay(ray: PickRay, isTouch: boolean): Entity | null {
    const bonus = isTouch ? 0.9 : 0.45;
    let best: Entity | null = null;
    let bestT = Infinity;

    this.entities.forEach((e) => {
      if (!e.tetherable) return;
      const lx = e.x - ray.ox;
      const ly = e.y - ray.oy;
      const lz = e.z - ray.oz;
      const t = lx * ray.dx + ly * ray.dy + lz * ray.dz;
      if (t < 0) return;
      const d2 = lx * lx + ly * ly + lz * lz - t * t;
      const r = Math.max(e.radius, e.height * 0.5) * 1.12 + bonus;
      if (d2 <= r * r && t < bestT) {
        bestT = t + (e.category === 'player' ? 1.5 : 0);
        best = e;
      }
    });

    return best;
  }

  private pickTetherAtRay(ray: PickRay, maxDist: number): number | null {
    const all = this.tethers.getAll();
    let bestId: number | null = null;
    let bestDist = maxDist;

    for (let i = 0; i < all.length; i++) {
      const t = all[i];
      if (t.permanent) continue;
      const a = this.entities.getById(t.entityAId);
      const b = this.entities.getById(t.entityBId);
      if (!a || !b) continue;
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const vz = b.z - a.z;
      const wx = ray.ox - a.x;
      const wy = ray.oy - a.y;
      const wz = ray.oz - a.z;
      const B = ray.dx * vx + ray.dy * vy + ray.dz * vz;
      const C = vx * vx + vy * vy + vz * vz;
      const D = ray.dx * wx + ray.dy * wy + ray.dz * wz;
      const E = vx * wx + vy * wy + vz * wz;
      const denom = C - B * B;
      let s = denom > 1e-6 ? (E - B * D) / denom : 0.5;
      s = Math.max(0.12, Math.min(0.88, s));
      let tt = s * B - D;
      if (tt < 0) tt = 0;
      const px = wx + ray.dx * tt - vx * s;
      const py = wy + ray.dy * tt - vy * s;
      const pz = wz + ray.dz * tt - vz * s;
      const d = Math.sqrt(px * px + py * py + pz * pz);
      if (d < bestDist) {
        bestDist = d;
        bestId = t.id;
      }
    }
    return bestId;
  }

  /** Camera-relative WASD / touch / gamepad left-stick input mapped onto the world X/Z plane. */
  private getMoveWorldVector(): { x: number; z: number } {
    if (this.isSpectating || this.mpMatchEnded) return { x: 0, z: 0 };
    let sx = this.touchMoveX;
    let sy = this.touchMoveY;
    if (this.gamepad.connected && !this.sandboxPadFocus) {
      sx += this.gamepad.leftX;
      sy += this.gamepad.leftY;
    }
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) sx -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) sx += 1;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) sy -= 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) sy += 1;

    const az = this.cam.azimuth;
    const cos = Math.cos(az);
    const sin = Math.sin(az);
    let wx = sx * cos + sy * sin;
    let wz = -sx * sin + sy * cos;
    const len = Math.sqrt(wx * wx + wz * wz);
    if (len > 1) {
      wx /= len;
      wz /= len;
    }
    return { x: wx, z: wz };
  }

  /** Moves the 3D gamepad reticle onto the nearest valid tetherable prop/enemy near the player. */
  private snapReticleToNearest(): void {
    const player = this.entities.player;
    const ox = player && !player.destroyed ? player.x : 0;
    const oz = player && !player.destroyed ? player.z : 0;
    let best: Entity | null = null;
    let bestScore = Infinity;

    this.entities.forEach((e) => {
      if (!e.tetherable || e.tetherLocked || e.category === 'player') return;
      if (this.selectedSourceId !== null && e.id === this.selectedSourceId) return;
      const d = Math.hypot(e.x - ox, e.z - oz);
      if (d < bestScore) {
        bestScore = d;
        best = e;
      }
    });

    if (best) {
      const b = best as Entity;
      this.padReticleX = b.x;
      this.padReticleZ = b.z;
    } else {
      this.padReticleX = 0;
      this.padReticleZ = 0;
    }
  }

  /** D-pad instant target-hop: jumps the 3D reticle to the best candidate in the pressed direction. */
  private hopReticleDirection(screenDx: number, screenDy: number): void {
    const az = this.cam.azimuth;
    const cos = Math.cos(az);
    const sin = Math.sin(az);
    const dirX = screenDx * cos + screenDy * sin;
    const dirZ = -screenDx * sin + screenDy * cos;

    const cur = this.hoveredEntityId !== null ? this.entities.getById(this.hoveredEntityId) : undefined;
    const ox = cur ? cur.x : this.padReticleX;
    const oz = cur ? cur.z : this.padReticleZ;

    let best: Entity | null = null;
    let bestScore = Infinity;

    this.entities.forEach((e) => {
      if (!e.tetherable || e.tetherLocked) return;
      if (cur && e.id === cur.id) return;
      if (this.selectedSourceId !== null && e.id === this.selectedSourceId) return;
      const vx = e.x - ox;
      const vz = e.z - oz;
      const along = vx * dirX + vz * dirZ;
      if (along <= 0.8) return;
      const perp = Math.abs(-vx * dirZ + vz * dirX);
      // Prefer targets closely aligned with the pressed direction, with a slight penalty for the player
      const score = along + perp * 1.95 + (e.category === 'player' ? 8 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    });

    if (best) {
      const b = best as Entity;
      this.padReticleX = b.x;
      this.padReticleZ = b.z;
      this.hoveredEntityId = b.id;
      this.deps.audio.playTick();
      this.gamepad.rumble(24, 0.12, 0);
    }
  }

  /** Processes controller input every frame for both menus and active gameplay. */
  private processGamepad(realDt: number): void {
    this.gamepad.poll();
    if (!this.gamepad.connected) return;

    if (this.gamepad.hadInputThisFrame) {
      this.deps.audio.unlock();
      this.setInputDevice('gamepad');
    }

    // Non-playing screens (Menu, Pause, Results) route discrete nav actions to the React UI
    if (this.phase !== 'playing') {
      const actions = this.gamepad.consumeMenuNav(realDt);
      for (let i = 0; i < actions.length; i++) {
        const a = actions[i];
        if (a === 'up' || a === 'down' || a === 'left' || a === 'right') {
          this.deps.audio.playTick();
        }
        this.deps.bus.emit('padNav', a);
      }
      return;
    }

    // Active gameplay controls
    if (this.gamepad.justPressed(PAD_BTN.START)) {
      this.togglePause();
      return;
    }
    if (this.gamepad.justPressed(PAD_BTN.SELECT)) {
      this.restartGame();
      return;
    }

    // Sandbox parts-rack toggle on L3
    if (this.mode === 'sandbox' && this.gamepad.justPressed(PAD_BTN.L3)) {
      this.sandboxPadFocus = !this.sandboxPadFocus;
      this.deps.audio.playSelect();
      this.emitHud();
      return;
    }

    if (this.sandboxPadFocus && this.mode === 'sandbox') {
      const actions = this.gamepad.consumeMenuNav(realDt);
      for (let i = 0; i < actions.length; i++) {
        const a = actions[i];
        if (a === 'cancel') {
          this.sandboxPadFocus = false;
          this.deps.audio.playTick();
          this.emitHud();
          return;
        }
        if (a === 'up' || a === 'down' || a === 'left' || a === 'right') {
          this.deps.audio.playTick();
        }
        this.deps.bus.emit('padNav', a);
      }
      return;
    }

    // Cycle rope type with LB / RB
    if (this.gamepad.justPressed(PAD_BTN.LB)) this.cycleTetherType(-1);
    if (this.gamepad.justPressed(PAD_BTN.RB)) this.cycleTetherType(1);

    // Dodge dash with LT or X (Square)
    if (this.gamepad.justPressed(PAD_BTN.LT) || this.gamepad.justPressed(PAD_BTN.X)) {
      this.triggerDodge();
    }

    // Snap ALL tethers with Y (Triangle)
    if (this.gamepad.justPressed(PAD_BTN.Y)) {
      this.selectedSourceId = null;
      this.padHoldSourceId = null;
      this.triggerSnapTether(true);
    }

    // Right-stick 3D reticle sweep (camera-relative, with subtle aim-friction when locked)
    if (this.gamepad.rightMag > 0.01) {
      const az = this.cam.azimuth;
      const cos = Math.cos(az);
      const sin = Math.sin(az);
      const rx = this.gamepad.rightX;
      const ry = this.gamepad.rightY;
      const wx = rx * cos + ry * sin;
      const wz = -rx * sin + ry * cos;
      const friction = this.hoveredEntityId !== null && this.gamepad.rightMag < 0.72 ? 0.62 : 1.0;
      const speed = 34 * friction;
      const bound = PHYSICS.ARENA_HALF_SIZE - 1.2;
      this.padReticleX = Math.max(-bound, Math.min(bound, this.padReticleX + wx * speed * realDt));
      this.padReticleZ = Math.max(-bound, Math.min(bound, this.padReticleZ + wz * speed * realDt));
    }

    // D-pad directional target hop
    if (this.gamepad.justPressed(PAD_BTN.UP)) this.hopReticleDirection(0, -1);
    if (this.gamepad.justPressed(PAD_BTN.DOWN)) this.hopReticleDirection(0, 1);
    if (this.gamepad.justPressed(PAD_BTN.LEFT)) this.hopReticleDirection(-1, 0);
    if (this.gamepad.justPressed(PAD_BTN.RIGHT)) this.hopReticleDirection(1, 0);

    // R3 snaps reticle to nearest prop around the player
    if (this.gamepad.justPressed(PAD_BTN.R3)) {
      this.snapReticleToNearest();
      this.deps.audio.playTick();
    }

    // Update magnetic lock-on before reading RT / A / B button presses so a same-frame press hits accurately
    if (this.inputDevice === 'gamepad') {
      this.updateGamepadTargeting();
    }

    // B (Circle): cancel pending source pick or snap hovered/newest tether
    if (this.gamepad.justPressed(PAD_BTN.B)) {
      if (this.selectedSourceId !== null) {
        this.selectedSourceId = null;
        this.padHoldSourceId = null;
        this.deps.audio.playTick();
        this.emitHud();
      } else {
        this.triggerSnapTether(false);
      }
    }

    // RT or A (Cross): select/connect (RT also supports fluid hold-sweep-release!)
    const rtPressed = this.gamepad.justPressed(PAD_BTN.RT);
    const aPressed = this.gamepad.justPressed(PAD_BTN.A);
    if (rtPressed || aPressed) {
      const hit = this.hoveredEntityId !== null ? this.entities.getById(this.hoveredEntityId) : undefined;
      if (!hit) {
        if (this.selectedSourceId !== null) {
          this.selectedSourceId = null;
          this.padHoldSourceId = null;
          this.emitHud();
        }
      } else if (hit.tetherLocked) {
        this.showToast('LOCKED TARGET');
        this.deps.audio.playReject();
        this.gamepad.rumble(80, 0.25, 0);
      } else if (this.selectedSourceId === null) {
        this.selectedSourceId = hit.id;
        this.padHoldSourceId = rtPressed ? hit.id : null;
        this.deps.audio.playSelect();
        this.gamepad.rumble(40, 0.2, 0.08);
        this.view.effects.shockwave(hit.x, 0, hit.z, hit.radius * 2, TETHER_TYPES[this.selectedTetherType].colorHex, 0.22, 0.4);
        this.emitHud();
      } else if (this.selectedSourceId === hit.id) {
        this.selectedSourceId = null;
        this.padHoldSourceId = null;
        this.emitHud();
      } else {
        const source = this.entities.getById(this.selectedSourceId);
        this.tryPlayerConnect(source, hit);
        this.selectedSourceId = null;
        this.padHoldSourceId = null;
        this.emitHud();
      }
    }

    // RT release completes a fluid hold-sweep-release connection
    if (this.gamepad.justReleased(PAD_BTN.RT) && this.padHoldSourceId !== null) {
      const source = this.entities.getById(this.padHoldSourceId);
      const hit = this.hoveredEntityId !== null ? this.entities.getById(this.hoveredEntityId) : undefined;
      if (source && hit && hit.id !== source.id && this.selectedSourceId === source.id) {
        if (hit.tetherLocked) {
          this.showToast('LOCKED TARGET');
          this.deps.audio.playReject();
        } else {
          this.tryPlayerConnect(source, hit);
          this.selectedSourceId = null;
          this.emitHud();
        }
      }
      this.padHoldSourceId = null;
    }
  }

  private updateGamepadTargeting(): void {
    const allTethers = this.tethers.getAll();
    for (let i = 0; i < allTethers.length; i++) allTethers[i].isHovered = false;

    const prevHover = this.hoveredEntityId;
    let best: Entity | null = null;
    let bestScore = Infinity;

    this.entities.forEach((e) => {
      if (!e.tetherable) return;
      if (this.selectedSourceId !== null && e.id === this.selectedSourceId) return;
      const d = Math.hypot(e.x - this.padReticleX, e.z - this.padReticleZ);
      const magnetRadius = 3.6 + e.radius * 0.65;
      if (d > magnetRadius) return;
      const penalty = (e.category === 'player' ? 2.2 : 0) + (e.tetherLocked ? 3.2 : 0);
      const score = d + penalty;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    });

    this.hoveredEntityId = best ? (best as Entity).id : null;
    if (this.hoveredEntityId !== null && this.hoveredEntityId !== prevHover && this.gamepad.rightMag > 0.05) {
      this.deps.audio.playTick();
      this.gamepad.rumble(22, 0.1, 0);
    }

    // When idle in open space, allow highlighting the nearest tether segment for B-button cutting
    if (this.selectedSourceId === null && !best) {
      let bestId: number | null = null;
      let bestDist = 2.4;
      for (let i = 0; i < allTethers.length; i++) {
        const t = allTethers[i];
        if (t.permanent) continue;
        const a = this.entities.getById(t.entityAId);
        const b = this.entities.getById(t.entityBId);
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const lenSq = dx * dx + dz * dz;
        if (lenSq < 1e-4) continue;
        const u = Math.max(0.1, Math.min(0.9, ((this.padReticleX - a.x) * dx + (this.padReticleZ - a.z) * dz) / lenSq));
        const px = a.x + dx * u;
        const pz = a.z + dz * u;
        const d = Math.hypot(this.padReticleX - px, this.padReticleZ - pz);
        if (d < bestDist) {
          bestDist = d;
          bestId = t.id;
        }
      }
      this.hoveredTetherId = bestId;
      if (bestId !== null) {
        const found = allTethers.find((t) => t.id === bestId);
        if (found) found.isHovered = true;
      }
    } else {
      this.hoveredTetherId = null;
    }
  }

  // ------------------------------------------------------------------
  // Simulation
  // ------------------------------------------------------------------

  public update(realDt: number): void {
    realDt = Math.min(0.05, Math.max(0.001, realDt));
    this.fps += (1 / realDt - this.fps) * 0.08;

    this.processGamepad(realDt);

    if (this.waveBannerTimer > 0) {
      this.waveBannerTimer -= realDt;
      if (this.waveBannerTimer <= 0) this.waveBanner = null;
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= realDt;
      if (this.toastTimer <= 0) this.toastText = null;
    }

    let scaledDt = 0;
    if (this.phase !== 'paused') {
      const timeScale = this.phase === 'results' ? 0.3 : this.cam.consumeTimeScale(realDt);
      scaledDt = realDt * timeScale;
      if (scaledDt > 0) {
        this.physics.step(scaledDt, (dt) => this.fixedStep(dt));
        this.flushDeferred();
        this.entities.updateDynamics(scaledDt);
      }

      if (this.phase === 'playing') {
        this.runDuration += realDt;
        this.score.update(scaledDt);
        this.updateHoverTargeting();
        this.deps.audio.updateTensionHum(this.tethers.peakTensionRatio);
        this.replay.update(realDt, this.simTime, this.entities, this.tethers.getAll(), this.score.comboCount);
        this.updateMultiplayerSync(realDt);
        this.updateModeProgression(realDt);
      } else if (this.phase === 'menu') {
        this.updateAttractMode(realDt);
      } else {
        this.deps.audio.updateTensionHum(0);
      }
    }

    // Camera target (gentle look-ahead toward gamepad reticle when aiming across the arena)
    const player = this.entities.player;
    let tx = 0;
    let ty = 0;
    let tz = 0;
    if (this.mpVictoryWinnerId) {
      const winnerEnt =
        this.mpVictoryWinnerId === this.mpSessionId
          ? player
          : this.remotePlayers.get(this.mpVictoryWinnerId);
      if (winnerEnt && !winnerEnt.destroyed) {
        this.mpVictoryTimer += realDt;
        this.mpVictoryFxAccum += realDt;
        // Victory dance animation on winner's 3D avatar
        const hop = Math.abs(Math.sin(this.mpVictoryTimer * 6.5));
        winnerEnt.y = winnerEnt.restY + hop * 1.15;
        winnerEnt.facingAngle = (winnerEnt.facingAngle ?? 0) + realDt * 4.2;
        winnerEnt.squash = Math.sin(this.mpVictoryTimer * 13) * 0.16;
        if (this.mpVictoryFxAccum >= 0.35) {
          this.mpVictoryFxAccum = 0;
          this.view.effects.burst(
            winnerEnt.x,
            winnerEnt.y + 1.4,
            winnerEnt.z,
            Math.random() > 0.5 ? 0xffb020 : 0x18e6ff,
            10,
            6.5,
            'glow',
            0.9
          );
        }
        tx = winnerEnt.x;
        ty = winnerEnt.y + 0.6;
        tz = winnerEnt.z;
      }
    } else if (this.isSpectating && this.spectateTargetId) {
      const target = this.remotePlayers.get(this.spectateTargetId);
      if (target && !target.destroyed) {
        tx = target.x;
        ty = target.y;
        tz = target.z;
      }
    } else if (player && !player.destroyed && this.phase !== 'menu') {
      tx = player.x;
      ty = player.y;
      tz = player.z;
      if (this.inputDevice === 'gamepad' && this.phase === 'playing') {
        tx = tx * 0.78 + this.padReticleX * 0.22;
        tz = tz * 0.78 + this.padReticleZ * 0.22;
      }
    }
    this.cam.update(
      realDt,
      tx,
      ty,
      tz,
      this.entities.getEnemyCount(),
      this.phase === 'menu',
      this.view.getAspect()
    );

    const activeTetherColorHex = TETHER_TYPES[this.selectedTetherType].colorHex;

    // Preview / tutorial info for the renderer
    let preview: ViewFrame['preview'] = null;
    if (this.phase === 'playing' && this.selectedSourceId !== null) {
      const source = this.entities.getById(this.selectedSourceId);
      if (source) {
        const target =
          this.hoveredEntityId !== null && this.hoveredEntityId !== source.id
            ? (this.entities.getById(this.hoveredEntityId) ?? null)
            : null;
        const valid = target
          ? this.tethers.validateConnection(source, target, this.selectedTetherType).valid
          : true;
        if (this.inputDevice === 'gamepad') {
          preview = {
            source,
            target,
            gx: this.padReticleX,
            gy: 0,
            gz: this.padReticleZ,
            typeId: this.selectedTetherType,
            valid,
          };
        } else {
          const gp = this.view.groundPoint(this.pointerNdcX, this.pointerNdcY);
          preview = {
            source,
            target,
            gx: gp ? gp.x : source.x,
            gy: 0,
            gz: gp ? gp.z : source.z,
            typeId: this.selectedTetherType,
            valid,
          };
        }
      }
    }

    let padReticle: ViewFrame['padReticle'] = null;
    if (this.phase === 'playing' && this.inputDevice === 'gamepad' && !this.sandboxPadFocus) {
      const locked = this.hoveredEntityId !== null ? (this.entities.getById(this.hoveredEntityId) ?? null) : null;
      const source = this.selectedSourceId !== null ? this.entities.getById(this.selectedSourceId) : undefined;
      let valid = true;
      if (locked) {
        if (locked.tetherLocked) valid = false;
        else if (source && source.id !== locked.id) {
          valid = this.tethers.validateConnection(source, locked, this.selectedTetherType).valid;
        }
      }
      padReticle = {
        x: this.padReticleX,
        z: this.padReticleZ,
        lockedEntity: locked,
        colorHex: activeTetherColorHex,
        valid,
      };
    }

    let tutorial: ViewFrame["tutorial"] = null;
    if (
      this.phase === "playing" &&
      this.mode === "survival" &&
      !this.hasMadeFirstTetherThisRun &&
      !this.deps.save.isTutorialDone() &&
      this.selectedSourceId === null &&
      this.tutorialHintA !== null &&
      this.tutorialHintB !== null
    ) {
      const ha = this.entities.getById(this.tutorialHintA);
      const hb = this.entities.getById(this.tutorialHintB);
      if (ha && hb) tutorial = { a: ha, b: hb };
    }

    const frame: ViewFrame = {
      dt: scaledDt,
      simTime: this.simTime,
      entities: this.entities.getAll(),
      tethers: this.tethers.getAll(),
      devices: this.devices,
      hoveredId: this.phase === 'playing' ? this.hoveredEntityId : null,
      selectedId: this.phase === 'playing' ? this.selectedSourceId : null,
      preview,
      padReticle,
      activeTetherColorHex,
      camera: this.cam,
      skinId: this.deps.save.getSelectedSkin(),
      tutorial,
    };
    this.view.frame(frame);

    // Throttled HUD emission to the thin React layer (~15 Hz)
    this.hudEmitAccum += realDt;
    if (this.hudEmitAccum >= 0.065) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }
  }

  private fixedStep(dt: number): void {
    this.simTime += dt;

    // 1. Player controls & dodge dash
    const player = this.entities.player;
    if (player && !player.destroyed && this.phase === 'playing') {
      player.dodgeCooldown = Math.max(0, (player.dodgeCooldown ?? 0) - dt);
      player.invulnTimer = Math.max(0, (player.invulnTimer ?? 0) - dt);
      player.spoolAngle = (player.spoolAngle ?? 0) + dt * (1.2 + this.tethers.peakTensionRatio * 14);
      const grounded = player.y <= player.restY + 0.2 && Math.abs(player.vy) < 2.5;

      if ((player.dodgeTimer ?? 0) > 0) {
        player.dodgeTimer = Math.max(0, (player.dodgeTimer ?? 0) - dt);
        this.physics.moveTowardXZ(
          player,
          (player.dodgeDirX ?? 0) * PLAYER.DODGE_SPEED,
          (player.dodgeDirZ ?? 0) * PLAYER.DODGE_SPEED,
          220 * dt
        );
        this.afterimageAccum += dt;
        if (this.afterimageAccum >= 0.04) {
          this.afterimageAccum = 0;
          this.view.effects.afterimage(player.x, player.y, player.z, player.radius, 0x18e6ff);
        }
      } else {
        const mv = this.getMoveWorldVector();
        const moving = Math.abs(mv.x) > 0.01 || Math.abs(mv.z) > 0.01;
        if (moving) {
          const control = grounded ? 1 : PLAYER.AIR_CONTROL;
          this.physics.moveTowardXZ(
            player,
            mv.x * PLAYER.MAX_SPEED,
            mv.z * PLAYER.MAX_SPEED,
            PLAYER.ACCEL * control * dt
          );
          player.facingAngle = Math.atan2(mv.x, mv.z);
          player.walkPhase = (player.walkPhase ?? 0) + dt * 13;
        } else if (grounded) {
          this.physics.moveTowardXZ(player, 0, 0, PLAYER.ACCEL * 0.8 * dt);
        }
      }
    }

    // 2. Active elastic tethers (3D spring-damper solver)
    this.tethers.step(dt, this.simTime);

    // Warning sparks on high-tension tethers
    const allTethers = this.tethers.getAll();
    for (let i = 0; i < allTethers.length; i++) {
      const t = allTethers[i];
      if (!t.permanent && t.tensionRatio > 0.85 && Math.random() < 0.25) {
        const a = this.entities.getById(t.entityAId);
        const b = this.entities.getById(t.entityBId);
        if (a && b) {
          const u = 0.25 + Math.random() * 0.5;
          this.view.effects.burst(
            a.x + (b.x - a.x) * u,
            a.y + (b.y - a.y) * u,
            a.z + (b.z - a.z) * u,
            0xffd166,
            1,
            4,
            'spark',
            0.3
          );
        }
      }
    }

    // 3. Arena interactive devices
    this.stepDevices(dt);

    // 4. Object timers (TNT fuses, primed barrels, rockets, balloon buoyancy) & Enemy FSM
    const passiveLevel = this.phase === 'menu' ? 1 : this.mode === 'puzzle' ? 2 : 0;
    this.entities.forEach((e) => {
      if (e.category === 'object') {
        if ((e.fuseTimer ?? 0) > 0) {
          e.fuseTimer = (e.fuseTimer ?? 0) - dt;
          if (Math.random() < 0.35) {
            this.view.effects.burst(e.x, e.y + e.height * 0.5, e.z, 0xffd166, 1, 3, 'spark', 0.3);
          }
          if ((e.fuseTimer ?? 0) <= 0) this.queueObjectExplosion(e);
        }
        if (e.objectKind === 'rocket' && e.rocketActive) {
          e.rocketTimer = (e.rocketTimer ?? 0) - dt;
          this.physics.accelerate(e, (e.dirX ?? 1) * 30, (e.dirY ?? 0) * 30, (e.dirZ ?? 0) * 30, dt);
          if (Math.random() < 0.6) {
            this.view.effects.burst(
              e.x - (e.dirX ?? 1) * 0.9,
              e.y - (e.dirY ?? 0) * 0.9,
              e.z - (e.dirZ ?? 0) * 0.9,
              0xffb020,
              1,
              3,
              'glow',
              0.9
            );
          }
          if ((e.rocketTimer ?? 0) <= 0) this.queueObjectExplosion(e);
        }
        if (e.objectKind === 'balloon') {
          // Buoyancy that fades toward a soft ceiling; strong enough to lift crates & bots
          const lift = 112 * Math.max(0, Math.min(1, (11 - e.y) / 3));
          this.physics.applyImpulse(e, 0, lift - e.mass * 1.6 * e.vy, 0, dt);
        }
      } else if (e.category === 'enemy') {
        updateEnemyAI(
          e,
          player,
          this.physics,
          this.tethers.isEntityTethered(e.id),
          this.tethers.getEntityPullX(e.id),
          this.tethers.getEntityPullZ(e.id),
          dt,
          this.simTime,
          passiveLevel
        );
      }
    });
  }

  private stepDevices(dt: number): void {
    const shockActive = (this.simTime * 0.45) % 1 > 0.68;

    for (let i = 0; i < this.devices.length; i++) {
      const d = this.devices[i];
      if (d.cooldown > 0) d.cooldown = Math.max(0, d.cooldown - dt);

      this.entities.forEach((e) => {
        if (e.isStatic || e.destroyed) return;
        const dx = e.x - d.x;
        const dz = e.z - d.z;

        if (d.kind === 'spring_pad') {
          const onGround = e.y <= e.restY + 0.6;
          if (d.cooldown <= 0 && onGround && dx * dx + dz * dz <= d.radius * d.radius) {
            d.cooldown = 0.38;
            // Launch strongly along existing velocity, or toward arena centre if stationary
            const spd = Math.sqrt(e.vx * e.vx + e.vz * e.vz);
            let lx = -d.x;
            let lz = -d.z;
            if (spd > 1.5) {
              lx = e.vx / spd;
              lz = e.vz / spd;
            } else {
              const cl = Math.sqrt(lx * lx + lz * lz) || 1;
              lx /= cl;
              lz /= cl;
            }
            const massScale = Math.max(0.55, Math.min(1.25, 3.2 / Math.max(1, e.mass)));
            this.physics.setVelocity(
              e,
              lx * d.strength * massScale,
              14 * Math.sqrt(massScale),
              lz * d.strength * massScale
            );
            e.squash = 0.34;
            if (e.category === 'enemy') {
              e.lastHitCause = 'hazard';
              e.aiState = 'LAUNCHED';
              e.aiTimer = 0.6;
            }
            this.view.effects.shockwave(d.x, 0, d.z, 3.9, 0xffb020, 0.3, 0.5);
            this.view.effects.burst(d.x, 0.5, d.z, 0xfff3c4, 8, 6, 'spark', 0.4);
            if (this.phase === 'playing') {
              this.deps.audio.playSpring();
              if (e.category === 'enemy') {
                this.view.effects.callout(d.x, 2.4, d.z, 'LAUNCHED!', '#FFB020', 0.92);
              }
            }
          }
        } else if (d.kind === 'fan') {
          const fx = d.dirX ?? 1;
          const fz = d.dirZ ?? 0;
          const along = dx * fx + dz * fz;
          const perp = Math.abs(-dx * fz + dz * fx);
          if (along > -0.75 && along < d.radius * 1.65 && perp < 3.4) {
            const falloff = 1 - Math.max(0, along) / (d.radius * 1.85);
            this.physics.accelerate(e, fx * d.strength * falloff, 0, fz * d.strength * falloff, dt);
          }
        } else if (d.kind === 'magnet') {
          if (!e.isMagnetic) return;
          const distSq = dx * dx + dz * dz;
          if (distSq < d.radius * d.radius && distSq > 1) {
            const dist = Math.sqrt(distSq);
            const falloff = 1 - dist / d.radius;
            const pull = d.strength * (0.45 + falloff * 0.9);
            this.physics.accelerate(e, -(dx / dist) * pull, 0, -(dz / dist) * pull, dt);
          }
        } else if (d.kind === 'conveyor') {
          const hw = (d.width ?? 4.4) * 0.5;
          const hd = (d.depth ?? 13) * 0.5;
          if (Math.abs(dx) <= hw && Math.abs(dz) <= hd && e.y <= e.restY + 0.6) {
            this.physics.accelerate(e, (d.dirX ?? 0) * d.strength, 0, (d.dirZ ?? -1) * d.strength, dt);
          }
        } else if (d.kind === 'shock_pad') {
          if (shockActive && d.cooldown <= 0 && dx * dx + dz * dz <= d.radius * d.radius && e.category === 'enemy') {
            d.cooldown = 0.42;
            this.damageEnemy(e, d.strength, 'hazard');
            triggerEnemyStagger(e, 0.75);
            this.view.effects.burst(e.x, e.y, e.z, 0x7af4ff, 8, 6, 'glow', 0.6);
            if (this.phase === 'playing') {
              this.view.effects.callout(e.x, e.y + 2, e.z, 'ZAP!', '#7AF4FF', 0.9);
            }
          }
        }
      });
    }
  }

  private handleCollision(a: Entity | undefined, b: Entity | undefined, staticKind: StaticKind | null): void {
    // Static impact (wall / floor)
    if ((a && !b) || (!a && b)) {
      const e = (a ?? b)!;
      // Sky-drop spawns must never hurt or detonate on landing
      if (this.simTime - e.spawnTime < 1.8) return;
      const impact =
        staticKind === 'floor'
          ? Math.abs(e.pvy)
          : Math.sqrt(e.pvx * e.pvx + e.pvz * e.pvz);
      if (impact < 8) return;

      e.squash = -Math.min(0.28, impact * 0.016);
      this.view.effects.burst(e.x, e.y, e.z, 0xe2e8f0, 4, impact * 0.35, 'spark', 0.32);
      if (this.phase === 'playing' && e.objectKind) {
        this.deps.audio.playCollision(OBJECT_SPECS[e.objectKind].soundMaterial, impact * 0.8);
      }
      if (e.objectKind === 'barrel' && impact > 13) {
        this.queueObjectExplosion(e);
      } else if (e.objectKind === 'tnt' && impact > 11 && (e.fuseTimer ?? 0) <= 0) {
        e.fuseTimer = e.fuseMax ?? 1.5;
      } else if (e.category === 'enemy' && this.phase === 'playing') {
        const dmg = Math.round((impact - 6) * 4);
        if (dmg > 0) {
          this.damageEnemy(e, dmg, 'hazard');
          triggerEnemyStagger(e, 0.65);
          this.cam.addShake(Math.min(7, impact * 0.4));
          this.view.effects.callout(
            e.x,
            e.y + 2.2,
            e.z,
            staticKind === 'floor' ? 'CRATER!' : 'WALL SLAM!',
            '#FFD166',
            0.85
          );
        }
      }
      return;
    }

    if (!a || !b) return;

    const rvx = b.pvx - a.pvx;
    const rvy = b.pvy - a.pvy;
    const rvz = b.pvz - a.pvz;
    const speed = Math.sqrt(rvx * rvx + rvy * rvy + rvz * rvz);

    // Always evaluate Enemy <-> Player contact even for slow heavy Tanks
    if (this.phase === 'playing') {
      if (a.category === 'player' && b.category === 'enemy') this.handleEnemyHitsPlayer(b, a);
      else if (b.category === 'player' && a.category === 'enemy') this.handleEnemyHitsPlayer(a, b);
    }

    if (speed < 2.6) return;

    // Per-pair cooldown prevents rapid-fire multi-contact spam
    const minId = a.id < b.id ? a.id : b.id;
    const maxId = a.id < b.id ? b.id : a.id;
    const key = `${minId}_${maxId}`;
    const lastMs = this.collisionCooldowns.get(key) ?? -9999;
    const nowMs = this.simTime * 1000;
    if (nowMs - lastMs < PHYSICS.COLLISION_COOLDOWN_MS) return;
    if (this.collisionCooldowns.size > 256) this.collisionCooldowns.clear();
    this.collisionCooldowns.set(key, nowMs);

    const sq = -Math.min(0.3, speed * 0.014);
    if (!a.isStatic) a.squash = sq;
    if (!b.isStatic) b.squash = sq;

    const cx = (a.x + b.x) * 0.5;
    const cy = (a.y + b.y) * 0.5;
    const cz = (a.z + b.z) * 0.5;

    if (speed > 4.5) {
      this.view.effects.burst(
        cx,
        cy,
        cz,
        speed > 11 ? 0xffd166 : 0xe2e8f0,
        Math.min(10, Math.floor(speed * 0.6)),
        speed * 0.55,
        'spark',
        speed > 11 ? 0.42 : 0.3
      );
    }

    if (this.phase === 'playing') {
      const mat = a.objectKind
        ? OBJECT_SPECS[a.objectKind].soundMaterial
        : b.objectKind
          ? OBJECT_SPECS[b.objectKind].soundMaterial
          : 'metal';
      this.deps.audio.playCollision(mat, speed);
    }

    // Shield block kinetic deflect boost
    if (a.objectKind === 'shield_block' && !b.isStatic && speed > 5) {
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.sqrt(dx * dx + dz * dz) || 1;
      this.physics.addVelocity(b, (dx / d) * 7, 3, (dz / d) * 7);
      this.view.effects.shockwave(cx, 0, cz, 2.8, 0x38bdf8, 0.22, 0.5);
    } else if (b.objectKind === 'shield_block' && !a.isStatic && speed > 5) {
      const dx = a.x - b.x;
      const dz = a.z - b.z;
      const d = Math.sqrt(dx * dx + dz * dz) || 1;
      this.physics.addVelocity(a, (dx / d) * 7, 3, (dz / d) * 7);
      this.view.effects.shockwave(cx, 0, cz, 2.8, 0x38bdf8, 0.22, 0.5);
    }

    this.handleObjectImpact(a, b, speed);
    this.handleObjectImpact(b, a, speed);

    if (a.category === 'object' && b.category === 'enemy') {
      this.handleObjectHitsEnemy(a, b, speed);
    } else if (b.category === 'object' && a.category === 'enemy') {
      this.handleObjectHitsEnemy(b, a, speed);
    }

    // Enemy <-> Enemy bowling collision
    if (a.category === 'enemy' && b.category === 'enemy' && speed > 6.5) {
      const dmg = Math.round((speed - 4) * 4);
      this.damageEnemy(a, dmg, 'enemy_slam');
      this.damageEnemy(b, dmg, 'enemy_slam');
      triggerEnemyStagger(a, 0.85);
      triggerEnemyStagger(b, 0.85);
      if (this.phase === 'playing') {
        this.cam.addShake(Math.min(8, speed * 0.45));
        this.score.addCollision(speed);
        this.view.effects.callout(cx, cy + 2, cz, 'STRIKE!', '#34D399', 0.95);
      }
    }

    // Heavy object-object collision score & shake
    if (a.category === 'object' && b.category === 'object' && speed > 7 && this.phase === 'playing') {
      this.score.addCollision(speed);
      if (speed > 12) {
        this.cam.addShake(Math.min(8, speed * 0.4));
        this.score.bumpCombo('CRUNCH!');
      }
    }
  }

  private handleObjectImpact(obj: Entity, other: Entity, speed: number): void {
    if (obj.category !== 'object' || !obj.objectKind || this.pendingRemovals.has(obj.id)) return;
    const kind = obj.objectKind;
    const otherMass = other.isStatic ? 4 : Math.min(8, other.mass);
    const momentum = speed * Math.sqrt(otherMass * 0.55);

    if (kind === 'barrel') {
      if (momentum > 7.5 || speed > 9.5) {
        this.queueObjectExplosion(obj);
      } else if (speed > 5 && (obj.fuseTimer ?? 0) <= 0) {
        obj.fuseTimer = obj.fuseMax ?? 0.45;
        obj.hitFlash = 1;
      }
    } else if (kind === 'tnt') {
      if (speed > 4.5 && (obj.fuseTimer ?? 0) <= 0) {
        obj.fuseTimer = obj.fuseMax ?? 1.55;
        obj.hitFlash = 1;
        if (this.phase === 'playing') {
          this.view.effects.callout(obj.x, obj.y + 2.4, obj.z, 'FUSE LIT!', '#FF4D6D', 0.95);
        }
      }
    } else if (kind === 'balloon' && speed > 6) {
      this.pendingRemovals.add(obj.id);
      this.view.effects.burst(obj.x, obj.y, obj.z, 0xf472b6, 12, 7, 'debris', 0.4);
      this.view.effects.shockwave(obj.x, 0, obj.z, 4.75, 0xf9a8d4, 0.25, 0.4);
      if (this.phase === 'playing') {
        this.deps.audio.playBalloonPop();
        this.score.bumpCombo('POP!');
        this.view.effects.callout(obj.x, obj.y + 1.4, obj.z, 'POP!', '#F472B6', 0.9);
      }
      // Small radial air puff
      this.applyRadialPush(obj.x, obj.y, obj.z, 5.5, 7.5, 0, 'hazard');
    } else if (kind === 'rocket' && !obj.rocketActive && speed > 4.5) {
      const dx = obj.x - other.x;
      const dy = obj.y - other.y;
      const dz = obj.z - other.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      obj.rocketActive = true;
      obj.rocketTimer = 2.5;
      obj.dirX = dx / d;
      obj.dirY = 0;
      obj.dirZ = dz / d;
      if (this.phase === 'playing') this.deps.audio.playRocket();
    } else if (kind === 'rocket' && obj.rocketActive && speed > 13 && other.category !== 'player') {
      this.queueObjectExplosion(obj);
    } else if ((kind === 'crate' || kind === 'ice_block') && speed > 6.5) {
      const dmg = Math.round((speed - 4) * 3 * Math.sqrt(otherMass * 0.5));
      obj.hp -= dmg;
      obj.hitFlash = 0.85;
      if (obj.hp <= 0) {
        this.pendingRemovals.add(obj.id);
        this.view.effects.burst(obj.x, obj.y, obj.z, kind === 'crate' ? 0xd98a3c : 0x67e8f9, 14, 8, 'debris', 0.45);
        if (this.phase === 'playing') {
          this.score.bumpCombo(kind === 'crate' ? 'CRATE SMASH!' : 'ICE SHATTER!');
          this.score.addCollision(speed * 1.4);
          this.view.effects.callout(
            obj.x,
            obj.y + 1.8,
            obj.z,
            kind === 'crate' ? 'SMASH!' : 'SHATTER!',
            kind === 'crate' ? '#FFB020' : '#67E8F9',
            0.9
          );
        }
      }
    }
  }

  private handleObjectHitsEnemy(obj: Entity, enemy: Entity, speed: number): void {
    if (!obj.objectKind || speed < 4.5) return;
    const spec = OBJECT_SPECS[obj.objectKind];
    const dmg = Math.round((speed - 2.5) * 3.6 * spec.impactDamageScale);
    if (dmg <= 3) return;

    triggerEnemyStagger(enemy, Math.min(1.2, 0.45 + speed * 0.04));

    if (this.phase === 'playing') {
      this.score.addCollision(speed);
      if (speed > 11) {
        this.cam.triggerHitstop(COMBO.HITSTOP_HEAVY_SEC);
        this.cam.addShake(Math.min(11, speed * 0.5));
        this.gamepad.rumble(95, 0.35, 0.48);
      } else if (speed > 7) {
        this.cam.addShake(Math.min(5.5, speed * 0.3));
      }
      this.damageEnemy(enemy, dmg, 'collision');
    } else {
      enemy.hitFlash = 0.9;
    }
  }

  private handleEnemyHitsPlayer(enemy: Entity, player: Entity): void {
    if (this.mode === 'sandbox' && this.sandboxInvincible) return;
    if ((player.invulnTimer ?? 0) > 0 || (player.dodgeTimer ?? 0) > 0) return;
    if (enemy.aiState === 'STAGGER' || enemy.aiState === 'LAUNCHED') return;
    if (!enemy.enemyKind) return;

    const spec = ENEMY_SPECS[enemy.enemyKind];
    player.hp = Math.max(0, player.hp - spec.contactDamage);
    player.invulnTimer = PLAYER.INVULN_AFTER_HIT_SEC;
    player.hitFlash = 1;
    player.squash = -0.26;

    const dx = player.x - enemy.x;
    const dz = player.z - enemy.z;
    const d = Math.sqrt(dx * dx + dz * dz) || 1;
    this.physics.addVelocity(player, (dx / d) * 11, 7, (dz / d) * 11);
    this.cam.addShake(11);
    this.cam.triggerHitstop(0.045);
    this.view.effects.burst(player.x, player.y, player.z, 0xff4d6d, 10, 7, 'spark', 0.45);
    this.view.effects.callout(player.x, player.y + 2.6, player.z, `-${spec.contactDamage}`, '#FF4D6D', 1.05);
    this.deps.audio.playPlayerHit();
    this.gamepad.rumble(185, 0.6, 0.78);

    if (player.hp <= 0) this.handleLocalPlayerDefeated();
    this.emitHud();
  }

  private damageEnemy(
    enemy: Entity,
    amount: number,
    cause: 'explosion' | 'collision' | 'hazard' | 'enemy_slam' | 'volatile'
  ): void {
    if (enemy.destroyed || this.pendingRemovals.has(enemy.id) || !enemy.enemyKind) return;
    if (enemy.maxHp >= 9000) {
      enemy.hitFlash = 0.6;
      return;
    }

    enemy.hp -= amount;
    enemy.hitFlash = 1;
    enemy.lastHitCause = cause;
    enemy.lastHitByObjectTime = this.simTime;

    if (enemy.hp > 0) return;

    this.pendingRemovals.add(enemy.id);
    const spec = ENEMY_SPECS[enemy.enemyKind];

    this.view.effects.burst(enemy.x, enemy.y, enemy.z, 0xff4d6d, 14, 9, 'debris', 0.45);
    this.view.effects.burst(enemy.x, enemy.y + 0.3, enemy.z, 0xffd166, 10, 7, 'glow', 0.9);
    this.view.effects.shockwave(enemy.x, 0, enemy.z, 3.8, 0xff4d6d, 0.28, 0.5);

    if (spec.explodesOnDeath) {
      this.pendingExplosions.push({
        x: enemy.x,
        y: enemy.y,
        z: enemy.z,
        radius: 8.75,
        force: 17,
        damage: 90,
        large: true,
        colorHex: 0xff6b4a,
        cause: 'explosion',
      });
    }

    if (this.phase !== 'playing') return;

    const res = this.score.addElimination(spec.scoreValue, cause);
    this.deps.audio.playEnemyKO();
    this.gamepad.rumble(125, 0.42, 0.58);
    if (res.combo >= 2) this.deps.audio.playCombo(res.combo);

    const label = res.combo >= 3 ? `${res.label} x${res.combo}` : `+${res.total}`;
    const color = res.combo >= 5 ? '#18E6FF' : res.combo >= 3 ? '#FFB020' : '#F5F7FA';
    this.view.effects.callout(
      enemy.x,
      enemy.y + 2.4,
      enemy.z,
      label,
      color,
      res.combo >= 4 ? 1.28 : 1.05
    );

    this.replay.recordEvent(
      this.simTime,
      enemy.x,
      enemy.y,
      enemy.z,
      'ko',
      color,
      2.6,
      res.combo >= 2 ? `KO x${res.combo}` : 'KO!'
    );

    if (res.combo >= 4) {
      this.cam.triggerSlowmo(COMBO.SLOWMO_DURATION_SEC, 0.06);
      if (res.combo === 5 || res.combo === 8) this.deps.sdk.happytime();
    } else {
      this.cam.triggerHitstop(COMBO.HITSTOP_HEAVY_SEC);
    }
  }

  private queueObjectExplosion(obj: Entity): void {
    if (this.pendingRemovals.has(obj.id)) return;
    this.pendingRemovals.add(obj.id);
    const isTnt = obj.objectKind === 'tnt';
    this.pendingExplosions.push({
      x: obj.x,
      y: obj.y,
      z: obj.z,
      radius: isTnt ? 11 : 8.6,
      force: isTnt ? 22.5 : 17.5,
      damage: isTnt ? 160 : 128,
      large: isTnt,
      colorHex: isTnt ? 0xff4d6d : 0xff6b4a,
      cause: 'explosion',
    });
  }

  private handleTetherBreak(evt: TetherBreakEvent): void {
    const cfg = TETHER_TYPES[evt.tether.typeId];
    if (evt.reason === 'entity_destroyed') {
      this.view.effects.burst(evt.midX, evt.midY, evt.midZ, cfg.colorHex, 5, 4, 'spark', 0.35);
      return;
    }

    this.view.effects.burst(evt.midX, evt.midY, evt.midZ, cfg.colorHex, 10, 7, 'glow', 0.7);

    if (this.phase === 'playing') {
      const isOverload = evt.reason === 'overload' || evt.reason === 'max_length';
      this.deps.audio.playTetherSnap(isOverload);
      this.gamepad.rumble(isOverload ? 120 : 45, isOverload ? 0.48 : 0.22, isOverload ? 0.36 : 0.08);
      if (isOverload) {
        this.score.tethersSnapped += 1;
        this.cam.triggerHitstop(COMBO.HITSTOP_SNAP_SEC);
        this.cam.addShake(5.5);
        this.view.effects.callout(evt.midX, evt.midY + 1.2, evt.midZ, 'SNAP!', cfg.color, 0.96);
        this.replay.recordEvent(this.simTime, evt.midX, evt.midY, evt.midZ, 'snap', cfg.color, 1.1, 'SNAP!');
      }
    }

    // Volatile Line unleashes an explosive energy burst when broken (or manually snapped while charged)
    if (
      cfg.volatileBurst &&
      (evt.reason === 'overload' || evt.reason === 'max_length' || evt.tether.charge >= 0.32)
    ) {
      const power = 0.65 + evt.tether.charge * 0.65;
      this.pendingExplosions.push({
        x: evt.midX,
        y: Math.max(0.6, evt.midY),
        z: evt.midZ,
        radius: 6.75 * power,
        force: 15 * power,
        damage: Math.round(78 * power),
        large: false,
        colorHex: 0xff4d6d,
        cause: 'volatile',
      });
    }
  }

  private flushDeferred(): void {
    // Process explosions iteratively (supports chained barrel -> TNT -> barrel reactions)
    let safety = 0;
    while (this.pendingExplosions.length > 0 && safety < 16) {
      safety++;
      const exp = this.pendingExplosions.shift()!;
      this.view.effects.explosion(exp.x, exp.y, exp.z, exp.radius, exp.colorHex);
      if (this.phase === 'playing') {
        this.score.explosionsTriggered += 1;
        const c = this.score.bumpCombo(exp.large ? 'TNT BLAST!' : 'BOOM!');
        this.deps.audio.playExplosion(exp.large);
        this.gamepad.rumble(exp.large ? 340 : 230, exp.large ? 0.9 : 0.7, exp.large ? 1.0 : 0.82);
        this.cam.addShake(exp.large ? 16 : 11);
        this.cam.triggerHitstop(COMBO.HITSTOP_EXPLOSION_SEC);
        if (exp.large || c >= 4) this.cam.triggerSlowmo(0.28, 0.055);
        this.view.effects.callout(
          exp.x,
          exp.y + 2.8,
          exp.z,
          exp.cause === 'volatile' ? 'VOLATILE BURST!' : exp.large ? 'MEGA BLAST!' : 'BOOM!',
          '#FFD166',
          exp.large ? 1.35 : 1.12
        );
        this.replay.recordEvent(
          this.simTime,
          exp.x,
          exp.y,
          exp.z,
          'explosion',
          '#FFB020',
          exp.large ? 4.5 : 3.2,
          exp.large ? 'MEGA BLAST!' : 'BOOM!',
          exp.radius
        );
      }
      this.applyRadialPush(exp.x, exp.y, exp.z, exp.radius, exp.force, exp.damage, exp.cause);
    }

    if (this.pendingRemovals.size > 0) {
      const ids = Array.from(this.pendingRemovals);
      this.pendingRemovals.clear();
      for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        if (this.selectedSourceId === id) this.selectedSourceId = null;
        if (this.hoveredEntityId === id) this.hoveredEntityId = null;
        if (this.dragStartEntityId === id) this.dragStartEntityId = null;
        if (this.padHoldSourceId === id) this.padHoldSourceId = null;
        if (this.tutorialHintA === id || this.tutorialHintB === id) {
          this.tutorialHintA = null;
          this.tutorialHintB = null;
        }
        this.tethers.removeTethersForEntity(id);
        const entity = this.entities.getById(id);
        if (entity) this.entities.remove(entity);
      }
    }
  }

  private applyRadialPush(
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    force: number,
    damage: number,
    cause: 'explosion' | 'hazard' | 'volatile'
  ): void {
    const radSq = radius * radius;
    this.entities.forEach((e) => {
      if (e.isStatic || e.destroyed || this.pendingRemovals.has(e.id)) return;
      const dx = e.x - cx;
      const dy = e.y - cy;
      const dz = e.z - cz;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq > radSq) return;
      const d = Math.sqrt(dSq) || 1;
      const falloff = Math.max(0.34, 1 - (d / radius) * 0.8);
      const massScale = Math.max(0.42, Math.min(1.3, 3.0 / Math.max(0.8, e.mass)));
      const hd = Math.sqrt(dx * dx + dz * dz) || 1;
      const kick = force * falloff * massScale;
      this.physics.addVelocity(
        e,
        (dx / hd) * kick,
        kick * (0.5 + Math.random() * 0.25),
        (dz / hd) * kick
      );
      e.squash = 0.25;

      if (damage <= 0) return;

      if (e.category === 'enemy') {
        this.damageEnemy(e, Math.round(damage * falloff), cause);
      } else if (e.category === 'object') {
        if (e.objectKind === 'barrel' && falloff > 0.3 && (e.fuseTimer ?? 0) <= 0) {
          // Slight stagger delay makes chain-reaction explosions read cinematically
          e.fuseTimer = 0.16 + (1 - falloff) * 0.18;
        } else if (e.objectKind === 'tnt' && falloff > 0.28 && (e.fuseTimer ?? 0) <= 0) {
          e.fuseTimer = 0.42;
        } else if (e.objectKind === 'crate' || e.objectKind === 'ice_block') {
          e.hp -= Math.round(damage * 0.8 * falloff);
          if (e.hp <= 0) {
            this.pendingRemovals.add(e.id);
            this.view.effects.burst(
              e.x,
              e.y,
              e.z,
              e.objectKind === 'crate' ? 0xd98a3c : 0x67e8f9,
              10,
              8,
              'debris',
              0.42
            );
            if (this.phase === 'playing') this.score.bumpCombo('CHAIN SMASH!');
          }
        } else if (e.objectKind === 'balloon') {
          this.pendingRemovals.add(e.id);
          this.view.effects.burst(e.x, e.y, e.z, 0xf472b6, 8, 6, 'debris', 0.35);
        } else if (e.objectKind === 'rocket' && !e.rocketActive) {
          e.rocketActive = true;
          e.rocketTimer = 2.0;
          e.dirX = dx / hd;
          e.dirY = 0;
          e.dirZ = dz / hd;
        }
      } else if (e.category === 'player' && this.phase === 'playing' && falloff > 0.45) {
        // Gentle self-blast damage so the player stays thrilled without frustrating one-shots
        if (
          !(this.mode === 'sandbox' && this.sandboxInvincible) &&
          (e.invulnTimer ?? 0) <= 0 &&
          (e.dodgeTimer ?? 0) <= 0
        ) {
          const selfDmg = Math.round(16 * falloff);
          if (selfDmg > 0) {
            e.hp = Math.max(0, e.hp - selfDmg);
            e.invulnTimer = 0.65;
            e.hitFlash = 0.9;
            this.deps.audio.playPlayerHit();
            this.view.effects.callout(e.x, e.y + 2.6, e.z, `-${selfDmg}`, '#FF4D6D', 0.95);
            if (e.hp <= 0) this.handleLocalPlayerDefeated();
          }
        }
      }
    });
  }

  private updateHoverTargeting(): void {
    if (this.inputDevice === 'gamepad') {
      this.updateGamepadTargeting();
      return;
    }

    const allTethers = this.tethers.getAll();
    for (let i = 0; i < allTethers.length; i++) allTethers[i].isHovered = false;

    if (!this.pointerActive) {
      this.hoveredEntityId = null;
      this.hoveredTetherId = null;
      return;
    }

    const ray = this.view.getPickRay(this.pointerNdcX, this.pointerNdcY);
    const hit = this.pickEntityAtRay(ray, this.pointerIsTouch);
    this.hoveredEntityId = hit ? hit.id : null;

    if (this.selectedSourceId === null && !hit) {
      this.hoveredTetherId = this.pickTetherAtRay(ray, 0.7);
      if (this.hoveredTetherId !== null) {
        const t = allTethers.find((x) => x.id === this.hoveredTetherId);
        if (t) t.isHovered = true;
      }
    } else {
      this.hoveredTetherId = null;
    }
  }

  private updateModeProgression(realDt: number): void {
    if (this.mode === 'survival' || this.mode === 'sandbox') {
      if (this.entities.getEnemyCount() > 0) return;
      if (this.waveIntermission <= 0) {
        const waveBonus = this.score.addWaveBonus(this.waves.currentWave);
        this.deps.audio.playWaveClear();
        this.showWaveBanner(`WAVE ${this.waves.currentWave} CLEAR · +${waveBonus}`, 1.9);
        const player = this.entities.player;
        if (player && !player.destroyed) {
          player.hp = Math.min(player.maxHp, player.hp + 18);
        }
        this.waveIntermission = 2.05;
      } else {
        this.waveIntermission -= realDt;
        if (this.waveIntermission <= 0) this.spawnNextWave();
      }
      return;
    }

    if (this.mode !== 'puzzle' || !this.activePuzzle) return;

    if (this.puzzleDone || this.puzzleFailed) {
      this.puzzleFinishTimer -= realDt;
      if (this.puzzleFinishTimer <= 0) this.finishRun(this.puzzleDone);
      return;
    }

    const p = this.activePuzzle;
    let won = false;
    if (p.goalType === 'eliminate_all') {
      if (this.entities.getEnemyCount() === 0) won = true;
    } else if (p.goalType === 'chain_count') {
      if (this.score.bestCombo >= p.goalTarget) won = true;
    } else if (p.goalType === 'tank_in_zone') {
      const zone = this.devices.find((d) => d.kind === 'target_zone');
      if (zone) {
        this.entities.forEach((e) => {
          if (e.category === 'enemy' && e.enemyKind === 'tank') {
            const dx = e.x - zone.x;
            const dz = e.z - zone.z;
            if (dx * dx + dz * dz <= (zone.radius - 0.3) * (zone.radius - 0.3)) won = true;
          }
        });
      }
    }

    if (won) {
      this.puzzleDone = true;
      this.puzzleFinishTimer = 1.15;
      this.score.addCreativeBonus(800);
      this.deps.audio.playWaveClear();
      this.deps.sdk.happytime();
      this.showWaveBanner('TRIAL COMPLETE!', 1.8);
      this.cam.triggerSlowmo(0.45, 0.06);
    }
  }

  private updateAttractMode(realDt: number): void {
    this.attractTimer -= realDt;
    if (this.attractTimer > 0) return;
    this.attractTimer = 1.45 + Math.random() * 0.9;

    if (this.entities.getDynamicObjectCount() < 8) {
      const pool = this.arenaConfig.dropPool;
      const kind = pool[Math.floor(Math.random() * pool.length)] ?? 'barrel';
      const pos = this.findSpawnSpot(2);
      this.entities.createObject(kind, pos.x, pos.z, this.simTime, { dropHeight: 8 });
    }
    if (this.entities.getEnemyCount() < 2) {
      const pos = this.findSpawnSpot(4);
      this.entities.createEnemy(Math.random() > 0.5 ? 'grunt' : 'drone', pos.x, pos.z, this.simTime, 6);
    }

    if (this.tethers.getPlayerTetherCount() >= 3) {
      this.tethers.removeNewestPlayerTether();
      return;
    }

    const all = this.entities.getAll().filter((e) => !e.destroyed && e.tetherable);
    if (all.length >= 2) {
      const a = all[Math.floor(Math.random() * all.length)];
      const b = all[Math.floor(Math.random() * all.length)];
      const types: TetherTypeId[] = ['standard', 'bouncy', 'magnetic', 'volatile'];
      const pick = types[Math.floor(Math.random() * types.length)];
      if (a && b && a.id !== b.id) this.tethers.createTether(a, b, pick, this.simTime);
    }
  }

  private finishRun(victory: boolean): void {
    if (this.phase === 'results') return;
    this.phase = 'results';
    this.selectedSourceId = null;
    this.dragStartEntityId = null;
    this.deps.audio.stopMusic();
    this.deps.sdk.gameplayStop();

    const xpEarned = Math.max(
      40,
      Math.round(
        this.score.score * 0.08 +
          this.score.bestCombo * 30 +
          this.score.enemiesEliminated * 25 +
          (victory ? 320 : 0)
      )
    );

    const saved = this.deps.save.recordRun({
      arenaId: this.arenaId,
      score: this.score.score,
      bestCombo: this.score.bestCombo,
      wavesSurvived: this.mode === 'survival' ? Math.max(0, this.score.wavesCompleted) : 0,
      eliminations: this.score.enemiesEliminated,
      tethers: this.score.tethersCreated,
      xpEarned,
      completedPuzzleId: victory && this.activePuzzle ? this.activePuzzle.id : undefined,
      countForBestScore: this.mode === 'survival',
    });

    const saveSnapshot = this.deps.save.getData();
    const rankInfo = this.deps.save.getRankInfo(saveSnapshot.xp);
    const clip = this.replay.buildHighlightClip(this.arenaId, this.score.bestCombo);

    this.lastResult = {
      mode: this.mode,
      arenaId: this.arenaId,
      victory,
      score: this.score.score,
      bestScore: saveSnapshot.bestScore,
      isNewBest: saved.isNewBest,
      bestCombo: this.score.bestCombo,
      bestComboTitle: this.score.getBestComboTitle(),
      wavesSurvived: this.mode === 'survival' ? Math.max(1, this.waves.currentWave) : 1,
      enemiesEliminated: this.score.enemiesEliminated,
      objectsUsed: this.score.getObjectsUsedCount(),
      tethersCreated: this.score.tethersCreated,
      tethersSnapped: this.score.tethersSnapped,
      explosionsTriggered: this.score.explosionsTriggered,
      durationSec: Math.round(this.runDuration),
      breakdown: { ...this.score.breakdown },
      xpEarned,
      totalXp: saveSnapshot.xp,
      rankBefore: saved.rankBefore,
      rankAfter: saved.rankAfter,
      rankTitle: rankInfo.title,
      nextRankXp: rankInfo.nextXp,
      prevRankXp: rankInfo.prevXp,
      newlyUnlocked: saved.newlyUnlocked,
      canRevive: this.mode === 'survival' && !this.reviveUsed && !victory,
      canDoubleXp: xpEarned > 0,
      doubleXpClaimed: false,
      puzzleIndex: this.mode === 'puzzle' ? this.puzzleIndex : undefined,
      hasNextPuzzle: this.mode === 'puzzle' && this.puzzleIndex < PUZZLES.length - 1,
      replay: clip,
    };

    this.deps.bus.emit('save', saveSnapshot);
    this.deps.bus.emit('results', this.lastResult);
    this.emitHud();
  }

  public getState(): GameState {
    const player = this.entities.player;
    const saveData = this.deps.save.getData();
    let puzzleState: PuzzleObjectiveState | null = null;
    if (this.mode === 'puzzle' && this.activePuzzle) {
      const p = this.activePuzzle;
      let cur = 0;
      if (p.goalType === 'eliminate_all') {
        cur = Math.max(0, p.goalTarget - this.entities.getEnemyCount());
      } else if (p.goalType === 'chain_count') {
        cur = Math.min(p.goalTarget, this.score.bestCombo);
      } else if (p.goalType === 'tank_in_zone') {
        cur = this.puzzleDone ? 1 : 0;
      }
      puzzleState = {
        puzzleId: p.id,
        title: p.title,
        objectiveText: p.objectiveText,
        constraintText: p.constraintText,
        current: cur,
        target: p.goalTarget,
        completed: this.puzzleDone,
        failed: this.puzzleFailed,
        failReason: this.puzzleFailReason || undefined,
        index: this.puzzleIndex,
        total: PUZZLES.length,
      };
    }
    return {
      phase: this.phase,
      mode: this.mode,
      arenaId: this.arenaId,
      simTime: this.simTime,
      entities: this.entities.getAll(),
      tethers: this.tethers.getAll(),
      devices: this.devices,
      score: this.score.score,
      bestScore: Math.max(saveData.bestScore, this.mode === 'survival' ? this.score.score : 0),
      comboCount: this.score.comboCount,
      bestCombo: this.score.bestCombo,
      comboLabel: this.score.comboLabel,
      comboTimerRatio: this.score.getComboRatio(),
      playerHp: Math.ceil(player?.hp ?? 0),
      playerMaxHp: player?.maxHp ?? PLAYER.MAX_HP,
      dodgeReadyRatio: Math.max(0, Math.min(1, 1 - (player?.dodgeCooldown ?? 0) / PLAYER.DODGE_COOLDOWN_SEC)),
      activeTethers: this.tethers.getPlayerTetherCount(),
      maxTethers: this.tethers.getMaxTethers(),
      peakTensionRatio: Math.min(1.2, this.tethers.peakTensionRatio),
      selectedTetherType: this.selectedTetherType,
      hasSourceSelected: this.selectedSourceId !== null,
      reticleLocked: this.hoveredEntityId !== null,
      puzzle: puzzleState,
      inputStatus: this.getInputStatus(),
    };
  }

  private emitHud(): void {
    const s = this.getState();
    const specEnt = this.spectateTargetId ? this.remotePlayers.get(this.spectateTargetId) : undefined;
    this.deps.bus.emit('hud', {
      ...s,
      wave: this.waves.currentWave,
      waveBanner: this.waveBanner,
      enemiesRemaining: this.entities.getEnemyCount(),
      unlockedTethers: this.getAvailableTethers(),
      hasHoveredTether: this.hoveredTetherId !== null,
      totalTethersMade: this.deps.save.getData().totalTethers + this.score.tethersCreated,
      sandboxInvincible: this.sandboxInvincible,
      sandboxPadFocus: this.sandboxPadFocus,
      inputDevice: this.inputDevice,
      gamepadConnected: this.gamepad.connected,
      gamepadBrand: this.gamepad.brand,
      reviveAvailable: !this.reviveUsed,
      fps: this.fps,
      statusToast: this.toastText,
      spectating: this.isSpectating,
      spectatingTargetId: this.spectateTargetId,
      spectatingName: specEnt?.remoteName ?? null,
    });
  }

  public shutdown(): void {
    this.stopLoop();
    this.detachInput();
    this.tethers.clear();
    this.entities.clear();
    this.physics.destroy();
    this.deps.audio.updateTensionHum(0);
  }
}
