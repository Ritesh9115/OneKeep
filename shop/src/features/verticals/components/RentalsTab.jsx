import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { verticalService } from '../../../services/api/verticalService';
import { Card, Field, Notice, PrimaryButton, TabState, inputClass } from './shared';

const HOUR = 60 * 60 * 1000;
const CYCLE = {
  HOURLY: { ms: HOUR, one: 'hour', many: 'hours' },
  DAILY: { ms: 24 * HOUR, one: 'day', many: 'days' },
  WEEKLY: { ms: 7 * 24 * HOUR, one: 'week', many: 'weeks' },
  MONTHLY: { ms: 30 * 24 * HOUR, one: 'month', many: 'months' },
};

/** Value for a datetime-local box, in the phone's own time. */
export function toLocalInput(time) {
  const d = new Date(time);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

/** Same rounding as the server: a part day counts as a full day. */
export function rentalEstimate(offering, start, end) {
  const cycle = CYCLE[offering.billingCycle] || CYCLE.DAILY;
  const length = new Date(end).getTime() - new Date(start).getTime();
  if (!(length > 0)) return null;
  const count = Math.ceil(length / cycle.ms);
  return { count, unit: count === 1 ? cycle.one : cycle.many, rent: count * Number(offering.ratePerCycle || 0) };
}

function RentForm({ offering, onDone }) {
  const cycle = CYCLE[offering.billingCycle] || CYCLE.DAILY;
  const [start, setStart] = useState(() => toLocalInput(Date.now() + HOUR));
  const [end, setEnd] = useState(() => toLocalInput(Date.now() + HOUR + cycle.ms * (offering.minRentalCycles || 1)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const estimate = rentalEstimate(offering, start, end);
  const deposit = Number(offering.securityDepositAmount || 0);

  const submit = async (e) => {
    e.preventDefault();
    if (!estimate || busy) return;
    const asset = (offering.assets || []).find((a) => a.status === 'AVAILABLE');
    setBusy(true);
    setError('');
    try {
      await verticalService.createRentalBooking({
        rentalOfferingId: offering.id,
        branchId: asset?.branchId,
        assetId: asset?.id,
        rentalStartTime: new Date(start).toISOString(),
        rentalEndTime: new Date(end).toISOString(),
      });
      onDone(`Booked: ${offering.listing?.title || 'your item'}. The shop will hand it over at the start time.`);
    } catch (err) {
      setError(err?.message || 'Could not book this. Please try other dates.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 border-t border-[var(--border-line)] pt-3">
      <Field label="From">
        <input type="datetime-local" required min={toLocalInput(Date.now())} value={start} onChange={(e) => setStart(e.target.value)} className={inputClass} />
      </Field>
      <Field label="Until">
        <input type="datetime-local" required min={start} value={end} onChange={(e) => setEnd(e.target.value)} className={inputClass} />
      </Field>
      {estimate ? (
        <p className="text-sm">
          <strong>₹{estimate.rent.toLocaleString('en-IN')}</strong> for {estimate.count} {estimate.unit}
          {deposit > 0 && ` + ₹${deposit.toLocaleString('en-IN')} deposit`}
        </p>
      ) : (
        <p className="text-sm text-red-600">The end must be after the start.</p>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <PrimaryButton type="submit" disabled={!estimate || busy}>{busy ? 'Booking…' : 'Book now'}</PrimaryButton>
    </form>
  );
}

export function RentalsTab({ onDone }) {
  const [openId, setOpenId] = useState('');
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['shop-rental-offerings'],
    queryFn: () => verticalService.listRentalOfferings(),
  });
  const offerings = data?.items || [];

  return (
    <TabState isLoading={isLoading} isError={isError} onRetry={refetch} isEmpty={offerings.length === 0} emptyText="Nothing to rent near you yet. Please check again soon.">
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
        {offerings.map((o) => {
          const cycle = CYCLE[o.billingCycle] || CYCLE.DAILY;
          const free = (o.assets || []).filter((a) => a.status === 'AVAILABLE').length;
          return (
            <Card key={o.id} title={o.listing?.title || 'Item on rent'} shop={o.listing?.vendor}>
              <p className="text-sm font-semibold">₹{Number(o.ratePerCycle || 0).toLocaleString('en-IN')} per {cycle.one}</p>
              {free === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">None available right now</p>
              ) : openId === o.id ? (
                <RentForm
                  offering={o}
                  onDone={(message) => {
                    setOpenId('');
                    onDone(message);
                  }}
                />
              ) : (
                <PrimaryButton onClick={() => setOpenId(o.id)}>Choose dates</PrimaryButton>
              )}
            </Card>
          );
        })}
      </div>
    </TabState>
  );
}
