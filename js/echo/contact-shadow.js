import * as T from 'three';

export const SHADOW_LIFT = .048;
const geometry = new T.PlaneGeometry(1,1).rotateX(-Math.PI/2);
let material;

function shadowMaterial() {
  if (material) return material;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const shade = ctx.createRadialGradient(32,32,0,32,32,31);
  shade.addColorStop(0,'rgba(17,21,27,.66)');
  shade.addColorStop(.34,'rgba(17,21,27,.47)');
  shade.addColorStop(.72,'rgba(17,21,27,.21)');
  shade.addColorStop(1,'rgba(17,21,27,0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0,0,64,64);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  material = new T.MeshBasicMaterial({
    map, transparent:true, depthWrite:false, polygonOffset:true,
    polygonOffsetFactor:-4, polygonOffsetUnits:-10,
  });
  return material;
}

export function addContactShadow(root,width,depth) {
  const mesh = new T.Mesh(geometry,shadowMaterial());
  mesh.name = '接地阴影';
  mesh.renderOrder = 2;
  mesh.position.y = SHADOW_LIFT;
  mesh.scale.set(width,1,depth);
  root.add(mesh);
  return mesh;
}

export function addContactShadows(root,points,width,depth) {
  const mesh = new T.InstancedMesh(geometry,shadowMaterial(),points.length);
  mesh.name = '静态车辆接地阴影';
  mesh.renderOrder = 2;
  const pose = new T.Object3D();
  pose.scale.set(width,1,depth);
  points.forEach(({x,y,z,yaw,pitch},index) => {
    pose.position.set(x,y+SHADOW_LIFT,z);
    pose.rotation.set(pitch,yaw,0,'YXZ');
    pose.updateMatrix();
    mesh.setMatrixAt(index,pose.matrix);
  });
  mesh.instanceMatrix.needsUpdate=true;
  mesh.computeBoundingSphere();
  root.add(mesh);
  return mesh;
}
