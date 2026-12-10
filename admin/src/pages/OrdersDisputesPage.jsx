import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ShoppingBag, Scale, Search } from 'lucide-react';
import { adminOperationsService } from '../services/api/adminOperationsService';

export function OrdersDisputesPage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState('ORDERS');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [selectedDisputeId, setSelectedDisputeId] = useState(null);
  const [resolution, setResolution] = useState('');
  const [newDisputeSummary, setNewDisputeSummary] = useState('');

  const ordersQuery = useQuery({
    queryKey: ['admin-ops-orders', search, status],
    queryFn: ({ signal }) => adminOperationsService.listOrders({ search, status, limit: 25 }, { signal }),
    enabled: tab === 'ORDERS',
  });

  const orderDetailQuery = useQuery({
    queryKey: ['admin-ops-order-detail', selectedOrderId],
    queryFn: ({ signal }) => adminOperationsService.getOrderDetail(selectedOrderId, { signal }),
    enabled: Boolean(tab === 'ORDERS' && selectedOrderId),
  });

  const disputesQuery = useQuery({
    queryKey: ['admin-ops-disputes', status],
    queryFn: ({ signal }) => adminOperationsService.listDisputes({ status, limit: 25 }, { signal }),
    enabled: tab === 'DISPUTES',
  });

  const orders = ordersQuery.data?.orders || [];
  const disputes = disputesQuery.data?.disputes || [];
  const orderDetail = orderDetailQuery.data;

  const handleOpenDisputeFromOrder = async () => {
    if (!orderDetail || !newDisputeSummary.trim()) return;
    await adminOperationsService.createDispute({
      customerOrderId: orderDetail.id,
      customerUserId: orderDetail.customerId,
      vendorId: orderDetail.vendorOrders?.[0]?.vendorId || null,
      category: 'ORDER_ISSUE',
      priority: 'HIGH',
      summary: newDisputeSummary,
    });
    setNewDisputeSummary('');
    setTab('DISPUTES');
    await queryClient.invalidateQueries({ queryKey: ['admin-ops-disputes'] });
    await queryClient.invalidateQueries({ queryKey: ['admin-ops-badges'] });
  };

  const handleResolveDispute = async (disputeId, nextStatus) => {
    await adminOperationsService.updateDispute(disputeId, {
      status: nextStatus,
      resolution: resolution || `Updated to ${nextStatus}`,
    });
    setResolution('');
    await queryClient.invalidateQueries({ queryKey: ['admin-ops-disputes'] });
    await queryClient.invalidateQueries({ queryKey: ['admin-ops-badges'] });
  };

  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#FF5722]/15 text-[#FF5722] flex items-center justify-center">
            {tab === 'ORDERS' ? <ShoppingBag className="w-5 h-5" /> : <Scale className="w-5 h-5" />}
          </div>
          <div>
            <h1 className="font-display font-bold text-xl">Orders & Disputes</h1>
            <p className="text-xs text-[var(--text-muted)]">Geographically scoped order telemetry, splits, and dispute arbitration.</p>
          </div>
        </div>

        <div className="flex gap-2 text-xs">
          <button
            type="button"
            onClick={() => setTab('ORDERS')}
            className={`px-4 py-2 rounded-xl font-bold ${tab === 'ORDERS' ? 'bg-[#FF5722] text-white' : 'bg-[var(--bg-secondary)]'}`}
          >
            Orders
          </button>
          <button
            type="button"
            onClick={() => setTab('DISPUTES')}
            className={`px-4 py-2 rounded-xl font-bold ${tab === 'DISPUTES' ? 'bg-[#FF5722] text-white' : 'bg-[var(--bg-secondary)]'}`}
          >
            Disputes
          </button>
        </div>
      </div>

      {tab === 'ORDERS' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-6 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-4">
            <div className="flex gap-2 text-xs">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Order number..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                />
              </div>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] font-semibold"
              >
                <option value="">All Statuses</option>
                <option value="CREATED">CREATED</option>
                <option value="CONFIRMED">CONFIRMED</option>
                <option value="DELIVERED">DELIVERED</option>
                <option value="CANCELLED">CANCELLED</option>
              </select>
            </div>
            <div className="space-y-2">
              {orders.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setSelectedOrderId(o.id)}
                  className={`w-full text-left p-3.5 rounded-2xl border text-xs ${
                    selectedOrderId === o.id ? 'border-[#FF5722] bg-[#FF5722]/10' : 'border-[var(--border-line)] bg-[var(--bg-secondary)]/40'
                  }`}
                >
                  <div className="flex justify-between font-bold">
                    <span>{o.orderNumber}</span>
                    <span>{o.status}</span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    {o.customer?.displayName || 'Customer'} • Total: ₹{o.grandTotal}
                  </p>
                </button>
              ))}
            </div>
          </section>

          <section className="lg:col-span-6 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-4 text-xs">
            {!selectedOrderId ? (
              <p className="text-[var(--text-muted)] text-center py-16">Select an order to view items, splits, and dispute options.</p>
            ) : orderDetailQuery.isLoading ? (
              <p className="text-[var(--text-muted)] text-center py-16 animate-pulse">Loading order details...</p>
            ) : orderDetailQuery.isError ? (
              <p className="text-rose-600 text-center py-16 font-semibold">{orderDetailQuery.error?.message || 'Unable to load order detail.'}</p>
            ) : orderDetail ? (
              <>
                <h2 className="font-display font-bold text-lg">{orderDetail.orderNumber}</h2>
                <p className="text-[var(--text-muted)]">Status: {orderDetail.status} • Grand Total: ₹{orderDetail.grandTotal}</p>
                <div className="space-y-2 pt-2 border-t border-[var(--border-line)]">
                  <input
                    type="text"
                    value={newDisputeSummary}
                    onChange={(e) => setNewDisputeSummary(e.target.value)}
                    placeholder="Raise dispute summary..."
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]"
                  />
                  <button
                    type="button"
                    onClick={handleOpenDisputeFromOrder}
                    className="px-4 py-2 rounded-xl bg-[#FF5722] text-white font-bold"
                  >
                    Open Dispute Case
                  </button>
                </div>
              </>
            ) : null}
          </section>
        </div>
      ) : (
        <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 space-y-3 text-xs">
          {disputes.length === 0 ? (
            <p className="text-center text-[var(--text-muted)] py-8">No disputes found.</p>
          ) : (
            disputes.map((d) => (
              <div key={d.id} className="p-4 rounded-2xl bg-[var(--bg-secondary)]/40 border border-[var(--border-line)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-sm">{d.disputeNumber} — {d.category} ({d.status})</p>
                  <p className="text-[var(--text-muted)]">{d.summary}</p>
                </div>
                {d.status !== 'RESOLVED' && d.status !== 'CLOSED' && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={selectedDisputeId === d.id ? resolution : ''}
                      onChange={(e) => {
                        setSelectedDisputeId(d.id);
                        setResolution(e.target.value);
                      }}
                      placeholder="Resolution notes..."
                      className="px-2.5 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)]"
                    />
                    <button
                      type="button"
                      onClick={() => handleResolveDispute(d.id, 'RESOLVED')}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold"
                    >
                      Resolve
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
