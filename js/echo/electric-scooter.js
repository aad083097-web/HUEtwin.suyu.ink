import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SCOOTER_RIG } from '../ride-tuning.mjs';

const {radius:tireRadius, front, rear, steer} = SCOOTER_RIG;
const frontAxle = -front, rearAxle = -rear;
const up = new T.Vector3(0, 1, 0);
const finish = (color, roughness = .5, metalness = 0) => new T.MeshStandardMaterial({ color, roughness, metalness });

function buildScooter() {
  const yellow = finish(0xf7bd26, .32, .04);
  const gold = finish(0xb98627, .37, .48);
  const silver = finish(0xc2c8ce, .44, .11);
  const steel = finish(0x9eaab0, .28, .68);
  const charcoal = finish(0x333a40, .66);
  const black = finish(0x202327, .88);
  const white = finish(0xf5f4ea, .28);
  const lens = new T.MeshStandardMaterial({ name:'电单车灯罩', color: 0xf3f7ff, roughness: .19, emissive: 0xc5d9ee, emissiveIntensity: .24 });
  const red = finish(0xa51225, .26);
  const amber = finish(0xdc8319, .34);
  const frameParts = new Map(), steeringParts = new Map(), standParts = new Map(), wheelParts = [new Map(), new Map()];
  let parts = frameParts;
  function add(material, geometry, x = 0, y = 0, z = 0) {
    geometry.translate(x, y, z);
    const triangles = geometry.index ? geometry.toNonIndexed() : geometry;
    if (triangles !== geometry) geometry.dispose();
    triangles.deleteAttribute('uv');
    if (!parts.has(material)) parts.set(material, []);
    parts.get(material).push(triangles);
  }
  function round(material, x, y, z, width, height, length, radius, tilt = 0) {
    const half = new T.Vector3(width / 2, height / 2, length / 2);
    radius = Math.min(radius, half.x, half.y, half.z);
    const inner = half.clone().addScalar(-radius);
    const geometry = new T.BoxGeometry(2, 2, 2, 5, 5, 5);
    const { position, normal } = geometry.attributes;
    const point = new T.Vector3(), center = new T.Vector3(), direction = new T.Vector3();
    const inset = value => Math.sign(value) * Math.max(0, (Math.abs(value) - .2) / .8) * radius;
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i);
      center.set(Math.sign(point.x) * inner.x, Math.sign(point.y) * inner.y, Math.sign(point.z) * inner.z);
      direction.set(inset(point.x), inset(point.y), inset(point.z)).normalize();
      normal.setXYZ(i, direction.x, direction.y, direction.z);
      point.copy(center).addScaledVector(direction, radius);
      position.setXYZ(i, point.x, point.y, point.z);
    }
    add(material, geometry.rotateX(tilt), x, y, z);
  }
  function bar(material, a, b, radius, segments = 8) {
    const start = new T.Vector3(...a), end = new T.Vector3(...b);
    const axis = end.clone().sub(start);
    const rotation = new T.Quaternion().setFromUnitVectors(up, axis.clone().normalize());
    add(material, new T.CylinderGeometry(radius, radius, axis.length(), segments).applyQuaternion(rotation),
      ...start.lerp(end, .5).toArray());
  }
  function ring(material, radius, tube, x, y, z, axle = false) {
    const geometry = new T.TorusGeometry(radius, tube, 8, 32);
    if (axle) geometry.rotateY(Math.PI / 2);
    add(material, geometry, x, y, z);
  }
  function profile(material, points, width, bevel, setback = 0) {
    const shape = new T.Shape();
    shape.moveTo(...points[0]);
    for (const point of points.slice(1)) {
      if (point.length === 2) shape.lineTo(...point);
      else shape.bezierCurveTo(...point);
    }
    shape.closePath();
    const geometry = new T.ExtrudeGeometry(shape, {
      depth: width, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 6,
    });
    add(material, geometry.rotateY(-Math.PI / 2), width / 2, 0, -setback);
  }
  // Build the basket as a hollow tapered shell, following the sidewall back down inside.
  function basketWall() {
    const vertices = [], indices = [], steps = 32;
    const rings = [
      [.161, .106, .842, .662], [.187, .143, .907, .664],
      [.219, .173, 1.047, .672], [.224, .177, 1.059, .672],
      [.214, .167, 1.063, .672], [.206, .159, 1.045, .672],
      [.148, .092, .850, .662],
    ];
    for (const [width, depth, y, z] of rings) {
      for (let i = 0; i < steps; i++) {
        const angle = i / steps * 2 * Math.PI;
        const squircle = value => Math.sign(value) * Math.abs(value) ** .63;
        vertices.push(width * squircle(Math.cos(angle)), y, z + depth * squircle(Math.sin(angle)));
      }
    }
    for (let ring = 0; ring < rings.length - 1; ring++) {
      for (let i = 0; i < steps; i++) {
        const a = ring * steps + i, b = ring * steps + (i + 1) % steps;
        indices.push(a, a + steps, b, b, a + steps, b + steps);
      }
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    add(yellow, geometry);
  }

  for (const [index, z] of [frontAxle, rearAxle].entries()) {
    parts = wheelParts[index];
    ring(black, .195, .036, 0, tireRadius, z, true);
    for (const side of [-1, 1]) ring(gold, .162, .011, side * .024, tireRadius, z, true);
    bar(gold, [-.043, tireRadius, z], [.043, tireRadius, z], .057, 16);
    for (let i = 0; i < 5; i++) {
      const angle = i * 2 * Math.PI / 5;
      bar(gold, [0, tireRadius, z], [0, tireRadius + .169 * Math.sin(angle), z + .169 * Math.cos(angle)], .013);
    }
  }
  for (const side of [-1, 1]) {
    const x = side * .072;
    parts = steeringParts;
    bar(charcoal, [x, .23, frontAxle], [x, .465, .548], .021);
    bar(steel, [x, .44, .554], [x, .743, .48], .014);
    bar(steel, [side * .074, .231, frontAxle], [side * .088, .231, frontAxle], .022);
    parts = frameParts;
    bar(charcoal, [x, .231, rearAxle], [side * .12, .29, -.205], .025);
    bar(steel, [x, .268, rearAxle], [side * .113, .516, -.393], .016);
    const spring = [];
    for (let i = 0; i <= 48; i++) {
      const t = i / 48, a = 12 * Math.PI * t;
      spring.push(new T.Vector3(x + side * .041 * t + .024 * Math.cos(a), .294 + .211 * t, -.539 + .139 * t + .024 * Math.sin(a)));
    }
    add(charcoal, new T.TubeGeometry(new T.CatmullRomCurve3(spring), 48, .006, 5, false));
    bar(charcoal, [side * .125, .327, -.17], [side * .175, .229, -.11], .013);
    round(black, side * .199, .229, -.105, .077, .024, .064, .008);
  }
  parts = steeringParts;
  profile(yellow, [[.365,.453],[.39,.54,.50,.58,.614,.566],[.725,.559,.785,.504,.803,.433],[.789,.418],[.744,.496,.661,.518,.606,.516],[.503,.512,.426,.467,.399,.433]], .124, .024);
  parts = frameParts;
  profile(silver, [[-.829,.361],[-.799,.466,-.719,.524,-.58,.520],[-.449,.517,-.378,.462,-.346,.390],[-.372,.376],[-.433,.458,-.50,.474,-.585,.476],[-.702,.479,-.767,.424,-.799,.342]], .133, .018);
  profile(silver, [[-.327,.226],[-.282,.2,.188,.196,.268,.235],[.331,.27,.35,.35,.385,.409],[.332,.429],[.273,.34,.243,.327,.199,.322],[-.18,.322],[-.244,.34,-.284,.384,-.321,.423]], .24, .021);
  profile(yellow, [[-.639,.587],[-.639,.678,-.602,.718,-.521,.729],[-.403,.745,-.224,.736,-.152,.704],[-.161,.648,-.198,.562,-.216,.533],[-.249,.476,-.254,.347,-.308,.273],[-.521,.29,-.625,.49,-.639,.587]], .273, .037);
  profile(yellow, [[.278,.308],[.291,.448,.345,.589,.352,.661],[.347,.758,.346,.869,.367,.938],[.396,.988,.483,.978,.509,.928],[.527,.853,.473,.718,.443,.614],[.408,.506,.39,.425,.375,.355],[.351,.318,.324,.299,.278,.308]], .205, .029);
  profile(silver, [[.276,.315],[.291,.492,.338,.597,.337,.7],[.33,.815,.326,.897,.354,.925],[.376,.929,.388,.877,.387,.828],[.375,.696,.368,.595,.33,.475],[.307,.388,.298,.342,.276,.315]], .182, .013, .045);
  round(charcoal, 0, .347, .035, .239, .018, .449, .013);
  for (let i = -2; i <= 2; i++) round(black, i * .033, .357, .036, .006, .004, .313, .002);

  profile(charcoal, [[-.589,.747],[-.585,.798,-.53,.825,-.471,.823],[-.364,.83,-.231,.824,-.181,.802],[-.135,.783,-.121,.754,-.145,.738],[-.252,.716,-.469,.72,-.556,.722],[-.577,.725,-.589,.734,-.589,.747]], .244, .033);
  const grab = new T.CatmullRomCurve3([
    [.138, .749, -.516], [.153, .775, -.662], [.116, .82, -.728],
    [0, .831, -.746], [-.116, .82, -.728], [-.153, .775, -.662], [-.138, .749, -.516],
  ].map(p => new T.Vector3(...p)));
  add(yellow, new T.TubeGeometry(grab, 24, .015, 8, false));
  round(charcoal, 0, .653, -.664, .193, .064, .046, .023);
  round(red, 0, .658, -.687, .161, .035, .014, .014);
  round(red, 0, .395, -.815, .094, .026, .017, .009);
  parts = standParts;
  bar(charcoal, [-.085, .249, -.274], [-.136, .029, -.365], .011);
  round(black, -.141, .021, -.367, .042, .018, .04, .008);

  parts = steeringParts;
  for (const x of [-.087, .087]) round(amber, x, .466, .633, .015, .054, .027, .009, -.2);
  round(yellow, 0, .854, .659, .315, .048, .207, .024);
  basketWall();
  for (const x of [-.129, -.076, .076, .129]) {
    round(gold, x, .967, .821, .014, .063, .008, .004, .22);
  }
  const helmet = new T.SphereGeometry(.126, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  add(white, helmet.scale(1.02, .93, 1.11), -.014, 1.009, .674);

  bar(steel, [0, .87, .427], [0, 1.164, .38], .039);
  round(silver, 0, 1.124, .391, .17, .157, .115, .055, -.15);
  round(silver, 0, 1.188, .385, .395, .104, .130, .04, .04);
  round(charcoal, 0, 1.239, .346, .12, .011, .069, .007);
  round(steel, 0, 1.245, .349, .085, .004, .043, .003);
  bar(charcoal, [0, 1.18, .429], [0, 1.18, .462], .057, 24);
  ring(steel, .049, .005, 0, 1.18, .463);
  bar(lens, [0, 1.18, .463], [0, 1.18, .469], .045, 24);
  for (const side of [-1, 1]) {
    bar(steel, [side * .16, 1.185, .387], [side * .315, 1.184, .365], .013);
    bar(black, [side * .213, 1.184, .38], [side * .326, 1.182, .364], .022);
    bar(charcoal, [side * .193, 1.174, .417], [side * .305, 1.159, .424], .007);
  }
  round(charcoal, 0, .764, .542, .123, .063, .057, .023);
  round(lens, 0, .767, .574, .098, .042, .013, .012);

  function bake(batches, y = 0, z = 0) {
    const group = new T.Group();
    for (const [material, geometries] of batches) {
      const geometry = mergeGeometries(geometries).rotateY(Math.PI).translate(0, -y, -z);
      const mesh = new T.Mesh(geometry, material);
      mesh.receiveShadow = true;
      group.add(mesh);
      for (const source of geometries) source.dispose();
    }
    return group;
  }
  return {frame:bake(frameParts), steering:bake(steeringParts, 0, steer), stand:bake(standParts),
    wheels:wheelParts.map((batch,i)=>bake(batch,tireRadius,i===0?front:rear))};
}

let scooter;
export function makeElectricScooter({ parked = true } = {}) {
  scooter ??= buildScooter();
  const model = scooter.frame.clone();
  model.rotation.order = 'YXZ';
  const steering = scooter.steering.clone();
  steering.position.z = steer;
  model.add(steering);
  const wheels = scooter.wheels.map((source,i)=>{
    const wheel = source.clone();
    wheel.position.set(0,tireRadius,i===0?front-steer:rear);
    (i===0?steering:model).add(wheel);
    return wheel;
  });
  const stand=parked?scooter.stand.clone():undefined;
  if (stand) model.add(stand);
  Object.assign(model.userData,{rig:SCOOTER_RIG,steering,wheels,stand});
  return model;
}
