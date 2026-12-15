// Headless physics sanity test: stand, walk, punch, get knocked down, get up.
import { makeWorld, H } from '../src/phys.js';
import { Fighter, P, JAB, HOOK, STAND, DOWN } from '../src/fighter.js';

const { world, mats } = makeWorld();
const A = new Fighter(world, mats, 0), B = new Fighter(world, mats, 1);
A.fresh(0, -0.55, 0); B.fresh(0, 0.55, Math.PI);

let t = 0;
const hits = [];
function step(n, fn) {
  for (let i = 0; i < n; i++) {
    for (const [f, o] of [[A, B], [B, A]]) {
      f.aimYaw = Math.atan2(o.pos.x - f.pos.x, o.pos.z - f.pos.z);
      f.tgtHead = o.headPos; f.oppPos = o.pos;
    }
    if (fn) fn(i);
    A.update(H); B.update(H);
    hits.length = 0;
    A.checkHits(B, hits);
    for (const h of hits) { const r = B.receiveHit(h, 0.6); console.log(`  t=${t.toFixed(2)} HIT A->B part=${h.part} pow=${h.pow.toFixed(1)} dmg=${r.dmg} blk=${r.blk} hpB=${B.hp.toFixed(0)}`); }
    hits.length = 0;
    B.checkHits(A, hits);
    for (const h of hits) { const r = A.receiveHit(h, 0.6); console.log(`  t=${t.toFixed(2)} HIT B->A part=${h.part} pow=${h.pow.toFixed(1)} dmg=${r.dmg} blk=${r.blk} hpA=${A.hp.toFixed(0)}`); }
    world.step(H); t += H;
    for (const f of [A, B]) { for (const e of f.ev) if (e.t !== 'step') console.log(`  t=${t.toFixed(2)} ev F${f.idx}`, JSON.stringify(e)); f.ev.length = 0; }
  }
}
const info = (f) => {
  const q = f.bodies[1].quaternion, up = 1 - 2 * (q.x * q.x + q.z * q.z);
  const g = f.bodies[P.LFA], ft = f.bodies[P.LSH];
  return `F${f.idx} pel=(${f.pos.x.toFixed(2)},${f.pos.y.toFixed(2)},${f.pos.z.toFixed(2)}) up=${up.toFixed(2)} head.y=${f.headPos.y.toFixed(2)} lfa=(${g.position.x.toFixed(2)},${g.position.y.toFixed(2)},${g.position.z.toFixed(2)}) lsh.y=${ft.position.y.toFixed(2)} st=${f.state} hp=${f.hp.toFixed(0)} sta=${f.st.toFixed(0)}`;
};

console.log('--- settle 1s'); step(120); console.log(info(A)); console.log(info(B));
let nan = false; for (const f of [A, B]) for (const b of f.bodies) if (!isFinite(b.position.x + b.position.y + b.position.z)) nan = true;
console.log('NaN?', nan);

console.log('--- walk A forward 0.5s then back');
B.fresh(0, 2.0, Math.PI);
step(90, () => { A.inp.mz = 1; }); console.log(info(A));
step(60, () => { A.inp.mz = 0; }); console.log(info(A));
step(90, () => { A.inp.mx = 1; A.inp.mz = 0; }); A.inp.mx = 0; console.log(info(A));

console.log('--- jab speed (no opponent near)');
A.fresh(0, -1.5, 0); B.fresh(0, 1.5, Math.PI); step(60);
A.punch(0, JAB); let vmax = 0, zmax = -9;
step(50, () => { const g = A.bodies[P.LFA]; vmax = Math.max(vmax, g.velocity.length()); zmax = Math.max(zmax, g.position.z - A.pos.z); });
console.log('jab peak glove speed', vmax.toFixed(1), 'reach z', zmax.toFixed(2)); console.log(info(A));
A.punch(1, HOOK); vmax = 0;
step(80, () => { const g = A.bodies[P.RFA]; vmax = Math.max(vmax, g.velocity.length()); });
console.log('hook peak glove speed', vmax.toFixed(1)); console.log(info(A));

console.log('--- exchange at range');
A.fresh(0, -0.42, 0); B.fresh(0, 0.42, Math.PI); step(60);
console.log(info(A)); console.log(info(B));
for (let k = 0; k < 6; k++) { A.punch(k % 2, JAB); step(60); }
console.log(info(B));
for (let k = 0; k < 4; k++) { A.punch(k % 2, HOOK); step(90); }
console.log(info(B));
console.log('--- B blocks');
for (let k = 0; k < 3; k++) { B.inp.block = true; step(10); A.punch(k % 2, JAB); step(40); B.inp.block = false; step(60); }
console.log(info(B));
console.log('--- pound until knockdown');
let guard = 0;
while (B.state === STAND && guard++ < 60) { A.st = 100; A.punch(guard % 2, guard % 3 ? JAB : HOOK); step(70); }
console.log(info(B));
step(240); console.log('after 2s down:', info(B));
for (let k = 0; k < 30; k++) { B.mash(); step(6); }
step(240); console.log('after getup:', info(B));
nan = false; for (const f of [A, B]) for (const b of f.bodies) if (!isFinite(b.position.x + b.position.y + b.position.z)) nan = true;
console.log('NaN?', nan);
