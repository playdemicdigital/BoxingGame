import { makeWorld, H } from '../src/phys.js';
import { Fighter, P, rot } from '../src/fighter.js';
const sep = parseFloat(process.argv[2] || '3');
const { world, mats } = makeWorld();
const A = new Fighter(world, mats, 0), B = new Fighter(world, mats, 1);
A.fresh(0, -sep / 2, 0); B.fresh(0, sep / 2, Math.PI);
function step(n) { for (let i = 0; i < n; i++) { for (const [f, o] of [[A, B], [B, A]]) { f.aimYaw = Math.atan2(o.pos.x - f.pos.x, o.pos.z - f.pos.z); f.tgtHead = o.headPos; f.oppPos = o.pos; } A.update(H); B.update(H); world.step(H); A.ev.length = 0; B.ev.length = 0; } }
const o = { x: 0, y: 0, z: 0 };
const rep = (f) => {
  const b = f.bodies, pz = b[0].position.z;
  const fmt = (i) => `(${b[i].position.x.toFixed(2)},${b[i].position.y.toFixed(2)},${(b[i].position.z - pz).toFixed(2)})`;
  const up = (i) => { rot(b[i].quaternion, 0, 1, 0, o); return `up(${o.x.toFixed(2)},${o.y.toFixed(2)},${o.z.toFixed(2)})`; };
  const glove = (i) => { rot(b[i].quaternion, 0, -0.185, 0, o); return `(${(b[i].position.x + o.x).toFixed(2)},${(b[i].position.y + o.y).toFixed(2)},${(b[i].position.z + o.z - pz).toFixed(2)})`; };
  const foot = (i) => { rot(b[i].quaternion, 0, -0.215, 0, o); return `(${(b[i].position.x + o.x).toFixed(2)},${(b[i].position.y + o.y).toFixed(2)},${(b[i].position.z + o.z - pz).toFixed(2)})`; };
  console.log(`F${f.idx} pelvis z=${pz.toFixed(2)} y=${b[0].position.y.toFixed(2)} ${up(0)} | torso ${fmt(1)} ${up(1)} | head ${fmt(2)} ${up(2)}`);
  console.log(`   gloveL ${glove(P.LFA)} gloveR ${glove(P.RFA)} | ankleL ${foot(P.LSH)} ankleR ${foot(P.RSH)} | feet tgt L(${f.feet[0].cur.x.toFixed(2)},${(f.feet[0].cur.z - pz).toFixed(2)}) R(${f.feet[1].cur.x.toFixed(2)},${(f.feet[1].cur.z - pz).toFixed(2)})`);
};
step(240); rep(A); rep(B);
