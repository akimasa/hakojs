/**
 * 自島艦船の透過表示設定 (Perl hako-main.cgi / hako-map.cgi / hako-top.cgi の MYSHIP クッキー相当)
 *
 * Perl 側の仕様:
 * - MYSHIP=(0) または未設定: 自島艦船を透過させる (transparentOwnShips = true、デフォルト)
 * - MYSHIP=(1): 自島艦船を透過させない (transparentOwnShips = false)
 */

export const MYSHIP_STORAGE_KEY = "hakojs_myship";
export const DEFAULT_TRANSPARENT_OWN_SHIPS = true;

function resolveStorage(): Storage | null {
  if (typeof localStorage === "undefined") return null;
  try {
    return localStorage;
  } catch {
    return null;
  }
}

export function readTransparentOwnShips(
  storage?: Pick<Storage, "getItem"> | null,
): boolean {
  const target = storage === undefined ? resolveStorage() : storage;
  if (!target) return DEFAULT_TRANSPARENT_OWN_SHIPS;
  try {
    const raw = target.getItem(MYSHIP_STORAGE_KEY);
    if (raw === "1") return false;
    if (raw === "0") return true;
    return DEFAULT_TRANSPARENT_OWN_SHIPS;
  } catch {
    return DEFAULT_TRANSPARENT_OWN_SHIPS;
  }
}

export function writeTransparentOwnShips(
  transparent: boolean,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  const target = storage === undefined ? resolveStorage() : storage;
  if (!target) return;
  try {
    target.setItem(MYSHIP_STORAGE_KEY, transparent ? "0" : "1");
  } catch {
    // SSR / ストレージ無効環境では安全に無視する
  }
}
