// =========================================================================
// WYNKIE Shop — Shake Detector
// Recognises a deliberate back-and-forth shake and ignores walking, tilting,
// picking the phone up or putting it down.
// =========================================================================

const FORCE = 13; // m/s² beyond gravity; walking stays around 3-6
const SWINGS = 4; // changes of direction that make up a shake
const SWING_WINDOW_MS = 1200;
const COOLDOWN_MS = 1500;

export function createShakeDetector(onShake) {
  let gravity = null;
  let lastSwing = null;
  let swingTimes = [];
  let quietUntil = 0;

  return function handleMotion(event, now = Date.now()) {
    const pure = event?.acceleration;
    let force = null;
    if (pure && pure.x != null && pure.y != null && pure.z != null) {
      force = [pure.x, pure.y, pure.z];
    } else {
      // Older phones only report acceleration including gravity: estimate gravity and subtract it
      const raw = event?.accelerationIncludingGravity;
      if (!raw || raw.x == null || raw.y == null || raw.z == null) return;
      const sample = [raw.x, raw.y, raw.z];
      gravity = gravity ? gravity.map((g, i) => g * 0.9 + sample[i] * 0.1) : sample;
      force = sample.map((value, i) => value - gravity[i]);
    }

    if (now < quietUntil || Math.hypot(...force) < FORCE) return;

    // Only count a peak that points the opposite way from the previous one
    const reversed = !lastSwing || lastSwing.reduce((sum, value, i) => sum + value * force[i], 0) < 0;
    if (!reversed) return;
    lastSwing = force;
    swingTimes = [...swingTimes.filter((time) => now - time < SWING_WINDOW_MS), now];

    if (swingTimes.length >= SWINGS) {
      swingTimes = [];
      lastSwing = null;
      quietUntil = now + COOLDOWN_MS;
      onShake();
    }
  };
}

export function isShakeSupported() {
  return typeof window !== 'undefined' &&
    typeof window.DeviceMotionEvent !== 'undefined' &&
    (navigator.maxTouchPoints || 0) > 0;
}

/** iPhones only share motion data after the user allows it. Must be called from a tap. */
export async function requestMotionAccess() {
  const request = typeof DeviceMotionEvent !== 'undefined' ? DeviceMotionEvent.requestPermission : null;
  if (typeof request !== 'function') return true;
  try {
    return (await request.call(DeviceMotionEvent)) === 'granted';
  } catch {
    return false;
  }
}
