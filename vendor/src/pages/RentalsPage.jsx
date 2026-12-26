import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Plus } from 'lucide-react';
import { useVendor } from '../context/VendorContext';
import { verticalService } from '../services/api/verticalService';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ProductSelect } from '../components/ui/ProductSelect';

const showTime = (value) =>
  new Date(value).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function RentalsPage() {
  const { activeVendorId, activeBranchId, availableBranches } = useVendor();
  const effectiveBranchId = activeBranchId || availableBranches?.[0]?.id || '';
  const queryClient = useQueryClient();

  const [error, setError] = useState('');
  const [offeringForm, setOfferingForm] = useState({ listingId: '', billingCycle: 'DAILY', ratePerCycle: '500.00' });
  const [assetForm, setAssetForm] = useState({ offeringId: '', assetTag: '', assetName: '', assetCondition: 'EXCELLENT' });

  const { data: offeringsData } = useQuery({
    queryKey: ['vendor-rental-offerings', activeVendorId],
    enabled: Boolean(activeVendorId),
    queryFn: () => verticalService.listRentalOfferings(activeVendorId),
  });

  const { data: bookingsData } = useQuery({
    queryKey: ['vendor-rental-bookings', activeVendorId],
    enabled: Boolean(activeVendorId),
    queryFn: () => verticalService.listRentalBookings(activeVendorId),
  });

  const offerings = offeringsData?.items || [];
  const bookings = Array.isArray(bookingsData) ? bookingsData : bookingsData?.bookings || bookingsData?.items || [];

  const handleCreateOffering = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await verticalService.createRentalOffering(activeVendorId, {
        listingId: offeringForm.listingId.trim(),
        billingCycle: offeringForm.billingCycle,
        ratePerCycle: offeringForm.ratePerCycle,
      });
      setOfferingForm((p) => ({ ...p, listingId: '' }));
      await queryClient.invalidateQueries({ queryKey: ['vendor-rental-offerings', activeVendorId] });
    } catch (err) {
      setError(err?.message || 'Could not save this rental.');
    }
  };

  const handleRegisterAsset = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await verticalService.registerRentalAsset(activeVendorId, assetForm.offeringId, {
        branchId: effectiveBranchId,
        assetTag: assetForm.assetTag.trim(),
        assetName: assetForm.assetName.trim(),
        assetCondition: assetForm.assetCondition,
      });
      setAssetForm((p) => ({ ...p, assetTag: '', assetName: '' }));
      await queryClient.invalidateQueries({ queryKey: ['vendor-rental-offerings', activeVendorId] });
    } catch (err) {
      setError(err?.message || 'Could not add this item.');
    }
  };

  const handleBookingTransition = async (bookingId, status) => {
    setError('');
    try {
      await verticalService.updateRentalBookingStatus(activeVendorId, bookingId, status);
      await queryClient.invalidateQueries({ queryKey: ['vendor-rental-bookings', activeVendorId] });
    } catch (err) {
      setError(err?.message || 'Could not update this booking.');
    }
  };

  if (!activeVendorId) {
    return <div className="p-6 text-sm text-[var(--text-muted)]">Choose a shop first.</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-black flex items-center gap-2">
          <KeyRound className="w-5 h-5 text-[#FF5722]" /> Things you rent out
        </h1>
        <p className="text-xs text-[var(--text-muted)]">
          Set your rent, add the items you have, and hand them over.
        </p>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form onSubmit={handleCreateOffering} className="rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-4 space-y-3">
          <h2 className="text-sm font-bold flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-[#FF5722]" /> Set rent for a product
          </h2>
          <ProductSelect
            vendorId={activeVendorId}
            value={offeringForm.listingId}
            onChange={(listingId) => setOfferingForm({ ...offeringForm, listingId })}
            className="w-full px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={offeringForm.billingCycle}
              onChange={(e) => setOfferingForm({ ...offeringForm, billingCycle: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
            >
              <option value="HOURLY">Per hour</option>
              <option value="DAILY">Per day</option>
              <option value="WEEKLY">Per week</option>
            </select>
            <input
              required
              placeholder="Rent (₹)"
              value={offeringForm.ratePerCycle}
              onChange={(e) => setOfferingForm({ ...offeringForm, ratePerCycle: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
            />
          </div>
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
            Save rent
          </button>
        </form>

        <form onSubmit={handleRegisterAsset} className="rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-4 space-y-3">
          <h2 className="text-sm font-bold">Add an item you can give out</h2>
          <select
            required
            value={assetForm.offeringId}
            onChange={(e) => setAssetForm({ ...assetForm, offeringId: e.target.value })}
            className="w-full px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
          >
            <option value="">Choose what it is...</option>
            {offerings.map((o) => (
              <option key={o.id} value={o.id}>{o.listing?.title || o.id}</option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input
              required
              placeholder="Your label (e.g. CAM-01)"
              value={assetForm.assetTag}
              onChange={(e) => setAssetForm({ ...assetForm, assetTag: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
            />
            <input
              required
              placeholder="Item name"
              value={assetForm.assetName}
              onChange={(e) => setAssetForm({ ...assetForm, assetName: e.target.value })}
              className="px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs"
            />
          </div>
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
            Add item
          </button>
        </form>
      </div>

      <div className="rounded-2xl border border-[var(--border-line)] bg-[var(--bg-card)] p-5 space-y-3">
        <h2 className="text-sm font-bold">Rental bookings</h2>
        {bookings.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No bookings yet.</p>
        ) : (
          bookings.map((b) => (
            <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-[var(--border-line)] bg-[var(--bg-main)] text-xs">
              <div>
                <span className="font-bold">{b.bookingNumber || b.id}</span>
                <span className="ml-2"><StatusBadge status={b.bookingStatus} /></span>
                <p className="mt-1 text-sm font-semibold">{b.rentalOffering?.listing?.title}</p>
                {b.rentalStartTime && (
                  <p className="text-[var(--text-muted)]">
                    {showTime(b.rentalStartTime)} to {showTime(b.rentalEndTime)} • ₹{Number(b.rentalChargeAmount || 0).toFixed(2)}
                  </p>
                )}
                {b.customer?.phoneNumber && <a className="font-semibold underline" href={`tel:${b.customer.phoneNumber}`}>Call customer</a>}
              </div>
              <div className="flex gap-2">
                {b.bookingStatus === 'RESERVED' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleBookingTransition(b.id, 'HANDED_OVER')}
                      className="px-2.5 py-1 rounded-lg bg-[#FF5722] text-white font-semibold"
                    >
                      Given to customer
                    </button>
                    <button
                      type="button"
                      onClick={() => handleBookingTransition(b.id, 'CANCELLED')}
                      className="px-2.5 py-1 rounded-lg border border-[var(--border-line)] font-semibold"
                    >
                      Cancel
                    </button>
                  </>
                )}
                {b.bookingStatus === 'HANDED_OVER' && (
                  <button
                    type="button"
                    onClick={() => handleBookingTransition(b.id, 'RETURNED')}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold"
                  >
                    Item returned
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
