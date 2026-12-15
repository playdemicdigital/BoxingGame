// A simple sparring partner. Drives a Fighter through the same commands a player uses.
import { JAB, HOOK, STAND, DOWN } from './fighter.js';
import { RING } from './phys.js';

const rnd = (a, b) => a + Math.random() * (b - a);

export class Bot {
  constructor(skill = 0.5) {
    this.skill = skill; this.next = rnd(0.6, 1.2); this.strafe = 1; this.strafeT = 0; this.combo = 0;
    this.blockT = 0; this.rest = 0; this.mashT = 0; this.react = 0;
  }
  update(dt, f, opp) {
    const inp = f.inp;
    if (f.state === DOWN) {
      inp.mx = 0; inp.mz = 0; inp.block = false;
      if (f.d.counted) { this.mashT -= dt; if (this.mashT <= 0) { f.mash(); this.mashT = rnd(0.16, 0.34) * (1 + (f.kdTotal - 1) * 0.55) / (0.7 + this.skill * 0.6); } }
      return;
    }
    let dx = opp.pos.x - f.pos.x, dz = opp.pos.z - f.pos.z;
    const dist = Math.hypot(dx, dz) || 1; dx /= dist; dz /= dist;
    if (opp.isDown) { // back off to a neutral spot while the other fighter is down
      const back = dist < 1.6 ? -0.7 : 0; inp.mx = dx * back; inp.mz = dz * back; inp.block = false; return;
    }
    // tired: step out and breathe
    if (f.st < 18 && this.rest <= 0) this.rest = rnd(1.0, 1.8);
    if (f.exh) this.rest = Math.max(this.rest, 0.4); // gassed: stay out of range until the legs come back
    this.rest -= dt;
    const want = this.rest > 0 ? 1.45 : 0.78;
    const fwd = Math.max(-1, Math.min(1, (dist - want) * 3));
    this.strafeT -= dt;
    if (this.strafeT <= 0) { this.strafe = Math.random() < 0.25 ? 0 : Math.random() < 0.5 ? -1 : 1; this.strafeT = rnd(0.7, 2.4); }
    let mx = dx * fwd - dz * this.strafe * 0.5, mz = dz * fwd + dx * this.strafe * 0.5;
    // drift away from the ropes
    const edge = RING - 0.9;
    if (Math.abs(f.pos.x) > edge) mx -= Math.sign(f.pos.x) * 0.6;
    if (Math.abs(f.pos.z) > edge) mz -= Math.sign(f.pos.z) * 0.6;
    const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
    inp.mx = mx; inp.mz = mz;
    // read incoming punches
    this.blockT -= dt;
    if (opp.punching && dist < 1.15 && this.blockT <= -0.25) {
      this.react += dt;
      if (this.react > 0.06 && f.st > 22 && Math.random() < (0.25 + this.skill * 0.5)) { this.blockT = rnd(0.3, 0.5); }
      else if (this.react > 0.06) this.blockT = -0.05; // decided not to block this one
    } else if (!opp.punching) this.react = 0;
    inp.block = this.blockT > 0;
    // throw hands
    this.next -= dt;
    if (dist < 0.98 && this.next <= 0 && f.state === STAND && !f.blk.on && f.canAct && !f.exh) {
      // do not punch the tank empty: only jabs when low, nothing that would gas the fighter
      const type = f.st > 30 && Math.random() < 0.32 ? HOOK : JAB, arm = Math.random() < 0.5 ? 0 : 1;
      if (f.st < 9) { this.next = 0.4; return; }
      if (f.canPunch(type) && f.punch(arm, type)) {
        if (this.combo > 0) this.combo--; else if (Math.random() < 0.45 + this.skill * 0.3) this.combo = 1 + ((Math.random() * 2) | 0);
        this.next = this.combo > 0 ? rnd(0.2, 0.34) : rnd(0.55, 1.5) / (0.6 + this.skill);
      } else this.next = 0.25;
    }
  }
}
