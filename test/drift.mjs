import { makeWorld, H } from '../src/phys.js';
import { Fighter, P } from '../src/fighter.js';
const { world, mats } = makeWorld();
const A = new Fighter(world, mats, 0), B = new Fighter(world, mats, 1);
const chk = process.argv[2] === 'hits';
A.fresh(0, -0.6, 0); B.fresh(0, 0.6, Math.PI);
const hits = [];
for (let k = 0; k < 12; k++) {
  for (let i = 0; i < 20; i++) {
    for (const [f, o] of [[A, B], [B, A]]) { f.aimYaw = Math.atan2(o.pos.x - f.pos.x, o.pos.z - f.pos.z); f.tgtHead = o.headPos; f.oppPos = o.pos; }
    A.update(H); B.update(H);
    if (chk) { hits.length = 0; A.checkHits(B, hits); if (hits.length) console.log('hit', JSON.stringify(hits[0])); hits.length = 0; B.checkHits(A, hits); }
    world.step(H); A.ev.length = 0; B.ev.length = 0;
  }
  const b = A.bodies;
  console.log(`z=${b[0].position.z.toFixed(3)} vz=${b[0].velocity.z.toFixed(3)} tz=${b[1].position.z.toFixed(3)} yaw=${A.yaw.toFixed(3)} feet L(${A.feet[0].cur.z.toFixed(2)},step=${A.feet[0].step}) R(${A.feet[1].cur.z.toFixed(2)},${A.feet[1].step})`);
}
