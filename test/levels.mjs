// Picture-quality levels on a phone-like screen: what each one looks like, and where a phone starts.
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import { out } from './out.mjs';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/ReadPixels/.test(m.text())) errs.push(m.text().slice(0, 200)); });
await page.goto('http://localhost:8766/'); await page.waitForFunction(() => window.__gj, null, { timeout: 30000 });
const start = await page.evaluate(() => { const G = window.__gj, r = G.stage.renderer; return { coarse: matchMedia('(pointer: coarse)').matches, level: G.stage.level, pr: r.getPixelRatio(), aa: r.getContext().getContextAttributes().antialias, shadow: G.stage.shadowMode }; });
console.log('phone start:', JSON.stringify(start));
await page.evaluate(() => { const G = window.__gj; G.pace.hold = 1e9; G.startPractice(); });
await page.waitForTimeout(4200);
await page.evaluate(() => { const G = window.__gj; G.F[0].fresh(0, -0.5, 0); G.F[1].fresh(0, 0.5, Math.PI); G.F[0].canAct = G.F[1].canAct = true; G.S.bot = [true, true]; });
for (const lv of [3, 1, 0]) {
  await page.evaluate((l) => { const G = window.__gj; G.stage.setLevel(l); window.dispatchEvent(new Event('resize')); }, lv);
  await page.waitForTimeout(2500);
  const info = await page.evaluate(() => { const G = window.__gj, r = G.stage.renderer, c = r.domElement; return { level: G.stage.level, pr: r.getPixelRatio(), size: [c.width, c.height], calls: r.info.render.calls, shadow: G.stage.shadowMode, readout: document.getElementById('netstat').textContent }; });
  console.log(JSON.stringify(info));
  await page.screenshot({ path: `${out}/level${lv}.png` });
}
console.log('errors:', errs.length ? errs : 'none');
await browser.close();
