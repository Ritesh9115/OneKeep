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

  const themeRef = React.useRef(theme);
  themeRef.current = theme;

  // Optional 4-Shake-to-Switch Theme (persistent ON until user disables)
  useEffect(() => {
    if (!shakeToSwitchTheme || typeof window === 'undefined') return;

    let lastX = null;
    let lastY = null;
    let lastZ = null;
    let lastUpdate = 0;
    let lastShakePeak = 0;
    let lastToggleTime = 0;
    let shakeCount = 0;
    let firstShakeTime = 0;
    const SHAKE_THRESHOLD = 14;
    const REQUIRED_SHAKES = 4;
    const SHAKE_WINDOW_MS = 3000;
    const MIN_SHAKE_GAP_MS = 180;
    const TOGGLE_COOLDOWN_MS = 1500;

    const handleMotion = (event) => {
      const current = event.accelerationIncludingGravity || event.acceleration;
      if (!current || current.x == null || current.y == null || current.z == null) return;

      const now = Date.now();
      if (now - lastUpdate < 60) return;

      const diffTime = Math.max(1, now - lastUpdate);
      lastUpdate = now;

      if (lastX !== null && lastY !== null && lastZ !== null) {
        const deltaX = Math.abs(current.x - lastX);
        const deltaY = Math.abs(current.y - lastY);
        const deltaZ = Math.abs(current.z - lastZ);
        const speed = ((deltaX + deltaY + deltaZ) / diffTime) * 1000;

        if (
          speed > SHAKE_THRESHOLD &&
          now - lastShakePeak > MIN_SHAKE_GAP_MS &&
          now - lastToggleTime > TOGGLE_COOLDOWN_MS
        ) {
          lastShakePeak = now;
          if (shakeCount === 0 || now - firstShakeTime > SHAKE_WINDOW_MS) {
            firstShakeTime = now;
            shakeCount = 1;
          } else {
            shakeCount += 1;
          }

          if (shakeCount >= REQUIRED_SHAKES) {
            shakeCount = 0;
            firstShakeTime = 0;
            lastToggleTime = now;
            setThemePreference(themeRef.current === 'light' ? 'dark' : 'light');
          }
        }
      }

      lastX = current.x;
      lastY = current.y;
      lastZ = current.z;
    };

    window.addEventListener('devicemotion', handleMotion, false);
    return () => window.removeEventListener('devicemotion', handleMotion, false);
  }, [shakeToSwitchTheme]);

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
