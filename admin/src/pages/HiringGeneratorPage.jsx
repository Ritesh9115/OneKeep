import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus, CheckCircle2, AlertCircle, KeyRound } from 'lucide-react';
import { useAdminAuth } from '../context/AdminAuthContext';
import { adminWorkforceService } from '../services/api/adminWorkforceService';

const ROLE_OPTIONS_BY_ACTOR = {
  CORE_ADMIN: [
    { role: 'REGIONAL_ADMIN', mode: 'DIRECT', label: 'Regional Admin (Direct Hire)' },
    { role: 'DISTRICT_ADMIN', mode: 'DIRECT', label: 'District Admin (Direct Hire)' },
    { role: 'CUSTOMER_CARE_SUPERVISOR', mode: 'DIRECT', label: 'Customer Care Supervisor (Direct Hire)' },
    { role: 'CUSTOMER_CARE_AGENT', mode: 'DIRECT', label: 'Customer Care Agent (Direct Hire)' },
    { role: 'CORE_ADMIN', mode: 'DIRECT', label: 'Core Admin (Direct Hire)' },
  ],
  REGIONAL_ADMIN: [
    { role: 'DISTRICT_ADMIN', mode: 'DIRECT', label: 'District Admin (Direct Hire)' },
    { role: 'CUSTOMER_CARE_SUPERVISOR', mode: 'DIRECT', label: 'Customer Care Supervisor (Direct Hire)' },
    { role: 'CUSTOMER_CARE_AGENT', mode: 'DIRECT', label: 'Customer Care Agent (Direct Hire)' },
    { role: 'REGIONAL_ADMIN', mode: 'REQUEST', label: 'Regional Admin (Requires Core Admin Approval)' },
  ],
  DISTRICT_ADMIN: [
    { role: 'DELIVERY_PARTNER', mode: 'DIRECT', label: 'Delivery Partner (Direct District Invite)' },
    { role: 'CUSTOMER_CARE_AGENT', mode: 'REQUEST', label: 'Customer Care Agent (Requires Regional Approval)' },
    { role: 'CUSTOMER_CARE_SUPERVISOR', mode: 'REQUEST', label: 'Customer Care Supervisor (Requires Regional Approval)' },
  ],
  CUSTOMER_CARE_SUPERVISOR: [
    { role: 'CUSTOMER_CARE_AGENT', mode: 'REQUEST', label: 'Customer Care Agent (Requires Regional Approval)' },
  ],
};

export function HiringGeneratorPage() {
  const queryClient = useQueryClient();
  const { activeRole, employeeWorkspace } = useAdminAuth();

  const availableOptions = useMemo(
    () => ROLE_OPTIONS_BY_ACTOR[activeRole] || [],
    [activeRole]
  );

  const [selectedIdx, setSelectedIdx] = useState(0);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [regionId, setRegionId] = useState(employeeWorkspace?.regionId || '');
  const [districtId, setDistrictId] = useState(employeeWorkspace?.districtId || '');
  const [justification, setJustification] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdResult, setCreatedResult] = useState(null);

  const selectedOption = availableOptions[selectedIdx] || availableOptions[0] || null;

  const regionsQuery = useQuery({
    queryKey: ['workforce-regions'],
    queryFn: ({ signal }) => adminWorkforceService.listRegions({ signal }),
  });

  const districtsQuery = useQuery({
    queryKey: ['workforce-districts', regionId],
    queryFn: ({ signal }) => adminWorkforceService.listDistricts({ regionId, signal }),
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedOption) return;
    setError('');
    setCreatedResult(null);
    setSubmitting(true);

    try {
      const targetRole = selectedOption.role;
      const scopeLevel =
        targetRole === 'CORE_ADMIN' ? 'GLOBAL' : targetRole === 'REGIONAL_ADMIN' ? 'REGION' : 'DISTRICT';

      if (selectedOption.mode === 'DIRECT') {
        const created = await adminWorkforceService.createEmployeeDirect({
          fullName: fullName.trim(),
          privateEmail: email.trim(),
          targetRole,
          scopeLevel,
          regionId: regionId || undefined,
          districtId: districtId || undefined,
        });
        setCreatedResult({ type: 'DIRECT', data: created });
      } else {
        const req = await adminWorkforceService.createHiringRequest({
          candidateName: fullName.trim(),
          candidateEmail: email.trim(),
          targetRole,
          scopeLevel,
          regionId: regionId || undefined,
          districtId: districtId || undefined,
          justification: justification.trim() || undefined,
        });
        setCreatedResult({ type: 'REQUEST', data: req });
      }

      setFullName('');
      setEmail('');
      setJustification('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['workforce-employees'] }),
        queryClient.invalidateQueries({ queryKey: ['workforce-hiring-requests'] }),
      ]);
    } catch (err) {
      setError(err?.message || 'Hiring action failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (availableOptions.length === 0) {
    return (
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-8 text-center text-xs text-[var(--text-muted)]">
        Your role ({activeRole}) does not have Hiring Generator permissions.
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-2">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#FF5722]/15 text-[#FF5722] flex items-center justify-center">
            <UserPlus className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display font-bold text-xl">People & Workforce — Hiring Generator</h1>
            <p className="text-xs text-[var(--text-muted)]">
              Role-scoped atomic Employee ID allocation and approval-gated staffing requests.
            </p>
          </div>
        </div>
      </div>

      {createdResult?.type === 'DIRECT' && (
        <div className="rounded-3xl bg-emerald-500/10 border border-emerald-500/30 p-6 space-y-3" data-testid="generated-uid-banner">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300 font-bold text-sm">
            <CheckCircle2 className="w-5 h-5" />
            <span>Employee Created & Permanent UID Allocated</span>
          </div>
          <p className="text-xs text-[var(--text-main)]">
            Share this generated Employee ID securely with <strong>{createdResult.data.fullName}</strong>:
          </p>
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-[var(--bg-card)] border border-emerald-500/30 font-mono font-extrabold text-lg text-[#FF5722]">
            <KeyRound className="w-4 h-4" />
            <span>{createdResult.data.generatedEmployeeId || createdResult.data.employeeId}</span>
          </div>
        </div>
      )}

      {createdResult?.type === 'REQUEST' && (
        <div className="rounded-3xl bg-amber-500/10 border border-amber-500/30 p-5 text-xs space-y-1">
          <p className="font-bold text-amber-800 dark:text-amber-300">
            Hiring Request Submitted ({createdResult.data.requestNumber})
          </p>
          <p>
            Awaiting approval from <strong>{createdResult.data.requiredApproverRole}</strong>. Employee ID will be generated upon approval.
          </p>
        </div>
      )}

      {error && (
        <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4 text-xs">
        <div>
          <label htmlFor="hg-role" className="block font-bold text-[var(--text-muted)] mb-1.5">
            Target Role & Authority Path
          </label>
          <select
            id="hg-role"
            value={selectedIdx}
            onChange={(e) => setSelectedIdx(Number(e.target.value))}
            className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] font-semibold"
          >
            {availableOptions.map((opt, idx) => (
              <option key={`${opt.role}-${opt.mode}`} value={idx}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="hg-name" className="block font-bold text-[var(--text-muted)] mb-1.5">
              Full Name
            </label>
            <input
              id="hg-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Employee full name"
              className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
            />
          </div>

          <div>
            <label htmlFor="hg-email" className="block font-bold text-[var(--text-muted)] mb-1.5">
              Private Registered Email (for OTP delivery)
            </label>
            <input
              id="hg-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@wynkie.in"
              className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
            />
          </div>
        </div>

        {selectedOption?.role !== 'CORE_ADMIN' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="hg-region" className="block font-bold text-[var(--text-muted)] mb-1.5">
                Region Assignment
              </label>
              <select
                id="hg-region"
                value={regionId}
                onChange={(e) => {
                  setRegionId(e.target.value);
                  setDistrictId('');
                }}
                className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
              >
                <option value="">Select Region...</option>
                {(regionsQuery.data || []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.regionCode})
                  </option>
                ))}
              </select>
            </div>

            {selectedOption?.role !== 'REGIONAL_ADMIN' && (
              <div>
                <label htmlFor="hg-district" className="block font-bold text-[var(--text-muted)] mb-1.5">
                  District Assignment
                </label>
                <select
                  id="hg-district"
                  value={districtId}
                  onChange={(e) => setDistrictId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                >
                  <option value="">Select District...</option>
                  {(districtsQuery.data || []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.state})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {selectedOption?.mode === 'REQUEST' && (
          <div>
            <label htmlFor="hg-justification" className="block font-bold text-[var(--text-muted)] mb-1.5">
              Business Justification
            </label>
            <textarea
              id="hg-justification"
              rows={2}
              value={justification}
              onChange={(e) => setJustification(e.target.value)}
              placeholder="Explain staffing need for approver review..."
              className="w-full px-3.5 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
            />
          </div>
        )}

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-3 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white font-bold disabled:opacity-50"
          >
            {submitting
              ? 'Processing...'
              : selectedOption?.mode === 'DIRECT'
                ? 'Create Employee & Generate ID'
                : 'Submit Hiring Request'}
          </button>
        </div>
      </form>
    </div>
  );
}
