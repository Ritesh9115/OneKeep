import React from 'react';
import { Route, MapPin, Navigation } from 'lucide-react';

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
      const x = 10 + ((lng - minLng) / spanLng) * 220;
      const y = 70 - ((lat - minLat) / spanLat) * 60;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg viewBox="0 0 240 80" className="w-full h-24 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)]">
      <polyline fill="none" stroke="#FF5722" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" points={points} />
    </svg>
  );
}

export function PartnerBatchPanel({ batch }) {
  if (!batch) return null;
  const stops = Array.isArray(batch.batchTasks) ? batch.batchTasks : [];
  const nextStop = stops.find(
    (s) => !['DELIVERED', 'CANCELLED', 'FAILED'].includes(s.deliveryTask?.taskStatus)
  );

  return (
    <div className="rounded-2xl border border-[#FF5722]/30 bg-[var(--bg-card)] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Route className="w-4 h-4 text-[#FF5722]" />
          <div>
            <h2 className="text-sm font-extrabold">Active Batch: {batch.batchNumber}</h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              {stops.length} stops · Pickup: {batch.branch?.name || 'Pickup Hub'} ({batch.branch?.city || ''})
            </p>
          </div>
        </div>
        <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-[#FF5722]/15 text-[#FF5722]">
          {batch.status} · {(batch.totalDistanceMeters / 1000).toFixed(2)} km · ~{Math.round(batch.totalDurationSeconds / 60)} min
        </span>
      </div>

      {renderRouteSvg(batch.routeGeometry)}

      {nextStop && (
        <div className="p-2.5 rounded-xl bg-[#FF5722]/10 border border-[#FF5722]/25 text-xs flex items-center justify-between gap-2">
          <span className="font-bold flex items-center gap-1.5">
            <Navigation className="w-3.5 h-3.5 text-[#FF5722]" />
            Next Stop #{nextStop.stopSequence}: {nextStop.deliveryTask?.taskNumber}
          </span>
          <span className="text-[11px] font-semibold">{nextStop.deliveryTask?.taskStatus}</span>
        </div>
      )}

      <div className="space-y-1.5">
        {stops.map((stop) => (
          <div
            key={stop.id}
            className="p-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] flex items-center justify-between text-xs"
          >
            <div className="flex items-center gap-2">
              <MapPin className="w-3.5 h-3.5 text-[#FF5722]" />
              <span>
                <strong>Stop #{stop.stopSequence}</strong> · {stop.deliveryTask?.taskNumber}
              </span>
            </div>
            <span className="text-[11px] font-bold text-[var(--text-muted)]">
              {stop.deliveryTask?.taskStatus} · {(stop.legDistanceMeters / 1000).toFixed(2)} km
            </span>
          </div>
        ))}
      </div>

      <p className="text-[10px] text-[var(--text-muted)]">
        Each order in this batch still requires its own individual customer OTP and Digital POD verification below.
      </p>
    </div>
  );
}
