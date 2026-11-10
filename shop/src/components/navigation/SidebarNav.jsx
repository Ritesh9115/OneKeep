// =========================================================================
// WYNKIE — Desktop Vertical Sidebar Navigation
// Minimal, Instagram-inspired left rail navigation for desktop & laptop screens
// =========================================================================

import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  Home,
  Film,
  MessageCircle,
  ShoppingBag,
  User,
  Sun,
  Moon,
  Bell,
} from 'lucide-react';
import { Logo } from '../common/Logo';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';

export const SidebarNav = ({ onOpenNotifications }) => {
  const { cart } = useCart();
  const { isAuthenticated, user, openAuthModal } = useAuth();
  const { theme, toggleTheme } = useTheme();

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
      label: 'Messages',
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
    <aside
      className="hidden md:flex flex-col fixed top-0 left-0 bottom-0 z-40 w-16 lg:w-20 bg-[var(--bg-card)] border-r border-[var(--border-line)] py-6 items-center justify-between transition-colors shadow-xs select-none"
      aria-label="Primary Navigation"
    >
      {/* Top: WYNKIE Symbol Brand Logo */}
      <div className="flex flex-col items-center">
        <Logo
          size="sm"
          showText={false}
          className="hover:scale-110 transition-transform"
        />
      </div>

      {/* Middle: 5 Primary Destination Icons */}
      <nav className="flex flex-col items-center gap-3 w-full px-2" aria-label="Main Destinations">
        {navItems.map((item) => {
          const IconComponent = item.icon;

          return (
            <NavLink
              key={item.id}
              to={item.to}
              end={item.end}
              onClick={item.guardAuth ? handleAuthGuardedClick : undefined}
              className={({ isActive }) =>
                `group relative w-11 h-11 lg:w-12 lg:h-12 rounded-2xl flex items-center justify-center transition-all ${
                  isActive
                    ? 'text-[var(--brand-primary)] bg-[var(--brand-glow)] ring-1 ring-[var(--brand-primary)]/30 shadow-xs scale-105'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]'
                }`
              }
              aria-label={item.label}
              title={item.label}
            >
              {item.userAvatar ? (
                <img
                  src={item.userAvatar}
                  alt={item.label}
                  className="w-6 h-6 rounded-full object-cover ring-1 ring-[var(--border-line)]"
                />
              ) : (
                <div className="relative">
                  <IconComponent className="w-5 h-5 lg:w-6 lg:h-6 transition-transform group-hover:scale-110" />

                  {/* Indicator dot or count badge */}
                  {item.badgeCount > 0 && (
                    <span className="absolute -top-1.5 -right-2 bg-[var(--brand-primary)] text-white text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center shadow-xs">
                      {item.badgeCount}
                    </span>
                  )}
                  {item.hasBadge && item.badgeCount === undefined && (
                    <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-[var(--brand-primary)] rounded-full ring-2 ring-[var(--bg-card)]" />
                  )}
                </div>
              )}

              {/* Tooltip on hover */}
              <span className="absolute left-full ml-3 px-2.5 py-1 rounded-xl bg-[var(--text-main)] text-[var(--bg-main)] text-xs font-semibold whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity shadow-md z-50">
                {item.label}
              </span>
            </NavLink>
          );
        })}
      </nav>

      {/* Bottom Actions: Theme Toggle & Notifications Bell */}
      <div className="flex flex-col items-center gap-3 w-full px-2">
        {/* Notifications entry point */}
        <button
          onClick={onOpenNotifications}
          className="group relative w-10 h-10 rounded-2xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] transition-all"
          aria-label="Notifications"
          title="Notifications"
        >
          <Bell className="w-5 h-5 transition-transform group-hover:scale-110" />
          <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[var(--brand-primary)]" />
          <span className="absolute left-full ml-3 px-2.5 py-1 rounded-xl bg-[var(--text-main)] text-[var(--bg-main)] text-xs font-semibold whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity shadow-md z-50">
            Notifications
          </span>
        </button>

        {/* Theme Toggle Button */}
        <button
          onClick={toggleTheme}
          className="group relative w-10 h-10 rounded-2xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] transition-all"
          aria-label="Toggle theme"
          title="Toggle theme"
        >
          {theme === 'dark' ? (
            <Sun className="w-5 h-5 text-amber-400 transition-transform group-hover:rotate-45" />
          ) : (
            <Moon className="w-5 h-5 transition-transform group-hover:-rotate-12" />
          )}
          <span className="absolute left-full ml-3 px-2.5 py-1 rounded-xl bg-[var(--text-main)] text-[var(--bg-main)] text-xs font-semibold whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity shadow-md z-50">
            {theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </span>
        </button>
      </div>
    </aside>
  );
};

export default SidebarNav;
