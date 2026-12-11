import { sanitizePetImageUrl } from "../../core/community";
import type { SummarySettings } from "./api";

export interface ExtendedPetMonster {
  name: string;
  imageUrl?: string;
  kind: number;
  hp: number;
  maxHp: number;
  atk: number;
  def: number;
  spd: number;
  skl?: number;
  hit?: number;
  exp: number;
  stage: number;
  special?: number;
  away: boolean;
  targetId?: number;
  wins: number;
  losses?: number;
  loses?: number;
  lose?: number;
  esa?: number | string;
  feed?: number | string;
  feedName?: string;
  esaName?: string;
  opponent?: ExtendedPetMonster & { islandId?: number; islandName?: string };
}

export function resolveViewerCustomBg(
  targetProfile: { customBg?: string; useBgImage?: boolean } | null | undefined,
  viewerUseBgImage: boolean | null | undefined,
): string {
  if (!targetProfile?.customBg) return "";
  if (viewerUseBgImage === false) return "";
  return targetProfile.customBg;
}

export function getPetGrowthLabel(
  pet: Pick<ExtendedPetMonster, "atk" | "def" | "spd" | "skl" | "hit"> & {
    stage?: number;
  },
  isJa: boolean,
): string {
  const total = pet.atk + pet.def + pet.spd + (pet.skl ?? pet.hit ?? 0);
  if (total < 12) {
    return isJa ? "幼年" : "Young";
  }
  if (total < 25) {
    return isJa ? "壮年" : "Adult";
  }
  return isJa ? "老年" : "Elder";
}

/**
 * Perl hako-map.cgi:3205-3222: 育成怪獣の外観画像URL解決。
 * カスタム画像URL未設定時は元怪獣の標準画像（硬化ターンは monsterImage2）へフォールバック。
 */
export function resolvePetMonsterImageUrl(
  pet: Pick<ExtendedPetMonster, "imageUrl" | "kind" | "special">,
  turn: number,
  settings: Pick<
    SummarySettings,
    "monsterImage" | "monsterImage2" | "monsterSpecial"
  > | null,
): string {
  const customUrl = sanitizePetImageUrl(pet.imageUrl);
  if (customUrl) {
    return customUrl;
  }
  const kind = pet.kind;
  if (kind < 0) return "";
  const monsterImage = settings?.monsterImage ?? [];
  const monsterImage2 = settings?.monsterImage2 ?? [];
  const monsterSpecial = settings?.monsterSpecial ?? [];
  const special = monsterSpecial[kind] ?? pet.special ?? 0;
  const isHard =
    (special === 3 && turn % 2 === 1) || (special === 4 && turn % 2 === 0);
  const imgFile = (isHard && monsterImage2[kind]) || monsterImage[kind] || "";
  return imgFile ? `/img/${imgFile}` : "";
}

/**
 * Perl hako-map.cgi:3182, 3228: 育成怪獣の餌表示解決。
 * island.esa（怪獣種別ID -> 怪獣名、0 は「無」）を参照する。
 */
export function resolvePetFeedLabel(
  pet: Pick<ExtendedPetMonster, "feedName" | "esaName" | "esa" | "feed">,
  islandEsa: number | undefined,
  monsterNames: Record<number, string> | readonly string[],
  isJa: boolean,
): string {
  if (typeof islandEsa === "number") {
    return islandEsa > 0
      ? (monsterNames[islandEsa] ?? `#${islandEsa}`)
      : isJa
        ? "無"
        : "None";
  }
  const rawFeed = pet.feedName ?? pet.esaName ?? pet.esa ?? pet.feed;
  if (typeof rawFeed === "string" && rawFeed.trim()) {
    return rawFeed;
  }
  if (typeof rawFeed === "number" && rawFeed > 0) {
    return monsterNames[rawFeed] ?? `#${rawFeed}`;
  }
  return isJa ? "無" : "None";
}
