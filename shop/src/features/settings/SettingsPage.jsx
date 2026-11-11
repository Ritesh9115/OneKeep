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
  Unlock,
  ChevronRight,
  CheckCircle2,
  Loader2,
  Users,
  Smartphone,
} from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { userService } from '../../services/api/userService';

export const SettingsPage = () => {
  const { theme, toggleTheme, shakeToSwitchTheme, setShakeToSwitchTheme } = useTheme();
  const { language, setLanguage } = useLanguage();
  const { user, setUser } = useAuth();

  const [notifications, setNotifications] = useState({
    orders: true,
    promos: false,
    email: true,
    sms: true,
  });
  const [savedMsg, setSavedMsg] = useState('');

  // Privacy state — derived from authenticated user record
  const [isPrivate, setIsPrivate] = useState(Boolean(user?.isPrivate));
  const [isUpdatingPrivacy, setIsUpdatingPrivacy] = useState(false);

  const toggleNotification = (key) => {
    setNotifications((prev) => ({ ...prev, [key]: !prev[key] }));
    setSavedMsg('Preferences saved');
    setTimeout(() => setSavedMsg(''), 2000);
  };

  const handleTogglePrivacy = async () => {
    const newValue = !isPrivate;
    setIsPrivate(newValue);
    setIsUpdatingPrivacy(true);

    try {
      await userService.updatePrivacy(newValue);
      if (setUser && user) setUser({ ...user, isPrivate: newValue });
      setSavedMsg(newValue ? 'Account set to Private' : 'Account set to Public');
    } catch (err) {
      // Rollback on API failure
      setIsPrivate(!newValue);
      setSavedMsg(err?.message || 'Failed to update privacy setting');
    } finally {
      setIsUpdatingPrivacy(false);
      setTimeout(() => setSavedMsg(''), 2500);
    }
  };

  return (
    <div className="min-safe-h bg-[var(--bg-main)] text-[var(--text-main)] py-8">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-6">
        <div>
          <h1 className="font-display font-extrabold text-2xl text-[var(--text-main)]">Account Settings</h1>
          <p className="text-xs text-[var(--text-muted)] pt-1">Manage display, regional, privacy and communication preferences</p>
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

            {/* Shake to Switch Theme (Opt-in) */}
            <div className="py-3 flex items-center justify-between">
              <div className="pr-4">
                <span className="font-semibold block text-[var(--text-main)] flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span>Shake to Switch Theme</span>
                </span>
                <span className="text-[var(--text-muted)] leading-tight block pt-0.5">
                  Shake your device briskly to toggle light and dark mode
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const nextVal = !shakeToSwitchTheme;
                  if (nextVal && typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
                    DeviceMotionEvent.requestPermission()
                      .then((response) => {
                        if (response === 'granted') {
                          setShakeToSwitchTheme(true);
                          setSavedMsg('Shake gesture enabled');
                        } else {
                          setSavedMsg('Motion permission denied');
                        }
                      })
                      .catch(() => {
                        setShakeToSwitchTheme(true);
                        setSavedMsg('Shake gesture enabled');
                      });
                  } else {
                    setShakeToSwitchTheme(nextVal);
                    setSavedMsg(nextVal ? 'Shake gesture enabled' : 'Shake gesture disabled');
                  }
                  setTimeout(() => setSavedMsg(''), 2500);
                }}
                className={`w-11 h-6 rounded-full transition-colors relative p-0.5 shrink-0 ${
                  shakeToSwitchTheme ? 'bg-[var(--brand-primary)]' : 'bg-[var(--bg-secondary)] border border-[var(--border-line)]'
                }`}
                aria-label="Toggle shake to switch theme"
              >
                <div
                  className={`w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                    shakeToSwitchTheme ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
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
                  className={`px-3 py-1 font-semibold ${language === 'en' ? 'bg-[var(--brand-primary)] text-white' : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'}`}
                >
                  EN
                </button>
                <button
                  onClick={() => setLanguage('hi')}
                  className={`px-3 py-1 font-semibold ${language === 'hi' ? 'bg-[var(--brand-primary)] text-white' : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'}`}
                >
                  हिन्दी
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* ACCOUNT PRIVACY SECTION (Phase 1)                                         */}
        {/* ========================================================================= */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
          <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
            <Lock className="w-4 h-4 text-[var(--brand-primary)]" />
            <span>Privacy</span>
          </h3>

          <div className="text-xs">
            <div className="py-3 flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className={`mt-0.5 w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${isPrivate ? 'bg-rose-500/10 text-rose-500' : 'bg-emerald-500/10 text-emerald-600'}`}>
                  {isPrivate ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                </div>
                <div>
                  <span className="font-semibold block text-[var(--text-main)] text-sm">
                    {isPrivate ? 'Private Account' : 'Public Account'}
                  </span>
                  <p className="text-[var(--text-muted)] leading-relaxed mt-0.5 max-w-xs">
                    {isPrivate
                      ? 'Only your approved followers can see your posts, reels, and stories. New follow requests require your approval.'
                      : 'Anyone can see your posts, reels, and follow you without approval. Your content may appear in public search and discovery.'}
                  </p>
                  {isPrivate && (
                    <div className="mt-2 flex items-center gap-1.5 text-[11px] text-amber-600 font-medium">
                      <Users className="w-3 h-3" />
                      <span>Your existing approved followers keep their access.</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Privacy toggle switch */}
              <button
                onClick={handleTogglePrivacy}
                disabled={isUpdatingPrivacy}
                aria-pressed={isPrivate}
                aria-label={isPrivate ? 'Switch to Public account' : 'Switch to Private account'}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] disabled:opacity-60 ${
                  isPrivate ? 'bg-rose-500' : 'bg-emerald-500'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                    isPrivate ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
                {isUpdatingPrivacy && (
                  <span className="absolute inset-0 flex items-center justify-center">
                    <Loader2 className="w-3 h-3 text-white animate-spin" />
                  </span>
                )}
              </button>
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
              <input type="checkbox" checked={notifications.orders} onChange={() => toggleNotification('orders')} className="w-4 h-4 accent-[var(--brand-primary)] cursor-pointer" />
            </div>

            <div className="py-3 flex items-center justify-between">
              <div>
                <span className="font-semibold block text-[var(--text-main)]">Transactional Emails</span>
                <span className="text-[var(--text-muted)]">Invoices and delivery confirmation receipts</span>
              </div>
              <input type="checkbox" checked={notifications.email} onChange={() => toggleNotification('email')} className="w-4 h-4 accent-[var(--brand-primary)] cursor-pointer" />
            </div>

            <div className="py-3 flex items-center justify-between">
              <div>
                <span className="font-semibold block text-[var(--text-main)]">Local Shop Drops & Offers</span>
                <span className="text-[var(--text-muted)]">Discounts from stores you follow in your sector</span>
              </div>
              <input type="checkbox" checked={notifications.promos} onChange={() => toggleNotification('promos')} className="w-4 h-4 accent-[var(--brand-primary)] cursor-pointer" />
            </div>
          </div>
        </div>

        {/* Security & Sessions Link */}
        <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm">
          <Link to="/settings/security" className="flex items-center justify-between group cursor-pointer text-xs">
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
