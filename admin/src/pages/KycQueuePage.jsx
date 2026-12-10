import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Eye,
  AlertTriangle,
  Search,
  RefreshCw,
  LogOut,
  Store,
  Clock,
} from 'lucide-react';
import { useAdminAuth } from '../context/AdminAuthContext';
import { adminKycService } from '../services/api/adminKycService';
import { Logo } from '../components/Logo';

export function KycQueuePage() {
  const queryClient = useQueryClient();
  const { user, isCoreAdmin, hasAal2Mfa, logout } = useAdminAuth();

  const [selectedVendorId, setSelectedVendorId] = useState(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [reviewNotes, setReviewNotes] = useState({});
  const [changesReason, setChangesReason] = useState('');
  const [requestedFields, setRequestedFields] = useState([]);
  const [requestedDocumentTypes, setRequestedDocumentTypes] = useState([]);
  const [rejectReason, setRejectReason] = useState('');
  const [showChangesForm, setShowChangesForm] = useState(false);
  const [showRejectForm, setShowRejectForm] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [previewDocUrl, setPreviewDocUrl] = useState(null);

  const queueQuery = useQuery({
    queryKey: ['admin-kyc-applications', statusFilter, search],
    queryFn: ({ signal }) =>
      adminKycService.listApplications({
        verificationStatus: statusFilter || undefined,
        search: search || undefined,
        signal,
      }),
    enabled: isCoreAdmin,
  });

  const detailQuery = useQuery({
    queryKey: ['admin-kyc-detail', selectedVendorId],
    queryFn: ({ signal }) => adminKycService.getApplicationDetail(selectedVendorId, { signal }),
    enabled: Boolean(isCoreAdmin && selectedVendorId),
  });

  const evalQuery = useQuery({
    queryKey: ['admin-kyc-eval', selectedVendorId],
    queryFn: ({ signal }) => adminKycService.evaluateVendor(selectedVendorId, { signal }),
    enabled: Boolean(isCoreAdmin && selectedVendorId),
  });

  if (!isCoreAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-main)] px-4">
        <div className="max-w-md w-full rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-8 text-center space-y-4">
          <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
          <h1 className="font-display font-bold text-xl">CORE_ADMIN Access Required</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Your account does not hold the CORE_ADMIN platform role required to review KYC applications.
          </p>
          <button
            type="button"
            onClick={logout}
            className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const applications = Array.isArray(queueQuery.data?.applications)
    ? queueQuery.data.applications
    : Array.isArray(queueQuery.data)
      ? queueQuery.data
      : [];
  const summary = queueQuery.data?.summary || null;
  const detail = detailQuery.data;
  const evaluation = evalQuery.data;

  const refreshSelected = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-kyc-detail', selectedVendorId] }),
      queryClient.invalidateQueries({ queryKey: ['admin-kyc-eval', selectedVendorId] }),
      queryClient.invalidateQueries({ queryKey: ['admin-kyc-applications'] }),
    ]);
  };

  const handleReviewDocument = async (documentId, decision) => {
    setActionError('');
    setActionSuccess('');
    setBusyId(documentId);
    try {
      const note = reviewNotes[documentId] || '';
      await adminKycService.reviewDocument(documentId, {
        decision,
        reason: decision === 'REJECTED' ? note || 'Document rejected by compliance admin' : undefined,
        notes: note || undefined,
      });
      setActionSuccess(`Document marked as ${decision}.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-kyc-detail', selectedVendorId] }),
        queryClient.invalidateQueries({ queryKey: ['admin-kyc-eval', selectedVendorId] }),
        queryClient.invalidateQueries({ queryKey: ['admin-kyc-applications'] }),
      ]);
    } catch (err) {
      setActionError(err?.message || 'Document review action failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleActivateVendor = async () => {
    if (!selectedVendorId) return;
    setActionError('');
    setActionSuccess('');
    setBusyId('activate');
    try {
      await adminKycService.approveApplication(selectedVendorId, {
        notes: 'KYC compliance verified and approved by CORE_ADMIN',
      });
      setActionSuccess('Vendor application approved and store activated.');
      await refreshSelected();
    } catch (err) {
      setActionError(err?.message || 'Vendor approval failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleStartReview = async () => {
    if (!selectedVendorId) return;
    setActionError('');
    setActionSuccess('');
    setBusyId('start-review');
    try {
      await adminKycService.startReview(selectedVendorId);
      setActionSuccess('Application marked as Under Review.');
      await refreshSelected();
    } catch (err) {
      setActionError(err?.message || 'Unable to start review.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRequestChanges = async (e) => {
    e.preventDefault();
    if (!selectedVendorId) return;
    setActionError('');
    setActionSuccess('');
    setBusyId('request-changes');
    try {
      await adminKycService.requestChanges(selectedVendorId, {
        reason: changesReason,
        requestedFields,
        requestedDocumentTypes,
      });
      setActionSuccess('Changes requested and vendor notified.');
      setShowChangesForm(false);
      setChangesReason('');
      setRequestedFields([]);
      setRequestedDocumentTypes([]);
      await refreshSelected();
    } catch (err) {
      setActionError(err?.message || 'Unable to request changes.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectApplication = async (e) => {
    e.preventDefault();
    if (!selectedVendorId) return;
    setActionError('');
    setActionSuccess('');
    setBusyId('reject');
    try {
      await adminKycService.rejectApplication(selectedVendorId, { reason: rejectReason });
      setActionSuccess('Vendor application rejected.');
      setShowRejectForm(false);
      setRejectReason('');
      await refreshSelected();
    } catch (err) {
      setActionError(err?.message || 'Unable to reject application.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePreviewPrivateDoc = async (assetId) => {
    setActionError('');
    try {
      const asset = await adminKycService.getPrivateMediaUrl(assetId, selectedVendorId);
      const url = asset?.signedUrl || asset?.url || asset?.downloadUrl;
      if (url) {
        setPreviewDocUrl(url);
      } else {
        setActionError('Signed preview URL unavailable.');
      }
    } catch (err) {
      setActionError(err?.message || 'Unable to open private KYC document.');
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)]">
      <header className="sticky top-0 z-30 bg-[var(--bg-card)]/90 backdrop-blur-md border-b border-[var(--border-line)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Logo size="md" />
            <div>
              <h1 className="font-display font-bold text-base">WYNKIE Admin KYC Queue</h1>
              <p className="text-[11px] text-[var(--text-muted)]">
                Signed in as {user?.email} • Assurance: {hasAal2Mfa ? 'AAL2 (MFA Verified)' : 'AAL1 (MFA Required for Approvals)'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/core/dashboard"
              className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold hover:text-[#FF5722]"
            >
              ← Dashboard
            </Link>
            <Link
              to="/governance"
              className="px-3 py-1.5 rounded-xl bg-[#FF5722]/10 text-[#FF5722] border border-[#FF5722]/30 text-xs font-bold"
            >
              Verticals & Coupons
            </Link>
            <button
              type="button"
              onClick={logout}
              className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold inline-flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {!hasAal2Mfa && (
          <div
            role="alert"
            className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-semibold flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                MFA Assurance (AAL2) is required to approve/reject KYC documents or activate vendor stores. Current session
                is AAL1 — privileged actions will be rejected by backend enforcement.
              </span>
            </div>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('wynkie:open-admin-mfa'))}
              className="px-3 py-1.5 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold shrink-0"
            >
              Verify MFA Now
            </button>
          </div>
        )}

        {actionError && (
          <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold">
            {actionError}
          </div>
        )}
        {actionSuccess && (
          <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 text-xs font-semibold">
            {actionSuccess}
          </div>
        )}

        {summary && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { label: 'Newly Submitted', value: summary.newlySubmitted, filter: 'SUBMITTED', tone: 'text-[#FF5722]' },
              { label: 'Under Review', value: summary.underReview, filter: 'UNDER_REVIEW', tone: 'text-amber-600' },
              { label: 'Changes Requested', value: summary.changesRequested, filter: 'CHANGES_REQUESTED', tone: 'text-amber-700' },
              { label: 'Approved', value: summary.approved, filter: 'APPROVED', tone: 'text-emerald-600' },
              { label: 'Rejected', value: summary.rejected, filter: 'REJECTED', tone: 'text-rose-600' },
            ].map((card) => (
              <button
                key={card.label}
                type="button"
                onClick={() => setStatusFilter((prev) => (prev === card.filter ? '' : card.filter))}
                className={`text-left p-4 rounded-2xl border transition-all ${
                  statusFilter === card.filter
                    ? 'border-[#FF5722] bg-[#FF5722]/10'
                    : 'border-[var(--border-line)] bg-[var(--bg-card)] hover:border-[#FF5722]/40'
                }`}
              >
                <p className="text-[11px] font-bold text-[var(--text-muted)]">{card.label}</p>
                <p className={`text-2xl font-display font-bold mt-1 ${card.tone}`}>{card.value ?? 0}</p>
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Queue List */}
          <section className="lg:col-span-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display font-bold text-lg">Vendor Applications ({applications.length})</h2>
              <button
                type="button"
                onClick={() => queueQuery.refetch()}
                aria-label="Refresh queue"
                className="p-2 rounded-xl bg-[var(--bg-secondary)] text-[var(--text-muted)]"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search store, email, or APP-..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="Filter by verification status"
                className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-semibold"
              >
                <option value="">All Statuses</option>
                <option value="SUBMITTED">Newly Submitted</option>
                <option value="UNDER_REVIEW">Under Review</option>
                <option value="CHANGES_REQUESTED">Changes Requested</option>
                <option value="APPROVED">Approved</option>
                <option value="REJECTED">Rejected</option>
              </select>
            </div>

            {queueQuery.isLoading ? (
              <div className="h-48 rounded-2xl bg-[var(--bg-secondary)] animate-pulse" />
            ) : applications.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-8 text-center">No vendor applications found.</p>
            ) : (
              <div className="space-y-2.5 max-h-[65vh] overflow-y-auto pr-1">
                {applications.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => setSelectedVendorId(app.id)}
                    className={`w-full text-left p-4 rounded-2xl border transition-all ${
                      selectedVendorId === app.id
                        ? 'border-[#FF5722] bg-[#FF5722]/10'
                        : 'border-[var(--border-line)] bg-[var(--bg-secondary)]/40 hover:border-[#FF5722]/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm truncate">{app.tradeName || app.legalName}</span>
                      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700">
                        {app.verificationStatus || app.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] mt-1">
                      {app.applicationReference || app.id.slice(0, 8)} • {app.businessType} • {app.complianceDocuments?.length || 0} doc(s)
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Right Column: Application Detail & Document Review */}
          <section className="lg:col-span-7 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-5">
            {!selectedVendorId ? (
              <div className="py-16 text-center text-sm text-[var(--text-muted)] space-y-2">
                <Store className="w-8 h-8 mx-auto opacity-50" />
                <p>Select a vendor application from the queue to inspect KYC documents and compliance readiness.</p>
              </div>
            ) : detailQuery.isLoading ? (
              <div className="h-64 rounded-2xl bg-[var(--bg-secondary)] animate-pulse" />
            ) : detailQuery.isError ? (
              <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs space-y-2">
                <p className="font-bold">{detailQuery.error?.message || 'Unable to load application details.'}</p>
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
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--border-line)]">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="font-display font-bold text-xl">{detail.tradeName || detail.legalName}</h2>
                      <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-lg bg-[var(--bg-secondary)]">
                        {detail.applicationReference || detail.id.slice(0, 8)}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                      Legal: {detail.legalName} • Type: {detail.businessType} • Status: {detail.status} /{' '}
                      {detail.verificationStatus}
                      {detail.submittedAt ? ` • Submitted: ${new Date(detail.submittedAt).toLocaleString()}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {detail.status === 'PENDING_VERIFICATION' && detail.verificationStatus === 'SUBMITTED' && (
                      <button
                        type="button"
                        disabled={busyId === 'start-review'}
                        onClick={handleStartReview}
                        className="px-3.5 py-2 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold hover:border-[#FF5722]/40"
                      >
                        {busyId === 'start-review' ? 'Starting...' : 'Start Review'}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={
                        busyId === 'activate' ||
                        detail.status === 'ACTIVE' ||
                        detail.status !== 'PENDING_VERIFICATION' ||
                        !(evaluation?.isEligible ?? evaluation?.isCompliant)
                      }
                      onClick={handleActivateVendor}
                      className="px-4 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
                      title={
                        !(evaluation?.isEligible ?? evaluation?.isCompliant)
                          ? 'All mandatory compliance rules must pass before approval'
                          : 'Approve & Activate Store (Requires AAL2 MFA)'
                      }
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>
                        {detail.status === 'ACTIVE'
                          ? 'Store Active'
                          : busyId === 'activate'
                          ? 'Activating...'
                          : 'Activate Vendor'}
                      </span>
                    </button>

                    {detail.status !== 'ACTIVE' && detail.status !== 'REJECTED' && (
                      <>
                        {detail.status === 'PENDING_VERIFICATION' && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowChangesForm((v) => !v);
                              setShowRejectForm(false);
                            }}
                            className="px-3.5 py-2 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold"
                          >
                            Request Changes
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setShowRejectForm((v) => !v);
                            setShowChangesForm(false);
                          }}
                          className="px-3.5 py-2 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                        >
                          Reject
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {detail.status === 'DRAFT' && (
                  <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs">
                    <strong>Draft Application:</strong> This vendor has not uploaded all mandatory KYC documents or clicked &ldquo;Submit Application for Verification&rdquo; yet. Activation unlocks once submitted and compliance checks pass, or you can reject this draft.
                  </div>
                )}

                {showChangesForm && (
                  <form onSubmit={handleRequestChanges} className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-3">
                    <h3 className="font-bold text-xs text-amber-800 dark:text-amber-300">Request Corrections from Vendor</h3>
                    <textarea
                      required
                      value={changesReason}
                      onChange={(e) => setChangesReason(e.target.value)}
                      placeholder="Explain specifically what needs to be corrected..."
                      rows={2}
                      className="w-full px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
                      <div>
                        <p className="font-bold mb-1">Business Fields to Unlock:</p>
                        <div className="flex flex-wrap gap-2">
                          {['legalName', 'tradeName', 'taxIdentifier', 'primaryContactPhone', 'primaryContactEmail'].map((f) => (
                            <label key={f} className="inline-flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={requestedFields.includes(f)}
                                onChange={(e) =>
                                  setRequestedFields((prev) =>
                                    e.target.checked ? [...prev, f] : prev.filter((x) => x !== f)
                                  )
                                }
                              />
                              <span>{f}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                      <div>
                        <p className="font-bold mb-1">Documents Requiring Re-upload:</p>
                        <div className="flex flex-wrap gap-2">
                          {(detail.complianceDocuments || []).map((d) => (
                            <label key={d.id} className="inline-flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={requestedDocumentTypes.includes(d.documentType)}
                                onChange={(e) =>
                                  setRequestedDocumentTypes((prev) =>
                                    e.target.checked
                                      ? [...prev, d.documentType]
                                      : prev.filter((x) => x !== d.documentType)
                                  )
                                }
                              />
                              <span>{d.documentType}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setShowChangesForm(false)} className="px-3 py-1.5 rounded-xl text-xs font-bold">
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={busyId === 'request-changes'}
                        className="px-4 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-bold disabled:opacity-50"
                      >
                        {busyId === 'request-changes' ? 'Sending...' : 'Send Change Request'}
                      </button>
                    </div>
                  </form>
                )}

                {showRejectForm && (
                  <form onSubmit={handleRejectApplication} className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-3">
                    <h3 className="font-bold text-xs text-rose-700 dark:text-rose-300">Reject Vendor Application</h3>
                    <textarea
                      required
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Mandatory rejection reason (recorded in audit log and sent to vendor)..."
                      rows={2}
                      className="w-full px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs"
                    />
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setShowRejectForm(false)} className="px-3 py-1.5 rounded-xl text-xs font-bold">
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={busyId === 'reject'}
                        className="px-4 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold disabled:opacity-50"
                      >
                        {busyId === 'reject' ? 'Rejecting...' : 'Confirm Rejection'}
                      </button>
                    </div>
                  </form>
                )}

                {evaluation && (
                  <div
                    className={`p-3.5 rounded-2xl border text-xs ${
                      (evaluation.isEligible ?? evaluation.isCompliant)
                        ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700'
                        : 'bg-amber-500/10 border-amber-500/25 text-amber-700'
                    }`}
                  >
                    {(evaluation.isEligible ?? evaluation.isCompliant) ? (
                      <strong>Compliance Check Passed: All mandatory documents verified.</strong>
                    ) : (
                      <div>
                        <strong>Compliance Incomplete:</strong>{' '}
                        {evaluation.reason ||
                          (evaluation.missingDocuments || evaluation.missingRequired || []).join(', ') ||
                          'Mandatory documents pending'}
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-3">
                  <h3 className="font-display font-bold text-base">Submitted KYC Documents & Audit Trail</h3>
                  {(detail.complianceDocuments || []).length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">No documents submitted yet.</p>
                  ) : (
                    detail.complianceDocuments.map((doc) => (
                      <div
                        key={doc.id}
                        className="p-4 rounded-2xl bg-[var(--bg-secondary)]/50 border border-[var(--border-line)] space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-bold text-sm">{doc.documentType.replace(/_/g, ' ')}</p>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              Ref: {doc.documentIdentifier || '—'} • Status: <strong>{doc.status}</strong>
                            </p>
                          </div>

                          {doc.mediaAssetId && (
                            <button
                              type="button"
                              onClick={() => handlePreviewPrivateDoc(doc.mediaAssetId)}
                              className="px-3 py-1.5 rounded-xl border border-[var(--border-line)] text-xs font-bold inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View Private File</span>
                            </button>
                          )}
                        </div>

                        {doc.verifiedAt && (
                          <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            <span>
                              Reviewed {new Date(doc.verifiedAt).toLocaleString()}
                              {doc.verifiedBy?.email ? ` by ${doc.verifiedBy.email}` : ''}
                            </span>
                          </p>
                        )}

                        <input
                          type="text"
                          value={reviewNotes[doc.id] || ''}
                          onChange={(e) => setReviewNotes((p) => ({ ...p, [doc.id]: e.target.value }))}
                          placeholder="Rejection reason or correction notes..."
                          className="w-full px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs"
                        />

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={busyId === doc.id}
                            onClick={() => handleReviewDocument(doc.id, 'VERIFIED')}
                            className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === doc.id}
                            onClick={() => handleReviewDocument(doc.id, 'ACTION_REQUIRED')}
                            className="px-3.5 py-1.5 rounded-xl bg-amber-500 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Request Action</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyId === doc.id}
                            onClick={() => handleReviewDocument(doc.id, 'REJECTED')}
                            className="px-3.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Application Audit History */}
                <div className="space-y-2.5 pt-3 border-t border-[var(--border-line)]">
                  <h3 className="font-display font-bold text-sm">Application Audit History</h3>
                  {(detail.auditHistory || []).length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">No audit events recorded yet.</p>
                  ) : (
                    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                      {detail.auditHistory.map((evt) => (
                        <div
                          key={evt.id}
                          className="p-2.5 rounded-xl bg-[var(--bg-secondary)]/40 border border-[var(--border-line)] text-[11px] flex items-center justify-between gap-2"
                        >
                          <div>
                            <span className="font-bold">{evt.action}</span>
                            {evt.actorUser?.email && (
                              <span className="text-[var(--text-muted)]"> • {evt.actorUser.email}</span>
                            )}
                          </div>
                          <span className="text-[var(--text-muted)] shrink-0">
                            {new Date(evt.createdAt).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </section>
        </div>
      </main>

      {previewDocUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-2xl rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Private KYC Document</h3>
              <button
                type="button"
                onClick={() => setPreviewDocUrl(null)}
                className="px-3 py-1 rounded-xl bg-[var(--bg-secondary)] text-xs font-bold"
              >
                Close
              </button>
            </div>
            <iframe title="Private KYC Document" src={previewDocUrl} className="w-full h-96 rounded-2xl border border-[var(--border-line)]" />
          </div>
        </div>
      )}
    </div>
  );
}
