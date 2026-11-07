import React from 'react';
import { ShieldCheck, QrCode, Lock, Headphones, RefreshCw, FileText } from 'lucide-react';

export const TrustSafetySection = () => {
  const safetyFeatures = [
    {
      icon: QrCode,
      title: 'Digital Pay on Delivery (POD)',
      desc: 'Never fumble for cash change. Pay at your doorstep with dynamic Cashfree UPI QR codes. Zero physical cash handling protects riders and customers alike.',
    },
    {
      icon: Lock,
      title: 'Banking-Grade Data Encryption',
      desc: 'Customer phone numbers are masked, passwords use salted cryptographic hashing, and vendor payout accounts are encrypted using AES-256-GCM.',
    },
    {
      icon: RefreshCw,
      title: 'Transparent Return Windows',
      desc: 'Clear statutory return policies: 2-hour window for perishable groceries and food; standard inspection window for non-perishable consumer goods.',
    },
    {
      icon: FileText,
      title: 'Statutory Invoices & Compliance',
      desc: 'Automatic GST tax invoice generation and Bill of Supply numbering ensuring full Indian tax law compliance for both registered and composite merchants.',
    },
    {
      icon: ShieldCheck,
      title: 'Verified Merchant Badges',
      desc: 'Every business on WYNKIE is physically inspected and authenticated against local municipality and GST registrations.',
    },
    {
      icon: Headphones,
      title: 'Dedicated Local Support',
      desc: 'Human customer care located in your district ready to assist with delivery escalations, returns, or order clarifications.',
    },
  ];

  return (
    <section className="py-20 bg-[var(--bg-main)] border-t border-[var(--border-line)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--brand-primary)]">
            Section 10 · Security & Governance
          </span>
          <h2 className="text-3xl sm:text-4xl font-display font-extrabold text-[var(--text-main)]">
            Safety, Payments & Privacy
          </h2>
          <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
            Built from the ground up on institutional-grade security, authenticated payment gateways, and transparent consumer rights.
          </p>
        </div>

        <div className="mt-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {safetyFeatures.map((f, idx) => {
            const Icon = f.icon;
            return (
              <div
                key={idx}
                className="p-6 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] hover:border-[var(--brand-primary)]/40 transition-all wynkie-card-shadow space-y-3"
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-[var(--text-main)]">
                  {f.title}
                </h3>
                <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                  {f.desc}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};

