// When everything happens in the market story, as a fraction of its scroll (0-1).
// Kept free of drawing code so the order of events can be tested.
import { ramp, track } from '../journey/camera.js';

export const STEPS = Object.freeze([
  { id: 'market', from: .1, to: .235 },
  { id: 'order', from: .275, to: .355 },
  { id: 'shop', from: .415, to: .518 },
  { id: 'pickup', from: .555, to: .642 },
  { id: 'ride', from: .682, to: .828 },
  { id: 'home', from: .865, to: .945 },
]);

// Metres. x runs east, z runs south; the main road is z = 0.
export const PLACES = Object.freeze({
  shop: { x: -16, z: -9 }, counter: [-16, 1.03, -8.15], buyer: [42.6, .16, 40], phone: [42.32, 1.42, 40.12],
});
// India drives on the left: north lane going east, east lane going south.
export const ARRIVE = [[-64, -2.1], [-40, -2.1], [-24, -2.3], [-17.5, -3.6], [-13.4, -4.7]];
export const DELIVER = [[-13.4, -4.7], [-8.6, -3.4], [-2, -2.2], [10, -2.1], [25, -2.1], [32, -1.2], [36.4, 3.2], [37.7, 9], [37.8, 20], [37.9, 32], [38.5, 38.9]];

export const TIMES = Object.freeze({
  phoneUp: [.27, .3], placed: .345, flight: [.35, .425], pack: [.43, .505], arrive: [.5, .565],
  toHands: [.592, .604], toBox: [.628, .638], drive: [.652, .85], outOfBox: [.862, .872], handOver: [.9, .916],
});

// Where the rider stands or walks: time, x, z. Between equal points the rider stands still.
export const SHOP_WALK = [[.565, -13.4, -4.9], [.573, -14.4, -5.5], [.59, -15.7, -7.2], [.606, -15.7, -7.2], [.626, -14.5, -5.3], [.64, -14.5, -5.3], [.65, -13.4, -4.9]];
export const HOME_WALK = [[.85, 38.5, 38.7], [.858, 39.5, 38.3], [.873, 39.5, 38.3], [.898, 41.6, 39.9], [1, 41.6, 39.9]];

export function walk(keys, time) {
  let i = 0;
  while (i < keys.length - 2 && time > keys[i + 1][0]) i++;
  const [a, b] = [keys[i], keys[i + 1]];
  const t = Math.min(1, Math.max(0, (time - a[0]) / (b[0] - a[0])));
  const length = Math.hypot(b[1] - a[1], b[2] - a[2]);
  const headingOf = (k) => {
    for (let j = k; j >= 0; j--) {
      const [p, q] = [keys[j], keys[j + 1]];
      if (Math.hypot(q[1] - p[1], q[2] - p[2]) > .01) return Math.atan2(q[1] - p[1], q[2] - p[2]);
    }
    return 0;
  };
  const before = i ? headingOf(i - 1) : headingOf(i);
  const turn = Math.atan2(Math.sin(headingOf(i) - before), Math.cos(headingOf(i) - before));
  return {
    x: a[1] + (b[1] - a[1]) * t, z: a[2] + (b[2] - a[2]) * t,
    yaw: before + turn * ramp(t, 0, .35), step: length * t, moving: length > .01 && t > 0 && t < 1,
  };
}

// ---------- camera ----------
const KEYS = [
  // time, camera x y z, looking at x y z
  [0, 8, 520, 1.5, 8, 0, 0],
  [.05, 7, 190, 40, 8, 0, -2],
  [.095, 6, 46, 52, 8.5, 4, -8],
  [.14, 7, 8.5, 25, 9, 6.4, -14],
  [.19, 32, 4.6, 8.5, 34.5, 3.4, -9],
  [.225, 41, 4.4, 9, 44, 3.4, -9],
  [.25, 38, 5.6, 14, 20, 3, 18],
  [.272, 36, 5, 26, 42, 2.4, 40],
  [.295, 38.9, 1.95, 43, 42.5, 1.25, 40.1],
  [.35, 39.5, 1.8, 42.4, 42.4, 1.35, 40.1],
  [.375, 35, 11, 37, 28, 11, 20],
  [.4, 13, 13, 24, 2, 8, 2],
  [.435, -13.6, 2.5, -2.4, -16, 1.45, -9.2],
  [.5, -14.6, 2.15, -3.7, -16, 1.35, -9.2],
  [.55, -9.6, 2.3, -.4, -15.2, 1.15, -6.4],
  [.6, -11.2, 2.1, -1.6, -15.2, 1.15, -6.8],
  [.645, -8.6, 2.1, .4, -14, 1, -5],
  [.7, 4, 5, 8, 4, 1, -2],
  [.8, 36, 4, 12, 38, 1, 30],
  [.86, 35.6, 2.5, 43.6, 40, 1.15, 39.3],
  [.905, 38.6, 1.95, 43.4, 42, 1.3, 40],
  [.945, 38.2, 2.3, 44.6, 42.2, 1.6, 39.8],
  [.97, 27, 24, 66, 34, 2, 24],
  [1, -6, 46, 84, 9, 0, 2],
];
const at = KEYS.map((key) => key[0]);
const lanes = [1, 2, 3, 4, 5, 6].map((i) => track(at, KEYS.map((key) => (i === 2 ? Math.log(key[i]) : key[i]))));

export function storyCamera(time) {
  const [x, y, z, lx, ly, lz] = lanes.map((lane) => lane(time));
  return { x, y: Math.exp(y), z, lx, ly, lz };
}
// While the rider is on the road the camera rides along; the angle is measured from the way they face.
export const rideWeight = (time) => ramp(time, .648, .682) * (1 - ramp(time, .825, .858));
export const rideAngle = track([.645, .69, .73, .765, .8, .86], [-2.1, -1.75, -1.25, -2.35, -2.85, -2.6]);
export const rideDistance = track([.645, .7, .74, .78, .86], [5.5, 6.4, 7.2, 6, 5]);
export { ramp };
