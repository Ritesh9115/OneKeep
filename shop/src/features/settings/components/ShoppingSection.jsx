// =========================================================================
// WYNKIE — Settings Section G: Shopping, Orders, Saved Items & Payment Policy
// Links directly to genuine Order history, Saved bookmarks, and Cart views
// while truthfully documenting Cashfree & Digital-only POD checkout rules.
// =========================================================================

import React from 'react';
import { Link } from 'react-router-dom';
import {
  ShoppingBag,
  Bookmark,
  ShoppingCart,
  CreditCard,
  QrCode,
  Tag,
  ChevronRight,
  ShieldCheck,
} from 'lucide-react';

export const ShoppingSection = () => {
  return (
    <div className="space-y-4" data-testid="settings-section-shopping">
      {/* Quick Shopping Destinations */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-3">
        <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
          <ShoppingBag className="w-4 h-4 text-[var(--brand-primary)]" />
          <span>Shopping &amp; Activity</span>
        </h3>

        <div className="divide-y divide-[var(--border-line)] text-xs">
          <Link
            to="/orders"
            className="py-3 first:pt-1 flex items-center justify-between group hover:text-[var(--brand-primary)] transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-2xl bg-[var(--bg-secondary)] flex items-center justify-center text-[var(--brand-primary)]">
                <ShoppingBag className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-[var(--text-main)] group-hover:text-[var(--brand-primary)] block">
                  My Orders &amp; Cancellations
                </span>
                <span className="text-[var(--text-muted)]">
                  Track status, receipts, refunds &amp; eligible cancellations
                </span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)] group-hover:translate-x-0.5 transition-transform" />
          </Link>

          <Link
            to="/profile"
            className="py-3 flex items-center justify-between group hover:text-[var(--brand-primary)] transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-2xl bg-[var(--bg-secondary)] flex items-center justify-center text-[var(--brand-primary)]">
                <Bookmark className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-[var(--text-main)] group-hover:text-[var(--brand-primary)] block">
                  Saved Posts &amp; Items
                </span>
                <span className="text-[var(--text-muted)]">
                  View posts and storefront finds bookmarked on your profile
                </span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)] group-hover:translate-x-0.5 transition-transform" />
          </Link>

          <Link
            to="/cart"
            className="py-3 last:pb-1 flex items-center justify-between group hover:text-[var(--brand-primary)] transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-2xl bg-[var(--bg-secondary)] flex items-center justify-center text-[var(--brand-primary)]">
                <ShoppingCart className="w-4 h-4" />
              </div>
              <div>
                <span className="font-bold text-[var(--text-main)] group-hover:text-[var(--brand-primary)] block">
                  Cart, Coupons &amp; Checkout Quote
                </span>
                <span className="text-[var(--text-muted)]">
                  Apply verified promo codes and inspect full pricing breakdowns
                </span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)] group-hover:translate-x-0.5 transition-transform" />
          </Link>
        </div>
      </div>

      {/* Payment Security & Policies */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-3 text-xs">
        <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
          <CreditCard className="w-4 h-4 text-[var(--brand-primary)]" />
          <span>Payment Methods &amp; Policies</span>
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/60 border border-[var(--border-line)] space-y-1">
            <div className="flex items-center gap-1.5 font-bold text-[var(--text-main)]">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>Prepaid via Cashfree</span>
            </div>
            <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
              UPI, Cards &amp; Netbanking are processed directly through Cashfree&apos;s encrypted hosted session. Raw card numbers are never stored in browser storage.
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)]/60 border border-[var(--border-line)] space-y-1">
            <div className="flex items-center gap-1.5 font-bold text-[var(--text-main)]">
              <QrCode className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
              <span>Pay on Delivery (Digital Only)</span>
            </div>
            <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
              Supported orders can be settled via dynamic UPI QR verification at doorstep delivery. Physical cash COD is not accepted.
            </p>
          </div>
        </div>

        <div className="p-3 rounded-2xl bg-[var(--brand-primary)]/8 border border-[var(--brand-primary)]/20 flex items-start gap-2 text-[11px] text-[var(--text-main)]">
          <Tag className="w-3.5 h-3.5 text-[var(--brand-primary)] shrink-0 mt-0.5" />
          <span>
            Coupon eligibility and multi-vendor price totals are always calculated server-side in Cart and Checkout before payment creation.
          </span>
        </div>
      </div>
    </div>
  );
};

export default ShoppingSection;
