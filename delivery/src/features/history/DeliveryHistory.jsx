import React from 'react';
import { 
  CheckCircle2, 
  Calendar, 
  IndianRupee, 
  Navigation, 
  Clock, 
  TrendingUp, 
  Download,
  Building2,
  User
} from 'lucide-react';

export function DeliveryHistory({ tasks, rider, earnings = null }) {
  const completedTasks = tasks.filter((t) => t.taskStatus === 'DELIVERED');
  const completedPayoutTotal = completedTasks.reduce(
    (sum, t) => sum + (Number(t.payoutAmount ?? t.deliveryFeeCharged ?? 0) || 0),
    0
  );
  const totalCycleEarnings =
    earnings?.monthlyEarnings != null
      ? Number(earnings.monthlyEarnings)
      : completedTasks.length > 0
        ? completedPayoutTotal
        : Number(rider?.todayEarnings || 0);
  const tripsCompleted =
    earnings?.completedDeliveryCount != null
      ? Number(earnings.completedDeliveryCount)
      : completedTasks.length > 0
        ? completedTasks.length
        : Number(rider?.todayTrips || 0);
  const avgPayoutPerTrip = tripsCompleted > 0 ? Math.round(totalCycleEarnings / tripsCompleted) : 0;

  return (
    <div className="space-y-4">
      {/* Earnings Overview Card */}
      <div className="p-4 rounded-3xl bg-gradient-to-br from-[#FF5722] to-[#FF8A65] text-white shadow-lg shadow-[#FF5722]/20">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-white/80">
            Total Cycle Earnings
          </span>
          <span className="text-[11px] font-bold bg-white/20 px-2 py-0.5 rounded-full">
            Bi-Weekly Payout
          </span>
        </div>
        <p className="text-3xl font-black mt-1 tracking-tight">₹{totalCycleEarnings.toFixed(0)}</p>
        <div className="mt-3 pt-3 border-t border-white/20 grid grid-cols-3 gap-2 text-center text-xs">
          <div>
            <p className="text-[10px] text-white/70">Trips Completed</p>
            <p className="font-extrabold text-sm">{tripsCompleted}</p>
          </div>
          <div>
            <p className="text-[10px] text-white/70">Avg Payout/Trip</p>
            <p className="font-extrabold text-sm">₹{avgPayoutPerTrip}</p>
          </div>
          <div>
            <p className="text-[10px] text-white/70">Customer Rating</p>
            <p className="font-extrabold text-sm">★ {rider?.rating ?? '—'}</p>
          </div>
        </div>
      </div>

      {/* Completed Runs List */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h3 className="font-extrabold text-sm text-[var(--text-main)]">Fulfilled Deliveries</h3>
          <span className="text-xs text-[var(--text-muted)] font-medium">
            {completedTasks.length} record{completedTasks.length > 1 ? 's' : ''}
          </span>
        </div>

        {completedTasks.length === 0 ? (
          <div className="p-8 text-center bg-[var(--bg-card)] rounded-2xl border border-[var(--border-line)]">
            <CheckCircle2 className="w-8 h-8 mx-auto text-[var(--text-muted)] opacity-50 mb-2" />
            <p className="text-xs text-[var(--text-muted)]">No completed deliveries yet today.</p>
          </div>
        ) : (
          completedTasks.map((t) => (
            <div
              key={t.id}
              className="p-3.5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-xs text-[var(--text-main)]">
                  {t.taskNumber}
                </span>
                <span className="font-extrabold text-xs text-emerald-600 dark:text-emerald-400">
                  +₹{Number(t.payoutAmount ?? t.deliveryFeeCharged ?? 0).toFixed(0)} Payout
                </span>
              </div>

              <div className="text-xs text-[var(--text-muted)] space-y-1">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <Building2 className="w-3 h-3 text-blue-500" />{' '}
                    {t.vendor?.name || t.pickupAddressSnapshot?.name || t.pickupAddressSnapshot?.branchName || 'Merchant'}
                  </span>
                  <span className="text-[11px] font-semibold text-emerald-600 bg-emerald-500/10 px-2 py-0.2 rounded">
                    Handover Confirmed
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <User className="w-3 h-3 text-[#FF5722]" />{' '}
                    {t.customer?.name || t.dropAddressSnapshot?.recipientName || 'Customer'}
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {t.distanceKm ?? '—'} km • {t.deliveryType || 'STANDARD'}
                  </span>
                </div>
              </div>

              <div className="pt-2 border-t border-[var(--border-line)] flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                <span>Settled to: Verified Partner Payout Ledger</span>
                <span>
                  Ref:{' '}
                  {t.customerOrderNumber ||
                    t.vendorOrderNumber ||
                    t.shipment?.vendorOrder?.vendorOrderNumber ||
                    t.shipment?.vendorOrder?.orderNumber ||
                    t.taskNumber}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

