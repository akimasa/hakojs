// 地形番号
export enum lands {
  Sea, // 海
  Waste, // 荒地
  Plains, // 平地
  Town, // 町系
  Forest, // 森
  Farm, // 農場
  Factory, // 工場
  Base, // ミサイル基地
  Defence, // 防衛施設
  Mountain, // 山
  Monster, // 怪獣
  Sbase, // 海底基地
  Oil, // 海底油田
  Monument, // 記念碑
  Haribote, // ハリボテ
}

/**
 * 経験値から基地レベルを算出する。
 * Compute base or submerged base level from accumulated experience points.
 */
export function expToLevel(
  kind: lands,
  exp: number,
  baseLevelUp: number[],
  sBaseLevelUp: number[],
): number {
  // ミサイル基地 / 海底基地に応じた経験値テーブルを選択
  const table = kind === lands.Base ? baseLevelUp : sBaseLevelUp;
  for (let i = table.length + 1; i > 1; i--) {
    if (exp >= table[i - 2]) {
      return i;
    }
  }
  return 1;
}
