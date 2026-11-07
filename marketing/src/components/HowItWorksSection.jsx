import React from 'react';
import { Search, Film, ShoppingBag, QrCode } from 'lucide-react';

export const HowItWorksSection = () => {
  const steps = [
    {
      step: '01',
      icon: Search,
      title: 'Search or Discover',
      desc: 'Type naturally with AI search, browse reels, or inspect verified neighborhood stores on your local district map.',
    },
    {
      step: '02',
      icon: Film,
      title: 'Experience Through Video',
      desc: 'Watch authentic short reels from creators and merchants showing live inventory, fresh dishes, or gadget demos.',
    },
    {
      step: '03',
      icon: ShoppingBag,
      title: 'One Universal Cart',
      desc: 'Tap floating product cards to add items from multiple neighborhood stores into a single consolidated checkout.',
    },
    {
      step: '04',
      icon: QrCode,
      title: 'Doorstep Digital Pay & Receive',
      desc: 'Your rider delivers in ~30 minutes. Scan a dynamic UPI QR code on arrival and pay securely in seconds.',
    },
  ];

  return (
    <section id="how-it-works" className="py-20 bg-[var(--bg-secondary)] border-t border-[var(--border-line)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--brand-primary)]">
            Section 06 · Customer Journey
          </span>
          <h2 className="text-3xl sm:text-4xl font-display font-extrabold text-[var(--text-main)]">
            How WYNKIE Works
          </h2>
          <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
            From discovering a craving or urgent necessity to having it in your hands in 30 minutes, without cash hassles or app switching.
          </p>
        </div>

        <div className="mt-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {steps.map((s, idx) => {
            const Icon = s.icon;
            return (
              <div
                key={idx}
                className="relative p-6 rounded-3xl bg-[var(--bg-card)] border border-[var(--border-line)] flex flex-col justify-between hover:border-[var(--brand-primary)]/40 transition-all hover:shadow-lg wynkie-card-shadow"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-2xl font-display font-extrabold text-[var(--brand-primary)]">
                      {s.step}
                    </span>
                    <div className="w-10 h-10 rounded-xl bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center">
                      <Icon className="w-5 h-5" />
                    </div>
                  </div>

                  <h3 className="text-base font-bold text-[var(--text-main)] mb-2">
                    {s.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                    {s.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};

