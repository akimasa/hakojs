import type { LocaleBundle } from "./types";

export const DEFAULT_LOCALE = "ja";

const localeRegistry = new Map<string, LocaleBundle>();

export function registerLocale(bundle: LocaleBundle): void {
  localeRegistry.set(bundle.code, bundle);
}

export function getLocale(code?: string): LocaleBundle {
  if (code) {
    const exact = localeRegistry.get(code);
    if (exact) {
      return exact;
    }
  }
  const fallback = localeRegistry.get(DEFAULT_LOCALE);
  if (!fallback) {
    throw new Error(`Default locale "${DEFAULT_LOCALE}" is not registered.`);
  }
  return fallback;
}

export function getAvailableLocales(): Array<{ code: string; label: string }> {
  return Array.from(localeRegistry.values()).map((b) => ({
    code: b.code,
    label: b.label,
  }));
}

export function resolveLocale(preferred?: string | null): string {
  if (!preferred) {
    return DEFAULT_LOCALE;
  }
  if (localeRegistry.has(preferred)) {
    return preferred;
  }
  const base = preferred.split(/[-_]/)[0]?.toLowerCase();
  if (base && localeRegistry.has(base)) {
    return base;
  }
  return DEFAULT_LOCALE;
}
