import React from 'react';
import { ShoppingBag, ArrowRight, Store, ShieldCheck, Truck, Check } from 'lucide-react';

export const MultiVendorCartSection = () => {
  return (
    <section className="py-20 bg-[var(--bg-main)] border-t border-[var(--border-line)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--brand-primary)]">
            Section 05 · Universal Commerce
          </span>
          <h2 className="text-3xl sm:text-4xl font-display font-extrabold text-[var(--text-main)]">
            One Multi-Vendor Shopping Cart
          </h2>
          <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
            Other platforms force you to place three separate orders with three separate delivery fees if you need medicine, fresh groceries, and a phone charger. WYNKIE bundles them all into one unified basket.
          </p>
        </div>

        {/* Visual Multi-Vendor Cart Breakdown */}
        <div className="mt-14 max-w-3xl mx-auto bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 sm:p-8 shadow-xl wynkie-card-shadow space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-[var(--border-line)]">
            <div className="flex items-center gap-2">
              <ShoppingBag className="w-5 h-5 text-[var(--brand-primary)]" />
              <span className="font-bold text-sm text-[var(--text-main)]">Unified Checkout Preview</span>
            </div>
            <span className="text-xs font-bold text-emerald-600 bg-emerald-500/10 px-3 py-1 rounded-full">
              2 Stores · 3 Items
            </span>
          </div>

          {/* Store 1 */}
          <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-3">
            <div className="flex items-center justify-between text-xs font-bold text-[var(--text-main)]">
              <span className="flex items-center gap-2">
                <Store className="w-4 h-4 text-orange-500" />
                Sharma Electronics (Branch: Sector 4)
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">Subtotal: ₹699</span>
            </div>
            <div className="p-2.5 bg-[var(--bg-card)] rounded-xl border border-[var(--border-line)] flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--text-main)]">1x MagSafe Fast Charger Cable</span>
              <span className="font-bold text-[var(--brand-primary)]">₹699</span>
            </div>
          </div>

          {/* Store 2 */}
          <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-3">
            <div className="flex items-center justify-between text-xs font-bold text-[var(--text-main)]">
              <span className="flex items-center gap-2">
                <Store className="w-4 h-4 text-emerald-500" />
                Organic Greens & Dairy (Branch: Main Market)
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">Subtotal: ₹240</span>
            </div>
            <div className="p-2.5 bg-[var(--bg-card)] rounded-xl border border-[var(--border-line)] flex items-center justify-between text-xs">
              <span className="font-medium text-[var(--text-main)]">2x Fresh Malai Paneer 250g</span>
              <span className="font-bold text-[var(--brand-primary)]">₹240</span>
            </div>
          </div>

          {/* Order Summary Tally */}
          <div className="pt-2 border-t border-[var(--border-line)] space-y-2 text-xs">
            <div className="flex justify-between text-[var(--text-muted)]">
              <span>Items Total (2 Stores)</span>
              <span>₹939</span>
            </div>
            <div className="flex justify-between text-[var(--text-muted)]">
              <span>Hyperlocal 3PL Delivery Fee</span>
              <span className="text-emerald-600 font-bold">₹35 (Consolidated)</span>
            </div>
            <div className="flex justify-between text-[var(--text-muted)]">
              <span>Taxes & GST (Authoritative Backend)</span>
              <span>₹24</span>
            </div>
            <div className="flex justify-between text-sm sm:text-base font-extrabold text-[var(--text-main)] pt-2 border-t border-[var(--border-line)]">
              <span>Total Payable Amount</span>
              <span className="text-[var(--brand-primary)]">₹998</span>
            </div>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-4">
            <span className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              Pay at Doorstep via Dynamic Cashfree UPI QR
            </span>

            <a
              href={`${import.meta.env.VITE_SHOP_URL || 'https://shop.wynkie.in'}/cart`}
              className="w-full sm:w-auto px-6 py-2.5 rounded-full bg-gradient-to-r from-[#FF5A1F] to-[#FF9A1F] text-white text-xs font-bold shadow hover:opacity-95 transition-all text-center"
            >
              Go to Live Cart
            </a>
          </div>
        </div>
      </div>
    </section>
  );
};

