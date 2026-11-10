// =========================================================================
// WYNKIE — Mobile Bottom Navigation Bar
// Fixed Instagram-inspired bottom rail navigation for mobile devices
// =========================================================================

import React from 'react';
import { NavLink } from 'react-router-dom';
import { Home, Film, MessageCircle, ShoppingBag, User } from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';

export const MobileBottomNav = () => {
  const { cart } = useCart();
  const { isAuthenticated, user, openAuthModal } = useAuth();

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
      label: 'Reels',
      to: '/reels',
      icon: Film,
    },
    {
      id: 'messages',
      label: 'DMs',
      to: '/messages',
      icon: MessageCircle,
      guardAuth: true,
      hasBadge: isAuthenticated,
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
      userAvatar: isAuthenticated ? user?.avatar : null,
    },
  ];

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-40 md:hidden bg-[var(--bg-card)]/95 backdrop-blur-md border-t border-[var(--border-line)] px-2 pt-1 pb-safe shadow-lg select-none"
      aria-label="Mobile Navigation"
      style={{ paddingBottom: 'max(env(safe-area-inset-bottom), 0.5rem)' }}
    >
      <div className="flex items-center justify-around max-w-md mx-auto h-12">
        {navItems.map((item) => {
          const IconComponent = item.icon;

          return (
            <NavLink
              key={item.id}
              to={item.to}
              end={item.end}
              onClick={item.guardAuth ? handleAuthGuardedClick : undefined}
              className={({ isActive }) =>
                `relative flex flex-col items-center justify-center min-w-[56px] min-h-[44px] transition-all ${
                  isActive
                    ? 'text-[var(--brand-primary)] scale-110 font-bold'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)] active:scale-95'
                }`
              }
              aria-label={item.label}
            >
              {({ isActive }) => (
                <>
                  {item.userAvatar ? (
                    <div className="relative">
                      <img
                        src={item.userAvatar}
                        alt={item.label}
                        className={`w-6 h-6 rounded-full object-cover ring-1.5 transition-all ${
                          isActive
                            ? 'ring-[var(--brand-primary)] ring-offset-1 ring-offset-[var(--bg-card)]'
                            : 'ring-[var(--border-line)]'
                        }`}
                      />
                    </div>
                  ) : (
                    <div className="relative">
                      <IconComponent className="w-5 h-5" strokeWidth={isActive ? 2.4 : 1.9} />

                      {/* Count badge for Cart */}
                      {item.badgeCount > 0 && (
                        <span className="absolute -top-1.5 -right-2.5 bg-[var(--brand-primary)] text-white text-[9px] font-extrabold w-4 h-4 rounded-full flex items-center justify-center shadow-xs">
                          {item.badgeCount}
                        </span>
                      )}

                      {/* Dot badge for DMs */}
                      {item.hasBadge && item.badgeCount === undefined && (
                        <span className="absolute -top-0.5 -right-1 w-2 h-2 bg-[var(--brand-primary)] rounded-full ring-2 ring-[var(--bg-card)]" />
                      )}
                    </div>
                  )}

                  {/* Active bar indicator */}
                  {isActive && (
                    <span className="w-1 h-1 rounded-full bg-[var(--brand-primary)] mt-1 animate-in zoom-in" />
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
