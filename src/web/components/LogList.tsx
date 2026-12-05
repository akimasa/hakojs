import { Fragment, type ReactNode } from "react";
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

interface LogListProps {
  logs: LogEntryDto[];
}

export function LogList({ logs }: LogListProps) {
  if (logs.length === 0) {
    return <div>記録はありません。</div>;
  }

  return (
    <div>
      {logs
        .slice()
        .reverse()
        .map((item, idx) => (
          <div key={`${item.turn}-${item.id}-${idx}`}>
            <span className="number">
              ターン{item.turn}
              {item.secret && <b>(機密)</b>}
            </span>
            ：{renderLogHtml(item.log)}
          </div>
        ))}
    </div>
  );
}
