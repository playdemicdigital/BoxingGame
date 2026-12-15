// Two browsers on the published site itself, through the real matchmaking service, driven only by taps.
// Usage: node test/live.mjs https://<user>.github.io/<repo>/
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import { out } from './out.mjs';
const URL0 = process.argv[2]; if (!URL0) { console.log('give the site address'); process.exit(1); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
const mk = async (tag, url) => {
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log(`[${tag}] PAGEERROR: ${e.message}`));
  await p.goto(url); return p;
};
const waitText = async (p, sel, re, ms = 30000) => { try { await p.waitForFunction(([s, r]) => new RegExp(r).test((document.querySelector(s) || {}).textContent || ''), [sel, re.source], { timeout: ms }); return true; } catch (e) { console.log('  TIMEOUT waiting for', sel, re); return false; } };
const A = await mk('A', URL0);
await waitText(A, '#mStatus', /Online and ready/);
console.log('A:', await A.textContent('#mStatus'), '|', await A.textContent('#build'));
await A.tap('#mHost'); await waitText(A, '#roomCode', /^[A-Z]{4}$/);
const code = await A.textContent('#roomCode'); console.log('A hosting, code', code);
const B = await mk('B', URL0 + '?join=' + code);
await waitText(B, '#roomReadyS', /tap when you are set|is ready/, 40000);
console.log('B joined by link:', await B.textContent('#rc0'), 'vs', await B.textContent('#rc1'));
await A.tap('#roomReady'); await B.waitForTimeout(400); await B.tap('#roomReady');
await waitText(A, '#netstat', /fps · \d+ ms/, 30000); await waitText(B, '#netstat', /fps · \d+ ms/, 30000);
await A.waitForTimeout(4000);
// walk at each other and trade punches with the on-screen buttons
const hold = async (p, ms) => { const b = await p.locator('#zone').boundingBox(); const x = b.x + b.width / 2, y = b.y + b.height / 2; const c = await p.context().newCDPSession(p);
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] }); await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 60, id: 1 }] });
  await p.waitForTimeout(ms); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
await Promise.all([hold(A, 2600), hold(B, 2600)]);
for (let i = 0; i < 10; i++) { await A.tap(['#bJL', '#bJR', '#bHL', '#bHR'][i % 4]); await A.waitForTimeout(500); }
await A.waitForTimeout(1200);
const bar = (p, id) => p.evaluate((i) => +(document.getElementById(i).style.transform.match(/[\d.]+/) || [1])[0], id);
console.log('readout A:', await A.textContent('#netstat'), '| readout B:', await B.textContent('#netstat'));
console.log(`B's health  on A's screen: ${Math.round(100 * await bar(A, 'hp1'))}%   on B's own screen: ${Math.round(100 * await bar(B, 'hp0'))}%`);
await A.screenshot({ path: `${out}/live_A.png` }); await B.screenshot({ path: `${out}/live_B.png` });
await browser.close();
