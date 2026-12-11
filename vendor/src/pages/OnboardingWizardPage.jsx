import React, { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  Lock,
  ShieldCheck,
  Store,
  MapPin,
  Clock,
  FileCheck,
  Crosshair,
} from 'lucide-react';
import { requestBrowserLocation } from '../lib/geolocation';
import { useAuth } from '../context/AuthContext';
import { useVendor } from '../context/VendorContext';
import { vendorService } from '../services/api/vendorService';
import { branchService } from '../services/api/branchService';
import { complianceService } from '../services/api/complianceService';
import {
  CANONICAL_BUSINESS_TYPES,
  getBusinessTypeMeta,
} from '../constants/businessTypes';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ApplicationUnderReviewView } from '../components/ApplicationUnderReviewView';
import {
  clearPendingVendorRegistrationDraft,
  readPendingVendorRegistrationDraft,
} from '../lib/vendorRegistrationDraft';

const STEPS = [
  { id: 1, title: 'Business Type' },
  { id: 2, title: 'Store Identity' },
  { id: 3, title: 'Primary Contact' },
  { id: 4, title: 'Fulfillment' },
  { id: 5, title: 'Primary Branch' },
  { id: 6, title: 'Operating Hours' },
  { id: 7, title: 'KYC Checklist' },
  { id: 8, title: 'Review & Submit' },
];

const DEFAULT_HOURS = [
  { dayOfWeek: 1, label: 'Monday', openTime: '09:00', closeTime: '21:00', isClosed: false },
  { dayOfWeek: 2, label: 'Tuesday', openTime: '09:00', closeTime: '21:00', isClosed: false },
  { dayOfWeek: 3, label: 'Wednesday', openTime: '09:00', closeTime: '21:00', isClosed: false },
  { dayOfWeek: 4, label: 'Thursday', openTime: '09:00', closeTime: '21:00', isClosed: false },
  { dayOfWeek: 5, label: 'Friday', openTime: '09:00', closeTime: '21:00', isClosed: false },
  { dayOfWeek: 6, label: 'Saturday', openTime: '09:00', closeTime: '21:00', isClosed: false },
  { dayOfWeek: 0, label: 'Sunday', openTime: '10:00', closeTime: '20:00', isClosed: false },
];

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function OnboardingWizardPage() {
  const { vendorId } = useParams();
  const navigate = useNavigate();
  const { user, refreshProfile } = useAuth();
  const {
    applications = [],
    underReviewApplication,
    changesRequestedApplication,
    isApplicationsLoading,
    refetchApplications,
    refetchBranches,
  } = useVendor();

  const draftStorageKey = `wynkie_vendor_onboarding_draft_${user?.id || 'anon'}_${vendorId || 'new'}`;

  const [step, setStep] = useState(1);
  const [loadingExisting, setLoadingExisting] = useState(Boolean(vendorId));
  const [existingVendor, setExistingVendor] = useState(null);
  const [rules, setRules] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [idempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `onboard-${Date.now()}`
  );

  const [form, setForm] = useState(() => {
    let savedDraft = null;
    try {
      const saved = window.sessionStorage?.getItem(draftStorageKey);
      if (saved) savedDraft = JSON.parse(saved);
    } catch {
      // ignore
    }
    const pendingRegistration = !vendorId ? readPendingVendorRegistrationDraft() : null;
    const merged = {
      businessType: 'RETAIL',
      selectedVerticals: ['RETAIL'],
      legalName: '',
      tradeName: '',
      slug: '',
      taxIdentifier: '',
      description: '',
      primaryContactName: user?.displayName || '',
      primaryContactEmail: user?.email || '',
      primaryContactPhone: user?.phoneNumber || '',
      isPickupEnabled: true,
      isDeliveryEnabled: true,
      serviceRadiusKm: 5,
      branchName: 'Main Branch',
      branchCode: 'MAIN-01',
      addressLine1: '',
      city: '',
      state: '',
      postalCode: '',
      latitude: '28.6139',
      longitude: '77.2090',
      hours: DEFAULT_HOURS,
      ...(pendingRegistration || {}),
      ...(savedDraft || {}),
    };
    if (!Array.isArray(merged.selectedVerticals) || merged.selectedVerticals.length === 0) {
      merged.selectedVerticals = [merged.businessType || 'RETAIL'];
    }
    if (!merged.slug && merged.tradeName) {
      merged.slug = slugify(merged.tradeName);
    }
    return merged;
  });

  // Persist non-sensitive form draft locally
  useEffect(() => {
    try {
      window.sessionStorage?.setItem(draftStorageKey, JSON.stringify(form));
    } catch {
      // ignore
    }
  }, [draftStorageKey, form]);

  // Load existing vendor if resuming /:vendorId
  useEffect(() => {
    if (!vendorId) {
      setLoadingExisting(false);
      return;
    }
    let active = true;
    setLoadingExisting(true);
    vendorService
      .getVendor(vendorId)
      .then((vendor) => {
        if (!active) return;
        setExistingVendor(vendor);
        const primaryBranch = vendor.branches?.[0];
        setForm((prev) => ({
          ...prev,
          businessType: vendor.businessType || prev.businessType,
          legalName: vendor.legalName || prev.legalName,
          tradeName: vendor.tradeName || prev.tradeName,
          slug: vendor.slug || prev.slug,
          taxIdentifier: vendor.taxIdentifier || prev.taxIdentifier,
          description: vendor.description || prev.description,
          primaryContactName: vendor.primaryContactName || prev.primaryContactName,
          primaryContactEmail: vendor.primaryContactEmail || prev.primaryContactEmail,
          primaryContactPhone: vendor.primaryContactPhone || prev.primaryContactPhone,
          branchName: primaryBranch?.name || prev.branchName,
          branchCode: primaryBranch?.code || prev.branchCode,
          addressLine1: primaryBranch?.addressLine1 || prev.addressLine1,
          city: primaryBranch?.city || prev.city,
          state: primaryBranch?.state || prev.state,
          postalCode: primaryBranch?.postalCode || prev.postalCode,
          latitude: primaryBranch?.latitude != null ? String(primaryBranch.latitude) : prev.latitude,
          longitude: primaryBranch?.longitude != null ? String(primaryBranch.longitude) : prev.longitude,
        }));
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Unable to load vendor application.');
      })
      .finally(() => {
        if (active) setLoadingExisting(false);
      });
    return () => {
      active = false;
    };
  }, [vendorId]);

  // Fetch compliance rules for selected business type
  useEffect(() => {
    let active = true;
    complianceService
      .listRules({ businessType: form.businessType })
      .then((data) => {
        if (active) setRules(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (active) setRules([]);
      });
    return () => {
      active = false;
    };
  }, [form.businessType]);

  const isIdentityLocked = Boolean(
    existingVendor &&
      (existingVendor.isVerified ||
        existingVendor.verificationStatus === 'VERIFIED' ||
        existingVendor.verificationStatus === 'APPROVED')
  );

  const getStepErrors = (targetStep) => {
    const errs = [];
    if (targetStep === 1) {
      if (!form.businessType) errs.push('Business type');
    } else if (targetStep === 2) {
      if (!form.legalName?.trim()) errs.push('Legal business name');
      if (!form.tradeName?.trim()) errs.push('Store display / trade name');
      if (!form.slug?.trim() || form.slug.trim().length < 2) errs.push('Valid store URL slug');
    } else if (targetStep === 3) {
      if (!form.primaryContactName?.trim()) errs.push('Primary contact name');
      if (!form.primaryContactEmail?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.primaryContactEmail.trim())) {
        errs.push('Valid primary contact email');
      }
      if (!form.primaryContactPhone?.trim() || form.primaryContactPhone.replace(/\D/g, '').length < 7) {
        errs.push('Valid primary contact phone');
      }
    } else if (targetStep === 4) {
      if (!form.isPickupEnabled && !form.isDeliveryEnabled) {
        errs.push('At least one fulfillment option (Pickup or Delivery)');
      }
      if (form.isDeliveryEnabled && (!Number.isFinite(Number(form.serviceRadiusKm)) || Number(form.serviceRadiusKm) <= 0)) {
        errs.push('Valid delivery radius');
      }
    } else if (targetStep === 5 && !existingVendor?.branches?.length) {
      if (!form.branchName?.trim()) errs.push('Primary branch name');
      if (!form.addressLine1?.trim()) errs.push('Branch street address');
      if (!form.city?.trim()) errs.push('Branch city');
      if (!form.postalCode?.trim() || form.postalCode.trim().length < 4) errs.push('Valid branch postal code');
    } else if (targetStep === 6) {
      const invalidHour = (form.hours || []).find(
        (h) => !h.isClosed && (!h.openTime || !h.closeTime || h.openTime >= h.closeTime)
      );
      if (invalidHour) {
        errs.push(`Valid opening/closing time for ${invalidHour.label || 'open days'}`);
      }
    }
    return errs;
  };

  const navigateToStep = (nextStep) => {
    if (nextStep <= step) {
      setError('');
      setStep(Math.max(1, nextStep));
      return;
    }
    for (let s = step; s < nextStep; s += 1) {
      const stepErrs = getStepErrors(s);
      if (stepErrs.length > 0) {
        setStep(s);
        setError(`Please complete required fields in Step ${s}: ${stepErrs.join(', ')}`);
        return;
      }
    }
    setError('');
    setStep(Math.min(STEPS.length, nextStep));
  };

  const missingFields = useMemo(() => {
    const missing = [];
    if (!form.businessType) missing.push('Business type');
    if (!form.legalName?.trim()) missing.push('Legal business name');
    if (!form.tradeName?.trim()) missing.push('Store display / trade name');
    if (!form.slug?.trim()) missing.push('Store URL slug');
    if (!form.primaryContactName?.trim()) missing.push('Primary contact name');
    if (!form.primaryContactEmail?.trim()) missing.push('Primary contact email');
    if (!form.primaryContactPhone?.trim()) missing.push('Primary contact phone');
    if (!existingVendor?.branches?.length) {
      if (!form.branchName?.trim()) missing.push('Primary branch name');
      if (!form.addressLine1?.trim()) missing.push('Branch street address');
      if (!form.city?.trim()) missing.push('Branch city');
      if (!form.postalCode?.trim()) missing.push('Branch postal code');
    }
    return missing;
  }, [form, existingVendor]);

  const updateField = (key, value) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'tradeName' && !vendorId && !prev.slugTouched) {
        next.slug = slugify(value);
      }
      return next;
    });
  };

  const handleHourChange = (idx, key, val) => {
    setForm((prev) => ({
      ...prev,
      hours: prev.hours.map((h, i) => (i === idx ? { ...h, [key]: val } : h)),
    }));
  };

  const handleSubmitApplication = async () => {
    if (missingFields.length > 0) {
      setError(`Please complete required fields: ${missingFields.join(', ')}`);
      return;
    }

    setError('');
    setSubmitting(true);
    try {
      let targetVendorId = vendorId || existingVendor?.id;

      if (!targetVendorId) {
        const createdVendor = await vendorService.onboardVendor(
          {
            legalName: form.legalName.trim(),
            tradeName: form.tradeName.trim(),
            slug: slugify(form.slug),
            businessType: form.businessType,
            enabledVerticals: Array.isArray(form.selectedVerticals) && form.selectedVerticals.length > 0
              ? form.selectedVerticals
              : [form.businessType],
            taxIdentifier: form.taxIdentifier?.trim() || undefined,
            description: form.description?.trim() || undefined,
            primaryContactName: form.primaryContactName.trim(),
            primaryContactEmail: form.primaryContactEmail.trim(),
            primaryContactPhone: form.primaryContactPhone.trim(),
          },
          { idempotencyKey }
        );
        targetVendorId = createdVendor.id;
        setExistingVendor(createdVendor);
      } else {
        const allProfileFields = {
          tradeName: form.tradeName.trim(),
          description: form.description?.trim() || undefined,
          primaryContactName: form.primaryContactName.trim(),
          primaryContactEmail: form.primaryContactEmail.trim(),
          primaryContactPhone: form.primaryContactPhone.trim(),
        };
        if (!isIdentityLocked) {
          allProfileFields.legalName = form.legalName.trim();
          allProfileFields.businessType = form.businessType;
          if (form.taxIdentifier?.trim()) {
            allProfileFields.taxIdentifier = form.taxIdentifier.trim();
          }
        }
        const matchedApp = applications.find((a) => a.id === targetVendorId);
        const reqFields = matchedApp?.requestedChanges?.requestedFields || [];
        let updatePayload = allProfileFields;
        if (
          (existingVendor?.status === 'CHANGES_REQUESTED' || matchedApp?.status === 'CHANGES_REQUESTED') &&
          reqFields.length > 0
        ) {
          updatePayload = {};
          for (const key of reqFields) {
            if (allProfileFields[key] !== undefined) {
              updatePayload[key] = allProfileFields[key];
            }
          }
        }
        if (Object.keys(updatePayload).length > 0) {
          await vendorService.updateVendorProfile(targetVendorId, updatePayload);
        }
      }

      // Create primary branch if none exists yet
      if (!existingVendor?.branches?.length) {
        const createdBranch = await branchService.createBranch(
          targetVendorId,
          {
            name: form.branchName.trim(),
            branchCode: form.branchCode?.trim() || 'MAIN-01',
            phoneNumber: (form.branchPhone || form.primaryContactPhone || '').trim(),
            email: form.primaryContactEmail?.trim() || undefined,
            addressLine1: form.addressLine1.trim(),
            city: form.city.trim(),
            state: form.state?.trim() || form.city.trim(),
            postalCode: form.postalCode.trim(),
            latitude: Number(form.latitude) || 28.6139,
            longitude: Number(form.longitude) || 77.209,
            isPrimary: true,
            isPickupEnabled: Boolean(form.isPickupEnabled),
            isDeliveryEnabled: Boolean(form.isDeliveryEnabled),
          },
          { idempotencyKey: `${idempotencyKey}-branch` }
        );

        if (createdBranch?.id) {
          await branchService
            .setOperatingHours(
              createdBranch.id,
              form.hours.map(({ dayOfWeek, openTime, closeTime, isClosed }) => ({
                dayOfWeek,
                openTime,
                closeTime,
                isClosed,
              })),
              { vendorId: targetVendorId }
            )
            .catch(() => null);
        }
      }

      try {
        window.sessionStorage?.removeItem(draftStorageKey);
      } catch {
        // ignore
      }
      clearPendingVendorRegistrationDraft();

      await Promise.all([refetchApplications(), refreshProfile()]);
      if (targetVendorId) {
        refetchBranches?.();
        navigate(`/onboarding/${targetVendorId}/kyc`, { replace: true });
      }
    } catch (err) {
      if (err?.code === 'VENDOR_ALREADY_EXISTS') {
        setError('A Vendor account already exists for this WYNKIE account. Please sign in to continue.');
        if (err?.details?.vendorId && err.details.isIncompleteOnboarding) {
          navigate(`/onboarding/${err.details.vendorId}`, { replace: true });
        }
      } else {
        setError(err?.message || 'Failed to save onboarding application.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingExisting || isApplicationsLoading) {
    return (
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-8 animate-pulse h-80" />
    );
  }

  const isAppUnderReview = (app) =>
    Boolean(
      app &&
        !app.isApproved &&
        (app.status === 'PENDING_VERIFICATION' ||
          app.isUnderReview ||
          ['SUBMITTED', 'UNDER_REVIEW'].includes(String(app.verificationStatus || '').toUpperCase()))
    );
  const matchedVendorApp = vendorId ? (applications || []).find((a) => a.id === vendorId) : null;
  const blockedUnderReviewApp =
    (isAppUnderReview(existingVendor) ? (matchedVendorApp || existingVendor) : null) ||
    (isAppUnderReview(matchedVendorApp) ? matchedVendorApp : null) ||
    (underReviewApplication || null);

  if (blockedUnderReviewApp) {
    return <ApplicationUnderReviewView application={blockedUnderReviewApp} />;
  }

  if (!vendorId && Array.isArray(applications) && applications.length > 0) {
    const existingApp =
      applications.find((a) => ['DRAFT', 'CHANGES_REQUESTED', 'PENDING_VERIFICATION'].includes(a.status)) ||
      applications[0];
    if (existingApp) {
      if (existingApp.isApproved || (existingApp.status === 'ACTIVE' && existingApp.isVerified)) {
        return <Navigate to="/" replace />;
      }
      const nextRoute =
        existingApp.status === 'DRAFT' && existingApp.branchesCount > 0
          ? `/onboarding/${existingApp.id}/kyc`
          : `/onboarding/${existingApp.id}`;
      return <Navigate to={nextRoute} replace />;
    }
  }

  const activeChangesApp =
    matchedVendorApp?.status === 'CHANGES_REQUESTED'
      ? matchedVendorApp
      : existingVendor?.status === 'CHANGES_REQUESTED'
        ? changesRequestedApplication || existingVendor
        : null;

  const businessMeta = getBusinessTypeMeta(form.businessType);

  return (
    <div className="space-y-6">
      {activeChangesApp && (
        <div className="rounded-3xl bg-amber-500/10 border border-amber-500/30 p-5 space-y-2">
          <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
            Changes Requested by WYNKIE Compliance
          </p>
          <p className="text-xs text-[var(--text-main)]">
            {activeChangesApp.requestedChanges?.reason || activeChangesApp.verificationNotes || 'Please update the requested fields and resubmit.'}
          </p>
          {activeChangesApp.requestedChanges?.requestedFields?.length > 0 && (
            <p className="text-[11px] text-[var(--text-muted)]">
              Editable fields requested: <strong>{activeChangesApp.requestedChanges.requestedFields.join(', ')}</strong>
            </p>
          )}
        </div>
      )}
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="font-display font-bold text-xl sm:text-2xl">
                {existingVendor ? `Resume Onboarding: ${existingVendor.tradeName}` : 'New Store Onboarding'}
              </h1>
              {existingVendor && (
                <StatusBadge status={existingVendor.verificationStatus || existingVendor.status} />
              )}
            </div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Step {step} of {STEPS.length} — {STEPS[step - 1].title}
            </p>
          </div>

          {existingVendor && (
            <div className="flex items-center gap-2">
              <Link
                to={`/onboarding/${existingVendor.id}/kyc`}
                className="px-3.5 py-2 rounded-xl bg-[#FF5722]/10 text-[#FF5722] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Go to KYC Docs</span>
              </Link>
            </div>
          )}
        </div>

        {/* Stepper Bar */}
        <div className="mt-5 grid grid-cols-4 sm:grid-cols-8 gap-1.5">
          {STEPS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => navigateToStep(s.id)}
              className={`px-2 py-2 rounded-xl text-[11px] font-bold transition-all truncate ${
                s.id === step
                  ? 'bg-[#FF5722] text-white'
                  : s.id < step
                  ? 'bg-emerald-500/15 text-emerald-600'
                  : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'
              }`}
              title={s.title}
            >
              {s.id}. {s.title.split(' ')[0]}
            </button>
          ))}
        </div>
      </div>

      {isIdentityLocked && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-4 flex items-center gap-3 text-xs font-medium text-amber-700 dark:text-amber-300">
          <Lock className="w-4 h-4 shrink-0" />
          <span>
            Verified store identity fields (Legal Name, Business Type, Tax ID) are locked after KYC approval.
          </span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-500/10 border border-rose-500/25 p-4 flex items-center gap-2.5 text-xs font-semibold text-rose-600"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-5">
        {step === 1 && (
          <div className="space-y-4">
            <h2 className="font-display font-bold text-lg">1. Select What You Sell or Provide</h2>
            <p className="text-xs text-[var(--text-muted)]">
              Tick one or more verticals you operate. Only the tabs you select here will be unlocked in your Vendor Hub after verification.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {CANONICAL_BUSINESS_TYPES.map((type) => {
                const selectedList = Array.isArray(form.selectedVerticals) && form.selectedVerticals.length > 0
                  ? form.selectedVerticals
                  : [form.businessType];
                const selected = selectedList.includes(type.code);
                const toggleVertical = () => {
                  const next = selected
                    ? selectedList.filter((c) => c !== type.code)
                    : [...selectedList, type.code];
                  if (next.length === 0) return; // Require at least one vertical
                  setForm((prev) => ({
                    ...prev,
                    selectedVerticals: next,
                    businessType: next[0],
                  }));
                };
                return (
                  <button
                    key={type.code}
                    type="button"
                    disabled={isIdentityLocked}
                    aria-pressed={selected}
                    onClick={toggleVertical}
                    className={`text-left p-4 rounded-2xl border transition-all disabled:opacity-60 ${
                      selected
                        ? 'border-[#FF5722] bg-[#FF5722]/10 ring-2 ring-[#FF5722]/25'
                        : 'border-[var(--border-line)] bg-[var(--bg-secondary)]/40 hover:border-[#FF5722]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display font-bold text-sm">{type.label}</span>
                      <span className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                        selected ? 'bg-[#FF5722] border-[#FF5722] text-white' : 'border-[var(--border-line)]'
                      }`}>
                        {selected && <CheckCircle2 className="w-3.5 h-3.5" />}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-muted)]">{type.description}</p>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] font-semibold text-[var(--text-muted)]">
              Selected verticals ({(form.selectedVerticals || [form.businessType]).length}):{' '}
              <span className="text-[var(--text-main)]">
                {(form.selectedVerticals || [form.businessType]).map((c) => getBusinessTypeMeta(c).label).join(', ')}
              </span>
            </p>
            {!CANONICAL_BUSINESS_TYPES.some((t) => t.code === form.businessType) && (
              <div className="p-3 rounded-xl bg-[var(--bg-secondary)] text-xs">
                Preserved vertical: <strong>{businessMeta.label}</strong> ({form.businessType})
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <h2 className="font-display font-bold text-lg">2. Legal & Store Identity</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="ob-legal-name" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                  Legal Business Name *
                </label>
                <input
                  id="ob-legal-name"
                  type="text"
                  disabled={isIdentityLocked}
                  value={form.legalName}
                  onChange={(e) => updateField('legalName', e.target.value)}
                  placeholder="Gupta Sweets & Namkeen Pvt Ltd"
                  className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm disabled:opacity-60"
                />
              </div>
              <div>
                <label htmlFor="ob-trade-name" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                  Store Display / Trade Name *
                </label>
                <input
                  id="ob-trade-name"
                  type="text"
                  value={form.tradeName}
                  onChange={(e) => updateField('tradeName', e.target.value)}
                  placeholder="Gupta Sweets & Namkeen"
                  className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                />
              </div>
              <div>
                <label htmlFor="ob-slug" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                  Storefront URL Slug *
                </label>
                <input
                  id="ob-slug"
                  type="text"
                  disabled={Boolean(vendorId)}
                  value={form.slug}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, slug: slugify(e.target.value), slugTouched: true }));
                  }}
                  placeholder="gupta-sweets-noida"
                  className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm disabled:opacity-60"
                />
              </div>
              <div>
                <label htmlFor="ob-tax-id" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                  GSTIN / Tax Identifier (Optional)
                </label>
                <input
                  id="ob-tax-id"
                  type="text"
                  disabled={isIdentityLocked}
                  value={form.taxIdentifier}
                  onChange={(e) => updateField('taxIdentifier', e.target.value.toUpperCase())}
                  placeholder="07ABCPG1234D1Z2"
                  className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm uppercase disabled:opacity-60"
                />
              </div>
            </div>
            <div>
              <label htmlFor="ob-desc" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                Store Description
              </label>
              <textarea
                id="ob-desc"
                rows={3}
                value={form.description}
                onChange={(e) => updateField('description', e.target.value)}
                placeholder="Tell local customers what your store specializes in..."
                className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
              />
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <h2 className="font-display font-bold text-lg">3. Primary Contact & Support</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="ob-contact-name" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                  Contact Name *
                </label>
                <input
                  id="ob-contact-name"
                  type="text"
                  value={form.primaryContactName}
                  onChange={(e) => updateField('primaryContactName', e.target.value)}
                  className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                />
              </div>
              <div>
                <label htmlFor="ob-contact-email" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                  Contact Email *
                </label>
                <input
                  id="ob-contact-email"
                  type="email"
                  value={form.primaryContactEmail}
                  onChange={(e) => updateField('primaryContactEmail', e.target.value)}
                  className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                />
              </div>
              <div>
                <label htmlFor="ob-contact-phone" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                  Contact Phone *
                </label>
                <input
                  id="ob-contact-phone"
                  type="tel"
                  value={form.primaryContactPhone}
                  onChange={(e) => updateField('primaryContactPhone', e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                />
              </div>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <h2 className="font-display font-bold text-lg">4. Fulfillment & Discovery Mode</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex items-start gap-3 p-4 rounded-2xl border border-[var(--border-line)] bg-[var(--bg-secondary)]/40 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.isDeliveryEnabled)}
                  onChange={(e) => updateField('isDeliveryEnabled', e.target.checked)}
                  className="mt-1 accent-[#FF5722]"
                />
                <div>
                  <span className="font-bold text-sm block">Hyperlocal Delivery</span>
                  <span className="text-xs text-[var(--text-muted)]">
                    Accept doorstep delivery orders via WYNKIE partners.
                  </span>
                </div>
              </label>

              <label className="flex items-start gap-3 p-4 rounded-2xl border border-[var(--border-line)] bg-[var(--bg-secondary)]/40 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.isPickupEnabled)}
                  onChange={(e) => updateField('isPickupEnabled', e.target.checked)}
                  className="mt-1 accent-[#FF5722]"
                />
                <div>
                  <span className="font-bold text-sm block">In-Store Self Pickup</span>
                  <span className="text-xs text-[var(--text-muted)]">
                    Allow nearby customers to reserve & collect orders in store.
                  </span>
                </div>
              </label>
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-4">
            <h2 className="font-display font-bold text-lg flex items-center gap-2">
              <MapPin className="w-5 h-5 text-[#FF5722]" />
              <span>5. Primary Store Branch</span>
            </h2>
            {existingVendor?.branches?.length > 0 ? (
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-xs">
                Primary branch <strong>{existingVendor.branches[0].name}</strong> is already registered. Manage all
                branches under{' '}
                <Link to={`/onboarding/${existingVendor.id}/branches`} className="underline font-bold">
                  Branch Management
                </Link>
                .
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="ob-branch-name" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                    Branch Name *
                  </label>
                  <input
                    id="ob-branch-name"
                    type="text"
                    value={form.branchName}
                    onChange={(e) => updateField('branchName', e.target.value)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="ob-branch-code" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                    Branch Code
                  </label>
                  <input
                    id="ob-branch-code"
                    type="text"
                    value={form.branchCode}
                    onChange={(e) => updateField('branchCode', e.target.value)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="ob-branch-addr" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                    Street Address *
                  </label>
                  <input
                    id="ob-branch-addr"
                    type="text"
                    value={form.addressLine1}
                    onChange={(e) => updateField('addressLine1', e.target.value)}
                    placeholder="Shop 14, Sector 62 Market"
                    className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="ob-branch-city" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                    City *
                  </label>
                  <input
                    id="ob-branch-city"
                    type="text"
                    value={form.city}
                    onChange={(e) => updateField('city', e.target.value)}
                    placeholder="Noida"
                    className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="ob-branch-pin" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                    Postal Code *
                  </label>
                  <input
                    id="ob-branch-pin"
                    type="text"
                    value={form.postalCode}
                    onChange={(e) => updateField('postalCode', e.target.value)}
                    placeholder="201309"
                    className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="ob-branch-state" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                    State / Region
                  </label>
                  <input
                    id="ob-branch-state"
                    type="text"
                    value={form.state}
                    onChange={(e) => updateField('state', e.target.value)}
                    placeholder="Punjab"
                    className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="ob-branch-lat" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                    Latitude
                  </label>
                  <input
                    id="ob-branch-lat"
                    type="number"
                    step="0.000001"
                    value={form.latitude}
                    onChange={(e) => updateField('latitude', e.target.value)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="ob-branch-lng" className="block text-xs font-bold text-[var(--text-muted)] mb-1.5">
                    Longitude
                  </label>
                  <input
                    id="ob-branch-lng"
                    type="number"
                    step="0.000001"
                    value={form.longitude}
                    onChange={(e) => updateField('longitude', e.target.value)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
                  />
                </div>
                <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      setError('');
                      try {
                        const coords = await requestBrowserLocation();
                        updateField('latitude', coords.latitude);
                        updateField('longitude', coords.longitude);
                      } catch (geoErr) {
                        setError(geoErr?.message || 'Unable to detect location.');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] hover:border-[#FF5722]/50 text-xs font-bold transition-colors"
                  >
                    <Crosshair className="w-3.5 h-3.5 text-[#FF5722]" />
                    <span>Use Current Store Location</span>
                  </button>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Used only for branch delivery radius; district jurisdiction remains platform-verified.
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {step === 6 && (
          <div className="space-y-4">
            <h2 className="font-display font-bold text-lg flex items-center gap-2">
              <Clock className="w-5 h-5 text-[#FF5722]" />
              <span>6. Weekly Operating Hours</span>
            </h2>
            <div className="space-y-2">
              {form.hours.map((h, idx) => (
                <div
                  key={h.dayOfWeek}
                  className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl bg-[var(--bg-secondary)]/50 border border-[var(--border-line)]"
                >
                  <span className="text-xs font-bold w-24">{h.label}</span>
                  <label className="inline-flex items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={h.isClosed}
                      onChange={(e) => handleHourChange(idx, 'isClosed', e.target.checked)}
                      className="accent-[#FF5722]"
                    />
                    <span>Closed</span>
                  </label>
                  {!h.isClosed && (
                    <div className="flex items-center gap-2">
                      <input
                        type="time"
                        value={h.openTime}
                        onChange={(e) => handleHourChange(idx, 'openTime', e.target.value)}
                        className="px-2.5 py-1 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs"
                      />
                      <span className="text-xs text-[var(--text-muted)]">to</span>
                      <input
                        type="time"
                        value={h.closeTime}
                        onChange={(e) => handleHourChange(idx, 'closeTime', e.target.value)}
                        className="px-2.5 py-1 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs"
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {step === 7 && (
          <div className="space-y-4">
            <h2 className="font-display font-bold text-lg flex items-center gap-2">
              <FileCheck className="w-5 h-5 text-[#FF5722]" />
              <span>7. Required KYC & Compliance Checklist</span>
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              For <strong>{businessMeta.label}</strong>, you will upload these private compliance documents right after
              saving your store draft:
            </p>
            <div className="space-y-2">
              {(rules.length > 0
                ? rules.map((r) => ({
                    title: r.requiredDocumentType.replace(/_/g, ' '),
                    desc: r.description || (r.isMandatory ? 'Mandatory for store activation' : 'Optional'),
                  }))
                : businessMeta.requiredDocsHint.map((h) => ({
                    title: h,
                    desc: 'Required before admin activation',
                  }))
              ).map((item) => (
                <div
                  key={item.title}
                  className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/50 border border-[var(--border-line)] flex items-center justify-between"
                >
                  <div>
                    <p className="text-xs font-bold">{item.title}</p>
                    <p className="text-[11px] text-[var(--text-muted)]">{item.desc}</p>
                  </div>
                  <ShieldCheck className="w-4 h-4 text-[#FF5722]" />
                </div>
              ))}
            </div>
          </div>
        )}

        {step === 8 && (
          <div className="space-y-4">
            <h2 className="font-display font-bold text-lg flex items-center gap-2">
              <Store className="w-5 h-5 text-[#FF5722]" />
              <span>8. Review & Submit Application</span>
            </h2>

            {missingFields.length > 0 ? (
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-xs space-y-1">
                <p className="font-bold text-amber-700 dark:text-amber-300">Missing required fields:</p>
                <ul className="list-disc pl-5 text-[var(--text-muted)]">
                  {missingFields.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-700 dark:text-emerald-300 font-semibold">
                All required business and branch fields are complete. Save to proceed to private KYC document upload.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/50">
                <p className="text-[var(--text-muted)]">Store Name</p>
                <p className="font-bold mt-0.5">{form.tradeName || '—'}</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/50">
                <p className="text-[var(--text-muted)]">Business Type</p>
                <p className="font-bold mt-0.5">{businessMeta.label}</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/50">
                <p className="text-[var(--text-muted)]">Primary Contact</p>
                <p className="font-bold mt-0.5">{form.primaryContactEmail || '—'}</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/50">
                <p className="text-[var(--text-muted)]">Primary Branch</p>
                <p className="font-bold mt-0.5">
                  {form.branchName} {form.city ? `• ${form.city}` : ''}
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl border border-[var(--border-line)] text-[11px] text-[var(--text-muted)]">
              Note: Submitting your application creates a <strong>DRAFT / PENDING_VERIFICATION</strong> store. Store
              activation is performed strictly by WYNKIE Platform Admin after MFA-protected KYC review.
            </div>
          </div>
        )}

        {/* Navigation Footer */}
        <div className="pt-4 border-t border-[var(--border-line)] flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={step === 1 || submitting}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="px-4 py-2.5 rounded-2xl border border-[var(--border-line)] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Previous</span>
          </button>

          {step < STEPS.length ? (
            <button
              type="button"
              onClick={() => navigateToStep(step + 1)}
              className="px-5 py-2.5 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <span>Next Step</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting || missingFields.length > 0}
              onClick={handleSubmitApplication}
              className="px-6 py-2.5 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <span>{submitting ? 'Saving Application...' : 'Save & Continue to KYC'}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
