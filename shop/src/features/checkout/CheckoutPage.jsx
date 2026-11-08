import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  MapPin,
  CreditCard,
  QrCode,
  Clock,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Store,
  Check,
} from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { checkoutService } from '../../services/api/checkoutService';
import { WynkieLoader } from '../../components/ui';

const SAVED_ADDRESSES = [
  {
    id: 'addr-1',
    label: 'Home',
    addressLine1: 'Flat 402, Tower B, Stellar Park',
    addressLine2: 'Sector 62, Noida, Uttar Pradesh',
    postalCode: '201309',
    isDefault: true,
  },
  {
    id: 'addr-2',
    label: 'Office',
    addressLine1: 'Ground Floor, C-Block Commercial Complex',
    addressLine2: 'Sector 63, Noida, Uttar Pradesh',
    postalCode: '201301',
    isDefault: false,
  },
];

export const CheckoutPage = () => {
  const { cart, clearCart } = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [selectedAddressId, setSelectedAddressId] = useState('addr-1');
  const [paymentMethod, setPaymentMethod] = useState('POD_QR'); // CASHFREE, POD_QR (Digital Only)
  const [isPlacingOrder, setIsPlacingOrder] = useState(false);
  const [orderError, setOrderError] = useState(null);

  // 5-minute reservation timer (300 seconds)
  const [timeLeft, setTimeLeft] = useState(300);

  useEffect(() => {
    if (timeLeft <= 0) return;
    const interval = setInterval(() => {
      setTimeLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [timeLeft]);

  const formatTimer = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const itemsSubtotal = (cart?.items || []).reduce(
    (sum, item) => sum + (item.price || 0) * (item.quantity || 1),
    0
  );
  const deliveryFee = 25;
  const grandTotal = itemsSubtotal + deliveryFee;

  const handlePlaceOrder = async () => {
    setIsPlacingOrder(true);
    setOrderError(null);

    try {
      const selectedAddress = SAVED_ADDRESSES.find((a) => a.id === selectedAddressId) || SAVED_ADDRESSES[0];
      const payload = {
        items: cart.items,
        address: selectedAddress,
        paymentMethod,
        totalAmount: grandTotal,
      };

      const res = await checkoutService.createOrder(payload);
      clearCart();
      navigate('/orders', { state: { newOrderPlaced: true, orderNumber: res?.orderNumber || 'WYN-84291' } });
    } catch (err) {
      setOrderError(err.message || 'Unable to place order. Please try again.');
    } finally {
      setIsPlacingOrder(false);
    }
  };

  if (!cart?.items || cart.items.length === 0) {
    return (
      <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-16 flex items-center justify-center">
        <div className="text-center p-8 bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl space-y-3 max-w-md">
          <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto" />
          <h2 className="font-bold text-lg">No Items to Checkout</h2>
          <p className="text-xs text-[var(--text-muted)]">Your cart is empty. Please add items to begin checkout.</p>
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

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-8">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-6">
        {/* Header & Stock Hold Badge */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="font-display font-extrabold text-2xl text-[var(--text-main)]">Review & Checkout</h1>
            <p className="text-xs text-[var(--text-muted)] pt-1">
              Deliver to {user?.name || user?.phone || 'Customer'}
            </p>
          </div>

          <div className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)] text-xs font-bold border border-[var(--brand-primary)]/20 self-start sm:self-auto">
            <Clock className="w-4 h-4" />
            <span>Stock Locked: {formatTimer(timeLeft)}</span>
          </div>
        </div>

        {orderError && (
          <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-600 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{orderError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Address & Payment Selection */}
          <div className="lg:col-span-7 space-y-6">
            {/* 1. Delivery Address */}
            <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
              <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[var(--brand-primary)]" />
                <span>Delivery Address</span>
              </h3>

              <div className="space-y-3">
                {SAVED_ADDRESSES.map((addr) => (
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

                    <div className="flex-1 text-xs space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[var(--text-main)]">{addr.label}</span>
                        {addr.isDefault && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-neutral-200 dark:bg-neutral-800 text-[var(--text-muted)] font-medium">
                            Default
                          </span>
                        )}
                      </div>
                      <p className="text-[var(--text-muted)]">{addr.addressLine1}</p>
                      <p className="text-[var(--text-muted)]">{addr.addressLine2} - {addr.postalCode}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 2. Payment Method */}
            <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Payment Method</span>
                </h3>
                <span className="text-[10px] uppercase font-extrabold tracking-wider px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  Sandbox Test Mode
                </span>
              </div>

              <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-2xl text-[11px] text-amber-800 dark:text-amber-200 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>
                  <strong>Soft-Launch Testing:</strong> Real payment settlement is disabled. Transactions execute in Cashfree Sandbox mode. Digital POD and test gateway flow are enabled for authorized testing.
                </span>
              </div>

              <div className="space-y-3">
                {/* Dynamic QR */}
                <div
                  onClick={() => setPaymentMethod('POD_QR')}
                  className={`p-3.5 rounded-2xl border cursor-pointer transition-all flex items-start gap-3 ${
                    paymentMethod === 'POD_QR'
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-glow)]/40 shadow-sm'
                      : 'border-[var(--border-line)] bg-[var(--bg-secondary)] hover:border-[var(--text-muted)]'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full border mt-0.5 flex items-center justify-center shrink-0 ${
                      paymentMethod === 'POD_QR'
                        ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]'
                        : 'border-[var(--text-muted)]'
                    }`}
                  >
                    {paymentMethod === 'POD_QR' && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                  </div>

                  <div className="flex-1 text-xs space-y-0.5">
                    <div className="flex items-center gap-2">
                      <QrCode className="w-4 h-4 text-[var(--brand-primary)]" />
                      <span className="font-bold text-[var(--text-main)]">Pay On Delivery (Dynamic UPI QR)</span>
                    </div>
                    <p className="text-[var(--text-muted)]">
                      Scan unique UPI QR on delivery rider's phone upon doorstep arrival. Zero pre-payment risk.
                    </p>
                  </div>
                </div>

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
                      <span className="font-bold text-[var(--text-main)]">Cashfree Instant Gateway</span>
                    </div>
                    <p className="text-[var(--text-muted)]">
                      UPI, Google Pay, PhonePe, Paytm, Debit / Credit Cards & Net Banking.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Order Items & Place Order CTA */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
              <h3 className="font-bold text-sm text-[var(--text-main)] pb-2 border-b border-[var(--border-line)]">
                Items ({cart.items.length})
              </h3>

              <div className="max-h-56 overflow-y-auto space-y-2.5 divide-y divide-[var(--border-line)] text-xs">
                {cart.items.map((item) => (
                  <div key={item.id} className="pt-2 first:pt-0 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={item.image || item.images?.[0] || 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=100'}
                        alt={item.title}
                        className="w-10 h-10 rounded-xl object-cover shrink-0 border border-[var(--border-line)]"
                      />
                      <div className="truncate">
                        <span className="font-medium text-[var(--text-main)] block truncate">{item.title}</span>
                        <span className="text-[10px] text-[var(--text-muted)]">Qty: {item.quantity || 1}</span>
                      </div>
                    </div>
                    <span className="font-bold text-[var(--text-main)] shrink-0">
                      ₹{(item.price || 0) * (item.quantity || 1)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Price Calculation */}
              <div className="pt-3 border-t border-[var(--border-line)] space-y-2 text-xs">
                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>Subtotal</span>
                  <span className="font-semibold text-[var(--text-main)]">₹{itemsSubtotal}</span>
                </div>
                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>Hyperlocal Delivery</span>
                  <span className="font-semibold text-[var(--text-main)]">₹{deliveryFee}</span>
                </div>
                <div className="pt-2 border-t border-[var(--border-line)] flex justify-between text-sm">
                  <span className="font-bold text-[var(--text-main)]">Total Amount</span>
                  <span className="font-extrabold text-[var(--brand-primary)] text-base">₹{grandTotal}</span>
                </div>
              </div>

              <button
                onClick={handlePlaceOrder}
                disabled={isPlacingOrder || timeLeft <= 0}
                className="w-full py-3.5 px-4 rounded-2xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 transition-opacity disabled:opacity-50 shadow-sm flex items-center justify-center gap-2"
              >
                {isPlacingOrder ? (
                  <WynkieLoader size="sm" />
                ) : (
                  <>
                    <span>Confirm & Place Order</span>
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

