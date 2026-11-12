// =========================================================================
// WYNKIE — Settings Section F: Appearance, Language & Wynks Preferences
// Manages Light / Dark / System theme, English / Hindi language, optional
// Shake-to-Switch theme gesture, and Hide Wynks Product Suggestions.
// =========================================================================

import React, { useState, useEffect } from 'react';
import { Sun, Moon, Monitor, Globe, Smartphone, Sparkles, Loader2 } from 'lucide-react';
import { useTheme } from '../../../context/ThemeContext';
import { useLanguage } from '../../../context/LanguageContext';
import { useAuth } from '../../../context/AuthContext';
import { userService } from '../../../services/api/userService';

const THEME_OPTIONS = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'System', icon: Monitor },
];

export const AppearanceSection = ({ onBanner }) => {
  const {
    theme,
    themePreference,
    setThemePreference,
    shakeToSwitchTheme,
    setShakeToSwitchTheme,
  } = useTheme();
  const { language, setLanguage } = useLanguage();
  const { user, setUser } = useAuth();

  const [hideSuggestions, setHideSuggestions] = useState(
    Boolean(user?.hideWynksProductSuggestions)
  );
  const [isUpdatingSuggestions, setIsUpdatingSuggestions] = useState(false);

  useEffect(() => {
    setHideSuggestions(Boolean(user?.hideWynksProductSuggestions));
  }, [user?.hideWynksProductSuggestions]);

  const handleThemeSelect = (pref) => {
    setThemePreference(pref);
    onBanner?.({
      type: 'success',
      text: `Theme set to ${pref === 'system' ? `System (${theme === 'dark' ? 'Dark' : 'Light'})` : pref === 'dark' ? 'Dark Obsidian' : 'Warm Light'}.`,
    });
  };

  const handleToggleShake = () => {
    const nextVal = !shakeToSwitchTheme;
    if (
      nextVal &&
      typeof DeviceMotionEvent !== 'undefined' &&
      typeof DeviceMotionEvent.requestPermission === 'function'
    ) {
      DeviceMotionEvent.requestPermission()
        .then((response) => {
          if (response === 'granted') {
            setShakeToSwitchTheme(true);
            onBanner?.({ type: 'success', text: 'Shake-to-switch theme enabled.' });
          } else {
            onBanner?.({ type: 'error', text: 'Device motion permission was denied.' });
          }
        })
        .catch(() => {
          setShakeToSwitchTheme(true);
          onBanner?.({ type: 'success', text: 'Shake-to-switch theme enabled.' });
        });
    } else {
      setShakeToSwitchTheme(nextVal);
      onBanner?.({
        type: 'success',
        text: nextVal ? 'Shake-to-switch theme enabled.' : 'Shake-to-switch theme disabled.',
      });
    }
  };

  const handleToggleHideSuggestions = async () => {
    const nextVal = !hideSuggestions;
    setHideSuggestions(nextVal);
    setIsUpdatingSuggestions(true);
    try {
      const updated = await userService.updateMyProfile({
        hideWynksProductSuggestions: nextVal,
      });
      if (setUser && user) {
        setUser({
          ...user,
          ...(updated || {}),
          hideWynksProductSuggestions: nextVal,
        });
      }
      onBanner?.({
        type: 'success',
        text: nextVal
          ? 'Product suggestions hidden on Wynks.'
          : 'Product suggestions enabled on Wynks.',
      });
    } catch (err) {
      setHideSuggestions(!nextVal);
      onBanner?.({
        type: 'error',
        text: err?.message || 'Unable to save Wynks display preference.',
      });
    } finally {
      setIsUpdatingSuggestions(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="settings-section-appearance">
      <div className="bg-[var(--bg-card)] border border-[var(--border-line)] rounded-3xl p-5 shadow-sm space-y-4">
        <h3 className="font-bold text-sm text-[var(--text-main)] flex items-center gap-2">
          <Globe className="w-4 h-4 text-[var(--brand-primary)]" />
          <span>Display, Theme &amp; Language</span>
        </h3>

        <div className="divide-y divide-[var(--border-line)] text-xs">
          {/* Theme selector: Light / Dark / System */}
          <div className="py-3.5 first:pt-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <span className="font-semibold block text-[var(--text-main)]">Appearance Theme</span>
              <span className="text-[var(--text-muted)]">
                Active palette: {theme === 'dark' ? 'Dark Obsidian' : 'Warm Minimal Cream'}
              </span>
            </div>

            <div className="inline-flex rounded-xl p-1 bg-[var(--bg-secondary)] border border-[var(--border-line)]">
              {THEME_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = (themePreference || theme) === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleThemeSelect(opt.id)}
                    aria-pressed={active}
                    className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition-colors ${
                      active
                        ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Language Toggle */}
          <div className="py-3.5 flex items-center justify-between gap-3">
            <div>
              <span className="font-semibold block text-[var(--text-main)]">Language (भाषा)</span>
              <span className="text-[var(--text-muted)]">
                Switch WYNKIE interface between English and Hindi
              </span>
            </div>

            <div className="flex rounded-xl overflow-hidden border border-[var(--border-line)] shrink-0">
              <button
                type="button"
                onClick={() => {
                  setLanguage('en');
                  onBanner?.({ type: 'success', text: 'Language switched to English.' });
                }}
                aria-pressed={language === 'en'}
                className={`px-3 py-1.5 font-bold ${
                  language === 'en'
                    ? 'bg-[var(--brand-primary)] text-white'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => {
                  setLanguage('hi');
                  onBanner?.({ type: 'success', text: 'भाषा हिन्दी में बदली गई।' });
                }}
                aria-pressed={language === 'hi'}
                className={`px-3 py-1.5 font-bold ${
                  language === 'hi'
                    ? 'bg-[var(--brand-primary)] text-white'
                    : 'bg-[var(--bg-secondary)] text-[var(--text-muted)]'
                }`}
              >
                हिन्दी
              </button>
            </div>
          </div>

          {/* Shake to Switch Theme */}
          <div className="py-3.5 flex items-center justify-between gap-4">
            <div>
              <span className="font-semibold text-[var(--text-main)] flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                <span>Shake to Switch Theme</span>
              </span>
              <span className="text-[var(--text-muted)] block pt-0.5">
                Optional mobile gesture to toggle light and dark mode on supported devices
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={shakeToSwitchTheme}
              aria-label="Toggle shake to switch theme"
              onClick={handleToggleShake}
              className={`w-11 h-6 rounded-full transition-colors relative p-0.5 shrink-0 ${
                shakeToSwitchTheme
                  ? 'bg-[var(--brand-primary)]'
                  : 'bg-[var(--bg-secondary)] border border-[var(--border-line)]'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                  shakeToSwitchTheme ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Wynks Product Suggestions Preference */}
          <div className="py-3.5 last:pb-1 flex items-center justify-between gap-4">
            <div>
              <span className="font-semibold text-[var(--text-main)] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                <span>Hide Product Suggestions on Wynks</span>
              </span>
              <span className="text-[var(--text-muted)] block pt-0.5">
                Keep tagged shopping overlays minimized while watching Wynks videos
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={hideSuggestions}
              aria-label="Hide product suggestions on Wynks"
              disabled={isUpdatingSuggestions}
              onClick={handleToggleHideSuggestions}
              className={`w-11 h-6 rounded-full transition-colors relative p-0.5 shrink-0 disabled:opacity-60 ${
                hideSuggestions
                  ? 'bg-[var(--brand-primary)]'
                  : 'bg-[var(--bg-secondary)] border border-[var(--border-line)]'
              }`}
            >
              <span
                className={`flex items-center justify-center w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                  hideSuggestions ? 'translate-x-5' : 'translate-x-0'
                }`}
              >
                {isUpdatingSuggestions && <Loader2 className="w-3 h-3 animate-spin text-[var(--brand-primary)]" />}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AppearanceSection;
