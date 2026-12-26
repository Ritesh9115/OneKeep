import { useCallback, useEffect, useRef, useState } from 'react';
import { deliveryApi, isDeliveryDemoMode } from '../services/api/deliveryApi';

const SHARE_EVERY_MS = 15000;
const FRESH_MS = 90000;

const ERROR_STATUS = { 1: 'DENIED', 3: 'WEAK' };

function toLocation(position) {
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracyMeters: position.coords.accuracy || 15,
    capturedAt: position.timestamp || Date.now(),
  };
}

/**
 * The app's only GPS watcher, so the phone is asked once however many maps are on screen.
 * status: OFF | FINDING | LIVE | WEAK | DENIED | UNAVAILABLE
 */
export function useRiderLocation(isOnline) {
  const [status, setStatus] = useState(isOnline ? 'FINDING' : 'OFF');
  const [location, setLocation] = useState(null);
  const [shareFailed, setShareFailed] = useState(false);
  const latestRef = useRef(null);
  const lastSharedRef = useRef(0);

  const handlePosition = useCallback((position) => {
    const next = toLocation(position);
    latestRef.current = next;
    setLocation(next);
    setStatus('LIVE');

    if (isDeliveryDemoMode() || Date.now() - lastSharedRef.current < SHARE_EVERY_MS) return;
    lastSharedRef.current = Date.now();
    deliveryApi
      .sendLocationPing({ ...next, capturedAt: new Date(next.capturedAt).toISOString() })
      .then(() => setShareFailed(false))
      .catch(() => setShareFailed(true));
  }, []);

  const handleError = useCallback((error) => {
    // A timeout while a recent fix exists is normal indoors; keep showing the last good position
    if (error?.code !== 1 && latestRef.current && Date.now() - latestRef.current.capturedAt < FRESH_MS) return;
    setStatus(ERROR_STATUS[error?.code] || 'UNAVAILABLE');
  }, []);

  const retry = useCallback(() => {
    const gps = typeof navigator === 'undefined' ? null : navigator.geolocation;
    if (!gps) {
      setStatus('UNAVAILABLE');
      return;
    }
    setStatus('FINDING');
    gps.getCurrentPosition(handlePosition, handleError, {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 15000,
    });
  }, [handlePosition, handleError]);

  useEffect(() => {
    if (!isOnline) {
      setStatus('OFF');
      setShareFailed(false);
      return undefined;
    }
    retry();
    const gps = typeof navigator === 'undefined' ? null : navigator.geolocation;
    if (typeof gps?.watchPosition !== 'function') return undefined;
    const watchId = gps.watchPosition(handlePosition, handleError, {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 10000,
    });
    return () => gps.clearWatch?.(watchId);
  }, [isOnline, retry, handlePosition, handleError]);

  const getFreshLocation = useCallback(() => {
    const latest = latestRef.current;
    return latest && Date.now() - latest.capturedAt < FRESH_MS ? latest : null;
  }, []);

  return { status, location, shareFailed, retry, getFreshLocation };
}
