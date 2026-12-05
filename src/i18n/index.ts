import { parseHistoryEvent, parseLogEvent } from "./events";
import { en } from "./locales/en";
import { ja } from "./locales/ja";
import { getLocale, registerLocale } from "./registry";
import type { ErrorCode, LocaleBundle, LogPart } from "./types";

registerLocale(ja);
registerLocale(en);

export * from "./events";
export * from "./registry";
export * from "./types";
export { en, ja };

export function partsToPlainText(parts: LogPart[]): string {
  return parts
    .map((part) => (typeof part === "string" ? part : part.text))
    .join("");
}

function stripLegacyHtml(html: string): string {
  return html.replace(/<[^>]+>/g, "");
}

export function formatLogParts(
  raw: string,
  locale: LocaleBundle = getLocale(),
): LogPart[] | null {
  const event = parseLogEvent(raw);
  if (!event) {
    return null;
  }
  const formatter = locale.logs[event.kind] as (e: typeof event) => LogPart[];
  return formatter(event);
}

export function formatLogText(
  raw: string,
  locale: LocaleBundle = getLocale(),
): string {
  const parts = formatLogParts(raw, locale);
  if (parts) {
    return partsToPlainText(parts);
  }
  return stripLegacyHtml(raw);
}

export function formatHistoryParts(
  raw: string,
  locale: LocaleBundle = getLocale(),
): LogPart[] | null {
  const event = parseHistoryEvent(raw);
  if (!event) {
    return null;
  }
  const formatter = locale.history[event.kind] as (
    e: typeof event,
  ) => LogPart[];
  return formatter(event);
}

export function formatHistoryText(
  raw: string,
  locale: LocaleBundle = getLocale(),
): string {
  const parts = formatHistoryParts(raw, locale);
  if (parts) {
    return partsToPlainText(parts);
  }
  return stripLegacyHtml(raw);
}

export function formatError(
  errCode: ErrorCode,
  locale: LocaleBundle = getLocale(),
): string {
  return locale.errors[errCode] ?? errCode;
}
