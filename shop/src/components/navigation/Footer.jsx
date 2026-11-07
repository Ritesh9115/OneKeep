import React from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '../common/Logo';
import { useLanguage } from '../../context/LanguageContext';
import { useTheme } from '../../context/ThemeContext';
import { Moon, Sun, Globe } from 'lucide-react';

export const Footer = () => {
  const { language, setLanguage, t } = useLanguage();
  const { theme, toggleTheme } = useTheme();

  return (
    <footer className="border-t border-[var(--border-line)] bg-[var(--bg-card)] text-[var(--text-muted)] text-sm transition-colors py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-4 gap-8 mb-10">
        <div className="space-y-4">
          <Logo size="md" />
          <p className="text-sm max-w-xs text-[var(--text-muted)]">
            {language === 'hi'
              ? 'आपका पूरा मोहल्ला, एक ऐप में। खरीदारी, खाना, सेवाएं, और रेंटल।'
              : 'Your whole neighbourhood in one app. Shops, food, repairs, rentals and group shopping.'}
          </p>
          <div className="flex items-center gap-3 pt-2">
            <button
              onClick={toggleTheme}
              className="p-2 rounded-full border border-[var(--border-line)] hover:border-[var(--brand-primary)] text-[var(--text-main)] transition-colors"
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle theme"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[var(--border-line)] hover:border-[var(--brand-primary)] text-xs font-medium text-[var(--text-main)] transition-colors"
              title="Toggle language"
              aria-label="Toggle language"
            >
              <Globe className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
              <span>{language === 'en' ? 'हिन्दी' : 'English'}</span>
            </button>
          </div>
        </div>

        <div>
          <h4 className="font-display font-semibold text-[var(--text-main)] mb-3">Explore</h4>
          <ul className="space-y-2">
            <li>
              <Link to="/discover" className="hover:text-[var(--brand-primary)] transition-colors">
                {t('nav.discover')}
              </Link>
            </li>
            <li>
              <Link to="/discover?category=groceries" className="hover:text-[var(--brand-primary)] transition-colors">
                Groceries & Essentials
              </Link>
            </li>
            <li>
              <Link to="/discover?category=restaurants" className="hover:text-[var(--brand-primary)] transition-colors">
                Restaurants & Food
              </Link>
            </li>
            <li>
              <Link to="/discover?category=services" className="hover:text-[var(--brand-primary)] transition-colors">
                Local Services & Repairs
              </Link>
            </li>
            <li>
              <Link to="/discover?category=rentals" className="hover:text-[var(--brand-primary)] transition-colors">
                Gadgets & Camera Rentals
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h4 className="font-display font-semibold text-[var(--text-main)] mb-3">For Partners</h4>
          <ul className="space-y-2">
            <li>
              <a href="/#vendors" className="hover:text-[var(--brand-primary)] transition-colors">
                {t('nav.vendors')}
              </a>
            </li>
            <li>
              <a href="/#vendors" className="hover:text-[var(--brand-primary)] transition-colors">
                Vendor Hub
              </a>
            </li>
            <li>
              <a href="/#orders" className="hover:text-[var(--brand-primary)] transition-colors">
                Rider Fleet
              </a>
            </li>
            <li>
              <a href="/#how" className="hover:text-[var(--brand-primary)] transition-colors">
                Delivery Guidelines
              </a>
            </li>
          </ul>
        </div>

        <div>
          <h4 className="font-display font-semibold text-[var(--text-main)] mb-3">Safety & Legal</h4>
          <ul className="space-y-2">
            <li>
              <span className="hover:text-[var(--brand-primary)] transition-colors cursor-pointer">
                Privacy Policy
              </span>
            </li>
            <li>
              <span className="hover:text-[var(--brand-primary)] transition-colors cursor-pointer">
                Terms of Service
              </span>
            </li>
            <li>
              <span className="hover:text-[var(--brand-primary)] transition-colors cursor-pointer">
                Refunds & Cancellations
              </span>
            </li>
            <li>
              <span className="hover:text-[var(--brand-primary)] transition-colors cursor-pointer">
                Contact & Support
              </span>
            </li>
          </ul>
        </div>
      </div>

      <div className="max-w-7xl mx-auto pt-6 border-t border-[var(--border-line)] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
        <p>© 2026 WYNKIE Technologies Pvt Ltd. All rights reserved.</p>
        <p className="text-[var(--text-muted)]">
          Built for local neighbourhoods · Multi-vendor cart · Real-time delivery
        </p>
      </div>
    </footer>
  );
};

