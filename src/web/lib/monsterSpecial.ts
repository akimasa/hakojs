// Perl init-game.cgi:354-364 準拠
export const MONSTER_SPECIAL_DESC_JA: Record<number, string> = {
  0: "特になし",
  1: "足が速い（最大2歩）",
  2: "足がとても速い",
  3: "奇数ターン硬化",
  4: "偶数ターン硬化",
  5: "常に硬化（攻撃は25%の確率でだけ当たる）",
  6: "命令の処理より先に移動（最大1歩）",
  7: "命令の処理より先に移動（何歩歩くか不定）",
  8: "濃霧発生（周囲1ヘクス隠蔽）",
  9: "毎ターン体力を全回復",
};

export const MONSTER_SPECIAL_DESC_EN: Record<number, string> = {
  0: "None",
  1: "Fast (up to 2 steps)",
  2: "Very fast",
  3: "Hardened on odd turns",
  4: "Hardened on even turns",
  5: "Always hardened (attacks land only 25% of the time)",
  6: "Moves before commands are processed (up to 1 step)",
  7: "Moves before commands are processed (any number of steps)",
  8: "Fog aura (conceals adjacent hexes)",
  9: "Fully recovers HP every turn",
};

// Perl hako-map.cgi:1976-2011 (tempNavi) で説明が空でない怪獣
const TRAIT_VISIBLE_KINDS: ReadonlySet<number> = new Set([2, 4, 5, 6]);

/**
 * 観光画面と海域の地図で、怪獣の名前と体力の後ろに付ける特徴。
 * Perl が説明を出す怪獣だけを対象にし、ほかの怪獣の特殊能力は出さない。
 */
export function monsterTraitSuffix(
  monsterKind: number,
  special: number | undefined,
  isJa: boolean,
): string {
  let desc: string | undefined;
  if (monsterKind === 0) {
    desc = isJa ? "人造怪獣" : "Artificial monster";
  } else if (TRAIT_VISIBLE_KINDS.has(monsterKind) && special) {
    desc = (isJa ? MONSTER_SPECIAL_DESC_JA : MONSTER_SPECIAL_DESC_EN)[special];
  }
  return desc ? ` - ${desc}` : "";
}
