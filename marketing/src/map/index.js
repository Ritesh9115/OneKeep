// Phones get a plain street map with a pin for each shop, in place of the 3D animation.
import { JALANDHAR } from '../journey/camera.js';
import { liveShops } from '../journey/shops.js';
import { fit, TILE, tilesFor, toBox, toWorld, zoomAt } from './view.js';

const box = document.querySelector('#shop-map');
const ground = box.querySelector('.map-ground');
const pinLayer = box.querySelector('.map-pins');
const card = box.querySelector('.map-card');
const note = document.querySelector('#map-note');
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let width = box.clientWidth;
let height = box.clientHeight;
let view = { ...toWorld(JALANDHAR), zoom: 12 };
let pins = [];
let chosen = null;
let touched = false;
let frame = 0;
let flight = 0;
const tiles = new Map();

function addTile({ x, y, z }) {
  const image = new Image(TILE, TILE);
  const tile = { x, y, z, image, done: false };
  const finish = () => { tile.done = true; redraw(); };
  image.alt = '';
  image.draggable = false;
  image.addEventListener('load', () => { image.classList.add('is-in'); finish(); });
  image.addEventListener('error', finish);
  image.src = `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
  ground.append(image);
  tiles.set(`${z}/${x}/${y}`, tile);
}

function draw() {
  frame = 0;
  if (!flight) {
    const wanted = new Map(tilesFor(view, width, height).map((tile) => [`${tile.z}/${tile.x}/${tile.y}`, tile]));
    for (const [key, tile] of wanted) if (!tiles.has(key)) addTile(tile);
    const ready = [...wanted.keys()].every((key) => tiles.get(key).done);
    const level = Math.round(view.zoom);
    // The last zoom level stays underneath until the new one has loaded.
    for (const [key, tile] of tiles) {
      if (wanted.has(key) || (tile.z !== level && !ready)) continue;
      tile.image.remove();
      tiles.delete(key);
    }
  }
  for (const { x, y, z, image } of tiles.values()) {
    const at = toBox({ x: x / 2 ** z, y: y / 2 ** z }, view, width, height);
    image.style.zIndex = z === Math.round(view.zoom) ? 1 : 0;
    image.style.transform = `translate(${at.x.toFixed(2)}px, ${at.y.toFixed(2)}px) scale(${(2 ** (view.zoom - z)).toFixed(5)})`;
  }
  // A name is shown only where it does not cover another shop's name.
  const named = [];
  for (const pin of [...pins].sort((a, b) => (b === chosen) - (a === chosen))) {
    const at = toBox(pin.point, view, width, height);
    pin.element.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    const free = named.every((other) => Math.abs(other.x - at.x) > 120 || Math.abs(other.y - at.y) > 30);
    pin.element.classList.toggle('is-named', free);
    if (free) named.push(at);
  }
}
const redraw = () => { frame ||= requestAnimationFrame(draw); };

function stop() { cancelAnimationFrame(flight); flight = 0; }
function fly(to) {
  stop();
  const from = view;
  const far = toBox(to, from, width, height);
  // A long way off there would be nothing to see on the way, so go there directly.
  if (calm.matches || Math.hypot(far.x - width / 2, far.y - height / 2) > height * 2) { view = to; redraw(); return; }
  let begin;
  const step = (now) => {
    begin ??= now;
    const t = Math.min(1, (now - begin) / 380);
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
  card.hidden = !pin;
  box.classList.toggle('has-card', Boolean(pin));
  if (pin) {
    card.querySelector('.card-name').textContent = pin.shop.name;
    card.querySelector('.card-text').textContent = pin.place.text || pin.shop.text;
    card.querySelector('a').href = pin.shop.href;
    // Centre the pin in the part of the map the card leaves free.
    const zoom = Math.max(view.zoom, 15);
    fly({ x: pin.point.x, y: pin.point.y + card.offsetHeight / 2 / (TILE * 2 ** zoom), zoom });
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
  element.innerHTML = '<svg viewBox="0 0 40 50" aria-hidden="true"><path class="pin-body" d="M20 49C12 38 2 30 2 19a18 18 0 0 1 36 0c0 11-10 19-18 30Z"/><path class="pin-shop" d="M11 17l2-6h14l2 6m-18 0a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0m-16 4v7h14v-7"/></svg><span></span>';
  element.querySelector('span').textContent = shop.name;
  const pin = { shop, place, element, point: toWorld(place) };
  element.addEventListener('click', () => {
    touched = true;
    // Shops in one building share a spot, so each tap there moves on to the next one.
    const stack = pins.filter((other) => near(other, pin));
    choose(stack[(stack.indexOf(chosen) + 1) % stack.length] ?? pin);
  });
  pinLayer.append(element);
  return pin;
}

function showAll() {
  if (pins.length) fly(fit(pins.map(({ point }) => point), width, height));
  else fly({ ...toWorld(JALANDHAR), zoom: 12 });
}

// ---------- touch ----------
// One finger scrolls the page as usual; sideways drags and two fingers move the map.
const fingers = new Map();
const spot = (event) => {
  const area = box.getBoundingClientRect();
  return { x: event.clientX - area.left, y: event.clientY - area.top };
};
const grip = () => {
  const [a, b = a] = [...fingers.values()];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.hypot(a.x - b.x, a.y - b.y) };
};
box.addEventListener('pointerdown', (event) => {
  if (event.target.closest('a, .map-card, .map-buttons')) return;
  stop();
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
  if (action === 'all') { choose(null); showAll(); return; }
  fly(zoomAt(view, Math.round(view.zoom) + (action === 'in' ? 1 : -1), { x: width / 2, y: height / 2 }, width, height));
});
card.querySelector('button').addEventListener('click', () => { const { element } = chosen; choose(null); element.focus({ preventScroll: true }); });

// Older browsers scroll the box itself to reach a pin that has the focus.
box.addEventListener('scroll', () => box.scrollTo(0, 0));

// ---------- start ----------
new ResizeObserver(() => {
  width = box.clientWidth;
  height = box.clientHeight;
  redraw();
}).observe(box);
redraw();
liveShops().then((shops) => {
  pins = shops.flatMap((shop) => shop.places.map((place) => addPin(shop, place)));
  note.textContent = pins.length ? 'Tap a pin to see the shop.' : 'Shops will show here as they join.';
  if (!touched) showAll();
  redraw();
}).catch(() => { note.textContent = 'We could not load the shops. Please try again in a little while.'; });
