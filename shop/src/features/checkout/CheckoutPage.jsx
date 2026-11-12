// =========================================================================
// WYNKIE — Checkout Page
// End-to-end backend-verified checkout:
//   Saved Addresses -> POST /checkout/quote -> POST /checkout
//   -> POST /payments/initiate (DIGITAL_POD or CASHFREE)
//   -> Cashfree SDK v3 Modal / Return URL -> POST /payments/verify -> Order Detail
// =========================================================================

import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  MapPin,
  CreditCard,
  QrCode,
  Clock,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Plus,
  Navigation,
  X,
  Store,
} from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { cartService } from '../../services/api/cartService';
import { checkoutService } from '../../services/api/checkoutService';
import { userService } from '../../services/api/userService';
import { openCashfreeCheckout } from '../../services/payments/cashfreeSdk';
import {
  CouponPromoPanel,
  AppendixDPricingBreakdown,
} from '../../components/cart/PricingBreakdownCard';
import { WynkieLoader, SafeImage } from '../../components/ui';

export const CheckoutPage = () => {
  const { cart, applyCoupon, removeCoupon, refreshCart } = useCart();
  const { user } = useAuth();
  const [availableCoupons, setAvailableCoupons] = useState([]);
  const [directCouponCode, setDirectCouponCode] = useState(null);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  // Saved addresses state
  const [addresses, setAddresses] = useState([]);
  const [isLoadingAddresses, setIsLoadingAddresses] = useState(true);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [showAddAddress, setShowAddAddress] = useState(false);
  const [addressError, setAddressError] = useState(null);
  const [isSavingAddress, setIsSavingAddress] = useState(false);
  const [addressForm, setAddressForm] = useState({
    addressLabel: 'Home',
    recipientName: user?.displayName || user?.name || '',
    recipientPhone: user?.phoneNumber || user?.phone || '',
    addressLine1: '',
    addressLine2: '',
    landmark: '',
    city: '',
    state: '',
    postalCode: '',
    latitude: '',
    longitude: '',
    isDefaultDelivery: true,
  });

  // Authoritative Quote state
  const [quote, setQuote] = useState(null);
  const [isQuoting, setIsQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState(null);

  // Payment method ('CASHFREE' prepaid or 'DIGITAL_POD' UPI QR on delivery; cash COD forbidden)
  const [paymentMethod, setPaymentMethod] = useState('CASHFREE');
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);
  const [paymentStageMessage, setPaymentStageMessage] = useState('');
  const [orderError, setOrderError] = useState(null);
  const [pendingOrderInfo, setPendingOrderInfo] = useState(null);

  // Cashfree Return URL Verification State (?order_id=...&payment_intent_id=...)
  const returnOrderId = searchParams.get('order_id');
  const returnIntentId = searchParams.get('payment_intent_id');
  const [isVerifyingReturn, setIsVerifyingReturn] = useState(Boolean(returnOrderId || returnIntentId));
  const [returnVerificationError, setReturnVerificationError] = useState(null);

  // 5-minute stock lock timer (updated from real checkout.expiresAt when created)
  const [reservationExpiresAt, setReservationExpiresAt] = useState(null);
  const [timeLeft, setTimeLeft] = useState(300);

  useEffect(() => {
    if (!reservationExpiresAt) return;
    const updateRemaining = () => {
      const diff = Math.max(0, Math.floor((new Date(reservationExpiresAt).getTime() - Date.now()) / 1000));
      setTimeLeft(diff);
    };
    updateRemaining();
    const interval = setInterval(updateRemaining, 1000);
    return () => clearInterval(interval);
  }, [reservationExpiresAt]);

  const formatTimer = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  // Verify gateway redirect return params if returning from hosted Cashfree flow
  useEffect(() => {
    if (!returnOrderId && !returnIntentId) return;
    let active = true;

    async function verifyGatewayReturn() {
      setIsVerifyingReturn(true);
      setReturnVerificationError(null);
      try {
        const res = await checkoutService.verifyPayment({
          customerOrderId: returnOrderId || undefined,
          paymentIntentId: returnIntentId || undefined,
        });
        if (!active) return;

        if (res?.verified) {
          await refreshCart();
          navigate(`/orders/${res.customerOrderId}`, {
            replace: true,
            state: {
              newOrderPlaced: true,
              paymentVerified: true,
              orderNumber: res.orderNumber,
            },
          });
        } else {
          setReturnVerificationError(
            res?.message || 'Payment could not be verified as paid yet.'
          );
          setPendingOrderInfo({
            orderId: res?.customerOrderId || returnOrderId,
            orderNumber: res?.orderNumber || '',
            paymentIntentId: res?.paymentIntentId || returnIntentId,
            gatewayStatus: res?.gatewayStatus || 'PENDING',
          });
          setIsVerifyingReturn(false);
        }
      } catch (err) {
        if (!active) return;
        setReturnVerificationError(err?.message || 'Unable to verify payment status with gateway.');
        setIsVerifyingReturn(false);
      }
    }

    verifyGatewayReturn();
    return () => {
      active = false;
    };
  }, [returnOrderId, returnIntentId, navigate, refreshCart]);

  // Load real saved addresses from backend
  const loadAddresses = useCallback(async () => {
    setIsLoadingAddresses(true);
    setAddressError(null);
    try {
      const list = await userService.listAddresses();
      setAddresses(list);
      if (list.length > 0) {
        const defaultAddr = list.find((a) => a.isDefaultDelivery) || list[0];
        setSelectedAddressId((prev) =>
          prev && list.some((a) => a.id === prev) ? prev : defaultAddr.id
        );
      } else {
        setSelectedAddressId('');
        setShowAddAddress(true);
      }
    } catch (err) {
      setAddressError(err?.message || 'Unable to load saved delivery addresses.');
    } finally {
      setIsLoadingAddresses(false);
    }
  }, []);

  useEffect(() => {
    loadAddresses();
  }, [loadAddresses]);

  useEffect(() => {
    if (!addressForm.recipientName && (user?.displayName || user?.name)) {
      setAddressForm((prev) => ({
        ...prev,
        recipientName: prev.recipientName || user.displayName || user.name || '',
        recipientPhone: prev.recipientPhone || user.phoneNumber || user.phone || '',
      }));
    }
  }, [user, addressForm.recipientName]);

  // Fetch available active coupons for quick apply on Checkout
  useEffect(() => {
    if (!cart?.items || cart.items.length === 0) {
      setAvailableCoupons([]);
      return;
    }
    const controller = new AbortController();
    cartService
      .getAvailableCoupons(cart.id || undefined, controller.signal)
      .then((list) => setAvailableCoupons(list))
      .catch(() => {});
    return () => controller.abort();
  }, [cart?.id, cart?.items, cart?.appliedCouponCode]);

  const effectiveCheckoutCoupon = cart?.id
    ? cart.appliedCouponCode || undefined
    : directCouponCode || undefined;

  // Fetch authoritative server quote whenever cart items, coupon, or selected address change
  useEffect(() => {
    if (!cart?.items || cart.items.length === 0) {
      setQuote(null);
      return;
    }

    const abortController = new AbortController();
    setIsQuoting(true);
    setQuoteError(null);

    const payload = {
      ...(cart.id ? { cartId: cart.id } : {}),
      ...(selectedAddressId ? { shippingAddressId: selectedAddressId } : {}),
      ...(effectiveCheckoutCoupon ? { couponCode: effectiveCheckoutCoupon } : {}),
    };

    if (!cart.id) {
      payload.items = cart.items.map((item) => ({
        listingVariantId: item.listingVariantId || item.variantId,
        vendorId: item.vendorId,
        branchId: item.branchId,
        quantity: item.quantity || 1,
        selectedOptions: item.selectedOptions,
      }));
    }

    checkoutService
      .getQuote(payload, abortController.signal)
      .then((data) => {
        setQuote(data);
        setIsQuoting(false);
      })
      .catch((err) => {
        if (err.code !== 'TIMEOUT' && err.name !== 'AbortError') {
          setQuoteError(err.message || 'Unable to compute authoritative order quote');
          setIsQuoting(false);
        }
      });

    return () => abortController.abort();
  }, [cart?.id, cart?.items, effectiveCheckoutCoupon, selectedAddressId]);

  const handleUseCurrentLocation = () => {
    if (!navigator.geolocation) {
      setAddressError('Geolocation is not supported by your browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setAddressForm((prev) => ({
          ...prev,
          latitude: pos.coords.latitude.toFixed(6),
          longitude: pos.coords.longitude.toFixed(6),
        }));
      },
      (err) => {
        setAddressError(err?.message || 'Unable to capture current GPS coordinates.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleSaveAddress = async (e) => {
    e.preventDefault();
    setAddressError(null);

    if (
      !addressForm.recipientName.trim() ||
      !addressForm.recipientPhone.trim() ||
      !addressForm.addressLine1.trim() ||
      !addressForm.city.trim() ||
      !addressForm.state.trim() ||
      !addressForm.postalCode.trim()
    ) {
      setAddressError('Please fill in all required address fields.');
      return;
    }

    setIsSavingAddress(true);
    try {
      const created = await userService.createAddress({
        ...addressForm,
        latitude: addressForm.latitude ? Number(addressForm.latitude) : undefined,
        longitude: addressForm.longitude ? Number(addressForm.longitude) : undefined,
      });
      setAddresses((prev) => [created, ...prev]);
      setSelectedAddressId(created.id);
      setShowAddAddress(false);
      setAddressForm((prev) => ({
        ...prev,
        addressLine1: '',
        addressLine2: '',
        landmark: '',
        city: '',
        state: '',
        postalCode: '',
      }));
    } catch (err) {
      setAddressError(err?.message || 'Unable to save address.');
    } finally {
      setIsSavingAddress(false);
    }
  };

  const hasDeliveryZoneBlocker = Boolean(
    quote?.vendorQuotes?.some((vq) => vq.isWithinDelivery === false)
  );

  const handlePlaceOrder = async () => {
    setOrderError(null);
    setPendingOrderInfo(null);

    if (!selectedAddressId) {
      setOrderError('Please select or add a delivery address before placing your order.');
      return;
    }

    if (hasDeliveryZoneBlocker) {
      setOrderError(
        'One or more stores cannot deliver to your selected address. Please choose a closer address or update your cart.'
      );
      return;
    }

    setIsPlacingOrder(true);
    setPaymentStageMessage('Reserving live inventory & locking prices...');

    try {
      const checkoutPayload = {
        ...(cart.id ? { cartId: cart.id } : {}),
        shippingAddressId: selectedAddressId,
        billingAddressId: selectedAddressId,
        reservationTtlMinutes: 5,
        items: cart.items.map((item) => ({
          listingVariantId: item.listingVariantId || item.variantId,
          vendorId: item.vendorId,
          branchId: item.branchId,
          quantity: item.quantity || 1,
          ...(item.selectedOptions && Object.keys(item.selectedOptions).length > 0
            ? { selectedOptions: item.selectedOptions }
            : {}),
        })),
        ...(quote?.appliedCouponCode ? { couponCode: quote.appliedCouponCode } : {}),
      };

      const sessionRes = await checkoutService.createCheckout(checkoutPayload);
      if (sessionRes?.expiresAt) {
        setReservationExpiresAt(sessionRes.expiresAt);
      }

      if (paymentMethod === 'DIGITAL_POD') {
        setPaymentStageMessage('Confirming Digital Pay on Delivery order...');
        const podRes = await checkoutService.initiatePayment({
          checkoutSessionId: sessionRes.sessionId,
          paymentMethodType: 'DIGITAL_POD',
          gatewayProvider: 'INTERNAL_MOCK',
        });

        await refreshCart();
        navigate(`/orders/${podRes.customerOrderId}`, {
          state: {
            newOrderPlaced: true,
            orderNumber: podRes.orderNumber,
            paymentMethod: 'DIGITAL_POD',
          },
        });
        return;
      }

      // Cashfree Online Prepaid Checkout
      setPaymentStageMessage('Connecting to Cashfree Checkout...');
      const payRes = await checkoutService.initiatePayment({
        checkoutSessionId: sessionRes.sessionId,
        paymentMethodType: 'UPI',
        gatewayProvider: 'CASHFREE',
      });

      if (!payRes?.paymentSessionId) {
        throw new Error('Cashfree payment session could not be initialized by the server.');
      }

      setPaymentStageMessage('Complete payment in Cashfree popup...');
      const sdkResult = await openCashfreeCheckout({
        paymentSessionId: payRes.paymentSessionId,
        environment: payRes.environment || 'sandbox',
        redirectTarget: '_modal',
      });

      // Verify strictly via backend gateway query after modal closes / completes
      setPaymentStageMessage('Verifying payment with Cashfree...');
      const paymentIntentId = payRes.paymentIntentId || payRes.paymentIntent?.id;
      const verifyRes = await checkoutService.verifyPayment({
        paymentIntentId,
        customerOrderId: payRes.customerOrderId,
      });

      if (verifyRes?.verified) {
        await refreshCart();
        navigate(`/orders/${payRes.customerOrderId}`, {
          state: {
            newOrderPlaced: true,
            paymentVerified: true,
            orderNumber: verifyRes.orderNumber || payRes.orderNumber,
          },
        });
        return;
      }

      const failMsg =
        sdkResult?.error?.message ||
        verifyRes?.message ||
        'Payment was not completed at the gateway.';
      setOrderError(failMsg);
      setPendingOrderInfo({
        orderId: payRes.customerOrderId,
        orderNumber: payRes.orderNumber,
        paymentIntentId,
        gatewayStatus: verifyRes?.gatewayStatus || 'PENDING',
      });
    } catch (err) {
      setOrderError(err?.message || 'Unable to place order. Please try again.');
    } finally {
      setIsPlacingOrder(false);
      setPaymentStageMessage('');
    }
  };

  if (isVerifyingReturn) {
    return (
      <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-16 flex items-center justify-center px-4">
        <WynkieLoader
          size="md"
          message="Verifying Cashfree payment..."
          subMessage="Checking authoritative transaction status with payment gateway"
        />
      </div>
    );
  }

  if (returnVerificationError) {
    return (
      <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-16 flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-8 text-center space-y-4 shadow-sm">
          <AlertCircle className="w-12 h-12 text-amber-500 mx-auto" />
          <h2 className="font-display font-bold text-lg text-[var(--text-main)]">
            Payment Verification Pending
          </h2>
          <p className="text-xs text-[var(--text-muted)] leading-relaxed">
            {returnVerificationError}
          </p>
          <div className="flex flex-col gap-2 pt-2">
            {pendingOrderInfo?.orderId && (
              <Link
                to={`/orders/${pendingOrderInfo.orderId}`}
                className="w-full py-3 px-5 rounded-2xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 transition-opacity"
              >
                Inspect Order #{pendingOrderInfo.orderNumber || pendingOrderInfo.orderId}
              </Link>
            )}
            <button
              onClick={() => {
                setReturnVerificationError(null);
                setSearchParams({});
              }}
              className="w-full py-2.5 px-5 rounded-2xl border border-[var(--border-line)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
            >
              Return to Checkout
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!cart?.items || cart.items.length === 0) {
    return (
      <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-16 flex items-center justify-center px-4">
        <div className="text-center p-8 bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl space-y-3 max-w-md">
          <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
          <h2 className="font-bold text-lg">No Items to Checkout</h2>
          <p className="text-xs text-[var(--text-muted)]">
            Your cart is empty. Add products from nearby stores to begin checkout.
          </p>
          <Link
            to="/discover"
            className="inline-block px-5 py-2.5 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-semibold"
          >
            Explore Storefront
          </Link>
        </div>
      </div>
    );
  }

  const isGroupCart =
    (quote?.cartType || cart?.cartType) === 'GROUP_CART' ||
    (quote?.cartType || cart?.cartType) === 'GROUP';

  const handleApplyCheckoutCoupon = async (code) => {
    if (cart?.id) {
      await applyCoupon(code);
    } else {
      const check = await cartService.validateCoupon({
        couponCode: code,
        items: cart.items.map((item) => ({
          listingVariantId: item.listingVariantId || item.variantId,
          branchId: item.branchId,
          quantity: item.quantity || 1,
        })),
      });
      if (!check?.eligible) {
        throw new Error(check?.message || 'Coupon is not eligible for these items.');
      }
      setDirectCouponCode(check.code || code);
    }
  };

  const handleRemoveCheckoutCoupon = async () => {
    if (cart?.id) {
      await removeCoupon();
    } else {
      setDirectCouponCode(null);
    }
  };

  const displaySubtotal = Number(quote?.subtotalAmount ?? cart.subtotal ?? 0);
  const displayDeliveryFee = Number(quote?.deliveryFeeAmount ?? 0);
  const displayPackagingFee = Number(quote?.packagingFeeAmount ?? 0);
  const displayPlatformFee = Number(quote?.platformFeeAmount ?? 0);
  const displayTax = Number(quote?.taxAmount ?? 0);
  const displayVendorDiscount = Number(quote?.vendorDiscountAmount ?? cart.vendorDiscountAmount ?? 0);
  const displayPlatformDiscount = Number(quote?.platformCouponDiscount ?? cart.platformCouponDiscount ?? 0);
  const displayOtherDiscount = Number(quote?.otherDiscountAmount ?? cart.otherDiscountAmount ?? 0);
  const displayDiscount = Number(quote?.discountAmount ?? cart.discountAmount ?? 0);
  const displayTotal = Number(
    quote?.totalAmount ?? Math.max(0, displaySubtotal - displayDiscount)
  );

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-8">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-6">
        {/* Header & Stock Hold Badge */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-display font-extrabold text-2xl text-[var(--text-main)]">
                Review &amp; Checkout
              </h1>
              {isGroupCart && (
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-orange-500/15 text-orange-600 dark:text-orange-400 border border-orange-500/30">
                  Group Cart
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)] pt-1">
              Deliver to {user?.displayName || user?.name || user?.phoneNumber || 'Customer'}
            </p>
          </div>

          <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)] text-xs font-bold border border-[var(--brand-primary)]/20 self-start sm:self-auto">
            <Clock className="w-4 h-4" />
            <span>
              {reservationExpiresAt ? `Stock Locked: ${formatTimer(timeLeft)}` : '5-Min Stock Reservation'}
            </span>
          </div>
        </div>

        {(orderError || quoteError) && (
          <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 text-xs flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{orderError || quoteError}</span>
            </div>
            {pendingOrderInfo?.orderId && (
              <div className="pl-6 flex items-center gap-3">
                <Link
                  to={`/orders/${pendingOrderInfo.orderId}`}
                  className="font-bold underline text-[var(--brand-primary)]"
                >
                  View Order #{pendingOrderInfo.orderNumber || pendingOrderInfo.orderId} →
                </Link>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Real Delivery Addresses & Payment Method */}
          <div className="lg:col-span-7 space-y-6">
            {/* 1. Saved Delivery Addresses */}
            <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Delivery Address</span>
                </h3>

                <button
                  type="button"
                  onClick={() => setShowAddAddress((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-primary)] hover:underline"
                >
                  {showAddAddress ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{showAddAddress ? 'Cancel' : 'Add Address'}</span>
                </button>
              </div>

              {addressError && (
                <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-600 dark:text-red-400">
                  {addressError}
                </div>
              )}

              {isLoadingAddresses ? (
                <div className="py-6 flex justify-center">
                  <WynkieLoader size="sm" message="Loading saved addresses..." />
                </div>
              ) : (
                <>
                  {addresses.length > 0 && (
                    <div className="space-y-3">
                      {addresses.map((addr) => (
                        <div
                          key={addr.id}
                          onClick={() => setSelectedAddressId(addr.id)}
                          className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-start gap-3 ${
                            selectedAddressId === addr.id
                              ? 'border-[var(--brand-primary)] bg-[var(--brand-glow)]/40 shadow-sm'
                              : 'border-[var(--border-line)] bg-[var(--bg-secondary)] hover:border-[var(--text-muted)]'
                          }`}
                        >
                          <div
                            className={`w-4 h-4 rounded-full border mt-0.5 flex items-center justify-center shrink-0 ${
                              selectedAddressId === addr.id
                                ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]'
                                : 'border-[var(--text-muted)]'
                            }`}
                          >
                            {selectedAddressId === addr.id && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                          </div>

                          <div className="flex-1 text-xs space-y-0.5 min-w-0">
                            <div className="flex items-center flex-wrap gap-2">
                              <span className="font-bold text-[var(--text-main)]">
                                {addr.addressLabel || addr.label || 'Address'}
                              </span>
                              <span className="text-[var(--text-muted)]">· {addr.recipientName}</span>
                              {addr.isDefaultDelivery && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-muted)] font-medium">
                                  Default
                                </span>
                              )}
                            </div>
                            <p className="text-[var(--text-muted)]">
                              {addr.addressLine1}
                              {addr.addressLine2 ? `, ${addr.addressLine2}` : ''}
                            </p>
                            <p className="text-[var(--text-muted)]">
                              {addr.city}, {addr.state} - {addr.postalCode} · {addr.recipientPhone}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {showAddAddress && (
                    <form
                      onSubmit={handleSaveAddress}
                      className="p-4 rounded-2xl border border-[var(--border-line)] bg-[var(--bg-secondary)] space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[var(--text-main)]">
                          New Delivery Address
                        </span>
                        <button
                          type="button"
                          onClick={handleUseCurrentLocation}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-primary)] hover:underline"
                        >
                          <Navigation className="w-3 h-3" />
                          <span>Use GPS</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                        <select
                          value={addressForm.addressLabel}
                          onChange={(e) => setAddressForm((p) => ({ ...p, addressLabel: e.target.value }))}
                          className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)]"
                        >
                          <option value="Home">Home</option>
                          <option value="Work">Work</option>
                          <option value="Other">Other</option>
                        </select>
                        <input
                          type="text"
                          required
                          placeholder="Recipient Full Name *"
                          value={addressForm.recipientName}
                          onChange={(e) => setAddressForm((p) => ({ ...p, recipientName: e.target.value }))}
                          className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)]"
                        />
                        <input
                          type="tel"
                          required
                          placeholder="Phone Number *"
                          value={addressForm.recipientPhone}
                          onChange={(e) => setAddressForm((p) => ({ ...p, recipientPhone: e.target.value }))}
                          className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)]"
                        />
                      </div>

                      <div className="space-y-2.5 text-xs">
                        <input
                          type="text"
                          required
                          placeholder="House / Flat / Building / Street *"
                          value={addressForm.addressLine1}
                          onChange={(e) => setAddressForm((p) => ({ ...p, addressLine1: e.target.value }))}
                          className="w-full px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)]"
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            type="text"
                            placeholder="Area / Sector (optional)"
                            value={addressForm.addressLine2}
                            onChange={(e) => setAddressForm((p) => ({ ...p, addressLine2: e.target.value }))}
                            className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)]"
                          />
                          <input
                            type="text"
                            placeholder="Landmark (optional)"
                            value={addressForm.landmark}
                            onChange={(e) => setAddressForm((p) => ({ ...p, landmark: e.target.value }))}
                            className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)]"
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <input
                            type="text"
                            required
                            placeholder="City *"
                            value={addressForm.city}
                            onChange={(e) => setAddressForm((p) => ({ ...p, city: e.target.value }))}
                            className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)]"
                          />
                          <input
                            type="text"
                            required
                            placeholder="State *"
                            value={addressForm.state}
                            onChange={(e) => setAddressForm((p) => ({ ...p, state: e.target.value }))}
                            className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)]"
                          />
                          <input
                            type="text"
                            required
                            placeholder="Postal PIN Code *"
                            value={addressForm.postalCode}
                            onChange={(e) => setAddressForm((p) => ({ ...p, postalCode: e.target.value }))}
                            className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-main)]"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={isSavingAddress}
                          className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 disabled:opacity-50"
                        >
                          {isSavingAddress ? 'Saving...' : 'Save & Use Address'}
                        </button>
                      </div>
                    </form>
                  )}
                </>
              )}
            </div>

            {/* 2. Digital-Only Payment Method */}
            <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Payment Method</span>
                </h3>
                <span className="text-[10px] uppercase font-extrabold tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                  100% Digital
                </span>
              </div>

              <div className="space-y-3">
                {/* Cashfree Online */}
                <div
                  onClick={() => setPaymentMethod('CASHFREE')}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-start gap-3 ${
                    paymentMethod === 'CASHFREE'
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-glow)]/40 shadow-sm'
                      : 'border-[var(--border-line)] bg-[var(--bg-secondary)] hover:border-[var(--text-muted)]'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full border mt-0.5 flex items-center justify-center shrink-0 ${
                      paymentMethod === 'CASHFREE'
                        ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]'
                        : 'border-[var(--text-muted)]'
                    }`}
                  >
                    {paymentMethod === 'CASHFREE' && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                  </div>

                  <div className="flex-1 text-xs space-y-0.5">
                    <div className="flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-sky-500" />
                      <span className="font-bold text-[var(--text-main)]">Pay Online via Cashfree</span>
                    </div>
                    <p className="text-[var(--text-muted)]">
                      UPI, Google Pay, PhonePe, Paytm, Debit / Credit Cards &amp; Net Banking (Sandbox Test Mode).
                    </p>
                  </div>
                </div>

                {/* Digital Pay on Delivery (Dynamic UPI QR) */}
                <div
                  onClick={() => setPaymentMethod('DIGITAL_POD')}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-start gap-3 ${
                    paymentMethod === 'DIGITAL_POD'
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-glow)]/40 shadow-sm'
                      : 'border-[var(--border-line)] bg-[var(--bg-secondary)] hover:border-[var(--text-muted)]'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full border mt-0.5 flex items-center justify-center shrink-0 ${
                      paymentMethod === 'DIGITAL_POD'
                        ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]'
                        : 'border-[var(--text-muted)]'
                    }`}
                  >
                    {paymentMethod === 'DIGITAL_POD' && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                  </div>

                  <div className="flex-1 text-xs space-y-0.5">
                    <div className="flex items-center gap-2">
                      <QrCode className="w-4 h-4 text-[var(--brand-primary)]" />
                      <span className="font-bold text-[var(--text-main)]">
                        Digital Pay on Delivery (Dynamic UPI QR)
                      </span>
                    </div>
                    <p className="text-[var(--text-muted)]">
                      Scan a verified single-use UPI QR per merchant upon doorstep arrival. Physical cash is disabled.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Server Quote Breakdown & Place Order CTA */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
              <h3 className="font-bold text-sm text-[var(--text-main)] pb-2 border-b border-[var(--border-line)]">
                Items ({cart.itemCount || cart.items.length})
              </h3>

              <div className="max-h-56 overflow-y-auto overscroll-contain space-y-2.5 divide-y divide-[var(--border-line)] text-xs">
                {cart.items.map((item) => {
                  const unitPrice = Number(item.unitPrice ?? item.price ?? 0);
                  const qty = Number(item.quantity ?? 1);
                  const lineTotal =
                    item.totalPrice !== undefined
                      ? Number(item.totalPrice)
                      : Number((unitPrice * qty).toFixed(2));
                  const thumb = item.thumbnailUrl || item.image || item.images?.[0] || null;

                  return (
                    <div key={item.id} className="pt-2 first:pt-0 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <SafeImage
                          src={thumb}
                          alt={item.title}
                          placeholderType="product"
                          className="w-10 h-10 rounded-xl object-cover shrink-0 border border-[var(--border-line)]"
                          placeholderClassName="w-10 h-10 rounded-xl shrink-0"
                        />
                        <div className="min-w-0">
                          <span className="font-medium text-[var(--text-main)] block truncate">
                            {item.title}
                          </span>
                          <span className="text-[10px] text-[var(--text-muted)]">
                            Qty: {qty} · ₹{unitPrice.toLocaleString('en-IN')}
                          </span>
                        </div>
                      </div>
                      <span className="font-bold text-[var(--text-main)] shrink-0">
                        ₹{lineTotal.toLocaleString('en-IN')}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Per-Vendor Delivery Zone Status from Quote */}
              {Array.isArray(quote?.vendorQuotes) && quote.vendorQuotes.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-[var(--border-line)] text-[11px]">
                  {quote.vendorQuotes.map((vq, idx) => {
                    const vendorDeliveryFee = Number(vq.deliveryFeeAmount ?? vq.deliveryFee ?? 0);
                    return (
                      <div
                        key={`${vq.vendorId}:${vq.branchId}:${idx}`}
                        className="flex items-center justify-between gap-2 text-[var(--text-muted)]"
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          <Store className="w-3 h-3 shrink-0" />
                          <span className="truncate">{vq.vendorName || 'Merchant'}</span>
                        </span>
                        {vq.isWithinDelivery === false ? (
                          <span className="text-red-500 font-semibold shrink-0">Out of range</span>
                        ) : (
                          <span className="shrink-0">
                            {vendorDeliveryFee === 0
                              ? 'Free delivery'
                              : `Delivery ₹${vendorDeliveryFee.toLocaleString('en-IN')}`}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <CouponPromoPanel
                appliedCouponCode={quote?.appliedCouponCode || effectiveCheckoutCoupon || null}
                availableCoupons={availableCoupons}
                onApplyCoupon={handleApplyCheckoutCoupon}
                onRemoveCoupon={handleRemoveCheckoutCoupon}
                isBusy={isQuoting || isPlacingOrder}
                couponNotice={
                  cart?.couponNotice ||
                  (quote?.couponStatus && !quote.couponStatus.eligible
                    ? quote.couponStatus.message
                    : null)
                }
              />

              {/* Authoritative Price Calculation */}
              <AppendixDPricingBreakdown
                subtotalAmount={displaySubtotal}
                vendorDiscountAmount={displayVendorDiscount}
                platformCouponDiscount={displayPlatformDiscount}
                otherDiscountAmount={displayOtherDiscount}
                discountAmount={displayDiscount}
                appliedCouponCode={quote?.appliedCouponCode || effectiveCheckoutCoupon || null}
                deliveryFeeAmount={displayDeliveryFee}
                deliveryEvaluated={Boolean(quote)}
                packagingFeeAmount={displayPackagingFee}
                platformFeeAmount={displayPlatformFee}
                taxAmount={displayTax}
                totalAmount={displayTotal}
                mrpSavingsAmount={quote?.mrpSavingsAmount ?? 0}
                isGroupCart={isGroupCart}
                isQuoting={isQuoting}
                totalLabel="Total Payable"
              />

              <button
                onClick={handlePlaceOrder}
                disabled={
                  isPlacingOrder ||
                  isQuoting ||
                  !selectedAddressId ||
                  hasDeliveryZoneBlocker ||
                  (reservationExpiresAt && timeLeft <= 0)
                }
                className="w-full py-3.5 px-4 rounded-2xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 transition-opacity disabled:opacity-50 shadow-sm flex items-center justify-center gap-2"
              >
                {isPlacingOrder ? (
                  <div className="flex items-center gap-2">
                    <WynkieLoader size="sm" />
                    {paymentStageMessage && <span className="text-[11px]">{paymentStageMessage}</span>}
                  </div>
                ) : (
                  <>
                    <span>
                      {paymentMethod === 'CASHFREE' ? 'Proceed to Pay Online' : 'Confirm & Place POD Order'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <div className="flex items-center justify-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>Protected by WYNKIE Double-Entry Ledger</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CheckoutPage;
