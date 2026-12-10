import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Wallet, Percent, CheckCircle2, AlertCircle, ShieldAlert } from 'lucide-react';
import { adminIntelligenceService } from '../services/api/adminIntelligenceService';
import { useAdminAuth } from '../context/AdminAuthContext';

export function FinanceSettlementsPage() {
  const { isCoreAdmin, hasAal2Mfa } = useAdminAuth();
  const queryClient = useQueryClient();
  const [policyCode, setPolicyCode] = useState('');
  const [commissionRate, setCommissionRate] = useState('10');
  const [verticalType, setVerticalType] = useState('RETAIL');
  const [feedback, setFeedback] = useState('');

  const dashboardQuery = useQuery({
    queryKey: ['admin-finance-dashboard'],
    queryFn: ({ signal }) => adminIntelligenceService.getFinanceDashboard({}, { signal }),
  });

  const commissionsQuery = useQuery({
    queryKey: ['admin-finance-commissions'],
    queryFn: ({ signal }) => adminIntelligenceService.listCommissionPolicies({}, { signal }),
  });

  const payoutsQuery = useQuery({
    queryKey: ['admin-finance-payouts'],
    queryFn: ({ signal }) => adminIntelligenceService.listPayoutRequests({}, { signal }),
  });

  const createPolicyMutation = useMutation({
    mutationFn: (payload) => adminIntelligenceService.createCommissionPolicy(payload),
    onSuccess: () => {
      setFeedback('Commission policy version created.');
      setPolicyCode('');
      queryClient.invalidateQueries({ queryKey: ['admin-finance-commissions'] });
    },
    onError: (err) => setFeedback(err?.message || 'Failed to create policy.'),
  });

  const approvePolicyMutation = useMutation({
    mutationFn: (policyId) => adminIntelligenceService.approveCommissionPolicy(policyId),
    onSuccess: () => {
      setFeedback('Commission policy approved and activated.');
      queryClient.invalidateQueries({ queryKey: ['admin-finance-commissions'] });
    },
    onError: (err) => setFeedback(err?.message || 'Approval failed.'),
  });

  const payoutActionMutation = useMutation({
    mutationFn: ({ payoutId, action }) =>
      adminIntelligenceService.processPayoutAction(payoutId, { action }, `ui-payout-${payoutId}-${action}`),
    onSuccess: () => {
      setFeedback('Payout status updated.');
      queryClient.invalidateQueries({ queryKey: ['admin-finance-payouts'] });
      queryClient.invalidateQueries({ queryKey: ['admin-finance-dashboard'] });
    },
    onError: (err) => setFeedback(err?.message || 'Payout action failed.'),
  });

  const summary = dashboardQuery.data?.summary || {};
  const policies = commissionsQuery.data || [];
  const payouts = payoutsQuery.data?.payouts || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold font-['Outfit'] flex items-center gap-2">
          <Wallet className="w-6 h-6 text-[#FF5722]" />
          <span>Finance, Commissions &amp; Settlements</span>
        </h1>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          Ledger-backed financial oversight, versioned commission policies, and masked payout settlement controls.
        </p>
      </div>

      {!hasAal2Mfa && (
        <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-500 text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>AAL2 MFA assurance is required to create commission policies or approve vendor payouts.</span>
          </div>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('wynkie:open-admin-mfa'))}
            className="px-3 py-1.5 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold shrink-0"
          >
            Verify MFA Now
          </button>
        </div>
      )}

      {feedback && (
        <div className="p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#FF5722]" />
          <span>{feedback}</span>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)]">
          <p className="text-[11px] font-bold uppercase text-[var(--text-muted)]">Gross Sales</p>
          <p className="text-xl font-extrabold mt-1">₹{Number(summary.grossSales || 0).toLocaleString('en-IN')}</p>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)]">
          <p className="text-[11px] font-bold uppercase text-[var(--text-muted)]">Platform Commission</p>
          <p className="text-xl font-extrabold mt-1">₹{Number(summary.platformCommission || 0).toLocaleString('en-IN')}</p>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)]">
          <p className="text-[11px] font-bold uppercase text-[var(--text-muted)]">Vendor Payable</p>
          <p className="text-xl font-extrabold mt-1">₹{Number(summary.vendorPayable || 0).toLocaleString('en-IN')}</p>
        </div>
        <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)]">
          <p className="text-[11px] font-bold uppercase text-[var(--text-muted)]">Pending / Failed Payouts</p>
          <p className="text-xl font-extrabold mt-1">{summary.pendingPayouts ?? 0} / {summary.failedPayouts ?? 0}</p>
        </div>
      </div>

      {/* Commission Policies */}
      <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-4">
        <h2 className="text-sm font-extrabold font-['Outfit'] flex items-center gap-2">
          <Percent className="w-4 h-4 text-[#FF5722]" />
          <span>Versioned Commission Policies</span>
        </h2>

        {isCoreAdmin && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createPolicyMutation.mutate({ policyCode, commissionRate: Number(commissionRate), verticalType, scopeType: 'GLOBAL' });
            }}
            className="grid grid-cols-1 sm:grid-cols-4 gap-3"
          >
            <input
              type="text"
              required
              value={policyCode}
              onChange={(e) => setPolicyCode(e.target.value)}
              placeholder="Policy Code (e.g. RETAIL_STD)"
              className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
            />
            <select
              value={verticalType}
              onChange={(e) => setVerticalType(e.target.value)}
              className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
            >
              <option value="RETAIL">RETAIL</option>
              <option value="FOOD">FOOD</option>
              <option value="GROCERY">GROCERY</option>
              <option value="SERVICES">SERVICES</option>
              <option value="RENTALS">RENTALS</option>
            </select>
            <input
              type="number"
              step="0.1"
              min="0"
              max="50"
              required
              value={commissionRate}
              onChange={(e) => setCommissionRate(e.target.value)}
              placeholder="Rate %"
              className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
            />
            <button
              type="submit"
              disabled={createPolicyMutation.isPending}
              className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold hover:bg-[#E64A19] disabled:opacity-50"
            >
              Propose Version
            </button>
          </form>
        )}

        <div className="space-y-2">
          {policies.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No commission policies configured yet.</p>
          ) : (
            policies.map((p) => (
              <div key={p.id} className="p-3 rounded-xl bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold">{p.policyCode} v{p.version}</span>
                  <span className="ml-2 text-[var(--text-muted)]">{p.scopeType} · {p.verticalType || 'ALL'} · {p.commissionRate}%</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-[var(--bg-card)] border border-[var(--border-line)] text-[10px] font-bold">
                    {p.status}
                  </span>
                  {isCoreAdmin && p.status === 'PENDING_APPROVAL' && (
                    <button
                      type="button"
                      onClick={() => approvePolicyMutation.mutate(p.id)}
                      className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[11px]"
                    >
                      Approve
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Payout Queue */}
      <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-3">
        <h2 className="text-sm font-extrabold font-['Outfit']">Vendor Payout Queue</h2>
        {payouts.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No payout requests in your scope.</p>
        ) : (
          <div className="space-y-2">
            {payouts.map((po) => (
              <div key={po.id} className="p-3 rounded-xl bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold">{po.payoutNumber} — {po.vendor?.tradeName}</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    ₹{Number(po.amount || 0).toLocaleString('en-IN')} · Bank ****{po.payoutAccount?.accountLast4 || '----'} · {po.status}
                  </div>
                </div>
                {isCoreAdmin && ['REQUESTED', 'PENDING'].includes(po.status) && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => payoutActionMutation.mutate({ payoutId: po.id, action: 'APPROVE' })}
                      className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[11px]"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => payoutActionMutation.mutate({ payoutId: po.id, action: 'REJECT' })}
                      className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold text-[11px]"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
