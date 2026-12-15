// Standalone build, two separate browser profiles ("two phones"), joined through a matchmaking server.
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import { out } from './out.mjs';
const CLOUD = !!process.env.CLOUD, VIA = process.env.VIA || 'list';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
const mk = async (tag, url) => {
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true });
  if (!CLOUD) await ctx.addInitScript(() => { window.__gjPeerServer = { host: '127.0.0.1', port: 9000, path: '/', secure: false }; });
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error' && !/ReadPixels/.test(m.text())) console.log(`[${tag}] console.error: ${m.text().slice(0, 300)}`); });
  p.on('pageerror', (e) => console.log(`[${tag}] PAGEERROR: ${e.message}\n${e.stack}`));
  await p.goto(url);
  return p;
};
const base = 'http://localhost:8766/' + (process.env.SINGLE ? 'glass-jaw.html' : '');
const st = (p) => p.evaluate(() => {
  const { S, F, g, net, np } = window.__gj; const r = (v) => Math.round(v * 10) / 10;
  return { screen: S.screen, mode: S.mode, me: S.me, ph: g.ph, tl: r(g.tl), hp: [r(F[0].hp), r(F[1].hp)], stm: [r(F[0].st), r(F[1].st)], down: [F[0].isDown, F[1].isDown],
    pos: [r(F[0].pos.x), r(F[0].pos.z), r(F[1].pos.x), r(F[1].pos.z)], delay: r(np.delay), kind: net.kind, status: net.status, role: net.role, code: net.code, links: net.links.size, names: S.names, toast: document.getElementById('toast').textContent };
});
const waitFor = async (p, fn, ms = 20000, arg) => { try { await p.waitForFunction(fn, arg, { timeout: ms }); return true; } catch (e) { console.log('  TIMEOUT waiting for', fn.toString().slice(0, 100)); return false; } };
const A = await mk('A', base);
await waitFor(A, () => window.__gj && window.__gj.net.status === 'online');
console.log('A menu:', await A.textContent('#mStatus'), '| join note:', await A.textContent('#mJoinN'));
await A.fill('#name', 'Alice');
await A.screenshot({ path: `${out}/w_menu.png` });
await A.click('#mHost');
await waitFor(A, () => window.__gj.S.screen === 'room');
const code = await A.evaluate(() => window.__gj.net.code);
const invite = await A.evaluate(() => window.__gj.net.inviteUrl());
console.log('hosting', code, '| invite', invite, '| invite button visible:', await A.isVisible('#roomInvite'));
await A.screenshot({ path: `${out}/w_room_host.png` });
let B;
if (VIA === 'link') { B = await mk('B', invite); }
else {
  B = await mk('B', base);
  await waitFor(B, () => window.__gj && window.__gj.net.status === 'online');
  await B.fill('#name', 'Bob');
  await B.click('#mJoin');
  if (VIA === 'code') { await B.fill('#codeIn', code.toLowerCase()); await B.click('#codeGo'); }
  else {
    const t0 = Date.now();
    await waitFor(B, () => document.querySelectorAll('#games button').length > 0, 15000);
    console.log(`list after ${((Date.now() - t0) / 1000).toFixed(1)}s:`, await B.$$eval('#games button', (bs) => bs.map((b) => b.textContent)));
    await B.screenshot({ path: `${out}/w_join_list.png` });
    await B.click('#games button');
  }
}
await waitFor(B, () => window.__gj && window.__gj.S.screen === 'room');
await waitFor(A, () => !!window.__gj.S.opp); await waitFor(B, () => window.__gj.S.accepted);
const log = async (label) => { const [a, b] = await Promise.all([st(A), st(B)]); console.log(`\n== ${label}\n A ${JSON.stringify(a)}\n B ${JSON.stringify(b)}`); return [a, b]; };
await log('both in room'); await B.screenshot({ path: `${out}/w_room_guest.png` });
await A.click('#roomReady'); await B.waitForTimeout(300); await B.click('#roomReady');
await waitFor(A, () => window.__gj.g.ph === 'fight'); await waitFor(B, () => window.__gj.g.ph === 'fight');
await A.keyboard.down('KeyW'); await B.keyboard.down('KeyW');
for (let i = 0; i < 12; i++) { await A.waitForTimeout(250); const d = await A.evaluate(() => { const F = window.__gj.F; return Math.hypot(F[0].pos.x - F[1].pos.x, F[0].pos.z - F[1].pos.z); }); if (d < 0.95) break; }
await A.keyboard.up('KeyW'); await B.keyboard.up('KeyW');
for (let i = 0; i < 10; i++) { await A.keyboard.press(['KeyJ', 'KeyK', 'KeyU', 'KeyI'][i % 4]); await A.waitForTimeout(420); }
await A.waitForTimeout(500);
await log('after A punches'); await A.screenshot({ path: `${out}/w_fight_host.png` }); await B.screenshot({ path: `${out}/w_fight_guest.png` });
if (!process.env.SHORT) {
  await B.evaluate(() => { window.__gj.F[1].hp = 3; });
  for (let i = 0; i < 12; i++) { await A.keyboard.press(i % 2 ? 'KeyJ' : 'KeyK'); await A.waitForTimeout(380); if (await B.evaluate(() => window.__gj.F[1].isDown)) break; }
  await waitFor(A, () => window.__gj.g.ph === 'matchEnd', 25000);
  await A.waitForTimeout(3000);
  await log('match end (B stayed down)');
  await A.click('#resAgain'); await B.click('#resAgain');
  await waitFor(B, () => window.__gj.g.ph === 'intro' || window.__gj.g.ph === 'fight', 10000);
  await A.waitForTimeout(3800);
  await log('rematch running');
  await B.click('#quit'); await B.waitForTimeout(200); await B.click('#cYes');
  await A.waitForTimeout(5000);
  await log('after guest quit');
  // the host's fight is open again: a third visitor with a wrong code gets a clear answer
  await B.click('#mJoin'); await B.fill('#codeIn', 'ZZZZ'); await B.click('#codeGo');
  await B.waitForTimeout(9000);
  console.log('wrong code ->', JSON.stringify(await B.evaluate(() => ({ screen: window.__gj.S.screen, toast: document.getElementById('toast').textContent }))));
}
await browser.close();
