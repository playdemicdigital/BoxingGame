import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import { out } from './out.mjs';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR: ' + e.message + '\n' + e.stack));
await page.goto('http://localhost:8765/');
await page.waitForTimeout(1500);
await page.click('#mBot');
await page.waitForTimeout(500);
const shot = async (name) => { await page.waitForTimeout(200); await page.screenshot({ path: `${out}/${name}.png` }); };
const face = () => page.evaluate(() => { const j = window.__gj, h = j.F[1].headPos, p = j.F[0].headPos; const dx = p.x - h.x, dz = p.z - h.z, l = Math.hypot(dx, dz) || 1; j.dbg.cam = [h.x + dx / l * 0.62 + dz / l * 0.22, h.y + 0.06, h.z + dz / l * 0.62 - dx / l * 0.22, h.x, h.y - 0.08, h.z]; });
await page.evaluate(() => {
  const j = window.__gj; j.dbg.paused = true; j.S.bot = [false, false];
  document.getElementById('controls').hidden = true; document.getElementById('banner').style.display = 'none'; document.getElementById('hud').style.display = 'none';
  j.F[0].fresh(0, -0.4, 0); j.F[1].fresh(0, 0.4, Math.PI); j.F[0].canAct = j.F[1].canAct = true; for (const f of j.F) { f.inp.mx = 0; f.inp.mz = 0; f.inp.block = false; } j.g.ph = 'fight'; j.g.tl = 60; j.S.auth = false;
  j.step(120);
});
await face(); await shot('d_face0');
for (const [n, label] of [[6, 'd_face1'], [8, 'd_face2'], [12, 'd_face3']]) {
  const r = await page.evaluate((n) => { const j = window.__gj; for (let k = 0; k < n; k++) { j.F[0].st = 100; j.F[1].hp = 100; j.F[0].punch(k % 2, k % 3 === 2 ? 2 : 1); j.step(75); } return { head: j.F[1].headDmg, body: j.F[1].bodyDmg, st: j.F[1].state }; }, n);
  console.log(label, JSON.stringify(r));
  await face(); await shot(label);
}
// whole body from the front + floor
await page.evaluate(() => { const j = window.__gj, h = j.F[1].pos; j.dbg.cam = [h.x + 0.9, 1.5, h.z - 1.5, h.x, 1.05, h.z]; });
await shot('d_body');
// knockdown view
await page.evaluate(() => { const j = window.__gj; j.F[1].hp = 1; for (let k = 0; k < 6 && !j.F[1].isDown; k++) { j.F[0].st = 100; j.F[0].punch(k % 2, 2); j.step(90); } j.step(200); const h = j.F[1].pos; j.dbg.cam = [h.x + 1.3, 1.5, h.z - 1.3, h.x, 0.3, h.z]; });
await shot('d_down');
await page.evaluate(() => { const j = window.__gj; for (let k = 0; k < 40; k++) j.F[1].mash(); j.step(70); });
await shot('d_getup1');
await page.evaluate(() => { const j = window.__gj; j.step(70); });
await shot('d_getup2');
await page.evaluate(() => { const j = window.__gj; j.step(140); });
await shot('d_getup3');
console.log(JSON.stringify(await page.evaluate(() => { const f = window.__gj.F[1]; return { state: f.state, y: f.pos.y, hp: f.hp }; })));
await browser.close();
