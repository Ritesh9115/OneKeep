import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { createShakeDetector, isShakeSupported, requestMotionAccess } from '../lib/shakeDetector';

export const ThemeContext = createContext(undefined);

export const THEME_STORAGE_KEY = 'wynkie-theme';
export const SHAKE_THEME_STORAGE_KEY = 'wynkie-shake-theme-enabled';

function getSystemTheme() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function applyTheme(newTheme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', newTheme);
  if (newTheme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

export function ThemeProvider({ children }) {
  const [themePreference, setThemePreferenceState] = useState(() => {
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === 'light' || stored === 'dark' || stored === 'system') {
        return stored;
      }
      return 'system';
    } catch {
      return 'light';
    }
  });

  const [systemTheme, setSystemTheme] = useState(getSystemTheme);

  const theme = themePreference === 'system' ? systemTheme : themePreference;

  const [shakeToSwitchTheme, setShakeToSwitchThemeState] = useState(() => {
    try {
      return localStorage.getItem(SHAKE_THEME_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const setShakeToSwitchTheme = (enabled) => {
    setShakeToSwitchThemeState(enabled);
    try {
      localStorage.setItem(SHAKE_THEME_STORAGE_KEY, enabled ? 'true' : 'false');
    } catch {}
  };

  const setThemePreference = useCallback((pref) => {
    const validPref = pref === 'dark' || pref === 'light' || pref === 'system' ? pref : 'system';
    setThemePreferenceState(validPref);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, validPref);
    } catch {
      // ignore storage quota issues
    }
    const resolved = validPref === 'system' ? getSystemTheme() : validPref;
    setSystemTheme(getSystemTheme());
    applyTheme(resolved);
  }, []);

  const setTheme = (newTheme) => {
    setThemePreference(newTheme);
  };

  const toggleTheme = () => {
    setThemePreference(theme === 'light' ? 'dark' : 'light');
  };

  const themeRef = React.useRef(theme);
  themeRef.current = theme;

  // Optional shake gesture (stays on until the user turns it off)
  useEffect(() => {
    if (!shakeToSwitchTheme || !isShakeSupported()) return undefined;

    const handleMotion = createShakeDetector(() => {
      if (document.hidden) return;
      setThemePreference(themeRef.current === 'light' ? 'dark' : 'light');
      navigator.vibrate?.(40);
    });
    const onMotion = (event) => handleMotion(event);
    window.addEventListener('devicemotion', onMotion);

    // iPhones forget motion access whenever the page reloads, so ask again on the first tap
    const onFirstTap = () => {
      requestMotionAccess();
    };
    const needsPermission = typeof DeviceMotionEvent.requestPermission === 'function';
    if (needsPermission) window.addEventListener('click', onFirstTap, { once: true });

    return () => {
      window.removeEventListener('devicemotion', onMotion);
      window.removeEventListener('click', onFirstTap);
    };
  }, [shakeToSwitchTheme, setThemePreference]);

  useEffect(() => {
    applyTheme(theme);

    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleSystemChange = (e) => {
      const sysTheme = e.matches ? 'dark' : 'light';
      setSystemTheme(sysTheme);
      if (themePreference === 'system') {
        applyTheme(sysTheme);
      }
    };

    mediaQuery.addEventListener('change', handleSystemChange);
    return () => mediaQuery.removeEventListener('change', handleSystemChange);
  }, [theme, themePreference]);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        themePreference,
        isDark: theme === 'dark',
        toggleTheme,
        setTheme,
        setThemePreference,
        shakeToSwitchTheme,
        setShakeToSwitchTheme,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}

export function useOptionalTheme() {
  return useContext(ThemeContext);
}
