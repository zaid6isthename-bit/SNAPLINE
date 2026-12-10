import * as THREE from 'three';
import { PHYSICS } from '@/config/constants';
import type { ArenaConfig } from '@/core/types';

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finalize(
  c: HTMLCanvasElement,
  repeat = false,
  srgb = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  return tex;
}

function seededRand(seedInit: number): () => number {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/** Top-down modular deck texture for the 46 x 46 playable arena floor. */
export function makeDeckTexture(arena: ArenaConfig): THREE.CanvasTexture {
  const S = 1024;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  if (ctx) {
    const k = S / (PHYSICS.ARENA_HALF_SIZE * 2); // px per world unit
    const mid = S / 2;

    ctx.fillStyle = arena.floorBase;
    ctx.fillRect(0, 0, S, S);

    // Modular tiles with subtle inner bevels and corner rivets
    const tiles = 8;
    const ts = S / tiles;
    for (let gx = 0; gx < tiles; gx++) {
      for (let gy = 0; gy < tiles; gy++) {
        const x0 = gx * ts;
        const y0 = gy * ts;
        if ((gx + gy) % 2 === 1) {
          ctx.fillStyle = arena.floorAlt;
          ctx.fillRect(x0, y0, ts, ts);
        }
        // Subtle inner panel frame
        ctx.strokeStyle = 'rgba(255,255,255,0.045)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x0 + 7, y0 + 7, ts - 14, ts - 14);
        ctx.strokeStyle = 'rgba(0,0,0,0.16)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x0 + 5, y0 + 5, ts - 10, ts - 10);

        // 4 corner rivets per panel
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        for (const rx of [13, ts - 13]) {
          for (const ry of [13, ts - 13]) {
            ctx.beginPath();
            ctx.arc(x0 + rx, y0 + ry, 2.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    // Recessed floor vents on symmetric outer panels
    const ventTiles: [number, number][] = [
      [1, 1],
      [6, 1],
      [1, 6],
      [6, 6],
    ];
    for (const [gx, gy] of ventTiles) {
      const vx = gx * ts + ts * 0.24;
      const vy = gy * ts + ts * 0.24;
      const vw = ts * 0.52;
      const vh = ts * 0.52;
      ctx.fillStyle = 'rgba(4, 8, 18, 0.42)';
      ctx.fillRect(vx, vy, vw, vh);
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.lineWidth = 2;
      ctx.strokeRect(vx, vy, vw, vh);
      ctx.fillStyle = 'rgba(12, 18, 32, 0.72)';
      for (let s = 0; s < 5; s++) {
        ctx.fillRect(vx + 6, vy + 7 + s * ((vh - 10) / 5), vw - 12, 4);
      }
    }

    // Main panel seams
    ctx.strokeStyle = arena.floorGrid;
    ctx.lineWidth = 2.5;
    for (let i = 0; i <= tiles; i++) {
      ctx.beginPath();
      ctx.moveTo(i * ts, 0);
      ctx.lineTo(i * ts, S);
      ctx.moveTo(0, i * ts);
      ctx.lineTo(S, i * ts);
      ctx.stroke();
    }

    // Diagonal hazard chevron apron around boundary
    const band = 1.65 * k;
    const drawChevronStrip = (x: number, y: number, w: number, h: number) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.fillStyle = 'rgba(8, 12, 24, 0.55)';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = arena.hazardColor;
      ctx.globalAlpha = 0.76;
      const step = 36;
      const span = w + h + step * 4;
      for (let d = -span; d < span; d += step) {
        ctx.beginPath();
        ctx.moveTo(x + d, y);
        ctx.lineTo(x + d + 17, y);
        ctx.lineTo(x + d + 17 - h, y + h);
        ctx.lineTo(x + d - h, y + h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    };
    drawChevronStrip(0, 0, S, band);
    drawChevronStrip(0, S - band, S, band);
    drawChevronStrip(0, band, band, S - band * 2);
    drawChevronStrip(S - band, band, band, S - band * 2);

    // Crisp inner boundary trim line
    ctx.strokeStyle = arena.accent;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(band + 4, band + 4, S - (band + 4) * 2, S - (band + 4) * 2);
    ctx.globalAlpha = 1;

    // Central combo-zone ring + compass ticks
    ctx.beginPath();
    ctx.arc(mid, mid, 8.85 * k, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 6;
    ctx.stroke();

    // Degree tick marks around central ring
    ctx.save();
    ctx.translate(mid, mid);
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const major = i % 3 === 0;
      const r0 = 8.2 * k;
      const r1 = (major ? 8.75 : 8.5) * k;
      ctx.strokeStyle = major ? arena.accent : 'rgba(255,255,255,0.22)';
      ctx.globalAlpha = major ? 0.55 : 0.35;
      ctx.lineWidth = major ? 3 : 1.5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    ctx.beginPath();
    ctx.arc(mid, mid, 7.65 * k, 0, Math.PI * 2);
    ctx.setLineDash([26, 20]);
    ctx.strokeStyle = arena.accent;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;

    // Subtle crosshair lines through center
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mid - 7 * k, mid);
    ctx.lineTo(mid + 7 * k, mid);
    ctx.moveTo(mid, mid - 7 * k);
    ctx.lineTo(mid, mid + 7 * k);
    ctx.stroke();

    // Spawn pad marker (front / south side)
    const spY = mid + 10.75 * k;
    ctx.beginPath();
    ctx.arc(mid, spY, 2.85 * k, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(24, 230, 255, 0.38)';
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(mid, spY, 1.55 * k, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(24, 230, 255, 0.09)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(24, 230, 255, 0.25)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Stencilled arena number
    ctx.font = '700 150px "Chakra Petch", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,255,255,0.085)';
    ctx.fillText(arena.number, mid - 15.5 * k, mid + 15.5 * k);

    // Soft vignette for depth
    const grad = ctx.createRadialGradient(mid - 120, mid - 150, 60, mid, mid, S * 0.78);
    grad.addColorStop(0, 'rgba(255, 250, 235, 0.1)');
    grad.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
    grad.addColorStop(1, 'rgba(3, 6, 18, 0.42)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);

    // Brushed surface grain & micro-scuffs
    const rand = seededRand(1337 + arena.number.charCodeAt(1) * 97);
    for (let i = 0; i < 1400; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.038)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect(rand() * S, rand() * S, 2 + rand() * 7, 1.5);
    }
  }
  return finalize(c);
}

let deckBumpTex: THREE.CanvasTexture | null = null;
/** Matching grayscale bump map for modular deck seams, grates, and brushed grain. */
export function getDeckBumpTexture(): THREE.CanvasTexture {
  if (deckBumpTex) return deckBumpTex;
  const S = 1024;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, S, S);
    const tiles = 8;
    const ts = S / tiles;
    for (let gx = 0; gx < tiles; gx++) {
      for (let gy = 0; gy < tiles; gy++) {
        const x0 = gx * ts;
        const y0 = gy * ts;
        ctx.strokeStyle = '#a0a0a0';
        ctx.lineWidth = 3;
        ctx.strokeRect(x0 + 7, y0 + 7, ts - 14, ts - 14);
        ctx.fillStyle = '#d0d0d0';
        for (const rx of [13, ts - 13]) {
          for (const ry of [13, ts - 13]) {
            ctx.beginPath();
            ctx.arc(x0 + rx, y0 + ry, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
    ctx.strokeStyle = '#383838';
    ctx.lineWidth = 4;
    for (let i = 0; i <= tiles; i++) {
      ctx.beginPath();
      ctx.moveTo(i * ts, 0);
      ctx.lineTo(i * ts, S);
      ctx.moveTo(0, i * ts);
      ctx.lineTo(S, i * ts);
      ctx.stroke();
    }
    const rand = seededRand(4242);
    for (let i = 0; i < 1200; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(rand() * S, rand() * S, 2 + rand() * 8, 1.5);
    }
  }
  deckBumpTex = finalize(c, false, false);
  return deckBumpTex;
}

export function makeSkyTexture(arena: ArenaConfig): THREE.CanvasTexture {
  const W = 512;
  const H = 512;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, arena.skyTop);
    g.addColorStop(0.45, arena.skyMid);
    g.addColorStop(0.7, arena.skyBottom);
    g.addColorStop(1, '#05070F');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Subtle stars in upper hemisphere
    const rand = seededRand(9001 + arena.number.charCodeAt(1) * 31);
    for (let i = 0; i < 190; i++) {
      const sx = rand() * W;
      const sy = rand() * H * 0.52;
      const r = 0.5 + rand() * 1.25;
      ctx.fillStyle = `rgba(235, 245, 255, ${0.15 + rand() * 0.55})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle atmospheric horizon glow band
    const glow = ctx.createLinearGradient(0, H * 0.52, 0, H * 0.74);
    glow.addColorStop(0, 'rgba(255,255,255,0)');
    glow.addColorStop(0.5, arena.accent);
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = glow;
    ctx.fillRect(0, H * 0.52, W, H * 0.22);
    ctx.globalAlpha = 1;
  }
  return finalize(c);
}

export function makeBarrierTexture(): THREE.CanvasTexture {
  const W = 128;
  const H = 128;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.2)');
    g.addColorStop(1, 'rgba(255,255,255,0.92)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Subtle holographic grid scanlines
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    for (let y = 16; y < H; y += 16) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    for (let x = 0; x < W; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, H * 0.35);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
  }
  const tex = finalize(c, true, false);
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

let crateTex: THREE.CanvasTexture | null = null;
export function getCrateTexture(): THREE.CanvasTexture {
  if (crateTex) return crateTex;
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#D98A3C';
    ctx.fillRect(0, 0, S, S);

    // Wood grain & planks
    const rand = seededRand(777);
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(130, 68, 20, 0.14)' : 'rgba(255, 220, 160, 0.08)';
      ctx.fillRect(rand() * S, rand() * S, 18 + rand() * 44, 2);
    }
    ctx.fillStyle = 'rgba(110, 54, 14, 0.42)';
    for (let i = 1; i < 4; i++) ctx.fillRect(0, (i * S) / 4 - 2, S, 4);

    // Outer frame & diagonal brace
    ctx.strokeStyle = '#8F521E';
    ctx.lineWidth = 26;
    ctx.strokeRect(13, 13, S - 26, S - 26);

    ctx.strokeStyle = 'rgba(105, 56, 17, 0.78)';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(22, 22);
    ctx.lineTo(S - 22, S - 22);
    ctx.stroke();

    // Inner highlight & shadow bevel
    ctx.fillStyle = 'rgba(255, 236, 190, 0.32)';
    ctx.fillRect(26, 26, S - 52, 5);

    // Metal corner brackets + rivets
    ctx.fillStyle = '#475569';
    const b = 34;
    for (const [bx, by] of [
      [0, 0],
      [S - b, 0],
      [0, S - b],
      [S - b, S - b],
    ]) {
      ctx.fillRect(bx, by, b, b);
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.arc(bx + b / 2, by + b / 2, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#475569';
    }
  }
  crateTex = finalize(c);
  return crateTex;
}

export function makeBeltTexture(color: string): THREE.CanvasTexture {
  const S = 128;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, S, S);

    // Rubber tread ribs
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    for (let y = 0; y < S; y += 16) {
      ctx.fillRect(8, y, S - 16, 4);
    }

    // Side track edges
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, 10, S);
    ctx.fillRect(S - 10, 0, 10, S);

    // Glowing chevron arrow
    ctx.strokeStyle = color;
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    ctx.moveTo(22, 86);
    ctx.lineTo(64, 38);
    ctx.lineTo(106, 86);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  return finalize(c, true);
}
