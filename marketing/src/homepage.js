// Header menu, theme switch and the "How it works" tabs.
import Lenis from 'lenis';

const root = document.documentElement;
const header = document.querySelector('#site-header');
const nav = header.querySelector('nav');
const menu = header.querySelector('.menu-button');
const themeToggle = header.querySelector('.theme-toggle');
const scenes = [document.querySelector('#journey'), document.querySelector('#story')];
const chrome = document.querySelector('meta[name="theme-color"]');

function syncTheme() {
  const light = root.dataset.theme === 'light';
  themeToggle.setAttribute('aria-pressed', String(light));
  chrome.content = light ? '#fdf4ea' : '#0b0d12';
  themeToggle.title = light ? 'Switch to dark theme' : 'Switch to light theme';
}
themeToggle.addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light';
  syncTheme();
  try {
    localStorage.setItem('wynkie-theme', root.dataset.theme);
  } catch { /* The choice still applies to this visit. */ }
});
syncTheme();

function setMenu(open) {
  header.classList.toggle('menu-open', open);
  menu.setAttribute('aria-expanded', String(open));
}
menu.addEventListener('click', () => setMenu(!header.classList.contains('menu-open')));
nav.addEventListener('click', (event) => { if (event.target.closest('a')) setMenu(false); });
document.addEventListener('pointerdown', (event) => { if (!header.contains(event.target)) setMenu(false); });
header.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !header.classList.contains('menu-open')) return;
  setMenu(false);
  menu.focus();
});

// The header is clear over the animation and solid over the rest of the page.
const under = new Set();
const watch = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) under[isIntersecting ? 'add' : 'delete'](target);
  header.classList.toggle('solid', under.size === 0);
}, { rootMargin: '-84px 0px 0px 0px' });
if (root.classList.contains('phone')) header.classList.add('solid');
else scenes.forEach((scene) => watch.observe(scene));

// Mouse wheels move in steps; this turns them into a glide. Phones already glide by themselves.
const glide = matchMedia('(hover: hover)').matches ? new Lenis({ autoRaf: true, lerp: .12, anchors: { immediate: true } }) : null;

header.querySelector('.skip-scene').addEventListener('click', () => {
  const next = document.querySelector('#explore');
  if (glide) glide.scrollTo(next, { immediate: true, force: true });
  else next.scrollIntoView({ behavior: 'instant' });
  next.tabIndex = -1;
  next.focus({ preventScroll: true });
});

for (const group of document.querySelectorAll('[data-tabs]')) {
  const list = group.querySelector('[data-tab-list]');
  const panels = [...group.querySelectorAll('[data-tab-title]')];
  list.setAttribute('role', 'tablist');
  const tabs = panels.map((panel, index) => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.textContent = panel.dataset.tabTitle;
    tab.id = `${panel.id}-tab`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tab.id);
    tab.addEventListener('click', () => select(index));
    list.append(tab);
    return tab;
  });
  function select(index) {
    tabs.forEach((tab, i) => {
      tab.tabIndex = i === index ? 0 : -1;
      tab.setAttribute('aria-selected', String(i === index));
      panels[i].hidden = i !== index;
    });
  }
  list.addEventListener('keydown', (event) => {
    const current = tabs.indexOf(event.target);
    const end = tabs.length - 1;
    const next = { ArrowLeft: current ? current - 1 : end, ArrowRight: current === end ? 0 : current + 1, Home: 0, End: end }[event.key];
    if (current < 0 || next === undefined) return;
    event.preventDefault();
    select(next);
    tabs[next].focus();
  });
  select(0);
  list.hidden = false;
}
