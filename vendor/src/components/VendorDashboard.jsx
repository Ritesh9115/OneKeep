import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Package,
  TrendingUp,
  QrCode,
  Sparkles,
  Clock,
  CheckCircle2,
  AlertCircle,
  ChevronRight,
  Filter,
  Plus,
  RefreshCw,
  Search,
  Eye,
  Check,
  X,
  CreditCard,
  Building2,
  FileText,
  DollarSign,
  ArrowUpRight,
  ShieldCheck,
  Send,
} from 'lucide-react';

const INITIAL_ORDERS = [
  {
    id: 'ord-84291',
    orderNumber: 'WYN-84291',
    customer: 'Pooja Verma',
    phone: '+91 98765 43210',
    address: 'Flat 402, Stellar Park, Sector 62',
    placedAt: '4 mins ago',
    status: 'INCOMING', // INCOMING, PREPARING, READY, DISPATCHED, DELIVERED
    paymentMethod: 'DIGITAL_POD',
    paymentStatus: 'DOORSTEP_PENDING',
    total: 341,
    items: [
      { name: 'Amul Taaza Homogenised Toned Milk 1L', qty: 2, price: 54 },
      { name: 'Fresh Farm Brown Eggs 6-Pack', qty: 1, price: 65 },
      { name: 'Organic Sourdough Bread Loaf 400g', qty: 1, price: 95 },
    ],
  },
  {
    id: 'ord-84288',
    orderNumber: 'WYN-84288',
    customer: 'Amit Sengupta',
    phone: '+91 98765 11223',
    address: 'Tower C-302, ATS Village, Sector 62',
    placedAt: '12 mins ago',
    status: 'PREPARING',
    paymentMethod: 'PREPAID',
    paymentStatus: 'PAID',
    total: 1299,
    items: [
      { name: 'OnePlus SuperVOOC 80W Fast Charger', qty: 1, price: 1299 },
    ],
  },
  {
    id: 'ord-84275',
    orderNumber: 'WYN-84275',
    customer: 'Sneha Rao',
    phone: '+91 98765 33445',
    address: 'Booth 12, Sector 63 High Street',
    placedAt: '24 mins ago',
    status: 'READY',
    paymentMethod: 'DIGITAL_POD',
    paymentStatus: 'DOORSTEP_PENDING',
    total: 4999,
    items: [
      { name: 'OEM OLED Screen Assembly for iPhone 15', qty: 1, price: 4999 },
    ],
  },
  {
    id: 'ord-84250',
    orderNumber: 'WYN-84250',
    customer: 'Vikram Malhotra',
    phone: '+91 98765 55667',
    address: 'Sector 62 B-Block',
    placedAt: '1 hour ago',
    status: 'DISPATCHED',
    paymentMethod: 'PREPAID',
    paymentStatus: 'PAID',
    total: 540,
    items: [
      { name: 'Belgian Chocolate Truffle Pastry Box', qty: 2, price: 270 },
    ],
  },
];

const INITIAL_SKUS = [
  { id: 'sku-1', name: 'Amul Taaza Homogenised Toned Milk 1L', category: 'Dairy', price: 54, stock: 48, inStock: true },
  { id: 'sku-2', name: 'Fresh Farm Brown Eggs 6-Pack', category: 'Essentials', price: 65, stock: 24, inStock: true },
  { id: 'sku-3', name: 'Organic Sourdough Bread Loaf 400g', category: 'Bakery', price: 95, stock: 12, inStock: true },
  { id: 'sku-4', name: 'OnePlus SuperVOOC 80W Fast Charger', category: 'Electronics', price: 1299, stock: 6, inStock: true },
  { id: 'sku-5', name: 'OEM OLED Screen Assembly for iPhone 15', category: 'Tech Repairs', price: 4999, stock: 3, inStock: true },
  { id: 'sku-6', name: 'Aashirvaad Select Sharbati Atta 5kg', category: 'Groceries', price: 340, stock: 0, inStock: false },
];

export const VendorDashboard = ({ vendor, activeBranch }) => {
  const [activeTab, setActiveTab] = useState('ORDERS'); // ORDERS, INVENTORY, DIGITAL_POD, SETTLEMENTS
  const [orders, setOrders] = useState(INITIAL_ORDERS);
  const [skus, setSkus] = useState(INITIAL_SKUS);
  const [orderFilter, setOrderFilter] = useState('ALL');
  const [selectedOrderForPod, setSelectedOrderForPod] = useState(null);
  const [isPodModalOpen, setIsPodModalOpen] = useState(false);
  const [podQrDataUrl, setPodQrDataUrl] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState('');

  useEffect(() => {
    let active = true;
    if (!isPodModalOpen || !selectedOrderForPod) {
      setPodQrDataUrl('');
      return () => {
        active = false;
      };
    }
    const payload =
      selectedOrderForPod.qrPayload ||
      `upi://pay?pa=wynkie@icici&pn=WYNKIE&am=${encodeURIComponent(String(selectedOrderForPod.total || 0))}&cu=INR&tn=${encodeURIComponent(`Order ${selectedOrderForPod.orderNumber || selectedOrderForPod.id}`)}`;
    QRCode.toDataURL(payload, { width: 220, margin: 1 })
      .then((url) => {
        if (active) setPodQrDataUrl(url);
      })
      .catch(() => {
        if (active) setPodQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [isPodModalOpen, selectedOrderForPod]);

  const showToast = (msg) => {
    setFeedbackMsg(msg);
    setTimeout(() => setFeedbackMsg(''), 3000);
  };

  const handleUpdateOrderStatus = (orderId, newStatus) => {
    setOrders((prev) =>
      prev.map((ord) => (ord.id === orderId ? { ...ord, status: newStatus } : ord))
    );
    showToast(`Order status updated to ${newStatus}`);
  };

  const handleToggleSkuStock = (skuId) => {
    setSkus((prev) =>
      prev.map((item) =>
        item.id === skuId ? { ...item, inStock: !item.inStock, stock: !item.inStock ? 10 : 0 } : item
      )
    );
    showToast('Inventory balance updated in live catalog');
  };

  const handleUpdateSkuQty = (skuId, delta) => {
    setSkus((prev) =>
      prev.map((item) => {
        if (item.id === skuId) {
          const nextStock = Math.max(0, item.stock + delta);
          return { ...item, stock: nextStock, inStock: nextStock > 0 };
        }
        return item;
      })
    );
  };

  const filteredOrders =
    orderFilter === 'ALL' ? orders : orders.filter((o) => o.status === orderFilter);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Toast Banner */}
      {feedbackMsg && (
        <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Top Welcome & Operational Status */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display font-bold text-xl sm:text-2xl text-[var(--text-main)]">
              {vendor.name}
            </h1>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
              VERIFIED MERCHANT
            </span>
          </div>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Active Scope: <strong className="text-[var(--text-main)]">{activeBranch}</strong> • GSTIN: 07AAAAA0000A1Z5
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              setSelectedOrderForPod(orders[0]);
              setIsPodModalOpen(true);
            }}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-[var(--brand-primary)] text-white text-xs font-bold shadow-sm hover:opacity-90 transition-all"
          >
            <QrCode className="w-4 h-4" />
            <span>Generate POD QR</span>
          </button>
        </div>
      </div>

      {/* 4 Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Today's Net Sales</span>
            <DollarSign className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="font-display font-bold text-2xl text-[var(--text-main)]">₹42,850</div>
          <div className="text-[11px] font-semibold text-emerald-600 flex items-center gap-1">
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>+18.4% vs yesterday</span>
          </div>
        </div>

        <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Pending Orders</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="font-display font-bold text-2xl text-[var(--text-main)]">
            {orders.filter((o) => o.status === 'INCOMING' || o.status === 'PREPARING').length} Orders
          </div>
          <div className="text-[11px] font-semibold text-amber-600">
            {orders.filter((o) => o.status === 'INCOMING').length} require confirmation
          </div>
        </div>

        <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Catalog Health</span>
            <Package className="w-4 h-4 text-blue-600" />
          </div>
          <div className="font-display font-bold text-2xl text-[var(--text-main)]">182 SKUs</div>
          <div className="text-[11px] font-semibold text-blue-600">
            98.2% in-stock availability
          </div>
        </div>

        <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>Doorstep Digital POD</span>
            <QrCode className="w-4 h-4 text-purple-600" />
          </div>
          <div className="font-display font-bold text-2xl text-[var(--text-main)]">100% Cashless</div>
          <div className="text-[11px] font-semibold text-purple-600">
            Cashfree UPI QR active
          </div>
        </div>
      </div>

      {/* Main Tab Controls */}
      <div className="flex items-center gap-2 border-b border-[var(--border-line)] pb-2 overflow-x-auto text-xs font-semibold">
        <button
          onClick={() => setActiveTab('ORDERS')}
          className={`flex items-center gap-1.5 pb-2 -mb-2.5 border-b-2 transition-colors whitespace-nowrap px-3 ${
            activeTab === 'ORDERS'
              ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
              : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
          }`}
        >
          <Clock className="w-4 h-4" />
          <span>Live Orders Queue ({orders.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('INVENTORY')}
          className={`flex items-center gap-1.5 pb-2 -mb-2.5 border-b-2 transition-colors whitespace-nowrap px-3 ${
            activeTab === 'INVENTORY'
              ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
              : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
          }`}
        >
          <Package className="w-4 h-4" />
          <span>Branch Inventory ({skus.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('DIGITAL_POD')}
          className={`flex items-center gap-1.5 pb-2 -mb-2.5 border-b-2 transition-colors whitespace-nowrap px-3 ${
            activeTab === 'DIGITAL_POD'
              ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
              : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
          }`}
        >
          <QrCode className="w-4 h-4" />
          <span>Doorstep Digital POD</span>
        </button>

        <button
          onClick={() => setActiveTab('SETTLEMENTS')}
          className={`flex items-center gap-1.5 pb-2 -mb-2.5 border-b-2 transition-colors whitespace-nowrap px-3 ${
            activeTab === 'SETTLEMENTS'
              ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
              : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Settlements & Payouts</span>
        </button>
      </div>

      {/* TAB 1: LIVE ORDERS QUEUE */}
      {activeTab === 'ORDERS' && (
        <div className="space-y-4">
          {/* Order Filter Pills */}
          <div className="flex items-center gap-2 overflow-x-auto text-xs font-semibold">
            {['ALL', 'INCOMING', 'PREPARING', 'READY', 'DISPATCHED'].map((filter) => (
              <button
                key={filter}
                onClick={() => setOrderFilter(filter)}
                className={`px-3 py-1.5 rounded-full border transition-all ${
                  orderFilter === filter
                    ? 'bg-[var(--brand-primary)] text-white border-transparent'
                    : 'bg-[var(--bg-secondary)] border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                {filter === 'ALL' ? 'All Orders' : filter}
              </button>
            ))}
          </div>

          {/* Orders Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredOrders.map((ord) => (
              <div
                key={ord.id}
                className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4"
              >
                <div className="flex items-center justify-between pb-3 border-b border-[var(--border-line)] text-xs">
                  <div>
                    <span className="font-bold text-[var(--text-main)] block">{ord.orderNumber}</span>
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {ord.placedAt} • {ord.customer}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                        ord.paymentMethod === 'DIGITAL_POD'
                          ? 'bg-purple-500/10 text-purple-600 border border-purple-500/20'
                          : 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20'
                      }`}
                    >
                      {ord.paymentMethod === 'DIGITAL_POD' ? 'DIGITAL POD' : 'PREPAID'}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        ord.status === 'INCOMING'
                          ? 'bg-amber-500/10 text-amber-600 border border-amber-500/20'
                          : ord.status === 'PREPARING'
                          ? 'bg-blue-500/10 text-blue-600 border border-blue-500/20'
                          : 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20'
                      }`}
                    >
                      {ord.status}
                    </span>
                  </div>
                </div>

                {/* Items List */}
                <div className="space-y-2 text-xs">
                  {ord.items.map((item, idx) => (
                    <div key={idx} className="flex justify-between items-center text-[var(--text-muted)]">
                      <span>
                        <strong className="text-[var(--text-main)]">{item.qty}x</strong> {item.name}
                      </span>
                      <span className="font-semibold text-[var(--text-main)]">₹{item.price * item.qty}</span>
                    </div>
                  ))}
                  <div className="flex justify-between items-center pt-2 border-t border-[var(--border-line)] font-bold text-[var(--text-main)]">
                    <span>Order Total</span>
                    <span>₹{ord.total}</span>
                  </div>
                </div>

                {/* State Transition Actions */}
                <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-line)]">
                  {ord.status === 'INCOMING' && (
                    <button
                      onClick={() => handleUpdateOrderStatus(ord.id, 'PREPARING')}
                      className="flex-1 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 shadow-sm"
                    >
                      Accept & Start Packing
                    </button>
                  )}
                  {ord.status === 'PREPARING' && (
                    <button
                      onClick={() => handleUpdateOrderStatus(ord.id, 'READY')}
                      className="flex-1 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:opacity-90 shadow-sm"
                    >
                      Mark Ready for 3PL Rider
                    </button>
                  )}
                  {ord.status === 'READY' && (
                    <button
                      onClick={() => handleUpdateOrderStatus(ord.id, 'DISPATCHED')}
                      className="flex-1 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:opacity-90 shadow-sm"
                    >
                      Handover to Rider (Dispatched)
                    </button>
                  )}
                  {ord.status === 'DISPATCHED' && (
                    <button
                      onClick={() => handleUpdateOrderStatus(ord.id, 'DELIVERED')}
                      className="flex-1 py-2 rounded-xl bg-gray-600 text-white text-xs font-bold hover:opacity-90 shadow-sm"
                    >
                      Confirm Doorstep Delivery
                    </button>
                  )}

                  {ord.paymentMethod === 'DIGITAL_POD' && (
                    <button
                      onClick={() => {
                        setSelectedOrderForPod(ord);
                        setIsPodModalOpen(true);
                      }}
                      className="p-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--brand-primary)] hover:bg-[var(--brand-glow)]"
                      title="Show Digital POD QR"
                    >
                      <QrCode className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: BRANCH INVENTORY */}
      {activeTab === 'INVENTORY' && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--border-line)]">
            <div>
              <h3 className="font-bold text-sm text-[var(--text-main)]">Branch Stock & Availability</h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Live catalog balance for {activeBranch}. Synced instantly with customer app.
              </p>
            </div>
            <span className="text-xs font-semibold px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-600 w-fit">
              182 Active SKUs
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-line)] text-[var(--text-muted)]">
                  <th className="pb-3 font-semibold">Product Name</th>
                  <th className="pb-3 font-semibold">Category</th>
                  <th className="pb-3 font-semibold">Unit Price</th>
                  <th className="pb-3 font-semibold">On-Hand Stock</th>
                  <th className="pb-3 font-semibold">Status</th>
                  <th className="pb-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-line)]">
                {skus.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--bg-secondary)]/50 transition-colors">
                    <td className="py-3 font-medium text-[var(--text-main)]">{item.name}</td>
                    <td className="py-3 text-[var(--text-muted)]">{item.category}</td>
                    <td className="py-3 font-bold text-[var(--text-main)]">₹{item.price}</td>
                    <td className="py-3">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleUpdateSkuQty(item.id, -1)}
                          className="w-6 h-6 rounded-lg bg-[var(--bg-secondary)] flex items-center justify-center font-bold text-sm"
                        >
                          -
                        </button>
                        <span className="font-bold w-6 text-center">{item.stock}</span>
                        <button
                          onClick={() => handleUpdateSkuQty(item.id, 1)}
                          className="w-6 h-6 rounded-lg bg-[var(--bg-secondary)] flex items-center justify-center font-bold text-sm"
                        >
                          +
                        </button>
                      </div>
                    </td>
                    <td className="py-3">
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          item.inStock
                            ? 'bg-emerald-500/10 text-emerald-600'
                            : 'bg-rose-500/10 text-rose-600'
                        }`}
                      >
                        {item.inStock ? 'In Stock' : 'Out of Stock'}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <button
                        onClick={() => handleToggleSkuStock(item.id)}
                        className={`px-3 py-1 rounded-xl text-xs font-semibold border transition-all ${
                          item.inStock
                            ? 'border-rose-500/30 text-rose-500 hover:bg-rose-500/10'
                            : 'border-emerald-500/30 text-emerald-600 hover:bg-emerald-500/10'
                        }`}
                      >
                        {item.inStock ? 'Mark Out of Stock' : 'Enable'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: DIGITAL POD */}
      {activeTab === 'DIGITAL_POD' && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-sm space-y-6">
          <div className="max-w-xl mx-auto text-center space-y-2">
            <div className="inline-flex p-3 rounded-3xl bg-[var(--brand-glow)] text-[var(--brand-primary)]">
              <QrCode className="w-8 h-8" />
            </div>
            <h3 className="font-display font-bold text-lg text-[var(--text-main)]">
              Cashfree Doorstep Digital POD
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Generate dynamic UPI QR codes for delivery riders and doorstep payments. Zero physical cash handling, instant ledger reconciliation.
            </p>
          </div>

          <div className="max-w-md mx-auto p-6 rounded-3xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-center space-y-4">
            <div className="p-4 bg-white rounded-2xl w-48 h-48 mx-auto flex items-center justify-center border shadow-sm">
              <QrCode className="w-36 h-36 text-gray-800" />
            </div>

            <div className="space-y-1">
              <span className="text-xs font-bold text-[var(--text-main)] block">
                Store Terminal Dynamic UPI QR
              </span>
              <p className="text-[11px] text-[var(--text-muted)]">
                VPA: wynkie.sharmaelectronics@icici • Cashfree Gateway AES-256
              </p>
            </div>

            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 text-xs font-semibold flex items-center justify-center gap-2">
              <ShieldCheck className="w-4 h-4" />
              <span>Doorstep Webhook Listener Active</span>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: SETTLEMENTS */}
      {activeTab === 'SETTLEMENTS' && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--border-line)]">
            <div>
              <h3 className="font-bold text-sm text-[var(--text-main)]">Merchant Payouts & Settlement</h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Daily T+1 automatic payout to your verified business bank account.
              </p>
            </div>
            <div className="text-right">
              <span className="text-xs text-[var(--text-muted)] block">Next Payout Batch</span>
              <span className="font-bold text-sm text-emerald-600">Tomorrow, 6:00 AM (₹42,850)</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] space-y-1">
              <span className="text-[var(--text-muted)]">Gross GMV (This Week)</span>
              <div className="font-bold text-lg text-[var(--text-main)]">₹2,84,500</div>
              <span className="text-[10px] text-emerald-600 font-medium">94 orders fulfilled</span>
            </div>
            <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] space-y-1">
              <span className="text-[var(--text-muted)]">Platform Commission & GST</span>
              <div className="font-bold text-lg text-[var(--text-main)]">₹17,070</div>
              <span className="text-[10px] text-[var(--text-muted)] font-medium">6% standard take-rate</span>
            </div>
            <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] space-y-1">
              <span className="text-[var(--text-muted)]">Total Disbursed (MTD)</span>
              <div className="font-bold text-lg text-emerald-600">₹8,42,100</div>
              <span className="text-[10px] text-emerald-600 font-medium">Verified ICICI Bank ••••8421</span>
            </div>
          </div>
        </div>
      )}

      {/* POD MODAL */}
      {isPodModalOpen && selectedOrderForPod && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in"
          onClick={() => setIsPodModalOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-2xl space-y-4 animate-in zoom-in-95 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-line)]">
              <span className="font-bold text-xs text-[var(--text-main)]">
                Doorstep Dynamic POD QR
              </span>
              <button
                onClick={() => setIsPodModalOpen(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-main)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-white rounded-2xl w-44 h-44 mx-auto flex items-center justify-center border shadow-sm">
              {podQrDataUrl ? (
                <img
                  src={podQrDataUrl}
                  alt={`UPI QR for Order ${selectedOrderForPod.orderNumber}`}
                  className="w-40 h-40 object-contain"
                />
              ) : (
                <QrCode className="w-36 h-36 text-gray-900 animate-pulse" />
              )}
            </div>

            <div className="space-y-1">
              <div className="font-display font-bold text-xl text-[var(--text-main)]">
                ₹{selectedOrderForPod.total}
              </div>
              <p className="text-xs font-semibold text-[var(--text-main)]">
                Order {selectedOrderForPod.orderNumber}
              </p>
              <span className="text-[11px] text-[var(--text-muted)] block">
                Customer: {selectedOrderForPod.customer}
              </span>
            </div>

            <button
              onClick={() => {
                handleUpdateOrderStatus(selectedOrderForPod.id, 'READY');
                setIsPodModalOpen(false);
              }}
              className="w-full py-2.5 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-90 shadow-sm"
            >
              Done / Handover to Rider
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default VendorDashboard;

