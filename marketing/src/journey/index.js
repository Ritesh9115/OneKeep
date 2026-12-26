import { cameraAt, clamp, ramp } from './camera.js';
import { createGlobe, PICTURES } from './globe.js';
import { due, goLight, judge, light, onLight, pace } from '../device.js';
import { quiet } from '../quiet.js';
import { liveShops } from './shops.js';

const root = document.documentElement;
const journey = document.querySelector('#journey');
const stage = journey.querySelector('.stage');
const canvas = journey.querySelector('#globe');
const hero = journey.querySelector('.hero-copy');
const captions = [...journey.querySelectorAll('[data-caption]')];
const credit = journey.querySelector('#credit');
const liveSection = document.querySelector('#live-shops');
const liveList = document.querySelector('#live-shops-list');

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const small = matchMedia('(max-width: 760px)').matches;
const saving = navigator.connection?.saveData === true;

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
let density = 1;
let room;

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
  // The camera keeps falling while the 3D market fades in, so the two feel like one dive.
  distance = Math.max(1, journey.offsetHeight - height * 1.25);
  // The picture is soft by nature; more pixels than this only costs battery.
  const sharp = Math.min(devicePixelRatio || 1, light() ? (small ? .8 : .9) : small ? 1.3 : 1.5) * density;
  const scale = Math.min(sharp, Math.sqrt(2_200_000 / Math.max(1, width * height)));
  globe?.resize(Math.round(width * scale), Math.round(height * scale));
  findRoom();
}

// Puts the globe beside the headline, or below it on phones, whatever the text size.
function findRoom() {
  const aspect = width / height;
  const words = hero.querySelector('h1');
  const stacked = getComputedStyle(hero).translate === 'none';
  const radius = .5 / cameraAt(0, aspect).reach;
  if (stacked) {
    const bottom = (hero.offsetTop + hero.offsetHeight) / height;
    room = { x: 0, y: -(Math.max(.71, bottom + .035 + radius) - .5) * 2 };
  } else {
    const right = (hero.offsetLeft + words.offsetWidth) / width;
    room = { x: (Math.max(.715, right + .015 + radius / aspect) - .5) * 2 * aspect, y: 0 };
  }
}

function readScroll() {
  let value = clamp((scrollY - start) / distance);
  // Without motion, jump between three still views instead of flying.
  if (calm.matches) value = value < .3 ? 0 : value < .62 ? .65 : .95;
  target = value;
}

function paint(progress) {
  const aspect = width / height;
  const camera = cameraAt(progress, aspect, room);
  globe.draw(camera, {
    space: 1 - ramp(progress, .2, .36),
    haze: ramp(progress, .4, .6) * .5 * (1 - ramp(progress, .68, .8)),
    clouds: 1 - ramp(progress, .13, .27),
    drift,
    bright: isLight() ? 1 : 0,
  });

  const leave = ramp(progress, .01, .075);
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

  const source = progress > .46
    ? 'Contains modified Copernicus Sentinel data (2026)' : 'Satellite pictures: NASA';
  if (credit.textContent !== source) credit.textContent = source;

}

const watch = pace(() => {
  if (!light()) goLight();
  else if (density > .6) { density *= .8; measure(); }
});
onLight(() => { if (globe) measure(); });

function tick(now) {
  frame = 0;
  if (!globe || !visible) { last = 0; return; }
  if (!due(now, last)) { frame = requestAnimationFrame(tick); return; }
  const gap = last ? now - last : 16;
  const seconds = Math.min(.05, gap / 1000);
  if (shown === null || calm.matches) shown = target;
  // Glide towards the scroll position so mouse wheels feel as smooth as trackpads.
  shown += (target - shown) * (1 - Math.exp(-seconds * 13));
  if (Math.abs(target - shown) < .00002) shown = target;
  const fading = globe.settle(calm.matches ? 1 : seconds);
  // Clouds drift on computers; phones rest until the page is scrolled.
  const drifting = !calm.matches && !small && !light() && shown < .34;
  if (drifting) drift = (drift + seconds * .00045) % 1;
  paint(shown);
  if (last && gap < 400) watch(gap);
  last = now;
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
  const file = await response.blob();
  // Smaller pictures take less memory and reach the screen without a pause.
  return light() ? createImageBitmap(file, { resizeWidth: 1024, resizeQuality: 'medium' }) : createImageBitmap(file);
}

async function show(name, url) {
  try {
    const image = await picture(url);
    if (name !== 'earth') await quiet(1200);
    globe?.setPicture(name, image, PICTURES[name]);
    image.close?.();
    wake();
    return true;
  } catch {
    // The next sharpest picture stays on screen.
    return false;
  }
}

async function loadPictures() {
  const lite = small || saving || light();
  await show('earth', '/journey/earth-small.webp');
  root.classList.add('globe-ready');
  await Promise.all([show('clouds', '/journey/clouds.webp'), show('night', '/journey/night.webp')]);
  if (!lite) await show('earth', '/journey/earth.webp');
  await show('india', '/journey/india.webp');
  const size = lite ? '-small' : '';
  await show('punjab', `/journey/punjab${size}.webp`);
  await show('region', `/journey/region${size}.webp`);
  await show('city', `/journey/city${size}.webp`);
}

// ---------- shops ----------
function text(tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = value;
  return element;
}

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

// ---------- start ----------
liveShops().then(listShops).catch(() => { /* The rest of the page does not need the list. */ });
if (!globe) giveUp();
else {
  judge(globe.gl);
  measure();
  readScroll();
  shown = target;
  paint(shown);
  addEventListener('scroll', () => { readScroll(); wake(); }, { passive: true });
  new ResizeObserver(() => { measure(); readScroll(); wake(); if (globe && shown !== null) paint(shown); }).observe(stage);
  new IntersectionObserver((entries) => { visible = entries.at(-1).isIntersecting; wake(); }).observe(stage);
  calm.addEventListener('change', () => { readScroll(); wake(); });
  document.fonts?.ready.then(() => { measure(); if (globe && shown !== null) paint(shown); });
  new MutationObserver(() => { if (shown !== null) paint(shown); }).observe(root, { attributeFilter: ['data-theme'] });
  loadPictures();
}
