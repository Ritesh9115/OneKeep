import React, { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Package,
  Clock,
  ChevronRight,
  AlertCircle,
  ShoppingBag,
  Store,
  Truck,
  CheckCircle2,
  XCircle,
  MapPin,
  CreditCard,
} from 'lucide-react';
import { checkoutService } from '../../services/api/checkoutService';
import { useAuth } from '../../context/AuthContext';
import { WynkieLoader, SafeImage } from '../../components/ui';
import { MyBookings } from './components/MyBookings';
import { MyCoupons } from './components/MyCoupons';

const VIEWS = [
  { key: 'orders', label: 'Orders' },
  { key: 'bookings', label: 'Bookings' },
  { key: 'coupons', label: 'Coupons' },
];

const STATUS_LABELS = {
  PENDING_ACCEPTANCE: 'Waiting for the shop',
  PLACED: 'Order placed',
  CONFIRMED: 'Confirmed',
  ACCEPTED: 'Accepted by shop',
  PREPARING: 'Being packed',
  READY_FOR_PICKUP: 'Packed and ready',
  CANCELLED: 'Cancelled',
  REJECTED: 'Shop could not accept',
  RETURN_REQUESTED: 'Return asked',
  RETURNED: 'Returned',
  REFUNDED: 'Refunded',
  CONFIRMED_PENDING_POD_PAYMENT: 'Pay on delivery',
};

function statusLabel(status) {
  const key = String(status || 'PENDING').toUpperCase();
  const words = key.replace(/_/g, ' ').toLowerCase();
  return STATUS_LABELS[key] || words.charAt(0).toUpperCase() + words.slice(1);
}

const ORDER_FILTER_TABS = [
  { key: 'ALL', label: 'All' },
  { key: 'ACTIVE', label: 'Active' },
  { key: 'CONFIRMED_PENDING_POD_PAYMENT', label: 'Pay on delivery' },
  { key: 'DELIVERED', label: 'Delivered' },
  { key: 'CANCELLED', label: 'Cancelled' },
];

function formatPaymentStatusLabel(status) {
  switch (String(status || 'PENDING').toUpperCase()) {
    case 'PAID':
      return 'Paid';
    case 'COLLECTION_DUE':
      return 'Pay on Delivery (UPI QR)';
    case 'REFUND_PENDING':
      return 'Refund Pending';
    case 'REFUNDED':
      return 'Refunded';
    case 'CANCELLED':
      return 'Cancelled';
    case 'FAILED':
      return 'Payment Failed';
    default:
      return String(status || 'Pending').replace(/_/g, ' ');
  }
}

export const OrdersPage = () => {
  const { isAuthenticated, openAuthModal } = useAuth();

  const [params, setParams] = useSearchParams();
  const view = VIEWS.some((v) => v.key === params.get('view')) ? params.get('view') : 'orders';

  const [orders, setOrders] = useState([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!isAuthenticated) {
      setIsLoading(false);
      return;
    }

    const abortController = new AbortController();
    setIsLoading(true);
    setError(null);

    checkoutService
      .listOrders({
        signal: abortController.signal,
        ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
      })
      .then((res) => {
        const list = Array.isArray(res) ? res : res?.orders || [];
        setOrders(list);
        setIsLoading(false);
      })
      .catch((err) => {
        if (err.name !== 'AbortError' && err.code !== 'TIMEOUT') {
          setError(err.message || 'Failed to load order history');
          setIsLoading(false);
        }
      });

    return () => abortController.abort();
  }, [isAuthenticated, statusFilter]);

  const getStatusBadge = (status) => {
    switch (status) {
      case 'DELIVERED':
      case 'COMPLETED':
        return (
          <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold text-xs flex items-center gap-1 border border-emerald-500/20">
            <CheckCircle2 className="w-3 h-3" />
            <span>{status === 'COMPLETED' ? 'Completed' : 'Delivered'}</span>
          </span>
        );
      case 'IN_TRANSIT':
      case 'OUT_FOR_DELIVERY':
        return (
          <span className="px-2.5 py-1 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)] font-semibold text-xs flex items-center gap-1 border border-[var(--brand-primary)]/20">
            <Truck className="w-3 h-3" />
            <span>Out for Delivery</span>
          </span>
        );
      case 'ACCEPTED':
      case 'PREPARING':
      case 'READY_FOR_PICKUP':
        return (
          <span className="px-2.5 py-1 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 font-semibold text-xs flex items-center gap-1 border border-blue-500/20">
            <Store className="w-3 h-3" />
            <span>{statusLabel(status)}</span>
          </span>
        );
      case 'CANCELLED':
      case 'REJECTED':
        return (
          <span className="px-2.5 py-1 rounded-full bg-red-500/10 text-red-600 dark:text-red-400 font-semibold text-xs flex items-center gap-1 border border-red-500/20">
            <XCircle className="w-3 h-3" />
            <span>{statusLabel(status)}</span>
          </span>
        );
      default:
        return (
          <span className="px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold text-xs flex items-center gap-1 border border-amber-500/20">
            <Clock className="w-3 h-3" />
            <span>{statusLabel(status)}</span>
          </span>
        );
    }
  };

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] transition-colors py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="font-display font-extrabold text-3xl sm:text-4xl text-[var(--text-main)]">
              Your orders
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-1">
              See where your orders are, plus your bookings and coupons.
            </p>
          </div>

          {isAuthenticated && view === 'orders' && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {ORDER_FILTER_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                    statusFilter === tab.key
                      ? 'bg-[var(--brand-primary)] text-white'
                      : 'bg-[var(--bg-card)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {isAuthenticated && (
          <div role="tablist" aria-label="What to show" className="flex gap-1 rounded-2xl bg-[var(--bg-secondary)] p-1">
            {VIEWS.map((v) => (
              <button
                key={v.key}
                type="button"
                role="tab"
                aria-selected={view === v.key}
                onClick={() => setParams(v.key === 'orders' ? {} : { view: v.key }, { replace: true })}
                className={`min-h-[44px] flex-1 rounded-xl text-sm font-bold ${
                  view === v.key ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm' : 'text-[var(--text-muted)]'
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
        )}

        {!isAuthenticated ? (
          <div className="p-8 sm:p-12 text-center bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl space-y-4 shadow-sm">
            <Package className="w-12 h-12 text-[var(--brand-primary)] mx-auto opacity-80" />
            <h3 className="font-display font-bold text-lg sm:text-xl text-[var(--text-main)]">
              Log in to view your orders
            </h3>
            <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
              Sign in to see your orders, bills and bookings.
            </p>
            <button
              onClick={openAuthModal}
              className="px-6 py-2.5 rounded-full bg-[var(--brand-primary)] text-white text-xs sm:text-sm font-semibold hover:opacity-95 shadow-md shadow-[var(--brand-primary)]/20"
            >
              Sign In to Your Account
            </button>
          </div>
        ) : view === 'bookings' ? (
          <MyBookings />
        ) : view === 'coupons' ? (
          <MyCoupons />
        ) : isLoading ? (
          <div className="py-16 flex justify-center">
            <WynkieLoader
              size="sm"
              message="Loading your orders..."
            />
          </div>
        ) : error ? (
          <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-600 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : orders.length === 0 ? (
          <div className="p-10 sm:p-16 text-center bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl space-y-4 shadow-sm">
            <ShoppingBag className="w-12 h-12 text-[var(--text-muted)] mx-auto opacity-50" />
            <h3 className="font-display font-bold text-lg text-[var(--text-main)]">
              No orders yet
            </h3>
            <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
              Find something you like from shops near you.
            </p>
            <Link
              to="/discover"
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[var(--brand-primary)] text-white text-xs font-semibold hover:opacity-95 shadow-sm"
            >
              <span>Explore Nearby Stores</span>
              <ChevronRight className="w-4 h-4" />
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {orders.map((order) => {
              const vendorOrders = order.vendorOrders || order.suborders || [];
              const addr = order.shippingAddressSnapshot || null;
              const deliverySummary = addr?.city
                ? `Delivery · ${addr.city}${addr.postalCode ? ` ${addr.postalCode}` : ''}`
                : order.fulfilmentMode === 'DELIVERY'
                ? 'Home Delivery'
                : 'Store Pickup / Local Delivery';
              return (
                <Link
                  to={`/orders/${order.id}`}
                  key={order.id}
                  className="block bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 sm:p-6 shadow-sm space-y-4 hover:border-[var(--brand-primary)]/50 transition-all"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-line)]">
                    <div className="space-y-1">
                      <span className="font-mono text-xs font-bold text-[var(--text-main)]">
                        Order #{order.orderNumber || order.id}
                      </span>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                        <span>
                          Placed on{' '}
                          {new Date(order.placedAt || order.createdAt || Date.now()).toLocaleDateString('en-IN', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })}
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <CreditCard className="w-3 h-3" />
                          <span>
                            {order.paymentMethodSummary || 'Payment'} ({formatPaymentStatusLabel(order.paymentStatus)})
                          </span>
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          <span>{deliverySummary}</span>
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      {getStatusBadge(order.orderStatus || order.status)}
                      <span className="font-display font-bold text-base text-[var(--brand-primary)]">
                        ₹{Number(order.totalAmount ?? 0).toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>

                  {/* Vendor suborders */}
                  <div className="space-y-3">
                    <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider block">
                      {vendorOrders.length === 1 ? 'From 1 shop' : `From ${vendorOrders.length} shops`}
                    </span>

                    {vendorOrders.map((suborder) => {
                      const firstItem = suborder.items?.[0] || null;
                      const firstItemThumb = firstItem?.thumbnailUrl || suborder.vendorLogoUrl || null;
                      const itemCount = (suborder.items || []).reduce((acc, it) => acc + Number(it.quantity || 1), 0);
                      const extraItemsCount = Math.max(0, (suborder.items?.length || 0) - 1);
                      const itemSummary = firstItem
                        ? `${firstItem.title}${extraItemsCount > 0 ? ` + ${extraItemsCount} more` : ''} (${itemCount} unit${itemCount === 1 ? '' : 's'})`
                        : `${suborder.items?.length || 0} item(s)`;
                      return (
                        <div
                          key={suborder.id}
                          className="bg-[var(--bg-secondary)] rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <SafeImage
                              src={firstItemThumb}
                              alt={firstItem?.title || suborder.vendorName || 'Order item'}
                              placeholderType={firstItem?.thumbnailUrl ? 'product' : 'store'}
                              className="w-11 h-11 rounded-xl object-cover shrink-0 border border-[var(--border-line)]"
                              placeholderClassName="w-11 h-11 rounded-xl shrink-0"
                            />
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-semibold text-xs text-[var(--text-main)] truncate">
                                  {suborder.vendor?.tradeName || suborder.vendorName || 'Local shop'}
                                </span>
                                {suborder.branchName && (
                                  <span className="text-[10px] text-[var(--text-muted)] truncate">
                                    · {suborder.branchName}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-[var(--text-muted)] truncate">
                                {itemSummary} · #{suborder.suborderNumber || suborder.id}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-[var(--border-line)]">
                            <span className="text-xs font-semibold text-[var(--text-main)]">
                              ₹{Number(suborder.totalAmount ?? suborder.subtotalAmount ?? 0).toLocaleString('en-IN')}
                            </span>
                            {getStatusBadge(suborder.suborderStatus || suborder.fulfillmentStatus || suborder.status)}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1">
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {order.cancellationEligibility?.eligible
                        ? 'You can still cancel this order'
                        : ''}
                    </span>
                    <span className="font-semibold text-[var(--brand-primary)] inline-flex items-center gap-1 ml-auto">
                      <span>View Order Details</span>
                      <ChevronRight className="w-4 h-4" />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
