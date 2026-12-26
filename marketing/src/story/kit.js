// Small building blocks for the 3D market. Everything that never moves is merged
// into a few meshes, so a phone only has to draw a handful of objects.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const colour = new THREE.Color();
const matrix = new THREE.Matrix4();
const turn = new THREE.Quaternion();
const euler = new THREE.Euler();
const one = new THREE.Vector3(1, 1, 1);
const spot = new THREE.Vector3();
const size3 = new THREE.Vector3();
const normals = new THREE.Matrix3();

// Round shapes get fewer sides on phones, and tiny ones never need many.
let detailScale = 1;
let simple = false;
export const setDetail = (scale, lite = false) => { detailScale = scale; simple = lite; };
export const isSimple = () => simple;
const sidesFor = (sides, radius) => Math.max(simple ? 4 : 5, Math.min(radius < .1 ? (simple ? 4 : 6) : 40, Math.round(sides * detailScale)));

// The same few shapes are used thousands of times: each is made once and then only placed.
const shapes = new Map();
function shape(key, make) {
  if (!shapes.has(key)) shapes.set(key, read(make()));
  return shapes.get(key);
}
function read(geometry) {
  const { position, normal, color } = geometry.attributes;
  const index = geometry.index?.array;
  const count = index ? index.length : position.count;
  const [pos, nor, col] = [new Float32Array(count * 3), new Float32Array(count * 3), color && new Float32Array(count * 3)];
  for (let i = 0; i < count; i++) {
    const v = index ? index[i] : i;
    pos.set([position.getX(v), position.getY(v), position.getZ(v)], i * 3);
    nor.set([normal.getX(v), normal.getY(v), normal.getZ(v)], i * 3);
    if (col) col.set([color.getX(v), color.getY(v), color.getZ(v)], i * 3);
  }
  geometry.computeBoundingBox();
  const middle = geometry.boundingBox.getCenter(new THREE.Vector3());
  geometry.dispose();
  return { pos, nor, col, count, middle };
}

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
    const form = geometry.isBufferGeometry ? read(geometry) : geometry;
    matrix.compose(spot.set(x, y, z), turn.setFromEuler(euler.set(rx, ry, rz)), scale).premultiply(this.origin);
    colour.set(tint);
    this.parts.push({ form, place: matrix.clone(), tint: [colour.r, colour.g, colour.b] });
    return this;
  }
  box(w, h, d, x, y, z, tint, ry = 0, rx = 0, rz = 0) { return this.add(shape('box', () => new THREE.BoxGeometry(1, 1, 1)), tint, x, y, z, rx, ry, rz, size3.set(w, h, d)); }
  soft(w, h, d, x, y, z, tint, radius = .06, ry = 0, rx = 0, rz = 0) {
    if (simple && Math.max(w, h, d) < .6) return this.box(w, h, d, x, y, z, tint, ry, rx, rz);
    return this.add(shape(`soft${w},${h},${d},${radius}`, () => new RoundedBoxGeometry(w, h, d, 1, Math.min(radius, w / 2.01, h / 2.01, d / 2.01))), tint, x, y, z, rx, ry, rz);
  }
  tube(top, bottom, h, x, y, z, tint, sides = 14, rx = 0, rz = 0) {
    const count = sidesFor(sides, bottom);
    return this.add(shape(`tube${top / bottom},${count}`, () => new THREE.CylinderGeometry(top / bottom, 1, 1, count)), tint, x, y, z, rx, 0, rz, size3.set(bottom, h, bottom));
  }
  ball(r, x, y, z, tint, sx = 1, sy = 1, sz = 1, sides = 14) {
    const count = sidesFor(sides, r);
    return this.add(shape(`ball${count}`, () => new THREE.SphereGeometry(1, count, Math.max(3, Math.ceil(count * .7)))), tint, x, y, z, 0, 0, 0, size3.set(r * sx, r * sy, r * sz));
  }
  // A figure that never moves becomes part of the street.
  still(root) {
    root.updateMatrixWorld(true);
    root.traverse((part) => { if (part.isMesh) this.parts.push({ form: read(part.geometry), place: part.matrixWorld.clone() }); });
    return this;
  }
  // One mesh for each block of the town, so whatever is behind the camera is skipped.
  // `rest` is awaited between blocks to keep the page answering.
  async blocks(material, options, rest, size = 30) {
    const groups = new Map();
    for (const part of this.parts) {
      spot.copy(part.form.middle).applyMatrix4(part.place);
      const key = `${Math.round(spot.x / size)},${Math.round(spot.z / size)}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(part);
    }
    const meshes = [];
    let since = performance.now();
    for (const parts of groups.values()) {
      this.parts = parts;
      meshes.push(this.mesh(material, options));
      if (performance.now() - since > 6) { await rest(); since = performance.now(); }
    }
    return meshes;
  }
  mesh(material, { cast = true, receive = true } = {}) {
    const count = this.parts.reduce((sum, { form }) => sum + form.count, 0);
    const pos = new Float32Array(count * 3);
    const nor = new Int8Array(count * 4);
    const col = new Uint16Array(count * 4).fill(65535);
    let at = 0;
    for (const { form, place, tint } of this.parts) {
      const m = place.elements;
      const n = normals.getNormalMatrix(place).elements;
      for (let i = 0; i < form.count; i++, at++) {
        const [a, b] = [i * 3, at * 4];
        const [x, y, z] = [form.pos[a], form.pos[a + 1], form.pos[a + 2]];
        pos[at * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
        pos[at * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
        pos[at * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
        const [u, v, w] = [form.nor[a], form.nor[a + 1], form.nor[a + 2]];
        const [nx, ny, nz] = [n[0] * u + n[3] * v + n[6] * w, n[1] * u + n[4] * v + n[7] * w, n[2] * u + n[5] * v + n[8] * w];
        const scale = 127 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
        nor[b] = nx * scale; nor[b + 1] = ny * scale; nor[b + 2] = nz * scale;
        for (let c = 0; c < 3; c++) col[b + c] = Math.min(1, tint ? tint[c] : form.col[a + c]) * 65535;
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
    geometry.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
    this.parts = [];
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    return mesh;
  }
}

export const painted = new THREE.MeshLambertMaterial({ vertexColors: true });
export const glossy = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: '#3a3a3a' });
export const build = (make, material = painted) => { const kit = new Kit(); make(kit); return kit.mesh(material); };

// ---------- light mode ----------
// The same sun and sky, worked out once for each corner of a shape instead of for each pixel.
export const daylight = { sunAt: { value: new THREE.Vector3(0, 1, 0) }, sunTint: { value: new THREE.Color() }, skyTint: { value: new THREE.Color() }, earthTint: { value: new THREE.Color() } };
const simpler = new Map();
export function simplify(material) {
  if (!material.isMeshLambertMaterial && !material.isMeshPhongMaterial) return material;
  if (!simpler.has(material)) {
    const lite = new THREE.MeshBasicMaterial({ map: material.map, vertexColors: material.vertexColors });
    lite.color = material.color; // Shared, so theme changes reach it.
    lite.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, daylight, { ownGlow: { get value() { return material.emissiveMap ? material.emissiveIntensity : 0; } } });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec3 sunAt, sunTint, skyTint, earthTint; uniform float ownGlow; varying vec3 lit;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 facing = normalize(mat3(modelMatrix) * normal);\nlit = (mix(earthTint, skyTint, facing.y * .5 + .5) + sunTint * max(dot(facing, sunAt), 0.)) * RECIPROCAL_PI + ownGlow;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 lit;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= lit;');
    };
    lite.customProgramCacheKey = () => 'wynkie-lite';
    simpler.set(material, lite);
  }
  return simpler.get(material);
}

export function drawing(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = simple ? 1 : 4;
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
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map }));
}
