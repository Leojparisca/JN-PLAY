import { useCallback, useEffect, useState } from 'react';
import {
  ResolvedTheme,
  THEME_STORAGE_KEY,
  ThemePreference,
  applyThemeToDocument,
  loadThemePreference,
  saveThemePreference,
} from '../../infrastructure/preferences/themePreferences';

export function useThemePreference() {
  const [preference, setPreferenceState] = useState<ThemePreference>(() => loadThemePreference());
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() =>
    applyThemeToDocument(loadThemePreference()),
  );

  const setPreference = useCallback((next: ThemePreference) => {
    saveThemePreference(next);
    setPreferenceState(next);
    setResolvedTheme(applyThemeToDocument(next));
  }, []);

  useEffect(() => {
    setResolvedTheme(applyThemeToDocument(preference));

    if (preference !== 'system' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onMediaChange = () => {
      setResolvedTheme(applyThemeToDocument('system'));
    };
    media.addEventListener?.('change', onMediaChange);
    return () => media.removeEventListener?.('change', onMediaChange);
  }, [preference]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return;
      const updated = loadThemePreference();
      setPreferenceState(updated);
      setResolvedTheme(applyThemeToDocument(updated));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  return { preference, resolvedTheme, setPreference };
}
