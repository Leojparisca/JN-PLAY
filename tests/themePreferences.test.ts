import { beforeEach, describe, expect, it } from 'vitest';
import {
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  loadThemePreference,
  resolveTheme,
  saveThemePreference,
} from '../src/infrastructure/preferences/themePreferences';

describe('themePreferences', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.dataset.theme = 'light';
  });

  it('usa light por defecto cuando no hay preferencia guardada', () => {
    expect(loadThemePreference()).toBe('light');
  });

  it('guarda y carga correctamente light, dark y system', () => {
    saveThemePreference('dark');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(loadThemePreference()).toBe('dark');

    saveThemePreference('system');
    expect(loadThemePreference()).toBe('system');
  });

  it('aplica data-theme en documentElement al cambiar a modo oscuro', () => {
    expect(resolveTheme('dark')).toBe('dark');
    const applied = applyThemeToDocument('dark');
    expect(applied).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});
