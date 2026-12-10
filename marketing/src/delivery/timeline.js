import { CatmullRomCurve3, Vector3 } from 'three';
import { DELIVERY_VENDOR } from './vendors.js';
import { beat, clamp } from '../earth/math.js';

export const GEO_END = .62;
export const DELIVERY_START = .46;
export const DELIVERY_END = .88;
export const ECOSYSTEM_START = .945;
export const ecosystemProgress = (progress) => beat(progress, ECOSYSTEM_START, 1);
export const WHEEL_RADIUS = .282;

export const geoProgress = (progress) => clamp(progress / GEO_END);
export const localityProgress = (progress) => clamp((progress - GEO_END) / (1 - GEO_END));
export const STREET_SWITCH = .16;
export const streetVeil = (progress) => progress <= STREET_SWITCH ? beat(progress, 0, .105) : 1 - beat(progress, .215, .34);

export function advanceLocality(current, target, seconds, blend) {
  if (Math.abs(target - current) < .00005) return target;
  const maxStep = seconds * 1.06;
  return current + clamp((target - current) * blend, -maxStep, maxStep);
}

export function chapterLabel(progress) {
  return progress < .32 ? 'Jalandhar-inspired neighbourhood' :
    progress < DELIVERY_START ? `Pickup · ${DELIVERY_VENDOR.name}` :
    progress < DELIVERY_END ? 'On the way to the customer' :
    progress < ECOSYSTEM_START ? 'Order arrives at the customer gate' : 'Your world. Your marketplace.';
}

export function makeRoad() {
  // East/up/south in metres. The wheels enter the marked road from the south curb
  // and stop outside the northern residential kerb.
  const start = DELIVERY_VENDOR.x - 2.2;
  const points = [[start,0,3.02],[start+2.9,0,2.41],[start+6.1,0,1.92],[-3.5,0,1.84],
    [3,0,1.35],[7.2,0,.08],[10.6,0,-1.55],[12.5,0,-3.02]];
  const path = new CatmullRomCurve3(points.map((point) => new Vector3(...point)));
  path.arcLengthDivisions = 160;
  const length = path.getLength();
  const back = new Vector3();
  const ahead = new Vector3();
  const further = new Vector3();

  return {
    sample(progress, result) {
      const phase = clamp((progress - DELIVERY_START) / (DELIVERY_END - DELIVERY_START));
      const t = phase * phase * phase * (phase * (phase * 6 - 15) + 10);
      path.getPointAt(t, result.position);
      path.getPointAt(Math.max(0,t-.008), back);
      path.getPointAt(Math.min(1,t+.008), ahead);
      path.getPointAt(Math.min(1,t+.025), further);
      const yaw = Math.atan2(back.x-ahead.x, back.z-ahead.z);
      const next = Math.atan2(result.position.x-further.x, result.position.z-further.z);
      const delta = next-yaw;
      result.yaw = yaw;
      result.steer = t >= .995 ? 0 : clamp(Math.atan2(Math.sin(delta),Math.cos(delta))*2.4,-.24,.24);
      result.rock = Math.sin(t*Math.PI) * Math.sin(length*t*2.5) * .011;
      result.roll = clamp(result.steer*.58, -.15,.15) * Math.sin(t*Math.PI);
      result.wheel = length*t/WHEEL_RADIUS;
      return result;
    },
  };
}
