import React, { useState } from 'react';
import {
  Cpu,
  Shield,
  Headphones,
  FileText,
  Activity,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  TrendingUp,
  Globe,
  Lock,
  Store,
  Check,
  X,
  CreditCard,
  User,
  Clock,
  ArrowUpRight,
  Server,
  Zap,
  Sparkles,
} from 'lucide-react';

const INITIAL_KYC_APPLICATIONS = [
  {
    id: 'kyc-1',
    merchant: 'Gupta Sweets & Namkeen',
    applicant: 'Ramesh Gupta',
    locality: 'Sector 62 Market, Noida',
    fssai: '10020051000123 (Verified)',
    gst: '07ABCPG1234D1Z2',
    status: 'PENDING_REVIEW',
    submittedAt: '15 mins ago',
  },
  {
    id: 'kyc-2',
    merchant: 'Royal Pharmacy & Wellness',
    applicant: 'Dr. Alok Verma',
    locality: 'Sector 63 Commercial Hub',
    fssai: 'Drug License 20B/21B Active',
    gst: '07AAACR5566K1Z9',
    status: 'PENDING_REVIEW',
    submittedAt: '1 hour ago',
  },
];

const INITIAL_DISPUTES = [
  {
    id: 'disp-101',
    orderNumber: 'WYN-84275',
    customer: 'Sneha Rao',
    vendor: 'FixIt Mobile Clinic',
    issue: 'Customer refused doorstep payment: claimed wrong color display panel',
    amount: 4999,
    status: 'IN_ARBITRATION',
  },
  {
    id: 'disp-102',
    orderNumber: 'WYN-79104',
    customer: 'Vikram Malhotra',
    vendor: 'Theobroma Bakery',
    issue: 'Cake icing damaged during 3PL transit; rider logged photo evidence',
    amount: 599,
    status: 'REFUND_RECOMMENDED',
  },
];

const INITIAL_TICKETS = [
  {
    id: 'tkt-401',
    customer: 'Pooja Verma',
    orderNumber: 'WYN-84291',
    priority: 'HIGH',
    issue: 'Rider took wrong turn in Sector 62; ETA increased from 15 min to 28 min',
    time: '2 mins ago',
    status: 'OPEN',
  },
  {
    id: 'tkt-402',
    customer: 'Rahul Khanna',
    orderNumber: 'WYN-84210',
    priority: 'NORMAL',
    issue: 'Wants to add special gate entry code for delivery partner',
    time: '8 mins ago',
    status: 'RESOLVED',
  },
];

export const AdminConsole = ({ currentAdmin }) => {
  const role = currentAdmin.role;

  const [kycList, setKycList] = useState(INITIAL_KYC_APPLICATIONS);
  const [disputes, setDisputes] = useState(INITIAL_DISPUTES);
  const [tickets, setTickets] = useState(INITIAL_TICKETS);
  const [toastMsg, setToastMsg] = useState('');

  const showToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3000);
  };

  const handleApproveKyc = (id) => {
    setKycList((prev) => prev.filter((k) => k.id !== id));
    showToast('Merchant KYC approved & live in district catalog');
  };

  const handleResolveDispute = (id, resolution) => {
    setDisputes((prev) => prev.filter((d) => d.id !== id));
    showToast(`Dispute resolved: ${resolution}`);
  };

  const handleInstantRefund = (ticketId, amount) => {
    setTickets((prev) =>
      prev.map((t) => (t.id === ticketId ? { ...t, status: 'REFUNDED' } : t))
    );
    showToast(`Instant UPI refund of ₹${amount} dispatched via Cashfree`);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Toast Banner */}
      {toastMsg && (
        <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Role Context Header */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-display font-bold text-xl sm:text-2xl text-[var(--text-main)]">
              {role === 'CORE_ADMIN' && 'Core Platform Administration'}
              {role === 'DISTRICT_ADMIN' && 'District Admin Governance Console'}
              {role === 'CUSTOMER_CARE' && 'Customer Care & Doorstep Resolution Desk'}
            </h1>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-500/10 text-purple-600 border border-purple-500/20">
              {currentAdmin.clearance}
            </span>
          </div>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Acting Officer: <strong className="text-[var(--text-main)]">{currentAdmin.name}</strong> • Jurisdiction: {currentAdmin.jurisdiction}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold px-3 py-1.5 rounded-2xl bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5" />
            <span>Audited & Encrypted</span>
          </span>
        </div>
      </div>

      {/* VIEW 1: CORE PLATFORM ADMIN */}
      {role === 'CORE_ADMIN' && (
        <div className="space-y-6">
          {/* Telemetry Metric Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>PostgreSQL Cluster</span>
                <Server className="w-4 h-4 text-purple-600" />
              </div>
              <div className="font-display font-bold text-2xl text-emerald-500">15 / 15 Active</div>
              <div className="text-[11px] font-semibold text-emerald-600">TLS Pool Hardened</div>
            </div>

            <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Redis L2 Cache</span>
                <Zap className="w-4 h-4 text-blue-600" />
              </div>
              <div className="font-display font-bold text-2xl text-[var(--text-main)]">94.2% Hit</div>
              <div className="text-[11px] font-semibold text-blue-600">Sub-millisecond latency</div>
            </div>

            <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Cashfree Gateway</span>
                <CreditCard className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="font-display font-bold text-2xl text-[var(--text-main)]">Dynamic POD</div>
              <div className="text-[11px] font-semibold text-emerald-600">AES-256 Webhook Active</div>
            </div>

            <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Active Merchant Hubs</span>
                <Store className="w-4 h-4 text-amber-600" />
              </div>
              <div className="font-display font-bold text-2xl text-[var(--text-main)]">1,248 Hubs</div>
              <div className="text-[11px] font-semibold text-amber-600">NCR Expansion Live</div>
            </div>
          </div>

          {/* Double-Entry Ledger Verification Panel */}
          <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[var(--border-line)] pb-3">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-purple-600" />
                <h3 className="font-bold text-sm text-[var(--text-main)]">
                  Platform Double-Entry Ledger Audit
                </h3>
              </div>
              <span className="text-xs font-semibold px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-600">
                Balanced (Zero Discrepancy)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] space-y-1">
                <span className="text-[var(--text-muted)]">Escrow Holds (Prepaid + Committed)</span>
                <div className="font-bold text-lg text-[var(--text-main)]">₹14,82,400.00</div>
                <span className="text-[10px] text-purple-600 font-medium">Locked 5-min checkout reservations</span>
              </div>

              <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] space-y-1">
                <span className="text-[var(--text-muted)]">Pending Merchant Settlements</span>
                <div className="font-bold text-lg text-[var(--text-main)]">₹12,41,850.00</div>
                <span className="text-[10px] text-emerald-600 font-medium">Batch release at 6:00 AM</span>
              </div>

              <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] space-y-1">
                <span className="text-[var(--text-muted)]">Platform Commission & Statutory GST</span>
                <div className="font-bold text-lg text-emerald-600">₹2,40,550.00</div>
                <span className="text-[10px] text-emerald-600 font-medium">GSTR-1 ledger compliant</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: DISTRICT ADMIN */}
      {role === 'DISTRICT_ADMIN' && (
        <div className="space-y-6">
          {/* District Metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>KYC In Queue</span>
                <Clock className="w-4 h-4 text-blue-600" />
              </div>
              <div className="font-display font-bold text-2xl text-[var(--text-main)]">{kycList.length} Stores</div>
              <div className="text-[11px] font-semibold text-blue-600">Pending FSSAI checks</div>
            </div>

            <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Active Disputes</span>
                <AlertTriangle className="w-4 h-4 text-amber-600" />
              </div>
              <div className="font-display font-bold text-2xl text-[var(--text-main)]">{disputes.length} Cases</div>
              <div className="text-[11px] font-semibold text-amber-600">Doorstep POD refusals</div>
            </div>

            <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Geo-Fence Radius</span>
                <Globe className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="font-display font-bold text-2xl text-[var(--text-main)]">4.5 km</div>
              <div className="text-[11px] font-semibold text-emerald-600">8 Hyperlocal Hubs</div>
            </div>

            <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>District Daily GMV</span>
                <TrendingUp className="w-4 h-4 text-purple-600" />
              </div>
              <div className="font-display font-bold text-2xl text-[var(--text-main)]">₹3,41,200</div>
              <div className="text-[11px] font-semibold text-purple-600">+14.2% DoD growth</div>
            </div>
          </div>

          {/* KYC Applications Queue */}
          <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-sm space-y-4">
            <h3 className="font-bold text-sm text-[var(--text-main)]">
              Merchant KYC & Compliance Approvals
            </h3>

            <div className="space-y-3">
              {kycList.map((kyc) => (
                <div
                  key={kyc.id}
                  className="p-4 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[var(--text-main)]">{kyc.merchant}</span>
                      <span className="text-[10px] text-[var(--text-muted)]">{kyc.submittedAt}</span>
                    </div>
                    <p className="text-[var(--text-muted)]">
                      Applicant: {kyc.applicant} • {kyc.locality}
                    </p>
                    <div className="flex items-center gap-3 text-[11px] text-[var(--brand-primary)]">
                      <span>FSSAI: {kyc.fssai}</span>
                      <span>GST: {kyc.gst}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleApproveKyc(kyc.id)}
                      className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold hover:opacity-90 shadow-sm"
                    >
                      Approve Merchant
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Dispute Arbitration Table */}
          <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-sm space-y-4">
            <h3 className="font-bold text-sm text-[var(--text-main)]">
              Doorstep POD Dispute Arbitration
            </h3>

            <div className="space-y-3">
              {disputes.map((d) => (
                <div
                  key={d.id}
                  className="p-4 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[var(--text-main)]">{d.orderNumber}</span>
                      <span className="font-bold text-amber-600">₹{d.amount}</span>
                    </div>
                    <p className="text-[var(--text-muted)]">{d.issue}</p>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Customer: {d.customer} • Vendor: {d.vendor}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleResolveDispute(d.id, 'Customer Refund Approved')}
                      className="px-3.5 py-2 rounded-xl bg-[var(--brand-primary)] text-white font-bold hover:opacity-90"
                    >
                      Authorize Refund
                    </button>
                    <button
                      onClick={() => handleResolveDispute(d.id, 'Returned to Merchant Restock')}
                      className="px-3.5 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] font-bold text-[var(--text-main)] hover:bg-[var(--bg-secondary)]"
                    >
                      Restock Return
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* VIEW 3: CUSTOMER CARE */}
      {role === 'CUSTOMER_CARE' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Active Tickets</span>
                <Headphones className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="font-display font-bold text-2xl text-[var(--text-main)]">{tickets.length} Cases</div>
              <div className="text-[11px] font-semibold text-emerald-600">Avg response 2.4 min</div>
            </div>

            <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Instant Refunds</span>
                <RefreshCw className="w-4 h-4 text-blue-600" />
              </div>
              <div className="font-display font-bold text-2xl text-[var(--text-main)]">Instant UPI</div>
              <div className="text-[11px] font-semibold text-blue-600">Zero-fee ledger reverser</div>
            </div>

            <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Rider Intercept</span>
                <Zap className="w-4 h-4 text-amber-600" />
              </div>
              <div className="font-display font-bold text-2xl text-[var(--text-main)]">3 Dispatched</div>
              <div className="text-[11px] font-semibold text-amber-600">Doorstep assistance active</div>
            </div>

            <div className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Customer CSAT</span>
                <Sparkles className="w-4 h-4 text-purple-600" />
              </div>
              <div className="font-display font-bold text-2xl text-emerald-600">4.92 / 5.0</div>
              <div className="text-[11px] font-semibold text-emerald-600">Top-tier satisfaction</div>
            </div>
          </div>

          {/* Ticket Queue */}
          <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 shadow-sm space-y-4">
            <h3 className="font-bold text-sm text-[var(--text-main)]">
              Live Escalation Inquiries & Doorstep Resolution
            </h3>

            <div className="space-y-3">
              {tickets.map((t) => (
                <div
                  key={t.id}
                  className="p-4 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[var(--text-main)]">{t.orderNumber}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          t.priority === 'HIGH' ? 'bg-red-500/10 text-red-600' : 'bg-blue-500/10 text-blue-600'
                        }`}
                      >
                        {t.priority} PRIORITY
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)]">{t.time}</span>
                    </div>
                    <p className="text-[var(--text-main)] font-medium">{t.issue}</p>
                    <span className="text-[11px] text-[var(--text-muted)]">Customer: {t.customer}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    {t.status !== 'REFUNDED' && (
                      <button
                        onClick={() => handleInstantRefund(t.id, 341)}
                        className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold hover:opacity-90 shadow-sm"
                      >
                        Dispatch Instant Refund (₹341)
                      </button>
                    )}
                    {t.status === 'REFUNDED' && (
                      <span className="text-xs font-bold text-emerald-600 px-3 py-1.5 rounded-xl bg-emerald-500/10">
                        Refund Settled via UPI
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminConsole;
