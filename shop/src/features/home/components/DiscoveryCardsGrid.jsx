// =========================================================================
// WYNKIE — Four Large Discovery Cards Grid
// 2-column x 2-row substantial rectangular cards matching mobile reference sketch
// =========================================================================

import React from 'react';
import { useNavigate } from 'react-router-dom';
import { MapPin, Flame, Sparkles, BriefcaseBusiness, ChevronRight } from 'lucide-react';
import { SafeImage } from '../../../components/ui/ProductPlaceholder';

export const DiscoveryCardsGrid = ({ onOpenLocationModal, className = '' }) => {
  const navigate = useNavigate();

  const cards = [
    {
      id: 'around-you',
      heading: 'Around You',
      description: 'Discover nearby shops and local finds.',
      image: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=600&q=80',
      icon: MapPin,
      badge: 'Local',
      accentColor: 'text-[#FF5A1F]',
      badgeBg: 'bg-[#FF5A1F]/15 text-[#FF5A1F] border-[#FF5A1F]/30',
      gradientGlow: 'hover:border-[#FF5A1F]/40 from-[#FF5A1F]/15 via-[#FF5A1F]/5 to-transparent',
      onClick: () => {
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
      image: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=600&q=80',
      icon: Flame,
      badge: 'Hot',
      accentColor: 'text-[#FF9A1F]',
      badgeBg: 'bg-[#FF9A1F]/15 text-[#FF9A1F] border-[#FF9A1F]/30',
      gradientGlow: 'hover:border-[#FF9A1F]/40 from-[#FF9A1F]/15 via-[#FF9A1F]/5 to-transparent',
      onClick: () => {
        navigate('/discover?filter=trending');
      },
    },
    {
      id: 'fresh-finds',
      heading: 'Fresh Finds',
      description: 'Discover new arrivals and interesting products.',
      image: 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=600&q=80',
      icon: Sparkles,
      badge: 'New',
      accentColor: 'text-[#FFC83D]',
      badgeBg: 'bg-[#FFC83D]/20 text-amber-500 dark:text-amber-300 border-[#FFC83D]/40',
      gradientGlow: 'hover:border-[#FFC83D]/40 from-[#FFC83D]/15 via-[#FFC83D]/5 to-transparent',
      onClick: () => {
        navigate('/search?sort=newest');
      },
    },
    {
      id: 'services-rentals',
      heading: 'Services & Rentals',
      description: 'Find local services and things to rent.',
      image: 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=600&q=80',
      icon: BriefcaseBusiness,
      badge: 'On-Demand',
      accentColor: 'text-indigo-400',
      badgeBg: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
      gradientGlow: 'hover:border-indigo-500/40 from-indigo-500/15 via-indigo-500/5 to-transparent',
      onClick: () => {
        navigate('/discover?category=services');
      },
    },
  ];

  return (
    <section className={`w-full select-none ${className}`} aria-label="Quick Discovery Pillars">
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
        {cards.map((card) => {
          const IconComponent = card.icon;

          return (
            <button
              key={card.id}
              onClick={card.onClick}
              className={`group relative text-left p-3 sm:p-4 rounded-2xl sm:rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] hover:shadow-lg transition-all duration-200 flex flex-col justify-between overflow-hidden active:scale-98 min-h-[105px] sm:min-h-[128px]`}
              aria-label={`${card.heading}: ${card.description}`}
            >
              {/* Authentic subtle background photography with scrim */}
              {card.image && (
                <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none">
                  <SafeImage
                    src={card.image}
                    alt={card.heading}
                    className="w-full h-full object-cover opacity-35 dark:opacity-45 group-hover:scale-105 group-hover:opacity-50 transition-all duration-500"
                    loading="lazy"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[var(--bg-card)] via-[var(--bg-card)]/80 to-transparent" />
                </div>
              )}

              {/* Subtle theme-aware radial ambient gradient */}
              <div
                className={`absolute inset-0 z-0 pointer-events-none bg-gradient-to-br ${card.gradientGlow} opacity-80 group-hover:opacity-100 transition-opacity`}
                aria-hidden="true"
              />

              {/* Top row: Icon Badge & Subtle Directional Arrow */}
              <div className="flex items-center justify-between w-full mb-1 sm:mb-2 relative z-10">
                <div
                  className={`w-7 h-7 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center bg-[var(--bg-secondary)]/90 backdrop-blur-sm border border-[var(--border-line)] transition-transform group-hover:scale-110 shadow-xs`}
                >
                  <IconComponent className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${card.accentColor}`} />
                </div>

                <div className="flex items-center gap-1.5">
                  <span
                    className={`hidden xs:inline-block px-1.5 py-0.5 rounded-full text-[9px] sm:text-[10px] font-extrabold border uppercase tracking-wider backdrop-blur-sm ${card.badgeBg}`}
                  >
                    {card.badge}
                  </span>
                  <div className="w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center text-[var(--text-muted)] group-hover:text-[var(--brand-primary)] group-hover:translate-x-0.5 transition-all">
                    <ChevronRight className="w-3.5 h-3.5" />
                  </div>
                </div>
              </div>

              {/* Bottom content: Heading & Description */}
              <div className="space-y-0.5 z-10 relative">
                <h3 className="font-display font-extrabold text-xs sm:text-sm text-[var(--text-main)] group-hover:text-[var(--brand-primary)] transition-colors leading-tight">
                  {card.heading}
                </h3>
                <p className="text-[10px] sm:text-xs text-[var(--text-muted)] line-clamp-1 leading-tight">
                  {card.description}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};

export default DiscoveryCardsGrid;
