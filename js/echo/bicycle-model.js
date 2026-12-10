import * as T from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BICYCLE_WHEEL_RADIUS, FRONT_AXLE_Z, REAR_AXLE_Z, BIKE_SEAT_Z, BIKE_SEAT_TOP,
  CRANK_Y, CRANK_Z, PEDAL_RADIUS, PEDAL_SIDE, PEDAL_THICKNESS,
  STEER_PIVOT_Z, GRIP_SIDE, GRIP_Y, GRIP_Z,
} from '../ride-tuning.mjs';

const paint = new T.MeshStandardMaterial({ color: 0xffb31b, roughness: .37, metalness: .07 });
const ivory = new T.MeshStandardMaterial({ color: 0xece8de, roughness: .46 });
const rubber = new T.MeshStandardMaterial({ color: 0x171c20, roughness: .91 });
const hardware = new T.MeshStandardMaterial({ color: 0x353b40, metalness: .35, roughness: .5 });
const reflector = new T.MeshStandardMaterial({ color: 0x9b1729, roughness: .37 });
const up = new T.Vector3(0, 1, 0);

function part() {
  const materials = new Map();
  function add(material, geometry) {
    geometry.deleteAttribute('uv');
    if (!geometry.index) {
      const indexed = mergeVertices(geometry);
      geometry.dispose();
      geometry = indexed;
    }
    if (!materials.has(material)) materials.set(material, []);
    materials.get(material).push(geometry);
  }
  return {
    add,
    bar(material, a, b, radius, segments = 6) {
      const start = new T.Vector3(...a), end = new T.Vector3(...b);
      const axis = end.clone().sub(start);
      const midpoint = start.lerp(end, .5);
      const q = new T.Quaternion().setFromUnitVectors(up, axis.clone().normalize());
      add(material, new T.CylinderGeometry(radius, radius, axis.length(), segments)
        .applyQuaternion(q).translate(...midpoint.toArray()));
    },
    tube(material, points, radius, segments) {
      const curve = new T.CatmullRomCurve3(points.map(point => new T.Vector3(...point)));
      add(material, new T.TubeGeometry(curve, segments, radius, 7, false));
    },
    box(material, x, y, z, width, height, length) {
      add(material, new T.BoxGeometry(width, height, length).translate(x, y, z));
    },
    meshGroup() {
      const group = new T.Group();
      for (const [material, geometries] of materials) {
        const merged = mergeGeometries(geometries);
        for (const geometry of geometries) geometry.dispose();
        group.add(new T.Mesh(merged, material));
      }
      return group;
    },
  };
}

function makeWheel() {
  const wheel = part();
  const radius = BICYCLE_WHEEL_RADIUS;
  wheel.add(rubber, new T.TorusGeometry(radius - .022, .022, 6, 24).rotateY(Math.PI / 2));
  wheel.add(hardware, new T.TorusGeometry(radius - .040, .008, 4, 24).rotateY(Math.PI / 2));
  wheel.bar(hardware, [-.043, 0, 0], [.043, 0, 0], .036, 10);
  wheel.bar(paint, [-.045, 0, 0], [.045, 0, 0], .023, 8);
  for (let i = 0; i < 20; i++) {
    const angle = i * Math.PI / 10;
    const side = i % 2 ? 1 : -1;
    const reach = radius - .037;
    wheel.bar(hardware,
      [side * .023, .027 * Math.cos(angle + .8 * side), .027 * Math.sin(angle + .8 * side)],
      [0, reach * Math.cos(angle), reach * Math.sin(angle)], .003, 3);
  }
  return wheel.meshGroup();
}

function fender(part, axle, start, end, width, steps) {
  const vertices = [], indices = [];
  const radius = BICYCLE_WHEEL_RADIUS + .019;
  const outline = [[-width * .5, 0], [-width * .39, .014], [width * .39, .014], [width * .5, 0]];
  for (let i = 0; i <= steps; i++) {
    const angle = T.MathUtils.lerp(start, end, i / steps);
    for (const [x, lip] of outline) {
      const r = radius + lip;
      vertices.push(x, BICYCLE_WHEEL_RADIUS + r * Math.cos(angle), axle + r * Math.sin(angle));
    }
    if (!i) continue;
    for (let j = 0; j < 3; j++) {
      const a = (i - 1) * 4 + j, b = a + 4;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  part.add(paint, geometry);
}

function addBasket(front) {
  const height = .202, bottom = .842, center = -.222;
  const corners = y => {
    const t = (y - bottom) / height;
    const x = .157 + .039 * t, z = .132 + .044 * t, bevel = .033;
    return [
      [-x + bevel, -z], [x - bevel, -z], [x, -z + bevel], [x, z - bevel],
      [x - bevel, z], [-x + bevel, z], [-x, z - bevel], [-x, -z + bevel],
    ].map(([x, z]) => [x, y, center + z]);
  };
  const floor = corners(bottom);
  const top = corners(bottom + height);
  const base = new T.Shape(floor.map(([x, , z]) => new T.Vector2(x, -z)));
  front.add(paint, new T.ExtrudeGeometry(base, { depth: .017, bevelEnabled: false })
    .rotateX(-Math.PI / 2).translate(0, bottom, 0));
  function slat(start, end, width, depth) {
    const a = new T.Vector3(...start), b = new T.Vector3(...end);
    const axis = b.clone().sub(a);
    const quaternion = new T.Quaternion().setFromUnitVectors(up, axis.clone().normalize());
    front.add(paint, new T.BoxGeometry(width, axis.length() + .008, depth)
      .applyQuaternion(quaternion).translate(...a.lerp(b, .5).toArray()));
  }
  for (let i = 0; i < 8; i++) slat(floor[i], top[i], .025, .021);
  for (const i of [0, 2, 4, 6]) {
    const low = new T.Vector3(...floor[i]).lerp(new T.Vector3(...floor[i+1]), .5);
    const high = new T.Vector3(...top[i]).lerp(new T.Vector3(...top[i+1]), .5);
    slat(low.toArray(), high.toArray(), .040, .030);
  }
  for (const [offset, thickness] of [[.012,.021],[.062,.020],[.118,.025],[.19,.031]]) {
    const edge = corners(bottom + offset);
    edge.forEach((point, i) => {
      const [x, y, z] = point, [endX, , endZ] = edge[(i + 1) % edge.length];
      const length = Math.hypot(endX - x, endZ - z);
      front.add(paint, new T.BoxGeometry(length + .017, thickness, .018)
        .rotateY(Math.atan2(z - endZ, endX - x)).translate((x + endX) / 2, y, (z + endZ) / 2));
    });
  }
  front.box(paint, 0, .918, -.056, .107, .138, .060);
}

function buildParts() {
  const frame = part(), front = part(), crank = part(), pedal = part(), stand = part();
  const seatTubeTop = [0, .7485, BIKE_SEAT_Z];
  const bottom = [0, CRANK_Y, CRANK_Z];
  const steering = STEER_PIVOT_Z;
  const axle = FRONT_AXLE_Z - steering, grip = GRIP_Z - steering;

  frame.tube(paint, [
    [0, .885, steering], [0, .733, -.434], [0, .559, -.333], [0, .449, -.184], bottom,
  ], .046, 13);
  frame.bar(paint, [0, .714, steering], [0, .885, steering], .046, 10);
  frame.bar(paint, bottom, seatTubeTop, .034, 8);
  frame.bar(hardware, seatTubeTop, [0, BIKE_SEAT_TOP - .047, BIKE_SEAT_Z], .020);
  frame.box(ivory, 0, .664, .142, .119, .114, .096);
  frame.box(hardware, 0, .687, .193, .048, .034, .010);
  for (const side of [-1, 1]) {
    const hub = [side * .047, BICYCLE_WHEEL_RADIUS, REAR_AXLE_Z];
    frame.bar(paint, [side * .056, CRANK_Y, CRANK_Z], hub, .022);
    frame.bar(paint, [side * .032, .677, .113], hub, .017);
    front.tube(ivory, [[side * .045, .715, 0], [side * .051, .48, axle + .014], [side * .05, BICYCLE_WHEEL_RADIUS, axle]], .017, 7);
    front.box(paint, side * .051, BICYCLE_WHEEL_RADIUS, axle, .025, .058, .039);
    front.tube(hardware, [
      [0, .905, 0], [side * .091, .983, -.015], [side * .17, GRIP_Y - .021, grip - .031],
      [side * (GRIP_SIDE + .015), GRIP_Y, grip + .014],
    ], .014, 9);
    front.bar(rubber, [side * (GRIP_SIDE - .042), GRIP_Y - .005, grip - .013],
      [side * (GRIP_SIDE + .035), GRIP_Y, grip + .024], .023, 10);
    front.bar(hardware, [side * .19, GRIP_Y - .027, grip - .039],
      [side * .266, GRIP_Y - .033, grip - .063], .006);
  }
  front.bar(hardware, [0, .866, 0], [0, .961, .007], .024, 8);
  fender(front, axle, -1.16, .58, .071, 10);
  fender(frame, REAR_AXLE_Z, -1.30, 1.67, .084, 16);
  frame.box(reflector, 0, .417, REAR_AXLE_Z + .344, .045, .065, .018);
  frame.box(paint, .068, .387, .197, .031, .087, .407);
  frame.bar(hardware, [-.126, CRANK_Y, CRANK_Z], [.126, CRANK_Y, CRANK_Z], .041, 12);
  addBasket(front);

  const saddle = new T.Shape();
  saddle.moveTo(0, .122);
  saddle.bezierCurveTo(.033,.122,.026,.036,.054,.006);
  saddle.bezierCurveTo(.088,-.014,.109,-.061,.108,-.098);
  saddle.bezierCurveTo(.107,-.138,.052,-.147,0,-.147);
  saddle.bezierCurveTo(-.052,-.147,-.107,-.138,-.108,-.098);
  saddle.bezierCurveTo(-.109,-.061,-.088,-.014,-.054,.006);
  saddle.bezierCurveTo(-.026,.036,-.033,.122,0,.122);
  frame.add(rubber, new T.ExtrudeGeometry(saddle, {
    depth: .043, bevelEnabled: true, bevelSize: .010, bevelThickness: .010, bevelSegments: 2, curveSegments: 4,
  }).rotateX(-Math.PI / 2).translate(0, BIKE_SEAT_TOP - .053, BIKE_SEAT_Z));

  for (const side of [-1, 1]) {
    crank.bar(hardware, [side * .123, 0, 0], [side * .123, side * PEDAL_RADIUS, 0], .014);
    pedal.box(rubber, 0, 0, -.055, .131, PEDAL_THICKNESS, .03);
    pedal.box(rubber, 0, 0, .055, .131, PEDAL_THICKNESS, .03);
    pedal.box(rubber, side * .048, 0, 0, .035, PEDAL_THICKNESS, .084);
  }
  stand.bar(hardware, [-.054, .34, .135], [-.234, .02, .237], .012);
  stand.box(rubber, -.234, .018, .237, .034, .023, .039);
  return {
    frame: frame.meshGroup(), front: front.meshGroup(), wheel: makeWheel(),
    crank: crank.meshGroup(), pedal: pedal.meshGroup(), stand: stand.meshGroup(),
  };
}

// A parked silhouette needs the frame, basket and two wheels at street distance.
export function distantBikeModel() {
  const p = part();
  const r = BICYCLE_WHEEL_RADIUS;
  for (const axle of [FRONT_AXLE_Z, REAR_AXLE_Z]) {
    p.add(rubber, new T.TorusGeometry(r - .023, .023, 3, 10)
      .rotateY(Math.PI / 2).translate(0, r, axle));
  }
  p.bar(paint, [0, r, FRONT_AXLE_Z], [0, .97, STEER_PIVOT_Z], .036, 4);
  p.bar(paint, [0, .68, STEER_PIVOT_Z], [0, CRANK_Y, CRANK_Z], .047, 4);
  p.bar(paint, [0, CRANK_Y, CRANK_Z], [0, r, REAR_AXLE_Z], .036, 4);
  p.bar(paint, [0, CRANK_Y, CRANK_Z], [0, .79, BIKE_SEAT_Z], .035, 4);
  p.bar(rubber, [-.23, GRIP_Y, GRIP_Z], [.23, GRIP_Y, GRIP_Z], .018, 4);
  p.box(rubber, 0, BIKE_SEAT_TOP - .035, BIKE_SEAT_Z, .21, .055, .24);
  p.box(paint, 0, .92, -.222, .31, .15, .26);
  return p.meshGroup();
}

let parts;
export function bikeModel({ parked = true } = {}) {
  parts ??= buildParts();
  const bike = parts.frame.clone();
  bike.rotation.order = 'YXZ';
  const steering = parts.front.clone();
  steering.position.z = STEER_PIVOT_Z;
  bike.add(steering);
  const wheels = [[FRONT_AXLE_Z, steering], [REAR_AXLE_Z, bike]].map(([axle, parent]) => {
    const wheel = parts.wheel.clone();
    wheel.position.set(0, BICYCLE_WHEEL_RADIUS, axle - parent.position.z);
    parent.add(wheel);
    return wheel;
  });
  const crank = parts.crank.clone();
  crank.position.set(0, CRANK_Y, CRANK_Z);
  bike.add(crank);
  const pedals = [-1, 1].map(side => {
    const pedal = parts.pedal.clone();
    pedal.position.set(side * PEDAL_SIDE, side * PEDAL_RADIUS, 0);
    crank.add(pedal);
    return pedal;
  });
  if (parked) bike.add(parts.stand.clone());
  Object.assign(bike.userData, { steering, wheels, crank, pedals });
  return bike;
}
