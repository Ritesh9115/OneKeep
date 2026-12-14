import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ShoppingBag,
  CheckCircle2,
  XCircle,
  PackageCheck,
  QrCode,
  RefreshCw,
  Truck,
  RotateCcw,
  AlertCircle,
} from 'lucide-react';
import { useVendor } from '../context/VendorContext';
import { orderService } from '../services/api/orderService';
import { StatusBadge } from '../components/ui/StatusBadge';

const ORDER_TABS = [
  { id: 'ALL', label: 'All Orders' },
  { id: 'PENDING_ACCEPTANCE', label: 'Incoming' },
  { id: 'PREPARING', label: 'Preparing' },
  { id: 'READY_FOR_PICKUP', label: 'Ready for Pickup' },
  { id: 'IN_TRANSIT', label: 'Handed Over' },
  { id: 'CANCELLED', label: 'Rejected / Cancelled' },
  { id: 'RETURNS', label: 'Returns & Disputes' },
];

export function OrdersPage() {
  const { activeVendorId, activeBranchId } = useVendor();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('ALL');
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [podOrder, setPodOrder] = useState(null);
  const [podData, setPodData] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const ordersQuery = useQuery({
    queryKey: ['vendor-orders', activeVendorId, activeBranchId, tab],
    queryFn: ({ signal }) =>
      orderService.listVendorOrders(activeVendorId, {
        status: tab === 'ALL' || tab === 'RETURNS' ? undefined : tab,
        branchId: activeBranchId,
        signal,
      }),
    enabled: Boolean(activeVendorId && tab !== 'RETURNS'),
    refetchInterval: 10000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
  });

  const returnsQuery = useQuery({
    queryKey: ['vendor-returns', activeVendorId],
    queryFn: ({ signal }) => orderService.listVendorReturns(activeVendorId, { signal }),
    enabled: Boolean(activeVendorId && tab === 'RETURNS'),
  });

  const refreshOrders = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['vendor-orders', activeVendorId] }),
      queryClient.invalidateQueries({ queryKey: ['vendor-returns', activeVendorId] }),
    ]);
  };

  const handleAccept = async (suborderId) => {
    setBusyId(suborderId);
    setError('');
    try {
      await orderService.acceptSuborder(activeVendorId, suborderId);
      setSuccessMsg('Order accepted.');
      await refreshOrders();
    } catch (err) {
      setError(err?.message || 'Unable to accept order.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (e) => {
    e.preventDefault();
    if (!rejectTarget) return;
    setBusyId(rejectTarget.id);
    setError('');
    try {
      await orderService.rejectSuborder(activeVendorId, rejectTarget.id, rejectReason.trim() || 'Item unavailable');
      setSuccessMsg('Order rejected.');
      setRejectTarget(null);
      setRejectReason('');
      await refreshOrders();
    } catch (err) {
      setError(err?.message || 'Unable to reject order.');
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusTransition = async (suborderId, newStatus) => {
    setBusyId(suborderId);
    setError('');
    try {
      await orderService.updateSuborderStatus(activeVendorId, suborderId, { newStatus });
      setSuccessMsg(`Order moved to ${newStatus.replace(/_/g, ' ')}.`);
      await refreshOrders();
    } catch (err) {
      setError(err?.message || `Unable to transition order to ${newStatus}.`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDispatchDelivery = async (order) => {
    if (busyId === order.id) return;
    setBusyId(order.id);
    setError('');
    try {
      const res = await orderService.dispatchDeliveryTask(activeVendorId, {
        vendorOrderId: order.id,
        deliveryType: order.deliveryType || 'STANDARD',
      });
      setSuccessMsg(`WYNKIE delivery requested (${res?.deliveryTask?.taskNumber || 'queued'}).`);
      await refreshOrders();
    } catch (err) {
      setError(err?.message || 'Unable to request WYNKIE delivery.');
    } finally {
      setBusyId(null);
    }
  };

  const handleGeneratePodQr = async (order) => {
    setBusyId(order.id);
    setError('');
    try {
      const qr = await orderService.generatePodQr(activeVendorId, order.id);
      setPodOrder(order);
      setPodData(qr);
    } catch (err) {
      setError(err?.message || 'Unable to generate Digital POD QR.');
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifyPod = async () => {
    if (!podOrder) return;
    setBusyId(podOrder.id);
    setError('');
    try {
      const verified = await orderService.verifyPodPayment(activeVendorId, podOrder.id, {
        qrCodeId: podData?.qrId || podData?.id,
      });
      setPodData((prev) => ({ ...prev, ...verified }));
      setSuccessMsg('Gateway verification refreshed.');
      await refreshOrders();
    } catch (err) {
      setError(err?.message || 'Gateway POD verification failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAdjudicateReturn = async (returnId, decision) => {
    setBusyId(returnId);
    setError('');
    try {
      await orderService.adjudicateReturn(activeVendorId, returnId, {
        decision,
        vendorResponse: `Vendor ${decision.toLowerCase()} return request`,
      });
      setSuccessMsg(`Return request ${decision.toLowerCase()}.`);
      await refreshOrders();
    } catch (err) {
      setError(err?.message || 'Unable to adjudicate return.');
    } finally {
      setBusyId(null);
    }
  };

  if (!activeVendorId) {
    return (
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 text-sm text-[var(--text-muted)]">
        Select an active verified store to manage Live Orders & Digital POD.
      </div>
    );
  }

  const orders = Array.isArray(ordersQuery.data)
    ? ordersQuery.data
    : Array.isArray(ordersQuery.data?.suborders)
    ? ordersQuery.data.suborders
    : [];
  const returnsList = Array.isArray(returnsQuery.data)
    ? returnsQuery.data
    : Array.isArray(returnsQuery.data?.returns)
    ? returnsQuery.data.returns
    : [];

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-xl sm:text-2xl flex items-center gap-2">
            <ShoppingBag className="w-5 h-5 text-[#FF5722]" />
            <span>Live Order Queue & Cashless POD</span>
          </h1>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Accept, pack, and hand over orders to riders. 100% cashless Digital POD (no cash COD).
          </p>
        </div>

        <button
          type="button"
          onClick={refreshOrders}
          className="px-3.5 py-2 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs font-bold inline-flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)]">
        {ORDER_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
              tab === t.id
                ? 'bg-[#FF5722] text-white'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 text-xs font-semibold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {successMsg && (
        <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 text-xs font-semibold">
          {successMsg}
        </div>
      )}

      {tab === 'RETURNS' ? (
        <div className="space-y-3">
          {returnsList.length === 0 ? (
            <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-8 text-center text-sm text-[var(--text-muted)]">
              No customer return or dispute requests.
            </div>
          ) : (
            returnsList.map((ret) => (
              <div key={ret.id} className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <RotateCcw className="w-4 h-4 text-[#FF5722]" />
                    <span className="font-bold text-sm">Return #{ret.id.slice(0, 8)}</span>
                    <StatusBadge status={ret.status} />
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-1">{ret.reason || 'Customer return request'}</p>
                </div>
                {ret.status === 'REQUESTED' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyId === ret.id}
                      onClick={() => handleAdjudicateReturn(ret.id, 'APPROVED')}
                      className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                    >
                      Approve Return
                    </button>
                    <button
                      type="button"
                      disabled={busyId === ret.id}
                      onClick={() => handleAdjudicateReturn(ret.id, 'REJECTED')}
                      className="px-3.5 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold"
                    >
                      Reject Return
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : ordersQuery.isLoading ? (
        <div className="h-48 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] animate-pulse" />
      ) : ordersQuery.isError ? (
        <div role="alert" className="rounded-3xl bg-rose-500/10 border border-rose-500/25 p-6 text-center space-y-3 text-xs text-rose-600">
          <p className="font-bold">{ordersQuery.error?.message || 'Unable to load orders.'}</p>
          <button
            type="button"
            onClick={() => ordersQuery.refetch()}
            className="px-4 py-2 rounded-xl bg-rose-600 text-white font-bold"
          >
            Retry
          </button>
        </div>
      ) : orders.length === 0 ? (
        <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-8 text-center text-sm text-[var(--text-muted)]">
          No orders in this queue.
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const st = String(order.fulfillmentStatus || order.status || '').toUpperCase();
            const isPod = order.paymentMethod === 'DIGITAL_POD' || order.paymentMode === 'DIGITAL_POD';
            const isNewOrder = ['PLACED', 'PENDING_ACCEPTANCE', 'CONFIRMED', 'ACCEPTED'].includes(st);
            const items = Array.isArray(order.items) ? order.items : [];
            const shipping = order.shippingAddressSnapshot || null;
            const activeTask =
              (Array.isArray(order.deliveryTasks) && order.deliveryTasks.find((t) => !['CANCELLED', 'FAILED'].includes(t.taskStatus))) ||
              order.shipments?.flatMap((s) => s.deliveryTasks || []).find((t) => !['CANCELLED', 'FAILED'].includes(t.taskStatus)) ||
              null;
            const createdMs = order.createdAt ? new Date(order.createdAt).getTime() : null;
            const acceptDeadline = createdMs ? new Date(createdMs + 10 * 60 * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;
            const prepDeadline = createdMs ? new Date(createdMs + 25 * 60 * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;

            const nextStepHint = ['PLACED', 'PENDING_ACCEPTANCE', 'CONFIRMED'].includes(st)
              ? `Next Step: Click Accept${acceptDeadline ? ` (accept by ${acceptDeadline} — 10 min SLA)` : ' (within 10 mins)'}`
              : st === 'ACCEPTED'
                ? `Next Step: Click Start Preparing & pack items${prepDeadline ? ` (pack by ${prepDeadline})` : ''}`
                : st === 'PREPARING'
                  ? `Next Step: Pack items and click Mark Ready for Pickup${prepDeadline ? ` (target ${prepDeadline})` : ''}`
                  : st === 'READY_FOR_PICKUP'
                    ? activeTask
                      ? `WYNKIE Rider Dispatch: ${activeTask.taskNumber} (${activeTask.taskStatus})${activeTask.assignedRider?.displayName ? ` • Rider: ${activeTask.assignedRider.displayName}` : ' • Assigning Rider'}`
                      : 'Next Step: Click Request WYNKIE Delivery to assign a WYNKIE rider'
                    : st === 'IN_TRANSIT'
                      ? 'Handed over to WYNKIE Rider for doorstep delivery.'
                      : null;

            return (
              <div key={order.id} className={`rounded-3xl bg-[var(--bg-card)] border p-5 space-y-4 ${isNewOrder ? 'border-[#FF5722]/40' : 'border-[var(--border-line)]'}`}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="font-display font-bold text-base">
                        Order #{order.vendorOrderNumber || order.suborderNumber || order.orderNumber || order.id.slice(0, 8)}
                      </h2>
                      <StatusBadge status={st} />
                      {isNewOrder && (
                        <span className="px-2 py-0.5 rounded-full bg-[#FF5722]/15 text-[#FF5722] text-[10px] font-extrabold uppercase tracking-wider">
                          New
                        </span>
                      )}
                      {isPod && <StatusBadge status={order.paymentStatus || 'PENDING'} label={`POD: ${order.paymentStatus || 'PENDING'}`} />}
                    </div>
                    <p className="text-xs text-[var(--text-muted)] mt-1">
                      Total: ₹{Number(order.totalAmount ?? order.subtotalAmount ?? 0).toFixed(2)} • WYNKIE Delivery Network
                      {order.createdAt ? ` • ${new Date(order.createdAt).toLocaleString()}` : ''}
                    </p>
                    {shipping && (
                      <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        Customer: <strong className="text-[var(--text-main)]">{shipping.recipientName || shipping.fullName || 'Customer'}</strong>
                        {shipping.city || shipping.postalCode ? ` — ${[shipping.addressLine1, shipping.city, shipping.postalCode].filter(Boolean).join(', ')}` : ''}
                      </p>
                    )}
                    {nextStepHint && (
                      <p className="text-[11px] font-semibold text-[#FF5722] mt-1">
                        {nextStepHint}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {['PLACED', 'PENDING_ACCEPTANCE', 'CONFIRMED'].includes(st) && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() => handleAccept(order.id)}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Accept</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() => setRejectTarget(order)}
                          className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </>
                    )}

                    {st === 'ACCEPTED' && (
                      <button
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() => handleStatusTransition(order.id, 'PREPARING')}
                        className="px-3.5 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold"
                      >
                        Start Preparing
                      </button>
                    )}

                    {st === 'PREPARING' && (
                      <button
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() => handleStatusTransition(order.id, 'READY_FOR_PICKUP')}
                        className="px-3.5 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <PackageCheck className="w-3.5 h-3.5" />
                        <span>Mark Ready for Pickup</span>
                      </button>
                    )}

                    {st === 'READY_FOR_PICKUP' && (
                      <>
                        {!activeTask ? (
                          <button
                            type="button"
                            disabled={busyId === order.id}
                            onClick={() => handleDispatchDelivery(order)}
                            className="px-3.5 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold inline-flex items-center gap-1 disabled:opacity-60"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            <span>Request WYNKIE Delivery</span>
                          </button>
                        ) : (
                          <span className="px-3 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1">
                            <Truck className="w-3.5 h-3.5" />
                            <span>{activeTask.taskNumber} • {activeTask.taskStatus}</span>
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() => handleStatusTransition(order.id, 'IN_TRANSIT')}
                          className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Truck className="w-3.5 h-3.5" />
                          <span>Handover to Rider</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {items.length > 0 && (
                  <div className="rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] p-3 space-y-1.5">
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
                      Ordered Items ({items.length})
                    </p>
                    <div className="divide-y divide-[var(--border-line)]">
                      {items.map((item, idx) => (
                        <div key={item.id || idx} className="py-1.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <span className="font-semibold text-[var(--text-main)]">
                              {Number(item.quantity ?? 1)}× {item.itemTitleSnapshot || item.productTitle || item.title || item.itemName || item.name || 'Item'}
                            </span>
                            {(item.vendorSkuSnapshot || item.variantName) && (
                              <span className="text-[11px] text-[var(--text-muted)] ml-1.5">
                                ({[item.variantName, item.vendorSkuSnapshot].filter(Boolean).join(' • ')})
                              </span>
                            )}
                          </div>
                          <span className="font-bold text-[var(--text-main)] shrink-0">
                            ₹{Number(item.totalAmount ?? item.lineTotal ?? (Number(item.unitPrice ?? 0) * Number(item.quantity ?? 1))).toFixed(2)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {isPod && (
                  <p className="text-[11px] text-[var(--text-muted)] bg-[var(--bg-secondary)]/60 px-3 py-2 rounded-xl">
                    3PL Delivery Boundary: Doorstep Digital POD QR generation and delivery completion are handled by the WYNKIE Delivery Rider app.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Reject Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <form
            onSubmit={handleReject}
            className="w-full max-w-md rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4"
          >
            <h3 className="font-display font-bold text-lg">Reject Order</h3>
            <textarea
              required
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Reason for rejection (e.g. item out of stock)..."
              className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectTarget(null)} className="px-4 py-2 rounded-xl border text-xs font-bold">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold">
                Confirm Reject
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Digital POD QR Modal */}
      {podOrder && podData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4 text-xs">
            <h3 className="font-display font-bold text-lg">Cashless Digital POD</h3>
            <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] space-y-1">
              <p><strong>Amount Due:</strong> ₹{Number(podData.amount ?? podOrder.totalAmount ?? 0).toFixed(2)}</p>
              <p><strong>QR Status:</strong> {podData.status || 'ACTIVE'}</p>
              {podData.expiresAt && <p><strong>Expires At:</strong> {new Date(podData.expiresAt).toLocaleTimeString()}</p>}
              {podData.upiUri && <p className="font-mono break-all text-[11px] pt-2">{podData.upiUri}</p>}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPodOrder(null)} className="px-4 py-2 rounded-xl border font-bold">
                Close
              </button>
              <button type="button" onClick={handleVerifyPod} className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold">
                Verify Gateway Status
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
