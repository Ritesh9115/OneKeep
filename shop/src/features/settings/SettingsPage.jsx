// =========================================================================
// WYNKIE — Complete Settings & Account Management Center (Sections A–I)
// Connects Account/Avatar/OTP Verification, Addresses, Privacy/Blocks,
// Password/Sessions Security, Notifications Matrix, Appearance/Language,
// Shopping Policies, Partner Onboarding, and Authorized Vendor SSO Portal.
// =========================================================================

import React, { useState, useEffect, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  User,
  MapPin,
  Lock,
  Shield,
  Bell,
  Sun,
  ShoppingBag,
  Store,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
} from 'lucide-react';
import { AccountSection } from './components/AccountSection';
import { AddressesSection } from './components/AddressesSection';
import { PrivacySection } from './components/PrivacySection';
import { SecuritySection } from './components/SecuritySection';
import { NotificationsSection } from './components/NotificationsSection';
import { AppearanceSection } from './components/AppearanceSection';
import { ShoppingSection } from './components/ShoppingSection';
import { PartnerSection } from './components/PartnerSection';

export const SETTINGS_SECTIONS = [
  { id: 'account', label: 'Account', icon: User },
  { id: 'addresses', label: 'Addresses', icon: MapPin },
  { id: 'privacy', label: 'Privacy', icon: Lock },
  { id: 'security', label: 'Security', icon: Shield },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'appearance', label: 'Appearance', icon: Sun },
  { id: 'shopping', label: 'Shopping', icon: ShoppingBag },
  { id: 'partner', label: 'Partner Access', icon: Store },
];

export const SettingsPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedSection = searchParams.get('section');
  const validInitial = SETTINGS_SECTIONS.some((s) => s.id === requestedSection)
    ? requestedSection
    : 'account';

  const [activeSection, setActiveSection] = useState(validInitial);
  const [banner, setBanner] = useState(null);

  useEffect(() => {
    if (requestedSection && SETTINGS_SECTIONS.some((s) => s.id === requestedSection)) {
      setActiveSection(requestedSection);
    }
  }, [requestedSection]);

  const handleSelectSection = (sectionId) => {
    setActiveSection(sectionId);
    setBanner(null);
    setSearchParams({ section: sectionId }, { replace: true });
  };

  const handleBanner = useCallback((nextBanner) => {
    setBanner(nextBanner);
  }, []);

  useEffect(() => {
    if (!banner?.text) return undefined;
    const timer = setTimeout(() => setBanner(null), 4000);
    return () => clearTimeout(timer);
  }, [banner]);

  const renderSection = () => {
    switch (activeSection) {
      case 'addresses':
        return <AddressesSection onBanner={handleBanner} />;
      case 'privacy':
        return <PrivacySection onBanner={handleBanner} />;
      case 'security':
        return <SecuritySection onBanner={handleBanner} />;
      case 'notifications':
        return <NotificationsSection onBanner={handleBanner} />;
      case 'appearance':
        return <AppearanceSection onBanner={handleBanner} />;
      case 'shopping':
        return <ShoppingSection />;
      case 'partner':
        return <PartnerSection onBanner={handleBanner} />;
      case 'account':
      default:
        return <AccountSection onBanner={handleBanner} />;
    }
  };

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-6 sm:py-8">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Link
              to="/profile"
              className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--brand-primary)] font-semibold mb-1.5 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Profile</span>
            </Link>
            <h1 className="font-display font-extrabold text-2xl text-[var(--text-main)]">
              Settings &amp; Account
            </h1>
            <p className="text-xs text-[var(--text-muted)] pt-0.5">
              Manage your profile identity, saved addresses, privacy, device security, preferences, and partner access
            </p>
          </div>
        </div>

        {/* Status Banner */}
        {banner?.text && (
          <div
            role="status"
            className={`p-3.5 rounded-2xl text-xs font-semibold flex items-center gap-2 ${
              banner.type === 'error'
                ? 'bg-rose-500/10 border border-rose-500/20 text-rose-500'
                : 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-600'
            }`}
          >
            {banner.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
        )}

        {/* Section Layout: Horizontal pills on mobile, sidebar + panel on md+ */}
        <div className="grid grid-cols-1 md:grid-cols-[230px_minmax(0,1fr)] gap-5 items-start">
          <nav
            aria-label="Settings sections"
            role="tablist"
            className="flex md:flex-col gap-1.5 overflow-x-auto no-scrollbar pb-1 md:pb-0 md:sticky md:top-6 bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl p-2"
          >
            {SETTINGS_SECTIONS.map((sec) => {
              const Icon = sec.icon;
              const isSelected = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  data-testid={`settings-tab-${sec.id}`}
                  onClick={() => handleSelectSection(sec.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors shrink-0 md:w-full text-left ${
                    isSelected
                      ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{sec.label}</span>
                </button>
              );
            })}
          </nav>

          <section aria-live="polite" className="min-w-0">
            {renderSection()}
          </section>
        </div>
      </div>
    </div>
  );
};

export default SettingsPage;
