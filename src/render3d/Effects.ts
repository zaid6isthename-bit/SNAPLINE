import * as THREE from 'three';

type ParticleKind = 'spark' | 'glow' | 'smoke' | 'debris';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  r: number;
  g: number;
  b: number;
  gravity: number;
  drag: number;
}

interface Debris {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  spin: number;
  size: number;
  life: number;
  maxLife: number;
}

interface Shockwave {
  active: boolean;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  maxRadius: number;
}

interface Callout {
  active: boolean;
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  texture: THREE.CanvasTexture;
  x: number;
  y: number;
  z: number;
  life: number;
  maxLife: number;
  scale: number;
}

const VERT = `
uniform float uScale;
attribute float pSize;
attribute float pAlpha;
attribute vec3 pColor;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vColor = pColor;
  vAlpha = pAlpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = pSize * uScale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = `
varying float vAlpha;
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - vec2(0.5));
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.1, d) * vAlpha;
  gl_FragColor = vec4(vColor, a);
}`;

class PointSystem {
  public readonly points: THREE.Points;
  public readonly material: THREE.ShaderMaterial;
  private readonly pool: Particle[] = [];
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly sizes: Float32Array;
  private readonly alphas: Float32Array;
  private cursor = 0;

  constructor(count: number, additive: boolean) {
    this.positions = new Float32Array(count * 3);
    this.colors = new Float32Array(count * 3);
    this.sizes = new Float32Array(count);
    this.alphas = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      this.pool.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 1,
        size: 1,
        r: 1,
        g: 1,
        b: 1,
        gravity: 0,
        drag: 0,
      });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('pColor', new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute('pSize', new THREE.BufferAttribute(this.sizes, 1));
    geo.setAttribute('pAlpha', new THREE.BufferAttribute(this.alphas, 1));
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
  }

  public spawn(p: Omit<Particle, 'active'>): void {
    const slot = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.pool.length;
    slot.active = true;
    slot.x = p.x;
    slot.y = p.y;
    slot.z = p.z;
    slot.vx = p.vx;
    slot.vy = p.vy;
    slot.vz = p.vz;
    slot.life = p.life;
    slot.maxLife = p.maxLife;
    slot.size = p.size;
    slot.r = p.r;
    slot.g = p.g;
    slot.b = p.b;
    slot.gravity = p.gravity;
    slot.drag = p.drag;
  }

  public update(dt: number): void {
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      const o = i * 3;
      if (!p.active) {
        this.alphas[i] = 0;
        continue;
      }
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        this.alphas[i] = 0;
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.05 && p.gravity > 0) {
        p.y = 0.05;
        p.vy = Math.abs(p.vy) * 0.4;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vy *= damp;
      p.vz *= damp;

      const ratio = p.life / p.maxLife;
      this.positions[o] = p.x;
      this.positions[o + 1] = p.y;
      this.positions[o + 2] = p.z;
      this.colors[o] = p.r;
      this.colors[o + 1] = p.g;
      this.colors[o + 2] = p.b;
      this.sizes[i] = p.size * (0.35 + ratio * 0.65);
      this.alphas[i] = Math.min(1, ratio * 1.6);
    }
    const geo = this.points.geometry;
    (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (geo.getAttribute('pColor') as THREE.BufferAttribute).needsUpdate = true;
    (geo.getAttribute('pSize') as THREE.BufferAttribute).needsUpdate = true;
    (geo.getAttribute('pAlpha') as THREE.BufferAttribute).needsUpdate = true;
  }

  public clear(): void {
    for (const p of this.pool) p.active = false;
    this.alphas.fill(0);
    (this.points.geometry.getAttribute('pAlpha') as THREE.BufferAttribute).needsUpdate = true;
  }
}

function colorToRgb(hex: number): [number, number, number] {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

export class Effects {
  public lowParticles = false;
  private readonly group = new THREE.Group();
  private readonly additive = new PointSystem(420, true);
  private readonly smoke = new PointSystem(130, false);
  private readonly debris: Debris[] = [];
  private readonly debrisMesh: THREE.InstancedMesh;
  private debrisCursor = 0;
  private readonly shockwaves: Shockwave[] = [];
  private readonly scorches: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; alpha: number }[] = [];
  private scorchCursor = 0;
  private readonly callouts: Callout[] = [];
  private readonly motes: THREE.Points;
  private readonly moteMat: THREE.PointsMaterial;
  private readonly dummy = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    this.group.add(this.smoke.points, this.additive.points);

    // 3D tumbling debris cubes
    const debrisCount = 150;
    this.debrisMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.05 }),
      debrisCount
    );
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.castShadow = true;
    for (let i = 0; i < debrisCount; i++) {
      this.debris.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        spin: 0,
        size: 0.2,
        life: 0,
        maxLife: 1,
      });
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this.dummy.matrix);
      this.debrisMesh.setColorAt(i, this.tmpColor.setHex(0xffffff));
    }
    this.group.add(this.debrisMesh);

    // Isometric-style ground shockwave rings
    const ringGeo = new THREE.RingGeometry(0.86, 1, 56).rotateX(-Math.PI / 2);
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffb020,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.shockwaves.push({ active: false, mesh, mat, life: 0, maxLife: 0.4, maxRadius: 5 });
    }

    // Scorch decals
    const discGeo = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2);
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x04060c,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(discGeo, mat);
      mesh.visible = false;
      mesh.position.y = 0.03 + i * 0.0015;
      mesh.renderOrder = 1;
      this.group.add(mesh);
      this.scorches.push({ mesh, mat, alpha: 0 });
    }

    // Floating world-space callouts (camera-facing sprites)
    for (let i = 0; i < 14; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 384;
      canvas.height = 96;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 50;
      this.group.add(sprite);
      this.callouts.push({
        active: false,
        sprite,
        mat,
        canvas,
        ctx: canvas.getContext('2d'),
        texture,
        x: 0,
        y: 0,
        z: 0,
        life: 0,
        maxLife: 0.9,
        scale: 1,
      });
    }

    // Ambient drifting motes
    const moteCount = 70;
    const motePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (Math.random() - 0.5) * 80;
      motePos[i * 3 + 1] = 2 + Math.random() * 22;
      motePos[i * 3 + 2] = (Math.random() - 0.5) * 80;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    this.moteMat = new THREE.PointsMaterial({
      color: 0x18e6ff,
      size: 0.32,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.motes = new THREE.Points(moteGeo, this.moteMat);
    this.motes.frustumCulled = false;
    this.group.add(this.motes);
  }

  public setAccent(hex: number): void {
    this.moteMat.color.setHex(hex);
  }

  public setPointScale(scale: number): void {
    this.additive.material.uniforms.uScale.value = scale;
    this.smoke.material.uniforms.uScale.value = scale;
  }

  public burst(
    x: number,
    y: number,
    z: number,
    color: number,
    count: number,
    speed: number,
    kind: ParticleKind = 'spark',
    size = 0.5
  ): void {
    const n = this.lowParticles ? Math.max(2, Math.ceil(count * 0.45)) : count;
    const [r, g, b] = colorToRgb(color);

    for (let i = 0; i < n; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = speed * (0.3 + Math.random() * 0.85);
      const up = kind === 'smoke' ? 1.5 + Math.random() * 2.5 : speed * (0.25 + Math.random() * 0.7);
      const p = {
        x,
        y,
        z,
        vx: Math.cos(angle) * spd,
        vy: up,
        vz: Math.sin(angle) * spd,
        life: 0,
        maxLife: 1,
        size: 0,
        r,
        g,
        b,
        gravity: 0,
        drag: 0,
      };

      if (kind === 'debris') {
        const d = this.debris[this.debrisCursor];
        const idx = this.debrisCursor;
        this.debrisCursor = (this.debrisCursor + 1) % this.debris.length;
        d.active = true;
        d.x = x;
        d.y = y;
        d.z = z;
        d.vx = p.vx;
        d.vy = up;
        d.vz = p.vz;
        d.rx = Math.random() * 6;
        d.ry = Math.random() * 6;
        d.spin = (Math.random() - 0.5) * 16;
        d.size = size * (0.45 + Math.random() * 0.7);
        d.maxLife = 0.9 + Math.random() * 0.8;
        d.life = d.maxLife;
        this.debrisMesh.setColorAt(idx, this.tmpColor.setHex(color));
        if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
        continue;
      }

      if (kind === 'smoke') {
        p.maxLife = 0.55 + Math.random() * 0.4;
        p.size = size * (0.7 + Math.random() * 0.6);
        p.gravity = -1.5;
        p.drag = 2.2;
        this.smoke.spawn(p);
      } else {
        p.maxLife = 0.26 + Math.random() * 0.36;
        p.size = size * (0.6 + Math.random() * 0.7);
        p.gravity = 26;
        p.drag = 1.6;
        this.additive.spawn(p);
      }
    }
  }

  public explosion(x: number, y: number, z: number, radius: number, primaryHex = 0xff6b4a): void {
    this.shockwave(x, 0, z, radius * 1.15, 0xffd166, 0.38, 0.5);
    this.shockwave(x, 0, z, radius * 0.85, primaryHex, 0.28, 0.9);
    this.burst(x, y + 0.6, z, 0xfff3c4, 14, 9, 'glow', 1.5);
    this.burst(x, y + 0.5, z, 0xffb020, 18, 13, 'spark', 0.55);
    this.burst(x, y + 0.4, z, primaryHex, 14, 9, 'debris', 0.5);
    this.burst(x, y + 0.8, z, 0x334155, 9, 5, 'smoke', 1.6);

    const s = this.scorches[this.scorchCursor];
    this.scorchCursor = (this.scorchCursor + 1) % this.scorches.length;
    s.mesh.visible = true;
    s.mesh.position.x = x;
    s.mesh.position.z = z;
    s.mesh.scale.setScalar(radius * 0.46);
    s.alpha = 0.5;
  }

  public shockwave(
    x: number,
    y: number,
    z: number,
    maxRadius: number,
    color: number,
    duration = 0.34,
    lineWidth = 0.5
  ): void {
    for (let i = 0; i < this.shockwaves.length; i++) {
      const s = this.shockwaves[i];
      if (s.active) continue;
      s.active = true;
      s.life = duration;
      s.maxLife = duration;
      s.maxRadius = maxRadius;
      s.mat.color.setHex(color);
      s.mat.opacity = 0.9;
      s.mesh.visible = true;
      s.mesh.position.set(x, y + 0.08 + i * 0.004, z);
      s.mesh.scale.setScalar(0.4);
      // Ring thickness scales with requested lineWidth
      s.mesh.userData.lineWidth = lineWidth;
      return;
    }
  }

  public afterimage(x: number, y: number, z: number, radius: number, color: number): void {
    this.burst(x, y, z, color, 3, 1.5, 'glow', radius * 1.6);
  }

  public callout(x: number, y: number, z: number, label: string, color: string, scale = 1): void {
    let slot = this.callouts.find((c) => !c.active);
    if (!slot) {
      slot = this.callouts.reduce((a, b) => (a.life < b.life ? a : b));
    }
    const ctx = slot.ctx;
    if (ctx) {
      ctx.clearRect(0, 0, 384, 96);
      ctx.font = 'italic 900 52px "Barlow Condensed", "Chakra Petch", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 10;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#060B16';
      ctx.strokeText(label, 192, 50, 368);
      ctx.fillStyle = color;
      ctx.fillText(label, 192, 50, 368);
      slot.texture.needsUpdate = true;
    }
    slot.active = true;
    slot.x = x + (Math.random() - 0.5) * 0.8;
    slot.y = y;
    slot.z = z;
    slot.maxLife = 0.9;
    slot.life = 0.9;
    slot.scale = scale;
    slot.sprite.visible = true;
    slot.sprite.position.set(slot.x, slot.y, slot.z);
    slot.sprite.scale.set(5.6 * scale * 0.6, 1.4 * scale * 0.6, 1);
    slot.mat.opacity = 1;
  }

  public update(dt: number, simTime: number): void {
    this.additive.update(dt);
    this.smoke.update(dt);

    // Debris
    let anyDebris = false;
    for (let i = 0; i < this.debris.length; i++) {
      const d = this.debris[i];
      if (!d.active) continue;
      anyDebris = true;
      d.life -= dt;
      if (d.life <= 0) {
        d.active = false;
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.debrisMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      d.vy -= 30 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (d.y < d.size * 0.5) {
        d.y = d.size * 0.5;
        d.vy = Math.abs(d.vy) * 0.35;
        d.vx *= 0.6;
        d.vz *= 0.6;
        d.spin *= 0.5;
      }
      d.rx += d.spin * dt;
      d.ry += d.spin * 0.7 * dt;
      this.dummy.position.set(d.x, d.y, d.z);
      this.dummy.rotation.set(d.rx, d.ry, 0);
      this.dummy.scale.setScalar(d.size * Math.min(1, (d.life / d.maxLife) * 2.2));
      this.dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (anyDebris) this.debrisMesh.instanceMatrix.needsUpdate = true;

    // Shockwaves
    for (let i = 0; i < this.shockwaves.length; i++) {
      const s = this.shockwaves[i];
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const progress = 1 - s.life / s.maxLife;
      const eased = 1 - Math.pow(1 - progress, 3);
      s.mesh.scale.setScalar(0.4 + (s.maxRadius - 0.4) * eased);
      s.mat.opacity = (1 - progress) * 0.9;
    }

    // Scorch fade
    for (let i = 0; i < this.scorches.length; i++) {
      const s = this.scorches[i];
      if (!s.mesh.visible) continue;
      s.alpha = Math.max(0.1, s.alpha - dt * 0.006);
      s.mat.opacity = s.alpha;
    }

    // Callouts
    for (let i = 0; i < this.callouts.length; i++) {
      const c = this.callouts[i];
      if (!c.active) continue;
      c.life -= dt;
      if (c.life <= 0) {
        c.active = false;
        c.sprite.visible = false;
        continue;
      }
      const t = 1 - c.life / c.maxLife;
      c.y += dt * 2.6 * (1 - t);
      const pop = t < 0.16 ? 0.6 + (t / 0.16) * 0.55 : 1.15 - Math.min(0.15, (t - 0.16) * 0.4);
      c.sprite.position.set(c.x, c.y, c.z);
      c.sprite.scale.set(5.6 * c.scale * pop, 1.4 * c.scale * pop, 1);
      c.mat.opacity = t > 0.62 ? 1 - (t - 0.62) / 0.38 : 1;
    }

    // Ambient motes drift
    const pos = this.motes.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    for (let i = 0; i < arr.length; i += 3) {
      arr[i + 1] += dt * (0.35 + (i % 7) * 0.05);
      arr[i] += Math.sin(simTime * 0.4 + i) * dt * 0.25;
      if (arr[i + 1] > 26) arr[i + 1] = 1.5;
    }
    pos.needsUpdate = true;
  }

  public clear(): void {
    this.additive.clear();
    this.smoke.clear();
    for (const d of this.debris) d.active = false;
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < this.debris.length; i++) this.debrisMesh.setMatrixAt(i, this.dummy.matrix);
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    for (const s of this.shockwaves) {
      s.active = false;
      s.mesh.visible = false;
    }
    for (const s of this.scorches) {
      s.mesh.visible = false;
      s.alpha = 0;
    }
    for (const c of this.callouts) {
      c.active = false;
      c.sprite.visible = false;
    }
  }
}
