import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

test('the isolated benchmark exports articulated shop doors, wheels and decodable geometry', async () => {
  const file = readFileSync(new URL('../assets/brand-benchmark/brand-benchmark.glb', import.meta.url));
  assert.equal(file.toString('ascii', 0, 4), 'glTF');
  const jsonEnd = 20 + file.readUInt32LE(12);
  const data = JSON.parse(file.subarray(20, jsonEnd));
  assert.equal(data.scenes.length, 1);
  const names = data.nodes.map((node) => node.name?.split('.')[0]);
  for (const name of ['store_kirana', 'door_kirana_left', 'door_kirana_right', 'house_0', 'wheel_front', 'wheel_rear']) {
    assert.ok(names.includes(`Benchmark ${name}`), name);
  }
  assert.ok(data.extensionsUsed.includes('EXT_meshopt_compression'));
  await MeshoptDecoder.ready;
  for (const view of data.bufferViews) {
    const compressed = view.extensions?.EXT_meshopt_compression;
    if (!compressed) continue;
    const { byteOffset, byteLength, byteStride, count, mode, filter } = compressed;
    const start = jsonEnd + 8 + (byteOffset ?? 0);
    MeshoptDecoder.decodeGltfBuffer(new Uint8Array(count * byteStride), count, byteStride,
      file.subarray(start, start + byteLength), mode, filter);
  }
});
