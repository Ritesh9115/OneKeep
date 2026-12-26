import React from 'react';
import { Check, Navigation, Phone, Store, User } from 'lucide-react';
import {
  PROBLEM_STATUSES,
  STEPS,
  customerOf,
  directionsUrl,
  isActive,
  isHeadingToShop,
  needsPayment,
  orderNumberOf,
  orderTotalOf,
  rupees,
  shopOf,
  statusLabel,
  stepIndex,
} from '../../lib/task';

function StatusChip({ status }) {
  const tone =
    status === 'DELIVERED'
      ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
      : PROBLEM_STATUSES.includes(status) || status === 'CANCELLED'
        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
        : status === 'ASSIGNED'
          ? 'bg-[#D9400F] text-white'
          : 'bg-[#FF5722]/15 text-[#B5340B] dark:text-[#FF9A7A]';
  return <span className={`rounded-full px-3 py-1 text-sm font-bold ${tone}`}>{statusLabel(status)}</span>;
}

function Progress({ status }) {
  const current = stepIndex(status);
  return (
    <ol className="grid grid-cols-4 gap-1.5" aria-label="Delivery steps">
      {STEPS.map((step, index) => (
        <li key={step} aria-current={index === current ? 'step' : undefined}>
          <span
            className={`block h-1.5 rounded-full ${
              index < current ? 'bg-emerald-600' : index === current ? 'bg-[#FF5722]' : 'bg-[var(--bg-secondary)]'
            }`}
          />
          <span
            className={`mt-1 block text-[13px] leading-tight ${
              index === current ? 'font-bold' : 'text-[var(--text-muted)]'
            }`}
          >
            {step}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Stop({ icon: Icon, heading, name, address, children, muted }) {
  return (
    <div className={`flex gap-3 ${muted ? 'opacity-60' : ''}`}>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--bg-secondary)]">
        <Icon className="h-5 w-5 text-[#D9400F] dark:text-[#FF8A65]" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-[var(--text-muted)]">{heading}</p>
        <p className="text-base font-bold leading-snug">{name}</p>
        {address && <p className="text-[15px] leading-snug">{address}</p>}
        {children}
      </div>
    </div>
  );
}

export function TaskCard({
  task,
  busy = false,
  onAccept,
  onArrivedAtVendor,
  onConfirmPickup,
  onStartOutForDelivery,
  onOpenPodQr,
  onOpenOtpModal,
  onOpenExceptionModal,
  onSelectForMap,
}) {
  const { taskStatus } = task;
  const shop = shopOf(task);
  const customer = customerOf(task);
  const active = isActive(task);
  const goingToShop = isHeadingToShop(task);
  const isFinished = ['DELIVERED', 'CANCELLED'].includes(taskStatus);
  const payNow = needsPayment(task);
  const total = orderTotalOf(task);
  const mapsUrl = active ? directionsUrl(task) : null;
  const items = task.items || [];

  const nextAction = {
    ASSIGNED: { label: 'Accept order', run: onAccept },
    ACCEPTED: { label: 'I reached the shop', run: onArrivedAtVendor },
    AT_PICKUP: task.isReadyForPickup
      ? { label: 'I picked up the order', run: onConfirmPickup }
      : { label: 'Shop is still packing', disabled: true },
    PICKED_UP: { label: 'Start delivery', run: onStartOutForDelivery },
    IN_TRANSIT: { label: 'Start delivery', run: onStartOutForDelivery },
    OUT_FOR_DELIVERY: { label: "Enter customer's code", run: onOpenOtpModal },
    HANDOVER_VERIFIED_PAYMENT_PENDING: { label: 'Show payment QR', run: onOpenPodQr },
  }[taskStatus];

  return (
    <article className="card space-y-4 p-4 sm:p-5">
      <header className="flex items-center justify-between gap-3">
        <StatusChip status={taskStatus} />
        <span className="truncate text-sm text-[var(--text-muted)]">
          {task.deliveryType === 'EXPRESS' && <strong className="text-[var(--text-main)]">Express · </strong>}
          {orderNumberOf(task)}
        </span>
      </header>

      {active && taskStatus !== 'ASSIGNED' && <Progress status={taskStatus} />}

      <div className="space-y-4">
        <Stop icon={Store} heading="Pick up from" name={shop.name} address={shop.address} muted={active && !goingToShop}>
          {active && goingToShop && task.isReadyForPickup && task.pickupInstructions && (
            <p className="mt-1 text-sm text-[var(--text-muted)]">{task.pickupInstructions}</p>
          )}
        </Stop>
        <Stop icon={User} heading="Deliver to" name={customer.name} address={customer.address}>
          {isFinished ? (
            <p className="text-sm text-[var(--text-muted)]">Contact hidden after delivery</p>
          ) : (
            customer.maskedPhone && <p className="text-sm text-[var(--text-muted)]">{customer.maskedPhone}</p>
          )}
          {customer.note && active && (
            <p className="mt-1.5 rounded-lg bg-[var(--bg-secondary)] px-3 py-2 text-[15px]">“{customer.note}”</p>
          )}
        </Stop>
      </div>

      {active && (
        <p className={payNow ? 'note-wait' : 'note-good'}>
          {payNow ? (
            <>
              <strong>Collect {rupees(total)} by UPI.</strong> Customer pays at the door. No cash.
            </>
          ) : (
            <>
              <strong>Already paid.</strong> Do not take any money.
            </>
          )}
        </p>
      )}

      {items.length > 0 && active && (
        <details className="text-[15px]" open={taskStatus === 'AT_PICKUP'}>
          <summary className="cursor-pointer font-semibold">
            Check the package: {items.length} {items.length === 1 ? 'item' : 'items'}
          </summary>
          <ul className="mt-1.5 space-y-1 pl-4">
            {items.map((item, index) => (
              <li key={`${item.name}-${index}`}>
                {item.quantity} × {item.name}
              </li>
            ))}
          </ul>
        </details>
      )}

      {goingToShop && !task.isReadyForPickup && (
        <p className="note-wait">The shop is still packing. You can pick up as soon as it is ready.</p>
      )}

      {taskStatus === 'HANDOVER_VERIFIED_PAYMENT_PENDING' && (
        <p className="note-good">Code is correct. Now collect the payment to finish.</p>
      )}

      {active && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            {mapsUrl ? (
              <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className="btn-plain">
                <Navigation className="h-5 w-5" /> Directions
              </a>
            ) : (
              <button type="button" onClick={() => onSelectForMap?.(task)} className="btn-plain">
                <Navigation className="h-5 w-5" /> See on map
              </button>
            )}
            {shop.phone ? (
              <a href={`tel:${shop.phone.replace(/[^\d+]/g, '')}`} className="btn-plain">
                <Phone className="h-5 w-5" /> Call shop
              </a>
            ) : (
              <button type="button" onClick={() => onSelectForMap?.(task)} className="btn-plain">
                See on map
              </button>
            )}
          </div>
          {nextAction && (
            <button
              type="button"
              disabled={busy || nextAction.disabled}
              onClick={() => nextAction.run?.(task)}
              className={`w-full text-base ${taskStatus === 'OUT_FOR_DELIVERY' ? 'btn-go' : 'btn-main'}`}
            >
              {busy ? 'Saving…' : nextAction.label}
            </button>
          )}
          {taskStatus !== 'HANDOVER_VERIFIED_PAYMENT_PENDING' && (
            <button
              type="button"
              onClick={() => onOpenExceptionModal?.(task)}
              className="min-h-[44px] w-full text-[15px] font-semibold text-[var(--text-muted)] underline underline-offset-4 hover:text-rose-600"
            >
              I have a problem with this order
            </button>
          )}
        </div>
      )}

      {taskStatus === 'DELIVERED' && (
        <p className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-400">
          <Check className="h-5 w-5" /> Delivered
          {(task.deliveredAt || task.completedAt) &&
            ` at ${new Date(task.deliveredAt || task.completedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}
        </p>
      )}
      {PROBLEM_STATUSES.includes(taskStatus) && (
        <p className="note-bad">Take the package back to the shop if you still have it.</p>
      )}
    </article>
  );
}
