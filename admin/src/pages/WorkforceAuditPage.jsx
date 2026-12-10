import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { adminWorkforceService } from '../services/api/adminWorkforceService';

export function WorkforceAuditPage() {
  const query = useQuery({
    queryKey: ['workforce-audit-logs'],
    queryFn: ({ signal }) => adminWorkforceService.listAuditLogs({ limit: 50, signal }),
  });

  const logs = query.data?.logs || [];

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 flex items-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-[#FF5722]/15 text-[#FF5722] flex items-center justify-center">
          <ShieldCheck className="w-5 h-5" />
        </div>
        <div>
          <h1 className="font-display font-bold text-xl">Workforce & Security Audit Trail</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Immutable audit events for employee creation, UID allocation, transfers, hiring approvals, and logins.
          </p>
        </div>
      </div>

      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-2">
        {query.isLoading ? (
          <div className="h-40 rounded-2xl bg-[var(--bg-secondary)] animate-pulse" />
        ) : logs.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)] text-center py-8">No audit logs recorded yet.</p>
        ) : (
          logs.map((evt) => (
            <div
              key={evt.id}
              className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/40 border border-[var(--border-line)] text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div>
                <span className="font-bold text-[#FF5722]">{evt.action}</span>
                <span className="text-[var(--text-muted)]">
                  {' '}• {evt.actorRole} • {evt.actorUser?.displayName || evt.actorUserId || 'System'}
                </span>
              </div>
              <span className="text-[11px] text-[var(--text-muted)]">
                {new Date(evt.createdAt).toLocaleString()}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
