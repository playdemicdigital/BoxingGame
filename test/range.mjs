import { makeWorld, H } from '../src/phys.js';
import { Fighter, JAB, HOOK } from '../src/fighter.js';
for (const sep of [0.5, 0.7, 0.8, 0.9, 1.0]) {
  const { world, mats } = makeWorld();
  const A = new Fighter(world, mats, 0), B = new Fighter(world, mats, 1);
  A.fresh(0, -sep / 2, 0); B.fresh(0, sep / 2, Math.PI);
  const hits = []; const res = { jab: [], hook: [] }; let d = 0;
  const step = (n) => { for (let i = 0; i < n; i++) { for (const [f, o] of [[A, B], [B, A]]) { f.aimYaw = Math.atan2(o.pos.x - f.pos.x, o.pos.z - f.pos.z); f.tgtHead = o.headPos; f.oppPos = o.pos; } A.update(H); B.update(H); hits.length = 0; A.checkHits(B, hits); for (const h of hits) { const r = B.receiveHit(h, 0.6); res[h.type === JAB ? 'jab' : 'hook'].push(`p${h.part}:${r.dmg}`); } world.step(H); A.ev.length = 0; B.ev.length = 0; } };
  step(180); d = Math.hypot(A.pos.x - B.pos.x, A.pos.z - B.pos.z);
  for (let k = 0; k < 4; k++) { B.hp = 100; A.st = 100; A.punch(k % 2, JAB); step(80); }
  for (let k = 0; k < 4; k++) { B.hp = 100; A.st = 100; A.punch(k % 2, HOOK); step(110); }
  console.log(`start sep ${sep} -> settled ${d.toFixed(2)} | jabs ${res.jab.join(' ')} | hooks ${res.hook.join(' ')}`);
}
