// Active-ragdoll fighter: 11 rigid bodies, 10 joints, driven by IK targets + PD "muscles".
import * as C from 'cannon-es';
import { H, G_GROUND, G_F0, G_F1 } from './phys.js';

export const P = { PELVIS: 0, TORSO: 1, HEAD: 2, LUA: 3, LFA: 4, RUA: 5, RFA: 6, LTH: 7, LSH: 8, RTH: 9, RSH: 10 };
export const NP = 11;
export const STAND = 0, DOWN = 1, GETUP = 2;
export const JAB = 1, HOOK = 2;

// Rest pose: standing, facing +Z, feet on y=0. s = collision spheres [x,y,z,r] in body space.
export const DEFS = [
  { n: 'pelvis', p: [0, 0.99, 0], m: 11, s: [[0.07, 0, 0, 0.125], [-0.07, 0, 0, 0.125]] },
  { n: 'torso', p: [0, 1.30, 0], m: 24, s: [[0.075, 0.07, 0, 0.15], [-0.075, 0.07, 0, 0.15], [0, -0.11, 0, 0.14]] },
  { n: 'head', p: [0, 1.665, 0.01], m: 5, s: [[0, 0, 0, 0.115]] },
  { n: 'lua', p: [0.235, 1.31, 0], m: 2.2, s: [[0, 0.08, 0, 0.06], [0, -0.08, 0, 0.055]] },
  { n: 'lfa', p: [0.235, 1.03, 0], m: 2.0, s: [[0, 0.07, 0, 0.05], [0, -0.04, 0, 0.048], [0, -0.185, 0, 0.095]] },
  { n: 'rua', p: [-0.235, 1.31, 0], m: 2.2, s: [[0, 0.08, 0, 0.06], [0, -0.08, 0, 0.055]] },
  { n: 'rfa', p: [-0.235, 1.03, 0], m: 2.0, s: [[0, 0.07, 0, 0.05], [0, -0.04, 0, 0.048], [0, -0.185, 0, 0.095]] },
  { n: 'lth', p: [0.09, 0.715, 0], m: 7.5, s: [[0, 0.11, 0, 0.085], [0, -0.10, 0, 0.075]] },
  { n: 'lsh', p: [0.09, 0.285, 0], m: 4.5, s: [[0, 0.11, 0, 0.062], [0, -0.09, 0, 0.055], [0, -0.22, 0.05, 0.065]], foot: 2 },
  { n: 'rth', p: [-0.09, 0.715, 0], m: 7.5, s: [[0, 0.11, 0, 0.085], [0, -0.10, 0, 0.075]] },
  { n: 'rsh', p: [-0.09, 0.285, 0], m: 4.5, s: [[0, 0.11, 0, 0.062], [0, -0.09, 0, 0.055], [0, -0.22, 0.05, 0.065]], foot: 2 },
];
export const PARENT = [-1, 0, 1, 1, 3, 1, 5, 0, 7, 0, 9];
const JOINTS = [
  [P.PELVIS, P.TORSO, [0, 0.11, 0], [0, -0.20, 0], 0],
  [P.TORSO, P.HEAD, [0, 0.235, 0], [0, -0.13, -0.01], 0],
  [P.TORSO, P.LUA, [0.235, 0.155, 0], [0, 0.145, 0], 0],
  [P.LUA, P.LFA, [0, -0.145, 0], [0, 0.135, 0], 1],
  [P.TORSO, P.RUA, [-0.235, 0.155, 0], [0, 0.145, 0], 0],
  [P.RUA, P.RFA, [0, -0.145, 0], [0, 0.135, 0], 1],
  [P.PELVIS, P.LTH, [0.09, -0.06, 0], [0, 0.215, 0], 0],
  [P.LTH, P.LSH, [0, -0.215, 0], [0, 0.215, 0], 1],
  [P.PELVIS, P.RTH, [-0.09, -0.06, 0], [0, 0.215, 0], 0],
  [P.RTH, P.RSH, [0, -0.215, 0], [0, 0.215, 0], 1],
];

const ARM_A = 0.29, ARM_B = 0.32, LEG_A = 0.43, LEG_B = 0.43;
const SHOULDER_X = 0.235, SHOULDER_Y = 0.155, HIP_X = 0.09, HIP_Y = -0.06;
const GLOVE_Y = -0.185, GLOVE_R = 0.095, ANKLE_Y = -0.215;
const STAND_H = 0.955;
const M_LOW = 11 + 15 + 9, M_UP = 24 + 5 + 8.4;

// Hand targets in the aim frame (x = fighter's left, y = up from chest centre, z = forward).
const GUARD = [[0.15, 0.19, 0.29], [-0.13, 0.23, 0.23]];
const GUARD_POLE = [[0.5, -1, -0.35], [-0.5, -1, -0.35]];
const BLOCK = [[0.088, 0.37, 0.27], [-0.088, 0.37, 0.27]];
const BLOCK_POLE = [[0.22, -1, 0.05], [-0.22, -1, 0.05]];
const FOOT_X = 0.15, FOOT_Z = [0.10, -0.10];
const SPACE = 0.7; // closest the two pelvises are allowed to get while both are standing

export const JAB_DUR = 0.36, HOOK_DUR = 0.60;
const HK_W = 0.15, HK_S = 0.13, HK_H = 0.34; // hook: wind-up end, swing length, recover start
const JAB_COST = 7, HOOK_COST = 13, BLOCK_COST = 4;
// The guard can be held as long as there is stamina to pay for it, and it is expensive.
export const BLOCK_MIN = 0.28, BLOCK_CD = 0.3;
const BLOCK_DRAIN = 22;        // stamina per second while the gloves are up
// Running the tank dry leaves a fighter "gassed": no guard, slow weak punches, until this much is back.
export const GAS_RECOVER = 20;
const GAS_POWER = 0.3, GAS_SPEED = 0.55;
const PART_MULT = [0.4, 0.55, 1.0, 0.25, 0.2, 0.25, 0.2, 0.22, 0.18, 0.22, 0.18];
const PART_PRIO = [1, 2, 3, 1, 1, 1, 1, 0, 0, 0, 0];
const KD_NEED = [9, 14, 20, 26];
const KD_HP = [55, 42, 30, 24];

// ---------- small math on plain {x,y,z} / quaternion objects ----------
const t1 = { x: 0, y: 0, z: 0 }, t2 = { x: 0, y: 0, z: 0 }, t3 = { x: 0, y: 0, z: 0 }, t4 = { x: 0, y: 0, z: 0 };
const tU = { x: 0, y: 0, z: 0 }, tL = { x: 0, y: 0, z: 0 }, tHg = { x: 0, y: 0, z: 0 };
const tT = { x: 0, y: 0, z: 0 }, tP = { x: 0, y: 0, z: 0 }, tB = { x: 0, y: 0, z: 0 }, tS = { x: 0, y: 0, z: 0 };
const tW = { x: 0, y: 0, z: 0 }, tE = { x: 0, y: 0, z: 0 }, tCc = { x: 0, y: 0, z: 0 };
const qA = new C.Quaternion(), qB = new C.Quaternion(), qC = new C.Quaternion(), qD = new C.Quaternion();
const Y_AXIS = new C.Vec3(0, 1, 0), X_AXIS = new C.Vec3(1, 0, 0);
const cv = new C.Vec3(), cv2 = new C.Vec3();

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

export function rot(q, x, y, z, o) {
  const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o.x = x + qw * tx + (qy * tz - qz * ty);
  o.y = y + qw * ty + (qz * tx - qx * tz);
  o.z = z + qw * tz + (qx * ty - qy * tx);
  return o;
}
export function rotInv(q, x, y, z, o) {
  const qx = -q.x, qy = -q.y, qz = -q.z, qw = q.w;
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o.x = x + qw * tx + (qy * tz - qz * ty);
  o.y = y + qw * ty + (qz * tx - qx * tz);
  o.z = z + qw * tz + (qx * ty - qy * tx);
  return o;
}
function toWorld(b, x, y, z, o) {
  rot(b.quaternion, x, y, z, o);
  o.x += b.position.x; o.y += b.position.y; o.z += b.position.z;
  return o;
}
function pointVel(b, p, o) {
  const rx = p.x - b.position.x, ry = p.y - b.position.y, rz = p.z - b.position.z;
  const w = b.angularVelocity, v = b.velocity;
  o.x = v.x + (w.y * rz - w.z * ry);
  o.y = v.y + (w.z * rx - w.x * rz);
  o.z = v.z + (w.x * ry - w.y * rx);
  return o;
}
function quatFromBasis(Xx, Xy, Xz, Yx, Yy, Yz, Zx, Zy, Zz, q) {
  const m00 = Xx, m10 = Xy, m20 = Xz, m01 = Yx, m11 = Yy, m21 = Yz, m02 = Zx, m12 = Zy, m22 = Zz;
  const tr = m00 + m11 + m22; let s;
  if (tr > 0) { s = 0.5 / Math.sqrt(tr + 1); q.w = 0.25 / s; q.x = (m21 - m12) * s; q.y = (m02 - m20) * s; q.z = (m10 - m01) * s; }
  else if (m00 > m11 && m00 > m22) { s = 2 * Math.sqrt(1 + m00 - m11 - m22); q.w = (m21 - m12) / s; q.x = 0.25 * s; q.y = (m01 + m10) / s; q.z = (m02 + m20) / s; }
  else if (m11 > m22) { s = 2 * Math.sqrt(1 + m11 - m00 - m22); q.w = (m02 - m20) / s; q.x = (m01 + m10) / s; q.y = 0.25 * s; q.z = (m12 + m21) / s; }
  else { s = 2 * Math.sqrt(1 + m22 - m00 - m11); q.w = (m10 - m01) / s; q.x = (m02 + m20) / s; q.y = (m12 + m21) / s; q.z = 0.25 * s; }
  return q;
}
// Orientation for a bone whose local -Y runs along d and whose local X is the hinge axis h.
function boneQuat(d, h, q) {
  const Yx = -d.x, Yy = -d.y, Yz = -d.z;
  const k = h.x * Yx + h.y * Yy + h.z * Yz;
  let Xx = h.x - Yx * k, Xy = h.y - Yy * k, Xz = h.z - Yz * k;
  let l = Math.hypot(Xx, Xy, Xz);
  if (l < 1e-5) { Xx = 1; Xy = 0; Xz = 0; l = 1; }
  Xx /= l; Xy /= l; Xz /= l;
  const Zx = Xy * Yz - Xz * Yy, Zy = Xz * Yx - Xx * Yz, Zz = Xx * Yy - Xy * Yx;
  return quatFromBasis(Xx, Xy, Xz, Yx, Yy, Yz, Zx, Zy, Zz, q);
}
// Two-bone IK. Outputs unit dirs u (upper), l (lower) and hinge h = pole_perp x n (knee convention).
function ik2(R, T, a, b, pole, u, l, h) {
  let dx = T.x - R.x, dy = T.y - R.y, dz = T.z - R.z;
  let d = Math.hypot(dx, dy, dz);
  if (d < 1e-5) { dx = 0; dy = -1; dz = 0; d = 1; }
  const nx = dx / d, ny = dy / d, nz = dz / d;
  const dd = clamp(d, Math.abs(a - b) + 0.02, a + b - 0.004);
  const ca = clamp((a * a + dd * dd - b * b) / (2 * a * dd), -1, 1);
  const sa = Math.sqrt(1 - ca * ca);
  const pd = pole.x * nx + pole.y * ny + pole.z * nz;
  let px = pole.x - nx * pd, py = pole.y - ny * pd, pz = pole.z - nz * pd;
  let pl = Math.hypot(px, py, pz);
  if (pl < 1e-4) {
    if (Math.abs(ny) < 0.9) { px = -nx * ny; py = 1 - ny * ny; pz = -nz * ny; } else { px = 1 - nx * nx; py = -ny * nx; pz = -nz * nx; }
    pl = Math.hypot(px, py, pz);
  }
  px /= pl; py /= pl; pz /= pl;
  u.x = nx * ca + px * sa; u.y = ny * ca + py * sa; u.z = nz * ca + pz * sa;
  l.x = (nx * dd - u.x * a) / b; l.y = (ny * dd - u.y * a) / b; l.z = (nz * dd - u.z * a) / b;
  const ll = Math.hypot(l.x, l.y, l.z) || 1; l.x /= ll; l.y /= ll; l.z /= ll;
  h.x = py * nz - pz * ny; h.y = pz * nx - px * nz; h.z = px * ny - py * nx;
}
// PD drive of a body's orientation, expressed as angular acceleration.
// fT / fY scale the drive about the bone's transverse / long axis to make up for joint leverage
// (a limb pinned at its end needs several times the torque its own inertia suggests).
// wT is an optional target angular velocity (feed-forward) so fast targets are tracked, not damped.
function driveOrient(b, qT, kp, kd, maxA, dt, fT = 1, fY = 1, wT = null) {
  const q = b.quaternion;
  const ax_ = -q.x, ay_ = -q.y, az_ = -q.z, aw_ = q.w;
  let x = qT.w * ax_ + qT.x * aw_ + qT.y * az_ - qT.z * ay_;
  let y = qT.w * ay_ - qT.x * az_ + qT.y * aw_ + qT.z * ax_;
  let z = qT.w * az_ + qT.x * ay_ - qT.y * ax_ + qT.z * aw_;
  let w = qT.w * aw_ - qT.x * ax_ - qT.y * ay_ - qT.z * az_;
  if (w < 0) { w = -w; x = -x; y = -y; z = -z; }
  const s = Math.sqrt(x * x + y * y + z * z);
  const k = s < 1e-6 ? 2 : (2 * Math.atan2(s, w)) / s;
  const av = b.angularVelocity;
  let ax = x * k * kp - av.x * kd, ay = y * k * kp - av.y * kd, az = z * k * kp - av.z * kd;
  if (wT) { ax += wT.x * kd; ay += wT.y * kd; az += wT.z * kd; }
  const m = Math.hypot(ax, ay, az);
  if (m > maxA) { const f = maxA / m; ax *= f; ay *= f; az *= f; }
  if (fT !== 1 || fY !== 1) {
    rotInv(q, ax, ay, az, t1);
    rot(q, t1.x * fT, t1.y * fY, t1.z * fT, t1);
    ax = t1.x; ay = t1.y; az = t1.z;
  }
  av.x += ax * dt; av.y += ay * dt; av.z += az * dt;
}
// Target angular velocity from two successive target orientations.
function targetAngVel(qT, st, dt, o) {
  if (!st.ok) { o.x = 0; o.y = 0; o.z = 0; }
  else {
    const p = st.q, ax_ = -p.x, ay_ = -p.y, az_ = -p.z, aw_ = p.w;
    let x = qT.w * ax_ + qT.x * aw_ + qT.y * az_ - qT.z * ay_;
    let y = qT.w * ay_ - qT.x * az_ + qT.y * aw_ + qT.z * ax_;
    let z = qT.w * az_ + qT.x * ay_ - qT.y * ax_ + qT.z * aw_;
    const w = qT.w * aw_ - qT.x * ax_ - qT.y * ay_ - qT.z * az_;
    const sg = (w < 0 ? -2 : 2) / dt;
    o.x = x * sg; o.y = y * sg; o.z = z * sg;
    const m = Math.hypot(o.x, o.y, o.z);
    if (m > 45) { const f = 45 / m; o.x *= f; o.y *= f; o.z *= f; }
  }
  st.q.x = qT.x; st.q.y = qT.y; st.q.z = qT.z; st.q.w = qT.w; st.ok = true;
  return o;
}
function hingeLimit(parent, child, lo, hi, dt) {
  rot(child.quaternion, 0, 1, 0, t1);
  rotInv(parent.quaternion, t1.x, t1.y, t1.z, t2);
  const th = Math.atan2(t2.z, t2.y);
  let e = 0;
  if (th < lo) e = lo - th; else if (th > hi) e = hi - th;
  if (e === 0) return;
  rot(parent.quaternion, 1, 0, 0, t3);
  const cw = child.angularVelocity, pw = parent.angularVelocity;
  const wr = (cw.x - pw.x) * t3.x + (cw.y - pw.y) * t3.y + (cw.z - pw.z) * t3.z;
  const al = clamp(600 * e - 30 * wr, -500, 500) * dt;
  cw.x += t3.x * al; cw.y += t3.y * al; cw.z += t3.z * al;
  pw.x -= t3.x * al * 0.25; pw.y -= t3.y * al * 0.25; pw.z -= t3.z * al * 0.25;
}
const wrapPi = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

let HIT_SEQ = 1;

export class Fighter {
  constructor(world, mats, idx) {
    this.world = world; this.idx = idx;
    this.group = idx === 0 ? G_F0 : G_F1;
    this.other = idx === 0 ? G_F1 : G_F0;
    this.bodies = []; this.cons = [];
    for (let i = 0; i < NP; i++) {
      const d = DEFS[i];
      const b = new C.Body({ mass: d.m, material: mats.body, linearDamping: 0.03, angularDamping: 0.25,
        collisionFilterGroup: this.group, collisionFilterMask: G_GROUND | this.other });
      d.s.forEach((s, k) => {
        const sh = new C.Sphere(s[3]);
        if (d.foot === k) sh.material = mats.foot;
        b.addShape(sh, new C.Vec3(s[0], s[1], s[2]));
      });
      b.position.set(d.p[0], d.p[1], d.p[2]);
      b.fighter = this; b.part = i;
      world.addBody(b); this.bodies.push(b);
    }
    for (const [a, b, pa, pb, hinge] of JOINTS) {
      const A = this.bodies[a], B = this.bodies[b];
      const c = hinge
        ? new C.HingeConstraint(A, B, { pivotA: new C.Vec3(...pa), pivotB: new C.Vec3(...pb), axisA: new C.Vec3(1, 0, 0), axisB: new C.Vec3(1, 0, 0), maxForce: 1e6 })
        : new C.PointToPointConstraint(A, new C.Vec3(...pa), B, new C.Vec3(...pb), 1e6);
      c.collideConnected = false;
      for (const eq of c.equations) eq.setSpookParams(1e7, 4, H);
      world.addConstraint(c); this.cons.push(c);
    }
    this.kin = false;
    this.kp = new Float32Array(NP * 3); this.kq = new Float32Array(NP * 4); this.kv = new Float32Array(NP * 3);
    this.inp = { mx: 0, mz: 0, block: false };
    this.tgtHead = null;         // opponent head position {x,y,z} or null
    this.oppPos = null;          // opponent pelvis position, for personal space
    this.canAct = true;          // false between rounds
    this.feet = [0, 1].map(() => ({ pl: { x: 0, y: 0, z: 0 }, cur: { x: 0, y: 0, z: 0 }, from: { x: 0, z: 0 }, step: false, t: 0, dur: 0.2, lift: 0, rest: 0 }));
    this.arms = [0, 1].map(() => ({ type: 0, t: 0, hit: false, id: 0, pw: 1, sp: 1, pt: { x: 0, y: 0, z: 0 }, ptOk: false }));
    this.pq = []; for (let i = 0; i < 8; i++) this.pq.push({ q: { x: 0, y: 0, z: 0, w: 1 }, ok: false });
    this.faSolid = [false, false]; this.netBlock = false; this.netDown = false; this.netPunch = false; this.netMeter = 0;
    this.blk = { on: false, t: 0, cd: 0, lock: false, k: 0 };
    this.exh = false;            // gassed: stamina hit zero and has not yet recovered to GAS_RECOVER
    this.ev = [];
    this.fresh(0, 0, 0);
  }

  // ---- lifecycle ----
  fresh(x, z, yaw) {
    this.hp = 100; this.st = 100; this.kd = 0; this.kdTotal = 0; this.dmgTaken = 0;
    this.headDmg = 0; this.bodyDmg = 0;
    this.place(x, z, yaw);
  }
  newRound(x, z, yaw, first) {
    if (!first) this.hp = Math.min(100, Math.max(this.hp, 0) + 32);
    this.st = 100; this.kd = 0; this.dmgTaken = 0;
    this.place(x, z, yaw);
  }
  place(x, z, yaw) {
    this.yaw = yaw; this.aimYaw = yaw;
    qA.setFromAxisAngle(Y_AXIS, yaw);
    for (let i = 0; i < NP; i++) {
      const b = this.bodies[i], d = DEFS[i];
      rot(qA, d.p[0], d.p[1], d.p[2], t1);
      b.position.set(x + t1.x, t1.y, z + t1.z);
      b.quaternion.copy(qA);
      b.velocity.setZero(); b.angularVelocity.setZero(); b.force.setZero(); b.torque.setZero();
      b.previousPosition.copy(b.position); b.interpolatedPosition.copy(b.position);
    }
    this.state = STAND; this.bal = 1; this.mus = 1; this.stun = 0; this.invuln = 0; this.fallT = 0;
    this.stIdle = 1; this.twist = 0; this.lunge = 0; this.comboCd = 0;
    this.d = { t: 0, counted: false, dur: 1.3, meter: 0, need: 9, count: 0, ko: false, tko: false };
    this.gu = { t: 0, h0: 0.3 };
    for (const a of this.arms) { a.type = 0; a.t = 0; a.hit = false; a.ptOk = false; }
    for (const q of this.pq) q.ok = false;
    this.blk.on = false; this.blk.t = 0; this.blk.cd = 0; this.blk.k = 0; this.blk.lock = false; this.exh = false;
    this.plantFeet();
    this.setDamping(false);
  }
  plantFeet() {
    const pel = this.bodies[0], fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), lx = fz, lz = -fx;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1, f = this.feet[i];
      f.pl.x = pel.position.x + lx * s * FOOT_X + fx * FOOT_Z[i];
      f.pl.z = pel.position.z + lz * s * FOOT_X + fz * FOOT_Z[i];
      f.cur.x = f.pl.x; f.cur.z = f.pl.z; f.step = false; f.lift = 0; f.t = 0; f.rest = 0;
    }
  }
  setDamping(down) {
    for (const b of this.bodies) { b.angularDamping = down ? 0.55 : 0.25; b.linearDamping = down ? 0.12 : 0.03; }
  }
  setKinematic(k) {
    this.kin = k;
    for (const b of this.bodies) {
      b.type = k ? C.Body.KINEMATIC : C.Body.DYNAMIC;
      b.collisionFilterMask = k ? this.other : (G_GROUND | this.other);
      // no updateMassProperties() here: cannon derives inertia from the world AABB, so recomputing
      // it on a posed body would silently change how every limb responds to its muscles
      b.velocity.setZero(); b.angularVelocity.setZero();
    }
    for (let i = 0; i < NP; i++) {
      const b = this.bodies[i];
      this.kp[i * 3] = b.position.x; this.kp[i * 3 + 1] = b.position.y; this.kp[i * 3 + 2] = b.position.z;
      this.kq[i * 4] = b.quaternion.x; this.kq[i * 4 + 1] = b.quaternion.y; this.kq[i * 4 + 2] = b.quaternion.z; this.kq[i * 4 + 3] = b.quaternion.w;
    }
    this.kv.fill(0);
    this.netBlock = false; this.netDown = false; this.netPunch = false; this.faSolid[0] = this.faSolid[1] = false;
    // per equation, because Constraint.enable() would also switch on a hinge's motor and lock the joint
    for (const c of this.cons) for (const eq of c.equations) if (eq !== c.motorEquation) eq.enabled = !k;
  }
  remove() {
    for (const c of this.cons) this.world.removeConstraint(c);
    for (const b of this.bodies) this.world.removeBody(b);
  }

  // ---- queries ----
  get pos() { return this.bodies[0].position; }
  get headPos() { return this.bodies[2].position; }
  get blocking() { return this.kin ? this.netBlock : (this.blk.on && this.blk.k > 0.45); }
  get isDown() { return this.kin ? this.netDown : this.state !== STAND; }
  get vulnerable() { return this.state === STAND && this.invuln <= 0 && this.canAct; }
  get punching() { return this.kin ? this.netPunch : !!(this.arms[0].type || this.arms[1].type); }
  canPunch() { return this.state === STAND && this.canAct; }

  // ---- commands ----
  punch(i, type) {
    const a = this.arms[i];
    if (this.state !== STAND || !this.canAct || a.type || this.blk.on || this.stun > 0.3 || this.comboCd > 0) return false;
    if (this.exh) { a.pw = GAS_POWER; a.sp = GAS_SPEED; } // arm-weary: it still goes out, slowly, with nothing on it
    else {
      a.pw = 0.6 + 0.4 * Math.min(1, this.st / 45); a.sp = 1;
      this.st -= type === JAB ? JAB_COST : HOOK_COST;
      if (this.st <= 0) this.gas();
    }
    this.stIdle = 0;
    a.type = type; a.t = 0; a.hit = false; a.id = HIT_SEQ++;
    this.comboCd = 0.09;
    this.ev.push({ t: 'swing', type, arm: i });
    return true;
  }
  // stamina ran out: drop the guard and stay weak until GAS_RECOVER is back
  gas() {
    this.st = 0;
    if (this.exh) return;
    this.exh = true;
    if (this.blk.on) { this.blk.on = false; this.blk.cd = BLOCK_CD; }
    this.blk.lock = true; // the block button has to be let go and pressed again once recovered
    this.ev.push({ t: 'gassed' });
  }
  mash() { if (this.state === DOWN && this.d.counted && !this.d.ko) this.d.meter += 1; }

  goDown(counted) {
    if (this.state === DOWN) return;
    this.state = DOWN; this.bal = 0; this.mus = 0.04; this.fallT = 0; this.stun = 0;
    for (const a of this.arms) a.type = 0;
    this.blk.on = false;
    const d = this.d; d.t = 0; d.counted = counted; d.dur = 1.25; d.meter = 0; d.count = 0; d.ko = false; d.tko = false;
    if (counted) {
      this.kd++; this.kdTotal++;
      d.need = KD_NEED[Math.min(this.kdTotal - 1, KD_NEED.length - 1)];
      if (this.kd >= 3) { d.ko = true; d.tko = true; }
    }
    this.setDamping(true);
    this.ev.push({ t: 'down', counted, ko: d.ko });
    if (d.ko) this.ev.push({ t: 'ko', tko: true });
  }
  startGetUp() {
    this.state = GETUP; this.gu.t = 0; this.gu.h0 = clamp(this.bodies[0].position.y, 0.15, STAND_H);
    // face the way the pelvis roughly points, then turn to the opponent
    if (this.d.counted) this.hp = KD_HP[Math.min(this.kdTotal - 1, KD_HP.length - 1)];
    this.st = Math.max(this.st, 45); this.exh = false;
    this.plantFeet();
    this.setDamping(false);
    this.ev.push({ t: 'getup', counted: this.d.counted });
  }

  // ---- per-substep update (dynamic fighters only) ----
  update(dt) {
    if (this.kin) { this.applyKinematic(); return; }
    const pel = this.bodies[0], tor = this.bodies[1];
    this.invuln = Math.max(0, this.invuln - dt);
    this.stun = Math.max(0, this.stun - dt);
    this.comboCd = Math.max(0, this.comboCd - dt);
    const q = tor.quaternion;
    const upY = 1 - 2 * (q.x * q.x + q.z * q.z);
    if (this.state === STAND) {
      if (upY < 0.42 || pel.position.y < 0.5) { this.fallT += dt; if (this.fallT > 0.2) this.goDown(false); }
      else this.fallT = Math.max(0, this.fallT - dt * 0.5);
    } else if (this.state === DOWN) {
      const d = this.d; d.t += dt;
      if (d.counted) {
        d.meter = Math.max(0, d.meter - dt * 0.6);
        d.count = Math.min(10, Math.floor(d.t));
        if (!d.ko) {
          if (d.meter >= d.need && d.t > 1.6) this.startGetUp();
          else if (d.t >= 10.4) { d.ko = true; this.ev.push({ t: 'ko', tko: false }); }
        }
      } else if (d.t > d.dur) this.startGetUp();
    } else {
      const g = this.gu; g.t += dt;
      this.bal = smooth(g.t / 0.85); this.mus = Math.min(1, 0.04 + g.t / 0.35);
      if (g.t > 1.1) { this.state = STAND; this.bal = 1; this.mus = 1; this.invuln = 0.8; }
    }
    this.control(dt);
  }

  control(dt) {
    const B = this.bodies, pel = B[0], tor = B[1], head = B[2];
    const standing = this.state === STAND;
    // --- facing ---
    if (this.state !== DOWN) this.yaw += clamp(wrapPi(this.aimYaw - this.yaw), -7 * dt, 7 * dt);
    const yaw = this.yaw, fx = Math.sin(yaw), fz = Math.cos(yaw), lx = fz, lz = -fx;

    // --- stamina / block / punch timers ---
    const blk = this.blk;
    if (!this.inp.block) blk.lock = false;
    const held = this.inp.block && standing && this.canAct && !this.exh && !blk.lock;
    blk.cd = Math.max(0, blk.cd - dt);
    if (held && !blk.on && blk.cd <= 0 && !this.punching) {
      blk.on = true; blk.t = 0; this.st -= BLOCK_COST; this.stIdle = 0; this.ev.push({ t: 'guard' });
    }
    if (blk.on) {
      // held for as long as the fighter likes, but it burns stamina the whole time
      blk.t += dt; this.st -= BLOCK_DRAIN * dt; this.stIdle = 0;
      if (this.st <= 0) this.gas();
      else if (!standing || (!held && blk.t >= BLOCK_MIN)) { blk.on = false; blk.cd = BLOCK_CD; }
    }
    blk.k += clamp((blk.on ? 1 : 0) - blk.k, -dt * 9, dt * 16);
    this.stIdle += dt;
    if (standing && !blk.on) {
      const rest = this.stIdle > 0.75;
      this.st = Math.min(100, this.st + (this.exh ? (rest ? 13 : 4) : (rest ? 21 : 5)) * dt);
    } else if (!standing) this.st = Math.min(100, this.st + 8 * dt);
    if (this.exh && this.st >= GAS_RECOVER) { this.exh = false; this.ev.push({ t: 'recovered' }); }

    let twist = 0, lunge = 0, punchK = 0;
    for (let i = 0; i < 2; i++) {
      const a = this.arms[i]; if (!a.type) continue;
      a.t += dt * a.sp;
      const s = i === 0 ? -1 : 1; // left punch turns the left shoulder forward (negative yaw)
      if (a.type === JAB) {
        if (a.t >= JAB_DUR) { a.type = 0; continue; }
        const e = a.t < 0.07 ? smooth(a.t / 0.07) : a.t < 0.15 ? 1 : 1 - smooth((a.t - 0.15) / 0.21);
        twist += s * 0.38 * e; if (a.t < 0.12) lunge = Math.max(lunge, 0.9 * a.sp);
        punchK = Math.max(punchK, e);
      } else {
        if (a.t >= HOOK_DUR) { a.type = 0; continue; }
        let k;
        if (a.t < HK_W) k = -0.45 * smooth(a.t / HK_W);
        else if (a.t < HK_W + HK_S) k = lerp(-0.45, 0.85, smooth((a.t - HK_W) / HK_S));
        else k = 0.85 * (1 - smooth((a.t - HK_H) / (HOOK_DUR - HK_H)));
        twist += s * k; if (a.t > HK_W - 0.02 && a.t < HK_W + HK_S) lunge = Math.max(lunge, 0.7 * a.sp);
        punchK = Math.max(punchK, 1);
      }
    }
    this.twist = twist;

    const balU = this.bal * (this.stun > 0 ? 0.3 : 1);    // upright strength
    const balH = this.bal * (this.stun > 0 ? 0.82 : 1);   // leg support strength
    const mus = this.mus;

    // --- leg support (hover) + traction ---
    const crouch = blk.k * 0.05 + (this.stun > 0 ? 0.04 : 0);
    let hT = STAND_H - crouch;
    if (this.state === GETUP) hT = lerp(this.gu.h0, STAND_H, smooth(this.gu.t / 0.9));
    if (balH > 0) {
      const aUp = clamp(9.81 + 200 * (hT - pel.position.y) - 24 * pel.velocity.y, 0, 32) * balH;
      pel.force.y += M_LOW * aUp; tor.force.y += M_UP * aUp;
      let speed = 2.1;
      if (blk.on) speed *= 0.5; else if (punchK > 0) speed *= 0.6;
      if (this.st < 15) speed *= 0.8;
      let vx = 0, vz = 0;
      if (standing && this.canAct) { vx = this.inp.mx * speed; vz = this.inp.mz * speed; }
      vx += fx * lunge; vz += fz * lunge;
      // personal space: fighters lean on each other but never walk through one another
      const op = this.oppPos;
      if (op && op.y > 0.6) {
        let nx = pel.position.x - op.x, nz = pel.position.z - op.z; const d = Math.hypot(nx, nz);
        if (d < SPACE && d > 1e-3) {
          nx /= d; nz /= d;
          const toward = -(vx * nx + vz * nz);
          if (toward > 0) { vx += nx * toward; vz += nz * toward; }
          const push = (SPACE - d) * 5; vx += nx * push; vz += nz * push;
        }
      }
      let ax = 8 * (vx - pel.velocity.x), az = 8 * (vz - pel.velocity.z);
      const am = Math.hypot(ax, az), aMax = 18;
      if (am > aMax) { ax *= aMax / am; az *= aMax / am; }
      ax *= balH; az *= balH;
      pel.force.x += M_LOW * ax; pel.force.z += M_LOW * az;
      tor.force.x += 28 * ax; tor.force.z += 28 * az;
      head.force.x += 5 * ax; head.force.z += 5 * az;
      B[P.LUA].force.x += 2.2 * ax; B[P.LUA].force.z += 2.2 * az;
      B[P.RUA].force.x += 2.2 * ax; B[P.RUA].force.z += 2.2 * az;
    }
    // forearms only act as solid shields while blocking or punching
    for (let i = 0; i < 2; i++) {
      const solid = blk.on || this.arms[i].type !== 0;
      this.faSolid[i] = solid;
      B[i === 0 ? P.LFA : P.RFA].collisionFilterMask = G_GROUND | (solid ? this.other : 0);
    }

    // --- upright drives ---
    if (balU > 0.01) {
      const lean = 0.10 + blk.k * 0.16 + punchK * 0.06;
      qA.setFromAxisAngle(Y_AXIS, yaw + twist);
      qB.setFromAxisAngle(X_AXIS, lean);
      qA.mult(qB, qC);
      driveOrient(tor, qC, 170 * balU, 19 * Math.sqrt(balU), 110, dt, 4, 1.6);
      qA.setFromAxisAngle(Y_AXIS, yaw + twist * 0.35);
      driveOrient(pel, qA, 200 * balU, 22 * Math.sqrt(balU), 120, dt, 2, 1.5);
      // head looks at the opponent
      qA.setFromAxisAngle(Y_AXIS, this.aimYaw);
      qB.setFromAxisAngle(X_AXIS, 0.06 + blk.k * 0.22);
      qA.mult(qB, qC);
      driveOrient(head, qC, 230 * balU * mus, 21, 220, dt, 3, 1);
    }

    // --- limp drives (keep a ragdoll from folding into impossible shapes) ---
    const limp = 1 - mus;
    if (limp > 0.02) {
      for (let i = 1; i < NP; i++) driveOrient(B[i], B[PARENT[i]].quaternion, 16 * limp, 5 * limp, 50, dt);
    }
    hingeLimit(B[P.LTH], B[P.LSH], 0.03, 2.4, dt);
    hingeLimit(B[P.RTH], B[P.RSH], 0.03, 2.4, dt);
    hingeLimit(B[P.LUA], B[P.LFA], -2.6, -0.03, dt);
    hingeLimit(B[P.RUA], B[P.RFA], -2.6, -0.03, dt);
    if (mus < 0.05) return;

    // --- legs: procedural stepping + IK ---
    this.stepFeet(dt, fx, fz, lx, lz);
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1, th = B[i === 0 ? P.LTH : P.RTH], sh = B[i === 0 ? P.LSH : P.RSH], f = this.feet[i];
      toWorld(pel, s * HIP_X, HIP_Y, 0, tS);
      tT.x = f.cur.x; tT.y = 0.07 + f.lift; tT.z = f.cur.z;
      tP.x = fx + lx * s * 0.25; tP.y = 0.1; tP.z = fz + lz * s * 0.25;
      ik2(tS, tT, LEG_A, LEG_B, tP, tU, tL, tHg);
      boneQuat(tU, tHg, qA); boneQuat(tL, tHg, qB);
      driveOrient(th, qA, 330 * mus, 27, 400, dt, 5, 1, targetAngVel(qA, this.pq[i * 2], dt, t3));
      driveOrient(sh, qB, 330 * mus, 27, 400, dt, 3.5, 1, targetAngVel(qB, this.pq[i * 2 + 1], dt, t3));
      // pull the ankle to its target
      toWorld(sh, 0, ANKLE_Y, 0, t1); pointVel(sh, t1, t2);
      let ax = 260 * (tT.x - t1.x) - 22 * t2.x, ay = 260 * (tT.y - t1.y) - 22 * t2.y, az = 260 * (tT.z - t1.z) - 22 * t2.z;
      const am = Math.hypot(ax, ay, az); if (am > 160) { const k = 160 / am; ax *= k; ay *= k; az *= k; }
      cv.set(ax * 4.5 * mus, ay * 4.5 * mus, az * 4.5 * mus);
      cv2.set(t1.x - sh.position.x, t1.y - sh.position.y, t1.z - sh.position.z);
      sh.applyForce(cv, cv2);
    }

    // --- arms: guard / block / punches via IK + glove force ---
    const O = tor.position;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1, a = this.arms[i];
      const ua = B[i === 0 ? P.LUA : P.RUA], fa = B[i === 0 ? P.LFA : P.RFA];
      toWorld(tor, s * SHOULDER_X, SHOULDER_Y, 0, tS);
      // base pose (guard <-> block)
      const g = GUARD[i], bl = BLOCK[i], gp = GUARD_POLE[i], bp = BLOCK_POLE[i], k = blk.k;
      const bx = lerp(g[0], bl[0], k), by = lerp(g[1], bl[1], k), bz = lerp(g[2], bl[2], k);
      tB.x = O.x + lx * bx + fx * bz; tB.y = O.y + by; tB.z = O.z + lz * bx + fz * bz;
      let px = lerp(gp[0], bp[0], k), py = lerp(gp[1], bp[1], k), pz = lerp(gp[2], bp[2], k);
      tT.x = tB.x; tT.y = tB.y; tT.z = tB.z;
      let drive = 0;
      if (a.type) {
        // aim point: opponent's head if it is close enough, else straight ahead at head height
        let Ax, Ay, Az;
        const th = this.tgtHead;
        if (th && Math.hypot(th.x - tS.x, th.z - tS.z) < 1.25) { Ax = th.x; Ay = clamp(th.y, 0.9, 1.9); Az = th.z; }
        else { Ax = O.x + fx * 0.8; Ay = O.y + 0.36; Az = O.z + fz * 0.8; }
        if (a.type === JAB) {
          const e = a.t < 0.07 ? smooth(a.t / 0.07) : a.t < 0.15 ? 1 : 1 - smooth((a.t - 0.15) / 0.21);
          let dx = Ax - tS.x, dy = Ay - tS.y, dz = Az - tS.z; const dl = Math.hypot(dx, dy, dz) || 1;
          const reach = Math.min(dl + 0.16, 0.6) / dl;
          tT.x = lerp(tB.x, tS.x + dx * reach, e); tT.y = lerp(tB.y, tS.y + dy * reach, e); tT.z = lerp(tB.z, tS.z + dz * reach, e);
          px = lerp(px, s * 0.3, e); py = lerp(py, -1, e); pz = lerp(pz, -0.2, e);
          drive = e;
        } else {
          // hook: wind up to the side, sweep through the head, recover
          tW.x = O.x + lx * s * 0.46 + fx * 0.05; tW.y = O.y + 0.20; tW.z = O.z + lz * s * 0.46 + fz * 0.05;
          tCc.x = O.x + lx * s * 0.52 + fx * 0.60; tCc.y = O.y + 0.30; tCc.z = O.z + lz * s * 0.52 + fz * 0.60;
          tE.x = Ax - lx * s * 0.24; tE.y = Ay; tE.z = Az - lz * s * 0.24;
          let dx = tE.x - tS.x, dy = tE.y - tS.y, dz = tE.z - tS.z; const dl = Math.hypot(dx, dy, dz) || 1;
          if (dl > 0.57) { const r = 0.57 / dl; tE.x = tS.x + dx * r; tE.y = tS.y + dy * r; tE.z = tS.z + dz * r; }
          let hk;
          if (a.t < HK_W) { const w = smooth(a.t / HK_W); tT.x = lerp(tB.x, tW.x, w); tT.y = lerp(tB.y, tW.y, w); tT.z = lerp(tB.z, tW.z, w); hk = w; }
          else if (a.t < HK_H) {
            const u = clamp((a.t - HK_W) / HK_S, 0, 1), v = 1 - u;
            tT.x = v * v * tW.x + 2 * v * u * tCc.x + u * u * tE.x;
            tT.y = v * v * tW.y + 2 * v * u * tCc.y + u * u * tE.y;
            tT.z = v * v * tW.z + 2 * v * u * tCc.z + u * u * tE.z; hk = 1;
          } else { const r = smooth((a.t - HK_H) / (HOOK_DUR - HK_H)); tT.x = lerp(tE.x, tB.x, r); tT.y = lerp(tE.y, tB.y, r); tT.z = lerp(tE.z, tB.z, r); hk = 1 - r; }
          px = lerp(px, s * 1.0, hk); py = lerp(py, 0.25, hk); pz = lerp(pz, -0.55, hk);
          drive = a.t > HK_W - 0.02 && a.t < HK_H + 0.04 ? 1 : 0.4;
        }
      }
      tP.x = lx * px + fx * pz; tP.y = py; tP.z = lz * px + fz * pz;
      ik2(tS, tT, ARM_A, ARM_B, tP, tU, tL, tHg);
      tHg.x = -tHg.x; tHg.y = -tHg.y; tHg.z = -tHg.z; // elbow convention
      boneQuat(tU, tHg, qA); boneQuat(tL, tHg, qB);
      const pw = a.type ? a.pw : 1;
      const kp = lerp(330, 700, drive) * mus, kd = lerp(27, 36, drive);
      driveOrient(ua, qA, kp, kd, 1500, dt, 6, 1, targetAngVel(qA, this.pq[4 + i * 2], dt, t3));
      driveOrient(fa, qB, kp, kd, 1500, dt, 2.5, 1, targetAngVel(qB, this.pq[5 + i * 2], dt, t3));
      // glove spring, with the target's own velocity fed forward so punches are not damped away
      let tvx = 0, tvy = 0, tvz = 0;
      if (a.ptOk) {
        tvx = (tT.x - a.pt.x) / dt; tvy = (tT.y - a.pt.y) / dt; tvz = (tT.z - a.pt.z) / dt;
        const tm = Math.hypot(tvx, tvy, tvz); if (tm > 14 * pw) { const r = 14 * pw / tm; tvx *= r; tvy *= r; tvz *= r; }
      }
      a.pt.x = tT.x; a.pt.y = tT.y; a.pt.z = tT.z; a.ptOk = true;
      toWorld(fa, 0, GLOVE_Y, 0, t1); pointVel(fa, t1, t2);
      const hk = lerp(150, 520, drive), hd = lerp(17, 34, drive), aMax = lerp(70, 340 * pw, drive);
      let ax = hk * (tT.x - t1.x) + hd * (tvx - t2.x), ay = hk * (tT.y - t1.y) + hd * (tvy - t2.y), az = hk * (tT.z - t1.z) + hd * (tvz - t2.z);
      const am = Math.hypot(ax, ay, az); if (am > aMax) { const r = aMax / am; ax *= r; ay *= r; az *= r; }
      const m = 2.6 * mus;
      cv.set(ax * m, ay * m, az * m);
      cv2.set(t1.x - fa.position.x, t1.y - fa.position.y, t1.z - fa.position.z);
      fa.applyForce(cv, cv2);
    }
  }

  stepFeet(dt, fx, fz, lx, lz) {
    const pel = this.bodies[0], vx = pel.velocity.x, vz = pel.velocity.z, sp = Math.hypot(vx, vz);
    let want = -1, wantErr = 0;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? 1 : -1, f = this.feet[i];
      const hx = pel.position.x + lx * s * FOOT_X + fx * FOOT_Z[i], hz = pel.position.z + lz * s * FOOT_X + fz * FOOT_Z[i];
      f.hx = hx; f.hz = hz;
      if (f.step) {
        f.t += dt / f.dur;
        const u = smooth(f.t), lead = f.dur * 0.55;
        f.cur.x = lerp(f.from.x, hx + vx * lead, u); f.cur.z = lerp(f.from.z, hz + vz * lead, u);
        f.lift = 0.11 * Math.sin(Math.PI * Math.min(1, f.t));
        if (f.t >= 1) { f.step = false; f.pl.x = f.cur.x; f.pl.z = f.cur.z; f.lift = 0; f.rest = 0; this.ev.push({ t: 'step' }); }
      } else {
        f.rest += dt; f.cur.x = f.pl.x; f.cur.z = f.pl.z;
        const err = Math.hypot(hx + vx * 0.08 - f.pl.x, hz + vz * 0.08 - f.pl.z);
        if (err > (sp > 0.35 ? 0.15 : 0.07) && err > wantErr) { want = i; wantErr = err; }
      }
    }
    if (want >= 0) {
      const f = this.feet[want], o = this.feet[1 - want];
      if ((!o.step || o.t > 0.6) && (f.rest > 0.04 || wantErr > 0.4)) {
        f.step = true; f.t = 0; f.from.x = f.pl.x; f.from.z = f.pl.z;
        f.dur = clamp(0.24 - sp * 0.035, 0.14, 0.24);
      }
    }
  }

  // ---- hits ----
  // Called on the attacker. Appends hit records for gloves that just connected.
  checkHits(opp, out) {
    for (let i = 0; i < 2; i++) {
      const a = this.arms[i];
      if (!a.type || a.hit) continue;
      const a0 = a.type === JAB ? 0.015 : HK_W, a1 = a.type === JAB ? 0.25 : HK_H + 0.08;
      if (a.t < a0 || a.t > a1) continue;
      const fa = this.bodies[i === 0 ? P.LFA : P.RFA];
      toWorld(fa, 0, GLOVE_Y, 0, t1); pointVel(fa, t1, t2);
      let best = -1, bestPr = -1, bestClose = 0, bnx = 0, bny = 0, bnz = 0, bcx = 0, bcy = 0, bcz = 0, br = 0;
      for (let p = 0; p < NP; p++) {
        if ((p === P.LFA && !opp.faSolid[0]) || (p === P.RFA && !opp.faSolid[1])) continue;
        const ob = opp.bodies[p], sp = DEFS[p].s;
        for (let k = 0; k < sp.length; k++) {
          toWorld(ob, sp[k][0], sp[k][1], sp[k][2], t3);
          const dx = t3.x - t1.x, dy = t3.y - t1.y, dz = t3.z - t1.z, d = Math.hypot(dx, dy, dz);
          if (d > GLOVE_R + sp[k][3] + 0.025 || d < 1e-5) continue;
          let vxr = t2.x, vyr = t2.y, vzr = t2.z;
          if (opp.kin) { vxr -= opp.kv[p * 3]; vyr -= opp.kv[p * 3 + 1]; vzr -= opp.kv[p * 3 + 2]; }
          else { pointVel(ob, t3, t4); vxr -= t4.x; vyr -= t4.y; vzr -= t4.z; }
          const close = (vxr * dx + vyr * dy + vzr * dz) / d;
          const pr = PART_PRIO[p] + (opp.blocking && (p === P.LFA || p === P.RFA) ? 3 : 0);
          if (pr > bestPr || (pr === bestPr && close > bestClose)) {
            best = p; bestPr = pr; bestClose = close; br = sp[k][3];
            bnx = dx / d; bny = dy / d; bnz = dz / d; bcx = t3.x; bcy = t3.y; bcz = t3.z;
            t4.x = vxr; t4.y = vyr; t4.z = vzr; tW.x = vxr; tW.y = vyr; tW.z = vzr;
          }
        }
      }
      if (best < 0 || bestClose < 1.2) continue;
      a.hit = true;
      const ob = opp.bodies[best];
      // contact point on the target sphere, in the target body's frame
      rotInv(ob.quaternion, bcx - bnx * br - ob.position.x, bcy - bny * br - ob.position.y, bcz - bnz * br - ob.position.z, t3);
      const vl = Math.hypot(tW.x, tW.y, tW.z) || 1;
      // blend approach direction with the surface normal so glancing blows still push inward
      let dx = tW.x / vl * 0.7 + bnx * 0.3, dy = tW.y / vl * 0.7 + bny * 0.3, dz = tW.z / vl * 0.7 + bnz * 0.3;
      const dl = Math.hypot(dx, dy, dz) || 1;
      out.push({
        id: this.idx * 100000 + a.id, arm: i, type: a.type, part: best,
        lp: [t3.x, t3.y, t3.z], dir: [dx / dl, dy / dl, dz / dl],
        pow: Math.min(14, bestClose) * a.pw,
      });
    }
  }

  // Called on the victim (the fighter's owner). Returns the authoritative result.
  receiveHit(h, impScale = 1) {
    const res = { id: h.id, part: h.part, lp: h.lp, dir: h.dir, type: h.type, dmg: 0, blk: 0, kd: false, ign: false };
    if (!this.vulnerable || this.kin) { res.ign = true; return res; }
    const isArm = h.part >= P.LUA && h.part <= P.RFA;
    let dmg = h.pow * (h.type === HOOK ? 1.5 : 0.85) * PART_MULT[h.part];
    let imp = h.pow * (h.type === HOOK ? 4.2 : 2.5) * impScale;
    if (this.blocking) {
      // facing check: a block only works against punches coming from the front half
      const fwd = -(h.dir[0] * Math.sin(this.yaw) + h.dir[2] * Math.cos(this.yaw));
      if (isArm || fwd > 0.2) {
        // a blocked punch still stings a little, and soaking it up costs stamina on top of holding the guard
        res.blk = isArm ? 2 : 1;
        const full = h.pow * (h.type === HOOK ? 1.5 : 0.85);
        dmg = isArm ? Math.max(h.type === HOOK ? 0.8 : 0.4, full * 0.14) : dmg * 0.2;
        imp *= 0.45; this.stIdle = 0;
        this.st -= h.type === HOOK ? 7 : 4;
        if (this.st <= 0) this.gas(); // guard broken
      }
    }
    if (this.invuln > 0) dmg = 0;
    const b = this.bodies[h.part];
    rot(b.quaternion, h.lp[0], h.lp[1], h.lp[2], t1);
    cv.set(h.dir[0] * imp, h.dir[1] * imp + imp * 0.06, h.dir[2] * imp);
    cv2.set(t1.x, t1.y, t1.z);
    b.applyImpulse(cv, cv2);
    if (!res.blk && dmg > 3.5) this.stun = Math.max(this.stun, Math.min(0.75, 0.08 + dmg * 0.04));
    if (h.part === P.TORSO || h.part === P.PELVIS) { this.st = Math.max(0, this.st - dmg * 1.3); this.bodyDmg += dmg; }
    if (h.part === P.HEAD) this.headDmg += dmg;
    dmg = Math.round(dmg * 10) / 10;
    this.hp -= dmg; this.dmgTaken += dmg; res.dmg = dmg;
    if (this.hp <= 0) {
      this.hp = 0; res.kd = true;
      // send them flying a little
      const tor = this.bodies[1];
      cv.set(h.dir[0] * imp * 1.4, 55, h.dir[2] * imp * 1.4); tor.applyImpulse(cv);
      this.goDown(true);
    }
    return res;
  }

  // What the attacker's device expects a hit to do, so it can show something at once instead of
  // waiting for the victim's device to answer. Changes nothing; the victim still has the final say.
  estimateHit(h) {
    const isArm = h.part >= P.LUA && h.part <= P.RFA;
    const full = h.pow * (h.type === HOOK ? 1.5 : 0.85);
    if (this.isDown) return { dmg: 0, blk: 0 };
    if (this.blocking) return { dmg: isArm ? Math.max(h.type === HOOK ? 0.8 : 0.4, full * 0.14) : full * PART_MULT[h.part] * 0.2, blk: isArm ? 2 : 1 };
    return { dmg: full * PART_MULT[h.part], blk: 0 };
  }

  // ---- networking helpers ----
  packPose(out) {
    for (let i = 0, o = 0; i < NP; i++) {
      const b = this.bodies[i], p = b.position, q = b.quaternion;
      out[o++] = clamp(Math.round(p.x * 200), -32767, 32767);
      out[o++] = clamp(Math.round(p.y * 200), -32767, 32767);
      out[o++] = clamp(Math.round(p.z * 200), -32767, 32767);
      out[o++] = Math.round(q.x * 32767); out[o++] = Math.round(q.y * 32767);
      out[o++] = Math.round(q.z * 32767); out[o++] = Math.round(q.w * 32767);
    }
    return out;
  }
  applyKinematic() {
    const vs = 0.3; // kinematic bodies are infinitely heavy; tame the velocity the solver sees
    for (let i = 0; i < NP; i++) {
      const b = this.bodies[i];
      b.position.set(this.kp[i * 3], this.kp[i * 3 + 1], this.kp[i * 3 + 2]);
      b.quaternion.set(this.kq[i * 4], this.kq[i * 4 + 1], this.kq[i * 4 + 2], this.kq[i * 4 + 3]);
      b.velocity.set(this.kv[i * 3] * vs, this.kv[i * 3 + 1] * vs, this.kv[i * 3 + 2] * vs);
      b.angularVelocity.setZero();
    }
    this.bodies[P.LFA].collisionFilterMask = this.faSolid[0] ? this.other : 0;
    this.bodies[P.RFA].collisionFilterMask = this.faSolid[1] ? this.other : 0;
  }
}
