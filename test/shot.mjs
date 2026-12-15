import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import { out } from './out.mjs';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true });
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => logs.push(m.type() + ': ' + m.text()));
page.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message + '\n' + e.stack));
await page.goto('http://localhost:8765/');
await page.waitForTimeout(4000);
await page.screenshot({ path: out + '/menu.png' });
const fps = await page.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 > 2000) r(n / 2); else requestAnimationFrame(f); }; f(); }));
console.log('fps', fps);
await page.click('#mBot');
await page.waitForTimeout(4500);
await page.screenshot({ path: out + '/game1.png' });
// walk forward and throw punches
await page.keyboard.down('KeyW'); await page.waitForTimeout(1500); await page.keyboard.up('KeyW');
for (let i = 0; i < 6; i++) { await page.keyboard.press(i % 2 ? 'KeyJ' : 'KeyK'); await page.waitForTimeout(350); }
await page.screenshot({ path: out + '/game2.png' });
await page.keyboard.press('KeyU'); await page.waitForTimeout(260); await page.screenshot({ path: out + '/game3.png' });
await page.waitForTimeout(3000);
await page.screenshot({ path: out + '/game4.png' });
console.log(await page.evaluate(() => { const { F, S, g } = window.__gj; return JSON.stringify({ ph: g.ph, tl: g.tl, hp: [F[0].hp, F[1].hp], st: [F[0].st, F[1].st], pos: [F[0].pos.x, F[0].pos.y, F[0].pos.z, F[1].pos.x, F[1].pos.y, F[1].pos.z] }); }));
console.log(logs.slice(0, 30).join('\n'));
await browser.close();
