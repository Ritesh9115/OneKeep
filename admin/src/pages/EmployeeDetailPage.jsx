import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ShieldCheck, ArrowRightLeft, UserX, UserCheck, AlertCircle } from 'lucide-react';
import { adminWorkforceService } from '../services/api/adminWorkforceService';
import { useAdminAuth } from '../context/AdminAuthContext';

export function EmployeeDetailPage() {
  const { employeeId } = useParams();
  const queryClient = useQueryClient();
  const { isCoreAdmin, isRegionalAdmin } = useAdminAuth();

  const [reason, setReason] = useState('');
  const [transferRole, setTransferRole] = useState('');
  const [transferRegionId, setTransferRegionId] = useState('');
  const [transferDistrictId, setTransferDistrictId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const detailQuery = useQuery({
    queryKey: ['workforce-employee-detail', employeeId],
    queryFn: ({ signal }) => adminWorkforceService.getEmployee(employeeId, { signal }),
    enabled: Boolean(employeeId),
  });

  const regionsQuery = useQuery({
    queryKey: ['workforce-regions'],
    queryFn: ({ signal }) => adminWorkforceService.listRegions({ signal }),
    enabled: isCoreAdmin || isRegionalAdmin,
  });

  const districtsQuery = useQuery({
    queryKey: ['workforce-districts', transferRegionId],
    queryFn: ({ signal }) => adminWorkforceService.listDistricts({ regionId: transferRegionId, signal }),
    enabled: isCoreAdmin || isRegionalAdmin,
  });

  const emp = detailQuery.data;
  const canManage = isCoreAdmin || isRegionalAdmin;

  const handleStatusChange = async (nextStatus) => {
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminWorkforceService.updateEmployeeStatus(employeeId, {
        status: nextStatus,
        reason: reason || `Status updated to ${nextStatus}`,
      });
      setSuccess(`Employee status updated to ${nextStatus}.`);
      await queryClient.invalidateQueries({ queryKey: ['workforce-employee-detail', employeeId] });
      await queryClient.invalidateQueries({ queryKey: ['workforce-employees'] });
    } catch (err) {
      setError(err?.message || 'Unable to update employee status.');
    } finally {
      setBusy(false);
    }
  };

  const handleTransfer = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminWorkforceService.transferEmployee(employeeId, {
        targetRole: transferRole || undefined,
        regionId: transferRegionId || undefined,
        districtId: transferDistrictId || undefined,
        reason,
      });
      setSuccess('Employee assignment updated successfully (Employee ID preserved).');
      setReason('');
      await queryClient.invalidateQueries({ queryKey: ['workforce-employee-detail', employeeId] });
      await queryClient.invalidateQueries({ queryKey: ['workforce-employees'] });
    } catch (err) {
      setError(err?.message || 'Unable to transfer employee.');
    } finally {
      setBusy(false);
    }
  };

  if (detailQuery.isLoading) {
    return <div className="h-64 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] animate-pulse" />;
  }

  if (detailQuery.isError || !emp) {
    return (
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-3">
        <p className="text-xs text-rose-600 font-semibold">{detailQuery.error?.message || 'Employee not found.'}</p>
        <Link to="/workforce/employees" className="text-xs font-bold text-[#FF5722] hover:underline">
          Back to Employee Registry
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4">
        <Link to="/workforce/employees" className="inline-flex items-center gap-1 text-xs font-bold text-[var(--text-muted)] hover:text-[#FF5722]">
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Employee Registry</span>
        </Link>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="font-mono text-sm font-extrabold px-3 py-1 rounded-xl bg-[#FF5722]/15 text-[#FF5722]">
                ID: {emp.employeeId}
              </span>
              <h1 className="font-display font-bold text-2xl">{emp.fullName}</h1>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[var(--bg-secondary)]">
                {emp.status}
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Role: <strong>{emp.primaryRole}</strong> • Department: {emp.department} • Contact: {emp.maskedEmail || 'Private'}
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <ShieldCheck className="w-4 h-4 text-[#FF5722]" />
            <span>MFA Required: {emp.mfaRequired ? 'Yes' : 'No'}</span>
          </div>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {success && (
          <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 text-xs font-semibold">
            {success}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Geographic Assignments & Hierarchy */}
        <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4">
          <h2 className="font-display font-bold text-base">Geographic Assignments & Reporting</h2>
          {emp.reportingManager && (
            <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/50 text-xs">
              <span className="text-[var(--text-muted)]">Reporting Manager: </span>
              <strong>{emp.reportingManager.fullName}</strong> ({emp.reportingManager.employeeId})
            </div>
          )}

          <div className="space-y-2">
            {(emp.assignments || []).map((a) => (
              <div
                key={a.id}
                className={`p-3.5 rounded-2xl border text-xs ${
                  a.isActive ? 'border-[#FF5722]/40 bg-[#FF5722]/5' : 'border-[var(--border-line)] opacity-70'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>{a.roleCode} ({a.scopeLevel})</span>
                  <span>{a.isActive ? 'ACTIVE' : 'HISTORICAL'}</span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  {a.region?.name ? `Region: ${a.region.name}` : 'Global'}
                  {a.district?.name ? ` • District: ${a.district.name}` : ''}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Lifecycle & Transfer Controls */}
        {canManage && emp.employeeId !== '01' && (
          <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4">
            <h2 className="font-display font-bold text-base flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-[#FF5722]" />
              <span>Lifecycle & Transfer Actions</span>
            </h2>

            <form onSubmit={handleTransfer} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={transferRole}
                  onChange={(e) => setTransferRole(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                >
                  <option value="">Keep Role ({emp.primaryRole})</option>
                  {isCoreAdmin && <option value="REGIONAL_ADMIN">REGIONAL_ADMIN</option>}
                  <option value="DISTRICT_ADMIN">DISTRICT_ADMIN</option>
                  <option value="CUSTOMER_CARE_SUPERVISOR">CUSTOMER_CARE_SUPERVISOR</option>
                  <option value="CUSTOMER_CARE_AGENT">CUSTOMER_CARE_AGENT</option>
                  <option value="DELIVERY_PARTNER">DELIVERY_PARTNER</option>
                </select>

                <select
                  value={transferRegionId}
                  onChange={(e) => {
                    setTransferRegionId(e.target.value);
                    setTransferDistrictId('');
                  }}
                  className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                >
                  <option value="">Select Region...</option>
                  {(regionsQuery.data || []).map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>

              <select
                value={transferDistrictId}
                onChange={(e) => setTransferDistrictId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
              >
                <option value="">Select District (if applicable)...</option>
                {(districtsQuery.data || []).map((d) => (
                  <option key={d.id} value={d.id}>{d.name} ({d.state})</option>
                ))}
              </select>

              <input
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason for transfer or status change..."
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
              />

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-[#FF5722] text-white font-bold disabled:opacity-50"
                >
                  Transfer / Reassign
                </button>
                {emp.status !== 'ACTIVE' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleStatusChange('ACTIVE')}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white font-bold inline-flex items-center gap-1"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Activate</span>
                  </button>
                )}
                {emp.status !== 'SUSPENDED' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleStatusChange('SUSPENDED')}
                    className="px-3.5 py-2 rounded-xl bg-amber-500 text-white font-bold"
                  >
                    Suspend
                  </button>
                )}
                {emp.status !== 'TERMINATED' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleStatusChange('TERMINATED')}
                    className="px-3.5 py-2 rounded-xl bg-rose-600 text-white font-bold inline-flex items-center gap-1"
                  >
                    <UserX className="w-3.5 h-3.5" />
                    <span>Terminate</span>
                  </button>
                )}
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
