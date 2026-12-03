import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ticket, Plus, Pause, Play, Ban } from 'lucide-react';
import { useVendor } from '../context/VendorContext';
import { verticalService } from '../services/api/verticalService';
import { StatusBadge } from '../components/ui/StatusBadge';

export function CouponsPage() {
  const { activeVendorId } = useVendor();
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedRedemptions, setSelectedRedemptions] = useState(null);

  const [form, setForm] = useState({
    code: '',
    name: '',
    discountType: 'PERCENTAGE',
    value: '10',
    maxDiscountInr: '150',
    minBasketInr: '299',
    maxRedemptions: '100',
    perCustomerLimit: '1',
    startsAt: new Date().toISOString().slice(0, 16),
    endsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16),
  });

  const { data: couponsData, isLoading } = useQuery({
    queryKey: ['vendor-coupons', activeVendorId],
    enabled: Boolean(activeVendorId),
    queryFn: () => verticalService.listCoupons(activeVendorId),
  });

  const coupons = couponsData?.items || [];

  const handleCreate = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setBusy(true);
    try {
      const valNum = Number(form.value);
      const payload = {
        code: form.code.trim().toUpperCase(),
        name: form.name.trim(),
        discountType: form.discountType,
        ...(form.discountType === 'FIXED_AMOUNT'
          ? { fixedAmountPaise: Math.round(valNum * 100) }
          : { percentageBasisPoints: Math.round(valNum * 100) }),
        maxDiscountPaise: Math.round(Number(form.maxDiscountInr) * 100),
        minEligibleSubtotalPaise: Math.round(Number(form.minBasketInr || 0) * 100),
        ...(form.maxRedemptions ? { maxRedemptions: Number(form.maxRedemptions) } : {}),
        perCustomerLimit: Number(form.perCustomerLimit || 1),
        startsAt: new Date(form.startsAt).toISOString(),
        endsAt: new Date(form.endsAt).toISOString(),
        status: 'ACTIVE',
      };
      await verticalService.createCoupon(activeVendorId, payload);
      setSuccessMsg(`Vendor-funded coupon ${payload.code} created.`);
      setForm((prev) => ({ ...prev, code: '', name: '' }));
      await queryClient.invalidateQueries({ queryKey: ['vendor-coupons', activeVendorId] });
    } catch (err) {
      setError(err?.message || 'Unable to create vendor coupon.');
    } finally {
      setBusy(false);
    }
  };

  const handleStatusChange = async (id, status) => {
    setError('');
    try {
      await verticalService.updateCouponStatus(activeVendorId, id, status);
      await queryClient.invalidateQueries({ queryKey: ['vendor-coupons', activeVendorId] });
    } catch (err) {
      setError(err?.message || 'Failed to update coupon status.');
    }
  };

  const handleViewRedemptions = async (id) => {
    setError('');
    try {
      const data = await verticalService.getCouponRedemptions(activeVendorId, id);
      setSelectedRedemptions(data);
    } catch (err) {
      setError(err?.message || 'Unable to load redemption history.');
    }
  };

  if (!activeVendorId) {
    return <div className="p-6 text-sm text-[var(--text-muted)]">Select an active store to manage vendor coupons.</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <Ticket className="w-5 h-5 text-[#FF5722]" /> Vendor Coupons & Promotions
          </h1>
          <p className="text-xs text-[var(--text-muted)]">
            All coupons created here are strictly vendor-funded (`VENDOR`) and reflected separately in Finance settlements.
          </p>
        </div>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600">{error}</div>}
      {successMsg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700">{successMsg}</div>}

      <form onSubmit={handleCreate} className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-5 space-y-4">
        <h2 className="text-sm font-bold flex items-center gap-1.5">
          <Plus className="w-4 h-4 text-[#FF5722]" /> Create Vendor Coupon
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            required
            placeholder="Code (e.g. SAVE10)"
            value={form.code}
            onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
            className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
          />
          <input
            required
            placeholder="Campaign Name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
          />
          <select
            value={form.discountType}
            onChange={(e) => setForm({ ...form, discountType: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
          >
            <option value="PERCENTAGE">Percentage (%)</option>
            <option value="FIXED_AMOUNT">Fixed Amount (INR)</option>
          </select>
          <input
            required
            type="number"
            min="1"
            placeholder={form.discountType === 'PERCENTAGE' ? 'Percent (e.g. 10)' : 'Amount INR'}
            value={form.value}
            onChange={(e) => setForm({ ...form, value: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
          />
          <input
            required
            type="number"
            min="1"
            placeholder="Max Discount (INR)"
            value={form.maxDiscountInr}
            onChange={(e) => setForm({ ...form, maxDiscountInr: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
          />
          <input
            type="number"
            min="0"
            placeholder="Min Basket (INR)"
            value={form.minBasketInr}
            onChange={(e) => setForm({ ...form, minBasketInr: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
          />
          <input
            type="number"
            min="1"
            placeholder="Max Total Redemptions"
            value={form.maxRedemptions}
            onChange={(e) => setForm({ ...form, maxRedemptions: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
          />
          <input
            type="datetime-local"
            value={form.startsAt}
            onChange={(e) => setForm({ ...form, startsAt: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
          />
          <input
            type="datetime-local"
            value={form.endsAt}
            onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
            className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
          />
        </div>
        <button
          type="submit"
          disabled={busy}
          className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold hover:opacity-95 disabled:opacity-60"
        >
          {busy ? 'Creating...' : 'Create Vendor Coupon'}
        </button>
      </form>

      <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-5 space-y-3">
        <h2 className="text-sm font-bold">Active & Historical Coupons</h2>
        {isLoading ? (
          <p className="text-xs text-[var(--text-muted)]">Loading coupons...</p>
        ) : coupons.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No vendor coupons created yet.</p>
        ) : (
          <div className="space-y-2">
            {coupons.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)]"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-black">{c.code}</span>
                    <StatusBadge status={c.status} />
                    <span className="text-[10px] px-2 py-0.5 rounded bg-orange-500/10 text-orange-600 font-bold">
                      {c.fundingSource}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    {c.name} • Used {c.redemptionCount || 0}
                    {c.maxRedemptions ? ` / ${c.maxRedemptions}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {c.status !== 'ACTIVE' && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(c.id, 'ACTIVE')}
                      className="px-2.5 py-1 rounded-lg border border-[var(--border-color)] text-[11px] font-semibold flex items-center gap-1"
                    >
                      <Play className="w-3 h-3" /> Activate
                    </button>
                  )}
                  {c.status === 'ACTIVE' && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(c.id, 'PAUSED')}
                      className="px-2.5 py-1 rounded-lg border border-[var(--border-color)] text-[11px] font-semibold flex items-center gap-1"
                    >
                      <Pause className="w-3 h-3" /> Pause
                    </button>
                  )}
                  {c.status !== 'EXPIRED' && (
                    <button
                      type="button"
                      onClick={() => handleStatusChange(c.id, 'EXPIRED')}
                      className="px-2.5 py-1 rounded-lg border border-[var(--border-color)] text-[11px] font-semibold flex items-center gap-1"
                    >
                      <Ban className="w-3 h-3" /> Expire
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleViewRedemptions(c.id)}
                    className="px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-color)] text-[11px] font-semibold"
                  >
                    History
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {selectedRedemptions && (
        <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold">
              Redemption History — {selectedRedemptions.campaign?.code} ({selectedRedemptions.total || 0})
            </h3>
            <button
              type="button"
              onClick={() => setSelectedRedemptions(null)}
              className="text-xs text-[var(--text-muted)] underline"
            >
              Close
            </button>
          </div>
          {(selectedRedemptions.items || []).length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No redemptions recorded yet.</p>
          ) : (
            <div className="space-y-1">
              {selectedRedemptions.items.map((r) => (
                <div key={r.id} className="text-xs flex justify-between py-1 border-b border-[var(--border-color)]">
                  <span>Order {r.customerOrderId || r.id}</span>
                  <span>{r.status} • ₹{((r.discountPaise || 0) / 100).toFixed(2)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
