export const SKIN_KEYS = [
  "standard",
  "khako",
  "khako2",
  "ra",
  "space",
  "ocean",
] as const;

export type SkinKey = (typeof SKIN_KEYS)[number];

export const STORAGE_SKIN = "hakojs_skin";
export const SKIN_CHANGE_EVENT = "hakojs-skin-change";

export function readSkin(): SkinKey {
  if (typeof localStorage === "undefined") return "standard";
  const saved = localStorage.getItem(STORAGE_SKIN);
  return SKIN_KEYS.includes(saved as SkinKey) ? (saved as SkinKey) : "standard";
}

export function writeSkin(skin: SkinKey): void {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.skin = skin;
  }
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(STORAGE_SKIN, skin);
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<SkinKey>(SKIN_CHANGE_EVENT, { detail: skin }),
    );
  }
}
