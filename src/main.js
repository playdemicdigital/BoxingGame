// Glass Jaw: game loop, match flow, HUD, lobby screens.
import { makeWorld, H } from './phys.js';
import { Fighter, P, NP, JAB, HOOK, DOWN, rot } from './fighter.js';
import { Stage, FighterView, uploadSkins } from './render.js';
import { Blood } from './fx.js';
import { Sfx } from './audio.js';
import { Input } from './input.js';
import { Net, cleanText } from './net.js';
import { PeerNet } from './peernet.js';
import { NetPlay } from './netplay.js';
import { Bot } from './bot.js';

const $ = (id) => document.getElementById(id);
const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);
const ROUND_T = 60, ROUNDS = 3;
const CORNER = [[0, -1.5, 0], [0, 1.5, Math.PI]];
const RING_NAMES = ['Southpaw', 'Haymaker', 'Slugger', 'Bruiser', 'Knuckles', 'Iron Chin', 'Canvasback', 'Mauler'];

const app = $('app');
const stage = new Stage($('c'));
const { world, mats } = makeWorld();
const F = [new Fighter(world, mats, 0), new Fighter(world, mats, 1)];
const V = [new FighterView(stage.scene, 0), new FighterView(stage.scene, 1)];
const blood = new Blood(stage.scene);
// Inside a Claude artifact the page may only talk through the artifact's own live room, which needs a
// signed-in viewer. The standalone web build (no claude:search tag) connects players directly instead,
// with no account at all.
const inArtifact = !!(window.claude && window.claude.use) || !!document.querySelector('meta[name="claude:search"]');
const sfx = new Sfx(), input = new Input(), net = inArtifact ? new Net() : new PeerNet(), np = new NetPlay();
const bots = [new Bot(0.55), new Bot(0.45)];

const S = {
  mode: 'attract',          // attract | bot | net
  screen: 'menu',
  me: 0, auth: true, bot: [true, true], names: ['Red', 'Blue'],
  ready: false, oppPeer: null, opp: null, oppSeen: false, accepted: false, goneT: 0,
  resultAt: 0, resultShown: false, forfeit: false,
};
const newG = () => ({ id: 0, ph: 'idle', r: 1, tl: ROUND_T, sc: [0, 0], pts: [], w: -1, how: '', pt: 0 });
let g = newG();
const cam = { dx: 0, dz: 1, rx: -1, rz: 0, px: 4, py: 2.2, pz: -5, lx: 0, ly: 1.1, lz: 0, shake: 0, orbit: 0.7, snap: true };
const tv = { x: 0, y: 0, z: 0 };
let hitFlash = 0, lastCount = -1, bleedT = [0, 0], prevDown = [false, false], prevPunch = [false, false];
const dbg = { paused: false, cam: null };
let pendingJoin = '';
try { pendingJoin = (new URLSearchParams(location.search).get('join') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); if (pendingJoin.length !== 4) pendingJoin = ''; } catch (e) {}
const timers = []; // {at, fn}
const after = (sec, fn) => timers.push({ at: performance.now() + sec * 1000, fn });

// ------------------------------------------------------------------------------------------
// screens
// ------------------------------------------------------------------------------------------
const SCREENS = ['menu', 'join', 'room', 'result', 'how', 'confirm'];
function show(name) {
  S.screen = name;
  for (const s of SCREENS) $(s).hidden = s !== name;
  const playing = name === 'game' || name === 'confirm';
  $('hud').hidden = !(playing || name === 'result');
  $('controls').hidden = name !== 'game';
  if (name === 'join') renderGames();
  if (name === 'room') renderRoom();
  if (name === 'menu') renderMenu();
}
let toastT = 0;
function toast(msg, sec = 3) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); toastT = performance.now() + sec * 1000; }
let bannerT = 0;
function banner(text, sub = '', sec = 1.4) {
  const b = $('banner'); b.textContent = text;
  if (sub) { const s = document.createElement('small'); s.textContent = sub; b.appendChild(s); }
  b.classList.remove('show'); void b.offsetWidth; b.classList.add('show', 'hold');
  bannerT = performance.now() + sec * 1000;
}

function layout() {
  const W = window.innerWidth, Hh = window.innerHeight;
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const turn = coarse && Hh > W * 1.05; // phone held upright: draw the game sideways so it is still landscape
  let gw = W, gh = Hh;
  if (turn) { gw = Hh; gh = W; app.style.transform = `translateX(${W}px) rotate(90deg)`; } else app.style.transform = 'none';
  app.style.width = gw + 'px'; app.style.height = gh + 'px';
  input.rot = turn;
  app.style.fontSize = Math.max(10, Math.min(20, Math.min(gh / 24, gw / 46))) + 'px';
  app.classList.toggle('tall', gw / gh < 1.15);
  stage.resize(gw, gh);
}

// ------------------------------------------------------------------------------------------
// match flow (runs on the host, or locally for CPU fights)
// ------------------------------------------------------------------------------------------
function resetVisuals() { V[0].reset(); V[1].reset(); blood.reset(); bleedT = [0, 0]; }
function matchStart() {
  g = newG(); g.id = 1 + ((Math.random() * 1e9) | 0); g.ph = '';
  S.resultShown = false; S.forfeit = false;
  for (const f of F) if (f.kin) { f.d.ko = false; f.netDown = false; f.hp = 100; f.st = 100; f.kd = 0; f.headDmg = 0; }
  setPhase('intro');
}
function setPhase(ph) { const prev = g.ph; g.ph = ph; g.pt = 0; if (ph === 'intro') g.tl = ROUND_T; onPhase(prev); }
function endRound() {
  const p0 = Math.round(F[1].dmgTaken + 30 * F[1].kd), p1 = Math.round(F[0].dmgTaken + 30 * F[0].kd);
  g.pts.push([p0, p1]);
  if (p0 > p1) g.sc[0]++; else if (p1 > p0) g.sc[1]++;
  setPhase('roundEnd');
}
function finish(w, how) { g.w = w; g.how = how; setPhase('matchEnd'); }
function decision() {
  let w = g.sc[0] > g.sc[1] ? 0 : g.sc[1] > g.sc[0] ? 1 : -1;
  if (w < 0) { let a = 0, b = 0; for (const p of g.pts) { a += p[0]; b += p[1]; } w = a > b ? 0 : b > a ? 1 : -1; }
  finish(w, w < 0 ? 'Draw' : 'Decision');
}
function authUpdate(dt) {
  g.pt += dt;
  const cd = (i) => F[i].isDown && F[i].d.counted;
  if (g.ph === 'intro') { if (g.pt > 3.0) setPhase('fight'); }
  else if (g.ph === 'fight' || g.ph === 'kd') {
    const k0 = F[0].d.ko && F[0].isDown, k1 = F[1].d.ko && F[1].isDown;
    if (k0 || k1) { finish(k0 && k1 ? -1 : k0 ? 1 : 0, k0 && k1 ? 'Double knockout' : F[k0 ? 0 : 1].d.tko ? 'TKO' : 'KO'); return; }
    if (g.ph === 'fight') {
      g.tl = Math.max(0, g.tl - dt);
      if (cd(0) || cd(1)) setPhase('kd');
      else if (g.tl <= 0) endRound();
    } else if (!cd(0) && !cd(1) && g.pt > 0.6) setPhase('fight');
  } else if (g.ph === 'roundEnd') {
    if (g.pt > 5) { if (g.r >= ROUNDS) decision(); else { g.r++; setPhase('intro'); } }
  } else if (g.ph === 'matchEnd' && S.mode === 'attract') { if (g.pt > 7) matchStart(); }
}
// Runs on every client whenever the phase changes; each side resets only the fighters it simulates.
function onPhase(prev) {
  const ph = g.ph, quiet = S.mode === 'attract';
  for (let i = 0; i < 2; i++) {
    const f = F[i]; if (f.kin) continue;
    if (ph === 'intro') { const c = CORNER[i]; if (g.r === 1) f.fresh(c[0], c[1], c[2]); else f.newRound(c[0], c[1], c[2], false); f.canAct = false; }
    else f.canAct = ph === 'fight' || ph === 'kd';
  }
  lastCount = -1;
  if (ph === 'intro') {
    if (g.r === 1) resetVisuals();
    cam.snap = true;
    if (!quiet) banner(`Round ${g.r}`, g.r === ROUNDS ? 'Final round' : g.r === 1 ? 'Touch gloves' : 'Seconds out', 2.3);
  } else if (ph === 'fight') {
    if (prev === 'intro' && !quiet) { banner('Fight!', '', 0.9); sfx.bell(1); }
  } else if (ph === 'kd') { if (!quiet) { banner('Down!', '', 1.0); sfx.cheer(1); } }
  else if (ph === 'roundEnd') {
    if (!quiet) {
      sfx.bell(2);
      const p = g.pts[g.pts.length - 1] || [0, 0], w = p[0] === p[1] ? -1 : p[0] > p[1] ? 0 : 1;
      banner(`End of round ${g.r}`, w < 0 ? 'Even round' : `${S.names[w]} takes it ${p[w]} to ${p[1 - w]}`, 4.6);
    }
  } else if (ph === 'matchEnd') {
    if (!quiet) {
      sfx.bell(3); sfx.cheer(1.6);
      const ko = g.how === 'KO' || g.how === 'TKO' || g.how === 'Double knockout';
      banner(ko ? (g.how === 'TKO' ? 'TKO!' : 'K.O.!') : g.how === 'Forfeit' ? 'Forfeit' : 'Final bell', g.w >= 0 ? `${S.names[g.w]} wins` : 'Nobody wins', 3);
      S.resultAt = performance.now() + (ko ? 3200 : 2200); S.resultShown = false;
    }
  }
}
function showResult() {
  S.resultShown = true;
  bannerT = 0; $('banner').classList.remove('show', 'hold'); // the result card says it all
  const w = g.w, mine = w === S.me;
  $('resHow').textContent = g.how === 'KO' ? 'By knockout' : g.how === 'TKO' ? 'By technical knockout · three knockdowns' : g.how === 'Decision' ? 'By decision' : g.how;
  $('resTitle').textContent = w < 0 ? 'No winner' : mine ? 'You win' : `${S.names[w]} wins`;
  $('resLine').textContent = w < 0 ? 'Dead even after three rounds.' : mine ? 'Hand raised, lights on you.' : 'Shake it off and ask for the rematch.';
  const tb = $('resTable'); tb.textContent = '';
  const row = (cells, tag = 'td', win = -1) => { const tr = document.createElement('tr'); cells.forEach((c, i) => { const e = document.createElement(i === 0 ? 'td' : tag); e.textContent = c; if (i - 1 === win) e.className = 'w'; tr.appendChild(e); }); tb.appendChild(tr); };
  row(['', S.names[0], S.names[1]], 'th');
  g.pts.forEach((p, i) => row([`Round ${i + 1}`, p[0], p[1]], 'td', p[0] === p[1] ? -1 : p[0] > p[1] ? 0 : 1));
  if (!g.pts.length) row(['Rounds', '–', '–']);
  row(['Knockdowns', F[1].kdTotal, F[0].kdTotal]);
  const again = $('resAgain');
  again.disabled = S.mode === 'net' && (S.forfeit || !S.opp);
  again.firstChild.textContent = 'Rematch ';
  $('resAgainS').textContent = S.mode === 'net' ? (S.forfeit ? 'opponent left' : 'both corners must agree') : 'same again';
  show('result');
}

// ------------------------------------------------------------------------------------------
// starting each kind of fight
// ------------------------------------------------------------------------------------------
function startAttract() {
  S.mode = 'attract'; S.auth = true; S.bot = [true, true]; S.me = 0; S.names = ['Red', 'Blue'];
  F[0].setKinematic(false); F[1].setKinematic(false);
  matchStart();
}
function startPractice() {
  S.mode = 'bot'; S.auth = true; S.bot = [false, true]; S.me = 0; S.names = [net.name, 'CPU'];
  F[0].setKinematic(false); F[1].setKinematic(false);
  bots[1] = new Bot(0.5);
  show('game'); matchStart();
}
function startNet(asHost) {
  S.mode = 'net'; S.me = asHost ? 0 : 1; S.auth = asHost; S.bot = [false, false];
  F[0].setKinematic(!asHost); F[1].setKinematic(asHost);
  np.reset(); pend.length = 0; flinch.length = 0; linkWarned = false;
  const on = S.opp ? cleanText(S.opp.presence.n, 14) || 'Fighter' : 'Fighter';
  S.names = asHost ? [net.name, on] : [on, net.name];
  S.ready = false; net.send({ rdy: 0 });
  show('game');
  if (asHost) { net.setHostState(2); matchStart(); }
}
function leaveNet(msg) {
  net.leave(); S.oppPeer = null; S.opp = null; S.oppSeen = false; S.accepted = false; S.ready = false; S.goneT = 0;
  if (msg) toast(msg, 4);
  startAttract(); show('menu');
}

// ------------------------------------------------------------------------------------------
// hits and their effects
// ------------------------------------------------------------------------------------------
function worldPoint(i, part, lp) {
  const b = F[i].bodies[part]; rot(b.quaternion, lp[0], lp[1], lp[2], tv);
  tv.x += b.position.x; tv.y += b.position.y; tv.z += b.position.z; return tv;
}
function applyResult(v, res, headTotal, silent) {
  // silent: the answer to a punch this device threw online. Its impact was already shown when it landed here.
  if (silent) for (let i = pend.length - 1; i >= 0; i--) if (pend[i].id === res.id) pend.splice(i, 1);
  if (res.ign) return;
  const quiet = S.mode === 'attract';
  const p = worldPoint(v, res.part, res.lp), px = p.x, py = p.y, pz = p.z;
  if (!silent && !quiet) sfx.punch(res.dmg * 1.1 + (res.type === HOOK ? 3 : 1), res.blk > 0);
  V[v].markHit(res.part, res.lp, res.dmg, res.blk > 0, headTotal);
  const d = res.dir;
  if (res.blk) { if (!silent) blood.spray(px, py, pz, -d[0], 0.5, -d[2], 4, 2.2, 0.8, 1); }
  else if (res.dmg >= 1.5) {
    blood.spray(px, py, pz, d[0], d[1] + 0.3, d[2], 5 + Math.min(8, res.dmg | 0), 3.2, 0.7, 1);
    if (res.part === P.HEAD && headTotal > 12 && res.dmg >= 2.5) {
      const n = Math.min(26, Math.round(2 + res.dmg * 1.1 + headTotal * 0.11));
      blood.spray(px, py, pz, d[0], d[1] + 0.25, d[2], n, 2.2 + res.dmg * 0.22, 0.55, 0);
      // some of it ends up on the glove that did it
      if (headTotal > 22) {
        const a = F[1 - v], view = V[1 - v];
        let best = 0, bd = 1e9;
        for (let k = 0; k < 2; k++) { const fb = a.bodies[k === 0 ? P.LFA : P.RFA]; const dd = Math.hypot(fb.position.x - px, fb.position.y - py, fb.position.z - pz); if (dd < bd) { bd = dd; best = k; } }
        if (bd < 0.6) view.gloveSkins[best].blood(0.35 + Math.random() * 0.3, 0.3 + Math.random() * 0.4, 0.012 + Math.random() * 0.012, view.rand, Math.random() < 0.4);
      }
    } else if (res.part !== P.HEAD && res.dmg > 6 && F[v].headDmg > 35) {
      const h = F[v].headPos; blood.spray(h.x, h.y - 0.05, h.z, d[0], 0.2, d[2], 4, 1.6, 0.5, 0); // coughs it up
    }
  }
  if (!quiet && S.screen === 'game') {
    if (v === S.me) { cam.shake = Math.min(0.09, cam.shake + res.dmg * 0.006); if (!res.blk) hitFlash = Math.min(1, hitFlash + res.dmg * 0.07); }
    else cam.shake = Math.min(0.05, cam.shake + res.dmg * 0.0025);
  }
  if (res.kd && !quiet) sfx.cheer(1.3);
}
const hits = [], due = [];
// Online, the victim's device decides what a hit did, and its answer takes a moment to come back.
// Until then the puncher's screen shows its own best guess: spray, a flinch, and the health coming off.
const pend = [];     // { id, dmg, at }  damage shown ahead of the answer
const flinch = [];   // { part, dx, dy, dz, amp, t0 }
const CHAIN = (() => { // how far each body part is from each other one, counted in joints
  const link = [[0, 1], [1, 2], [1, 3], [3, 4], [1, 5], [5, 6], [0, 7], [7, 8], [0, 9], [9, 10]];
  const d = []; for (let i = 0; i < NP; i++) { d.push(new Array(NP).fill(99)); d[i][i] = 0; }
  for (let n = 0; n < NP; n++) for (const [a, b] of link) for (let i = 0; i < NP; i++) {
    if (d[i][a] + 1 < d[i][b]) d[i][b] = d[i][a] + 1;
    if (d[i][b] + 1 < d[i][a]) d[i][a] = d[i][b] + 1;
  }
  return d.map((row) => row.map((k) => Math.pow(0.58, k)));
})();
function predictHit(v, h, now) {
  const f = F[v], est = f.estimateHit(h);
  const p = worldPoint(v, h.part, h.lp), d = h.dir;
  blood.spray(p.x, p.y, p.z, est.blk ? -d[0] : d[0], 0.5, est.blk ? -d[2] : d[2], est.blk ? 4 : 6, est.blk ? 2.2 : 3.0, 0.8, 1);
  if (f.isDown) return;
  pend.push({ id: h.id, dmg: est.dmg, at: now });
  const amp = Math.min(0.1, h.pow * (h.type === HOOK ? 0.0085 : 0.0055)) * (est.blk ? 0.4 : 1);
  flinch.push({ part: h.part, dx: d[0], dy: d[1] * 0.4, dz: d[2], amp, t0: now });
  if (flinch.length > 4) flinch.shift();
}
// nudge the copy of the opponent that this device shows, in the direction it was just hit
function applyFlinch(rf, now) {
  for (let k = flinch.length - 1; k >= 0; k--) {
    const fl = flinch[k], x = (now - fl.t0) / 60;
    if (x > 7.5) { flinch.splice(k, 1); continue; }
    const a = fl.amp * x * Math.exp(1 - x), w = CHAIN[fl.part];
    for (let i = 0; i < NP; i++) { const o = i * 3, m = a * w[i]; rf.kp[o] += fl.dx * m; rf.kp[o + 1] += fl.dy * m; rf.kp[o + 2] += fl.dz * m; }
  }
}
function pendingDmg(now) {
  let sum = 0;
  for (let i = pend.length - 1; i >= 0; i--) { if (now - pend[i].at > 1500) pend.splice(i, 1); else sum += pend[i].dmg; }
  return sum;
}
function routeHit(a, h, now) {
  const v = 1 - a;
  if (F[v].kin) { // online: the victim's own device decides what this hit did
    np.addOutHit(h, now);
    sfx.punch(h.pow * 0.8 + (h.type === HOOK ? 3 : 1), F[v].blocking);
    cam.shake = Math.min(0.05, cam.shake + h.pow * 0.003);
    predictHit(v, h, now);
  } else {
    const res = F[v].receiveHit(h, 0.6);
    applyResult(v, res, F[v].headDmg, false);
  }
}
function onEvent(i, e) {
  const quiet = S.mode === 'attract';
  if (e.t === 'swing') { if (!quiet) sfx.swing(); }
  else if (e.t === 'down') downFx(i);
  else if (e.t === 'gassed' && !quiet && (S.mode !== 'net' || i === S.me)) {
    // out of stamina: flash that fighter's bar; the marker on it shows how far there is to recover
    const el = $(i === S.me ? 'stw0' : 'stw1'); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    if (i === S.me) { toast('Gassed. No guard and no power until your stamina is back to the mark.', 2.6); sfx.thud(); }
  } else if (e.t === 'recovered' && i === S.me && !quiet) sfx.tick();
}
function downFx(i) {
  if (S.mode === 'attract') return;
  after(0.42, () => { sfx.thud(); cam.shake = Math.min(0.08, cam.shake + 0.04); });
  sfx.cheer(1);
}

// ------------------------------------------------------------------------------------------
// simulation
// ------------------------------------------------------------------------------------------
function simStep(now) {
  for (let i = 0; i < 2; i++) {
    const f = F[i], o = F[1 - i]; if (f.kin) continue;
    f.aimYaw = Math.atan2(o.pos.x - f.pos.x, o.pos.z - f.pos.z);
    f.tgtHead = o.headPos; f.oppPos = o.pos;
    if (S.bot[i]) bots[i].update(H, f, o);
  }
  F[0].update(H); F[1].update(H);
  for (let i = 0; i < 2; i++) {
    if (F[i].kin) continue;
    hits.length = 0; F[i].checkHits(F[1 - i], hits);
    for (const h of hits) routeHit(i, h, now);
  }
  world.step(H);
  for (let i = 0; i < 2; i++) { const ev = F[i].ev; for (const e of ev) onEvent(i, e); ev.length = 0; }
}
function handleInput() {
  const playing = S.screen === 'game' && S.mode !== 'attract';
  if (playing) {
    const f = F[S.me], [jx, jy] = input.move();
    f.inp.mx = cam.dx * jy + cam.rx * jx; f.inp.mz = cam.dz * jy + cam.rz * jx;
    f.inp.block = input.block;
    for (const a of input.q) {
      if (f.state === DOWN) { f.mash(); continue; }
      if (a === 'jl') f.punch(0, JAB); else if (a === 'jr') f.punch(1, JAB);
      else if (a === 'hl') f.punch(0, HOOK); else if (a === 'hr') f.punch(1, HOOK);
    }
  } else if (S.mode !== 'attract' && !F[S.me].kin) { F[S.me].inp.mx = 0; F[S.me].inp.mz = 0; F[S.me].inp.block = false; }
  input.q.length = 0;
}

// ------------------------------------------------------------------------------------------
// online play
// ------------------------------------------------------------------------------------------
const PHASES = { intro: 1, fight: 1, kd: 1, roundEnd: 1, matchEnd: 1 };
function followG(pg) {
  if (!pg || typeof pg !== 'object' || !PHASES[pg.ph]) return;
  const id = num(pg.id), r = Math.max(1, Math.min(ROUNDS, num(pg.r, 1) | 0));
  if (!id) return;
  if (S.mode !== 'net' || id !== g.id) {
    if (pg.ph === 'matchEnd' && S.mode !== 'net') return; // joined after it ended: wait for the next one
    startNet(false); g = newG(); g.id = id; g.ph = '';
    S.resultShown = false; S.forfeit = false;
  }
  const changed = pg.ph !== g.ph || r !== g.r, prev = g.ph;
  g.r = r; g.tl = Math.max(0, Math.min(ROUND_T, num(pg.tl, ROUND_T)));
  if (Array.isArray(pg.sc)) g.sc = [num(pg.sc[0]) | 0, num(pg.sc[1]) | 0];
  if (Array.isArray(pg.pts)) g.pts = pg.pts.slice(0, ROUNDS).filter(Array.isArray).map((p) => [num(p[0]) | 0, num(p[1]) | 0]);
  g.w = pg.w === 0 || pg.w === 1 ? pg.w : -1; g.how = cleanText(pg.how, 20);
  if (changed) { g.ph = pg.ph; g.pt = 0; onPhase(prev); }
}
function opponentLeft() {
  const inFight = S.mode === 'net' && g.ph !== 'matchEnd';
  S.oppPeer = null; S.opp = null; S.goneT = 0; S.ready = false;
  net.send({ opp: null, rdy: 0, g: { ph: 'lobby' } }); net.setHostState(0);
  if (S.mode === 'net') {
    if (inFight) { S.auth = true; finish(S.me, 'Forfeit'); S.forfeit = true; toast('Your opponent left the fight.', 4); }
    else { S.forfeit = true; if (S.screen === 'result') showResult(); toast('Your opponent left.', 3); }
  } else toast('The challenger left.', 3);
}
function roomTick(dt) {
  if (!net.ch) return;
  const others = net.others(), mine = net.me();
  if (net.role === 'h') {
    let opp = S.oppPeer ? others.find((p) => p.peer === S.oppPeer && p.presence && p.presence.ro === 'g') : null;
    if (S.oppPeer && !opp) { S.goneT += dt; if (S.goneT > 3) opponentLeft(); } else S.goneT = 0;
    if (!S.oppPeer && !(S.mode === 'net' && S.forfeit)) {
      const gs = others.filter((p) => p.presence && p.presence.ro === 'g').sort((a, b) => num(a.presence.jt) - num(b.presence.jt));
      if (gs.length) {
        S.oppPeer = gs[0].peer; opp = gs[0];
        net.send({ opp: S.oppPeer }); net.setHostState(1);
        toast(`${cleanText(opp.presence.n, 14) || 'A challenger'} stepped into the blue corner.`);
        sfx.bell(1);
      }
    }
    S.opp = opp || null;
    if (S.opp && S.ready && S.opp.presence.rdy === 1 && (S.mode !== 'net' || (g.ph === 'matchEnd' && !S.forfeit))) startNet(true);
  } else {
    const host = others.find((p) => p.presence && p.presence.ro === 'h');
    if (!host) {
      S.goneT += dt; S.opp = null;
      if (S.goneT > (S.oppSeen ? 3 : net.joinWait) || (!S.oppSeen && net.joinFailed && S.goneT > 0.6)) {
        if (S.mode === 'net' && g.ph !== 'matchEnd') { const m = 'The host left the fight.'; leaveNet(m); }
        else leaveNet(S.oppSeen ? 'The host left.' : 'That fight is no longer open.');
      }
      return;
    }
    S.goneT = 0; S.oppSeen = true; S.opp = host;
    const acc = host.presence.opp;
    if (mine && acc && acc !== mine.peer) { leaveNet('That fight is already full.'); return; }
    S.accepted = !!(mine && acc === mine.peer);
    if (S.accepted) followG(host.presence.g);
  }
}
function netReceive(now) {
  const rf = F[1 - S.me], pr = S.opp && S.opp.presence;
  if (pr) np.receive(pr, now, rf, (res, head) => applyResult(1 - S.me, res, head, true), S.opp.at);
  if (np.sample(now, rf) && flinch.length) applyFlinch(rf, now);
  due.length = 0; np.dueHits(now, due);
  for (const h of due) { const f = F[S.me], res = f.receiveHit(h, 1); np.addResult(res, f.headDmg); applyResult(S.me, res, f.headDmg, false); }
  // sounds for things the other fighter does
  const dn = rf.netDown, pu = rf.netPunch, i = 1 - S.me;
  if (dn && !prevDown[i]) downFx(i);
  if (pu && !prevPunch[i]) sfx.swing();
  prevDown[i] = dn; prevPunch[i] = pu;
}
let lastSend = 0;
function netSend(now) {
  if (now - lastSend < (net.sendEvery || 32)) return; lastSend = now;
  const pl = np.payload(F[S.me], now);
  if (net.role === 'h') pl.g = { id: g.id, ph: g.ph, r: g.r, tl: Math.round(g.tl * 10) / 10, sc: g.sc, w: g.w, how: g.how, pts: g.pts };
  net.send(pl);
}

// ------------------------------------------------------------------------------------------
// HUD, camera
// ------------------------------------------------------------------------------------------
const hc = {};
function setT(id, v, fmt) { if (hc[id] !== v) { hc[id] = v; $(id).style.transform = fmt(v); } }
function setTxt(id, v) { if (hc[id] !== v) { hc[id] = v; $(id).textContent = v; } }
const sx = (v) => `scaleX(${v})`;
function hud() {
  const a = F[S.me], b = F[1 - S.me];
  const ha = Math.max(0, Math.round(a.hp)) / 100, hb = Math.max(0, Math.round(b.hp - (pend.length ? pendingDmg(performance.now()) : 0))) / 100;
  setT('hp0', ha, sx); setT('hpg0', ha, sx); setT('hp1', hb, sx); setT('hpg1', hb, sx);
  setT('st0', Math.round(a.st) / 100, sx); setT('st1', Math.round(b.st) / 100, sx);
  const low = a.st < 14;
  if (hc.low !== low) { hc.low = low; $('stw0').classList.toggle('low', low); }
  const gas0 = !!a.exh, gas1 = !!b.exh;
  if (hc.gas0 !== gas0) { hc.gas0 = gas0; $('stw0').classList.toggle('gassed', gas0); }
  if (hc.gas1 !== gas1) { hc.gas1 = gas1; $('stw1').classList.toggle('gassed', gas1); }
  setTxt('n0', S.names[S.me]); setTxt('n1', S.names[1 - S.me]);
  if (hc.me !== S.me) { hc.me = S.me; $('side0').classList.toggle('blue', S.me === 1); $('side1').classList.toggle('blue', S.me === 0); }
  const pk = g.sc[S.me] + '/' + g.sc[1 - S.me];
  if (hc.pk !== pk) {
    hc.pk = pk;
    for (const [id, n] of [['pips0', g.sc[S.me]], ['pips1', g.sc[1 - S.me]]]) { const el = $(id); el.textContent = ''; for (let i = 0; i < 2; i++) { const p = document.createElement('i'); if (i < n) p.className = 'on'; el.appendChild(p); } }
  }
  setTxt('rnd', g.ph === 'matchEnd' ? 'FINAL' : `ROUND ${g.r}`);
  const t = Math.ceil(g.tl); setTxt('time', `${(t / 60) | 0}:${String(t % 60).padStart(2, '0')}`);
  // buttons
  if (S.screen === 'game') {
    const weak = gas0, bOff = gas0 || (a.blk.cd > 0 && !a.blk.on);
    if (hc.weak !== weak) { hc.weak = weak; for (const id of ['bJL', 'bJR', 'bHL', 'bHR']) $(id).classList.toggle('weak', weak); }
    if (hc.bOff !== bOff) { hc.bOff = bOff; $('bBlock').classList.toggle('off', bOff); }
    // while the guard is up the button shows the stamina it is burning through
    setT('blockFill', a.blk.on ? Math.round(Math.max(0, a.st) / 100 * 25) / 25 : 0, sx);
    const down = a.state === DOWN && a.d.counted && !a.d.ko && (g.ph === 'kd' || g.ph === 'fight');
    if (hc.gu !== down) { hc.gu = down; $('getup').hidden = !down; }
    if (down) setT('getupFill', Math.round(Math.min(1, a.d.meter / a.d.need) * 25) / 25, sx);
  }
  // the count
  if (g.ph === 'kd' || g.ph === 'fight') {
    let who = -1; for (let i = 0; i < 2; i++) if (F[i].isDown && F[i].d.counted && !F[i].d.ko) who = i;
    if (who >= 0) {
      const c = F[who].d.count;
      if (c !== lastCount && c >= 1 && S.mode !== 'attract') { lastCount = c; banner(String(c), who === S.me ? 'Get up!' : `${S.names[who]} is down`, 1.05); sfx.tick(); }
    } else lastCount = -1;
  }
}
function updateCamera(dt) {
  const me = F[S.me], op = F[1 - S.me];
  const mx = (F[0].pos.x + F[1].pos.x) / 2, mz = (F[0].pos.z + F[1].pos.z) / 2;
  let tx, ty, tz, lx, ly, lz;
  const orbit = S.screen !== 'game' && S.screen !== 'confirm' || S.mode === 'attract' || (g.ph === 'matchEnd' && g.pt > 1.2);
  if (orbit) {
    cam.orbit += dt * 0.13;
    const R = S.mode === 'attract' ? 5.6 : 4.4;
    tx = mx * 0.6 + Math.sin(cam.orbit) * R; tz = mz * 0.6 + Math.cos(cam.orbit) * R; ty = 2.0;
    lx = mx; ly = 1.05; lz = mz;
  } else {
    let dx = op.pos.x - me.pos.x, dz = op.pos.z - me.pos.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
    if (cam.snap) { cam.dx = dx; cam.dz = dz; }
    const k = 1 - Math.exp(-dt * (d < 0.55 ? 1.5 : 5.5));
    cam.dx += (dx - cam.dx) * k; cam.dz += (dz - cam.dz) * k;
    const l = Math.hypot(cam.dx, cam.dz) || 1; cam.dx /= l; cam.dz /= l;
    cam.rx = -cam.dz; cam.rz = cam.dx;
    const down = me.isDown, back = down ? 2.6 : 2.05, side = 1.2, up = down ? 2.6 : 2.75;
    tx = me.pos.x - cam.dx * back + cam.rx * side; tz = me.pos.z - cam.dz * back + cam.rz * side; ty = up;
    const ahead = Math.max(0.9, Math.min(d, 2.4)) * 0.6;
    lx = me.pos.x + cam.dx * ahead + cam.rx * 0.2; lz = me.pos.z + cam.dz * ahead + cam.rz * 0.2; ly = down ? 0.75 : 1.22;
  }
  const kp = cam.snap ? 1 : 1 - Math.exp(-dt * (orbit ? 2.5 : 7));
  cam.px += (tx - cam.px) * kp; cam.py += (ty - cam.py) * kp; cam.pz += (tz - cam.pz) * kp;
  cam.lx += (lx - cam.lx) * kp; cam.ly += (ly - cam.ly) * kp; cam.lz += (lz - cam.lz) * kp;
  cam.snap = false;
  cam.shake *= Math.exp(-dt * 9);
  const s = cam.shake, c = stage.camera;
  c.position.set(cam.px + (Math.random() - 0.5) * s, cam.py + (Math.random() - 0.5) * s, cam.pz + (Math.random() - 0.5) * s);
  c.lookAt(cam.lx, cam.ly, cam.lz);
  if (dbg.cam) { c.position.set(dbg.cam[0], dbg.cam[1], dbg.cam[2]); c.lookAt(dbg.cam[3], dbg.cam[4], dbg.cam[5]); }
}

// ------------------------------------------------------------------------------------------
// lobby screens
// ------------------------------------------------------------------------------------------
function renderMenu() {
  const st = $('mStatus'), on = net.connected, m = net.menuInfo();
  st.className = 'status' + (m.ok ? ' ok' : m.bad ? ' bad' : '');
  setTxt('mStatus', m.text);
  $('mHost').disabled = !on; $('mJoin').disabled = !on;
  setTxt('mJoinN', m.join);
  if (on && pendingJoin) { const c = pendingJoin; pendingJoin = ''; joinGame(c); } // arrived by an invite link
}
let gamesSig = null;
function renderGames() {
  const box = $('games'), list = net.games();
  if (net.kind === 'p2p') {
    setTxt('joinLede', 'Open fights show up here within a few seconds. Or type the four-letter code your friend sees on their screen.');
    setTxt('noGames', 'Looking for open fights… Got a code from a friend? Enter it below.');
  }
  // only rebuild when the list really changed, so a button is never swapped out from under a finger
  const sig = list.map((gm) => gm.code + ':' + gm.name).join('|');
  if (sig === gamesSig && box.childElementCount === list.length) return;
  gamesSig = sig; box.textContent = '';
  for (const gm of list) {
    const b = document.createElement('button'); b.type = 'button';
    const a = document.createElement('span'); a.textContent = `${gm.name}'s fight`;
    const c = document.createElement('b'); c.textContent = gm.code;
    b.append(a, c); b.addEventListener('click', () => joinGame(gm.code)); box.appendChild(b);
  }
  box.hidden = !list.length; $('noGames').hidden = !!list.length;
}
function renderRoom() {
  const host = net.role === 'h', on = S.opp ? cleanText(S.opp.presence.n, 14) || 'Fighter' : '';
  $('roomCode').textContent = net.code || '----';
  $('rc0').textContent = host ? net.name : on || 'Finding host…'; $('rc1').textContent = host ? on || 'Open corner' : net.name;
  const oppRdy = !!(S.opp && S.opp.presence.rdy === 1);
  const mark = (id, rdy, label) => { const e = $(id); e.textContent = rdy ? 'Ready' : label; e.className = rdy ? 'rdy' : ''; };
  mark('rs0', host ? S.ready : oppRdy, 'Red corner'); mark('rs1', host ? oppRdy : S.ready, 'Blue corner');
  const can = !!S.opp && (host || S.accepted), b = $('roomReady');
  b.disabled = !can; b.firstChild.textContent = S.ready ? 'Ready ' : "I'm ready ";
  $('roomReadyS').textContent = !can ? (host ? 'waiting for a challenger' : 'joining…') : S.ready ? (oppRdy ? 'starting…' : `waiting for ${on}`) : oppRdy ? `${on} is ready` : 'tap when you are set';
  const link = host ? net.inviteUrl() : null;
  $('roomHint').textContent = !host ? 'You are in the blue corner. The bell rings when both fighters are ready.'
    : net.kind === 'room' ? 'Your friend opens this same page, taps Join a fight and picks your name. They need to be signed in and invited to the page.'
      : link ? 'Send your friend the invite link, or have them open this page, tap Join a fight and enter this code. Nobody needs an account.'
        : 'Your friend opens this same page, taps Join a fight and enters this code. Nobody needs an account.';
  const inv = $('roomInvite'); if (inv.hidden !== !link) inv.hidden = !link;
}
async function hostGame() {
  sfx.unlock();
  if (!net.connected) { toast('The lobby is not connected yet.'); return; }
  try { await net.host(); } catch (e) { toast('Could not open a fight. Try again.'); return; }
  S.oppPeer = null; S.opp = null; S.ready = false; S.goneT = 0; S.forfeit = false;
  show('room');
}
async function joinGame(code) {
  sfx.unlock();
  if (!net.connected) { toast('The lobby is not connected yet.'); return; }
  if (!code || code.length !== 4) { toast('Fight codes are four letters.'); return; }
  try { await net.join(code); } catch (e) { toast('Could not join that fight.'); return; }
  S.opp = null; S.oppSeen = false; S.accepted = false; S.ready = false; S.goneT = 0; S.forfeit = false;
  show('room');
}
function bindUI() {
  const nm = $('name');
  let saved = ''; try { saved = localStorage.getItem('gj.name') || ''; } catch (e) {}
  nm.value = cleanText(saved, 14) || RING_NAMES[(Math.random() * RING_NAMES.length) | 0];
  net.name = nm.value;
  nm.addEventListener('input', () => { net.setName(nm.value); try { localStorage.setItem('gj.name', net.name); } catch (e) {} });
  nm.addEventListener('keydown', (e) => { if (e.key === 'Enter') nm.blur(); });
  $('mHost').addEventListener('click', hostGame);
  $('mJoin').addEventListener('click', () => { sfx.unlock(); show('join'); });
  $('mBot').addEventListener('click', () => { sfx.unlock(); startPractice(); });
  $('mHow').addEventListener('click', () => show('how'));
  $('howBack').addEventListener('click', () => show('menu'));
  $('mSound').addEventListener('click', () => { sfx.unlock(); sfx.setMuted(!sfx.muted); $('mSound').textContent = sfx.muted ? 'Sound off' : 'Sound on'; });
  $('mFull').addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else { await document.documentElement.requestFullscreen(); try { await screen.orientation.lock('landscape'); } catch (e) {} }
    } catch (e) { toast('Full screen is not available here. Turn your phone sideways instead.'); }
  });
  $('joinBack').addEventListener('click', () => show('menu'));
  $('codeGo').addEventListener('click', () => joinGame($('codeIn').value.toUpperCase().replace(/[^A-Z]/g, '')));
  $('roomReady').addEventListener('click', () => { sfx.unlock(); S.ready = !S.ready; net.send({ rdy: S.ready ? 1 : 0 }); renderRoom(); });
  $('roomLeave').addEventListener('click', () => leaveNet(''));
  $('roomInvite').addEventListener('click', async () => {
    const url = net.inviteUrl(); if (!url) return;
    const text = `Fight me in Glass Jaw. Code ${net.code}`;
    try { if (navigator.share) { await navigator.share({ title: 'Glass Jaw', text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); toast('Invite link copied. Paste it to your friend.', 3); }
    catch (e) { toast(`Tell your friend the code ${net.code}.`, 4); }
  });
  $('resAgain').addEventListener('click', () => {
    if (S.mode === 'net') { S.ready = true; net.send({ rdy: 1 }); $('resAgainS').textContent = 'waiting for the other corner…'; $('resAgain').disabled = true; }
    else startPractice();
  });
  $('resLeave').addEventListener('click', () => { if (S.mode === 'net' || net.ch) leaveNet(''); else { startAttract(); show('menu'); } });
  $('quit').addEventListener('click', () => { if (S.screen === 'game') show('confirm'); });
  $('cNo').addEventListener('click', () => show('game'));
  $('cYes').addEventListener('click', () => { if (S.mode === 'net') leaveNet(''); else { startAttract(); show('menu'); } });
  input.bind({ zone: $('zone'), base: $('stick'), knob: $('knob'), jl: $('bJL'), jr: $('bJR'), hl: $('bHL'), hr: $('bHR'), block: $('bBlock'), getup: $('getup') });
  window.addEventListener('resize', layout);
  window.addEventListener('orientationchange', () => setTimeout(layout, 200));
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  net.onChange = () => { if (S.screen === 'menu') renderMenu(); else if (S.screen === 'join') renderGames(); };
}

// ------------------------------------------------------------------------------------------
// main loop
// ------------------------------------------------------------------------------------------
let last = performance.now(), acc = 0, uiT = 0;
// Frame pacing: steps the picture quality down while frames come slowly, and feeds the small readout.
const MAX_STEPS = 12; // physics steps one frame may catch up on: the fight stays full speed down to 10 frames a second
const pace = { buf: [], t: 0, bad: 0, hold: 3, ema: 16.7, statT: 0, base: null, locked: false };
let linkWarned = false;
function paceFrame(ms) {
  if (ms > 250) return; // came back from the background
  pace.ema += (ms - pace.ema) * 0.08;
  pace.buf.push(ms); pace.t += ms;
  if (pace.t < 1000) return;
  const b = pace.buf.sort((x, y) => x - y), lo = (b.length * 0.1) | 0, hi = Math.max(lo + 1, (b.length * 0.9) | 0);
  let sum = 0; for (let i = lo; i < hi; i++) sum += b[i];
  const typical = sum / (hi - lo);
  pace.buf = []; pace.t = 0;
  if (pace.hold > 0) { pace.hold--; return; } // let start-up and quality changes settle first
  if (pace.locked) return;
  const lv = stage.level, setLv = (l) => { stage.setLevel(l); layout(); pace.hold = 1; pace.bad = 0; };
  // Some phones simply cap the page at 30 frames a second (battery saver). If two steps down bought
  // nothing, the picture was never the problem: put it back and leave it alone.
  if (pace.base && lv <= pace.base.level - 2 && typical > pace.base.typical * 0.9 && typical < 45) { setLv(pace.base.level); pace.locked = true; return; }
  // under about 46 frames a second: trade sharpness and shadows for speed. The last step, which makes
  // the picture soft, is kept for phones that cannot even hold 28.
  const slow = typical > (lv > 1 ? 21.5 : 36);
  if (slow && lv > 0) { if (++pace.bad >= 2) { if (!pace.base) pace.base = { level: lv, typical }; setLv(lv - 1); } } else pace.bad = 0;
}
function linkReadout(now) {
  const el = $('netstat'), fps = Math.round(1000 / pace.ema);
  let text = `${fps} fps`, warn = fps < 26;
  if (S.mode === 'net') {
    const st = net.stats();
    if (st && st.rtt !== null) {
      const ms = Math.round(st.rtt);
      text += ` · ${ms} ms${st.relay ? ' relay' : st.relay === false ? ' direct' : ''}`; warn = warn || ms > 160 || !!st.relay;
      // say so once when the line between the two players is slow, so nobody blames their thumbs
      if (!linkWarned && g.ph === 'fight' && g.pt > 4 && ms > 190) {
        linkWarned = true;
        toast(st.relay ? 'Your two networks will not connect directly, so this fight is going through a relay and hits land late. Wi-Fi on both phones usually connects directly.' : 'Slow connection between you two. Hits will land a little late.', 6);
      }
    }
  }
  setTxt('netstat', text);
  if (hc.nsw !== warn) { hc.nsw = warn; el.classList.toggle('warn', warn); }
}
function frame() {
  requestAnimationFrame(frame);
  const now = performance.now();
  let dt = (now - last) / 1000; last = now;
  if (document.hidden) return;
  if (!pace.manual) paceFrame(dt * 1000);
  if (dt > 0.1) dt = 0.1;
  for (let i = timers.length - 1; i >= 0; i--) if (now >= timers[i].at) { const t = timers[i]; timers.splice(i, 1); t.fn(); }

  roomTick(dt);
  handleInput();
  if (S.mode === 'net') netReceive(now);
  acc += dt; let n = 0;
  if (dbg.paused) { acc = 0; dt = 0; }
  while (acc >= H && n < MAX_STEPS) { simStep(now); acc -= H; n++; }
  if (n === MAX_STEPS) acc = 0;
  if (S.auth) authUpdate(dt);
  if (S.mode === 'net') netSend(now);
  if (g.ph === 'matchEnd' && !S.resultShown && S.mode !== 'attract' && now > S.resultAt && (S.screen === 'game' || S.screen === 'confirm')) showResult();

  // bleeding fighters drip on the canvas
  for (let i = 0; i < 2; i++) {
    const hd = F[i].headDmg;
    if (hd > 20) {
      bleedT[i] -= dt;
      if (bleedT[i] <= 0) {
        bleedT[i] = Math.max(0.22, 2.0 - hd / 45) * (0.6 + Math.random() * 0.8);
        const hb = F[i].bodies[P.HEAD]; rot(hb.quaternion, (Math.random() - 0.5) * 0.04, -0.07, 0.1, tv);
        blood.spray(hb.position.x + tv.x, hb.position.y + tv.y, hb.position.z + tv.z, 0, -1, 0, 1, 0.5, 0.25, 0);
      }
    }
  }
  blood.update(dt, F, V);
  V[0].sync(F[0]); V[1].sync(F[1]); V[0].update(dt); V[1].update(dt);
  uploadSkins(now, 1);
  updateCamera(dt);
  if (!$('hud').hidden) hud();
  hitFlash *= Math.exp(-dt * 4);
  const vg = S.screen === 'game' ? Math.min(1, hitFlash + (F[S.me].hp < 25 ? 0.35 : 0)) : 0;
  if (Math.abs((hc.vg || 0) - vg) > 0.02) { hc.vg = vg; $('vignette').style.opacity = vg.toFixed(2); }
  stage.render();

  // slow UI refresh
  uiT += dt;
  if (uiT > 0.25) { uiT = 0; if (S.screen === 'room') renderRoom(); else if (S.screen === 'menu') renderMenu(); else if (S.screen === 'join') renderGames(); }
  if (bannerT && now > bannerT) { bannerT = 0; $('banner').classList.remove('show', 'hold'); }
  if (toastT && now > toastT) { toastT = 0; $('toast').classList.remove('show'); }
  if (now - pace.statT > 500) { pace.statT = now; if (!$('hud').hidden) linkReadout(now); }
}

bindUI();
layout();
startAttract();
show('menu');
net.init();
requestAnimationFrame(frame);
// expose a little for debugging
// test hook, only when served from a developer's machine
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.__gj = { S, F, V, net, np, stage, pace, paceFrame, pend, flinch, get g() { return g; }, startPractice, input, blood, cam, dbg, bots, step(n) { for (let i = 0; i < n; i++) { simStep(performance.now()); authUpdate(H); } }, applyResult };
