// Phones land on a street map with a pin for each shop. While the page scrolls, the map
// follows the globe's camera, so the satellite picture turns into the map in place.
import { JALANDHAR, ramp } from '../journey/camera.js';
import { liveShops } from '../journey/shops.js';
import { fit, fromCamera, TILE, tilesFor, toBox, toWorld, zoomAt } from './view.js';

const root = document.documentElement;
const area = document.querySelector('.map-area');
const box = area.querySelector('#shop-map');
const ground = box.querySelector('.map-ground');
const pinLayer = box.querySelector('.map-pins');
const pop = box.querySelector('.map-pop');
const note = document.querySelector('#map-note');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let width = box.clientWidth;
let height = box.clientHeight;
let view = { ...toWorld(JALANDHAR), zoom: 12 };
let pins = [];
let chosen = null;
let touched = false;
// mine: where the visitor left the map. end: where the flight lands.
let mine = null;
let end = null;
let open = false;
let alpha = -1;
let base = null;
let frame = 0;
let flight = 0;
const tiles = new Map();

function addTile({ x, y, z }) {
  const image = new Image(TILE, TILE);
  const tile = { x, y, z, image, done: false };
  const finish = () => { tile.done = true; redraw(); };
  image.alt = '';
  image.draggable = false;
  image.decoding = 'async';
  image.src = `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
  image.decode().then(() => { image.classList.add('is-in'); finish(); }, finish);
  ground.append(image);
  tiles.set(`${z}/${x}/${y}`, tile);
}

function draw() {
  frame = 0;
  if (!flight) {
    const wanted = new Map((mine || open ? tilesFor(view, width, height) : tilesFor(end ?? view, width * 1.5, height * 1.5)).map((tile) => [`${tile.z}/${tile.x}/${tile.y}`, tile]));
    for (const [key, tile] of wanted) if (!tiles.has(key)) addTile(tile);
    const ready = [...wanted.keys()].every((key) => tiles.get(key).done);
    const level = Math.round((mine || open ? view : end ?? view).zoom);
    // The last zoom level stays underneath until the new one has loaded.
    for (const [key, tile] of tiles) {
      if (wanted.has(key) || (tile.z !== level && !ready)) continue;
      tile.image.remove();
      tiles.delete(key);
    }
  }
  // The pictures stay put on one sheet and the sheet moves: far less work than moving each of them.
  const home = mine || open ? view : end ?? view;
  if (!base || Math.round(base.zoom) !== Math.round(home.zoom) || Math.hypot(home.x - base.x, home.y - base.y) * 2 ** base.zoom > 6) {
    base = { ...home };
    for (const tile of tiles.values()) tile.placed = false;
  }
  for (const tile of tiles.values()) {
    if (tile.placed) continue;
    const { x, y, z, image } = tile;
    const at = toBox({ x: x / 2 ** z, y: y / 2 ** z }, base, width, height);
    image.style.zIndex = z === Math.round(base.zoom) ? 1 : 0;
    image.style.transform = `translate(${at.x.toFixed(2)}px, ${at.y.toFixed(2)}px) scale(${(2 ** (base.zoom - z)).toFixed(5)})`;
    tile.placed = true;
  }
  const grow = 2 ** (view.zoom - base.zoom);
  const size = TILE * 2 ** base.zoom;
  const slide = (key, length) => (length / 2 + grow * ((base[key] - view[key]) * size - length / 2)).toFixed(2);
  ground.style.transform = `translate(${slide('x', width)}px, ${slide('y', height)}px) scale(${grow.toFixed(5)})`;
  for (const pin of pins) {
    const at = toBox(pin.point, view, width, height);
    pin.element.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    if (pin !== chosen) continue;
    const half = pop.offsetWidth / 2;
    pop.style.transform = `translate(${(Math.min(width - half - 8, Math.max(half + 8, at.x)) - half).toFixed(1)}px, ${(at.y - 58 - pop.offsetHeight).toFixed(1)}px)`;
  }
}
const redraw = () => { frame ||= requestAnimationFrame(draw); };

function stop() { cancelAnimationFrame(flight); flight = 0; }
function fly(to, time = 380) {
  stop();
  const from = view;
  const far = toBox(to, from, width, height);
  // A long way off there would be nothing to see on the way, so go there directly.
  if (calm.matches || Math.hypot(far.x - width / 2, far.y - height / 2) > height * 2) { view = to; redraw(); return; }
  let begin;
  const step = (now) => {
    begin ??= now;
    const t = Math.min(1, (now - begin) / time);
    const eased = 1 - (1 - t) ** 3;
    view = Object.fromEntries(['x', 'y', 'zoom'].map((key) => [key, from[key] + (to[key] - from[key]) * eased]));
    flight = t < 1 ? requestAnimationFrame(step) : 0;
    draw();
  };
  flight = requestAnimationFrame(step);
}

// ---------- shops ----------
function choose(pin) {
  chosen = pin;
  for (const { element } of pins) element.setAttribute('aria-pressed', String(element === pin?.element));
  pop.hidden = !pin;
  if (pin) {
    pop.textContent = pin.shop.name;
    pop.href = pin.shop.href;
  }
  redraw();
}

const near = (a, b) => {
  const [one, two] = [a, b].map(({ point }) => toBox(point, view, width, height));
  return Math.hypot(one.x - two.x, one.y - two.y) < 12;
};
function addPin(shop, place) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'map-pin';
  element.setAttribute('aria-pressed', 'false');
  element.innerHTML = '<svg viewBox="0 0 40 50" aria-hidden="true"><path class="pin-body" d="M20 49C12 38 2 30 2 19a18 18 0 0 1 36 0c0 11-10 19-18 30Z"/><path class="pin-shop" d="M11 17l2-6h14l2 6m-18 0a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0m-16 4v7h14v-7"/></svg>';
  element.setAttribute('aria-label', shop.name);
  const pin = { shop, place, element, point: toWorld(place) };
  element.addEventListener('click', () => {
    touched = true;
    // Shops in one building share a spot, so each tap there moves on to the next one.
    const stack = pins.filter((other) => near(other, pin));
    choose(stack[(stack.indexOf(chosen) + 1) % stack.length] ?? pin);
  });
  element.addEventListener('pointerenter', (event) => { if (event.pointerType === 'mouse') choose(pin); });
  pinLayer.append(element);
  return pin;
}

function showAll(time) {
  fly(fit([toWorld(JALANDHAR), ...pins.map(({ point }) => point)], width, height, { closest: end?.zoom ?? 12 }), time);
}
// After landing on the city, ease back only if a shop would be out of sight.
function reveal() {
  if (!open || touched) return;
  const hidden = pins.some(({ point }) => {
    const { x, y } = toBox(point, view, width, height);
    return x < 30 || y < 130 || x > width - 30 || y > height - 120;
  });
  if (hidden) showAll(1100);
}

// ---------- the flight ----------
function setOpen(value) {
  if (open === value) return;
  open = value;
  area.classList.toggle('is-open', open);
  root.classList.toggle('map-open', open);
  area.inert = !open;
  if (!open) { stop(); choose(null); fingers.clear(); }
}
export function follow(camera, progress, last) {
  end = fromCamera(last, height);
  const seen = ramp(progress, .88, .96);
  // Painted while still see-through, so there is no pause when it fades in.
  area.classList.toggle('is-near', progress > .5);
  if (seen !== alpha) {
    alpha = seen;
    area.style.opacity = seen;
  }
  // Fetch the map pictures on the way down, not for people who never scroll.
  if (progress < .35 && !mine) return;
  if (progress >= 1) {
    if (open) return;
    view = mine ?? end;
    setOpen(true);
    reveal();
  } else {
    if (open) { mine = view; setOpen(false); }
    view = fromCamera(camera, height);
    // Coming back up, the map glides from where the visitor left it to the camera's path.
    if (mine) {
      const share = ramp(progress, .88, 1);
      for (const key of ['x', 'y', 'zoom']) view[key] += (mine[key] - end[key]) * share;
    }
  }
  if (seen || !tiles.size) draw();
}
// Without the globe the map simply sits under the headline.
export function still() {
  area.style.cssText = '';
  end = null;
  setOpen(true);
  resize();
  showAll();
}

// ---------- touch ----------
// One finger scrolls the page as usual; sideways drags and two fingers move the map.
const fingers = new Map();
const spot = (event) => {
  const { left, top } = box.getBoundingClientRect();
  return { x: event.clientX - left, y: event.clientY - top };
};
const grip = () => {
  const [a, b = a] = [...fingers.values()];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.hypot(a.x - b.x, a.y - b.y) };
};
box.addEventListener('pointerdown', (event) => {
  if (!open || event.target.closest('a, .map-buttons')) return;
  stop();
  if (!event.target.closest('.map-pin')) choose(null);
  fingers.set(event.pointerId, spot(event));
});
addEventListener('pointermove', (event) => {
  if (!fingers.has(event.pointerId)) return;
  const before = grip();
  fingers.set(event.pointerId, spot(event));
  const now = grip();
  const size = TILE * 2 ** view.zoom;
  view = { ...view, x: view.x - (now.x - before.x) / size, y: view.y - (now.y - before.y) / size };
  if (before.gap > 10 && now.gap > 10) view = zoomAt(view, view.zoom + Math.log2(now.gap / before.gap), now, width, height);
  touched = true;
  redraw();
});
for (const name of ['pointerup', 'pointercancel']) addEventListener(name, (event) => fingers.delete(event.pointerId));

box.querySelector('.map-buttons').addEventListener('click', (event) => {
  const action = event.target.closest('button')?.dataset.map;
  if (!action) return;
  touched = true;
  if (action === 'all') { choose(null); showAll(600); return; }
  fly(zoomAt(view, Math.round(view.zoom) + (action === 'in' ? 1 : -1), { x: width / 2, y: height / 2 }, width, height));
});
addEventListener('keydown', (event) => { if (event.key === 'Escape') choose(null); });

// Older browsers scroll the box itself to reach a pin that has the focus.
box.addEventListener('scroll', () => box.scrollTo(0, 0));

// ---------- start ----------
function resize() {
  width = box.clientWidth;
  height = box.clientHeight;
  base = null;
  if (open) redraw();
}
area.inert = true;
new ResizeObserver(resize).observe(box);
liveShops().then((shops) => {
  pins = shops.flatMap((shop) => shop.places.map((place) => addPin(shop, place)));
  note.textContent = pins.length ? 'Tap a pin to see its name.' : 'Shops will show here as they join.';
  redraw();
  reveal();
}).catch(() => { note.textContent = 'We could not load the shops. Please try again in a little while.'; });
