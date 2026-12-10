export function requestBrowserLocation({ timeoutMs = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Browser geolocation is not supported on this device. Please enter coordinates manually.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos?.coords?.latitude);
        const lng = Number(pos?.coords?.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
          reject(new Error('Received invalid coordinates. Please enter latitude and longitude manually.'));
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
          reject(new Error('Location permission was denied. You can still enter your store coordinates manually.'));
        } else if (err?.code === 3) {
          reject(new Error('Location request timed out. Please retry or enter coordinates manually.'));
        } else {
          reject(new Error('Unable to detect location right now. Please enter coordinates manually.'));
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
