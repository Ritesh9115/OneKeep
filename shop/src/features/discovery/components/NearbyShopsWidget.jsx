import React from 'react';
import { Store, Star, MapPin } from 'lucide-react';

const NEARBY_SHOPS = [
  {
    id: 'shop-1',
    name: 'Sharma Kirana Store',
    category: 'Groceries & Dairy',
    rating: 4.8,
    distance: '0.4 km',
    isOpen: true,
    avatar: 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=100&auto=format&fit=crop&q=80',
  },
  {
    id: 'shop-2',
    name: 'FixIt Mobile Clinic',
    category: 'Repairs & Accessories',
    rating: 4.7,
    distance: '0.6 km',
    isOpen: true,
    avatar: 'https://images.unsplash.com/photo-1581092160607-ee22621dd758?w=100&auto=format&fit=crop&q=80',
  },
  {
    id: 'shop-3',
    name: 'Cake Corner',
    category: 'Fresh Bakery & Desserts',
    rating: 4.9,
    distance: '0.8 km',
    isOpen: true,
    avatar: 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=100&auto=format&fit=crop&q=80',
  },
  {
    id: 'shop-4',
    name: 'LensRent Camera Hub',
    category: 'Camera & Gear Rentals',
    rating: 4.6,
    distance: '1.2 km',
    isOpen: false,
    avatar: 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=100&auto=format&fit=crop&q=80',
  },
];

export const NearbyShopsWidget = ({ onSelectVendor }) => {
  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-2xl p-4 space-y-4 shadow-sm">
      <div className="flex items-center justify-between pb-2 border-b border-[var(--border-line)]">
        <h3 className="font-display font-bold text-sm text-[var(--text-main)] flex items-center gap-1.5">
          <Store className="w-4 h-4 text-[var(--brand-primary)]" />
          <span>Nearby Shops</span>
        </h3>
        <span className="text-[11px] font-semibold text-[var(--brand-primary)] cursor-pointer hover:underline">
          View all
        </span>
      </div>

      <div className="space-y-3">
        {NEARBY_SHOPS.map((shop) => (
          <div
            key={shop.id}
            onClick={() => onSelectVendor?.(shop.id, shop.name)}
            className="flex items-center justify-between p-2 rounded-xl hover:bg-[var(--bg-secondary)] transition-colors group cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <img
                src={shop.avatar}
                alt={shop.name}
                className="w-9 h-9 rounded-xl object-cover bg-[var(--bg-secondary)]"
              />
              <div>
                <h4 className="font-semibold text-xs text-[var(--text-main)] group-hover:text-[var(--brand-primary)] transition-colors line-clamp-1">
                  {shop.name}
                </h4>
                <div className="flex items-center gap-1.5 text-[10px] text-[var(--text-muted)]">
                  <span>{shop.category}</span>
                  <span>·</span>
                  <span className="flex items-center gap-0.5">
                    <MapPin className="w-2.5 h-2.5" />
                    {shop.distance}
                  </span>
                </div>
              </div>
            </div>

            <div className="text-right shrink-0">
              <div className="flex items-center justify-end gap-1 text-[11px] font-semibold text-[var(--text-main)]">
                <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                <span>{shop.rating}</span>
              </div>
              <span
                className={`text-[9px] font-semibold block ${
                  shop.isOpen ? 'text-emerald-600' : 'text-[var(--text-muted)]'
                }`}
              >
                {shop.isOpen ? 'Open' : 'Closed'}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

