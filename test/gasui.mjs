import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import { out } from './out.mjs';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR: ' + e.message + '\n' + e.stack));
await page.goto('http://localhost:8765/');
await page.waitForTimeout(1200);
await page.tap('#mBot');
await page.evaluate(() => { const j = window.__gj; j.S.bot = [false, false]; j.F[1].inp.mx = 0; j.F[1].inp.mz = 0; j.F[1].inp.block = false; });
await page.waitForFunction(() => window.__gj.g.ph === 'fight', null, { timeout: 10000 });
const cdp = await ctx.newCDPSession(page);
const bb = await page.locator('#bBlock').boundingBox(); const bx = bb.x + bb.width / 2, by = bb.y + bb.height / 2;
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bx, y: by, id: 1 }] });
const samples = [];
for (let i = 0; i < 14; i++) {
  await page.waitForTimeout(500);
  samples.push(await page.evaluate(() => { const f = window.__gj.F[0]; return `${f.blk.on ? 'B' : '-'}${f.exh ? 'x' : ''}${Math.round(f.st)}`; }));
  if (i === 2) await page.screenshot({ path: `${out}/g_blocking.png` });
  if (samples[i].includes('x') && !samples.shot) { samples.shot = 1; await page.screenshot({ path: `${out}/g_gassed.png` }); }
}
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
console.log('every 0.5s while holding block (B=guard up, x=gassed, number=stamina):', samples.join(' '));
await page.waitForTimeout(600);
// both fighters gassed, to see both markers
await page.evaluate(() => { const j = window.__gj; j.F[0].gas(); j.F[1].gas(); j.F[0].stIdle = 0; j.F[1].stIdle = 0; });
await page.waitForTimeout(1300);
await page.screenshot({ path: `${out}/g_both.png` });
await page.screenshot({ path: `${out}/g_hud.png`, clip: { x: 0, y: 0, width: 844, height: 80 } });
await browser.close();
