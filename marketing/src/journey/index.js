import { cameraAt, clamp, ramp, toScreen } from './camera.js';
import { createGlobe, PICTURES } from './globe.js';
import { CATEGORIES, loadShops, onMap } from './shops.js';
import { drawStreets } from './streets.js';

const root = document.documentElement;
const journey = document.querySelector('#journey');
const stage = journey.querySelector('.stage');
const canvas = journey.querySelector('#globe');
const hero = journey.querySelector('.hero-copy');
const captions = [...journey.querySelectorAll('[data-caption]')];
const pinLayer = journey.querySelector('#pins');
const card = journey.querySelector('#shop-card');
const credit = journey.querySelector('#credit');
const liveSection = document.querySelector('#live-shops');
const liveList = document.querySelector('#live-shops-list');

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const small = matchMedia('(max-width: 760px)').matches;
const saving = navigator.connection?.saveData === true;

// Streets sit in the middle of the frame; pins stay inside this part of the map.
const PIN_AREA = { west: 75.556, south: 31.303, east: 75.599, north: 31.336 };

let globe = createGlobe(canvas, { onLost: () => giveUp() });
let width = 0;
let height = 0;
let start = 0;
let distance = 1;
let target = 0;
let shown = null;
let frame = 0;
let last = 0;
let visible = true;
let drift = 0;
let streets;
let pins = [];
let openPin = null;
let closeTimer;

const isLight = () => root.dataset.theme === 'light';

function giveUp() {
  globe = null;
  cancelAnimationFrame(frame);
  root.classList.add('no-globe');
  hero.style.cssText = '';
  hero.inert = false;
}

function measure() {
  width = stage.clientWidth;
  height = stage.clientHeight;
  start = journey.getBoundingClientRect().top + scrollY;
  // The last screen of scroll belongs to the 3D market, which fades in over the map.
  distance = Math.max(1, journey.offsetHeight - height * 2);
  // The picture is soft by nature; more pixels than this only costs battery.
  const density = Math.min(devicePixelRatio || 1, small ? 1.75 : 1.5);
  const scale = Math.min(density, Math.sqrt(3_200_000 / Math.max(1, width * height)));
  globe?.resize(Math.round(width * scale), Math.round(height * scale));
}

function readScroll() {
  let value = clamp((scrollY - start) / distance);
  // Without motion, jump between three still views instead of flying.
  if (calm.matches) value = value < .3 ? 0 : value < .62 ? .65 : .95;
  target = value;
}

function paint(progress) {
  const aspect = width / height;
  const camera = cameraAt(progress, aspect);
  globe.draw(camera, {
    space: 1 - ramp(progress, .2, .36),
    haze: ramp(progress, .4, .6) * .5 * (1 - ramp(progress, .68, .8) * .7),
    clouds: 1 - ramp(progress, .13, .27),
    map: ramp(progress, .67, .78),
    drift,
    bright: isLight() ? 1 : 0,
  });

  const leave = ramp(progress, .035, .13);
  hero.style.opacity = 1 - leave;
  hero.style.transform = `translate3d(0, ${(-leave * 48).toFixed(1)}px, 0)`;
  hero.inert = leave > .6;

  for (const caption of captions) {
    const from = Number(caption.dataset.from);
    const to = Number(caption.dataset.to);
    const alpha = ramp(progress, from, from + .035) * (to >= 1 ? 1 : 1 - ramp(progress, to - .035, to));
    caption.style.opacity = alpha;
    caption.style.transform = `translate3d(0, ${((1 - alpha) * 18).toFixed(1)}px, 0)`;
    caption.style.visibility = alpha < .01 ? 'hidden' : 'visible';
  }

  credit.textContent = progress > .7 ? 'Map © OpenStreetMap contributors' : progress > .46
    ? 'Contains modified Copernicus Sentinel data (2026)' : 'Satellite pictures: NASA';

  const pinsIn = ramp(progress, .8, .88);
  pinLayer.style.visibility = pinsIn < .01 ? 'hidden' : 'visible';
  pinLayer.inert = pinsIn < .5;
  if (pinsIn >= .01) {
    pins.forEach((pin, index) => {
      // Shop types are not real addresses, so narrow screens can draw them closer in.
      const squeeze = pin.place.kind === 'category' ? Math.min(1, aspect * .95 + .1) : 1;
      const spot = toScreen(camera.lon + (pin.place.lon - camera.lon) * squeeze, pin.place.lat, camera, aspect);
      const arrive = ramp(progress, .8 + index * .008, .86 + index * .008);
      pin.x = spot.x * width;
      pin.y = spot.y * height;
      pin.element.style.transform = `translate3d(${pin.x.toFixed(1)}px, ${(pin.y - (1 - arrive) * 34).toFixed(1)}px, 0)`;
      pin.element.style.opacity = arrive;
    });
    if (openPin) placeCard();
  }
  if (pinsIn < .5 && openPin) closeCard();
}

function tick(now) {
  frame = 0;
  if (!globe || !visible) { last = 0; return; }
  const seconds = last ? Math.min(.05, (now - last) / 1000) : 1 / 60;
  last = now;
  if (shown === null || calm.matches) shown = target;
  // Glide towards the scroll position so mouse wheels feel as smooth as trackpads.
  shown += (target - shown) * (1 - Math.exp(-seconds * 9));
  if (Math.abs(target - shown) < .00002) shown = target;
  const fading = globe.settle(calm.matches ? 1 : seconds);
  const drifting = !calm.matches && shown < .34;
  if (drifting) drift = (drift + seconds * .00045) % 1;
  paint(shown);
  if (fading || drifting || shown !== target) frame = requestAnimationFrame(tick);
  else last = 0;
}

function wake() {
  if (!frame && globe && visible) frame = requestAnimationFrame(tick);
}

// ---------- pictures ----------
async function picture(url) {
  const response = await fetch(url, { priority: 'low' });
  if (!response.ok) throw new Error(url);
  return createImageBitmap(await response.blob());
}

async function show(name, url) {
  try {
    const image = await picture(url);
    globe?.setPicture(name, image, name in PICTURES ? PICTURES[name] : undefined);
    image.close?.();
    wake();
    return true;
  } catch {
    // The next sharpest picture stays on screen.
    return false;
  }
}

function drawMap() {
  if (!streets || !globe) return;
  const portrait = width < height;
  const wide = Math.min(portrait ? 2048 : 4096, globe.maxTexture);
  const bounds = portrait
    ? { west: 75.555, south: streets.south, east: 75.602, north: streets.north } : undefined;
  const map = drawStreets(streets, { width: wide, bounds, light: isLight() });
  globe.setPicture('map', map.canvas, map.bounds);
  map.canvas.width = 0;
  wake();
}

async function loadPictures() {
  const lite = small || saving;
  await show('earth', '/journey/earth-small.webp');
  root.classList.add('globe-ready');
  await Promise.all([show('clouds', '/journey/clouds.webp'), show('night', '/journey/night.webp')]);
  if (!lite) await show('earth', '/journey/earth.webp');
  await show('india', '/journey/india.webp');
  const size = lite ? '-small' : '';
  await show('punjab', `/journey/punjab${size}.webp`);
  await show('region', `/journey/region${size}.webp`);
  await show('city', `/journey/city${size}.webp`);
  try {
    streets = await (await fetch('/journey/streets.json')).json();
    await document.fonts?.load('600 40px "Instrument Sans"').catch(() => {});
    drawMap();
  } catch {
    // The satellite view of the city stays in place of the map.
  }
}

// ---------- shops ----------
function text(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = value;
  return element;
}

function addPin(place) {
  const link = document.createElement('a');
  link.className = `pin pin-${place.kind}`;
  link.href = place.href;
  link.setAttribute('aria-label', `${place.name}. ${place.action}`);
  const badge = text('span', 'pin-badge', '');
  badge.append(text('span', '', place.icon || place.name.trim()[0].toUpperCase()));
  badge.setAttribute('aria-hidden', 'true');
  link.append(badge, text('span', 'pin-name', place.name));
  const pin = { place, element: link, x: 0, y: 0 };
  let touched = false;
  link.addEventListener('pointerdown', (event) => { touched = event.pointerType !== 'mouse'; });
  link.addEventListener('pointerenter', (event) => { if (event.pointerType === 'mouse') openCard(pin); });
  link.addEventListener('pointerleave', (event) => { if (event.pointerType === 'mouse') closeSoon(); });
  link.addEventListener('focus', () => { if (link.matches(':focus-visible')) openCard(pin); });
  link.addEventListener('blur', closeSoon);
  link.addEventListener('click', (event) => {
    // There is no hover on a phone: the first tap opens the card, its button visits.
    if (touched) {
      event.preventDefault();
      openCard(pin);
    }
  });
  pinLayer.append(link);
  return pin;
}

function setPins(places) {
  closeCard();
  pinLayer.replaceChildren();
  pins = places.map(addPin);
  if (shown !== null && globe) paint(shown);
}

function openCard(pin) {
  clearTimeout(closeTimer);
  if (openPin === pin) return;
  openPin?.element.classList.remove('is-open');
  openPin = pin;
  pin.element.classList.add('is-open');
  const { place } = pin;
  const parts = [];
  if (place.photo) {
    const image = new Image(320, 180);
    image.alt = '';
    image.decoding = 'async';
    image.addEventListener('error', () => image.remove());
    image.src = place.photo;
    parts.push(image);
  }
  const body = document.createElement('div');
  body.append(text('p', 'card-name', place.name), text('p', 'card-text', place.text));
  const visit = text('a', 'button primary', place.action);
  visit.href = place.href;
  body.append(visit);
  if (place.kind === 'category') body.append(text('p', 'card-note', 'Sample photo'));
  parts.push(body);
  card.replaceChildren(...parts);
  card.hidden = false;
  placeCard();
}

function placeCard() {
  if (small) return;
  const w = card.offsetWidth;
  const h = card.offsetHeight;
  const right = openPin.x + 34 + w < width - 16;
  const x = right ? openPin.x + 34 : openPin.x - 34 - w;
  const y = clamp(openPin.y - h * .6, 88, Math.max(88, height - h - 20));
  card.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
}

function closeCard() {
  clearTimeout(closeTimer);
  openPin?.element.classList.remove('is-open');
  openPin = null;
  card.hidden = true;
}
function closeSoon() {
  clearTimeout(closeTimer);
  closeTimer = setTimeout(() => { if (!card.contains(document.activeElement)) closeCard(); }, 260);
}
card.addEventListener('pointerenter', () => clearTimeout(closeTimer));
card.addEventListener('pointerleave', (event) => { if (event.pointerType === 'mouse') closeSoon(); });
card.addEventListener('focusin', () => clearTimeout(closeTimer));
card.addEventListener('focusout', closeSoon);
stage.addEventListener('pointerdown', (event) => {
  if (openPin && !card.contains(event.target) && !event.target.closest('.pin')) closeCard();
});
addEventListener('keydown', (event) => { if (event.key === 'Escape') closeCard(); });

function listShops(shops) {
  if (!shops.length) return;
  liveList.replaceChildren(...shops.slice(0, 8).map((shop) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = shop.href;
    const face = text('span', 'shop-face', shop.name.trim()[0].toUpperCase());
    face.setAttribute('aria-hidden', 'true');
    if (shop.photo) {
      const image = new Image(64, 64);
      image.alt = '';
      image.loading = 'lazy';
      image.addEventListener('load', () => face.replaceChildren(image));
      image.src = shop.photo;
    }
    const about = document.createElement('span');
    about.append(text('strong', '', shop.name), text('small', '', shop.text));
    link.append(face, about, text('span', 'shop-go', 'Visit shop'));
    item.append(link);
    return item;
  }));
  liveSection.hidden = false;
  measure();
}

function connectShops() {
  setPins([...CATEGORIES]);
  loadShops().then((shops) => {
    listShops(shops);
    const real = shops.filter((shop) => onMap(shop, PIN_AREA)).slice(0, 8);
    if (real.length) {
      // Real shops take the place of shop types that would sit on top of them.
      const free = CATEGORIES.filter((type) => real.every((shop) =>
        Math.hypot((shop.lon - type.lon) * .85, shop.lat - type.lat) > .0035));
      setPins([...real, ...free]);
    }
  }).catch(() => { /* Shop types still link to the live shop. */ });
}

// ---------- start ----------
connectShops();
if (!globe) giveUp();
else {
  measure();
  readScroll();
  shown = target;
  paint(shown);
  addEventListener('scroll', () => { readScroll(); wake(); }, { passive: true });
  new ResizeObserver(() => { measure(); readScroll(); wake(); if (globe && shown !== null) paint(shown); }).observe(stage);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; wake(); }).observe(stage);
  calm.addEventListener('change', () => { readScroll(); wake(); });
  new MutationObserver(() => { drawMap(); if (shown !== null) paint(shown); }).observe(root, { attributeFilter: ['data-theme'] });
  loadPictures();
}
