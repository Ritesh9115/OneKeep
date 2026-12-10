import coverage from './tile-coverage.json' with { type: 'json' };

export const FIRST_LEVEL = 4;
export const LAST_LEVEL = 13;
export const WINDOW = 8;
export const TILE_PIXELS = coverage.size + 2 * coverage.border;
export const ATLAS_SLOTS = 72;

const STOPS = [.20, .31, .40, .47, .53, .59, .67, .73, .78, .84];

export function imageryLevel(progress) {
  for (let i = STOPS.length - 1; i >= 0; i--) if (progress >= STOPS[i]) return i + FIRST_LEVEL;
  return FIRST_LEVEL - 1;
}

export function tileIndex(latitude, longitude, level, target = {}) {
  const height = 2 ** level;
  target.x = Math.min(2 * height - 1, Math.max(0, Math.floor((longitude + 180) / 180 * height)));
  target.y = Math.min(height - 1, Math.max(0, Math.floor((90 - latitude) / 180 * height)));
  return target;
}

export function hasTile(level, x, y) {
  const bounds = coverage.levels[level];
  return Boolean(bounds && x >= bounds[0] && y >= bounds[1] && x <= bounds[2] && y <= bounds[3]);
}

export function tileKey(z, x, y) { return `${z}/${x}/${y}`; }
