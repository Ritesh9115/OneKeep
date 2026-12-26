import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigation } from 'lucide-react';
import { deliveryApi, isDeliveryDemoMode } from '../../services/api/deliveryApi';
import { StreetMap } from '../../components/ui/StreetMap';
import { customerOf, directionsUrl, isHeadingToShop, orderNumberOf, shopOf } from '../../lib/task';

const LOCATION_TEXT = {
  OFF: 'You are offline. Your location is not shared.',
  FINDING: 'Finding your location…',
  WEAK: 'Location signal is weak. Try moving outside.',
  DENIED: 'Location is blocked. Allow location for this site in your phone settings, then tap Try again.',
  UNAVAILABLE: 'We cannot find your location. Turn on location on your phone, then tap Try again.',
};

function LocationNote({ gps }) {
  if (gps.status === 'LIVE') {
    return gps.shareFailed ? (
      <p className="note-wait">Your location is on, but it is not reaching WYNKIE. Check your internet.</p>
    ) : (
      <p className="note-good">Your location is on.</p>
    );
  }
  return (
    <div className={`${gps.status === 'OFF' || gps.status === 'FINDING' ? 'card px-3.5 py-3 text-sm' : 'note-wait'} flex items-center justify-between gap-3`}>
      <span>{LOCATION_TEXT[gps.status]}</span>
      {!['OFF', 'FINDING'].includes(gps.status) && (
        <button type="button" onClick={gps.retry} className="btn-plain shrink-0">
          Try again
        </button>
      )}
    </div>
  );
}

export function RouteMapPanel({ tasks, selectedTask, onSelectTask, gps }) {
  const task = tasks.find((t) => t.id === selectedTask?.id) || tasks[0] || null;
  const [route, setRoute] = useState(null);

  // Ask again when the stop changes (picked up), not on every poll
  const taskId = task?.id;
  const taskStatus = task?.taskStatus;
  const loadRoute = useCallback(
    async (isCurrent) => {
      setRoute(null);
      if (!taskId || isDeliveryDemoMode()) return;
      try {
        const data = await deliveryApi.getTaskRoute(taskId);
        if (isCurrent()) setRoute(data);
      } catch {
        // The map, address and Google Maps button still work without the drawn route
      }
    },
    [taskId]
  );
  useEffect(() => {
    let current = true;
    loadRoute(() => current);
    return () => {
      current = false;
    };
  }, [loadRoute, taskStatus]);

  const riderPoint = gps.status === 'LIVE' ? gps.location : null;
  const markers = useMemo(() => {
    if (!task) return [];
    return [
      { id: 'shop', label: 'Shop', point: shopOf(task).point, className: 'bg-blue-700' },
      { id: 'customer', label: 'Customer', point: customerOf(task).point, className: 'bg-[#D9400F]' },
      { id: 'you', label: 'You', point: riderPoint, className: 'bg-emerald-700' },
    ].filter((marker) => marker.point);
  }, [task, riderPoint]);

  const line = useMemo(
    () => (route?.geometry?.coordinates || []).map(([longitude, latitude]) => ({ latitude, longitude })),
    [route]
  );

  if (!task) {
    return (
      <div className="space-y-4">
        <LocationNote gps={gps} />
        <div className="card px-6 py-10 text-center">
          <h2 className="font-display text-xl font-bold">No order to show</h2>
          <p className="mt-1 text-[15px] text-[var(--text-muted)]">The way to your next stop will show here.</p>
        </div>
      </div>
    );
  }

  const goingToShop = isHeadingToShop(task);
  const stop = goingToShop ? shopOf(task) : customerOf(task);
  const mapsUrl = directionsUrl(task);

  return (
    <div className="space-y-4">
      {tasks.length > 1 && (
        <label className="block text-sm font-semibold">
          Order
          <select
            value={task.id}
            onChange={(e) => onSelectTask?.(tasks.find((t) => t.id === e.target.value))}
            className="field mt-1.5 font-normal"
          >
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {orderNumberOf(t)}: {customerOf(t).name}
              </option>
            ))}
          </select>
        </label>
      )}

      <section className="card overflow-hidden">
        {markers.length > 0 && (
          <StreetMap markers={markers} line={line} label={`Map from ${shopOf(task).name} to ${customerOf(task).name}`} />
        )}
        <div className="space-y-3 p-4">
          <div>
            <p className="text-sm text-[var(--text-muted)]">{goingToShop ? 'Next: go to the shop' : 'Next: go to the customer'}</p>
            <h2 className="font-display text-xl font-bold leading-tight">{stop.name}</h2>
            <p className="text-[15px]">{stop.address}</p>
          </div>
          {Number.isFinite(route?.distanceMeters) && (
            <p className="text-[15px] font-semibold">
              About {route.etaMinutes} min · {(route.distanceMeters / 1000).toFixed(1)} km for the whole trip
            </p>
          )}
          {mapsUrl && (
            <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className="btn-main w-full text-base">
              <Navigation className="h-5 w-5" /> Open in Google Maps
            </a>
          )}
        </div>
      </section>
      <LocationNote gps={gps} />
    </div>
  );
}
