import React from 'react';
import { Shield, Moon, Sun, Bell, Cpu, ExternalLink, Activity } from 'lucide-react';
import { Logo } from './Logo';

export const Navbar = ({ currentAdmin, theme, toggleTheme }) => {
  return (
    <header className="sticky top-0 z-40 w-full bg-[var(--bg-card)]/90 backdrop-blur-md border-b border-[var(--border-line)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 sm:h-20 flex items-center justify-between gap-4">
        {/* Left: Brand & Admin Identity */}
        <div className="flex items-center gap-3 sm:gap-5">
          <a href="/" className="flex items-center gap-2.5" aria-label="WYNKIE Admin Console">
            <Logo size="md" />
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-display font-bold text-base text-[var(--text-main)]">Admin Console</span>
                <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded-full bg-purple-500/10 text-purple-600 border border-purple-500/20">
                  {currentAdmin.clearance}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] hidden sm:block truncate max-w-[240px]">
                {currentAdmin.name} • {currentAdmin.jurisdiction}
              </p>
            </div>
          </a>
        </div>

        {/* Right: Telemetry Health Badge, Theme & External Link */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Real-time Telemetry Pill */}
          <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 text-xs font-semibold">
            <Activity className="w-3.5 h-3.5 animate-pulse" />
            <span>Telemetry: 99.98% Health</span>
          </div>

          {/* Customer App Link */}
          <a
            href="https://shop.wynkie.in"
            target="_blank"
            rel="noreferrer"
            className="hidden md:flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--brand-primary)] px-2.5 py-1.5 rounded-xl hover:bg-[var(--bg-secondary)] transition-colors"
          >
            <span>Live Shop</span>
            <ExternalLink className="w-3 h-3" />
          </a>

          {/* Theme Toggle */}
          <button
            onClick={toggleTheme}
            className="p-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors"
            aria-label="Toggle theme"
            title="Toggle color theme"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-[var(--text-main)]" />}
          </button>

          {/* Audit notifications */}
          <button
            className="relative p-2 rounded-full bg-[var(--bg-secondary)] border border-[var(--border-line)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
            aria-label="Audit alerts"
          >
            <Bell className="w-4 h-4" />
            <span className="w-2 h-2 rounded-full bg-purple-500 absolute top-1 right-1" />
          </button>
        </div>
      </div>
    </header>
  );
};

export default Navbar;

