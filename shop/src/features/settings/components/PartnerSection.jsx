// =========================================================================
// WYNKIE — Settings Sections H & I: Professional Access, Partner Onboarding,
// Business Advertising Inquiry & Verified Vendor SSO Portal Management.
// =========================================================================

import React, { useState, useEffect, useCallback } from 'react';
import {
  Store,
  Bike,
  Megaphone,
  ExternalLink,
  CheckCircle2,
  Clock,
  AlertCircle,
  Loader2,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { userService } from '../../../services/api/userService';
import { partnerService } from '../../../services/api/partnerService';
import { authService } from '../../../services/api/authService';

const BUSINESS_TYPES = [
  { value: 'RETAIL', label: 'Retail & General Store' },
  { value: 'GROCERY', label: 'Grocery & Daily Needs' },
  { value: 'FOOD_BEVERAGE', label: 'Food, Bakery & Beverages' },
  { value: 'PHARMACY', label: 'Pharmacy & Wellness' },
  { value: 'ELECTRONICS', label: 'Electronics & Repairs' },
  { value: 'FASHION', label: 'Fashion & Apparel' },
  { value: 'SERVICES', label: 'Local Home & Pro Services' },
  { value: 'RENTAL', label: 'Equipment & Space Rentals' },
  { value: 'OTHER', label: 'Other Local Business' },
];

const VEHICLE_TYPES = [
  { value: 'TWO_WHEELER_SKIP', hidden: true },
  { value: 'BICYCLE', label: 'Bicycle' },
  { value: 'EV_TWO_WHEELER', label: 'Electric Two-Wheeler (EV)' },
  { value: 'SCOOTER', label: 'Scooter' },
  { value: 'MOTORCYCLE', label: 'Motorcycle' },
  { value: 'VAN', label: 'Cargo Van / 3-Wheeler' },
  { value: 'NONE', label: 'On-Foot Neighbourhood Runner' },
].filter((v) => !v.hidden);

const AVAILABILITY_OPTIONS = [
  { value: 'FULL_TIME', label: 'Full Time' },
  { value: 'PART_TIME', label: 'Part Time' },
  { value: 'WEEKEND', label: 'Weekends & Peak Hours' },
];

function slugifyStore(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function StatusBadge({ status }) {
  const s = String(status || 'PENDING').toUpperCase();
  let cls = 'bg-amber-500/12 text-amber-600 border-amber-500/25';
  if (['ACTIVE', 'APPROVED', 'VERIFIED', 'CONVERTED', 'CONTACTED'].includes(s)) {
    cls = 'bg-emerald-500/12 text-emerald-600 border-emerald-500/25';
  } else if (['REJECTED', 'SUSPENDED', 'TERMINATED', 'CLOSED'].includes(s)) {
    cls = 'bg-rose-500/12 text-rose-500 border-rose-500/25';
  }
  return (
    <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${cls}`}>
      {s.replace(/_/g, ' ')}
    </span>
  );
}

export const PartnerSection = ({ onBanner }) => {
  const { user, refreshUser } = useAuth();

  const [summary, setSummary] = useState({
    vendorApplications: [],
    deliveryApplications: [],
    advertisingInquiries: [],
    vendorPortalAuthorized: false,
    deliveryPortalAuthorized: false,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  // Accordion panels
  const [openPanel, setOpenPanel] = useState(null); // 'vendor' | 'delivery' | 'advertising' | null

  // SSO handoff state
  const [ssoBusyPortal, setSsoBusyPortal] = useState('');
  const [ssoUrlNotice, setSsoUrlNotice] = useState(null);

  // Vendor application form
  const [vendorForm, setVendorForm] = useState({
    legalName: '',
    tradeName: '',
    slug: '',
    businessType: 'RETAIL',
    primaryContactName: '',
    primaryContactEmail: '',
    primaryContactPhone: '',
  });
  const [slugEdited, setSlugEdited] = useState(false);
  const [vendorSubmitting, setVendorSubmitting] = useState(false);
  const [vendorError, setVendorError] = useState('');

  // Delivery partner application form
  const [deliveryForm, setDeliveryForm] = useState({
    fullName: '',
    phoneNumber: '',
    email: '',
    city: '',
    vehicleType: 'SCOOTER',
    drivingLicenseNumber: '',
    serviceArea: '',
    availabilityType: 'FULL_TIME',
  });
  const [deliverySubmitting, setDeliverySubmitting] = useState(false);
  const [deliveryError, setDeliveryError] = useState('');

  // Advertising inquiry form
  const [adForm, setAdForm] = useState({
    businessName: '',
    contactName: '',
    contactEmail: '',
    contactPhone: '',
    city: '',
    category: 'Local Retail',
    monthlyBudgetInr: '',
    campaignGoal: 'Store Visits & Discovery',
    message: '',
    vendorId: '',
  });
  const [adSubmitting, setAdSubmitting] = useState(false);
  const [adError, setAdError] = useState('');

  // Pre-fill sensible contact defaults from authenticated user profile
  useEffect(() => {
    if (!user) return;
    setVendorForm((prev) => ({
      ...prev,
      primaryContactName: prev.primaryContactName || user.fullName || user.displayName || '',
      primaryContactEmail: prev.primaryContactEmail || user.email || '',
      primaryContactPhone: prev.primaryContactPhone || user.phoneNumber || '',
    }));
    setDeliveryForm((prev) => ({
      ...prev,
      fullName: prev.fullName || user.fullName || user.displayName || '',
      phoneNumber: prev.phoneNumber || user.phoneNumber || '',
      email: prev.email || user.email || '',
      city: prev.city || user.location || '',
    }));
    setAdForm((prev) => ({
      ...prev,
      contactName: prev.contactName || user.fullName || user.displayName || '',
      contactEmail: prev.contactEmail || user.email || '',
      contactPhone: prev.contactPhone || user.phoneNumber || '',
      city: prev.city || user.location || '',
    }));
  }, [user]);

  const loadSummary = useCallback(async (signal) => {
    setIsLoading(true);
    setError('');
    try {
      const data = await partnerService.getSummary(signal);
      setSummary({
        vendorApplications: data?.vendorApplications || [],
        deliveryApplications: data?.deliveryApplications || [],
        advertisingInquiries: data?.advertisingInquiries || [],
        vendorPortalAuthorized: Boolean(data?.vendorPortalAuthorized),
        deliveryPortalAuthorized: Boolean(data?.deliveryPortalAuthorized),
      });
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setError(err?.message || 'Unable to load partner and application status.');
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadSummary(controller.signal);
    return () => controller.abort();
  }, [loadSummary]);

  const handleLaunchPortalSso = async (targetPortal) => {
    setSsoBusyPortal(targetPortal);
    setError('');
    try {
      const handoff = await authService.issuePortalSsoHandoff(targetPortal);
      if (!handoff?.targetUrl) {
        throw new Error('Unable to generate authenticated portal handoff link.');
      }
      setSsoUrlNotice({ targetPortal, targetUrl: handoff.targetUrl });
      onBanner?.({
        type: 'success',
        text: `Authorized ${targetPortal === 'VENDOR' ? 'Vendor' : 'Delivery'} Portal session prepared.`,
      });
      if (typeof window !== 'undefined' && typeof window.open === 'function') {
        window.open(handoff.targetUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      const msg = err?.message || 'You are not authorized to access this portal.';
      setError(msg);
      onBanner?.({ type: 'error', text: msg });
    } finally {
      setSsoBusyPortal('');
    }
  };

  const handleSubmitVendor = async (e) => {
    e.preventDefault();
    setVendorError('');
    const computedSlug = slugEdited ? slugifyStore(vendorForm.slug) : slugifyStore(vendorForm.tradeName);
    if (!vendorForm.legalName.trim() || !vendorForm.tradeName.trim() || !computedSlug) {
      setVendorError('Legal name, trade name, and store handle slug are required.');
      return;
    }

    setVendorSubmitting(true);
    try {
      await userService.onboardVendor({
        legalName: vendorForm.legalName.trim(),
        tradeName: vendorForm.tradeName.trim(),
        slug: computedSlug,
        businessType: vendorForm.businessType,
        primaryContactName: vendorForm.primaryContactName.trim(),
        primaryContactEmail: vendorForm.primaryContactEmail.trim(),
        primaryContactPhone: vendorForm.primaryContactPhone.trim(),
      });
      setVendorForm((prev) => ({
        ...prev,
        legalName: '',
        tradeName: '',
        slug: '',
      }));
      setSlugEdited(false);
      setOpenPanel(null);
      await loadSummary();
      await refreshUser?.();
      onBanner?.({
        type: 'success',
        text: 'Vendor onboarding application submitted for KYC verification.',
      });
    } catch (err) {
      setVendorError(err?.message || 'Could not submit vendor application.');
    } finally {
      setVendorSubmitting(false);
    }
  };

  const handleSubmitDelivery = async (e) => {
    e.preventDefault();
    setDeliveryError('');
    if (!deliveryForm.fullName.trim() || !deliveryForm.phoneNumber.trim() || !deliveryForm.city.trim()) {
      setDeliveryError('Full name, phone number, and city are required.');
      return;
    }
    const needsLicense = ['SCOOTER', 'MOTORCYCLE', 'VAN'].includes(deliveryForm.vehicleType);
    if (needsLicense && !deliveryForm.drivingLicenseNumber.trim()) {
      setDeliveryError('Driving license number is required for motorized delivery vehicles.');
      return;
    }

    setDeliverySubmitting(true);
    try {
      await partnerService.submitDeliveryApplication({
        fullName: deliveryForm.fullName.trim(),
        phoneNumber: deliveryForm.phoneNumber.trim(),
        email: deliveryForm.email.trim() || null,
        city: deliveryForm.city.trim(),
        vehicleType: deliveryForm.vehicleType,
        drivingLicenseNumber: deliveryForm.drivingLicenseNumber.trim() || null,
        serviceArea: deliveryForm.serviceArea.trim() || null,
        availabilityType: deliveryForm.availabilityType,
      });
      setOpenPanel(null);
      await loadSummary();
      onBanner?.({
        type: 'success',
        text: 'Delivery partner application submitted for review.',
      });
    } catch (err) {
      setDeliveryError(err?.message || 'Could not submit delivery partner application.');
    } finally {
      setDeliverySubmitting(false);
    }
  };

  const handleSubmitAdvertising = async (e) => {
    e.preventDefault();
    setAdError('');
    if (
      !adForm.businessName.trim() ||
      !adForm.contactName.trim() ||
      !adForm.contactEmail.trim() ||
      !adForm.contactPhone.trim() ||
      !adForm.city.trim()
    ) {
      setAdError('Business name, contact details, and city are required.');
      return;
    }

    setAdSubmitting(true);
    try {
      const created = await partnerService.submitAdvertisingInquiry({
        businessName: adForm.businessName.trim(),
        contactName: adForm.contactName.trim(),
        contactEmail: adForm.contactEmail.trim(),
        contactPhone: adForm.contactPhone.trim(),
        city: adForm.city.trim(),
        category: adForm.category.trim() || null,
        monthlyBudgetInr: adForm.monthlyBudgetInr !== '' ? Number(adForm.monthlyBudgetInr) : null,
        campaignGoal: adForm.campaignGoal.trim(),
        message: adForm.message.trim() || null,
        vendorId: adForm.vendorId || null,
      });
      setAdForm((prev) => ({
        ...prev,
        businessName: '',
        monthlyBudgetInr: '',
        message: '',
      }));
      setOpenPanel(null);
      await loadSummary();
      onBanner?.({
        type: 'success',
        text: `Advertising inquiry ${created?.inquiryNumber || ''} sent to WYNKIE Operations team.`,
      });
    } catch (err) {
      setAdError(err?.message || 'Could not submit advertising inquiry.');
    } finally {
      setAdSubmitting(false);
    }
  };

  // Strict authorization gate for Section I:
  // Customer or DRAFT applicant NEVER sees Manage Vendor Profile.
  const canManageVerifiedVendor = Boolean(
    summary.vendorPortalAuthorized &&
      (user?.isVerifiedVendor || summary.vendorApplications.some((v) => v.isApproved))
  );
  const approvedVendor = summary.vendorApplications.find((v) => v.isApproved);
  const hasActiveDeliveryApp = summary.deliveryApplications.some((app) =>
    ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'].includes(String(app.status || '').toUpperCase())
  );

  return (
    <div className="space-y-5" data-testid="settings-section-partner">
      {error && (
        <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs font-medium flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => loadSummary()}
            className="px-2.5 py-1 rounded-lg bg-rose-500/15 font-bold flex items-center gap-1"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {ssoUrlNotice && (
        <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-xs flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="font-bold text-emerald-700 dark:text-emerald-400 block">
              SSO Link Ready ({ssoUrlNotice.targetPortal === 'VENDOR' ? 'Vendor Portal' : 'Delivery Portal'})
            </span>
            <span className="text-[11px] text-[var(--text-muted)] truncate block">
              Authenticated handoff without re-entering credentials.
            </span>
          </div>
          <a
            href={ssoUrlNotice.targetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold flex items-center gap-1 shrink-0"
          >
            <span>Open Portal</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      )}

      {/* ================================================================= */}
      {/* SECTION I: VERIFIED VENDOR PORTAL MANAGEMENT (Strictly Authorized) */}
      {/* ================================================================= */}
      {canManageVerifiedVendor && (
        <div
          className="bg-emerald-500/8 border border-emerald-500/30 rounded-3xl p-5 shadow-sm space-y-3"
          data-testid="section-manage-vendor-profile"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-sm text-[var(--text-main)]">
                    Manage Vendor Profile
                  </h3>
                  <StatusBadge status="ACTIVE" />
                </div>
                <p className="text-xs text-[var(--text-muted)] pt-0.5">
                  Verified store:{' '}
                  <strong className="text-[var(--text-main)]">
                    {approvedVendor?.tradeName || user?.managedVendorName || 'Your Store'}
                  </strong>
                  . Launch vendor dashboard seamlessly using your verified WYNKIE session.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleLaunchPortalSso('VENDOR')}
              disabled={ssoBusyPortal === 'VENDOR'}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm hover:opacity-95 shrink-0 disabled:opacity-60"
            >
              {ssoBusyPortal === 'VENDOR' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ExternalLink className="w-3.5 h-3.5" />
              )}
              <span>Manage Vendor Profile</span>
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-8 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--brand-primary)]" />
          <span>Checking partner eligibility &amp; application status...</span>
        </div>
      ) : (
        <div className="space-y-4">
          {/* ================================================================= */}
          {/* 1. BECOME A VENDOR                                                 */}
          {/* ================================================================= */}
          <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                  <Store className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-bold text-sm text-[var(--text-main)]">Become a Vendor</h3>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    Open a neighbourhood digital storefront on WYNKIE, tag real products in Wynks, manage multi-branch inventory, and receive verified settlement payouts.
                  </p>
                </div>
              </div>

              {(() => {
                const existingVendorApp = summary.vendorApplications.find((a) =>
                  ['DRAFT', 'PENDING_VERIFICATION', 'CHANGES_REQUESTED', 'ACTIVE'].includes(String(a.status || '').toUpperCase())
                );
                if (existingVendorApp) {
                  const isUnderReviewApp =
                    existingVendorApp.status === 'PENDING_VERIFICATION' ||
                    ['SUBMITTED', 'UNDER_REVIEW'].includes(String(existingVendorApp.verificationStatus || '').toUpperCase());
                  return (
                    <a
                      href="https://vendor.wynkie.in"
                      target="_blank"
                      rel="noreferrer"
                      className="px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0"
                    >
                      <span>{isUnderReviewApp ? 'View Application Under Review' : 'Open Vendor Hub'}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  );
                }
                return (
                  <button
                    type="button"
                    onClick={() => setOpenPanel(openPanel === 'vendor' ? null : 'vendor')}
                    className="px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <span>Start Vendor Application</span>
                    {openPanel === 'vendor' ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                );
              })()}
            </div>

            {summary.vendorApplications.length > 0 && (
              <div className="space-y-2 pt-1">
                <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
                  Your Store Applications
                </span>
                {summary.vendorApplications.map((vApp) => (
                  <div
                    key={vApp.id}
                    className="p-3 rounded-2xl bg-[var(--bg-secondary)]/60 border border-[var(--border-line)] flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-[var(--text-main)]">{vApp.tradeName}</span>
                      <span className="text-[var(--text-muted)]"> • @{vApp.slug} ({vApp.businessType})</span>
                      {vApp.rejectionReason && (
                        <p className="text-[11px] text-rose-500 pt-0.5">{vApp.rejectionReason}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusBadge status={vApp.status} />
                      <StatusBadge status={vApp.verificationStatus} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {openPanel === 'vendor' && (
              <form
                onSubmit={handleSubmitVendor}
                className="pt-3 border-t border-[var(--border-line)] space-y-3 text-xs"
              >
                {vendorError && (
                  <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 flex items-center gap-2">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{vendorError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold block mb-1">Registered Legal Name</label>
                    <input
                      type="text"
                      value={vendorForm.legalName}
                      onChange={(e) => setVendorForm((prev) => ({ ...prev, legalName: e.target.value }))}
                      placeholder="Sharma Bakery Pvt Ltd"
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Public Store Trade Name</label>
                    <input
                      type="text"
                      value={vendorForm.tradeName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setVendorForm((prev) => ({
                          ...prev,
                          tradeName: val,
                          slug: slugEdited ? prev.slug : slugifyStore(val),
                        }));
                      }}
                      placeholder="Sharma Fresh Bakes"
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Store Handle Slug</label>
                    <input
                      type="text"
                      value={vendorForm.slug}
                      onChange={(e) => {
                        setSlugEdited(true);
                        setVendorForm((prev) => ({ ...prev, slug: slugifyStore(e.target.value) }));
                      }}
                      placeholder="sharma-fresh-bakes"
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Business Category</label>
                    <select
                      value={vendorForm.businessType}
                      onChange={(e) => setVendorForm((prev) => ({ ...prev, businessType: e.target.value }))}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                    >
                      {BUSINESS_TYPES.map((bt) => (
                        <option key={bt.value} value={bt.value}>
                          {bt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Primary Contact Name</label>
                    <input
                      type="text"
                      value={vendorForm.primaryContactName}
                      onChange={(e) => setVendorForm((prev) => ({ ...prev, primaryContactName: e.target.value }))}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Primary Contact Email</label>
                    <input
                      type="email"
                      value={vendorForm.primaryContactEmail}
                      onChange={(e) => setVendorForm((prev) => ({ ...prev, primaryContactEmail: e.target.value }))}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                      required
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="font-semibold block mb-1">Primary Contact Phone</label>
                    <input
                      type="tel"
                      value={vendorForm.primaryContactPhone}
                      onChange={(e) => setVendorForm((prev) => ({ ...prev, primaryContactPhone: e.target.value }))}
                      placeholder="+919876543210"
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                      required
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Submitting creates a DRAFT vendor application pending KYC verification.
                  </span>
                  <button
                    type="submit"
                    disabled={vendorSubmitting}
                    className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white font-bold flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {vendorSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{vendorSubmitting ? 'Submitting...' : 'Submit Vendor Application'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* ================================================================= */}
          {/* 2. BECOME A DELIVERY PARTNER                                      */}
          {/* ================================================================= */}
          <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                  <Bike className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="font-bold text-sm text-[var(--text-main)]">Become a Delivery Partner</h3>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    Earn delivering local orders in your neighbourhood. Requirements: 18+ age, smartphone with GPS, and valid license for motorized vehicles.
                  </p>
                </div>
              </div>

              {summary.deliveryPortalAuthorized ? (
                <button
                  type="button"
                  onClick={() => handleLaunchPortalSso('DELIVERY')}
                  disabled={ssoBusyPortal === 'DELIVERY'}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0"
                >
                  {ssoBusyPortal === 'DELIVERY' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ExternalLink className="w-3.5 h-3.5" />
                  )}
                  <span>Open Delivery Portal</span>
                </button>
              ) : !hasActiveDeliveryApp ? (
                <button
                  type="button"
                  onClick={() => setOpenPanel(openPanel === 'delivery' ? null : 'delivery')}
                  className="px-3.5 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] text-xs font-bold text-[var(--text-main)] hover:border-[var(--brand-primary)]/40 flex items-center justify-center gap-1.5 shrink-0"
                >
                  <span>Apply Now</span>
                  {openPanel === 'delivery' ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              ) : null}
            </div>

            {summary.deliveryApplications.length > 0 && (
              <div className="space-y-2 pt-1">
                <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
                  Your Delivery Applications
                </span>
                {summary.deliveryApplications.map((dApp) => (
                  <div
                    key={dApp.id}
                    className="p-3 rounded-2xl bg-[var(--bg-secondary)]/60 border border-[var(--border-line)] flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-[var(--text-main)]">{dApp.applicationNumber}</span>
                      <span className="text-[var(--text-muted)]">
                        {' '}• {dApp.city} • {dApp.vehicleType} ({dApp.availabilityType})
                      </span>
                      {dApp.reviewNotes && (
                        <p className="text-[11px] text-[var(--text-muted)] pt-0.5">{dApp.reviewNotes}</p>
                      )}
                    </div>
                    <StatusBadge status={dApp.status} />
                  </div>
                ))}
              </div>
            )}

            {openPanel === 'delivery' && !hasActiveDeliveryApp && (
              <form
                onSubmit={handleSubmitDelivery}
                className="pt-3 border-t border-[var(--border-line)] space-y-3 text-xs"
              >
                {deliveryError && (
                  <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 flex items-center gap-2">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{deliveryError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold block mb-1">Full Name</label>
                    <input
                      type="text"
                      value={deliveryForm.fullName}
                      onChange={(e) => setDeliveryForm((prev) => ({ ...prev, fullName: e.target.value }))}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Mobile Number</label>
                    <input
                      type="tel"
                      value={deliveryForm.phoneNumber}
                      onChange={(e) => setDeliveryForm((prev) => ({ ...prev, phoneNumber: e.target.value }))}
                      placeholder="+919876543210"
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Email (Optional)</label>
                    <input
                      type="email"
                      value={deliveryForm.email}
                      onChange={(e) => setDeliveryForm((prev) => ({ ...prev, email: e.target.value }))}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">City</label>
                    <input
                      type="text"
                      value={deliveryForm.city}
                      onChange={(e) => setDeliveryForm((prev) => ({ ...prev, city: e.target.value }))}
                      placeholder="Bengaluru"
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Vehicle Type</label>
                    <select
                      value={deliveryForm.vehicleType}
                      onChange={(e) => setDeliveryForm((prev) => ({ ...prev, vehicleType: e.target.value }))}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                    >
                      {VEHICLE_TYPES.map((vt) => (
                        <option key={vt.value} value={vt.value}>
                          {vt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Availability</label>
                    <select
                      value={deliveryForm.availabilityType}
                      onChange={(e) => setDeliveryForm((prev) => ({ ...prev, availabilityType: e.target.value }))}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                    >
                      {AVAILABILITY_OPTIONS.map((av) => (
                        <option key={av.value} value={av.value}>
                          {av.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Preferred Service Area / Locality</label>
                    <input
                      type="text"
                      value={deliveryForm.serviceArea}
                      onChange={(e) => setDeliveryForm((prev) => ({ ...prev, serviceArea: e.target.value }))}
                      placeholder="Indiranagar, Koramangala"
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Driving License Number</label>
                    <input
                      type="text"
                      value={deliveryForm.drivingLicenseNumber}
                      onChange={(e) =>
                        setDeliveryForm((prev) => ({ ...prev, drivingLicenseNumber: e.target.value }))
                      }
                      placeholder="Required for Scooter / Motorcycle / Van"
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={deliverySubmitting}
                    className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white font-bold flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {deliverySubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{deliverySubmitting ? 'Submitting...' : 'Submit Delivery Application'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* ================================================================= */}
          {/* 3. ADVERTISE ON WYNKIE / PROMOTE YOUR BUSINESS                    */}
          {/* ================================================================= */}
          <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                  <Megaphone className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold text-sm text-[var(--text-main)]">
                      Advertise on WYNKIE
                    </h3>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)]">
                      Operations Review Inquiry
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    Submit a business promotion inquiry for local neighbourhood sponsorship opportunities. All inquiries are reviewed directly by our Operations team; no guaranteed impressions are promised online.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setOpenPanel(openPanel === 'advertising' ? null : 'advertising')}
                className="px-3.5 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] text-xs font-bold text-[var(--text-main)] hover:border-[var(--brand-primary)]/40 flex items-center justify-center gap-1.5 shrink-0"
              >
                <span>Submit Inquiry</span>
                {openPanel === 'advertising' ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            {summary.advertisingInquiries.length > 0 && (
              <div className="space-y-2 pt-1">
                <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
                  Submitted Promotion Inquiries
                </span>
                {summary.advertisingInquiries.map((inq) => (
                  <div
                    key={inq.id}
                    className="p-3 rounded-2xl bg-[var(--bg-secondary)]/60 border border-[var(--border-line)] flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-bold text-[var(--text-main)]">{inq.inquiryNumber}</span>
                      <span className="text-[var(--text-muted)]">
                        {' '}• {inq.businessName} ({inq.campaignGoal})
                      </span>
                    </div>
                    <StatusBadge status={inq.status} />
                  </div>
                ))}
              </div>
            )}

            {openPanel === 'advertising' && (
              <form
                onSubmit={handleSubmitAdvertising}
                className="pt-3 border-t border-[var(--border-line)] space-y-3 text-xs"
              >
                {adError && (
                  <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 flex items-center gap-2">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{adError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold block mb-1">Business Name</label>
                    <input
                      type="text"
                      value={adForm.businessName}
                      onChange={(e) => setAdForm((prev) => ({ ...prev, businessName: e.target.value }))}
                      placeholder="Your business or brand name"
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Contact Person</label>
                    <input
                      type="text"
                      value={adForm.contactName}
                      onChange={(e) => setAdForm((prev) => ({ ...prev, contactName: e.target.value }))}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Business Email</label>
                    <input
                      type="email"
                      value={adForm.contactEmail}
                      onChange={(e) => setAdForm((prev) => ({ ...prev, contactEmail: e.target.value }))}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Contact Phone</label>
                    <input
                      type="tel"
                      value={adForm.contactPhone}
                      onChange={(e) => setAdForm((prev) => ({ ...prev, contactPhone: e.target.value }))}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Target City</label>
                    <input
                      type="text"
                      value={adForm.city}
                      onChange={(e) => setAdForm((prev) => ({ ...prev, city: e.target.value }))}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Campaign Goal</label>
                    <input
                      type="text"
                      value={adForm.campaignGoal}
                      onChange={(e) => setAdForm((prev) => ({ ...prev, campaignGoal: e.target.value }))}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                      required
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Business Category</label>
                    <input
                      type="text"
                      value={adForm.category}
                      onChange={(e) => setAdForm((prev) => ({ ...prev, category: e.target.value }))}
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                    />
                  </div>
                  <div>
                    <label className="font-semibold block mb-1">Estimated Monthly Budget (INR)</label>
                    <input
                      type="number"
                      min="0"
                      value={adForm.monthlyBudgetInr}
                      onChange={(e) => setAdForm((prev) => ({ ...prev, monthlyBudgetInr: e.target.value }))}
                      placeholder="Optional (e.g., 5000)"
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                    />
                  </div>

                  {summary.vendorApplications.length > 0 && (
                    <div className="sm:col-span-2">
                      <label className="font-semibold block mb-1">Link to Your Storefront (Optional)</label>
                      <select
                        value={adForm.vendorId}
                        onChange={(e) => setAdForm((prev) => ({ ...prev, vendorId: e.target.value }))}
                        className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)]"
                      >
                        <option value="">General Business Inquiry</option>
                        {summary.vendorApplications.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.tradeName} (@{v.slug})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="sm:col-span-2">
                    <label className="font-semibold block mb-1">Campaign Details &amp; Notes</label>
                    <textarea
                      rows={3}
                      value={adForm.message}
                      onChange={(e) => setAdForm((prev) => ({ ...prev, message: e.target.value }))}
                      placeholder="Describe the neighbourhood launch, store opening, or seasonal campaign you would like our team to review."
                      className="w-full px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] resize-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={adSubmitting}
                    className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white font-bold flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {adSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{adSubmitting ? 'Sending...' : 'Send Advertising Inquiry'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default PartnerSection;
