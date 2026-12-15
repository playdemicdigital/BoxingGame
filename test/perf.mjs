// How long one physics step takes (headless). Phones are several times slower than this machine.
import { makeWorld, H } from '../src/phys.js';
import { Fighter, JAB, HOOK } from '../src/fighter.js';
import { Bot } from '../src/bot.js';

function run(label, kin, close) {
  const { world, mats } = makeWorld();
  const A = new Fighter(world, mats, 0), B = new Fighter(world, mats, 1);
  const z = close ? 0.45 : 1.5;
  A.fresh(0, -z, 0); B.fresh(0, z, Math.PI); A.canAct = B.canAct = true;
  if (kin) B.setKinematic(true);
  const bots = [new Bot(0.6), new Bot(0.6)], hits = [];
  let tU = 0, tH = 0, tW = 0, n = 0;
  const N = 120 * 20;
  for (let i = 0; i < N; i++) {
    for (const [f, o] of [[A, B], [B, A]]) { if (f.kin) continue; f.aimYaw = Math.atan2(o.pos.x - f.pos.x, o.pos.z - f.pos.z); f.tgtHead = o.headPos; f.oppPos = o.pos; }
    let t0 = performance.now();
    bots[0].update(H, A, B); if (!kin) bots[1].update(H, B, A);
    if (kin) { B.packPose && 0; }
    A.update(H); B.update(H);
    let t1 = performance.now();
    hits.length = 0; A.checkHits(B, hits); for (const h of hits) if (!kin) B.receiveHit(h, 0.6);
    if (!kin) { hits.length = 0; B.checkHits(A, hits); for (const h of hits) A.receiveHit(h, 0.6); }
    let t2 = performance.now();
    world.step(H);
    let t3 = performance.now();
    A.ev.length = 0; B.ev.length = 0;
    if (i >= 240) { tU += t1 - t0; tH += t2 - t1; tW += t3 - t2; n++; }
    if (A.hp < 30) A.hp = 100; if (B.hp < 30) B.hp = 100;
  }
  const f = (x) => (x / n).toFixed(3);
  console.log(`${label.padEnd(34)} control ${f(tU)}  hits ${f(tH)}  world.step ${f(tW)}  total ${f(tU + tH + tW)} ms/step  -> ${(120 * (tU + tH + tW) / n).toFixed(1)} ms of every second | contacts ${world.contacts.length} bodies ${world.bodies.length} eqs ${world.solver.equations.length}`);
}
run('2 live fighters, apart', false, false);
run('2 live fighters, in close', false, true);
run('1 live + 1 remote, in close', true, true);
