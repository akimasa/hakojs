import type { SummarySettings } from "./api";

/** Perl hako-init.cgi:249 `@Hallymark = ("", "＋", "Й", "Ψ")` */
export const CAMP_MARKS = ["", "＋", "Й", "Ψ"] as const;

export interface IslandListEntry {
  id: number;
  name: string;
  ally?: number;
  isBattleField?: boolean;
}

export interface IslandSelectOption<
  T extends IslandListEntry = IslandListEntry,
> {
  island: T;
  id: number;
  isBattleField: boolean;
  label: string;
}

export interface BuildIslandListOptions {
  /** 陣営マークを表示するか（明示指定時は settings より優先） */
  showAllyMarks?: boolean;
  /** settings から陣営マーク表示可否を自動判定する */
  settings?: SummarySettings | { allyFlg?: number; gameMode?: string } | null;
  /** 島名の整形関数（例: locale.format.islandName）。省略時は item.name をそのまま使用 */
  formatName?: (name: string) => string;
  /** entry.ally が未定義の場合に参照する補助マップ */
  allyMap?: ReadonlyMap<number, number>;
  /** ラベル末尾に付加する文字列（例: (item) => ` (#${item.id})`） */
  suffix?: (island: IslandListEntry) => string;
}

/** Perl hako-io.cgi:87 `$id <= 90` 判定（91以上または isBattleField が BF） */
export function isBattleFieldIsland(
  island: Pick<IslandListEntry, "id" | "isBattleField">,
): boolean {
  return Boolean(island.isBattleField) || island.id > 90;
}

/** Perl hako-io.cgi:76 `$Hallyflg` 相当（トーナメントモード時は無効） */
export function isAllyMarkEnabled(
  settings?: SummarySettings | { allyFlg?: number; gameMode?: string } | null,
): boolean {
  if (!settings) return false;
  if (
    settings.gameMode === "tournament" ||
    settings.gameMode === "tournament_monster"
  ) {
    return false;
  }
  return ((settings as { allyFlg?: number }).allyFlg ?? 0) > 0;
}

export function formatPlanIslandName(
  island: IslandListEntry,
  options: BuildIslandListOptions = {},
): string {
  // Perl hako-map.cgi:2296-2298 / hako-js.cgi:347-364: 計画一覧の島名には「(BF)」を付けない
  return isBattleFieldIsland(island) && options.formatName
    ? options.formatName(island.name)
    : formatIslandOptionLabel(island, options);
}

/**
 * Perl hako-io.cgi `getIslandList` 準拠の島オプション表示ラベルを生成する。
 * - Battle Field: `(BF)${baseName}${suffix}`（陣営マークなし）
 * - 通常島: 陣営有効かつ所属陣営ありなら `${mark} ${baseName}${suffix}`、それ以外は `${baseName}${suffix}`
 */
export function formatIslandOptionLabel(
  island: IslandListEntry,
  options: BuildIslandListOptions = {},
): string {
  const baseName = options.formatName
    ? options.formatName(island.name)
    : island.name;
  const suffix = options.suffix ? options.suffix(island) : "";
  if (isBattleFieldIsland(island)) {
    return `(BF)${baseName}${suffix}`;
  }
  const showAlly = options.showAllyMarks ?? isAllyMarkEnabled(options.settings);
  if (showAlly) {
    const allyId = island.ally ?? options.allyMap?.get(island.id) ?? 0;
    const mark = allyId > 0 ? (CAMP_MARKS[allyId] ?? "") : "";
    if (mark) {
      return `${mark} ${baseName}${suffix}`;
    }
  }
  return `${baseName}${suffix}`;
}

/**
 * 開発画面を開いたときに選ばれる目標の島。
 * Perl hako-map.cgi:247-257: トーナメントで対戦相手がいるとき、選択肢は対戦相手・自島の順で SELECTED が無いので、
 * 先頭の対戦相手が選ばれる。それ以外は自島 (hako-io.cgi:63)。
 */
export function resolveInitialTargetId(
  ownId: number,
  opponentId: number | null | undefined,
  islands: ReadonlyArray<{ id: number }>,
  isTournament: boolean,
): number {
  return isTournament &&
    opponentId &&
    islands.some((item) => item.id === opponentId)
    ? opponentId
    : ownId;
}

/**
 * Perl hako-io.cgi `getIslandList` 準拠の島選択リストを生成する。
 * 通常島 (`id <= 90` かつ `!isBattleField`) を元の順序のまま先頭に並べ、
 * Battle Field 島 (`id > 90` または `isBattleField`) を末尾に分離する。
 */
export function buildIslandSelectOptions<T extends IslandListEntry>(
  islands: readonly T[],
  options: BuildIslandListOptions = {},
): Array<IslandSelectOption<T>> {
  const normal: Array<IslandSelectOption<T>> = [];
  const battleFields: Array<IslandSelectOption<T>> = [];

  for (const island of islands) {
    const isBf = isBattleFieldIsland(island);
    const entry: IslandSelectOption<T> = {
      island,
      id: island.id,
      isBattleField: isBf,
      label: formatIslandOptionLabel(island, options),
    };
    if (isBf) {
      battleFields.push(entry);
    } else {
      normal.push(entry);
    }
  }

  return [...normal, ...battleFields];
}
