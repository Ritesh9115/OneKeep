import React, { useState } from 'react';
import { Tag, X, ChevronDown, ChevronUp, Sparkles, AlertCircle, CheckCircle2 } from 'lucide-react';

export function formatInrAmount(amount) {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Interactive Coupon Code Input + Available Coupons Picker.
 * All validation and discount math comes exclusively from the server.
 */
export function CouponPromoPanel({
  appliedCouponCode = null,
  availableCoupons = [],
  onApplyCoupon,
  onRemoveCoupon,
  isBusy = false,
  couponNotice = null,
}) {
  const [codeInput, setCodeInput] = useState('');
  const [localError, setLocalError] = useState(null);
  const [showAvailable, setShowAvailable] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleaned = codeInput.trim().toUpperCase();
    if (!cleaned) {
      setLocalError('Enter a coupon code to apply.');
      return;
    }
    setLocalError(null);
    try {
      await onApplyCoupon?.(cleaned);
      setCodeInput('');
    } catch (err) {
      setLocalError(err?.message || 'Unable to apply this coupon code.');
    }
  };

  const handlePickCoupon = async (code) => {
    setLocalError(null);
    try {
      await onApplyCoupon?.(code);
      setShowAvailable(false);
    } catch (err) {
      setLocalError(err?.message || 'Coupon could not be applied to current items.');
    }
  };

  return (
    <div className="space-y-2.5 pt-2 border-t border-[var(--border-line)]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-[var(--text-main)] flex items-center gap-1.5">
          <Tag className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
          <span>Promo / Coupon Code</span>
        </span>

        {Array.isArray(availableCoupons) && availableCoupons.length > 0 && !appliedCouponCode && (
          <button
            type="button"
            onClick={() => setShowAvailable((prev) => !prev)}
            className="text-[11px] font-semibold text-[var(--brand-primary)] hover:underline inline-flex items-center gap-0.5"
          >
            <span>
              {showAvailable ? 'Hide offers' : `View ${availableCoupons.length} available`}
            </span>
            {showAvailable ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        )}
      </div>

      {appliedCouponCode ? (
        <div className="p-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0 text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <div className="min-w-0">
              <span className="font-bold font-mono">{appliedCouponCode}</span>
              <span className="ml-1.5 text-[11px] opacity-90">applied</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setLocalError(null);
              onRemoveCoupon?.();
            }}
            disabled={isBusy}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--border-line)] text-[11px] font-semibold text-[var(--text-main)] hover:text-red-500 transition-colors disabled:opacity-50"
            aria-label={`Remove coupon ${appliedCouponCode}`}
          >
            <X className="w-3 h-3" />
            <span>Remove</span>
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={codeInput}
            onChange={(e) => {
              setCodeInput(e.target.value.toUpperCase());
              if (localError) setLocalError(null);
            }}
            placeholder="Enter promo code"
            disabled={isBusy}
            maxLength={50}
            aria-label="Promo code"
            className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] text-xs font-mono uppercase text-[var(--text-main)] placeholder:normal-case placeholder:font-sans placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)]"
          />
          <button
            type="submit"
            disabled={isBusy || !codeInput.trim()}
            className="px-3.5 py-2 rounded-xl bg-[var(--text-main)] text-[var(--bg-main)] text-xs font-bold hover:opacity-90 transition-opacity disabled:opacity-40 shrink-0"
          >
            Apply
          </button>
        </form>
      )}

      {(localError || couponNotice) && (
        <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-700 dark:text-amber-300 flex items-start gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{localError || couponNotice}</span>
        </div>
      )}

      {showAvailable && !appliedCouponCode && availableCoupons.length > 0 && (
        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
          {availableCoupons.map((c) => {
            const minCart = Number(c.minEligibleSubtotalAmount || 0);
            const canApply = c.eligibleNow !== false;
            return (
              <div
                key={c.id || c.code}
                className="p-2.5 rounded-2xl border border-[var(--border-line)] bg-[var(--bg-secondary)] flex items-center justify-between gap-2 text-[11px]"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono font-bold text-[var(--text-main)] px-1.5 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-line)]">
                      {c.code}
                    </span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      {c.discountLabel}
                    </span>
                  </div>
                  <p className="text-[var(--text-muted)] truncate">
                    {c.name}
                    {minCart > 0 ? ` · Min ₹${formatInrAmount(minCart)}` : ''}
                  </p>
                  {c.ineligibilityMessage && !canApply && (
                    <p className="text-[10px] text-amber-600 dark:text-amber-400">
                      {c.ineligibilityMessage}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={isBusy || !canApply}
                  onClick={() => handlePickCoupon(c.code)}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--brand-primary)] text-white font-bold text-[11px] shrink-0 disabled:opacity-40 hover:opacity-90 transition-opacity"
                >
                  Apply
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Authoritative Appendix D Transparent Pricing Breakdown.
 * Renders ONLY real applicable charges supplied by backend calculations.
 */
export function AppendixDPricingBreakdown({
  subtotalAmount = 0,
  vendorDiscountAmount = 0,
  platformCouponDiscount = 0,
  otherDiscountAmount = 0,
  discountAmount = 0,
  appliedCouponCode = null,
  deliveryFeeAmount = 0,
  deliveryEvaluated = true,
  packagingFeeAmount = 0,
  platformFeeAmount = 0,
  taxAmount = 0,
  totalAmount = 0,
  mrpSavingsAmount = 0,
  isGroupCart = false,
  isQuoting = false,
  totalLabel = 'Total Payable',
}) {
  const subtotal = Number(subtotalAmount || 0);
  const vendorDiscount = Number(vendorDiscountAmount || 0);
  const platformDiscount = Number(platformCouponDiscount || 0);
  const otherDiscount = Number(otherDiscountAmount || 0);
  const legacyDiscount = Number(discountAmount || 0);
  const hasTypedDiscount = vendorDiscount > 0 || platformDiscount > 0 || otherDiscount > 0;
  const fallbackDiscount = !hasTypedDiscount && legacyDiscount > 0 ? legacyDiscount : 0;

  const deliveryFee = Number(deliveryFeeAmount || 0);
  const packagingFee = Number(packagingFeeAmount || 0);
  const platformFee = Number(platformFeeAmount || 0);
  const tax = Number(taxAmount || 0);
  const finalTotal = Number(totalAmount || 0);
  const mrpSavings = Number(mrpSavingsAmount || 0);

  return (
    <div className="pt-3 border-t border-[var(--border-line)] space-y-2 text-xs">
      <div className="flex justify-between text-[var(--text-muted)]">
        <span>Merchandise Subtotal</span>
        <span className="font-semibold text-[var(--text-main)]">₹{formatInrAmount(subtotal)}</span>
      </div>

      {vendorDiscount > 0 && (
        <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
          <span>
            Vendor Discount{appliedCouponCode && platformDiscount === 0 ? ` (${appliedCouponCode})` : ''}
          </span>
          <span className="font-semibold">-₹{formatInrAmount(vendorDiscount)}</span>
        </div>
      )}

      {platformDiscount > 0 && (
        <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
          <span>
            Platform Coupon{appliedCouponCode ? ` (${appliedCouponCode})` : ''}
          </span>
          <span className="font-semibold">-₹{formatInrAmount(platformDiscount)}</span>
        </div>
      )}

      {otherDiscount > 0 && (
        <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
          <span>Other Eligible Discount</span>
          <span className="font-semibold">-₹{formatInrAmount(otherDiscount)}</span>
        </div>
      )}

      {fallbackDiscount > 0 && (
        <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
          <span>
            Coupon Discount{appliedCouponCode ? ` (${appliedCouponCode})` : ''}
          </span>
          <span className="font-semibold">-₹{formatInrAmount(fallbackDiscount)}</span>
        </div>
      )}

      <div className="flex justify-between text-[var(--text-muted)]">
        <span>Delivery Fee</span>
        <span className="font-semibold text-[var(--text-main)]">
          {isQuoting
            ? 'Calculating...'
            : !deliveryEvaluated
            ? 'Evaluated at checkout'
            : deliveryFee === 0
            ? 'FREE'
            : `₹${formatInrAmount(deliveryFee)}`}
        </span>
      </div>

      {packagingFee > 0 && (
        <div className="flex justify-between text-[var(--text-muted)]">
          <span>Packaging Fee</span>
          <span className="font-semibold text-[var(--text-main)]">₹{formatInrAmount(packagingFee)}</span>
        </div>
      )}

      {platformFee > 0 && (
        <div className="flex justify-between text-[var(--text-muted)]">
          <span>{isGroupCart ? 'Group Checkout Platform Fee' : 'Platform Fee'}</span>
          <span className="font-semibold text-[var(--text-main)]">₹{formatInrAmount(platformFee)}</span>
        </div>
      )}

      {tax > 0 && (
        <div className="flex justify-between text-[var(--text-muted)]">
          <span>Taxes (GST)</span>
          <span className="font-semibold text-[var(--text-main)]">₹{formatInrAmount(tax)}</span>
        </div>
      )}

      <div className="pt-2 border-t border-[var(--border-line)] flex justify-between text-sm">
        <span className="font-bold text-[var(--text-main)]">{totalLabel}</span>
        <span className="font-extrabold text-[var(--brand-primary)] text-base">
          ₹{formatInrAmount(finalTotal)}
        </span>
      </div>

      {mrpSavings > 0 && (
        <div className="flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400 pt-1">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>Catalog MRP savings already included in item prices: ₹{formatInrAmount(mrpSavings)}</span>
        </div>
      )}
    </div>
  );
}
