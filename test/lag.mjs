// Two browsers in a fight with a pretend network delay: how long until the puncher sees a hit count,
// and do hits, health and the ping readout stay right?  Usage: LAG=80 node test/lag.mjs   (ms each way)
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const LAG = +(process.env.LAG || 0);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
const mk = async (tag) => {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 200 }, deviceScaleFactor: 1, hasTouch: true });
  await ctx.addInitScript((lag) => { window.__gjPeerServer = { host: '127.0.0.1', port: 9000, path: '/', secure: false }; window.__gjLag = lag; }, LAG);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log(`[${tag}] PAGEERROR: ${e.message}\n${e.stack}`));
  await p.goto('http://localhost:8766/');
  return p;
};
const waitFor = async (p, fn, ms = 20000) => { try { await p.waitForFunction(fn, null, { timeout: ms }); return true; } catch (e) { console.log('  TIMEOUT waiting for', fn.toString().slice(0, 100)); return false; } };
const A = await mk('A'); await waitFor(A, () => window.__gj && window.__gj.net.status === 'online');
await A.evaluate(() => window.__gj.stage.setLevel(0));
await A.click('#mHost'); await waitFor(A, () => window.__gj.S.screen === 'room');
const code = await A.evaluate(() => window.__gj.net.code);
const B = await mk('B'); await waitFor(B, () => window.__gj && window.__gj.net.status === 'online');
await B.evaluate(() => window.__gj.stage.setLevel(0));
await B.click('#mJoin'); await B.fill('#codeIn', code); await B.click('#codeGo');
await waitFor(B, () => window.__gj.S.screen === 'room'); await waitFor(A, () => !!window.__gj.S.opp); await waitFor(B, () => window.__gj.S.accepted);
await A.click('#roomReady'); await B.waitForTimeout(300); await B.click('#roomReady');
await waitFor(A, () => window.__gj.g.ph === 'fight'); await waitFor(B, () => window.__gj.g.ph === 'fight');
// recorders: A notes when it lands a punch and when the answer changes B's health on A's screen
await A.evaluate(() => {
  const G = window.__gj, np = G.np, rec = window.__rec = { hits: [], maxFlinch: 0, shownAhead: 0 };
  const add = np.addOutHit.bind(np);
  np.addOutHit = (h, now) => { rec.hits.push({ id: h.id, t0: performance.now(), hp0: G.F[1].hp, t1: 0, dmg: 0 }); add(h, now); };
  const tick = () => {
    const now = performance.now(), hp = G.F[1].hp;
    for (const h of rec.hits) if (!h.t1 && hp < h.hp0 - 0.05) { h.t1 = now; h.dmg = h.hp0 - hp; }
    if (G.flinch.length) rec.maxFlinch = Math.max(rec.maxFlinch, G.flinch.length);
    if (G.pend.length) { const bar = +(document.getElementById('hp1').style.transform.match(/[\d.]+/) || [1])[0]; if (bar * 100 < Math.round(hp) - 0.5) rec.shownAhead++; }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
await B.evaluate(() => {
  const G = window.__gj, rec = window.__rec = { got: [] }; let hp = G.F[1].hp;
  const tick = () => { if (G.F[1].hp < hp - 0.05) { rec.got.push(Math.round((hp - G.F[1].hp) * 10) / 10); } hp = G.F[1].hp; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});
await A.keyboard.down('KeyW'); await B.keyboard.down('KeyW');
for (let i = 0; i < 16; i++) { await A.waitForTimeout(250); const d = await A.evaluate(() => { const F = window.__gj.F; return Math.hypot(F[0].pos.x - F[1].pos.x, F[0].pos.z - F[1].pos.z); }); if (d < 0.95) break; }
await A.keyboard.up('KeyW'); await B.keyboard.up('KeyW');
await A.waitForTimeout(600);
for (let i = 0; i < 12; i++) { await A.keyboard.press(['KeyJ', 'KeyK', 'KeyU', 'KeyI'][i % 4]); await A.waitForTimeout(650); }
await A.waitForTimeout(1200);
const ra = await A.evaluate(() => { const G = window.__gj; return { rec: window.__rec, delay: Math.round(G.np.delay), stats: G.net.stats(), fps: Math.round(1000 / G.pace.ema), level: G.stage.level, read: document.getElementById('netstat').textContent, hp: [G.F[0].hp, G.F[1].hp], pend: G.pend.length }; });
const rb = await B.evaluate(() => { const G = window.__gj; return { rec: window.__rec, delay: Math.round(G.np.delay), stats: G.net.stats(), fps: Math.round(1000 / G.pace.ema), read: document.getElementById('netstat').textContent, hp: [G.F[0].hp, G.F[1].hp] }; });
const waits = ra.rec.hits.filter((h) => h.t1).map((h) => Math.round(h.t1 - h.t0));
console.log(`pretend delay ${LAG} ms each way`);
console.log(` A: ${ra.fps} fps, shows opponent ${ra.delay} ms late, link ${JSON.stringify(ra.stats)}, readout "${ra.read}"`);
console.log(` B: ${rb.fps} fps, shows opponent ${rb.delay} ms late, link ${JSON.stringify(rb.stats)}, readout "${rb.read}"`);
console.log(` punches A landed: ${ra.rec.hits.length}, answered: ${waits.length}, wait for the answer (ms): ${waits.join(' ')}`);
console.log(` median wait ${waits.sort((a, b) => a - b)[waits.length >> 1]} ms | flinch shown: ${ra.rec.maxFlinch > 0} | frames where health bar ran ahead of the answer: ${ra.rec.shownAhead} | left-over predictions: ${ra.pend}`);
console.log(` B's health  on A: ${ra.hp[1].toFixed(1)}  on B: ${rb.hp[1].toFixed(1)} | hits B took: ${rb.rec.got.length} (${rb.rec.got.join(' ')})`);
await browser.close();
