import { Fragment, type ReactNode } from "react";
import { parseHistoryEvent, parseLogEvent } from "../../i18n/events";
import type { LocaleBundle, LogPart } from "../../i18n/types";
import { useI18n } from "../i18n/I18nContext";
import type { LogEntryDto } from "../lib/api";

export function renderLogHtml(html: string): ReactNode {
  const tokenRegex = /(<span class="([^"]*)">|<\/span>|<b>|<\/b>|<B>|<\/B>)/g;
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let currentClass: string | null = null;
  let isBold = false;
  let keyCounter = 0;

  for (const match of html.matchAll(tokenRegex)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      const text = html.slice(lastIndex, idx);
      const className = currentClass ?? undefined;
      nodes.push(
        isBold ? (
          <b key={`t-${keyCounter++}`} className={className}>
            {text}
          </b>
        ) : (
          <span key={`t-${keyCounter++}`} className={className}>
            {text}
          </span>
        ),
      );
    }

    const token = match[1];
    if (token.startsWith("<span")) {
      currentClass = match[2] ?? null;
    } else if (token === "</span>") {
      currentClass = null;
    } else if (token === "<b>" || token === "<B>") {
      isBold = true;
    } else if (token === "</b>" || token === "</B>") {
      isBold = false;
    }

    lastIndex = idx + token.length;
  }

  if (lastIndex < html.length) {
    nodes.push(
      <Fragment key={`t-${keyCounter++}`}>{html.slice(lastIndex)}</Fragment>,
    );
  }

  return nodes;
}

export function renderLogParts(parts: LogPart[]): ReactNode {
  return parts.map((part, idx) => {
    if (typeof part === "string") {
      return <Fragment key={`p-${idx}`}>{part}</Fragment>;
    }
    if (part.style === "bold") {
      return <b key={`p-${idx}`}>{part.text}</b>;
    }
    return (
      <span key={`p-${idx}`} className={part.style}>
        {part.text}
      </span>
    );
  });
}

export function renderLogEntry(raw: string, locale: LocaleBundle): ReactNode {
  const event = parseLogEvent(raw);
  if (event) {
    const formatter = locale.logs[event.kind] as (e: typeof event) => LogPart[];
    return renderLogParts(formatter(event));
  }
  return renderLogHtml(raw);
}

export function renderHistoryEntry(
  raw: string,
  locale: LocaleBundle,
): ReactNode {
  const event = parseHistoryEvent(raw);
  if (event) {
    const formatter = locale.history[event.kind] as (
      e: typeof event,
    ) => LogPart[];
    return renderLogParts(formatter(event));
  }
  return renderLogHtml(raw);
}

interface LogListProps {
  logs: LogEntryDto[];
}

export function LogList({ logs }: LogListProps) {
  const { locale } = useI18n();

  if (logs.length === 0) {
    return <div>{locale.ui.noRecords}</div>;
  }

  const ordered = logs.slice().reverse();
  const groups: Array<{ turn: number; entries: LogEntryDto[] }> = [];
  for (const item of ordered) {
    const last = groups[groups.length - 1];
    if (last && last.turn === item.turn) {
      last.entries.push(item);
    } else {
      groups.push({ turn: item.turn, entries: [item] });
    }
  }

  return (
    <div className="space-y-2">
      {groups.map((group) => (
        <div key={`turn-group-${group.turn}`}>
          <div className="font-bold border-b border-[var(--border-color)] mb-1">
            {locale.ui.logList.turnPrefix(group.turn)}
          </div>
          {group.entries.map((item, idx) => (
            <div key={`${item.turn}-${item.id}-${idx}`}>
              <span className="number">
                {locale.ui.logList.turnPrefix(item.turn)}
                {item.secret && <b>{locale.ui.logList.secretBadge}</b>}
              </span>
              {locale.ui.logList.separator}
              {renderLogEntry(item.log, locale)}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
