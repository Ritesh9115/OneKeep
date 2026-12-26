import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarClock, KeyRound, UtensilsCrossed } from 'lucide-react';
import { ServicesTab } from './components/ServicesTab';
import { RentalsTab } from './components/RentalsTab';
import { FoodTab } from './components/FoodTab';
import { Notice } from './components/shared';

const TABS = [
  { key: 'food', label: 'Food', icon: UtensilsCrossed, Panel: FoodTab },
  { key: 'services', label: 'Services', icon: CalendarClock, Panel: ServicesTab },
  { key: 'rentals', label: 'On rent', icon: KeyRound, Panel: RentalsTab },
];

export function VerticalMarketplacePage() {
  const [params, setParams] = useSearchParams();
  const [message, setMessage] = useState(null);
  const tab = TABS.find((t) => t.key === params.get('tab')) || TABS[1];
  const { Panel } = tab;

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-4 py-6 pb-28 sm:px-6">
      <header>
        <h1 className="font-display text-2xl font-extrabold sm:text-3xl">Food, services and rentals</h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">Order a meal, book someone to help, or rent what you need.</p>
      </header>

      <div role="tablist" aria-label="What are you looking for?" className="flex gap-2 overflow-x-auto pb-1">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab.key === key}
            onClick={() => {
              setMessage(null);
              setParams({ tab: key }, { replace: true });
            }}
            className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-bold ${
              tab.key === key
                ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
                : 'border-[var(--border-line)] bg-[var(--bg-card)]'
            }`}
          >
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>

      {message && (
        <Notice tone="success">
          {message}{' '}
          <Link to={tab.key === 'food' ? '/cart' : '/orders?view=bookings'} className="font-bold underline">
            {tab.key === 'food' ? 'Go to cart' : 'See my bookings'}
          </Link>
        </Notice>
      )}

      <Panel key={tab.key} onDone={setMessage} />
    </div>
  );
}
