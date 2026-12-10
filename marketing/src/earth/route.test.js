import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Vector3 } from 'three';
import { hasTile, imageryLevel, tileIndex } from './tile-grid.js';
import { DESCENT_STOPS, EARTH_RADIUS_METRES, handoffProgress, JALANDHAR, routeAltitude, supportedProgress, wgs84Position } from './route.js';

test('descent is deterministic, monotonic and stops before missing detail', () => {
  const progress = Array.from({ length: 501 }, (_, i) => i / 500);
  const altitude = progress.map(routeAltitude);
  assert.deepEqual(progress.toReversed().map(routeAltitude), altitude.toReversed());
  assert.ok(altitude.every((value, i) => i === 0 || value <= altitude[i - 1]));
  for (const [section, height] of DESCENT_STOPS) assert.ok(Math.abs(routeAltitude(section) - height) < 1e-6);
  assert.equal(supportedProgress(1, {}), .32);
  assert.equal(supportedProgress(1, { india: true }), .46);
  assert.equal(supportedProgress(1, { india: true, punjab: true }), .65);
  assert.equal(supportedProgress(1, { india: true, punjab: true, jalandhar: true }), 1);
  assert.equal(routeAltitude(1), 30_000);
  assert.equal(supportedProgress(.4, { india: true, punjab: true, jalandhar: true }), .4);
});

test('city coverage is present on each quadtree level and WGS84 poses remain outside the Earth', () => {
  for (let z = 4; z <= 13; z++) {
    const { x, y } = tileIndex(JALANDHAR.lat, JALANDHAR.lon, z);
    assert.ok(hasTile(z, x, y));
  }
  const position = new Vector3();
  wgs84Position(0, 0, 0, position);
  assert.ok(Math.abs(position.x * EARTH_RADIUS_METRES - 6_378_137) < .001);
  wgs84Position(Math.PI / 2, 0, 0, position);
  assert.ok(Math.abs(position.y * EARTH_RADIUS_METRES - 6356752.314245) < .001);
  wgs84Position(JALANDHAR.lat * Math.PI / 180, JALANDHAR.lon * Math.PI / 180, 30_000, position);
  assert.ok(position.length() > 1.004);
  assert.equal(imageryLevel(.88), 13);
});

test('the locality transition only begins after the camera has reached its supported depth', () => {
  assert.equal(handoffProgress(.9), 0);
  assert.ok(handoffProgress(.95) > 0 && handoffProgress(.95) < 1);
  assert.equal(handoffProgress(1), 1);
  assert.equal(routeAltitude(.91), routeAltitude(.99));
});

test('locality GLB retains storefront identities and its meshopt data decodes', async () => {
  const file = readFileSync(new URL('../../assets/locality/jalandhar.glb', import.meta.url));
  assert.equal(file.toString('ascii', 0, 4), 'glTF');
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + jsonLength));
  const bin = file.subarray(28 + jsonLength);
  assert.deepEqual(json.nodes.flatMap((node) => node.extras?.shopId || []).sort(),
    ['concept-cafe', 'concept-grocery', 'concept-pharmacy']);
  await MeshoptDecoder.ready;
  const compressed = json.bufferViews.flatMap((view) => view.extensions?.EXT_meshopt_compression || []);
  assert.ok(compressed.length > 0);
  for (const view of compressed) {
    const { count, byteOffset = 0, byteLength, byteStride, mode, filter } = view;
    const bytes = new Uint8Array(count * byteStride);
    assert.doesNotThrow(() => MeshoptDecoder.decodeGltfBuffer(bytes, count, byteStride,
      bin.subarray(byteOffset, byteOffset + byteLength), mode, filter));
  }
});

test('the descent artifacts match the recorded asset manifest', () => {
  const root = new URL('../../', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('ASSET_MANIFEST.json', root)));
  const { phase2 } = manifest;
  for (const entry of [...phase2.files, ...manifest.recovery.files]) {
    if (entry.path.endsWith('.blend')) continue; // Authoring scenes stay in the studio project.
    const data = readFileSync(new URL(entry.path, root));
    assert.equal(data.length, entry.bytes, entry.path);
    assert.equal(createHash('sha256').update(data).digest('hex'), entry.sha256, entry.path);
  }
});
