// The quality governor, fed made-up frame times for different kinds of phone.
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const cases = [
  ['fast phone, steady 60 fps', [16.7, 16.7, 16.7, 16.7], 3],
  ['phone capped at 30 fps (battery saver)', [33.3, 33.3, 33.3, 33.3], 3],
  ['mid phone, slow at full quality', [14, 20, 30, 40], 1],
  ['mid phone, fine one step down', [14, 16.7, 16.7, 33.3], 2],
  ['very slow phone', [55, 70, 80, 90], 0],
];
let bad = 0;
for (const [name, msByLevel, want] of cases) {
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto('http://localhost:8766/'); await page.waitForFunction(() => window.__gj, null, { timeout: 30000 });
  const res = await page.evaluate((ms) => {
    const G = window.__gj; G.pace.manual = true; const path = [G.stage.level];
    for (let sec = 0; sec < 40; sec++) {
      const t = ms[Math.min(3, G.stage.level)]; let acc = 0;
      while (acc < 1001) { G.paceFrame(t + (Math.random() - 0.5)); acc += t; }
      if (G.stage.level !== path[path.length - 1]) path.push(G.stage.level);
    }
    return { path, locked: G.pace.locked };
  }, msByLevel);
  const ok = res.path[res.path.length - 1] === want; if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(40)} levels ${res.path.join(' > ')}${res.locked ? ' (then left alone)' : ''}`);
  await ctx.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
