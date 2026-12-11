import { COMBO } from '@/config/constants';

export interface CameraState {
  fx: number;
  fy: number;
  fz: number;
  distance: number;
  azimuth: number;
  pitch: number;
  fov: number;
  shakeX: number;
  shakeZ: number;
}

/**
 * Pure-math 3D camera rig: smooth player follow, aspect-aware framing,
 * density zoom, shake, combo zoom punch, hit-stop and slow motion.
 */
export class CameraController {
  public fx = 0;
  public fy = 1;
  public fz = 0;
  public distance = 44;
  public azimuth = 0.7;
  public pitch = 0.6;
  public fov = 40;
  public shakeX = 0;
  public shakeZ = 0;

  private shake = 0;
  private zoomPunch = 0;
  public hitstopTimer = 0;
  public slowmoTimer = 0;
  public screenShakeEnabled = true;

  public addShake(amount: number): void {
    if (!this.screenShakeEnabled) return;
    this.shake = Math.min(20, Math.max(this.shake, amount));
  }

  public triggerHitstop(durationSec: number): void {
    this.hitstopTimer = Math.max(this.hitstopTimer, durationSec);
  }

  public triggerSlowmo(durationSec: number = COMBO.SLOWMO_DURATION_SEC, punchZoom = 0.055): void {
    this.slowmoTimer = Math.max(this.slowmoTimer, durationSec);
    this.zoomPunch = Math.max(this.zoomPunch, punchZoom);
  }

  public consumeTimeScale(realDtSec: number): number {
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - realDtSec);
      return 0;
    }
    if (this.slowmoTimer > 0) {
      this.slowmoTimer = Math.max(0, this.slowmoTimer - realDtSec);
      return COMBO.SLOWMO_SCALE;
    }
    return 1;
  }

  public update(
    realDtSec: number,
    tx: number,
    ty: number,
    tz: number,
    enemyCount: number,
    isMenuAttract: boolean,
    aspect: number
  ): void {
    const safeAspect = Number.isFinite(aspect) && aspect > 0.2 ? aspect : 1.78;
    const fovTarget = safeAspect < 0.8 ? 52 : safeAspect < 1.25 ? 46 : 40;
    this.fov += (fovTarget - this.fov) * (1 - Math.exp(-4 * realDtSec));

    // Distance needed to frame the arena both horizontally and vertically (prevents bottom blind spots on wide phones)
    const vfovHalf = (this.fov * Math.PI) / 360;
    const hfovHalf = Math.atan(Math.tan(vfovHalf) * safeAspect);
    const fitH = 26 / Math.tan(hfovHalf);
    const fitV = 17.5 / Math.tan(vfovHalf);
    const fit = Math.max(30, Math.min(100, Math.max(fitH, fitV)));

    let targetFx: number;
    let targetFy: number;
    let targetFz: number;
    let targetDist: number;
    let targetPitch: number;

    if (isMenuAttract) {
      this.azimuth += realDtSec * 0.11;
      targetFx = 0;
      targetFy = 0.5;
      targetFz = 0;
      targetDist = fit * 1.0;
      targetPitch = 0.6;
    } else {
      // Ease azimuth back to the nearest multiple of 2π (controls stay screen-aligned)
      const wrapped = Math.atan2(Math.sin(this.azimuth), Math.cos(this.azimuth));
      this.azimuth = wrapped * Math.exp(-3.2 * realDtSec);
      const follow = safeAspect < 1 ? 0.8 : safeAspect > 1.85 ? 0.66 : 0.56;
      targetFx = tx * follow;
      targetFy = 1 + Math.max(0, ty - 1) * 0.25;
      targetFz = tz * follow;
      targetDist = fit * 0.88 - Math.min(5, enemyCount * 0.35) - this.zoomPunch * 60;
      targetPitch = safeAspect > 1.85 ? 1.0 : 0.95;
    }

    const smooth = 1 - Math.exp(-5.5 * realDtSec);
    this.fx += (targetFx - this.fx) * smooth;
    this.fy += (targetFy - this.fy) * smooth;
    this.fz += (targetFz - this.fz) * smooth;
    this.distance += (targetDist - this.distance) * (1 - Math.exp(-4.2 * realDtSec));
    this.pitch += (targetPitch - this.pitch) * (1 - Math.exp(-3.5 * realDtSec));
    this.zoomPunch = Math.max(0, this.zoomPunch - realDtSec * 0.2);

    if (this.shake > 0.15 && this.screenShakeEnabled) {
      const amp = this.shake * 0.022;
      this.shakeX = (Math.random() * 2 - 1) * amp;
      this.shakeZ = (Math.random() * 2 - 1) * amp;
      this.shake *= Math.exp(-13 * realDtSec);
    } else {
      this.shake = 0;
      this.shakeX = 0;
      this.shakeZ = 0;
    }
  }

  public reset(): void {
    this.fx = 0;
    this.fy = 1;
    this.fz = 0;
    this.shake = 0;
    this.shakeX = 0;
    this.shakeZ = 0;
    this.zoomPunch = 0;
    this.hitstopTimer = 0;
    this.slowmoTimer = 0;
  }
}
