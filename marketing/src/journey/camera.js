// The camera path for the scroll journey, and the maths that turns a place on
// Earth into a point on the screen. Kept free of the DOM so it can be tested.
const RAD = Math.PI / 180;

export const JALANDHAR = Object.freeze({ lon: 75.5775, lat: 31.3185 });

// reach: how much of the Earth fits in half the screen height, in Earth radii.
// tilt: how far the camera leans, in radians.
const PATH = [
  { at: 0, lon: 66, lat: 19, reach: 1.42, tilt: 0 },
  { at: .1, lon: 71, lat: 21, reach: 1.32, tilt: 0 },
  { at: .26, lon: 78.4, lat: 23.5, reach: .37, tilt: 0 },
  { at: .4, lon: 75.75, lat: 31.25, reach: .04, tilt: .12 },
  { at: .53, lon: JALANDHAR.lon, lat: 31.3, reach: .0058, tilt: .3 },
  // Upright again at the end: the 3D market is first seen from straight above too.
  { at: .72, lon: JALANDHAR.lon, lat: JALANDHAR.lat, reach: .0017, tilt: .22 },
  { at: 1, lon: JALANDHAR.lon, lat: JALANDHAR.lat, reach: .00036, tilt: 0 },
];

export const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export function ramp(value, from, to) {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
}

// Monotone cubic interpolation: a value never stalls or overshoots between stops.
export function track(x, values) {
  const slope = values.slice(1).map((v, i) => (v - values[i]) / (x[i + 1] - x[i]));
  const tangent = values.map((_, i) => {
    if (i === 0 || i === values.length - 1) return 0;
    const [a, b] = [slope[i - 1], slope[i]];
    return a * b <= 0 ? 0 : 2 / (1 / a + 1 / b);
  });
  return (at) => {
    let i = 0;
    while (i < x.length - 2 && at > x[i + 1]) i++;
    const h = x[i + 1] - x[i];
    const t = clamp((at - x[i]) / h);
    const [t2, t3] = [t * t, t * t * t];
    return (2 * t3 - 3 * t2 + 1) * values[i] + (t3 - 2 * t2 + t) * h * tangent[i] +
      (3 * t2 - 2 * t3) * values[i + 1] + (t3 - t2) * h * tangent[i + 1];
  };
}
const smoothTrack = (values) => track(PATH.map((p) => p.at), values);
const lonAt = smoothTrack(PATH.map((p) => p.lon));
const latAt = smoothTrack(PATH.map((p) => p.lat));
const reachAt = smoothTrack(PATH.map((p) => Math.log(p.reach)));
const tiltAt = smoothTrack(PATH.map((p) => p.tilt));

// room: where the globe has to sit at the start to stay clear of the headline.
export function cameraAt(progress, aspect = 1.6, room) {
  const p = clamp(progress);
  const portrait = clamp((1.15 - aspect) / .6);
  // Leave room for the headline: beside the globe on wide screens, above it on phones.
  const away = 1 - ramp(p, .04, .24);
  return {
    lon: lonAt(p),
    lat: latAt(p),
    reach: Math.exp(reachAt(p)) * (1 + portrait * .75 * (1 - ramp(p, .3, .5))),
    tilt: tiltAt(p),
    shiftX: (room ? room.x : aspect * .43 * (1 - portrait)) * away,
    shiftY: (room ? room.y : -.42 * portrait) * away,
  };
}

// On phones the flight stops above the whole city, upright, where a street map takes over.
const CITY = .7;
export function phoneCamera(progress, aspect, room) {
  const camera = cameraAt(clamp(progress) * CITY, aspect, room);
  return { ...camera, tilt: camera.tilt * (1 - ramp(progress, .68, .88)) };
}

const LENS = 2.2;
export const lens = LENS;

// Place on Earth -> screen, as fractions of the stage. Accurate near the camera centre.
export function toScreen(lon, lat, camera, aspect) {
  const c = camera.lat * RAD;
  const dLon = (lon - camera.lon) * RAD;
  const dLat = (lat - camera.lat) * RAD;
  const cosLat = Math.cos(lat * RAD);
  const gx = cosLat * Math.sin(dLon) / camera.reach;
  // sin(lat)cos(c) - cos(lat)sin(c)cos(dLon), rearranged to keep precision at street level.
  const gy = (Math.sin(dLat) + 2 * cosLat * Math.sin(c) * Math.sin(dLon / 2) ** 2) / camera.reach;
  const depth = 1 + gy * Math.sin(camera.tilt) / LENS;
  const sx = gx / depth + camera.shiftX;
  const sy = gy * Math.cos(camera.tilt) / depth + camera.shiftY;
  return { x: .5 + sx / aspect / 2, y: .5 - sy / 2, near: depth > .2 };
}
