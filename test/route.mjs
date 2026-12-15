// Connection settings: which address helpers and relays each player's browser is given, with and
// without relay.json, and that a normal fight still connects directly and says so.
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-features=WebRtcHideLocalIpsWithMdns'] });
const mk = async (relayJson, url = 'http://localhost:8766/') => {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 200 }, deviceScaleFactor: 1, hasTouch: true });
  await ctx.addInitScript(() => { window.__gjPeerServer = { host: '127.0.0.1', port: 9000, path: '/', secure: false }; });
  if (relayJson === 404) await ctx.route('**/relay.json', (r) => r.fulfill({ status: 404, body: 'nf' }));
  else if (relayJson === 'hang') await ctx.route('**/relay.json', () => {}); // never answers
  else if (relayJson) await ctx.route('**/relay.json', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(relayJson) }));
  await ctx.route('https://relay-list.example/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify([{ urls: 'turn:fetched.example:3478', username: 'u2', credential: 'p2' }]) }));
  const p = await ctx.newPage(); p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  const t0 = Date.now(); await p.goto(url);
  await p.waitForFunction(() => window.__gj && window.__gj.net.status === 'online', null, { timeout: 30000 });
  return { p, ms: Date.now() - t0 };
};
const ice = (p) => p.evaluate(() => { const n = window.__gj.net, used = n.base.options.config; return { servers: used.iceServers.map((s) => [].concat(s.urls).join(' ') + (s.username ? ` (${s.username})` : '')), own: n.ownRelays, policy: used.iceTransportPolicy || 'all' }; });
let bad = 0; const check = (name, ok, extra = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`); };

let r = await mk(null); let c = await ice(r.p);
console.log('as published:', JSON.stringify(c.servers));
check('address helpers that answer inside China are used, Google is not', /bilibili/.test(c.servers[0]) && /miwifi/.test(c.servers[0]) && !/google/.test(c.servers.join()));
check('the free public relay is still there as a last resort', /turn:eu-0\.turn\.peerjs\.com/.test(c.servers[c.servers.length - 1]) && c.own === 0);

r = await mk(404); c = await ice(r.p);
check('no relay.json at all: built-in list', /bilibili/.test(c.servers[0]) && c.servers.length === 2);

r = await mk('hang'); c = await ice(r.p);
check('relay.json never answers: page still comes online', /bilibili/.test(c.servers[0]), `(online after ${r.ms} ms)`);

r = await mk({ stun: ['stun:my.stun.example:3478', 'javascript:alert(1)'], relays: [{ urls: ['turn:1.2.3.4:3478', 'turn:1.2.3.4:3478?transport=tcp'], username: 'gj', credential: 'pw' }, { urls: 'http://evil.example', username: 'x', credential: 'y' }, { urls: 'turn:nouser.example:3478' }], publicRelay: false });
c = await ice(r.p); console.log('with a relay of our own:', JSON.stringify(c.servers));
check('own relay is used, bad entries are dropped, public relay removed', c.servers.length === 2 && c.servers[0] === 'stun:my.stun.example:3478' && /^turn:1\.2\.3\.4:3478 turn:1\.2\.3\.4:3478\?transport=tcp \(gj\)$/.test(c.servers[1]) && c.own === 1);

r = await mk({ relayFrom: 'https://relay-list.example/list', publicRelay: false });
c = await ice(r.p);
check('relays handed out by a web address are picked up', c.servers.some((s) => /fetched\.example/.test(s)) && c.own === 1);

r = await mk({ relays: [], publicRelay: false }); c = await ice(r.p);
check('asked to drop the public relay with nothing to replace it: it is kept', /peerjs/.test(c.servers[c.servers.length - 1]));

// a real fight between two browsers on one machine connects directly and the readout says so
const A = (await mk(null)).p; await A.click('#mHost'); await A.waitForFunction(() => window.__gj.S.screen === 'room');
const code = await A.evaluate(() => window.__gj.net.code);
const B = (await mk(null, 'http://localhost:8766/?join=' + code)).p;
await B.waitForFunction(() => window.__gj.S.accepted, null, { timeout: 20000 });
await A.click('#roomReady'); await B.waitForTimeout(300); await B.click('#roomReady');
await A.waitForFunction(() => /ms direct|ms relay/.test(document.getElementById('netstat').textContent), null, { timeout: 30000 }).catch(() => {});
const read = await A.textContent('#netstat'), st = await A.evaluate(() => window.__gj.net.stats());
check('fight connects and the readout names the route', /\d+ ms direct/.test(read) && st.relay === false, `("${read}")`);
await browser.close(); process.exit(bad ? 1 : 0);
