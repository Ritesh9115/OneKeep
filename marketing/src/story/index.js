// Joins the page scroll to the 3D market. The 3D code is only downloaded when it is needed.
import { clamp, ramp } from '../journey/camera.js';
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
let slow = 0;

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
  const gap = last ? now - last : 16;
  const seconds = Math.min(.05, gap / 1000);
  last = now;
  if (shown === null || calm.matches) shown = target;
  shown += (target - shown) * (1 - Math.exp(-seconds * 6.5));
  if (Math.abs(target - shown) < .00002) shown = target;
  words();
  if (scrollY > start - 2) {
    scene.draw(shown, calm.matches ? 0 : now / 1000);
    // Slower phones get a slightly softer picture instead of a jerky one.
    slow = gap > 26 && gap < 250 ? slow + 1 : Math.max(0, slow - .5);
    if (slow > 24 && density > .8) { density = Math.max(.8, density * .8); slow = 0; measure(); }
  }
  if (!calm.matches || shown !== target) frame = requestAnimationFrame(tick);
  else last = 0;
}
const wake = () => { if (!frame && near && scene) frame = requestAnimationFrame(tick); };

async function load() {
  if (loading) return;
  loading = true;
  try {
    const [{ createScene }] = await Promise.all([import('./scene.js'), document.fonts?.load('800 40px "Bricolage Grotesque"').catch(() => {})]);
    density = Math.min(devicePixelRatio || 1, small ? 1.6 : 1.75, Math.sqrt(3_400_000 / Math.max(1, stage.clientWidth * stage.clientHeight)));
    scene = createScene(canvas, { small });
    canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); fallBack(); });
    scene.setLook(theme());
    measure();
    readScroll();
    shown = target;
    scene.draw(shown, 0);
    words();
    wake();
  } catch (error) {
    if (import.meta.env.DEV) console.error(error);
    fallBack();
  }
}

measure();
readScroll();
addEventListener('scroll', () => {
  readScroll();
  // Start fetching while the visitor is still above India, so the market is ready in time.
  if (!loading && scrollY > innerHeight * .8) load();
  wake();
}, { passive: true });
new ResizeObserver(() => { measure(); readScroll(); wake(); }).observe(stage);
new ResizeObserver(() => { measure(); readScroll(); }).observe(document.body);
new IntersectionObserver(([entry]) => { near = entry.isIntersecting; if (near) load(); wake(); }).observe(section);
new MutationObserver(() => { scene?.setLook(theme()); wake(); if (scene && calm.matches) scene.draw(shown, 0); }).observe(root, { attributeFilter: ['data-theme'] });
