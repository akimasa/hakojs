import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { ja } from "../../i18n/locales/ja";
import { DEFAULT_LOCALE, registerLocale } from "../../i18n/registry";
import type { ErrorCode, LocaleBundle } from "../../i18n/types";

registerLocale(ja);

const AVAILABLE_LOCALES: Array<{ code: string; label: string }> = [
  { code: "ja", label: "日本語" },
  { code: "en", label: "English" },
];

const SUPPORTED_CODES = new Set(AVAILABLE_LOCALES.map((item) => item.code));
const loadedLocales = new Map<string, LocaleBundle>([[ja.code, ja]]);

function resolveSupportedLocale(preferred?: string | null): string {
  if (!preferred) return DEFAULT_LOCALE;
  if (SUPPORTED_CODES.has(preferred)) return preferred;
  const base = preferred.split(/[-_]/)[0]?.toLowerCase();
  if (base && SUPPORTED_CODES.has(base)) return base;
  return DEFAULT_LOCALE;
}

async function loadLocaleBundle(code: string): Promise<LocaleBundle> {
  const cached = loadedLocales.get(code);
  if (cached) return cached;
  if (code === "en") {
    const mod = await import("../../i18n/locales/en");
    registerLocale(mod.en);
    loadedLocales.set("en", mod.en);
    return mod.en;
  }
  return ja;
}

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
    return DEFAULT_LOCALE;
  }
  const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
  if (saved) {
    return resolveSupportedLocale(saved);
  }
  return resolveSupportedLocale(window.navigator.language);
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [localeCode, setLocaleCodeState] =
    useState<string>(detectInitialLocale);
  const [locale, setLocale] = useState<LocaleBundle>(
    () => loadedLocales.get(detectInitialLocale()) ?? ja,
  );

  const setLocaleCode = useCallback((code: string) => {
    const resolved = resolveSupportedLocale(code);
    setLocaleCodeState(resolved);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, resolved);
    }
  }, []);

  useEffect(() => {
    const cached = loadedLocales.get(localeCode);
    if (cached) {
      setLocale(cached);
      return;
    }
    let cancelled = false;
    void loadLocaleBundle(localeCode).then((bundle) => {
      if (!cancelled) {
        setLocale(bundle);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [localeCode]);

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
      availableLocales: AVAILABLE_LOCALES,
      resolveApiError,
    }),
    [locale, setLocaleCode, resolveApiError],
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
