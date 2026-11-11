import React, { useState, useEffect } from 'react';
import {
  X,
  Store,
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
import { messagingService } from '../../../services/api/messagingService';
import { catalogService } from '../../../services/api/catalogService';

export const VendorDetailModal = ({
  vendorId,
  vendorName = 'Neighborhood Merchant',
  onClose,
  onSelectProduct,
}) => {
  const navigate = useNavigate();
  const { isAuthenticated, openAuthModal } = useAuth();
  const [isFollowing, setIsFollowing] = useState(false);
  const [activeTab, setActiveTab] = useState('ITEMS');
  const [items, setItems] = useState([]);
  const [isLoadingItems, setIsLoadingItems] = useState(true);
  const [isMessaging, setIsMessaging] = useState(false);

  // Prevent background scroll and allow Escape key dismissal
  useEffect(() => {
    if (!vendorId) return;
    const orig = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = orig;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [vendorId, onClose]);

  // Fetch real listings for this specific merchant
  useEffect(() => {
    if (!vendorId) return;
    let mounted = true;
    setIsLoadingItems(true);

    catalogService
      .getListings({ vendorId, limit: 30 })
      .then((res) => {
        if (!mounted) return;
        const list = res?.listings || [];
        setItems(list);
        setIsLoadingItems(false);
      })
      .catch(() => {
        if (!mounted) return;
        setItems([]);
        setIsLoadingItems(false);
      });

    return () => {
      mounted = false;
    };
  }, [vendorId]);

  if (!vendorId) return null;

  const handleMessage = async () => {
    if (!isAuthenticated) {
      openAuthModal();
      return;
    }

    setIsMessaging(true);
    try {
      const conv = await messagingService.createConversation(vendorId);
      onClose();
      if (conv?.id) {
        navigate(`/messages/${conv.id}`);
      } else {
        navigate('/messages');
      }
    } catch {
      onClose();
      navigate('/messages');
    } finally {
      setIsMessaging(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="vendor-detail-title"
    >
      <div
        className="relative w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col my-auto max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Refined Warm Neutral Header Banner */}
        <div className="relative h-24 sm:h-28 bg-gradient-to-r from-[var(--bg-secondary)] via-[var(--bg-card)] to-[var(--bg-secondary)] border-b border-[var(--border-line)] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between w-full">
            <span className="px-2.5 py-1 rounded-full bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] text-[11px] font-bold border border-[var(--brand-primary)]/20">
              Verified Neighborhood Store · 15–20m Delivery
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
        <div className="px-5 sm:px-6 pt-3 pb-4 border-b border-[var(--border-line)] space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-4 -mt-10 sm:-mt-12">
            <div className="flex items-end gap-3.5">
              <div className="w-18 h-18 sm:w-20 sm:h-20 rounded-2xl bg-[var(--bg-card)] border-4 border-[var(--bg-card)] shadow-lg overflow-hidden flex items-center justify-center text-[var(--brand-primary)]">
                <Store className="w-9 h-9" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <h2
                    id="vendor-detail-title"
                    className="font-display font-bold text-lg sm:text-xl text-[var(--text-main)]"
                  >
                    {vendorName}
                  </h2>
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" title="Verified Merchant" />
                </div>
                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                  <span className="flex items-center gap-1 text-amber-500 font-semibold">
                    <Star className="w-3.5 h-3.5 fill-amber-500" />
                    4.8
                  </span>
                  <span>·</span>
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    Neighborhood Hub
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsFollowing((f) => !f)}
                className={`px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-1.5 transition-all ${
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
        <div className="flex items-center gap-6 px-6 border-b border-[var(--border-line)]">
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
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-4">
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
                  const price = item.price || item.minPrice || 0;
                  const thumb =
                    item.media?.[0]?.mediaAsset?.url ||
                    item.media?.[0]?.mediaAsset?.thumbnailUrl ||
                    item.thumbnailUrl ||
                    'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=300';

                  return (
                    <div
                      key={item.id}
                      onClick={() => onSelectProduct && onSelectProduct(item)}
                      className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] hover:border-[var(--brand-primary)]/40 transition-all cursor-pointer flex flex-col justify-between space-y-2 group select-none"
                    >
                      <div className="aspect-[4/3] rounded-xl overflow-hidden bg-[var(--bg-card)]">
                        <img
                          src={thumb}
                          alt={title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                          loading="lazy"
                        />
                      </div>
                      <div>
                        <h4 className="font-semibold text-xs text-[var(--text-main)] line-clamp-2">
                          {title}
                        </h4>
                        <div className="flex items-baseline gap-1.5 mt-1">
                          <span className="font-display font-bold text-sm text-[var(--text-main)]">
                            ₹{price}
                          </span>
                          {item.mrp && item.mrp > price && (
                            <span className="text-[10px] text-[var(--text-muted)] line-through">
                              ₹{item.mrp}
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
                <div className="grid grid-cols-2 gap-2 text-xs text-[var(--text-muted)]">
                  <div>Monday - Saturday: 7:00 AM - 10:30 PM</div>
                  <div>Sunday: 8:00 AM - 10:00 PM</div>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-3">
                <div className="flex items-center gap-2 font-semibold text-[var(--text-main)]">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>Compliance & GST Registration</span>
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  Verified Local Merchant · GST Registered · Health & Safety Inspected
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default VendorDetailModal;
