import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Store,
  ShieldCheck,
  MapPin,
  ArrowRight,
  Clock,
  CheckCircle2,
  AlertTriangle,
  PlusCircle,
} from 'lucide-react';
import { useVendor } from '../context/VendorContext';
import { VendorDashboard } from '../components/VendorDashboard';
import { StatusBadge } from '../components/ui/StatusBadge';
import { VendorCenteredLoader } from '../components/VendorCenteredLoader';
import { ApplicationUnderReviewView } from '../components/ApplicationUnderReviewView';
import { getBusinessTypeMeta } from '../constants/businessTypes';

export function DashboardHomePage() {
  const {
    activeVendorScope,
    activeBranch,
    availableBranches,
    pendingApplications,
    underReviewApplication,
    changesRequestedApplication,
    isApplicationsLoading,
  } = useVendor();

  const [isOnline, setIsOnline] = useState(true);

  if (isApplicationsLoading) {
    return (
      <VendorCenteredLoader
        title="Loading your store workspace..."
        subtitle="Checking your onboarding and merchant verification status."
        fullscreen={false}
      />
    );
  }

  // Verified Active Store View
  if (activeVendorScope) {
    return (
      <div className="space-y-6">
        <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="font-display font-bold text-xl sm:text-2xl">
                {activeVendorScope.vendorName}
              </h1>
              <StatusBadge status="ACTIVE" label="VERIFIED STORE" />
            </div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {activeBranch
                ? `Active Branch: ${activeBranch.name}${activeBranch.city ? ` • ${activeBranch.city}` : ''}`
                : `Viewing All Branches (${availableBranches.length})`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/onboarding/${activeVendorScope.vendorId}/kyc`}
              className="px-3.5 py-2 rounded-2xl border border-[var(--border-line)] text-xs font-bold hover:bg-[var(--bg-secondary)] inline-flex items-center gap-1.5"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              <span>Compliance Vault</span>
            </Link>
            <Link
              to="/settings/branches"
              className="px-3.5 py-2 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>Manage Branches ({availableBranches.length})</span>
            </Link>
          </div>
        </div>

        <VendorDashboard
          vendor={{ name: activeVendorScope.vendorName }}
          activeBranch={activeBranch?.name || 'All Branches'}
          isOnline={isOnline}
          onToggleOnline={() => setIsOnline((prev) => !prev)}
        />
      </div>
    );
  }

  // Under Review View — hides onboarding wizard & KYC forms
  if (!activeVendorScope && underReviewApplication) {
    return <ApplicationUnderReviewView application={underReviewApplication} />;
  }

  // Restricted Pending / Draft Onboarding Home
  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 sm:p-8 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#FF5722]/15 text-[#FF5722] flex items-center justify-center shrink-0">
              <Store className="w-6 h-6" />
            </div>
            <div>
              <h1 className="font-display font-bold text-2xl">
                {pendingApplications.length > 0 ? 'Complete Store Onboarding & KYC' : 'Launch Your Store on WYNKIE'}
              </h1>
              <p className="mt-1 text-sm text-[var(--text-muted)] max-w-2xl">
                {pendingApplications.length > 0
                  ? 'Your store application is currently in onboarding. Live order processing unlocks once WYNKIE Admin verifies your KYC documents and activates your store.'
                  : 'Register your business, configure your first branch, and upload KYC compliance documents to start selling locally on WYNKIE.'}
              </p>
            </div>
          </div>

          {(() => {
            const firstPending = pendingApplications[0];
            const resumeTarget = firstPending
              ? firstPending.status === 'DRAFT' && firstPending.branchesCount > 0
                ? `/onboarding/${firstPending.id}/kyc`
                : `/onboarding/${firstPending.id}`
              : '/onboarding';
            return (
              <Link
                to={resumeTarget}
                className="px-5 py-3 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0"
              >
                <PlusCircle className="w-4 h-4" />
                <span>{firstPending ? 'Resume Application' : 'Start Onboarding'}</span>
              </Link>
            );
          })()}
        </div>
      </div>

      {changesRequestedApplication && (
        <div className="rounded-3xl bg-amber-500/10 border border-amber-500/30 p-5 sm:p-6 space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1.5 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display font-bold text-base text-amber-800 dark:text-amber-300">
                  Changes Requested on Your Application ({changesRequestedApplication.applicationReference || 'Draft'})
                </h2>
                <StatusBadge status="CHANGES_REQUESTED" label="CHANGES REQUESTED" />
              </div>
              <p className="text-xs text-[var(--text-main)]">
                <strong>Admin Feedback:</strong>{' '}
                {changesRequestedApplication.requestedChanges?.reason ||
                  changesRequestedApplication.verificationNotes ||
                  'Please update the requested items and resubmit.'}
              </p>
              {(changesRequestedApplication.requestedChanges?.requestedFields?.length > 0 ||
                changesRequestedApplication.requestedChanges?.requestedDocumentTypes?.length > 0) && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {(changesRequestedApplication.requestedChanges?.requestedFields || []).map((f) => (
                    <span
                      key={f}
                      className="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[11px] font-semibold"
                    >
                      Field: {f}
                    </span>
                  ))}
                  {(changesRequestedApplication.requestedChanges?.requestedDocumentTypes || []).map((d) => (
                    <span
                      key={d}
                      className="px-2.5 py-0.5 rounded-full bg-[#FF5722]/15 text-[#FF5722] text-[11px] font-semibold"
                    >
                      Document: {d.replace(/_/g, ' ')}
                    </span>
                  ))}
                </div>
              )}
              <div className="pt-2 flex flex-wrap gap-2">
                {(changesRequestedApplication.requestedChanges?.requestedFields?.length > 0 ||
                  !changesRequestedApplication.requestedChanges?.requestedDocumentTypes?.length) && (
                  <Link
                    to={`/onboarding/${changesRequestedApplication.id}`}
                    className="px-3.5 py-2 rounded-xl border border-amber-500/40 text-xs font-bold hover:bg-amber-500/10"
                  >
                    Update Business Details
                  </Link>
                )}
                <Link
                  to={`/onboarding/${changesRequestedApplication.id}/kyc`}
                  className="px-4 py-2 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <span>Update KYC & Resubmit</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {pendingApplications.length > 0 && (
        <div className="space-y-4">
          <h2 className="font-display font-bold text-lg">Your Store Applications</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {pendingApplications.map((app) => {
              const typeMeta = getBusinessTypeMeta(app.businessType);
              return (
                <div
                  key={app.id}
                  className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display font-bold text-base">{app.tradeName || app.legalName}</h3>
                      <p className="text-xs text-[var(--text-muted)]">
                        {typeMeta.label} • {app.legalName}
                      </p>
                    </div>
                    <StatusBadge status={app.verificationStatus || app.status} />
                  </div>

                  {app.rejectionReason && (
                    <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-600 text-xs flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{app.rejectionReason}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)] pt-2 border-t border-[var(--border-line)]">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" />
                      {app.complianceDocumentsCount || 0} KYC document(s) submitted
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                      Admin MFA verification required
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Link
                      to={`/onboarding/${app.id}`}
                      className="flex-1 text-center px-3.5 py-2 rounded-xl border border-[var(--border-line)] text-xs font-bold hover:bg-[var(--bg-secondary)]"
                    >
                      Resume Wizard
                    </Link>
                    <Link
                      to={`/onboarding/${app.id}/kyc`}
                      className="flex-1 text-center px-3.5 py-2 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <span>Upload KYC</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                    <Link
                      to={`/onboarding/${app.id}/branches`}
                      className="px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] text-xs font-bold hover:opacity-90"
                    >
                      Branches
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
