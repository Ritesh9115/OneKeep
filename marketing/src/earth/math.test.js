import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { routeAltitude } from './route.js';
import { beat, cameraDistance, coordinates, coversRegion, damping, journeyProgress, localPosition, openingExit, renderPixelRatio, sceneProgress } from './math.js';

const equivalent = (actual, expected, tolerance = 1e-12) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`);
};

test('coordinates map East and North to the matching Three.js sphere UV axes', () => {
  const vector = (latitude, longitude, expected) =>
    coordinates(latitude, longitude).forEach((value, index) => equivalent(value, expected[index]));
  vector(0, 0, [1, 0, 0]);
  vector(0, 90, [0, 0, -1]);
  vector(0, -90, [0, 0, 1]);
  vector(90, 0, [0, 1, 0]);
  vector(0, 180, [-1, 0, 0]);
  vector(0, -180, [-1, 0, 0]);
});

test('camera travel has deterministic endpoints and reverses over the same path', () => {
  const route = [100, 0, -100, -200, -300, -500, -600];
  const sample = (top) => cameraDistance(sceneProgress(top, 500));
  const forward = route.map(sample);
  assert.deepEqual([...route].reverse().map(sample), [...forward].reverse());
  assert.equal(forward[0], 4.2);
  equivalent(forward.at(-1), 2.0);
  for (let i = 1; i < forward.length; i++) assert.ok(forward[i] <= forward[i - 1]);
  assert.equal(sceneProgress(-500, 0), 0);
});

test('damping converges equally at 30 and 60 Hz for a constant target', () => {
  const integrate = (hz) => {
    let value = 0;
    for (let step = 0; step < hz; step++) value += (1 - value) * damping(6, 1 / hz);
    return value;
  };
  equivalent(integrate(30), integrate(60));
  equivalent(integrate(60), damping(6, 1));
  assert.equal(damping(6, 0), 0);
});

test('device location retains coordinates and rejects invalid data', () => {
  assert.deepEqual(localPosition(31.326015, 75.57618), { lat: 31.326015, lon: 75.57618 });
  assert.deepEqual(localPosition(-90, -180), { lat: -90, lon: -180 });
  assert.equal(localPosition(NaN, 0), null);
  assert.equal(localPosition(91, 0), null);
  assert.equal(localPosition(0, 181), null);
  assert.equal(localPosition(undefined, 0), null);
});

test('regional descent diverges only when regional data can contribute', () => {
  assert.equal(beat(.15, .15, .30), 0);
  assert.equal(beat(.30, .15, .30), 1);
  equivalent(beat(.225, .15, .30), .5);
  assert.ok(coversRegion({ lat: 31.326015, lon: 75.57618 }));
  assert.ok(!coversRegion({ lat: 51.5, lon: -.12 }));
  assert.equal(cameraDistance(.76), cameraDistance(.76, true));
  equivalent(cameraDistance(1, true), 1.66);
  assert.ok(cameraDistance(1) > cameraDistance(1, true));
});

test('DPR preserves CSS pixel resolution on usual desktop sizes and caps oversized buffers', () => {
  equivalent(renderPixelRatio(2, 1440, 900, 1.6, 1_900_000), Math.sqrt(1_900_000 / (1440 * 900)));
  assert.equal(renderPixelRatio(2, 1920, 1080, 1.25, 950_000), 1);
  assert.equal(renderPixelRatio(3, 390, 844, 1.25, 950_000), 1.25);
  assert.equal(renderPixelRatio(2, 8192, 4320, 1.6, 1_900_000), .5);
});

test('opening centres at constant distance, holds, then enters the reversible descent', () => {
  const positions = [0, .01, .075, .149, .15, .175, .20, .201, .25, .5, .8, 1];
  const sample = (scroll) => {
    const journey = journeyProgress(scroll);
    return [1 - openingExit(scroll), journey, routeAltitude(journey), cameraDistance(journey)];
  };
  const forward = positions.map(sample);
  assert.deepEqual(positions.toReversed().map(sample), forward.toReversed());
  assert.equal(forward[0][0], 1);
  for (let index = 0; index <= 6; index++) {
    assert.deepEqual(forward[index].slice(1), [0, routeAltitude(0), cameraDistance(0)]);
    if (index >= 4) assert.equal(forward[index][0], 0);
  }
  assert.equal(forward[2][0], .5);
  assert.ok(forward[7][2] < forward[6][2]);
  assert.equal(forward.at(-1)[1], 1);
});

test('desktop and mobile lens shifts centre without changing projected scale or marker offset', () => {
  for (const [width, height, shiftX, shiftY] of [[1440, 900, -.253, 0], [390, 844, 0, .235]]) {
    const camera = new PerspectiveCamera(37, width / height, .1, 30);
    camera.position.z = 4.2;
    camera.updateMatrixWorld();
    const target = new Vector3();
    const marker = new Vector3(.30, .25, .9);
    const edge = new Vector3(.75, 0, 0);
    function project(progress) {
      const shift = 1 - openingExit(progress);
      camera.setViewOffset(width, height, width * shiftX * shift, height * shiftY * shift, width, height);
      const origin = target.clone().project(camera);
      return { origin, span: edge.clone().project(camera).sub(origin), pin: marker.clone().project(camera).sub(origin) };
    }
    const start = project(0);
    for (const progress of [.05, .10, .15, .20]) {
      const view = project(progress);
      equivalent(view.span.x, start.span.x);
      equivalent(view.pin.x, start.pin.x);
      equivalent(view.pin.y, start.pin.y);
    }
    const centre = project(.15).origin;
    equivalent(centre.x, 0);
    equivalent(centre.y, 0);
  }
});
