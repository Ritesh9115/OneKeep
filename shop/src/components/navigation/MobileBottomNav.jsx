// =========================================================================
// WYNKIE — Mobile Bottom Navigation Bar
// Floating pill capsule navigation for mobile devices
// =========================================================================

import React, { useEffect } from 'react';
import { NavLink } from 'react-router-dom';
import { Home, Film, MessageCircle, ShoppingBag, User } from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { messagingService } from '../../services/api/messagingService';
import { SafeImage } from '../ui/ProductPlaceholder';
import { useSafeQuery } from '../../lib/queryClient';

export const MobileBottomNav = () => {
  const { cart } = useCart();
  const { isAuthenticated, user, openAuthModal } = useAuth();
  const viewerKey = user?.id || 'guest';

  // Share React Query cache key ['messages', 'unreadCount', viewerKey] with SidebarNav
  // so simultaneous mounts deduplicate to a single network call.
  const {
    data: unreadMessagesCount = 0,
    refetch: refetchUnreadMessages,
  } = useSafeQuery({
    queryKey: ['messages', 'unreadCount', viewerKey],
    queryFn: async () => Number((await messagingService.getUnreadCount?.()) || 0),
    enabled: Boolean(isAuthenticated),
    staleTime: 1000 * 30,
  });

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const refreshCount = () => {
      refetchUnreadMessages();
    };
    window.addEventListener('wynkie:messages-updated', refreshCount);
    return () => {
      window.removeEventListener('wynkie:messages-updated', refreshCount);
    };
  }, [isAuthenticated, refetchUnreadMessages]);

  const handleAuthGuardedClick = (e) => {
    if (!isAuthenticated) {
      e.preventDefault();
      openAuthModal();
    }
  };

  const navItems = [
    {
      id: 'home',
      label: 'Home',
      to: '/',
      end: true,
      icon: Home,
    },
    {
      id: 'reels',
      label: 'Wynks',
      to: '/reels',
      icon: Film,
    },
    {
      id: 'messages',
      label: 'DMs',
      to: '/messages',
      icon: MessageCircle,
      guardAuth: true,
      badgeCount: unreadMessagesCount,
    },
    {
      id: 'cart',
      label: 'Cart',
      to: '/cart',
      icon: ShoppingBag,
      badgeCount: cart?.itemCount || 0,
    },
    {
      id: 'profile',
      label: 'Profile',
      to: '/profile',
      icon: User,
      guardAuth: true,
      isProfile: true,
      userAvatar: isAuthenticated ? (user?.avatarUrl || user?.avatar || null) : null,
    },
  ];

  return (
    <nav
      className="fixed left-1/2 -translate-x-1/2 z-40 md:hidden w-[calc(100%-2rem)] max-w-sm rounded-full bg-[var(--bg-card)]/90 backdrop-blur-xl border border-[var(--border-line)]/90 shadow-2xl px-2 py-1.5 select-none transition-all duration-200"
      aria-label="Mobile Navigation"
      style={{ bottom: 'max(env(safe-area-inset-bottom), 0.75rem)' }}
    >
      <div className="flex items-center justify-between h-11 w-full px-1">
        {navItems.map((item) => {
          const IconComponent = item.icon;

          return (
            <NavLink
              key={item.id}
              to={item.to}
              end={item.end}
              onClick={item.guardAuth ? handleAuthGuardedClick : undefined}
              className={({ isActive }) =>
                `relative flex items-center justify-center min-w-[48px] min-h-[44px] px-2.5 py-1.5 rounded-full transition-all duration-200 ${
                  isActive
                    ? 'bg-[var(--brand-glow)] text-[var(--brand-primary)] shadow-2xs font-bold'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)] active:scale-95'
                }`
              }
              aria-label={item.label}
            >
              {({ isActive }) => (
                <>
                  {item.isProfile && isAuthenticated ? (
                    <div className="relative flex items-center justify-center">
                      <div
                        className={`w-6 h-6 rounded-full overflow-hidden transition-all ${
                          isActive
                            ? 'ring-2 ring-[var(--brand-primary)] ring-offset-1 ring-offset-[var(--bg-card)]'
                            : 'ring-1 ring-[var(--border-line)]'
                        }`}
                      >
                        <SafeImage
                          src={item.userAvatar}
                          alt={user?.fullName || user?.displayName || item.label}
                          placeholderType="avatar"
                          className="w-full h-full object-cover"
                          loading="eager"
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="relative flex items-center justify-center">
                      <IconComponent
                        className={`w-5 h-5 transition-transform ${
                          isActive ? 'scale-110' : ''
                        }`}
                        strokeWidth={isActive ? 2.4 : 1.9}
                      />

                      {/* Count badge for Cart or DMs */}
                      {item.badgeCount > 0 && (
                        <span className="absolute -top-1.5 -right-2.5 bg-[var(--brand-primary)] text-white text-[9px] font-extrabold px-1 min-w-[16px] h-4 rounded-full flex items-center justify-center shadow-xs">
                          {item.badgeCount > 99 ? '99+' : item.badgeCount}
                        </span>
                      )}
                    </div>
                  )}
                </>
              )}
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
};

export default MobileBottomNav;
