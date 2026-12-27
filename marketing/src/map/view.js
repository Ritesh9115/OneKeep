// The sums behind the street map: Web Mercator, with the whole world as a square from 0 to 1.
export const TILE = 256;
export const MIN_ZOOM = 4;
export const MAX_ZOOM = 18;
export const between = (value, low, high) => Math.min(high, Math.max(low, value));

export function toWorld({ lat, lon }) {
  const sin = Math.sin(lat * Math.PI / 180);
  return { x: (lon + 180) / 360, y: .5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI) };
}

// The map view that shows the same ground as the globe's camera.
export function fromCamera({ lat, lon, reach }, height) {
  return { ...toWorld({ lat, lon }), zoom: Math.log2(height * Math.PI * Math.cos(lat * Math.PI / 180) / (TILE * reach)) };
}

export function toBox(point, view, width, height) {
  const size = TILE * 2 ** view.zoom;
  return { x: (point.x - view.x) * size + width / 2, y: (point.y - view.y) * size + height / 2 };
}

// The closest view that shows every point, with room around the edge for the pins.
export function fit(points, width, height, { edge = 64, closest = 14 } = {}) {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const room = Math.min(
    Math.max(1, width - edge * 2) / Math.max(right - left, 1e-9),
    Math.max(1, height - edge * 2) / Math.max(bottom - top, 1e-9),
  );
  return { x: (left + right) / 2, y: (top + bottom) / 2, zoom: between(Math.log2(room / TILE), MIN_ZOOM, closest) };
}

// Changes the zoom while the place under `at` stays where it is.
export function zoomAt(view, zoom, at, width, height) {
  const next = between(zoom, MIN_ZOOM, MAX_ZOOM);
  const shift = (1 / 2 ** view.zoom - 1 / 2 ** next) / TILE;
  return { x: view.x + (at.x - width / 2) * shift, y: view.y + (at.y - height / 2) * shift, zoom: next };
}

export function tilesFor(view, width, height) {
  const z = Math.round(view.zoom);
  const count = 2 ** z;
  const across = width / (TILE * 2 ** view.zoom) / 2;
  const down = height / (TILE * 2 ** view.zoom) / 2;
  const tiles = [];
  for (let x = Math.floor((view.x - across) * count); x < (view.x + across) * count; x++) {
    for (let y = Math.floor((view.y - down) * count); y < (view.y + down) * count; y++) {
      if (x >= 0 && y >= 0 && x < count && y < count) tiles.push({ x, y, z });
    }
  }
  return tiles;
}
