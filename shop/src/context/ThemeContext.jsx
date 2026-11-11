import React, { createContext, useContext, useEffect, useState } from 'react';

const ThemeContext = createContext(undefined);

export const THEME_STORAGE_KEY = 'wynkie-theme';
export const SHAKE_THEME_STORAGE_KEY = 'wynkie-shake-theme-enabled';

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(() => {
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY);
      if (stored === 'light' || stored === 'dark') {
        return stored;
      }
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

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
    const root = document.documentElement;
    root.setAttribute('data-theme', newTheme);
    if (newTheme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  };

  const setTheme = (newTheme) => {
    setThemeState(newTheme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, newTheme);
    } catch {
      // ignore storage quota issues
    }
    applyTheme(newTheme);
  };

  const toggleTheme = () => {
    setTheme(theme === 'light' ? 'dark' : 'light');
  };

  // Optional Shake-to-Switch Theme (Phase 5.1)
  useEffect(() => {
    if (!shakeToSwitchTheme || typeof window === 'undefined') return;

    let lastX = null;
    let lastY = null;
    let lastZ = null;
    let lastUpdate = 0;
    let lastShakeTime = 0;
    const SHAKE_THRESHOLD = 15; // acceleration threshold in m/s^2
    const COOLDOWN_MS = 1500;

    const handleMotion = (event) => {
      const current = event.accelerationIncludingGravity;
      if (!current) return;

      const now = Date.now();
      if (now - lastUpdate < 100) return; // Sample at ~10Hz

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

    // Listen to OS system theme changes if user hasn't explicitly stored an override
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleSystemChange = (e) => {
      const stored = localStorage.getItem(THEME_STORAGE_KEY);
      if (!stored) {
        const sysTheme = e.matches ? 'dark' : 'light';
        setThemeState(sysTheme);
        applyTheme(sysTheme);
      }
    };

    mediaQuery.addEventListener('change', handleSystemChange);
    return () => mediaQuery.removeEventListener('change', handleSystemChange);
  }, [theme]);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        isDark: theme === 'dark',
        toggleTheme,
        setTheme,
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

