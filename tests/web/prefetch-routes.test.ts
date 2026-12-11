import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  scheduleBackgroundPrefetch,
  shouldSkipBackgroundPrefetch,
} from "../../src/web/lib/prefetchRoutes";

describe("prefetchRoutes", () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;

  beforeEach(() => {
    vi.useFakeTimers();
    (globalThis as unknown as { window: unknown }).window = {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    (globalThis as unknown as { document: unknown }).document = {
      readyState: "complete",
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    (globalThis as unknown as { window: unknown }).window = originalWindow;
    (globalThis as unknown as { document: unknown }).document =
      originalDocument;
  });

  it("skips prefetching on save-data or 2g connections", () => {
    expect(shouldSkipBackgroundPrefetch(undefined)).toBe(false);
    expect(shouldSkipBackgroundPrefetch({ effectiveType: "4g" })).toBe(false);
    expect(shouldSkipBackgroundPrefetch({ saveData: true })).toBe(true);
    expect(shouldSkipBackgroundPrefetch({ effectiveType: "2g" })).toBe(true);
    expect(shouldSkipBackgroundPrefetch({ effectiveType: "slow-2g" })).toBe(
      true,
    );
  });

  it("prefetches loaders in batches asynchronously and tolerates failures", async () => {
    const order: string[] = [];
    const loaders = [
      async () => {
        order.push("a");
      },
      async () => {
        order.push("b");
        throw new Error("transient network error");
      },
      async () => {
        order.push("c");
      },
    ];

    const cancel = scheduleBackgroundPrefetch(loaders, {
      batchSize: 2,
      initialDelayMs: 100,
      batchDelayMs: 50,
      connection: { effectiveType: "4g", saveData: false },
    });

    expect(order).toEqual([]);
    await vi.advanceTimersByTimeAsync(100);
    expect(order).toEqual(["a", "b"]);
    await vi.advanceTimersByTimeAsync(50);
    expect(order).toEqual(["a", "b", "c"]);
    cancel();
  });

  it("cancels pending prefetch batches on cleanup", async () => {
    const called: string[] = [];
    const loaders = [
      async () => {
        called.push("a");
      },
      async () => {
        called.push("b");
      },
    ];

    const cancel = scheduleBackgroundPrefetch(loaders, {
      batchSize: 1,
      initialDelayMs: 100,
      batchDelayMs: 50,
      connection: null,
    });

    await vi.advanceTimersByTimeAsync(100);
    expect(called).toEqual(["a"]);
    cancel();
    await vi.advanceTimersByTimeAsync(200);
    expect(called).toEqual(["a"]);
  });

  it("always loads priorityLoaders immediately even when saveData is enabled", async () => {
    const called: string[] = [];
    const cancel = scheduleBackgroundPrefetch(
      [
        async () => {
          called.push("bg");
        },
      ],
      {
        priorityLoaders: [
          async () => {
            called.push("login");
          },
          async () => {
            called.push("island");
          },
        ],
        initialDelayMs: 100,
        connection: { saveData: true },
      },
    );

    await Promise.resolve();
    expect(called).toEqual(["login", "island"]);
    await vi.advanceTimersByTimeAsync(500);
    expect(called).toEqual(["login", "island"]);
    cancel();
  });
});
