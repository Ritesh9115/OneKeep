import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, Plus } from 'lucide-react';
import { useVendor } from '../context/VendorContext';
import { verticalService } from '../services/api/verticalService';
import { StatusBadge } from '../components/ui/StatusBadge';

export function ServicesPage() {
  const { activeVendorId, activeBranchId, availableBranches } = useVendor();
  const effectiveBranchId = activeBranchId || availableBranches?.[0]?.id || '';
  const queryClient = useQueryClient();

  const [error, setError] = useState('');
  const [offeringForm, setOfferingForm] = useState({ listingId: '', durationMinutes: '60', pricingModel: 'FIXED' });
  const [slotForm, setSlotForm] = useState({ offeringId: '', dayOfWeek: '1', startTime: '09:00', endTime: '18:00', slotCapacity: '2' });

  const { data: offeringsData } = useQuery({
    queryKey: ['vendor-service-offerings', activeVendorId],
    enabled: Boolean(activeVendorId),
    queryFn: () => verticalService.listServiceOfferings(activeVendorId),
  });

  const { data: bookingsData } = useQuery({
    queryKey: ['vendor-service-bookings', activeVendorId],
    enabled: Boolean(activeVendorId),
    queryFn: () => verticalService.listServiceBookings(activeVendorId),
  });

  const offerings = offeringsData?.items || [];
  const bookings = Array.isArray(bookingsData) ? bookingsData : bookingsData?.bookings || bookingsData?.items || [];

  const handleCreateOffering = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await verticalService.createServiceOffering(activeVendorId, {
        listingId: offeringForm.listingId.trim(),
        durationMinutes: Number(offeringForm.durationMinutes || 60),
        pricingModel: offeringForm.pricingModel,
      });
      setOfferingForm((p) => ({ ...p, listingId: '' }));
      await queryClient.invalidateQueries({ queryKey: ['vendor-service-offerings', activeVendorId] });
    } catch (err) {
      setError(err?.message || 'Unable to create service offering.');
    }
  };

  const handleCreateSlot = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await verticalService.createServiceSlot(activeVendorId, slotForm.offeringId, {
        branchId: effectiveBranchId,
        dayOfWeek: Number(slotForm.dayOfWeek),
        startTime: `1970-01-01T${slotForm.startTime}:00.000Z`,
        endTime: `1970-01-01T${slotForm.endTime}:00.000Z`,
        slotCapacity: Number(slotForm.slotCapacity || 1),
      });
      await queryClient.invalidateQueries({ queryKey: ['vendor-service-offerings', activeVendorId] });
    } catch (err) {
      setError(err?.message || 'Unable to create availability slot.');
    }
  };

  const handleBookingStatus = async (bookingId, status) => {
    setError('');
    try {
      await verticalService.updateServiceBookingStatus(activeVendorId, bookingId, status);
      await queryClient.invalidateQueries({ queryKey: ['vendor-service-bookings', activeVendorId] });
    } catch (err) {
      setError(err?.message || 'Failed to update booking status.');
    }
  };

  if (!activeVendorId) {
    return <div className="p-6 text-sm text-[var(--text-muted)]">Select an active store to manage Services.</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-black flex items-center gap-2">
          <CalendarClock className="w-5 h-5 text-[#FF5722]" /> Service Catalog & Appointments
        </h1>
        <p className="text-xs text-[var(--text-muted)]">
          Configure service durations, branch booking slots, and manage customer appointments.
        </p>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handleCreateOffering} className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-4 space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-[#FF5722]" /> Configure Service Offering
          </h2>
          <input
            required
            placeholder="Listing UUID"
            value={offeringForm.listingId}
            onChange={(e) => setOfferingForm({ ...offeringForm, listingId: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              required
              type="number"
              min="5"
              placeholder="Duration (mins)"
              value={offeringForm.durationMinutes}
              onChange={(e) => setOfferingForm({ ...offeringForm, durationMinutes: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
            <select
              value={offeringForm.pricingModel}
              onChange={(e) => setOfferingForm({ ...offeringForm, pricingModel: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            >
              <option value="FIXED">FIXED</option>
              <option value="STARTING_AT">STARTING_AT</option>
              <option value="HOURLY">HOURLY</option>
              <option value="QUOTE_REQUIRED">QUOTE_REQUIRED</option>
            </select>
          </div>
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
            Save Service Offering
          </button>
        </form>

        <form onSubmit={handleCreateSlot} className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-4 space-y-3">
          <h2 className="text-sm font-bold">Add Weekly Availability Slot</h2>
          <select
            required
            value={slotForm.offeringId}
            onChange={(e) => setSlotForm({ ...slotForm, offeringId: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
          >
            <option value="">Select Service Offering...</option>
            {offerings.map((o) => (
              <option key={o.id} value={o.id}>{o.listing?.title || o.id}</option>
            ))}
          </select>
          <div className="grid grid-cols-3 gap-2">
            <input
              type="number"
              min="0"
              max="6"
              value={slotForm.dayOfWeek}
              onChange={(e) => setSlotForm({ ...slotForm, dayOfWeek: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
            <input
              type="time"
              value={slotForm.startTime}
              onChange={(e) => setSlotForm({ ...slotForm, startTime: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
            <input
              type="time"
              value={slotForm.endTime}
              onChange={(e) => setSlotForm({ ...slotForm, endTime: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
          </div>
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
            Add Slot
          </button>
        </form>
      </div>

      <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-5 space-y-3">
        <h2 className="text-sm font-bold">Service Bookings</h2>
        {bookings.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No service bookings yet.</p>
        ) : (
          bookings.map((b) => (
            <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs">
              <div>
                <span className="font-bold">{b.bookingNumber || b.id}</span>
                <span className="ml-2"><StatusBadge status={b.bookingStatus} /></span>
              </div>
              <div className="flex gap-2">
                {(b.bookingStatus === 'REQUESTED' || b.bookingStatus === 'PENDING') && (
                  <button
                    type="button"
                    onClick={() => handleBookingStatus(b.id, 'CONFIRMED')}
                    className="px-2.5 py-1 rounded-lg bg-[#FF5722] text-white font-semibold"
                  >
                    Confirm
                  </button>
                )}
                {b.bookingStatus === 'CONFIRMED' && (
                  <button
                    type="button"
                    onClick={() => handleBookingStatus(b.id, 'COMPLETED')}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold"
                  >
                    Complete
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
