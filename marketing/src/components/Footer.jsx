import React from 'react';
import { Logo } from './Logo';
import { ExternalLink, ShieldCheck, Heart } from 'lucide-react';

export const Footer = () => {
  const shopUrl = import.meta.env.VITE_SHOP_URL || 'https://shop.wynkie.in';

  return (
    <footer className="bg-[var(--bg-secondary)] border-t border-[var(--border-line)] text-xs text-[var(--text-muted)] py-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-8">
          {/* Brand Column */}
          <div className="col-span-2 space-y-4">
            <Logo size="md" />
            <p className="text-sm font-medium text-[var(--text-main)] max-w-sm">
              Your whole neighbourhood. One search.
            </p>
            <p className="text-xs leading-relaxed max-w-sm">
              Connecting local merchants, creators, and shoppers through AI discovery, 30-minute delivery, and digital pay on delivery.
            </p>
            <div className="pt-2 flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--bg-card)] border border-[var(--border-line)] text-[11px] font-semibold text-[var(--text-main)]">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                Network Active
              </span>
              <span className="text-[11px]">Indirapuram, NCR District</span>
            </div>
          </div>

          {/* Column 2: Platform */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-main)]">
              Platform
            </h4>
            <ul className="space-y-2">
              <li>
                <a href={shopUrl} className="hover:text-[var(--text-main)] transition-colors inline-flex items-center gap-1">
                  <span>Shop App</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </li>
              <li>
                <a href={`${shopUrl}/reels`} className="hover:text-[var(--text-main)] transition-colors">
                  Reels Feed
                </a>
              </li>
              <li>
                <a href={`${shopUrl}/search`} className="hover:text-[var(--text-main)] transition-colors">
                  AI Search
                </a>
              </li>
              <li>
                <a href={`${shopUrl}/cart`} className="hover:text-[var(--text-main)] transition-colors">
                  Multi-Vendor Cart
                </a>
              </li>
            </ul>
          </div>

          {/* Column 3: Verticals */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-main)]">
              5-in-1 Services
            </h4>
            <ul className="space-y-2">
              <li>
                <a href="#five-in-one" className="hover:text-[var(--text-main)] transition-colors">
                  Shop (Retail & Tech)
                </a>
              </li>
              <li>
                <a href="#five-in-one" className="hover:text-[var(--text-main)] transition-colors">
                  Eat (Restaurants & Food)
                </a>
              </li>
              <li>
                <a href="#five-in-one" className="hover:text-[var(--text-main)] transition-colors">
                  Book (Local Services)
                </a>
              </li>
              <li>
                <a href="#five-in-one" className="hover:text-[var(--text-main)] transition-colors">
                  Rent (Gear & Fashion)
                </a>
              </li>
              <li>
                <a href="#five-in-one" className="hover:text-[var(--text-main)] transition-colors">
                  Deliver (Hyperlocal Courier)
                </a>
              </li>
            </ul>
          </div>

          {/* Column 4: Businesses & Legal */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-main)]">
              Businesses & Legal
            </h4>
            <ul className="space-y-2">
              <li>
                <a href="#for-businesses" className="hover:text-[var(--text-main)] transition-colors">
                  Merchant Partner Hub
                </a>
              </li>
              <li>
                <a href={`${shopUrl}/signup?role=vendor`} className="hover:text-[var(--text-main)] transition-colors">
                  Register Store
                </a>
              </li>
              <li>
                <a href="#trust" className="hover:text-[var(--text-main)] transition-colors">
                  Digital POD Policy
                </a>
              </li>
              <li>
                <a href="#trust" className="hover:text-[var(--text-main)] transition-colors">
                  Privacy & Terms
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-8 border-t border-[var(--border-line)] flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px]">
          <p>© {new Date().getFullYear()} WYNKIE Technologies Private Limited. All rights reserved.</p>
          <div className="flex items-center gap-4">
            <span className="font-semibold text-[var(--text-main)]">wynkie.in (Marketing)</span>
            <span>·</span>
            <span className="font-semibold text-[var(--brand-primary)]">shop.wynkie.in (Application)</span>
          </div>
        </div>
      </div>
    </footer>
  );
};

