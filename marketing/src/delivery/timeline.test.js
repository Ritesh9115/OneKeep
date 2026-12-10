import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Vector3 } from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { advanceLocality, DELIVERY_END, DELIVERY_START, GEO_END, ecosystemProgress, ECOSYSTEM_START, geoProgress, localityProgress, makeRoad, STREET_SWITCH, streetVeil, WHEEL_RADIUS } from './timeline.js';

test('locality is gated behind the geographical endpoint and the reversible cut stays covered', () => {
  assert.equal(localityProgress(GEO_END), 0);
  assert.equal(geoProgress(GEO_END), 1);
  assert.equal(geoProgress(.9), 1);
  assert.equal(streetVeil(0), 0);
  assert.equal(streetVeil(1), 0);
  for (const [from,to] of [[0,1],[1,0]]) {
    let value = from;
    let crossed = false;
    for (let frame=0; frame<70; frame++) {
      const next = advanceLocality(value,to,.1,.45);
      if ((value >= STREET_SWITCH) !== (next >= STREET_SWITCH)) {
        assert.ok(streetVeil(next) > .98);
        crossed = true;
      }
      value=next;
    }
    assert.ok(crossed);
  }
});

test('both scooter axles remain inside the road width and roll back with scroll', () => {
  const road = makeRoad();
  const values = Array.from({ length: 401 }, (_, index) => index/400);
  function sample(p) {
    const out = road.sample(p, { position:new Vector3() });
    const wheelbaseOffset = .65 * Math.cos(out.yaw);
    const tyreExtent = WHEEL_RADIUS * Math.abs(Math.cos(out.yaw)) + .054 * Math.abs(Math.sin(out.yaw));
    assert.ok(Math.abs(out.position.z + wheelbaseOffset) + tyreExtent < 4);
    assert.ok(Math.abs(out.position.z - wheelbaseOffset) + tyreExtent < 4);
    assert.ok(Math.abs(out.steer) <= .24 && Math.abs(out.roll) <= .15);
    return [...out.position.toArray(), out.wheel, out.yaw, out.steer, out.roll];
  }
  const forward = values.map(sample);
  assert.deepEqual(values.toReversed().map(sample),forward.toReversed());
  assert.ok(forward.every((pose,index) => index===0 || pose[3]>=forward[index-1][3]));
  assert.deepEqual(sample(0),sample(DELIVERY_START));
  assert.deepEqual(sample(1),sample(DELIVERY_END));
  assert.ok(sample(1)[3] * WHEEL_RADIUS > 25);
});

test('the authored street GLB includes the rider, scooter and the exact axle pivots and decompresses', async () => {
  const file = readFileSync(new URL('../../public/story/wynkie-cinematic.glb',import.meta.url));
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20,20+jsonLength));
  const bin = file.subarray(28+jsonLength);
  const nodes = new Map(json.nodes.map((node) => [node.extras?.wynkieRole ?? node.name,node]));
  for (const name of ['sign_bakery','glow_bakery','door_bakery_left','door_bakery_right','sign_pharmacy','glow_pharmacy','door_pharmacy_left','door_pharmacy_right','sign_kirana','glow_kirana','bike','rider','head','store_kirana','store_pharmacy','store_bakery','door_kirana_left','door_kirana_right','house_0','house_1','wheel_front','wheel_rear']) {
    assert.ok(nodes.has(name), name);
  }
  const caseParts = nodes.get('bike').children.map((index) => json.nodes[index].extras?.wynkieRole);
  assert.deepEqual(new Set(caseParts), new Set(['Enamel delivery case lid', 'Peach case reflector']));
  for (const [name,z] of [['wheel_front',-.65],['wheel_rear',.65]]) {
    const [x,y,actual] = nodes.get(name).translation;
    assert.equal(x,0);
    assert.ok(Math.abs(y-WHEEL_RADIUS)<1e-5 && Math.abs(actual-z)<1e-5);
  }
  const compressed = json.bufferViews.flatMap((view) => view.extensions?.EXT_meshopt_compression || []);
  assert.ok(compressed.length > 0);
  await MeshoptDecoder.ready;
  for (const view of compressed) {
    const { count, byteOffset = 0, byteLength, byteStride, mode, filter } = view;
    MeshoptDecoder.decodeGltfBuffer(new Uint8Array(count * byteStride),count,byteStride,
      bin.subarray(byteOffset,byteOffset+byteLength),mode,filter);
  }
});

test('the served gzip variant decompresses to the canonical GLB', () => {
  const file = new URL('../../public/story/wynkie-cinematic.glb', import.meta.url);
  const compressed = new URL('../../public/story/wynkie-cinematic.glb.gz', import.meta.url);
  assert.deepEqual(gunzipSync(readFileSync(compressed)), readFileSync(file));
});

test('the ecosystem pullback begins after arrival and is deterministic in reverse', () => {
  assert.equal(ecosystemProgress(DELIVERY_END), 0);
  assert.equal(ecosystemProgress(ECOSYSTEM_START), 0);
  assert.equal(ecosystemProgress(1), 1);
  const steps = Array.from({ length: 61 }, (_, index) => ECOSYSTEM_START + (1 - ECOSYSTEM_START) * index / 60);
  const forward = steps.map(ecosystemProgress);
  assert.ok(forward.every((value, index) => index === 0 || value >= forward[index - 1]));
  assert.deepEqual(steps.reverse().map(ecosystemProgress), forward.reverse());
});
