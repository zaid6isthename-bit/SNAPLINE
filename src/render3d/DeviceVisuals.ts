import * as THREE from 'three';
import type { ArenaDevice } from '@/core/types';
import { makeBeltTexture } from '@/render3d/textures';

export interface DeviceVisual {
  id: string;
  group: THREE.Group;
  update: (d: ArenaDevice | undefined, simTime: number, dt: number) => void;
}

const GEO = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 28),
  oct: new THREE.CylinderGeometry(1, 1, 1, 8),
  sphere: new THREE.SphereGeometry(1, 16, 12),
  torus: new THREE.TorusGeometry(1, 0.09, 8, 36),
  ring: new THREE.RingGeometry(0.9, 1, 48).rotateX(-Math.PI / 2),
  plane: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
};

function std(color: number, rough = 0.6, metal = 0, emissive = 0, emissiveIntensity = 1) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: rough,
    metalness: metal,
    emissive,
    emissiveIntensity,
  });
}

function glow(color: number, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function add(parent: THREE.Object3D, mesh: THREE.Mesh, castShadow = true): THREE.Mesh {
  mesh.castShadow = castShadow;
  parent.add(mesh);
  return mesh;
}

export function buildDeviceVisual(d: ArenaDevice): DeviceVisual {
  const group = new THREE.Group();
  group.position.set(d.x, 0, d.z);

  if (d.kind === 'spring_pad') {
    const base = add(group, new THREE.Mesh(GEO.oct, std(0x0f172a, 0.5, 0.55)), true);
    base.scale.set(d.radius * 1.04, 0.22, d.radius * 1.04);
    base.position.y = 0.11;

    const rim = add(group, new THREE.Mesh(GEO.torus, std(0x475569, 0.35, 0.7)), false);
    rim.rotation.x = Math.PI / 2;
    rim.scale.set(d.radius * 0.94, d.radius * 0.94, 1);
    rim.position.y = 0.22;

    const piston = add(group, new THREE.Mesh(GEO.cyl, std(0x94a3b8, 0.3, 0.8)), true);
    piston.scale.set(d.radius * 0.28, 0.25, d.radius * 0.28);
    piston.position.y = 0.2;

    const pad = add(group, new THREE.Mesh(GEO.cyl, std(0xffb020, 0.36, 0.35, 0xffb020, 0.28)), true);
    pad.scale.set(d.radius * 0.8, 0.16, d.radius * 0.8);
    pad.position.y = 0.32;

    const centerCap = add(group, new THREE.Mesh(GEO.cyl, std(0x1e293b, 0.4, 0.6)), false);
    centerCap.scale.set(d.radius * 0.32, 0.06, d.radius * 0.32);
    centerCap.position.y = 0.42;

    const ring = add(group, new THREE.Mesh(GEO.torus, std(0xfff3c4, 0.35, 0.2, 0xffb020, 0.95)), false);
    ring.rotation.x = Math.PI / 2;
    ring.scale.set(d.radius * 0.86, d.radius * 0.86, 1);
    ring.position.y = 0.26;
    return {
      id: d.id,
      group,
      update: (dev, simTime) => {
        const bounce = dev && dev.cooldown > 0 ? Math.sin((dev.cooldown / 0.38) * Math.PI) * 0.9 : 0;
        pad.position.y = 0.32 + bounce;
        centerCap.position.y = 0.42 + bounce;
        piston.scale.y = 0.25 + bounce;
        piston.position.y = 0.18 + bounce * 0.5;
        ring.scale.setScalar(d.radius * (0.8 + Math.sin(simTime * 5) * 0.05));
      },
    };
  }

  if (d.kind === 'fan') {
    const dx = d.dirX ?? 1;
    const dz = d.dirZ ?? 0;
    const base = add(group, new THREE.Mesh(GEO.oct, std(0x1e293b, 0.45, 0.6)));
    base.scale.set(1.78, 0.52, 1.78);
    base.position.y = 0.26;

    const well = add(group, new THREE.Mesh(GEO.cyl, std(0x090f1d, 0.7, 0.3)), false);
    well.scale.set(1.42, 0.1, 1.42);
    well.position.y = 0.5;

    // 4 protective intake struts
    const strutMat = std(0x475569, 0.35, 0.7);
    for (let i = 0; i < 2; i++) {
      const strut = add(group, new THREE.Mesh(GEO.box, strutMat), false);
      strut.scale.set(3.0, 0.08, 0.12);
      strut.position.y = 0.56;
      strut.rotation.y = (i * Math.PI) / 2;
    }

    const rim = add(group, new THREE.Mesh(GEO.torus, std(0x38bdf8, 0.3, 0.45, 0x38bdf8, 0.8)), false);
    rim.rotation.x = Math.PI / 2;
    rim.scale.set(1.58, 1.58, 1);
    rim.position.y = 0.64;

    const blades = new THREE.Group();
    blades.position.y = 0.64;
    const hub = add(blades, new THREE.Mesh(GEO.sphere, std(0x94a3b8, 0.28, 0.75)), false);
    hub.scale.set(0.32, 0.22, 0.32);
    const bladeMat = std(0xe2e8f0, 0.32, 0.35);
    for (let i = 0; i < 4; i++) {
      const b = add(blades, new THREE.Mesh(GEO.box, bladeMat), false);
      b.scale.set(1.32, 0.05, 0.3);
      const a = (i * Math.PI) / 2;
      b.rotation.set(0.22, a, 0);
      b.position.set(Math.cos(a) * 0.62, 0, -Math.sin(a) * 0.62);
    }
    group.add(blades);

    // Wind streaks drifting along the fan direction
    const streakMat = new THREE.MeshBasicMaterial({
      color: 0x7af4ff,
      transparent: true,
      opacity: 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const streaks = new THREE.InstancedMesh(GEO.box, streakMat, 14);
    streaks.frustumCulled = false;
    group.add(streaks);
    const dummy = new THREE.Object3D();
    const yaw = Math.atan2(dx, dz);

    return {
      id: d.id,
      group,
      update: (_dev, simTime) => {
        blades.rotation.y = simTime * 14;
        for (let i = 0; i < 14; i++) {
          const phase = (simTime * 1.3 + i / 14) % 1;
          const along = 1.8 + phase * d.radius * 1.65;
          const perp = ((i % 5) - 2) * 0.95;
          dummy.position.set(dx * along - dz * perp, 0.7 + (i % 3) * 0.75, dz * along + dx * perp);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(0.07, 0.07, 1.7 * Math.sin(phase * Math.PI));
          dummy.updateMatrix();
          streaks.setMatrixAt(i, dummy.matrix);
        }
        streaks.instanceMatrix.needsUpdate = true;
      },
    };
  }

  if (d.kind === 'magnet') {
    const base = add(group, new THREE.Mesh(GEO.oct, std(0x2e1065, 0.45, 0.55)));
    base.scale.set(1.78, 0.5, 1.78);
    base.position.y = 0.25;

    const coil = add(group, new THREE.Mesh(GEO.torus, std(0xd97706, 0.35, 0.8)), false);
    coil.rotation.x = Math.PI / 2;
    coil.scale.set(1.28, 1.28, 1.2);
    coil.position.y = 0.52;

    const cap = add(group, new THREE.Mesh(GEO.sphere, std(0xe9d5ff, 0.25, 0.2, 0xb86bff, 1.35)), false);
    cap.scale.set(0.76, 0.36, 0.76);
    cap.position.y = 0.54;

    const rings: THREE.Mesh[] = [];
    for (let i = 0; i < 2; i++) {
      const r = add(group, new THREE.Mesh(GEO.ring, glow(0xb86bff, 0.55)), false);
      r.position.y = 0.07 + i * 0.01;
      rings.push(r);
    }
    return {
      id: d.id,
      group,
      update: (_dev, simTime) => {
        for (let i = 0; i < rings.length; i++) {
          const frac = 1 - ((simTime * 0.9 + i * 0.5) % 1);
          rings[i].scale.setScalar(1.6 + frac * (d.radius - 1.6));
          (rings[i].material as THREE.MeshBasicMaterial).opacity = (1 - frac) * 0.52;
        }
      },
    };
  }

  if (d.kind === 'conveyor') {
    const w = d.width ?? 4.4;
    const depth = d.depth ?? 13;
    const dx = d.dirX ?? 0;
    const dz = d.dirZ ?? -1;
    const body = add(group, new THREE.Mesh(GEO.box, std(0x0f172a, 0.55, 0.5)));
    body.scale.set(w, 0.2, depth);
    body.position.y = 0.1;

    const along = Math.abs(dx) > Math.abs(dz) ? w : depth;
    const across = Math.abs(dx) > Math.abs(dz) ? depth : w;
    const horiz = Math.abs(dx) > Math.abs(dz);
    const railMat = std(0x475569, 0.35, 0.7);

    // Side guard rails
    for (const s of [-1, 1]) {
      const rail = add(group, new THREE.Mesh(GEO.box, railMat), true);
      if (horiz) {
        rail.scale.set(w, 0.26, 0.22);
        rail.position.set(0, 0.18, s * (depth / 2 - 0.11));
      } else {
        rail.scale.set(0.22, 0.26, depth);
        rail.position.set(s * (w / 2 - 0.11), 0.18, 0);
      }
    }

    const tex = makeBeltTexture('#18E6FF');
    tex.repeat.set(across / 2.4, along / 2.4);
    const belt = add(
      group,
      new THREE.Mesh(GEO.plane, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, metalness: 0.15 })),
      false
    );
    belt.receiveShadow = true;
    belt.scale.set(across - 0.32, 1, along);
    belt.position.y = 0.21;
    if (dz > 0.5) belt.rotation.y = Math.PI;
    else if (dx > 0.5) belt.rotation.y = -Math.PI / 2;
    else if (dx < -0.5) belt.rotation.y = Math.PI / 2;

    return {
      id: d.id,
      group,
      update: (_dev, _simTime, dt) => {
        tex.offset.y = (tex.offset.y - dt * 1.5) % 1;
      },
    };
  }

  if (d.kind === 'shock_pad') {
    const base = add(group, new THREE.Mesh(GEO.oct, std(0x0f172a, 0.5, 0.5)), false);
    base.scale.set(d.radius * 1.05, 0.1, d.radius * 1.05);
    base.position.y = 0.05;

    const mat = std(0x0ea5e9, 0.35, 0.35, 0x38bdf8, 0.35);
    const pad = add(group, new THREE.Mesh(GEO.cyl, mat), false);
    pad.scale.set(d.radius * 0.88, 0.1, d.radius * 0.88);
    pad.position.y = 0.08;

    // 4 corner insulator posts
    const postMat = std(0x475569, 0.35, 0.7);
    const tipMat = std(0x7af4ff, 0.2, 0, 0x18e6ff, 1.3);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const px = Math.cos(a) * d.radius * 0.92;
      const pz = Math.sin(a) * d.radius * 0.92;
      const post = add(group, new THREE.Mesh(GEO.cyl, postMat), true);
      post.scale.set(0.16, 0.36, 0.16);
      post.position.set(px, 0.18, pz);
      const tip = add(group, new THREE.Mesh(GEO.sphere, tipMat), false);
      tip.scale.setScalar(0.14);
      tip.position.set(px, 0.38, pz);
    }

    const ring = add(group, new THREE.Mesh(GEO.ring, glow(0x7af4ff, 0.65)), false);
    ring.position.y = 0.15;
    ring.scale.setScalar(d.radius);
    return {
      id: d.id,
      group,
      update: (_dev, simTime) => {
        const active = (simTime * 0.45) % 1 > 0.68;
        mat.emissiveIntensity = active ? 1.65 + Math.sin(simTime * 40) * 0.5 : 0.28;
        (ring.material as THREE.MeshBasicMaterial).opacity = active ? 0.95 : 0.3;
      },
    };
  }

  // target_zone
  const disc = add(
    group,
    new THREE.Mesh(
      GEO.cyl,
      new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      })
    ),
    false
  );
  disc.scale.set(d.radius, 0.06, d.radius);
  disc.position.y = 0.05;
  const outer = add(group, new THREE.Mesh(GEO.ring, glow(0x34d399, 0.95)), false);
  outer.position.y = 0.12;
  outer.scale.setScalar(d.radius);
  const inner = add(group, new THREE.Mesh(GEO.ring, glow(0xa7f3d0, 0.7)), false);
  inner.position.y = 0.13;
  return {
    id: d.id,
    group,
    update: (_dev, simTime) => {
      inner.scale.setScalar(d.radius * (0.55 + Math.sin(simTime * 4) * 0.1));
    },
  };
}
