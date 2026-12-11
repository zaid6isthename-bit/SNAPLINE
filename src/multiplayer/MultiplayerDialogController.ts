export class MultiplayerDialogController {
  private controller: AbortController | null = null;
  private operationId = 0;
  private isClosing = false;

  public openDialog(): void {
    this.isClosing = false;
  }

  public getIsClosing(): boolean {
    return this.isClosing;
  }

  public beginOperation(): { opId: number; signal: AbortSignal } {
    this.controller?.abort();
    this.controller = new AbortController();
    const opId = ++this.operationId;
    return { opId, signal: this.controller.signal };
  }

  public isStale(opId: number, signal?: AbortSignal): boolean {
    return this.isClosing || opId !== this.operationId || !!signal?.aborted;
  }

  public cancelMatchmaking(onCancelServer?: () => void): void {
    ++this.operationId;
    this.controller?.abort();
    this.controller = null;
    onCancelServer?.();
  }

  public cancelDialog(onCloseImmediate: () => void, onCancelServer?: () => void): void {
    if (this.isClosing) return;
    this.isClosing = true;
    ++this.operationId;
    this.controller?.abort();
    this.controller = null;
    onCancelServer?.();
    onCloseImmediate();
  }

  public resetDialogState(): void {
    this.isClosing = false;
    ++this.operationId;
    this.controller?.abort();
    this.controller = null;
  }
}
