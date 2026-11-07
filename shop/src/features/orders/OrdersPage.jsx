import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Package, Clock, ChevronRight, AlertCircle, ShoppingBag, Loader2, Store, Truck, CheckCircle2 } from 'lucide-react';
import { checkoutService } from '../../services/api/checkoutService';
import { useAuth } from '../../context/AuthContext';
import { WynkieLoader } from '../../components/ui';

export const OrdersPage = () => {
  const { isAuthenticated, openAuthModal } = useAuth();

  const [orders, setOrders] = useState([]);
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
      .getMyOrders(abortController.signal)
      .then((data) => {
        setOrders(data);
        setIsLoading(false);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setError(err.message || 'Failed to load order history');
          setIsLoading(false);
        }
      });

    return () => abortController.abort();
  }, [isAuthenticated]);

  const getStatusBadge = (status) => {
    switch (status) {
      case 'DELIVERED':
        return (
          <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 font-semibold text-xs flex items-center gap-1 border border-emerald-500/20">
            <CheckCircle2 className="w-3 h-3" />
            <span>Delivered</span>
          </span>
        );
      case 'OUT_FOR_DELIVERY':
        return (
          <span className="px-2.5 py-1 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)] font-semibold text-xs flex items-center gap-1 border border-[var(--brand-primary)]/20 animate-pulse">
            <Truck className="w-3 h-3" />
            <span>Out for Delivery</span>
          </span>
        );
      case 'PROCESSING':
      case 'READY_FOR_PICKUP':
        return (
          <span className="px-2.5 py-1 rounded-full bg-blue-500/10 text-blue-600 font-semibold text-xs flex items-center gap-1 border border-blue-500/20">
            <Store className="w-3 h-3" />
            <span>Preparing in Store</span>
          </span>
        );
      default:
        return (
          <span className="px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-600 font-semibold text-xs flex items-center gap-1 border border-amber-500/20">
            <Clock className="w-3 h-3" />
            <span>{(status || 'PENDING').replace(/_/g, ' ')}</span>
          </span>
        );
    }
  };

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] transition-colors py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div>
          <h1 className="font-display font-extrabold text-3xl sm:text-4xl text-[var(--text-main)]">
            Your Orders
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-1">
            Real-time status tracking and multi-vendor delivery decomposition.
          </p>
        </div>

        {!isAuthenticated ? (
          <div className="p-8 sm:p-12 text-center bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl space-y-4 shadow-sm">
            <Package className="w-12 h-12 text-[var(--brand-primary)] mx-auto opacity-80" />
            <h3 className="font-display font-bold text-lg sm:text-xl text-[var(--text-main)]">
              Log in to view your orders
            </h3>
            <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
              Please sign in with your mobile number to view past orders, track live riders, and inspect digital receipts.
            </p>
            <button
              onClick={openAuthModal}
              className="px-6 py-2.5 rounded-full bg-[var(--brand-primary)] text-white text-xs sm:text-sm font-semibold hover:opacity-95 shadow-md shadow-[var(--brand-primary)]/20"
            >
              Sign In to Your Account
            </button>
          </div>
        ) : isLoading ? (
          <div className="py-16 flex justify-center">
            <WynkieLoader
              size="sm"
              message="Loading your orders..."
              subMessage="Fetching confirmed suborders from local ledger"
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
              Explore your neighbourhood catalog to add items from local stores and track deliveries in one cart.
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
            {orders.map((order) => (
              <div
                key={order.id}
                className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 sm:p-6 shadow-sm space-y-4 hover:border-[var(--brand-primary)]/40 transition-all"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--border-line)]">
                  <div>
                    <span className="font-mono text-xs font-bold text-[var(--text-main)]">
                      Order #{order.orderNumber || order.id}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)] block">
                      Placed on {new Date(order.createdAt || Date.now()).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    {getStatusBadge(order.orderStatus || order.status)}
                    <span className="font-display font-bold text-base text-[var(--brand-primary)]">
                      ₹{(order.totalAmount ?? 0).toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>

                {/* Suborders decomposed by vendor */}
                <div className="space-y-3">
                  <span className="text-[11px] font-semibold text-[var(--text-muted)] uppercase tracking-wider block">
                    Vendor Suborders ({order.suborders?.length || 1})
                  </span>

                  {order.suborders?.map((suborder) => (
                    <div
                      key={suborder.id}
                      className="bg-[var(--bg-secondary)] rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Store className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                          <span className="font-semibold text-xs text-[var(--text-main)]">
                            {suborder.vendor?.tradeName || suborder.vendorName || 'Local Merchant'}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {suborder.items?.length || 1} line item(s) · Suborder #{suborder.suborderNumber || suborder.id}
                        </p>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-[var(--border-line)]">
                        <span className="text-xs font-semibold text-[var(--text-main)]">
                          ₹{(suborder.subtotalAmount ?? suborder.amount ?? 0).toLocaleString('en-IN')}
                        </span>
                        {getStatusBadge(suborder.suborderStatus || suborder.status)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

