import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CalendarDays, RefreshCw } from 'lucide-react';
import { verticalService } from '../../../services/api/verticalService';

const STATUS = {
  REQUESTED: ['Waiting for the shop', 'text-amber-700 dark:text-amber-300 bg-amber-500/10'],
  RESERVED: ['Booked', 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10'],
  CONFIRMED: ['Confirmed', 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10'],
  IN_PROGRESS: ['In progress', 'text-blue-700 dark:text-blue-300 bg-blue-500/10'],
  HANDED_OVER: ['With you', 'text-blue-700 dark:text-blue-300 bg-blue-500/10'],
  RETURNED: ['Returned', 'text-[var(--text-muted)] bg-[var(--bg-secondary)]'],
  COMPLETED: ['Done', 'text-[var(--text-muted)] bg-[var(--bg-secondary)]'],
  DISPUTED: ['Being checked', 'text-amber-700 dark:text-amber-300 bg-amber-500/10'],
  DECLINED: ['Shop said no', 'text-rose-700 dark:text-rose-300 bg-rose-500/10'],
  CANCELLED: ['Cancelled', 'text-rose-700 dark:text-rose-300 bg-rose-500/10'],
};
const CAN_CANCEL = new Set(['REQUESTED', 'CONFIRMED']);

const when = (value) =>
  value
    ? new Date(value).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
    : '';
const rupees = (value) => `₹${Number(value ?? 0).toLocaleString('en-IN')}`;

export function toBookingCards(services, rentals) {
  const cards = [
    ...(services?.bookings || []).map((b) => ({
      id: b.id,
      kind: 'service',
      title: b.serviceOffering?.listing?.title || 'Service',
      from: b.scheduledStartTime,
      to: null,
      price: b.agreedPrice,
      deposit: null,
      booking: b,
    })),
    ...(rentals?.bookings || []).map((b) => ({
      id: b.id,
      kind: 'rental',
      title: b.rentalOffering?.listing?.title || 'Rental',
      from: b.rentalStartTime,
      to: b.rentalEndTime,
      price: b.rentalChargeAmount,
      deposit: Number(b.depositRequiredAmount) > 0 ? b.depositRequiredAmount : null,
      booking: b,
    })),
  ];
  return cards.sort((a, b) => new Date(b.from) - new Date(a.from));
}

export const MyBookings = () => {
  const [cards, setCards] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [askCancel, setAskCancel] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError('');
    const [services, rentals] = await Promise.allSettled([
      verticalService.listMyServiceBookings(),
      verticalService.listMyRentalBookings(),
    ]);
    setCards(toBookingCards(services.value, rentals.value));
    if (services.status === 'rejected' || rentals.status === 'rejected') {
      setError('Some bookings could not be loaded.');
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const cancel = async (card) => {
    setBusyId(card.id);
    setError('');
    try {
      await verticalService.cancelServiceBooking(card.id);
      setAskCancel(null);
      await load();
    } catch (err) {
      setError(err?.message || 'Could not cancel this booking. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  if (isLoading) {
    return <p role="status" className="py-14 text-center text-sm text-[var(--text-muted)]">Loading your bookings…</p>;
  }

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 text-rose-700 dark:text-rose-300 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={load} className="inline-flex items-center gap-1 min-h-[40px] font-bold">
            <RefreshCw className="w-3.5 h-3.5" /> Try again
          </button>
        </div>
      )}
      {cards.length === 0 && !error && (
        <div className="p-10 text-center bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl space-y-3">
          <CalendarDays className="w-10 h-10 mx-auto text-[var(--text-muted)]" />
          <h2 className="font-display font-bold text-lg">No bookings yet</h2>
          <p className="text-sm text-[var(--text-muted)]">Repairs, home help and things you rent will show here.</p>
          <Link to="/search?category=services" className="inline-flex items-center min-h-[44px] px-6 rounded-full bg-[var(--brand-primary)] text-white text-sm font-semibold">
            Find a service
          </Link>
        </div>
      )}
      {cards.map((card) => {
        const { booking } = card;
        const [label, tone] = STATUS[booking.bookingStatus] || [String(booking.bookingStatus || 'Booked').replace(/_/g, ' ').toLowerCase(), 'bg-[var(--bg-secondary)]'];
        return (
          <article key={`${card.kind}-${card.id}`} className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display font-bold text-base">{card.title}</h2>
                <p className="text-sm text-[var(--text-muted)]">
                  {card.kind === 'rental' ? 'On rent' : 'Service'}
                  {booking.vendor?.tradeName && (
                    <>
                      {' from '}
                      <Link to={`/shops/${encodeURIComponent(booking.vendor.slug || booking.vendorId)}`} className="font-semibold text-[var(--text-main)] underline">
                        {booking.vendor.tradeName}
                      </Link>
                    </>
                  )}
                </p>
              </div>
              <span className={`shrink-0 px-3 py-1 rounded-full text-xs font-bold ${tone}`}>{label}</span>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-[var(--text-muted)]">{card.to ? 'From' : 'When'}</dt>
                <dd className="font-semibold">{when(card.from)}</dd>
              </div>
              {card.to && (
                <div>
                  <dt className="text-[var(--text-muted)]">Return by</dt>
                  <dd className="font-semibold">{when(card.to)}</dd>
                </div>
              )}
              <div>
                <dt className="text-[var(--text-muted)]">Price</dt>
                <dd className="font-semibold">{rupees(card.price)}</dd>
              </div>
              {card.deposit && (
                <div>
                  <dt className="text-[var(--text-muted)]">Deposit</dt>
                  <dd className="font-semibold">{rupees(card.deposit)}</dd>
                </div>
              )}
            </dl>
            {booking.cancellationReason && booking.bookingStatus !== 'CONFIRMED' && (
              <p className="text-sm text-[var(--text-muted)]">Reason: {booking.cancellationReason}</p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-[var(--text-muted)]">Booking {booking.bookingNumber}</span>
              {card.kind === 'service' && CAN_CANCEL.has(booking.bookingStatus) && (
                askCancel === card.id ? (
                  <span className="flex gap-2">
                    <button type="button" disabled={busyId === card.id} onClick={() => cancel(card)} className="min-h-[44px] px-4 rounded-full bg-rose-600 text-white font-bold disabled:opacity-60">
                      {busyId === card.id ? 'Cancelling…' : 'Yes, cancel'}
                    </button>
                    <button type="button" onClick={() => setAskCancel(null)} className="min-h-[44px] px-4 rounded-full border border-[var(--border-line)] font-bold">
                      Keep it
                    </button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setAskCancel(card.id)} className="min-h-[44px] px-4 rounded-full border border-[var(--border-line)] font-bold">
                    Cancel booking
                  </button>
                )
              )}
              {card.kind === 'rental' && booking.bookingStatus === 'RESERVED' && booking.vendor?.tradeName && (
                <span className="text-[var(--text-muted)]">To cancel, message the shop.</span>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
};

export default MyBookings;
