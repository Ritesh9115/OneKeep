import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Globe2, TrendingUp, AlertCircle, MapPin } from 'lucide-react';
import { adminIntelligenceService } from '../services/api/adminIntelligenceService';
import { useAdminAuth } from '../context/AdminAuthContext';

const DATE_PRESETS = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: 'this_month', label: 'This month' },
  { key: 'prev_month', label: 'Previous month' },
];

export function AnalyticsIntelligencePage() {
  const { activeRole } = useAdminAuth();
  const [preset, setPreset] = useState('30d');
  const [selectedRegionId, setSelectedRegionId] = useState('');
  const [selectedDistrictId, setSelectedDistrictId] = useState('');

  const isSupportOnly = ['CUSTOMER_CARE_SUPERVISOR', 'CUSTOMER_CARE_AGENT'].includes(activeRole);

  const overviewQuery = useQuery({
    queryKey: ['admin-analytics-overview', preset, selectedRegionId, selectedDistrictId],
    queryFn: ({ signal }) =>
      adminIntelligenceService.getAnalyticsOverview(
        { preset, regionId: selectedRegionId || undefined, districtId: selectedDistrictId || undefined },
        { signal }
      ),
  });

  const geoQuery = useQuery({
    queryKey: ['admin-analytics-geo', preset, selectedRegionId],
    enabled: !isSupportOnly,
    queryFn: ({ signal }) =>
      adminIntelligenceService.getGeographicAnalytics({ preset, regionId: selectedRegionId || undefined }, { signal }),
  });

  const kpis = overviewQuery.data?.kpis || {};
  const fin = overviewQuery.data?.financialBreakdown || null;
  const regions = geoQuery.data?.regions || [];

  const kpiCards = isSupportOnly
    ? [
        { label: 'Total Tickets', value: kpis.totalTickets ?? '—' },
        { label: 'Open Tickets', value: kpis.openTickets ?? '—' },
        { label: 'Escalated Tickets', value: kpis.escalatedTickets ?? '—' },
        { label: 'Resolved Tickets', value: kpis.resolvedTickets ?? '—' },
      ]
    : [
        { label: 'Total Customers', value: kpis.totalCustomers ?? 'Unavailable' },
        { label: 'Active Vendors', value: kpis.activeVendors ?? '—' },
        { label: 'Pending KYC', value: kpis.pendingKyc ?? '—' },
        { label: 'Total Orders', value: kpis.totalOrders ?? '—' },
        { label: 'Completed Orders', value: kpis.completedOrders ?? '—' },
        { label: 'Gross Merchandise Value', value: kpis.gmv != null ? `₹${Number(kpis.gmv).toLocaleString('en-IN')}` : '—' },
        { label: 'Net Platform Revenue', value: kpis.platformRevenue != null ? `₹${Number(kpis.platformRevenue).toLocaleString('en-IN')}` : '—' },
        { label: 'Delivery Completion', value: kpis.deliveryCompletionRate != null ? `${kpis.deliveryCompletionRate}%` : 'Unavailable' },
      ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold font-['Outfit'] flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-[#FF5722]" />
            <span>Platform Analytics &amp; Intelligence</span>
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Scoped live metrics from canonical ledger, order, and workforce records. Demo vendors are excluded.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {DATE_PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => setPreset(p.key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                preset === p.key
                  ? 'bg-[#FF5722] text-white border-[#FF5722]'
                  : 'bg-[var(--bg-card)] border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {overviewQuery.isError && (
        <div role="alert" className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-500 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{overviewQuery.error?.message || 'Unable to load analytics overview.'}</span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((card) => (
          <div key={card.label} className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)]">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">{card.label}</p>
            <p className="text-xl font-extrabold font-['Outfit'] mt-1.5">
              {overviewQuery.isLoading ? '...' : card.value}
            </p>
          </div>
        ))}
      </div>

      {!overviewQuery.isLoading && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Chart 1: Marketplace / Support Volume Bar Chart */}
          <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold font-['Outfit'] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-[#FF5722]" />
                <span>{isSupportOnly ? 'Ticket Volume Graph' : 'Marketplace Activity Graph'}</span>
              </h2>
              <span className="text-[11px] font-bold text-[var(--text-muted)]">Live DB Metrics</span>
            </div>
            {(() => {
              const bars = isSupportOnly
                ? [
                    { label: 'Total', value: Number(kpis.totalTickets || 0), color: '#FF5722' },
                    { label: 'Open', value: Number(kpis.openTickets || 0), color: '#F59E0B' },
                    { label: 'Escalated', value: Number(kpis.escalatedTickets || 0), color: '#EF4444' },
                    { label: 'Resolved', value: Number(kpis.resolvedTickets || 0), color: '#10B981' },
                  ]
                : [
                    { label: 'Customers', value: Number(kpis.totalCustomers || 0), color: '#3B82F6' },
                    { label: 'Active Stores', value: Number(kpis.activeVendors || 0), color: '#FF5722' },
                    { label: 'Pending KYC', value: Number(kpis.pendingKyc || 0), color: '#F59E0B' },
                    { label: 'Total Orders', value: Number(kpis.totalOrders || 0), color: '#8B5CF6' },
                    { label: 'Completed', value: Number(kpis.completedOrders || 0), color: '#10B981' },
                  ];
              const maxVal = Math.max(1, ...bars.map((b) => b.value));
              return (
                <div className="space-y-3">
                  <svg viewBox="0 0 420 150" className="w-full h-40 overflow-visible" role="img" aria-label="Marketplace Activity Bar Chart">
                    {bars.map((bar, idx) => {
                      const barW = 48;
                      const gap = (420 - bars.length * barW) / (bars.length + 1);
                      const x = gap + idx * (barW + gap);
                      const barH = Math.max(6, Math.round((bar.value / maxVal) * 100));
                      const y = 120 - barH;
                      return (
                        <g key={bar.label}>
                          <rect x={x} y={y} width={barW} height={barH} rx="8" fill={bar.color} opacity="0.9" />
                          <text x={x + barW / 2} y={y - 6} textAnchor="middle" className="fill-current text-[11px] font-bold">
                            {bar.value.toLocaleString('en-IN')}
                          </text>
                          <text x={x + barW / 2} y={138} textAnchor="middle" className="fill-[var(--text-muted)] text-[10px] font-semibold">
                            {bar.label}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              );
            })()}
          </div>

          {/* Chart 2: Financial & Conversion Donut / Bars */}
          <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold font-['Outfit'] flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#FF5722]" />
                <span>{isSupportOnly ? 'Resolution Rate Gauge' : 'Revenue & Fulfillment Graph'}</span>
              </h2>
              <span className="text-[11px] font-bold text-[var(--text-muted)]">INR / %</span>
            </div>
            {(() => {
              const items = isSupportOnly
                ? [
                    {
                      label: 'Resolution Rate',
                      val: kpis.totalTickets ? Math.round((Number(kpis.resolvedTickets || 0) / Number(kpis.totalTickets)) * 100) : 0,
                      display: kpis.totalTickets ? `${Math.round((Number(kpis.resolvedTickets || 0) / Number(kpis.totalTickets)) * 100)}%` : '0%',
                      pct: kpis.totalTickets ? Math.round((Number(kpis.resolvedTickets || 0) / Number(kpis.totalTickets)) * 100) : 0,
                      color: 'bg-emerald-500',
                    },
                  ]
                : (() => {
                    const gmv = Number(kpis.gmv || 0);
                    const rev = Number(kpis.platformRevenue || 0);
                    const comm = Number(fin?.platformCommission || 0);
                    const payable = Number(fin?.vendorPayable || 0);
                    const maxMoney = Math.max(1, gmv, rev, comm, payable);
                    return [
                      { label: 'Gross Merchandise Value (GMV)', display: `₹${gmv.toLocaleString('en-IN')}`, pct: Math.round((gmv / maxMoney) * 100), color: 'bg-[#FF5722]' },
                      { label: 'Vendor Payable', display: `₹${payable.toLocaleString('en-IN')}`, pct: Math.round((payable / maxMoney) * 100), color: 'bg-blue-500' },
                      { label: 'Platform Revenue', display: `₹${rev.toLocaleString('en-IN')}`, pct: Math.round((rev / maxMoney) * 100), color: 'bg-emerald-500' },
                      { label: 'Platform Commission', display: `₹${comm.toLocaleString('en-IN')}`, pct: Math.round((comm / maxMoney) * 100), color: 'bg-violet-500' },
                      { label: 'Delivery Completion', display: `${Number(kpis.deliveryCompletionRate || 0)}%`, pct: Math.min(100, Number(kpis.deliveryCompletionRate || 0)), color: 'bg-amber-500' },
                    ];
                  })();
              return (
                <div className="space-y-3">
                  {items.map((item) => (
                    <div key={item.label} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[var(--text-muted)] font-semibold">{item.label}</span>
                        <span className="font-extrabold">{item.display}</span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-[var(--bg-secondary)] overflow-hidden">
                        <div className={`h-full rounded-full ${item.color} transition-all duration-500`} style={{ width: `${Math.max(item.pct > 0 ? 4 : 0, item.pct)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {fin && (
        <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-3">
          <h2 className="text-sm font-extrabold font-['Outfit'] flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#FF5722]" />
            <span>Ledger Financial Breakdown (Demo Isolated)</span>
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[var(--bg-secondary)]">
              <span className="text-[var(--text-muted)] block">Platform Commission</span>
              <span className="font-bold text-sm">₹{Number(fin.platformCommission || 0).toLocaleString('en-IN')}</span>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bg-secondary)]">
              <span className="text-[var(--text-muted)] block">Vendor Payable</span>
              <span className="font-bold text-sm">₹{Number(fin.vendorPayable || 0).toLocaleString('en-IN')}</span>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bg-secondary)]">
              <span className="text-[var(--text-muted)] block">Platform-Funded Discounts</span>
              <span className="font-bold text-sm">₹{Number(fin.platformFundedDiscounts || 0).toLocaleString('en-IN')}</span>
            </div>
            <div className="p-3 rounded-xl bg-[var(--bg-secondary)]">
              <span className="text-[var(--text-muted)] block">Refunds</span>
              <span className="font-bold text-sm">₹{Number(fin.refunds || 0).toLocaleString('en-IN')}</span>
            </div>
          </div>
        </div>
      )}

      {!isSupportOnly && (
        <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold font-['Outfit'] flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-[#FF5722]" />
              <span>Geographic Drill-Down (Country → Region → District)</span>
            </h2>
            {(selectedRegionId || selectedDistrictId) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedRegionId('');
                  setSelectedDistrictId('');
                }}
                className="text-xs font-bold text-[#FF5722] hover:underline"
              >
                Reset Geo Filter
              </button>
            )}
          </div>

          {regions.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">No active geographic regions found in your scope.</p>
          ) : (
            <div className="space-y-4">
              {regions.map((r) => (
                <div key={r.id} className="p-4 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRegionId(r.id);
                        setSelectedDistrictId('');
                      }}
                      className="text-sm font-extrabold flex items-center gap-1.5 hover:text-[#FF5722]"
                    >
                      <MapPin className="w-4 h-4 text-[#FF5722]" />
                      <span>{r.name} ({r.regionCode})</span>
                    </button>
                    <div className="flex flex-wrap gap-4 text-xs text-[var(--text-muted)]">
                      <span>Vendors: <strong className="text-[var(--text-main)]">{r.vendorCount}</strong></span>
                      <span>Orders: <strong className="text-[var(--text-main)]">{r.orderCount}</strong></span>
                      <span>GMV: <strong className="text-[var(--text-main)]">₹{Number(r.gmv || 0).toLocaleString('en-IN')}</strong></span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    {(r.districts || []).map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          setSelectedRegionId(r.id);
                          setSelectedDistrictId(d.id);
                        }}
                        className={`text-left p-3 rounded-xl border transition-colors ${
                          selectedDistrictId === d.id
                            ? 'border-[#FF5722] bg-[#FF5722]/10'
                            : 'border-[var(--border-line)] bg-[var(--bg-card)] hover:border-[#FF5722]/40'
                        }`}
                      >
                        <div className="font-bold text-xs">{d.name}</div>
                        <div className="text-[11px] text-[var(--text-muted)] mt-1">
                          {d.vendorCount} vendors · {d.orderCount} orders · ₹{Number(d.gmv || 0).toLocaleString('en-IN')}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
