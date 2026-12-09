import React, { useState, useEffect } from 'react';
import { Store, Star, MapPin } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { userService } from '../../../services/api/userService';
import { SafeImage } from '../../../components/ui/ProductPlaceholder';

export const NearbyShopsWidget = ({ onSelectVendor }) => {
  const navigate = useNavigate();
  const [shops, setShops] = useState([]);
  const [demoMode, setDemoMode] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    const controller = new AbortController();
    setIsLoading(true);

    userService
      .listPublicVendors(demoMode ? { limit: 12, demo: true } : { limit: 5 }, controller.signal)
      .then((res) => {
        if (!mounted) return;
        setShops(res?.vendors || []);
      })
      .catch(() => {
        if (!mounted) return;
        setShops([]);
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [demoMode]);

  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl p-4 space-y-4 shadow-sm">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-line)]">
        <h3 className="font-display font-bold text-sm text-[var(--text-main)] flex items-center gap-1.5">
          <Store className="w-4 h-4 text-[var(--brand-primary)]" />
          <span>{demoMode ? 'Demo Marketplace' : 'Nearby Shops'}</span>
        </h3>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDemoMode((prev) => !prev)}
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors ${
              demoMode
                ? 'bg-[#FF5722]/15 text-[#FF5722] border-[#FF5722]/30'
                : 'bg-[var(--bg-secondary)] text-[var(--text-muted)] border-[var(--border-line)] hover:text-[var(--text-main)]'
            }`}
            title="Switch between live local stores and WYNKIE Demo Marketplace"
          >
            {demoMode ? 'DEMO ON' : 'Demo'}
          </button>
          <button
            type="button"
            onClick={() => navigate('/search')}
            className="text-[11px] font-semibold text-[var(--brand-primary)] cursor-pointer hover:underline"
          >
            View all
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((idx) => (
            <div key={idx} className="flex items-center gap-2.5 p-2 animate-pulse">
              <div className="w-9 h-9 rounded-xl bg-[var(--bg-secondary)] shrink-0" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3 bg-[var(--bg-secondary)] rounded w-2/3" />
                <div className="h-2.5 bg-[var(--bg-secondary)] rounded w-1/2" />
              </div>
            </div>
          ))}
        </div>
      ) : shops.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)] text-center py-4">
          No local stores found in your area yet.
        </p>
      ) : (
        <div className="space-y-3">
          {shops.map((shop) => {
            const hasOpenBranch =
              Array.isArray(shop.branches) && shop.branches.some((b) => b.isActive && !b.isTemporarilyClosed);
            const ratingVal =
              shop.rating != null && Number(shop.rating) > 0 ? Number(shop.rating) : null;

            return (
              <div
                key={shop.id}
                onClick={() => onSelectVendor?.(shop.id, shop.tradeName)}
                className="flex items-center justify-between p-2 rounded-xl hover:bg-[var(--bg-secondary)] transition-colors group cursor-pointer gap-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl overflow-hidden bg-[var(--bg-secondary)] shrink-0">
                    <SafeImage
                      src={shop.logoUrl || null}
                      alt={shop.tradeName}
                      placeholderType="store"
                      className="w-full h-full object-cover"
                      iconClassName="w-4 h-4"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h4 className="font-semibold text-xs text-[var(--text-main)] group-hover:text-[var(--brand-primary)] transition-colors line-clamp-1">
                        {shop.tradeName}
                      </h4>
                      {(shop.isDemo || String(shop.slug || '').startsWith('wynkie-demo-')) && (
                        <span className="shrink-0 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold bg-[#FF5722]/15 text-[#FF5722] border border-[#FF5722]/25">
                          DEMO
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)] truncate">
                      <span className="truncate">{shop.businessType || 'Local Store'}</span>
                      {shop.city && (
                        <>
                          <span>·</span>
                          <span className="flex items-center gap-0.5 shrink-0">
                            <MapPin className="w-2.5 h-2.5" />
                            {shop.city}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  {ratingVal !== null && (
                    <div className="flex items-center justify-end gap-1 text-[11px] font-semibold text-[var(--text-main)]">
                      <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                      <span>{ratingVal.toFixed(1)}</span>
                    </div>
                  )}
                  <span
                    className={`text-[9px] font-semibold block ${
                      hasOpenBranch ? 'text-emerald-600' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {hasOpenBranch ? 'Open' : `${shop.listingsCount ?? 0} items`}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

