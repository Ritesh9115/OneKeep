import React from 'react';
import { Compass, ShoppingBag, Film, Sparkles, MessageCircle, Truck } from 'lucide-react';

export const WhatIsWynkie = () => {
  const pillars = [
    {
      icon: Compass,
      title: 'Local Discovery',
      desc: 'Find any product or service across neighbourhood shops within minutes, not days.',
    },
    {
      icon: Film,
      title: 'Social Video & Reels',
      desc: 'Experience real products through short creator videos with instant floating cart checkout.',
    },
    {
      icon: ShoppingBag,
      title: 'Unified Multi-Vendor Cart',
      desc: 'Order groceries from Sharma Kirana and electronics from Indirapuram Store in one single basket.',
    },
    {
      icon: Sparkles,
      title: 'Natural AI Search',
      desc: 'Type or speak naturally like "iPhone 15 cover under ₹500" and get exact neighbourhood shelf matches.',
    },
    {
      icon: MessageCircle,
      title: 'Direct Shop DMs',
      desc: 'Chat directly with merchant owners to check custom requests, availability, or delivery questions.',
    },
    {
      icon: Truck,
      title: 'Hyperlocal 3PL Fulfillment',
      desc: 'Automated rider dispatch bringing orders from neighborhood shelves to your door in 30 minutes.',
    },
  ];

  return (
    <section id="what-is-wynkie" className="py-20 bg-[var(--bg-main)] border-t border-[var(--border-line)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--brand-primary)]">
            Section 01 · Ecosystem
          </span>
          <h2 className="text-3xl sm:text-4xl font-display font-extrabold text-[var(--text-main)]">
            What is WYNKIE?
          </h2>
          <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
            WYNKIE is the first hyperlocal social-commerce ecosystem that brings together Blinkit-speed neighbourhood delivery, Instagram-style social video discovery, and AI natural-language search into one cohesive everyday platform.
          </p>
        </div>

        <div className="mt-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {pillars.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={idx}
                className="p-6 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-line)] hover:border-[var(--brand-primary)]/40 transition-all hover:shadow-md wynkie-card-shadow group"
              >
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-[#FF5A1F]/10 to-[#FF9A1F]/20 text-[var(--brand-primary)] flex items-center justify-center mb-4 group-hover:scale-105 transition-transform">
                  <Icon className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-bold text-[var(--text-main)] mb-2">
                  {item.title}
                </h3>
                <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                  {item.desc}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};

