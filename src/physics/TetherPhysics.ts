import { PHYSICS } from '@/config/constants';
import type { TetherTypeConfig } from '@/core/types';

export interface TetherForceResult {
  distance: number;
  dirX: number;
  dirY: number;
  dirZ: number;
  forceScalar: number;
  rawTension: number;
  fxA: number;
  fyA: number;
  fzA: number;
  fxB: number;
  fyB: number;
  fzB: number;
  valid: boolean;
}

// Reusable scratch result to avoid per-frame object allocations in the 60 Hz physics step.
const SCRATCH_RESULT: TetherForceResult = {
  distance: 0,
  dirX: 0,
  dirY: 0,
  dirZ: 0,
  forceScalar: 0,
  rawTension: 0,
  fxA: 0,
  fyA: 0,
  fzA: 0,
  fxB: 0,
  fyB: 0,
  fzB: 0,
  valid: false,
};

/**
 * Pure 3D spring-damper solver implementing:
 *   d = x_B - x_A
 *   d_hat = d / |d|
 *   v_r = (v_B - v_A) · d_hat
 *   F_s = k(|d| - L_0) + c * v_r
 *   F_A = +F_s * d_hat,  F_B = -F_s * d_hat
 *
 * Returns a reused object — read immediately and do not retain references across iterations.
 */
export function computeTetherForce(
  ax: number,
  ay: number,
  az: number,
  avx: number,
  avy: number,
  avz: number,
  aStatic: boolean,
  aMagnetic: boolean,
  bx: number,
  by: number,
  bz: number,
  bvx: number,
  bvy: number,
  bvz: number,
  bStatic: boolean,
  bMagnetic: boolean,
  restLength: number,
  config: TetherTypeConfig,
  out: TetherForceResult = SCRATCH_RESULT
): TetherForceResult {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const distSq = dx * dx + dy * dy + dz * dz;

  if (!Number.isFinite(distSq) || distSq < PHYSICS.MIN_TETHER_DIST * PHYSICS.MIN_TETHER_DIST) {
    out.distance = 0;
    out.dirX = 0;
    out.dirY = 0;
    out.dirZ = 0;
    out.forceScalar = 0;
    out.rawTension = 0;
    out.fxA = 0;
    out.fyA = 0;
    out.fzA = 0;
    out.fxB = 0;
    out.fyB = 0;
    out.fzB = 0;
    out.valid = false;
    return out;
  }

  const dist = Math.sqrt(distSq);
  const invDist = 1 / dist;
  const dirX = dx * invDist;
  const dirY = dy * invDist;
  const dirZ = dz * invDist;

  const relVx = bvx - avx;
  const relVy = bvy - avy;
  const relVz = bvz - avz;
  const vRel = relVx * dirX + relVy * dirY + relVz * dirZ;

  const extension = dist - restLength;

  // Magnetic bonus activates when connecting at least one magnetic body with a magnetic tether.
  let magMult = 1.0;
  if (config.magneticBonus > 1.0 && (aMagnetic || bMagnetic)) {
    magMult = aMagnetic && bMagnetic ? config.magneticBonus * 1.15 : config.magneticBonus;
  }

  const k = config.stiffness * config.energyTransfer * magMult;
  const c = config.damping * config.energyTransfer;

  let rawForce = 0;
  if (extension >= 0) {
    // Keep damping lighter while closing in (vRel < 0) so tethered objects slam together crisply
    const effDamp = vRel < 0 ? c * 0.32 : c;
    // Pre-tensioned elastic: a constant preload ramps in over the first 0.6 units of stretch
    const preload = config.preload * Math.min(1, extension / 0.6);
    rawForce = preload + k * extension + effDamp * vRel;
    if (rawForce < 0 && !config.repelWhenCompressed) {
      rawForce = 0;
    }
  } else if (config.repelWhenCompressed) {
    // Bouncy Line pushes back violently when compressed below restLength
    rawForce = k * 1.45 * extension + c * 0.45 * vRel;
  } else {
    // Slack rope: objects freely carry momentum into impact
    rawForce = 0;
  }

  // Break evaluation uses the pure spring term only (damping spikes must never snap lines)
  const rawTension = extension > 0 ? k * extension : 0;

  // Clamp force to prevent numeric explosions in rigid-body integration
  let clampedForce = rawForce;
  const maxF = config.maxTension * (magMult > 1 ? magMult : 1);
  if (clampedForce > maxF) clampedForce = maxF;
  if (clampedForce < -maxF) clampedForce = -maxF;
  if (!Number.isFinite(clampedForce)) clampedForce = 0;

  // If one end is static (like an anchor pylon), slightly boost the feel of pull on the free end
  const freeMult = aStatic !== bStatic ? 1.15 : 1.0;
  const fx = clampedForce * dirX * freeMult;
  const fy = clampedForce * dirY * freeMult;
  const fz = clampedForce * dirZ * freeMult;

  out.distance = dist;
  out.dirX = dirX;
  out.dirY = dirY;
  out.dirZ = dirZ;
  out.forceScalar = clampedForce;
  out.rawTension = Number.isFinite(rawTension) ? rawTension : 0;
  out.fxA = aStatic ? 0 : fx;
  out.fyA = aStatic ? 0 : fy;
  out.fzA = aStatic ? 0 : fz;
  out.fxB = bStatic ? 0 : -fx;
  out.fyB = bStatic ? 0 : -fy;
  out.fzB = bStatic ? 0 : -fz;
  out.valid = true;
  return out;
}
