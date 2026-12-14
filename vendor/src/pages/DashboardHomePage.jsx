import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Store,
  ShieldCheck,
  MapPin,
  ArrowRight,
  Clock,
  CheckCircle2,
  AlertTriangle,
  PlusCircle,
  Package,
  Boxes,
  IndianRupee,
  ShoppingBag,
} from 'lucide-react';
import { useVendor } from '../context/VendorContext';
import { vendorService } from '../services/api/vendorService';
import { orderService } from '../services/api/orderService';
import { catalogService } from '../services/api/catalogService';
import { inventoryService } from '../services/api/inventoryService';
import { financeService } from '../services/api/financeService';
import { StatusBadge } from '../components/ui/StatusBadge';
import { VendorCenteredLoader } from '../components/VendorCenteredLoader';
import { ApplicationUnderReviewView } from '../components/ApplicationUnderReviewView';
import { getBusinessTypeMeta } from '../constants/businessTypes';

export function DashboardHomePage() {
  const {
    activeVendorScope,
    activeBranch,
    availableBranches,
    pendingApplications,
    underReviewApplication,
    changesRequestedApplication,
    isApplicationsLoading,
  } = useVendor();

  const activeVendorId = activeVendorScope?.vendorId || null;
  const effectiveBranchId = activeBranch?.id || availableBranches[0]?.id || null;

  const vendorDetailQuery = useQuery({
    queryKey: ['vendor-dashboard-detail', activeVendorId],
    queryFn: ({ signal }) => vendorService.getVendor(activeVendorId, { signal }),
    enabled: Boolean(activeVendorId),
    staleTime: 60_000,
  });

  const ordersQuery = useQuery({
    queryKey: ['vendor-dashboard-orders', activeVendorId, effectiveBranchId],
    queryFn: ({ signal }) =>
      orderService.listVendorOrders(activeVendorId, {
        branchId: activeBranch?.id || undefined,
        limit: 10,
        signal,
      }),
    enabled: Boolean(activeVendorId),
    refetchInterval: 60_000,
  });

  const listingsQuery = useQuery({
    queryKey: ['vendor-dashboard-listings', activeVendorId],
    queryFn: ({ signal }) =>
      catalogService.getVendorListings({ vendorId: activeVendorId, limit: 100, signal }),
    enabled: Boolean(activeVendorId),
    staleTime: 30_000,
  });

  const inventoryQuery = useQuery({
    queryKey: ['vendor-dashboard-inventory', activeVendorId, effectiveBranchId],
    queryFn: ({ signal }) =>
      inventoryService.getBranchInventory(activeVendorId, effectiveBranchId, { signal }),
    enabled: Boolean(activeVendorId && effectiveBranchId),
    staleTime: 30_000,
  });

  const financeQuery = useQuery({
    queryKey: ['vendor-dashboard-finance', activeVendorId],
    queryFn: ({ signal }) => financeService.getSummary(activeVendorId, { signal }),
    enabled: Boolean(activeVendorId),
    staleTime: 60_000,
  });

  if (isApplicationsLoading) {
    return (
      <VendorCenteredLoader
        title="Loading your store workspace..."
        subtitle="Checking your onboarding and merchant verification status."
        fullscreen={false}
      />
    );
  }

  // Verified Active Store View (Live API Data — No Static Mock Data)
  if (activeVendorScope) {
    const vendorDetail = vendorDetailQuery.data || null;
    const suborders = Array.isArray(ordersQuery.data?.suborders) ? ordersQuery.data.suborders : [];
    const totalOrders = Number(ordersQuery.data?.total ?? suborders.length);
    const pendingOrders = suborders.filter((o) =>
      ['PENDING_ACCEPTANCE', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP'].includes(
        String(o.fulfillmentStatus || o.status || '').toUpperCase()
      )
    );
    const actionRequiredCount = suborders.filter(
      (o) => String(o.fulfillmentStatus || o.status || '').toUpperCase() === 'PENDING_ACCEPTANCE'
    ).length;

    const listings = Array.isArray(listingsQuery.data?.listings) ? listingsQuery.data.listings : [];
    const publishedCount = listings.filter((l) => l.listingStatus === 'PUBLISHED').length;
    const draftCount = listings.filter((l) => l.listingStatus === 'DRAFT').length;

    const inventoryItems = Array.isArray(inventoryQuery.data) ? inventoryQuery.data : [];
    const inStockCount = inventoryItems.filter((item) => Number(item.onHandQty ?? 0) > 0).length;

    const netRevenue = Number(
      financeQuery.data?.netRevenue ??
        financeQuery.data?.totalRevenue ??
        suborders.reduce((sum, o) => sum + Number(o.totalAmount ?? o.subtotalAmount ?? 0), 0)
    );

    return (
      <div className="space-y-6">
        <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="font-display font-bold text-xl sm:text-2xl">
                {activeVendorScope.vendorName}
              </h1>
              <StatusBadge status="ACTIVE" label="VERIFIED STORE" />
            </div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {activeBranch
                ? `Active Branch: ${activeBranch.name}${activeBranch.city ? ` • ${activeBranch.city}` : ''}`
                : `Viewing All Branches (${availableBranches.length})`}
              {vendorDetail?.taxIdentifier ? ` • Tax ID: ${vendorDetail.taxIdentifier}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/onboarding/${activeVendorScope.vendorId}/kyc`}
              className="px-3.5 py-2 rounded-2xl border border-[var(--border-line)] text-xs font-bold hover:bg-[var(--bg-secondary)] inline-flex items-center gap-1.5"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              <span>Compliance Vault</span>
            </Link>
            <Link
              to="/settings/branches"
              className="px-3.5 py-2 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <MapPin className="w-3.5 h-3.5" />
              <span>Manage Branches ({availableBranches.length})</span>
            </Link>
          </div>
        </div>

        {/* Live 4 KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Link
            to="/finance"
            className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-1.5 hover:border-[#FF5722]/40 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>Live Net Revenue</span>
              <IndianRupee className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="font-display font-bold text-2xl text-[var(--text-main)]">
              ₹{netRevenue.toFixed(2)}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">{totalOrders} total order(s)</div>
          </Link>

          <Link
            to="/orders"
            className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-1.5 hover:border-[#FF5722]/40 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>Pending Orders</span>
              <Clock className="w-4 h-4 text-amber-600" />
            </div>
            <div className="font-display font-bold text-2xl text-[var(--text-main)]">
              {pendingOrders.length} Orders
            </div>
            <div className="text-[11px] font-semibold text-amber-600">
              {actionRequiredCount} awaiting acceptance
            </div>
          </Link>

          <Link
            to="/catalog"
            className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-1.5 hover:border-[#FF5722]/40 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>Store Catalog</span>
              <Package className="w-4 h-4 text-blue-600" />
            </div>
            <div className="font-display font-bold text-2xl text-[var(--text-main)]">
              {publishedCount} Published
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              {draftCount} Draft • {listings.length} total listing(s)
            </div>
          </Link>

          <Link
            to="/inventory"
            className="p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] shadow-sm space-y-1.5 hover:border-[#FF5722]/40 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>Branch Inventory</span>
              <Boxes className="w-4 h-4 text-[#FF5722]" />
            </div>
            <div className="font-display font-bold text-2xl text-[var(--text-main)]">
              {inventoryItems.length} SKUs
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              {inStockCount} in stock
            </div>
          </Link>
        </div>

        {draftCount > 0 && publishedCount === 0 && (
          <div className="rounded-3xl bg-amber-500/10 border border-amber-500/30 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                You have <strong>{draftCount} Draft listing(s)</strong> that are not yet visible on{' '}
                <strong>shop.wynkie.in</strong>. Upload a product photo and click{' '}
                <strong>Publish</strong> in Catalog to make them live for customers.
              </span>
            </div>
            <Link
              to="/catalog"
              className="px-4 py-2 rounded-xl bg-[#FF5722] text-white font-bold inline-flex items-center gap-1.5 shrink-0"
            >
              <span>Publish in Catalog</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Live Orders Queue */}
          <section className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">Recent Orders</h2>
              <Link to="/orders" className="text-xs font-bold text-[#FF5722] hover:underline">
                Open Orders &amp; POD →
              </Link>
            </div>
            {ordersQuery.isLoading ? (
              <div className="h-24 rounded-2xl bg-[var(--bg-secondary)] animate-pulse" />
            ) : suborders.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)] space-y-1">
                <ShoppingBag className="w-6 h-6 mx-auto opacity-40" />
                <p>No orders yet. Customer orders from shop.wynkie.in will appear here live.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {suborders.slice(0, 5).map((ord) => (
                  <div
                    key={ord.id}
                    className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50 border border-[var(--border-line)] flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-bold">Order #{ord.suborderNumber || ord.id.slice(0, 8)}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {ord.customerOrder?.user?.displayName || 'Customer'} • ₹{Number(ord.totalAmount ?? ord.subtotalAmount ?? 0).toFixed(2)}
                      </p>
                    </div>
                    <StatusBadge status={ord.fulfillmentStatus || ord.status || 'PENDING'} />
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Live Branch Stock */}
          <section className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-bold text-base">Branch Inventory Snapshot</h2>
              <Link to="/inventory" className="text-xs font-bold text-[#FF5722] hover:underline">
                Manage Inventory →
              </Link>
            </div>
            {inventoryQuery.isLoading ? (
              <div className="h-24 rounded-2xl bg-[var(--bg-secondary)] animate-pulse" />
            ) : inventoryItems.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)] space-y-2">
                <Boxes className="w-6 h-6 mx-auto opacity-40" />
                <p>No inventory items yet in this branch.</p>
                <Link
                  to="/inventory"
                  className="inline-flex px-3.5 py-1.5 rounded-xl bg-[#FF5722] text-white font-bold"
                >
                  + Add Single Item
                </Link>
              </div>
            ) : (
              <div className="space-y-2">
                {inventoryItems.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-2xl bg-[var(--bg-secondary)]/50 border border-[var(--border-line)] flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-bold">
                        {item.listingVariant?.vendorListing?.title ||
                          item.listingVariant?.variantTitle ||
                          item.variantTitle ||
                          'Product'}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        SKU: {item.listingVariant?.vendorSku || item.vendorSku || '—'}
                      </p>
                    </div>
                    <span className="font-bold text-emerald-600">
                      {Number(item.onHandQty ?? 0)} in stock
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    );
  }

  // Under Review View — hides onboarding wizard & KYC forms
  if (!activeVendorScope && underReviewApplication) {
    return <ApplicationUnderReviewView application={underReviewApplication} />;
  }

  // Restricted Pending / Draft Onboarding Home
  return (
    <div className="space-y-6">
      <div className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-6 sm:p-8 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#FF5722]/15 text-[#FF5722] flex items-center justify-center shrink-0">
              <Store className="w-6 h-6" />
            </div>
            <div>
              <h1 className="font-display font-bold text-2xl">
                {pendingApplications.length > 0 ? 'Complete Store Onboarding & KYC' : 'Launch Your Store on WYNKIE'}
              </h1>
              <p className="mt-1 text-sm text-[var(--text-muted)] max-w-2xl">
                {pendingApplications.length > 0
                  ? 'Your store application is currently in onboarding. Live order processing unlocks once WYNKIE Admin verifies your KYC documents and activates your store.'
                  : 'Register your business, configure your first branch, and upload KYC compliance documents to start selling locally on WYNKIE.'}
              </p>
            </div>
          </div>

          {(() => {
            const firstPending = pendingApplications[0];
            const resumeTarget = firstPending
              ? firstPending.status === 'DRAFT' && firstPending.branchesCount > 0
                ? `/onboarding/${firstPending.id}/kyc`
                : `/onboarding/${firstPending.id}`
              : '/onboarding';
            return (
              <Link
                to={resumeTarget}
                className="px-5 py-3 rounded-2xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shrink-0"
              >
                <PlusCircle className="w-4 h-4" />
                <span>{firstPending ? 'Resume Application' : 'Start Onboarding'}</span>
              </Link>
            );
          })()}
        </div>
      </div>

      {changesRequestedApplication && (
        <div className="rounded-3xl bg-amber-500/10 border border-amber-500/30 p-5 sm:p-6 space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1.5 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display font-bold text-base text-amber-800 dark:text-amber-300">
                  Changes Requested on Your Application ({changesRequestedApplication.applicationReference || 'Draft'})
                </h2>
                <StatusBadge status="CHANGES_REQUESTED" label="CHANGES REQUESTED" />
              </div>
              <p className="text-xs text-[var(--text-main)]">
                <strong>Admin Feedback:</strong>{' '}
                {changesRequestedApplication.requestedChanges?.reason ||
                  changesRequestedApplication.verificationNotes ||
                  'Please update the requested items and resubmit.'}
              </p>
              {(changesRequestedApplication.requestedChanges?.requestedFields?.length > 0 ||
                changesRequestedApplication.requestedChanges?.requestedDocumentTypes?.length > 0) && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {(changesRequestedApplication.requestedChanges?.requestedFields || []).map((f) => (
                    <span
                      key={f}
                      className="px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[11px] font-semibold"
                    >
                      Field: {f}
                    </span>
                  ))}
                  {(changesRequestedApplication.requestedChanges?.requestedDocumentTypes || []).map((d) => (
                    <span
                      key={d}
                      className="px-2.5 py-0.5 rounded-full bg-[#FF5722]/15 text-[#FF5722] text-[11px] font-semibold"
                    >
                      Document: {d.replace(/_/g, ' ')}
                    </span>
                  ))}
                </div>
              )}
              <div className="pt-2 flex flex-wrap gap-2">
                {(changesRequestedApplication.requestedChanges?.requestedFields?.length > 0 ||
                  !changesRequestedApplication.requestedChanges?.requestedDocumentTypes?.length) && (
                  <Link
                    to={`/onboarding/${changesRequestedApplication.id}`}
                    className="px-3.5 py-2 rounded-xl border border-amber-500/40 text-xs font-bold hover:bg-amber-500/10"
                  >
                    Update Business Details
                  </Link>
                )}
                <Link
                  to={`/onboarding/${changesRequestedApplication.id}/kyc`}
                  className="px-4 py-2 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <span>Update KYC & Resubmit</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {pendingApplications.length > 0 && (
        <div className="space-y-4">
          <h2 className="font-display font-bold text-lg">Your Store Applications</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {pendingApplications.map((app) => {
              const typeMeta = getBusinessTypeMeta(app.businessType);
              return (
                <div
                  key={app.id}
                  className="rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display font-bold text-base">{app.tradeName || app.legalName}</h3>
                      <p className="text-xs text-[var(--text-muted)]">
                        {typeMeta.label} • {app.legalName}
                      </p>
                    </div>
                    <StatusBadge status={app.verificationStatus || app.status} />
                  </div>

                  {app.rejectionReason && (
                    <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-600 text-xs flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{app.rejectionReason}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-xs text-[var(--text-muted)] pt-2 border-t border-[var(--border-line)]">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" />
                      {app.complianceDocumentsCount || 0} KYC document(s) submitted
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                      Admin MFA verification required
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Link
                      to={`/onboarding/${app.id}`}
                      className="flex-1 text-center px-3.5 py-2 rounded-xl border border-[var(--border-line)] text-xs font-bold hover:bg-[var(--bg-secondary)]"
                    >
                      Resume Wizard
                    </Link>
                    <Link
                      to={`/onboarding/${app.id}/kyc`}
                      className="flex-1 text-center px-3.5 py-2 rounded-xl bg-[#FF5722] hover:bg-[#E64A19] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <span>Upload KYC</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                    <Link
                      to={`/onboarding/${app.id}/branches`}
                      className="px-3.5 py-2 rounded-xl bg-[var(--bg-secondary)] text-xs font-bold hover:opacity-90"
                    >
                      Branches
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
