import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import { out } from './out.mjs';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true });
if (process.env.NOJOIN) await ctx.addInitScript(() => { window.__mockNoJoin = true; });
if (process.env.LAT) await ctx.addInitScript((l) => { window.__mockLatency = l; }, process.env.LAT.split(',').map(Number));
await ctx.addInitScript({ path: new URL('./mockroom.js', import.meta.url).pathname });
const mk = async (tag) => {
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error') console.log(`[${tag}] console.error: ${m.text()}`); });
  p.on('pageerror', (e) => console.log(`[${tag}] PAGEERROR: ${e.message}\n${e.stack}`));
  await p.goto('http://localhost:8765/');
  return p;
};
const A = await mk('A'), B = await mk('B');
const st = (p) => p.evaluate(() => {
  const { S, F, g, net, np } = window.__gj; const r = (v) => Math.round(v * 10) / 10;
  return { screen: S.screen, mode: S.mode, me: S.me, auth: S.auth, ph: g.ph, r: g.r, tl: r(g.tl), sc: g.sc, hp: [r(F[0].hp), r(F[1].hp)], stm: [r(F[0].st), r(F[1].st)], kin: [F[0].kin, F[1].kin], state: [F[0].state, F[1].state], down: [F[0].isDown, F[1].isDown],
    pos: [r(F[0].pos.x), r(F[0].pos.z), r(F[1].pos.x), r(F[1].pos.z)], y: [r(F[0].pos.y), r(F[1].pos.y)], delay: np.delay && r(np.delay), role: net.role, code: net.code, names: S.names, toast: document.getElementById('toast').textContent, sends: window.__mockSends, maxP: window.__mockMaxPresence };
});
const log = async (label) => { const [a, b] = await Promise.all([st(A), st(B)]); console.log(`\n== ${label}\n A ${JSON.stringify(a)}\n B ${JSON.stringify(b)}`); return [a, b]; };
const shot = (p, n) => p.screenshot({ path: `${out}/${n}.png` });
const waitFor = async (p, fn, ms = 15000, arg) => { try { await p.waitForFunction(fn, arg, { timeout: ms }); return true; } catch (e) { console.log('  TIMEOUT waiting for', fn.toString().slice(0, 90)); return false; } };

await A.waitForTimeout(1200);
console.log('menu status A:', await A.textContent('#mStatus'));
await A.fill('#name', 'Alice'); await B.fill('#name', 'Bob');
await A.click('#mHost');
await waitFor(A, () => window.__gj.S.screen === 'room');
await shot(A, 'n_room_host_alone');
await B.click('#mJoin');
await B.waitForTimeout(700);
await shot(B, 'n_join_list');
console.log('games listed on B:', await B.$$eval('#games button', (bs) => bs.map((b) => b.textContent)));
await B.click('#games button');
await waitFor(B, () => window.__gj.S.screen === 'room');
await B.waitForTimeout(800);
await log('both in room'); await shot(A, 'n_room_host'); await shot(B, 'n_room_guest');
await A.click('#roomReady'); await B.waitForTimeout(300); await B.click('#roomReady');
await waitFor(A, () => window.__gj.S.mode === 'net'); await waitFor(B, () => window.__gj.S.mode === 'net');
await A.waitForTimeout(1500); await shot(A, 'n_intro_host'); await shot(B, 'n_intro_guest');
await waitFor(A, () => window.__gj.g.ph === 'fight'); await waitFor(B, () => window.__gj.g.ph === 'fight');
await log('fight started');
// walk at each other
await A.keyboard.down('KeyW'); await B.keyboard.down('KeyW');
for (let i = 0; i < 12; i++) { await A.waitForTimeout(250); const d = await A.evaluate(() => { const F = window.__gj.F; return Math.hypot(F[0].pos.x - F[1].pos.x, F[0].pos.z - F[1].pos.z); }); if (d < 0.95) break; }
await A.keyboard.up('KeyW'); await B.keyboard.up('KeyW');
await log('closed distance'); await shot(A, 'n_close_host'); await shot(B, 'n_close_guest');
// A punches, B stands
for (let i = 0; i < 10; i++) { await A.keyboard.press(['KeyJ', 'KeyK', 'KeyU', 'KeyI'][i % 4]); await A.waitForTimeout(420); }
await A.waitForTimeout(400);
await log('after A punches'); await shot(A, 'n_hit_host'); await shot(B, 'n_hit_guest');
await B.evaluate(() => { const f = window.__gj.F[1]; f.gas(); f.stIdle = 0; }); await A.waitForTimeout(700);
console.log('gassed flag: B local exh =', await B.evaluate(() => window.__gj.F[1].exh), '| as seen by A =', await A.evaluate(() => window.__gj.F[1].exh), '| A shows marker on opponent bar =', await A.evaluate(() => document.getElementById('stw1').classList.contains('gassed')));
await B.keyboard.down('Space'); await B.waitForTimeout(500); console.log('B tries to block while gassed: blk.on =', await B.evaluate(() => window.__gj.F[1].blk.on)); await B.keyboard.up('Space');
await A.waitForTimeout(3500); await B.keyboard.down('Space'); await B.waitForTimeout(1500);
console.log('B holds block 1.5s after recovering: blk.on =', await B.evaluate(() => window.__gj.F[1].blk.on), '| A sees netBlock =', await A.evaluate(() => window.__gj.F[1].netBlock)); await B.keyboard.up('Space');
if (process.env.SHORT) { await browser.close(); process.exit(0); }
// B punches back while A blocks part of the time
for (let i = 0; i < 8; i++) { if (i === 4) await A.keyboard.down('Space'); await B.keyboard.press(['KeyJ', 'KeyK', 'KeyU', 'KeyI'][i % 4]); await B.waitForTimeout(420); }
await A.keyboard.up('Space'); await A.waitForTimeout(400);
await log('after B punches');
// force a knockdown of B: drop B's hp on B's own machine, then A hits
await B.evaluate(() => { window.__gj.F[1].hp = 3; });
for (let i = 0; i < 12; i++) { await A.keyboard.press(i % 2 ? 'KeyJ' : 'KeyK'); await A.waitForTimeout(380); if (await B.evaluate(() => window.__gj.F[1].isDown)) break; }
await A.waitForTimeout(900);
await log('B knocked down?'); await shot(A, 'n_kd_host'); await shot(B, 'n_kd_guest');
// B mashes to get up
for (let i = 0; i < 30; i++) { await B.keyboard.press('KeyJ'); await B.waitForTimeout(70); }
await B.waitForTimeout(2500);
await log('B got up?'); await shot(B, 'n_up_guest');
// knock B out for good: keep B from mashing
await B.evaluate(() => { window.__gj.F[1].hp = 2; });
for (let i = 0; i < 14; i++) { await A.keyboard.press(i % 2 ? 'KeyJ' : 'KeyK'); await A.waitForTimeout(380); if (await B.evaluate(() => window.__gj.F[1].isDown)) break; }
await log('B down again');
await waitFor(A, () => window.__gj.g.ph === 'matchEnd', 20000);
await A.waitForTimeout(2600);
await log('match end'); await shot(A, 'n_result_host'); await shot(B, 'n_result_guest');
// rematch
await A.click('#resAgain'); await B.click('#resAgain');
await waitFor(A, () => window.__gj.g.ph === 'intro' || window.__gj.g.ph === 'fight', 8000);
await waitFor(B, () => window.__gj.g.ph === 'intro' || window.__gj.g.ph === 'fight', 8000);
await A.waitForTimeout(4000);
await log('rematch running');
// guest quits mid-fight
await B.click('#quit'); await B.waitForTimeout(200); await B.click('#cYes');
await A.waitForTimeout(5000);
await log('after guest quit'); await shot(A, 'n_forfeit_host');
await browser.close();
