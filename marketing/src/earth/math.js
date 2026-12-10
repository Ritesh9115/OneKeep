export const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
export const radians = (degrees) => degrees * Math.PI / 180;
export const damping = (rate, seconds) => -Math.expm1(-rate * seconds);

export function coordinates(latitude, longitude) {
  const lat = radians(latitude);
  const lon = radians(longitude);
  return [Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon)];
}

export function sceneProgress(top, travel) {
  return travel > 0 ? clamp(-top / travel) : 0;
}

export function beat(progress, start, end) {
  const t = clamp((progress - start) / (end - start));
  return t * t * (3 - 2 * t);
}

const CENTER_END = .15;
const DESCENT_START = .20;

export function openingExit(progress) {
  return beat(progress, 0, CENTER_END);
}

export function journeyProgress(progress) {
  return clamp((progress - DESCENT_START) / (1 - DESCENT_START));
}

export function cameraDistance(progress, regional = false) {
  const orbitApproach = 4.20 - .25 * beat(progress, .19, .43);
  const continentApproach = 1.85 * beat(progress, .48, .80);
  const regionalApproach = (regional ? .44 : .10) * beat(progress, .76, .94);
  return orbitApproach - continentApproach - regionalApproach;
}

export const OPENING_ORBIT = { latitude: 23, longitude: 68 };
export function renderPixelRatio(deviceRatio, width, height, maxRatio, pixelBudget) {
  if (width <= 0 || height <= 0) return 1;
  const affordable = Math.sqrt(pixelBudget / (width * height));
  return Math.min(deviceRatio || 1, maxRatio, Math.max(1, affordable), 4096 / Math.max(width, height));
}

export const INDIA = [58, 5, 97, 43];
export const INDIA_RELIEF = [58, 23, 97, 40];

export function coversRegion({ lat, lon }, bounds = INDIA) {
  const [west, south, east, north] = bounds;
  return lon >= west + 4 && lon <= east - 4 && lat >= south + 4 && lat <= north - 4;
}

export function localPosition(latitude, longitude) {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { lat: latitude, lon: longitude };
}
