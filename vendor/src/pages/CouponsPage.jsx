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
    description: '',
    discountType: 'PERCENTAGE',
    value: '',
    maxDiscountInr: '',
    minBasketInr: '',
    maxRedemptions: '',
    perCustomerLimit: '',
    customerCohort: 'ALL',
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

    const valNum = Number(form.value);
    if (!Number.isFinite(valNum) || valNum <= 0) {
      setError('Enter a valid discount percentage or amount greater than zero.');
      return;
    }
    const maxDiscNum =
      form.maxDiscountInr !== ''
        ? Number(form.maxDiscountInr)
        : form.discountType === 'FIXED_AMOUNT'
          ? valNum
          : 0;
    if (!Number.isFinite(maxDiscNum) || maxDiscNum <= 0) {
      setError('Enter a valid Max Discount Cap in INR.');
      return;
    }

    setBusy(true);
    try {
      const payload = {
        code: form.code.trim().toUpperCase(),
        name: form.name.trim(),
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
        discountType: form.discountType,
        ...(form.discountType === 'FIXED_AMOUNT'
          ? { fixedAmountPaise: Math.round(valNum * 100) }
          : { percentageBasisPoints: Math.round(valNum * 100) }),
        maxDiscountPaise: Math.round(maxDiscNum * 100),
        minEligibleSubtotalPaise: Math.round(Number(form.minBasketInr || 0) * 100),
        ...(form.maxRedemptions !== '' ? { maxRedemptions: Number(form.maxRedemptions) } : {}),
        perCustomerLimit: Number(form.perCustomerLimit || 1),
        customerCohort: form.customerCohort || 'ALL',
        startsAt: new Date(form.startsAt).toISOString(),
        endsAt: new Date(form.endsAt).toISOString(),
        status: 'ACTIVE',
      };
      await verticalService.createCoupon(activeVendorId, payload);
      setSuccessMsg(`Vendor-funded coupon ${payload.code} created.`);
      setForm((prev) => ({
        ...prev,
        code: '',
        name: '',
        description: '',
        value: '',
        maxDiscountInr: '',
        minBasketInr: '',
        maxRedemptions: '',
        perCustomerLimit: '',
        customerCohort: 'ALL',
      }));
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
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          <div>
            <label htmlFor="cp-code" className="block text-[11px] font-bold mb-1">
              Coupon Code *
            </label>
            <input
              id="cp-code"
              required
              placeholder="e.g. WELCOME10"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs font-mono"
            />
          </div>
          <div>
            <label htmlFor="cp-name" className="block text-[11px] font-bold mb-1">
              Campaign Title *
            </label>
            <input
              id="cp-name"
              required
              placeholder="e.g. First Order 10% Off"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
          </div>
          <div>
            <label htmlFor="cp-type" className="block text-[11px] font-bold mb-1">
              Discount Type
            </label>
            <select
              id="cp-type"
              value={form.discountType}
              onChange={(e) => setForm({ ...form, discountType: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            >
              <option value="PERCENTAGE">Percentage (%)</option>
              <option value="FIXED_AMOUNT">Fixed Amount (INR)</option>
            </select>
          </div>
          <div>
            <label htmlFor="cp-value" className="block text-[11px] font-bold mb-1">
              {form.discountType === 'PERCENTAGE' ? 'Discount Percentage (%) *' : 'Discount Amount (INR) *'}
            </label>
            <input
              id="cp-value"
              required
              type="number"
              min="1"
              max={form.discountType === 'PERCENTAGE' ? '100' : undefined}
              placeholder={form.discountType === 'PERCENTAGE' ? 'e.g. 10 (for 10% off)' : 'e.g. 100 (for ₹100 off)'}
              value={form.value}
              onChange={(e) => setForm({ ...form, value: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
          </div>
          <div>
            <label htmlFor="cp-max-disc" className="block text-[11px] font-bold mb-1">
              Max Discount Cap (INR) {form.discountType === 'PERCENTAGE' ? '*' : '(Optional)'}
            </label>
            <input
              id="cp-max-disc"
              required={form.discountType === 'PERCENTAGE'}
              type="number"
              min="1"
              placeholder={form.discountType === 'PERCENTAGE' ? 'e.g. 150 (max ₹150 off)' : 'Same as discount amount if blank'}
              value={form.maxDiscountInr}
              onChange={(e) => setForm({ ...form, maxDiscountInr: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
          </div>
          <div>
            <label htmlFor="cp-min-basket" className="block text-[11px] font-bold mb-1">
              Minimum Order Value (INR)
            </label>
            <input
              id="cp-min-basket"
              type="number"
              min="0"
              placeholder="e.g. 299 (0 or blank for no minimum)"
              value={form.minBasketInr}
              onChange={(e) => setForm({ ...form, minBasketInr: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
          </div>
          <div>
            <label htmlFor="cp-cohort" className="block text-[11px] font-bold mb-1">
              Customer Eligibility
            </label>
            <select
              id="cp-cohort"
              value={form.customerCohort}
              onChange={(e) => setForm({ ...form, customerCohort: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            >
              <option value="ALL">All Customers</option>
              <option value="NEW_TO_STORE">New Store Customers (1st Order at This Store)</option>
              <option value="NEW_CUSTOMERS">1st WYNKIE Order Only (Brand-New Users)</option>
            </select>
          </div>
          <div>
            <label htmlFor="cp-per-customer" className="block text-[11px] font-bold mb-1">
              Uses Per Customer
            </label>
            <input
              id="cp-per-customer"
              type="number"
              min="1"
              placeholder="e.g. 1 (default 1 use per customer)"
              value={form.perCustomerLimit}
              onChange={(e) => setForm({ ...form, perCustomerLimit: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
          </div>
          <div>
            <label htmlFor="cp-max-redemptions" className="block text-[11px] font-bold mb-1">
              Total Redemption Limit
            </label>
            <input
              id="cp-max-redemptions"
              type="number"
              min="1"
              placeholder="e.g. 100 (leave blank for unlimited)"
              value={form.maxRedemptions}
              onChange={(e) => setForm({ ...form, maxRedemptions: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
          </div>
          <div>
            <label htmlFor="cp-starts" className="block text-[11px] font-bold mb-1">
              Valid From *
            </label>
            <input
              id="cp-starts"
              type="datetime-local"
              value={form.startsAt}
              onChange={(e) => setForm({ ...form, startsAt: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
          </div>
          <div>
            <label htmlFor="cp-ends" className="block text-[11px] font-bold mb-1">
              Valid Until *
            </label>
            <input
              id="cp-ends"
              type="datetime-local"
              value={form.endsAt}
              onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
          </div>
          <div>
            <label htmlFor="cp-desc" className="block text-[11px] font-bold mb-1">
              Offer Note (Optional)
            </label>
            <input
              id="cp-desc"
              type="text"
              placeholder="e.g. Valid on first store order above ₹299"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
            />
          </div>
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
            {coupons.map((c) => {
              const cohortLabel =
                c.customerCohort === 'NEW_TO_STORE'
                  ? 'New Store Customers (1st Order)'
                  : c.customerCohort === 'NEW_CUSTOMERS'
                    ? '1st WYNKIE Order Only'
                    : 'All Customers';
              const discountLabel =
                c.discountType === 'FIXED_AMOUNT'
                  ? `₹${((c.fixedAmountPaise || 0) / 100).toFixed(0)} OFF`
                  : `${((c.percentageBasisPoints || 0) / 100).toFixed(0)}% OFF (max ₹${((c.maxDiscountPaise || 0) / 100).toFixed(0)})`;
              return (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)]"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-black">{c.code}</span>
                    <StatusBadge status={c.status} />
                    <span className="text-[10px] px-2 py-0.5 rounded bg-orange-500/10 text-orange-600 font-bold">
                      {c.fundingSource}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 font-bold">
                      {discountLabel}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-blue-500/10 text-blue-700 font-bold">
                      {cohortLabel}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    {c.name} • Used {c.redemptionCount || 0}
                    {c.maxRedemptions ? ` / ${c.maxRedemptions}` : ''}
                    {Number(c.minEligibleSubtotalPaise || 0) > 0
                      ? ` • Min ₹${(c.minEligibleSubtotalPaise / 100).toFixed(0)}`
                      : ''}
                    {c.perCustomerLimit ? ` • ${c.perCustomerLimit} use/customer` : ''}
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
              );
            })}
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
