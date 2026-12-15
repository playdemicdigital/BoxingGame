import { makeWorld, H } from '../src/phys.js';
import { Fighter, P, JAB, HOOK } from '../src/fighter.js';
const { world, mats } = makeWorld();
const A = new Fighter(world, mats, 0), B = new Fighter(world, mats, 1);
A.fresh(0, -0.57, 0); B.fresh(0, 2.0, Math.PI);
let t=0;
function step(n, fn){ for(let i=0;i<n;i++){ for (const [f,o] of [[A,B],[B,A]]){ f.aimYaw=Math.atan2(o.pos.x-f.pos.x,o.pos.z-f.pos.z); f.tgtHead=o.headPos;} if(fn)fn(i); A.update(H);B.update(H); world.step(H); t+=H; A.ev.length=0;B.ev.length=0; } }
const hd = (f)=>{const h=f.bodies[2], q=h.quaternion, tq=f.bodies[1].quaternion; const up=1-2*(q.x*q.x+q.z*q.z); return `t=${t.toFixed(2)} head=(${h.position.x.toFixed(2)},${h.position.y.toFixed(2)},${h.position.z.toFixed(2)}) headUp=${up.toFixed(2)} torso=(${f.bodies[1].position.y.toFixed(2)}) torsoUp=${(1-2*(tq.x*tq.x+tq.z*tq.z)).toFixed(2)} w=${h.angularVelocity.length().toFixed(1)} v=${f.pos.z.toFixed(2)}`;};
step(120); console.log(hd(A));
for (let k=0;k<9;k++){ step(10, ()=>{A.inp.mz=1;}); console.log('walk',hd(A)); }
for (let k=0;k<12;k++){ step(10, ()=>{A.inp.mz=0;}); console.log('stop',hd(A)); }
