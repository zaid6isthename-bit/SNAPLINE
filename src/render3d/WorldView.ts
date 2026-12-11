import * as THREE from 'three';
import { PHYSICS } from '@/config/constants';
import type {
  ArenaConfig,
  ArenaDevice,
  Entity,
  TetherInstance,
  TetherTypeId,
} from '@/core/types';
import { buildDeviceVisual, type DeviceVisual } from '@/render3d/DeviceVisuals';
import { Effects } from '@/render3d/Effects';
import { buildEntityVisual, type EntityVisual } from '@/render3d/EntityVisuals';
import { getAnchorY, TetherPreview, TetherVisual } from '@/render3d/TetherVisuals';
import {
  getDeckBumpTexture,
  makeBarrierTexture,
  makeDeckTexture,
  makeSkyTexture,
} from '@/render3d/textures';
import type { CameraState } from '@/systems/CameraController';

export interface ViewFrame {
  dt: number;
  simTime: number;
  entities: Entity[];
  tethers: readonly TetherInstance[];
  devices: ArenaDevice[];
  hoveredId: number | null;
  selectedId: number | null;
  preview: {
    source: Entity;
    target: Entity | null;
    gx: number;
    gy: number;
    gz: number;
    typeId: TetherTypeId;
    valid: boolean;
  } | null;
  padReticle: {
    x: number;
    z: number;
    lockedEntity: Entity | null;
    colorHex: number;
    valid: boolean;
  } | null;
  activeTetherColorHex: number;
  camera: CameraState;
  skinId: string;
  tutorial: { a: Entity; b: Entity } | null;
}

export interface PickRay {
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
}

const RING_GEO = new THREE.RingGeometry(0.84, 1, 48).rotateX(-Math.PI / 2);

export class WorldView {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;
  public readonly effects: Effects;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly visuals = new Map<number, EntityVisual>();
  private readonly extraRings = new Map<number, { locked?: THREE.Mesh; tether?: THREE.Mesh }>();
  private readonly tetherVisuals = new Map<number, TetherVisual>();
  private readonly byId = new Map<number, Entity>();
  private deviceVisuals: DeviceVisual[] = [];
  private arenaGroup: THREE.Group | null = null;
  private readonly preview = new TetherPreview();
  private readonly tutorialArc = new TetherPreview();
  private readonly playerRing: THREE.Mesh;
  private readonly hoverRing: THREE.Mesh;
  private readonly selectRing: THREE.Mesh;
  private readonly padReticleGroup: THREE.Group;
  private readonly padReticleMat: THREE.MeshBasicMaterial;
  private readonly padReticleBrackets: THREE.Group[] = [];
  private readonly padReticleMarker: THREE.Mesh;
  private readonly padReticleDot: THREE.Mesh;
  private readonly hemi: THREE.HemisphereLight;
  private readonly sun: THREE.DirectionalLight;
  private readonly rim: THREE.DirectionalLight;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly resizeObserver: ResizeObserver;
  private frameCounter = 0;
  private arena: ArenaConfig | null = null;
  private readonly rayOut: PickRay = { ox: 0, oy: 0, oz: 0, dx: 0, dy: -1, dz: 0 };
  private readonly groundOut = { x: 0, y: 0, z: 0 };

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmrem.compileEquirectangularShader();
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.5, 900);
    this.camera.position.set(0, 30, 34);
    this.camera.lookAt(0, 0, 0);

    // Lighting: soft sky fill + warm key light with shadows + cool rim
    this.hemi = new THREE.HemisphereLight(0xd6e6ff, 0x1a2440, 1.55);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.7);
    this.sun.position.set(-24, 42, 20);
    this.sun.castShadow = true;
    const mapSize = coarse ? 1536 : 2048;
    this.sun.shadow.mapSize.set(mapSize, mapSize);
    this.sun.shadow.camera.left = -34;
    this.sun.shadow.camera.right = 34;
    this.sun.shadow.camera.top = 34;
    this.sun.shadow.camera.bottom = -34;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 130;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sun, this.sun.target);
    this.rim = new THREE.DirectionalLight(0x7af4ff, 0.85);
    this.rim.position.set(26, 18, -30);
    this.scene.add(this.rim);

    this.effects = new Effects(this.scene);
    this.scene.add(this.preview.mesh, this.tutorialArc.mesh);

    const ringMat = (color: number, opacity: number) =>
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
    this.playerRing = new THREE.Mesh(RING_GEO, ringMat(0x18e6ff, 0.75));
    this.hoverRing = new THREE.Mesh(RING_GEO, ringMat(0x7af4ff, 0.9));
    this.selectRing = new THREE.Mesh(RING_GEO, ringMat(0x18e6ff, 0.95));
    this.playerRing.visible = false;
    this.hoverRing.visible = false;
    this.selectRing.visible = false;
    this.scene.add(this.playerRing, this.hoverRing, this.selectRing);

    // Mechanical 3D gamepad aiming reticle (4 industrial corner brackets + floating lock chevron)
    this.padReticleGroup = new THREE.Group();
    this.padReticleMat = new THREE.MeshBasicMaterial({
      color: 0xffb020,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const armLong = new THREE.PlaneGeometry(0.62, 0.18).rotateX(-Math.PI / 2);
    const armShort = new THREE.PlaneGeometry(0.18, 0.62).rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const corner = new THREE.Group();
      const a1 = new THREE.Mesh(armLong, this.padReticleMat);
      a1.position.set(-0.22, 0, 0);
      const a2 = new THREE.Mesh(armShort, this.padReticleMat);
      a2.position.set(0, 0, -0.22);
      corner.add(a1, a2);
      corner.rotation.y = (i * Math.PI) / 2;
      this.padReticleBrackets.push(corner);
      this.padReticleGroup.add(corner);
    }
    this.padReticleDot = new THREE.Mesh(
      new THREE.CircleGeometry(0.22, 16).rotateX(-Math.PI / 2),
      this.padReticleMat
    );
    this.padReticleMarker = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.34, 0),
      this.padReticleMat
    );
    this.padReticleMarker.visible = false;
    this.padReticleGroup.add(this.padReticleDot, this.padReticleMarker);
    this.padReticleGroup.visible = false;
    this.scene.add(this.padReticleGroup);

    this.resizeObserver = new ResizeObserver(() => this.resize(container));
    this.resizeObserver.observe(container);
    this.resize(container);
  }

  private resize(container: HTMLElement): void {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  public getAspect(): number {
    return this.camera.aspect;
  }

  public setArena(arena: ArenaConfig): void {
    this.arena = arena;
    if (this.arenaGroup) {
      this.scene.remove(this.arenaGroup);
      const bumpTex = getDeckBumpTexture();
      this.arenaGroup.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          const mat = m.material as THREE.MeshStandardMaterial;
          if (mat.map && mat.map !== bumpTex) mat.map.dispose();
          mat.dispose();
        }
      });
    }
    this.updateEnvironment(arena);

    const g = new THREE.Group();
    this.arenaGroup = g;
    const half = PHYSICS.ARENA_HALF_SIZE;
    const wallT = PHYSICS.WALL_THICKNESS;
    const wallH = 2.6;

    // Tune rim & hemisphere fill to match arena palette
    this.rim.color.setHex(arena.accentHex);
    this.hemi.color.set(arena.skyBottom);
    this.hemi.color.lerp(new THREE.Color(0xdbeafe), 0.65);

    // Sky dome
    const skyMid = arena.skyMid ?? '#000000';
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(430, 32, 20),
      new THREE.MeshBasicMaterial({
        map: makeSkyTexture(arena),
        side: THREE.BackSide,
        fog: false,
        depthWrite: false,
      })
    );
    sky.renderOrder = -10;
    g.add(sky);
    this.scene.fog = new THREE.Fog(arena.fogHex, 90, 290);

    // Playable deck with bump-mapped modular seams & rivets
    const deck = new THREE.Mesh(
      new THREE.PlaneGeometry(half * 2, half * 2).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        map: makeDeckTexture(arena),
        bumpMap: getDeckBumpTexture(),
        bumpScale: 0.045,
        roughness: 0.72,
        metalness: 0.16,
      })
    );
    deck.receiveShadow = true;
    g.add(deck);

    // Floating slab body with tiered trim & underside structural ribs
    const slabSize = (half + wallT) * 2;
    const slabMat = new THREE.MeshStandardMaterial({
      color: arena.slabColor,
      roughness: 0.78,
      metalness: 0.22,
    });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(slabSize, 3.2, slabSize), slabMat);
    slab.position.y = -1.62;
    g.add(slab);

    // Lower stepped under-chassis
    const subSlab = new THREE.Mesh(
      new THREE.BoxGeometry(slabSize - 5, 1.8, slabSize - 5),
      new THREE.MeshStandardMaterial({ color: 0x0b1120, roughness: 0.8, metalness: 0.35 })
    );
    subSlab.position.y = -4.1;
    g.add(subSlab);

    // Underside stabilizer pods at the 4 corners
    const podGeo = new THREE.CylinderGeometry(2.2, 1.4, 2.2, 12);
    const podGlowMat = new THREE.MeshBasicMaterial({
      color: arena.accentHex,
      transparent: true,
      opacity: 0.75,
    });
    const podRingGeo = new THREE.TorusGeometry(1.75, 0.14, 8, 24).rotateX(Math.PI / 2);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = sx * (half - 3.5);
        const pz = sz * (half - 3.5);
        const pod = new THREE.Mesh(podGeo, slabMat);
        pod.position.set(px, -4.3, pz);
        g.add(pod);
        const ring = new THREE.Mesh(podRingGeo, podGlowMat);
        ring.position.set(px, -5.2, pz);
        g.add(ring);
      }
    }

    // Low perimeter walls with glowing hazard cap & structural buttresses
    const wallMat = new THREE.MeshStandardMaterial({
      color: arena.wallColor,
      roughness: 0.52,
      metalness: 0.42,
    });
    const ribMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.45,
      metalness: 0.6,
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: arena.hazardHex,
      emissive: arena.hazardHex,
      emissiveIntensity: 0.95,
      roughness: 0.35,
    });
    const accentStripMat = new THREE.MeshStandardMaterial({
      color: arena.accentHex,
      emissive: arena.accentHex,
      emissiveIntensity: 1.15,
      roughness: 0.3,
    });
    const span = half * 2 + wallT * 2;
    const sides: [number, number, number, number][] = [
      [0, -half - wallT / 2, span, wallT],
      [0, half + wallT / 2, span, wallT],
      [-half - wallT / 2, 0, wallT, span],
      [half + wallT / 2, 0, wallT, span],
    ];
    for (const [x, z, sx, sz] of sides) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(sx, wallH, sz), wallMat);
      wall.position.set(x, wallH / 2, z);
      wall.castShadow = true;
      wall.receiveShadow = true;
      g.add(wall);

      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(sx > sz ? sx : 0.52, 0.16, sz > sx ? sz : 0.52),
        capMat
      );
      cap.position.set(
        sx > sz ? x : x - Math.sign(x) * (wallT / 2 - 0.26),
        wallH + 0.08,
        sz > sx ? z : z - Math.sign(z) * (wallT / 2 - 0.26)
      );
      g.add(cap);

      // Inner accent light strip along wall mid-height
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(sx > sz ? sx - 4 : 0.12, 0.14, sz > sx ? sz - 4 : 0.12),
        accentStripMat
      );
      strip.position.set(
        sx > sz ? x : x - Math.sign(x) * (wallT / 2 + 0.02),
        1.35,
        sz > sx ? z : z - Math.sign(z) * (wallT / 2 + 0.02)
      );
      g.add(strip);

      // Structural wall buttresses / ribs
      const horizontal = sx > sz;
      for (let t = -16; t <= 16; t += 8) {
        const rib = new THREE.Mesh(
          new THREE.BoxGeometry(horizontal ? 0.9 : wallT + 0.36, wallH + 0.22, horizontal ? wallT + 0.36 : 0.9),
          ribMat
        );
        rib.position.set(horizontal ? t : x, (wallH + 0.22) / 2, horizontal ? z : t);
        rib.castShadow = true;
        g.add(rib);
      }
    }

    // Detailed corner pylons
    const postBaseGeo = new THREE.CylinderGeometry(1.75, 1.95, 0.9, 8);
    const postGeo = new THREE.CylinderGeometry(1.25, 1.45, 3.6, 12);
    const postRingGeo = new THREE.TorusGeometry(1.38, 0.12, 8, 24).rotateX(Math.PI / 2);
    const postCapGeo = new THREE.SphereGeometry(0.75, 18, 14);
    const postCapMat = new THREE.MeshBasicMaterial({ color: arena.accentHex });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = sx * (half + wallT / 2);
        const pz = sz * (half + wallT / 2);
        const base = new THREE.Mesh(postBaseGeo, ribMat);
        base.position.set(px, 0.45, pz);
        base.castShadow = true;
        g.add(base);

        const post = new THREE.Mesh(postGeo, wallMat);
        post.position.set(px, 2.0, pz);
        post.castShadow = true;
        g.add(post);

        const collar = new THREE.Mesh(postRingGeo, accentStripMat);
        collar.position.set(px, 3.25, pz);
        g.add(collar);

        const cap = new THREE.Mesh(postCapGeo, postCapMat);
        cap.position.set(px, 4.15, pz);
        g.add(cap);
      }
    }

    // Faint holographic containment field above the low walls
    const barrierTex = makeBarrierTexture();
    barrierTex.repeat.set(14, 1);
    const barrierMat = new THREE.MeshBasicMaterial({
      map: barrierTex,
      color: arena.accentHex,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const barrierH = 15;
    const barrierGeo = new THREE.PlaneGeometry(half * 2, barrierH);
    const barrierDefs: [number, number, number][] = [
      [0, -half, 0],
      [0, half, Math.PI],
      [-half, 0, Math.PI / 2],
      [half, 0, -Math.PI / 2],
    ];
    for (const [x, z, ry] of barrierDefs) {
      const b = new THREE.Mesh(barrierGeo, barrierMat);
      b.position.set(x, wallH + barrierH / 2, z);
      b.rotation.y = ry;
      g.add(b);
    }

    this.buildBackdrop(g, arena);

    this.scene.add(g);
    this.effects.setAccent(arena.accentHex);
  }

  private updateEnvironment(arena: ArenaConfig): void {
    if (this.envRT) {
      this.envRT.dispose();
      this.envRT = null;
    }
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(arena.skyMid ?? '#000000');
    const topLight = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 30),
      new THREE.MeshBasicMaterial({ color: 0xfff4e0, side: THREE.DoubleSide })
    );
    topLight.position.set(-12, 16, 10);
    topLight.lookAt(0, 0, 0);
    const accentCard = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 14),
      new THREE.MeshBasicMaterial({ color: arena.accentHex as any, side: THREE.DoubleSide })
    );
    accentCard.position.set(16, 4, -16);
    accentCard.lookAt(0, 0, 0);
    const floorBounce = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshBasicMaterial({ color: arena.slabColor as any, side: THREE.DoubleSide })
    );
    floorBounce.position.set(0, -14, 0);
    floorBounce.lookAt(0, 0, 0);
    envScene.add(topLight, accentCard, floorBounce);
    this.envRT = this.pmrem.fromScene(envScene, 0.04);
    this.scene.environment = this.envRT.texture;
    topLight.geometry.dispose();
    (topLight.material as THREE.Material).dispose();
    accentCard.geometry.dispose();
    (accentCard.material as THREE.Material).dispose();
    floorBounce.geometry.dispose();
    (floorBounce.material as THREE.Material).dispose();
  }

  private buildBackdrop(g: THREE.Group, arena: ArenaConfig): void {
    const structMat = new THREE.MeshStandardMaterial({
      color: arena.slabColor,
      roughness: 0.85,
      metalness: 0.25,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x0b1120,
      roughness: 0.7,
      metalness: 0.4,
    });
    const glowMat = new THREE.MeshBasicMaterial({
      color: arena.accentHex,
      transparent: true,
      opacity: 0.72,
    });
    const hazardMat = new THREE.MeshBasicMaterial({
      color: arena.hazardHex,
      transparent: true,
      opacity: 0.85,
    });

    // Distant skyline ring outside the floating arena
    const count = 18;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + 0.14;
      const dist = 68 + (i % 3) * 18;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      const h = 24 + ((i * 17) % 34);
      const w = 5 + (i % 3) * 2.5;

      const tower = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), i % 2 === 0 ? structMat : darkMat);
      tower.position.set(x, -28 + h / 2, z);
      tower.rotation.y = -angle;
      g.add(tower);

      // Glowing beacon or window strip near top
      const beacon = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.85, 0.55, w * 0.85),
        i % 3 === 0 ? hazardMat : glowMat
      );
      beacon.position.set(x, -28 + h - 2.2, z);
      beacon.rotation.y = -angle;
      g.add(beacon);

      // Arena-specific silhouettes
      if ((arena.id === 'construction' || arena.id === 'pressure_cooker' || arena.id === 'pendulum_promenade') && i % 4 === 0) {
        // Distant crane boom
        const boom = new THREE.Mesh(new THREE.BoxGeometry(22, 1.1, 1.2), darkMat);
        boom.position.set(x, -28 + h + 1.2, z);
        boom.rotation.y = -angle + 0.6;
        g.add(boom);
        const tipLight = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 6), hazardMat);
        tipLight.position.set(
          x + Math.cos(-angle + 0.6) * 10,
          -28 + h + 1.8,
          z - Math.sin(-angle + 0.6) * 10
        );
        g.add(tipLight);
      } else if ((arena.id === 'neon_lab' || arena.id === 'magnet_ball_pit' || arena.id === 'shatter_bridge_archipelago') && i % 3 === 1) {
        // Floating energy ring around select towers
        const halo = new THREE.Mesh(
          new THREE.TorusGeometry(w * 0.9, 0.18, 6, 20).rotateX(Math.PI / 2),
          glowMat
        );
        halo.position.set(x, -28 + h * 0.72, z);
        g.add(halo);
      } else if ((arena.id === 'scrapyard' || arena.id === 'kinetic_spire') && i % 4 === 2) {
        // Industrial smokestack pipe
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 10, 10), darkMat);
        pipe.position.set(x, -28 + h + 5, z);
        g.add(pipe);
      }
    }
  }

  public setDevices(devices: ArenaDevice[]): void {
    for (const dv of this.deviceVisuals) {
      this.scene.remove(dv.group);
    }
    this.deviceVisuals = devices.map((d) => {
      const dv = buildDeviceVisual(d);
      this.scene.add(dv.group);
      return dv;
    });
  }

  public addEntity(e: Entity, skinId: string): void {
    const v = buildEntityVisual(e, e.remoteSkinId ?? skinId);
    this.visuals.set(e.id, v);
    this.scene.add(v.group);
    v.group.position.set(e.x, e.y, e.z);
    if (e.tetherLocked) {
      const ring = new THREE.Mesh(
        RING_GEO,
        new THREE.MeshBasicMaterial({
          color: 0xffb020,
          transparent: true,
          opacity: 0.7,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      v.group.add(ring);
      this.extraRings.set(e.id, { locked: ring });
    }
  }

  public removeEntity(e: Entity): void {
    const v = this.visuals.get(e.id);
    if (!v) return;
    this.scene.remove(v.group);
    for (const f of v.flash) f.mat.dispose();
    v.hpBar?.fill.material.dispose();
    this.visuals.delete(e.id);
    const extra = this.extraRings.get(e.id);
    if (extra) {
      extra.locked?.material && (extra.locked.material as THREE.Material).dispose();
      extra.tether?.material && (extra.tether.material as THREE.Material).dispose();
      this.extraRings.delete(e.id);
    }
  }

  public clearEntities(): void {
    this.visuals.forEach((v) => {
      this.scene.remove(v.group);
      for (const f of v.flash) f.mat.dispose();
    });
    this.visuals.clear();
    this.extraRings.clear();
  }

  public frame(f: ViewFrame): void {
    this.frameCounter++;

    // Camera rig
    const c = f.camera;
    if (Math.abs(this.camera.fov - c.fov) > 0.01) {
      this.camera.fov = c.fov;
      this.camera.updateProjectionMatrix();
    }
    const cp = Math.cos(c.pitch);
    this.camera.position.set(
      c.fx + Math.sin(c.azimuth) * cp * c.distance + c.shakeX,
      c.fy + Math.sin(c.pitch) * c.distance,
      c.fz + Math.cos(c.azimuth) * cp * c.distance + c.shakeZ
    );
    this.camera.lookAt(c.fx + c.shakeX, c.fy, c.fz + c.shakeZ);
    this.camera.updateMatrixWorld();

    this.byId.clear();
    for (const e of f.entities) this.byId.set(e.id, e);

    this.syncEntities(f);
    this.syncTethers(f);

    if (f.preview) {
      this.preview.update(
        f.preview.source,
        f.preview.target,
        f.preview.gx,
        f.preview.gy,
        f.preview.gz,
        f.preview.typeId,
        f.preview.valid,
        f.simTime
      );
    } else {
      this.preview.hide();
    }

    // Diegetic first-time hint: marching arc between two suggested objects
    if (f.tutorial && !f.preview) {
      this.tutorialArc.update(f.tutorial.a, f.tutorial.b, 0, 0, 0, "standard", true, f.simTime);
    } else {
      this.tutorialArc.hide();
    }

    // Ground reticles
    const hovered = f.hoveredId !== null ? this.byId.get(f.hoveredId) : undefined;
    const selected = f.selectedId !== null ? this.byId.get(f.selectedId) : undefined;
    const player = f.entities.find((e) => e.category === 'player' && !e.isRemote);
    this.playerRing.visible = !!player;
    if (player) {
      this.playerRing.position.set(player.x, 0.07, player.z);
      this.playerRing.scale.setScalar(1.5);
    }
    this.hoverRing.visible = !!hovered && hovered.id !== f.selectedId;
    if (hovered) {
      this.hoverRing.position.set(hovered.x, 0.08, hovered.z);
      this.hoverRing.scale.setScalar(hovered.radius * 1.55);
      (this.hoverRing.material as THREE.MeshBasicMaterial).color.setHex(
        hovered.tetherLocked ? 0xf23e5c : f.activeTetherColorHex
      );
    }
    this.selectRing.visible = !!selected;
    if (selected) {
      this.selectRing.position.set(selected.x, 0.09, selected.z);
      this.selectRing.scale.setScalar(selected.radius * 1.72 * (1.08 + Math.sin(f.simTime * 10) * 0.09));
      (this.selectRing.material as THREE.MeshBasicMaterial).color.setHex(f.activeTetherColorHex);
    }

    // 3D gamepad magnetic lock-on reticle
    if (f.padReticle) {
      this.padReticleGroup.visible = true;
      const locked = f.padReticle.lockedEntity;
      const rx = locked ? locked.x : f.padReticle.x;
      const rz = locked ? locked.z : f.padReticle.z;
      this.padReticleGroup.position.set(rx, 0.13, rz);
      this.padReticleGroup.rotation.y = locked ? f.simTime * 1.65 : Math.PI * 0.25;
      const col = !f.padReticle.valid
        ? 0xf23e5c
        : locked
          ? f.padReticle.colorHex
          : 0xffb020;
      this.padReticleMat.color.setHex(col);
      const spread = locked
        ? locked.radius * 1.35 + Math.sin(f.simTime * 12) * 0.1
        : 0.92;
      const offsets: [number, number][] = [
        [1, 1],
        [1, -1],
        [-1, -1],
        [-1, 1],
      ];
      for (let i = 0; i < 4; i++) {
        this.padReticleBrackets[i].position.set(offsets[i][0] * spread, 0, offsets[i][1] * spread);
      }
      this.padReticleDot.visible = !locked;
      this.padReticleMarker.visible = !!locked;
      if (locked) {
        const topY = locked.y + Math.max(locked.height * 0.65, locked.radius) + 0.95 + Math.sin(f.simTime * 7) * 0.18;
        this.padReticleMarker.position.set(0, topY, 0);
        this.padReticleMarker.rotation.y = -f.simTime * 3.5;
      }
    } else {
      this.padReticleGroup.visible = false;
    }

    // Devices
    for (const dv of this.deviceVisuals) {
      dv.update(f.devices.find((d) => d.id === dv.id), f.simTime, f.dt);
    }

    this.effects.update(f.dt, f.simTime);
    const h = this.renderer.domElement.height;
    this.effects.setPointScale(h / (2 * Math.tan((this.camera.fov * Math.PI) / 360)));
    this.renderer.render(this.scene, this.camera);
  }

  private syncEntities(f: ViewFrame): void {
    const tethered = new Set<number>();
    for (const t of f.tethers) {
      tethered.add(t.entityAId);
      tethered.add(t.entityBId);
    }

    for (const e of f.entities) {
      const v = this.visuals.get(e.id);
      if (!v) continue;
      v.group.position.set(e.x, e.y, e.z);
      const s = e.squash;
      v.group.scale.set(1 - s * 0.18, 1 + s * 0.3, 1 - s * 0.18);

      if (v.freeRotation) {
        const q = e.body.rotation();
        v.inner.quaternion.set(q.x, q.y, q.z, q.w);
      } else {
        const speed = Math.sqrt(e.vx * e.vx + e.vz * e.vz);
        const lean = Math.min(0.32, speed * 0.02);
        let yaw = e.facingAngle ?? 0;
        let wobble = 0;
        if (e.aiState === 'LAUNCHED') yaw += f.simTime * 9;
        else if (e.aiState === 'STAGGER') wobble = Math.sin(f.simTime * 22) * 0.22;
        v.inner.rotation.set(lean + wobble, yaw, wobble * 0.6, 'YXZ');

        const stride = Math.sin(e.walkPhase ?? 0) * 0.24 * Math.min(1, speed / 5);
        if (v.parts.footL) v.parts.footL.position.z = 0.06 + stride;
        if (v.parts.footR) v.parts.footR.position.z = 0.06 - stride;
      }

      // Hit flash / fuse blink
      const fuse = (e.fuseTimer ?? 0) > 0;
      for (const fl of v.flash) {
        if (fuse) {
          fl.mat.emissive.setHex(Math.sin(f.simTime * 38) > 0 ? 0xffb020 : 0xff4d6d);
          fl.mat.emissiveIntensity = 0.85;
        } else if (e.hitFlash > 0.02) {
          fl.mat.emissive.setHex(0xffffff);
          fl.mat.emissiveIntensity = e.hitFlash * 0.8;
        } else {
          fl.mat.emissive.setHex(fl.base);
          fl.mat.emissiveIntensity = fl.intensity;
        }
      }

      // Kind-specific animation
      if (e.category === 'player') {
        v.parts.spool.rotation.z = e.spoolAngle ?? 0;
        v.group.visible = !((e.invulnTimer ?? 0) > 0 && Math.floor(f.simTime * 18) % 2 === 0);
      } else if (e.category === 'enemy') {
        if (v.parts.blades) v.parts.blades.rotation.y = f.simTime * 30;
        if (v.parts.core) {
          const pulse = 0.4 + Math.abs(Math.sin(f.simTime * 9)) * 0.16;
          v.parts.core.scale.setScalar(pulse);
        }
        if (v.hpBar) {
          const show = e.hp < e.maxHp && e.hp > 0 && e.maxHp < 9000;
          v.hpBar.root.visible = show;
          if (show) {
            const ratio = Math.max(0, Math.min(1, e.hp / e.maxHp));
            v.hpBar.fill.scale.x = Math.max(0.001, v.hpBar.width * ratio);
            v.hpBar.fill.position.x = -v.hpBar.width * 0.5;
            (v.hpBar.fill.material as THREE.SpriteMaterial).color.setHex(
              ratio > 0.45 ? 0xff4d6d : 0xffb020
            );
          }
        }
        if (v.parts.stars) {
          const staggered = e.aiState === 'STAGGER';
          v.parts.stars.visible = staggered;
          if (staggered) v.parts.stars.rotation.y = f.simTime * 7;
        }
      } else {
        if (v.parts.spark) {
          v.parts.spark.visible = fuse || e.objectKind === 'tnt';
          v.parts.spark.scale.setScalar(fuse ? 0.2 + Math.sin(f.simTime * 50) * 0.06 : 0.1);
        }
        if (e.objectKind === 'rocket' && v.parts.body) {
          const dx = e.dirX ?? 1;
          const dy = e.dirY ?? 0;
          const dz = e.dirZ ?? 0;
          const dir = new THREE.Vector3(dx, dy, dz).normalize();
          v.parts.body.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
          if (v.parts.flame) {
            v.parts.flame.visible = !!e.rocketActive;
            v.parts.flame.scale.set(0.36, 1.1 + Math.sin(f.simTime * 60) * 0.35, 0.36);
          }
        }
        if (e.objectKind === 'balloon') {
          v.inner.position.y = Math.sin(f.simTime * 3 + e.id) * 0.12;
        }
        if (v.parts.halo) {
          v.parts.halo.scale.setScalar(0.7 + Math.sin(f.simTime * 5 + e.id) * 0.12);
        }
      }

      // Ground rings (tether-locked badge + tethered indicator)
      const extra = this.extraRings.get(e.id);
      if (extra?.locked) {
        extra.locked.position.y = 0.07 - e.y;
        extra.locked.scale.setScalar(e.radius * 1.55);
      }
      const wantTetherRing = tethered.has(e.id) && e.category !== 'player';
      if (extra) {
        if (wantTetherRing && !extra.tether) {
          extra.tether = new THREE.Mesh(
            RING_GEO,
            new THREE.MeshBasicMaterial({
              color: 0x18e6ff,
              transparent: true,
              opacity: 0.5,
              depthWrite: false,
              side: THREE.DoubleSide,
            })
          );
          v.group.add(extra.tether);
        }
        if (extra.tether) {
          extra.tether.visible = wantTetherRing;
          extra.tether.position.y = 0.06 - e.y;
          extra.tether.scale.setScalar(e.radius * 1.4);
        }
      }
    }
  }

  private syncTethers(f: ViewFrame): void {
    for (const t of f.tethers) {
      const a = this.byId.get(t.entityAId);
      const b = this.byId.get(t.entityBId);
      if (!a || !b) continue;
      let tv = this.tetherVisuals.get(t.id);
      if (!tv) {
        tv = new TetherVisual(t);
        this.scene.add(tv.group);
        this.tetherVisuals.set(t.id, tv);
      }
      tv.seenFrame = this.frameCounter;
      tv.update(t, a, b, f.simTime);
    }

    this.tetherVisuals.forEach((tv, id) => {
      if (tv.seenFrame !== this.frameCounter) {
        this.scene.remove(tv.group);
        tv.dispose();
        this.tetherVisuals.delete(id);
      }
    });
  }

  public getPickRay(nx: number, ny: number): PickRay {
    this.ndc.set(nx, ny);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const r = this.raycaster.ray;
    this.rayOut.ox = r.origin.x;
    this.rayOut.oy = r.origin.y;
    this.rayOut.oz = r.origin.z;
    this.rayOut.dx = r.direction.x;
    this.rayOut.dy = r.direction.y;
    this.rayOut.dz = r.direction.z;
    return this.rayOut;
  }

  /** Intersection of a screen ray with the arena ground plane (y = 0). */
  public groundPoint(nx: number, ny: number): { x: number; y: number; z: number } | null {
    const ray = this.getPickRay(nx, ny);
    if (ray.dy > -1e-4) return null;
    const t = -ray.oy / ray.dy;
    this.groundOut.x = ray.ox + ray.dx * t;
    this.groundOut.y = 0;
    this.groundOut.z = ray.oz + ray.dz * t;
    return this.groundOut;
  }

  public getAnchorY(e: Entity): number {
    return getAnchorY(e);
  }

  public getArena(): ArenaConfig | null {
    return this.arena;
  }

  public dispose(): void {
    this.resizeObserver.disconnect();
    this.tetherVisuals.forEach((tv) => tv.dispose());
    this.tetherVisuals.clear();
    if (this.envRT) {
      this.envRT.dispose();
      this.envRT = null;
    }
    this.pmrem.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
