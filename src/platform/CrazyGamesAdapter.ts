// CrazyGames HTML5 SDK v3 typed adapter with safe standalone fallback

interface CrazyGamesAdCallbacks {
  adStarted?: () => void;
  adError?: (error: unknown) => void;
  adFinished?: () => void;
}

interface CrazyGamesSDKv3 {
  environment?: 'crazygames' | 'local' | 'disabled';
  init: () => Promise<void>;
  game?: {
    gameplayStart: () => void;
    gameplayStop: () => void;
    happytime: () => void;
    isInstantMultiplayer?: boolean;
    inviteParams?: Record<string, string> | null;
    updateRoom?: (data: {
      roomId?: string;
      isJoinable?: boolean;
      inviteParams?: Record<string, string>;
    }) => void;
    leftRoom?: () => void;
    addJoinRoomListener?: (callback: (params: Record<string, string>) => void) => void;
    settings?: {
      disableChat?: boolean;
      muteAudio?: boolean;
    };
    addSettingsChangeListener?: (
      callback: (settings: { disableChat?: boolean; muteAudio?: boolean }) => void
    ) => void;
  };
  user?: {
    getUser?: () => Promise<{ username?: string } | null>;
  };
  ad?: {
    requestAd: (type: 'midgame' | 'rewarded', callbacks?: CrazyGamesAdCallbacks) => void;
    hasAdblock?: () => Promise<boolean>;
  };
}

declare global {
  interface Window {
    CrazyGames?: {
      SDK?: CrazyGamesSDKv3;
    };
  }
}

export class CrazyGamesAdapter {
  private sdk: CrazyGamesSDKv3 | null = null;
  private initialized = false;
  private isGameplayActive = false;

  public async init(): Promise<boolean> {
    if (this.initialized) return this.sdk !== null;
    this.initialized = true;
    try {
      const sdk = window.CrazyGames?.SDK;
      if (!sdk) return false;
      await sdk.init();
      this.sdk = sdk;
      return true;
    } catch {
      this.sdk = null;
      return false;
    }
  }

  public isAvailable(): boolean {
    return this.sdk !== null;
  }

  public gameplayStart(): void {
    if (this.isGameplayActive) return;
    this.isGameplayActive = true;
    try {
      this.sdk?.game?.gameplayStart();
    } catch {
      // Ignore SDK runtime errors
    }
  }

  public gameplayStop(): void {
    if (!this.isGameplayActive) return;
    this.isGameplayActive = false;
    try {
      this.sdk?.game?.gameplayStop();
    } catch {
      // Ignore SDK runtime errors
    }
  }

  public happytime(): void {
    try {
      this.sdk?.game?.happytime();
    } catch {
      // Ignore SDK runtime errors
    }
  }

  public isInstantMultiplayer(): boolean {
    try {
      return !!this.sdk?.game?.isInstantMultiplayer;
    } catch {
      return false;
    }
  }

  public getInviteParams(): Record<string, string> | null {
    try {
      return this.sdk?.game?.inviteParams ?? null;
    } catch {
      return null;
    }
  }

  public addJoinRoomListener(cb: (params: Record<string, string>) => void): void {
    try {
      this.sdk?.game?.addJoinRoomListener?.(cb);
    } catch {
      // Ignore SDK runtime errors
    }
  }

  public updateRoom(roomId: string, isJoinable: boolean, roomCode?: string): void {
    try {
      this.sdk?.game?.updateRoom?.({
        roomId,
        isJoinable,
        inviteParams: roomCode ? { roomId, roomCode } : { roomId },
      });
    } catch {
      // Ignore SDK runtime errors
    }
  }

  public leftRoom(): void {
    try {
      this.sdk?.game?.leftRoom?.();
    } catch {
      // Ignore SDK runtime errors
    }
  }

  public isChatDisabled(): boolean {
    try {
      return !!this.sdk?.game?.settings?.disableChat;
    } catch {
      return false;
    }
  }

  public addSettingsChangeListener(
    cb: (settings: { disableChat?: boolean; muteAudio?: boolean }) => void
  ): void {
    try {
      this.sdk?.game?.addSettingsChangeListener?.(cb);
    } catch {
      // Ignore SDK runtime errors
    }
  }

  public async getUsername(): Promise<string | null> {
    try {
      const u = await this.sdk?.user?.getUser?.();
      return u?.username ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Requests a rewarded placement via CrazyGames SDK v3.
   * When SDK is unavailable (standalone / Basic Launch), resolves cleanly so gameplay never blocks.
   */
  public requestRewardedAd(onMuteChange?: (mute: boolean) => void): Promise<boolean> {
    if (!this.sdk?.ad) {
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      try {
        this.sdk!.ad!.requestAd('rewarded', {
          adStarted: () => onMuteChange?.(true),
          adFinished: () => {
            onMuteChange?.(false);
            resolve(true);
          },
          adError: () => {
            onMuteChange?.(false);
            resolve(false);
          },
        });
      } catch {
        onMuteChange?.(false);
        resolve(false);
      }
    });
  }
}
