import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR: ' + e.message + '\n' + e.stack));
await page.goto('http://localhost:8765/');
await page.waitForTimeout(1500);
await page.click('#mBot');
await page.waitForTimeout(500);
const r = await page.evaluate(() => {
  const j = window.__gj; j.dbg.paused = true; j.S.bot = [false, false];
  j.F[0].fresh(0, -0.6, 0); j.F[1].fresh(0, 0.6, Math.PI); j.F[0].canAct = j.F[1].canAct = true; for (const f of j.F) { f.inp.mx = 0; f.inp.mz = 0; f.inp.block = false; } j.g.ph = 'fight'; j.g.tl = 60; j.S.auth = false;
  const o = [];
  for (let k = 0; k < 12; k++) {
    j.step(20);
    const f = j.F[0], b = f.bodies;
    o.push({ z: b[0].position.z, vz: b[0].velocity.z, tz: b[1].position.z, inp: [f.inp.mx, f.inp.mz, f.inp.block], yaw: f.yaw, aim: f.aimYaw, bal: f.bal, mus: f.mus, stun: f.stun, st: f.st, hp: f.hp, blk: f.blk.k, canAct: f.canAct, arms: f.arms.map(a => a.type), ph: j.g.ph, mode: j.S.mode, me: j.S.me });
  }
  return o;
});
for (const x of r) console.log(JSON.stringify(x, (k, v) => typeof v === 'number' ? +v.toFixed(3) : v));
await browser.close();
