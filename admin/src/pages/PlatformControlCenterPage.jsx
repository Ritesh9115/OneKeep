import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sliders, FolderTree, Tag, CheckCircle2, Search, Trash2, Power } from 'lucide-react';
import { adminIntelligenceService } from '../services/api/adminIntelligenceService';
import { useAdminAuth } from '../context/AdminAuthContext';

function slugifyName(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function isTestPlaceholderCategory(cat) {
  return (
    /^cat-\d{10,}$/i.test(String(cat?.slug || '').trim()) ||
    /^Cat-\d{10,}$/i.test(String(cat?.name || '').trim())
  );
}

export function PlatformControlCenterPage() {
  const { activeRole, isCoreAdmin } = useAdminAuth();
  const queryClient = useQueryClient();
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [verticalType, setVerticalType] = useState('PRODUCT');
  const [categorySearch, setCategorySearch] = useState('');
  const [verticalFilter, setVerticalFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ACTIVE'); // ACTIVE | ALL | DISABLED
  const [hideTestCategories, setHideTestCategories] = useState(true);
  const [feedback, setFeedback] = useState('');

  const proposalsQuery = useQuery({
    queryKey: ['admin-control-proposals'],
    queryFn: ({ signal }) => adminIntelligenceService.listCategoryProposals({}, { signal }),
  });

  const promosQuery = useQuery({
    queryKey: ['admin-control-promos', statusFilter],
    queryFn: ({ signal }) =>
      adminIntelligenceService.listCouponsAndCampaigns(
        statusFilter === 'ACTIVE' ? {} : { includeDisabled: true },
        { signal }
      ),
  });

  const configsQuery = useQuery({
    queryKey: ['admin-control-configs'],
    queryFn: ({ signal }) => adminIntelligenceService.listPlatformConfigs({}, { signal }),
  });

  const createCatMutation = useMutation({
    mutationFn: (payload) => adminIntelligenceService.createCategoryProposal(payload),
    onSuccess: (res) => {
      setFeedback(res?.directCategory ? 'Global category created.' : 'Category proposal submitted for parent-level approval.');
      setCatName('');
      setCatSlug('');
      setSlugTouched(false);
      queryClient.invalidateQueries({ queryKey: ['admin-control-proposals'] });
      queryClient.invalidateQueries({ queryKey: ['admin-control-promos'] });
    },
    onError: (err) => setFeedback(err?.message || 'Unable to submit category.'),
  });

  const reviewProposalMutation = useMutation({
    mutationFn: ({ id, action }) => adminIntelligenceService.reviewCategoryProposal(id, { action }),
    onSuccess: () => {
      setFeedback('Category proposal updated.');
      queryClient.invalidateQueries({ queryKey: ['admin-control-proposals'] });
      queryClient.invalidateQueries({ queryKey: ['admin-control-promos'] });
    },
    onError: (err) => setFeedback(err?.message || 'Unable to review proposal.'),
  });

  const toggleCategoryMutation = useMutation({
    mutationFn: ({ category }) =>
      category.isEnabled === false
        ? adminIntelligenceService.updateCategory(category.id, { isEnabled: true })
        : adminIntelligenceService.disableCategory(category.id),
    onSuccess: (_, { category }) => {
      setFeedback(
        category.isEnabled === false
          ? `Category "${category.name}" re-enabled.`
          : `Category "${category.name}" disabled.`
      );
      queryClient.invalidateQueries({ queryKey: ['admin-control-promos'] });
    },
    onError: (err) => setFeedback(err?.message || 'Unable to update category status.'),
  });

  const deleteCategoryMutation = useMutation({
    mutationFn: (category) => adminIntelligenceService.deleteCategory(category.id),
    onSuccess: (_, category) => {
      setFeedback(`Category "${category.name}" deleted.`);
      queryClient.invalidateQueries({ queryKey: ['admin-control-promos'] });
    },
    onError: (err) => setFeedback(err?.message || 'Unable to delete category.'),
  });

  const proposals = proposalsQuery.data || [];
  const { coupons = [], campaigns = [], categories = [], brands = [] } = promosQuery.data || {};
  const configs = configsQuery.data || [];

  const testPlaceholderCount = useMemo(
    () => categories.filter((c) => isTestPlaceholderCategory(c)).length,
    [categories]
  );

  const filteredCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    return categories.filter((cat) => {
      if (hideTestCategories && isTestPlaceholderCategory(cat)) return false;
      if (statusFilter === 'ACTIVE' && cat.isEnabled === false) return false;
      if (statusFilter === 'DISABLED' && cat.isEnabled !== false) return false;
      if (verticalFilter !== 'ALL' && (cat.verticalType || 'PRODUCT') !== verticalFilter) return false;
      if (q) {
        const nameMatch = String(cat.name || '').toLowerCase().includes(q);
        const slugMatch = String(cat.slug || '').toLowerCase().includes(q);
        if (!nameMatch && !slugMatch) return false;
      }
      return true;
    });
  }, [categories, categorySearch, verticalFilter, statusFilter, hideTestCategories]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold font-['Outfit'] flex items-center gap-2">
          <Sliders className="w-6 h-6 text-[#FF5722]" />
          <span>Platform Control Center</span>
        </h1>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          Data-driven categories, hierarchical category proposals (District → Regional → Core), coupons, campaigns, and versioned configs.
        </p>
      </div>

      {feedback && (
        <div className="p-3 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#FF5722]" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Categories & Hierarchical Proposals */}
      <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-4">
        <h2 className="text-sm font-extrabold font-['Outfit'] flex items-center gap-2">
          <FolderTree className="w-4 h-4 text-[#FF5722]" />
          <span>{isCoreAdmin ? 'Create Global Category' : 'Propose Scoped Category'}</span>
        </h2>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            createCatMutation.mutate({
              name: catName.trim(),
              slug: (catSlug || slugifyName(catName)).trim(),
              verticalType,
            });
          }}
          className="grid grid-cols-1 sm:grid-cols-4 gap-3"
        >
          <input
            type="text"
            required
            value={catName}
            onChange={(e) => {
              const nextName = e.target.value;
              setCatName(nextName);
              if (!slugTouched) setCatSlug(slugifyName(nextName));
            }}
            placeholder="Category Name"
            className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
          />
          <input
            type="text"
            required
            value={catSlug}
            onChange={(e) => {
              setSlugTouched(true);
              setCatSlug(e.target.value);
            }}
            placeholder="category-slug"
            className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
          />
          <select
            value={verticalType}
            onChange={(e) => setVerticalType(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
          >
            <option value="PRODUCT">PRODUCT</option>
            <option value="GROCERY">GROCERY</option>
            <option value="RESTAURANT">RESTAURANT</option>
            <option value="SERVICE">SERVICE</option>
            <option value="RENTAL">RENTAL</option>
          </select>
          <button
            type="submit"
            disabled={createCatMutation.isPending}
            className="px-4 py-2 rounded-xl bg-[#FF5722] text-white text-xs font-bold hover:bg-[#E64A19] disabled:opacity-50"
          >
            {isCoreAdmin ? 'Create Category' : 'Submit Proposal'}
          </button>
        </form>

        <div className="space-y-2">
          {proposals.map((p) => (
            <div key={p.id} className="p-3 rounded-xl bg-[var(--bg-secondary)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-bold">{p.name}</span> ({p.slug}) · Scope: {p.scopeLevel} · Approver: {p.requiredApprover} · <strong>{p.status}</strong>
              </div>
              {p.status === 'PENDING_APPROVAL' && (isCoreAdmin || (activeRole === 'REGIONAL_ADMIN' && p.requiredApprover === 'REGIONAL_ADMIN')) && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => reviewProposalMutation.mutate({ id: p.id, action: 'APPROVE' })}
                    className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[11px]"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => reviewProposalMutation.mutate({ id: p.id, action: 'REJECT' })}
                    className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold text-[11px]"
                  >
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Summary Counts of Catalog, Coupons, Campaigns & Configs */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          ['Categories', filteredCategories.length],
          ['Brands', brands.length],
          ['Coupon Campaigns', coupons.length],
          ['Ad Campaigns', campaigns.length],
          ['Config Policies', configs.length],
        ].map(([label, val]) => (
          <div key={label} className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)]">
            <span className="text-[11px] font-bold text-[var(--text-muted)] flex items-center gap-1">
              <Tag className="w-3.5 h-3.5 text-[#FF5722]" />
              {label}
            </span>
            <span className="text-xl font-extrabold mt-1 block">{val}</span>
          </div>
        ))}
      </div>

      {/* Categories Directory */}
      <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-extrabold font-['Outfit'] flex items-center gap-2">
            <FolderTree className="w-4 h-4 text-[#FF5722]" />
            <span>
              Platform Categories ({filteredCategories.length}
              {filteredCategories.length !== categories.length ? ` of ${categories.length}` : ''})
            </span>
          </h2>
          {testPlaceholderCount > 0 && (
            <button
              type="button"
              onClick={() => setHideTestCategories((v) => !v)}
              className="px-3 py-1.5 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[11px] font-bold hover:border-[#FF5722]"
            >
              {hideTestCategories
                ? `Show ${testPlaceholderCount} auto-test rows (Cat-*)`
                : `Hide ${testPlaceholderCount} auto-test rows`}
            </button>
          )}
        </div>

        {/* Category Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Filter categories by name or slug"
              value={categorySearch}
              onChange={(e) => setCategorySearch(e.target.value)}
              placeholder="Search categories by name or slug..."
              className="w-full pl-8 pr-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
            />
          </div>
          <select
            aria-label="Filter categories by vertical"
            value={verticalFilter}
            onChange={(e) => setVerticalFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
          >
            <option value="ALL">All Verticals</option>
            <option value="PRODUCT">PRODUCT</option>
            <option value="GROCERY">GROCERY</option>
            <option value="RESTAURANT">RESTAURANT</option>
            <option value="SERVICE">SERVICE</option>
            <option value="RENTAL">RENTAL</option>
          </select>
          <select
            aria-label="Filter categories by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
          >
            <option value="ACTIVE">Active Categories Only</option>
            <option value="ALL">All (Active & Disabled)</option>
            <option value="DISABLED">Disabled Categories Only</option>
          </select>
        </div>

        {promosQuery.isLoading ? (
          <p className="text-xs text-[var(--text-muted)]">Loading categories...</p>
        ) : filteredCategories.length === 0 ? (
          <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center justify-between gap-2 py-3">
            <span>
              {categories.length === 0
                ? 'No categories found yet. Use the form above to create one.'
                : 'No categories match the current filters.'}
            </span>
            {(categorySearch || verticalFilter !== 'ALL' || statusFilter !== 'ACTIVE' || (hideTestCategories && testPlaceholderCount > 0)) && (
              <button
                type="button"
                onClick={() => {
                  setCategorySearch('');
                  setVerticalFilter('ALL');
                  setStatusFilter('ACTIVE');
                  setHideTestCategories(false);
                }}
                className="px-3 py-1 rounded-lg bg-[var(--bg-secondary)] border border-[var(--border-line)] font-bold text-[11px]"
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {filteredCategories.map((cat) => (
              <div
                key={cat.id || cat.slug}
                className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="font-bold truncate">{cat.name}</p>
                    {cat.isEnabled === false && (
                      <span className="shrink-0 px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 text-[10px] font-bold">
                        Disabled
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] font-mono truncate">{cat.slug}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FF5722]/10 text-[#FF5722]">
                    {cat.verticalType || 'PRODUCT'}
                  </span>
                  {isCoreAdmin && cat.id && (
                    <>
                      <button
                        type="button"
                        disabled={toggleCategoryMutation.isPending}
                        onClick={() => toggleCategoryMutation.mutate({ category: cat })}
                        title={cat.isEnabled === false ? 'Enable category' : 'Disable category'}
                        aria-label={`${cat.isEnabled === false ? 'Enable' : 'Disable'} ${cat.name}`}
                        className="p-1.5 rounded-lg border border-[var(--border-line)] hover:border-[#FF5722] text-[var(--text-muted)] hover:text-[#FF5722] disabled:opacity-50"
                      >
                        <Power className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={deleteCategoryMutation.isPending}
                        onClick={() => {
                          if (
                            typeof window === 'undefined' ||
                            typeof window.confirm !== 'function' ||
                            window.confirm(`Delete category "${cat.name}"? Categories linked to products must be disabled instead.`)
                          ) {
                            deleteCategoryMutation.mutate(cat);
                          }
                        }}
                        title="Delete category"
                        aria-label={`Delete ${cat.name}`}
                        className="p-1.5 rounded-lg border border-rose-500/20 text-rose-600 hover:bg-rose-500/10 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
