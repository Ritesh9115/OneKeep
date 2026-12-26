import React from 'react';
import { Bell, LifeBuoy, Moon, Sun } from 'lucide-react';

export function Navbar({
  rider,
  isOnline,
  isSwitching = false,
  onToggleOnline,
  theme,
  onToggleTheme,
  onOpenNotifications,
  onOpenHelp,
  unreadCount = 0,
}) {
  const iconButton =
    'relative grid h-11 w-11 place-items-center rounded-full hover:bg-[var(--bg-secondary)] text-[var(--text-main)]';
  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-line)] bg-[var(--bg-card)]">
      <div className="mx-auto flex max-w-6xl items-center gap-2 px-3 py-2 sm:px-4">
        <img
          src={theme === 'dark' ? '/assets/wynkie-logo-dark.webp' : '/assets/wynkie-logo-light.webp'}
          alt="WYNKIE"
          width="36"
          height="36"
          className="h-9 w-9 shrink-0 rounded-xl object-contain"
        />
        <button
          type="button"
          role="switch"
          aria-checked={isOnline}
          aria-label="Get new orders"
          disabled={isSwitching}
          onClick={onToggleOnline}
          className={`flex min-h-[44px] items-center gap-2.5 rounded-full py-1 pl-1.5 pr-4 text-[15px] font-bold transition-colors ${
            isOnline ? 'bg-emerald-700 text-white' : 'bg-[var(--bg-secondary)] text-[var(--text-main)]'
          } ${isSwitching ? 'opacity-60' : ''}`}
        >
          <span className={`relative h-7 w-12 rounded-full ${isOnline ? 'bg-emerald-900/50' : 'bg-zinc-400'}`} aria-hidden="true">
            <span
              className={`absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white transition-transform ${
                isOnline ? 'translate-x-5' : ''
              }`}
            />
          </span>
          <span>{isOnline ? 'Online' : 'Offline'}</span>
        </button>
        <p className="ml-1 hidden truncate text-[15px] font-semibold md:block">
          {rider?.fullName || rider?.displayName || ''}
        </p>
        <div className="ml-auto flex items-center">
          <button type="button" onClick={onOpenHelp} className={iconButton} aria-label="Help and SOS">
            <LifeBuoy className="h-6 w-6 text-rose-600" />
          </button>
          <button
            type="button"
            onClick={onOpenNotifications}
            className={iconButton}
            aria-label={unreadCount > 0 ? `Alerts, ${unreadCount} new` : 'Alerts'}
          >
            <Bell className="h-6 w-6" />
            {unreadCount > 0 && (
              <span className="absolute right-0.5 top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[#D9400F] px-1 text-xs font-bold text-white">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            className={iconButton}
            aria-label={theme === 'dark' ? 'Use light screen' : 'Use dark screen'}
          >
            {theme === 'dark' ? <Sun className="h-6 w-6" /> : <Moon className="h-6 w-6" />}
          </button>
        </div>
      </div>
    </header>
  );
}
