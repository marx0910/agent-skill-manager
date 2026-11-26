import { createContext, type ReactNode, useContext, useLayoutEffect, useState } from 'react';
import { defaultLocale, locales, resolveLocale } from './locales/index.mjs';

const LOCALE_KEY = 'skill-dock-locale';
export const desktopShell = document.documentElement.dataset.shell === 'macos';
export const desktopAppName = 'Agent skill manager';
export type Locale = keyof typeof locales;
export type Copy = typeof locales.en.copy;

const LocaleContext = createContext<{ locale: Locale; setLocale: (value: Locale) => void } | null>(null);

function loadLocale() {
  try {
    return resolveLocale(localStorage.getItem(LOCALE_KEY));
  } catch {
    return defaultLocale;
  }
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(loadLocale);
  useLayoutEffect(() => {
    const { app } = locales[locale].copy;
    document.documentElement.lang = locale;
    document.title = desktopShell ? desktopAppName : app.name;
    document.querySelector('meta[name="description"]')?.setAttribute('content', app.description);
    try {
      localStorage.setItem(LOCALE_KEY, locale);
    } catch { /* Keep the in-memory preference. */ }
  }, [locale]);

  return <LocaleContext.Provider value={{ locale, setLocale }}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  const value = useContext(LocaleContext);
  if (!value) throw new Error('LocaleProvider is required');
  return { ...value, copy: locales[value.locale].copy };
}
