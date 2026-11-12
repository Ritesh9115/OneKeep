import React, { createContext, useContext, useEffect, useState } from 'react';

export const ThemeContext = createContext(undefined);

export const THEME_STORAGE_KEY = 'wynkie-theme';
export const SHAKE_THEME_STORAGE_KEY = 'wynkie-shake-theme-enabled';

function getSystemTheme() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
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

  const applyTheme = (newTheme) => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.setAttribute('data-theme', newTheme);
    if (newTheme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  };

  const setThemePreference = (pref) => {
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
  };

  const setTheme = (newTheme) => {
    setThemePreference(newTheme);
  };

  const toggleTheme = () => {
    setThemePreference(theme === 'light' ? 'dark' : 'light');
  };

  // Optional Shake-to-Switch Theme (Phase 5.1)
  useEffect(() => {
    if (!shakeToSwitchTheme || typeof window === 'undefined') return;

    let lastX = null;
    let lastY = null;
    let lastZ = null;
    let lastUpdate = 0;
    let lastShakeTime = 0;
    const SHAKE_THRESHOLD = 15;
    const COOLDOWN_MS = 1500;

    const handleMotion = (event) => {
      const current = event.accelerationIncludingGravity;
      if (!current) return;

      const now = Date.now();
      if (now - lastUpdate < 100) return;

      const diffTime = now - lastUpdate;
      lastUpdate = now;

      if (lastX !== null && lastY !== null && lastZ !== null) {
        const deltaX = Math.abs(current.x - lastX);
        const deltaY = Math.abs(current.y - lastY);
        const deltaZ = Math.abs(current.z - lastZ);
        const speed = ((deltaX + deltaY + deltaZ) / diffTime) * 1000;

        if (speed > SHAKE_THRESHOLD && now - lastShakeTime > COOLDOWN_MS) {
          lastShakeTime = now;
          toggleTheme();
        }
      }

      lastX = current.x;
      lastY = current.y;
      lastZ = current.z;
    };

    window.addEventListener('devicemotion', handleMotion, false);
    return () => window.removeEventListener('devicemotion', handleMotion, false);
  }, [shakeToSwitchTheme, theme]);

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
