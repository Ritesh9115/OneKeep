import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import {
  Search,
  Sun,
  Moon,
  ShoppingBag,
  Globe,
  Menu,
  X,
  User as UserIcon,
  Sparkles,
} from 'lucide-react';
import { Logo } from '../common/Logo';
import { SafeImage } from '../ui/ProductPlaceholder';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useCart } from '../../context/CartContext';
import { useAuth } from '../../context/AuthContext';

export const Navbar = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { isDark, toggleTheme } = useTheme();
  const { language, toggleLanguage, t } = useLanguage();
  const { cart, openCart } = useCart();
  const { user, isAuthenticated, logout, openAuthModal } = useAuth();

  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/discover?q=${encodeURIComponent(searchQuery.trim())}`);
      setMobileMenuOpen(false);
    }
  };

  const isDiscoveryPage = location.pathname.startsWith('/discover');

  return (
    <header className="sticky top-0 z-40 w-full glass-nav border-b border-surface-line transition-colors duration-200">
      <div className="bg-[#FF5722]/10 border-b border-[#FF5722]/20 py-1 px-4 text-center text-[10px] font-bold text-[#FF5722] tracking-wider uppercase flex items-center justify-center gap-1.5">
        <span className="w-1.5 h-1.5 rounded-full bg-[#FF5722] animate-pulse" />
        <span>WYNKIE Soft-Launch Preview • Restricted Testing Environment</span>
      </div>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-20 flex items-center justify-between gap-4">
        {/* Left: Logo */}
        <div className="flex items-center gap-6">
          <Logo to="/" size="md" />

          {/* Desktop Navigation Links */}
          <nav className="hidden md:flex items-center gap-5 text-xs sm:text-sm font-medium text-surface-muted">
            <Link
              to="/"
              className={`transition-colors hover:text-surface-ink ${
                location.pathname === '/' || location.pathname === '/home' ? 'text-brand-orange font-semibold' : ''
              }`}
            >
              Home
            </Link>
            <Link
              to="/discover"
              className={`transition-colors hover:text-surface-ink ${
                location.pathname.startsWith('/discover') ? 'text-brand-orange font-semibold' : ''
              }`}
            >
              Explore
            </Link>
            <Link
              to="/reels"
              className={`transition-colors hover:text-surface-ink ${
                location.pathname.startsWith('/reels') || location.pathname.startsWith('/wynks') ? 'text-brand-orange font-semibold' : ''
              }`}
            >
              Wynks
            </Link>
            <Link
              to="/messages"
              className={`transition-colors hover:text-surface-ink ${
                location.pathname.startsWith('/messages') ? 'text-brand-orange font-semibold' : ''
              }`}
            >
              DMs
            </Link>
            <Link
              to="/search"
              className={`transition-colors hover:text-surface-ink ${
                location.pathname.startsWith('/search') ? 'text-brand-orange font-semibold' : ''
              }`}
            >
              Search
            </Link>
            <Link
              to="/orders"
              className={`transition-colors hover:text-surface-ink ${
                location.pathname.startsWith('/orders') ? 'text-brand-orange font-semibold' : ''
              }`}
            >
              Orders
            </Link>
          </nav>
        </div>

        {/* Center: Search entry (Desktop) */}
        {!isDiscoveryPage && (
          <div className="hidden lg:flex flex-1 max-w-md mx-4">
            <form onSubmit={handleSearchSubmit} className="relative w-full">
              <input
                type="text"
                placeholder={t.nav.searchPlaceholder}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-11 pl-11 pr-24 rounded-full bg-surface-bg2 border border-surface-line text-surface-ink placeholder-surface-muted text-sm focus:outline-none focus:border-brand-orange focus:ring-2 focus:ring-brand-orange/20 transition-all"
              />
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-surface-muted" />
              <button
                type="button"
                onClick={() => navigate(`/discover?ai=true&q=${encodeURIComponent(searchQuery || '')}`)}
                className="absolute right-2 top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-full text-xs font-semibold bg-brand-orange/10 text-brand-orange hover:bg-brand-orange/20 transition-colors flex items-center gap-1"
                title="AI Natural Language Search"
              >
                <Sparkles className="h-3 w-3" />
                <span>AI</span>
              </button>
            </form>
          </div>
        )}

        {/* Right: Actions, Language, Theme, Cart, Auth */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Language Toggle */}
          <button
            onClick={toggleLanguage}
            className="p-2 sm:px-2.5 sm:py-1.5 rounded-full border border-surface-line bg-surface-card hover:border-surface-ink text-surface-muted hover:text-surface-ink text-xs font-semibold transition-all flex items-center gap-1"
            title={`Switch to ${language === 'en' ? 'हिन्दी' : 'English'}`}
            aria-label="Toggle language"
          >
            <Globe className="h-3.5 w-3.5" />
            <span className="hidden sm:inline uppercase">{language === 'en' ? 'EN' : 'HI'}</span>
          </button>

          {/* Theme Toggle */}
          <button
            onClick={toggleTheme}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-full border border-surface-line bg-surface-card hover:border-surface-ink text-surface-muted hover:text-surface-ink flex items-center justify-center transition-all"
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            title="Toggle theme"
          >
            {isDark ? <Sun className="h-4 w-4 text-brand-yellow" /> : <Moon className="h-4 w-4 text-surface-muted" />}
          </button>

          {/* Cart Button */}
          <button
            onClick={openCart}
            className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-full border border-surface-line bg-surface-card hover:border-surface-ink text-surface-muted hover:text-surface-ink flex items-center justify-center transition-all"
            aria-label={`Shopping cart with ${cart.itemCount} items`}
            title="Open cart"
          >
            <ShoppingBag className="h-4 w-4" />
            {cart.itemCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-brand-orange text-white text-[11px] font-bold flex items-center justify-center shadow-sm">
                {cart.itemCount}
              </span>
            )}
          </button>

          {/* User Auth Button */}
          {isAuthenticated ? (
            <div className="relative group">
              <button
                className="flex items-center gap-2 p-1.5 rounded-full border border-surface-line bg-surface-card hover:border-brand-orange transition-all"
                aria-label="User profile"
              >
                <div className="w-7 h-7 rounded-full overflow-hidden">
                  <SafeImage
                    src={user?.avatarUrl || user?.avatar || null}
                    alt={user?.fullName || user?.displayName || 'WYNKIE'}
                    placeholderType="avatar"
                    className="w-full h-full object-cover"
                    loading="eager"
                  />
                </div>
              </button>
              {/* Dropdown Menu */}
              <div className="absolute right-0 mt-2 w-48 rounded-2xl bg-surface-card border border-surface-line shadow-xl py-2 hidden group-hover:block transition-all z-50">
                <div className="px-4 py-2 border-b border-surface-line">
                  <p className="text-xs font-semibold text-surface-ink truncate">{user?.fullName || 'WYNKIE User'}</p>
                  <p className="text-[11px] text-surface-muted truncate">{user?.email || user?.phone || ''}</p>
                </div>
                <Link
                  to="/profile"
                  className="block px-4 py-2 text-xs font-medium text-surface-ink hover:bg-surface-bg2 transition-colors"
                >
                  My Profile
                </Link>
                <Link
                  to="/orders"
                  className="block px-4 py-2 text-xs font-medium text-surface-ink hover:bg-surface-bg2 transition-colors"
                >
                  {t.nav.orders}
                </Link>
                <Link
                  to="/messages"
                  className="block px-4 py-2 text-xs font-medium text-surface-ink hover:bg-surface-bg2 transition-colors"
                >
                  {t.nav.messages}
                </Link>
                <Link
                  to="/settings"
                  className="block px-4 py-2 text-xs font-medium text-surface-ink hover:bg-surface-bg2 transition-colors"
                >
                  Settings
                </Link>
                <button
                  onClick={logout}
                  className="w-full text-left px-4 py-2 text-xs font-medium text-red-500 hover:bg-red-500/10 transition-colors"
                >
                  Sign Out
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={openAuthModal}
              className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-surface-line bg-surface-card hover:border-surface-ink text-surface-ink text-xs font-semibold transition-all"
            >
              <UserIcon className="h-3.5 w-3.5" />
              <span>{t.nav.signIn}</span>
            </button>
          )}

          {/* Primary CTA */}
          <Link
            to="/discover"
            className="hidden sm:inline-flex items-center justify-center px-4 py-2 rounded-full bg-brand-gradient text-white text-xs font-semibold shadow-sm hover:opacity-95 transition-all active:scale-95"
          >
            {t.nav.explore}
          </Link>

          {/* Mobile Menu Toggle Button */}
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden w-9 h-9 rounded-full border border-surface-line bg-surface-card flex items-center justify-center text-surface-muted hover:text-surface-ink"
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Slide-down Menu */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-surface-line bg-surface-card px-4 pt-4 pb-6 space-y-4 animate-in slide-in-from-top-4 duration-200">
          <form onSubmit={handleSearchSubmit} className="relative w-full">
            <input
              type="text"
              placeholder={t.nav.searchPlaceholder}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-11 pl-11 pr-4 rounded-full bg-surface-bg2 border border-surface-line text-surface-ink text-sm focus:outline-none focus:border-brand-orange"
            />
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-surface-muted" />
          </form>

          <div className="grid grid-cols-2 gap-2 text-sm font-medium">
            <Link
              to="/discover"
              onClick={() => setMobileMenuOpen(false)}
              className="p-3 rounded-xl bg-surface-bg2 text-surface-ink flex items-center gap-2"
            >
              <Sparkles className="h-4 w-4 text-brand-orange" />
              <span>{t.nav.explore}</span>
            </Link>
            <Link
              to="/orders"
              onClick={() => setMobileMenuOpen(false)}
              className="p-3 rounded-xl bg-surface-bg2 text-surface-ink flex items-center gap-2"
            >
              <ShoppingBag className="h-4 w-4 text-brand-orange" />
              <span>{t.nav.orders}</span>
            </Link>
          </div>

          {!isAuthenticated && (
            <button
              onClick={() => {
                setMobileMenuOpen(false);
                openAuthModal();
              }}
              className="w-full py-3 rounded-full bg-brand-gradient text-white font-semibold text-sm shadow-sm"
            >
              {t.nav.signIn} / {t.nav.getStarted}
            </button>
          )}
        </div>
      )}
    </header>
  );
};

