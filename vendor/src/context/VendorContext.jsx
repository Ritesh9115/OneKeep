import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from './AuthContext';
import { vendorService } from '../services/api/vendorService';
import { branchService } from '../services/api/branchService';
import { setVendorScopeHeaders } from '../services/api/apiClient';

const VendorContext = createContext(null);

export function isScopeVerifiedActive(scope) {
  if (!scope) return false;
  return (
    scope.vendorStatus === 'ACTIVE' &&
    Boolean(
      scope.isVerified ||
        scope.verificationStatus === 'VERIFIED' ||
        scope.verificationStatus === 'APPROVED'
    )
  );
}

export function VendorProvider({ children }) {
  const queryClient = useQueryClient();
  const { user, isAuthenticated, ssoTargetVendorId } = useAuth();

  const [selectedVendorId, setSelectedVendorId] = useState(null);
  const [selectedBranchId, setSelectedBranchId] = useState(null);

  const vendorScopes = useMemo(() => {
    return Array.isArray(user?.vendorScopes) ? user.vendorScopes : [];
  }, [user]);

  const verifiedVendorScopes = useMemo(
    () => vendorScopes.filter(isScopeVerifiedActive),
    [vendorScopes]
  );

  const applicationsQuery = useQuery({
    queryKey: ['my-vendor-applications', user?.id || null],
    queryFn: ({ signal }) => vendorService.listMyApplications({ signal }),
    enabled: isAuthenticated,
    staleTime: 30_000,
  });

  const applications = useMemo(
    () => (Array.isArray(applicationsQuery.data) ? applicationsQuery.data : []),
    [applicationsQuery.data]
  );

  const pendingApplications = useMemo(
    () => applications.filter((app) => !app.isApproved),
    [applications]
  );

  const underReviewApplication = useMemo(
    () =>
      applications.find(
        (app) =>
          !app.isApproved &&
          (app.status === 'PENDING_VERIFICATION' ||
            app.isUnderReview ||
            ['SUBMITTED', 'UNDER_REVIEW'].includes(String(app.verificationStatus || '').toUpperCase()))
      ) || null,
    [applications]
  );

  const changesRequestedApplication = useMemo(
    () =>
      applications.find(
        (app) => !app.isApproved && (app.status === 'CHANGES_REQUESTED' || app.isChangesRequested)
      ) || null,
    [applications]
  );

  const rejectedApplication = useMemo(
    () =>
      applications.find(
        (app) => !app.isApproved && (app.status === 'REJECTED' || app.isRejected)
      ) || null,
    [applications]
  );

  const isUnderReviewOnly = Boolean(
    verifiedVendorScopes.length === 0 && underReviewApplication
  );

  // Determine authoritative activeVendorId
  useEffect(() => {
    if (!isAuthenticated) {
      setSelectedVendorId(null);
      setSelectedBranchId(null);
      setVendorScopeHeaders({ vendorId: null, branchId: null });
      return;
    }

    if (selectedVendorId && verifiedVendorScopes.some((s) => s.vendorId === selectedVendorId)) {
      return;
    }

    if (ssoTargetVendorId && verifiedVendorScopes.some((s) => s.vendorId === ssoTargetVendorId)) {
      setSelectedVendorId(ssoTargetVendorId);
      return;
    }

    if (verifiedVendorScopes.length === 1) {
      setSelectedVendorId(verifiedVendorScopes[0].vendorId);
      return;
    }

    // Multiple verified stores: require explicit user selection (never silently guess)
    setSelectedVendorId(null);
    setSelectedBranchId(null);
  }, [isAuthenticated, verifiedVendorScopes, selectedVendorId, ssoTargetVendorId]);

  const activeVendorScope = useMemo(
    () => verifiedVendorScopes.find((s) => s.vendorId === selectedVendorId) || null,
    [verifiedVendorScopes, selectedVendorId]
  );

  const branchesQuery = useQuery({
    queryKey: ['vendor-branches', activeVendorScope?.vendorId || null],
    queryFn: ({ signal }) => branchService.listVendorBranches(activeVendorScope.vendorId, { signal }),
    enabled: Boolean(isAuthenticated && activeVendorScope?.vendorId),
    staleTime: 30_000,
  });

  const availableBranches = useMemo(() => {
    const rawBranches = Array.isArray(branchesQuery.data) ? branchesQuery.data : [];
    if (!activeVendorScope) return [];
    if (activeVendorScope.isAllBranches !== false) {
      return rawBranches;
    }
    const allowedIds = new Set(activeVendorScope.branchIds || []);
    return rawBranches.filter((b) => allowedIds.has(b.id));
  }, [branchesQuery.data, activeVendorScope]);

  // Determine authoritative activeBranchId
  useEffect(() => {
    if (!activeVendorScope) {
      setSelectedBranchId(null);
      setVendorScopeHeaders({ vendorId: null, branchId: null });
      return;
    }

    let nextBranchId = selectedBranchId;
    const branchValid =
      (nextBranchId === 'ALL' && activeVendorScope.isAllBranches !== false) ||
      availableBranches.some((b) => b.id === nextBranchId);

    if (!branchValid) {
      if (availableBranches.length > 0) {
        const primary = availableBranches.find((b) => b.isPrimary) || availableBranches[0];
        nextBranchId = primary.id;
      } else {
        nextBranchId = null;
      }
      setSelectedBranchId(nextBranchId);
    }

    setVendorScopeHeaders({
      vendorId: activeVendorScope.vendorId,
      branchId: nextBranchId && nextBranchId !== 'ALL' ? nextBranchId : null,
    });
  }, [activeVendorScope, availableBranches, selectedBranchId]);

  const selectVendor = useCallback(
    (nextVendorId) => {
      const target = verifiedVendorScopes.find((s) => s.vendorId === nextVendorId);
      if (!target) {
        throw new Error('Unauthorized vendor selection');
      }
      if (target.vendorId === selectedVendorId) return;

      // Clear previous store/branch caches to prevent cross-tenant data leakage
      queryClient.removeQueries({
        predicate: (q) => {
          const key = q.queryKey?.[0];
          return key !== 'my-vendor-applications' && key !== 'compliance-rules';
        },
      });

      setSelectedVendorId(target.vendorId);
      setSelectedBranchId(null);
      setVendorScopeHeaders({ vendorId: target.vendorId, branchId: null });
    },
    [verifiedVendorScopes, selectedVendorId, queryClient]
  );

  const selectBranch = useCallback(
    (nextBranchId) => {
      if (!activeVendorScope) return;
      if (nextBranchId === 'ALL') {
        if (activeVendorScope.isAllBranches === false) {
          throw new Error('Branch-scoped staff cannot select all branches');
        }
        setSelectedBranchId('ALL');
        setVendorScopeHeaders({ vendorId: activeVendorScope.vendorId, branchId: null });
      } else {
        const allowed = availableBranches.some((b) => b.id === nextBranchId);
        if (!allowed) {
          throw new Error('Unauthorized branch selection');
        }
        setSelectedBranchId(nextBranchId);
        setVendorScopeHeaders({ vendorId: activeVendorScope.vendorId, branchId: nextBranchId });
      }

      queryClient.invalidateQueries({
        predicate: (q) => {
          const key = q.queryKey?.[0];
          return key !== 'my-vendor-applications' && key !== 'vendor-branches' && key !== 'compliance-rules';
        },
      });
    },
    [activeVendorScope, availableBranches, queryClient]
  );

  const activeBranch = useMemo(() => {
    if (!selectedBranchId || selectedBranchId === 'ALL') return null;
    return availableBranches.find((b) => b.id === selectedBranchId) || null;
  }, [availableBranches, selectedBranchId]);

  const requiresStoreSelection = Boolean(
    isAuthenticated && verifiedVendorScopes.length > 1 && !activeVendorScope
  );

  const activeVerticals = useMemo(() => {
    if (!activeVendorScope) return [];
    const raw =
      Array.isArray(activeVendorScope.activeVerticals) && activeVendorScope.activeVerticals.length > 0
        ? activeVendorScope.activeVerticals
        : [activeVendorScope.businessType || 'RETAIL'];
    const normalized = new Set();
    for (const v of raw) {
      const code = String(v || '').trim().toUpperCase();
      if (!code) continue;
      if (['FOOD', 'FOOD_BEVERAGE', 'FOOD_AND_BEVERAGE', 'RESTAURANT', 'RESTAURANTS'].includes(code)) {
        normalized.add('FOOD_BEVERAGE');
      } else if (['SERVICE', 'SERVICES'].includes(code)) {
        normalized.add('SERVICE');
      } else if (['RENTAL', 'RENTALS'].includes(code)) {
        normalized.add('RENTAL');
      } else if (['GROCERY', 'GROCERIES'].includes(code)) {
        normalized.add('GROCERY');
      } else if (['PHARMACY', 'PHARMACIES', 'HEALTHCARE', 'MEDICAL'].includes(code)) {
        normalized.add('PHARMACY');
      } else {
        normalized.add('RETAIL');
      }
    }
    return Array.from(normalized);
  }, [activeVendorScope]);

  const hasFoodVertical = activeVerticals.includes('FOOD_BEVERAGE');
  const hasServiceVertical = activeVerticals.includes('SERVICE');
  const hasRentalVertical = activeVerticals.includes('RENTAL');
  const hasCommerceVertical = activeVerticals.some((v) =>
    ['RETAIL', 'GROCERY', 'PHARMACY', 'FOOD_BEVERAGE'].includes(v)
  );

  const canAccessVertical = useCallback(
    (requiredVertical) => {
      if (!requiredVertical) return true;
      if (!activeVendorScope) return false;
      if (requiredVertical === 'COMMERCE') return hasCommerceVertical;
      if (requiredVertical === 'FOOD_BEVERAGE') return hasFoodVertical;
      if (requiredVertical === 'SERVICE') return hasServiceVertical;
      if (requiredVertical === 'RENTAL') return hasRentalVertical;
      return activeVerticals.includes(requiredVertical);
    },
    [activeVendorScope, activeVerticals, hasCommerceVertical, hasFoodVertical, hasServiceVertical, hasRentalVertical]
  );

  const value = useMemo(
    () => ({
      vendorScopes,
      verifiedVendorScopes,
      activeVendorScope,
      activeVendorId: activeVendorScope?.vendorId || null,
      activeVerticals,
      hasCommerceVertical,
      hasFoodVertical,
      hasServiceVertical,
      hasRentalVertical,
      canAccessVertical,
      applications,
      pendingApplications,
      underReviewApplication,
      changesRequestedApplication,
      rejectedApplication,
      isUnderReviewOnly,
      isApplicationsLoading: applicationsQuery.isLoading || (isAuthenticated && applicationsQuery.isPending),
      refetchApplications: applicationsQuery.refetch,
      availableBranches,
      isBranchesLoading: branchesQuery.isLoading,
      refetchBranches: branchesQuery.refetch,
      activeBranchId: selectedBranchId,
      activeBranch,
      requiresStoreSelection,
      selectVendor,
      selectBranch,
    }),
    [
      isAuthenticated,
      applicationsQuery.isPending,
      vendorScopes,
      verifiedVendorScopes,
      activeVendorScope,
      activeVerticals,
      hasCommerceVertical,
      hasFoodVertical,
      hasServiceVertical,
      hasRentalVertical,
      canAccessVertical,
      applications,
      pendingApplications,
      underReviewApplication,
      changesRequestedApplication,
      rejectedApplication,
      isUnderReviewOnly,
      applicationsQuery.isLoading,
      applicationsQuery.refetch,
      availableBranches,
      branchesQuery.isLoading,
      branchesQuery.refetch,
      selectedBranchId,
      activeBranch,
      requiresStoreSelection,
      selectVendor,
      selectBranch,
    ]
  );

  return <VendorContext.Provider value={value}>{children}</VendorContext.Provider>;
}

export function useVendor() {
  const ctx = useContext(VendorContext);
  if (!ctx) {
    throw new Error('useVendor must be used within VendorProvider');
  }
  return ctx;
}
