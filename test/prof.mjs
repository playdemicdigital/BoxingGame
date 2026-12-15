// Where the main thread's time goes in a fight, on a slowed-down CPU (a stand-in for a phone).
// Usage: node test/prof.mjs [throttle=4] [seconds=8] [mode=bot|net]
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); const { chromium } = require('playwright');
import { build } from 'esbuild';
import http from 'node:http';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const rate = +(process.argv[2] || 4), secs = +(process.argv[3] || 8);
const dir = mkdtempSync(join(process.env.SHOTS || tmpdir(), 'gjprof-'));
await build({ entryPoints: [new URL('../src/main.js', import.meta.url).pathname], bundle: true, minify: false, format: 'iife', target: ['es2019'], outfile: join(dir, 'game.js'), legalComments: 'none', logLevel: 'error' });
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const srv = http.createServer((q, r) => { const js = q.url.startsWith('/game.js'); r.writeHead(200, { 'content-type': js ? 'text/javascript' : 'text/html' }); r.end(js ? readFileSync(join(dir, 'game.js')) : html); });
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
const url = `http://localhost:${srv.address().port}/`;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
await page.goto(url); await page.waitForFunction(() => window.__gj, null, { timeout: 30000 });
await page.evaluate(() => { window.__gj.startPractice(); });
await page.waitForTimeout(4500); // intro
// make it a busy fight: lots of hits and blood
await page.evaluate(() => { const g = window.__gj; g.F[0].fresh(0, -0.45, 0); g.F[1].fresh(0, 0.45, Math.PI); g.F[0].canAct = g.F[1].canAct = true; g.S.bot = [true, true]; g.F[0].headDmg = 60; g.F[1].headDmg = 60; });
const cdp = await ctx.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate });
await page.evaluate(() => { window.__ft = []; let l = performance.now(); const f = () => { const n = performance.now(); window.__ft.push(n - l); l = n; requestAnimationFrame(f); }; requestAnimationFrame(f); });
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start');
await page.waitForTimeout(secs * 1000);
const { profile } = await cdp.send('Profiler.stop');
const ft = await page.evaluate(() => window.__ft);
const info = await page.evaluate(() => { const g = window.__gj, i = g.stage.renderer.info; return { calls: i.render.calls, tris: i.render.triangles, tex: i.memory.textures, hp: [g.F[0].hp, g.F[1].hp], pr: g.stage.renderer.getPixelRatio() }; });
await browser.close(); srv.close();
// self time per function
const dts = profile.timeDeltas, self = new Map(), byId = new Map(profile.nodes.map((n) => [n.id, n]));
let total = 0;
profile.samples.forEach((id, i) => { const n = byId.get(id), dt = (dts[i] || 0) / 1000; total += dt; const f = n.callFrame; const k = f.functionName || '(anon)'; const u = f.url.includes('game.js') ? `:${f.lineNumber}` : f.url ? ' [' + f.url.split('/').pop() + ']' : ''; const key = k + (k === '(anon)' ? u : ''); self.set(key, (self.get(key) || 0) + dt); });
// inclusive time for a few named functions
const parent = new Map(); for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
const incl = new Map(), WATCH = ['simStep', 'frame', 'render', 'hud', 'update', 'step', 'updateDrips', 'netReceive', 'updateCamera', 'sync', 'handleInput', 'roomTick', 'uploadTexture', 'setTexture2D', 'renderShadowMap', 'renderScene', 'projectObject', 'internalStep'];
profile.samples.forEach((id, i) => { const dt = (dts[i] || 0) / 1000; const seen = new Set(); for (let c = id; c; c = parent.get(c)) { const fn = byId.get(c).callFrame.functionName; if (WATCH.includes(fn) && !seen.has(fn)) { seen.add(fn); incl.set(fn, (incl.get(fn) || 0) + dt); } } });
ft.sort((a, b) => a - b);
const frames = ft.length, med = ft[frames >> 1], p90 = ft[(frames * 0.9) | 0];
console.log(`CPU x${rate} slower, ${secs}s: ${frames} frames, ${(frames / secs).toFixed(1)} fps, median ${med.toFixed(1)} ms, p90 ${p90.toFixed(1)} ms | draw calls ${info.calls}, triangles ${info.tris}, textures ${info.tex}, pixel ratio ${info.pr}`);
const idle = (self.get('(idle)') || 0) + (self.get('(program)') || 0);
console.log(`main thread busy ${(100 * (total - (self.get('(idle)') || 0)) / total).toFixed(0)}% | per frame: ${((total - (self.get('(idle)') || 0)) / frames).toFixed(1)} ms`);
console.log('--- inclusive ms per frame');
for (const [k, v] of [...incl].sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(18)} ${(v / frames).toFixed(2)}`);
console.log('--- top self ms per frame');
for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 22)) console.log(`  ${k.padEnd(34)} ${(v / frames).toFixed(2)}`);
