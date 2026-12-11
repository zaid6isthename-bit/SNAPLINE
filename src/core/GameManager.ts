import { EventBus } from '@/core/EventBus';
import type { ArenaId, EnemyKind, GameMode, GameSettings, ObjectKind, TetherTypeId } from '@/core/types';
import { GameWorld, type GameDeps } from '@/game/GameWorld';
import { MultiplayerClient } from '@/multiplayer/MultiplayerClient';
import { PhysicsManager } from '@/physics/PhysicsManager';
import { CrazyGamesAdapter } from '@/platform/CrazyGamesAdapter';
import { WorldView } from '@/render3d/WorldView';
import { AudioManager } from '@/systems/AudioManager';
import { SaveManager } from '@/systems/SaveManager';

export class GameManager {
  public readonly bus = new EventBus();
  public readonly save = new SaveManager();
  public readonly audio = new AudioManager();
  public readonly sdk = new CrazyGamesAdapter();
  public readonly mp: MultiplayerClient;

  private view: WorldView | null = null;
  private world: GameWorld | null = null;
  private destroyed = false;
  private gateBusy = false;
  private gateTimers: number[] = [];

  constructor() {
    this.mp = new MultiplayerClient(this.sdk, {
      onRoomState: (state) => {
        this.bus.emit('lobby', state);
        if (!state) this.bus.emit('matchEnded', null);
      },
      onMatchStarted: (data) => {
        this.bus.emit('matchEnded', null);
        this.runWithGate(() => {
          this.world?.startMultiplayerMatch(
            data.mode,
            data.arenaId,
            data.players,
            this.mp.getSessionId(),
            this.mp
          );
        });
      },
      onMatchLobby: () => {
        this.bus.emit('matchEnded', null);
        this.world?.returnToMenu();
      },
      onMatchEnded: (data) => {
        this.world?.onMatchEnded(data);
        this.bus.emit('matchEnded', data);
      },
      onPlayerSync: (p) => this.world?.onRemotePlayerSync(p),
      onTetherCreated: (t) => this.world?.onRemoteTetherCreated(t),
      onTetherBroken: (id) => this.world?.onRemoteTetherBroken(id),
      onWorldSnapshot: (objs) => this.world?.onRemoteWorldSnapshot(objs),
      onFxEvent: (ev) => this.world?.onRemoteFxEvent(ev),
    });
  }

  public getGameState(): any {
    return this.world?.getState();
  }

  /** Boots the Rapier WASM physics engine, the Three.js WebGL view, and the game world. */
  public async mount(container: HTMLElement): Promise<void> {
    if (this.world || this.destroyed) return;

    this.audio.applySettings(this.save.getData().settings);
    void this.sdk.init().then(async (ok) => {
      if (!ok || this.destroyed) return;
      this.mp.voice.setDisabledByPlatform(this.sdk.isChatDisabled());
      this.sdk.addSettingsChangeListener((settings) => {
        if (typeof settings.disableChat === 'boolean') {
          this.mp.voice.setDisabledByPlatform(settings.disableChat);
        }
      });
      const save = this.save.getData();
      const name = (await this.sdk.getUsername()) || 'Player';
      this.sdk.addJoinRoomListener((params) => {
        const roomId = params.roomId;
        if (roomId) void this.mp.joinByRoomId(roomId, name, save.selectedSkin).catch(() => {});
      });
      const invite = this.sdk.getInviteParams();
      if (invite?.roomId) {
        void this.mp.joinByRoomId(invite.roomId, name, save.selectedSkin).catch(() => {});
      } else if (this.sdk.isInstantMultiplayer()) {
        void this.mp.createRoom('COOP_CHAOS', save.selectedArena, name, save.selectedSkin).catch(() => {});
      }
    });
    if (typeof window !== 'undefined') {
      const unlockOnFirstInput = () => this.audio.unlock();
      window.addEventListener('pointerdown', unlockOnFirstInput, { once: true, passive: true });
      window.addEventListener('keydown', unlockOnFirstInput, { once: true, passive: true });
    }

    const physics = await PhysicsManager.create();
    if (this.destroyed) {
      physics.destroy();
      return;
    }

    const view = new WorldView(container);
    this.view = view;

    const deps: GameDeps = { bus: this.bus, audio: this.audio, save: this.save, sdk: this.sdk };
    const world = new GameWorld(deps, physics, view);
    this.world = world;

    world.attachInput(view.renderer.domElement);
    world.startLoop();
    // Opt-in automation / debugging handle (only with ?debug in the URL)
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("debug")) {
      (window as unknown as { __snapline?: GameManager }).__snapline = this;
    }
    this.bus.emit('save', this.save.getData());
  }

  private blurUi(): void {
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  private clearGateTimers(): void {
    for (const id of this.gateTimers) window.clearTimeout(id);
    this.gateTimers = [];
  }

  private runWithGate(action: () => void): void {
    if (this.destroyed || this.gateBusy) return;
    this.gateBusy = true;
    this.clearGateTimers();
    this.bus.emit('gate', 'closing');

    this.gateTimers.push(
      window.setTimeout(() => {
        if (this.destroyed) return;
        this.bus.emit('gate', 'closed');
        action();
      }, 430),
      window.setTimeout(() => {
        if (this.destroyed) return;
        this.bus.emit('gate', 'opening');
      }, 930),
      window.setTimeout(() => {
        if (this.destroyed) return;
        this.gateBusy = false;
        this.bus.emit('gate', 'idle');
      }, 1400)
    );
  }

  public startGame(mode: GameMode, arenaId?: ArenaId, puzzleIndex = 0): void {
    this.blurUi();
    this.audio.unlock();
    this.runWithGate(() => this.world?.startGame(mode, arenaId, puzzleIndex));
  }

  public previewArena(arenaId: ArenaId): void {
    this.blurUi();
    this.save.setSelectedArena(arenaId);
    this.bus.emit('save', this.save.getData());
    this.world?.setupAttractScene(arenaId);
  }

  public restartGame(): void {
    this.blurUi();
    this.audio.unlock();
    this.runWithGate(() => this.world?.restartGame());
  }

  public nextPuzzle(): void {
    this.blurUi();
    this.audio.unlock();
    this.runWithGate(() => this.world?.nextPuzzle());
  }

  public returnToMenu(): void {
    this.blurUi();
    this.world?.returnToMenu();
  }

  public togglePause(): void {
    this.blurUi();
    this.world?.togglePause();
  }

  public selectTetherType(id: TetherTypeId): void {
    this.blurUi();
    this.world?.selectTetherType(id);
  }

  public cycleTetherType(): void {
    this.blurUi();
    this.world?.cycleTetherType(1);
  }

  public triggerDodge(): void {
    this.blurUi();
    this.world?.triggerDodge();
  }

  public triggerSnapTether(all = false): void {
    this.blurUi();
    this.world?.triggerSnapTether(all);
  }

  public setTouchMove(nx: number, ny: number): void {
    this.world?.setTouchMove(nx, ny);
  }

  public cycleSpectateTarget(delta: number): void {
    this.blurUi();
    this.world?.cycleSpectateTarget(delta);
  }

  public setSpectateTarget(sessionId: string): void {
    this.blurUi();
    this.world?.setSpectateTarget(sessionId);
  }

  public spawnSandboxObject(kind: ObjectKind): void {
    this.blurUi();
    this.world?.spawnSandboxObject(kind);
  }

  public spawnSandboxEnemy(kind: EnemyKind): void {
    this.blurUi();
    this.world?.spawnSandboxEnemy(kind);
  }

  public detonateAllSandbox(): void {
    this.blurUi();
    this.world?.detonateAllSandbox();
  }

  public toggleSandboxInvincible(): void {
    this.blurUi();
    this.world?.toggleSandboxInvincible();
  }

  public setSandboxPadFocus(focused: boolean): void {
    this.world?.setSandboxPadFocus(focused);
  }

  public playUiTick(): void {
    this.audio.playTick();
  }

  public revivePlayer(): void {
    void this.world?.revivePlayer();
  }

  public claimDoubleXp(): void {
    void this.world?.claimDoubleXp();
  }

  public updateSettings(patch: Partial<GameSettings>): void {
    this.audio.unlock();
    this.save.updateSettings(patch);
    this.world?.applySettings();
    this.bus.emit('save', this.save.getData());
  }

  public toggleMute(): void {
    const cur = this.save.getData().settings.muted;
    this.updateSettings({ muted: !cur });
  }

  public selectSkin(skinId: string): void {
    this.audio.unlock();
    this.audio.playSelect();
    this.save.setSelectedSkin(skinId);
    this.bus.emit('save', this.save.getData());
  }

  public selectDefaultTether(id: TetherTypeId): void {
    this.audio.unlock();
    this.audio.playSelect();
    this.save.setSelectedTether(id);
    this.bus.emit('save', this.save.getData());
  }

  public destroy(): void {
    this.destroyed = true;
    this.clearGateTimers();
    this.sdk.gameplayStop();
    this.room?.leave();
    this.world?.shutdown();
    this.view?.dispose();
    this.audio.destroy();
    this.bus.clear();
    this.world = null;
    this.view = null;
  }
}
