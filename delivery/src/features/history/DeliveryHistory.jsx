import React from 'react';
import { customerOf, orderNumberOf, shopOf } from '../../lib/task';

export function DeliveryHistory({ tasks }) {
  const delivered = tasks.filter((t) => t.taskStatus === 'DELIVERED');
  return (
    <section className="card p-5">
      <h2 className="font-display text-xl font-bold">Orders you delivered</h2>
      {delivered.length === 0 ? (
        <p className="mt-1 text-[15px] text-[var(--text-muted)]">No deliveries yet.</p>
      ) : (
        <ul className="mt-1 divide-y divide-[var(--border-line)]">
          {delivered.map((task) => {
            const at = task.deliveredAt || task.completedAt;
            return (
              <li key={task.id} className="py-3 text-[15px]">
                <p className="font-semibold">
                  {shopOf(task).name} to {customerOf(task).name}
                </p>
                <p className="text-sm text-[var(--text-muted)]">
                  {orderNumberOf(task)}
                  {at &&
                    ` · ${new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
