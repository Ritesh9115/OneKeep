import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sliders, FolderTree, Tag, CheckCircle2 } from 'lucide-react';
import { adminIntelligenceService } from '../services/api/adminIntelligenceService';
import { useAdminAuth } from '../context/AdminAuthContext';

export function PlatformControlCenterPage() {
  const { activeRole, isCoreAdmin } = useAdminAuth();
  const queryClient = useQueryClient();
  const [catName, setCatName] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [verticalType, setVerticalType] = useState('PRODUCT');
  const [feedback, setFeedback] = useState('');

  const proposalsQuery = useQuery({
    queryKey: ['admin-control-proposals'],
    queryFn: ({ signal }) => adminIntelligenceService.listCategoryProposals({}, { signal }),
  });

  const promosQuery = useQuery({
    queryKey: ['admin-control-promos'],
    queryFn: ({ signal }) => adminIntelligenceService.listCouponsAndCampaigns({ signal }),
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

  const proposals = proposalsQuery.data || [];
  const { coupons = [], campaigns = [], categories = [], brands = [] } = promosQuery.data || {};
  const configs = configsQuery.data || [];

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
            createCatMutation.mutate({ name: catName, slug: catSlug, verticalType });
          }}
          className="grid grid-cols-1 sm:grid-cols-4 gap-3"
        >
          <input
            type="text"
            required
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            placeholder="Category Name"
            className="px-3 py-2 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-xs"
          />
          <input
            type="text"
            required
            value={catSlug}
            onChange={(e) => setCatSlug(e.target.value)}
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
          ['Categories', categories.length],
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
      <div className="p-5 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold font-['Outfit'] flex items-center gap-2">
            <FolderTree className="w-4 h-4 text-[#FF5722]" />
            <span>Active Platform Categories ({categories.length})</span>
          </h2>
        </div>
        {promosQuery.isLoading ? (
          <p className="text-xs text-[var(--text-muted)]">Loading categories...</p>
        ) : categories.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">No categories found yet. Use the form above to create one.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {categories.map((cat) => (
              <div
                key={cat.id || cat.slug}
                className="p-3 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold truncate">{cat.name}</p>
                  <p className="text-[11px] text-[var(--text-muted)] font-mono truncate">{cat.slug}</p>
                </div>
                <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FF5722]/10 text-[#FF5722]">
                  {cat.verticalType || 'PRODUCT'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
