import React from 'react';
import { statusLabel } from '../../lib/task';

const FINISHED = ['DELIVERED', 'CANCELLED', 'FAILED'];

export function PartnerBatchPanel({ batch }) {
  if (!batch) return null;
  const stops = Array.isArray(batch.batchTasks) ? batch.batchTasks : [];
  const next = stops.find((stop) => !FINISHED.includes(stop.deliveryTask?.taskStatus));
  const km = (Number(batch.totalDistanceMeters || 0) / 1000).toFixed(1);
  const minutes = Math.round(Number(batch.totalDurationSeconds || 0) / 60);

  return (
    <section className="card space-y-3 p-4">
      <div>
        <h2 className="font-display text-xl font-bold">{stops.length} orders in one trip</h2>
        <p className="text-[15px] text-[var(--text-muted)]">
          Pick up all from {[batch.branch?.name, batch.branch?.city].filter(Boolean).join(', ') || 'the shop'} · {km} km ·
          about {minutes} min
        </p>
      </div>
      <ol className="space-y-1.5">
        {stops.map((stop) => {
          const isNext = stop.id === next?.id;
          return (
            <li
              key={stop.id}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] ${isNext ? 'bg-[#FF5722]/10 font-bold' : ''}`}
            >
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--bg-secondary)] text-sm font-bold">
                {stop.stopSequence}
              </span>
              <span className="min-w-0 flex-1 truncate">{stop.deliveryTask?.taskNumber}</span>
              <span className="text-sm">{isNext ? 'Next stop' : statusLabel(stop.deliveryTask?.taskStatus)}</span>
            </li>
          );
        })}
      </ol>
      <p className="text-sm text-[var(--text-muted)]">Follow this order. Every customer has their own code.</p>
    </section>
  );
}
