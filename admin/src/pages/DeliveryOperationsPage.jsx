import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Truck, CheckCircle2, XCircle, ShieldCheck, FileText, PauseCircle, Ban } from 'lucide-react';
import { adminIntelligenceService } from '../services/api/adminIntelligenceService';
import { useAdminAuth } from '../context/AdminAuthContext';

export function DeliveryOperationsPage() {
  const { activeRole, employeeWorkspace } = useAdminAuth();
  const queryClient = useQueryClient();
  const [districtIdInput, setDistrictIdInput] = useState(employeeWorkspace?.districtId || '');
  const [selectedAppId, setSelectedAppId] = useState(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [feedback, setFeedback] = useState('');

  const opsQuery = useQuery({
    queryKey: ['admin-delivery-ops'],
    queryFn: ({ signal }) => adminIntelligenceService.getDeliveryOperationsDashboard({ signal }),
  });

  const appsQuery = useQuery({
    queryKey: ['admin-delivery-apps'],
    queryFn: ({ signal }) => adminIntelligenceService.listDeliveryApplications({}, { signal }),
  });

  const detailQuery = useQuery({
    queryKey: ['admin-delivery-app-detail', selectedAppId],
    queryFn: ({ signal }) => adminIntelligenceService.getDeliveryApplicationDetail(selectedAppId, { signal }),
    enabled: Boolean(selectedAppId),
  });

  const invalidateDelivery = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-delivery-apps'] });
    queryClient.invalidateQueries({ queryKey: ['admin-delivery-ops'] });
    if (selectedAppId) {
      queryClient.invalidateQueries({ queryKey: ['admin-delivery-app-detail', selectedAppId] });
    }
  };

  const reviewMutation = useMutation({
    mutationFn: ({ applicationId, action, notes }) =>
      adminIntelligenceService.reviewDeliveryApplication(applicationId, {
        action,
        notes: notes || undefined,
        districtId: districtIdInput || employeeWorkspace?.districtId || undefined,
      }),
    onSuccess: () => {
      setFeedback('Delivery application updated.');
      invalidateDelivery();
    },
    onError: (err) => setFeedback(err?.message || 'Unable to review application.'),
  });

  const docReviewMutation = useMutation({
    mutationFn: ({ applicationId, documentId, reviewStatus, notes }) =>
      adminIntelligenceService.reviewDeliveryDocument(applicationId, documentId, { reviewStatus, notes }),
    onSuccess: () => {
      setFeedback('KYC document status updated.');
      invalidateDelivery();
    },
    onError: (err) => setFeedback(err?.message || 'Unable to review document.'),
  });

  const verificationMutation = useMutation({
    mutationFn: ({ applicationId, payload }) =>
      adminIntelligenceService.updateDeliveryVerification(applicationId, payload),
    onSuccess: () => {
      setFeedback('Verification checks updated.');
      invalidateDelivery();
    },
    onError: (err) => setFeedback(err?.message || 'Unable to update verification.'),
  });

  const activateMutation = useMutation({
    mutationFn: (applicationId) => adminIntelligenceService.activateDeliveryPartner(applicationId),
    onSuccess: () => {
      setFeedback('Delivery partner activated and provisioned atomically.');
      invalidateDelivery();
    },
    onError: (err) => setFeedback(err?.message || 'Unable to activate partner — verify all 7 gates.'),
  });

  const statusMutation = useMutation({
    mutationFn: ({ userId, activationStatus, reason }) =>
      adminIntelligenceService.updatePartnerActivationStatus(userId, { activationStatus, reason }),
    onSuccess: () => {
      setFeedback('Partner activation status updated.');
      invalidateDelivery();
    },
    onError: (err) => setFeedback(err?.message || 'Unable to update partner status.'),
  });

  const summary = opsQuery.data?.summary || {};
  const tasks = opsQuery.data?.recentTasks || [];
  const applications = appsQuery.data?.applications || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold font-['Outfit'] flex items-center gap-2">
          <Truck className="w-6 h-6 text-[#FF5722]" />
          <span>Delivery Workforce &amp; Operations</span>
        </h1>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          Delivery partner applications (originating from wynkie.in), district assignment, and live assignment pipeline.
        </p>
      </div>

      {feedback && (
        <div className="p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs font-semibold">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          ['Unassigned', summary.unassigned ?? 0],
          ['Assigned', summary.assigned ?? 0],
          ['Picked Up', summary.pickedUp ?? 0],
          ['In Transit', summary.inTransit ?? 0],
          ['Failed', summary.failed ?? 0],
          ['Delivered', summary.delivered ?? 0],
          ['Active Partners', summary.activePartners ?? 0],
        ].map(([label, val]) => (
          <div key={label} className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)]">
            <span className="text-[11px] font-bold text-[var(--text-muted)] block">{label}</span>
            <span className="text-lg font-extrabold mt-1 block">{val}</span>
          </div>
        ))}
      </div>

      <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold font-['Outfit']">Delivery Partner Applications</h2>
          {activeRole !== 'DISTRICT_ADMIN' && (
            <input
              type="text"
              value={districtIdInput}
              onChange={(e) => setDistrictIdInput(e.target.value)}
              placeholder="Target District UUID for approval"
              className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs w-64"
            />
          )}
        </div>
        {applications.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No delivery partner applications found.</p>
        ) : (
          <div className="space-y-2">
            {applications.map((app) => (
              <div key={app.id} className="p-3 rounded-xl bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold">{app.fullName} ({app.applicationNumber})</div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {app.city} · {app.vehicleType} · {app.availabilityType} · Status: <strong>{app.status}</strong>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedAppId(app.id)}
                    className="px-2.5 py-1 rounded-lg border border-[var(--border-line)] bg-[var(--bg-card)] font-bold text-[11px]"
                  >
                    Inspect KYC
                  </button>
                  {['SUBMITTED', 'UNDER_REVIEW', 'PENDING'].includes(app.status) && (
                    <>
                      <button
                        type="button"
                        onClick={() => reviewMutation.mutate({ applicationId: app.id, action: 'APPROVE', notes: reviewNotes })}
                        className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[11px] flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => reviewMutation.mutate({ applicationId: app.id, action: 'REQUEST_CHANGES', notes: reviewNotes || 'Please update KYC details' })}
                        className="px-3 py-1 rounded-lg bg-amber-600 text-white font-bold text-[11px]"
                      >
                        Request Changes
                      </button>
                      <button
                        type="button"
                        onClick={() => reviewMutation.mutate({ applicationId: app.id, action: 'REJECT', notes: reviewNotes })}
                        className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold text-[11px] flex items-center gap-1"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {selectedAppId && detailQuery.data?.application && (
        <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold font-['Outfit'] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#FF5722]" />
                <span>KYC Review: {detailQuery.data.application.fullName} ({detailQuery.data.application.applicationNumber})</span>
              </h2>
              <p className="text-[11px] text-[var(--text-muted)]">
                PAN: {detailQuery.data.application.panMasked || '—'} · Bank: {detailQuery.data.application.bankAccountMasked || '—'} · IFSC: {detailQuery.data.application.ifscCode || '—'} · Vehicle: {detailQuery.data.application.vehicleCategory}
              </p>
            </div>
            <button type="button" onClick={() => setSelectedAppId(null)} className="text-xs font-bold text-[var(--text-muted)]">Close</button>
          </div>

          <input
            type="text"
            value={reviewNotes}
            onChange={(e) => setReviewNotes(e.target.value)}
            placeholder="Review / suspension notes (AAL2 MFA required for decisions)"
            className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
          />

          <div className="space-y-2">
            <h3 className="text-xs font-bold flex items-center gap-1"><FileText className="w-3.5 h-3.5" /> Documents</h3>
            {(detailQuery.data.documents || []).map((doc) => (
              <div key={doc.id} className="p-2.5 rounded-xl bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-2 text-xs">
                <span><strong>{doc.documentType}</strong> · {doc.reviewStatus} {doc.expiresAt ? `· Exp ${String(doc.expiresAt).slice(0, 10)}` : ''}</span>
                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={() => docReviewMutation.mutate({ applicationId: selectedAppId, documentId: doc.id, reviewStatus: 'VERIFIED', notes: reviewNotes })} className="px-2 py-1 rounded bg-emerald-600 text-white font-bold text-[10px]">Verify</button>
                  <button type="button" onClick={() => docReviewMutation.mutate({ applicationId: selectedAppId, documentId: doc.id, reviewStatus: 'CHANGES_REQUESTED', notes: reviewNotes })} className="px-2 py-1 rounded bg-amber-600 text-white font-bold text-[10px]">Changes</button>
                  <button type="button" onClick={() => docReviewMutation.mutate({ applicationId: selectedAppId, documentId: doc.id, reviewStatus: 'REJECTED', notes: reviewNotes })} className="px-2 py-1 rounded bg-rose-600 text-white font-bold text-[10px]">Reject</button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button type="button" onClick={() => verificationMutation.mutate({ applicationId: selectedAppId, payload: { bankVerificationStatus: 'VERIFIED' } })} className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] font-bold">Verify Bank</button>
            <button type="button" onClick={() => verificationMutation.mutate({ applicationId: selectedAppId, payload: { backgroundCheckStatus: 'PASSED' } })} className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] font-bold">Mark BG Passed</button>
            <button type="button" onClick={() => activateMutation.mutate(selectedAppId)} className="px-3 py-1.5 rounded-xl bg-[#FF5722] text-white font-bold">Activate Partner</button>
            {detailQuery.data.partnerProfile && (
              <>
                <button type="button" onClick={() => statusMutation.mutate({ userId: detailQuery.data.application.userId, activationStatus: 'PAUSED', reason: reviewNotes || 'Paused by Admin' })} className="px-3 py-1.5 rounded-xl bg-amber-600 text-white font-bold flex items-center gap-1"><PauseCircle className="w-3.5 h-3.5" /> Pause</button>
                <button type="button" onClick={() => statusMutation.mutate({ userId: detailQuery.data.application.userId, activationStatus: 'SUSPENDED', reason: reviewNotes || 'Suspended by Admin' })} className="px-3 py-1.5 rounded-xl bg-rose-600 text-white font-bold flex items-center gap-1"><Ban className="w-3.5 h-3.5" /> Suspend</button>
              </>
            )}
          </div>

          {detailQuery.data.activationReadiness?.failedGates?.length > 0 && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px]">
              <strong>Blocked Activation Gates:</strong> {detailQuery.data.activationReadiness.failedGates.join(', ')}
            </div>
          )}
        </div>
      )}

      <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-3">
        <h2 className="text-sm font-extrabold font-['Outfit']">Recent Delivery Assignments</h2>
        {tasks.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No delivery tasks in your geographic scope.</p>
        ) : (
          <div className="space-y-2">
            {tasks.map((t) => (
              <div key={t.id} className="p-3 rounded-xl bg-[var(--bg-secondary)] flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold">{t.taskNumber || t.id.slice(0, 8)}</span>
                  <span className="ml-2 text-[var(--text-muted)]">{t.branch?.name} ({t.branch?.city})</span>
                </div>
                <span className="font-bold text-[#FF5722]">{t.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
