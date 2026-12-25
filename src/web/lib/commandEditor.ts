import type { CommandDef } from "../../core/coms";
import { lands as Lands } from "../../core/lands";
import type { LocaleBundle } from "../../i18n";
import type { CommandDefMap, CommandItem, LandCell } from "./api";

export type CommandCategory =
  | "all"
  | "develop"
  | "build"
  | "missile"
  | "attack"
  | "manage"
  | "monster"
  | "space"
  | "ocean"
  | "auto";

export interface CommandEditResult {
  commands: CommandItem[];
  nextIndex: number;
}

export const QUANTITY_OPTIONS: readonly number[] = [
  ...Array.from({ length: 50 }, (_, i) => i),
  ...Array.from({ length: 19 }, (_, i) => (i + 1) * 50),
];

export const POPUP_DEVELOP_IDS = [1, 2, 3, 4, 5] as const;
export const POPUP_BUILD_IDS = [11, 12, 13, 14, 15, 16, 17, 18, 19] as const;
export const POPUP_ATTACK_IDS = [31, 32, 33, 34, 35] as const;

// Perl hako-js.cgi:62-113 / init-game.cgi:780-790 準拠の開発・建設ポップアップ分類
// (銀行投資は「開発,0,17」、造船は「建設,18,49」の範囲に入る)
export const POPUP_QHAKO_DEVELOP_IDS = [
  1, 2, 3, 6, 4, 7, 8, 5, 11, 21, 9, 12, 13, 14, 40, 81, 10,
] as const;

export const POPUP_QHAKO_BUILD_IDS = [
  49, 15, 16, 17, 18, 38, 48, 80, 29, 30, 22, 25, 28, 23, 24, 27, 36, 37, 47,
  85,
] as const;

// Perl hako-js.cgi:88: 海底農場 ($HcomSFarm = 30) の直後に区切り線 (<hr>)
export const POPUP_BUILD_DIVIDER_AFTER_ID = 30;

// Perl hako-map.cgi:38-42 ($Hbuycommand): 資源購入コマンド (鉱石/石油/兵器購入)
export const BUY_COMMAND_IDS = new Set<number>([107, 108, 109]);

export function isBuyCommand(cmdId: number): boolean {
  return BUY_COMMAND_IDS.has(cmdId);
}

export const POPUP_QHAKO_MISSILE_IDS = [
  31, 32, 33, 34, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59,
] as const;

export const POPUP_QHAKO_ATTACK_IDS = [35, 65, 66, 67, 68, 69, 70, 71] as const;

export const POPUP_SPACE_IDS = [
  120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134,
  135, 136, 137, 138, 139, 143,
] as const;

export const POPUP_OCEAN_IDS = [140, 141, 142] as const;

export const MISSILE_COMMAND_IDS = new Set<number>([
  31, 32, 33, 34, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 127, 137, 138, 139,
  140, 141, 142,
]);

export function isMissileCommand(cmdId: number): boolean {
  return MISSILE_COMMAND_IDS.has(cmdId);
}

export const SHORTCUT_KEY_TO_COMMAND_ID: Readonly<Record<string, number>> = {
  Z: 2, // 地ならし
  E: 1, // 整地
  U: 3, // 埋め立て
  K: 4, // 掘削
  S: 11, // 植林
  N: 12, // 農場整備
  F: 13, // 工場建設
  B: 15, // ミサイル基地建設
  D: 16, // 防衛施設建設
  M: 32, // PPミサイル発射
  A: 45, // 誘致活動
  P: 20, // プレゼント建設
  Y: 57, // 怪獣誘導弾発射
};

const COMMAND_ID_TO_SHORTCUT_KEY: Record<number, string> = Object.fromEntries(
  Object.entries(SHORTCUT_KEY_TO_COMMAND_ID).map(([key, id]) => [id, key]),
);

export function getShortcutKeyForCommand(cmdId: number): string | undefined {
  return COMMAND_ID_TO_SHORTCUT_KEY[cmdId];
}

const QHAKO_ONLY_SHORTCUT_IDS = new Set([20, 57]);

export function resolveShortcutCommandId(
  key: string,
  shiftKey: boolean,
  ruleset: string | undefined,
  commandsMap: CommandDefMap | null | undefined,
): number | null {
  if (shiftKey || !commandsMap) return null;
  const mappedId = SHORTCUT_KEY_TO_COMMAND_ID[key.toUpperCase()];
  if (mappedId === undefined) return null;
  if (ruleset === "classic" && QHAKO_ONLY_SHORTCUT_IDS.has(mappedId)) {
    return null;
  }
  const available = Object.values(commandsMap).some(
    (def) => def.id === mappedId,
  );
  return available ? mappedId : null;
}

// Perl init-game.cgi:780-790 (@HcommandDivido) で「開発」(0〜17) に入る、番号の並びが違う命令:
// 植林・農場整備・工場建設・採掘場整備・プレゼント建設・銀行投資
const QHAKO_DEVELOP_CATEGORY_IDS = new Set([11, 12, 13, 14, 20, 21]);
// 移民と船売却は「運営」(90〜109)
const QHAKO_MANAGE_CATEGORY_IDS = new Set([10, 83]);

export function getCommandCategory(
  cmdId: number,
  ruleset = "qhako",
): Exclude<CommandCategory, "all"> {
  if (ruleset === "qhako") {
    if (QHAKO_DEVELOP_CATEGORY_IDS.has(cmdId)) return "develop";
    if (QHAKO_MANAGE_CATEGORY_IDS.has(cmdId)) return "manage";
  }
  if (cmdId >= 1 && cmdId <= 10) return "develop";
  if (
    (cmdId >= 11 && cmdId <= 30) ||
    (cmdId >= 36 && cmdId <= 40) ||
    (cmdId >= 47 && cmdId <= 49) ||
    cmdId === 80 ||
    cmdId === 85 ||
    cmdId === 86
  ) {
    return "build";
  }
  if ((cmdId >= 31 && cmdId <= 34) || (cmdId >= 50 && cmdId <= 59)) {
    return "missile";
  }
  if (
    cmdId === 35 ||
    (cmdId >= 65 && cmdId <= 71) ||
    (cmdId >= 81 && cmdId <= 83)
  ) {
    return "attack";
  }
  if (cmdId >= 61 && cmdId <= 64) return "auto";
  if (cmdId >= 110 && cmdId <= 117) return "monster";
  if ((cmdId >= 120 && cmdId <= 139) || cmdId === 143) return "space";
  if (cmdId >= 140 && cmdId <= 142) return "ocean";
  return "manage";
}

export const AUTO_CUT_COMMAND_ID = 64;

// Perl hako-js.cgi:1368-1380 準拠: 自動入力コマンド選択肢から autoCut ($HcomAutoSellTree) を除外
export function getAutoCommandOptions(
  commandsMap: CommandDefMap,
): CommandDef[] {
  return [
    commandsMap.autoPrepare,
    commandsMap.autoPrepare2,
    commandsMap.autoDelete,
  ];
}

export function filterCommandsByCategory(
  commands: CommandDef[],
  category: CommandCategory,
  options?: {
    disableBuyCommand?: boolean;
    excludeAutoCut?: boolean;
    ruleset?: string;
  },
): CommandDef[] {
  const base = commands.filter((cmd) => {
    if (options?.disableBuyCommand && BUY_COMMAND_IDS.has(cmd.id)) return false;
    if (options?.excludeAutoCut && cmd.id === AUTO_CUT_COMMAND_ID) return false;
    return true;
  });
  if (category === "all") return base;
  return base.filter(
    (cmd) => getCommandCategory(cmd.id, options?.ruleset) === category,
  );
}

// Perl hako-map.cgi:44-153 ($HcomMsg) 準拠のコマンド解説文
export const COMMAND_USAGE_HINTS: Readonly<
  Record<number, { ja: string; en: string }>
> = {
  1: {
    ja: "荒地、建物系を平地にします。(海底系は海)",
    en: "Clears wasteland or buildings into plains (seafloor tiles become sea).",
  },
  2: {
    ja: "ターン消費なしの整地、たくさんやるほど地震の確率が上昇",
    en: "No-turn-cost land clearing; repeated use increases earthquake risk.",
  },
  3: {
    ja: "海→浅瀬→荒地。陸の周囲のみ可能です。周りに養殖場があるときは注意",
    en: "Sea → Shallow → Wasteland. Only adjacent to land; watch out for nearby aquaculture.",
  },
  4: {
    ja: "荒地、平地、町系で数量指定すると温泉掘削",
    en: "Excavates tile; specifying Qty on wasteland/plains/town drills for hot springs (on sea, oil-drilling budget).",
  },
  5: {
    ja: "ターン消費無し、森(平地に変化)、養殖場(浅瀬に変化)で実行可能",
    en: "No turn cost; works on Forest (→ Plains) and Aquaculture (→ Shallow).",
  },
  6: {
    ja: "ターン消費なしの埋め立て、たくさんやるほど地震の確率が上昇",
    en: "No-turn-cost reclamation; repeated use increases earthquake risk.",
  },
  7: {
    ja: "ターン消費なしの掘削、たくさんやるほど地震の確率が上昇",
    en: "No-turn-cost excavation; repeated use increases earthquake risk.",
  },
  8: {
    ja: "荒地、平地、町系で実行可能、鉱脈などが発見できます",
    en: "Usable on wasteland/plains/towns to discover mineral veins and hidden deposits.",
  },
  9: {
    ja: "平地に村ができる",
    en: "Establishes a new village on plains.",
  },
  10: {
    ja: "1回までターン消費なし、町を指定する",
    en: "No turn cost up to once per turn; target a town tile.",
  },
  11: {
    ja: "平地、町系で実行可能、浅瀬にやると養殖場",
    en: "Usable on plains/towns to plant forest; on shallows builds aquaculture.",
  },
  12: {
    ja: "食糧を作る職場。最大5万。(複数可)",
    en: "Food-producing workplace. Up to 50,000 scale (repeatable with Qty).",
  },
  13: {
    ja: "最大10万(複数可)",
    en: "Factory workplace. Up to 100,000 scale (repeatable with Qty).",
  },
  14: {
    ja: "災害に強い、最大20万(複数可)",
    en: "Disaster-resistant mine. Up to 200,000 scale (repeatable with Qty).",
  },
  15: {
    ja: "ミサイルを撃つのに必要、EX20までは追加建設で5増えます。それ以降は1",
    en: "Required to fire missiles. Rebuilding adds +5 EXP up to EXP 20, then +1.",
  },
  16: {
    ja: "周囲２マスのミサイルを防ぐ(自身を除く)、海にもつくれます(海は火災で燃える)",
    en: "Intercepts missiles within 2 hexes (excluding itself); buildable on sea (flammable).",
  },
  17: {
    ja: "海にミサイル基地を作る",
    en: "Builds a camouflaged missile base in the sea.",
  },
  18: {
    ja: "ミサイル基地に作るとロケット台に",
    en: "Builds a monument; building on a Missile Base turns it into a Rocket Pad.",
  },
  19: {
    ja: "見た目が防衛施設、視覚効果以外意味無し",
    en: "Decoy disguised as a Defense Facility; visual effect only.",
  },
  20: {
    ja: "プレゼントがないと建設不可。0公園.1スタジアム.2ドーム.3カジノ.4遊園地.5学校.6空港.7大都市.8動物園.9博覧会.10怪獣記念碑.11災害の碑",
    en: "Requires an owned present (Qty 0..11: Park, Stadium, Dome, Casino, Theme Park, School, Airport, Metropolis, Zoo, Expo, Monster Monument, Disaster Monument).",
  },
  21: {
    ja: "利子が毎ターン入る。預けた金は戻らない(まれに倒産)",
    en: "Earns interest every turn; principal is non-refundable (rarely goes bankrupt).",
  },
  22: {
    ja: "災害に強い、最大20万(複数可)",
    en: "Disaster-resistant commercial building. Up to 200,000 scale (repeatable).",
  },
  23: {
    ja: "範囲２で火災を防ぐ(自身を除く)、海にも作れる(陸は陸の施設、海は海の施設にしか効果無し）",
    en: "Prevents fires within 2 hexes (excluding itself); land protects land, sea protects sea.",
  },
  24: {
    ja: "周囲１へクスの農場(陸)の生産量を２倍、維持費１０億",
    en: "Doubles adjacent land farm output within 1 hex; upkeep 1B/turn.",
  },
  25: {
    ja: "工業系の職場。初期値４万規模で追加建設ごと２万増、最大２０万(複数可)",
    en: "Industrial workplace. Starts at 40k, +20k per upgrade up to 200k (repeatable).",
  },
  26: {
    ja: "１つでも建設すると犯罪多発が全く起きなくなります。維持費が毎ターン５億で火災で燃えます。",
    en: "Building at least one prevents crime waves. Upkeep 0.5B/turn; vulnerable to fire.",
  },
  27: {
    ja: "１つでも建設すると効果があります。維持費が毎ターン５億で火災で燃えます。",
    en: "Effective with at least one built. Upkeep 0.5B/turn; vulnerable to fire.",
  },
  28: {
    ja: "浅瀬に津波対策の防波堤を建設",
    en: "Builds an anti-tsunami breakwater on shallows.",
  },
  29: {
    ja: "海に作る火災で燃える、食糧を倍消費",
    en: "Built on sea; vulnerable to fire and consumes double food.",
  },
  30: {
    ja: "海に作る火災で燃える、最大3万(複数可)",
    en: "Built on sea; vulnerable to fire. Up to 30,000 scale (repeatable).",
  },
  31: {
    ja: "誤差２",
    en: "Missile strike with scatter radius 2.",
  },
  32: {
    ja: "誤差１",
    en: "Precision missile strike with scatter radius 1.",
  },
  33: {
    ja: "誤差２、むやみに撃つのはやめましょう",
    en: "Stealth missile (scatter radius 2). Use responsibly.",
  },
  34: {
    ja: "誤差２、陸破壊(山→荒地→浅瀬→海)",
    en: "Land destroyer (scatter radius 2: Mountain → Wasteland → Shallow → Sea).",
  },
  35: {
    ja: "数量を１メカジラ、２グラテネスいのら、３海底メカいのら",
    en: "Dispatches a monster (Qty 1: Mecha-Zira, 2: Grateness Inora, 3: Sea Mecha-Inora).",
  },
  36: {
    ja: "ここに乗ったもの、落ちたものを任意の島に転移させる。1回で壊れる。",
    en: "Warps whatever lands or steps here to the target island. Breaks after 1 use.",
  },
  37: {
    ja: "進入してきた怪獣にダメージを与える、または倒す。追加建設可能、海にも作れる。",
    en: "Damages or kills monsters entering this hex. Upgradeable; buildable on sea.",
  },
  38: {
    ja: "海底版の記念碑です。海底に建設します。追加建設するとやっぱり飛びます＾＾",
    en: "Undersea monument built in the sea. Upgrading it still launches it!",
  },
  39: {
    ja: "追加建設を行うと耐久力が増します。島に一つしか作れません",
    en: "Upgrading increases durability. Only one allowed per island.",
  },
  40: {
    ja: "ランダムでお花が生えます。何も効果はありません。",
    en: "Plants random flowers. Purely decorative.",
  },
  41: {
    ja: "10億入ります",
    en: "Gains 10 (1B) funds.",
  },
  42: {
    ja: "ターン消費なし",
    en: "No turn cost.",
  },
  43: {
    ja: "ターン消費なし",
    en: "No turn cost.",
  },
  44: {
    ja: "ターン消費なし",
    en: "No turn cost.",
  },
  45: {
    ja: "人口が増えます(複数可)",
    en: "Attracts new residents (repeatable).",
  },
  46: {
    ja: "島がなくなります",
    en: "Abandons and deletes your island.",
  },
  47: {
    ja: "やることが無くなった人用のイベント地形です。詳しくは説明書をよんでね。",
    en: "Event tile for players looking for extra fun. See the manual for details.",
  },
  48: {
    ja: "ロケット台を建設します。Lv7で宇宙進出が可能になります。",
    en: "Builds a Rocket Pad. Reaching Lv7 unlocks Space development.",
  },
  49: {
    ja: "鉱石から石油を精製する精製場を建設します。",
    en: "Builds a Refinery that refines ore into oil.",
  },
  50: {
    ja: "誤差１、中心２倍",
    en: "Scatter radius 1, double hit chance on center hex.",
  },
  51: {
    ja: "誤差３",
    en: "Cluster missile with scatter radius 3.",
  },
  52: {
    ja: "誤差１の陸地破壊弾です",
    en: "Precision land-destroying missile with scatter radius 1.",
  },
  53: {
    ja: "海→浅瀬→荒地に、陸地限界値の時は効果無し",
    en: "Reclaims Sea → Shallow → Wasteland; no effect at land limit.",
  },
  54: {
    ja: "山は出来ません。",
    en: "Super reclamation missile (cannot raise mountains).",
  },
  55: {
    ja: "誤差１、落ちた所が汚染します。",
    en: "Scatter radius 1; pollutes the impact tile.",
  },
  56: {
    ja: "1発で10発分消費、ミサイル数30未満の島へは不可。誤差４の巨大隕石落としプラス汚染",
    en: "Consumes 10 salvo capacity; cannot target islands under 30 missiles. Radius-4 mega meteor + pollution.",
  },
  57: {
    ja: "怪獣に自動で向かっていく、複数時ランダム",
    en: "Automatically homes in on monsters (random if multiple).",
  },
  58: {
    ja: "誤差なし、１発しか撃てません",
    en: "Zero scatter; limited to 1 shot.",
  },
  59: {
    ja: "絶対に誤差３固定",
    en: "Always impacts at exact ring distance 3.",
  },
  61: {
    ja: "今ある荒地にすべて整地をセット",
    en: "Queues Prepare on all current wasteland tiles.",
  },
  62: {
    ja: "今ある荒地にすべて地ならしをセット",
    en: "Queues Fast Prepare on all current wasteland tiles.",
  },
  63: {
    ja: "計画を全て入れなおしたい時に",
    en: "Clears all remaining commands from the current slot onward.",
  },
  64: {
    ja: "数量の数(単位百)より少ない森が対象",
    en: "Targets forests with fewer trees than Qty (in hundreds).",
  },
  65: {
    ja: "宇宙賞を取ってないとできない。座標を指定できませんがこの箱庭最強兵器です。",
    en: "Requires the Space Prize. Untargeted, but the strongest weapon in the game.",
  },
  66: {
    ja: "他の島に地震、アルミ箔散布、食料の焼き討ちなどを行う",
    en: "Dispatches spies to cause earthquakes, chaff scattering, or food arson on another island.",
  },
  67: {
    ja: "他の島の指定座標とその周囲３ヘクスの地形調査",
    en: "Scouts the target coordinate and surrounding 3 hexes on another island.",
  },
  68: {
    ja: "ST系と併用しましょう",
    en: "Dummy order; use together with stealth (ST) commands.",
  },
  69: {
    ja: "数量指定で任意の怪獣を派遣します。",
    en: "Dispatches a specific monster chosen by Qty.",
  },
  70: {
    ja: "数量で方向指定、複数いる時は硬化してないすべての怪獣が対象",
    en: "Specify direction via Qty; affects all non-hardened monsters.",
  },
  71: {
    ja: "ログに島名が表示されない",
    en: "Stealth monster manipulation; hides your island name in logs.",
  },
  80: {
    ja: "港から２マス以内の浅瀬で実行できる。範囲内の漁船に追加実行できる。",
    en: "Usable on shallows within 2 hexes of a Port; can also upgrade fishing boats in range.",
  },
  81: {
    ja: "0特殊(一部の船系のみ)、1移動、2防御(自然回復)、3撤退、4攻撃",
    en: "0: Special (certain ships), 1: Move, 2: Defend (auto-heal), 3: Retreat, 4: Attack.",
  },
  82: {
    ja: "数量で方向指定、防御、撤退を除いたターゲットの自島所属の船全てが対象です。",
    en: "Specify direction via Qty; moves all own ships at target except defending/retreating ones.",
  },
  83: {
    ja: "ターン消費なし、自所属の船を売ります。売ると海になります。値段は説明書参照。",
    en: "No turn cost; sells your own ship (tile becomes sea). See manual for prices.",
  },
  85: {
    ja: "地下の入り口建設",
    en: "Builds an underground tunnel entrance.",
  },
  86: {
    ja: "地下建設、数値指定",
    en: "Underground construction; specify facility type via Qty.",
  },
  98: {
    ja: "プレゼントがないと不可。0公園.1スタジアム.2ドーム.3カジノ.4遊園地.5学校.6空港.7大都市.8動物園.9博覧会.10怪獣記念碑.11災害の碑",
    en: "Requires an owned present (Qty 0..11) to transfer to target island.",
  },
  101: {
    ja: "ターン消費なし（数量=1単位で鉱石売却）",
    en: "No turn cost (sell ore, Qty x1).",
  },
  102: {
    ja: "ターン消費なし（数量=1単位で鉱石援助）",
    en: "No turn cost (send ore aid, Qty x1).",
  },
  103: {
    ja: "ターン消費なし（数量=1単位で原油売却）",
    en: "No turn cost (sell oil, Qty x1).",
  },
  104: {
    ja: "ターン消費なし（数量=1単位で原油援助）",
    en: "No turn cost (send oil aid, Qty x1).",
  },
  105: {
    ja: "ターン消費なし（数量=1単位で兵器売却）",
    en: "No turn cost (sell weapons, Qty x1).",
  },
  106: {
    ja: "ターン消費なし（数量=1単位で兵器援助）",
    en: "No turn cost (send weapon aid, Qty x1).",
  },
  107: {
    ja: "ターン消費有り",
    en: "Consumes a turn (buy ore).",
  },
  108: {
    ja: "ターン消費有り",
    en: "Consumes a turn (buy oil).",
  },
  109: {
    ja: "ターン消費有り",
    en: "Consumes a turn (buy weapons).",
  },
  110: {
    ja: "怪獣コマンド、怪獣バトルするにはこれを買いましょう。",
    en: "Monster command: purchase this to start raising a battle monster.",
  },
  111: {
    ja: "怪獣コマンド、餌を使用し怪獣を訓練します。餌を空にしたいときに使う。餌による訓練の差は無し。",
    en: "Monster command: trains your monster using feed (same effect regardless of feed species).",
  },
  112: {
    ja: "怪獣コマンド、倒した怪獣の残骸を食べさせて進化させましょう。",
    en: "Monster command: feed defeated monster remains to evolve your pet.",
  },
  113: {
    ja: "怪獣コマンド、どんどん戦わせて強くさせましょう。",
    en: "Monster command: send your monster on expeditions to battle and grow stronger.",
  },
  114: {
    ja: "怪獣コマンド、ターン消費なし、逃げても負けです。攻められているときは相手に帰ってもらいます。",
    en: "Monster command (no turn cost): retreat (counts as a loss), or send an invading monster home.",
  },
  115: {
    ja: "怪獣コマンド、ターン消費なし、自分のストック餌を譲渡します。ただし相手の餌が無い時のみ",
    en: "Monster command (no turn cost): gift your stocked feed (only if target has none).",
  },
  116: {
    ja: "怪獣コマンド、ターン消費なし、自分の怪獣を譲渡します。ただし相手に怪獣がいないときのみ",
    en: "Monster command (no turn cost): gift your pet monster (only if target has none).",
  },
  117: {
    ja: "怪獣コマンド、ターン消費なし、（勝数＋１）×　１０００億で売ります。売ると２度と復活しません。",
    en: "Monster command (no turn cost): sells for (Wins + 1) x 100B. Permanent.",
  },
  120: {
    ja: "宇宙コマンド、追加建設可、何も無い空間から建造物、町系の土台を作成します。３回行う必要があります。",
    en: "Space command (upgradeable): builds a Space Unit foundation from empty space (requires 3 builds).",
  },
  121: {
    ja: "宇宙コマンド、宇宙ユニットに都市を建設します。",
    en: "Space command: builds a Space City on a Space Unit.",
  },
  122: {
    ja: "宇宙コマンド、追加建設可、農場を建設。",
    en: "Space command (upgradeable): builds a Space Farm.",
  },
  123: {
    ja: "宇宙コマンド、宇宙ユニットに村を作成します。",
    en: "Space command: establishes a village on a Space Unit.",
  },
  124: {
    ja: "宇宙コマンド、追加建設可、工場を建設。",
    en: "Space command (upgradeable): builds a Space Factory.",
  },
  125: {
    ja: "宇宙コマンド、追加建設可、宇宙ミ基地を建設。追加建設で経験値稼ぎ",
    en: "Space command (upgradeable): builds a Space Missile Base; rebuilding grants EXP.",
  },
  126: {
    ja: "宇宙コマンド、周囲２マスのミサイルを防ぐ(自身を除く)",
    en: "Space command: intercepts missiles within 2 hexes (excluding itself).",
  },
  127: {
    ja: "宇宙コマンド、誤差２のミサイルを撃ちます。宇宙ミサイル基地が必要です。",
    en: "Space command: fires a scatter-2 space missile (requires Space Missile Base).",
  },
  128: {
    ja: "宇宙コマンド、追加建設可、様々な効果があります。",
    en: "Space command (upgradeable): launches a Weather Satellite with various effects.",
  },
  129: {
    ja: "宇宙コマンド、追加建設可、様々な効果があります。",
    en: "Space command (upgradeable): launches a Recon Satellite with various effects.",
  },
  130: {
    ja: "宇宙コマンド、追加建設可、様々な効果があります。",
    en: "Space command (upgradeable): launches an Intercept Satellite with various effects.",
  },
  131: {
    ja: "宇宙コマンド、追加建設可、様々な効果があります。",
    en: "Space command (upgradeable): launches a Military Satellite with various effects.",
  },
  132: {
    ja: "宇宙コマンド、追加建設可、様々な効果があります。",
    en: "Space command (upgradeable): launches a Defense Satellite with various effects.",
  },
  133: {
    ja: "宇宙コマンド、宇宙マップへ物資を輸送します。",
    en: "Space command: transports supplies to the Space map.",
  },
  134: {
    ja: "宇宙コマンド、人工衛星の操作を行います。",
    en: "Space command: operates deployed satellites.",
  },
  135: {
    ja: "宇宙コマンド、占領を行い自島所属にします。条件等は説明書確認。",
    en: "Space command: occupies a space tile for your island. See manual for conditions.",
  },
  136: {
    ja: "宇宙コマンド、自島、無所属地形の１マスを虚無に戻す。自島の場合はターン消費なし",
    en: "Space command: clears an own or neutral space tile back to void (no turn cost on own tile).",
  },
  137: {
    ja: "宇宙コマンド、誤差無しのミサイルを撃ちます。宇宙ミサイル基地が必要です。",
    en: "Space command: fires a zero-scatter guided missile (requires Space Missile Base).",
  },
  138: {
    ja: "宇宙コマンド、誤差１のミサイルを撃ちます。宇宙ミサイル基地が必要です。",
    en: "Space command: fires a scatter-1 PP missile (requires Space Missile Base).",
  },
  139: {
    ja: "宇宙コマンド、１発のみで怪獣に自動で向かっていく、複数時ランダム。",
    en: "Space command: single shot that homes in on space monsters (random if multiple).",
  },
  140: {
    ja: "海域マップの指定座標へミサイルを発射します（誤差２）。",
    en: "Fires a scatter-2 missile at the specified Shared Ocean coordinate.",
  },
  141: {
    ja: "海域マップの指定座標へPPミサイルを発射します（誤差１）。",
    en: "Fires a scatter-1 PP missile at the specified Shared Ocean coordinate.",
  },
  142: {
    ja: "海域マップの指定座標へSPPミサイルを発射します（誤差１、中心２倍）。",
    en: "Fires a scatter-1 SPP missile (2x center hit) at the specified Shared Ocean coordinate.",
  },
  143: {
    ja: "宇宙コマンド、宇宙ユニットに村を作成します。（宇宙マップ座標を指定）",
    en: "Space command: establishes a village on a Space Unit (specify Space map coordinate).",
  },
  144: {
    ja: "目標の島を指定して降伏します（賠償金を支払い占有を解除）。",
    en: "Select a target island to surrender (pays reparations and clears occupation).",
  },
};

export function getCommandUsageHint(cmdId: number, isJa: boolean): string {
  const entry = COMMAND_USAGE_HINTS[cmdId];
  if (entry) {
    return isJa ? entry.ja : entry.en;
  }
  return isJa
    ? "座標(x,y)を指定して実行します。"
    : "Specify coordinates (x,y) and insert into your plan queue.";
}

function clampSlotIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return Math.max(0, Math.min(index, length - 1));
}

export function makeEmptyCommand(donothingId: number): CommandItem {
  return {
    kind: donothingId,
    target: 0,
    x: 0,
    y: 0,
    arg: 0,
  };
}

/**
 * 登録する命令に座標2を付けるか。
 * Perl hako-js.cgi:263-264, 287 / hako-map.cgi:429-436: 座標2の欄の値は「座標2」のチェックに関係なく、どの命令でも必ず保存する
 * (チェックが効くのは、地図を押したときに欄へ反映するかどうかだけ)。
 */
export function shouldStoreCoord2(
  ruleset: string | undefined,
  overrideTx?: number,
  overrideTy?: number,
): boolean {
  return (
    ruleset === "qhako" || overrideTx !== undefined || overrideTy !== undefined
  );
}

export function insertCommand(
  commands: CommandItem[],
  index: number,
  nextCmd: CommandItem,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);
  const head = commands.slice(0, idx);
  const tail = commands.slice(idx, commands.length - 1);
  return {
    commands: [...head, nextCmd, ...tail],
    nextIndex: Math.min(idx + 1, commands.length - 1),
  };
}

export function overwriteCommand(
  commands: CommandItem[],
  index: number,
  nextCmd: CommandItem,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);
  const updated = commands.map((cmd, i) => (i === idx ? nextCmd : cmd));
  return {
    commands: updated,
    nextIndex: Math.min(idx + 1, commands.length - 1),
  };
}

export function deleteCommand(
  commands: CommandItem[],
  index: number,
  donothingId: number,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);
  const head = commands.slice(0, idx);
  const tail = commands.slice(idx + 1);
  return {
    commands: [...head, ...tail, makeEmptyCommand(donothingId)],
    nextIndex: idx,
  };
}

export function moveCommandUp(
  commands: CommandItem[],
  index: number,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);
  if (idx <= 0) {
    return { commands, nextIndex: idx };
  }
  const updated = [...commands];
  const prev = updated[idx - 1];
  updated[idx - 1] = updated[idx];
  updated[idx] = prev;
  return {
    commands: updated,
    nextIndex: idx - 1,
  };
}

export function moveCommandDown(
  commands: CommandItem[],
  index: number,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);
  if (idx >= commands.length - 1) {
    return { commands, nextIndex: idx };
  }
  const updated = [...commands];
  const next = updated[idx + 1];
  updated[idx + 1] = updated[idx];
  updated[idx] = next;
  return {
    commands: updated,
    nextIndex: idx + 1,
  };
}

export function moveCommandTo(
  commands: CommandItem[],
  fromIndex: number,
  targetInsertIndex: number,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const from = clampSlotIndex(fromIndex, commands.length);
  const boundedTarget = Math.max(
    0,
    Math.min(targetInsertIndex, commands.length),
  );

  if (boundedTarget === from || boundedTarget === from + 1) {
    return { commands, nextIndex: from };
  }

  const updated = [...commands];
  const [moved] = updated.splice(from, 1);
  const insertAt = boundedTarget > from ? boundedTarget - 1 : boundedTarget;
  updated.splice(insertAt, 0, moved);
  return {
    commands: updated,
    nextIndex: insertAt,
  };
}

export function updateCommandArg(
  commands: CommandItem[],
  index: number,
  arg: number,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);
  const targetCmd = commands[idx];
  const maxArg =
    targetCmd && (targetCmd.kind === 20 || targetCmd.kind === 98) ? 11 : 950;
  const clampedArg = Math.max(0, Math.min(Math.floor(arg), maxArg));
  const updated = commands.map((cmd, i) =>
    i === idx ? { ...cmd, arg: clampedArg } : cmd,
  );
  return {
    commands: updated,
    nextIndex: idx,
  };
}

export function applyAutoWasteCommand(
  commands: CommandItem[],
  index: number,
  lands: LandCell[][],
  islandSize: number,
  targetKind: number,
  random: () => number = Math.random,
  options: {
    foggedWaste?: ReadonlyArray<{ x: number; y: number }>;
    ruleset?: string;
  } = {},
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);
  // Perl hako-main.cgi:459 (slideBack): 最後の計画番号からは何も挿入せず、計画を変えない
  if (options.ruleset === "qhako" && idx === commands.length - 1) {
    return { commands, nextIndex: idx };
  }

  // 霧で隠れたマス (lands では平地に見える) のうち対象になるものは、サーバーから座標を受け取る
  const wastePoints: Array<{ x: number; y: number }> = [
    ...(options.foggedWaste ?? []),
  ];
  for (let px = 0; px < islandSize; px++) {
    for (let py = 0; py < islandSize; py++) {
      const cell = lands[px]?.[py];
      if (!cell) continue;
      // Perl hako-map.cgi:395-401: 迷彩いのら (monsterSpec[0] == 26) は荒地 (lv=0) に擬態するため自動整地対象に含める
      const isMeisaiInora =
        cell.kind === Lands.Monster && Math.floor(cell.value / 100) === 26;
      const effectiveKind = isMeisaiInora ? Lands.Waste : cell.kind;
      const effectiveValue = isMeisaiInora ? 0 : cell.value;
      // 温泉 (Waste, value >= 10) を保護し、荒地/着弾点 (value <= 1) のみ対象とする
      if (effectiveKind === Lands.Waste && effectiveValue <= 1) {
        wastePoints.push({ x: px, y: py });
      }
    }
  }

  for (let i = wastePoints.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = wastePoints[i];
    wastePoints[i] = wastePoints[j];
    wastePoints[j] = tmp;
  }

  const generated: CommandItem[] = wastePoints.map((pt) => ({
    kind: targetKind,
    target: 0,
    x: pt.x,
    y: pt.y,
    arg: 0,
  }));

  const head = commands.slice(0, idx);
  const tail = commands.slice(idx);
  const updated = [...head, ...generated, ...tail].slice(0, commands.length);

  return {
    commands: updated,
    nextIndex: idx,
  };
}

export function applyAutoCutCommand(
  commands: CommandItem[],
  index: number,
  lands: LandCell[][],
  islandSize: number,
  selltreeKind: number,
  random: () => number = Math.random,
  maxTreeUnits?: number,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);

  // Perl hako-map.cgi:377-378, 403-405:
  // $Arg = $HcommandArg; $Arg = 1 if ($Arg == 0);
  // ($landKind == $HlandForest) && ($lv <= $Arg) — 数量はマス数ではなく木の本数(百本単位)の上限
  const treeLimit =
    maxTreeUnits === undefined
      ? Number.POSITIVE_INFINITY
      : maxTreeUnits <= 0
        ? 1
        : maxTreeUnits;

  const forestPoints: Array<{ x: number; y: number }> = [];
  for (let px = 0; px < islandSize; px++) {
    for (let py = 0; py < islandSize; py++) {
      const cell = lands[px]?.[py];
      if (cell && cell.kind === Lands.Forest && cell.value <= treeLimit) {
        forestPoints.push({ x: px, y: py });
      }
    }
  }

  for (let i = forestPoints.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = forestPoints[i];
    forestPoints[i] = forestPoints[j];
    forestPoints[j] = tmp;
  }

  const generated: CommandItem[] = forestPoints.map((pt) => ({
    kind: selltreeKind,
    target: 0,
    x: pt.x,
    y: pt.y,
    arg: 0,
  }));

  const head = commands.slice(0, idx);
  const tail = commands.slice(idx);
  const updated = [...head, ...generated, ...tail].slice(0, commands.length);

  return {
    commands: updated,
    nextIndex: idx,
  };
}

export function applyAutoDeleteCommand(
  commands: CommandItem[],
  index: number,
  donothingId: number,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);
  const head = commands.slice(0, idx);
  const clearedCount = commands.length - idx;
  const fillers: CommandItem[] = Array.from({ length: clearedCount }, () =>
    makeEmptyCommand(donothingId),
  );
  return {
    commands: [...head, ...fillers],
    nextIndex: idx,
  };
}

export function formatCellCommands(
  commands: CommandItem[] | undefined,
  commandsMap: CommandDefMap | null | undefined,
  x: number,
  y: number,
  locale: LocaleBundle,
  selfIslandId?: number,
): string {
  if (!commands || !commandsMap) return "";
  const defs = Object.values(commandsMap);
  const parts: string[] = [];

  commands.forEach((cmd, idx) => {
    if (cmd.x !== x || cmd.y !== y) return;
    if (cmd.kind === commandsMap.prepare2.id && cmd.arg === 22) return;
    if (
      cmd.kind === 81 &&
      selfIslandId !== undefined &&
      cmd.target > 0 &&
      cmd.target !== selfIslandId
    ) {
      return;
    }
    const isSelfMapCommand =
      (cmd.kind >= 1 && cmd.kind <= 30) ||
      (cmd.kind >= 36 && cmd.kind <= 40) ||
      (cmd.kind >= 47 && cmd.kind <= 49) ||
      cmd.kind === 80 ||
      cmd.kind === 81 ||
      cmd.kind === 83 ||
      cmd.kind === 85 ||
      cmd.kind === 86;
    if (!isSelfMapCommand) return;
    const def = defs.find((item) => item.id === cmd.kind);
    if (!def) return;
    const cmdName = locale.commands[def.id] ?? def.name;
    let detail = "";
    if (cmd.kind === commandsMap.destroy.id && cmd.arg > 0) {
      detail = `(${locale.format.budget(cmd.arg * def.cost)})`;
    } else if (
      (cmd.kind === commandsMap.farm.id ||
        cmd.kind === commandsMap.factory.id ||
        cmd.kind === commandsMap.mountain.id) &&
      cmd.arg > 0
    ) {
      detail = `(${locale.format.repeatCount(cmd.arg)})`;
    } else if (cmd.kind === 20) {
      const presentIdx = Math.max(
        0,
        Math.min(locale.ui.loginPage.presentNames.length - 1, cmd.arg),
      );
      const pName = locale.ui.loginPage.presentNames[presentIdx];
      if (pName) detail = `(${pName})`;
    } else if (cmd.kind === 80) {
      detail = `(${cmd.arg})`;
    } else if (cmd.kind === 86) {
      const fName = locale.ui.loginPage.ugFacilityNames[cmd.arg];
      if (fName) detail = `(${fName})`;
    }
    parts.push(`[${idx + 1}]${cmdName}${detail}`);
  });

  return parts.join(" ");
}
