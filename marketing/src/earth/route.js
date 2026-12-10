import { beat } from './math.js';

export const EARTH_RADIUS_METRES = 6_371_000;
export const JALANDHAR = Object.freeze({
  lat: 31.326015, lon: 75.57618,
  anchor: { lat: 31.326015, lon: 75.57618 },

});

export const DESCENT_STOPS = [
  [0, 20_387_200, 'Earth'],
  [.28, 10_500_000, 'Asia'],
  [.46, 2_900_000, 'India'],
  [.65, 630_000, 'Punjab'],
  [.90, 30_000, 'Jalandhar'],
  [1, 30_000, 'Jalandhar'],
];

export function supportedProgress(progress, { india, punjab, jalandhar }) {
  return Math.min(progress, !india ? .32 : !punjab ? .46 : !jalandhar ? .65 : 1);
}

// Three.js axes are Greenwich +X, north +Y and east toward -Z.
export function wgs84Position(latitude, longitude, altitude, target) {
  const a = 6_378_137;
  const e2 = .0066943799901413165;
  const sin = Math.sin(latitude);
  const n = a / Math.sqrt(1 - e2 * sin * sin);
  const horizontal = (n + altitude) / EARTH_RADIUS_METRES * Math.cos(latitude);
  return target.set(horizontal * Math.cos(longitude),
    (n * (1 - e2) + altitude) / EARTH_RADIUS_METRES * sin, -horizontal * Math.sin(longitude));
}

export const handoffProgress = (progress) => beat(progress, .91, 1);

export function routeAltitude(progress) {
  for (let i = 1; i < DESCENT_STOPS.length; i++) {
    const end = DESCENT_STOPS[i];
    if (progress <= end[0]) {
      const start = DESCENT_STOPS[i - 1];
      return start[1] * Math.pow(end[1] / start[1], beat(progress, start[0], end[0]));
    }
  }
  return DESCENT_STOPS.at(-1)[1];
}

export function routeLabel(progress) {
  for (let i = DESCENT_STOPS.length - 1; i >= 0; i--) {
    if (progress >= DESCENT_STOPS[i][0] - .0001) return DESCENT_STOPS[i][2];
  }
  return DESCENT_STOPS[0][2];
}
