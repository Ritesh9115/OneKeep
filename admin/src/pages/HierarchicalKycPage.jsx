import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Globe2,
  MapPin,
  Store,
  CheckCircle2,
  XCircle,
  Eye,
  AlertTriangle,
  ChevronRight,
  ArrowLeft,
} from 'lucide-react';
import { adminOperationsService } from '../services/api/adminOperationsService';
import { adminKycService } from '../services/api/adminKycService';
import { useAdminAuth } from '../context/AdminAuthContext';

export function HierarchicalKycPage() {
  const queryClient = useQueryClient();
  const { activeRole, employeeWorkspace, hasAal2Mfa } = useAdminAuth();

  const [selectedRegionId, setSelectedRegionId] = useState(null);
  const [selectedDistrictId, setSelectedDistrictId] = useState(null);
  const [showUnassigned, setShowUnassigned] = useState(false);
  const [selectedVendorId, setSelectedVendorId] = useState(null);
  const [changesReason, setChangesReason] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [previewDocUrl, setPreviewDocUrl] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  const hierarchyQuery = useQuery({
    queryKey: ['admin-kyc-hierarchy'],
    queryFn: ({ signal }) => adminOperationsService.getKycHierarchy({ signal }),
  });

  const hierarchy = hierarchyQuery.data || { regions: [], totalPending: 0, unassignedCount: 0 };
  const regions = React.useMemo(() => hierarchyQuery.data?.regions || [], [hierarchyQuery.data]);

  // Auto-scope Regional and District Admins to their level
  useEffect(() => {
    if (activeRole === 'REGIONAL_ADMIN' && !selectedRegionId && regions.length === 1) {
      setSelectedRegionId(regions[0].id);
    }
    if (activeRole === 'DISTRICT_ADMIN' && !selectedDistrictId && employeeWorkspace?.districtId) {
      setSelectedRegionId(employeeWorkspace.regionId || null);
      setSelectedDistrictId(employeeWorkspace.districtId);
    }
  }, [activeRole, regions, selectedRegionId, selectedDistrictId, employeeWorkspace]);

  const activeRegion = regions.find((r) => r.id === selectedRegionId) || null;
  const activeDistrict = activeRegion?.districts?.find((d) => d.id === selectedDistrictId) || null;

  const queueQuery = useQuery({
    queryKey: ['admin-kyc-scoped-queue', selectedRegionId, selectedDistrictId, showUnassigned],
    queryFn: ({ signal }) =>
      adminOperationsService.listVendors(
        {
          status: 'PENDING_VERIFICATION',
          regionId: showUnassigned ? undefined : selectedRegionId || undefined,
          districtId: showUnassigned ? undefined : selectedDistrictId || undefined,
          unassignedGeoOnly: showUnassigned ? 'true' : undefined,
          limit: 50,
        },
        { signal }
      ),
    enabled: Boolean(selectedDistrictId || showUnassigned || activeRole === 'DISTRICT_ADMIN'),
  });

  const detailQuery = useQuery({
    queryKey: ['admin-kyc-vendor-detail', selectedVendorId],
    queryFn: ({ signal }) => adminOperationsService.getVendorDetail(selectedVendorId, { signal }),
    enabled: Boolean(selectedVendorId),
  });

  const applications = queueQuery.data?.vendors || [];
  const detail = detailQuery.data;

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-kyc-hierarchy'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-kyc-scoped-queue'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-kyc-vendor-detail', selectedVendorId] }),
      queryClient.invalidateQueries({ queryKey: ['admin-ops-badges'] }),
    ]);
  };

  const handleAction = async (fn) => {
    setError('');
    setSuccess('');
    setBusy(true);
    try {
      await fn();
      await refreshAll();
    } catch (err) {
      setError(err?.message || 'KYC action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewPrivateDoc = async (mediaAssetId) => {
    setError('');
    try {
      const asset = await adminKycService.getPrivateMediaUrl(mediaAssetId, selectedVendorId);
      const url = asset?.signedUrl || asset?.url || asset?.downloadUrl;
      if (url) setPreviewDocUrl(url);
      else setError('Signed preview URL unavailable.');
    } catch (err) {
      setError(err?.message || 'Unable to load private document.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display font-bold text-xl">Hierarchical KYC & Approvals</h1>
            {hierarchy.totalPending > 0 && (
              <span
                data-testid="kyc-total-badge"
                className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-rose-600 text-white"
              >
                {hierarchy.totalPending} pending
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            {activeRole === 'CORE_ADMIN'
              ? 'Global hierarchy: Region → District → Store Applications'
              : activeRole === 'REGIONAL_ADMIN'
                ? 'Regional hierarchy: Assigned Region → Districts → Store Applications'
                : 'District queue: Store Applications in your assigned district'}
          </p>
        </div>

        {(selectedRegionId || selectedDistrictId || showUnassigned) && activeRole !== 'DISTRICT_ADMIN' && (
          <button
            type="button"
            onClick={() => {
              if (selectedDistrictId || showUnassigned) {
                setSelectedDistrictId(null);
                setShowUnassigned(false);
                setSelectedVendorId(null);
              } else {
                setSelectedRegionId(null);
              }
            }}
            className="px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
        )}
      </div>

      {!hasAal2Mfa && (
        <div role="alert" className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-700 text-xs font-semibold flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>AAL2 MFA assurance is required to approve, request changes, or reject KYC applications. Verify your 6-digit Authenticator code to unlock approvals.</span>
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

      {error && <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold">{error}</div>}
      {success && <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 text-xs font-semibold">{success}</div>}

      {hierarchyQuery.isLoading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] animate-pulse" />
          ))}
        </div>
      )}

      {hierarchyQuery.isError && (
        <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs flex items-center justify-between gap-3">
          <span className="font-semibold">{hierarchyQuery.error?.message || 'Unable to load KYC hierarchy.'}</span>
          <button
            type="button"
            onClick={() => hierarchyQuery.refetch()}
            className="px-3 py-1.5 rounded-xl bg-rose-600 text-white font-bold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Step 1: Regions (Core Admin) */}
      {!hierarchyQuery.isLoading && !hierarchyQuery.isError && !selectedRegionId && !showUnassigned && activeRole === 'CORE_ADMIN' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {regions.length === 0 && !hierarchy.unassignedCount && (
            <div className="sm:col-span-2 lg:col-span-3 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-8 text-center text-xs text-[var(--text-muted)]">
              No active regions or pending KYC applications found.
            </div>
          )}
          {regions.map((region) => (
            <button
              key={region.id}
              type="button"
              onClick={() => setSelectedRegionId(region.id)}
              className="text-left rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 hover:border-[#FF5722]/40 transition-all space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 font-display font-bold text-base">
                  <Globe2 className="w-4 h-4 text-[#FF5722]" />
                  <span>{region.name}</span>
                </span>
                {region.pendingCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-rose-600 text-white">
                    {region.pendingCount} pending
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                {region.districts?.length || 0} district(s) • Code: {region.regionCode}
              </p>
            </button>
          ))}

          {hierarchy.unassignedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowUnassigned(true)}
              className="text-left rounded-3xl bg-amber-500/10 border border-amber-500/30 p-5 space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="font-display font-bold text-base text-amber-800 dark:text-amber-300">
                  Escalation / Unassigned Geo
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-rose-600 text-white">
                  {hierarchy.unassignedCount}
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)]">Applications missing canonical district assignment</p>
            </button>
          )}
        </div>
      )}

      {/* Step 2: Districts in Selected Region */}
      {selectedRegionId && !selectedDistrictId && !showUnassigned && activeRegion && (
        <div className="space-y-3">
          <h2 className="font-display font-bold text-base">
            Districts in {activeRegion.name}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {(activeRegion.districts || []).map((dist) => (
              <button
                key={dist.id}
                type="button"
                onClick={() => setSelectedDistrictId(dist.id)}
                className="text-left rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 hover:border-[#FF5722]/40 transition-all flex items-center justify-between gap-3"
              >
                <div>
                  <p className="font-display font-bold text-base flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-[#FF5722]" />
                    <span>{dist.name}</span>
                  </p>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">{dist.state} • {dist.districtCode}</p>
                </div>
                <div className="flex items-center gap-2">
                  {dist.pendingCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-rose-600 text-white">
                      {dist.pendingCount}
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Step 3: District Queue & Application Detail */}
      {(selectedDistrictId || showUnassigned || activeRole === 'DISTRICT_ADMIN') && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3">
            <h2 className="font-display font-bold text-base">
              {showUnassigned ? 'Unassigned Geo Queue' : `${activeDistrict?.name || 'District'} Applications (${applications.length})`}
            </h2>
            {queueQuery.isLoading ? (
              <div className="h-40 rounded-2xl bg-[var(--bg-secondary)] animate-pulse" />
            ) : applications.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)] py-8 text-center">No pending KYC applications in this queue.</p>
            ) : (
              <div className="space-y-2">
                {applications.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => setSelectedVendorId(app.id)}
                    className={`w-full text-left p-4 rounded-2xl border text-xs transition-all ${
                      selectedVendorId === app.id
                        ? 'border-[#FF5722] bg-[#FF5722]/10'
                        : 'border-[var(--border-line)] bg-[var(--bg-secondary)]/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm">{app.tradeName}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700">
                        {app.verificationStatus}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] mt-1">
                      {app.applicationReference} • {app.businessType} • {app.documentsCount} doc(s)
                    </p>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="lg:col-span-7 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4">
            {!selectedVendorId ? (
              <div className="py-16 text-center text-xs text-[var(--text-muted)] space-y-2">
                <Store className="w-8 h-8 mx-auto opacity-50" />
                <p>Select an application to inspect documents and take a decision.</p>
              </div>
            ) : detailQuery.isLoading ? (
              <div className="h-48 rounded-2xl bg-[var(--bg-secondary)] animate-pulse" />
            ) : detailQuery.isError ? (
              <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs space-y-2">
                <p className="font-bold">{detailQuery.error?.message || 'Unable to load application detail.'}</p>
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
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display font-bold text-lg">{detail.tradeName}</h3>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                        {detail.status} • {detail.verificationStatus}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">
                      {detail.applicationReference} • {detail.legalName} • {detail.geography?.districtName || 'Unassigned'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy || Boolean(detail.status && detail.status !== 'PENDING_VERIFICATION')}
                      onClick={() =>
                        handleAction(async () => {
                          await adminOperationsService.startKycReview(detail.id);
                          setSuccess('Application marked Under Review.');
                        })
                      }
                      className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] text-xs font-bold disabled:opacity-50"
                    >
                      Start Review
                    </button>
                    <button
                      type="button"
                      disabled={busy || Boolean(detail.status && detail.status !== 'PENDING_VERIFICATION')}
                      onClick={() =>
                        handleAction(async () => {
                          await adminOperationsService.approveKycApplication(detail.id, { notes: 'Approved by Admin' });
                          setSuccess('Vendor approved and activated.');
                        })
                      }
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Approve</span>
                    </button>
                  </div>
                </div>

                {/* Documents */}
                <div className="space-y-2">
                  <h4 className="font-bold text-xs text-[var(--text-muted)]">Private KYC Documents</h4>
                  {(detail.complianceDocuments || []).map((doc) => (
                    <div key={doc.id} className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50 border border-[var(--border-line)] flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-bold">{doc.documentType}</span>
                        <span className="text-[var(--text-muted)]"> • {doc.status}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        {doc.mediaAssetId && (
                          <button
                            type="button"
                            onClick={() => handlePreviewPrivateDoc(doc.mediaAssetId)}
                            className="px-2.5 py-1 rounded-xl border border-[var(--border-line)] font-bold inline-flex items-center gap-1"
                          >
                            <Eye className="w-3 h-3" />
                            <span>View</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy || doc.status === 'VERIFIED'}
                          onClick={() =>
                            handleAction(async () => {
                              await adminKycService.reviewDocument(doc.id, { status: 'VERIFIED', decision: 'VERIFIED' });
                              setSuccess('Document verified.');
                            })
                          }
                          className="px-2.5 py-1 rounded-xl bg-emerald-600 text-white font-bold disabled:opacity-50"
                        >
                          {doc.status === 'VERIFIED' ? 'Verified' : 'Verify'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Request Changes & Reject */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs">
                  <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 space-y-2">
                    <input
                      type="text"
                      value={changesReason}
                      onChange={(e) => setChangesReason(e.target.value)}
                      placeholder="Correction reason..."
                      className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)]"
                    />
                    <button
                      type="button"
                      disabled={busy || Boolean(detail.status && detail.status !== 'PENDING_VERIFICATION') || !changesReason.trim()}
                      onClick={() =>
                        handleAction(async () => {
                          await adminOperationsService.requestKycChanges(detail.id, {
                            reason: changesReason,
                            requestedFields: ['tradeName'],
                          });
                          setChangesReason('');
                          setSuccess('Changes requested.');
                        })
                      }
                      className="w-full py-1.5 rounded-xl bg-amber-600 text-white font-bold disabled:opacity-50"
                    >
                      Request Changes
                    </button>
                  </div>

                  <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/25 space-y-2">
                    <input
                      type="text"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Rejection reason..."
                      className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)]"
                    />
                    <button
                      type="button"
                      disabled={busy || detail.status === 'ACTIVE' || detail.status === 'REJECTED' || !rejectReason.trim()}
                      onClick={() =>
                        handleAction(async () => {
                          await adminOperationsService.rejectKycApplication(detail.id, { reason: rejectReason });
                          setRejectReason('');
                          setSuccess('Application rejected.');
                        })
                      }
                      className="w-full py-1.5 rounded-xl bg-rose-600 text-white font-bold inline-flex items-center justify-center gap-1 disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject Application</span>
                    </button>
                  </div>
                </div>
              </>
            ) : null}
          </section>
        </div>
      )}

      {previewDocUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" role="dialog" aria-modal="true">
          <div className="w-full max-w-2xl rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Private KYC Document</h3>
              <button type="button" onClick={() => setPreviewDocUrl(null)} className="px-3 py-1 rounded-xl bg-[var(--bg-secondary)] text-xs font-bold">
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
