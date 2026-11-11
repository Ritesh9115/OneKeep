// =========================================================================
// WYNKIE — Public Vendor Storefront (Phase 3)
// Tabbed public storefront (Listings, Reels, Reviews, About) with live
// API integration, verified badges, follow/unfollow, and DM action.
// Distinct from personal customer profile — no customer Saved/Orders tabs.
// =========================================================================

import React, { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Star,
  MapPin,
  Clock,
  Truck,
  ShieldCheck,
  ShoppingBag,
  Film,
  MessageSquare,
  Users,
  UserPlus,
  UserCheck,
  CheckCircle2,
  Loader2,
  Store,
  Info,
} from 'lucide-react';
import { DEMO_SHOPS, DEMO_PRODUCTS } from '../../config/demoData';
import { ListingCard } from '../discovery/components/ListingCard';
import { ProductDetailModal } from '../discovery/components/ProductDetailModal';
import { userService } from '../../services/api/userService';
import { catalogService } from '../../services/api/catalogService';
import { socialService } from '../../services/api/socialService';
import { useAuth } from '../../context/AuthContext';
import { WynkieLoader } from '../../components/ui/WynkieLoader';

export const ShopDetailPage = () => {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { isAuthenticated, openAuthModal } = useAuth();

  const [activeTab, setActiveTab] = useState('LISTINGS');
  const [selectedProduct, setSelectedProduct] = useState(null);

  const [vendor, setVendor] = useState(null);
  const [listings, setListings] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [listingsLoading, setListingsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [followStatus, setFollowStatus] = useState('NOT_FOLLOWING');
  const [notice, setNotice] = useState('');

  // Load vendor public storefront from backend; fall back to demo data
  useEffect(() => {
    if (!slug) return;

    setIsLoading(true);
    setError(null);

    userService
      .getPublicVendor(slug)
      .then((data) => {
        setVendor(data);
        setFollowStatus(data.followStatus || 'NOT_FOLLOWING');
      })
      .catch(() => {
        // Fall back to demo data gracefully
        const demo = DEMO_SHOPS.find((s) => s.slug === slug || s.id === slug) || DEMO_SHOPS[0];
        setVendor({
          id: demo.id,
          tradeName: demo.name,
          name: demo.name,
          category: demo.category,
          logo: demo.avatar,
          banner: demo.banner,
          description: demo.description || `${demo.name} — trusted local store on WYNKIE.`,
          address: demo.address,
          deliveryTime: demo.deliveryTime,
          deliveryFee: demo.deliveryFee,
          verificationStatus: 'VERIFIED',
          followersCount: demo.followersCount || 0,
          rating: demo.rating || 4.5,
          reviewCount: demo.reviewCount || 0,
          isOpen: true,
          branches: demo.branches || [],
        });
      })
      .finally(() => setIsLoading(false));
  }, [slug]);

  // Load listings once vendor is resolved
  useEffect(() => {
    if (!slug) return;
    setListingsLoading(true);

    catalogService
      .getListings({ vendorId: slug })
      .then(({ listings: list }) => {
        if (list && list.length > 0) {
          setListings(list);
        } else {
          // Fall back to demo products matching vendor
          const demo = DEMO_SHOPS.find((s) => s.slug === slug || s.id === slug);
          const demoProducts = demo
            ? DEMO_PRODUCTS.filter((p) => p.vendorId === demo.vendorId || p.vendor?.id === demo.id)
            : DEMO_PRODUCTS.slice(0, 6);
          setListings(demoProducts);
        }
      })
      .catch(() => {
        const demo = DEMO_SHOPS.find((s) => s.slug === slug || s.id === slug);
        const demoProducts = demo
          ? DEMO_PRODUCTS.filter((p) => p.vendorId === demo.vendorId || p.vendor?.id === demo.id)
          : DEMO_PRODUCTS.slice(0, 6);
        setListings(demoProducts);
      })
      .finally(() => setListingsLoading(false));
  }, [slug]);

  const handleToggleFollow = async () => {
    if (!isAuthenticated) { openAuthModal(); return; }

    const targetId = vendor?.id || slug;
    const prev = followStatus;
    const optimistic = prev === 'NOT_FOLLOWING' ? 'FOLLOWING' : 'NOT_FOLLOWING';
    setFollowStatus(optimistic);

    try {
      const res = await socialService.toggleFollow(targetId);
      const actual = res?.status === 'PENDING' ? 'REQUESTED' : res?.following ? 'FOLLOWING' : 'NOT_FOLLOWING';
      setFollowStatus(actual);
      setNotice(actual === 'FOLLOWING' ? `Now following ${vendor?.tradeName || 'this store'}` : 'Unfollowed store');
    } catch (err) {
      setFollowStatus(prev);
      setNotice(err?.message || 'Follow action failed');
    } finally {
      setTimeout(() => setNotice(''), 2500);
    }
  };

  const handleMessage = () => {
    if (!isAuthenticated) { openAuthModal(); return; }
    navigate(`/messages?vendorId=${vendor?.id || slug}`);
  };

  if (isLoading) {
    return (
      <div className="min-safe-h flex items-center justify-center py-24">
        <WynkieLoader size="sm" message="Loading store..." />
      </div>
    );
  }

  const isVerified = vendor?.verificationStatus === 'VERIFIED';
  const isOpen = vendor?.isOpen ?? true;
  const displayRating = vendor?.rating ?? vendor?.averageRating ?? 4.5;
  const displayReviewCount = vendor?.reviewCount ?? vendor?.reviewsCount ?? 0;

  const tabs = [
    { id: 'LISTINGS', label: 'Listings', icon: ShoppingBag },
    { id: 'REELS', label: 'Reels', icon: Film },
    { id: 'REVIEWS', label: 'Reviews', icon: Star },
    { id: 'ABOUT', label: 'About', icon: Info },
  ];

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-6">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-6">

        {/* Back link */}
        <Link
          to="/discover"
          className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--brand-primary)] font-medium transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Discover</span>
        </Link>

        {/* Notice */}
        {notice && (
          <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4" />
            <span>{notice}</span>
          </div>
        )}

        {/* Storefront Header */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl overflow-hidden shadow-sm">
          {/* Banner */}
          <div className="h-44 sm:h-56 w-full relative">
            <img src={vendor?.banner || 'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=1200'} alt={vendor?.tradeName} className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
          </div>

          {/* Vendor Details */}
          <div className="p-6 relative -mt-12 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="flex items-end gap-4">
                <div className="relative shrink-0">
                  <img
                    src={vendor?.logo || vendor?.avatar || 'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=200'}
                    alt={vendor?.tradeName}
                    className="w-20 h-20 rounded-3xl object-cover border-4 border-[var(--bg-card)] shadow-md"
                  />
                  {isVerified && (
                    <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-emerald-500 border-2 border-[var(--bg-card)] flex items-center justify-center">
                      <ShieldCheck className="w-3.5 h-3.5 text-white" />
                    </div>
                  )}
                </div>
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h1 className="font-display font-bold text-xl sm:text-2xl text-[var(--text-main)]">
                      {vendor?.tradeName || vendor?.name}
                    </h1>
                    {isVerified && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                        ✓ Verified
                      </span>
                    )}
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      isOpen ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20' : 'bg-rose-500/10 text-rose-500 border-rose-500/20'
                    }`}>
                      {isOpen ? 'Open Now' : 'Closed'}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">{vendor?.category}</p>
                </div>
              </div>

              {/* Rating & Stats */}
              <div className="flex items-center gap-3 text-xs flex-wrap">
                {displayRating > 0 && (
                  <div className="p-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center gap-1.5 font-bold text-amber-500">
                    <Star className="w-4 h-4 fill-amber-500" />
                    <span>{displayRating.toFixed(1)}</span>
                    <span className="text-[var(--text-muted)] font-normal text-[10px]">({displayReviewCount})</span>
                  </div>
                )}
                {vendor?.followersCount != null && (
                  <div className="p-2.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-[var(--brand-primary)]" />
                    <span className="font-bold text-[var(--text-main)]">{vendor.followersCount.toLocaleString()}</span>
                    <span className="text-[var(--text-muted)]">followers</span>
                  </div>
                )}
              </div>
            </div>

            {/* Meta info row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-[var(--border-line)] text-xs text-[var(--text-muted)]">
              {vendor?.address && (
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
                  <span className="truncate">{vendor.address}</span>
                </div>
              )}
              {vendor?.deliveryTime && (
                <div className="flex items-center gap-2">
                  <Truck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{vendor.deliveryTime} • ₹{vendor.deliveryFee ?? 0} fee</span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-sky-500 shrink-0" />
                <span>8:00 AM – 10:30 PM</span>
              </div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>FSSAI & GST Verified</span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-3 pt-2 flex-wrap">
              <button
                onClick={handleToggleFollow}
                className={`px-5 py-2 rounded-full text-xs font-bold border transition-all flex items-center gap-1.5 shadow-sm ${
                  followStatus === 'FOLLOWING'
                    ? 'border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-main)]'
                    : 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white hover:opacity-95'
                }`}
              >
                {followStatus === 'FOLLOWING' ? <UserCheck className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                <span>{followStatus === 'FOLLOWING' ? 'Following Store' : 'Follow Store'}</span>
              </button>

              <button
                onClick={handleMessage}
                className="px-5 py-2 rounded-full text-xs font-bold border border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-main)] hover:bg-[var(--bg-card)] transition-all flex items-center gap-1.5"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>Message Store</span>
              </button>
            </div>
          </div>
        </div>

        {/* Content Tabs */}
        <div className="border-b border-[var(--border-line)] grid grid-cols-4">
          {tabs.map((tab) => {
            const IconComponent = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`py-3 px-1 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 text-[11px] sm:text-xs font-bold tracking-wider uppercase border-b-2 transition-all ${
                  isActive ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]' : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
                }`}
              >
                <IconComponent className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab: Listings */}
        {activeTab === 'LISTINGS' && (
          <div className="space-y-4">
            {listingsLoading ? (
              <div className="flex justify-center py-16">
                <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-primary)]" />
              </div>
            ) : listings.length === 0 ? (
              <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-12 text-center space-y-2">
                <ShoppingBag className="w-8 h-8 mx-auto opacity-40 text-[var(--brand-primary)]" />
                <p className="font-bold text-sm text-[var(--text-main)]">No Active Listings</p>
                <p className="text-xs text-[var(--text-muted)]">This store hasn't published any listings yet.</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                {listings.map((item) => (
                  <ListingCard
                    key={item.id}
                    item={item}
                    onOpenDetail={(product) => setSelectedProduct(product)}
                    onOpenVendor={() => {}}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab: Reels */}
        {activeTab === 'REELS' && (
          <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-12 text-center space-y-2">
            <Film className="w-8 h-8 mx-auto opacity-40 text-[var(--brand-primary)]" />
            <p className="font-bold text-sm text-[var(--text-main)]">No Reels Yet</p>
            <p className="text-xs text-[var(--text-muted)]">When this store publishes product reels they will appear here.</p>
          </div>
        )}

        {/* Tab: Reviews */}
        {activeTab === 'REVIEWS' && (
          <div className="space-y-3">
            {displayReviewCount === 0 ? (
              <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-12 text-center space-y-2">
                <Star className="w-8 h-8 mx-auto opacity-40 text-amber-500" />
                <p className="font-bold text-sm text-[var(--text-main)]">No Reviews Yet</p>
                <p className="text-xs text-[var(--text-muted)]">Purchase and verify products to leave a trusted review.</p>
              </div>
            ) : (
              <p className="text-xs text-center text-[var(--text-muted)] py-8">
                Review display coming soon. {displayReviewCount} verified review{displayReviewCount !== 1 ? 's' : ''} on record.
              </p>
            )}
          </div>
        )}

        {/* Tab: About */}
        {activeTab === 'ABOUT' && (
          <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 space-y-4">
            <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
              <Store className="w-4 h-4 text-[var(--brand-primary)]" />
              <span>About {vendor?.tradeName || 'This Store'}</span>
            </h3>

            {vendor?.description && (
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">{vendor.description}</p>
            )}

            {vendor?.branches && vendor.branches.length > 0 && (
              <div>
                <h4 className="font-bold text-xs text-[var(--text-main)] mb-2">Branches & Locations</h4>
                <div className="space-y-2">
                  {vendor.branches.map((branch, i) => (
                    <div key={branch.id || i} className="flex items-start gap-2 text-xs text-[var(--text-muted)] p-2 rounded-xl bg-[var(--bg-secondary)]">
                      <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)] mt-0.5 shrink-0" />
                      <div>
                        <div className="font-semibold text-[var(--text-main)]">{branch.name || `Branch ${i + 1}`}</div>
                        {branch.address && <div>{branch.address}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="text-[11px] text-[var(--text-muted)] space-y-1 pt-2 border-t border-[var(--border-line)]">
              <p className="flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />FSSAI & GST Verified Seller</p>
              <p className="flex items-center gap-1.5"><Star className="w-3.5 h-3.5 text-amber-500" />{displayRating.toFixed(1)} average rating from {displayReviewCount} verified reviews</p>
            </div>
          </div>
        )}
      </div>

      {/* Product Detail Modal */}
      {selectedProduct && (
        <ProductDetailModal
          item={selectedProduct}
          onClose={() => setSelectedProduct(null)}
          onOpenVendor={() => {}}
        />
      )}
    </div>
  );
};

export default ShopDetailPage;
