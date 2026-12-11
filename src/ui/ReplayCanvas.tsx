import { useEffect, useRef } from 'react';
import { ARENA_ORDER, ARENAS } from '@/config/arenas';
import { PHYSICS } from '@/config/constants';
import type { ReplayClip, ReplayEventSample } from '@/core/types';
import { TETHER_TYPES } from '@/tether/TetherTypes';

interface ReplayCanvasProps {
  clip: ReplayClip;
}

const KIND_COLOR: Record<string, string> = {
  player: '#18E6FF',
  crate: '#D98A3C',
  barrel: '#F23E5C',
  bowling_ball: '#3B82F6',
  metal_block: '#94A3B8',
  rubber_ball: '#FFB020',
  tnt: '#EF4444',
  ice_block: '#67E8F9',
  balloon: '#F472B6',
  rocket: '#FB923C',
  wrecking_ball: '#64748B',
  shield_block: '#38BDF8',
  pylon: '#CBD5E1',
  grunt: '#F23E5C',
  tank: '#F59E0B',
  drone: '#B86BFF',
  runner: '#FB7185',
  bomber: '#FF6B4A',
};

/**
 * Lightweight orbiting 3D projection of a recorded highlight clip
 * framed inside an industrial arena-cam monitor (no extra WebGL context).
 */
export function ReplayCanvas({ clip }: ReplayCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || clip.frames.length < 2) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const arena = ARENAS[clip.arenaId] ?? ARENAS[ARENA_ORDER[0]];
    let rafId = 0;
    const startTime = performance.now();
    const activeFx: (ReplayEventSample & { bornAt: number })[] = [];
    let lastFrameIdx = -1;
    const pitch = 0.72;

    const render = (now: number) => {
      const w = canvas.width;
      const h = canvas.height;
      const elapsed = ((now - startTime) / 1000) * 0.92;
      const dur = Math.max(0.5, clip.durationSec);
      const loopT = elapsed % dur;
      const t0 = clip.frames[0].t;
      const targetT = t0 + loopT;

      let idx = 0;
      for (let i = 0; i < clip.frames.length - 1; i++) {
        if (clip.frames[i + 1].t <= targetT) idx = i + 1;
        else break;
      }
      if (idx < lastFrameIdx) activeFx.length = 0;
      if (idx !== lastFrameIdx) {
        const start = lastFrameIdx < 0 || idx < lastFrameIdx ? 0 : lastFrameIdx + 1;
        for (let k = start; k <= idx; k++) {
          for (const ev of clip.frames[k].events) activeFx.push({ ...ev, bornAt: now });
        }
        lastFrameIdx = idx;
      }

      const frame = clip.frames[idx];
      const yaw = elapsed * 0.45;
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      const scale = Math.min(w / 62, h / 40);
      const ox = w * 0.5;
      const oy = h * 0.52;

      const project = (x: number, y: number, z: number) => {
        const x1 = x * cy - z * sy;
        const z1 = x * sy + z * cy;
        return {
          sx: ox + x1 * scale,
          sy: oy + (z1 * Math.sin(pitch) - y * Math.cos(pitch)) * scale,
          depth: z1 * Math.cos(pitch) + y * Math.sin(pitch),
        };
      };

      // Background
      ctx.fillStyle = '#0B111C';
      ctx.fillRect(0, 0, w, h);

      // Arena deck
      const H = PHYSICS.ARENA_HALF_SIZE;
      const corners = [
        project(-H, 0, -H),
        project(H, 0, -H),
        project(H, 0, H),
        project(-H, 0, H),
      ];
      ctx.beginPath();
      ctx.moveTo(corners[0].sx, corners[0].sy);
      for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].sx, corners[i].sy);
      ctx.closePath();
      ctx.fillStyle = arena.floorBase;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = arena.hazardColor;
      ctx.globalAlpha = 0.85;
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Ground shadows
      for (const e of frame.entities) {
        const g = project(e.x, 0, e.z);
        ctx.fillStyle = 'rgba(0,0,0,0.42)';
        ctx.beginPath();
        ctx.ellipse(g.sx, g.sy, e.r * scale, e.r * scale * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Depth-sorted bodies with crisp dark ink outlines
      const sorted = [...frame.entities].sort(
        (a, b) => project(a.x, a.y, a.z).depth - project(b.x, b.y, b.z).depth
      );
      for (const e of sorted) {
        const p = project(e.x, e.y, e.z);
        const rad = Math.max(3, e.r * scale * 1.05);
        const color = e.primed ? '#FFD66B' : (KIND_COLOR[e.kind] ?? '#94A3B8');

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = e.cat === 'player' ? 2 : 1.3;
        ctx.strokeStyle = e.cat === 'player' ? '#F4F1EA' : '#090D16';
        ctx.stroke();
      }

      // Tether cables
      for (const t of frame.tethers) {
        const a = project(t.ax, t.ay, t.az);
        const b = project(t.bx, t.by, t.bz);
        const cfg = TETHER_TYPES[t.typeId];
        const col = t.tensionRatio > 0.85 ? '#F23E5C' : cfg.color;
        ctx.strokeStyle = '#090D16';
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.stroke();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.stroke();
      }

      // Event bursts & labels
      for (let i = activeFx.length - 1; i >= 0; i--) {
        const fx = activeFx[i];
        const age = (now - fx.bornAt) / 1000;
        if (age > 0.85) {
          activeFx.splice(i, 1);
          continue;
        }
        const alpha = Math.max(0, 1 - age / 0.85);
        const g = project(fx.x, 0, fx.z);
        const p = project(fx.x, fx.y, fx.z);
        if (fx.kind === 'explosion') {
          const r = (fx.radius ?? 7) * scale * (0.3 + age * 0.9);
          ctx.strokeStyle = fx.color;
          ctx.lineWidth = 3.5 * alpha;
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.ellipse(g.sx, g.sy, r, r * Math.sin(pitch), 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (fx.label) {
          ctx.globalAlpha = alpha;
          ctx.font = 'italic 800 13px "Barlow Condensed", sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 3;
          ctx.strokeStyle = '#090D16';
          ctx.strokeText(fx.label, p.sx, p.sy - 8 - age * 22);
          ctx.fillStyle = fx.color;
          ctx.fillText(fx.label, p.sx, p.sy - 8 - age * 22);
        }
        ctx.globalAlpha = 1;
      }

      // Progress scrub bar
      ctx.fillStyle = '#090D16';
      ctx.fillRect(0, h - 5, w, 5);
      ctx.fillStyle = '#FFB020';
      ctx.fillRect(0, h - 4, w * (loopT / dur), 4);

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [clip]);

  return (
    <div className="relative overflow-hidden rounded-[4px] border-[2.5px] border-[#090D16] bg-[#0B111C] shadow-[inset_0_0_0_2px_#2A354A]">
      <canvas ref={canvasRef} width={380} height={210} className="block h-auto w-full" />
      <div className="crt-scanlines pointer-events-none absolute inset-0" />
      {/* Camera corner brackets */}
      <span className="pointer-events-none absolute top-2 right-2 h-2.5 w-2.5 border-t-2 border-r-2 border-[#FFB020]/70" />
      <span className="pointer-events-none absolute bottom-3 left-2 h-2.5 w-2.5 border-b-2 border-l-2 border-[#FFB020]/70" />
      <span className="pointer-events-none absolute bottom-3 right-2 h-2.5 w-2.5 border-b-2 border-r-2 border-[#FFB020]/70" />
      {/* Top-left REC stamp */}
      <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-1.5 rounded-[2px] border border-[#090D16] bg-[#090D16]/85 px-2 py-0.5 font-mono-num text-[9.5px] font-bold uppercase tracking-wider text-[#F4F1EA]">
        <span className="h-2 w-2 rounded-full bg-[#F23E5C] animate-pulse" />
        <span>CAM · {clip.headline}</span>
      </div>
    </div>
  );
}
