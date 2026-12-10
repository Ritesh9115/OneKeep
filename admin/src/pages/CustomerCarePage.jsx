import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Headphones, Send, StickyNote, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { adminOperationsService } from '../services/api/adminOperationsService';
import { useAdminAuth } from '../context/AdminAuthContext';

export function CustomerCarePage() {
  const queryClient = useQueryClient();
  const { activeRole, employeeWorkspace } = useAdminAuth();

  const isSupervisorOrAdmin = ['CORE_ADMIN', 'REGIONAL_ADMIN', 'CUSTOMER_CARE_SUPERVISOR'].includes(activeRole);
  const [bucket, setBucket] = useState(isSupervisorOrAdmin ? 'ALL_TEAM' : 'MY_INBOX');
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [replyBody, setReplyBody] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [escalateReason, setEscalateReason] = useState('');
  const [assignAgentId, setAssignAgentId] = useState('');

  const supervisorQuery = useQuery({
    queryKey: ['support-supervisor-dashboard'],
    queryFn: ({ signal }) => adminOperationsService.getSupportSupervisorDashboard({ signal }),
    enabled: isSupervisorOrAdmin,
  });

  const ticketsQuery = useQuery({
    queryKey: ['support-tickets', bucket],
    queryFn: ({ signal }) => adminOperationsService.listTickets({ bucket, limit: 30 }, { signal }),
  });

  const detailQuery = useQuery({
    queryKey: ['support-ticket-detail', selectedTicketId],
    queryFn: ({ signal }) => adminOperationsService.getTicketDetail(selectedTicketId, { signal }),
    enabled: Boolean(selectedTicketId),
  });

  const tickets = ticketsQuery.data?.tickets || [];
  const detail = detailQuery.data;
  const supData = supervisorQuery.data;

  const refreshTicket = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['support-tickets'] }),
      queryClient.invalidateQueries({ queryKey: ['support-ticket-detail', selectedTicketId] }),
      queryClient.invalidateQueries({ queryKey: ['support-supervisor-dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-ops-badges'] }),
    ]);
  };

  const handleReply = async (e) => {
    e.preventDefault();
    if (!selectedTicketId || !replyBody.trim()) return;
    await adminOperationsService.replyToTicket(selectedTicketId, { body: replyBody });
    setReplyBody('');
    await refreshTicket();
  };

  const handleNote = async (e) => {
    e.preventDefault();
    if (!selectedTicketId || !noteBody.trim()) return;
    await adminOperationsService.addTicketNote(selectedTicketId, { note: noteBody });
    setNoteBody('');
    await refreshTicket();
  };

  const handleEscalate = async () => {
    if (!selectedTicketId || !escalateReason.trim()) return;
    await adminOperationsService.escalateTicket(selectedTicketId, {
      targetRole: activeRole === 'CUSTOMER_CARE_AGENT' ? 'CUSTOMER_CARE_SUPERVISOR' : 'REGIONAL_ADMIN',
      reason: escalateReason,
    });
    setEscalateReason('');
    await refreshTicket();
  };

  const handleAssign = async (agentId) => {
    if (!selectedTicketId || !agentId) return;
    await adminOperationsService.assignTicket(selectedTicketId, { agentEmployeeId: agentId });
    await refreshTicket();
  };

  const handleStatus = async (status) => {
    if (!selectedTicketId) return;
    await adminOperationsService.transitionTicketStatus(selectedTicketId, {
      status,
      resolutionSummary: status === 'RESOLVED' ? 'Resolved by Customer Care' : undefined,
    });
    await refreshTicket();
  };

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#FF5722]/15 text-[#FF5722] flex items-center justify-center">
            <Headphones className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display font-bold text-xl">
              {isSupervisorOrAdmin ? 'Customer Care Supervisor Console' : 'Customer Care Agent Inbox'}
            </h1>
            <p className="text-xs text-[var(--text-muted)]">
              Ticket lifecycle, agent replies, internal notes, SLA tracking, and escalations.
            </p>
          </div>
        </div>

        <select
          value={bucket}
          onChange={(e) => setBucket(e.target.value)}
          aria-label="Filter ticket queue"
          className="px-3.5 py-2 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold"
        >
          {!isSupervisorOrAdmin && <option value="MY_INBOX">My Inbox</option>}
          {isSupervisorOrAdmin && <option value="ALL_TEAM">All Team Tickets</option>}
          <option value="UNASSIGNED">Unassigned Queue</option>
          <option value="ESCALATED">Escalated</option>
          {isSupervisorOrAdmin && <option value="REOPENED">Reopened</option>}
          {isSupervisorOrAdmin && <option value="OVERDUE_SLA">Overdue SLA</option>}
        </select>
      </div>

      {isSupervisorOrAdmin && supData?.metrics && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Open Tickets', val: supData.metrics.openCount },
            { label: 'Unassigned', val: supData.metrics.unassignedCount },
            { label: 'Escalated', val: supData.metrics.escalatedCount },
            { label: 'Overdue SLA', val: supData.metrics.overdueCount },
          ].map((m) => (
            <div key={m.label} className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] p-4">
              <p className="text-[11px] font-bold text-[var(--text-muted)]">{m.label}</p>
              <p className="font-display font-bold text-2xl mt-1">{m.val ?? 0}</p>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-2.5">
          <h2 className="font-display font-bold text-base">Tickets ({tickets.length})</h2>
          {tickets.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-10 text-center">No tickets in this queue.</p>
          ) : (
            tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedTicketId(t.id)}
                className={`w-full text-left p-3.5 rounded-2xl border text-xs ${
                  selectedTicketId === t.id ? 'border-[#FF5722] bg-[#FF5722]/10' : 'border-[var(--border-line)] bg-[var(--bg-secondary)]/40'
                }`}
              >
                <div className="flex justify-between font-bold">
                  <span className="font-mono text-[#FF5722]">{t.ticketNumber}</span>
                  <span>{t.status}</span>
                </div>
                <p className="font-bold mt-1">{t.subject}</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {t.priority} • {t.assignedAgent ? `Agent: ${t.assignedAgent.fullName}` : 'Unassigned'}
                </p>
              </button>
            ))
          )}
        </section>

        <section className="lg:col-span-7 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4 text-xs">
          {!selectedTicketId ? (
            <p className="text-[var(--text-muted)] text-center py-16">Select a support ticket to view conversation and actions.</p>
          ) : detailQuery.isLoading ? (
            <div className="h-48 rounded-2xl bg-[var(--bg-secondary)] animate-pulse" />
          ) : detailQuery.isError ? (
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs space-y-2">
              <p className="font-bold">{detailQuery.error?.message || 'Unable to load support ticket.'}</p>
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
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-line)]">
                <div>
                  <h3 className="font-display font-bold text-lg">{detail.subject}</h3>
                  <p className="text-[var(--text-muted)]">
                    {detail.ticketNumber} • {detail.category} • {detail.priority} • Status: <strong>{detail.status}</strong>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!detail.assignedAgentId && employeeWorkspace?.id && (
                    <button
                      type="button"
                      onClick={() => handleAssign(employeeWorkspace.id)}
                      className="px-3 py-1.5 rounded-xl bg-[#FF5722] text-white font-bold"
                    >
                      Claim Ticket
                    </button>
                  )}
                  {detail.status !== 'RESOLVED' && detail.status !== 'CLOSED' && (
                    <button
                      type="button"
                      onClick={() => handleStatus('RESOLVED')}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Resolve</span>
                    </button>
                  )}
                </div>
              </div>

              {isSupervisorOrAdmin && supData?.agentWorkload?.length > 0 && (
                <div className="flex gap-2 items-center">
                  <select
                    value={assignAgentId}
                    onChange={(e) => setAssignAgentId(e.target.value)}
                    className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                  >
                    <option value="">Assign to agent...</option>
                    {supData.agentWorkload.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.fullName} ({a.employeeId}) — {a.activeTicketsCount} active
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => handleAssign(assignAgentId)}
                    className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] font-bold"
                  >
                    Assign
                  </button>
                </div>
              )}

              <p className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50">{detail.description}</p>

              {/* Conversation */}
              <div className="space-y-2 max-h-40 overflow-y-auto">
                {(detail.messages || []).map((m) => (
                  <div key={m.id} className="p-2.5 rounded-xl bg-[var(--bg-secondary)]/40 border border-[var(--border-line)]">
                    <span className="font-bold text-[#FF5722]">{m.senderType}: </span>
                    <span>{m.body}</span>
                  </div>
                ))}
              </div>

              <form onSubmit={handleReply} className="flex gap-2">
                <input
                  type="text"
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder="Write reply to customer/vendor..."
                  className="flex-1 px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                />
                <button type="submit" className="px-4 py-2 rounded-xl bg-[#FF5722] text-white font-bold inline-flex items-center gap-1">
                  <Send className="w-3.5 h-3.5" />
                  <span>Reply</span>
                </button>
              </form>

              <form onSubmit={handleNote} className="flex gap-2">
                <input
                  type="text"
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder="Add internal note (staff only)..."
                  className="flex-1 px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                />
                <button type="submit" className="px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] font-bold inline-flex items-center gap-1">
                  <StickyNote className="w-3.5 h-3.5" />
                  <span>Note</span>
                </button>
              </form>

              <div className="flex gap-2 pt-2 border-t border-[var(--border-line)]">
                <input
                  type="text"
                  value={escalateReason}
                  onChange={(e) => setEscalateReason(e.target.value)}
                  placeholder="Escalation reason..."
                  className="flex-1 px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                />
                <button
                  type="button"
                  onClick={handleEscalate}
                  className="px-3.5 py-1.5 rounded-xl bg-amber-600 text-white font-bold inline-flex items-center gap-1"
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Escalate</span>
                </button>
              </div>
            </>
          ) : null}
        </section>
      </div>
    </div>
  );
}
