import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { verticalService } from '../../../services/api/verticalService';
import { userService } from '../../../services/api/userService';
import { Card, Field, Notice, PrimaryButton, TabState, inputClass } from './shared';

const DAY = 24 * 60 * 60 * 1000;
const IST_OFFSET = '+05:30';

/** Calendar day in India as YYYY-MM-DD, whatever the phone's own time zone is. */
export function indiaDate(value = Date.now()) {
  return new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/** Shop opening windows come as clock times; turn them into start times to pick from. */
export function buildStartTimes(availability, now = Date.now()) {
  const length = Number(availability?.durationMinutes) || 60;
  const step = Math.max(15, length + (Number(availability?.bufferMinutes) || 0));
  const minutes = (value) => {
    const [, h, m] = /(?:T|^)(\d{2}):(\d{2})/.exec(String(value)) || [];
    return h === undefined ? NaN : Number(h) * 60 + Number(m);
  };
  const times = [];
  for (const slot of availability?.slots || []) {
    if (!slot.isBookable) continue;
    const close = minutes(slot.endTime);
    for (let at = minutes(slot.startTime); at + length <= close; at += step) {
      const clock = `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`;
      const start = new Date(`${availability.date}T${clock}:00${IST_OFFSET}`);
      if (start.getTime() <= now) continue;
      times.push({ slotId: slot.id, start: start.toISOString(), end: new Date(start.getTime() + length * 60000).toISOString() });
    }
  }
  return times.sort((a, b) => a.start.localeCompare(b.start));
}

const showTime = (iso) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

function priceText(offering) {
  if (offering.pricingModel === 'QUOTE_REQUIRED' || offering.isQuoteRequired) return 'Price after checking';
  const price = offering.listing?.variants?.[0]?.sellingPrice;
  if (price == null) return 'Ask the shop for the price';
  if (offering.pricingModel === 'HOURLY') return `₹${Number(price)} per hour`;
  return offering.pricingModel === 'STARTING_AT' ? `From ₹${Number(price)}` : `₹${Number(price)}`;
}

function BookingForm({ offering, onDone }) {
  const branchId = offering.availabilitySlots?.[0]?.branchId;
  const atHome = offering.locationType === 'AT_CUSTOMER_HOME';
  const [date, setDate] = useState(() => indiaDate());
  const [startTime, setStartTime] = useState('');
  const [addressId, setAddressId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const { data: availability, isLoading, isError } = useQuery({
    queryKey: ['service-availability', offering.id, branchId, date],
    enabled: Boolean(branchId && date),
    queryFn: () => verticalService.getServiceAvailability(offering.id, { branchId, date }),
  });
  const { data: addresses = [] } = useQuery({
    queryKey: ['my-addresses'],
    enabled: atHome,
    queryFn: ({ signal }) => userService.listAddresses(signal),
  });

  const times = useMemo(() => buildStartTimes(availability), [availability]);
  const chosen = times.find((t) => t.start === startTime);

  if (!branchId) return <Notice>This shop has not added its working hours yet. Please message them.</Notice>;

  const submit = async (e) => {
    e.preventDefault();
    if (!chosen || busy) return;
    setBusy(true);
    setError('');
    try {
      await verticalService.createServiceBooking({
        serviceOfferingId: offering.id,
        branchId,
        slotId: chosen.slotId,
        scheduledStartTime: chosen.start,
        scheduledEndTime: chosen.end,
        ...(atHome ? { customerAddressId: addressId } : {}),
        ...(note.trim() ? { customerNotes: note.trim() } : {}),
      });
      onDone(`Request sent for ${offering.listing?.title || 'your service'}. The shop will confirm it soon.`);
    } catch (err) {
      setError(err?.message || 'Could not book this time. Please try another one.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3 border-t border-[var(--border-line)] pt-3">
      <Field label="Day">
        <input
          type="date"
          required
          min={indiaDate()}
          max={indiaDate(Date.now() + (offering.advanceBookingDays || 30) * DAY)}
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
            setStartTime('');
          }}
          className={inputClass}
        />
      </Field>
      <fieldset>
        <legend className="mb-1.5 text-xs font-semibold">Time</legend>
        {isLoading ? (
          <p className="text-xs text-[var(--text-muted)]">Checking free times…</p>
        ) : isError ? (
          <p className="text-xs text-red-600">Could not load times. Please pick the day again.</p>
        ) : times.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No free time on this day. Try another day.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {times.map((t) => (
              <button
                key={`${t.slotId}-${t.start}`}
                type="button"
                aria-pressed={startTime === t.start}
                onClick={() => setStartTime(t.start)}
                className={`min-h-[40px] rounded-xl border px-3 text-xs font-semibold ${
                  startTime === t.start
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                    : 'border-[var(--border-line)]'
                }`}
              >
                {showTime(t.start)}
              </button>
            ))}
          </div>
        )}
      </fieldset>
      {atHome && (
        <Field label="Where should they come?">
          <select required value={addressId} onChange={(e) => setAddressId(e.target.value)} className={inputClass}>
            <option value="">Choose an address</option>
            {addresses.map((a) => (
              <option key={a.id} value={a.id}>{`${a.addressLabel || 'Address'} – ${a.addressLine1}, ${a.city}`}</option>
            ))}
          </select>
          {addresses.length === 0 && (
            <Link to="/settings" className="mt-1 inline-block text-xs font-semibold text-[var(--brand-primary)]">Add an address first</Link>
          )}
        </Field>
      )}
      <Field label="Anything they should know? (optional)">
        <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className={inputClass} />
      </Field>
      {error && <Notice tone="error">{error}</Notice>}
      <PrimaryButton type="submit" disabled={!chosen || busy || (atHome && !addressId)}>
        {busy ? 'Sending…' : 'Send booking request'}
      </PrimaryButton>
    </form>
  );
}

export function ServicesTab({ onDone }) {
  const [openId, setOpenId] = useState('');
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['shop-service-offerings'],
    queryFn: () => verticalService.listServiceOfferings(),
  });
  const offerings = data?.items || [];

  return (
    <TabState isLoading={isLoading} isError={isError} onRetry={refetch} isEmpty={offerings.length === 0} emptyText="No services near you yet. Please check again soon.">
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
        {offerings.map((o) => {
          const needsQuote = o.pricingModel === 'QUOTE_REQUIRED' || o.isQuoteRequired;
          return (
            <Card key={o.id} title={o.listing?.title || 'Service'} shop={o.listing?.vendor}>
              <p className="text-sm font-semibold">{priceText(o)}</p>
              <p className="text-xs text-[var(--text-muted)]">
                Takes about {o.durationMinutes} minutes • {o.locationType === 'AT_CUSTOMER_HOME' ? 'At your home' : 'At the shop'}
              </p>
              {needsQuote ? (
                <Link to={`/messages?vendorId=${o.listing?.vendorId || ''}`} className="inline-flex min-h-[44px] items-center text-sm font-bold text-[var(--brand-primary)]">
                  Message the shop for a price
                </Link>
              ) : openId === o.id ? (
                <BookingForm
                  offering={o}
                  onDone={(message) => {
                    setOpenId('');
                    onDone(message);
                  }}
                />
              ) : (
                <PrimaryButton onClick={() => setOpenId(o.id)}>Choose a time</PrimaryButton>
              )}
            </Card>
          );
        })}
      </div>
    </TabState>
  );
}
