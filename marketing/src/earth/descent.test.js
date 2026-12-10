import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { Vector2 } from 'three';
import { createDescent } from './descent.js';
import { handoffProgress, JALANDHAR, supportedProgress } from './route.js';
import { FIRST_LEVEL, LAST_LEVEL, TILE_PIXELS } from './tile-grid.js';

const flush = () => new Promise((resolve) => setImmediate(resolve));

function harness(read) {
  const uniforms = {
    tileAtlas: {}, tileIndexMap: {}, tileMaxLevel: {},
    tileWindows: { value: Array.from({ length: LAST_LEVEL - FIRST_LEVEL + 1 }, () => new Vector2()) },
  };
  const renderer = { initTexture() {} };
  const descent = createDescent(renderer, uniforms, () => {}, { read, makeContext: () => ({}) });
  const update = (target, current, active = true) => descent.update(target, current, active,
    JALANDHAR.lat, JALANDHAR.lon, JALANDHAR.anchor, .1);
  return { uniforms, descent, update };
}

test('the tile cache leaves the parent active until visible child requests resolve', async () => {
  const bytes = new Uint8Array(TILE_PIXELS * TILE_PIXELS * 4);
  const keys = new Set();
  const { descent, uniforms, update } = harness(async (key) => { keys.add(key); return bytes; });
  update(.5, .32);
  assert.equal(descent.ready(6, JALANDHAR.lat, JALANDHAR.lon), false);
  await flush();
  update(.5, .32);
  assert.ok([...keys].some((key) => key.startsWith('6/')));
  assert.ok(descent.ready(6, JALANDHAR.lat, JALANDHAR.lon));
  assert.ok(uniforms.tileIndexMap.value.image.data.some((byte) => byte > 0));
  update(0, 0, false);
  assert.equal(uniforms.tileAtlas.value.image.depth, 1);
  assert.equal(descent.ready(6, JALANDHAR.lat, JALANDHAR.lon), false);
  descent.dispose();
});

test('obsolete tile requests cannot publish after reverse traversal', async () => {
  const requests = [];
  const { descent, uniforms, update } = harness((_, signal) =>
    new Promise((resolve) => requests.push({ signal, resolve })));
  update(.5, .32);
  assert.equal(requests.length, 3);
  update(0, 0, false);
  for (const { signal, resolve } of requests) {
    assert.ok(signal.aborted);
    resolve(new Uint8Array(TILE_PIXELS * TILE_PIXELS * 4));
  }
  await flush();
  assert.equal(uniforms.tileAtlas.value.image.depth, 1);
  descent.dispose();
});

test('a rapid forward request reaches the locality handoff and reverse returns to the global parent', async () => {
  const bytes = new Uint8Array(TILE_PIXELS * TILE_PIXELS * 4);
  const { descent, uniforms, update } = harness(async (key) => {
    await access(new URL(`../../public/geo-tiles/${key}.jpg`, import.meta.url));
    return bytes;
  });
  const checkpoint = (level, radius) => descent.ready(level, JALANDHAR.lat, JALANDHAR.lon, radius);
  let current = 0;
  const trace = [];
  for (let frame = 0; frame < 300 && current < .99999; frame++) {
    update(1, current);
    await flush();
    const target = supportedProgress(1, {
      india: checkpoint(6, 1), punjab: checkpoint(9, 1), jalandhar: checkpoint(13, 3),
    });
    current += (target - current) * .13;
    trace.push(current);
    if (frame % 10 === 0) await new Promise((resolve) => setTimeout(resolve, 1));
  }
  assert.ok(current > .9999, `stopped at ${current}`);
  assert.ok(trace.every((value, i) => !i || value >= trace[i - 1]));
  assert.ok(handoffProgress(current) > .9999);
  for (let frame = 0; frame < 100; frame++) {
    current *= .87;
    update(0, current);
  }
  assert.equal(uniforms.tileAtlas.value.image.depth, 1);
  descent.dispose();
});
