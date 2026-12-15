// Physics world: ring floor, rope walls, contact materials.
import * as C from 'cannon-es';

export const RING = 3.0;          // half width of the fighting area (metres)
export const H = 1 / 120;         // fixed physics step
export const G_GROUND = 1, G_F0 = 2, G_F1 = 4;

export function makeWorld() {
  const world = new C.World({ gravity: new C.Vec3(0, -9.81, 0) });
  world.solver.iterations = 14;
  world.solver.tolerance = 1e-4;
  world.allowSleep = false;
  world.defaultContactMaterial.friction = 0.3;
  world.defaultContactMaterial.restitution = 0.0;

  const mats = {
    ground: new C.Material('ground'),
    body: new C.Material('body'),
    foot: new C.Material('foot'),
    rope: new C.Material('rope'),
  };
  const cm = (a, b, o) => world.addContactMaterial(new C.ContactMaterial(a, b, o));
  cm(mats.ground, mats.body, { friction: 0.6, restitution: 0.02 });
  cm(mats.ground, mats.foot, { friction: 0.06, restitution: 0 });
  cm(mats.body, mats.body, { friction: 0.25, restitution: 0.05, contactEquationStiffness: 3e6, contactEquationRelaxation: 5 });
  cm(mats.body, mats.foot, { friction: 0.2, restitution: 0.0, contactEquationStiffness: 3e6, contactEquationRelaxation: 5 });
  cm(mats.rope, mats.body, { friction: 0.2, restitution: 0.35, contactEquationStiffness: 1e6, contactEquationRelaxation: 6 });
  cm(mats.rope, mats.foot, { friction: 0.05, restitution: 0.2, contactEquationStiffness: 1e6, contactEquationRelaxation: 6 });

  const ground = new C.Body({ mass: 0, material: mats.ground, collisionFilterGroup: G_GROUND, collisionFilterMask: G_F0 | G_F1 });
  ground.addShape(new C.Plane());
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(ground);

  // Rope walls: plane normal is local +Z; rotate about Y so it faces the ring centre.
  const walls = [
    [RING, 0, -Math.PI / 2], [-RING, 0, Math.PI / 2], [0, RING, Math.PI], [0, -RING, 0],
  ];
  for (const [x, z, ry] of walls) {
    const w = new C.Body({ mass: 0, material: mats.rope, collisionFilterGroup: G_GROUND, collisionFilterMask: G_F0 | G_F1 });
    w.addShape(new C.Plane());
    w.position.set(x, 0, z);
    w.quaternion.setFromEuler(0, ry, 0);
    world.addBody(w);
  }
  return { world, mats };
}
