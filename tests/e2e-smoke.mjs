/**
 * Browser end-to-end smoke test for SNAPLINE 3D.
 *
 * Usage:  npm run build && node tests/e2e-smoke.mjs
 *
 * Launches headless Chromium (software WebGL), boots the production build, starts Chaos Survival,
 * connects a barrel to a bowling ball with real mouse clicks, verifies that physics chaos was
 * scored, captures the results screen (with 3D replay) and checks a mobile-portrait session.
 * Screenshots are written to tests/screenshots/.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const outDir = path.join(root, 'tests', 'screenshots');
fs.mkdirSync(outDir, { recursive: true });

const url = 'file://' + path.join(root, 'dist', 'index.html') + '?debug';
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const errors = [];
const hook = (p, tag) => {
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[${tag}] ${m.text()}`);
  });
  p.on('pageerror', (e) => errors.push(`[${tag} pageerror] ${e.message}`));
};

/** Projects every entity to client coordinates using the live Three.js camera. */
const projectEntities = (page) =>
  page.evaluate(() => {
    const w = window.__snapline.world;
    const cam = w.view.camera;
    const rect = w.view.renderer.domElement.getBoundingClientRect();
    const V = cam.matrixWorldInverse.elements;
    const P = cam.projectionMatrix.elements;
    const res = {};
    for (const e of w.entities.getAll()) {
      const k = e.objectKind ?? e.enemyKind ?? 'player';
      const { x, y, z } = e;
      const vx = V[0] * x + V[4] * y + V[8] * z + V[12];
      const vy = V[1] * x + V[5] * y + V[9] * z + V[13];
      const vz = V[2] * x + V[6] * y + V[10] * z + V[14];
      const cx = P[0] * vx + P[4] * vy + P[8] * vz + P[12];
      const cy = P[1] * vx + P[5] * vy + P[9] * vz + P[13];
      const cw = P[3] * vx + P[7] * vy + P[11] * vz + P[15];
      (res[k] ??= []).push({
        x: rect.left + ((cx / cw) * 0.5 + 0.5) * rect.width,
        y: rect.top + (-(cy / cw) * 0.5 + 0.5) * rect.height,
      });
    }
    return res;
  });

let failed = false;
const check = (ok, label) => {
  console.log(`${ok ? '[PASS]' : '[FAIL]'} ${label}`);
  if (!ok) failed = true;
};

// ---------------- Desktop ----------------
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
hook(page, 'desktop');
await page.goto(url);
await page.waitForFunction(() => !!window.__snapline, null, { timeout: 60000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(outDir, '01-menu.png') });

await page.getByRole('button', { name: /^PLAY$/i }).click();
// Wait in game-time for the camera to settle behind the player and for wave spawns to land
await page.waitForFunction(
  () => {
    const w = window.__snapline.world;
    return (
      w.phase === 'playing' &&
      Math.abs(w.cam.azimuth) < 0.01 &&
      w.cam.pitch > 0.92 &&
      w.entities.getAll().every((e) => e.category !== 'enemy' || e.y < e.restY + 0.3)
    );
  },
  null,
  { timeout: 90000 }
);
await page.waitForTimeout(400);
let pts = await projectEntities(page);
const barrel = pts.barrel.sort(
  (a, b) => Math.hypot(a.x - 640, a.y - 300) - Math.hypot(b.x - 640, b.y - 300)
)[0];
await page.mouse.click(barrel.x, barrel.y);
await page.waitForTimeout(350);
// Re-project right before the second click so camera easing can never make the click miss
pts = await projectEntities(page);
const ball2 = pts.bowling_ball[0];
await page.mouse.click(ball2.x, ball2.y);
await page.waitForFunction(() => window.__snapline.world.score.explosionsTriggered > 0, null, { timeout: 60000 });
await page.waitForTimeout(1200);

const stats = await page.evaluate(() => {
  const w = window.__snapline.world;
  return {
    phase: w.phase,
    score: w.score.score,
    explosions: w.score.explosionsTriggered,
    kos: w.score.enemiesEliminated,
    combo: w.score.bestCombo,
    fps: Math.round(w.fps),
  };
});
console.log('desktop stats', JSON.stringify(stats));
check(stats.phase === 'playing', 'Survival run is playing');
check(stats.score > 0 && stats.explosions > 0, 'Barrel <-> bowling ball tether produced scored physics chaos');
await page.screenshot({ path: path.join(outDir, '02-gameplay.png') });

await page.evaluate(() => window.__snapline.world.finishRun(false));
await page.waitForTimeout(1600);
const hasReplay = await page.evaluate(() => !!window.__snapline.world.lastResult?.replay);
check(hasReplay, 'Results screen received a 3D replay clip');
await page.screenshot({ path: path.join(outDir, '03-results.png') });
await page.getByRole('button', { name: /Play Again/i }).click();
await page.waitForTimeout(1200);
check((await page.evaluate(() => window.__snapline.world.phase)) === 'playing', 'Play Again restarts the run');
await page.close();

// ---------------- Mobile portrait ----------------
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
});
const m = await ctx.newPage();
hook(m, 'mobile');
await m.goto(url);
await m.waitForFunction(() => !!window.__snapline, null, { timeout: 60000 });
await m.waitForTimeout(1500);
await m.getByRole('button', { name: /^PLAY$/i }).tap();
await m.waitForTimeout(9000);
const mob = await m.evaluate(() => ({
  phase: window.__snapline.world.phase,
  aspect: window.__snapline.world.view.getAspect(),
}));
check(mob.phase === 'playing' && mob.aspect < 1, 'Mobile portrait session boots and plays');
await m.screenshot({ path: path.join(outDir, '04-mobile.png') });

check(errors.length === 0, `No console/page errors (${errors.length})`);
if (errors.length) console.log(errors.slice(0, 10).join('\n'));

await browser.close();
process.exit(failed ? 1 : 0);
