import React from 'react';
import { Store, Moon, Sun, Bell, ChevronDown, CheckCircle2, Power, ExternalLink } from 'lucide-react';
import { Logo } from './Logo';

export const Navbar = ({
  vendor,
  isOnline,
  setIsOnline,
  theme,
  toggleTheme,
  activeBranch,
  branches,
  onSelectBranch,
}) => {
  return (
    <header className="sticky top-0 z-40 w-full bg-[var(--bg-card)]/90 backdrop-blur-md border-b border-[var(--border-line)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 sm:h-20 flex items-center justify-between gap-4">
        {/* Left: Brand & Branch Switcher */}
        <div className="flex items-center gap-3 sm:gap-5">
          <a href="/" className="flex items-center gap-2.5" aria-label="WYNKIE Vendor Hub">
            <Logo size="md" />
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-display font-bold text-base text-[var(--text-main)]">Vendor Hub</span>
                <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-amber-500/10 text-amber-600 border border-amber-500/20">
                  FOR SHOPS
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] hidden sm:block truncate max-w-[220px]">
                {vendor.name}
              </p>
            </div>
          </a>

          {/* Branch Picker */}
          <div className="relative hidden md:block">
            <select
              value={activeBranch}
              onChange={(e) => onSelectBranch(e.target.value)}
              className="text-xs font-semibold px-3 py-1.5 rounded-2xl bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-main)] focus:outline-none cursor-pointer"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.name}>
                  {b.name} ({b.locality})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Right: Operational Status, Shop Navigation & Actions */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Store Online / Offline Toggle */}
          <button
            onClick={() => setIsOnline(!isOnline)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all ${
              isOnline
                ? 'bg-emerald-500/15 text-emerald-600 border border-emerald-500/30'
                : 'bg-rose-500/15 text-rose-600 border border-rose-500/30'
            }`}
            title="Toggle store receiving orders"
          >
            <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'}`} />
            <span>{isOnline ? 'Store Open' : 'Store Paused'}</span>
          </button>

          {/* Link to Consumer App preview */}
          <a
            href="https://shop.wynkie.in"
            target="_blank"
            rel="noreferrer"
            className="hidden sm:flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--brand-primary)] px-2.5 py-1.5 rounded-xl hover:bg-[var(--bg-secondary)] transition-colors"
          >
            <span>See shop as a customer</span>
            <ExternalLink className="w-3 h-3" />
          </a>

          {/* Theme Toggle */}
          <button
            onClick={toggleTheme}
            className="p-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            aria-label="Toggle theme"
            title="Toggle color theme"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Notification bell */}
          <button
            className="relative p-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
            aria-label="Order notifications"
          >
            <Bell className="w-4 h-4" />
            <span className="w-2 h-2 rounded-full bg-[var(--brand-primary)] absolute top-1 right-1" />
          </button>
        </div>
      </div>
    </header>
  );
};

export default Navbar;

