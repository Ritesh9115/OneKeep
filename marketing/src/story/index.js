// Joins the page scroll to the 3D market. The 3D code is only downloaded when it is needed.
import { due, goLight, light, onLight, pace } from '../device.js';
import { quiet } from '../quiet.js';
import { clamp, ramp } from '../journey/camera.js';
import { CATEGORIES, liveShops } from '../journey/shops.js';
import { STEPS } from './timeline.js';

const root = document.documentElement;
const section = document.querySelector('#story');
const stage = section.querySelector('.story-stage');
const canvas = section.querySelector('canvas');
const captions = STEPS.map((step) => ({ ...step, element: section.querySelector(`[data-step="${step.id}"]`) }));
const finish = section.querySelector('.story-end');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const small = matchMedia('(max-width: 760px)').matches;

let scene;
let loading = false;
let start = 0;
let distance = 1;
let height = 1;
let target = 0;
let shown = null;
let frame = 0;
let last = 0;
let near = false;
let density = 1;
const MIN = .5;
const watch = pace(() => {
  if (!light()) { goLight(); return; }
  if (density > MIN) { density = Math.max(MIN, density * .8); measure(); }
});
onLight(() => {
  if (!scene) return;
  scene.plain();
  density = Math.min(density, small ? .8 : .9);
  measure();
});

const theme = () => (root.dataset.theme === 'light' ? 'light' : 'dark');
const fallBack = () => { scene = null; cancelAnimationFrame(frame); root.classList.add('no-story'); };

function measure() {
  height = stage.clientHeight;
  start = section.getBoundingClientRect().top + scrollY;
  distance = Math.max(1, section.offsetHeight - height);
  scene?.resize(stage.clientWidth, height, density);
}
function readScroll() {
  target = clamp((scrollY - start) / distance);
  // Without motion, show one still picture for each step.
  if (calm.matches && target > 0) {
    const step = captions.findLast(({ from }) => target >= from - .03);
    target = target > .96 ? 1 : step ? (step.from + step.to) / 2 : 0;
  }
}
function words() {
  // The market fades in over the map while both are still.
  const enter = clamp((scrollY - start) / (height * .75));
  stage.style.opacity = enter;
  stage.style.visibility = enter > 0 ? 'visible' : 'hidden';
  stage.classList.toggle('is-open', enter > .5);
  for (const { element, from, to } of captions) {
    const alpha = ramp(shown, from - .018, from) * (1 - ramp(shown, to, to + .018));
    if (element.shownAt === alpha) continue;
    element.shownAt = alpha;
    element.style.opacity = alpha;
    element.style.transform = `translate3d(0, ${((1 - alpha) * 22).toFixed(1)}px, 0)`;
    element.style.visibility = alpha < .01 ? 'hidden' : 'visible';
  }
  const end = ramp(shown, .972, .995);
  finish.style.opacity = end;
  finish.style.visibility = end < .01 ? 'hidden' : 'visible';
}
function tick(now) {
  frame = 0;
  if (!near || !scene) { last = 0; return; }
  if (!due(now, last)) { frame = requestAnimationFrame(tick); return; }
  const gap = last ? now - last : 16;
  const seconds = Math.min(.05, gap / 1000);
  if (shown === null || calm.matches) shown = target;
  shown += (target - shown) * (1 - Math.exp(-seconds * 10));
  if (Math.abs(target - shown) < .00002) shown = target;
  words();
  if (scrollY > start - 2) {
    scene.draw(shown, calm.matches ? 0 : now / 1000);
    if (open) placeCard();
    if (last && gap < 400) watch(gap);
  }
  last = now;
  // Nothing is drawn while the page rests, which keeps phones cool.
  if (shown !== target) frame = requestAnimationFrame(tick);
  else last = 0;
}
const wake = () => { if (!frame && near && scene) frame = requestAnimationFrame(tick); };

async function load() {
  if (loading) return;
  loading = true;
  try {
    const [{ createScene }] = await Promise.all([import('./scene.js'), document.fonts?.load('800 40px "Bricolage Grotesque"').catch(() => {})]);
    density = Math.min(devicePixelRatio || 1, light() ? (small ? .8 : .9) : small ? 1.4 : 1.5, Math.sqrt(2_400_000 / Math.max(1, stage.clientWidth * stage.clientHeight)));
    const made = await createScene(canvas, { small, low: light() });
    canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); fallBack(); });
    made.setLook(theme());
    await made.ready();
    scene = made;
    if (light()) scene.plain();
    scene.setLook(theme());
    nameShops();
    measure();
    readScroll();
    shown = target;
    scene.draw(shown, 0);
    words();
    wake();
    // The pictures just below the animation are made ready now, not while they scroll in.
    await quiet();
    for (const image of document.querySelectorAll('.explore img')) { image.loading = 'eager'; await image.decode().catch(() => {}); }
  } catch (error) {
    if (import.meta.env.DEV) console.error(error);
    fallBack();
  }
}

// ---------- shops you can visit ----------
const card = section.querySelector('#shop-card');
let places = [];
let open = null;
let closing;

async function nameShops() {
  const { FRONTS } = await import('./world.js');
  const byId = Object.fromEntries(CATEGORIES.map((place) => [place.id, place]));
  places = FRONTS.map(({ goes }) => byId[goes]);
  const real = await liveShops().catch(() => []);
  const names = [];
  FRONTS.forEach(({ free }, i) => {
    const shop = free && real[free - 1];
    if (shop) { places[i] = shop; names[i] = shop.name.toUpperCase(); }
  });
  if (names.length) { scene?.rename(names); if (near && shown !== null) scene?.draw(shown, 0); }
}
function placeCard() {
  const { x, y, seen } = scene.where(open);
  if (!seen) { closeCard(); return; }
  const width = stage.clientWidth;
  const left = clamp(x * width - card.offsetWidth / 2, 12, width - card.offsetWidth - 12);
  const top = clamp(y * height, 84, height - card.offsetHeight - 16);
  card.style.transform = `translate3d(${left.toFixed(1)}px, ${top.toFixed(1)}px, 0)`;
}
function openCard(shop) {
  clearTimeout(closing);
  if (open === shop || !places.length) return;
  open = shop;
  const place = places[shop.front];
  card.querySelector('.card-name').textContent = place.name;
  card.querySelector('.card-text').textContent = place.text;
  const visit = card.querySelector('a');
  visit.href = place.href;
  visit.textContent = place.action;
  card.hidden = false;
  placeCard();
}
function closeCard() { clearTimeout(closing); open = null; card.hidden = true; }
const closeSoon = () => { clearTimeout(closing); closing = setTimeout(closeCard, 320); };
const under = (event) => {
  if (!scene || shown > .96 || event.target.closest('a, .scene-text')) return null;
  const area = stage.getBoundingClientRect();
  return scene.pick((event.clientX - area.left) / area.width, (event.clientY - area.top) / area.height);
};
stage.addEventListener('pointermove', (event) => {
  if (event.pointerType !== 'mouse') return;
  if (card.contains(event.target)) { clearTimeout(closing); return; }
  const shop = under(event);
  stage.style.cursor = shop ? 'pointer' : '';
  if (shop) openCard(shop); else if (open) closeSoon();
});
stage.addEventListener('pointerleave', () => { if (open) closeSoon(); });
// On a phone a tap opens the card, and its button visits the shop.
stage.addEventListener('click', (event) => {
  if (card.contains(event.target)) return;
  const shop = under(event);
  if (shop) openCard(shop); else closeCard();
});
addEventListener('keydown', (event) => { if (event.key === 'Escape') closeCard(); });

measure();
readScroll();
addEventListener('scroll', () => {
  readScroll();
  wake();
}, { passive: true });
new ResizeObserver(() => { measure(); readScroll(); wake(); }).observe(stage);
new ResizeObserver(() => { measure(); readScroll(); }).observe(document.body);
new IntersectionObserver((entries) => { near = entries.at(-1).isIntersecting; if (near) load(); wake(); }, { rootMargin: '100% 0px' }).observe(section);
// Get the market ready in a quiet moment, before anyone scrolls to it.
if (!navigator.connection?.saveData) {
  const early = () => (window.requestIdleCallback ?? setTimeout)(() => load(), { timeout: 4000 });
  if (document.readyState === 'complete') setTimeout(early, 1200);
  else addEventListener('load', () => setTimeout(early, 1200), { once: true });
}
new MutationObserver(() => { scene?.setLook(theme()); if (scene && near && shown !== null) scene.draw(shown, 0); }).observe(root, { attributeFilter: ['data-theme'] });
