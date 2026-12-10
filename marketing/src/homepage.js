const header = document.querySelector('#site-header');
const nav = document.querySelector('#site-nav');
const toggle = header.querySelector('.nav-toggle');
const portals = nav.querySelector('.portal-menu');
const mobileControls = header.querySelector('.mobile-nav-controls');
const themeToggle = header.querySelector('.theme-toggle');
const themeColor = document.querySelector('meta[name="theme-color"]');
const root = document.documentElement;

function syncThemeToggle() {
  const light = root.dataset.theme === 'light';
  themeToggle.setAttribute('aria-pressed', String(light));
  themeToggle.title = light ? 'Switch to dark theme' : 'Switch to light theme';
}

themeToggle.addEventListener('click', () => {
  const theme = root.dataset.theme === 'light' ? 'dark' : 'light';
  root.dataset.theme = theme;
  themeColor.content = getComputedStyle(root).getPropertyValue('--background').trim();
  syncThemeToggle();
  try {
    localStorage.setItem('wynkie-theme', theme);
  } catch {}
});
syncThemeToggle();
themeToggle.hidden = false;
const narrow = matchMedia('(max-width: 72rem)');

function setMenu(open) {
  nav.hidden = narrow.matches && !open;
  toggle.setAttribute('aria-expanded', String(narrow.matches && open));
  if (!open) portals.open = false;
}

function syncMenu() {
  const themeWasFocused = document.activeElement === themeToggle;
  mobileControls.hidden = !narrow.matches;
  toggle.hidden = !narrow.matches;
  if (narrow.matches) toggle.before(themeToggle);
  else portals.before(themeToggle);
  if (themeWasFocused) themeToggle.focus({ preventScroll: true });
  setMenu(false);
}

narrow.addEventListener('change', syncMenu);
toggle.addEventListener('click', () => setMenu(nav.hidden));
header.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (portals.open) {
    portals.open = false;
    portals.querySelector('summary').focus();
  } else if (narrow.matches && !nav.hidden) {
    setMenu(false);
    toggle.focus();
  }
});
nav.addEventListener('click', (event) => {
  const link = event.target.closest('a');
  if (!link) return;
  if (narrow.matches && link.hash && link.origin === location.origin) {
    const section = document.getElementById(link.hash.slice(1));
    if (section) {
      section.tabIndex = -1;
      section.focus({ preventScroll: true });
    }
  }
  setMenu(false);
});
document.addEventListener('pointerdown', (event) => {
  if (!header.contains(event.target)) setMenu(false);
});
syncMenu();

const sections = new Map([...nav.querySelectorAll('a[href^="#"]')].map((link) => [
  document.getElementById(link.hash.slice(1)), link,
]).filter(([section]) => section));
if ('IntersectionObserver' in window) {
  const activeSections = new Set();
  const sectionObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) activeSections.add(entry.target);
      else activeSections.delete(entry.target);
    }
    const current = [...sections.keys()].find((section) => activeSections.has(section));
    for (const [section, link] of sections) {
      if (section === current) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }, { rootMargin: '-24% 0px -59% 0px' });
  for (const section of sections.keys()) sectionObserver.observe(section);
  new IntersectionObserver(([entry]) => {
    header.classList.toggle('header-solid', !entry.isIntersecting);
  }).observe(document.querySelector('#header-sentinel'));
}

const form = document.querySelector('#availability-form');
const status = document.querySelector('#availability-status');
form.addEventListener('submit', (event) => {
  event.preventDefault();
  status.textContent = 'WYNKIE cannot verify availability for this city or PIN code right now.';
});
document.querySelector('#availability-geolocation').addEventListener('click', () => {
  status.textContent = 'WYNKIE cannot verify availability by location right now. Your device location was not requested.';
});

if ('IntersectionObserver' in window) {
  const showcaseObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      entry.target.classList.toggle('preview-visible', entry.isIntersecting);
    }
  }, { threshold: .12 });
  for (const preview of document.querySelectorAll('[data-editorial-motion]')) showcaseObserver.observe(preview);
}

const dialogTriggers = new Map();
let activeDialog;

for (const trigger of document.querySelectorAll('[data-dialog-open]')) {
  const dialog = document.getElementById(trigger.dataset.dialogOpen);
  dialogTriggers.set(dialog, trigger);
  trigger.addEventListener('click', () => openDialog(dialog, trigger));

  let startedOnBackdrop = false;
  dialog.addEventListener('pointerdown', (event) => {
    startedOnBackdrop = isBackdropClick(dialog, event);
  });
  dialog.addEventListener('click', (event) => {
    if (startedOnBackdrop && isBackdropClick(dialog, event)) dialog.close();
    startedOnBackdrop = false;
  });
  dialog.addEventListener('close', () => {
    if (activeDialog?.dialog !== dialog) return;
    const { opener, x, y } = activeDialog;
    activeDialog = undefined;
    root.classList.remove('dialog-open');
    opener.focus({ preventScroll: true });
    if (window.scrollX !== x || window.scrollY !== y) {
      window.scrollTo({ left: x, top: y, behavior: 'instant' });
    }
  });
}

function isBackdropClick(dialog, event) {
  if (event.target !== dialog) return false;
  const { left, right, top, bottom } = dialog.getBoundingClientRect();
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
}

function openDialog(dialog, opener) {
  if (activeDialog) return;
  activeDialog = { dialog, opener, x: window.scrollX, y: window.scrollY };
  root.classList.add('dialog-open');
  dialog.showModal();
  dialog.querySelector('.dialog-body').scrollTop = 0;
}

const tabSelections = new Map();
for (const group of document.querySelectorAll('[data-tabs]')) {
  const tabList = group.querySelector('[data-tab-list]');
  const panels = [...group.querySelectorAll('[data-tab-title]')];
  tabList.setAttribute('role', 'tablist');

  const tabs = panels.map((panel, index) => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.textContent = panel.dataset.tabTitle;
    tab.id = `${panel.id}-tab`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tab.id);
    panel.tabIndex = 0;
    tab.addEventListener('click', () => selectTab(index));
    tabList.append(tab);
    return tab;
  });

  const dialogBody = group.querySelector('.dialog-body');
  function selectTab(index) {
    if (dialogBody) dialogBody.scrollTop = 0;
    tabs.forEach((tab, i) => {
      const selected = index === i;
      tab.tabIndex = selected ? 0 : -1;
      tab.setAttribute('aria-selected', String(selected));
      panels[i].hidden = !selected;
    });
  }

  tabList.addEventListener('keydown', (event) => {
    const current = tabs.indexOf(event.target);
    if (current < 0) return;
    const last = tabs.length - 1;
    const positions = { ArrowLeft: current ? current - 1 : last, ArrowRight: current === last ? 0 : current + 1, Home: 0, End: last };
    const next = positions[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(next);
    tabs[next].focus();
  });

  selectTab(0);
  panels.forEach((panel, index) => tabSelections.set(panel, () => selectTab(index)));
  tabList.hidden = false;
}

function followSectionLink(hash, opener) {
  const target = document.getElementById(hash.slice(1));
  if (!target) return false;
  const select = tabSelections.get(target);
  const dialog = target.closest('.info-dialog') || document.getElementById(target.dataset.dialogOpen);
  if (dialogTriggers.has(dialog)) {
    select?.();
    openDialog(dialog, opener || dialogTriggers.get(dialog));
    return true;
  }
  if (select) {
    select();
    requestAnimationFrame(() => target.scrollIntoView());
  }
  return false;
}

document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  const link = event.target.closest('a[href^="#"]');
  if (link && followSectionLink(link.hash, link)) event.preventDefault();
});
window.addEventListener('hashchange', () => followSectionLink(location.hash));
followSectionLink(location.hash);

const searchDemo = document.querySelector('[data-search-demo]');
const example = searchDemo.querySelector('select');
const context = searchDemo.querySelector('[data-example-context]');
const result = searchDemo.querySelector('[data-example-result]');
const liveSearch = document.querySelector('[data-live-search]');
const searchUrl = new URL(liveSearch.href);
const resultPanel = searchDemo.querySelector('.search-example-result');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let resultAnimation;

function showSearchExample() {
  const option = example.options[example.selectedIndex];
  context.textContent = option.dataset.context;
  result.textContent = option.dataset.result;
  searchUrl.searchParams.set('q', option.textContent);
  liveSearch.href = searchUrl;
}

example.addEventListener('change', () => {
  showSearchExample();
  resultAnimation?.cancel();
  if (!reducedMotion.matches) {
    resultAnimation = resultPanel.animate(
      [{ opacity: .45, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: 220, easing: 'ease-out' },
    );
  }
});
showSearchExample();
