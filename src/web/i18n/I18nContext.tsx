import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  type ErrorCode,
  getAvailableLocales,
  getLocale,
  type LocaleBundle,
  resolveLocale,
} from "../../i18n";

const LOCALE_STORAGE_KEY = "hakojs_locale";

interface ApiErrorPayload {
  errCode?: string;
  err?: string;
}

interface I18nContextValue {
  locale: LocaleBundle;
  localeCode: string;
  setLocaleCode: (code: string) => void;
  availableLocales: Array<{ code: string; label: string }>;
  resolveApiError: (
    body: ApiErrorPayload | null | undefined,
    fallback: string,
  ) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function detectInitialLocale(): string {
  if (typeof window === "undefined") {
    return resolveLocale(null);
  }
  const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
  if (saved) {
    return resolveLocale(saved);
  }
  return resolveLocale(window.navigator.language);
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [localeCode, setLocaleCodeState] =
    useState<string>(detectInitialLocale);

  const setLocaleCode = useCallback((code: string) => {
    const resolved = resolveLocale(code);
    setLocaleCodeState(resolved);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, resolved);
    }
  }, []);

  const locale = useMemo(() => getLocale(localeCode), [localeCode]);
  const availableLocales = useMemo(() => getAvailableLocales(), []);

  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale.code;
      document.title = locale.ui.appTitle;
    }
  }, [locale]);

  const resolveApiError = useCallback(
    (body: ApiErrorPayload | null | undefined, fallback: string): string => {
      if (body?.errCode && body.errCode in locale.errors) {
        return locale.errors[body.errCode as ErrorCode];
      }
      return body?.err ?? fallback;
    },
    [locale],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      localeCode: locale.code,
      setLocaleCode,
      availableLocales,
      resolveApiError,
    }),
    [locale, setLocaleCode, availableLocales, resolveApiError],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used within an I18nProvider");
  }
  return ctx;
}
