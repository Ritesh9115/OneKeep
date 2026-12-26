import React, { useEffect, useState } from 'react';
import { AlertCircle, Check, Copy, Ticket } from 'lucide-react';
import { cartService } from '../../../services/api/cartService';

const day = (value) => new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const rupees = (value) => `₹${Number(value).toLocaleString('en-IN')}`;

const STATUS = { Redeemed: 'Used', Expired: 'Expired', Unavailable: 'Not available right now' };

export const MyCoupons = () => {
  const [coupons, setCoupons] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [copied, setCopied] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    cartService
      .getMyCoupons(controller.signal)
      .then((data) => setCoupons({ wallet: data?.wallet || [], history: data?.history || [] }))
      .catch((err) => {
        if (!controller.signal.aborted) setError(err?.message || 'Your coupons could not be loaded.');
      });
    return () => controller.abort();
  }, [attempt]);

  const copy = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  };

  if (error) {
    return (
      <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 text-rose-700 dark:text-rose-300 text-sm flex items-center gap-2">
        <AlertCircle className="w-4 h-4 shrink-0" />
        <span className="flex-1">{error}</span>
        <button type="button" onClick={() => setAttempt((n) => n + 1)} className="min-h-[40px] font-bold">Try again</button>
      </div>
    );
  }
  if (!coupons) {
    return <p role="status" className="py-14 text-center text-sm text-[var(--text-muted)]">Loading your coupons…</p>;
  }

  const row = (coupon, usable) => (
    <li key={coupon.id} className={`bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 flex items-center gap-4 ${usable ? '' : 'opacity-70'}`}>
      <Ticket className="w-6 h-6 shrink-0 text-[var(--brand-primary)]" />
      <div className="min-w-0 flex-1 text-sm">
        <h2 className="font-display font-bold text-base">{coupon.name}</h2>
        <p className="text-[var(--text-muted)]">
          {[
            Number(coupon.maxDiscountAmount) > 0 && `Save up to ${rupees(coupon.maxDiscountAmount)}`,
            Number(coupon.minEligibleSubtotalAmount) > 0 && `on orders of ${rupees(coupon.minEligibleSubtotalAmount)} or more`,
          ].filter(Boolean).join(' ')}
        </p>
        <p className={coupon.expiresSoon ? 'font-semibold text-amber-700 dark:text-amber-300' : 'text-[var(--text-muted)]'}>
          {usable ? `Use by ${day(coupon.expiresAt)}` : STATUS[coupon.status] || coupon.status}
        </p>
        {coupon.unavailableNotice && <p className="text-[var(--text-muted)]">We are checking a refund on your account first.</p>}
      </div>
      {usable && coupon.code && (
        <button
          type="button"
          onClick={() => copy(coupon.code)}
          aria-label={`Copy code ${coupon.code}`}
          className="shrink-0 inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full border border-dashed border-[var(--brand-primary)] text-sm font-bold"
        >
          {copied === coupon.code ? <><Check className="w-4 h-4" /> Copied</> : <><Copy className="w-4 h-4" /> {coupon.code}</>}
        </button>
      )}
    </li>
  );

  const usable = coupons.wallet.filter((c) => c.status === 'Active');
  // The history also repeats the coupons that can still be used.
  const rest = coupons.history.filter((c) => c.status !== 'Active');
  return (
    <div className="space-y-6">
      {usable.length === 0 ? (
        <div className="p-10 text-center bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl space-y-2">
          <Ticket className="w-10 h-10 mx-auto text-[var(--text-muted)]" />
          <h2 className="font-display font-bold text-lg">No coupons right now</h2>
          <p className="text-sm text-[var(--text-muted)]">Coupons you get will show here. You can use them at checkout.</p>
        </div>
      ) : (
        <ul className="space-y-3">{usable.map((c) => row(c, true))}</ul>
      )}
      {rest.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display font-bold text-base">Used and expired</h2>
          <ul className="space-y-3">{rest.map((c) => row(c, false))}</ul>
        </section>
      )}
    </div>
  );
};

export default MyCoupons;
