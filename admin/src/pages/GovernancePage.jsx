import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert, Ticket, Layers, CheckCircle2, XCircle, Ban } from 'lucide-react';
import { useAdminAuth } from '../context/AdminAuthContext';
import { adminGovernanceService } from '../services/api/adminGovernanceService';

export function GovernancePage() {
  const { adminUser, logout } = useAdminAuth();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('capabilities');
  const [error, setError] = useState('');
  const [couponForm, setCouponForm] = useState({
    code: '',
    name: '',
    discountType: 'FIXED_AMOUNT',
    value: '100',
    maxDiscountInr: '100',
    minBasketInr: '499',
    maxRedemptions: '500',
  });

  const { data: capData } = useQuery({
    queryKey: ['admin-capabilities'],
    queryFn: () => adminGovernanceService.listCapabilities(),
  });

  const { data: couponData } = useQuery({
    queryKey: ['admin-coupons'],
    queryFn: () => adminGovernanceService.listCoupons(),
  });

  const { data: groupOverviewData } = useQuery({
    queryKey: ['admin-group-overview'],
    enabled: tab === 'group-commerce',
    queryFn: () => adminGovernanceService.getGroupCommerceOverview(),
  });

  const { data: securityData, refetch: refetchSecurity } = useQuery({
    queryKey: ['admin-security-overview'],
    enabled: tab === 'security',
    queryFn: () => adminGovernanceService.getSecurityOverview(),
  });

  const capabilities = capData?.items || [];
  const coupons = couponData?.items || [];

  const handleCapabilityDecision = async (id, status) => {
    setError('');
    try {
      await adminGovernanceService.adjudicateCapability(id, {
        status,
        rejectionReason: status === 'REJECTED' ? 'Requires vertical compliance verification' : null,
      });
      await queryClient.invalidateQueries({ queryKey: ['admin-capabilities'] });
    } catch (err) {
      setError(err?.message || 'Unable to update vertical capability.');
    }
  };

  const handleCreatePlatformCoupon = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const valNum = Number(couponForm.value);
      await adminGovernanceService.createPlatformCoupon({
        code: couponForm.code.trim().toUpperCase(),
        name: couponForm.name.trim(),
        discountType: couponForm.discountType,
        ...(couponForm.discountType === 'FIXED_AMOUNT'
          ? { fixedAmountPaise: Math.round(valNum * 100) }
          : { percentageBasisPoints: Math.round(valNum * 100) }),
        maxDiscountPaise: Math.round(Number(couponForm.maxDiscountInr) * 100),
        minEligibleSubtotalPaise: Math.round(Number(couponForm.minBasketInr || 0) * 100),
        maxRedemptions: Number(couponForm.maxRedemptions || 500),
        startsAt: new Date().toISOString(),
        endsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        status: 'ACTIVE',
      });
      setCouponForm((p) => ({ ...p, code: '', name: '' }));
      await queryClient.invalidateQueries({ queryKey: ['admin-coupons'] });
    } catch (err) {
      setError(err?.message || 'Unable to create platform coupon.');
    }
  };

  const handleCouponStatus = async (id, status) => {
    setError('');
    try {
      await adminGovernanceService.updateCouponStatus(id, status);
      await queryClient.invalidateQueries({ queryKey: ['admin-coupons'] });
    } catch (err) {
      setError(err?.message || 'Unable to update coupon status.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-color)] pb-4">
          <div>
            <h1 className="text-xl font-black flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-[#FF5722]" /> WYNKIE Admin — Vertical & Coupon Governance
            </h1>
            <p className="text-xs text-[var(--text-muted)]">
              CORE_ADMIN AAL2 Session: {adminUser?.email || adminUser?.fullName || 'Verified Admin'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/core/dashboard"
              className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-semibold hover:text-[#FF5722]"
            >
              ← Back to Dashboard
            </Link>
            <Link
              to="/kyc"
              className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] text-xs font-semibold"
            >
              KYC Queue
            </Link>
            <button
              type="button"
              onClick={logout}
              className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] text-xs font-semibold"
            >
              Sign Out
            </button>
          </div>
        </header>

        {error && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-600">{error}</div>}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('capabilities')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              tab === 'capabilities' ? 'bg-[#FF5722] text-white' : 'border border-[var(--border-color)]'
            }`}
          >
            <Layers className="w-4 h-4" /> Vertical Capabilities ({capabilities.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('coupons')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              tab === 'coupons' ? 'bg-[#FF5722] text-white' : 'border border-[var(--border-color)]'
            }`}
          >
            <Ticket className="w-4 h-4" /> Platform & Vendor Coupons ({coupons.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('group-commerce')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              tab === 'group-commerce' ? 'bg-[#FF5722] text-white' : 'border border-[var(--border-color)]'
            }`}
          >
            <ShieldAlert className="w-4 h-4" /> Group Commerce Ops
          </button>
          <button
            type="button"
            onClick={() => setTab('security')}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
              tab === 'security' ? 'bg-[#FF5722] text-white' : 'border border-[var(--border-color)]'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" /> Sessions &amp; MFA
          </button>
        </div>

        {tab === 'capabilities' && (
          <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-5 space-y-3">
            {capabilities.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">No vertical capability requests pending review.</p>
            ) : (
              capabilities.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs">
                  <div>
                    <span className="font-bold">{c.vendor?.businessName || c.vendorId}</span>
                    <span className="ml-2 px-2 py-0.5 rounded bg-orange-500/10 text-orange-600 font-bold">{c.vertical}</span>
                    <span className="ml-2 text-[var(--text-muted)]">Status: {c.status}</span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleCapabilityDecision(c.id, 'ACTIVE')}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3 h-3" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCapabilityDecision(c.id, 'REJECTED')}
                      className="px-2.5 py-1 rounded-lg bg-red-600 text-white font-semibold flex items-center gap-1"
                    >
                      <XCircle className="w-3 h-3" /> Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCapabilityDecision(c.id, 'SUSPENDED')}
                      className="px-2.5 py-1 rounded-lg border border-[var(--border-color)] font-semibold flex items-center gap-1"
                    >
                      <Ban className="w-3 h-3" /> Suspend
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'coupons' && (
          <div className="space-y-4">
            <form onSubmit={handleCreatePlatformCoupon} className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-5 space-y-3">
              <h2 className="text-sm font-bold">Create Platform-Funded Coupon (`ONE_KEEP`)</h2>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <input
                  required
                  placeholder="Code (e.g. WYNKIE100)"
                  value={couponForm.code}
                  onChange={(e) => setCouponForm({ ...couponForm, code: e.target.value.toUpperCase() })}
                  className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
                />
                <input
                  required
                  placeholder="Campaign Name"
                  value={couponForm.name}
                  onChange={(e) => setCouponForm({ ...couponForm, name: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
                />
                <input
                  required
                  type="number"
                  placeholder="Amount (INR)"
                  value={couponForm.value}
                  onChange={(e) => setCouponForm({ ...couponForm, value: e.target.value, maxDiscountInr: e.target.value })}
                  className="px-3 py-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs"
                />
                <button type="submit" className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold">
                  Launch Platform Coupon
                </button>
              </div>
            </form>

            <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-5 space-y-2">
              <h2 className="text-sm font-bold">Coupon Abuse Monitoring & Governance</h2>
              {coupons.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs">
                  <div>
                    <span className="font-mono font-bold">{c.code}</span>
                    <span className="ml-2 text-[var(--text-muted)]">{c.fundingSource} • {c.status}</span>
                    {c.abuseSignals?.highVelocity && (
                      <span className="ml-2 px-2 py-0.5 rounded bg-red-500/10 text-red-600 font-bold">HIGH VELOCITY</span>
                    )}
                    {c.abuseSignals?.nearExhaustion && (
                      <span className="ml-2 px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 font-bold">NEAR EXHAUSTION</span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    {c.status !== 'SUSPENDED' && (
                      <button
                        type="button"
                        onClick={() => handleCouponStatus(c.id, 'SUSPENDED')}
                        className="px-2.5 py-1 rounded-lg bg-red-600 text-white font-semibold"
                      >
                        Suspend
                      </button>
                    )}
                    {c.status !== 'ACTIVE' && (
                      <button
                        type="button"
                        onClick={() => handleCouponStatus(c.id, 'ACTIVE')}
                        className="px-2.5 py-1 rounded-lg border border-[var(--border-color)] font-semibold"
                      >
                        Activate
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'group-commerce' && (
          <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-5 space-y-4">
            <h2 className="text-sm font-bold">Group Commerce Operations, Escalations &amp; Moderation</h2>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)]">
                <div className="text-[var(--text-muted)]">Active Group Carts</div>
                <div className="text-lg font-black">{(groupOverviewData?.activeCarts || []).length}</div>
              </div>
              <div className="p-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)]">
                <div className="text-[var(--text-muted)]">Escalations (&gt;30m)</div>
                <div className="text-lg font-black text-amber-600">{(groupOverviewData?.escalationsOver30Min || []).length}</div>
              </div>
              <div className="p-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)]">
                <div className="text-[var(--text-muted)]">Open DM Reports</div>
                <div className="text-lg font-black text-red-600">{(groupOverviewData?.moderationReports || []).length}</div>
              </div>
            </div>
            {(groupOverviewData?.moderationReports || []).map((rep) => (
              <div key={rep.id} className="flex items-center justify-between p-3 rounded-xl border border-[var(--border-color)] bg-[var(--bg-main)] text-xs">
                <div>
                  <div className="font-bold">{rep.reason}</div>
                  <div className="text-[var(--text-muted)]">Group {rep.groupCartId?.slice(0, 8)} • Status: {rep.status}</div>
                </div>
                <button
                  type="button"
                  onClick={() => adminGovernanceService.moderateGroupReport(rep.id, { status: 'ACTIONED', resolutionNotes: 'Reviewed by Ops', removeTargetMember: true })}
                  className="px-3 py-1 rounded-lg bg-red-600 text-white font-bold"
                >
                  Remove Member &amp; Resolve
                </button>
              </div>
            ))}
          </div>
        )}

        {tab === 'security' && (
          <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-card)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold">Admin Sessions &amp; AAL2 Assurance</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Current AAL: {String(securityData?.currentAal || 'aal1').toUpperCase()} • Active Sessions: {(securityData?.sessions || []).length}
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await adminGovernanceService.revokeOtherSessions();
                  await refetchSecurity();
                }}
                className="px-3 py-1.5 rounded-xl bg-amber-500/10 text-amber-600 border border-amber-500/20 text-xs font-bold"
              >
                Revoke Other Admin Sessions
              </button>
            </div>
            <div className="divide-y divide-[var(--border-color)] text-xs">
              {(securityData?.sessions || []).map((s) => (
                <div key={s.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-bold">{s.deviceLabel || s.browserSummary || 'Admin Session'}</span>{' '}
                    <span className="text-[var(--text-muted)]">({s.portal || 'ADMIN'} • {s.maskedIp || 'Masked IP'})</span>
                    {s.isCurrent && <span className="ml-2 text-emerald-600 font-bold">CURRENT</span>}
                  </div>
                  {!s.isCurrent && (
                    <button
                      type="button"
                      onClick={async () => {
                        await adminGovernanceService.revokeSession(s.id);
                        await refetchSecurity();
                      }}
                      className="px-2.5 py-1 rounded-lg bg-red-500/10 text-red-600 font-bold"
                    >
                      Revoke
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
