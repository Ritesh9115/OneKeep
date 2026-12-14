import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  ShieldCheck,
  FileText,
  Truck,
  GraduationCap,
  Send,
  RefreshCw,
} from 'lucide-react';
import { deliveryApi } from '../../services/api/deliveryApi';

const VEHICLE_LABELS = {
  BICYCLE: 'Bicycle (Non-motorized)',
  NONE: 'On Foot / Walking',
  EV_TWO_WHEELER: 'Low-Speed EV Two-Wheeler',
  SCOOTER: 'Scooter (Motorized)',
  MOTORCYCLE: 'Motorcycle (Motorized)',
  VAN: 'Delivery Van (Motorized)',
};

const DOC_LABELS = {
  PROFILE_PHOTO: 'Profile Photo',
  IDENTITY_PROOF: 'Government Identity Proof',
  ADDRESS_PROOF: 'Address Proof',
  PAN_CARD: 'PAN Card',
  BANK_PROOF: 'Bank Passbook / Cancelled Cheque',
  DRIVING_LICENSE: 'Driving License',
  VEHICLE_RC: 'Vehicle RC',
  VEHICLE_INSURANCE: 'Vehicle Insurance',
  VEHICLE_PUC: 'Vehicle PUC Certificate',
  RENTAL_AUTHORIZATION: 'Rental Authorization (Optional)',
};

function StatusBanner({ icon: Icon, colorClass, title, description }) {
  return (
    <div className={`p-5 rounded-2xl border ${colorClass} flex items-start gap-3`}>
      <Icon className="w-5 h-5 shrink-0 mt-0.5" />
      <div className="space-y-1">
        <h2 className="text-base font-extrabold">{title}</h2>
        <p className="text-xs opacity-90">{description}</p>
      </div>
    </div>
  );
}

export function PartnerOnboardingPortal({ onboardingState, onReload, onSignOut }) {
  const app = onboardingState?.application || null;
  const profile = onboardingState?.profile || null;
  const documents = onboardingState?.documents || [];
  const checklist = onboardingState?.checklist || null;
  const readiness = onboardingState?.activationReadiness || null;
  const trainingQuestions = onboardingState?.trainingQuestions || [];
  const matrix = onboardingState?.vehicleRequirementMatrix || {};
  const districts = onboardingState?.districts || [];
  const agreementVersion = onboardingState?.agreementVersion || '2026-12-v1';

  const [form, setForm] = useState({
    fullName: app?.fullName || '',
    phoneNumber: app?.phoneNumber || '',
    email: app?.email || '',
    dateOfBirth: app?.dateOfBirth ? String(app.dateOfBirth).slice(0, 10) : '',
    addressLine1: app?.addressLine1 || '',
    city: app?.city || '',
    postalCode: app?.postalCode || '',
    districtId: app?.districtId || '',
    vehicleCategory: app?.vehicleCategory || app?.vehicleType || 'SCOOTER',
    vehicleRegistrationNumber: app?.vehicleRegistrationNumber || '',
    emergencyContactName: app?.emergencyContactName || '',
    emergencyContactPhone: app?.emergencyContactPhone || '',
    panNumber: '',
    bankAccountNumber: '',
    ifscCode: app?.ifscCode || '',
    accountHolderName: app?.accountHolderName || '',
    availabilityType: app?.availabilityType || 'FULL_TIME',
    acceptAgreement: Boolean(app?.agreementAcceptedAt),
  });

  const [docForm, setDocForm] = useState({ documentType: 'PROFILE_PHOTO', mediaAssetId: '', expiresAt: '' });
  const [docExpiryByType, setDocExpiryByType] = useState({});
  const [uploadingDocType, setUploadingDocType] = useState(null);
  const [answers, setAnswers] = useState({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!app) return;
    setForm((prev) => ({
      ...prev,
      fullName: app.fullName || prev.fullName,
      phoneNumber: app.phoneNumber || prev.phoneNumber,
      email: app.email || prev.email,
      dateOfBirth: app.dateOfBirth ? String(app.dateOfBirth).slice(0, 10) : prev.dateOfBirth,
      addressLine1: app.addressLine1 || prev.addressLine1,
      city: app.city || prev.city,
      postalCode: app.postalCode || prev.postalCode,
      districtId: app.districtId || prev.districtId,
      vehicleCategory: app.vehicleCategory || app.vehicleType || prev.vehicleCategory,
      vehicleRegistrationNumber: app.vehicleRegistrationNumber || prev.vehicleRegistrationNumber,
      emergencyContactName: app.emergencyContactName || prev.emergencyContactName,
      emergencyContactPhone: app.emergencyContactPhone || prev.emergencyContactPhone,
      ifscCode: app.ifscCode || prev.ifscCode,
      accountHolderName: app.accountHolderName || prev.accountHolderName,
      availabilityType: app.availabilityType || prev.availabilityType,
      acceptAgreement: Boolean(app.agreementAcceptedAt),
    }));
  }, [app]);

  const status = profile?.activationStatus === 'SUSPENDED'
    ? 'SUSPENDED'
    : profile?.activationStatus === 'PAUSED'
      ? 'PAUSED'
      : profile?.activationStatus === 'TERMINATED'
        ? 'TERMINATED'
        : app?.status || 'NOT_APPLIED';

  const requiredDocs = matrix[form.vehicleCategory]?.requiredDocuments || [
    'PROFILE_PHOTO',
    'IDENTITY_PROOF',
    'ADDRESS_PROOF',
    'PAN_CARD',
    'BANK_PROOF',
  ];
  const isMotorized = Boolean(matrix[form.vehicleCategory]?.motorized);
  const docsByType = new Map(documents.map((d) => [d.documentType, d]));

  const handleSaveDraft = async (e) => {
    e?.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const payload = {
        fullName: form.fullName || undefined,
        phoneNumber: form.phoneNumber || undefined,
        email: form.email || undefined,
        dateOfBirth: form.dateOfBirth || undefined,
        addressLine1: form.addressLine1 || undefined,
        city: form.city || undefined,
        postalCode: form.postalCode || undefined,
        districtId: form.districtId || undefined,
        vehicleCategory: form.vehicleCategory,
        vehicleRegistrationNumber: form.vehicleRegistrationNumber || undefined,
        emergencyContactName: form.emergencyContactName || undefined,
        emergencyContactPhone: form.emergencyContactPhone || undefined,
        ifscCode: form.ifscCode || undefined,
        accountHolderName: form.accountHolderName || undefined,
        availabilityType: form.availabilityType,
        acceptAgreement: form.acceptAgreement || undefined,
      };
      if (form.panNumber.trim()) payload.panNumber = form.panNumber.trim();
      if (form.bankAccountNumber.trim()) payload.bankAccountNumber = form.bankAccountNumber.trim();
      await deliveryApi.saveOnboardingDraft(payload);
      setForm((p) => ({ ...p, panNumber: '', bankAccountNumber: '' }));
      setMessage('Onboarding draft saved securely (only masked PAN/bank last 4 digits are stored).');
      await onReload?.();
    } catch (err) {
      setError(err?.message || 'Unable to save draft.');
    } finally {
      setBusy(false);
    }
  };

  const handleFileUploadDoc = async (documentType, file) => {
    if (!file) return;
    setUploadingDocType(documentType);
    setError('');
    setMessage('');
    try {
      const uploaded = await deliveryApi.uploadPrivateKycDocument({ file, documentType });
      const mediaAssetId = uploaded?.assetId || uploaded?.id;
      if (!mediaAssetId) {
        throw new Error('Upload succeeded but no Media Asset ID was returned.');
      }
      await deliveryApi.attachOnboardingDocument({
        documentType,
        mediaAssetId,
        expiresAt: docExpiryByType[documentType] || null,
      });
      setMessage(`${DOC_LABELS[documentType] || documentType} uploaded and attached for private KYC review.`);
      await onReload?.();
    } catch (err) {
      setError(err?.message || `Unable to upload ${DOC_LABELS[documentType] || documentType}.`);
    } finally {
      setUploadingDocType(null);
    }
  };

  const handleAttachDoc = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await deliveryApi.attachOnboardingDocument({
        documentType: docForm.documentType,
        mediaAssetId: docForm.mediaAssetId.trim(),
        expiresAt: docForm.expiresAt || null,
      });
      setDocForm((p) => ({ ...p, mediaAssetId: '', expiresAt: '' }));
      setMessage(`${DOC_LABELS[docForm.documentType] || docForm.documentType} attached for private KYC review.`);
      await onReload?.();
    } catch (err) {
      setError(err?.message || 'Unable to attach KYC document.');
    } finally {
      setBusy(false);
    }
  };

  const handleTrainingSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const res = await deliveryApi.completeTraining(answers);
      setMessage(
        res?.passed
          ? `Assessment passed (${res.score}%). Safety training complete.`
          : `Score: ${res?.score ?? 0}%. Pass mark is ${res?.passScore ?? 80}%. Please review and retry.`
      );
      await onReload?.();
    } catch (err) {
      setError(err?.message || 'Unable to grade training assessment.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitApp = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await deliveryApi.submitOnboarding(form.acceptAgreement);
      setMessage('Application submitted for Admin verification!');
      await onReload?.();
    } catch (err) {
      setError(err?.message || 'Application is incomplete.');
    } finally {
      setBusy(false);
    }
  };

  const isEditable = ['NOT_APPLIED', 'DRAFT', 'CHANGES_REQUESTED', 'REJECTED'].includes(status);

  return (
    <div className="min-h-screen bg-[var(--bg-main)] text-[var(--text-main)] p-4 sm:p-6">
      <div className="max-w-3xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--border-line)]">
          <div className="flex items-center gap-3">
            <img src="/assets/wynkie-favicon.webp" alt="WYNKIE" className="w-9 h-9 rounded-xl object-contain" />
            <div>
              <h1 className="text-lg font-extrabold tracking-tight">WYNKIE Delivery Partner Onboarding</h1>
              <p className="text-xs text-[var(--text-muted)]">partner.wynkie.in · Complete KYC before going online</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onReload}
              className="p-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-card)] text-[var(--text-muted)]"
              title="Refresh Status"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="px-3 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-card)] text-xs font-bold"
              >
                Sign Out
              </button>
            )}
          </div>
        </div>

        {message && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
            {message}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-semibold">
            {error}
          </div>
        )}

        {(status === 'SUBMITTED' || status === 'UNDER_REVIEW') && (
          <StatusBanner
            icon={Clock}
            colorClass="bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300"
            title={`Application ${status === 'UNDER_REVIEW' ? 'Under Review' : 'Submitted for Verification'}`}
            description={`Reference ${app?.applicationNumber || ''}. Our operations team is reviewing your KYC documents, bank details, and background check. Delivery tasks and online availability remain locked until activation.`}
          />
        )}

        {status === 'APPROVED' && (
          <div className="space-y-3">
            <StatusBanner
              icon={ShieldCheck}
              colorClass="bg-blue-500/10 border-blue-500/30 text-blue-800 dark:text-blue-300"
              title="Application Approved — Awaiting Final Activation"
              description="Approval alone does not enable deliveries. All 7 KYC, bank, document, background, training, agreement, and district gates must be verified before Admin activates your account."
            />
            {readiness?.failedGates?.length > 0 && (
              <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs space-y-1">
                <div className="font-bold">Pending Activation Gates:</div>
                <ul className="list-disc pl-5 text-[var(--text-muted)]">
                  {readiness.failedGates.map((g) => (
                    <li key={g}>{g}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {['PAUSED', 'SUSPENDED', 'TERMINATED'].includes(status) && (
          <StatusBanner
            icon={AlertCircle}
            colorClass="bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-300"
            title={`Partner Account ${status}`}
            description={profile?.suspendedReason || 'Your operational delivery access is currently disabled by Admin.'}
          />
        )}

        {status === 'CHANGES_REQUESTED' && (
          <StatusBanner
            icon={AlertCircle}
            colorClass="bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300"
            title="Changes Requested by Admin"
            description={app?.reviewNotes || 'Please update the requested fields/documents below and resubmit.'}
          />
        )}

        {status === 'REJECTED' && (
          <StatusBanner
            icon={AlertCircle}
            colorClass="bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-300"
            title="Previous Application Rejected"
            description={app?.reviewNotes || 'You may submit a fresh application with corrected information below.'}
          />
        )}

        {checklist && (
          <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)]">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              Onboarding Progress Checklist
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              {[
                ['Personal', checklist.personalComplete],
                ['Address & District', checklist.addressComplete],
                ['Vehicle', checklist.vehicleComplete],
                ['PAN & Bank', checklist.bankingComplete],
                ['KYC Documents', checklist.documentsComplete],
                ['Safety Training', checklist.trainingComplete],
                ['Agreement', checklist.agreementComplete],
              ].map(([label, ok]) => (
                <div
                  key={label}
                  className={`p-2 rounded-xl border flex items-center gap-1.5 ${
                    ok
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="font-semibold truncate">{label}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {isEditable && (
          <>
            <form onSubmit={handleSaveDraft} className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-4">
              <div className="flex items-center gap-2 font-extrabold text-sm">
                <Truck className="w-4 h-4 text-[#FF5722]" />
                <span>1. Personal, Address, Vehicle &amp; Banking Details</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <input className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" placeholder="Full Name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
                <input className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" placeholder="Phone Number" value={form.phoneNumber} onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })} />
                <input type="date" className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} />
                <input className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                <input className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] sm:col-span-2" placeholder="Street Address" value={form.addressLine1} onChange={(e) => setForm({ ...form, addressLine1: e.target.value })} />
                <input className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" placeholder="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
                <input className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" placeholder="Postal Code" value={form.postalCode} onChange={(e) => setForm({ ...form, postalCode: e.target.value })} />
                <select className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" value={form.districtId} onChange={(e) => setForm({ ...form, districtId: e.target.value })}>
                  <option value="">Select Operating District</option>
                  {districts.map((d) => (
                    <option key={d.id} value={d.id}>{d.name} ({d.state})</option>
                  ))}
                </select>
                <select className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" value={form.vehicleCategory} onChange={(e) => setForm({ ...form, vehicleCategory: e.target.value })}>
                  {Object.entries(VEHICLE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>{label}</option>
                  ))}
                </select>
                {isMotorized && (
                  <input className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] sm:col-span-2" placeholder="Vehicle Registration Number (e.g. PB08AB1234)" value={form.vehicleRegistrationNumber} onChange={(e) => setForm({ ...form, vehicleRegistrationNumber: e.target.value })} />
                )}
                <input className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" placeholder="Emergency Contact Name" value={form.emergencyContactName} onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })} />
                <input className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" placeholder="Emergency Contact Phone" value={form.emergencyContactPhone} onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })} />
                <input className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" placeholder={app?.panMasked ? `PAN saved (${app.panMasked})` : 'PAN Number (only last 4 stored)'} value={form.panNumber} onChange={(e) => setForm({ ...form, panNumber: e.target.value })} />
                <input className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" placeholder={app?.bankAccountMasked ? `Bank saved (${app.bankAccountMasked})` : 'Bank Account Number (only last 4 stored)'} value={form.bankAccountNumber} onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })} />
                <input className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" placeholder="IFSC Code (e.g. HDFC0001234)" value={form.ifscCode} onChange={(e) => setForm({ ...form, ifscCode: e.target.value })} />
                <input className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" placeholder="Account Holder Name" value={form.accountHolderName} onChange={(e) => setForm({ ...form, accountHolderName: e.target.value })} />
              </div>

              <label className="flex items-start gap-2 text-xs text-[var(--text-muted)]">
                <input type="checkbox" checked={form.acceptAgreement} onChange={(e) => setForm({ ...form, acceptAgreement: e.target.checked })} className="mt-0.5" />
                <span>I accept the WYNKIE Delivery Partner Agreement ({agreementVersion}), Digital POD cash-prohibition rule, and safety/privacy policies.</span>
              </label>

              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold disabled:opacity-50">
                Save Draft
              </button>
            </form>

            <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-extrabold text-sm">
                  <FileText className="w-4 h-4 text-[#FF5722]" />
                  <span>2. Private KYC Documents ({VEHICLE_LABELS[form.vehicleCategory]})</span>
                </div>
                <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                  {requiredDocs.filter((dt) => docsByType.has(dt)).length}/{requiredDocs.length} Mandatory Uploaded
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Upload clear photos or PDFs (JPEG, PNG, WebP, or PDF, max 10 MB) directly from your phone or computer.
              </p>

              <div className="space-y-2">
                {[...requiredDocs, 'RENTAL_AUTHORIZATION'].map((dt) => {
                  const d = docsByType.get(dt);
                  const isMandatory = requiredDocs.includes(dt);
                  const isUploading = uploadingDocType === dt;
                  const needsExpiry = ['DRIVING_LICENSE', 'VEHICLE_INSURANCE', 'VEHICLE_PUC', 'IDENTITY_PROOF'].includes(dt);
                  return (
                    <div
                      key={dt}
                      className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
                        d
                          ? 'border-emerald-500/30 bg-emerald-500/5'
                          : 'border-[var(--border-line)] bg-[var(--bg-secondary)]'
                      }`}
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-[var(--text-main)]">{DOC_LABELS[dt] || dt}</span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              isMandatory
                                ? 'bg-[#FF5722]/10 text-[#FF5722]'
                                : 'bg-zinc-500/10 text-[var(--text-muted)]'
                            }`}
                          >
                            {isMandatory ? 'Mandatory' : 'Optional'}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                              d
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {d ? d.reviewStatus : 'MISSING'}
                          </span>
                        </div>
                        {d?.rejectionReason && (
                          <p className="text-[11px] text-rose-600 font-semibold">Reason: {d.rejectionReason}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {needsExpiry && (
                          <input
                            type="date"
                            aria-label={`${DOC_LABELS[dt] || dt} Expiry Date`}
                            value={docExpiryByType[dt] || ''}
                            onChange={(e) => setDocExpiryByType((p) => ({ ...p, [dt]: e.target.value }))}
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-line)] text-[11px]"
                          />
                        )}
                        <label
                          className={`cursor-pointer px-3 py-1.5 rounded-lg font-bold text-[11px] transition-opacity ${
                            isUploading || busy
                              ? 'opacity-50 pointer-events-none bg-zinc-400 text-white'
                              : d
                                ? 'bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)] hover:border-[#FF5722]'
                                : 'bg-[#FF5722] text-white hover:opacity-95'
                          }`}
                        >
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,application/pdf"
                            className="hidden"
                            disabled={isUploading || busy}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (file) handleFileUploadDoc(dt, file);
                            }}
                          />
                          {isUploading ? 'Uploading...' : d ? 'Re-upload File' : 'Upload Photo / PDF'}
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>

              <details className="pt-2 border-t border-[var(--border-line)] text-xs">
                <summary className="cursor-pointer font-semibold text-[var(--text-muted)]">
                  Advanced: Attach existing Media Asset UUID
                </summary>
                <form onSubmit={handleAttachDoc} className="mt-2 space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <select className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" value={docForm.documentType} onChange={(e) => setDocForm({ ...docForm, documentType: e.target.value })}>
                      {[...requiredDocs, 'RENTAL_AUTHORIZATION'].map((dt) => (
                        <option key={dt} value={dt}>{DOC_LABELS[dt] || dt}</option>
                      ))}
                    </select>
                    <input className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" placeholder="Uploaded Media Asset UUID" value={docForm.mediaAssetId} onChange={(e) => setDocForm({ ...docForm, mediaAssetId: e.target.value })} />
                    <input type="date" className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]" value={docForm.expiresAt} onChange={(e) => setDocForm({ ...docForm, expiresAt: e.target.value })} />
                  </div>
                  <button type="submit" disabled={busy || !docForm.mediaAssetId.trim()} className="px-4 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold disabled:opacity-50">
                    Attach Private Document
                  </button>
                </form>
              </details>
            </div>

            {trainingQuestions.length > 0 && (
              <form onSubmit={handleTrainingSubmit} className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-3">
                <div className="flex items-center gap-2 font-extrabold text-sm">
                  <GraduationCap className="w-4 h-4 text-[#FF5722]" />
                  <span>3. Road-Safety &amp; Digital POD Assessment</span>
                </div>
                {app?.assessmentPassed && (
                  <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    Passed with {app.assessmentScore}% score.
                  </p>
                )}
                {trainingQuestions.map((q) => (
                  <div key={q.id} className="space-y-1 text-xs">
                    <div className="font-semibold">{q.prompt}</div>
                    {q.options.map((opt) => (
                      <label key={opt.id} className="flex items-center gap-2 text-[var(--text-muted)]">
                        <input
                          type="radio"
                          name={q.id}
                          checked={answers[q.id] === opt.id}
                          onChange={() => setAnswers({ ...answers, [q.id]: opt.id })}
                        />
                        <span>{opt.label}</span>
                      </label>
                    ))}
                  </div>
                ))}
                <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold disabled:opacity-50">
                  Submit Assessment
                </button>
              </form>
            )}

            <button
              type="button"
              onClick={handleSubmitApp}
              disabled={busy}
              className="w-full py-3 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>Submit Application for Verification</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
