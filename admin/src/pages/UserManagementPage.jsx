import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Users, Search } from 'lucide-react';
import { adminOperationsService } from '../services/api/adminOperationsService';
import { useAdminAuth } from '../context/AdminAuthContext';

export function UserManagementPage() {
  const queryClient = useQueryClient();
  const { isCoreAdmin } = useAdminAuth();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');

  const listQuery = useQuery({
    queryKey: ['admin-ops-users', search, status],
    queryFn: ({ signal }) => adminOperationsService.listUsers({ search, status, limit: 25 }, { signal }),
  });

  const detailQuery = useQuery({
    queryKey: ['admin-ops-user-detail', selectedUserId],
    queryFn: ({ signal }) => adminOperationsService.getUserDetail(selectedUserId, { signal }),
    enabled: Boolean(selectedUserId),
  });

  const users = listQuery.data?.users || [];
  const detail = detailQuery.data;

  const handleStatus = async (action) => {
    if (!selectedUserId || !reason.trim()) return;
    await adminOperationsService.updateUserStatus(selectedUserId, { action, reason });
    setReason('');
    setMsg(`Account ${action === 'SUSPEND' ? 'suspended' : 'reinstated'}.`);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-ops-users'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-ops-user-detail', selectedUserId] }),
    ]);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 flex items-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-[#FF5722]/15 text-[#FF5722] flex items-center justify-center">
          <Users className="w-5 h-5" />
        </div>
        <div>
          <h1 className="font-display font-bold text-xl">Users & Customers</h1>
          <p className="text-xs text-[var(--text-muted)]">Canonical user accounts, Shop/Vendor associations, orders, and session overview.</p>
        </div>
      </div>

      {msg && <div className="p-3 rounded-2xl bg-emerald-500/10 text-emerald-700 text-xs font-semibold">{msg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-4">
          <div className="flex gap-2 text-xs">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email, or phone..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
              />
            </div>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] font-semibold"
            >
              <option value="">All</option>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
            </select>
          </div>

          <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
            {users.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => setSelectedUserId(u.id)}
                className={`w-full text-left p-3.5 rounded-2xl border text-xs ${
                  selectedUserId === u.id ? 'border-[#FF5722] bg-[#FF5722]/10' : 'border-[var(--border-line)] bg-[var(--bg-secondary)]/40'
                }`}
              >
                <div className="flex justify-between font-bold">
                  <span>{u.displayName || u.email || 'Unnamed User'}</span>
                  <span>{u.isSuspended ? 'SUSPENDED' : 'ACTIVE'}</span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                  Orders: {u._count?.customerOrders ?? 0} • Vendors: {u._count?.vendorMemberships ?? 0}
                </p>
              </button>
            ))}
          </div>
        </section>

        <section className="lg:col-span-6 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4">
          {!selectedUserId ? (
            <p className="text-xs text-[var(--text-muted)] text-center py-16">Select a user to view profile, orders, and tickets.</p>
          ) : detailQuery.isLoading ? (
            <div className="space-y-3 animate-pulse py-6">
              <div className="h-5 w-48 rounded bg-[var(--bg-secondary)]" />
              <div className="h-3 w-64 rounded bg-[var(--bg-secondary)]" />
              <div className="h-20 rounded-2xl bg-[var(--bg-secondary)]" />
            </div>
          ) : detailQuery.isError ? (
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs space-y-2">
              <p className="font-bold">{detailQuery.error?.message || 'Unable to load user profile.'}</p>
              <button
                type="button"
                onClick={() => detailQuery.refetch()}
                className="px-3 py-1.5 rounded-xl bg-rose-600 text-white font-bold"
              >
                Retry
              </button>
            </div>
          ) : detail ? (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-display font-bold text-lg">{detail.displayName || detail.email || 'Unnamed User'}</h2>
                  <p className="text-[var(--text-muted)]">
                    {detail.email || 'No email'}{detail.phoneNumber ? ` • ${detail.phoneNumber}` : ''}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    ID: {detail.id} • Active Sessions: {detail.authSessions?.length || 0}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                    detail.isSuspended ? 'bg-rose-500/15 text-rose-600' : 'bg-emerald-500/15 text-emerald-700'
                  }`}
                >
                  {detail.isSuspended ? 'SUSPENDED' : 'ACTIVE'}
                </span>
              </div>

              <div className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50 space-y-1">
                <p className="font-bold">Vendor Associations ({detail.vendorMemberships?.length || 0})</p>
                {(detail.vendorMemberships || []).length === 0 ? (
                  <p className="text-[var(--text-muted)]">No vendor stores linked.</p>
                ) : (
                  (detail.vendorMemberships || []).map((m) => (
                    <p key={m.id} className="text-[var(--text-muted)]">
                      {m.vendor?.tradeName} ({m.vendorRole?.roleCode}) — {m.vendor?.status}
                    </p>
                  ))
                )}
              </div>

              <div className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50 space-y-1">
                <p className="font-bold">Recent Orders ({detail.customerOrders?.length || 0})</p>
                {(detail.customerOrders || []).length === 0 ? (
                  <p className="text-[var(--text-muted)]">No customer orders yet.</p>
                ) : (
                  (detail.customerOrders || []).slice(0, 5).map((o) => (
                    <p key={o.id} className="text-[var(--text-muted)] flex justify-between gap-2">
                      <span>{o.orderNumber} — {o.status || o.orderStatus}</span>
                      <span className="font-semibold text-[var(--text-main)]">₹{Number(o.grandTotal ?? o.totalAmount ?? 0).toFixed(2)}</span>
                    </p>
                  ))
                )}
              </div>

              <div className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50 space-y-1">
                <p className="font-bold">Support Tickets ({detail.supportTicketsRequested?.length || 0})</p>
                {(detail.supportTicketsRequested || []).length === 0 ? (
                  <p className="text-[var(--text-muted)]">No support tickets.</p>
                ) : (
                  (detail.supportTicketsRequested || []).slice(0, 5).map((t) => (
                    <p key={t.id} className="text-[var(--text-muted)]">
                      {t.ticketNumber}: {t.subject} ({t.status})
                    </p>
                  ))
                )}
              </div>

              {isCoreAdmin && (
                <div className="pt-2 border-t border-[var(--border-line)] space-y-2">
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Reason for suspend/reinstate..."
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                  />
                  {detail.isSuspended ? (
                    <button type="button" onClick={() => handleStatus('REINSTATE')} className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold">
                      Reinstate Account
                    </button>
                  ) : (
                    <button type="button" onClick={() => handleStatus('SUSPEND')} className="px-4 py-2 rounded-xl bg-rose-600 text-white font-bold">
                      Suspend Account
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
