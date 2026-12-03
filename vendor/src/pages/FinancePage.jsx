import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  IndianRupee,
  Landmark,
  FileText,
  Receipt,
  CheckCircle2,
  AlertCircle,
  Lock,
} from 'lucide-react';
import { useVendor } from '../context/VendorContext';
import { financeService } from '../services/api/financeService';
import { StatusBadge } from '../components/ui/StatusBadge';

export function FinancePage() {
  const { activeVendorId } = useVendor();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('OVERVIEW'); // OVERVIEW | PAYOUTS | LEDGER | ACCOUNTS | INVOICES
  const [accountForm, setAccountForm] = useState({
    accountHolderName: '',
    bankName: '',
    accountNumber: '',
    ifscCode: '',
    upiId: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const summaryQuery = useQuery({
    queryKey: ['vendor-finance-summary', activeVendorId],
    queryFn: ({ signal }) => financeService.getSummary(activeVendorId, { signal }),
    enabled: Boolean(activeVendorId),
  });

  const settlementsQuery = useQuery({
    queryKey: ['vendor-settlements', activeVendorId],
    queryFn: ({ signal }) => financeService.listSettlements(activeVendorId, { signal }),
    enabled: Boolean(activeVendorId),
  });

  const payoutsQuery = useQuery({
    queryKey: ['vendor-payouts', activeVendorId],
    queryFn: ({ signal }) => financeService.listPayouts(activeVendorId, { signal }),
    enabled: Boolean(activeVendorId && tab === 'PAYOUTS'),
  });

  const ledgerQuery = useQuery({
    queryKey: ['vendor-ledger', activeVendorId],
    queryFn: ({ signal }) => financeService.getLedgerStatement(activeVendorId, { signal }),
    enabled: Boolean(activeVendorId && tab === 'LEDGER'),
  });

  const accountsQuery = useQuery({
    queryKey: ['vendor-payout-accounts', activeVendorId],
    queryFn: ({ signal }) => financeService.listPayoutAccounts(activeVendorId, { signal }),
    enabled: Boolean(activeVendorId && tab === 'ACCOUNTS'),
  });

  const invoicesQuery = useQuery({
    queryKey: ['vendor-invoices', activeVendorId],
    queryFn: ({ signal }) => financeService.listVendorInvoices(activeVendorId, { signal }),
    enabled: Boolean(activeVendorId && tab === 'INVOICES'),
  });

  const handleRegisterPayoutAccount = async (e) => {
    e.preventDefault();
    if (!activeVendorId) return;
    setBusy(true);
    setError('');
    setSuccessMsg('');
    try {
      await financeService.registerPayoutAccount(activeVendorId, {
        accountHolderName: accountForm.accountHolderName.trim(),
        bankName: accountForm.bankName.trim(),
        accountNumber: accountForm.accountNumber.trim(),
        ifscCode: accountForm.ifscCode.trim().toUpperCase(),
        ...(accountForm.upiId.trim() ? { upiId: accountForm.upiId.trim() } : {}),
        isPrimary: true,
      });
      setSuccessMsg('Payout account registered.');
      setAccountForm({ accountHolderName: '', bankName: '', accountNumber: '', ifscCode: '', upiId: '' });
      await queryClient.invalidateQueries({ queryKey: ['vendor-payout-accounts', activeVendorId] });
    } catch (err) {
      setError(err?.message || 'Unable to register payout account (Owner role + MFA required).');
    } finally {
      setBusy(false);
    }
  };

  if (!activeVendorId) {
    return (
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 text-sm text-[var(--text-muted)]">
        Select an active verified store to view Vendor Finance & Payouts.
      </div>
    );
  }

  const summary = summaryQuery.data;
  const b = summary?.breakdown || {};
  const settlements = Array.isArray(settlementsQuery.data)
    ? settlementsQuery.data
    : settlementsQuery.data?.items || settlementsQuery.data?.batches || [];
  const payouts = Array.isArray(payoutsQuery.data)
    ? payoutsQuery.data
    : payoutsQuery.data?.items || payoutsQuery.data?.payouts || [];
  const ledgerEntries = Array.isArray(ledgerQuery.data?.entries)
    ? ledgerQuery.data.entries
    : Array.isArray(ledgerQuery.data)
    ? ledgerQuery.data
    : [];
  const accounts = Array.isArray(accountsQuery.data) ? accountsQuery.data : [];
  const invoices = Array.isArray(invoicesQuery.data) ? invoicesQuery.data : [];

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-xl sm:text-2xl flex items-center gap-2">
            <IndianRupee className="w-5 h-5 text-[#FF5722]" />
            <span>Vendor Finance Center</span>
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {summary?.commissionConfigured
              ? `Effective Platform Commission Rate: ${summary.effectiveCommissionRate}%`
              : 'Effective Commission Rate: Not configured (contact WYNKIE Admin)'}
          </p>
        </div>

        <div className="text-xs px-3.5 py-2 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-[#FF5722]" />
          <span>Payout execution managed by CORE_ADMIN + MFA</span>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 p-1 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] w-fit">
        {[
          { id: 'OVERVIEW', label: 'Earnings & Settlements' },
          { id: 'PAYOUTS', label: 'Payouts' },
          { id: 'LEDGER', label: 'Ledger Statement' },
          { id: 'ACCOUNTS', label: 'Bank / UPI Accounts' },
          { id: 'INVOICES', label: 'GST Invoices' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
              tab === t.id
                ? 'bg-[#FF5722] text-white'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {tab === 'OVERVIEW' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Gross Sales', val: b.grossSales ?? 0 },
              { label: 'Vendor-Funded Discounts', val: b.vendorFundedDiscounts ?? 0 },
              { label: 'Platform-Funded Discounts', val: b.platformFundedDiscounts ?? 0 },
              { label: 'Platform Commission', val: b.platformCommission ?? 0 },
              { label: 'Platform Fees', val: b.platformFees ?? 0 },
              { label: 'Refunds', val: b.refunds ?? 0 },
              { label: 'Adjustments', val: b.adjustments ?? 0 },
              { label: 'Net Payable', val: b.netPayable ?? 0, highlight: true },
            ].map((card) => (
              <div
                key={card.label}
                className={`rounded-3xl border p-4 ${
                  card.highlight
                    ? 'bg-[#FF5722]/10 border-[#FF5722]/30'
                    : 'bg-[var(--bg-card)] border-[var(--border-line)]'
                }`}
              >
                <p className="text-[11px] font-bold text-[var(--text-muted)]">{card.label}</p>
                <p className="mt-1 font-display font-bold text-xl">₹{Number(card.val).toFixed(2)}</p>
              </div>
            ))}
          </div>

          <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3">
            <h2 className="font-display font-bold text-base">Settlement Batches ({settlements.length})</h2>
            {settlements.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No settlement batches generated yet.</p>
            ) : (
              settlements.map((s) => (
                <div key={s.id} className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold">Batch #{s.id.slice(0, 8)}</p>
                    <p className="text-[11px] text-[var(--text-muted)]">Net: ₹{Number(s.netPayableAmount ?? s.netAmount ?? 0).toFixed(2)}</p>
                  </div>
                  <StatusBadge status={s.status} />
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'PAYOUTS' && (
        <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-base">Payout Requests ({payouts.length})</h2>
            <div className="text-xs text-[var(--text-muted)]">
              Pending: <strong>₹{Number(summary?.payoutTotals?.pending ?? 0).toFixed(2)}</strong> • Completed:{' '}
              <strong>₹{Number(summary?.payoutTotals?.completed ?? 0).toFixed(2)}</strong>
            </div>
          </div>
          {payouts.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No payouts recorded yet.</p>
          ) : (
            payouts.map((p) => (
              <div key={p.id} className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50 flex items-center justify-between text-xs">
                <div>
                  <p className="font-bold">₹{Number(p.amount ?? 0).toFixed(2)}</p>
                  <p className="text-[11px] text-[var(--text-muted)]">UTR: {p.utrNumber || 'Pending'}</p>
                </div>
                <StatusBadge status={p.status} />
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'LEDGER' && (
        <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3">
          <h2 className="font-display font-bold text-base flex items-center gap-2">
            <Receipt className="w-4 h-4 text-[#FF5722]" />
            <span>Double-Entry Vendor Ledger Statement</span>
          </h2>
          {ledgerEntries.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No ledger entries recorded yet.</p>
          ) : (
            ledgerEntries.map((entry, i) => (
              <div key={entry.id || i} className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50 flex items-center justify-between text-xs">
                <div>
                  <p className="font-bold">{entry.entryType || entry.accountType || 'LEDGER_ENTRY'}</p>
                  <p className="text-[11px] text-[var(--text-muted)]">{entry.description || entry.referenceType}</p>
                </div>
                <span className="font-mono font-bold">₹{Number(entry.amount ?? 0).toFixed(2)}</span>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'ACCOUNTS' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleRegisterPayoutAccount} className="lg:col-span-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3">
            <h2 className="font-display font-bold text-base flex items-center gap-2">
              <Landmark className="w-4 h-4 text-[#FF5722]" />
              <span>Add Payout Account (Owner + MFA)</span>
            </h2>
            <input
              type="text"
              required
              minLength={2}
              placeholder="Account Holder Name *"
              value={accountForm.accountHolderName}
              onChange={(e) => setAccountForm((p) => ({ ...p, accountHolderName: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
            />
            <input
              type="text"
              required
              minLength={2}
              placeholder="Bank Name (e.g. HDFC Bank) *"
              value={accountForm.bankName}
              onChange={(e) => setAccountForm((p) => ({ ...p, bankName: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
            />
            <input
              type="text"
              required
              minLength={8}
              placeholder="Account Number *"
              value={accountForm.accountNumber}
              onChange={(e) => setAccountForm((p) => ({ ...p, accountNumber: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
            />
            <input
              type="text"
              required
              minLength={11}
              maxLength={11}
              placeholder="11-Character IFSC Code *"
              value={accountForm.ifscCode}
              onChange={(e) => setAccountForm((p) => ({ ...p, ifscCode: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs uppercase"
            />
            <input
              type="text"
              placeholder="UPI ID (Optional, e.g. store@okaxis)"
              value={accountForm.upiId}
              onChange={(e) => setAccountForm((p) => ({ ...p, upiId: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
            />
            <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
              Register Payout Account
            </button>
          </form>

          <div className="lg:col-span-7 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3">
            <h2 className="font-display font-bold text-base">Registered Payout Accounts ({accounts.length})</h2>
            {accounts.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No payout accounts registered yet.</p>
            ) : (
              accounts.map((acc) => (
                <div key={acc.id} className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-bold">{acc.accountHolderName} ({acc.accountType})</p>
                    <p className="text-[11px] text-[var(--text-muted)] font-mono">
                      {acc.maskedAccountNumber || acc.upiId || 'Masked'}
                    </p>
                  </div>
                  {acc.isPrimary && <StatusBadge status="ACTIVE" label="PRIMARY" />}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'INVOICES' && (
        <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3">
          <h2 className="font-display font-bold text-base flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#FF5722]" />
            <span>GST Tax Invoices & Credit Notes ({invoices.length})</span>
          </h2>
          {invoices.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No GST invoices issued yet.</p>
          ) : (
            invoices.map((inv) => (
              <div key={inv.id} className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50 flex items-center justify-between text-xs">
                <div>
                  <p className="font-bold">{inv.invoiceNumber || inv.id.slice(0, 8)}</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Total: ₹{Number(inv.totalAmount ?? 0).toFixed(2)}
                  </p>
                </div>
                <StatusBadge status={inv.status || 'ISSUED'} />
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
