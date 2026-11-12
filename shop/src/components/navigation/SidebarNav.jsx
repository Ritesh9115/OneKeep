// =========================================================================
// WYNKIE — Desktop Vertical Sidebar Navigation
// Instagram-inspired collapsible left rail navigation with hover expansion
// =========================================================================

import React, { useState, useEffect } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Home,
  Film,
  MessageCircle,
  ShoppingBag,
  User,
  Sun,
  Moon,
  Bell,
  PlusSquare,
} from 'lucide-react';
import { getLogoAsset, BRAND_CONFIG } from '../../config/branding';
import { SafeImage } from '../ui/ProductPlaceholder';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { messagingService } from '../../services/api/messagingService';
import { notificationService } from '../../services/api/notificationService';
import { useSafeQuery } from '../../lib/queryClient';

export const SidebarNav = ({ onOpenNotifications, onOpenCreate }) => {
  const navigate = useNavigate();
  const { cart } = useCart();
  const { isAuthenticated, user, openAuthModal } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [isHovered, setIsHovered] = useState(false);

  const viewerKey = user?.id || 'guest';
  const {
    data: unreadMessagesCount = 0,
    refetch: refetchUnreadMessages,
  } = useSafeQuery({
    queryKey: ['messages', 'unreadCount', viewerKey],
    queryFn: async () => Number((await messagingService.getUnreadCount?.()) || 0),
    enabled: Boolean(isAuthenticated),
    staleTime: 1000 * 30,
  });

  const {
    data: unreadNotificationsCount = 0,
    refetch: refetchUnreadNotifications,
  } = useSafeQuery({
    queryKey: ['notifications', 'unreadCount', viewerKey],
    queryFn: async () => Number((await notificationService.getUnreadCount?.()) || 0),
    enabled: Boolean(isAuthenticated),
    staleTime: 1000 * 30,
  });

  useEffect(() => {
    if (!isAuthenticated) return undefined;

    const refreshMessagesCount = () => {
      refetchUnreadMessages();
    };
    const refreshNotificationsCount = () => {
      refetchUnreadNotifications();
    };
    window.addEventListener('wynkie:messages-updated', refreshMessagesCount);
    window.addEventListener('wynkie:notifications-updated', refreshNotificationsCount);

    let unsubscribeStream = null;
    if (typeof messagingService.subscribeToUserStream === 'function') {
      unsubscribeStream = messagingService.subscribeToUserStream({
        onInboxUpdated: () => refreshMessagesCount(),
        onNotification: () => {
          refreshNotificationsCount();
          window.dispatchEvent(new CustomEvent('wynkie:notifications-updated'));
        },
      });
    }

    return () => {
      window.removeEventListener('wynkie:messages-updated', refreshMessagesCount);
      window.removeEventListener('wynkie:notifications-updated', refreshNotificationsCount);
      unsubscribeStream?.();
    };
  }, [isAuthenticated, refetchUnreadMessages, refetchUnreadNotifications]);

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
      label: 'Messages',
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
      id: 'create',
      label: 'Create',
      isAction: true,
      onClick: () => {
        if (!isAuthenticated) {
          openAuthModal();
        } else {
          onOpenCreate?.();
        }
      },
      icon: PlusSquare,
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
    <aside
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setIsHovered(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          setIsHovered(false);
        }
      }}
      className={`hidden md:flex flex-col fixed top-0 left-0 bottom-0 z-40 bg-[var(--bg-card)] border-r border-[var(--border-line)] py-5 px-3 justify-between transition-all duration-200 ease-in-out select-none ${
        isHovered ? 'w-60 shadow-2xl' : 'w-20 shadow-xs'
      }`}
      aria-label="Primary Navigation"
    >
      {/* 1. TOP: WYNKIE Symbol & Expandable Wordmark */}
      <div className="flex items-center w-full px-2 py-2 mb-4">
        <NavLink
          to="/"
          className="flex items-center gap-3 cursor-pointer group w-full focus:outline-none"
          aria-label="WYNKIE Home"
        >
          <div className="w-10 h-10 flex items-center justify-center shrink-0">
            <img
              src={getLogoAsset(theme)}
              alt="WYNKIE"
              className="h-8 w-auto max-w-[36px] object-contain transition-transform duration-300 group-hover:scale-105"
              style={{ aspectRatio: BRAND_CONFIG.logo.aspectRatio }}
            />
          </div>
          <span
            className={`font-display font-black text-xl tracking-tight bg-gradient-to-r from-[var(--brand-primary)] via-[#FF9A1F] to-[#FFC83D] bg-clip-text text-transparent whitespace-nowrap overflow-hidden transition-all duration-200 ${
              isHovered ? 'opacity-100 max-w-[140px]' : 'opacity-0 max-w-0'
            }`}
          >
            WYNKIE
          </span>
        </NavLink>
      </div>

      {/* 2. MIDDLE: Primary Navigation Items */}
      <nav className="flex flex-col gap-1.5 w-full" aria-label="Main Destinations">
        {navItems.map((item) => {
          const IconComponent = item.icon;

          if (item.isAction) {
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className={`group relative flex items-center gap-3.5 w-full h-11 px-3 rounded-2xl text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] transition-all ${
                  isHovered ? 'justify-start' : 'justify-center'
                }`}
                aria-label={item.label}
              >
                <div className="relative w-6 h-6 flex items-center justify-center shrink-0">
                  <IconComponent className="w-5 h-5 transition-transform group-hover:scale-110" />
                </div>

                <span
                  className={`text-sm font-semibold whitespace-nowrap overflow-hidden transition-all duration-200 ${
                    isHovered ? 'opacity-100 max-w-[140px]' : 'opacity-0 max-w-0'
                  }`}
                >
                  {item.label}
                </span>

                {/* Tooltip only when collapsed */}
                {!isHovered && (
                  <span className="absolute left-full ml-3 px-2.5 py-1 rounded-xl bg-[var(--text-main)] text-[var(--bg-main)] text-xs font-semibold whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity shadow-md z-50">
                    {item.label}
                  </span>
                )}
              </button>
            );
          }

          return (
            <NavLink
              key={item.id}
              to={item.to}
              end={item.end}
              onClick={item.guardAuth ? handleAuthGuardedClick : undefined}
              className={({ isActive }) =>
                `group relative flex items-center gap-3.5 w-full h-11 px-3 rounded-2xl transition-all ${
                  isHovered ? 'justify-start' : 'justify-center'
                } ${
                  isActive
                    ? 'text-[var(--brand-primary)] bg-[var(--brand-glow)] font-bold'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)]'
                }`
              }
              aria-label={item.label}
            >
              {({ isActive }) => (
                <>
                  <div className="relative w-6 h-6 flex items-center justify-center shrink-0">
                    {item.isProfile && isAuthenticated ? (
                      <div
                        className={`w-6 h-6 rounded-full overflow-hidden ring-1 ${
                          isActive
                            ? 'ring-2 ring-[var(--brand-primary)]'
                            : 'ring-[var(--border-line)]'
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
                    ) : (
                      <>
                        <IconComponent
                          className={`w-5 h-5 transition-transform ${
                            isActive ? 'scale-105 stroke-[2.4]' : 'group-hover:scale-110'
                          }`}
                        />

                        {/* Numeric count badge for Cart or Messages */}
                        {item.badgeCount > 0 && (
                          <span className="absolute -top-1.5 -right-2 bg-[var(--brand-primary)] text-white text-[9px] font-extrabold px-1 min-w-[16px] h-4 rounded-full flex items-center justify-center shadow-xs">
                            {item.badgeCount > 99 ? '99+' : item.badgeCount}
                          </span>
                        )}
                      </>
                    )}
                  </div>

                  <span
                    className={`text-sm whitespace-nowrap overflow-hidden transition-all duration-200 ${
                      isActive ? 'font-bold' : 'font-semibold'
                    } ${isHovered ? 'opacity-100 max-w-[140px]' : 'opacity-0 max-w-0'}`}
                  >
                    {item.label}
                  </span>

                  {/* Tooltip only when collapsed */}
                  {!isHovered && (
                    <span className="absolute left-full ml-3 px-2.5 py-1 rounded-xl bg-[var(--text-main)] text-[var(--bg-main)] text-xs font-semibold whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity shadow-md z-50">
                      {item.label}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* 3. BOTTOM: Notifications Bell & Theme Toggle */}
      <div className="flex flex-col gap-1.5 w-full pt-4 border-t border-[var(--border-line)]/50">
        {/* Notifications */}
        <button
          type="button"
          onClick={onOpenNotifications}
          className={`group relative flex items-center gap-3.5 w-full h-11 px-3 rounded-2xl text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] transition-all ${
            isHovered ? 'justify-start' : 'justify-center'
          }`}
          aria-label="Notifications"
        >
          <div className="relative w-6 h-6 flex items-center justify-center shrink-0">
            <Bell className="w-5 h-5 transition-transform group-hover:scale-110" />
            {unreadNotificationsCount > 0 && (
              <span className="absolute -top-1.5 -right-2 bg-[var(--brand-primary)] text-white text-[9px] font-extrabold px-1 min-w-[16px] h-4 rounded-full flex items-center justify-center shadow-xs">
                {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
              </span>
            )}
          </div>

          <span
            className={`text-sm font-semibold whitespace-nowrap overflow-hidden transition-all duration-200 ${
              isHovered ? 'opacity-100 max-w-[140px]' : 'opacity-0 max-w-0'
            }`}
          >
            Notifications
          </span>

          {!isHovered && (
            <span className="absolute left-full ml-3 px-2.5 py-1 rounded-xl bg-[var(--text-main)] text-[var(--bg-main)] text-xs font-semibold whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity shadow-md z-50">
              Notifications
            </span>
          )}
        </button>

        {/* Theme Toggle */}
        <button
          type="button"
          onClick={toggleTheme}
          className={`group relative flex items-center gap-3.5 w-full h-11 px-3 rounded-2xl text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] transition-all ${
            isHovered ? 'justify-start' : 'justify-center'
          }`}
          aria-label="Toggle theme"
        >
          <div className="w-6 h-6 flex items-center justify-center shrink-0">
            {theme === 'dark' ? (
              <Sun className="w-5 h-5 text-amber-400 transition-transform group-hover:rotate-45" />
            ) : (
              <Moon className="w-5 h-5 transition-transform group-hover:-rotate-12" />
            )}
          </div>

          <span
            className={`text-sm font-semibold whitespace-nowrap overflow-hidden transition-all duration-200 ${
              isHovered ? 'opacity-100 max-w-[140px]' : 'opacity-0 max-w-0'
            }`}
          >
            {theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </span>

          {!isHovered && (
            <span className="absolute left-full ml-3 px-2.5 py-1 rounded-xl bg-[var(--text-main)] text-[var(--bg-main)] text-xs font-semibold whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity shadow-md z-50">
              {theme === 'dark' ? 'Light mode' : 'Dark mode'}
            </span>
          )}
        </button>
      </div>
    </aside>
  );
};

export default SidebarNav;
