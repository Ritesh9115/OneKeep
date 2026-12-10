import * as THREE from 'three';
import { ATLAS_SLOTS, FIRST_LEVEL, LAST_LEVEL, TILE_PIXELS, WINDOW, hasTile, imageryLevel, tileIndex, tileKey } from './tile-grid.js';

const base = import.meta.env?.BASE_URL ?? '/';
const levelCount = LAST_LEVEL - FIRST_LEVEL + 1;
const layerBytes = TILE_PIXELS * TILE_PIXELS * 4;
const concurrency = 3;

async function readTile(key, signal, canvas) {
  const response = await fetch(`${base}geo-tiles/${key}.jpg`, { signal });
  if (!response.ok) throw new Error(`Tile ${key} HTTP ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob());
  try {
    signal.throwIfAborted();
    if (bitmap.width !== TILE_PIXELS || bitmap.height !== TILE_PIXELS) throw new Error('Invalid tile dimensions');
    canvas.clearRect(0, 0, TILE_PIXELS, TILE_PIXELS);
    canvas.drawImage(bitmap, 0, 0);
    return canvas.getImageData(0, 0, TILE_PIXELS, TILE_PIXELS).data;
  } finally {
    bitmap.close();
  }
}

function createTileContext() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TILE_PIXELS;
  return canvas.getContext('2d', { willReadFrequently: true });
}

export function createDescent(renderer, uniforms, wake, { read = readTile, makeContext = createTileContext } = {}) {
  const indexBytes = new Uint8Array(WINDOW * WINDOW * levelCount * 4);
  const tiles = new Map();
  const requests = new Map();
  const failed = new Set();
  const wanted = new Set();
  const windows = uniforms.tileWindows.value;
  const blank = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1);
  const grid = new THREE.DataTexture(indexBytes, WINDOW, WINDOW * levelCount);
  const temporary = { x: 0, y: 0 };
  const stamp = { x: NaN, y: NaN, level: NaN, next: NaN, request: NaN };
  blank.needsUpdate = true;
  uniforms.tileAtlas.value = blank;
  uniforms.tileIndexMap.value = grid;
  grid.needsUpdate = true;
  let atlas;
  let canvas;
  let dirty = true;
  let disposed = false;
  let active = false;
  let use = 0;
  let revision = 0;
  const readiness = new Map();

  function prepare() {
    atlas = new THREE.DataArrayTexture(new Uint8Array(layerBytes * ATLAS_SLOTS), TILE_PIXELS, TILE_PIXELS, ATLAS_SLOTS);
    atlas.format = THREE.RGBAFormat;
    atlas.colorSpace = THREE.SRGBColorSpace;
    atlas.minFilter = atlas.magFilter = THREE.LinearFilter;
    atlas.needsUpdate = true;
    canvas = makeContext();
    renderer.initTexture(atlas);
    uniforms.tileAtlas.value = atlas;

    uniforms.tileIndexMap.value = grid;
  }

  function chooseSlot() {
    if (tiles.size < ATLAS_SLOTS) {
      const used = new Set([...tiles.values()].map(({ slot }) => slot));
      for (let slot = 0; slot < ATLAS_SLOTS; slot++) if (!used.has(slot)) return slot;
    }
    let oldest;
    for (const entry of tiles.values()) {
      if (wanted.has(entry.key)) continue;
      if (!oldest || entry.use < oldest.use) oldest = entry;
    }
    if (!oldest) return -1;
    tiles.delete(oldest.key);
    return oldest.slot;
  }

  function pump() {
    if (!active || disposed || !canvas) return;
    for (const key of wanted) {
      if (requests.size >= concurrency) return;
      if (tiles.has(key) || requests.has(key) || failed.has(key)) continue;
      const controller = new AbortController();
      requests.set(key, controller);
      void read(key, controller.signal, canvas).then((bytes) => {
        if (disposed || controller.signal.aborted || !wanted.has(key)) return;
        const slot = chooseSlot();
        if (slot < 0) return;
        const [z, x, y] = key.split('/').map(Number);
        atlas.image.data.set(bytes, slot * layerBytes);
        atlas.addLayerUpdate(slot);
        atlas.needsUpdate = true;
        tiles.set(key, { key, z, x, y, slot, opacity: 0, use: ++use });
        revision++;
        dirty = true;
        wake();
      }).catch((error) => {
        if (!controller.signal.aborted) {
          failed.add(key);
          console.warn('WYNKIE kept parent imagery.', error);
        }
      }).finally(() => {
        requests.delete(key);
        pump();
      });
    }
  }

  function enqueue(z, lat, lon, radius) {
    if (z < FIRST_LEVEL || z > LAST_LEVEL) return;
    tileIndex(lat, lon, z, temporary);
    for (let ring = 0; ring <= radius; ring++) {
      for (let y = -ring; y <= ring; y++) {
        for (let x = -ring; x <= ring; x++) {
          if (Math.max(Math.abs(x), Math.abs(y)) !== ring) continue;
          const tx = temporary.x + x;
          const ty = temporary.y + y;
          if (hasTile(z, tx, ty) && wanted.size < ATLAS_SLOTS - 4) wanted.add(tileKey(z, tx, ty));
        }
      }
    }
  }

  function update(requested, current, enabled, lat, lon, anchor, dt) {
    active = enabled && requested >= .15;
    if (!active && current < .16) {
      for (const controller of requests.values()) controller.abort();
      failed.clear();
      wanted.clear();
      if (atlas) {
        atlas.dispose();
        atlas = canvas = null;
        uniforms.tileAtlas.value = blank;
        uniforms.tileMaxLevel.value = FIRST_LEVEL - 1;
        tiles.clear();
        revision++;
      }
    }
    if (!atlas && (active || current >= .16)) prepare();
    if (!atlas) return false;
    const level = imageryLevel(current);
    const next = imageryLevel(Math.min(requested, current + .14));
    const forecastLevel = Math.max(level, next, FIRST_LEVEL);
    tileIndex(lat, lon, forecastLevel, temporary);
    const request = imageryLevel(requested) * 2 + Number(current >= .54 && requested >= .64);
    if (active && (stamp.x !== temporary.x || stamp.y !== temporary.y ||
        stamp.level !== level || stamp.next !== next || stamp.request !== request || !wanted.size)) {
      Object.assign(stamp, { x: temporary.x, y: temporary.y, level, next, request });
      wanted.clear();
      if (requested >= .16 && current >= .03) enqueue(6, anchor.lat, anchor.lon, 1);
      if (requested >= .29 && current >= .16) enqueue(9, anchor.lat, anchor.lon, 1);
      if (requested >= .46 && current >= .33) enqueue(13, anchor.lat, anchor.lon, current >= .54 && requested >= .64 ? 3 : 1);
      enqueue(level, lat, lon, 1);
      enqueue(Math.max(next, FIRST_LEVEL), next >= 10 ? anchor.lat : lat, next >= 10 ? anchor.lon : lon, 1);
      enqueue(level - 1, lat, lon, 1);
      enqueue(level, lat, lon, level >= 10 ? 3 : 2);
      for (const key of wanted) {
        const entry = tiles.get(key);
        if (entry) entry.use = ++use;
      }
      for (const [key, controller] of requests) if (!wanted.has(key)) controller.abort();
      pump();
    }
    for (let z = FIRST_LEVEL; z <= LAST_LEVEL; z++) {
      tileIndex(lat, lon, z, temporary);
      const window = windows[z - FIRST_LEVEL];
      const x = temporary.x - 3;
      const y = temporary.y - 3;
      if (window.x !== x || window.y !== y) {
        window.set(x, y);
        dirty = true;
      }
    }

    uniforms.tileMaxLevel.value = level;
    let animating = false;
    for (const entry of tiles.values()) {
      if (entry.opacity < 1) {
        entry.opacity = Math.min(1, entry.opacity + dt * 3.5);
        dirty = true;
        animating ||= entry.opacity < 1;
      }
    }
    if (dirty) {
      indexBytes.fill(0);
      for (const entry of tiles.values()) {
        const row = entry.z - FIRST_LEVEL;
        const origin = windows[row];
        const x = entry.x - origin.x;
        const y = entry.y - origin.y;
        if (x < 0 || y < 0 || x >= WINDOW || y >= WINDOW) continue;
        const offset = ((row * WINDOW + y) * WINDOW + x) * 4;
        indexBytes[offset] = entry.slot + 1;
        indexBytes[offset + 1] = Math.round(entry.opacity * 255);
      }
      grid.needsUpdate = true;
      dirty = false;
    }
    return animating;
  }

  return {
    update,
    ready(z, lat, lon, radius = 1) {
      if (!atlas) return false;
      tileIndex(lat, lon, z, temporary);
      const { x, y } = temporary;
      const previous = readiness.get(z);
      if (previous?.revision === revision && previous.x === x && previous.y === y && previous.radius === radius) {
        return previous.value;
      }
      let value = hasTile(z, x, y);
      for (let dy = -radius; value && dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (hasTile(z, x + dx, y + dy) && !tiles.has(tileKey(z, x + dx, y + dy))) {
            value = false;
            break;
          }
        }
      }
      readiness.set(z, { revision, x, y, radius, value });
      return value;
    },
    dispose() {
      disposed = true;
      for (const controller of requests.values()) controller.abort();
      atlas?.dispose();
      blank.dispose();
      grid.dispose();
      tiles.clear();
      wanted.clear();
      failed.clear();
    },
  };
}
