import React from 'react';
import { 
  Bike, 
  Bell, 
  Moon, 
  Sun, 
  ShieldCheck, 
  Power, 
  MapPin, 
  CheckCircle2, 
  AlertCircle 
} from 'lucide-react';

export function Navbar({
  rider,
  isOnline,
  onToggleOnline,
  theme,
  onToggleTheme,
  onOpenNotifications,
  unreadCount = 2,
  onSwitchRider,
}) {
  return (
    <header className="sticky top-0 z-30 bg-[var(--bg-card)] border-b border-[var(--border-line)] shadow-sm">
      <div className="max-w-7xl mx-auto px-4 py-2.5 flex items-center justify-between gap-3">
        {/* Brand & Hub Info */}
        <div className="flex items-center gap-3">
          <img
            src={theme === 'dark' ? '/assets/wynkie-logo-dark.webp' : '/assets/wynkie-logo-light.webp'}
            alt="WYNKIE"
            className="w-9 h-9 rounded-xl object-contain shrink-0"
          />
          <div>
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-base tracking-tight font-display text-[var(--text-main)]">
                WYNKIE
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#FF5722]/10 text-[#FF5722]">
                Partner
              </span>
            </div>
            <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
              <MapPin className="w-3 h-3 text-[#FF5722]" />
              <span className="truncate max-w-[140px] sm:max-w-[220px]">{rider?.serviceArea || 'partner.wynkie.in'}</span>
            </div>
          </div>
        </div>

        {/* Status Toggle & Action Controls */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Online/Offline Toggle */}
          <button
            onClick={onToggleOnline}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all shadow-sm ${
              isOnline
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-500 border border-zinc-300 dark:border-zinc-700'
            }`}
            title="Toggle Rider Availability"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-zinc-400'
              }`}
            />
            <span>{isOnline ? 'ONLINE' : 'OFFLINE'}</span>
          </button>

          {/* Notifications Button */}
          <button
            onClick={onOpenNotifications}
            className="relative p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] transition-colors"
            aria-label="Operational Notifications"
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#FF5722] text-white text-[10px] font-extrabold flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </button>

          {/* Theme Toggle */}
          <button
            onClick={onToggleTheme}
            className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] transition-colors"
            aria-label="Toggle Theme"
          >
            {theme === 'dark' ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
          </button>

          {/* Rider Profile Badge (Desktop) */}
          <button
            onClick={onSwitchRider}
            className="hidden sm:flex items-center gap-2 pl-2 pr-3 py-1 rounded-xl bg-[var(--bg-secondary)] border border-[var(--border-line)] hover:border-[#FF5722]/40 transition-colors"
            title="Switch Demo Rider"
          >
            <div className="w-7 h-7 rounded-lg bg-[#FF5722]/15 text-[#FF5722] font-extrabold text-xs flex items-center justify-center">
              {(rider?.fullName || rider?.displayName || rider?.email || 'R').charAt(0).toUpperCase()}
            </div>
            <div className="text-left">
              <p className="text-xs font-bold leading-none text-[var(--text-main)]">{rider.fullName}</p>
              <p className="text-[10px] text-emerald-600 font-semibold leading-tight">Verified Rider</p>
            </div>
          </button>
        </div>
      </div>
    </header>
  );
}

