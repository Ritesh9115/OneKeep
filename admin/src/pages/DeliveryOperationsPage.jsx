import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Truck, CheckCircle2, XCircle, ShieldCheck, FileText, PauseCircle, Ban, Route, Navigation, RefreshCw } from 'lucide-react';
import { adminIntelligenceService } from '../services/api/adminIntelligenceService';
import { useAdminAuth } from '../context/AdminAuthContext';

export function DeliveryOperationsPage() {
  const { activeRole, employeeWorkspace } = useAdminAuth();
  const queryClient = useQueryClient();
  const [districtIdInput, setDistrictIdInput] = useState(employeeWorkspace?.districtId || '');
  const [selectedAppId, setSelectedAppId] = useState(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [feedback, setFeedback] = useState('');
  const [smartPreview, setSmartPreview] = useState(null);
  const [smartDispatchError, setSmartDispatchError] = useState('');
  const [selectedPartnersByBranch, setSelectedPartnersByBranch] = useState({});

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

  const fleetQuery = useQuery({
    queryKey: ['admin-delivery-fleet'],
    queryFn: ({ signal }) => adminIntelligenceService.getDeliveryFleetTelemetry({ signal }),
    refetchInterval: 20000,
  });

  const incidentsQuery = useQuery({
    queryKey: ['admin-delivery-safety-incidents'],
    queryFn: ({ signal }) => adminIntelligenceService.listSafetyIncidents({}, { signal }),
    refetchInterval: 20000,
  });

  const supportTicketsQuery = useQuery({
    queryKey: ['admin-delivery-support-tickets'],
    queryFn: ({ signal }) => adminIntelligenceService.listDeliverySupportTickets({}, { signal }),
    refetchInterval: 30000,
  });

  const ticketStatusMutation = useMutation({
    mutationFn: ({ ticketId, status, resolutionSummary }) =>
      adminIntelligenceService.updateDeliverySupportTicketStatus(ticketId, { status, resolutionSummary }),
    onSuccess: () => {
      setFeedback('Support ticket status updated.');
      queryClient.invalidateQueries({ queryKey: ['admin-delivery-support-tickets'] });
    },
    onError: (err) => setFeedback(err?.message || 'Unable to update support ticket.'),
  });

  const incidentStatusMutation = useMutation({
    mutationFn: ({ incidentId, status, resolutionNotes }) =>
      adminIntelligenceService.updateSafetyIncidentStatus(incidentId, { status, resolutionNotes }),
    onSuccess: () => {
      setFeedback('Safety incident status updated.');
      queryClient.invalidateQueries({ queryKey: ['admin-delivery-safety-incidents'] });
    },
    onError: (err) => setFeedback(err?.message || 'Unable to update safety incident (AAL2 MFA required).'),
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

  const previewBatchesMutation = useMutation({
    mutationFn: () =>
      adminIntelligenceService.previewSmartBatches({
        districtId: districtIdInput || employeeWorkspace?.districtId || undefined,
      }),
    onSuccess: (data) => {
      setSmartDispatchError('');
      setSmartPreview(data || { batches: [], excludedTasks: [] });
    },
    onError: (err) => {
      setSmartDispatchError(err?.message || 'Routing provider unavailable or unable to preview batches.');
    },
  });

  const confirmBatchMutation = useMutation({
    mutationFn: ({ batch, partnerId }) => {
      const idempotencyKey = `admin-batch-${batch.branchId.slice(0, 8)}-${batch.planHash?.slice(0, 12) || Date.now()}-${partnerId.slice(0, 8)}`;
      return adminIntelligenceService.confirmSmartBatch({
        idempotencyKey,
        partnerId,
        plan: {
          branchId: batch.branchId,
          districtId: batch.districtId || undefined,
          deliveryType: batch.deliveryType,
          routingProvider: batch.routingProvider,
          routingProfile: batch.routingProfile,
          routingVersion: batch.routingVersion,
          h3Resolution: batch.h3Resolution,
          totalDistanceMeters: batch.totalDistanceMeters,
          totalDurationSeconds: batch.totalDurationSeconds,
          individualDistanceMeters: batch.individualDistanceMeters,
          individualDurationSeconds: batch.individualDurationSeconds,
          savingsDistanceMeters: batch.savingsDistanceMeters,
          savingsDurationSeconds: batch.savingsDurationSeconds,
          routeGeometry: batch.routeGeometry || null,
          solver: batch.solver,
          planHash: batch.planHash,
          stops: batch.stops,
        },
      });
    },
    onSuccess: (res) => {
      setSmartDispatchError('');
      setFeedback(`Batch ${res?.batch?.batchNumber || ''} confirmed and assigned.`);
      invalidateDelivery();
      previewBatchesMutation.mutate();
    },
    onError: (err) => {
      setSmartDispatchError(err?.message || 'Batch confirmation conflict or stale GPS.');
    },
  });

  function renderRoutePolyline(geometry) {
    const coords = geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return null;
    const lngs = coords.map((c) => c[0]);
    const lats = coords.map((c) => c[1]);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const spanLng = maxLng - minLng || 0.001;
    const spanLat = maxLat - minLat || 0.001;
    const points = coords
      .map(([lng, lat]) => {
        const x = 10 + ((lng - minLng) / spanLng) * 180;
        const y = 70 - ((lat - minLat) / spanLat) * 60;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    return (
      <svg viewBox="0 0 200 80" className="w-full h-24 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-line)]">
        <polyline fill="none" stroke="#FF5722" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" points={points} />
      </svg>
    );
  }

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

      <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-extrabold font-['Outfit'] flex items-center gap-2">
              <Route className="w-4 h-4 text-[#FF5722]" />
              <span>Smart Dispatch &amp; Route Optimization</span>
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              Groups READY_FOR_PICKUP WYNKIE fleet orders per branch, optimizes stop sequence via OSRM, and recommends verified online partners with fresh GPS.
            </p>
          </div>
          <button
            type="button"
            onClick={() => previewBatchesMutation.mutate()}
            disabled={previewBatchesMutation.isPending}
            className="px-3 py-1.5 rounded-xl bg-[#FF5722] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${previewBatchesMutation.isPending ? 'animate-spin' : ''}`} />
            <span>{previewBatchesMutation.isPending ? 'Computing Routes...' : 'Preview Smart Batches'}</span>
          </button>
        </div>

        {smartDispatchError && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-semibold text-rose-500">
            {smartDispatchError}
          </div>
        )}

        {smartPreview && (smartPreview.batches || []).length === 0 && (
          <p className="text-xs text-[var(--text-muted)]">
            {smartPreview.message || 'No eligible WYNKIE_FLEET READY_FOR_PICKUP tasks available for batching.'}
          </p>
        )}

        {(smartPreview?.batches || []).map((batch) => {
          const defaultPartnerId = batch.recommendedPartners?.[0]?.partnerId || '';
          const chosenPartnerId = selectedPartnersByBranch[batch.branchId] || defaultPartnerId;
          return (
            <div key={`${batch.branchId}-${batch.deliveryType}`} className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-extrabold">{batch.branchName || batch.branchId} · {batch.deliveryType} ({batch.stopCount} orders)</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Road Distance: {(batch.totalDistanceMeters / 1000).toFixed(2)} km · Est. Duration: {Math.round(batch.totalDurationSeconds / 60)} min
                    {batch.savingsDistanceMeters > 0 ? ` · Saves ${(batch.savingsDistanceMeters / 1000).toFixed(2)} km vs individual` : ''}
                  </p>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#FF5722]/15 text-[#FF5722]">
                  {batch.routingProvider?.toUpperCase()} · {batch.solver}
                </span>
              </div>

              {renderRoutePolyline(batch.routeGeometry)}

              <div className="space-y-1">
                {batch.stops.map((s) => (
                  <div key={s.taskId} className="text-[11px] flex items-center justify-between bg-[var(--bg-card)] px-2.5 py-1.5 rounded-lg">
                    <span><strong>Stop #{s.stopSequence}</strong> · {s.taskNumber} ({s.dropSummary?.city || 'Drop'} {s.dropSummary?.postalCode || ''})</span>
                    <span className="text-[var(--text-muted)]">{(s.legDistanceMeters / 1000).toFixed(2)} km · {Math.round(s.legDurationSeconds / 60)} min</span>
                  </div>
                ))}
              </div>

              {batch.recommendedPartners?.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <select
                    value={chosenPartnerId}
                    onChange={(e) => setSelectedPartnersByBranch((prev) => ({ ...prev, [batch.branchId]: e.target.value }))}
                    className="flex-1 min-w-[220px] px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs"
                  >
                    {batch.recommendedPartners.map((p) => (
                      <option key={p.partnerId} value={p.partnerId}>
                        {p.displayName} ({p.vehicleCategory}) · {p.pickupDistanceKm} km to pickup · GPS {p.gpsAgeSeconds}s ago · Cap {p.remainingCapacity}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!chosenPartnerId || confirmBatchMutation.isPending}
                    onClick={() => confirmBatchMutation.mutate({ batch, partnerId: chosenPartnerId })}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1 disabled:opacity-60"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Confirm &amp; Assign Batch</span>
                  </button>
                </div>
              ) : (
                <p className="text-[11px] font-semibold text-amber-500">
                  No eligible online partners with fresh GPS available near this pickup branch.
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold font-['Outfit']">Live Fleet Monitoring ({fleetQuery.data?.scope || activeRole})</h2>
          <span className="text-[11px] text-[var(--text-muted)]">
            Online: {fleetQuery.data?.summary?.onlineCount ?? 0} · Live GPS: {fleetQuery.data?.summary?.liveGpsCount ?? 0}
          </span>
        </div>
        {(fleetQuery.data?.partners || []).length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No active delivery partners in your authorized geographic scope.</p>
        ) : (
          <div className="space-y-2">
            {(fleetQuery.data?.partners || []).map((p) => (
              <div key={p.userId} className="p-3 rounded-xl bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold">{p.displayName}</span>
                  <span className="ml-2 text-[var(--text-muted)]">{p.vehicleCategory} · {p.district?.name || 'Unassigned'}</span>
                  {p.activeBatch && <span className="ml-2 text-[#FF5722] font-bold">Batch {p.activeBatch.batchNumber}</span>}
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <span className={`px-2 py-0.5 rounded-full font-bold ${p.isOnline ? 'bg-emerald-500/15 text-emerald-600' : 'bg-zinc-500/15 text-zinc-500'}`}>
                    {p.isOnline ? 'ONLINE' : 'OFFLINE'}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full font-bold ${p.gpsStatus === 'LIVE' ? 'bg-emerald-500/15 text-emerald-600' : 'bg-amber-500/15 text-amber-600'}`}>
                    GPS {p.gpsStatus}{p.gpsAgeSeconds != null ? ` (${p.gpsAgeSeconds}s)` : ''}
                  </span>
                  <span className="text-[var(--text-muted)]">Tasks: {p.activeTaskCount}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold font-['Outfit']">Safety &amp; SOS Incident Queue</h2>
          <span className="text-[11px] text-[var(--text-muted)]">
            Active: {(incidentsQuery.data?.incidents || []).filter((i) => ['OPEN', 'ACKNOWLEDGED', 'ESCALATED'].includes(i.status)).length}
          </span>
        </div>
        {(incidentsQuery.data?.incidents || []).length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No delivery safety or SOS incidents in your geographic scope.</p>
        ) : (
          <div className="space-y-2">
            {(incidentsQuery.data?.incidents || []).map((inc) => (
              <div key={inc.id} className="p-3 rounded-xl bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold text-rose-500">{inc.incidentNumber}</span>
                  <span className="ml-2 font-semibold">{inc.incidentType} · {inc.severity}</span>
                  <span className="ml-2 text-[var(--text-muted)]">{inc.status}</span>
                  {inc.description && <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{inc.description}</p>}
                </div>
                <div className="flex items-center gap-1.5">
                  {inc.status === 'OPEN' && (
                    <button
                      type="button"
                      onClick={() => incidentStatusMutation.mutate({ incidentId: inc.id, status: 'ACKNOWLEDGED' })}
                      className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-bold text-[11px]"
                    >
                      Acknowledge
                    </button>
                  )}
                  {['OPEN', 'ACKNOWLEDGED', 'ESCALATED'].includes(inc.status) && (
                    <button
                      type="button"
                      onClick={() => incidentStatusMutation.mutate({ incidentId: inc.id, status: 'RESOLVED', resolutionNotes: 'Resolved by Admin Operations' })}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[11px]"
                    >
                      Resolve
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-extrabold font-['Outfit']">Delivery Support Ticket Inbox</h2>
          <span className="text-[11px] text-[var(--text-muted)]">
            Open: {(supportTicketsQuery.data?.tickets || []).filter((t) => ['OPEN', 'IN_PROGRESS', 'REOPENED'].includes(t.status)).length}
          </span>
        </div>
        {(supportTicketsQuery.data?.tickets || []).length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No delivery support tickets in your authorized geographic scope.</p>
        ) : (
          <div className="space-y-2">
            {(supportTicketsQuery.data?.tickets || []).map((tk) => (
              <div key={tk.id} className="p-3 rounded-xl bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold text-[#FF5722]">{tk.ticketNumber}</span>
                  <span className="ml-2 font-semibold">{tk.subject}</span>
                  <span className="ml-2 text-[var(--text-muted)]">{tk.priority} · {tk.status}</span>
                  {tk.district?.name && <span className="ml-2 text-[var(--text-muted)]">({tk.district.name})</span>}
                </div>
                <div className="flex items-center gap-1.5">
                  {tk.status === 'OPEN' && (
                    <button
                      type="button"
                      onClick={() => ticketStatusMutation.mutate({ ticketId: tk.id, status: 'IN_PROGRESS' })}
                      className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-bold text-[11px]"
                    >
                      Start Review
                    </button>
                  )}
                  {['OPEN', 'IN_PROGRESS', 'REOPENED'].includes(tk.status) && (
                    <button
                      type="button"
                      onClick={() => ticketStatusMutation.mutate({ ticketId: tk.id, status: 'RESOLVED', resolutionSummary: 'Resolved by Support Operations' })}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[11px]"
                    >
                      Resolve
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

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
