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
