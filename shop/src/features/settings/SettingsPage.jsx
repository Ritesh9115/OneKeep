import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Settings,
  Shield,
  Bell,
  Globe,
  Moon,
  Sun,
  Lock,
  ChevronRight,
  CheckCircle2,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';

export const SettingsPage = () => {
  const { theme, toggleTheme } = useTheme();
  const { language, setLanguage } = useLanguage();

  const [notifications, setNotifications] = useState({
    orders: true,
    promos: false,
    email: true,
    sms: true,
  });
  const [savedMsg, setSavedMsg] = useState('');

  const toggleNotification = (key) => {
    setNotifications((prev) => ({ ...prev, [key]: !prev[key] }));
    setSavedMsg('Preferences saved');
    setTimeout(() => setSavedMsg(''), 2000);
  };

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-8">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-6">
        <div>
          <h1 className="font-display font-extrabold text-2xl text-[var(--text-main)]">Account Settings</h1>
          <p className="text-xs text-[var(--text-muted)] pt-1">Manage display, regional, and communication preferences</p>
        </div>

        {savedMsg && (
          <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4" />
            <span>{savedMsg}</span>
          </div>
        )}

        {/* Display & Language Settings */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
          <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
            <Globe className="w-4 h-4 text-[var(--brand-primary)]" />
            <span>Display & Region</span>
          </h3>

          <div className="divide-y divide-[var(--border-line)] text-xs">
            {/* Theme Toggle */}
            <div className="py-3 flex items-center justify-between">
              <div>
                <span className="font-semibold block text-[var(--text-main)]">Appearance Theme</span>
                <span className="text-[var(--text-muted)]">Current mode: {theme === 'dark' ? 'Dark Obsidian' : 'Warm Minimal Cream'}</span>
              </div>
              <button
                onClick={toggleTheme}
                className="px-3.5 py-1.5 rounded-xl border border-[var(--border-line)] bg-[var(--bg-secondary)] flex items-center gap-2 font-medium"
              >
                {theme === 'dark' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5 text-amber-500" />}
                <span>{theme === 'dark' ? 'Dark' : 'Light'}</span>
              </button>
            </div>

            {/* Language Toggle */}
            <div className="py-3 flex items-center justify-between">
              <div>
                <span className="font-semibold block text-[var(--text-main)]">Language (भाषा)</span>
                <span className="text-[var(--text-muted)]">English or Hindi local experience</span>
              </div>
              <div className="flex rounded-xl overflow-hidden border border-[var(--border-line)]">
                <button
                  onClick={() => setLanguage('en')}
                  className={`px-3 py-1 font-semibold ${
                    language === 'en'
                      ? 'bg-[var(--brand-primary)] text-white'
                      : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                  }`}
                >
                  EN
                </button>
                <button
                  onClick={() => setLanguage('hi')}
                  className={`px-3 py-1 font-semibold ${
                    language === 'hi'
                      ? 'bg-[var(--brand-primary)] text-white'
                      : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                  }`}
                >
                  हिन्दी
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Notifications */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
          <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
            <Bell className="w-4 h-4 text-[var(--brand-primary)]" />
            <span>Notifications</span>
          </h3>

          <div className="divide-y divide-[var(--border-line)] text-xs">
            <div className="py-3 flex items-center justify-between">
              <div>
                <span className="font-semibold block text-[var(--text-main)]">Order Tracking Alerts</span>
                <span className="text-[var(--text-muted)]">Live delivery partner updates and ETA notifications</span>
              </div>
              <input
                type="checkbox"
                checked={notifications.orders}
                onChange={() => toggleNotification('orders')}
                className="w-4 h-4 accent-[var(--brand-primary)] cursor-pointer"
              />
            </div>

            <div className="py-3 flex items-center justify-between">
              <div>
                <span className="font-semibold block text-[var(--text-main)]">Transactional Emails</span>
                <span className="text-[var(--text-muted)]">Invoices and delivery confirmation receipts</span>
              </div>
              <input
                type="checkbox"
                checked={notifications.email}
                onChange={() => toggleNotification('email')}
                className="w-4 h-4 accent-[var(--brand-primary)] cursor-pointer"
              />
            </div>

            <div className="py-3 flex items-center justify-between">
              <div>
                <span className="font-semibold block text-[var(--text-main)]">Local Shop Drops & Offers</span>
                <span className="text-[var(--text-muted)]">Discounts from stores you follow in your sector</span>
              </div>
              <input
                type="checkbox"
                checked={notifications.promos}
                onChange={() => toggleNotification('promos')}
                className="w-4 h-4 accent-[var(--brand-primary)] cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* Security & Sessions Link */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm">
          <Link
            to="/settings/security"
            className="flex items-center justify-between group cursor-pointer text-xs"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center">
                <Shield className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-sm text-[var(--text-main)] group-hover:text-[var(--brand-primary)] transition-colors">
                  Security & Active Sessions
                </h4>
                <p className="text-[var(--text-muted)]">Manage password, OTP verification, and device sessions</p>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)] group-hover:translate-x-1 transition-transform" />
          </Link>
        </div>
      </div>
    </div>
  );
};

export default SettingsPage;

