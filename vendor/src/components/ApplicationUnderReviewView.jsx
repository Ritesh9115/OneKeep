import React from 'react';
import {
  Clock,
  CheckCircle2,
  FileCheck2,
  ShieldCheck,
  Mail,
  Building2,
  MapPin,
  FileText,
  Sparkles,
} from 'lucide-react';
import { StatusBadge } from './ui/StatusBadge';
import { getBusinessTypeMeta } from '../constants/businessTypes';

function formatSubmissionDate(value) {
  if (!value) return 'Recorded upon submission';
  try {
    return new Date(value).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return String(value);
  }
}

export function ApplicationUnderReviewView({ application }) {
  if (!application) return null;

  const businessMeta = getBusinessTypeMeta(application.businessType);
  const appRef =
    application.applicationReference ||
    (application.id ? `APP-${String(application.id).replace(/-/g, '').slice(0, 8).toUpperCase()}` : '—');
  const submittedAt = application.submittedAt || application.updatedAt || application.createdAt;
  const docsCount = Number(application.complianceDocumentsCount ?? application.complianceDocuments?.length ?? 0);
  const branchesCount = Number(application.branchesCount ?? application.branches?.length ?? 1);
  const supportEmail = application.supportEmail || import.meta.env.VITE_SUPPORT_EMAIL || 'support@wynkie.in';
  const isActivelyReviewing = String(application.verificationStatus || '').toUpperCase() === 'UNDER_REVIEW';

  const progressSteps = [
    {
      label: 'Application Submitted',
      detail: 'Business profile, branch details, and declarations locked for review',
      done: true,
      active: false,
    },
    {
      label: isActivelyReviewing ? 'Compliance Review In Progress' : 'Queued for Compliance Verification',
      detail: 'WYNKIE Compliance team is verifying your submitted KYC documents',
      done: false,
      active: true,
    },
    {
      label: 'Store Approval & Activation',
      detail: 'Dashboard, catalog, inventory, and live orders unlock upon approval',
      done: false,
      active: false,
    },
  ];

  const checklist = [
    { label: 'Business & Legal Entity Details', value: application.legalName || application.tradeName || 'Completed' },
    { label: 'Primary Branch & Location', value: `${branchesCount} branch${branchesCount === 1 ? '' : 'es'} configured` },
    { label: 'KYC & Compliance Documents', value: `${docsCount} document${docsCount === 1 ? '' : 's'} submitted` },
    { label: 'Merchant Declarations', value: 'Confirmed & locked' },
  ];

  return (
    <div className="max-w-4xl mx-auto space-y-6" data-testid="application-under-review-view">
      {/* Hero Banner */}
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 sm:p-8 shadow-sm relative overflow-hidden">
        <div className="absolute -top-16 -right-16 w-48 h-48 rounded-full bg-gradient-to-br from-[#FF5722]/15 to-[#FF8A65]/15 blur-2xl pointer-events-none" />
        <div className="relative flex flex-col sm:flex-row sm:items-start justify-between gap-5">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#FF5722] to-[#FF8A65] text-white flex items-center justify-center shrink-0 shadow-md shadow-[#FF5722]/20">
              <Clock className="w-7 h-7" />
            </div>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FF5722]/10 text-[#FF5722]">
                  <Sparkles className="w-3 h-3" />
                  <span>Application Locked for Review</span>
                </span>
                <StatusBadge
                  status={application.verificationStatus || 'SUBMITTED'}
                  label={isActivelyReviewing ? 'UNDER REVIEW' : 'PENDING VERIFICATION'}
                />
              </div>
              <h1 className="font-display font-bold text-2xl sm:text-3xl text-[var(--text-main)]">
                Your application is under process!
              </h1>
              <p className="text-sm text-[var(--text-muted)] max-w-2xl leading-relaxed">
                Our team is reviewing your business details and submitted documents. We will notify you when there is an update.
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-[var(--bg-secondary)]/70 border border-[var(--border-line)] px-4 py-3 shrink-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Application Reference
            </p>
            <p className="font-mono font-bold text-sm text-[var(--text-main)] mt-0.5" data-testid="application-reference">
              {appRef}
            </p>
            <p className="text-[11px] text-[var(--text-muted)] mt-1">
              Submitted: {formatSubmissionDate(submittedAt)}
            </p>
          </div>
        </div>
      </div>

      {/* Review Progress & Read-only Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Progress Timeline */}
        <div className="lg:col-span-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#FF5722]" />
            <h2 className="font-display font-bold text-base">Review Progress</h2>
          </div>

          <div className="space-y-4">
            {progressSteps.map((item, idx) => (
              <div key={item.label} className="flex items-start gap-3">
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs font-bold ${
                    item.done
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : item.active
                        ? 'bg-[#FF5722]/15 text-[#FF5722] ring-2 ring-[#FF5722]/30'
                        : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                  }`}
                >
                  {item.done ? <CheckCircle2 className="w-4 h-4" /> : idx + 1}
                </div>
                <div>
                  <p className="text-xs font-bold text-[var(--text-main)]">{item.label}</p>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{item.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Read-only Submission Summary */}
        <div className="lg:col-span-7 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building2 className="w-5 h-5 text-[#FF5722]" />
              <h2 className="font-display font-bold text-base">Submitted Application Summary</h2>
            </div>
            <span className="text-[11px] font-semibold text-[var(--text-muted)]">Read-only</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/50 border border-[var(--border-line)]">
              <p className="text-[var(--text-muted)]">Store / Trade Name</p>
              <p className="font-bold mt-0.5">
                {application.tradeName || '—'}
                {application.slug ? (
                  <span className="ml-1.5 font-mono text-[11px] font-normal text-[var(--text-muted)]">
                    @{application.slug}
                  </span>
                ) : null}
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/50 border border-[var(--border-line)]">
              <p className="text-[var(--text-muted)]">Legal Entity Name</p>
              <p className="font-bold mt-0.5">{application.legalName || '—'}</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/50 border border-[var(--border-line)]">
              <p className="text-[var(--text-muted)]">Business Vertical</p>
              <p className="font-bold mt-0.5">{businessMeta.label}</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/50 border border-[var(--border-line)]">
              <p className="text-[var(--text-muted)]">Tax ID / GSTIN</p>
              <p className="font-bold font-mono mt-0.5">{application.taxIdentifier || 'Not provided / Exempt'}</p>
            </div>
            <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/50 border border-[var(--border-line)]">
              <p className="text-[var(--text-muted)]">Primary Contact</p>
              <p className="font-bold mt-0.5 truncate">
                {application.primaryContactName ? `${application.primaryContactName} • ` : ''}
                {application.primaryContactEmail || '—'}
              </p>
              {application.primaryContactPhone ? (
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{application.primaryContactPhone}</p>
              ) : null}
            </div>
            <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/50 border border-[var(--border-line)]">
              <p className="text-[var(--text-muted)] flex items-center gap-1">
                <MapPin className="w-3 h-3 text-[#FF5722]" />
                <span>Primary Branch</span>
              </p>
              {application.branches?.[0] ? (
                <>
                  <p className="font-bold mt-0.5">{application.branches[0].name}</p>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    {[
                      application.branches[0].addressLine1,
                      application.branches[0].city,
                      application.branches[0].state,
                      application.branches[0].postalCode,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                </>
              ) : (
                <p className="font-bold mt-0.5">{branchesCount} branch configured</p>
              )}
            </div>
          </div>

          {Array.isArray(application.complianceDocuments) && application.complianceDocuments.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-[var(--text-muted)]">Submitted KYC Documents</p>
              <div className="flex flex-wrap gap-2">
                {application.complianceDocuments.map((doc) => (
                  <div
                    key={doc.id || doc.documentType}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)]/50 border border-[var(--border-line)] text-xs"
                  >
                    <span className="font-semibold">{String(doc.documentType || '').replace(/_/g, ' ')}</span>
                    <StatusBadge status={doc.status || 'SUBMITTED'} />
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-xs font-bold text-[var(--text-muted)] flex items-center gap-1.5">
              <FileCheck2 className="w-4 h-4 text-[#FF5722]" />
              <span>Submission Checklist</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {checklist.map((item) => (
                <div
                  key={item.label}
                  className="p-3 rounded-2xl bg-[var(--bg-secondary)]/30 border border-[var(--border-line)] flex items-start gap-2.5"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-bold">{item.label}</p>
                    <p className="text-[11px] text-[var(--text-muted)]">{item.value}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Support Footer */}
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-[#FF5722]/10 text-[#FF5722] flex items-center justify-center shrink-0">
            <Mail className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-bold">Need to reach Partner Support?</p>
            <p className="text-[11px] text-[var(--text-muted)]">
              Reference <span className="font-mono font-semibold">{appRef}</span> when contacting{' '}
              <a href={`mailto:${supportEmail}`} className="text-[#FF5722] font-semibold hover:underline">
                {supportEmail}
              </a>
              .
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
          <FileText className="w-4 h-4" />
          <span>Updates are sent by email and shown here automatically.</span>
        </div>
      </div>
    </div>
  );
}
