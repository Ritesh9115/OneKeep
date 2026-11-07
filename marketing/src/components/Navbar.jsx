import React, { useState, useEffect } from 'react';
import { Menu, X, Sun, Moon, ArrowRight, ExternalLink } from 'lucide-react';
import { Logo } from './Logo';

export const Navbar = ({ isDark, onToggleTheme }) => {
  const [isScrolled, setIsScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 20);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const shopUrl = import.meta.env.VITE_SHOP_URL || 'https://shop.wynkie.in';

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-200 ${
        isScrolled
          ? 'glass-nav border-b border-[var(--border-line)] shadow-sm'
          : 'bg-transparent border-b border-transparent'
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-18 sm:h-20 flex items-center justify-between">
        {/* Left: Standalone W Logo (strictly symbol only) */}
        <div className="flex items-center gap-8">
          <Logo size="md" />

          {/* Desktop Nav Links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[var(--text-muted)]">
            <a
              href="#what-is-wynkie"
              className="hover:text-[var(--text-main)] transition-colors"
            >
              Explore
            </a>
            <a
              href="#five-in-one"
              className="hover:text-[var(--text-main)] transition-colors"
            >
              5-in-1
            </a>
            <a
              href="#how-it-works"
              className="hover:text-[var(--text-main)] transition-colors"
            >
              How It Works
            </a>
            <a
              href="#for-businesses"
              className="hover:text-[var(--text-main)] transition-colors"
            >
              For Businesses
            </a>
          </nav>
        </div>

        {/* Right: Actions */}
        <div className="hidden md:flex items-center gap-4">
          {/* Theme Toggle */}
          <button
            onClick={onToggleTheme}
            className="p-2.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--bg-secondary)] transition-colors"
            aria-label="Toggle color theme"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Sign In link directly to shop auth */}
          <a
            href={`${shopUrl}/login`}
            className="text-xs sm:text-sm font-semibold text-[var(--text-main)] hover:text-[var(--brand-primary)] px-3 py-2 transition-colors"
          >
            Sign In
          </a>

          {/* Prominent CTA */}
          <a
            href={shopUrl}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-gradient-to-r from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D] text-white font-semibold text-xs sm:text-sm shadow-md hover:shadow-lg hover:opacity-95 active:scale-98 transition-all"
          >
            <span>Explore WYNKIE</span>
            <ArrowRight className="w-4 h-4" />
          </a>
        </div>

        {/* Mobile Hamburger Button */}
        <div className="flex items-center gap-2 md:hidden">
          <button
            onClick={onToggleTheme}
            className="p-2 rounded-full text-[var(--text-muted)] hover:text-[var(--text-main)]"
            aria-label="Toggle color theme"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="p-2 rounded-xl text-[var(--text-main)] hover:bg-[var(--bg-secondary)] transition-colors"
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden glass-nav border-b border-[var(--border-line)] px-5 pt-3 pb-6 space-y-4 animate-in fade-in slide-in-from-top-2">
          <nav className="flex flex-col space-y-3 text-base font-medium text-[var(--text-main)]">
            <a
              href="#what-is-wynkie"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1 hover:text-[var(--brand-primary)] transition-colors"
            >
              Explore
            </a>
            <a
              href="#five-in-one"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1 hover:text-[var(--brand-primary)] transition-colors"
            >
              5-in-1 Experience
            </a>
            <a
              href="#how-it-works"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1 hover:text-[var(--brand-primary)] transition-colors"
            >
              How It Works
            </a>
            <a
              href="#for-businesses"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1 hover:text-[var(--brand-primary)] transition-colors"
            >
              For Businesses
            </a>
            <a
              href={`${shopUrl}/login`}
              className="py-1 text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors flex items-center justify-between"
            >
              <span>Sign In</span>
              <ExternalLink className="w-4 h-4" />
            </a>
          </nav>

          <div className="pt-2 border-t border-[var(--border-line)]">
            <a
              href={shopUrl}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-full bg-gradient-to-r from-[#FF5A1F] via-[#FF9A1F] to-[#FFC83D] text-white font-bold text-sm shadow-md"
            >
              <span>Explore WYNKIE</span>
              <ArrowRight className="w-4 h-4" />
            </a>
          </div>
        </div>
      )}
    </header>
  );
};

