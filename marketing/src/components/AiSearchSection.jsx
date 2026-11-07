import React, { useState } from 'react';
import { Sparkles, Search, Check, MapPin, ArrowRight, Zap, Cpu } from 'lucide-react';

export const AiSearchSection = () => {
  const [selectedExample, setSelectedExample] = useState(0);

  const examples = [
    {
      query: 'iPhone 15 cover under ₹500 in Indirapuram',
      intent: 'Budget Consumer Electronics · Mobile Accessories',
      matchedShop: 'Sharma Electronics & Mobile Hub (350m away)',
      result: 'Matte Shockproof Bumper Case for iPhone 15',
      price: '₹399',
      stock: '4 in stock',
      delivery: '18 mins delivery',
    },
    {
      query: 'Fresh organic paneer and sourdough bread for tonight',
      intent: 'Grocery & Artisan Bakery · Bundled Multi-Shop Intent',
      matchedShop: 'Organic Greens Farm + The Daily Baker',
      result: '250g Malai Paneer + Country Sourdough Loaf',
      price: '₹280 bundle',
      stock: 'Both ready to dispatch',
      delivery: '25 mins delivery',
    },
    {
      query: 'Camera for rent this weekend for wedding shoot',
      intent: 'Equipment Rental · Media & Production',
      matchedShop: 'LensCrafters Gear Indirapuram',
      result: 'Sony A7 IV + 24-70mm f/2.8 GM Lens',
      price: '₹1,800 / day',
      stock: 'Available Saturday-Sunday',
      delivery: 'Same-day pickup / delivery',
    },
    {
      query: 'Emergency plumber needed right now for leaky tap',
      intent: 'Home Repair · Urgent Handyman Service',
      matchedShop: 'Reliable Plumbers Guild Indirapuram',
      result: 'Immediate Tap Inspection & Valve Fix',
      price: '₹249 inspection',
      stock: 'Technician available now',
      delivery: 'Arrival in 30 mins',
    },
  ];

  const current = examples[selectedExample];

  return (
    <section className="py-20 bg-[var(--bg-main)] border-t border-[var(--border-line)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--brand-primary)]">
            Section 03 · Natural Intelligence
          </span>
          <h2 className="text-3xl sm:text-4xl font-display font-extrabold text-[var(--text-main)]">
            AI-Powered Local Discovery
          </h2>
          <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
            Forget rigid category dropdowns. Speak or type like you would to a neighbor. WYNKIE's semantic AI understands budgets, urgency, distance, and multi-vendor intent in real time.
          </p>
        </div>

        {/* Interactive Query Sandbox */}
        <div className="mt-14 max-w-4xl mx-auto bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-6 sm:p-10 shadow-xl wynkie-card-shadow">
          <div className="space-y-4">
            <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">
              Select or test a real conversational query:
            </span>

            {/* Selector Pills */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {examples.map((item, idx) => (
                <button
                  key={idx}
                  onClick={() => setSelectedExample(idx)}
                  className={`text-left p-3.5 rounded-2xl border text-xs transition-all flex items-center justify-between ${
                    selectedExample === idx
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--text-main)] font-bold shadow-sm'
                      : 'border-[var(--border-line)] bg-[var(--bg-secondary)] text-[var(--text-muted)] hover:border-[var(--text-muted)]'
                  }`}
                >
                  <span className="truncate pr-2">"{item.query}"</span>
                  <Sparkles className={`w-3.5 h-3.5 flex-shrink-0 ${selectedExample === idx ? 'text-[var(--brand-primary)]' : 'text-zinc-400'}`} />
                </button>
              ))}
            </div>

            {/* Active Parsing View */}
            <div className="mt-6 p-5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-line)] pb-3">
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-main)]">
                  <Cpu className="w-4 h-4 text-[var(--brand-primary)]" />
                  <span>Semantic Intent Classification</span>
                </div>
                <span className="text-[11px] font-bold text-emerald-600 bg-emerald-500/10 px-2.5 py-0.5 rounded-full">
                  Real-time PostgreSQL Vector Match
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <span className="text-[10px] text-[var(--text-muted)] uppercase tracking-wider block mb-1">
                    Customer Input Query
                  </span>
                  <p className="font-bold text-sm text-[var(--text-main)]">
                    "{current.query}"
                  </p>
                </div>

                <div>
                  <span className="text-[10px] text-[var(--text-muted)] uppercase tracking-wider block mb-1">
                    Extracted Hyperlocal Context
                  </span>
                  <p className="font-semibold text-xs text-[var(--brand-primary)]">
                    {current.intent}
                  </p>
                </div>
              </div>

              {/* Matched Result Card */}
              <div className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-line)] flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <MapPin className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                    <span className="text-xs font-bold text-[var(--text-main)]">{current.matchedShop}</span>
                  </div>
                  <p className="text-sm font-extrabold text-[var(--text-main)]">{current.result}</p>
                  <p className="text-xs text-[var(--text-muted)]">
                    {current.stock} · <span className="text-emerald-600 font-bold">{current.delivery}</span>
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-base font-extrabold text-[var(--brand-primary)]">{current.price}</span>
                  <a
                    href={`${import.meta.env.VITE_SHOP_URL || 'https://shop.wynkie.in'}/search?q=${encodeURIComponent(current.query)}`}
                    className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:opacity-95 transition-all shadow-sm flex items-center gap-1.5"
                  >
                    <span>Search Live</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

