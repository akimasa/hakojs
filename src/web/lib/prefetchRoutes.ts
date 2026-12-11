export type RouteLoader = () => Promise<unknown>;

interface NetworkConnectionLike {
  saveData?: boolean;
  effectiveType?: string;
}

export function shouldSkipBackgroundPrefetch(
  connection?: NetworkConnectionLike | null,
): boolean {
  if (!connection) return false;
  if (connection.saveData) return true;
  return (
    connection.effectiveType === "slow-2g" || connection.effectiveType === "2g"
  );
}

interface PrefetchOptions {
  /** 回線設定に関わらずマウント直後に必ず非同期読み込みする高優先ローダー */
  priorityLoaders?: readonly RouteLoader[];
  batchSize?: number;
  initialDelayMs?: number;
  batchDelayMs?: number;
  connection?: NetworkConnectionLike | null;
}

function runLoaderSafely(load: RouteLoader): Promise<unknown> {
  return Promise.resolve()
    .then(() => load())
    .catch(() => {});
}

/**
 * 初期画面の描画・通信を妨げないよう、高優先ルート（/login, /island/:id など）は
 * マウント直後に必ず非同期読み込みし、残りのルートチャンクはアイドル時に
 * バックグラウンドで非同期プリフェッチする。
 */
export function scheduleBackgroundPrefetch(
  loaders: readonly RouteLoader[],
  options: PrefetchOptions = {},
): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const priorityLoaders = options.priorityLoaders ?? [];
  for (const load of priorityLoaders) {
    void runLoaderSafely(load);
  }

  if (loaders.length === 0) {
    return () => {};
  }

  const connection =
    options.connection !== undefined
      ? options.connection
      : (
          navigator as Navigator & {
            connection?: NetworkConnectionLike;
          }
        ).connection;

  if (shouldSkipBackgroundPrefetch(connection)) {
    return () => {};
  }

  const batchSize = Math.max(1, options.batchSize ?? 3);
  const initialDelayMs = options.initialDelayMs ?? 1200;
  const batchDelayMs = options.batchDelayMs ?? 250;

  let cancelled = false;
  let index = 0;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let idleId: number | null = null;

  const scheduleIdle = (cb: () => void, delayMs: number) => {
    timerId = setTimeout(() => {
      timerId = null;
      if (cancelled) return;
      if (typeof window.requestIdleCallback === "function") {
        idleId = window.requestIdleCallback(
          () => {
            idleId = null;
            if (!cancelled) cb();
          },
          { timeout: 2000 },
        );
      } else {
        cb();
      }
    }, delayMs);
  };

  const runNextBatch = () => {
    if (cancelled || index >= loaders.length) return;
    const batch = loaders.slice(index, index + batchSize);
    index += batch.length;
    void Promise.allSettled(batch.map(runLoaderSafely)).then(() => {
      if (!cancelled && index < loaders.length) {
        scheduleIdle(runNextBatch, batchDelayMs);
      }
    });
  };

  const start = () => {
    if (!cancelled) {
      scheduleIdle(runNextBatch, initialDelayMs);
    }
  };

  if (
    typeof document !== "undefined" &&
    document.readyState !== "complete" &&
    typeof window.addEventListener === "function"
  ) {
    window.addEventListener("load", start, { once: true });
  } else {
    start();
  }

  return () => {
    cancelled = true;
    if (typeof window.removeEventListener === "function") {
      window.removeEventListener("load", start);
    }
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (idleId !== null && typeof window.cancelIdleCallback === "function") {
      window.cancelIdleCallback(idleId);
      idleId = null;
    }
  };
}
