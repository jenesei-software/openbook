import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { type AppLocale, DEFAULT_LOCALE, detectLocale, normalizeLocale } from './detect-locale';
import { type MessageKey, messages } from './messages';

export type Locale = AppLocale;
const STORAGE_KEY = 'ob_locale';

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function readInitialLocale(): Locale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    const normalized = normalizeLocale(stored);
    if (normalized) {
      if (stored !== normalized) window.localStorage.setItem(STORAGE_KEY, normalized);
      return normalized;
    }
  } catch {
    // Storage can be unavailable in private modes; fall through to browser detection.
  }
  const languages = window.navigator.languages?.length
    ? window.navigator.languages
    : window.navigator.language
      ? [window.navigator.language]
      : [];
  return detectLocale(languages);
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readInitialLocale);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, next);
      document.documentElement.lang = next;
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const t = useCallback(
    (key: MessageKey, params?: Record<string, string | number>) => {
      const dictionary = locale === 'en-US' ? messages['en-US'] : messages['ru-RU'];
      let text: string = dictionary[key] ?? messages['ru-RU'][key] ?? key;
      if (params) {
        for (const [name, value] of Object.entries(params)) {
          text = text.replaceAll(`{${name}}`, String(value));
        }
      }
      return text;
    },
    [locale],
  );

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useI18n must be used inside I18nProvider');
  return context;
}
