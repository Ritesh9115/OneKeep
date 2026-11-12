import React, { useState, useEffect } from 'react';
import {
  X,
  MapPin,
  Star,
  Clock,
  ShieldCheck,
  Check,
  Users,
  MessageSquare,
  ShoppingBag,
  Loader2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { OverlayPortal } from '../../../components/ui/OverlayPortal';
import { messagingService } from '../../../services/api/messagingService';
import { catalogService } from '../../../services/api/catalogService';
import { userService } from '../../../services/api/userService';
import { socialService } from '../../../services/api/socialService';
import { SafeImage } from '../../../components/ui/ProductPlaceholder';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const VendorDetailModal = ({
  vendorId,
  vendorName = 'Neighborhood Merchant',
  isOpen = true,
  onClose,
  onSelectProduct,
}) => {
  const navigate = useNavigate();
  const { isAuthenticated, openAuthModal } = useAuth();
  const [vendor, setVendor] = useState(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [isFollowLoading, setIsFollowLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('ITEMS');
  const [items, setItems] = useState([]);
  const [isLoadingItems, setIsLoadingItems] = useState(true);
  const [isMessaging, setIsMessaging] = useState(false);

  const activeOpen = Boolean(vendorId) && isOpen !== false;
  const { zIndex } = useBodyScrollLock(activeOpen, onClose);

  // Fetch authoritative storefront profile + active listings for this merchant
  useEffect(() => {
    if (!activeOpen || !vendorId) return;
    let mounted = true;
    setIsLoadingItems(true);
    setVendor(null);

    Promise.allSettled([
      userService.getPublicVendor(vendorId),
      catalogService.getListings({ vendorId, limit: 30 }),
    ]).then(([vendorRes, listingsRes]) => {
      if (!mounted) return;
      if (vendorRes.status === 'fulfilled' && vendorRes.value) {
        setVendor(vendorRes.value);
        setIsFollowing(Boolean(vendorRes.value.isFollowing));
      }
      if (listingsRes.status === 'fulfilled' && listingsRes.value) {
        setItems(listingsRes.value.listings || []);
      } else {
        setItems([]);
      }
      setIsLoadingItems(false);
    });

    return () => {
      mounted = false;
    };
  }, [activeOpen, vendorId]);

  if (!activeOpen) return null;

  const resolvedName = vendor?.tradeName || vendor?.name || vendorName;
  const resolvedLogo = vendor?.logoUrl || vendor?.logo || null;
  const resolvedRating =
    vendor?.rating != null && Number(vendor.rating) > 0 ? Number(vendor.rating) : null;
  const primaryBranch = Array.isArray(vendor?.branches) ? vendor.branches[0] : null;
  const branchLocation =
    [primaryBranch?.city, primaryBranch?.state].filter(Boolean).join(', ') ||
    primaryBranch?.addressLine1 ||
    null;
  const operatingHours = Array.isArray(primaryBranch?.operatingHours)
    ? primaryBranch.operatingHours
    : [];
  const isVerified = Boolean(vendor?.isVerified);

  const handleToggleFollow = async () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }
    if (isFollowLoading) return;
    const prev = isFollowing;
    setIsFollowing(!prev);
    setIsFollowLoading(true);
    try {
      const targetId = vendor?.id || vendorId;
      const res = await socialService.toggleFollow(targetId);
      if (res?.status) {
        setIsFollowing(res.status === 'FOLLOWING' || res.status === 'ACCEPTED');
      }
    } catch {
      setIsFollowing(prev);
    } finally {
      setIsFollowLoading(false);
    }
  };

  const handleMessage = async () => {
    const targetVendorId = vendor?.id || vendorId;
    if (!isAuthenticated) {
      onClose?.();
      navigate(`/messages?vendorId=${encodeURIComponent(targetVendorId)}`);
      return;
    }

    setIsMessaging(true);
    try {
      const conv = await messagingService.createConversation(targetVendorId, primaryBranch?.id);
      onClose?.();
      if (conv?.id) {
        navigate(`/messages/${conv.id}`);
      } else {
        navigate(`/messages?vendorId=${encodeURIComponent(targetVendorId)}`);
      }
    } catch {
      onClose?.();
      navigate(`/messages?vendorId=${encodeURIComponent(targetVendorId)}`);
    } finally {
      setIsMessaging(false);
    }
  };

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-hidden"
        style={{ zIndex }}
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-labelledby="vendor-detail-title"
        data-lenis-prevent
      >
        <div
          className="relative w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col my-auto max-h-[90dvh] overscroll-contain"
          onClick={(e) => e.stopPropagation()}
        >
        {/* Header Banner */}
        <div className="relative h-24 sm:h-28 bg-gradient-to-r from-[var(--bg-secondary)] via-[var(--bg-card)] to-[var(--bg-secondary)] border-b border-[var(--border-line)] p-4 flex flex-col justify-between shrink-0">
          {vendor?.bannerUrl && (
            <SafeImage
              src={vendor.bannerUrl}
              alt={`${resolvedName} banner`}
              placeholderType="store"
              className="absolute inset-0 w-full h-full object-cover opacity-30 pointer-events-none"
            />
          )}
          <div className="relative flex items-center justify-between w-full z-10">
            <span className="px-2.5 py-1 rounded-full bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] text-[11px] font-bold border border-[var(--brand-primary)]/20 backdrop-blur-xs">
              {isVerified ? 'Verified Neighborhood Store' : (vendor?.businessType || 'Neighborhood Store')}
            </span>

            <button
              onClick={onClose}
              className="p-2 rounded-full bg-[var(--bg-card)] hover:bg-[var(--bg-secondary)] text-[var(--text-main)] border border-[var(--border-line)] shadow-xs transition-colors"
              aria-label="Close storefront"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Storefront Identity & Actions */}
        <div className="px-5 sm:px-6 pt-3 pb-4 border-b border-[var(--border-line)] space-y-3 shrink-0">
          <div className="flex flex-wrap items-end justify-between gap-4 -mt-10 sm:-mt-12 relative z-10">
            <div className="flex items-end gap-3.5 min-w-0">
              <div className="w-18 h-18 sm:w-20 sm:h-20 rounded-2xl bg-[var(--bg-card)] border-4 border-[var(--bg-card)] shadow-lg overflow-hidden shrink-0">
                <SafeImage
                  src={resolvedLogo}
                  alt={resolvedName}
                  placeholderType="store"
                  className="w-full h-full object-cover"
                  iconClassName="w-8 h-8 text-[var(--brand-primary)]"
                />
              </div>
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2
                    id="vendor-detail-title"
                    className="font-display font-bold text-lg sm:text-xl text-[var(--text-main)] truncate"
                  >
                    {resolvedName}
                  </h2>
                  {isVerified && (
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" title="Verified Merchant" />
                  )}
                </div>
                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] flex-wrap">
                  {resolvedRating !== null && (
                    <>
                      <span className="flex items-center gap-1 text-amber-500 font-semibold">
                        <Star className="w-3.5 h-3.5 fill-amber-500" />
                        {resolvedRating.toFixed(1)}
                        {vendor?.reviewCount > 0 ? ` (${vendor.reviewCount})` : ''}
                      </span>
                      <span>·</span>
                    </>
                  )}
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {branchLocation || 'Local Store'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleToggleFollow}
                disabled={isFollowLoading}
                className={`px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all disabled:opacity-60 ${
                  isFollowing
                    ? 'border border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-main)]'
                    : 'bg-[var(--brand-primary)] text-white hover:opacity-95 shadow-xs'
                }`}
              >
                {isFollowing ? (
                  <>
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                    <span>Following</span>
                  </>
                ) : (
                  <>
                    <Users className="w-3.5 h-3.5" />
                    <span>Follow Store</span>
                  </>
                )}
              </button>

              <button
                onClick={handleMessage}
                disabled={isMessaging}
                className="px-3.5 py-2 rounded-full border border-[var(--border-line)] bg-[var(--bg-secondary)] hover:bg-[var(--bg-card)] text-[var(--text-main)] flex items-center gap-1.5 text-xs font-semibold transition-colors disabled:opacity-50"
                title="Message Merchant"
              >
                {isMessaging ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--brand-primary)]" />
                ) : (
                  <MessageSquare className="w-4 h-4 text-[var(--brand-primary)]" />
                )}
                <span>Message</span>
              </button>
            </div>
          </div>
        </div>

        {/* Store Tabs */}
        <div className="flex items-center gap-6 px-6 border-b border-[var(--border-line)] shrink-0">
          <button
            onClick={() => setActiveTab('ITEMS')}
            className={`py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors ${
              activeTab === 'ITEMS'
                ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            Store Products ({items.length})
          </button>
          <button
            onClick={() => setActiveTab('INFO')}
            className={`py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors ${
              activeTab === 'INFO'
                ? 'border-[var(--brand-primary)] text-[var(--brand-primary)]'
                : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`}
          >
            Store Information & Hours
          </button>
        </div>

        {/* Tab Content */}
        <div className="p-4 sm:p-6 overflow-y-auto overscroll-contain flex-1 space-y-4">
          {activeTab === 'ITEMS' ? (
            isLoadingItems ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-[var(--text-muted)] text-xs">
                <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-primary)]" />
                <span>Loading merchant products...</span>
              </div>
            ) : items.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <ShoppingBag className="w-10 h-10 text-[var(--text-muted)]/50 mx-auto" />
                <h4 className="text-sm font-bold text-[var(--text-main)]">No Products Listed Yet</h4>
                <p className="text-xs text-[var(--text-muted)] max-w-xs mx-auto">
                  This merchant has not published catalog products yet. Use the Message button above to inquire directly!
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                {items.map((item) => {
                  const title = item.title || item.name || 'Catalog Item';
                  const price = Number(item.price ?? item.minPrice ?? 0);
                  const thumb =
                    item.thumbnailUrl ||
                    item.imageUrl ||
                    item.images?.[0] ||
                    item.media?.[0]?.mediaAsset?.thumbnailUrl ||
                    item.media?.[0]?.mediaAsset?.url ||
                    null;

                  return (
                    <div
                      key={item.id}
                      onClick={() => onSelectProduct && onSelectProduct(item)}
                      className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] hover:border-[var(--brand-primary)]/40 transition-all cursor-pointer flex flex-col justify-between space-y-2 group select-none"
                    >
                      <div className="aspect-[4/3] rounded-xl overflow-hidden bg-[var(--bg-card)]">
                        <SafeImage
                          src={thumb}
                          alt={title}
                          placeholderType="product"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          iconClassName="w-6 h-6"
                          loading="lazy"
                        />
                      </div>
                      <div>
                        <h4 className="font-semibold text-xs text-[var(--text-main)] line-clamp-2">
                          {title}
                        </h4>
                        <div className="flex items-baseline gap-1.5 mt-1">
                          <span className="font-display font-bold text-sm text-[var(--text-main)]">
                            ₹{price.toLocaleString('en-IN')}
                          </span>
                          {item.mrp && Number(item.mrp) > price && (
                            <span className="text-[10px] text-[var(--text-muted)] line-through">
                              ₹{Number(item.mrp).toLocaleString('en-IN')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="space-y-4 text-xs sm:text-sm">
              <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-3">
                <div className="flex items-center gap-2 font-semibold text-[var(--text-main)]">
                  <Clock className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Operating Hours</span>
                </div>
                {operatingHours.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-[var(--text-muted)]">
                    {operatingHours.map((h) => (
                      <div key={h.id || h.dayOfWeek} className="flex justify-between gap-2 py-0.5">
                        <span className="font-medium text-[var(--text-main)]">
                          {DAY_NAMES[h.dayOfWeek] || `Day ${h.dayOfWeek}`}
                        </span>
                        <span>
                          {h.isClosed
                            ? 'Closed'
                            : h.openTime && h.closeTime
                            ? `${h.openTime} – ${h.closeTime}`
                            : 'Hours unset'}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-muted)]">
                    Hours not published by vendor yet.
                  </p>
                )}
              </div>

              <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-2">
                <div className="flex items-center gap-2 font-semibold text-[var(--text-main)]">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>Compliance & GST Registration</span>
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  {vendor?.legalName ? `${vendor.legalName} · ` : ''}
                  {isVerified ? 'Verified Storefront' : 'Merchant on WYNKIE'}
                  {vendor?.businessType ? ` · ${vendor.businessType}` : ''}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
      </div>
    </OverlayPortal>
  );
};

export default VendorDetailModal;
