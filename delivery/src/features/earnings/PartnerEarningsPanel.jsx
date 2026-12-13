import React, { useState, useEffect, useCallback } from 'react';
import { Wallet, ArrowUpRight, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react';
import { deliveryApi, isDeliveryDemoMode } from '../../services/api/deliveryApi';

export function PartnerEarningsPanel() {
  const demoMode = isDeliveryDemoMode();
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(!demoMode);
  const [error, setError] = useState('');
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutMessage, setPayoutMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadEarnings = useCallback(async () => {
    if (demoMode) return;
    setLoading(true);
    setError('');
    try {
      const data = await deliveryApi.getPartnerEarnings();
      setSummary(data);
    } catch (err) {
      setError(err?.message || 'Unable to load partner earnings ledger.');
    } finally {
      setLoading(false);
    }
  }, [demoMode]);

  useEffect(() => {
    loadEarnings();
  }, [loadEarnings]);

  const handleRequestPayout = async (e) => {
    e.preventDefault();
    const amt = Number(payoutAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setPayoutMessage('Enter a valid positive amount.');
      return;
    }
    setSubmitting(true);
    setPayoutMessage('');
    try {
      const res = await deliveryApi.requestPartnerPayout({
        amount: amt,
        idempotencyKey: `payout-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      });
      setPayoutMessage(`Payout request ${res?.payoutRequest?.requestNumber || ''} submitted.`);
      setPayoutAmount('');
      await loadEarnings();
    } catch (err) {
      setPayoutMessage(err?.message || 'Payout request failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (demoMode) {
    return (
      <div className="p-5 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] text-xs text-[var(--text-muted)]">
        Earnings ledger requires an authenticated live partner session (never computed from frontend demo data).
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#FF5722]" />
            <span>Partner Earnings &amp; Ledger</span>
          </h2>
          <button type="button" onClick={loadEarnings} disabled={loading} className="text-xs font-bold text-[#FF5722] flex items-center gap-1">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {error && (
          <p className="text-xs text-rose-500 flex items-center gap-1">
            <AlertCircle className="w-3.5 h-3.5" /> {error}
          </p>
        )}

        {summary && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)]">
                <span className="text-[10px] text-[var(--text-muted)]">Today</span>
                <p className="text-sm font-extrabold">₹{summary.todayEarnings.toFixed(2)}</p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)]">
                <span className="text-[10px] text-[var(--text-muted)]">Weekly</span>
                <p className="text-sm font-extrabold">₹{summary.weeklyEarnings.toFixed(2)}</p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)]">
                <span className="text-[10px] text-[var(--text-muted)]">Monthly</span>
                <p className="text-sm font-extrabold">₹{summary.monthlyEarnings.toFixed(2)}</p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)]">
                <span className="text-[10px] text-[var(--text-muted)]">Available Balance</span>
                <p className="text-sm font-extrabold text-emerald-500">₹{summary.availableBalance.toFixed(2)}</p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)]">
                <span className="text-[10px] text-[var(--text-muted)]">Pending / Settled</span>
                <p className="text-xs font-bold">₹{summary.pendingPayoutAmount.toFixed(2)} / ₹{summary.settledPayoutAmount.toFixed(2)}</p>
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)]">
                <span className="text-[10px] text-[var(--text-muted)]">Completed Trips</span>
                <p className="text-sm font-extrabold">{summary.completedDeliveryCount}</p>
              </div>
            </div>

            <form onSubmit={handleRequestPayout} className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-color)]">
              <input
                type="number"
                step="0.01"
                min={summary.minPayoutThreshold}
                value={payoutAmount}
                onChange={(e) => setPayoutAmount(e.target.value)}
                placeholder={`Request payout (min ₹${summary.minPayoutThreshold})`}
                className="flex-1 min-w-[180px] px-3 py-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] text-xs"
              />
              <button
                type="submit"
                disabled={submitting || !summary.bankKycVerified}
                className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold flex items-center gap-1 disabled:opacity-50"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>{submitting ? 'Submitting...' : 'Request Payout'}</span>
              </button>
            </form>
            {payoutMessage && (
              <p className="text-xs font-semibold flex items-center gap-1 text-emerald-500">
                <CheckCircle2 className="w-3.5 h-3.5" /> {payoutMessage}
              </p>
            )}
            {!summary.livePayoutsEnabled && (
              <p className="text-[10px] text-[var(--text-muted)]">
                Note: Live Cashfree bank transfers are disabled until merchant payout contract approval; requests enter Admin approval queue.
              </p>
            )}

            <div className="space-y-1.5 pt-2 border-t border-[var(--border-color)]">
              <h3 className="text-xs font-bold">Ledger History</h3>
              {(summary.ledgerEntries || []).length === 0 ? (
                <p className="text-[11px] text-[var(--text-muted)]">No ledger entries yet.</p>
              ) : (
                (summary.ledgerEntries || []).slice(0, 15).map((entry) => (
                  <div key={entry.id} className="p-2 rounded-xl bg-[var(--bg-main)] flex items-center justify-between text-xs">
                    <div>
                      <span className="font-bold">{entry.entryType}</span>
                      <p className="text-[10px] text-[var(--text-muted)]">{entry.description}</p>
                    </div>
                    <span className={`font-extrabold ${entry.direction === 'CREDIT' ? 'text-emerald-500' : 'text-rose-500'}`}>
                      {entry.direction === 'CREDIT' ? '+' : '-'}₹{Number(entry.amount).toFixed(2)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
