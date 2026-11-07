import React from 'react';
import { NavLink } from 'react-router-dom';
import { Home, Film, MessageCircle, ShoppingBag, User } from 'lucide-react';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';

export const MobileBottomNav = () => {
  const { cart } = useCart();
  const { isAuthenticated, openAuthModal } = useAuth();

  const handleAuthGuardedClick = (e, targetTab) => {
    if (!isAuthenticated) {
      e.preventDefault();
      openAuthModal();
    }
  };

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-40 md:hidden bg-[var(--bg-card)]/95 backdrop-blur-md border-t border-[var(--border-line)] px-2 py-2 safe-area-pb shadow-lg"
      aria-label="Mobile Navigation"
    >
      <div className="flex items-center justify-around max-w-md mx-auto">
        {/* 1. Home */}
        <NavLink
          to="/"
          end
          className={({ isActive }) =>
            `flex flex-col items-center gap-1 py-1 px-3 text-[10px] font-semibold transition-all ${
              isActive
                ? 'text-[var(--brand-primary)] scale-105'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`
          }
        >
          <Home className="w-5 h-5" />
          <span>Home</span>
        </NavLink>

        {/* 2. Reels */}
        <NavLink
          to="/reels"
          className={({ isActive }) =>
            `flex flex-col items-center gap-1 py-1 px-3 text-[10px] font-semibold transition-all ${
              isActive
                ? 'text-[var(--brand-primary)] scale-105'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`
          }
        >
          <Film className="w-5 h-5" />
          <span>Reels</span>
        </NavLink>

        {/* 3. DMs */}
        <NavLink
          to="/messages"
          onClick={(e) => handleAuthGuardedClick(e, 'messages')}
          className={({ isActive }) =>
            `relative flex flex-col items-center gap-1 py-1 px-3 text-[10px] font-semibold transition-all ${
              isActive
                ? 'text-[var(--brand-primary)] scale-105'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`
          }
          aria-label="Direct Messages"
        >
          <div className="relative">
            <MessageCircle className="w-5 h-5" />
            {isAuthenticated && (
              <span className="absolute -top-1 -right-1.5 w-2.5 h-2.5 bg-[var(--brand-primary)] rounded-full ring-2 ring-[var(--bg-card)]" />
            )}
          </div>
          <span>DMs</span>
        </NavLink>

        {/* 4. Cart */}
        <NavLink
          to="/cart"
          className={({ isActive }) =>
            `relative flex flex-col items-center gap-1 py-1 px-3 text-[10px] font-semibold transition-all ${
              isActive
                ? 'text-[var(--brand-primary)] scale-105'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`
          }
          aria-label="Cart"
        >
          <div className="relative">
            <ShoppingBag className="w-5 h-5" />
            {cart.itemCount > 0 && (
              <span className="absolute -top-1.5 -right-2 bg-[var(--brand-primary)] text-white text-[9px] font-bold w-4 h-4 rounded-full flex items-center justify-center shadow-sm">
                {cart.itemCount}
              </span>
            )}
          </div>
          <span>Cart</span>
        </NavLink>

        {/* 5. Profile */}
        <NavLink
          to="/profile"
          onClick={(e) => handleAuthGuardedClick(e, 'profile')}
          className={({ isActive }) =>
            `flex flex-col items-center gap-1 py-1 px-3 text-[10px] font-semibold transition-all ${
              isActive
                ? 'text-[var(--brand-primary)] scale-105'
                : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
            }`
          }
        >
          <User className="w-5 h-5" />
          <span>Profile</span>
        </NavLink>
      </div>
    </nav>
  );
};

export default MobileBottomNav;
