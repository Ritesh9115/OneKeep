// WYNKIE marketing experience entrypoint
import { PLACEMENT, VENDORS, visitShop } from './delivery/vendors.js';
import { beat, localPosition } from './earth/math.js';
import { JALANDHAR } from './earth/route.js';

const locations = {
  jalandhar: { lat: JALANDHAR.lat, lon: JALANDHAR.lon, demo: true },
  delhi: { lat: 28.671939, lon: 77.228058 },
  mumbai: { lat: 19.068408, lon: 72.875839 },
  bengaluru: { lat: 12.971941, lon: 77.558064 },
};

const root = document.querySelector('#earth');
const journey = document.querySelector('#journey');
const stage = journey.firstElementChild;
const hero = document.querySelector('.hero-copy');
const cue = document.querySelector('#scroll-cue');
const caption = document.querySelector('#story-caption');
const finale = document.querySelector('#cinematic-finale');
const explore = document.querySelector('#explore');
const pin = document.querySelector('#pin');
const pinLabel = document.querySelector('#pin-label');
const panel = document.querySelector('#location-controls');
const place = document.querySelector('#place');
const locate = document.querySelector('#use-location');
const status = document.querySelector('#location-status');
const locationName = document.querySelector('#location-name');
const streetVeil = document.querySelector('#street-veil');
const handoff = document.querySelector('#locality-handoff');
const vendorPanel = document.querySelector('#vendor-panel');
const vendorCard = document.querySelector('#vendor-card');
const vendorPhoto = document.querySelector('#vendor-photo');
const vendorDescription = document.querySelector('#vendor-description');
let previousVendor;
const vendorName = document.querySelector('#vendor-name');
const vendorType = document.querySelector('#vendor-type');
const vendorPlacement = document.querySelector('#vendor-placement');
const vendorChoices = document.querySelector('#vendor-choices');
const vendorVisit = document.querySelector('#vendor-visit');
const vendorButtons = VENDORS.map((vendor) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.vendor = vendor.id;
  button.textContent = vendor.category;
  vendorChoices.append(button);
  return button;
});
function showVendor(id) {
  if (previousVendor === id) return;
  previousVendor = id;
  const vendor = VENDORS.find((record) => record.id === id);
  vendorCard.hidden = !vendor;
  for (const button of vendorButtons) button.setAttribute('aria-pressed', String(button.dataset.vendor === id));
  if (!vendor) return;
  vendorDescription.textContent = vendor.description || '';
  vendorDescription.hidden = !vendor.description;
  vendorPhoto.hidden = !vendor.photo;
  if (vendor.photo) vendorPhoto.src = vendor.photo;
  else vendorPhoto.removeAttribute('src');
  vendorName.textContent = vendor.name;
  const destination = visitShop(vendor);
  vendorVisit.href = destination.href;
  vendorVisit.textContent = destination.label;
  vendorType.textContent = vendor.category + ' · Demonstration storefront';
  const label = PLACEMENT[vendor.placement].label;
  vendorPlacement.textContent = label;
  vendorPlacement.hidden = !label;
}
showVendor(null);
const imageryCredit = document.querySelector('#imagery-credit');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
let lifecycle;

function resetView() {
  showVendor(null);
  journey.classList.remove('cinematic');
  stage.style.removeProperty('--departure');
  hero.style.removeProperty('--exit');
  hero.inert = false;
  panel.hidden = cue.hidden = caption.hidden = finale.hidden = true;
  panel.open = false;
  vendorPanel.hidden = streetVeil.hidden = imageryCredit.hidden = handoff.hidden = handoff.inert = true;
}

async function start() {
  const controller = new AbortController();
  lifecycle = controller;
  const options = { signal: controller.signal };
  try {
    const { mountEarth } = await import('./earth/scene.js');
    controller.signal.throwIfAborted();
    let previousCaption;
    let previousExit;
    let previousHandoff;
    let previousVeil;
    let previousFinale;
    let previousDeparture;
    journey.classList.add('cinematic');
    const earth = await mountEarth({
      root, pin, journey,
      location: locations[place.value] || locations.jalandhar,
      signal: controller.signal,
      onVendor: showVendor,
      onProgress(progress, exit, chapter, routeProgress, transition, veil, locality, vendorsVisible, local, departure) {
        const visualExit = exit.toFixed(3);
        if (visualExit !== previousExit) {
          hero.style.setProperty('--exit', visualExit);
          hero.inert = exit >= .99;
          previousExit = visualExit;
        }
        const fade = transition.toFixed(3);
        if (fade !== previousHandoff) {
          handoff.hidden = transition <= .001;
          handoff.inert = transition < .65;
          handoff.style.setProperty('--handoff', fade);
          previousHandoff = fade;
        }
        const opacity = veil.toFixed(3);
        if (opacity !== previousVeil) {
          streetVeil.hidden = opacity === '0.000';
          streetVeil.style.opacity = opacity;
          previousVeil = opacity;
        }
        const stageFade = departure.toFixed(3);
        if (stageFade !== previousDeparture) {
          stage.style.setProperty('--departure', stageFade);
          previousDeparture = stageFade;
        }
        const title = (locality ? beat(local, .975, 1) : 0).toFixed(3);
        if (title !== previousFinale) {
          finale.hidden = title === '0.000';
          finale.style.setProperty('--finale', title);
          previousFinale = title;
        }
        if (vendorPanel.hidden === vendorsVisible) vendorPanel.hidden = !vendorsVisible;
        imageryCredit.hidden = routeProgress <= .46;
        const text = !finale.hidden ? '' : locality ? chapter : chapter ? (
          progress < .20 ? '' : `${chapter} · Jalandhar demonstration`
        ) : progress < .36 ? '' : progress < .60 ? 'Turning toward your location' :
          progress < .87 ? 'Approaching your region' : 'Orbital view · End of available detail';
        if (previousCaption !== text) {
          caption.textContent = previousCaption = text;
          caption.hidden = !text;
        }
        cue.hidden = motion.matches || exit >= .99;
      },
    });
    panel.hidden = false;
    root.addEventListener('earthunavailable', () => {
      resetView();
      controller.abort();
    }, { once: true, signal: controller.signal });

    vendorChoices.addEventListener('click', (event) => {
      const id = event.target.closest('button')?.dataset.vendor;
      if (id) earth.chooseVendor(id);
    }, options);

    explore.addEventListener('click', (event) => {
      if (motion.matches || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const startY = window.scrollY + journey.getBoundingClientRect().top;
      window.scrollTo({ top: startY + (journey.offsetHeight - stage.offsetHeight) * .50, behavior: 'smooth' });
      panel.querySelector('summary').focus({ preventScroll: true });
    }, options);

    pin.addEventListener('click', () => {
      panel.open = !panel.open;
      if (panel.open) place.focus({ preventScroll: true });
    }, options);
    panel.addEventListener('toggle', () => pin.setAttribute('aria-expanded', String(panel.open)), options);

    let requestId = 0;
    function selectPosition() {
      pinLabel.textContent = place.selectedOptions[0].textContent;
      locationName.textContent = place.value === 'jalandhar' ? 'Jalandhar · Demo' : pinLabel.textContent.split(',')[0];
      earth.select(locations[place.value]);
    }

    place.addEventListener('change', () => {
      requestId++;
      locate.disabled = false;
      status.textContent = '';
      selectPosition();
    }, options);

    locate.addEventListener('click', () => {
      if (!navigator.geolocation) {
        status.textContent = 'Device location is unavailable. Choose a city.';
        return;
      }
      const id = ++requestId;
      locate.disabled = true;
      status.textContent = 'Waiting for location permission…';
      function finish(position, message) {
        if (id !== requestId || controller.signal.aborted) return;
        locate.disabled = false;
        status.textContent = message;
        if (position) {
          if (!place.querySelector('[value="device"]')) place.add(new Option('My location', 'device'));
          place.value = 'device';
          locations.device = position;
          selectPosition();
        }
      }
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          const position = localPosition(coords.latitude, coords.longitude);
          finish(position, position ? 'Showing your location.' : 'Device coordinates are unavailable. Choose a city.');
        },
        (error) => finish(null, error.code === 1 ? 'Location permission denied. Choose a city.' : 'Device location is unavailable. Choose a city.'),
        { enableHighAccuracy: false, timeout: 9000, maximumAge: 0 },
      );
    }, options);
  } catch (error) {
    if (controller.signal.aborted) return;
    resetView();
    root.dataset.state = 'unavailable';
    console.warn('WYNKIE Earth is unavailable.', error);
  }
}

window.addEventListener('pagehide', () => {
  lifecycle?.abort();
  delete locations.device;
  place.querySelector('[value="device"]')?.remove();
  if (!place.value) place.value = 'jalandhar';
  pinLabel.textContent = place.selectedOptions[0].textContent;
  locationName.textContent = place.value === 'jalandhar' ? 'Jalandhar · Demo' : pinLabel.textContent.split(',')[0];
  locate.disabled = false;
  status.textContent = '';
  resetView();
});
window.addEventListener('pageshow', (event) => { if (event.persisted) void start(); });
void start();
