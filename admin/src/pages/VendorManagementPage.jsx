import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Store, Search, AlertCircle } from 'lucide-react';
import { adminOperationsService } from '../services/api/adminOperationsService';

export function VendorManagementPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [businessType, setBusinessType] = useState('');
  const [selectedVendorId, setSelectedVendorId] = useState(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  const listQuery = useQuery({
    queryKey: ['admin-ops-vendors', search, status, businessType],
    queryFn: ({ signal }) => adminOperationsService.listVendors({ search, status, businessType, limit: 25 }, { signal }),
  });

  const detailQuery = useQuery({
    queryKey: ['admin-ops-vendor-detail', selectedVendorId],
    queryFn: ({ signal }) => adminOperationsService.getVendorDetail(selectedVendorId, { signal }),
    enabled: Boolean(selectedVendorId),
  });

  const vendors = listQuery.data?.vendors || [];
  const detail = detailQuery.data;

  const handleLifecycle = async (action) => {
    if (!selectedVendorId || !reason.trim()) return;
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await adminOperationsService.suspendOrRestoreVendor(selectedVendorId, { action, reason });
      setSuccess(`Vendor ${action === 'SUSPEND' ? 'suspended' : 'restored'} successfully.`);
      setReason('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-ops-vendors'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-ops-vendor-detail', selectedVendorId] }),
      ]);
    } catch (err) {
      setError(err?.message || 'Unable to update vendor lifecycle.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 flex items-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-[#FF5722]/15 text-[#FF5722] flex items-center justify-center">
          <Store className="w-5 h-5" />
        </div>
        <div>
          <h1 className="font-display font-bold text-xl">Vendor Management</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Geographically scoped vendor directory, branches, memberships, audit timeline, and suspension controls.
          </p>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 text-xs font-semibold">{success}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search vendor..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
              />
            </div>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              aria-label="Filter vendor status"
              className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] font-semibold"
            >
              <option value="">All Statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="PENDING_VERIFICATION">PENDING_VERIFICATION</option>
              <option value="CHANGES_REQUESTED">CHANGES_REQUESTED</option>
              <option value="DRAFT">DRAFT</option>
              <option value="SUSPENDED">SUSPENDED</option>
              <option value="REJECTED">REJECTED</option>
            </select>
            <select
              value={businessType}
              onChange={(e) => setBusinessType(e.target.value)}
              aria-label="Filter business vertical"
              className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] font-semibold"
            >
              <option value="">All Verticals</option>
              <option value="RETAIL">RETAIL</option>
              <option value="GROCERY">GROCERY</option>
              <option value="FOOD_BEVERAGE">FOOD_BEVERAGE</option>
              <option value="SERVICES">SERVICES</option>
              <option value="RENTALS">RENTALS</option>
            </select>
          </div>

          <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
            {listQuery.isLoading ? (
              <div className="h-40 rounded-2xl bg-[var(--bg-secondary)] animate-pulse" />
            ) : listQuery.isError ? (
              <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs space-y-2">
                <p className="font-bold">{listQuery.error?.message || 'Unable to load vendors.'}</p>
                <button
                  type="button"
                  onClick={() => listQuery.refetch()}
                  className="px-3 py-1.5 rounded-xl bg-rose-600 text-white font-bold"
                >
                  Retry
                </button>
              </div>
            ) : vendors.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] text-center py-8">No vendors found matching these filters.</p>
            ) : (
              vendors.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setSelectedVendorId(v.id)}
                  className={`w-full text-left p-4 rounded-2xl border text-xs ${
                    selectedVendorId === v.id ? 'border-[#FF5722] bg-[#FF5722]/10' : 'border-[var(--border-line)] bg-[var(--bg-secondary)]/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm">{v.tradeName}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--bg-card)]">{v.status}</span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] mt-1">
                    {v.applicationReference} • {v.businessType} • {v.geography?.districtName || 'Unassigned'} • {v.branchCount} branch(es)
                  </p>
                </button>
              ))
            )}
          </div>
        </section>

        <section className="lg:col-span-6 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4">
          {!selectedVendorId ? (
            <p className="text-xs text-[var(--text-muted)] text-center py-16">Select a vendor to inspect details and lifecycle actions.</p>
          ) : detailQuery.isLoading ? (
            <div className="h-48 rounded-2xl bg-[var(--bg-secondary)] animate-pulse" />
          ) : detailQuery.isError ? (
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs space-y-2">
              <p className="font-bold">{detailQuery.error?.message || 'Unable to load vendor detail.'}</p>
              <button
                type="button"
                onClick={() => detailQuery.refetch()}
                className="px-3 py-1.5 rounded-xl bg-rose-600 text-white font-bold"
              >
                Retry
              </button>
            </div>
          ) : detail ? (
            <>
              <div>
                <h2 className="font-display font-bold text-xl">{detail.tradeName}</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {detail.legalName} • {detail.slug} • {detail.status} / {detail.verificationStatus}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50">
                  <p className="text-[var(--text-muted)]">Geography</p>
                  <p className="font-bold mt-0.5">{detail.geography?.regionName || '—'} / {detail.geography?.districtName || 'Unassigned'}</p>
                </div>
                <div className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50">
                  <p className="text-[var(--text-muted)]">Catalog & Orders</p>
                  <p className="font-bold mt-0.5">{detail._count?.listings ?? 0} listings • {detail._count?.vendorOrders ?? 0} orders</p>
                </div>
              </div>

              <div className="space-y-1.5 text-xs">
                <p className="font-bold text-[var(--text-muted)]">Branches ({detail.branches?.length || 0})</p>
                {(detail.branches || []).map((b) => (
                  <div key={b.id} className="p-2.5 rounded-xl bg-[var(--bg-secondary)]/40 border border-[var(--border-line)]">
                    <strong>{b.name}</strong> — {b.city}, {b.state}
                  </div>
                ))}
              </div>

              <div className="pt-3 border-t border-[var(--border-line)] space-y-2 text-xs">
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Mandatory reason for suspension or restoration..."
                  className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                />
                <div className="flex gap-2">
                  {detail.status !== 'SUSPENDED' && (
                    <button
                      type="button"
                      disabled={busy || !reason.trim()}
                      onClick={() => handleLifecycle('SUSPEND')}
                      className="px-4 py-2 rounded-xl bg-rose-600 text-white font-bold disabled:opacity-50"
                    >
                      Suspend Vendor
                    </button>
                  )}
                  {detail.status === 'SUSPENDED' && (
                    <button
                      type="button"
                      disabled={busy || !reason.trim()}
                      onClick={() => handleLifecycle('RESTORE')}
                      className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold disabled:opacity-50"
                    >
                      Restore Vendor
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : null}
        </section>
      </div>
    </div>
  );
}
