// Builds the neighbourhood: a market palace, a row of shops, an open square and a street of homes.
import * as THREE from 'three';
import { Kit, drawing, glossy, isSimple, painted } from './kit.js';
import { person, pose, POSES } from './people.js';
import { quiet } from '../quiet.js';
import { PLACES } from './timeline.js';

// The same street every visit.
let seed = 7;
const chance = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const between = (a, b) => a + (b - a) * chance();
const pick = (list) => list[Math.floor(chance() * list.length)];

const WALLS = ['#e5c08c', '#dd9468', '#c9a983', '#9dbdb0', '#ecd9b4', '#c97f61', '#8fb0c6', '#efdcb8', '#d8b04f'];
// Shop fronts: the words on the sign, the sign's colours and where a visit leads.
// Fronts marked `free` take the names of real WYNKIE shops.
export const FRONTS = [
  { words: 'KIRANA STORE', look: ['#ff5722', '#fff'], goes: 'groceries' },
  { words: 'SWEETS & SNACKS', look: ['#b3123e', '#ffe9b0'], goes: 'restaurants' },
  { words: 'CAMERA ON RENT', look: ['#0b7a55', '#fff'], goes: 'rentals' },
  { words: 'CLOTH HOUSE', look: ['#5a2a82', '#ffe3f1'], goes: 'fashion' },
  { words: 'MOBILE REPAIR', look: ['#143d72', '#fff'], goes: 'services' },
  { words: 'BAKERY', look: ['#7a3e12', '#ffedd0'], goes: 'restaurants', free: 3 },
  { words: 'BOOK SHOP', look: ['#20525c', '#fff'], goes: 'all', free: 1 },
  { words: 'MEDICAL STORE', look: ['#ff5722', '#fff'], goes: 'all', free: 2 },
  { words: 'WYNKIE MAHAL', look: ['#7c3327', '#ffe2a8'], goes: 'all' },
];
const ROW = 138;
function paintSigns(pen, names) {
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  FRONTS.forEach(({ words, look }, i) => {
    pen.fillStyle = look[0];
    pen.fillRect(0, i * ROW, 1024, ROW);
    pen.fillStyle = look[1];
    pen.font = `800 ${ROW * .56}px "Bricolage Grotesque", system-ui, sans-serif`;
    pen.fillText(names[i] ?? words, 512, (i + .54) * ROW, 920);
  });
}
const signAtlas = () => drawing(1024, ROW * FRONTS.length, (pen) => paintSigns(pen, []));
function signGeometry(row, w, h, x, y, z) {
  const geometry = new THREE.PlaneGeometry(w, h);
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (row + 1 - uv.getY(i)) / FRONTS.length);
  geometry.translate(x, y, z);
  return geometry;
}

// ---------- pieces ----------
function arch(w, h) {
  // Pointed Indian arch, open at the bottom.
  const shape = new THREE.Path();
  const spring = h * .6;
  shape.moveTo(-w / 2, 0);
  shape.lineTo(-w / 2, spring);
  shape.quadraticCurveTo(-w / 2, h * .86, 0, h);
  shape.quadraticCurveTo(w / 2, h * .86, w / 2, spring);
  shape.lineTo(w / 2, 0);
  shape.closePath();
  return shape;
}
function arcade(width, height, openings, depth = .7) {
  const wall = new THREE.Shape([[-width / 2, 0], [width / 2, 0], [width / 2, height], [-width / 2, height]].map(([x, y]) => new THREE.Vector2(x, y)));
  for (const { x, y, w, h } of openings) {
    const points = arch(w, h).getPoints(isSimple() ? 4 : 10).map((p) => new THREE.Vector2(p.x + x, p.y + y + .001));
    wall.holes.push(new THREE.Path(points));
  }
  return new THREE.ExtrudeGeometry(wall, { depth, bevelEnabled: true, bevelSize: .05, bevelThickness: .05, bevelSegments: 1, curveSegments: isSimple() ? 4 : 10 });
}
const DOME = [[0, 1.42], [.05, 1.3], [.12, 1.2], [.34, 1.08], [.68, .88], [.94, .58], [1.04, .3], [1, .1], [.92, 0]].map(([x, y]) => new THREE.Vector2(x, y)).reverse();
function dome(kit, r, x, y, z, tint) {
  kit.add(new THREE.LatheGeometry(DOME, isSimple() ? 14 : 28), tint, x, y, z, 0, 0, 0, new THREE.Vector3(r, r, r));
  kit.tube(.035 * r + .02, .05 * r + .02, .5 * r, x, y + 1.55 * r, z, '#d9a441', 8);
  kit.ball(.09 * r + .02, x, y + 1.6 * r, z, '#e7b84d', 1, 1, 1, 10);
}
function pavilion(kit, r, x, y, z, stone, tint) {
  kit.tube(r * 1.25, r * 1.25, .16, x, y + .08, z, stone, 8);
  for (let i = 0; i < 8; i++) kit.tube(.075, .09, r * 1.5, x + Math.cos(i * Math.PI / 4) * r, y + r * .75 + .1, z + Math.sin(i * Math.PI / 4) * r, stone, 8);
  kit.tube(r * 1.5, r * 1.2, .16, x, y + r * 1.5 + .16, z, stone, 8);
  dome(kit, r * 1.02, x, y + r * 1.5 + .24, z, tint);
}

const PRODUCE = ['#e4572e', '#f2a541', '#5fa04e', '#c8d045', '#b5305a', '#f0d35b'];
function crates(kit, x, z, count, step = .62) {
  for (let i = 0; i < count; i++) {
    const cx = x + i * step;
    kit.box(.54, .2, .44, cx, .5, z, '#a9743f', 0, .28);
    kit.box(.5, .36, .34, cx, .2, z - .06, '#8a5c31');
    const tint = PRODUCE[(i + Math.round(Math.abs(x))) % PRODUCE.length];
    for (let k = 0; k < (isSimple() ? 8 : 11); k++) kit.ball(.068, cx - .18 + (k % 4) * .12, .63 + (k > 7 ? .07 : 0) - Math.floor((k % 8) / 4) * .05, z - .08 + Math.floor((k % 8) / 4) * .16, tint, 1, .95, 1, 8);
  }
}
function shelves(kit, x, z, w) {
  for (let level = 0; level < 4; level++) {
    kit.box(w, .05, .34, x, .75 + level * .55, z, '#8b6038');
    const wide = isSimple() ? .4 : .2;
    for (let i = 0; i < Math.floor(w / wide); i++) {
      const h = between(.2, .4);
      if (chance() > .12) kit.box(wide - .06, h, .2, x - w / 2 + .14 + i * wide, .78 + level * .55 + h / 2, z + .03, pick(['#d64545', '#f2b134', '#2f7fb5', '#5a9d4c', '#f3efe6', '#e0743a', '#7a4fa0']));
    }
  }
}

function shop(kit, light, signs, { x, sign, w = 7, floors = 2, awning = ['#ff5722', '#fff3e6'], wall = pick(WALLS), stock = 'shelves' }) {
  const z = -9;
  const h = 3.5 * floors + .3;
  const deep = 7;
  const open = w - 1.3;
  // Shell with a real room inside, so the counter can be seen from the road.
  kit.box(w, h - 3.1, deep, x, 3.1 + (h - 3.1) / 2, z - deep / 2, wall);
  kit.box(.65, 3.1, deep, x - w / 2 + .325, 1.55, z - deep / 2, wall);
  kit.box(.65, 3.1, deep, x + w / 2 - .325, 1.55, z - deep / 2, wall);
  kit.box(open, 3.1, .2, x, 1.55, z - 3.6, '#f3e5cc');
  kit.box(open, .08, 3.7, x, .16, z - 1.8, '#c9b295');
  light.box(open - .4, .1, .22, x, 2.98, z - 1.2, '#fff1cf');
  kit.box(w + .25, .22, .5, x, h + .1, z - .1, '#fbf3e4');
  kit.box(w, .7, .16, x, h + .5, z - .08, wall);
  // Striped cloth awning.
  const stripes = 10;
  for (let i = 0; i < stripes; i++) kit.box(open / stripes, .05, 1.75, x - open / 2 + (i + .5) * open / stripes, 2.93, z + .82, awning[i % 2], 0, .3);
  for (let i = 0; i < stripes; i++) kit.box(open / stripes, .24, .03, x - open / 2 + (i + .5) * open / stripes, 2.56, z + 1.65, awning[i % 2]);
  signs.push(signGeometry(sign, open + .3, (open + .3) / 7.4, x, 3.66, z + .1));
  kit.box(open + .5, .96, .08, x, 3.66, z + .04, '#3b2a22');
  for (let floor = 1; floor < floors; floor++) {
    for (const side of [-1, 1]) {
      const wx = x + side * w * .23;
      const wy = 3.5 * floor + 2.05;
      kit.box(1.5, 1.7, .12, wx, wy, z + .02, '#fbf3e4');
      light.box(1.2, 1.42, .1, wx, wy, z + .06, '#ffd894');
      kit.box(.06, 1.42, .14, wx, wy, z + .08, '#6b4632');
      kit.box(1.2, .06, .14, wx, wy + .2, z + .08, '#6b4632');
      kit.box(1.7, .1, .42, wx, wy + .98, z + .16, '#d9a06c');
    }
    kit.box(w - .4, .1, 1, x, 3.5 * floor + .92, z + .45, '#e7d8bf');
    for (let i = 0; i <= 14; i++) kit.tube(.022, .022, .8, x - w / 2 + .35 + i * (w - .7) / 14, 3.5 * floor + 1.36, z + .9, '#40362f', 6);
    kit.box(w - .5, .06, .07, x, 3.5 * floor + 1.78, z + .9, '#5b463a');
  }
  if (chance() > .35) { kit.tube(.62, .62, 1.05, x + w * .22, h + 1.5, z - 4, '#22252b', 18); kit.tube(.3, .62, .18, x + w * .22, h + 2.1, z - 4, '#22252b', 18); kit.box(1.4, .8, 1.4, x + w * .22, h + .6, z - 4, wall); }
  if (stock === 'shelves') shelves(kit, x, z - 3.3, open - .3);
  if (stock === 'cloth') for (let i = 0; i < 16; i++) kit.box(.2, 1.15, .7, x - open / 2 + .5 + i * (open - 1) / 15, 1.55, z - 2.4, pick(['#c83e4d', '#f4b860', '#2a9d8f', '#6a4c93', '#f7ede2', '#3d5a80']));
}

function palace(kit, light, signs) {
  const [x, z, w, deep] = [9, -12, 33, 13];
  const stone = '#e6b986';
  const trim = '#fff2dc';
  const pink = '#c9643f';
  const ground = [-13, -8.6, -4.3, 4.3, 8.6, 13].map((ax) => ({ x: ax, y: 0, w: 3.1, h: 4.5 }));
  const upper = Array.from({ length: 11 }, (_, i) => ({ x: -13.5 + i * 2.7, y: 7, w: 1.55, h: 2.7 })).filter(({ x: ax }) => Math.abs(ax) > 2.8);
  kit.add(arcade(w, 11, [...ground, ...upper, { x: 0, y: 0, w: 5, h: 6.2 }, { x: 0, y: 7.2, w: 3.6, h: 3 }]), stone, x, 0, z);
  kit.box(w, 11, .4, x, 5.5, z - deep, stone);
  for (const side of [-1, 1]) kit.box(.5, 11, deep, x + side * (w / 2 - .25), 5.5, z - deep / 2, stone);
  kit.box(w, .3, deep, x, 11, z - deep / 2, '#d9bd96');
  kit.box(w, .25, 5, x, 5.75, z - 2.4, stone);
  kit.box(w - 1, 11, .2, x, 5.5, z - 5.6, '#e6c79b');
  kit.box(w, .2, 7, x, .1, z - 2.6, '#cdb592');
  // Raised bands, cornice and battlements.
  for (const [y, h, out] of [[5.35, .22, .3], [6.35, .3, .42], [10.95, .35, .5]]) kit.box(w + .5, h, out, x, y, z + .75 + out / 2, trim);
  for (let i = 0; i < 34; i++) kit.add(new THREE.CylinderGeometry(.01, .3, .7, 4), trim, x - w / 2 + .5 + i * (w - 1) / 33, 11.5, z + .7, 0, Math.PI / 4);
  for (const { x: ax } of [...ground, { x: 0 }]) {
    const s = ax === 0 ? 3.05 : 1.95;
    for (const side of [-1, 1]) { kit.tube(.15, .18, 5, x + ax + side * s, 2.6, z + .92, trim, 12); kit.box(.5, .24, .5, x + ax + side * s, .25, z + .92, pink); kit.box(.46, .2, .46, x + ax + side * s, 5.1, z + .92, pink); }
  }
  // Shops behind the arches.
  const cloth = ['#c7354e', '#f1a33a', '#16796f', '#5b3b8c', '#2b6cb0', '#d9622b'];
  ground.forEach(({ x: ax }, i) => {
    light.box(3.4, .12, .2, x + ax, 4.4, z - 2.2, '#ffe9b8');
    light.box(3.4, 3.3, .08, x + ax, 2.1, z - 5.4, ['#f6c98a', '#f3b27a', '#f8d59c'][i % 3]);
    shelves(kit, x + ax, z - 5, 2.9);
    kit.box(2.8, .95, .7, x + ax, .65, z - 1.6, '#93603a');
    for (let k = 0; k < 7; k++) kit.box(.4, .08, .62, x + ax - 1.2 + k * .4, 4.02 - Math.abs(k - 3) * .03, z + .3, k % 2 ? '#fff1dc' : cloth[i]);
    crates(kit, x + ax - 1, z + 1.55, 3, .68);
  });
  upper.forEach(({ x: ax }) => light.box(1.8, 2.8, .08, x + ax, 8.4, z - .9, '#ffcf87'));
  light.box(4, 3.2, .08, x, 8.7, z - .9, '#ffd694');
  light.box(4.8, 5.8, .08, x, 3, z - 5.3, '#ffdc9c');
  // Balcony over the main gate.
  kit.box(6.6, .22, 1.7, x, 6.75, z + 1.5, trim);
  for (let i = 0; i < 18; i++) kit.tube(.05, .07, .7, x - 3.1 + i * 6.2 / 17, 7.2, z + 2.25, trim, 8);
  kit.box(6.6, .12, .2, x, 7.6, z + 2.25, trim);
  signs.push(signGeometry(8, 7.4, 1, x, 6.06, z + 1.28));
  // Domes and corner towers.
  kit.tube(4, 4.2, 1.6, x, 11.9, z - 5, stone, 28);
  kit.tube(4.3, 4.3, .25, x, 12.7, z - 5, trim, 28);
  dome(kit, 3.9, x, 12.8, z - 5, '#f7e8cf');
  for (const side of [-1, 1]) {
    const tx = x + side * (w / 2 + .3);
    kit.tube(1.75, 1.95, 12, tx, 6, z - .3, stone, 8);
    for (const y of [5.35, 11.9]) kit.tube(2.1, 2, .3, tx, y, z - .3, trim, 8);
    for (const y of [2.4, 8.2]) light.box(.9, 1.8, .1, tx, y, z + 1.42, '#ffcf87');
    pavilion(kit, 1.45, tx, 12, z - .3, trim, pink);
    pavilion(kit, 1.05, x + side * 8, 11.1, z - 1, trim, pink);
  }
  for (let i = 0; i < 5; i++) kit.box(8 + i * .7, .12, .5, x, .5 - i * .1, z + 1.2 + i * .42, '#dcc6a3');
}

function tree(kit, x, z, size = 1, far = false) {
  far ||= isSimple();
  kit.tube(.11 * size, .19 * size, 2.3 * size, x, 1.15 * size, z, '#6f4e37', 8, between(-.05, .05), between(-.05, .05));
  for (let i = 0; i < (far ? 4 : 7); i++) {
    const a = i * 2.4;
    const r = i ? between(.55, 1.05) * size : 0;
    kit.add(new THREE.IcosahedronGeometry(between(.72, 1.05) * size * (far ? 1.2 : 1), far ? 0 : 1), pick(['#4f8a3c', '#5c9a45', '#3f7736', '#6aa84f']), x + Math.cos(a) * r, (2.75 + between(-.3, .65)) * size, z + Math.sin(a) * r, between(0, 3), between(0, 3));
  }
}
function lampPost(kit, light, x, z, side) {
  kit.tube(.05, .08, 5.4, x, 2.7, z, '#3a4048', 10);
  kit.box(.07, .07, 1.3, x, 5.35, z + side * .6, '#3a4048');
  light.box(.2, .07, .5, x, 5.28, z + side * 1.1, '#fff0c9');
}
function auto(shine, x, z, yaw) {
  shine.at(x, z, yaw, (k) => {
    k.soft(1.3, .62, 1.9, 0, .72, -.35, '#1f8a4c', .12);
    k.soft(1.22, .5, .62, 0, .68, .86, '#1f8a4c', .2);
    k.soft(1.36, .16, 2.15, 0, 1.78, -.2, '#f5c518', .08);
    k.box(.05, .8, .05, -.6, 1.38, .7, '#222'); k.box(.05, .8, .05, .6, 1.38, .7, '#222');
    k.soft(1.3, .75, .1, 0, 1.4, -1.22, '#f5c518', .04);
    k.box(1.1, .58, .03, 0, 1.4, .78, '#a9c4d4', 0, -.16);
    k.soft(1.1, .5, .16, 0, 1.2, -.75, '#26282e', .05);
    k.ball(.1, 0, .82, 1.18, '#fff6da');
    for (const [wx, wz] of [[-.6, -.85], [.6, -.85], [0, .95]]) k.add(new THREE.TorusGeometry(.2, .075, isSimple() ? 4 : 8, isSimple() ? 10 : 20), '#17181b', wx, .27, wz, 0, Math.PI / 2);
  });
}
function cart(kit, x, z, yaw, tint) {
  kit.at(x, z, yaw, (k) => {
    k.box(1.9, .1, 1.05, 0, .82, 0, '#99683a');
    for (const s of [-1, 1]) { k.box(1.9, .14, .05, 0, .93, s * .52, '#7c5029'); k.add(new THREE.TorusGeometry(.32, .04, isSimple() ? 3 : 8, isSimple() ? 10 : 22), '#26282c', .55 * s, .36, .56); k.add(new THREE.TorusGeometry(.32, .04, isSimple() ? 3 : 8, isSimple() ? 10 : 22), '#26282c', .55 * s, .36, -.56); }
    for (const [px, pz] of [[-.88, -.46], [.88, -.46], [-.88, .46], [.88, .46]]) k.tube(.02, .02, 1.35, px, 1.5, pz, '#6b4a2f', 6);
    for (let i = 0; i < 6; i++) k.box(.36, .05, 1.35, -.9 + i * .36, 2.18, 0, i % 2 ? '#fff4e4' : tint);
    for (let i = 0; i < 30; i++) k.ball(.085, -.75 + (i % 10) * .165, .95 + (i > 19 ? .08 : 0), -.25 + Math.floor((i % 20) / 10) * .3 + (i > 19 ? .15 : 0), i % 10 < 5 ? '#f28c28' : '#d8342b', 1, 1, 1, 8);
  });
}

function home(kit, light, { x, z, facing, wall, floors = 2, w = 9, porch = false }) {
  kit.at(x, z, facing, (k) => {
    light.at(x, z, facing, (l) => {
      const h = 3.2 * floors;
      const deep = 9;
      k.box(w, h, deep, 0, h / 2, -deep / 2, wall);
      k.box(w + .5, .22, deep + .5, 0, h + .08, -deep / 2, '#fbf4e6');
      k.box(w, .75, .14, 0, h + .5, -.08, wall);
      k.box(w * .42, h * .92, .1, -w * .27, h * .47, .02, '#fbf4e6');
      k.box(1.25, 2.3, .1, w * .16, 1.32, .06, '#6d3f22');
      k.box(1.5, 2.45, .08, w * .16, 1.38, .03, '#fff6e6');
      k.ball(.045, w * .16 + .45, 1.3, .13, '#e3b04b');
      for (let floor = 0; floor < floors; floor++) {
        const y = floor * 3.2 + 1.75;
        l.box(1.75, 1.35, .08, -w * .27, y, .08, '#ffdc9a');
        k.box(1.95, .1, .4, -w * .27, y + .8, .2, '#cf7f52');
        k.box(.06, 1.35, .12, -w * .27, y, .1, '#5e4030');
        if (floor) l.box(1.2, 1.35, .08, w * .2, y, .06, '#ffd48b');
      }
      if (floors > 1) {
        k.box(w * .56, .14, 1.35, w * .2, 3.25, .68, '#efe2cb');
        for (let i = 0; i <= 12; i++) k.tube(.02, .02, .85, w * .2 - w * .27 + i * w * .54 / 12, 3.75, 1.3, '#4a3c34', 6);
        k.box(w * .56, .06, .07, w * .2, 4.18, 1.3, '#6b4a35');
        for (let i = 0; i < 4; i++) { k.tube(.13, .1, .22, w * .02 + i * .8, 3.45, 1.05, '#b65a33', 10); k.ball(.2, w * .02 + i * .8, 3.72, 1.05, '#5c9a45', 1, .9, 1, 8); }
      }
      if (porch) {
        k.box(3.2, .16, 2.6, w * .16, .08, 1.3, '#d8c3a3');
        k.box(2.2, .08, .5, w * .16, .04, 2.75, '#cbb391');
        k.box(1, .03, .6, w * .16, .175, .75, '#a8402d');
        for (const s of [-1, 1]) {
          k.tube(.2, .15, .34, w * .16 + s * 1.3, .33, 2.2, '#b65a33', 12);
          for (let i = 0; i < 5; i++) k.ball(.17, w * .16 + s * 1.3 + Math.cos(i * 1.3) * .13, .68 + (i % 2) * .12, 2.2 + Math.sin(i * 1.3) * .13, i % 2 ? '#5c9a45' : '#467f38', 1, 1, 1, 8);
          k.ball(.06, w * .16 + s * 1.3, .92, 2.28, '#e8386d', 1, 1, 1, 8);
        }
        l.ball(.11, w * .16, 2.86, .5, '#ffe7b0');
      }
      k.tube(.55, .55, .95, w * .25, h + .95, -deep * .6, '#22252b', 16);
      k.box(1.3, .5, 1.3, w * .25, h + .25, -deep * .6, wall);
    });
  });
}

function paving(tint, line) {
  const map = drawing(256, 256, (pen) => {
    pen.fillStyle = tint;
    pen.fillRect(0, 0, 256, 256);
    pen.strokeStyle = line;
    pen.lineWidth = 3;
    for (let i = 0; i <= 4; i++) { pen.beginPath(); pen.moveTo(0, i * 64); pen.lineTo(256, i * 64); pen.stroke(); for (let k = 0; k < 4; k++) { pen.beginPath(); pen.moveTo(k * 64 + (i % 2) * 32, i * 64); pen.lineTo(k * 64 + (i % 2) * 32, i * 64 + 64); pen.stroke(); } }
  });
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}
function floor(scene, w, d, x, y, z, material) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, y, z);
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

// Lets the page answer touches between two parts of the build.
const breathe = () => quiet();

export async function buildWorld(scene, aerial) {
  const kit = new Kit();
  const shine = new Kit();
  const light = new Kit();
  const signs = [];

  // ---------- ground ----------
  // The satellite picture of the city carries on around the market, so the dive never changes worlds.
  const soil = new THREE.MeshLambertMaterial({ color: '#cdbd9b', map: aerial });
  floor(scene, 1500, 1500, 0, -.06, 0, soil);
  const road = new THREE.MeshLambertMaterial({ color: '#4c4f57' });
  floor(scene, 260, 8.4, 0, 0, 0, road);
  floor(scene, 7.4, 110, 36, .004, 58, road);
  const tiles = paving('#dccbb0', '#c4b092');
  tiles.repeat.set(60, 2.2);
  floor(scene, 240, 8.6, 0, .02, -8.4, new THREE.MeshLambertMaterial({ map: tiles }));
  const square = paving('#e2cfb2', '#ba9470');
  square.repeat.set(17, 7);
  floor(scene, 68, 28, -3, .02, 19, new THREE.MeshLambertMaterial({ map: square }));
  for (const z of [-4.25, 4.25]) for (let i = -60; i < 60; i++) if (!(z > 0 && i * 2 > 30 && i * 2 < 41)) kit.box(1.94, .16, .22, i * 2 + 1, .06, z, i % 2 ? '#efe9dd' : '#3b3e45');
  for (const x of [32.2, 39.8]) for (let i = 0; i < 48; i++) kit.box(.2, .14, 1.94, x, .05, 5.6 + i * 2, '#d9cfbd');
  for (let i = -30; i < 30; i++) kit.box(1.9, .012, .13, i * 4 + 1, .012, 0, '#f1ede3');
  for (let i = 0; i < 24; i++) kit.box(.13, .012, 1.9, 36, .016, 8 + i * 4, '#f1ede3');
  for (let i = 0; i < 8; i++) kit.box(2.6, .012, .5, -8, .014, -3.5 + i, '#f4f0e6');

  // Grass verges, garden beds and a paved path to the customer's door.
  const grass = new THREE.MeshLambertMaterial({ color: '#7fa653' });
  floor(scene, 5, 96, 42.4, .03, 58, grass);
  floor(scene, 3.2, 74, 30.6, .03, 72, grass);
  floor(scene, 125, 7, -34, .01, 37, grass);
  const slabs = paving('#dcc6a4', '#b99c78');
  slabs.repeat.set(3, 2);
  floor(scene, 5.6, 3.4, 42.4, .045, 40, new THREE.MeshLambertMaterial({ map: slabs }));
  for (let i = 0; i < 64; i++) {
    const z = 13 + i * 1.35;
    if (Math.abs(z - 40) < 2.4) continue;
    kit.ball(between(.24, .36), 40.5, .24, z, pick(['#4c8a3d', '#5b9a47', '#3f7a35']), 1, .85, 1.2, 8);
    if (i % 2) kit.ball(.07, 40.42, .52, z + between(-.2, .2), pick(['#e8386d', '#f7c948', '#ffffff', '#f2743f']), 1, 1, 1, 6);
  }

  await breathe();
  // ---------- shops ----------
  palace(kit, light, signs);
  await breathe();
  shop(kit, light, signs, { x: PLACES.shop.x, sign: 0, wall: '#f0dcbb', stock: 'shelves' });
  shop(kit, light, signs, { x: -23.4, sign: 1, awning: ['#b3123e', '#fff0d9'], floors: 3 });
  await breathe();
  shop(kit, light, signs, { x: -30.8, sign: 3, awning: ['#5a2a82', '#f7e4ff'], stock: 'cloth' });
  await breathe();
  shop(kit, light, signs, { x: -38.2, sign: 2, awning: ['#0b7a55', '#effff6'], floors: 3 });
  await breathe();
  shop(kit, light, signs, { x: -45.6, sign: 5, awning: ['#a65a1f', '#fff0d9'] });
  await breathe();
  shop(kit, light, signs, { x: 33.4, sign: 4, awning: ['#143d72', '#e8f1ff'] });
  await breathe();
  shop(kit, light, signs, { x: 40.8, sign: 6, awning: ['#20525c', '#e8fbff'], floors: 3 });
  await breathe();
  shop(kit, light, signs, { x: 48.2, sign: 7, awning: ['#ff5722', '#fff3e6'] });
  await breathe();
  await breathe();
  // The counter in our shop, crates outside every shop.
  const sx = PLACES.shop.x;
  kit.soft(3, .92, .62, sx, .5, -8.15, '#8a5630', .04);
  kit.soft(3.15, .07, .78, sx, .985, -8.15, '#e9d6b6', .02);
  kit.box(2.8, .1, .03, sx, .62, -7.83, '#ff5722');
  kit.tube(.13, .13, .2, sx + 1.15, 1.12, -8.2, '#b7d3dd', 14); kit.tube(.13, .13, .2, sx + 1.42, 1.12, -8.2, '#f0c27a', 14);
  crates(kit, sx + 1.95, -7.55, 2);
  crates(kit, sx - 2.7, -7.55, 2);
  for (const x of [-26, -41, -48, 31.4, 46.6]) crates(kit, x, -7.5, 3);

  // ---------- square ----------
  kit.tube(3.4, 3.6, .5, -6, .25, 19, '#e8d8bb', 32);
  shine.tube(3.05, 3.05, .06, -6, .5, 19, '#6fb6cf', 32);
  kit.tube(.35, .6, 1.5, -6, 1, 19, '#f2e3c8', 16);
  kit.tube(1.4, .5, .3, -6, 1.8, 19, '#f2e3c8', 24);
  shine.tube(1.25, 1.25, .05, -6, 1.96, 19, '#7fc3da', 24);
  kit.tube(.13, .22, .9, -6, 2.3, 19, '#f2e3c8', 12);
  kit.ball(.24, -6, 2.85, 19, '#e7b84d');
  for (const [x, z] of [[-22, 10], [-22, 26], [-14, 29], [4, 29], [14, 26], [14, 10], [22, 20], [-31, 14], [-31, 27], [24, 29]]) { kit.tube(1.15, 1.25, .38, x, .19, z, '#c98f63', 20); tree(kit, x, z, between(1.15, 1.5)); }
  for (const [x, z, yaw] of [[-14, 12.5, 0], [2, 12.5, 0], [-14, 25.5, 0], [2, 25.5, 0]]) kit.at(x, z, yaw, (k) => { k.soft(1.9, .09, .5, 0, .48, 0, '#a86d3d', .03); k.soft(1.9, .42, .07, 0, .82, -.24, '#a86d3d', .03); for (const s of [-.75, .75]) k.box(.07, .48, .44, s, .24, 0, '#33363d'); });
  cart(kit, 20, 8.4, .1, '#e4572e');
  cart(kit, -27, 8.2, -.08, '#1f8a70');
  cart(kit, 11.5, 15.5, .5, '#f2a541');
  auto(shine, -30, 2.7, -Math.PI / 2);
  auto(shine, 17, 2.8, -Math.PI / 2);
  auto(shine, 33.6, 24, 0);

  await breathe();
  // ---------- homes ----------
  home(kit, light, { x: 46, z: 38.6, facing: -Math.PI / 2, wall: '#f0c98f', porch: true });
  const more = ['#a9cbbd', '#e29f76', '#c3d0dd', '#e9c672', '#d99f96', '#9fbdd2'];
  [14, 26, 51, 63, 76, 89].forEach((z, i) => home(kit, light, { x: 44.4, z, facing: -Math.PI / 2, wall: more[i], floors: i % 3 ? 2 : 3, w: 10 }));
  [40, 52, 64, 77, 90].forEach((z, i) => home(kit, light, { x: 29.6, z, facing: Math.PI / 2, wall: more[(i + 3) % 6], floors: i % 2 ? 3 : 2, w: 10 }));
  for (const z of [20, 32, 45.4, 57, 70]) tree(kit, 41.6, z, between(.85, 1.1));
  for (const z of [46, 58, 71]) tree(kit, 31, z, between(.8, 1));

  await breathe();
  // ---------- the rest of the town ----------
  const town = (x, z) => {
    const h = pick([3.4, 6.6, 6.6, 9.8]);
    const [w, d] = [between(7, 10.5), between(7, 10.5)];
    const wall = pick(WALLS);
    kit.box(w, h, d, x, h / 2, z, wall);
    kit.box(w + .3, .2, d + .3, x, h + .1, z, '#f6ecd9');
    if (chance() > .4) kit.tube(.55, .55, 1, x + between(-2, 2), h + .8, z + between(-2, 2), '#22252b', 12);
    for (let y = 1.8; y < h; y += 3.2) for (const s of [-1, 1]) { light.box(1.2, 1.2, .08, x + s * w * .24, y, z + d / 2 + .02, '#ffd28a'); light.box(.08, 1.2, 1.2, x - w / 2 - .02, y, z + s * d * .24, '#ffd28a'); }
  };
  for (let x = -92; x <= 100; x += 12.5) for (let z = -88; z <= -34; z += 13.5) town(x + between(-1.2, 1.2), z + between(-1.2, 1.2));
  for (let x = -92; x <= -56; x += 12) town(x, -15);
  for (let x = 58; x <= 100; x += 12) town(x, -15);
  for (let x = -92; x <= 16; x += 12.5) for (let z = 42; z <= 96; z += 13.5) town(x + between(-1, 1), z + between(-1, 1));
  for (let x = 62; x <= 100; x += 12.5) for (let z = 12; z <= 96; z += 13) town(x, z);
  for (let x = -92; x <= -44; x += 12.5) for (let z = 11; z <= 30; z += 13) town(x, z);
  for (let i = 0; i < 46; i++) { const x = between(-95, 105); const z = pick([-28, 36.5, 103, -96]); tree(kit, x, z + between(-1.5, 1.5), between(1, 1.6), true); }
  for (const x of [-50, -34, -20, 27.5, 55]) lampPost(kit, light, x, -5, 1);
  for (const x of [-42, -10, 22]) lampPost(kit, light, x, 5, -1);
  // Strings of lights over the square and the road.
  for (const [ax, az, bx, bz] of [[-20, -5, -10, 5], [-10, 5, 27.5, -5], [-34, -5, -42, 5], [-10, 5, -6, 19], [22, 5, -6, 19]]) {
    for (let i = 0; i <= 22; i++) {
      const t = i / 22;
      light.ball(.075, ax + (bx - ax) * t, 5.4 - Math.sin(t * Math.PI) * 1.05, az + (bz - az) * t, '#ffe2a0', 1, 1, 1, 6);
    }
  }

  await breathe();
  // ---------- put it together ----------
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const signFace = new THREE.MeshLambertMaterial({ map: signAtlas(), emissive: '#ffffff', emissiveIntensity: 0 });
  signFace.emissiveMap = signFace.map;
  for (const geometry of signs) scene.add(new THREE.Mesh(geometry, signFace));

  // People who are just out shopping.
  for (const who of [
    { x: -3, z: -7.4, yaw: 2.9, top: '#d64550', legs: '#2f3a4f', look: 'bun', kurta: true }, { x: -2.2, z: -7.6, yaw: 3.4, top: '#3e7cb1', legs: '#4a3b32' },
    { x: 14.5, z: -7.2, yaw: 3.1, top: '#f2a541', legs: '#f0e6d6', look: 'pagri', cloth: '#1d6fa5', kurta: true }, { x: 21, z: -6.6, yaw: -1.4, top: '#7a4fa0', legs: '#2d3142', look: 'bun', kurta: true },
    { x: 20, z: 9.8, yaw: Math.PI, top: '#efe6d8', legs: '#5b4a3c', look: 'pagri', cloth: '#c0392b' }, { x: -12, z: 14, yaw: .6, top: '#2a9d8f', legs: '#30343f' },
    { x: -11.2, z: 14.6, yaw: -2.4, top: '#e76f51', legs: '#26282e', look: 'bun', kurta: true }, { x: -29.5, z: -6.8, yaw: 3, top: '#4a7c59', legs: '#2f2f36' },
    { x: 5, z: 21, yaw: 1.2, top: '#c8553d', legs: '#36454f' }, { x: 11, z: 17, yaw: 2.6, top: '#457b9d', legs: '#5b4a3c' },
  ].slice(0, isSimple() ? 5 : 10)) {
    const figure = person({ ...who, skin: pick(['#b97a56', '#a5673f', '#c68e63', '#8f5a3a']) });
    figure.root.position.set(who.x, .02, who.z);
    figure.root.rotation.y = who.yaw;
    pose(figure, POSES.stand);
    kit.still(figure.root);
  }
  await breathe();
  scene.add(...await kit.blocks(painted, {}, breathe), ...await shine.blocks(glossy, {}, breathe), ...await light.blocks(glow, { cast: false, receive: false }, breathe));
  // What can be pointed at: every shop front, and the homes that may stand in the way.
  const box = (x, z, w, h, d) => new THREE.Box3(new THREE.Vector3(x - w / 2, 0, z - d / 2), new THREE.Vector3(x + w / 2, h, z + d / 2));
  const at = [[-16, 0], [-23.4, 1], [-38.2, 2], [-30.8, 3], [33.4, 4], [-45.6, 5], [40.8, 6], [48.2, 7]];
  const fronts = at.map(([x, front]) => ({ front, box: box(x, -11.5, 7.2, 7.4, 8), top: new THREE.Vector3(x, 3.1, -7.4) }));
  fronts.push({ front: 8, box: box(9, -17, 34, 13, 14), top: new THREE.Vector3(9, 5.4, -10.5) });
  const walls = [box(49, 52, 9.2, 8, 90), box(25, 65, 9.2, 8, 62)];
  const rename = (names) => { paintSigns(signFace.map.image.getContext('2d'), names); signFace.map.needsUpdate = true; };
  return { glow, signFace, soil, fronts, walls, rename };
}
