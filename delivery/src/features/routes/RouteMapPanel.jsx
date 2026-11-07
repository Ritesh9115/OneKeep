import React, { useState, useEffect, useCallback } from 'react';
import { 
  MapPin, 
  Navigation, 
  Compass, 
  ExternalLink, 
  PhoneCall, 
  ShieldCheck, 
  Building2, 
  User, 
  ArrowRight,
  Layers,
  LocateFixed,
  AlertTriangle,
  RefreshCw,
  Radio,
  CheckCircle2
} from 'lucide-react';

const FALLBACK_HUBS = [
  { id: 'noida-62', name: 'Noida Sector 62 Dispatch Hub', lat: 28.6280, lng: 77.3649 },
  { id: 'indirapuram', name: 'Indirapuram Express Hub', lat: 28.6415, lng: 77.3712 },
  { id: 'cp-delhi', name: 'Connaught Place Central Hub', lat: 28.6315, lng: 77.2167 },
  { id: 'cybercity', name: 'Gurugram Cyber Hub Point', lat: 28.4950, lng: 77.0895 },
];

export function RouteMapPanel({ tasks, selectedTask: initialSelectedTask, isOnline = true }) {
  const [selectedTaskId, setSelectedTaskId] = useState(
    initialSelectedTask ? initialSelectedTask.id : (tasks[0]?.id || '')
  );

  // GPS Telemetry State: 'CHECKING' | 'LIVE' | 'DENIED' | 'UNAVAILABLE' | 'SIMULATED'
  const [gpsStatus, setGpsStatus] = useState('CHECKING');
  // Transient live coordinates kept in-memory / session-limited storage (never persisted to localStorage)
  const [gpsCoords, setGpsCoords] = useState(() => {
    try {
      const saved = sessionStorage.getItem('wynkie_rider_session_gps');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [selectedHubId, setSelectedHubId] = useState(() => {
    try {
      return localStorage.getItem('wynkie_rider_manual_hub') || 'noida-62';
    } catch {
      return 'noida-62';
    }
  });
  const [isRetrying, setIsRetrying] = useState(false);

  // Acquire or refresh device GPS telemetry
  const requestLocation = useCallback(() => {
    setIsRetrying(true);
    if (typeof window === 'undefined' || !navigator.geolocation) {
      setGpsStatus('UNAVAILABLE');
      setIsRetrying(false);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const liveCoords = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy || 10,
          timestamp: position.timestamp || Date.now(),
        };
        setGpsCoords(liveCoords);
        setGpsStatus('LIVE');
        setIsRetrying(false);
        try {
          // Store transient coordinates in session-limited storage only
          sessionStorage.setItem('wynkie_rider_session_gps', JSON.stringify(liveCoords));
        } catch {}
      },
      (error) => {
        setIsRetrying(false);
        if (error.code === 1) {
          // PERMISSION_DENIED
          setGpsStatus('DENIED');
        } else if (error.code === 2) {
          // POSITION_UNAVAILABLE
          setGpsStatus('UNAVAILABLE');
        } else {
          // TIMEOUT or OTHER
          setGpsStatus('SIMULATED');
        }
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 30000 }
    );
  }, []);

  useEffect(() => {
    requestLocation();
  }, [requestLocation]);

  const activeHub = FALLBACK_HUBS.find((h) => h.id === selectedHubId) || FALLBACK_HUBS[0];

  const handleHubChange = (hubId) => {
    setSelectedHubId(hubId);
    try {
      localStorage.setItem('wynkie_rider_manual_hub', hubId);
    } catch {}
  };

  const currentTask = tasks.find((t) => t.id === selectedTaskId) || tasks[0];

  if (!currentTask) {
    return (
      <div className="p-8 text-center bg-[var(--bg-card)] rounded-2xl border border-[var(--border-line)]">
        <Navigation className="w-10 h-10 mx-auto text-[var(--text-muted)] opacity-50 mb-2" />
        <h4 className="font-extrabold text-sm text-[var(--text-main)]">No Active Route</h4>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          Select or accept a delivery task to view real-time turn-by-turn navigation and map routes.
        </p>
      </div>
    );
  }

  // Determine active coordinates to display and link
  const currentCoords = gpsStatus === 'LIVE' && gpsCoords
    ? gpsCoords
    : { lat: activeHub.lat, lng: activeHub.lng, accuracy: 25 };

  const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&origin=${currentCoords.lat},${currentCoords.lng}&destination=${encodeURIComponent(
    currentTask.customer.address
  )}`;

  return (
    <div className="space-y-4">
      {/* Route Selector if multiple tasks */}
      {tasks.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
          {tasks.map((t) => (
            <button
              key={t.id}
              onClick={() => setSelectedTaskId(t.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                selectedTaskId === t.id
                  ? 'bg-[#FF5722] text-white shadow-sm shadow-[#FF5722]/20'
                  : 'bg-[var(--bg-card)] text-[var(--text-muted)] border border-[var(--border-line)]'
              }`}
            >
              {t.taskNumber} • {t.vendor.name.split(' ')[0]}
            </button>
          ))}
        </div>
      )}

      {/* GPS Status Telemetry Banner (Transparent Disclosure of Live vs Simulated GPS) */}
      <div className="rounded-2xl border p-3 text-xs transition-colors duration-200">
        {gpsStatus === 'LIVE' ? (
          <div className="flex items-center justify-between gap-2 text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 -m-3 p-3 rounded-2xl border border-emerald-500/20">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping" />
              <LocateFixed className="w-4 h-4 text-emerald-500 shrink-0" />
              <div>
                <span className="font-extrabold">VERIFIED LIVE SATELLITE GPS</span>
                <span className="block text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
                  {currentCoords.lat.toFixed(4)}°N, {currentCoords.lng.toFixed(4)}°E (±{Math.round(currentCoords.accuracy)}m)
                </span>
              </div>
            </div>
            <button
              onClick={requestLocation}
              disabled={isRetrying}
              className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-700 dark:text-emerald-300 flex items-center gap-1 transition-colors"
              title="Refresh GPS Fix"
            >
              <RefreshCw className={`w-3 h-3 ${isRetrying ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        ) : gpsStatus === 'DENIED' ? (
          <div className="space-y-2 bg-amber-500/10 -m-3 p-3 rounded-2xl border border-amber-500/20 text-amber-800 dark:text-amber-200">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-extrabold block">GPS Permission Denied</span>
                  <span className="text-[11px] opacity-90">
                    Browser location permission was denied. Live satellite telemetry is unavailable. Showing simulated hub route fallback.
                  </span>
                </div>
              </div>
              <button
                onClick={requestLocation}
                disabled={isRetrying}
                className="shrink-0 px-2.5 py-1 text-[11px] font-bold rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-800 dark:text-amber-200 flex items-center gap-1"
              >
                <RefreshCw className={`w-3 h-3 ${isRetrying ? 'animate-spin' : ''}`} />
                <span>Retry</span>
              </button>
            </div>
            <div className="flex items-center gap-2 pt-1 border-t border-amber-500/20 text-[11px]">
              <span className="font-bold opacity-80 shrink-0">Manual Hub:</span>
              <select
                aria-label="Dispatch Hub Fallback"
                value={selectedHubId}
                onChange={(e) => handleHubChange(e.target.value)}
                className="bg-white/80 dark:bg-zinc-800/80 border border-amber-500/30 rounded-lg px-2 py-0.5 text-[11px] font-medium outline-none"
              >
                {FALLBACK_HUBS.map((hub) => (
                  <option key={hub.id} value={hub.id}>
                    {hub.name} ({hub.lat}°N, {hub.lng}°E)
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : (
          <div className="space-y-2 bg-blue-500/10 -m-3 p-3 rounded-2xl border border-blue-500/20 text-blue-900 dark:text-blue-200">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 animate-pulse" />
                <div>
                  <span className="font-extrabold">[DEMO SIMULATED GPS TELEMETRY]</span>
                  <span className="block text-[11px] opacity-80 font-mono">
                    Simulated Hub: {activeHub.name} ({activeHub.lat.toFixed(4)}°N, {activeHub.lng.toFixed(4)}°E)
                  </span>
                </div>
              </div>
              <button
                onClick={requestLocation}
                disabled={isRetrying}
                className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-blue-500/20 hover:bg-blue-500/30 text-blue-800 dark:text-blue-200 flex items-center gap-1 transition-colors"
              >
                <LocateFixed className="w-3 h-3" />
                <span>Enable Real GPS</span>
              </button>
            </div>
            <div className="flex items-center gap-2 pt-1 border-t border-blue-500/20 text-[11px]">
              <span className="font-bold opacity-80 shrink-0">Select Simulation Hub:</span>
              <select
                aria-label="Simulation Hub Selector"
                value={selectedHubId}
                onChange={(e) => handleHubChange(e.target.value)}
                className="bg-white/80 dark:bg-zinc-800/80 border border-blue-500/30 rounded-lg px-2 py-0.5 text-[11px] font-medium outline-none"
              >
                {FALLBACK_HUBS.map((hub) => (
                  <option key={hub.id} value={hub.id}>
                    {hub.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Offline Status Warning */}
      {!isOnline && (
        <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            <strong>Rider Offline:</strong> Location telemetry broadcasts and dispatch updates are paused. Switch to <strong>ONLINE</strong> in the header to resume live routing.
          </span>
        </div>
      )}

      {/* Primary Map Simulation Card */}
      <div className="relative rounded-3xl overflow-hidden border border-[var(--border-line)] bg-zinc-900 shadow-lg text-white">
        {/* Visual Map Surface */}
        <div className="relative h-64 sm:h-80 w-full bg-gradient-to-br from-zinc-900 via-zinc-800 to-zinc-950 p-6 flex flex-col justify-between overflow-hidden">
          {/* Subtle Grid Pattern Overlay */}
          <div 
            className="absolute inset-0 opacity-15 pointer-events-none"
            style={{
              backgroundImage: 'radial-gradient(circle at 1px 1px, #ffffff 1px, transparent 0)',
              backgroundSize: '24px 24px',
            }}
          />

          {/* Top Overlaid Route Metrics Bar */}
          <div className="relative z-10 flex items-center justify-between gap-2 bg-black/60 backdrop-blur-md px-3.5 py-2 rounded-2xl border border-white/10 text-xs">
            <div className="flex items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${gpsStatus === 'LIVE' ? 'bg-emerald-400 animate-ping' : 'bg-blue-400'}`} />
              <span className="font-extrabold tracking-wide text-white">
                {gpsStatus === 'LIVE' ? 'GPS LIVE ROUTE' : 'DISPATCH ROUTE (SIMULATED)'}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-bold text-[#FF8A65]">{currentTask.distanceKm} KM</span>
              <span className="text-zinc-400">|</span>
              <span className="font-bold text-white">~{currentTask.estimatedMinutes} MINS</span>
            </div>
          </div>

          {/* Visual Route Path Canvas SVG */}
          <div className="relative z-10 my-auto flex items-center justify-around px-2">
            {/* 1. Rider Point */}
            <div className="flex flex-col items-center">
              <div className={`w-10 h-10 rounded-2xl text-white flex items-center justify-center shadow-lg ring-4 ${
                gpsStatus === 'LIVE'
                  ? 'bg-emerald-500 shadow-emerald-500/40 ring-emerald-500/20 animate-bounce'
                  : 'bg-blue-600 shadow-blue-500/40 ring-blue-500/20'
              }`}>
                <Navigation className="w-5 h-5 rotate-45" />
              </div>
              <span className="mt-1.5 text-[10px] font-extrabold uppercase bg-zinc-900/90 text-white px-2 py-0.5 rounded-full border border-white/20">
                You ({gpsStatus === 'LIVE' ? 'Live GPS' : 'Hub Anchor'})
              </span>
            </div>

            {/* Connecting Route Line 1 */}
            <div className="flex-1 mx-2 relative flex items-center">
              <div className="w-full h-[3px] bg-gradient-to-r from-emerald-500 to-blue-500 rounded-full" />
              <div className="absolute left-1/2 -translate-x-1/2 -top-2 text-[9px] font-mono text-zinc-400 bg-black/80 px-1 rounded">
                0.8 km
              </div>
            </div>

            {/* 2. Vendor Hub Point */}
            <div className="flex flex-col items-center">
              <div className="w-10 h-10 rounded-2xl bg-blue-500 text-white flex items-center justify-center shadow-lg shadow-blue-500/40 ring-4 ring-blue-500/20">
                <Building2 className="w-5 h-5" />
              </div>
              <span className="mt-1.5 text-[10px] font-extrabold uppercase bg-blue-950/80 text-blue-300 px-2 py-0.5 rounded-full border border-blue-500/30">
                Merchant
              </span>
            </div>

            {/* Connecting Route Line 2 */}
            <div className="flex-1 mx-2 relative flex items-center">
              <div className="w-full h-[3px] bg-gradient-to-r from-blue-500 to-[#FF5722] rounded-full" />
              <div className="absolute left-1/2 -translate-x-1/2 -top-2 text-[9px] font-mono text-zinc-400 bg-black/80 px-1 rounded">
                1.6 km
              </div>
            </div>

            {/* 3. Customer Destination Point */}
            <div className="flex flex-col items-center">
              <div className="w-10 h-10 rounded-2xl bg-[#FF5722] text-white flex items-center justify-center shadow-lg shadow-[#FF5722]/40 ring-4 ring-[#FF5722]/20">
                <User className="w-5 h-5" />
              </div>
              <span className="mt-1.5 text-[10px] font-extrabold uppercase bg-orange-950/80 text-orange-300 px-2 py-0.5 rounded-full border border-[#FF5722]/30">
                Customer
              </span>
            </div>
          </div>

          {/* Bottom Floating Control Bar */}
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-300 font-mono">
              {gpsStatus === 'LIVE' ? (
                `GPS: ${currentCoords.lat.toFixed(4)}°N, ${currentCoords.lng.toFixed(4)}°E (±${Math.round(currentCoords.accuracy)}m)`
              ) : (
                `[SIMULATED]: ${currentCoords.lat.toFixed(4)}°N, ${currentCoords.lng.toFixed(4)}°E (${activeHub.name})`
              )}
            </span>
            <a
              href={googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white font-extrabold text-xs shadow-md transition-colors"
            >
              <span>Turn-by-Turn</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        {/* Step-by-Step Waypoint Card */}
        <div className="p-4 bg-[var(--bg-card)] text-[var(--text-main)] border-t border-[var(--border-line)] space-y-3">
          <div className="flex items-start gap-3">
            <div className="w-7 h-7 rounded-xl bg-blue-500/10 text-blue-600 flex items-center justify-center shrink-0 mt-0.5 font-black text-xs">
              1
            </div>
            <div>
              <p className="font-extrabold text-xs text-[var(--text-main)]">
                Pickup: {currentTask.vendor.name}
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">{currentTask.vendor.branch}</p>
              <p className="text-[10px] text-blue-600 font-medium mt-0.5">
                Instruction: {currentTask.pickupInstructions}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <div className="w-7 h-7 rounded-xl bg-[#FF5722]/10 text-[#FF5722] flex items-center justify-center shrink-0 mt-0.5 font-black text-xs">
              2
            </div>
            <div>
              <p className="font-extrabold text-xs text-[var(--text-main)]">
                Dropoff: {currentTask.customer.name}
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">{currentTask.customer.address}</p>
              {currentTask.customer.instructions && (
                <p className="text-[10px] text-[#FF5722] font-medium mt-0.5">
                  Doorstep note: "{currentTask.customer.instructions}"
                </p>
              )}
            </div>
          </div>

          {/* Emergency Hotline Button */}
          <div className="pt-2 flex items-center justify-between border-t border-[var(--border-line)]">
            <div className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <ShieldCheck className="w-4 h-4 text-emerald-500" />
              <span>24/7 Field Safety Coverage</span>
            </div>
            <a
              href="tel:1800996543"
              className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1"
            >
              <PhoneCall className="w-3.5 h-3.5" /> Rider SOS Helpline
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
