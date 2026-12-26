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
import { DOC_LABELS, VEHICLE_LABELS, reviewLabel } from '../../lib/onboarding';

function StatusBanner({ icon: Icon, colorClass, title, description }) {
  return (
    <div className={`p-5 rounded-2xl border ${colorClass} flex items-start gap-3`}>
      <Icon className="w-5 h-5 shrink-0 mt-0.5" />
      <div className="space-y-1">
        <h2 className="text-base font-extrabold">{title}</h2>
        <p className="text-[15px] opacity-90">{description}</p>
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
      setMessage('Your details are saved.');
      await onReload?.();
    } catch (err) {
      setError(err?.message || 'We could not save your details.');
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
        throw new Error('The upload did not finish. Please try again.');
      }
      await deliveryApi.attachOnboardingDocument({
        documentType,
        mediaAssetId,
        expiresAt: docExpiryByType[documentType] || null,
      });
      setMessage(`${DOC_LABELS[documentType] || documentType} added.`);
      await onReload?.();
    } catch (err) {
      setError(err?.message || 'We could not upload that. Please try again.');
    } finally {
      setUploadingDocType(null);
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
          ? `You passed with ${res.score}%.`
          : `You got ${res?.score ?? 0}%. You need ${res?.passScore ?? 80}%. Please try again.`
      );
      await onReload?.();
    } catch (err) {
      setError(err?.message || 'We could not check your answers.');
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
      setMessage('Your form is sent.');
      await onReload?.();
    } catch (err) {
      setError(err?.message || 'Some details are missing.');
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
              <h1 className="text-lg font-extrabold tracking-tight">Join WYNKIE as a delivery partner</h1>
              <p className="text-[15px] text-[var(--text-muted)]">Fill this once. We check it, then you can start.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onReload}
              className="p-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-card)] text-[var(--text-muted)]"
              title="Check again" aria-label="Check again"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            {onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="px-3 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-card)] text-[15px] font-bold"
              >
                Sign out
              </button>
            )}
          </div>
        </div>

        {message && (
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[15px] font-semibold">
            {message}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-[15px] font-semibold">
            {error}
          </div>
        )}

        {(status === 'SUBMITTED' || status === 'UNDER_REVIEW') && (
          <StatusBanner
            icon={Clock}
            colorClass="bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300"
            title="We are checking your details"
            description={`Your form number is ${app?.applicationNumber || ''}. We will tell you when you can start delivering.`}
          />
        )}

        {status === 'APPROVED' && (
          <div className="space-y-3">
            <StatusBanner
              icon={ShieldCheck}
              colorClass="bg-blue-500/10 border-blue-500/30 text-blue-800 dark:text-blue-300"
              title="You are approved. One last check is left"
              description="WYNKIE will switch on your account after the final check."
            />
            {readiness?.failedGates?.length > 0 && (
              <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] text-[15px] space-y-1">
                <div className="font-bold">Still to be checked:</div>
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
            title={{ PAUSED: 'Your account is paused', SUSPENDED: 'Your account is blocked', TERMINATED: 'Your account is closed' }[status]}
            description={profile?.suspendedReason || 'You cannot take orders right now.'}
          />
        )}

        {status === 'CHANGES_REQUESTED' && (
          <StatusBanner
            icon={AlertCircle}
            colorClass="bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300"
            title="Please fix a few things"
            description={app?.reviewNotes || 'Correct the details below and send the form again.'}
          />
        )}

        {status === 'REJECTED' && (
          <StatusBanner
            icon={AlertCircle}
            colorClass="bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-300"
            title="Your last form was not accepted"
            description={app?.reviewNotes || 'You can correct the details and send it again.'}
          />
        )}

        {checklist && (
          <div className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)]">
            <h2 className="text-[15px] font-bold mb-2">
              Your progress
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[15px]">
              {[
                ['About you', checklist.personalComplete],
                ['Address', checklist.addressComplete],
                ['Vehicle', checklist.vehicleComplete],
                ['PAN and bank', checklist.bankingComplete],
                ['Documents', checklist.documentsComplete],
                ['Safety questions', checklist.trainingComplete],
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
                <span>1. Your details</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[15px]">
                <label className="block text-sm font-semibold">
                  Full name
                  <input className="field mt-1.5 font-normal" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
                </label>
                <label className="block text-sm font-semibold">
                  Mobile number
                  <input className="field mt-1.5 font-normal" value={form.phoneNumber} onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })} />
                </label>
                <label className="block text-sm font-semibold">
                  Date of birth
                  <input type="date" className="field mt-1.5 font-normal" value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} />
                </label>
                <label className="block text-sm font-semibold">
                  Email
                  <input className="field mt-1.5 font-normal" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                </label>
                <label className="block text-sm font-semibold sm:col-span-2">
                  House number and street
                  <input className="field mt-1.5 font-normal" value={form.addressLine1} onChange={(e) => setForm({ ...form, addressLine1: e.target.value })} />
                </label>
                <label className="block text-sm font-semibold">
                  City
                  <input className="field mt-1.5 font-normal" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
                </label>
                <label className="block text-sm font-semibold">
                  PIN code
                  <input className="field mt-1.5 font-normal" value={form.postalCode} onChange={(e) => setForm({ ...form, postalCode: e.target.value })} />
                </label>
                <label className="block text-sm font-semibold">
                  Where do you want to deliver?
                  <select className="field mt-1.5 font-normal" value={form.districtId} onChange={(e) => setForm({ ...form, districtId: e.target.value })}>
                    <option value="">Choose your district</option>
                    {districts.map((d) => (
                      <option key={d.id} value={d.id}>{d.name} ({d.state})</option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm font-semibold">
                  Vehicle
                  <select className="field mt-1.5 font-normal" value={form.vehicleCategory} onChange={(e) => setForm({ ...form, vehicleCategory: e.target.value })}>
                    {Object.entries(VEHICLE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>{label}</option>
                    ))}
                  </select>
                </label>
                {isMotorized && (
                  <label className="block text-sm font-semibold sm:col-span-2">
                    Vehicle number
                    <input className="field mt-1.5 font-normal" placeholder="PB08AB1234" value={form.vehicleRegistrationNumber} onChange={(e) => setForm({ ...form, vehicleRegistrationNumber: e.target.value })} />
                  </label>
                )}
                <label className="block text-sm font-semibold">
                  Emergency contact name
                  <input className="field mt-1.5 font-normal" value={form.emergencyContactName} onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })} />
                </label>
                <label className="block text-sm font-semibold">
                  Emergency contact number
                  <input className="field mt-1.5 font-normal" value={form.emergencyContactPhone} onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })} />
                </label>
                <label className="block text-sm font-semibold">
                  PAN number
                  <input className="field mt-1.5 font-normal" placeholder={app?.panMasked ? `Saved: ${app.panMasked}` : 'ABCDE1234F'} value={form.panNumber} onChange={(e) => setForm({ ...form, panNumber: e.target.value })} />
                </label>
                <label className="block text-sm font-semibold">
                  Bank account number
                  <input className="field mt-1.5 font-normal" placeholder={app?.bankAccountMasked ? `Saved: ${app.bankAccountMasked}` : ''} value={form.bankAccountNumber} onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })} />
                </label>
                <label className="block text-sm font-semibold">
                  IFSC code
                  <input className="field mt-1.5 font-normal" placeholder="HDFC0001234" value={form.ifscCode} onChange={(e) => setForm({ ...form, ifscCode: e.target.value })} />
                </label>
                <label className="block text-sm font-semibold">
                  Name on bank account
                  <input className="field mt-1.5 font-normal" value={form.accountHolderName} onChange={(e) => setForm({ ...form, accountHolderName: e.target.value })} />
                </label>
              </div>

              <label className="flex items-start gap-2 text-[15px] text-[var(--text-muted)]">
                <input type="checkbox" checked={form.acceptAgreement} onChange={(e) => setForm({ ...form, acceptAgreement: e.target.checked })} className="mt-0.5" />
                <span>I agree to the WYNKIE delivery partner agreement ({agreementVersion}) and the safety and privacy rules. I will not take cash from customers.</span>
              </label>

              <button type="submit" disabled={busy} className="btn-main w-full">
                Save my details
              </button>
            </form>

            <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-extrabold text-sm">
                  <FileText className="w-4 h-4 text-[#FF5722]" />
                  <span>2. Your documents</span>
                </div>
                <span className="text-sm font-semibold text-[var(--text-muted)]">
                  {requiredDocs.filter((dt) => docsByType.has(dt)).length}/{requiredDocs.length} added
                </span>
              </div>
              <p className="text-sm text-[var(--text-muted)]">
                Take a clear photo or choose a PDF, up to 10 MB each. Only WYNKIE can see them.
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
                      className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[15px] ${
                        d?.reviewStatus === 'REJECTED'
                          ? 'border-rose-500/40 bg-rose-500/5'
                          : d
                          ? 'border-emerald-500/30 bg-emerald-500/5'
                          : 'border-[var(--border-line)] bg-[var(--bg-secondary)]'
                      }`}
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-[var(--text-main)]">{DOC_LABELS[dt] || dt}</span>
                          <span
                            className={`text-sm font-bold px-1.5 py-0.5 rounded ${
                              isMandatory
                                ? 'bg-[#FF5722]/10 text-[#FF5722]'
                                : 'bg-zinc-500/10 text-[var(--text-muted)]'
                            }`}
                          >
                            {isMandatory ? 'Needed' : 'Only if your vehicle is rented'}
                          </span>
                          <span
                            className={`text-sm font-bold px-1.5 py-0.5 rounded ${
                              d?.reviewStatus === 'REJECTED'
                                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                : d
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {d ? reviewLabel(d.reviewStatus) : 'Not added'}
                          </span>
                        </div>
                        {d?.reviewNotes && d.reviewStatus === 'REJECTED' && (
                          <p className="text-sm text-rose-600 font-semibold">Why: {d.reviewNotes}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {needsExpiry && (
                          <input
                            type="date"
                            aria-label={`${DOC_LABELS[dt] || dt} valid until`}
                            value={docExpiryByType[dt] || ''}
                            onChange={(e) => setDocExpiryByType((p) => ({ ...p, [dt]: e.target.value }))}
                            className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-line)] text-sm"
                          />
                        )}
                        <label
                          className={`cursor-pointer px-3 py-1.5 rounded-lg font-bold text-sm transition-opacity ${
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
                            className="sr-only"
                            disabled={isUploading || busy}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (file) handleFileUploadDoc(dt, file);
                            }}
                          />
                          {isUploading ? 'Uploading…' : d ? 'Change' : 'Add photo or PDF'}
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {trainingQuestions.length > 0 && (
              <form onSubmit={handleTrainingSubmit} className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-3">
                <div className="flex items-center gap-2 font-extrabold text-sm">
                  <GraduationCap className="w-4 h-4 text-[#FF5722]" />
                  <span>3. Safety questions</span>
                </div>
                {app?.assessmentPassed && (
                  <p className="text-[15px] font-bold text-emerald-600 dark:text-emerald-400">
                    You passed with {app.assessmentScore}%.
                  </p>
                )}
                {trainingQuestions.map((q) => (
                  <div key={q.id} className="space-y-1 text-[15px]">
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
                <button type="submit" disabled={busy} className="btn-plain w-full">
                  Check my answers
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
              <span>Send my form</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
