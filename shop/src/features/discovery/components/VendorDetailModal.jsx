import React, { useState } from 'react';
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
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

export const VendorDetailModal = ({
  vendorId,
  vendorName = 'Neighborhood Merchant',
  onClose,
  onSelectProduct,
}) => {
  const navigate = useNavigate();
  const [isFollowing, setIsFollowing] = useState(false);
  const [activeTab, setActiveTab] = useState('ITEMS');

  if (!vendorId) return null;

  // Curated demo catalog for the selected vendor
  const sampleItems = [
    {
      id: `${vendorId}-item-1`,
      title: 'Full Cream Fresh Milk (1L)',
      slug: 'full-cream-fresh-milk',
      listingStatus: 'ACTIVE',
      price: 68,
      mrp: 72,
      discountPercent: 5,
      thumbnailUrl: 'https://images.unsplash.com/photo-1550583724-b2692b85b150?w=400&auto=format&fit=crop&q=80',
    },
    {
      id: `${vendorId}-item-2`,
      title: 'Organic Cow Ghee (500ml)',
      slug: 'organic-cow-ghee',
      listingStatus: 'ACTIVE',
      price: 499,
      mrp: 580,
      discountPercent: 14,
      thumbnailUrl: 'https://images.unsplash.com/photo-1589927986089-35812388d1f4?w=400&auto=format&fit=crop&q=80',
    },
    {
      id: `${vendorId}-item-3`,
      title: 'Fresh Paneer (200g Vacuum Pack)',
      slug: 'fresh-paneer',
      listingStatus: 'ACTIVE',
      price: 95,
      mrp: 110,
      discountPercent: 13,
      thumbnailUrl: 'https://images.unsplash.com/photo-1631452180519-c014fe946bc7?w=400&auto=format&fit=crop&q=80',
    },
    {
      id: `${vendorId}-item-4`,
      title: 'Brown Bread Loaf (400g)',
      slug: 'brown-bread-loaf',
      listingStatus: 'ACTIVE',
      price: 50,
      mrp: 55,
      discountPercent: 9,
      thumbnailUrl: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?w=400&auto=format&fit=crop&q=80',
    },
  ];

  const handleMessage = () => {
    onClose();
    navigate(`/messages?vendorId=${encodeURIComponent(vendorId)}`);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="vendor-detail-title"
    >
      <div
        className="relative w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 flex flex-col my-auto max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Banner with Cover Artwork */}
        <div className="relative h-32 sm:h-40 bg-gradient-to-r from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D] p-4 flex flex-col justify-between">
          <button
            onClick={onClose}
            className="self-end p-2 rounded-full bg-black/40 hover:bg-black/60 text-white transition-colors"
            aria-label="Close storefront"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-1.5 text-white/90 text-xs font-semibold">
            <span className="px-2 py-0.5 rounded-full bg-white/20 backdrop-blur-md">
              Open Now · Fast Delivery
            </span>
          </div>
        </div>

        {/* Storefront Identity & Actions */}
        <div className="px-5 sm:px-6 pt-3 pb-4 border-b border-[var(--border-line)] space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-4 -mt-12 sm:-mt-14">
            <div className="flex items-end gap-3.5">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-[var(--bg-card)] border-4 border-[var(--bg-card)] shadow-lg overflow-hidden flex items-center justify-center text-[var(--brand-primary)]">
                <Store className="w-10 h-10" />
              </div>
              <div className="space-y-1">
                <h2
                  id="vendor-detail-title"
                  className="font-display font-bold text-xl sm:text-2xl text-[var(--text-main)]"
                >
                  {vendorName}
                </h2>
                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                  <span className="flex items-center gap-1 text-amber-500 font-semibold">
                    <Star className="w-3.5 h-3.5 fill-amber-500" />
                    4.8
                  </span>
                  <span>·</span>
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    0.6 km (Indirapuram)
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
                    : 'bg-[var(--brand-primary)] text-white hover:opacity-95 shadow-sm'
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
                className="p-2 rounded-full border border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-main)] hover:bg-[var(--bg-card)]"
                title="Direct Message Store"
              >
                <MessageSquare className="w-4 h-4 text-[var(--brand-primary)]" />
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
            All Products ({sampleItems.length})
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
            <div className="grid grid-cols-2 gap-3.5 sm:gap-4">
              {sampleItems.map((item) => (
                <div
                  key={item.id}
                  onClick={() => onSelectProduct && onSelectProduct(item)}
                  className="p-3 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] hover:border-[var(--brand-primary)] transition-all cursor-pointer flex flex-col justify-between space-y-2"
                >
                  <div className="aspect-[4/3] rounded-xl overflow-hidden bg-[var(--bg-card)]">
                    <img
                      src={item.thumbnailUrl}
                      alt={item.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div>
                    <h4 className="font-semibold text-xs text-[var(--text-main)] line-clamp-2">
                      {item.title}
                    </h4>
                    <div className="flex items-baseline gap-1.5 mt-1">
                      <span className="font-display font-bold text-sm text-[var(--text-main)]">
                        ₹{item.price}
                      </span>
                      {item.mrp && (
                        <span className="text-[10px] text-[var(--text-muted)] line-through">
                          ₹{item.mrp}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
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

