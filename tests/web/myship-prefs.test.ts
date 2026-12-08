import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_TRANSPARENT_OWN_SHIPS,
  MYSHIP_STORAGE_KEY,
  readTransparentOwnShips,
  writeTransparentOwnShips,
} from "../../src/web/lib/myshipPrefs";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe("MYSHIP ship transparency preference persistence (Perl hako-main.cgi / w1_09)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns default true (transparent) when unset in localStorage", () => {
    expect(DEFAULT_TRANSPARENT_OWN_SHIPS).toBe(true);
    expect(readTransparentOwnShips()).toBe(true);
  });

  it("persists and restores transparentOwnShips using Perl MYSHIP semantics (0=transparent, 1=opaque)", () => {
    writeTransparentOwnShips(false);
    expect(localStorage.getItem(MYSHIP_STORAGE_KEY)).toBe("1");
    expect(readTransparentOwnShips()).toBe(false);

    writeTransparentOwnShips(true);
    expect(localStorage.getItem(MYSHIP_STORAGE_KEY)).toBe("0");
    expect(readTransparentOwnShips()).toBe(true);
  });

  it("falls back to default true for unrecognized stored values", () => {
    for (const invalid of ["", "true", "false", "2", "invalid"]) {
      localStorage.setItem(MYSHIP_STORAGE_KEY, invalid);
      expect(readTransparentOwnShips()).toBe(true);
    }
  });

  it("safely falls back when localStorage is undefined (SSR / non-browser environment)", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(readTransparentOwnShips()).toBe(true);
    expect(() => writeTransparentOwnShips(false)).not.toThrow();
    expect(readTransparentOwnShips()).toBe(true);
  });

  it("safely falls back when storage getItem/setItem throws", () => {
    const throwingStorage = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(readTransparentOwnShips(throwingStorage)).toBe(true);
    expect(() =>
      writeTransparentOwnShips(false, throwingStorage),
    ).not.toThrow();
  });

  it("supports explicit storage injection for isolated reads and writes", () => {
    const custom = createMemoryStorage();
    expect(readTransparentOwnShips(custom)).toBe(true);

    writeTransparentOwnShips(false, custom);
    expect(custom.getItem(MYSHIP_STORAGE_KEY)).toBe("1");
    expect(readTransparentOwnShips(custom)).toBe(false);
    // global localStorage is untouched
    expect(readTransparentOwnShips()).toBe(true);
  });
});
