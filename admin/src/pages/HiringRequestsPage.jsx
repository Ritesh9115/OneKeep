import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardList, CheckCircle2, XCircle, AlertCircle } from 'lucide-react';
import { adminWorkforceService } from '../services/api/adminWorkforceService';
import { useAdminAuth } from '../context/AdminAuthContext';

export function HiringRequestsPage() {
  const queryClient = useQueryClient();
  const { activeRole } = useAdminAuth();
  const [statusFilter, setStatusFilter] = useState('PENDING_APPROVAL');
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const query = useQuery({
    queryKey: ['workforce-hiring-requests', statusFilter],
    queryFn: ({ signal }) => adminWorkforceService.listHiringRequests({ status: statusFilter, signal }),
  });

  const requests = query.data?.requests || [];

  const handleApprove = async (requestId) => {
    setError('');
    setSuccess('');
    setBusyId(requestId);
    try {
      const res = await adminWorkforceService.approveHiringRequest(requestId, { notes: 'Approved' });
      setSuccess(
        `Request approved! Allocated Employee ID: ${res?.employee?.generatedEmployeeId || res?.employee?.employeeId || 'Assigned'}`
      );
      await queryClient.invalidateQueries({ queryKey: ['workforce-hiring-requests'] });
      await queryClient.invalidateQueries({ queryKey: ['workforce-employees'] });
    } catch (err) {
      setError(err?.message || 'Unable to approve hiring request.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (requestId) => {
    setError('');
    setSuccess('');
    setBusyId(requestId);
    try {
      await adminWorkforceService.rejectHiringRequest(requestId, { reason: 'Rejected by authorized approver' });
      setSuccess('Hiring request rejected.');
      await queryClient.invalidateQueries({ queryKey: ['workforce-hiring-requests'] });
    } catch (err) {
      setError(err?.message || 'Unable to reject hiring request.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#FF5722]/15 text-[#FF5722] flex items-center justify-center">
            <ClipboardList className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display font-bold text-xl">Hiring Request Queue</h1>
            <p className="text-xs text-[var(--text-muted)]">
              Approval-gated staffing requests within your authorized hierarchy.
            </p>
          </div>
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter hiring requests"
          className="px-3.5 py-2 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold"
        >
          <option value="PENDING_APPROVAL">Pending Approval</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="">All Requests</option>
        </select>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 text-xs font-semibold">
          {success}
        </div>
      )}

      <div className="space-y-3">
        {query.isLoading ? (
          <div className="h-40 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] animate-pulse" />
        ) : requests.length === 0 ? (
          <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-10 text-center text-xs text-[var(--text-muted)]">
            No hiring requests found in this queue.
          </div>
        ) : (
          requests.map((req) => {
            const canApprove =
              req.status === 'PENDING_APPROVAL' &&
              (activeRole === 'CORE_ADMIN' || activeRole === req.requiredApproverRole);
            return (
              <div
                key={req.id}
                className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-xs font-bold text-[#FF5722]">{req.requestNumber}</span>
                    <span className="font-bold text-sm">{req.candidateName}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[var(--bg-secondary)]">
                      {req.targetRole}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700">
                      {req.status}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    Scope: {req.district?.name || req.region?.name || req.scopeLevel} • Approver: {req.requiredApproverRole}
                    {req.requestedByEmployee ? ` • Requested by ${req.requestedByEmployee.fullName} (${req.requestedByEmployee.employeeId})` : ''}
                  </p>
                  {req.justification && <p className="text-xs text-[var(--text-main)]">{req.justification}</p>}
                </div>

                {canApprove && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => handleApprove(req.id)}
                      className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Approve & Hire</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => handleReject(req.id)}
                      className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
