import { REPLAY } from '@/config/constants';
import type {
  ArenaId,
  Entity,
  ReplayClip,
  ReplayEntitySample,
  ReplayEventSample,
  ReplayFrame,
  ReplayTetherSample,
  TetherInstance,
} from '@/core/types';
import type { EntityManager } from '@/entities/EntityManager';

/**
 * Circular 3D physics snapshot buffer keeping ~12 seconds of gameplay and
 * preserving the single highest-chaos highlight clip of the entire run.
 */
export class ReplayBuffer {
  private frames: ReplayFrame[] = [];
  private pendingEvents: ReplayEventSample[] = [];
  private sampleAccum = 0;
  private currentChaos = 0;

  private bestClipFrames: ReplayFrame[] | null = null;
  private bestClipScore = -1;
  private bestClipCombo = 0;
  private bestClipHeadline = 'FINAL MOMENTS';
  private peakCaptureCountdown = -1;
  private peakCaptureScore = 0;
  private peakCaptureCombo = 0;
  private peakCaptureHeadline = '';

  public reset(): void {
    this.frames = [];
    this.pendingEvents = [];
    this.sampleAccum = 0;
    this.currentChaos = 0;
    this.bestClipFrames = null;
    this.bestClipScore = -1;
    this.bestClipCombo = 0;
    this.bestClipHeadline = 'FINAL MOMENTS';
    this.peakCaptureCountdown = -1;
    this.peakCaptureScore = 0;
    this.peakCaptureCombo = 0;
    this.peakCaptureHeadline = '';
  }

  public recordEvent(
    t: number,
    x: number,
    y: number,
    z: number,
    kind: ReplayEventSample['kind'],
    color: string,
    chaosWeight: number,
    label?: string,
    radius?: number
  ): void {
    this.pendingEvents.push({ t, x, y, z, kind, color, label, radius });
    this.currentChaos += chaosWeight;
  }

  public update(
    dtSec: number,
    simTime: number,
    entities: EntityManager,
    tethers: readonly TetherInstance[],
    comboCount: number
  ): void {
    this.currentChaos = Math.max(0, this.currentChaos - dtSec * 1.4);
    this.sampleAccum += dtSec;

    if (this.peakCaptureCountdown > 0) {
      this.peakCaptureCountdown -= dtSec;
      if (this.peakCaptureCountdown <= 0) {
        this.snapshotPeakWindow();
      }
    }

    if (this.sampleAccum < REPLAY.SAMPLE_INTERVAL_SEC) return;
    this.sampleAccum = 0;

    const entitySamples: ReplayEntitySample[] = [];
    entities.forEach((e: Entity) => {
      const q = e.isStatic ? null : e.body.rotation();
      entitySamples.push({
        id: e.id,
        cat: e.category,
        kind: e.objectKind ?? e.enemyKind ?? 'player',
        x: Math.round(e.x * 100) / 100,
        y: Math.round(e.y * 100) / 100,
        z: Math.round(e.z * 100) / 100,
        qx: q ? Math.round(q.x * 1000) / 1000 : 0,
        qy: q ? Math.round(q.y * 1000) / 1000 : 0,
        qz: q ? Math.round(q.z * 1000) / 1000 : 0,
        qw: q ? Math.round(q.w * 1000) / 1000 : 1,
        r: e.radius,
        h: e.height,
        hpRatio: e.maxHp > 0 ? Math.max(0, Math.min(1, e.hp / e.maxHp)) : 1,
        primed: (e.fuseTimer ?? 0) > 0,
      });
    });

    const tetherSamples: ReplayTetherSample[] = [];
    for (let i = 0; i < tethers.length; i++) {
      const t = tethers[i];
      const a = entities.getById(t.entityAId);
      const b = entities.getById(t.entityBId);
      if (!a || !b) continue;
      tetherSamples.push({
        ax: Math.round(a.x * 100) / 100,
        ay: Math.round(a.y * 100) / 100,
        az: Math.round(a.z * 100) / 100,
        bx: Math.round(b.x * 100) / 100,
        by: Math.round(b.y * 100) / 100,
        bz: Math.round(b.z * 100) / 100,
        typeId: t.typeId,
        tensionRatio: Math.round(t.tensionRatio * 100) / 100,
      });
    }

    const frameScore = this.currentChaos + comboCount * 1.6;
    this.frames.push({
      t: simTime,
      chaosIntensity: frameScore,
      entities: entitySamples,
      tethers: tetherSamples,
      events: this.pendingEvents.length > 0 ? this.pendingEvents.splice(0) : [],
    });

    if (this.frames.length > REPLAY.MAX_SAMPLES) {
      this.frames.shift();
    }

    // Trigger highlight lock ~1.65s after a big chaos moment so we capture both setup & aftermath
    if (frameScore > this.bestClipScore + 1.5 && frameScore >= 4.0) {
      this.peakCaptureScore = frameScore;
      this.peakCaptureCombo = Math.max(this.peakCaptureCombo, comboCount);
      this.peakCaptureHeadline =
        comboCount >= 5
          ? `CHAIN REACTION x${comboCount}`
          : comboCount >= 2
            ? `COMBO HIGHLIGHT x${comboCount}`
            : 'PEAK CHAOS MOMENT';
      this.peakCaptureCountdown = 1.65;
    }
  }

  private snapshotPeakWindow(): void {
    if (this.peakCaptureScore <= this.bestClipScore || this.frames.length < 8) return;
    const windowFrames = Math.round(REPLAY.HIGHLIGHT_WINDOW_SEC / REPLAY.SAMPLE_INTERVAL_SEC);
    const start = Math.max(0, this.frames.length - windowFrames);
    this.bestClipFrames = this.frames.slice(start);
    this.bestClipScore = this.peakCaptureScore;
    this.bestClipCombo = this.peakCaptureCombo;
    this.bestClipHeadline = this.peakCaptureHeadline || 'PEAK CHAOS MOMENT';
  }

  public buildHighlightClip(arenaId: ArenaId, fallbackCombo: number): ReplayClip | null {
    if (this.peakCaptureCountdown > 0) {
      this.snapshotPeakWindow();
    }

    let chosen = this.bestClipFrames;
    let headline = this.bestClipHeadline;
    let peakCombo = Math.max(this.bestClipCombo, fallbackCombo);

    if (!chosen || chosen.length < 10) {
      if (this.frames.length < 5) return null;
      const windowFrames = Math.round(REPLAY.HIGHLIGHT_WINDOW_SEC / REPLAY.SAMPLE_INTERVAL_SEC);
      chosen = this.frames.slice(Math.max(0, this.frames.length - windowFrames));
      headline = fallbackCombo >= 2 ? `BEST COMBO x${fallbackCombo}` : 'FINAL SECONDS';
      peakCombo = fallbackCombo;
    }

    const durationSec = Math.max(1, chosen[chosen.length - 1].t - chosen[0].t);
    return {
      arenaId,
      frames: chosen,
      peakCombo,
      headline,
      durationSec,
    };
  }
}
