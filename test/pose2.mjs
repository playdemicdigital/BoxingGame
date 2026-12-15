import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import { out } from './out.mjs';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR: ' + e.message + '\n' + e.stack));
await page.goto('http://localhost:8765/');
await page.waitForTimeout(1500);
await page.click('#mBot');
await page.waitForTimeout(500);
const shot = async (name) => { await page.waitForTimeout(150); await page.screenshot({ path: `${out}/${name}.png` }); };
const r = await page.evaluate(() => {
  const j = window.__gj; j.dbg.paused = true; j.S.bot = [false, false];
  document.getElementById('controls').hidden = true; document.getElementById('banner').style.display = 'none';
  j.F[0].fresh(0, -0.6, 0); j.F[1].fresh(0, 0.6, Math.PI); j.F[0].canAct = j.F[1].canAct = true; for (const f of j.F) { f.inp.mx = 0; f.inp.mz = 0; f.inp.block = false; } j.g.ph = 'fight'; j.g.tl = 60; j.S.auth = false;
  j.step(240);
  j.dbg.cam = [9, 1.0, 0, 0, 1.0, 0];
  const o = [];
  for (const f of j.F) { const b = f.bodies; o.push({ kin: f.kin, state: f.state, pel: [b[0].position.x, b[0].position.y, b[0].position.z], tor: [b[1].position.x, b[1].position.y, b[1].position.z], head: [b[2].position.x, b[2].position.y, b[2].position.z], lfa: [b[4].position.x, b[4].position.y, b[4].position.z], lsh: [b[8].position.x, b[8].position.y, b[8].position.z], rsh: [b[10].position.x, b[10].position.y, b[10].position.z] }); }
  return o;
});
console.log(JSON.stringify(r, (k, v) => typeof v === 'number' ? +v.toFixed(2) : v));
await shot('q_far');
await page.evaluate(() => { const j = window.__gj; j.dbg.cam = [2.6, 1.2, 0, 0, 1.2, 0]; });
await shot('q_level');
await browser.close();
