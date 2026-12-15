import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log(`PAGEERROR: ${e.message}`));
await page.goto('http://localhost:8765/');
await page.waitForTimeout(1200);
await page.tap('#mBot');
await page.evaluate(() => { const j = window.__gj; j.S.bot = [false, false]; j.F[1].inp.mx = 0; j.F[1].inp.mz = 0; });
await page.waitForFunction(() => window.__gj.g.ph === 'fight', null, { timeout: 10000 });
await page.evaluate(() => { const j = window.__gj; window.__ev = []; const f = j.F[0], o = f.punch.bind(f); f.punch = (i, t) => { const r = o(i, t); window.__ev.push([i, t, r, +f.st.toFixed(0), f.arms.map((a) => a.type).join('')]); return r; }; });
for (const id of ['#bJL', '#bJR', '#bHL', '#bHR']) { await page.tap(id); await page.waitForTimeout(800); }
// fast alternating taps
for (const id of ['#bJL', '#bJR', '#bJL', '#bJR', '#bHL', '#bHR']) { await page.tap(id); await page.waitForTimeout(140); }
await page.waitForTimeout(300);
console.log(JSON.stringify(await page.evaluate(() => window.__ev)));
await browser.close();
