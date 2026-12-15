// three.js scene: arena, lights, and the paintable fighter bodies (bruises / blood are drawn onto
// each body part's own canvas texture).
import * as THREE from 'three';
import { NP, P } from './fighter.js';
import { RING } from './phys.js';

const TAU = Math.PI * 2;
const rnd = (a, b) => a + Math.random() * (b - a);

export function makeRand(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// ---------------------------------------------------------------------------------------------
// Lathe geometry with a predictable UV layout: u runs around the bone (0.5 = front, +Z),
// v runs along it (0 = bottom). That makes "local hit point -> texture pixel" a two-line formula.
// ---------------------------------------------------------------------------------------------
function lathe(profile, seg, sx, sz, bump) {
  // resample the profile so bumps have rows to live on
  const rows = [];
  for (let i = 0; i < profile.length - 1; i++) {
    const [y0, r0] = profile[i], [y1, r1] = profile[i + 1];
    const n = Math.max(1, Math.round(Math.abs(y1 - y0) / 0.022));
    for (let k = 0; k < n; k++) { const t = k / n; rows.push([y0 + (y1 - y0) * t, r0 + (r1 - r0) * t]); }
  }
  rows.push(profile[profile.length - 1]);
  const yMin = rows[0][0], yMax = rows[rows.length - 1][0], h = yMax - yMin;
  const pos = [], uv = [], idx = [];
  let circ = 0;
  for (let j = 0; j < rows.length; j++) {
    const [y, r] = rows[j], v = (y - yMin) / h;
    circ = Math.max(circ, r);
    for (let i = 0; i <= seg; i++) {
      const u = i / seg, phi = u * TAU - Math.PI;
      const rr = r * (bump ? 1 + bump(u, v) / Math.max(r, 0.02) : 1);
      pos.push(Math.sin(phi) * rr * sx, y, Math.cos(phi) * rr * sz);
      uv.push(u, v);
    }
  }
  const W = seg + 1;
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < seg; i++) {
    const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nrm = g.attributes.normal;
  for (let j = 0; j < rows.length; j++) { // weld the seam's normals
    const a = j * W, b = a + seg;
    const x = nrm.getX(a) + nrm.getX(b), y = nrm.getY(a) + nrm.getY(b), z = nrm.getZ(a) + nrm.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    nrm.setXYZ(a, x / l, y / l, z / l); nrm.setXYZ(b, x / l, y / l, z / l);
  }
  return { geo: g, y0: yMin, y1: yMax, sx, sz, circ: TAU * circ * (sx + sz) / 2, h };
}
function limb(yb, yt, rb, rt, bulge = 0) {
  const p = [];
  for (let k = 0; k <= 4; k++) { const a = (k / 4) * Math.PI / 2; p.push([yb - rb * Math.cos(a), Math.max(0.001, rb * Math.sin(a))]); }
  for (let k = 1; k < 6; k++) { const t = k / 6; p.push([yb + (yt - yb) * t, rb + (rt - rb) * t + bulge * Math.sin(Math.PI * t)]); }
  for (let k = 0; k <= 4; k++) { const a = (k / 4) * Math.PI / 2; p.push([yt + rt * Math.sin(a), Math.max(0.001, rt * Math.cos(a))]); }
  return p;
}
const gauss = (d, s) => Math.exp(-(d * d) / (2 * s * s));
const du = (u, c) => { let d = Math.abs(u - c); return d > 0.5 ? 1 - d : d; };

const SHAPES = {
  pelvis: () => lathe([[-0.155, 0.001], [-0.135, 0.085], [-0.07, 0.135], [0.03, 0.137], [0.10, 0.128], [0.135, 0.105], [0.15, 0.001]], 18, 1.32, 0.86),
  torso: () => lathe([[-0.245, 0.001], [-0.225, 0.092], [-0.17, 0.126], [-0.06, 0.131], [0.05, 0.156], [0.13, 0.167], [0.195, 0.152], [0.232, 0.105], [0.252, 0.058], [0.30, 0.05], [0.31, 0.001]], 22, 1.34, 0.82,
    (u, v) => 0.012 * gauss(du(u, 0.5) - 0.085, 0.05) * gauss(v - 0.66, 0.09) + 0.012 * gauss(du(u, 0.5) - 0.085, 0.05) * gauss(v - 0.66, 0.09)),
  head: () => lathe([[-0.135, 0.001], [-0.127, 0.045], [-0.095, 0.074], [-0.04, 0.094], [0.02, 0.108], [0.07, 0.106], [0.105, 0.082], [0.122, 0.046], [0.129, 0.001]], 30, 0.92, 1.05,
    (u, v) => 0.024 * gauss(du(u, 0.5), 0.022) * gauss(v - 0.43, 0.07)        // nose
      + 0.006 * gauss(du(u, 0.5), 0.085) * gauss(v - 0.63, 0.035)             // brow
      + 0.013 * (gauss(du(u, 0.25), 0.018) + gauss(du(u, 0.75), 0.018)) * gauss(v - 0.5, 0.07) // ears
      + 0.006 * gauss(du(u, 0.5), 0.09) * gauss(v - 0.12, 0.08)),             // chin
  uarm: () => lathe(limb(-0.145, 0.145, 0.047, 0.062, 0.008), 12, 1, 1),
  farm: () => lathe(limb(-0.105, 0.135, 0.04, 0.05, 0.006), 12, 1, 1),
  glove: () => lathe([[-0.115, 0.001], [-0.105, 0.05], [-0.07, 0.088], [-0.02, 0.1], [0.03, 0.094], [0.07, 0.074], [0.09, 0.056], [0.125, 0.054], [0.13, 0.001]], 16, 1.0, 1.08,
    (u, v) => 0.02 * gauss(du(u, 0.5), 0.07) * gauss(v - 0.5, 0.13)),
  thigh: () => lathe(limb(-0.215, 0.215, 0.062, 0.09, 0.008), 14, 1, 1),
  shin: () => lathe(limb(-0.205, 0.215, 0.045, 0.06, 0.004), 12, 1, 1,
    (u, v) => 0.014 * gauss(du(u, 0.0), 0.16) * gauss(v - 0.68, 0.16)),
  shoe: () => lathe([[-0.045, 0.001], [-0.04, 0.03], [-0.02, 0.046], [0.01, 0.05], [0.035, 0.04], [0.045, 0.001]], 12, 1.0, 2.5),
};
const PART_SHAPE = ['pelvis', 'torso', 'head', 'uarm', 'farm', 'uarm', 'farm', 'thigh', 'shin', 'thigh', 'shin'];
const TEX_SIZE = { pelvis: [256, 128], torso: [512, 256], head: [512, 256], uarm: [128, 128], farm: [128, 128], glove: [256, 128], thigh: [128, 128], shin: [128, 128] };

export const PALETTES = [
  { name: 'RED', skin: '#dba27c', shade: '#b57a58', hair: '#2b1a10', trunks: '#c4122b', trim: '#f4efe4', glove: '#d01c2e', gloveCuff: '#f1ece2', boot: '#17171b', bootTrim: '#c4122b', css: '#e0283f', stubble: 0 },
  { name: 'BLUE', skin: '#8a5a3c', shade: '#65402a', hair: '#0d0b0b', trunks: '#1c58c4', trim: '#f2b632', glove: '#1b4fc9', gloveCuff: '#f1ece2', boot: '#eeeeee', bootTrim: '#1c58c4', css: '#2f7fe6', stubble: 1 },
];

// ---- base paint jobs -------------------------------------------------------------------------
function paintBase(kind, ctx, w, h, pal, side) {
  ctx.fillStyle = pal.skin; ctx.fillRect(0, 0, w, h);
  const shade = (x, y, rx, ry, a) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, 1);
    g.addColorStop(0, pal.shade); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save(); ctx.globalAlpha = a; ctx.translate(x, y); ctx.scale(rx, ry); ctx.translate(-x, -y);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 1, 0, TAU); ctx.fill(); ctx.restore();
  };
  if (kind === 'torso') {
    const cx = w / 2;
    // back shading + spine
    ctx.strokeStyle = pal.shade; ctx.lineCap = 'round';
    ctx.globalAlpha = 0.55; ctx.lineWidth = 3;
    for (const x of [4, w - 4]) { ctx.beginPath(); ctx.moveTo(x, h * 0.2); ctx.lineTo(x, h * 0.9); ctx.stroke(); }
    // pecs
    ctx.globalAlpha = 0.6; ctx.lineWidth = 3.5;
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(cx + s * 6, h * 0.36); ctx.quadraticCurveTo(cx + s * 40, h * 0.47, cx + s * 78, h * 0.36); ctx.stroke();
      ctx.fillStyle = pal.shade; ctx.globalAlpha = 0.8; ctx.beginPath(); ctx.arc(cx + s * 46, h * 0.36, 3.2, 0, TAU); ctx.fill(); ctx.globalAlpha = 0.6;
    }
    ctx.beginPath(); ctx.moveTo(cx, h * 0.24); ctx.lineTo(cx, h * 0.42); ctx.stroke();
    // abs
    ctx.globalAlpha = 0.38; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(cx, h * 0.47); ctx.lineTo(cx, h * 0.84); ctx.stroke();
    for (const y of [0.56, 0.66, 0.76]) { ctx.beginPath(); ctx.moveTo(cx - 30, h * y); ctx.quadraticCurveTo(cx, h * (y + 0.015), cx + 30, h * y); ctx.stroke(); }
    ctx.globalAlpha = 0.8; ctx.fillStyle = pal.shade; ctx.beginPath(); ctx.ellipse(cx, h * 0.82, 2.5, 3.5, 0, 0, TAU); ctx.fill();
    // collar bones
    ctx.globalAlpha = 0.4; ctx.lineWidth = 2.5;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(cx + s * 8, h * 0.2); ctx.lineTo(cx + s * 70, h * 0.17); ctx.stroke(); }
    ctx.globalAlpha = 1;
    shade(cx - 128, h * 0.4, 60, 70, 0.25); shade(cx + 128, h * 0.4, 60, 70, 0.25);
  } else if (kind === 'pelvis') {
    ctx.fillStyle = pal.trunks; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = pal.trim; ctx.fillRect(0, h * 0.0, w, h * 0.2);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(0, h * 0.2, w, 2);
    ctx.fillStyle = pal.trunks; ctx.font = `bold ${h * 0.15}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('GLASS JAW', w / 2, h * 0.105);
  } else if (kind === 'thigh') {
    ctx.fillStyle = pal.trunks; ctx.fillRect(0, 0, w, h * 0.6);
    ctx.fillStyle = pal.trim; ctx.fillRect(0, h * 0.56, w, h * 0.045);
    const sx = side > 0 ? w * 0.75 : w * 0.25; // outer seam stripe
    ctx.fillRect(sx - 4, 0, 8, h * 0.56);
    ctx.fillStyle = pal.shade; ctx.globalAlpha = 0.4; ctx.fillRect(0, h * 0.6, w, 3); ctx.globalAlpha = 1;
  } else if (kind === 'shin') {
    ctx.fillStyle = pal.boot; ctx.fillRect(0, h * 0.52, w, h * 0.48);
    ctx.fillStyle = pal.bootTrim; ctx.fillRect(0, h * 0.52, w, h * 0.05);
    ctx.strokeStyle = pal.bootTrim; ctx.lineWidth = 2; // laces
    for (let i = 0; i < 6; i++) { const y = h * (0.62 + i * 0.06); ctx.beginPath(); ctx.moveTo(w / 2 - 9, y); ctx.lineTo(w / 2 + 9, y + 3); ctx.moveTo(w / 2 + 9, y); ctx.lineTo(w / 2 - 9, y + 3); ctx.stroke(); }
  } else if (kind === 'farm') {
    ctx.fillStyle = pal.gloveCuff; ctx.fillRect(0, h * 0.72, w, h * 0.28);
  } else if (kind === 'glove') {
    ctx.fillStyle = pal.glove; ctx.fillRect(0, 0, w, h);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(255,255,255,0.0)'); g.addColorStop(0.55, 'rgba(255,255,255,0.10)'); g.addColorStop(1, 'rgba(0,0,0,0.25)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = pal.gloveCuff; ctx.fillRect(0, 0, w, h * 0.2);
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(0, h * 0.2, w, 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 2; // thumb seam
    ctx.beginPath(); ctx.ellipse(w / 2, h * 0.55, w * 0.08, h * 0.22, 0, 0, TAU); ctx.stroke();
  } else if (kind === 'head') {
    paintFace(ctx, w, h, pal);
  }
}

// Face features are drawn in metres on the head's surface (x = fighter's left, y = down).
function faceSpace(ctx, w, h, fn) {
  ctx.save();
  ctx.translate(w / 2, h * (1 - 0.513));
  ctx.scale(w / 0.62, h / 0.264);
  fn(); ctx.restore();
}
function paintFace(ctx, w, h, pal) {
  faceSpace(ctx, w, h, () => {
    ctx.lineCap = 'round';
    // cheeks / jaw shading
    for (const s of [-1, 1]) {
      const g = ctx.createRadialGradient(s * 0.085, 0.05, 0, s * 0.085, 0.05, 0.07);
      g.addColorStop(0, pal.shade); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.45; ctx.fillStyle = g; ctx.fillRect(s * 0.085 - 0.07, -0.02, 0.14, 0.14);
    }
    ctx.globalAlpha = 1;
    // hair: crown, back and sides
    ctx.fillStyle = pal.hair;
    ctx.fillRect(-0.4, -0.14, 0.8, 0.066);
    ctx.fillRect(-0.4, -0.14, 0.4 - 0.135, 0.14 + 0.03); ctx.fillRect(0.135, -0.14, 0.4, 0.14 + 0.03);
    ctx.beginPath(); ctx.moveTo(-0.14, -0.07); ctx.quadraticCurveTo(0, -0.09, 0.14, -0.07); ctx.lineTo(0.14, -0.08); ctx.lineTo(-0.14, -0.08); ctx.fill();
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * 0.135, -0.075); ctx.lineTo(s * 0.118, -0.075); ctx.lineTo(s * 0.128, 0.0); ctx.lineTo(s * 0.135, 0.03); ctx.fill(); }
    // ears
    for (const s of [-1, 1]) {
      ctx.fillStyle = pal.skin; ctx.beginPath(); ctx.ellipse(s * 0.155, 0.0, 0.016, 0.028, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = pal.shade; ctx.lineWidth = 0.004; ctx.beginPath(); ctx.ellipse(s * 0.155, 0.002, 0.008, 0.017, 0, 0, TAU); ctx.stroke();
    }
    // stubble
    if (pal.stubble) {
      const g = ctx.createLinearGradient(0, 0.03, 0, 0.12);
      g.addColorStop(0, 'rgba(10,8,8,0)'); g.addColorStop(0.5, 'rgba(10,8,8,0.35)'); g.addColorStop(1, 'rgba(10,8,8,0.45)');
      ctx.fillStyle = g; ctx.fillRect(-0.12, 0.03, 0.24, 0.1);
    }
    // brows
    ctx.strokeStyle = pal.hair; ctx.lineWidth = 0.0085;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * 0.013, -0.031); ctx.lineTo(s * 0.054, -0.04); ctx.stroke(); }
    // eyes
    for (const s of [-1, 1]) {
      ctx.fillStyle = '#f3efe8'; ctx.beginPath(); ctx.ellipse(s * 0.033, -0.017, 0.0135, 0.0075, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#2a1c14'; ctx.beginPath(); ctx.arc(s * 0.031, -0.0165, 0.0062, 0, TAU); ctx.fill();
      ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(s * 0.031, -0.0165, 0.003, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#1b120d'; ctx.lineWidth = 0.003; ctx.beginPath(); ctx.ellipse(s * 0.033, -0.0185, 0.0145, 0.0075, 0, Math.PI, TAU); ctx.stroke();
    }
    // nose
    ctx.strokeStyle = pal.shade; ctx.lineWidth = 0.004;
    ctx.beginPath(); ctx.moveTo(-0.008, -0.012); ctx.quadraticCurveTo(-0.012, 0.02, -0.017, 0.033); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0.008, -0.012); ctx.quadraticCurveTo(0.012, 0.02, 0.017, 0.033); ctx.stroke();
    ctx.fillStyle = '#3a2218';
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 0.008, 0.038, 0.0045, 0.0028, 0, 0, TAU); ctx.fill(); }
    // mouth
    ctx.strokeStyle = '#4a221c'; ctx.lineWidth = 0.0055;
    ctx.beginPath(); ctx.moveTo(-0.025, 0.066); ctx.quadraticCurveTo(0, 0.061, 0.025, 0.066); ctx.stroke();
    ctx.strokeStyle = pal.shade; ctx.lineWidth = 0.004;
    ctx.beginPath(); ctx.moveTo(-0.014, 0.079); ctx.quadraticCurveTo(0, 0.083, 0.014, 0.079); ctx.stroke();
  });
}

// ---- one paintable body part ------------------------------------------------------------------
class PartSkin {
  constructor(kind, shape, pal, side) {
    const [w, h] = TEX_SIZE[kind];
    this.kind = kind; this.shape = shape; this.w = w; this.h = h;
    this.c = document.createElement('canvas'); this.c.width = w; this.c.height = h;
    // kept in ordinary memory: these canvases are small and get copied to the graphics chip often
    this.ctx = this.c.getContext('2d', { willReadFrequently: true }) || this.c.getContext('2d');
    this.base = document.createElement('canvas'); this.base.width = w; this.base.height = h;
    paintBase(kind, this.base.getContext('2d'), w, h, pal, side);
    this.tex = new THREE.CanvasTexture(this.c);
    this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.wrapS = THREE.RepeatWrapping;
    this.tex.generateMipmaps = false; this.tex.minFilter = THREE.LinearFilter; // re-uploads stay cheap
    this.pxX = w / shape.circ; this.pxY = h / shape.h;
    this.drips = [];
    this.dirty = false; this.urgent = false; this.upAt = 0;
    ALL_SKINS.push(this);
    this.reset();
  }
  reset() { this.ctx.globalCompositeOperation = 'source-over'; this.ctx.globalAlpha = 1; this.ctx.drawImage(this.base, 0, 0); this.drips.length = 0; this.dirty = true; this.urgent = true; }
  // body-local point -> [u, v]
  uv(x, y, z) {
    const s = this.shape;
    let u = Math.atan2(x / s.sx, z / s.sz) / TAU + 0.5; u -= Math.floor(u);
    return [u, Math.min(1, Math.max(0, (y - s.y0) / s.h))];
  }
  // run a drawing function at (u,v) in metres, repeated across the horizontal seam
  at(u, v, fn) {
    const ctx = this.ctx, X = u * this.w, Y = (1 - v) * this.h;
    for (const off of [0, -this.w, this.w]) {
      if (X + off < -80 || X + off > this.w + 80) continue;
      ctx.save(); ctx.translate(X + off, Y); ctx.scale(this.pxX, this.pxY); fn(ctx); ctx.restore();
    }
    this.dirty = true; this.urgent = true;
  }
  bruise(u, v, r, strength, rand) {
    this.at(u, v, (ctx) => {
      ctx.globalCompositeOperation = 'multiply';
      for (let i = 0; i < 3; i++) {
        const ox = (rand() - 0.5) * r * 0.9, oy = (rand() - 0.5) * r * 0.9, rr = r * (0.6 + rand() * 0.6);
        const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, rr);
        const a = Math.min(0.85, strength * (0.5 + rand() * 0.4));
        const col = i === 0 ? '120,40,70' : rand() < 0.5 ? '96,52,110' : '150,60,60';
        g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(0.6, `rgba(${col},${a * 0.5})`); g.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(ox, oy, rr, 0, TAU); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    });
  }
  redness(u, v, r, a) {
    this.at(u, v, (ctx) => {
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, `rgba(190,50,45,${a})`); g.addColorStop(1, 'rgba(190,50,45,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    });
  }
  blood(u, v, r, rand, drip = true) {
    this.at(u, v, (ctx) => {
      const n = 4 + Math.floor(rand() * 5);
      for (let i = 0; i < n; i++) {
        const a = rand() * TAU, d = rand() * r * 0.9, rr = r * (0.18 + rand() * 0.45) * (i === 0 ? 1.6 : 1);
        ctx.fillStyle = `rgba(${110 + Math.floor(rand() * 50)},${6 + Math.floor(rand() * 10)},${8 + Math.floor(rand() * 10)},${0.75 + rand() * 0.2})`;
        ctx.beginPath(); ctx.ellipse(Math.cos(a) * d, Math.sin(a) * d, rr, rr * (0.6 + rand() * 0.6), rand() * 3, 0, TAU); ctx.fill();
      }
      for (let i = 0; i < 5; i++) { // fine spatter
        const a = rand() * TAU, d = r * (0.9 + rand() * 1.4);
        ctx.fillStyle = 'rgba(120,8,10,0.8)'; ctx.beginPath(); ctx.arc(Math.cos(a) * d, Math.sin(a) * d, r * 0.07 * (0.5 + rand()), 0, TAU); ctx.fill();
      }
    });
    if (drip && this.drips.length < 14) this.drips.push({ u: u + (rand() - 0.5) * r * this.pxX / this.w, v, len: 0, max: 0.03 + rand() * 0.09, wdt: 0.003 + rand() * 0.004, sp: 0.03 + rand() * 0.05 });
  }
  cut(u, v, len, ang) {
    this.at(u, v, (ctx) => {
      ctx.rotate(ang); ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(70,4,6,0.95)'; ctx.lineWidth = 0.0045; ctx.beginPath(); ctx.moveTo(-len / 2, 0); ctx.lineTo(len / 2, 0); ctx.stroke();
      ctx.strokeStyle = 'rgba(175,20,20,0.9)'; ctx.lineWidth = 0.002; ctx.beginPath(); ctx.moveTo(-len / 2, 0); ctx.lineTo(len / 2, 0); ctx.stroke();
    });
  }
  // blood running down the skin a little further each frame
  updateDrips(dt) {
    if (!this.drips.length) return;
    const ctx = this.ctx;
    for (let i = this.drips.length - 1; i >= 0; i--) {
      const d = this.drips[i], step = d.sp * dt;
      const X = d.u * this.w, Y0 = (1 - d.v) * this.h + d.len * this.pxY;
      d.len += step;
      ctx.strokeStyle = 'rgba(125,8,10,0.9)'; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(1.2, d.wdt * this.pxX * (1 - 0.5 * d.len / d.max));
      ctx.beginPath(); ctx.moveTo(X, Y0); ctx.lineTo(X + Math.sin(d.len * 90) * 0.4, Y0 + step * this.pxY + 0.5); ctx.stroke();
      if (d.len >= d.max) this.drips.splice(i, 1);
    }
    this.dirty = true;
  }
}

// Sending a painted canvas to the graphics chip is the costliest thing the page does on a phone, so
// only a couple of skins go up per frame: fresh marks first, slow drips when there is room.
const ALL_SKINS = [];
let skinCursor = 0;
export function uploadSkins(now, budget = 1) {
  const n = ALL_SKINS.length; let sent = 0;
  for (let pass = 0; pass < 2 && sent < budget; pass++) {
    for (let k = 0; k < n && sent < budget; k++) {
      const s = ALL_SKINS[(skinCursor + k) % n];
      if (!s.dirty) continue;
      if (pass === 0 ? !s.urgent : now - s.upAt < 120) continue;
      s.dirty = false; s.urgent = false; s.upAt = now; s.tex.needsUpdate = true; sent++;
      if (pass === 1) skinCursor = (skinCursor + k + 1) % n;
    }
  }
}

// ---- a whole fighter --------------------------------------------------------------------------
const BLOB_GEO = new THREE.PlaneGeometry(1, 1); BLOB_GEO.rotateX(-Math.PI / 2);
let blobTex = null;
function blobTexture() {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.55, 'rgba(0,0,0,0.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return (blobTex = new THREE.CanvasTexture(c));
}
export class FighterView {
  constructor(scene, palIdx) {
    this.pal = PALETTES[palIdx];
    this.group = new THREE.Group(); scene.add(this.group);
    this.meshes = []; this.skins = []; this.gloves = []; this.gloveSkins = [];
    this.rand = makeRand(1234 + palIdx * 77);
    this.faceStage = 0; this.headDmg = 0; this.eyes = [0, 0];
    // a soft dark patch on the canvas stands in for the real shadow on slower phones
    this.blob = new THREE.Mesh(BLOB_GEO, new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    this.blob.renderOrder = 1; this.blob.visible = false; scene.add(this.blob);
    for (let i = 0; i < NP; i++) {
      const kind = PART_SHAPE[i], shape = SHAPES[kind]();
      const side = (i === P.LUA || i === P.LFA || i === P.LTH || i === P.LSH) ? 1 : -1;
      const skin = new PartSkin(kind, shape, this.pal, side);
      const mat = new THREE.MeshLambertMaterial({ map: skin.tex });
      const m = new THREE.Mesh(shape.geo, mat);
      m.castShadow = true; m.receiveShadow = false; m.matrixAutoUpdate = true;
      this.group.add(m); this.meshes.push(m); this.skins.push(skin);
      if (kind === 'farm') {
        const gs = SHAPES.glove(), gskin = new PartSkin('glove', gs, this.pal, side);
        const gm = new THREE.Mesh(gs.geo, new THREE.MeshPhongMaterial({ map: gskin.tex, shininess: 55, specular: 0x555555 }));
        gm.rotation.x = Math.PI; // cuff (top of the texture) towards the wrist
        gm.position.set(0, -0.2, 0.005); gm.castShadow = true;
        m.add(gm); this.gloves.push(gm); this.gloveSkins.push(gskin);
      }
      if (kind === 'shin') {
        const ss = SHAPES.shoe();
        const sm = new THREE.Mesh(ss.geo, new THREE.MeshLambertMaterial({ color: new THREE.Color(this.pal.boot) }));
        sm.position.set(0, -0.238, 0.05); sm.castShadow = true; m.add(sm);
      }
    }
  }
  sync(fighter) {
    for (let i = 0; i < NP; i++) {
      const b = fighter.bodies[i], m = this.meshes[i];
      m.position.set(b.position.x, b.position.y, b.position.z);
      m.quaternion.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
    }
    const bl = this.blob;
    if (bl.visible !== FighterView.blobs) bl.visible = FighterView.blobs;
    if (bl.visible) {
      const a = fighter.bodies[P.PELVIS].position, h = fighter.bodies[P.HEAD].position;
      const dx = h.x - a.x, dz = h.z - a.z, lie = Math.min(1, Math.hypot(dx, dz) / 0.7);
      bl.position.set(a.x + dx * 0.4, 0.003, a.z + dz * 0.4);
      bl.rotation.y = Math.atan2(dx, dz);
      bl.scale.set(0.85 + lie * 0.1, 1, 0.85 + lie * 1.0);
    }
  }
  reset() {
    for (const s of this.skins) s.reset();
    for (const s of this.gloveSkins) s.reset();
    this.faceStage = 0; this.headDmg = 0; this.eyes = [0, 0];
  }
  update(dt) {
    for (const s of this.skins) s.updateDrips(dt);
    for (const s of this.gloveSkins) s.updateDrips(dt);
  }
  // which skin + uv a body-local point lands on (forearm bodies carry the glove too)
  locate(part, x, y, z) {
    if ((part === P.LFA || part === P.RFA) && y < -0.1) {
      const gs = this.gloveSkins[part === P.LFA ? 0 : 1];
      // glove mesh is flipped about X and centred at y=-0.2
      return [gs, gs.uv(x, -(y + 0.2), -(z - 0.005))];
    }
    const sk = this.skins[part];
    return [sk, sk.uv(x, y, z)];
  }
  // Mark the body where a punch landed. dmg is the damage dealt, headTotal the running head damage.
  markHit(part, lp, dmg, blocked, headTotal) {
    const r = this.rand, [sk, [u, v]] = this.locate(part, lp[0], lp[1], lp[2]);
    if (blocked || sk.kind === 'glove') { if (dmg > 0.6 && sk.kind !== 'glove') sk.redness(u, v, 0.03, 0.25); return; }
    if (dmg < 2) { sk.redness(u, v, 0.028, 0.22); return; }
    sk.redness(u, v, 0.035 + dmg * 0.002, 0.3);
    if (part === P.HEAD) {
      this.headDmg = headTotal;
      // keep marks on the face rather than under the hair
      const fu = 0.5 + Math.max(-0.2, Math.min(0.2, u - 0.5)), fv = Math.max(0.12, Math.min(0.66, v));
      sk.bruise(fu, fv, 0.014 + dmg * 0.0014, 0.25 + dmg * 0.035, r);
      if (headTotal > 14 && dmg > 3.5 && r() < 0.75) {
        sk.cut(fu + (r() - 0.5) * 0.04, fv + (r() - 0.5) * 0.06, 0.012 + r() * 0.014, r() * 3);
        sk.blood(fu, fv, 0.006 + Math.min(0.012, headTotal * 0.00012), r);
      }
      this.faceStages(headTotal, u < 0.5 ? 0 : 1);
    } else {
      sk.bruise(u, v, 0.022 + dmg * 0.003, 0.2 + dmg * 0.04, r);
      if (dmg > 7 && r() < 0.4) sk.blood(u, v, 0.008, r, false);
    }
  }
  faceStages(total, sideIdx) {
    const head = this.skins[P.HEAD], r = this.rand;
    const U = (x) => 0.5 + x / 0.62, V = (y) => 0.513 - y / 0.264; // face metres -> uv
    const stage = Math.floor(total / 11);
    while (this.faceStage < stage && this.faceStage < 12) {
      const s = ++this.faceStage;
      if (s === 1) head.redness(U(0), V(0.02), 0.03, 0.35);
      else if (s === 2) { head.blood(U(-0.008 + r() * 0.016), V(0.044), 0.0045, r); }                        // nose starts to bleed
      else if (s === 3) this.blackEye(sideIdx, 0.55);
      else if (s === 4) { head.cut(U((r() < 0.5 ? -1 : 1) * 0.035), V(-0.042), 0.02, 0.3); head.blood(U(0.03 * (r() < 0.5 ? -1 : 1)), V(-0.04), 0.006, r); }
      else if (s === 5) { head.blood(U(0.008), V(0.045), 0.006, r); head.blood(U(0), V(0.07), 0.007, r); }   // nose + split lip
      else if (s === 6) this.blackEye(1 - sideIdx, 0.6);
      else if (s === 7) { this.blackEye(sideIdx, 0.9); head.blood(U(0.06 * (r() < 0.5 ? -1 : 1)), V(0.02), 0.009, r); }
      else if (s === 8) { head.blood(U(0), V(0.05), 0.012, r); head.bruise(U(0.07), V(0.03), 0.03, 0.6, r); head.bruise(U(-0.07), V(0.03), 0.03, 0.6, r); }
      else { head.blood(U((r() - 0.5) * 0.12), V(-0.03 + r() * 0.1), 0.01, r); this.blackEye(r() < 0.5 ? 0 : 1, 1); }
      // blood from the face ends up on the chest
      if (s >= 5) { const t = this.skins[P.TORSO]; t.blood(0.5 + (r() - 0.5) * 0.12, 0.78 + r() * 0.1, 0.008 + r() * 0.008, r); }
    }
  }
  blackEye(sideIdx, amount) {
    const head = this.skins[P.HEAD], s = sideIdx === 0 ? -1 : 1, r = this.rand;
    const u = 0.5 + s * 0.033 / 0.62, v = 0.513 + 0.016 / 0.264;
    head.bruise(u, v, 0.022, 0.5 + amount * 0.4, r);
    this.eyes[sideIdx] = Math.max(this.eyes[sideIdx], amount);
    if (amount >= 0.85) { // swollen shut
      head.at(u, v, (ctx) => {
        ctx.fillStyle = 'rgba(88,40,66,0.95)'; ctx.beginPath(); ctx.ellipse(0, 0.001, 0.0165, 0.0105, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(30,10,20,0.9)'; ctx.lineWidth = 0.0028; ctx.beginPath(); ctx.moveTo(-0.012, 0.003); ctx.quadraticCurveTo(0, 0.006, 0.012, 0.003); ctx.stroke();
      });
    }
  }
  // a flying drop landed on this body
  stain(part, x, y, z, size) {
    const [sk, [u, v]] = this.locate(part, x, y, z);
    sk.blood(u, v, size, this.rand, Math.random() < 0.3);
  }
}
FighterView.blobs = false;

// ---- arena ------------------------------------------------------------------------------------
function matTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 1024;
  const x = c.getContext('2d');
  x.fillStyle = '#d8d2c2'; x.fillRect(0, 0, 1024, 1024);
  // canvas weave + scuffs
  for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '70,60,45'},${0.03 + Math.random() * 0.05})`; x.fillRect(Math.random() * 1024, Math.random() * 1024, 1 + Math.random() * 26, 1 + Math.random() * 2); }
  for (let i = 0; i < 40; i++) { const g = x.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, 'rgba(90,80,62,0.10)'); g.addColorStop(1, 'rgba(90,80,62,0)'); x.save(); x.translate(Math.random() * 1024, Math.random() * 1024); x.scale(40 + Math.random() * 90, 30 + Math.random() * 60); x.fillStyle = g; x.beginPath(); x.arc(0, 0, 1, 0, TAU); x.fill(); x.restore(); }
  x.strokeStyle = '#b3241f'; x.lineWidth = 10; x.strokeRect(40, 40, 944, 944);
  // centre badge
  x.save(); x.translate(512, 512);
  x.strokeStyle = 'rgba(30,34,48,0.8)'; x.lineWidth = 9; x.beginPath(); x.arc(0, 0, 200, 0, TAU); x.stroke();
  x.lineWidth = 3; x.beginPath(); x.arc(0, 0, 182, 0, TAU); x.stroke();
  x.fillStyle = 'rgba(30,34,48,0.86)'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '900 86px "Alfa Slab One", Georgia, serif'; x.fillText('GLASS', 0, -42); x.fillText('JAW', 0, 46);
  x.font = '700 22px "Barlow Condensed", sans-serif'; x.fillText('★  THREE ROUNDS  ·  NO MERCY  ★', 0, 122);
  x.restore();
  // corner blocks
  x.fillStyle = 'rgba(196,18,43,0.85)'; x.fillRect(40, 824, 160, 160);
  x.fillStyle = 'rgba(28,88,196,0.85)'; x.fillRect(824, 40, 160, 160);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function crowdTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#020204'); g.addColorStop(0.55, '#0a0b12'); g.addColorStop(1, '#14121a');
  x.fillStyle = g; x.fillRect(0, 0, 1024, 256);
  for (let row = 0; row < 9; row++) {
    const y = 120 + row * 15, s = 5 + row * 0.9;
    for (let i = 0; i < 150; i++) {
      const px = Math.random() * 1024, l = 10 + Math.random() * 22 + row * 2;
      x.fillStyle = `hsl(${20 + Math.random() * 30},${10 + Math.random() * 25}%,${l}%)`;
      x.beginPath(); x.arc(px, y + Math.random() * 6, s * (0.8 + Math.random() * 0.4), 0, TAU); x.fill();
      x.fillStyle = `hsl(${Math.random() * 360},${20 + Math.random() * 30}%,${6 + Math.random() * 12 + row}%)`;
      x.fillRect(px - s * 1.2, y + s * 0.9, s * 2.4, s * 1.6);
    }
  }
  for (let i = 0; i < 26; i++) { // camera flashes and phone lights
    const px = Math.random() * 1024, py = 110 + Math.random() * 130, r = 2 + Math.random() * 5;
    const gg = x.createRadialGradient(px, py, 0, px, py, r * 3); gg.addColorStop(0, 'rgba(255,250,235,0.95)'); gg.addColorStop(1, 'rgba(255,250,235,0)');
    x.fillStyle = gg; x.beginPath(); x.arc(px, py, r * 3, 0, TAU); x.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.x = 3;
  return t;
}

// [sharpness cap (device pixels per CSS pixel), shadows: 0 blob, 1 hard, 2 soft]
const LEVELS = [[0.75, 0], [1, 0], [1.2, 1], [1.5, 1], [1.5, 2], [2, 2]];
export class Stage {
  constructor(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const phone = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    // dense phone screens hide jagged edges on their own; smoothing them again costs frames
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !(phone && dpr >= 2), powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.dpr = dpr; this.level = -1; this.shadowMode = 2; this.pr = Math.min(dpr, 2);
    this.startLevel = phone ? 3 : 5;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x040508);
    this.scene.fog = new THREE.Fog(0x040508, 14, 34);
    this.camera = new THREE.PerspectiveCamera(52, 16 / 9, 0.08, 60);
    this.camera.position.set(4.5, 2.4, -5.5); this.camera.lookAt(0, 1.1, 0);
    this.build();
    this.setLevel(this.startLevel);
  }
  build() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xc9d6ff, 0x3a2a20, 0.95));
    const key = this.key = new THREE.DirectionalLight(0xfff0dc, 2.6);
    key.position.set(2.5, 9, 3.5); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const sc = key.shadow.camera; sc.left = -4.6; sc.right = 4.6; sc.top = 4.6; sc.bottom = -4.6; sc.near = 2; sc.far = 16;
    key.shadow.bias = -0.0006; key.shadow.normalBias = 0.02; key.shadow.radius = 3;
    s.add(key);
    const rim = new THREE.DirectionalLight(0x7fa6ff, 0.9); rim.position.set(-5, 4, -6); s.add(rim);

    const SZ = RING + 0.3;
    const mat = new THREE.Mesh(new THREE.PlaneGeometry(SZ * 2, SZ * 2), new THREE.MeshLambertMaterial({ map: matTexture() }));
    mat.rotation.x = -Math.PI / 2; mat.receiveShadow = true; s.add(mat);
    const apron = new THREE.Mesh(new THREE.BoxGeometry(SZ * 2 + 0.7, 1.0, SZ * 2 + 0.7), new THREE.MeshLambertMaterial({ color: 0x11141d }));
    apron.position.y = -0.503; s.add(apron);
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(SZ * 2 + 0.72, 0.16, SZ * 2 + 0.72), new THREE.MeshLambertMaterial({ color: 0xb3241f }));
    skirt.position.y = -0.09; s.add(skirt);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 40), new THREE.MeshLambertMaterial({ color: 0x0b0c11 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -1.0; s.add(floor);

    // posts, pads and ropes
    const PX = RING + 0.22, postGeo = new THREE.CylinderGeometry(0.06, 0.07, 1.62, 10);
    const padGeo = new THREE.BoxGeometry(0.2, 1.05, 0.2);
    const corners = [[-1, -1, 0xc4122b], [1, 1, 0x1c58c4], [1, -1, 0xe9e4d6], [-1, 1, 0xe9e4d6]];
    const d = new THREE.Object3D();
    const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshPhongMaterial({ color: 0x8d9198, shininess: 80 }), 4);
    const pads = new THREE.InstancedMesh(padGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), 4);
    corners.forEach(([cx, cz, col], i) => {
      d.rotation.set(0, 0, 0); d.position.set(cx * PX, 0.81, cz * PX); d.updateMatrix(); posts.setMatrixAt(i, d.matrix);
      d.position.set(cx * (PX - 0.12), 0.92, cz * (PX - 0.12)); d.rotation.y = Math.PI / 4; d.updateMatrix(); pads.setMatrixAt(i, d.matrix);
      pads.setColorAt(i, new THREE.Color(col));
    });
    posts.castShadow = true; pads.castShadow = true; s.add(posts); s.add(pads);
    // ropes: one mesh per side so the side nearest the camera can fade out of the way
    const ropeGeo = new THREE.CylinderGeometry(0.021, 0.021, PX * 2, 6);
    const cols = [0xc4122b, 0xf2efe6, 0x1c58c4, 0xf2efe6];
    this.ropes = [];
    for (let side = 0; side < 4; side++) {
      const m = new THREE.InstancedMesh(ropeGeo, new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true }), 4);
      for (let k = 0; k < 4; k++) {
        d.rotation.set(0, 0, 0);
        const y = 0.44 + k * 0.31;
        if (side < 2) { d.position.set(0, y, (side === 0 ? -1 : 1) * (RING + 0.1)); d.rotation.z = Math.PI / 2; }
        else { d.position.set((side === 2 ? -1 : 1) * (RING + 0.1), y, 0); d.rotation.x = Math.PI / 2; }
        d.updateMatrix(); m.setMatrixAt(k, d.matrix); m.setColorAt(k, new THREE.Color(cols[k]));
      }
      m.castShadow = true; s.add(m); this.ropes.push(m);
    }

    // crowd + lighting rig
    const crowd = new THREE.Mesh(new THREE.CylinderGeometry(17, 17, 11, 40, 1, true), new THREE.MeshBasicMaterial({ map: crowdTexture(), side: THREE.BackSide, fog: false }));
    crowd.position.y = 3.2; s.add(crowd);
    const rig = new THREE.Group(); rig.position.y = 6.2; s.add(rig);
    const truss = new THREE.InstancedMesh(new THREE.BoxGeometry(6.4, 0.14, 0.14), new THREE.MeshLambertMaterial({ color: 0x1a1c22 }), 4);
    const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.06, 0.3), new THREE.MeshBasicMaterial({ color: 0xfff4dc, fog: false }), 20);
    for (let i = 0; i < 4; i++) {
      const tx = i < 2 ? 0 : (i === 2 ? -3.2 : 3.2), tz = i < 2 ? (i === 0 ? -3.2 : 3.2) : 0;
      d.position.set(tx, 0, tz); d.rotation.set(0, i >= 2 ? Math.PI / 2 : 0, 0); d.updateMatrix(); truss.setMatrixAt(i, d.matrix);
      d.rotation.set(0, 0, 0);
      for (let k = -2; k <= 2; k++) {
        d.position.set(i < 2 ? k * 1.25 : tx, -0.11, i < 2 ? tz : k * 1.25); d.updateMatrix(); lamps.setMatrixAt(i * 5 + (k + 2), d.matrix);
      }
    }
    truss.frustumCulled = false; lamps.frustumCulled = false; rig.add(truss); rig.add(lamps);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 5.2, 7.2, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfff0d0, transparent: true, opacity: 0.035, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    cone.position.y = 2.6; s.add(cone);
  }
  resize(w, h) {
    this.renderer.setPixelRatio(this.pr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // keep the horizontal view generous on narrow screens
    this.camera.fov = w / h < 1.5 ? 62 : 52;
    this.camera.updateProjectionMatrix();
  }
  // Picture quality, 5 (best) to 0. The page starts phones at 3 and steps down while frames come slowly.
  // Call resize() afterwards so the new sharpness takes effect.
  setLevel(level) {
    level = Math.max(0, Math.min(LEVELS.length - 1, level | 0));
    const [cap, sh] = LEVELS[level];
    this.level = level;
    this.pr = cap < 1 ? cap * Math.min(this.dpr, 1) : Math.min(this.dpr, cap);
    if (sh !== this.shadowMode) {
      this.shadowMode = sh;
      const sm = this.renderer.shadowMap;
      sm.enabled = sh > 0; sm.type = sh === 2 ? THREE.PCFSoftShadowMap : THREE.BasicShadowMap; sm.needsUpdate = true;
      this.key.castShadow = sh > 0;
      if (this.key.shadow.map) { this.key.shadow.map.dispose(); this.key.shadow.map = null; }
      FighterView.blobs = sh === 0;
      this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    }
  }
  render() {
    // ropes between the camera and the ring go see-through
    const c = this.camera.position, lim = RING - 0.25;
    const near = [c.z < -lim, c.z > lim, c.x < -lim, c.x > lim];
    for (let i = 0; i < 4; i++) {
      const m = this.ropes[i].material, t = near[i] ? 0.13 : 1;
      if (Math.abs(m.opacity - t) > 0.01) { m.opacity += (t - m.opacity) * 0.2; m.depthWrite = m.opacity > 0.9; this.ropes[i].castShadow = m.opacity > 0.5; }
    }
    this.renderer.render(this.scene, this.camera);
  }
}
