export function requestBrowserLocation({ timeoutMs = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('This device cannot share its location. You can type it in instead.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos?.coords?.latitude);
        const lng = Number(pos?.coords?.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
          reject(new Error('We could not read your location. You can type it in instead.'));
          return;
        }
        resolve({
          latitude: lat.toFixed(6),
          longitude: lng.toFixed(6),
          accuracyMeters: Number.isFinite(pos?.coords?.accuracy) ? Math.round(pos.coords.accuracy) : null,
        });
      },
      (err) => {
        if (err?.code === 1) {
          reject(new Error('Location is turned off for this site. Allow it in your browser, or type the location in.'));
        } else if (err?.code === 3) {
          reject(new Error('Finding your location took too long. Try again or type it in.'));
        } else {
          reject(new Error('We could not find your location. You can type it in instead.'));
        }
      },
      {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 60_000,
      }
    );
  });
}
