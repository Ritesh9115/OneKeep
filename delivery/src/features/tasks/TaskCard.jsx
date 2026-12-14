import React from 'react';
import { 
  MapPin, 
  Phone, 
  Navigation, 
  Package, 
  Clock, 
  AlertTriangle, 
  QrCode, 
  KeyRound, 
  CheckCircle2, 
  Lock, 
  Zap, 
  Building2, 
  User, 
  ArrowRight,
  ShieldAlert
} from 'lucide-react';

export function TaskCard({
  task,
  onAccept,
  onArrivedAtVendor,
  onConfirmPickup,
  onStartOutForDelivery,
  onOpenPodQr,
  onOpenOtpModal,
  onOpenExceptionModal,
  onSelectForMap,
}) {
  const getStatusBadge = () => {
    switch (task.taskStatus) {
      case 'ASSIGNED':
        return <span className="bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase">New Task</span>;
      case 'ACCEPTED':
        return <span className="bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase">En Route to Vendor</span>;
      case 'AT_PICKUP':
        return <span className="bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase">At Vendor</span>;
      case 'PICKED_UP':
        return <span className="bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase">Picked Up</span>;
      case 'OUT_FOR_DELIVERY':
        return <span className="bg-[#FF5722]/10 text-[#FF5722] border border-[#FF5722]/30 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase animate-pulse">Out for Delivery</span>;
      case 'HANDOVER_VERIFIED_PAYMENT_PENDING':
        return <span className="bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase">Awaiting UPI Payment</span>;
      case 'DELIVERED':
        return <span className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase">Delivered</span>;
      case 'FAILED':
      case 'RETURNED_TO_BRANCH':
        return <span className="bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase">Refused / Exception</span>;
      default:
        return <span className="bg-zinc-200 dark:bg-zinc-800 text-zinc-600 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase">{task.taskStatus}</span>;
    }
  };

  const vendorName =
    task.vendor?.name ||
    task.pickupAddressSnapshot?.name ||
    task.pickupAddressSnapshot?.branchName ||
    'Merchant';
  const vendorBranch =
    task.vendor?.branch ||
    [task.pickupAddressSnapshot?.addressLine1, task.pickupAddressSnapshot?.city].filter(Boolean).join(', ') ||
    '';
  const customerName =
    task.customer?.name ||
    task.dropAddressSnapshot?.recipientName ||
    task.dropAddressSnapshot?.fullName ||
    'Customer';
  const customerAddress =
    task.customer?.address ||
    [
      task.dropAddressSnapshot?.addressLine1,
      task.dropAddressSnapshot?.addressLine2,
      task.dropAddressSnapshot?.city,
      task.dropAddressSnapshot?.state,
      task.dropAddressSnapshot?.postalCode,
    ]
      .filter(Boolean)
      .join(', ') ||
    'Address on file';
  const customerInstructions =
    task.customer?.instructions || task.dropAddressSnapshot?.deliveryInstructions || '';
  const payoutAmount = Number(task.payoutAmount ?? task.deliveryFeeCharged ?? 0);
  const orderTotal = task.orderTotal ?? task.shipment?.vendorOrder?.totalAmount ?? 0;

  return (
    <div className="bg-[var(--bg-card)] rounded-2xl border border-[var(--border-line)] p-4 shadow-sm hover:shadow-md transition-shadow">
      {/* Top Meta Bar */}
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--border-line)]">
        <div className="flex items-center gap-2">
          <span className="font-mono font-bold text-xs text-[var(--text-main)]">
            {task.taskNumber}
          </span>
          {task.deliveryType === 'EXPRESS' ? (
            <span className="flex items-center gap-0.5 text-[10px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300">
              <Zap className="w-3 h-3 fill-current" /> Express
            </span>
          ) : (
            <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
              Standard
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {getStatusBadge()}
          <span className="text-xs font-black text-emerald-600 dark:text-emerald-400">
            +₹{payoutAmount.toFixed(0)}
          </span>
        </div>
      </div>

      {/* Distance and Payment Tag */}
      <div className="flex items-center justify-between py-2 text-xs text-[var(--text-muted)]">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1 font-semibold text-[var(--text-main)]">
            <Navigation className="w-3.5 h-3.5 text-[#FF5722]" /> {task.distanceKm ?? '—'} km
          </span>
          <span className="flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" /> ~{task.estimatedMinutes ?? '—'} mins
          </span>
        </div>
        <div>
          {task.paymentMethod === 'DIGITAL_POD' ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#FF5722] bg-[#FF5722]/10 px-2 py-0.5 rounded-md">
              <QrCode className="w-3 h-3" /> Digital POD (₹{orderTotal})
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-md">
              <CheckCircle2 className="w-3 h-3" /> Prepaid (₹{orderTotal})
            </span>
          )}
        </div>
      </div>

      {/* Pickup vs Drop Locations (Stacked Timeline Style) */}
      <div className="space-y-3 my-2 text-xs">
        {/* Vendor Section */}
        <div className="relative pl-6 before:content-[''] before:absolute before:left-2 before:top-2.5 before:w-2 before:h-2 before:rounded-full before:bg-blue-500 after:content-[''] after:absolute after:left-[11px] after:top-5 after:w-[2px] after:h-8 after:bg-zinc-300 dark:after:bg-zinc-700">
          <div className="flex items-center justify-between">
            <p className="font-extrabold text-[var(--text-main)] flex items-center gap-1">
              <Building2 className="w-3.5 h-3.5 text-blue-500" />
              {vendorName}
            </p>
            {task.vendor?.phone && (
              <a
                href={`tel:${task.vendor.phone}`}
                className="text-[10px] font-semibold text-blue-600 hover:underline flex items-center gap-0.5"
              >
                <Phone className="w-3 h-3" /> Call
              </a>
            )}
          </div>
          <p className="text-[11px] text-[var(--text-muted)] line-clamp-1">{vendorBranch}</p>
        </div>

        {/* Customer Section */}
        <div className="relative pl-6 before:content-[''] before:absolute before:left-2 before:top-2.5 before:w-2 before:h-2 before:rounded-full before:bg-[#FF5722]">
          <div className="flex items-center justify-between">
            <p className="font-extrabold text-[var(--text-main)] flex items-center gap-1">
              <User className="w-3.5 h-3.5 text-[#FF5722]" />
              {customerName}
            </p>
            {['DELIVERED', 'CANCELLED'].includes(task.taskStatus) ? (
              <span className="text-[10px] font-medium text-[var(--text-muted)]">
                Contact hidden
              </span>
            ) : (
              <span
                className="text-[10px] font-semibold text-[#FF5722] flex items-center gap-1"
                title="Customer phone number is privacy-masked; use support relay if needed"
              >
                <Phone className="w-3 h-3" />{' '}
                {task.customer?.maskedPhone || task.dropAddressSnapshot?.maskedCustomerPhone || 'Protected'}
              </span>
            )}
          </div>
          <p className="text-[11px] text-[var(--text-muted)] line-clamp-1">{customerAddress}</p>
          {customerInstructions && (
            <p className="text-[10px] italic text-[var(--text-muted)] mt-0.5">
              Note: "{customerInstructions}"
            </p>
          )}
        </div>
      </div>

      {/* Items Summary */}
      {task.items && task.items.length > 0 && (
        <div className="p-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs my-2">
          <p className="text-[10px] font-bold text-[var(--text-muted)] uppercase mb-1">
            Package Contents ({task.items.length} item{task.items.length > 1 ? 's' : ''})
          </p>
          {task.items.map((it, idx) => (
            <div key={idx} className="flex justify-between items-center text-[11px]">
              <span className="font-medium text-[var(--text-main)] truncate max-w-[200px]">
                {it.quantity}x {it.name}
              </span>
              <span className="font-bold text-[var(--text-main)]">₹{it.price}</span>
            </div>
          ))}
        </div>
      )}

      {/* Gated Vendor Readiness Invariant Notice */}
      {['ASSIGNED', 'ACCEPTED', 'AT_PICKUP'].includes(task.taskStatus) && !task.isReadyForPickup && (
        <div className="my-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0 text-amber-600" />
          <div className="text-[11px] leading-tight">
            <strong>Pickup Gated:</strong> {task.pickupInstructions}
          </div>
        </div>
      )}

      {/* Handover Verified & Awaiting UPI Banner */}
      {task.taskStatus === 'HANDOVER_VERIFIED_PAYMENT_PENDING' && (
        <div className="my-2 p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-900 dark:text-amber-200 text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <QrCode className="w-4 h-4 shrink-0 text-[#FF5722]" />
            <span className="text-[11px] font-bold">OTP Verified. Present Dynamic QR for UPI Payment.</span>
          </div>
          <button
            onClick={() => onOpenPodQr(task)}
            className="text-[10px] font-black px-2 py-1 rounded bg-[#FF5722] text-white"
          >
            Show QR
          </button>
        </div>
      )}

      {/* State Machine Transition Action Buttons */}
      <div className="mt-3 pt-3 border-t border-[var(--border-line)] flex flex-wrap items-center justify-between gap-2">
        <button
          onClick={() => onSelectForMap(task)}
          className="text-xs font-bold text-[var(--text-muted)] hover:text-[#FF5722] flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-[var(--bg-secondary)]"
        >
          <Navigation className="w-3.5 h-3.5" /> View Route
        </button>

        <div className="flex items-center gap-2 ml-auto">
          {/* ASSIGNED -> Accept */}
          {task.taskStatus === 'ASSIGNED' && (
            <button
              onClick={() => onAccept(task.id)}
              className="py-1.5 px-4 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white font-bold text-xs flex items-center gap-1 shadow-sm shadow-[#FF5722]/20 active:scale-95 transition-all"
            >
              <span>Accept Task</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          {/* ACCEPTED -> Arrived at Vendor */}
          {task.taskStatus === 'ACCEPTED' && (
            <button
              onClick={() => onArrivedAtVendor(task.id)}
              className="py-1.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs flex items-center gap-1 active:scale-95 transition-all"
            >
              <span>At Vendor Counter</span>
            </button>
          )}

          {/* AT_PICKUP -> Confirm Pickup (Gated by isReadyForPickup) */}
          {task.taskStatus === 'AT_PICKUP' && (
            <button
              onClick={() => onConfirmPickup(task.id)}
              disabled={!task.isReadyForPickup}
              className={`py-1.5 px-4 rounded-xl font-bold text-xs flex items-center gap-1 transition-all ${
                task.isReadyForPickup
                  ? 'bg-purple-600 hover:bg-purple-700 text-white shadow-sm active:scale-95'
                  : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-400 cursor-not-allowed opacity-60'
              }`}
              title={!task.isReadyForPickup ? 'Awaiting vendor packaging completion' : 'Confirm pickup'}
            >
              {!task.isReadyForPickup ? (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  <span>Vendor Packaging...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Confirm Pickup</span>
                </>
              )}
            </button>
          )}

          {/* PICKED_UP -> Out for Delivery */}
          {task.taskStatus === 'PICKED_UP' && (
            <button
              onClick={() => onStartOutForDelivery(task.id)}
              className="py-1.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1 shadow-sm active:scale-95 transition-all"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Start Delivery Run</span>
            </button>
          )}

          {/* OUT_FOR_DELIVERY -> Handover Controls */}
          {task.taskStatus === 'OUT_FOR_DELIVERY' && (
            <>
              {task.paymentMethod === 'DIGITAL_POD' && task.paymentStatus !== 'PAID' && (
                <button
                  onClick={() => onOpenPodQr(task)}
                  className="py-1.5 px-3 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white font-bold text-xs flex items-center gap-1 shadow-sm active:scale-95"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>Collect UPI</span>
                </button>
              )}

              <button
                onClick={() => onOpenOtpModal(task)}
                className="py-1.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1 shadow-sm active:scale-95"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Verify OTP</span>
              </button>

              <button
                onClick={() => onOpenExceptionModal(task)}
                className="p-1.5 rounded-xl text-rose-600 hover:bg-rose-500/10 border border-rose-500/20"
                title="Report Customer Refusal or Delivery Exception"
              >
                <AlertTriangle className="w-4 h-4" />
              </button>
            </>
          )}

          {/* DELIVERED -> Badge */}
          {task.taskStatus === 'DELIVERED' && (
            <span className="flex items-center gap-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" /> Fulfilled
            </span>
          )}

          {/* FAILED -> Badge */}
          {['FAILED', 'RETURNED_TO_BRANCH'].includes(task.taskStatus) && (
            <span className="flex items-center gap-1 text-xs font-bold text-rose-600 dark:text-rose-400">
              <ShieldAlert className="w-4 h-4" /> Returned to Branch
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

