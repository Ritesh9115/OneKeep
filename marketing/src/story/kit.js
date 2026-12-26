// Small building blocks for the 3D market. Everything that never moves is merged
// into a few meshes, so a phone only has to draw a handful of objects.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const colour = new THREE.Color();
const matrix = new THREE.Matrix4();
const turn = new THREE.Quaternion();
const euler = new THREE.Euler();
const one = new THREE.Vector3(1, 1, 1);
const spot = new THREE.Vector3();

// Round shapes get fewer sides on phones, and tiny ones never need many.
let detailScale = 1;
export const setDetail = (scale) => { detailScale = scale; };
const sidesFor = (sides, radius) => Math.max(5, Math.min(radius < .1 ? 6 : 40, Math.round(sides * detailScale)));

export class Kit {
  constructor() { this.parts = []; this.origin = new THREE.Matrix4(); }
  // Everything added inside `build` is placed relative to x, z and turned by yaw.
  at(x, z, yaw, build) {
    const before = this.origin.clone();
    this.origin.multiply(new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 0, z));
    build(this);
    this.origin.copy(before);
    return this;
  }
  add(geometry, tint, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, scale = one) {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    flat.deleteAttribute('uv');
    matrix.compose(spot.set(x, y, z), turn.setFromEuler(euler.set(rx, ry, rz)), scale).premultiply(this.origin);
    flat.applyMatrix4(matrix);
    colour.set(tint);
    const count = flat.attributes.position.count;
    const paint = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) paint.set([colour.r, colour.g, colour.b], i * 3);
    flat.setAttribute('color', new THREE.BufferAttribute(paint, 3));
    this.parts.push(flat);
    return this;
  }
  box(w, h, d, x, y, z, tint, ry = 0, rx = 0, rz = 0) { return this.add(new THREE.BoxGeometry(w, h, d), tint, x, y, z, rx, ry, rz); }
  soft(w, h, d, x, y, z, tint, radius = .06, ry = 0, rx = 0, rz = 0) {
    return this.add(new RoundedBoxGeometry(w, h, d, 1, Math.min(radius, w / 2.01, h / 2.01, d / 2.01)), tint, x, y, z, rx, ry, rz);
  }
  tube(top, bottom, h, x, y, z, tint, sides = 14, rx = 0, rz = 0) { return this.add(new THREE.CylinderGeometry(top, bottom, h, sidesFor(sides, bottom)), tint, x, y, z, rx, 0, rz); }
  ball(r, x, y, z, tint, sx = 1, sy = 1, sz = 1, sides = 14) { const detail = sidesFor(sides, r); return this.add(new THREE.SphereGeometry(r, detail, Math.ceil(detail * .7)), tint, x, y, z, 0, 0, 0, new THREE.Vector3(sx, sy, sz)); }
  // A figure that never moves becomes part of the street.
  still(root) {
    root.updateMatrixWorld(true);
    root.traverse((part) => { if (part.isMesh) { this.parts.push(part.geometry.applyMatrix4(part.matrixWorld)); } });
    return this;
  }
  // One mesh for each block of the town, so whatever is behind the camera is skipped.
  blocks(material, options, size = 30) {
    const groups = new Map();
    for (const part of this.parts) {
      part.computeBoundingBox();
      part.boundingBox.getCenter(spot);
      const key = `${Math.round(spot.x / size)},${Math.round(spot.z / size)}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(part);
    }
    return [...groups.values()].map((parts) => { this.parts = parts; return this.mesh(material, options); });
  }
  mesh(material, { cast = true, receive = true } = {}) {
    const mesh = new THREE.Mesh(this.parts.length ? mergeGeometries(this.parts) : new THREE.BufferGeometry(), material);
    this.parts.forEach((part) => part.dispose());
    this.parts = [];
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    return mesh;
  }
}

export const painted = new THREE.MeshLambertMaterial({ vertexColors: true });
export const glossy = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: '#3a3a3a' });
export const build = (make, material = painted) => { const kit = new Kit(); make(kit); return kit.mesh(material); };

export function drawing(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// The WYNKIE wordmark as a small plate, for the delivery box, bag and signs.
export function plate(w, h, words, { back = '#ff5722', ink = '#ffffff', size = .5 } = {}) {
  const map = drawing(512, Math.round(512 * h / w), (pen, cw, ch) => {
    pen.fillStyle = back;
    pen.fillRect(0, 0, cw, ch);
    pen.fillStyle = ink;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.font = `800 ${Math.round(ch * size)}px "Bricolage Grotesque", system-ui, sans-serif`;
    pen.fillText(words, cw / 2, ch * .53, cw * .88);
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map }));
  return mesh;
}
