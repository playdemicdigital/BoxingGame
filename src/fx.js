// Blood: flying drops that stick to whatever they land on (canvas floor or a fighter's body).
import * as THREE from 'three';
import { DEFS, NP } from './fighter.js';
import { RING } from './phys.js';

const TAU = Math.PI * 2;
const N_DROPS = 220, N_SPLAT = 240, SPLAT_KINDS = 3;

function splatTexture(seed) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  let s = seed; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  x.fillStyle = '#fff';
  const blob = (cx, cy, rad) => {
    x.beginPath();
    const n = 14, k = [];
    for (let i = 0; i < n; i++) k.push(0.7 + r() * 0.6);
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU, rr = rad * k[i % n];
      const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr;
      if (i === 0) x.moveTo(px, py); else {
        const am = ((i - 0.5) / n) * TAU, rm = rad * (k[i % n] + k[(i - 1) % n]) * 0.56;
        x.quadraticCurveTo(cx + Math.cos(am) * rm, cy + Math.sin(am) * rm, px, py);
      }
    }
    x.fill();
  };
  blob(64, 64, 22 + r() * 8);
  for (let i = 0; i < 9; i++) { const a = r() * TAU, d = 24 + r() * 30; blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 2 + r() * 6); }
  for (let i = 0; i < 4; i++) { // spikes
    const a = r() * TAU; x.save(); x.translate(64, 64); x.rotate(a);
    x.beginPath(); x.moveTo(14, -4); x.lineTo(40 + r() * 18, 0); x.lineTo(14, 4); x.fill(); x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  return t;
}

const tmp = new THREE.Object3D(), col = new THREE.Color();
const v1 = { x: 0, y: 0, z: 0 };
function rotInv(q, x, y, z, o) {
  const qx = -q.x, qy = -q.y, qz = -q.z, qw = q.w;
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o.x = x + qw * tx + (qy * tz - qz * ty); o.y = y + qw * ty + (qz * tx - qx * tz); o.z = z + qw * tz + (qx * ty - qy * tx);
  return o;
}
function rot(q, x, y, z, o) {
  const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o.x = x + qw * tx + (qy * tz - qz * ty); o.y = y + qw * ty + (qz * tx - qx * tz); o.z = z + qw * tz + (qx * ty - qy * tx);
  return o;
}

export class Blood {
  constructor(scene) {
    // --- flying drops ---
    this.p = new Float32Array(N_DROPS * 3); this.v = new Float32Array(N_DROPS * 3);
    this.life = new Float32Array(N_DROPS); this.age = new Float32Array(N_DROPS); this.size = new Float32Array(N_DROPS);
    this.kind = new Uint8Array(N_DROPS); this.next = 0;
    this.drops = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0xffffff }), N_DROPS);
    this.drops.frustumCulled = false; this.drops.castShadow = false;
    for (let i = 0; i < N_DROPS; i++) { tmp.position.set(0, -50, 0); tmp.scale.setScalar(0.001); tmp.updateMatrix(); this.drops.setMatrixAt(i, tmp.matrix); this.drops.setColorAt(i, col.set(0x8a0c0c)); }
    scene.add(this.drops);
    // --- stains on the canvas ---
    this.splats = []; this.splatN = 0;
    const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2);
    for (let k = 0; k < SPLAT_KINDS; k++) {
      const m = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ map: splatTexture(977 + k * 131), transparent: true, alphaTest: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), N_SPLAT);
      m.frustumCulled = false; m.receiveShadow = true; m.count = 0; m.renderOrder = 2;
      m.userData.n = 0; scene.add(m); this.splats.push(m);
    }
    // sphere centres of both fighters, refreshed every frame for drop collisions
    this.sph = []; // {f, part, x,y,z,r}
    this.stainBudget = 0;
  }
  reset() {
    for (const m of this.splats) { m.count = 0; m.userData.n = 0; }
    this.life.fill(0);
    for (let i = 0; i < N_DROPS; i++) { tmp.position.set(0, -50, 0); tmp.scale.setScalar(0.001); tmp.updateMatrix(); this.drops.setMatrixAt(i, tmp.matrix); }
    this.drops.instanceMatrix.needsUpdate = true;
  }
  // kind 0 = blood, 1 = sweat / spit
  spray(x, y, z, dx, dy, dz, count, speed, spread, kind) {
    for (let k = 0; k < count; k++) {
      const i = this.next; this.next = (this.next + 1) % N_DROPS;
      const sp = speed * (0.35 + Math.random() * 0.9);
      let vx = dx + (Math.random() - 0.5) * 2 * spread, vy = dy + (Math.random() - 0.3) * 2 * spread, vz = dz + (Math.random() - 0.5) * 2 * spread;
      const l = Math.hypot(vx, vy, vz) || 1;
      this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
      this.v[i * 3] = vx / l * sp; this.v[i * 3 + 1] = vy / l * sp + 0.6; this.v[i * 3 + 2] = vz / l * sp;
      this.life[i] = kind ? 0.35 + Math.random() * 0.25 : 2.5; this.age[i] = 0; this.kind[i] = kind;
      this.size[i] = kind ? 0.006 + Math.random() * 0.006 : 0.008 + Math.random() * 0.013;
      this.drops.setColorAt(i, kind ? col.setRGB(0.85, 0.88, 0.9) : col.setRGB(0.42 + Math.random() * 0.2, 0.02, 0.03));
    }
    this.drops.instanceColor.needsUpdate = true;
  }
  floorSplat(x, z, size, ang, stretch) {
    const m = this.splats[(Math.random() * SPLAT_KINDS) | 0];
    const i = m.userData.n % N_SPLAT; m.userData.n++;
    m.count = Math.min(N_SPLAT, m.userData.n);
    this.splatN++;
    tmp.position.set(x, 0.004 + (this.splatN % 400) * 0.00002, z);
    tmp.rotation.set(0, ang, 0); tmp.scale.set(size, 1, size * stretch); tmp.updateMatrix();
    m.setMatrixAt(i, tmp.matrix);
    m.setColorAt(i, col.setRGB(0.36 + Math.random() * 0.16, 0.015, 0.02));
    m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true;
  }
  update(dt, fighters, views) {
    // refresh collision spheres
    let n = 0;
    for (let f = 0; f < fighters.length; f++) {
      const F = fighters[f];
      for (let p = 0; p < NP; p++) {
        const b = F.bodies[p], sp = DEFS[p].s;
        for (let k = 0; k < sp.length; k++) {
          rot(b.quaternion, sp[k][0], sp[k][1], sp[k][2], v1);
          let o = this.sph[n]; if (!o) o = this.sph[n] = { f: 0, part: 0, x: 0, y: 0, z: 0, r: 0 };
          o.f = f; o.part = p; o.x = v1.x + b.position.x; o.y = v1.y + b.position.y; o.z = v1.z + b.position.z; o.r = sp[k][3]; n++;
        }
      }
    }
    this.stainBudget = Math.min(4, this.stainBudget + dt * 30);
    const lim = RING + 0.3;
    let any = false;
    for (let i = 0; i < N_DROPS; i++) {
      if (this.life[i] <= 0) continue;
      any = true;
      const o = i * 3;
      this.age[i] += dt; this.life[i] -= dt;
      this.v[o + 1] -= 9.8 * dt;
      const drag = this.kind[i] ? 3.5 : 0.6;
      this.v[o] -= this.v[o] * drag * dt; this.v[o + 2] -= this.v[o + 2] * drag * dt;
      const x = this.p[o] += this.v[o] * dt, y = this.p[o + 1] += this.v[o + 1] * dt, z = this.p[o + 2] += this.v[o + 2] * dt;
      let dead = this.life[i] <= 0;
      if (!dead && this.kind[i] === 0) {
        if (y <= 0.012 && Math.abs(x) < lim && Math.abs(z) < lim) {
          const hs = Math.hypot(this.v[o], this.v[o + 2]);
          this.floorSplat(x, z, this.size[i] * (5 + Math.random() * 5), Math.atan2(this.v[o], this.v[o + 2]), 1 + Math.min(2.2, hs * 0.45));
          dead = true;
        } else if (y < -1) dead = true;
        else if (this.age[i] > 0.07) {
          for (let k = 0; k < n; k++) {
            const s = this.sph[k], ddx = x - s.x, ddy = y - s.y, ddz = z - s.z;
            if (ddx * ddx + ddy * ddy + ddz * ddz < s.r * s.r) {
              if (this.stainBudget >= 1) {
                this.stainBudget -= 1;
                const b = fighters[s.f].bodies[s.part];
                rotInv(b.quaternion, x - b.position.x, y - b.position.y, z - b.position.z, v1);
                views[s.f].stain(s.part, v1.x, v1.y, v1.z, this.size[i] * 0.9);
              }
              dead = true; break;
            }
          }
        }
      }
      if (dead) { this.life[i] = 0; tmp.position.set(0, -50, 0); tmp.scale.setScalar(0.001); }
      else {
        tmp.position.set(x, y, z);
        const sp = Math.hypot(this.v[o], this.v[o + 1], this.v[o + 2]);
        tmp.lookAt(x + this.v[o], y + this.v[o + 1], z + this.v[o + 2]);
        const s = this.size[i];
        tmp.scale.set(s, s, s * (1 + Math.min(3, sp * 0.35)));
      }
      tmp.updateMatrix(); this.drops.setMatrixAt(i, tmp.matrix);
    }
    if (any) this.drops.instanceMatrix.needsUpdate = true;
  }
}
