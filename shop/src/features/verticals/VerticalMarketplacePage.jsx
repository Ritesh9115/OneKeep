import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { UtensilsCrossed, CalendarClock, KeyRound } from 'lucide-react';
import { verticalService } from '../../services/api/verticalService';

export function VerticalMarketplacePage() {
  const [activeTab, setActiveTab] = useState('services');
  const [bookingMsg, setBookingMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [branchIdFilter, setBranchIdFilter] = useState('');
  const [serviceDate, setServiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [rentalStart, setRentalStart] = useState(new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 16));
  const [rentalEnd, setRentalEnd] = useState(new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 16));

  const { data: serviceData } = useQuery({
    queryKey: ['shop-service-offerings'],
    enabled: activeTab === 'services',
    queryFn: () => verticalService.listServiceOfferings(),
  });

  const { data: rentalData } = useQuery({
    queryKey: ['shop-rental-offerings'],
    enabled: activeTab === 'rentals',
    queryFn: () => verticalService.listRentalOfferings(),
  });

  const { data: menuData } = useQuery({
    queryKey: ['shop-branch-menus', branchIdFilter],
    enabled: activeTab === 'food' && Boolean(branchIdFilter.trim()),
    queryFn: () => verticalService.getBranchMenus(branchIdFilter.trim()),
  });

  const serviceOfferings = serviceData?.items || [];
  const rentalOfferings = rentalData?.items || [];
  const menus = Array.isArray(menuData) ? menuData : menuData?.menus || menuData?.items || [];

  const handleBookService = async (offering) => {
    setErrorMsg('');
    setBookingMsg('');
    try {
      const slotBranchId = offering.availabilitySlots?.[0]?.branchId;
      const start = new Date(`${serviceDate}T10:00:00.000Z`);
      const end = new Date(start.getTime() + Number(offering.durationMinutes || 60) * 60000);
      await verticalService.createServiceBooking({
        serviceOfferingId: offering.id,
        branchId: slotBranchId,
        scheduledStartTime: start.toISOString(),
        scheduledEndTime: end.toISOString(),
      });
      setBookingMsg(`Service booking submitted for ${offering.listing?.title || offering.id}.`);
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to book service slot.');
    }
  };

  const handleBookRental = async (offering) => {
    setErrorMsg('');
    setBookingMsg('');
    try {
      const asset = offering.assets?.find((a) => a.status === 'AVAILABLE') || offering.assets?.[0];
      await verticalService.createRentalBooking({
        rentalOfferingId: offering.id,
        branchId: asset?.branchId,
        assetId: asset?.id,
        startTime: new Date(rentalStart).toISOString(),
        endTime: new Date(rentalEnd).toISOString(),
      });
      setBookingMsg(`Rental reservation submitted for ${offering.listing?.title || offering.id}.`);
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to reserve rental unit.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-black">WYNKIE Multi-Vertical Services, Rentals & Food</h1>
        <p className="text-xs text-[var(--text-muted)]">
          Browse verified local food menus, book service appointments, and reserve rentable equipment.
        </p>
      </div>

      {errorMsg && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600">{errorMsg}</div>}
      {bookingMsg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700">{bookingMsg}</div>}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('food')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
            activeTab === 'food' ? 'bg-[#FF5722] text-white' : 'border border-[var(--border-color)]'
          }`}
        >
          <UtensilsCrossed className="w-4 h-4" /> Food & Menus
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('services')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
            activeTab === 'services' ? 'bg-[#FF5722] text-white' : 'border border-[var(--border-color)]'
          }`}
        >
          <CalendarClock className="w-4 h-4" /> Services
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('rentals')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
            activeTab === 'rentals' ? 'bg-[#FF5722] text-white' : 'border border-[var(--border-color)]'
          }`}
        >
          <KeyRound className="w-4 h-4" /> Rentals
        </button>
      </div>

      {activeTab === 'food' && (
        <div className="space-y-4">
          <input
            placeholder="Enter Restaurant Branch UUID to load live menu"
            value={branchIdFilter}
            onChange={(e) => setBranchIdFilter(e.target.value)}
            className="w-full max-w-md px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] text-xs"
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {menus.map((m) => (
              <div key={m.id} className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-4 space-y-2">
                <h2 className="text-sm font-bold">{m.menuName} ({m.mealType})</h2>
                {(m.items || []).map((item) => (
                  <div key={item.id} className="flex justify-between text-xs py-1 border-t border-[var(--border-color)]">
                    <span>{item.listing?.title || item.listingId} • {item.dietaryType}</span>
                    <span className={item.isAvailable ? 'text-emerald-600 font-semibold' : 'text-red-500'}>
                      {item.isAvailable ? `${item.preparationTimeMinutes}m prep` : 'Unavailable'}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'services' && (
        <div className="space-y-4">
          <input
            type="date"
            value={serviceDate}
            onChange={(e) => setServiceDate(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] text-xs"
          />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {serviceOfferings.map((o) => (
              <div key={o.id} className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-4 space-y-2">
                <h2 className="text-sm font-bold">{o.listing?.title || 'Service Offering'}</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Duration: {o.durationMinutes} mins • Pricing: {o.pricingModel}
                </p>
                <button
                  type="button"
                  onClick={() => handleBookService(o)}
                  className="px-3 py-1.5 rounded-xl bg-[#FF5722] text-white text-xs font-bold"
                >
                  Book Slot
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'rentals' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <input
              type="datetime-local"
              value={rentalStart}
              onChange={(e) => setRentalStart(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] text-xs"
            />
            <input
              type="datetime-local"
              value={rentalEnd}
              onChange={(e) => setRentalEnd(e.target.value)}
              className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-card)] text-xs"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {rentalOfferings.map((o) => (
              <div key={o.id} className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-4 space-y-2">
                <h2 className="text-sm font-bold">{o.listing?.title || 'Rental Offering'}</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {o.billingCycle} • ₹{o.ratePerCycle} • {(o.assets || []).length} unit(s)
                </p>
                <button
                  type="button"
                  onClick={() => handleBookRental(o)}
                  className="px-3 py-1.5 rounded-xl bg-[#FF5722] text-white text-xs font-bold"
                >
                  Reserve Rental
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
