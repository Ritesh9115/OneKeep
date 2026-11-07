import React from 'react';
import { ClipboardCheck, Upload, Zap, IndianRupee, ArrowRight } from 'lucide-react';

export const VendorOnboardingSection = () => {
  const steps = [
    {
      step: 'Step 1',
      icon: ClipboardCheck,
      title: 'Quick Verification & KYC',
      desc: 'Submit your shop name, address, GSTIN or commercial certificate, and branch contact details.',
    },
    {
      step: 'Step 2',
      icon: Upload,
      title: 'Catalog & Inventory Sync',
      desc: 'Upload items via Excel/CSV, scan barcodes with your smartphone, or connect your existing POS software.',
    },
    {
      step: 'Step 3',
      icon: Zap,
      title: 'Accept Orders & Pack',
      desc: 'Incoming orders chime on your merchant dashboard. Confirm within 5 minutes and pack. Rider arrives at your counter.',
    },
    {
      step: 'Step 4',
      icon: IndianRupee,
      title: 'Automated Payouts',
      desc: 'Settlements are credited directly to your bank account with complete double-entry ledger transparency.',
    },
  ];

  return (
    <section className="py-20 bg-[var(--bg-secondary)] border-t border-[var(--border-line)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--brand-primary)]">
            Section 09 · Partner With Us
          </span>
          <h2 className="text-3xl sm:text-4xl font-display font-extrabold text-[var(--text-main)]">
            Get Your Store Online in Minutes
          </h2>
          <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
            No complex hardware setup or prohibitive upfront fees. WYNKIE gives your local business the power of quick-commerce delivery and social discovery.
          </p>
        </div>

        <div className="mt-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {steps.map((s, idx) => {
            const Icon = s.icon;
            return (
              <div
                key={idx}
                className="p-6 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] flex flex-col justify-between hover:border-[var(--brand-primary)]/40 transition-all wynkie-card-shadow"
              >
                <div>
                  <span className="text-xs font-extrabold uppercase text-[var(--brand-primary)] tracking-wider">
                    {s.step}
                  </span>
                  <div className="w-10 h-10 rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center my-3">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="text-base font-bold text-[var(--text-main)] mb-2">
                    {s.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                    {s.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-12 text-center">
          <a
            href={`${import.meta.env.VITE_SHOP_URL || 'https://shop.wynkie.in'}/signup?role=vendor`}
            className="inline-flex items-center gap-2 px-8 py-3.5 rounded-full bg-gradient-to-r from-[#FF5A1F] to-[#FF9A1F] text-white font-bold text-sm shadow-md hover:shadow-lg hover:opacity-95 transition-all"
          >
            <span>Register Your Business on WYNKIE</span>
            <ArrowRight className="w-4 h-4" />
          </a>
        </div>
      </div>
    </section>
  );
};

