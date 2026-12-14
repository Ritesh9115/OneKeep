import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ShieldCheck,
  Upload,
  Eye,
  AlertTriangle,
  CheckCircle2,
  Lock,
  ArrowLeft,
  RefreshCw,
} from 'lucide-react';
import { vendorService } from '../services/api/vendorService';
import { complianceService } from '../services/api/complianceService';
import { mediaService } from '../services/api/mediaService';
import { useVendor } from '../context/VendorContext';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ApplicationUnderReviewView } from '../components/ApplicationUnderReviewView';

export function KycCompliancePage() {
  const { vendorId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { applications = [], refetchApplications } = useVendor();

  const [uploadingType, setUploadingType] = useState(null);
  const [docIdentifiers, setDocIdentifiers] = useState({});
  const [docExpiries, setDocExpiries] = useState({});
  const [declarationsAccepted, setDeclarationsAccepted] = useState(false);
  const [submittingApplication, setSubmittingApplication] = useState(false);
  const [submissionDetails, setSubmissionDetails] = useState(null);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [previewUrl, setPreviewUrl] = useState(null);

  const vendorQuery = useQuery({
    queryKey: ['vendor-detail', vendorId],
    queryFn: ({ signal }) => vendorService.getVendor(vendorId, { signal }),
    enabled: Boolean(vendorId),
  });

  const docsQuery = useQuery({
    queryKey: ['vendor-compliance-docs', vendorId],
    queryFn: ({ signal }) => complianceService.listVendorDocuments(vendorId, { signal }),
    enabled: Boolean(vendorId),
  });

  const evalQuery = useQuery({
    queryKey: ['vendor-compliance-eval', vendorId],
    queryFn: ({ signal }) => complianceService.evaluateVendor(vendorId, { signal }),
    enabled: Boolean(vendorId),
  });

  const vendor = vendorQuery.data;
  const rulesQuery = useQuery({
    queryKey: ['compliance-rules', vendor?.businessType || 'RETAIL'],
    queryFn: ({ signal }) => complianceService.listRules({ businessType: vendor?.businessType, signal }),
    enabled: Boolean(vendor?.businessType),
  });

  const handleUploadAndSubmit = async (documentType, file) => {
    if (!file || !vendorId) return;
    setError('');
    setSuccessMsg('');
    setUploadingType(documentType);

    try {
      const uploaded = await mediaService.uploadPrivateComplianceDocument({
        vendorId,
        file,
        documentType,
      });

      const mediaAssetId = uploaded?.assetId || uploaded?.id;
      await complianceService.submitDocument(vendorId, {
        documentType,
        documentIdentifier: docIdentifiers[documentType] || undefined,
        expiresAt: docExpiries[documentType] || undefined,
        mediaAssetId,
      });

      setSuccessMsg(`${documentType.replace(/_/g, ' ')} uploaded. Click "Submit Application for Verification" once all documents are ready.`);
      setSubmissionDetails(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['vendor-compliance-docs', vendorId] }),
        queryClient.invalidateQueries({ queryKey: ['vendor-compliance-eval', vendorId] }),
        queryClient.invalidateQueries({ queryKey: ['my-vendor-applications'] }),
      ]);
    } catch (err) {
      const raw = String(err?.message || '');
      const friendly =
        !raw || /upload intent|internal error|contentSha256/i.test(raw)
          ? 'Could not upload this file. Please select a valid JPG, PNG, WebP, or PDF (under 10 MB) and try again.'
          : raw;
      setError(friendly);
    } finally {
      setUploadingType(null);
    }
  };

  const handlePreviewAsset = async (mediaAssetId) => {
    if (!mediaAssetId) return;
    setError('');
    try {
      const asset = await mediaService.getSignedAssetUrl(mediaAssetId, { vendorId });
      const url = asset?.signedUrl || asset?.url || asset?.downloadUrl;
      if (url) {
        setPreviewUrl(url);
      } else {
        setError('Signed preview URL is unavailable for this asset.');
      }
    } catch (err) {
      setError(err?.message || 'Unable to generate private document preview.');
    }
  };

  const handleSubmitApplication = async () => {
    if (!vendorId) return;
    setError('');
    setSuccessMsg('');
    setSubmissionDetails(null);
    setSubmittingApplication(true);
    try {
      await vendorService.submitApplication(vendorId, { declarationsAccepted });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['vendor-detail', vendorId] }),
        queryClient.invalidateQueries({ queryKey: ['my-vendor-applications'] }),
        refetchApplications(),
      ]);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err?.message || 'Unable to submit application for verification.');
      if (err?.details) {
        setSubmissionDetails(err.details);
      }
    } finally {
      setSubmittingApplication(false);
    }
  };

  if (vendorQuery.isLoading || docsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-28 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] animate-pulse" />
        <div className="h-64 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] animate-pulse" />
      </div>
    );
  }

  if (vendorQuery.isError) {
    return (
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-3">
        <p className="text-sm font-bold text-rose-600">Unable to load vendor KYC workspace.</p>
        <button
          type="button"
          onClick={() => vendorQuery.refetch()}
          className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold inline-flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Retry</span>
        </button>
      </div>
    );
  }

  const matchedApp = (applications || []).find((a) => a.id === vendorId);
  if (vendor?.status === 'PENDING_VERIFICATION' || matchedApp?.status === 'PENDING_VERIFICATION') {
    return <ApplicationUnderReviewView application={matchedApp || vendor} />;
  }

  const submittedDocs = Array.isArray(docsQuery.data) ? docsQuery.data : [];
  const rules = Array.isArray(rulesQuery.data) ? rulesQuery.data : [];
  const evaluation = evalQuery.data;

  const docTypes = Array.from(
    new Set([
      ...rules.map((r) => r.requiredDocumentType),
      ...submittedDocs.map((d) => d.documentType),
      ...(rules.length === 0 ? ['BUSINESS_IDENTITY', 'GST_CERTIFICATE'] : []),
    ])
  );

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <Link
              to={`/onboarding/${vendorId}`}
              className="inline-flex items-center gap-1 text-xs font-bold text-[var(--text-muted)] hover:text-[#FF5722] mb-2"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Onboarding Wizard</span>
            </Link>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="font-display font-bold text-xl sm:text-2xl">
                KYC & Compliance: {vendor?.tradeName || vendor?.legalName}
              </h1>
              <StatusBadge status={vendor?.verificationStatus || vendor?.status} />
            </div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Documents are stored in private encrypted storage and reviewed by WYNKIE Compliance Admin.
            </p>
          </div>

          {evaluation && (
            <div className="px-4 py-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs">
              <p className="text-[var(--text-muted)]">Compliance Status</p>
              <p className="font-bold mt-0.5 flex items-center gap-1.5">
                {evaluation.isCompliant ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    <span className="text-emerald-600">Ready for Activation</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-4 h-4 text-amber-500" />
                    <span>{evaluation.missingRequired?.length || 0} Pending Requirement(s)</span>
                  </>
                )}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Identity Lock Summary */}
      <div className="rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-2 text-[var(--text-muted)]">
          <Lock className="w-4 h-4 text-[#FF5722]" />
          <span>
            Registered Legal Entity: <strong className="text-[var(--text-main)]">{vendor?.legalName}</strong> (
            {vendor?.businessType})
          </span>
        </div>
        {vendor?.taxIdentifier && (
          <span className="font-mono font-bold px-2.5 py-1 rounded-lg bg-[var(--bg-secondary)]">
            TAX ID: {vendor.taxIdentifier}
          </span>
        )}
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 text-xs font-semibold">
          {successMsg}
        </div>
      )}

      {/* Document Checklist */}
      <div className="space-y-4">
        {docTypes.map((docType) => {
          const latestDoc = submittedDocs.find((d) => d.documentType === docType);
          const rule = rules.find((r) => r.requiredDocumentType === docType);
          const isUploading = uploadingType === docType;

          return (
            <div
              key={docType}
              className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#FF5722]" />
                    <h2 className="font-display font-bold text-base">{docType.replace(/_/g, ' ')}</h2>
                    {rule?.isMandatory && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600">
                        MANDATORY
                      </span>
                    )}
                  </div>
                  {rule?.description && (
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">{rule.description}</p>
                  )}
                </div>

                <StatusBadge status={latestDoc?.status || 'NOT_SUBMITTED'} />
              </div>

              {(latestDoc?.rejectionReason || latestDoc?.correctionNotes) && (
                <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-xs text-rose-600">
                  <strong>Reviewer Note:</strong> {latestDoc.rejectionReason || latestDoc.correctionNotes}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-[11px] font-bold text-[var(--text-muted)] mb-1">
                    Document Number / Reference
                  </label>
                  <input
                    type="text"
                    value={docIdentifiers[docType] ?? latestDoc?.documentIdentifier ?? ''}
                    onChange={(e) => setDocIdentifiers((prev) => ({ ...prev, [docType]: e.target.value }))}
                    placeholder="License / Registration No."
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[var(--text-muted)] mb-1">
                    Expiry Date (if applicable)
                  </label>
                  <input
                    type="date"
                    value={docExpiries[docType] ?? (latestDoc?.expiresAt ? latestDoc.expiresAt.slice(0, 10) : '')}
                    onChange={(e) => setDocExpiries((prev) => ({ ...prev, [docType]: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex-1 cursor-pointer px-4 py-2 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isUploading ? 'Uploading...' : latestDoc ? 'Replace File' : 'Upload File'}</span>
                    <input
                      type="file"
                      accept=".pdf,image/png,image/jpeg,image/webp"
                      className="sr-only"
                      disabled={isUploading}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleUploadAndSubmit(docType, file);
                      }}
                    />
                  </label>

                  {latestDoc?.mediaAssetId && (
                    <button
                      type="button"
                      onClick={() => handlePreviewAsset(latestDoc.mediaAssetId)}
                      className="px-3 py-2 rounded-xl border border-[var(--border-line)] text-xs font-bold inline-flex items-center gap-1 hover:bg-[var(--bg-secondary)]"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {vendor?.status !== 'ACTIVE' && (
        <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="font-display font-bold text-base">
              {vendor?.status === 'CHANGES_REQUESTED'
                ? 'Resubmit Application for Verification'
                : 'Final Submission & Merchant Declaration'}
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Your application enters the WYNKIE Compliance review queue only after you explicitly submit it below.
            </p>
          </div>

          {vendor?.status === 'CHANGES_REQUESTED' && (
            <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-1">
              <p className="font-bold text-amber-800 dark:text-amber-300">Admin Requested Changes</p>
              <p className="text-[var(--text-main)]">
                {matchedApp?.requestedChanges?.reason || vendor?.verificationNotes || 'Please review the requested documents above and resubmit.'}
              </p>
            </div>
          )}

          {submissionDetails && (
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-700 dark:text-rose-300 space-y-1">
              {submissionDetails.missingFields?.length > 0 && (
                <p>Missing business/branch fields: <strong>{submissionDetails.missingFields.join(', ')}</strong></p>
              )}
              {submissionDetails.missingDocuments?.length > 0 && (
                <p>Missing mandatory KYC documents: <strong>{submissionDetails.missingDocuments.join(', ')}</strong></p>
              )}
              {submissionDetails.actionRequiredDocuments?.length > 0 && (
                <p>Documents needing re-upload: <strong>{submissionDetails.actionRequiredDocuments.join(', ')}</strong></p>
              )}
            </div>
          )}

          <label className="flex items-start gap-2.5 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={declarationsAccepted}
              onChange={(e) => setDeclarationsAccepted(e.target.checked)}
              className="mt-0.5 accent-[#FF5722]"
            />
            <span>
              I declare that all business details, branch locations, and KYC compliance documents submitted for{' '}
              <strong>{vendor?.tradeName || vendor?.legalName}</strong> are true, accurate, and authentic.
            </span>
          </label>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={!declarationsAccepted || submittingApplication}
              onClick={handleSubmitApplication}
              className="px-6 py-3 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>
                {submittingApplication
                  ? 'Submitting Application...'
                  : vendor?.status === 'CHANGES_REQUESTED'
                    ? 'Resubmit Application for Verification'
                    : 'Submit Application for Verification'}
              </span>
            </button>
          </div>
        </div>
      )}

      {previewUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-base">Private Document Preview</h3>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="px-3 py-1 rounded-xl bg-[var(--bg-secondary)] text-xs font-bold"
              >
                Close
              </button>
            </div>
            <iframe title="Compliance Document Preview" src={previewUrl} className="w-full h-96 rounded-2xl border border-[var(--border-line)]" />
          </div>
        </div>
      )}
    </div>
  );
}
