// In-match replication. Each player simulates their own ragdoll and streams its pose; the other
// side shows it as a kinematic body after a short interpolation delay. Hits are detected by the
// attacker, judged by the victim (block, damage, knockdown) and echoed back for effects.
import { NP, P } from './fighter.js';

function encPose(i16) {
  let s = '';
  for (let i = 0; i < i16.length; i++) { const v = i16[i] & 0xffff; s += String.fromCharCode(v & 255, v >> 8); }
  return btoa(s);
}
function decPose(str, snap) {
  let bin;
  try { bin = atob(str); } catch (e) { return false; }
  if (bin.length !== NP * 14) return false;
  let o = 0;
  const rd = () => { let v = bin.charCodeAt(o) | (bin.charCodeAt(o + 1) << 8); o += 2; return v > 32767 ? v - 65536 : v; };
  for (let i = 0; i < NP; i++) {
    snap.p[i * 3] = rd() / 200; snap.p[i * 3 + 1] = rd() / 200; snap.p[i * 3 + 2] = rd() / 200;
    let x = rd() / 32767, y = rd() / 32767, z = rd() / 32767, w = rd() / 32767;
    const l = Math.hypot(x, y, z, w) || 1;
    snap.q[i * 4] = x / l; snap.q[i * 4 + 1] = y / l; snap.q[i * 4 + 2] = z / l; snap.q[i * 4 + 3] = w / l;
  }
  return true;
}
const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);

const REPEAT_MS = 2000;
// A hit is applied on the victim's screen when the punch that caused it has visibly arrived there.
// Allowing it this little bit early is not noticeable and gets the result back to the puncher sooner.
const HIT_EARLY_MS = 45, HIT_WAIT_MS = 260;

export class NetPlay {
  constructor() { this.pose16 = new Int16Array(NP * 7); this.reset(); }
  reset() {
    this.buf = []; this.off = null; this.delay = 90; this.avgInt = 30; this.jit = 8;
    this.lastT = -1; this.lastRecv = 0; this.lastPr = null; this.renderT = 0;
    this.seenHo = new Set(); this.seenHr = new Set();
    this.hoQueue = []; this.myHo = []; this.myHr = []; this.hoAt = []; this.hrAt = [];
  }
  get stale() { return this.lastRecv ? performance.now() - this.lastRecv : 0; }

  // ---- outgoing ----
  addOutHit(h, now) {
    this.myHo.push([h.id, Math.round(now), h.type, h.part,
      Math.round(h.lp[0] * 1000), Math.round(h.lp[1] * 1000), Math.round(h.lp[2] * 1000),
      Math.round(h.dir[0] * 100), Math.round(h.dir[1] * 100), Math.round(h.dir[2] * 100), Math.round(h.pow * 10), h.arm]);
    this.hoAt.push(now);
    if (this.myHo.length > 6) { this.myHo.shift(); this.hoAt.shift(); }
  }
  addResult(r, headDmg) {
    this.myHr.push([r.id, r.part,
      Math.round(r.lp[0] * 1000), Math.round(r.lp[1] * 1000), Math.round(r.lp[2] * 1000),
      Math.round(r.dir[0] * 100), Math.round(r.dir[1] * 100), Math.round(r.dir[2] * 100),
      Math.round(r.dmg * 10), r.blk, r.kd ? 1 : 0, r.type, Math.round(headDmg), r.ign ? 1 : 0]);
    this.hrAt.push(performance.now());
    if (this.myHr.length > 6) { this.myHr.shift(); this.hrAt.shift(); }
  }
  payload(f, now) {
    // every message repeats the recent hits, so one that gets lost is covered by the next; after a
    // couple of seconds the other side has certainly seen them and they stop riding along
    while (this.hoAt.length && now - this.hoAt[0] > REPEAT_MS) { this.hoAt.shift(); this.myHo.shift(); }
    while (this.hrAt.length && now - this.hrAt[0] > REPEAT_MS) { this.hrAt.shift(); this.myHr.shift(); }
    f.packPose(this.pose16);
    const fl = (f.blocking ? 1 : 0) | (f.faSolid[0] ? 2 : 0) | (f.faSolid[1] ? 4 : 0) | (f.state !== 0 ? 8 : 0) |
      (f.d.counted ? 16 : 0) | (f.d.ko ? 32 : 0) | (f.d.tko ? 64 : 0) | (f.punching ? 128 : 0) | (f.exh ? 256 : 0);
    return {
      t: Math.round(now), p: encPose(this.pose16),
      s: [Math.round(f.hp * 10), Math.round(f.st), fl, f.kd, Math.round(f.dmgTaken * 10), f.d.count, Math.round(f.headDmg), f.kdTotal,
        Math.round(100 * Math.min(1, f.d.meter / (f.d.need || 1)))],
      ho: this.myHo.slice(), hr: this.myHr.slice(),
    };
  }

  // ---- incoming ----
  // pr: the opponent's presence object. rf: the kinematic fighter that mirrors them.
  // at: when that message reached this device, if the link can tell (steadier timing than "this frame").
  receive(pr, now, rf, onResult, at) {
    if (!pr || pr === this.lastPr) return;
    this.lastPr = pr;
    if (typeof at === 'number' && at <= now && now - at < 250) now = at;
    const t = num(pr.t, -1);
    if (t >= 0 && t !== this.lastT && typeof pr.p === 'string') {
      const snap = { t, p: new Float32Array(NP * 3), q: new Float32Array(NP * 4) };
      if (decPose(pr.p, snap)) {
        if (t < this.lastT - 2000) { this.buf.length = 0; this.off = null; } // sender reloaded
        const o = now - t;
        if (this.off === null) this.off = o;
        else this.off = Math.min(o, this.off + 0.03 * Math.min(200, now - this.lastRecv));
        if (this.lastRecv) {
          const iv = Math.min(400, now - this.lastRecv);
          this.avgInt += (iv - this.avgInt) * 0.08; this.jit += (Math.abs(iv - this.avgInt) - this.jit) * 0.08;
          // show the opponent just far enough in the past to always have two poses to blend between
          const target = Math.max(40, Math.min(300, this.avgInt * 1.4 + this.jit * 2.5 + 10));
          this.delay += (target - this.delay) * (target > this.delay ? 0.06 : 0.02);
        }
        this.lastRecv = now; this.lastT = t;
        this.buf.push(snap); if (this.buf.length > 40) this.buf.shift();
      }
    }
    const s = pr.s;
    if (Array.isArray(s)) {
      rf.hp = Math.max(0, Math.min(100, num(s[0], 1000) / 10)); rf.st = Math.max(0, Math.min(100, num(s[1], 100)));
      const fl = num(s[2]) | 0;
      rf.netBlock = !!(fl & 1); rf.faSolid[0] = !!(fl & 2); rf.faSolid[1] = !!(fl & 4); rf.netDown = !!(fl & 8);
      rf.d.counted = !!(fl & 16); rf.d.ko = !!(fl & 32); rf.d.tko = !!(fl & 64); rf.netPunch = !!(fl & 128); rf.exh = !!(fl & 256);
      rf.kd = num(s[3]) | 0; rf.dmgTaken = num(s[4]) / 10; rf.d.count = num(s[5]) | 0; rf.headDmg = num(s[6]); rf.kdTotal = num(s[7]) | 0;
      rf.netMeter = num(s[8]);
    }
    if (Array.isArray(pr.ho)) for (const e of pr.ho) {
      if (!Array.isArray(e) || this.seenHo.has(e[0])) continue;
      this.seenHo.add(e[0]);
      const part = num(e[3]) | 0; if (part < 0 || part >= NP) continue;
      let dx = num(e[7]) / 100, dy = num(e[8]) / 100, dz = num(e[9]) / 100; const dl = Math.hypot(dx, dy, dz) || 1;
      this.hoQueue.push({ ts: num(e[1]), at: now, h: {
        id: e[0], type: e[2] === 2 ? 2 : 1, part, arm: e[11] ? 1 : 0,
        lp: [num(e[4]) / 1000, num(e[5]) / 1000, num(e[6]) / 1000], dir: [dx / dl, dy / dl, dz / dl],
        pow: Math.max(0, Math.min(14, num(e[10]) / 10)) } });
    }
    if (Array.isArray(pr.hr)) for (const e of pr.hr) {
      if (!Array.isArray(e) || this.seenHr.has(e[0])) continue;
      this.seenHr.add(e[0]);
      const part = num(e[1]) | 0; if (part < 0 || part >= NP) continue;
      onResult({ id: e[0], part, lp: [num(e[2]) / 1000, num(e[3]) / 1000, num(e[4]) / 1000],
        dir: [num(e[5]) / 100, num(e[6]) / 100, num(e[7]) / 100], dmg: num(e[8]) / 10, blk: num(e[9]) | 0, kd: !!e[10], type: e[11] === 2 ? 2 : 1, ign: !!e[13] }, num(e[12]));
    }
    if (this.seenHo.size > 200) this.seenHo = new Set([...this.seenHo].slice(-60));
    if (this.seenHr.size > 200) this.seenHr = new Set([...this.seenHr].slice(-60));
  }
  // hits whose punch has now visually arrived
  dueHits(now, out) {
    for (let i = this.hoQueue.length - 1; i >= 0; i--) {
      const q = this.hoQueue[i];
      if (this.renderT >= q.ts - HIT_EARLY_MS || now - q.at > HIT_WAIT_MS) { out.push(q.h); this.hoQueue.splice(i, 1); }
    }
  }
  // write the interpolated pose into the kinematic fighter
  sample(now, rf) {
    const B = this.buf, n = B.length;
    if (!n || this.off === null) return false;
    const rt = this.renderT = now - this.off - this.delay;
    let a, b, al;
    if (n === 1 || rt <= B[0].t) { a = b = B[0]; al = 0; }
    else if (rt >= B[n - 1].t) {
      // nothing newer has arrived yet: carry the last movement on for a moment. Poses come every few
      // milliseconds, so measure that movement over a longer stretch or rounding noise gets magnified.
      b = B[n - 1]; let i = n - 2; while (i > 0 && b.t - B[i].t < 40) i--;
      a = B[i]; al = 1 + Math.min(rt - b.t, 90) / Math.max(1, b.t - a.t);
    } else {
      let i = n - 1; while (i > 0 && B[i - 1].t > rt) i--;
      a = B[i - 1]; b = B[i]; al = (rt - a.t) / Math.max(1, b.t - a.t);
    }
    const jump = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]) > 1.0;
    if (jump) { a = b; al = 0; }
    // speed of each part, also over a longer stretch
    let va = a;
    if (!jump) {
      let i = B.indexOf(b) - 1; while (i > 0 && b.t - B[i].t < 45) i--;
      if (i >= 0) va = B[i];
      if (Math.hypot(b.p[0] - va.p[0], b.p[1] - va.p[1], b.p[2] - va.p[2]) > 1.0) va = a;
    }
    const span = Math.max(1, b.t - va.t) / 1000;
    const aq = Math.min(1, al);
    for (let i = 0; i < NP; i++) {
      for (let k = 0; k < 3; k++) {
        const o = i * 3 + k;
        rf.kp[o] = a.p[o] + (b.p[o] - a.p[o]) * al;
        let v = va === b ? 0 : (b.p[o] - va.p[o]) / span; if (v > 12) v = 12; else if (v < -12) v = -12;
        rf.kv[o] = v;
      }
      const o = i * 4;
      let d = a.q[o] * b.q[o] + a.q[o + 1] * b.q[o + 1] + a.q[o + 2] * b.q[o + 2] + a.q[o + 3] * b.q[o + 3];
      const sg = d < 0 ? -1 : 1;
      let x = a.q[o] + (b.q[o] * sg - a.q[o]) * aq, y = a.q[o + 1] + (b.q[o + 1] * sg - a.q[o + 1]) * aq,
        z = a.q[o + 2] + (b.q[o + 2] * sg - a.q[o + 2]) * aq, w = a.q[o + 3] + (b.q[o + 3] * sg - a.q[o + 3]) * aq;
      const l = Math.hypot(x, y, z, w) || 1;
      rf.kq[o] = x / l; rf.kq[o + 1] = y / l; rf.kq[o + 2] = z / l; rf.kq[o + 3] = w / l;
    }
    while (B.length > 3 && B[1].t < rt - 300) B.shift();
    return true;
  }
}
