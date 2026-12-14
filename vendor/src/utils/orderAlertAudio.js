const SOUND_PREF_KEY = 'wynkie_vendor_order_sound';
let sharedAudioCtx = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

export function isOrderSoundEnabled() {
  try {
    return typeof window !== 'undefined'
      ? window.localStorage?.getItem(SOUND_PREF_KEY) !== 'false'
      : true;
  } catch {
    return true;
  }
}

export function setOrderSoundEnabled(enabled) {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
    }
  } catch {
    // Ignore storage errors
  }
}

export function unlockOrderAudio() {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => {});
    }
  } catch {
    // Ignore WebAudio restrictions
  }
}

export function playOrderRingtone({ force = false } = {}) {
  if (!force && !isOrderSoundEnabled()) return false;
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const bursts = [0, 0.52];
    const notes = [880, 1174.66, 1318.51];
    bursts.forEach((burstOffset) => {
      notes.forEach((freq, idx) => {
        const start = now + burstOffset + idx * 0.12;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.24, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.26);
      });
    });
    return true;
  } catch {
    return false;
  }
}

export async function requestOrderNotificationPermission() {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    if (window.Notification.permission === 'default') {
      return await window.Notification.requestPermission();
    }
    return window.Notification.permission;
  } catch {
    return 'denied';
  }
}

export function showBrowserOrderNotification({ orderNumber, totalAmount, count = 1 }) {
  try {
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      window.Notification.permission !== 'granted'
    ) {
      return null;
    }
    const title =
      count > 1
        ? `WYNKIE: ${count} New Orders Received!`
        : `WYNKIE: New Order #${orderNumber}`;
    return new window.Notification(title, {
      body: `Order total: ₹${totalAmount}. Tap to open Vendor Orders & accept.`,
      tag: 'wynkie-vendor-new-order',
      renotify: true,
    });
  } catch {
    return null;
  }
}
