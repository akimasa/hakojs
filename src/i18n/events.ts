import type { HistoryEvent, LogEvent } from "./types";

export function encodeLogEvent(event: LogEvent): string {
  return JSON.stringify(event);
}

export function parseLogEvent(raw: string): LogEvent | null {
  if (!raw.startsWith("{")) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "v" in parsed &&
      (parsed as { v: unknown }).v === 1 &&
      "kind" in parsed &&
      typeof (parsed as { kind: unknown }).kind === "string"
    ) {
      return parsed as LogEvent;
    }
    return null;
  } catch {
    return null;
  }
}

export function encodeHistoryEvent(event: HistoryEvent): string {
  return JSON.stringify(event);
}

export function parseHistoryEvent(raw: string): HistoryEvent | null {
  if (!raw.startsWith("{")) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "v" in parsed &&
      (parsed as { v: unknown }).v === 1 &&
      "kind" in parsed &&
      typeof (parsed as { kind: unknown }).kind === "string"
    ) {
      return parsed as HistoryEvent;
    }
    return null;
  } catch {
    return null;
  }
}
