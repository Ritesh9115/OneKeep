import React, { useState, useEffect, useCallback, useRef } from 'react';
import { deliveryApi, isDeliveryDemoMode } from '../../services/api/deliveryApi';
import { rupees } from '../../lib/task';

const ENTRY_LABELS = {
  TASK_EARNING: 'Delivery',
  INCENTIVE: 'Bonus',
  ADJUSTMENT: 'Correction',
  PAYOUT_DEBIT: 'Asked to send to bank',
  PAYOUT_REVERSAL: 'Bank transfer returned',
};
const PAYOUT_LABELS = {
  PENDING_APPROVAL: 'Waiting for approval',
  APPROVED: 'Approved',
  PROCESSING: 'Being sent',
  PAID: 'Sent to your bank',
  REJECTED: 'Not approved',
  FAILED: 'Failed',
};
const shortDate = (value) =>
  value ? new Date(value).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
const newRequestKey = () => `payout-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export function PartnerEarningsPanel({ onLoaded }) {
  const demoMode = isDeliveryDemoMode();
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(!demoMode);
  const [error, setError] = useState('');
  const [amount, setAmount] = useState('');
  const [result, setResult] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  // Kept until a request succeeds, so tapping again after a lost connection cannot ask for the money twice
  const requestKeyRef = useRef({ amount: null, key: null });
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;

  const loadEarnings = useCallback(async () => {
    if (demoMode) return;
    setLoading(true);
    setError('');
    try {
      const data = await deliveryApi.getPartnerEarnings();
      setSummary(data);
      if (data) onLoadedRef.current?.(data);
    } catch (err) {
      setError(err?.message || 'We could not load your earnings.');
    } finally {
      setLoading(false);
    }
  }, [demoMode]);

  useEffect(() => {
    loadEarnings();
  }, [loadEarnings]);

  if (demoMode) {
    return <p className="card p-4 text-[15px]">Your real earnings show here after you sign in.</p>;
  }
  if (loading && !summary) {
    return <div className="card h-64 animate-pulse" role="status" aria-label="Loading your earnings" />;
  }
  if (!summary) {
    return (
      <div className="card space-y-3 p-5 text-center">
        <p className="text-[15px]">{error || 'We could not load your earnings.'}</p>
        <button type="button" onClick={loadEarnings} className="btn-plain">
          Try again
        </button>
      </div>
    );
  }

  const balance = Number(summary.availableBalance || 0);
  const minimum = Number(summary.minPayoutThreshold || 0);
  const canWithdraw = summary.bankKycVerified && balance >= minimum && balance > 0;

  const handleRequestPayout = async (e) => {
    e.preventDefault();
    const value = Number(amount);
    if (!Number.isFinite(value) || value < minimum || value > balance) {
      setResult({ ok: false, text: `Enter an amount from ${rupees(minimum)} to ${rupees(balance)}.` });
      return;
    }
    if (requestKeyRef.current.amount !== value) requestKeyRef.current = { amount: value, key: newRequestKey() };
    setSubmitting(true);
    setResult(null);
    try {
      await deliveryApi.requestPartnerPayout({ amount: value, idempotencyKey: requestKeyRef.current.key });
      requestKeyRef.current = { amount: null, key: null };
      setResult({ ok: true, text: `Request for ${rupees(value)} sent. WYNKIE will check it and send the money to your bank.` });
      setAmount('');
      await loadEarnings();
    } catch (err) {
      setResult({ ok: false, text: err?.message || 'We could not send your request. Please try again.' });
    } finally {
      setSubmitting(false);
    }
  };

  const entries = (summary.ledgerEntries || []).slice(0, 15);
  const payouts = (summary.payoutRequests || []).slice(0, 5);

  return (
    <div className="space-y-4">
      {error && <p className="note-bad">{error}</p>}
      <section className="card p-5">
        <p className="text-[15px] text-[var(--text-muted)]">Money you can take out</p>
        <p className="font-display text-4xl font-bold tabular-nums">{rupees(balance)}</p>
        <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-[var(--border-line)] pt-4">
          {[
            ['Today', summary.todayEarnings],
            ['Last 7 days', summary.weeklyEarnings],
            ['This month', summary.monthlyEarnings],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-[var(--text-muted)]">{label}</dt>
              <dd className="text-lg font-bold tabular-nums">{rupees(value)}</dd>
            </div>
          ))}
        </dl>
      </section>

      <form onSubmit={handleRequestPayout} className="card space-y-3 p-5">
        <h2 className="font-display text-xl font-bold">Send money to my bank</h2>
        {canWithdraw ? (
          <>
            <label className="block text-sm font-semibold">
              Amount
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={`${rupees(minimum)} or more`}
                className="field mt-1.5 font-normal"
              />
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={() => setAmount(String(balance))} className="btn-plain">
                All of it
              </button>
              <button type="submit" disabled={submitting || !amount} className="btn-main">
                {submitting ? 'Sending…' : 'Ask for money'}
              </button>
            </div>
          </>
        ) : (
          <p className="text-[15px] text-[var(--text-muted)]">
            {summary.bankKycVerified
              ? `You can take money out once you have ${rupees(minimum)} or more.`
              : 'WYNKIE is still checking your bank details. You can take money out after that.'}
          </p>
        )}
        {result && (
          <p role="status" className={result.ok ? 'note-good' : 'note-bad'}>
            {result.text}
          </p>
        )}
        {payouts.length > 0 && (
          <ul className="divide-y divide-[var(--border-line)] border-t border-[var(--border-line)]">
            {payouts.map((payout) => (
              <li key={payout.id} className="flex items-center justify-between gap-3 py-3 text-[15px]">
                <span>
                  {PAYOUT_LABELS[payout.status] || 'In progress'}
                  <span className="block text-sm text-[var(--text-muted)]">{shortDate(payout.createdAt)}</span>
                </span>
                <strong className="tabular-nums">{rupees(payout.amount)}</strong>
              </li>
            ))}
          </ul>
        )}
      </form>

      <section className="card p-5">
        <h2 className="font-display text-xl font-bold">Money in and out</h2>
        {entries.length === 0 ? (
          <p className="mt-1 text-[15px] text-[var(--text-muted)]">Your pay shows here after each delivery.</p>
        ) : (
          <ul className="mt-1 divide-y divide-[var(--border-line)]">
            {entries.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-3 py-3 text-[15px]">
                <span>
                  {ENTRY_LABELS[entry.entryType] || entry.description || 'Other'}
                  <span className="block text-sm text-[var(--text-muted)]">{shortDate(entry.createdAt)}</span>
                </span>
                <strong
                  className={`tabular-nums ${entry.direction === 'CREDIT' ? 'text-emerald-700 dark:text-emerald-400' : ''}`}
                >
                  {entry.direction === 'CREDIT' ? '+' : '−'}
                  {rupees(entry.amount)}
                </strong>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
