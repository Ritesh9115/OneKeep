// =========================================================================
// WYNKIE — Customer Order Detail, Receipt, Invoice & Cancellation Page
// End-to-end wired to:
//   GET  /api/v1/orders/:id
//   GET  /api/v1/orders/:id/receipt
//   GET  /api/v1/orders/suborders/:id/invoice
//   POST /api/v1/orders/:id/cancel
// Server decides cancellationEligibility; client never fakes refunds or totals.
// =========================================================================

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useParams, useLocation } from 'react-router-dom';
import {
  ArrowLeft,
  Package,
  MapPin,
  Store,
  CreditCard,
  Clock,
  Truck,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Receipt,
  FileText,
  MessageSquare,
  ShieldCheck,
  RefreshCw,
  Printer,
  X,
  Info,
  ExternalLink,
  KeyRound,
} from 'lucide-react';
import { checkoutService } from '../../services/api/checkoutService';
import { LiveTrackingPanel } from './LiveTrackingPanel';
import { useAuth } from '../../context/AuthContext';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { WynkieLoader, SafeImage, OverlayPortal } from '../../components/ui';

function formatInr(amount) {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(num) ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatPaymentStatusLabel(status) {
  switch (String(status || 'PENDING').toUpperCase()) {
    case 'PAID':
      return 'Paid';
    case 'PARTIALLY_PAID':
      return 'Partially Paid';
    case 'COLLECTION_DUE':
      return 'Pay on Delivery (Dynamic UPI QR)';
    case 'REFUND_PENDING':
      return 'Refund Queued (Provider Processing)';
    case 'REFUNDED':
      return 'Refunded';
    case 'CANCELLED':
      return 'Cancelled';
    case 'FAILED':
      return 'Failed';
    default:
      return String(status || 'Pending').replace(/_/g, ' ');
  }
}

function getStatusBadge(status) {
  const normalized = String(status || '').toUpperCase();
  switch (normalized) {
    case 'DELIVERED':
    case 'COMPLETED':
      return (
        <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold text-xs inline-flex items-center gap-1 border border-emerald-500/20">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{normalized === 'COMPLETED' ? 'Completed' : 'Delivered'}</span>
        </span>
      );
    case 'IN_TRANSIT':
    case 'OUT_FOR_DELIVERY':
      return (
        <span className="px-2.5 py-1 rounded-full bg-[var(--brand-glow)] text-[var(--brand-primary)] font-semibold text-xs inline-flex items-center gap-1 border border-[var(--brand-primary)]/20">
          <Truck className="w-3.5 h-3.5" />
          <span>Out for Delivery</span>
        </span>
      );
    case 'ACCEPTED':
    case 'PREPARING':
    case 'READY_FOR_PICKUP':
      return (
        <span className="px-2.5 py-1 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 font-semibold text-xs inline-flex items-center gap-1 border border-blue-500/20">
          <Store className="w-3.5 h-3.5" />
          <span>{normalized.replace(/_/g, ' ')}</span>
        </span>
      );
    case 'CANCELLED':
    case 'REJECTED':
      return (
        <span className="px-2.5 py-1 rounded-full bg-red-500/10 text-red-600 dark:text-red-400 font-semibold text-xs inline-flex items-center gap-1 border border-red-500/20">
          <XCircle className="w-3.5 h-3.5" />
          <span>{normalized}</span>
        </span>
      );
    default:
      return (
        <span className="px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 font-semibold text-xs inline-flex items-center gap-1 border border-amber-500/20">
          <Clock className="w-3.5 h-3.5" />
          <span>{(normalized || 'PENDING').replace(/_/g, ' ')}</span>
        </span>
      );
  }
}

export const OrderDetailPage = () => {
  const { orderId } = useParams();
  const location = useLocation();
  const { isAuthenticated, openAuthModal } = useAuth();

  const [order, setOrder] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  // Cancel modal state
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [selectedReasonOption, setSelectedReasonOption] = useState('');
  const [customReason, setCustomReason] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState(null);
  const [otpOverrides, setOtpOverrides] = useState({});
  const [otpLoadingTaskId, setOtpLoadingTaskId] = useState(null);
  const [otpError, setOtpError] = useState('');
  const [cancelSuccessResult, setCancelSuccessResult] = useState(null);

  // Receipt / Tax Invoice modal state
  const [receiptModalData, setReceiptModalData] = useState(null); // { kind: 'receipt' | 'invoice', title, data }
  const [isLoadingDocument, setIsLoadingDocument] = useState(false);
  const [documentError, setDocumentError] = useState(null);

  const cancelTriggerRef = useRef(null);
  const cancelDialogRef = useRef(null);
  const receiptTriggerRef = useRef(null);
  const receiptDialogRef = useRef(null);

  const closeCancelModal = useCallback(() => {
    if (isCancelling) return;
    setIsCancelModalOpen(false);
    setCancelError(null);
    requestAnimationFrame(() => cancelTriggerRef.current?.focus?.());
  }, [isCancelling]);

  const closeReceiptModal = useCallback(() => {
    setReceiptModalData(null);
    setDocumentError(null);
    requestAnimationFrame(() => receiptTriggerRef.current?.focus?.());
  }, []);

  const { zIndex: cancelZIndex } = useBodyScrollLock(isCancelModalOpen, closeCancelModal, {
    containerRef: cancelDialogRef,
  });
  const { zIndex: receiptZIndex } = useBodyScrollLock(Boolean(receiptModalData), closeReceiptModal, {
    containerRef: receiptDialogRef,
  });

  useEffect(() => {
    if (isCancelModalOpen) {
      requestAnimationFrame(() => {
        const focusable = cancelDialogRef.current?.querySelector('button, input, textarea, select');
        focusable?.focus?.();
      });
    }
  }, [isCancelModalOpen]);

  useEffect(() => {
    if (receiptModalData) {
      requestAnimationFrame(() => {
        const focusable = receiptDialogRef.current?.querySelector('button');
        focusable?.focus?.();
      });
    }
  }, [receiptModalData]);

  const loadOrder = useCallback(
    async (signal = undefined) => {
      if (!isAuthenticated || !orderId) {
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      setError(null);
      try {
        const data = await checkoutService.getOrder(orderId, signal);
        setOrder(data);
        setIsLoading(false);
      } catch (err) {
        if (err?.name !== 'AbortError' && err?.code !== 'TIMEOUT') {
          setError(err?.message || 'Failed to load order details.');
          setIsLoading(false);
        }
      }
    },
    [isAuthenticated, orderId]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadOrder(controller.signal);
    return () => controller.abort();
  }, [loadOrder]);

  const handleOpenCancelModal = () => {
    const reasons = order?.cancellationEligibility?.allowedReasons || [
      'Ordered by mistake',
      'Found a better option nearby',
      'Delivery estimate is too long',
      'Need to change delivery address or items',
      'Other',
    ];
    setSelectedReasonOption(reasons[0] || 'Other');
    setCustomReason('');
    setCancelError(null);
    setIsCancelModalOpen(true);
  };

  const resolvedCancelReason =
    selectedReasonOption === 'Other' ? customReason.trim() : selectedReasonOption.trim();

  const handleConfirmCancelOrder = async (e) => {
    e.preventDefault();
    if (resolvedCancelReason.length < 3) {
      setCancelError('Please provide a cancellation reason of at least 3 characters.');
      return;
    }
    setIsCancelling(true);
    setCancelError(null);
    try {
      const res = await checkoutService.cancelOrder(order.id, {
        reason: resolvedCancelReason,
      });
      setCancelSuccessResult(res);
      setIsCancelModalOpen(false);
      await loadOrder();
    } catch (err) {
      setCancelError(err?.message || 'Unable to cancel this order under current store status.');
    } finally {
      setIsCancelling(false);
    }
  };

  const handleViewReceipt = async () => {
    if (!order?.id) return;
    setIsLoadingDocument(true);
    setDocumentError(null);
    try {
      const receipt = await checkoutService.getOrderReceipt(order.id);
      setReceiptModalData({
        kind: 'receipt',
        title: `Order Receipt · ${receipt.receiptNumber || `#${order.orderNumber}`}`,
        data: receipt,
      });
    } catch (err) {
      setDocumentError(err?.message || 'Unable to fetch receipt right now.');
    } finally {
      setIsLoadingDocument(false);
    }
  };

  const handleViewSuborderInvoice = async (vo) => {
    if (!vo?.id) return;
    setIsLoadingDocument(true);
    setDocumentError(null);
    try {
      const invoice = await checkoutService.getVendorOrderInvoice(vo.id);
      setReceiptModalData({
        kind: 'invoice',
        title: `Tax Invoice · ${invoice.invoiceNumber || vo.suborderNumber}`,
        data: invoice,
      });
    } catch (err) {
      setDocumentError(err?.message || 'Tax invoice is not yet available for this suborder.');
    } finally {
      setIsLoadingDocument(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-12 px-4">
        <div className="max-w-lg mx-auto p-8 text-center bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl space-y-4">
          <Package className="w-12 h-12 text-[var(--brand-primary)] mx-auto" />
          <h1 className="font-display font-bold text-xl">Sign in to view this order</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Order details, receipts, and cancellation controls are strictly private to the ordering account.
          </p>
          <button
            type="button"
            onClick={openAuthModal}
            className="px-6 py-2.5 rounded-full bg-[var(--brand-primary)] text-white text-xs font-bold"
          >
            Sign In
          </button>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-16 flex items-center justify-center px-4">
        <WynkieLoader
          size="md"
          message="Loading order details..."
          subMessage="Fetching live suborder fulfillment, payments, and policy rules"
        />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-12 px-4">
        <div className="max-w-lg mx-auto p-8 bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl text-center space-y-4">
          <AlertCircle className="w-12 h-12 text-red-500 mx-auto" />
          <h1 className="font-display font-bold text-lg">Unable to load order</h1>
          <p className="text-xs text-[var(--text-muted)]">{error || 'Order could not be found.'}</p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <Link
              to="/orders"
              className="px-4 py-2 rounded-xl border border-[var(--border-line)] text-xs font-semibold hover:bg-[var(--bg-secondary)]"
            >
              Back to Orders
            </Link>
            <button
              type="button"
              onClick={() => loadOrder()}
              className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-semibold"
            >
              Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  const vendorOrders = order.vendorOrders || [];
  const primaryVendorOrder = vendorOrders[0] || null;
  const pricing = order.pricingBreakdown || {};
  const paymentSummary = order.paymentSummary || {};
  const shippingAddr = order.shippingAddressSnapshot || null;
  const eligibility = order.cancellationEligibility || null;
  const timeline = order.timeline || [];

  const showSplitDiscounts =
    Number(pricing.vendorDiscountAmount || 0) > 0 || Number(pricing.platformCouponDiscount || 0) > 0;

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] transition-colors py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-6">
        {/* Top Navigation & Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <Link
              to="/orders"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--brand-primary)] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>All Orders</span>
            </Link>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-[var(--text-main)]">
                Order #{order.orderNumber || order.id}
              </h1>
              {getStatusBadge(order.orderStatus)}
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Placed on {formatDateTime(order.placedAt || order.createdAt)} · Payment:{' '}
              {formatPaymentStatusLabel(order.paymentStatus)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              ref={receiptTriggerRef}
              onClick={handleViewReceipt}
              disabled={isLoadingDocument}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-card)] text-xs font-semibold hover:border-[var(--brand-primary)]/50 transition-colors disabled:opacity-50"
            >
              <Receipt className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
              <span>{isLoadingDocument ? 'Loading...' : 'View Receipt'}</span>
            </button>

            <button
              type="button"
              onClick={() => loadOrder()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-card)] text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
              aria-label="Refresh order status"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* New Order / Cancellation / Document Alerts */}
        {location.state?.newOrderPlaced && order.orderStatus !== 'CANCELLED' && (
          <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs flex items-start gap-3">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold">
                {location.state?.paymentVerified
                  ? 'Payment verified and order submitted to local store(s).'
                  : 'Order confirmed with Digital Pay on Delivery (Dynamic UPI QR).'}
              </p>
              <p className="opacity-90">
                {location.state?.paymentMethod === 'DIGITAL_POD'
                  ? 'A single-use dynamic UPI QR will be presented per store upon doorstep arrival.'
                  : 'Track real-time store acceptance and delivery updates below.'}
              </p>
            </div>
          </div>
        )}

        {(cancelSuccessResult || order.orderStatus === 'CANCELLED') && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-xs space-y-1">
            <div className="flex items-center gap-2 font-bold text-amber-700 dark:text-amber-300">
              <Info className="w-4 h-4 shrink-0" />
              <span>Order Cancelled</span>
            </div>
            <p className="text-[var(--text-main)]">
              {cancelSuccessResult?.refundState?.message ||
                paymentSummary.refundNotice ||
                'This order has been cancelled and reserved inventory has been released.'}
            </p>
          </div>
        )}

        {documentError && (
          <div className="p-3.5 rounded-2xl bg-red-500/10 border border-red-500/20 text-xs text-red-600 dark:text-red-400 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{documentError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN: Suborders, Items, Shipments & Timeline */}
          <div className="lg:col-span-7 space-y-6">
            {vendorOrders.map((vo) => {
              const storeName = vo.vendor?.tradeName || vo.vendorName || 'Local Merchant';
              const storeLogo = vo.vendor?.logoUrl || vo.vendorLogoUrl || null;
              const storeSlugOrId = vo.vendor?.slug || vo.vendorId;
              const subStatus = String(vo.fulfillmentStatus || vo.suborderStatus || 'PENDING_ACCEPTANCE').toUpperCase();
              const canViewTaxInvoice =
                (vo.invoices && vo.invoices.length > 0) ||
                ['ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP', 'IN_TRANSIT', 'DELIVERED'].includes(subStatus);
              const dmLink = vo.vendorId
                ? `/messages?vendorId=${encodeURIComponent(vo.vendorId)}${
                    vo.branchId ? `&branchId=${encodeURIComponent(vo.branchId)}` : ''
                  }&orderId=${encodeURIComponent(order.id)}&subject=${encodeURIComponent(
                    `Order #${order.orderNumber || order.id}`
                  )}`
                : '/messages';

              return (
                <section
                  key={vo.id}
                  className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 sm:p-6 shadow-sm space-y-4"
                >
                  {/* Vendor Suborder Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[var(--border-line)]">
                    <div className="flex items-center gap-3 min-w-0">
                      <SafeImage
                        src={storeLogo}
                        alt={storeName}
                        placeholderType="store"
                        className="w-11 h-11 rounded-2xl object-cover shrink-0 border border-[var(--border-line)]"
                        placeholderClassName="w-11 h-11 rounded-2xl shrink-0"
                      />
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          {storeSlugOrId ? (
                            <Link
                              to={`/shops/${storeSlugOrId}`}
                              className="font-display font-bold text-sm text-[var(--text-main)] hover:text-[var(--brand-primary)] transition-colors truncate"
                            >
                              {storeName}
                            </Link>
                          ) : (
                            <span className="font-display font-bold text-sm text-[var(--text-main)] truncate">
                              {storeName}
                            </span>
                          )}
                          <span className="text-[11px] font-mono text-[var(--text-muted)]">
                            #{vo.suborderNumber}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {vo.branch?.name ? `${vo.branch.name}` : 'Local Branch'}
                          {vo.branch?.city ? ` · ${vo.branch.city}` : ''}
                          {vo.branch?.phoneNumber ? ` · ${vo.branch.phoneNumber}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {getStatusBadge(subStatus)}
                    </div>
                  </div>

                  {/* Line Items */}
                  <div className="divide-y divide-[var(--border-line)]">
                    {(vo.items || []).map((item) => {
                      const productHref = item.listingSlug
                        ? `/products/${item.listingSlug}`
                        : item.listingId
                        ? `/products/${item.listingId}`
                        : null;
                      return (
                        <div key={item.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <SafeImage
                              src={item.thumbnailUrl}
                              alt={item.title}
                              placeholderType="product"
                              className="w-14 h-14 rounded-2xl object-cover shrink-0 border border-[var(--border-line)]"
                              placeholderClassName="w-14 h-14 rounded-2xl shrink-0"
                            />
                            <div className="min-w-0 space-y-0.5">
                              {productHref ? (
                                <Link
                                  to={productHref}
                                  className="text-xs sm:text-sm font-semibold text-[var(--text-main)] hover:text-[var(--brand-primary)] transition-colors block truncate"
                                >
                                  {item.title}
                                </Link>
                              ) : (
                                <span className="text-xs sm:text-sm font-semibold text-[var(--text-main)] block truncate">
                                  {item.title}
                                </span>
                              )}

                              {item.variantTitle && (
                                <span className="text-[11px] text-[var(--text-muted)] block">
                                  Variant: {item.variantTitle}
                                </span>
                              )}

                              <span className="text-[11px] text-[var(--text-muted)] block">
                                Qty: {item.quantity} × ₹{formatInr(item.unitPrice)}
                                {Number(item.taxAmount || 0) > 0 ? ` (incl. ₹${formatInr(item.taxAmount)} tax)` : ''}
                              </span>

                              {Array.isArray(item.grocerySubstitutions) && item.grocerySubstitutions.length > 0 && (
                                <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[10px] font-semibold">
                                  Substitution: {item.grocerySubstitutions[0].proposedVariant?.variantTitle || 'Proposed'} (
                                  {item.grocerySubstitutions[0].status})
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <span className="text-xs sm:text-sm font-bold text-[var(--text-main)] block">
                              ₹{formatInr(item.totalAmount)}
                            </span>
                            {Number(item.discountAmount || 0) > 0 && (
                              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 block">
                                Saved ₹{formatInr(item.discountAmount)}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Shipment & Live Tracking (when present) */}
                  {Array.isArray(vo.shipments) && vo.shipments.length > 0 && (
                    <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-2 text-xs">
                      <div className="flex items-center gap-1.5 font-bold text-[var(--text-main)]">
                        <Truck className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                        <span>Delivery &amp; Tracking</span>
                      </div>
                      {vo.shipments.map((shp) => (
                        <div key={shp.id} className="space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                            <span className="font-mono text-[var(--text-main)]">
                              Shipment #{shp.shipmentNumber || shp.id}
                              {shp.carrierCode ? ` · ${shp.carrierCode}` : ''}
                            </span>
                            <span className="font-semibold text-[var(--brand-primary)]">{shp.status}</span>
                          </div>
                          {shp.trackingNumber && (
                            <>
                              <p className="text-[11px] text-[var(--text-muted)]">
                                Tracking ID: <span className="font-mono text-[var(--text-main)]">{shp.trackingNumber}</span>
                              </p>
                              <LiveTrackingPanel trackingNumber={shp.trackingNumber} />
                            </>
                          )}
                          {Array.isArray(shp.deliveryTasks) &&
                            shp.deliveryTasks.map((task) => {
                              const safeTrackingUrl =
                                typeof task.trackingUrl === 'string' && /^https?:\/\//i.test(task.trackingUrl)
                                  ? task.trackingUrl
                                  : null;
                              return (
                                <div key={task.id} className="pt-1 border-t border-[var(--border-line)] space-y-0.5 text-[11px]">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[var(--text-muted)]">
                                      Partner: {task.providerName || 'WYNKIE Hyperlocal'} ({task.taskStatus})
                                    </span>
                                    {safeTrackingUrl && (
                                      <a
                                        href={safeTrackingUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 font-semibold text-[var(--brand-primary)] hover:underline"
                                      >
                                        <span>Track</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                    )}
                                  </div>
                                  {task.driverName && (
                                    <p className="text-[var(--text-muted)]">
                                      Rider: {task.driverName}
                                      {task.driverPhone ? ` · ${task.driverPhone}` : ''}
                                    </p>
                                  )}
                                  {task.estimatedDeliveryAt && (
                                    <p className="text-[var(--text-muted)]">
                                      ETA: {formatDateTime(task.estimatedDeliveryAt)}
                                    </p>
                                  )}
                                  {!['DELIVERED', 'CANCELLED', 'FAILED', 'RETURNED_TO_BRANCH'].includes(
                                    String(task.taskStatus || '').toUpperCase()
                                  ) &&
                                    !task.isOtpVerified && (() => {
                                      const activeOtp = otpOverrides[task.id] || task.handoverOtp;
                                      return (
                                        <div className="mt-2 p-2.5 rounded-xl bg-[var(--brand-glow)] border border-[var(--brand-primary)]/30 flex flex-wrap items-center justify-between gap-2">
                                          <div className="flex items-center gap-2">
                                            <KeyRound className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                                            <div>
                                              <p className="text-[11px] font-bold text-[var(--text-main)]">
                                                Delivery Handover OTP
                                              </p>
                                              <p className="text-[10px] text-[var(--text-muted)]">
                                                Share this 6-digit code with your delivery partner at doorstep
                                              </p>
                                            </div>
                                          </div>
                                          {activeOtp ? (
                                            <span
                                              data-testid="delivery-handover-otp"
                                              className="px-3 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--brand-primary)]/40 font-mono text-sm font-black tracking-[0.25em] text-[var(--brand-primary)]"
                                            >
                                              {activeOtp}
                                            </span>
                                          ) : (
                                            <button
                                              type="button"
                                              disabled={otpLoadingTaskId === task.id}
                                              onClick={async () => {
                                                setOtpError('');
                                                setOtpLoadingTaskId(task.id);
                                                try {
                                                  const res = await checkoutService.regenerateHandoverOtp(order.id, task.id);
                                                  if (res?.handoverOtp) {
                                                    setOtpOverrides((prev) => ({ ...prev, [task.id]: res.handoverOtp }));
                                                  }
                                                } catch (err) {
                                                  setOtpError(err?.message || 'Unable to load handover OTP.');
                                                } finally {
                                                  setOtpLoadingTaskId(null);
                                                }
                                              }}
                                              className="px-3 py-1 rounded-lg bg-[var(--brand-primary)] text-white text-[11px] font-bold disabled:opacity-60"
                                            >
                                              {otpLoadingTaskId === task.id ? 'Generating...' : 'Show Handover OTP'}
                                            </button>
                                          )}
                                          {otpError && (
                                            <p className="w-full text-[10px] text-rose-600">{otpError}</p>
                                          )}
                                        </div>
                                      );
                                    })()}
                                </div>
                              );
                            })}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Suborder Footer Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-line)]">
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Store Total: <strong className="text-[var(--text-main)]">₹{formatInr(vo.totalAmount)}</strong>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canViewTaxInvoice && (
                        <button
                          type="button"
                          onClick={() => handleViewSuborderInvoice(vo)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] text-[11px] font-semibold text-[var(--text-main)] hover:border-[var(--brand-primary)]/50 transition-colors"
                        >
                          <FileText className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                          <span>Tax Invoice</span>
                        </button>
                      )}

                      <Link
                        to={dmLink}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--brand-glow)] text-[var(--brand-primary)] text-[11px] font-bold hover:opacity-90 transition-opacity"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Message Store</span>
                      </Link>
                    </div>
                  </div>
                </section>
              );
            })}

            {/* Fulfilment Timeline */}
            <section className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
              <h2 className="font-display font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
                <Clock className="w-4 h-4 text-[var(--brand-primary)]" />
                <span>Order &amp; Fulfilment Timeline</span>
              </h2>

              {timeline.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No status updates recorded yet.</p>
              ) : (
                <ol className="relative border-l border-[var(--border-line)] ml-2 space-y-4">
                  {timeline.map((ev) => (
                    <li key={ev.id} className="ml-4 space-y-0.5">
                      <span className="absolute -left-[5px] mt-1.5 w-2.5 h-2.5 rounded-full bg-[var(--brand-primary)] ring-4 ring-[var(--bg-card)]" />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[var(--text-main)]">{ev.label}</span>
                        <span className="text-[10px] text-[var(--text-muted)]">{formatDateTime(ev.timestamp)}</span>
                      </div>
                      {ev.description && (
                        <p className="text-[11px] text-[var(--text-muted)]">{ev.description}</p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>

          {/* RIGHT COLUMN: Address, Payment Summary, Pricing Breakdown & Cancellation Policy */}
          <div className="lg:col-span-5 space-y-6">
            {/* Delivery Address Snapshot */}
            <section className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Delivery Details</span>
                </h2>
                <span className="text-[10px] uppercase tracking-wider font-bold px-2 py-0.5 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)]">
                  {order.fulfilmentMode === 'DELIVERY' ? 'Home Delivery' : 'Pickup / Local'}
                </span>
              </div>

              {shippingAddr ? (
                <div className="text-xs space-y-1 text-[var(--text-muted)]">
                  <p className="font-bold text-[var(--text-main)]">
                    {shippingAddr.recipientName || 'Customer'}
                    {shippingAddr.addressLabel ? ` (${shippingAddr.addressLabel})` : ''}
                  </p>
                  <p>
                    {shippingAddr.addressLine1}
                    {shippingAddr.addressLine2 ? `, ${shippingAddr.addressLine2}` : ''}
                  </p>
                  {shippingAddr.landmark && <p>Landmark: {shippingAddr.landmark}</p>}
                  <p>
                    {shippingAddr.city}, {shippingAddr.state} — {shippingAddr.postalCode}
                  </p>
                  {shippingAddr.recipientPhone && <p>Phone: {shippingAddr.recipientPhone}</p>}
                </div>
              ) : (
                <p className="text-xs text-[var(--text-muted)]">Delivery address snapshot unavailable.</p>
              )}
            </section>

            {/* Authoritative Price & Payment Breakdown */}
            <section className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-2 border-b border-[var(--border-line)]">
                <h2 className="font-display font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Payment &amp; Pricing</span>
                </h2>
                <span className="text-[11px] font-semibold text-[var(--text-main)]">
                  {formatPaymentStatusLabel(paymentSummary.paymentStatus || order.paymentStatus)}
                </span>
              </div>

              <div className="text-xs space-y-1">
                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>Payment Method</span>
                  <span className="font-semibold text-[var(--text-main)]">
                    {paymentSummary.methodLabel || order.paymentMethodSummary || 'Online Payment'}
                  </span>
                </div>
                {paymentSummary.paidAt && (
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>Paid On</span>
                    <span className="text-[var(--text-main)]">{formatDateTime(paymentSummary.paidAt)}</span>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-[var(--border-line)] space-y-2 text-xs">
                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>Merchandise Subtotal</span>
                  <span className="font-semibold text-[var(--text-main)]">
                    ₹{formatInr(pricing.subtotalAmount)}
                  </span>
                </div>

                {showSplitDiscounts ? (
                  <>
                    {Number(pricing.vendorDiscountAmount || 0) > 0 && (
                      <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                        <span>Store / Vendor Discount</span>
                        <span className="font-semibold">-₹{formatInr(pricing.vendorDiscountAmount)}</span>
                      </div>
                    )}
                    {Number(pricing.platformCouponDiscount || 0) > 0 && (
                      <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                        <span>
                          Platform Coupon{pricing.couponCodeSnapshot ? ` (${pricing.couponCodeSnapshot})` : ''}
                        </span>
                        <span className="font-semibold">-₹{formatInr(pricing.platformCouponDiscount)}</span>
                      </div>
                    )}
                    {Number(pricing.otherDiscountAmount || 0) > 0 && (
                      <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                        <span>Other Eligible Discount</span>
                        <span className="font-semibold">-₹{formatInr(pricing.otherDiscountAmount)}</span>
                      </div>
                    )}
                  </>
                ) : Number(pricing.discountAmount || 0) > 0 ? (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                    <span>
                      Discount{pricing.couponCodeSnapshot ? ` (${pricing.couponCodeSnapshot})` : ''}
                    </span>
                    <span className="font-semibold">-₹{formatInr(pricing.discountAmount)}</span>
                  </div>
                ) : null}

                <div className="flex justify-between text-[var(--text-muted)]">
                  <span>Delivery Fee</span>
                  <span className="font-semibold text-[var(--text-main)]">
                    {Number(pricing.deliveryFeeAmount || 0) === 0 ? 'FREE' : `₹${formatInr(pricing.deliveryFeeAmount)}`}
                  </span>
                </div>

                {Number(pricing.packagingFeeAmount || 0) > 0 && (
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>Packaging Fee</span>
                    <span className="font-semibold text-[var(--text-main)]">
                      ₹{formatInr(pricing.packagingFeeAmount)}
                    </span>
                  </div>
                )}

                {Number(pricing.platformFeeAmount || 0) > 0 && (
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>Platform Fee</span>
                    <span className="font-semibold text-[var(--text-main)]">
                      ₹{formatInr(pricing.platformFeeAmount)}
                    </span>
                  </div>
                )}

                {Number(pricing.taxAmount || 0) > 0 && (
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>Taxes (GST)</span>
                    <span className="font-semibold text-[var(--text-main)]">
                      ₹{formatInr(pricing.taxAmount)}
                    </span>
                  </div>
                )}

                <div className="pt-2 border-t border-[var(--border-line)] flex justify-between text-sm">
                  <span className="font-bold text-[var(--text-main)]">Total</span>
                  <span className="font-extrabold text-[var(--brand-primary)] text-base">
                    ₹{formatInr(pricing.totalAmount)}
                  </span>
                </div>
              </div>

              {/* Refund Records (Honest Status Only) */}
              {Array.isArray(paymentSummary.refunds) && paymentSummary.refunds.length > 0 && (
                <div className="pt-3 border-t border-[var(--border-line)] space-y-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                    Refund Activity
                  </span>
                  {paymentSummary.refunds.map((ref) => (
                    <div
                      key={ref.id}
                      className="p-2.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[11px] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-[var(--text-main)] block">
                          {ref.refundNumber}
                        </span>
                        <span className="text-[var(--text-muted)] truncate block">
                          Status: {ref.status} · {formatDateTime(ref.createdAt)}
                        </span>
                      </div>
                      <span className="font-bold text-[var(--text-main)] shrink-0">
                        ₹{formatInr(ref.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Server-Controlled Cancellation & Customer Support Card */}
            <section className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[var(--brand-primary)]" />
                <h2 className="font-display font-bold text-sm text-[var(--text-main)]">
                  Order Actions &amp; Support
                </h2>
              </div>

              {eligibility?.eligible ? (
                <div className="space-y-3">
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    {eligibility.message}
                    {eligibility.cancellationDeadlineAt
                      ? ` Window ends ${formatDateTime(eligibility.cancellationDeadlineAt)}.`
                      : ''}
                  </p>
                  <button
                    type="button"
                    ref={cancelTriggerRef}
                    onClick={handleOpenCancelModal}
                    className="w-full py-2.5 px-4 rounded-xl border border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400 text-xs font-bold hover:bg-red-500/15 transition-colors"
                  >
                    Cancel Order
                  </button>
                </div>
              ) : (
                eligibility?.message && (
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">{eligibility.message}</p>
                )
              )}

              <Link
                to={
                  primaryVendorOrder?.vendorId
                    ? `/messages?vendorId=${encodeURIComponent(primaryVendorOrder.vendorId)}&orderId=${encodeURIComponent(
                        order.id
                      )}&subject=${encodeURIComponent(`Support for Order #${order.orderNumber || order.id}`)}`
                    : '/messages'
                }
                className="w-full py-2.5 px-4 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-main)] text-xs font-semibold hover:border-[var(--brand-primary)]/50 transition-colors flex items-center justify-center gap-2"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                <span>Need Help? Contact Store Support</span>
              </Link>
            </section>
          </div>
        </div>
      </div>

      {/* Cancel Order Confirmation Modal */}
      {isCancelModalOpen && (
        <OverlayPortal>
          <div
            className="fixed inset-0 flex items-center justify-center p-4 overflow-hidden"
            style={{ zIndex: cancelZIndex }}
            data-lenis-prevent
          >
            <div
              className="fixed inset-0 bg-black/60 backdrop-blur-xs"
              onClick={closeCancelModal}
              aria-hidden="true"
            />
            <div
              ref={cancelDialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="cancel-order-dialog-title"
              className="relative z-10 w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-2xl max-h-[88dvh] overflow-y-auto overscroll-contain space-y-4"
            >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="cancel-order-dialog-title" className="font-display font-bold text-lg text-[var(--text-main)]">
                  Cancel Order #{order.orderNumber || order.id}
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Confirm your reason below. Reserved items will be released back to the store immediately.
                </p>
              </div>
              <button
                type="button"
                onClick={closeCancelModal}
                disabled={isCancelling}
                className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
                aria-label="Close cancel dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {cancelError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-600 dark:text-red-400 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{cancelError}</span>
              </div>
            )}

            <form onSubmit={handleConfirmCancelOrder} className="space-y-4">
              <div className="space-y-2">
                <span className="text-xs font-semibold text-[var(--text-main)] block">
                  Select a reason *
                </span>
                <div className="space-y-1.5">
                  {(eligibility?.allowedReasons || [
                    'Ordered by mistake',
                    'Found a better option nearby',
                    'Delivery estimate is too long',
                    'Need to change delivery address or items',
                    'Other',
                  ]).map((reasonOpt) => (
                    <label
                      key={reasonOpt}
                      className={`flex items-center gap-2.5 p-2.5 rounded-xl border cursor-pointer text-xs transition-colors ${
                        selectedReasonOption === reasonOpt
                          ? 'border-[var(--brand-primary)] bg-[var(--brand-glow)]/30 text-[var(--text-main)] font-semibold'
                          : 'border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="cancelReason"
                        value={reasonOpt}
                        checked={selectedReasonOption === reasonOpt}
                        onChange={() => setSelectedReasonOption(reasonOpt)}
                        className="accent-[var(--brand-primary)]"
                      />
                      <span>{reasonOpt}</span>
                    </label>
                  ))}
                </div>
              </div>

              {selectedReasonOption === 'Other' && (
                <div className="space-y-1.5">
                  <label htmlFor="custom-cancel-reason" className="text-xs font-semibold text-[var(--text-main)] block">
                    Enter cancellation reason *
                  </label>
                  <textarea
                    id="custom-cancel-reason"
                    rows={3}
                    value={customReason}
                    onChange={(e) => setCustomReason(e.target.value)}
                    placeholder="Tell us why you are cancelling..."
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs text-[var(--text-main)] focus:outline-hidden focus:border-[var(--brand-primary)]"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeCancelModal}
                  disabled={isCancelling}
                  className="px-4 py-2 rounded-xl border border-[var(--border-line)] text-xs font-semibold text-[var(--text-main)] hover:bg-[var(--bg-secondary)] disabled:opacity-50"
                >
                  Keep Order
                </button>
                <button
                  type="submit"
                  disabled={isCancelling || resolvedCancelReason.length < 3}
                  className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 disabled:opacity-50 transition-colors"
                >
                  {isCancelling ? 'Cancelling...' : 'Confirm Cancellation'}
                </button>
              </div>
            </form>
            </div>
          </div>
        </OverlayPortal>
      )}

      {/* Printable Receipt & Tax Invoice Modal */}
      {receiptModalData && (
        <OverlayPortal>
          <div
            className="fixed inset-0 flex items-center justify-center p-4 overflow-hidden"
            style={{ zIndex: receiptZIndex }}
            data-lenis-prevent
          >
            <div
              className="fixed inset-0 bg-black/60 backdrop-blur-xs"
              onClick={closeReceiptModal}
              aria-hidden="true"
            />
            <div
              ref={receiptDialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="receipt-dialog-title"
              className="relative z-10 w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-2xl max-h-[88dvh] overflow-y-auto overscroll-contain space-y-5"
            >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[var(--border-line)]">
              <div>
                <h2 id="receipt-dialog-title" className="font-display font-bold text-lg text-[var(--text-main)]">
                  {receiptModalData.title}
                </h2>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Authoritative WYNKIE Billing Record
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-line)] text-xs font-semibold hover:bg-[var(--bg-secondary)]"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={closeReceiptModal}
                  className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
                  aria-label="Close receipt modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {receiptModalData.kind === 'receipt' ? (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3 p-3.5 rounded-2xl bg-[var(--bg-secondary)]">
                  <div>
                    <span className="text-[10px] uppercase text-[var(--text-muted)] block">Receipt #</span>
                    <span className="font-mono font-bold text-[var(--text-main)]">
                      {receiptModalData.data.receiptNumber}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-[var(--text-muted)] block">Placed On</span>
                    <span className="font-semibold text-[var(--text-main)]">
                      {formatDateTime(receiptModalData.data.placedAt)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-[var(--text-muted)] block">Order Status</span>
                    <span className="font-semibold text-[var(--text-main)]">{receiptModalData.data.orderStatus}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-[var(--text-muted)] block">Payment</span>
                    <span className="font-semibold text-[var(--text-main)]">
                      {receiptModalData.data.paymentSummary?.methodLabel || receiptModalData.data.paymentStatus}
                    </span>
                  </div>
                </div>

                {(receiptModalData.data.vendorSections || []).map((vs) => (
                  <div key={vs.vendorOrderId} className="border border-[var(--border-line)] rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-line)]">
                      <div>
                        <span className="font-bold text-[var(--text-main)]">{vs.vendorName}</span>
                        {vs.branchName && (
                          <span className="text-[var(--text-muted)]"> · {vs.branchName}</span>
                        )}
                      </div>
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        #{vs.vendorOrderNumber}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      {(vs.items || []).map((it) => (
                        <div key={it.id} className="flex justify-between gap-2">
                          <span className="text-[var(--text-main)]">
                            {it.title} × {it.quantity}
                          </span>
                          <span className="font-semibold text-[var(--text-main)] shrink-0">
                            ₹{formatInr(it.totalAmount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] space-y-1.5">
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>Merchandise Subtotal</span>
                    <span>₹{formatInr(receiptModalData.data.pricingBreakdown?.subtotalAmount)}</span>
                  </div>
                  {Number(receiptModalData.data.pricingBreakdown?.discountAmount || 0) > 0 && (
                    <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                      <span>Discounts</span>
                      <span>-₹{formatInr(receiptModalData.data.pricingBreakdown?.discountAmount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-[var(--text-muted)]">
                    <span>Delivery &amp; Packaging</span>
                    <span>
                      ₹
                      {formatInr(
                        Number(receiptModalData.data.pricingBreakdown?.deliveryFeeAmount || 0) +
                          Number(receiptModalData.data.pricingBreakdown?.packagingFeeAmount || 0)
                      )}
                    </span>
                  </div>
                  {Number(receiptModalData.data.pricingBreakdown?.platformFeeAmount || 0) > 0 && (
                    <div className="flex justify-between text-[var(--text-muted)]">
                      <span>Platform Fee</span>
                      <span>₹{formatInr(receiptModalData.data.pricingBreakdown?.platformFeeAmount)}</span>
                    </div>
                  )}
                  {Number(receiptModalData.data.pricingBreakdown?.taxAmount || 0) > 0 && (
                    <div className="flex justify-between text-[var(--text-muted)]">
                      <span>Taxes (GST)</span>
                      <span>₹{formatInr(receiptModalData.data.pricingBreakdown?.taxAmount)}</span>
                    </div>
                  )}
                  <div className="pt-2 border-t border-[var(--border-line)] flex justify-between text-sm font-extrabold text-[var(--text-main)]">
                    <span>Grand Total</span>
                    <span className="text-[var(--brand-primary)]">
                      ₹{formatInr(receiptModalData.data.pricingBreakdown?.totalAmount)}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="p-3.5 rounded-2xl bg-[var(--bg-secondary)] grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-[10px] uppercase text-[var(--text-muted)] block">Invoice #</span>
                    <span className="font-mono font-bold text-[var(--text-main)]">
                      {receiptModalData.data.invoiceNumber}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-[var(--text-muted)] block">Document Type</span>
                    <span className="font-semibold text-[var(--text-main)]">
                      {receiptModalData.data.documentType}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-[var(--text-muted)] block">Seller</span>
                    <span className="font-semibold text-[var(--text-main)]">
                      {receiptModalData.data.vendorLegalNameSnapshot || receiptModalData.data.vendor?.legalName || 'Store'}
                    </span>
                  </div>
                  {receiptModalData.data.vendorGstinSnapshot && (
                    <div>
                      <span className="text-[10px] uppercase text-[var(--text-muted)] block">GSTIN</span>
                      <span className="font-mono font-semibold text-[var(--text-main)]">
                        {receiptModalData.data.vendorGstinSnapshot}
                      </span>
                    </div>
                  )}
                </div>

                {Array.isArray(receiptModalData.data.lines) && receiptModalData.data.lines.length > 0 && (
                  <div className="border border-[var(--border-line)] rounded-2xl p-4 space-y-2">
                    {receiptModalData.data.lines.map((ln) => (
                      <div key={ln.id} className="flex justify-between gap-3">
                        <div className="min-w-0">
                          <span className="font-semibold text-[var(--text-main)] block truncate">
                            {ln.description}
                          </span>
                          <span className="text-[10px] text-[var(--text-muted)]">
                            Qty: {Number(ln.quantity)} · Taxable ₹{formatInr(ln.taxableAmount)} · GST ₹
                            {formatInr(ln.totalTaxAmount)}
                          </span>
                        </div>
                        <span className="font-bold text-[var(--text-main)] shrink-0">
                          ₹{formatInr(ln.lineTotal)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] flex justify-between text-sm font-extrabold">
                  <span>Invoice Total</span>
                  <span className="text-[var(--brand-primary)]">
                    ₹{formatInr(receiptModalData.data.totalAmount)}
                  </span>
                </div>
              </div>
            )}
            </div>
          </div>
        </OverlayPortal>
      )}
    </div>
  );
};

export default OrderDetailPage;
