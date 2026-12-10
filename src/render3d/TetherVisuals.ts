import * as THREE from 'three';
import type { Entity, TetherInstance, TetherTypeId } from '@/core/types';
import { TETHER_TYPES } from '@/tether/TetherTypes';

const SEG = 20;
const RADIAL = 6;

const INDEX: number[] = [];
for (let i = 0; i < SEG; i++) {
  for (let j = 0; j < RADIAL; j++) {
    const a = i * RADIAL + j;
    const b = i * RADIAL + ((j + 1) % RADIAL);
    const c = (i + 1) * RADIAL + j;
    const d = (i + 1) * RADIAL + ((j + 1) % RADIAL);
    INDEX.push(a, c, b, b, c, d);
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const TMP_T = new THREE.Vector3();
const TMP_N = new THREE.Vector3();
const TMP_B = new THREE.Vector3();
const TMP_P = new THREE.Vector3();
const TMP_Q = new THREE.Quaternion();
const TMP_M = new THREE.Matrix4();
const TMP_S = new THREE.Vector3();

function lerpColor(c1: number, c2: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const r1 = (c1 >> 16) & 255;
  const g1 = (c1 >> 8) & 255;
  const b1 = c1 & 255;
  const r2 = (c2 >> 16) & 255;
  const g2 = (c2 >> 8) & 255;
  const b2 = c2 & 255;
  return (
    (Math.round(r1 + (r2 - r1) * k) << 16) |
    (Math.round(g1 + (g2 - g1) * k) << 8) |
    Math.round(b1 + (b2 - b1) * k)
  );
}

export function getAnchorY(e: Entity): number {
  return e.y + (e.objectKind === 'pylon' ? 2.5 : 0);
}

class Tube {
  public readonly mesh: THREE.Mesh;
  public readonly positions = new Float32Array((SEG + 1) * RADIAL * 3);
  private readonly centers = new Float32Array((SEG + 1) * 3);

  constructor(material: THREE.Material) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setIndex(INDEX);
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false;
  }

  public setCenter(i: number, x: number, y: number, z: number): void {
    this.centers[i * 3] = x;
    this.centers[i * 3 + 1] = y;
    this.centers[i * 3 + 2] = z;
  }

  public rebuild(radius: number): void {
    const c = this.centers;
    const p = this.positions;
    for (let i = 0; i <= SEG; i++) {
      const i0 = Math.max(0, i - 1) * 3;
      const i1 = Math.min(SEG, i + 1) * 3;
      TMP_T.set(c[i1] - c[i0], c[i1 + 1] - c[i0 + 1], c[i1 + 2] - c[i0 + 2]);
      if (TMP_T.lengthSq() < 1e-8) TMP_T.set(0, 0, 1);
      TMP_T.normalize();
      TMP_N.crossVectors(TMP_T, UP);
      if (TMP_N.lengthSq() < 1e-4) TMP_N.set(1, 0, 0);
      TMP_N.normalize();
      TMP_B.crossVectors(TMP_T, TMP_N);

      const cx = c[i * 3];
      const cy = c[i * 3 + 1];
      const cz = c[i * 3 + 2];
      for (let j = 0; j < RADIAL; j++) {
        const a = (j / RADIAL) * Math.PI * 2;
        const ca = Math.cos(a) * radius;
        const sa = Math.sin(a) * radius;
        const o = (i * RADIAL + j) * 3;
        p[o] = cx + TMP_N.x * ca + TMP_B.x * sa;
        p[o + 1] = cy + TMP_N.y * ca + TMP_B.y * sa;
        p[o + 2] = cz + TMP_N.z * ca + TMP_B.z * sa;
      }
    }
    const attr = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
  }
}

export class TetherVisual {
  public readonly group = new THREE.Group();
  public readonly id: number;
  public readonly typeId: TetherTypeId;
  public seenFrame = 0;

  private glow: Tube;
  private cable: Tube;
  private core: Tube;
  private pulse: THREE.Mesh;
  private nodeA: THREE.Mesh;
  private nodeB: THREE.Mesh;
  private sever: THREE.Mesh;
  private chain: THREE.InstancedMesh | null = null;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly cableMat: THREE.MeshBasicMaterial;
  private readonly nodeMat: THREE.MeshBasicMaterial;

  constructor(t: TetherInstance) {
    this.id = t.id;
    this.typeId = t.typeId;
    const cfg = TETHER_TYPES[t.typeId];

    this.glowMat = new THREE.MeshBasicMaterial({
      color: cfg.colorHex,
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.cableMat = new THREE.MeshBasicMaterial({ color: cfg.colorHex });
    this.nodeMat = new THREE.MeshBasicMaterial({ color: cfg.colorHex });

    this.glow = new Tube(this.glowMat);
    this.cable = new Tube(this.cableMat);
    this.core = new Tube(new THREE.MeshBasicMaterial({ color: 0xffffff }));

    const sphere = new THREE.SphereGeometry(1, 14, 10);
    this.pulse = new THREE.Mesh(sphere, this.nodeMat);
    this.nodeA = new THREE.Mesh(sphere, this.nodeMat);
    this.nodeB = new THREE.Mesh(sphere, this.nodeMat);
    this.nodeA.scale.setScalar(0.2);
    this.nodeB.scale.setScalar(0.2);
    this.sever = new THREE.Mesh(
      sphere,
      new THREE.MeshBasicMaterial({ color: 0xff4d6d, transparent: true, opacity: 0.95, depthTest: false })
    );
    this.sever.scale.setScalar(0.34);
    this.sever.visible = false;
    this.sever.renderOrder = 30;

    if (t.typeId === 'chain') {
      const linkGeo = new THREE.TorusGeometry(0.42, 0.115, 6, 12);
      const linkMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.32 });
      this.chain = new THREE.InstancedMesh(linkGeo, linkMat, 28);
      this.chain.castShadow = true;
      this.chain.frustumCulled = false;
      this.group.add(this.chain);
    } else {
      this.group.add(this.glow.mesh, this.cable.mesh, this.core.mesh);
    }
    this.group.add(this.pulse, this.nodeA, this.nodeB, this.sever);
  }

  public update(t: TetherInstance, a: Entity, b: Entity, simTime: number): void {
    const cfg = TETHER_TYPES[t.typeId];
    const ax = a.x;
    const ay = getAnchorY(a);
    const az = a.z;
    const bx = b.x;
    const by = getAnchorY(b);
    const bz = b.z;
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;

    const tr = t.tensionRatio;
    let color = cfg.colorHex;
    if (!t.permanent && tr > 0.6) color = lerpColor(cfg.colorHex, 0xffb020, (tr - 0.6) / 0.28);
    if (!t.permanent && tr > 0.86) {
      const flash = Math.sin(simTime * 48 + t.id) > 0 ? 1 : 0.45;
      color = lerpColor(0xffb020, 0xff3b5c, Math.min(1, (tr - 0.86) / 0.25) * flash + 0.35);
    }
    const hovered = !!t.isHovered && !t.permanent;
    if (hovered) color = 0xff6b81;

    const slack = Math.max(0, 1 - tr * 1.4);
    const sag = slack * Math.min(1.5, len * 0.12);
    const vib = !t.permanent && tr > 0.68 ? (tr - 0.68) * 0.9 : 0;

    // Sideways unit vector for vibration
    let sx = -dz;
    let sz = dx;
    const sLen = Math.sqrt(sx * sx + sz * sz) || 1;
    sx /= sLen;
    sz /= sLen;

    for (let i = 0; i <= SEG; i++) {
      const u = i / SEG;
      const env = Math.sin(u * Math.PI);
      let off = 0;
      if (t.typeId === 'bouncy') off += Math.sin(u * Math.PI * 6 - simTime * 16) * (0.16 + slack * 0.22) * env;
      else if (t.typeId === 'magnetic') off += Math.sin(u * Math.PI * 5 + simTime * 24 + t.id) * 0.2 * env;
      else if (t.typeId === 'volatile') off += Math.sin(u * Math.PI * 7 - simTime * 32) * (0.1 + t.charge * 0.3) * env;
      if (vib > 0) off += Math.sin(u * Math.PI * 9 + simTime * 68 + t.id * 3) * vib * env;
      this.glow.setCenter(i, ax + dx * u + sx * off, ay + dy * u - env * sag, az + dz * u + sz * off);
    }

    if (this.chain) {
      this.cableMat.color.setHex(color);
      const links = Math.max(4, Math.min(28, Math.round(len / 0.62)));
      const scale = Math.max(1, Math.min(2.2, len / (links * 0.62)));
      for (let i = 0; i < 28; i++) {
        if (i >= links) {
          TMP_M.makeScale(0, 0, 0);
          this.chain.setMatrixAt(i, TMP_M);
          continue;
        }
        const u = (i + 0.5) / links;
        const env = Math.sin(u * Math.PI);
        TMP_P.set(ax + dx * u, ay + dy * u - env * sag, az + dz * u);
        TMP_T.set(dx, dy, dz).normalize();
        TMP_N.crossVectors(TMP_T, UP);
        if (TMP_N.lengthSq() < 1e-4) TMP_N.set(1, 0, 0);
        TMP_N.normalize();
        TMP_B.crossVectors(TMP_T, TMP_N);
        if (i % 2 === 0) {
          TMP_M.makeBasis(TMP_T, TMP_B, TMP_N);
        } else {
          TMP_M.makeBasis(TMP_T, TMP_N, TMP_B.clone().negate());
        }
        TMP_S.setScalar(scale);
        TMP_M.scale(TMP_S);
        TMP_M.setPosition(TMP_P);
        this.chain.setMatrixAt(i, TMP_M);
      }
      this.chain.instanceMatrix.needsUpdate = true;
    } else {
      const width = Math.max(0.62, 1.05 - tr * 0.25);
      this.glow.rebuild(0.42 * width);
      this.cable.rebuild(0.15 * width);
      this.core.rebuild(0.055 * width);
      this.glowMat.color.setHex(color);
      this.glowMat.opacity = 0.26 + Math.min(0.22, tr * 0.18) + (hovered ? 0.2 : 0);
      this.cableMat.color.setHex(color);
    }

    // Launch pulse travelling from A -> B on creation
    if (t.pulseProgress < 1) {
      const u = t.pulseProgress;
      const env = Math.sin(u * Math.PI);
      this.pulse.visible = true;
      this.pulse.position.set(ax + dx * u, ay + dy * u - env * sag, az + dz * u);
      this.pulse.scale.setScalar(0.22 + (1 - u) * 0.25);
    } else {
      this.pulse.visible = false;
    }

    this.nodeMat.color.setHex(color);
    this.nodeA.position.set(ax, ay, az);
    this.nodeB.position.set(bx, by, bz);

    // Hovered sever indicator at midpoint
    if (hovered) {
      this.sever.visible = true;
      this.sever.position.set((ax + bx) * 0.5, (ay + by) * 0.5 - sag * 0.5, (az + bz) * 0.5);
    } else {
      this.sever.visible = false;
    }
  }

  public dispose(): void {
    this.glow.dispose();
    this.cable.dispose();
    this.core.dispose();
    this.glowMat.dispose();
    this.cableMat.dispose();
    this.nodeMat.dispose();
    if (this.chain) {
      this.chain.geometry.dispose();
      (this.chain.material as THREE.Material).dispose();
    }
  }
}

/** Marching energy beads previewing a potential connection. */
export class TetherPreview {
  public readonly mesh: THREE.InstancedMesh;
  private readonly mat: THREE.MeshBasicMaterial;

  constructor() {
    this.mat = new THREE.MeshBasicMaterial({ color: 0x18e6ff });
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), this.mat, 18);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  public update(
    source: Entity,
    target: Entity | null,
    gx: number,
    gy: number,
    gz: number,
    typeId: TetherTypeId,
    valid: boolean,
    simTime: number
  ): void {
    this.mesh.visible = true;
    const cfg = TETHER_TYPES[typeId];
    this.mat.color.setHex(valid ? cfg.colorHex : 0xff4d6d);

    const ax = source.x;
    const ay = getAnchorY(source);
    const az = source.z;
    const bx = target ? target.x : gx;
    const by = target ? getAnchorY(target) : gy + 0.6;
    const bz = target ? target.z : gz;
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const count = Math.max(5, Math.min(18, Math.round(dist / 1.2)));
    const phase = (simTime * 3.8) % 1;
    const arc = target ? 0.8 : 1.6;

    for (let i = 0; i < 18; i++) {
      if (i >= count) {
        TMP_M.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, TMP_M);
        continue;
      }
      const u = (i + phase) / count;
      if (u <= 0.04 || u >= 0.97) {
        TMP_M.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, TMP_M);
        continue;
      }
      TMP_P.set(ax + dx * u, ay + dy * u + Math.sin(u * Math.PI) * arc, az + dz * u);
      TMP_Q.identity();
      TMP_M.compose(TMP_P, TMP_Q, TMP_S.setScalar(target ? 0.15 : 0.11));
      this.mesh.setMatrixAt(i, TMP_M);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  public hide(): void {
    this.mesh.visible = false;
  }
}
