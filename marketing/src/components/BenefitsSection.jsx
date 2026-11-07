import React from 'react';
import { CheckCircle2, Zap, Heart, Shield, TrendingUp, Store, MessageSquare, IndianRupee } from 'lucide-react';

export const BenefitsSection = () => {
  const customerBenefits = [
    {
      title: 'Fast 30-Minute Neighbourhood Delivery',
      desc: 'Real physical inventory from stores 500m away, not distant mega-warehouses hours or days away.',
    },
    {
      title: 'Zero Cash Hassles (Digital POD)',
      desc: 'Scan a dynamic UPI QR code on the rider phone when your order arrives. Safe, transparent, and digital.',
    },
    {
      title: 'Multi-Store Consolidated Cart',
      desc: 'Order medicines, dinner, and hardware tools together. One delivery fee, one checkout.',
    },
    {
      title: 'Real Products Through Social Video',
      desc: 'Watch authentic short video reels made by local shops and creators before making a decision.',
    },
  ];

  const businessBenefits = [
    {
      title: 'Compete with Big Quick-Commerce Tech',
      desc: 'Keep your neighborhood customers without opening dark stores or losing your identity to aggregator private labels.',
    },
    {
      title: 'Direct Customer Relationships & DMs',
      desc: 'Chat directly with your local community. Build loyal regular buyers who recognize your brand name.',
    },
    {
      title: 'Automated 3PL Rider Logistics',
      desc: 'You pack the order; our integrated 3PL riders (Dunzo/Shadowfax/Shiprocket) pick it up from your counter and deliver.',
    },
    {
      title: 'Transparent Daily Payouts & Easy Split',
      desc: 'No arbitrary 30-day withholding. Authoritative settlements with statutory GST tax invoices and bill of supply.',
    },
  ];

  return (
    <section className="py-20 bg-[var(--bg-main)] border-t border-[var(--border-line)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
        {/* Customer Benefits */}
        <div>
          <div className="text-center max-w-2xl mx-auto space-y-3 mb-12">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--brand-primary)]">
              Section 07 · For Customers
            </span>
            <h2 className="text-3xl sm:text-4xl font-display font-extrabold text-[var(--text-main)]">
              Why Shoppers Love WYNKIE
            </h2>
            <p className="text-sm sm:text-base text-[var(--text-muted)]">
              Everything great about modern quick commerce, combined with the warmth and trust of your neighborhood shops.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {customerBenefits.map((b, idx) => (
              <div
                key={idx}
                className="p-6 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] hover:border-[var(--brand-primary)]/40 transition-all wynkie-card-shadow space-y-3"
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-[var(--text-main)]">
                  {b.title}
                </h3>
                <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                  {b.desc}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Business Benefits */}
        <div id="for-businesses" className="pt-10 border-t border-[var(--border-line)]">
          <div className="text-center max-w-2xl mx-auto space-y-3 mb-12">
            <span className="text-xs font-bold uppercase tracking-wider text-[var(--brand-primary)]">
              Section 08 · For Local Businesses
            </span>
            <h2 className="text-3xl sm:text-4xl font-display font-extrabold text-[var(--text-main)]">
              Empowering Independent Merchants
            </h2>
            <p className="text-sm sm:text-base text-[var(--text-muted)]">
              WYNKIE is built to champion local retailers, restaurants, and service providers against predatory aggregator monopolies.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {businessBenefits.map((b, idx) => (
              <div
                key={idx}
                className="p-6 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] hover:border-[var(--brand-primary)]/40 transition-all wynkie-card-shadow space-y-3"
              >
                <div className="w-10 h-10 rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center">
                  <Store className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-[var(--text-main)]">
                  {b.title}
                </h3>
                <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                  {b.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};

