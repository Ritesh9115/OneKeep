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

  const applications = Array.isArray(queueQuery.data) ? queueQuery.data : [];
  const detail = detailQuery.data;
  const evaluation = evalQuery.data;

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
      await adminKycService.updateVendorStatus(selectedVendorId, {
        status: 'ACTIVE',
        reason: 'KYC compliance verified and approved by CORE_ADMIN',
      });
      setActionSuccess('Vendor store activated successfully.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin-kyc-detail', selectedVendorId] }),
        queryClient.invalidateQueries({ queryKey: ['admin-kyc-applications'] }),
      ]);
    } catch (err) {
      setActionError(err?.message || 'Vendor activation failed.');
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
            className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-semibold flex items-center gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              MFA Assurance (AAL2) is required to approve/reject KYC documents or activate vendor stores. Current session
              is AAL1 — privileged actions will be rejected by backend enforcement.
            </span>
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
                  placeholder="Search store or email..."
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
                <option value="PENDING_VERIFICATION">Pending Verification</option>
                <option value="VERIFIED">Verified</option>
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
                      {app.businessType} • {app.complianceDocuments?.length || 0} doc(s)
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
            ) : detail ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--border-line)]">
                  <div>
                    <h2 className="font-display font-bold text-xl">{detail.tradeName || detail.legalName}</h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      Legal: {detail.legalName} • Type: {detail.businessType} • Status: {detail.status} /{' '}
                      {detail.verificationStatus}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={
                      busyId === 'activate' ||
                      detail.status === 'ACTIVE' ||
                      !evaluation?.isCompliant
                    }
                    onClick={handleActivateVendor}
                    className="px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
                    title={
                      !evaluation?.isCompliant
                        ? 'All mandatory compliance rules must pass before activation'
                        : 'Activate Vendor Store (Requires AAL2 MFA)'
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
                </div>

                {evaluation && (
                  <div
                    className={`p-3.5 rounded-2xl border text-xs ${
                      evaluation.isCompliant
                        ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700'
                        : 'bg-amber-500/10 border-amber-500/25 text-amber-700'
                    }`}
                  >
                    {evaluation.isCompliant ? (
                      <strong>Compliance Check Passed: All mandatory documents approved.</strong>
                    ) : (
                      <div>
                        <strong>Compliance Incomplete:</strong> Missing or unapproved:{' '}
                        {(evaluation.missingRequired || []).join(', ') || 'Mandatory documents pending'}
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
                            onClick={() => handleReviewDocument(doc.id, 'APPROVED')}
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
