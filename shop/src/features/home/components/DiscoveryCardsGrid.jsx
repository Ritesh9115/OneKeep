// =========================================================================
// WYNKIE — Four Large Discovery Cards Grid
// 2-column x 2-row substantial rectangular cards matching mobile reference sketch
// =========================================================================

import React from 'react';
import { useNavigate } from 'react-router-dom';
import { MapPin, Flame, Sparkles, BriefcaseBusiness, ChevronRight } from 'lucide-react';

export const DiscoveryCardsGrid = ({ onOpenLocationModal, className = '' }) => {
  const navigate = useNavigate();

  const cards = [
    {
      id: 'around-you',
      heading: 'Around You',
      description: 'Discover nearby shops and local finds.',
      icon: MapPin,
      badge: 'Local',
      accentColor: 'text-[#FF5A1F]',
      badgeBg: 'bg-[#FF5A1F]/10 text-[#FF5A1F] border-[#FF5A1F]/20',
      gradientGlow: 'hover:border-[#FF5A1F]/40 from-[#FF5A1F]/5 via-transparent to-transparent',
      onClick: () => {
        // Direct to location-guided discovery
        if (onOpenLocationModal) {
          onOpenLocationModal();
        } else {
          navigate('/discover?filter=nearby');
        }
      },
    },
    {
      id: 'trending-now',
      heading: 'Trending Now',
      description: "Explore what's popular on WYNKIE.",
      icon: Flame,
      badge: 'Hot',
      accentColor: 'text-[#FF9A1F]',
      badgeBg: 'bg-[#FF9A1F]/10 text-[#FF9A1F] border-[#FF9A1F]/20',
      gradientGlow: 'hover:border-[#FF9A1F]/40 from-[#FF9A1F]/5 via-transparent to-transparent',
      onClick: () => {
        navigate('/discover?filter=trending');
      },
    },
    {
      id: 'fresh-finds',
      heading: 'Fresh Finds',
      description: 'Discover new arrivals and interesting products.',
      icon: Sparkles,
      badge: 'New',
      accentColor: 'text-[#FFC83D]',
      badgeBg: 'bg-[#FFC83D]/15 text-amber-600 dark:text-amber-400 border-[#FFC83D]/30',
      gradientGlow: 'hover:border-[#FFC83D]/40 from-[#FFC83D]/5 via-transparent to-transparent',
      onClick: () => {
        navigate('/search?sort=newest');
      },
    },
    {
      id: 'services-rentals',
      heading: 'Services & Rentals',
      description: 'Find local services and things to rent.',
      icon: BriefcaseBusiness,
      badge: 'On-Demand',
      accentColor: 'text-indigo-500',
      badgeBg: 'bg-indigo-500/10 text-indigo-500 border-indigo-500/20',
      gradientGlow: 'hover:border-indigo-500/40 from-indigo-500/5 via-transparent to-transparent',
      onClick: () => {
        navigate('/discover?category=services');
      },
    },
  ];

  return (
    <section className={`w-full select-none ${className}`} aria-label="Quick Discovery Pillars">
      {/* 2-column x 2-row substantial grid on mobile, tablet & desktop */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        {cards.map((card) => {
          const IconComponent = card.icon;

          return (
            <button
              key={card.id}
              onClick={card.onClick}
              className={`group relative text-left p-3.5 sm:p-5 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] hover:shadow-md transition-all duration-200 flex flex-col justify-between overflow-hidden active:scale-98 bg-gradient-to-br ${card.gradientGlow}`}
              aria-label={`${card.heading}: ${card.description}`}
            >
              {/* Top row: Icon Badge & Subtle Directional Arrow */}
              <div className="flex items-center justify-between w-full mb-3 sm:mb-4">
                <div
                  className={`w-9 h-9 sm:w-11 sm:h-11 rounded-2xl flex items-center justify-center bg-[var(--bg-secondary)] border border-[var(--border-line)] transition-transform group-hover:scale-110 shadow-xs`}
                >
                  <IconComponent className={`w-4 h-4 sm:w-5 sm:h-5 ${card.accentColor}`} />
                </div>

                <div className="flex items-center gap-1.5">
                  <span
                    className={`hidden xs:inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase tracking-wider ${card.badgeBg}`}
                  >
                    {card.badge}
                  </span>
                  <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-full flex items-center justify-center text-[var(--text-muted)] group-hover:text-[var(--text-main)] group-hover:translate-x-0.5 transition-all">
                    <ChevronRight className="w-4 h-4" />
                  </div>
                </div>
              </div>

              {/* Bottom content: Heading & Description */}
              <div className="space-y-1 z-10">
                <h3 className="font-display font-bold text-sm sm:text-base text-[var(--text-main)] group-hover:text-[var(--brand-primary)] transition-colors leading-tight">
                  {card.heading}
                </h3>
                <p className="text-[11px] sm:text-xs text-[var(--text-muted)] line-clamp-2 leading-relaxed">
                  {card.description}
                </p>
              </div>

              {/* Subtle background decorative watermark icon */}
              <IconComponent
                className="absolute -right-3 -bottom-3 w-18 h-18 sm:w-22 sm:h-22 text-[var(--text-muted)] opacity-[0.04] dark:opacity-[0.03] pointer-events-none group-hover:scale-105 transition-transform"
                aria-hidden="true"
              />
            </button>
          );
        })}
      </div>
    </section>
  );
};

export default DiscoveryCardsGrid;
