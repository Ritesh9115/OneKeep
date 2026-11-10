// =========================================================================
// WYNKIE — Mobile Top Branding Bar
// Sticky Instagram-inspired top app bar for mobile devices:
// Left: Create (+), Center: WYNKIE Logo & Wordmark, Right: Notifications Bell
// =========================================================================

import React from 'react';
import { useNavigate } from 'react-router-dom';
import { PlusSquare, Bell } from 'lucide-react';
import { Logo } from '../common/Logo';

export const MobileTopBar = ({
  onOpenCreate,
  onOpenNotifications,
  unreadNotificationsCount = 2,
}) => {
  const navigate = useNavigate();

  return (
    <header
      className="sticky top-0 z-30 md:hidden bg-[var(--bg-card)]/95 backdrop-blur-md border-b border-[var(--border-line)]/80 px-3.5 h-14 flex items-center justify-between transition-colors shadow-2xs select-none"
      aria-label="Mobile App Header"
      style={{ paddingTop: 'max(env(safe-area-inset-top), 0rem)' }}
    >
      {/* LEFT: Create (+) Action Button */}
      <button
        type="button"
        onClick={onOpenCreate}
        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--text-main)] hover:bg-[var(--bg-secondary)] active:scale-90 transition-all focus:outline-none"
        aria-label="Create Post or Story"
        title="Create"
      >
        <PlusSquare className="w-6 h-6 stroke-[1.9] text-[var(--text-main)] hover:text-[var(--brand-primary)] transition-colors" />
      </button>

      {/* CENTER: WYNKIE Brand Symbol and Wordmark */}
      <div
        onClick={() => navigate('/')}
        className="flex items-center gap-1.5 cursor-pointer active:scale-95 transition-transform"
        role="button"
        aria-label="WYNKIE Home"
      >
        <Logo size="xs" showText={false} className="shrink-0" />
        <span className="font-display font-black text-xl tracking-tight bg-gradient-to-r from-[var(--brand-primary)] via-[#FF9A1F] to-[#FFC83D] bg-clip-text text-transparent">
          WYNKIE
        </span>
      </div>

      {/* RIGHT: Notifications / Activity Icon */}
      <button
        type="button"
        onClick={onOpenNotifications}
        className="relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[var(--text-main)] hover:bg-[var(--bg-secondary)] active:scale-90 transition-all focus:outline-none"
        aria-label="Notifications"
        title="Notifications"
      >
        <Bell className="w-6 h-6 stroke-[1.9] text-[var(--text-main)] hover:text-[var(--brand-primary)] transition-colors" />
        {unreadNotificationsCount > 0 && (
          <span className="absolute top-2.5 right-2.5 flex h-2.5 w-2.5 pointer-events-none">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--brand-primary)] opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[var(--brand-primary)] ring-2 ring-[var(--bg-card)]" />
          </span>
        )}
      </button>
    </header>
  );
};

export default MobileTopBar;

