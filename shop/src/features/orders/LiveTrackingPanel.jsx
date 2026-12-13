import React, { useState, useEffect, useCallback } from 'react';
import { Truck, MapPin, Clock, RefreshCw, ShieldCheck, AlertCircle } from 'lucide-react';
import { checkoutService } from '../../services/api/checkoutService';

export function LiveTrackingPanel({ trackingNumber }) {
  const [tracking, setTracking] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadTracking = useCallback(
    async (signal) => {
      if (!trackingNumber) return;
      setLoading(true);
      setError('');
      try {
        const data = await checkoutService.getPublicTracking(trackingNumber, signal);
        setTracking(data);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setError(err?.message || 'Live tracking temporarily unavailable.');
        }
      } finally {
        setLoading(false);
      }
    },
    [trackingNumber]
  );

  const isTerminal = ['DELIVERED', 'CANCELLED', 'FAILED'].includes(String(tracking?.taskStatus || '').toUpperCase());

  useEffect(() => {
    const controller = new AbortController();
    loadTracking(controller.signal);
    if (isTerminal) return () => controller.abort();
    const timer = setInterval(() => loadTracking(), 20000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [loadTracking, isTerminal]);

  if (!trackingNumber) return null;

  const progress = Number(tracking?.routeProgressPercent ?? 15);
  const gpsStatus = tracking?.liveTelemetry?.gpsStatus || 'UNAVAILABLE';
  const partnerFirstName = tracking?.liveTelemetry?.partnerFirstName;
  const coarseArea = tracking?.liveTelemetry?.coarsePartnerArea;

  return (
    <div className="mt-2 p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-line)] space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold flex items-center gap-1.5 text-[var(--text-main)]">
          <Truck className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
          Live Tracking · {tracking?.taskStatus || 'DISPATCHED'}
        </span>
        <div className="flex items-center gap-2">
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
              gpsStatus === 'LIVE'
                ? 'bg-emerald-500/15 text-emerald-600'
                : gpsStatus === 'COMPLETED'
                  ? 'bg-emerald-500/15 text-emerald-600'
                  : 'bg-amber-500/15 text-amber-600'
            }`}
          >
            GPS {gpsStatus}
          </span>
          <button type="button" onClick={() => loadTracking()} disabled={loading} className="text-[11px] font-semibold text-[var(--brand-primary)] flex items-center gap-1">
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-1.5 rounded-full bg-[var(--bg-secondary)] overflow-hidden">
        <div className="h-full bg-[var(--brand-primary)] transition-all duration-300" style={{ width: `${Math.min(100, Math.max(5, progress))}%` }} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
        <span className="flex items-center gap-1">
          <Clock className="w-3 h-3" />
          {tracking?.etaMinutes
            ? `Est. arrival in ~${tracking.etaMinutes} min (${tracking.etaSource}${tracking?.etaComputedAt ? ` · ${new Date(tracking.etaComputedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''})`
            : tracking?.estimatedDeliveryAt
              ? `Est. ${new Date(tracking.estimatedDeliveryAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
              : 'ETA updating...'}
        </span>
        {tracking?.liveTelemetry?.lastUpdatedAt && (
          <span>Updated {new Date(tracking.liveTelemetry.lastUpdatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
        )}
      </div>

      {partnerFirstName && (
        <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
          <ShieldCheck className="w-3 h-3 text-emerald-500" />
          <span>Courier: <strong className="text-[var(--text-main)]">{partnerFirstName}</strong></span>
        </p>
      )}

      {coarseArea ? (
        <div className="p-2 rounded-lg bg-[var(--bg-secondary)] flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1 text-[var(--text-muted)]">
            <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
            Courier in nearby area ({coarseArea.approximateLatitude}, {coarseArea.approximateLongitude})
          </span>
          <span className="text-[10px] text-[var(--text-muted)]">~{coarseArea.precisionMeters}m privacy zone</span>
        </div>
      ) : (
        <p className="text-[11px] text-[var(--text-muted)]">
          {gpsStatus === 'OFFLINE' || gpsStatus === 'STALE'
            ? 'Courier GPS signal is currently paused or stale; milestone updates continue.'
            : 'Live area coordinates appear once courier is in active transit.'}
        </p>
      )}

      {Array.isArray(tracking?.events) && tracking.events.length > 0 && (
        <div className="pt-1 border-t border-[var(--border-line)] space-y-1">
          {tracking.events.slice(0, 4).map((ev, i) => (
            <div key={`${ev.eventType}-${i}`} className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
              <span>{ev.description || ev.status}</span>
              <span>{ev.timestamp ? new Date(ev.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</span>
            </div>
          ))}
        </div>
      )}

      {error && (
        <p className="text-[11px] text-amber-600 flex items-center gap-1">
          <AlertCircle className="w-3 h-3" /> {error}
        </p>
      )}
    </div>
  );
}
