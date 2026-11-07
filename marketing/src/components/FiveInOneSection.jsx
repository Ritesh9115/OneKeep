import React from 'react';
import { ShoppingBag, UtensilsCrossed, CalendarCheck, KeyRound, Truck, ArrowRight } from 'lucide-react';

export const FiveInOneSection = () => {
  const verticals = [
    {
      id: 'shop',
      title: 'Shop',
      category: 'Retail & Essentials',
      desc: 'Electronics, clothing, pharmacy, pet supplies, stationery, and daily home essentials from your neighborhood stores.',
      icon: ShoppingBag,
      gradient: 'from-orange-500 to-amber-500',
      sample: 'AirPods case, HDMI cable, vitamins, grocery bundles',
    },
    {
      id: 'eat',
      title: 'Eat',
      category: 'Food & Cafes',
      desc: 'Freshly prepared dishes, neighborhood bakeries, artisan coffee, and authentic local street food joints delivered hot.',
      icon: UtensilsCrossed,
      gradient: 'from-rose-500 to-orange-500',
      sample: 'Artisanal sourdough, tandoori momos, filter coffee, biryani',
    },
    {
      id: 'book',
      title: 'Book',
      category: 'Local Services',
      desc: 'Verified electricians, plumbers, home cleaning professionals, appliance mechanics, and salon experts on demand.',
      icon: CalendarCheck,
      gradient: 'from-blue-500 to-indigo-500',
      sample: 'Emergency plumbing, AC servicing, at-home salon',
    },
    {
      id: 'rent',
      title: 'Rent',
      category: 'Equipment & Fashion',
      desc: 'Rent DSLRs, power tools, party speakers, ethnic outfits, and camping equipment without high upfront buying costs.',
      icon: KeyRound,
      gradient: 'from-emerald-500 to-teal-500',
      sample: 'Sony FX3 camera, JBL PartyBox, designer sherwani',
    },
    {
      id: 'deliver',
      title: 'Deliver',
      category: 'Hyperlocal Courier',
      desc: 'Fast 30-minute doorstep courier for peer-to-peer parcel delivery, forgotten keys, or document handovers.',
      icon: Truck,
      gradient: 'from-amber-500 to-yellow-500',
      sample: 'Forgotten keys, office lunchbox, urgent documents',
    },
  ];

  return (
    <section id="five-in-one" className="py-20 bg-[var(--bg-secondary)] border-t border-[var(--border-line)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--brand-primary)]">
            Section 02 · Integrated Verticals
          </span>
          <h2 className="text-3xl sm:text-4xl font-display font-extrabold text-[var(--text-main)]">
            Five-in-One Local Experience
          </h2>
          <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
            Why install five separate apps for food, shopping, rentals, handyman services, and courier? WYNKIE powers all five with one neighborhood search and one wallet.
          </p>
        </div>

        <div className="mt-14 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {verticals.map((v) => {
            const Icon = v.icon;
            return (
              <div
                key={v.id}
                className="relative p-6 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] flex flex-col justify-between hover:border-[var(--brand-primary)]/40 transition-all hover:shadow-lg wynkie-card-shadow"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <div className={`w-12 h-12 rounded-2xl bg-gradient-to-br ${v.gradient} text-white flex items-center justify-center shadow-md`}>
                      <Icon className="w-6 h-6" />
                    </div>
                    <span className="text-[11px] font-bold text-[var(--text-muted)] bg-[var(--bg-secondary)] px-3 py-1 rounded-full">
                      {v.category}
                    </span>
                  </div>

                  <h3 className="text-xl font-display font-bold text-[var(--text-main)] mb-2">
                    {v.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed mb-4">
                    {v.desc}
                  </p>
                </div>

                <div className="pt-4 border-t border-[var(--border-line)] flex items-center justify-between text-xs">
                  <span className="text-[11px] text-[var(--text-muted)] truncate max-w-[200px]">
                    e.g. {v.sample}
                  </span>
                  <a
                    href={`${import.meta.env.VITE_SHOP_URL || 'https://shop.wynkie.in'}/search?category=${v.id}`}
                    className="font-bold text-[var(--brand-primary)] hover:underline inline-flex items-center gap-1 flex-shrink-0"
                  >
                    <span>Browse</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};

