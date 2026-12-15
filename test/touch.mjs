import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import { out } from './out.mjs';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
async function run(tag, vw, vh) {
  const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`[${tag}] PAGEERROR: ${e.message}\n${e.stack}`));
  await page.goto('http://localhost:8765/');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/t_${tag}_menu.png` });
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: p[2] ?? i })) });
  const center = async (sel) => { const b = await page.locator(sel).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const tap = async (sel) => { const c = await center(sel); await touch('touchStart', [c]); await page.waitForTimeout(40); await touch('touchEnd', []); };
  await tap('#mBot');
  await page.waitForTimeout(600);
  const info = await page.evaluate(() => { const j = window.__gj; return { screen: j.S.screen, rot: j.input.rot, app: document.getElementById('app').style.transform, cw: document.getElementById('c').width, ch: document.getElementById('c').height }; });
  console.log(tag, JSON.stringify(info));
  await page.evaluate(() => { const j = window.__gj; j.S.bot = [false, false]; j.F[1].inp.mx = 0; j.F[1].inp.mz = 0; });
  await page.waitForFunction(() => window.__gj.g.ph === 'fight', null, { timeout: 10000 });
  const z = await center('#zone');
  const rot = info.rot;
  // "up" on the stick in the game's own frame: screen-up normally, screen-right when the stage is rotated 90deg clockwise
  const up = rot ? [40, 0] : [0, -40];
  const p0 = await page.evaluate(() => { const f = window.__gj.F[0]; return [f.pos.x, f.pos.z]; });
  await touch('touchStart', [[z[0], z[1], 1]]);
  for (let i = 1; i <= 4; i++) { await touch('touchMove', [[z[0] + up[0] * i / 4, z[1] + up[1] * i / 4, 1]]); await page.waitForTimeout(30); }
  await page.waitForTimeout(900);
  const mid = await page.evaluate(() => { const j = window.__gj; return { j: [j.input.jx, j.input.jy], inp: [j.F[0].inp.mx, j.F[0].inp.mz] }; });
  await page.screenshot({ path: `${out}/t_${tag}_stick.png` });
  // second finger punches while the stick is held
  const jl = await center('#bJL'), hr = await center('#bHR'), bl = await center('#bBlock');
  const hold = [z[0] + up[0], z[1] + up[1], 1];
  await touch('touchStart', [hold, [jl[0], jl[1], 2]]); await page.waitForTimeout(50); await touch('touchEnd', [hold]);
  await page.waitForTimeout(120);
  const armAfterJab = await page.evaluate(() => window.__gj.F[0].arms.map((a) => a.type));
  await page.waitForTimeout(500);
  await touch('touchStart', [hold, [hr[0], hr[1], 2]]); await page.waitForTimeout(50); await touch('touchEnd', [hold]);
  await page.waitForTimeout(150);
  const armAfterHook = await page.evaluate(() => window.__gj.F[0].arms.map((a) => a.type));
  await page.waitForTimeout(700);
  await touch('touchEnd', []);
  const p1 = await page.evaluate(() => { const f = window.__gj.F[0]; return [f.pos.x, f.pos.z]; });
  // block: hold for 2 s, it must let go by itself
  await touch('touchStart', [[bl[0], bl[1], 3]]);
  const blk = [];
  for (let i = 0; i < 8; i++) { await page.waitForTimeout(200); blk.push(await page.evaluate(() => window.__gj.F[0].blk.on ? 1 : 0)); if (i === 1) await page.screenshot({ path: `${out}/t_${tag}_block.png` }); }
  await touch('touchEnd', []);
  console.log(tag, JSON.stringify({ mid, moved: [(p1[0] - p0[0]).toFixed(2), (p1[1] - p0[1]).toFixed(2)], armAfterJab, armAfterHook, blockSamplesEvery200ms: blk }));
  await ctx.close();
}
await run('land', 844, 390);
await run('port', 390, 844);
await run('small', 568, 320);
await browser.close();
