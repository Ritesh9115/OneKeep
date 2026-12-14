import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  MapPin,
  Navigation,
  ExternalLink,
  LocateFixed,
  AlertTriangle,
  RefreshCw,
  WifiOff,
  Clock,
} from 'lucide-react';
import { deliveryApi, isDeliveryDemoMode } from '../../services/api/deliveryApi';

const DEMO_FALLBACK_HUBS = [
  { id: 'noida-62', name: 'Noida Sector 62 Dispatch Hub', lat: 28.628, lng: 77.3649 },
  { id: 'cp-delhi', name: 'Connaught Place Central Hub', lat: 28.6315, lng: 77.2167 },
];

function renderRouteSvg(geometry) {
  const coords = geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const lngs = coords.map((c) => c[0]);
  const lats = coords.map((c) => c[1]);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const spanLng = maxLng - minLng || 0.001;
  const spanLat = maxLat - minLat || 0.001;
  const points = coords
    .map(([lng, lat]) => {
      const x = 12 + ((lng - minLng) / spanLng) * 216;
      const y = 76 - ((lat - minLat) / spanLat) * 64;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg viewBox="0 0 240 88" className="w-full h-28 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)]">
      <polyline fill="none" stroke="#FF5722" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" points={points} />
    </svg>
  );
}

export function RouteMapPanel({ tasks, selectedTask: initialSelectedTask, isOnline = true }) {
  const demoMode = isDeliveryDemoMode();
  const [selectedTaskId, setSelectedTaskId] = useState(
    initialSelectedTask ? initialSelectedTask.id : (tasks[0]?.id || '')
  );

  // GPS Telemetry State: 'CHECKING' | 'LIVE' | 'STALE' | 'DENIED' | 'UNAVAILABLE' | 'OFFLINE'
  const [gpsStatus, setGpsStatus] = useState(isOnline ? 'CHECKING' : 'OFFLINE');
  const [gpsCoords, setGpsCoords] = useState(null);
  const [telemetryError, setTelemetryError] = useState('');
  const [syncStatus, setSyncStatus] = useState('IDLE'); // 'IDLE' | 'SYNCED' | 'FAILED'
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [isRetrying, setIsRetrying] = useState(false);

  // Real OSRM route state
  const [routeData, setRouteData] = useState(null);
  const [routeError, setRouteError] = useState('');
  const [routeLoading, setRouteLoading] = useState(false);

  const lastPingMsRef = useRef(0);

  useEffect(() => {
    if (initialSelectedTask?.id) {
      setSelectedTaskId(initialSelectedTask.id);
    }
  }, [initialSelectedTask]);

  const currentTask = tasks.find((t) => t.id === selectedTaskId) || tasks[0];

  const syncLocationToBackend = useCallback(
    async (position) => {
      const liveCoords = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: position.coords.accuracy || 15,
        timestamp: position.timestamp || Date.now(),
      };
      setGpsCoords(liveCoords);
      setGpsStatus('LIVE');
      setTelemetryError('');
      try {
        sessionStorage.setItem('wynkie_rider_session_gps', JSON.stringify(liveCoords));
      } catch {}

      if (demoMode || !isOnline) return;
      const now = Date.now();
      if (now - lastPingMsRef.current < 10000) return;
      lastPingMsRef.current = now;

      try {
        await deliveryApi.sendLocationPing({
          latitude: liveCoords.lat,
          longitude: liveCoords.lng,
          accuracyMeters: liveCoords.accuracy,
          capturedAt: new Date(liveCoords.timestamp).toISOString(),
        });
        setSyncStatus('SYNCED');
        setLastSyncedAt(new Date().toISOString());
      } catch (err) {
        setSyncStatus('FAILED');
        setTelemetryError(err?.message || 'Unable to sync GPS telemetry to server.');
      }
    },
    [demoMode, isOnline]
  );

  const requestLocation = useCallback(() => {
    if (!isOnline) {
      setGpsStatus('OFFLINE');
      return;
    }
    setIsRetrying(true);
    if (typeof window === 'undefined' || !navigator?.geolocation) {
      setGpsStatus('UNAVAILABLE');
      setIsRetrying(false);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        setIsRetrying(false);
        await syncLocationToBackend(pos);
      },
      (err) => {
        setIsRetrying(false);
        if (err?.code === 1) {
          setGpsStatus('DENIED');
          setTelemetryError('Location permission denied. Enable foreground browser GPS to broadcast location.');
        } else if (err?.code === 3) {
          setGpsStatus('STALE');
          setTelemetryError('GPS signal timed out. Retry in an open area.');
        } else {
          setGpsStatus('UNAVAILABLE');
          setTelemetryError('Device GPS unavailable.');
        }
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 30000 }
    );
  }, [isOnline, syncLocationToBackend]);

  // Foreground-only geolocation watch while partner is online
  useEffect(() => {
    if (!isOnline) {
      setGpsStatus('OFFLINE');
      return undefined;
    }
    requestLocation();
    if (typeof window === 'undefined' || !navigator?.geolocation || typeof navigator.geolocation.watchPosition !== 'function') {
      return undefined;
    }
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        syncLocationToBackend(pos);
      },
      (err) => {
        if (err?.code === 1) setGpsStatus('DENIED');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
    );
    return () => {
      if (typeof navigator.geolocation.clearWatch === 'function') {
        navigator.geolocation.clearWatch(watchId);
      }
    };
  }, [isOnline, requestLocation, syncLocationToBackend]);

  // Fetch real OSRM road route for active task (never fake coordinates in live mode)
  const fetchTaskRoute = useCallback(async () => {
    if (!currentTask?.id || demoMode) return;
    setRouteLoading(true);
    setRouteError('');
    try {
      const data = await deliveryApi.getTaskRoute(currentTask.id);
      setRouteData(data);
    } catch (err) {
      setRouteData(null);
      setRouteError(err?.message || 'Road routing service unavailable.');
    } finally {
      setRouteLoading(false);
    }
  }, [currentTask?.id, demoMode]);

  useEffect(() => {
    fetchTaskRoute();
  }, [fetchTaskRoute]);

  if (!currentTask) {
    return (
      <div className="p-8 text-center bg-[var(--bg-card)] rounded-2xl border border-[var(--border-color)]">
        <Navigation className="w-10 h-10 mx-auto text-[var(--text-muted)] opacity-50 mb-2" />
        <h4 className="font-extrabold text-sm text-[var(--text-main)]">No Active Route</h4>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          Accept a delivery task to view live road routing, stops, and ETA.
        </p>
      </div>
    );
  }

  const originLat = gpsCoords?.lat ?? (demoMode ? DEMO_FALLBACK_HUBS[0].lat : currentTask.vendor?.latitude ?? currentTask.pickupLatitude);
  const originLng = gpsCoords?.lng ?? (demoMode ? DEMO_FALLBACK_HUBS[0].lng : currentTask.vendor?.longitude ?? currentTask.pickupLongitude);
  const destinationAddr =
    currentTask.customer?.address ||
    [
      currentTask.dropAddressSnapshot?.addressLine1,
      currentTask.dropAddressSnapshot?.city,
      currentTask.dropAddressSnapshot?.postalCode,
    ]
      .filter(Boolean)
      .join(', ') ||
    `${currentTask.customer?.city || ''}`;
  const googleMapsUrl =
    originLat != null && originLng != null
      ? `https://www.google.com/maps/dir/?api=1&origin=${originLat},${originLng}&destination=${encodeURIComponent(destinationAddr)}`
      : null;

  return (
    <div className="space-y-4">
      {tasks.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {tasks.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSelectedTaskId(t.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                currentTask.id === t.id
                  ? 'bg-[#FF5722] text-white'
                  : 'bg-[var(--bg-card)] text-[var(--text-muted)] border border-[var(--border-color)]'
              }`}
            >
              {t.taskNumber}
            </button>
          ))}
        </div>
      )}

      {/* Honest Foreground GPS Telemetry Status Banner */}
      <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-3 text-xs space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-extrabold">
            {gpsStatus === 'LIVE' ? (
              <>
                <LocateFixed className="w-4 h-4 text-emerald-500" />
                <span className="text-emerald-600 dark:text-emerald-400">VERIFIED LIVE SATELLITE GPS</span>
              </>
            ) : gpsStatus === 'OFFLINE' ? (
              <>
                <WifiOff className="w-4 h-4 text-zinc-500" />
                <span className="text-zinc-500">Rider Offline: Tracking Paused</span>
              </>
            ) : gpsStatus === 'DENIED' ? (
              <>
                <AlertTriangle className="w-4 h-4 text-amber-500" />
                <span className="text-amber-600 dark:text-amber-400">GPS Permission Denied</span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-4 h-4 text-amber-500" />
                <span className="text-amber-600 dark:text-amber-400">GPS {gpsStatus}</span>
              </>
            )}
          </div>
          {isOnline && (
            <button
              type="button"
              onClick={requestLocation}
              disabled={isRetrying}
              className="px-2.5 py-1 rounded-lg bg-[var(--bg-main)] border border-[var(--border-color)] text-[11px] font-bold flex items-center gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${isRetrying ? 'animate-spin' : ''}`} />
              <span>Retry GPS</span>
            </button>
          )}
        </div>
        {demoMode && gpsStatus === 'DENIED' && (
          <div className="pt-1">
            <label htmlFor="demo-hub-fallback" className="sr-only">Dispatch Hub Fallback</label>
            <select
              id="demo-hub-fallback"
              aria-label="Dispatch Hub Fallback"
              defaultValue="noida-62"
              onChange={(e) => {
                try {
                  localStorage.setItem('wynkie_rider_manual_hub', e.target.value);
                } catch {}
              }}
              className="w-full px-2.5 py-1 rounded-lg bg-[var(--bg-main)] border border-[var(--border-color)] text-[11px]"
            >
              {DEMO_FALLBACK_HUBS.map((h) => (
                <option key={h.id} value={h.id}>{h.name}</option>
              ))}
            </select>
          </div>
        )}
        {gpsCoords && gpsStatus === 'LIVE' && (
          <p className="text-[11px] text-[var(--text-muted)] font-mono">
            Device GPS: {gpsCoords.lat.toFixed(4)}°N, {gpsCoords.lng.toFixed(4)}°E (±{Math.round(gpsCoords.accuracy)}m)
            {' · '}
            {syncStatus === 'SYNCED' && lastSyncedAt
              ? `Server Synced ${new Date(lastSyncedAt).toLocaleTimeString()}`
              : syncStatus === 'FAILED'
                ? 'Server Sync Failed'
                : 'Server Sync Pending'}
          </p>
        )}
        {telemetryError && <p className="text-[11px] text-amber-600 dark:text-amber-400">{telemetryError}</p>}
        <p className="text-[10px] text-[var(--text-muted)]">
          Browser/PWA foreground GPS only (expires after 120s if stale; background tracking when closed is not active).
        </p>
      </div>

      {/* Real OSRM Route & ETA Card */}
      <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#FF5722]">DISPATCH ROUTE</span>
            <h4 className="text-xs font-extrabold">{currentTask.taskNumber} · Road Route</h4>
            <p className="text-[11px] text-[var(--text-muted)]">
              {currentTask.vendor?.name || currentTask.pickupAddressSnapshot?.vendorName || 'Pickup Branch'} →{' '}
              {currentTask.customer?.name ||
                currentTask.dropAddressSnapshot?.recipientName ||
                currentTask.dropAddressSnapshot?.name ||
                'Customer'}
            </p>
          </div>
          <button
            type="button"
            onClick={fetchTaskRoute}
            disabled={routeLoading}
            className="text-[11px] font-bold text-[#FF5722] flex items-center gap-1"
          >
            <RefreshCw className={`w-3 h-3 ${routeLoading ? 'animate-spin' : ''}`} />
            <span>Recalculate</span>
          </button>
        </div>

        {routeData ? (
          <div className="space-y-2">
            {renderRouteSvg(routeData.geometry)}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                Est. {routeData.etaMinutes} min · {(routeData.distanceMeters / 1000).toFixed(2)} km
              </span>
              <span className="text-[10px] text-[var(--text-muted)] uppercase">
                {routeData.routingProvider} · {routeData.originSource}
              </span>
            </div>
          </div>
        ) : routeError ? (
          <p className="text-[11px] text-amber-600 dark:text-amber-400">{routeError}</p>
        ) : demoMode ? (
          <p className="text-[11px] text-[var(--text-muted)]">Demo preview mode: live OSRM route disabled.</p>
        ) : null}

        <div className="pt-2 border-t border-[var(--border-color)] space-y-1 text-xs">
          <p className="flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-[#FF5722]" />
            <span>
              <strong>Pickup:</strong>{' '}
              {currentTask.vendor?.branch ||
                currentTask.vendor?.name ||
                currentTask.pickupAddressSnapshot?.branchName ||
                currentTask.pickupAddressSnapshot?.name ||
                'Pickup Hub'}
            </span>
          </p>
          <p className="flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-emerald-500" />
            <span><strong>Drop:</strong> {destinationAddr}</span>
          </p>
        </div>

        {googleMapsUrl && (
          <a
            href={googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <span>Open External Turn-by-Turn Maps</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        )}
      </div>
    </div>
  );
}
