import * as THREE from 'three';
import { PLAYER_SKINS } from '@/config/constants';
import type { Entity } from '@/core/types';
import { getCrateTexture } from '@/render3d/textures';

export interface EntityVisual {
  group: THREE.Group; // positioned at body centre (world-axis squash scale)
  inner: THREE.Group; // physics rotation (objects) or yaw/lean (characters)
  freeRotation: boolean;
  flash: { mat: THREE.MeshStandardMaterial; base: number; intensity: number }[];
  parts: Record<string, THREE.Object3D>;
  hpBar?: { root: THREE.Group; fill: THREE.Sprite; width: number };
  groundRing?: THREE.Mesh;
  height: number;
}

const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1),
  sphere: new THREE.SphereGeometry(1, 24, 16),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 20),
  hex: new THREE.CylinderGeometry(1, 1, 1, 6),
  cone: new THREE.ConeGeometry(1, 1, 16),
  torus: new THREE.TorusGeometry(1, 0.14, 8, 28),
  capsule: new THREE.CapsuleGeometry(1, 1, 6, 14),
  oct: new THREE.OctahedronGeometry(1, 0),
  ring: new THREE.RingGeometry(0.82, 1, 44).rotateX(-Math.PI / 2),
};

const matCache = new Map<string, THREE.MeshStandardMaterial>();

function std(
  color: number,
  opts: { rough?: number; metal?: number; emissive?: number; emissiveIntensity?: number; opacity?: number } = {}
): THREE.MeshStandardMaterial {
  const key = `${color}_${opts.rough ?? 0.6}_${opts.metal ?? 0}_${opts.emissive ?? 0}_${opts.emissiveIntensity ?? 1}_${opts.opacity ?? 1}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.rough ?? 0.6,
      metalness: opts.metal ?? 0,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? 1,
      transparent: (opts.opacity ?? 1) < 1,
      opacity: opts.opacity ?? 1,
    });
    matCache.set(key, m);
  }
  return m;
}

function mesh(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  sx: number,
  sy: number,
  sz: number,
  x = 0,
  y = 0,
  z = 0
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function glowMat(color: number, opacity = 1): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    blending: opacity < 1 ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: opacity >= 1,
  });
}

function finish(
  group: THREE.Group,
  inner: THREE.Group,
  freeRotation: boolean,
  flash: EntityVisual['flash'],
  parts: Record<string, THREE.Object3D>,
  height: number
): EntityVisual {
  group.add(inner);
  return { group, inner, freeRotation, flash, parts, height };
}

function own(
  visualFlash: EntityVisual['flash'],
  mat: THREE.MeshStandardMaterial
): THREE.MeshStandardMaterial {
  const cloned = mat.clone();
  visualFlash.push({ mat: cloned, base: cloned.emissive.getHex(), intensity: cloned.emissiveIntensity });
  return cloned;
}

export function buildEntityVisual(e: Entity, skinId: string): EntityVisual {
  if (e.category === 'player') return buildPlayer(skinId);
  if (e.category === 'object') return buildObject(e);
  return buildEnemy(e);
}

function buildPlayer(skinId: string): EntityVisual {
  const skin = PLAYER_SKINS.find((s) => s.id === skinId) ?? PLAYER_SKINS[0];
  const group = new THREE.Group();
  const inner = new THREE.Group();
  const flash: EntityVisual['flash'] = [];
  const parts: Record<string, THREE.Object3D> = {};

  const suit = own(flash, std(skin.suit, { rough: 0.38, metal: 0.18 }));
  const dark = std(0x0f172a, { rough: 0.45, metal: 0.35 });
  const trim = std(0x475569, { rough: 0.35, metal: 0.65 });
  const packMat = std(skin.pack, { rough: 0.5, metal: 0.3 });
  const accent = std(skin.accent, { rough: 0.25, emissive: skin.accent, emissiveIntensity: 1.05 });

  // Articulated boots with tread soles & ankle cuffs
  const makeBoot = (x: number) => {
    const boot = new THREE.Group();
    boot.position.set(x, -0.84, 0.06);
    boot.add(mesh(GEO.box, dark, 0.38, 0.14, 0.54, 0, -0.06, 0.04));
    boot.add(mesh(GEO.sphere, suit, 0.21, 0.16, 0.28, 0, 0.03, 0));
    boot.add(mesh(GEO.cyl, trim, 0.18, 0.14, 0.18, 0, 0.14, -0.02));
    return boot;
  };
  const footL = makeBoot(-0.32);
  const footR = makeBoot(0.32);
  parts.footL = footL;
  parts.footR = footR;

  // Armored pelvis belt & utility pouches
  const belt = mesh(GEO.cyl, dark, 0.54, 0.18, 0.48, 0, -0.58, 0);
  const buckle = mesh(GEO.box, accent, 0.22, 0.12, 0.08, 0, -0.58, 0.48);
  buckle.castShadow = false;
  const pouchL = mesh(GEO.box, trim, 0.18, 0.22, 0.26, -0.52, -0.56, 0);
  const pouchR = mesh(GEO.box, trim, 0.18, 0.22, 0.26, 0.52, -0.56, 0);

  // Sculpted torso + chest armor + glowing arc-core
  const torso = mesh(GEO.capsule, suit, 0.54, 0.36, 0.5, 0, -0.22, 0);
  const chestPlate = mesh(GEO.box, trim, 0.78, 0.48, 0.46, 0, -0.14, 0.12);
  const collar = mesh(GEO.torus, dark, 0.44, 0.44, 0.5, 0, 0.16, 0);
  collar.rotation.x = Math.PI / 2;
  const chestRing = mesh(GEO.torus, dark, 0.22, 0.22, 0.22, 0, -0.14, 0.42);
  chestRing.castShadow = false;
  const chestCore = mesh(GEO.sphere, accent, 0.15, 0.15, 0.1, 0, -0.14, 0.45);
  chestCore.castShadow = false;

  // Shoulder pauldrons & stylized arms/gloves
  const pauldronL = mesh(GEO.sphere, suit, 0.24, 0.2, 0.24, -0.62, 0.05, 0);
  const pauldronR = mesh(GEO.sphere, suit, 0.24, 0.2, 0.24, 0.62, 0.05, 0);
  const armL = mesh(GEO.capsule, dark, 0.13, 0.2, 0.13, -0.66, -0.22, 0.06);
  const armR = mesh(GEO.capsule, dark, 0.13, 0.2, 0.13, 0.66, -0.22, 0.06);
  armL.rotation.z = 0.18;
  armR.rotation.z = -0.18;
  const gloveL = mesh(GEO.sphere, trim, 0.17, 0.17, 0.17, -0.72, -0.44, 0.12);
  const gloveR = mesh(GEO.sphere, trim, 0.17, 0.17, 0.17, 0.72, -0.44, 0.12);

  // Detailed helmet with ear pods, recessed visor & dual optical lenses
  const head = mesh(GEO.sphere, suit, 0.62, 0.58, 0.62, 0, 0.64, 0);
  const brow = mesh(GEO.box, trim, 0.88, 0.12, 0.42, 0, 0.82, 0.34);
  const earL = mesh(GEO.cyl, trim, 0.22, 0.14, 0.22, -0.6, 0.64, 0);
  earL.rotation.z = Math.PI / 2;
  const earR = mesh(GEO.cyl, trim, 0.22, 0.14, 0.22, 0.6, 0.64, 0);
  earR.rotation.z = Math.PI / 2;
  const visor = mesh(GEO.box, dark, 0.84, 0.32, 0.32, 0, 0.66, 0.45);
  visor.castShadow = false;
  const eyeL = mesh(GEO.sphere, accent, 0.11, 0.09, 0.09, -0.2, 0.67, 0.61);
  const eyeR = mesh(GEO.sphere, accent, 0.11, 0.09, 0.09, 0.2, 0.67, 0.61);
  eyeL.castShadow = false;
  eyeR.castShadow = false;

  // Tether-backpack with dual side canisters & rotating spool
  const pack = mesh(GEO.box, packMat, 0.78, 0.86, 0.4, 0, -0.18, -0.58);
  const canL = mesh(GEO.cyl, trim, 0.14, 0.66, 0.14, -0.32, -0.18, -0.74);
  const canR = mesh(GEO.cyl, trim, 0.14, 0.66, 0.14, 0.32, -0.18, -0.74);

  const spool = new THREE.Group();
  spool.position.set(0, -0.18, -0.84);
  const spoolRim = mesh(GEO.torus, accent, 0.32, 0.32, 0.32);
  spoolRim.castShadow = false;
  const spoolHub = mesh(GEO.cyl, trim, 0.16, 0.18, 0.16);
  spoolHub.rotation.x = Math.PI / 2;
  const spoolCross = mesh(GEO.box, dark, 0.56, 0.08, 0.08);
  spool.add(spoolRim, spoolHub, spoolCross);
  parts.spool = spool;

  // Comms antenna with glowing tip
  const antennaBase = mesh(GEO.cyl, dark, 0.08, 0.12, 0.08, 0.18, 1.18, -0.12);
  const antenna = mesh(GEO.cyl, std(0x94a3b8, { metal: 0.7, rough: 0.25 }), 0.03, 0.44, 0.03, 0.18, 1.44, -0.12);
  const tip = mesh(GEO.sphere, accent, 0.09, 0.09, 0.09, 0.18, 1.68, -0.12);
  tip.castShadow = false;

  inner.add(
    footL,
    footR,
    belt,
    buckle,
    pouchL,
    pouchR,
    torso,
    chestPlate,
    collar,
    chestRing,
    chestCore,
    pauldronL,
    pauldronR,
    armL,
    armR,
    gloveL,
    gloveR,
    head,
    brow,
    earL,
    earR,
    visor,
    eyeL,
    eyeR,
    pack,
    canL,
    canR,
    spool,
    antennaBase,
    antenna,
    tip
  );
  return finish(group, inner, false, flash, parts, 2.4);
}

function buildObject(e: Entity): EntityVisual {
  const group = new THREE.Group();
  const inner = new THREE.Group();
  const flash: EntityVisual['flash'] = [];
  const parts: Record<string, THREE.Object3D> = {};
  const kind = e.objectKind ?? 'crate';

  switch (kind) {
    case 'crate': {
      const mat = new THREE.MeshStandardMaterial({
        map: getCrateTexture(),
        roughness: 0.74,
        metalness: 0.06,
      });
      flash.push({ mat, base: 0, intensity: 1 });
      inner.add(mesh(GEO.box, mat, 1.94, 1.66, 1.94));
      // Raised corner bumper rails
      const railMat = std(0x78350f, { rough: 0.7, metal: 0.15 });
      for (const sy of [-0.79, 0.79]) {
        inner.add(mesh(GEO.box, railMat, 2.02, 0.12, 2.02, 0, sy, 0));
      }
      break;
    }
    case 'barrel': {
      const body = own(flash, std(0xe63950, { rough: 0.36, metal: 0.42 }));
      inner.add(mesh(GEO.cyl, body, 0.98, 1.96, 0.98));
      const band = std(0xffb020, { rough: 0.38, metal: 0.35 });
      const rib = std(0x991b1b, { rough: 0.45, metal: 0.5 });
      inner.add(mesh(GEO.cyl, band, 1.04, 0.18, 1.04, 0, 0.46, 0));
      inner.add(mesh(GEO.cyl, band, 1.04, 0.18, 1.04, 0, -0.46, 0));
      const topRim = mesh(GEO.torus, rib, 0.98, 0.98, 0.45, 0, 0.96, 0);
      topRim.rotation.x = Math.PI / 2;
      const botRim = mesh(GEO.torus, rib, 0.98, 0.98, 0.45, 0, -0.96, 0);
      botRim.rotation.x = Math.PI / 2;
      inner.add(topRim, botRim);
      inner.add(mesh(GEO.cyl, std(0x7a1626, { rough: 0.5, metal: 0.35 }), 0.86, 0.06, 0.86, 0, 0.98, 0));
      inner.add(mesh(GEO.cyl, std(0x111827, { metal: 0.7 }), 0.16, 0.1, 0.16, 0.4, 1.02, 0.2));
      inner.add(mesh(GEO.cyl, std(0x94a3b8, { metal: 0.8 }), 0.09, 0.12, 0.09, -0.35, 1.02, -0.25));
      break;
    }
    case 'bowling_ball': {
      const body = own(flash, std(0x2563eb, { rough: 0.12, metal: 0.35 }));
      inner.add(mesh(GEO.sphere, body, 1.0, 1.0, 1.0));
      const stripe = mesh(GEO.torus, std(0x60a5fa, { rough: 0.2, metal: 0.4 }), 0.96, 0.96, 0.35);
      stripe.rotation.x = Math.PI / 2;
      stripe.castShadow = false;
      inner.add(stripe);
      const hole = std(0x060b16, { rough: 0.9 });
      inner.add(mesh(GEO.sphere, hole, 0.13, 0.13, 0.13, 0.26, 0.9, 0.2));
      inner.add(mesh(GEO.sphere, hole, 0.13, 0.13, 0.13, -0.2, 0.92, 0.26));
      inner.add(mesh(GEO.sphere, hole, 0.13, 0.13, 0.13, 0.02, 0.9, -0.3));
      break;
    }
    case 'metal_block': {
      const body = own(flash, std(0x8b9bb0, { rough: 0.28, metal: 0.82 }));
      inner.add(mesh(GEO.box, body, 2.08, 1.74, 2.08));
      const frameMat = std(0x334155, { rough: 0.4, metal: 0.75 });
      inner.add(mesh(GEO.box, frameMat, 2.16, 0.2, 2.16, 0, 0.8, 0));
      inner.add(mesh(GEO.box, frameMat, 2.16, 0.2, 2.16, 0, -0.8, 0));
      const coreMat = std(0xc084fc, { emissive: 0xb86bff, emissiveIntensity: 1.15, rough: 0.25 });
      const topInset = mesh(GEO.box, coreMat, 1.15, 0.06, 1.15, 0, 0.9, 0);
      topInset.castShadow = false;
      const sideInsetX = mesh(GEO.box, coreMat, 2.14, 0.44, 0.76, 0, 0, 0);
      sideInsetX.castShadow = false;
      const sideInsetZ = mesh(GEO.box, coreMat, 0.76, 0.44, 2.14, 0, 0, 0);
      sideInsetZ.castShadow = false;
      inner.add(topInset, sideInsetX, sideInsetZ);
      break;
    }
    case 'rubber_ball': {
      const body = own(flash, std(0xffb020, { rough: 0.48, metal: 0.05 }));
      inner.add(mesh(GEO.sphere, body, 0.95, 0.95, 0.95));
      const stripeMat = std(0xfffbeb, { rough: 0.45 });
      const stripe1 = mesh(GEO.torus, stripeMat, 0.91, 0.91, 0.7, 0, 0, 0);
      stripe1.rotation.x = Math.PI / 2;
      stripe1.castShadow = false;
      const stripe2 = mesh(GEO.torus, stripeMat, 0.91, 0.91, 0.55, 0, 0, 0);
      stripe2.castShadow = false;
      inner.add(stripe1, stripe2);
      break;
    }
    case 'tnt': {
      const body = own(flash, std(0xdc2626, { rough: 0.58 }));
      inner.add(mesh(GEO.box, body, 2.02, 1.76, 2.02));
      const frame = std(0x7f1d1d, { rough: 0.65 });
      inner.add(mesh(GEO.box, frame, 2.08, 0.16, 2.08, 0, 0.82, 0));
      inner.add(mesh(GEO.box, frame, 2.08, 0.16, 2.08, 0, -0.82, 0));
      const band = mesh(GEO.box, std(0xf8fafc, { rough: 0.5 }), 2.09, 0.48, 2.09);
      inner.add(band);
      inner.add(mesh(GEO.cyl, std(0x1f2937, { rough: 0.8 }), 0.06, 0.54, 0.06, 0.4, 1.12, 0.3));
      const spark = mesh(GEO.sphere, glowMat(0xfef08a), 0.18, 0.18, 0.18, 0.4, 1.42, 0.3);
      spark.castShadow = false;
      parts.spark = spark;
      inner.add(spark);
      break;
    }
    case 'ice_block': {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xbfefff,
        roughness: 0.05,
        metalness: 0.12,
        transparent: true,
        opacity: 0.78,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.16,
      });
      flash.push({ mat, base: 0x38bdf8, intensity: 0.16 });
      inner.add(mesh(GEO.box, mat, 1.98, 1.6, 1.98));
      // Inner frosted crystalline core
      const core = mesh(
        GEO.oct,
        std(0xe0f2fe, { rough: 0.25, emissive: 0x7dd3fc, emissiveIntensity: 0.35, opacity: 0.65 }),
        0.72,
        0.65,
        0.72
      );
      core.castShadow = false;
      inner.add(core);
      break;
    }
    case 'balloon': {
      const body = own(flash, std(0xf472b6, { rough: 0.18, metal: 0.08 }));
      inner.add(mesh(GEO.sphere, body, 0.96, 1.14, 0.96));
      const highlight = mesh(GEO.sphere, glowMat(0xfdf2f8, 0.35), 0.24, 0.36, 0.18, -0.38, 0.42, 0.62);
      highlight.castShadow = false;
      inner.add(highlight);
      const knot = mesh(GEO.cone, std(0xbe185d, { rough: 0.4 }), 0.15, 0.24, 0.15, 0, -1.22, 0);
      knot.castShadow = false;
      inner.add(knot);
      const string = mesh(GEO.cyl, std(0xe2e8f0), 0.02, 1.6, 0.02, 0, -2.05, 0);
      string.castShadow = false;
      inner.add(string);
      break;
    }
    case 'rocket': {
      const body = new THREE.Group();
      body.add(mesh(GEO.cyl, own(flash, std(0xf8fafc, { rough: 0.28, metal: 0.28 })), 0.44, 1.7, 0.44));
      body.add(mesh(GEO.cone, std(0xff4d6d, { rough: 0.3, metal: 0.25 }), 0.44, 0.78, 0.44, 0, 1.24, 0));
      body.add(mesh(GEO.cyl, std(0xff4d6d, { rough: 0.35 }), 0.46, 0.16, 0.46, 0, 0.55, 0));
      body.add(mesh(GEO.cyl, std(0x334155, { rough: 0.45, metal: 0.65 }), 0.32, 0.26, 0.32, 0, -0.96, 0));
      for (let i = 0; i < 3; i++) {
        const fin = mesh(GEO.box, std(0xff4d6d, { rough: 0.35 }), 0.08, 0.62, 0.44);
        const a = (i * Math.PI * 2) / 3;
        fin.position.set(Math.cos(a) * 0.52, -0.62, Math.sin(a) * 0.52);
        fin.rotation.y = -a;
        body.add(fin);
      }
      const flame = mesh(GEO.cone, glowMat(0xffb020, 0.92), 0.36, 1.35, 0.36, 0, -1.72, 0);
      flame.rotation.x = Math.PI;
      flame.castShadow = false;
      flame.visible = false;
      const innerFlame = mesh(GEO.cone, glowMat(0xfef08a, 0.95), 0.55, 0.65, 0.55, 0, 0.18, 0);
      innerFlame.castShadow = false;
      flame.add(innerFlame);
      body.add(flame);
      parts.body = body;
      parts.flame = flame;
      inner.add(body);
      break;
    }
    case 'wrecking_ball': {
      const body = own(flash, std(0x475569, { rough: 0.34, metal: 0.88 }));
      inner.add(mesh(GEO.sphere, body, 1.4, 1.4, 1.4));
      const seam = mesh(GEO.torus, std(0x1e293b, { rough: 0.5, metal: 0.8 }), 1.38, 1.38, 0.45);
      seam.rotation.x = Math.PI / 2;
      inner.add(seam);
      const stud = std(0xcbd5e1, { rough: 0.25, metal: 0.85 });
      const dirs: [number, number, number][] = [
        [1, 0.2, 0],
        [-1, 0.2, 0],
        [0, 0.2, 1],
        [0, 0.2, -1],
        [0.6, -0.8, 0.6],
        [-0.6, -0.8, -0.6],
      ];
      for (const [dx, dy, dz] of dirs) {
        const len = Math.hypot(dx, dy, dz);
        inner.add(mesh(GEO.sphere, stud, 0.17, 0.17, 0.17, (dx / len) * 1.38, (dy / len) * 1.38, (dz / len) * 1.38));
      }
      inner.add(mesh(GEO.cyl, std(0x1e293b, { metal: 0.7 }), 0.32, 0.18, 0.32, 0, 1.32, 0));
      const shackle = mesh(GEO.torus, std(0xffb020, { rough: 0.3, metal: 0.6 }), 0.34, 0.34, 0.34, 0, 1.56, 0);
      inner.add(shackle);
      break;
    }
    case 'shield_block': {
      const body = own(flash, std(0x0284c7, { rough: 0.25, metal: 0.6 }));
      inner.add(mesh(GEO.box, body, 2.2, 1.86, 2.2));
      const frame = std(0x0f172a, { rough: 0.45, metal: 0.65 });
      inner.add(mesh(GEO.box, frame, 2.26, 0.24, 2.26, 0, 0.82, 0));
      inner.add(mesh(GEO.box, frame, 2.26, 0.24, 2.26, 0, -0.82, 0));
      const band = mesh(
        GEO.box,
        std(0x7af4ff, { emissive: 0x18e6ff, emissiveIntensity: 1.25, rough: 0.25 }),
        2.27,
        0.22,
        2.27
      );
      band.castShadow = false;
      inner.add(band);
      break;
    }
    case 'pylon':
    default: {
      const dark = std(0x1e293b, { rough: 0.5, metal: 0.55 });
      inner.add(mesh(GEO.hex, dark, 1.45, 0.45, 1.45, 0, -2.35, 0));
      inner.add(mesh(GEO.cyl, std(0x334155, { rough: 0.4, metal: 0.65 }), 0.95, 0.35, 0.95, 0, -2.0, 0));
      inner.add(mesh(GEO.cyl, own(flash, std(0x64748b, { rough: 0.3, metal: 0.78 })), 0.42, 4.7, 0.42, 0, 0, 0));
      const coilMat = std(0x18e6ff, { emissive: 0x18e6ff, emissiveIntensity: 1.15 });
      for (const cy of [-0.4, 0.3, 1.0, 1.7]) {
        const ring = mesh(GEO.torus, coilMat, 0.48, 0.48, 0.45, 0, cy, 0);
        ring.rotation.x = Math.PI / 2;
        ring.castShadow = false;
        inner.add(ring);
      }
      const beacon = mesh(GEO.sphere, glowMat(0x7af4ff), 0.36, 0.36, 0.36, 0, 2.75, 0);
      beacon.castShadow = false;
      const halo = mesh(GEO.sphere, glowMat(0x18e6ff, 0.28), 0.78, 0.78, 0.78, 0, 2.75, 0);
      halo.castShadow = false;
      parts.beacon = beacon;
      parts.halo = halo;
      inner.add(beacon, halo);
      break;
    }
  }

  return finish(group, inner, true, flash, parts, e.height);
}

function buildEnemy(e: Entity): EntityVisual {
  const group = new THREE.Group();
  const inner = new THREE.Group();
  const flash: EntityVisual['flash'] = [];
  const parts: Record<string, THREE.Object3D> = {};
  const kind = e.enemyKind ?? 'grunt';
  const dark = std(0x0f172a, { rough: 0.48, metal: 0.4 });
  const gunmetal = std(0x334155, { rough: 0.38, metal: 0.65 });

  switch (kind) {
    case 'tank': {
      const body = own(flash, std(0xd97706, { rough: 0.42, metal: 0.48 }));
      const armor = std(0x78350f, { rough: 0.5, metal: 0.45 });
      // Heavy tracked side pods
      inner.add(mesh(GEO.box, dark, 0.58, 0.72, 2.68, -1.16, -1.0, 0));
      inner.add(mesh(GEO.box, dark, 0.58, 0.72, 2.68, 1.16, -1.0, 0));
      // Lower skirt & main hull
      inner.add(mesh(GEO.box, armor, 2.2, 0.48, 2.45, 0, -1.05, 0));
      inner.add(mesh(GEO.box, body, 2.24, 1.65, 2.24, 0, -0.35, 0));
      // Front reactive armor plate & ram
      inner.add(mesh(GEO.box, gunmetal, 1.9, 0.75, 0.24, 0, -0.45, 1.14));
      // Twin rear exhaust stacks
      inner.add(mesh(GEO.cyl, gunmetal, 0.16, 0.9, 0.16, -0.65, 0.45, -1.05));
      inner.add(mesh(GEO.cyl, gunmetal, 0.16, 0.9, 0.16, 0.65, 0.45, -1.05));
      // Armored turret head + glowing visor slit
      inner.add(mesh(GEO.box, gunmetal, 1.42, 0.68, 1.42, 0, 0.78, 0));
      inner.add(mesh(GEO.box, dark, 1.12, 0.28, 0.16, 0, 0.8, 0.68));
      const slit = mesh(
        GEO.box,
        std(0xff4d6d, { emissive: 0xff4d6d, emissiveIntensity: 1.5 }),
        0.94,
        0.16,
        0.1,
        0,
        0.8,
        0.74
      );
      slit.castShadow = false;
      inner.add(slit);
      break;
    }
    case 'drone': {
      inner.add(mesh(GEO.sphere, own(flash, std(0x9333ea, { rough: 0.26, metal: 0.38 })), 0.84, 0.72, 0.88));
      // Sensor housing + glowing optic
      const lensRing = mesh(GEO.cyl, dark, 0.34, 0.2, 0.34, 0, 0, 0.68);
      lensRing.rotation.x = Math.PI / 2;
      inner.add(lensRing);
      const eye = mesh(
        GEO.sphere,
        std(0xff4d6d, { emissive: 0xff4d6d, emissiveIntensity: 1.55 }),
        0.24,
        0.24,
        0.18,
        0,
        0,
        0.74
      );
      eye.castShadow = false;
      inner.add(eye);
      // Stabilizing tail fins
      inner.add(mesh(GEO.box, gunmetal, 0.08, 0.45, 0.55, -0.55, 0.1, -0.65));
      inner.add(mesh(GEO.box, gunmetal, 0.08, 0.45, 0.55, 0.55, 0.1, -0.65));
      // Turbine shroud & central hub
      const ring = mesh(GEO.torus, std(0xd8b4fe, { rough: 0.3, metal: 0.55 }), 1.5, 1.5, 1.4, 0, 0.72, 0);
      ring.rotation.x = Math.PI / 2;
      ring.castShadow = false;
      inner.add(ring);
      inner.add(mesh(GEO.cyl, gunmetal, 0.22, 0.3, 0.22, 0, 0.72, 0));
      const blades = new THREE.Group();
      const bladeMat = std(0xf8fafc, { rough: 0.35, metal: 0.2 });
      const b1 = mesh(GEO.box, bladeMat, 2.95, 0.05, 0.26, 0, 0, 0);
      const b2 = mesh(GEO.box, bladeMat, 0.26, 0.05, 2.95, 0, 0, 0);
      b1.castShadow = false;
      b2.castShadow = false;
      blades.add(b1, b2);
      blades.position.y = 0.78;
      parts.blades = blades;
      inner.add(blades);
      break;
    }
    case 'runner': {
      inner.add(mesh(GEO.cone, own(flash, std(0xfb7185, { rough: 0.35, metal: 0.25 })), 0.76, 1.76, 0.76));
      // Swept side fins & rear thruster
      const finL = mesh(GEO.box, gunmetal, 0.08, 0.75, 0.42, -0.52, -0.15, -0.18);
      finL.rotation.z = 0.28;
      const finR = mesh(GEO.box, gunmetal, 0.08, 0.75, 0.42, 0.52, -0.15, -0.18);
      finR.rotation.z = -0.28;
      inner.add(finL, finR);
      const thruster = mesh(GEO.cyl, dark, 0.24, 0.24, 0.24, 0, -0.35, -0.56);
      thruster.rotation.x = Math.PI / 2;
      inner.add(thruster);
      const visor = mesh(
        GEO.box,
        std(0x18e6ff, { emissive: 0x18e6ff, emissiveIntensity: 1.4 }),
        0.74,
        0.18,
        0.2,
        0,
        -0.12,
        0.48
      );
      visor.castShadow = false;
      inner.add(visor);
      const footL = mesh(GEO.box, dark, 0.24, 0.14, 0.46, -0.26, -0.8, 0.08);
      const footR = mesh(GEO.box, dark, 0.24, 0.14, 0.46, 0.26, -0.8, 0.08);
      parts.footL = footL;
      parts.footR = footR;
      inner.add(footL, footR);
      break;
    }
    case 'bomber': {
      inner.add(mesh(GEO.sphere, own(flash, std(0x1e293b, { rough: 0.36, metal: 0.65 })), 1.06, 1.0, 1.06));
      const collar = mesh(GEO.torus, std(0xffb020, { rough: 0.4, metal: 0.3 }), 0.72, 0.72, 0.6, 0, 0.78, 0);
      collar.rotation.x = Math.PI / 2;
      inner.add(collar);
      // Protective rib cage around unstable core
      for (let i = 0; i < 4; i++) {
        const rib = mesh(GEO.box, gunmetal, 0.12, 0.55, 0.12);
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        rib.position.set(Math.cos(a) * 0.56, 1.02, Math.sin(a) * 0.56);
        inner.add(rib);
      }
      const core = mesh(
        GEO.sphere,
        std(0xff6b4a, { emissive: 0xff6b4a, emissiveIntensity: 1.65 }),
        0.42,
        0.42,
        0.42,
        0,
        1.0,
        0
      );
      core.castShadow = false;
      parts.core = core;
      inner.add(core);
      const eye = mesh(
        GEO.sphere,
        std(0xffd166, { emissive: 0xffd166, emissiveIntensity: 1.45 }),
        0.2,
        0.2,
        0.14,
        0,
        0.05,
        0.99
      );
      eye.castShadow = false;
      inner.add(eye);
      break;
    }
    case 'grunt':
    default: {
      const body = own(flash, std(0xff4d6d, { rough: 0.38, metal: 0.35 }));
      inner.add(mesh(GEO.cyl, body, 0.84, 1.52, 0.84, 0, -0.08, 0));
      inner.add(mesh(GEO.cyl, std(0x881337, { rough: 0.48, metal: 0.35 }), 0.64, 0.12, 0.64, 0, 0.72, 0));
      // Shoulder guards & chest vent
      inner.add(mesh(GEO.box, gunmetal, 0.34, 0.36, 0.52, -0.82, 0.22, 0));
      inner.add(mesh(GEO.box, gunmetal, 0.34, 0.36, 0.52, 0.82, 0.22, 0));
      inner.add(mesh(GEO.box, dark, 0.42, 0.22, 0.12, 0, -0.25, 0.8));
      const visor = mesh(GEO.box, dark, 1.04, 0.44, 0.32, 0, 0.24, 0.68);
      visor.castShadow = false;
      inner.add(visor);
      const eye = mesh(
        GEO.sphere,
        std(0xfef08a, { emissive: 0xfef08a, emissiveIntensity: 1.55 }),
        0.18,
        0.18,
        0.12,
        0,
        0.24,
        0.87
      );
      eye.castShadow = false;
      parts.eye = eye;
      inner.add(eye);
      const footL = mesh(GEO.box, dark, 0.34, 0.16, 0.46, -0.32, -0.85, 0.08);
      const footR = mesh(GEO.box, dark, 0.34, 0.16, 0.46, 0.32, -0.85, 0.08);
      parts.footL = footL;
      parts.footR = footR;
      inner.add(footL, footR);
      break;
    }
  }

  // Diegetic HP bar (sprites always face the camera)
  const width = Math.max(1.7, e.radius * 1.9);
  const hpRoot = new THREE.Group();
  const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x060b16, opacity: 0.85, transparent: true, depthTest: false }));
  bg.scale.set(width + 0.12, 0.3, 1);
  bg.renderOrder = 20;
  const fill = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xff4d6d, depthTest: false }));
  fill.center.set(0, 0.5);
  fill.scale.set(width, 0.18, 1);
  fill.renderOrder = 21;
  hpRoot.add(bg, fill);
  hpRoot.position.y = e.height - e.restY + 0.75;
  hpRoot.visible = false;
  group.add(hpRoot);

  // Stagger stars
  const stars = new THREE.Group();
  const starMat = glowMat(0xffd166);
  for (let i = 0; i < 3; i++) {
    const s = mesh(GEO.oct, starMat, 0.15, 0.15, 0.15);
    s.castShadow = false;
    const a = (i * Math.PI * 2) / 3;
    s.position.set(Math.cos(a) * 0.75, 0, Math.sin(a) * 0.75);
    stars.add(s);
  }
  stars.position.y = e.height - e.restY + 0.3;
  stars.visible = false;
  group.add(stars);
  parts.stars = stars;

  return finish(group, inner, false, flash, parts, e.height);
}
