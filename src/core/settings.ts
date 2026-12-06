import rawSettings from "../../settings.json";

export type Ruleset = "classic" | "qhako";
export type GameMode =
  | "normal"
  | "war"
  | "survival"
  | "tournament"
  | "tournament_monster";

export interface FlexTimeSlot {
  startHour: number;
  endHour: number;
  unitTime: number;
}

export interface Settings {
  // ルールセット
  ruleset: Ruleset;

  // パスワード設定
  /** マスターパスワード（すべての島のパスワードを代用可能。例: 他の島のパスワード変更等） */
  masterPassword: string;
  /** 特殊パスワード（名前変更を行うと、その島の資金・食料が最大値になる。実際に名前を変える必要はない） */
  specialPassword: string;
  guestPassword?: string;
  passwordIterations: number;

  // ゲームの進行やファイルなど
  unitTime: number; // 1ターンが何秒か
  flexTime: FlexTimeSlot[]; // 時間帯別更新間隔
  lastTurn: number; // 終了ターン上限 (0で無制限)
  repeatTurn: number; // 1回の更新で進めるターン数
  gameMode: GameMode; // ゲームモード
  survivalInterval: number; // 簡易サバイバル沈没間隔ターン
  survivalPrize: number; // 簡易サバイバル優勝賞金
  maxIsland: number; // 島の最大数
  topLogTurn: number; // トップページに表示するログのターン数
  logMax: number; // ログ保持ターン数
  historyMax: number; // 発見ログ保持行数
  useLbbs: number; // ローカル掲示板を使用するかどうか（0:使用しない、1:使用する）
  lbbsMax: number; // ローカル掲示板行数
  backupTurn: number; // バックアップを何ターンおきに取るか
  backupTimes: number; // バックアップを何回分残すか
  giveupTurn: number; // 放棄コマンド自動入力ターン数
  commandMax: number; // コマンド入力限界数
  islandSize: number; // 島の大きさ
  /** 他人から資金を見えなくするか（0: 見えない / 1: 見える / 2: 100の位で四捨五入） */
  hideMoneyMode: number;
  debug: number; // デバッグモード（1だと「ターンを進める」ボタンが使用できる）

  // 資金、食料などの設定値と単位
  initialMoney: number; // 初期資金
  initialFood: number; // 初期食料
  maxMoney: number; // 最大資金
  maxFood: number; // 最大食料
  maxOre: number; // 最大鉱石
  maxOil: number; // 最大石油
  maxWeapon: number; // 最大兵器
  aidMinPop: number; // 援助可能最低人口（0なら制限なし）
  attackRestrictTurn: number; // 発見から攻撃系制限ターン数（0なら制限なし）
  initialArea: number; // 初期面積（0ならclassic固定生成）
  initialBase: number; // 初期ミサイル基地数
  possessThreshold: number; // 占有率勝敗閾値（%、0なら無効）
  unProtectionTurns: number; // 国連保護ターン数（0なら無効）
  disableBuyCommand?: boolean; // 資源購入コマンドを禁止するか ($Hbuycommand)
  unitMoney: string; // お金の単位
  unitFood: string; // 食料の単位
  unitPop: string; // 人口の単位
  unitArea: string; // 広さの単位
  unitTree: string; // 木の数の単位
  treeValue: number; // 木の単位当たりの売値
  costChangeName: number; // 名前変更のコスト
  eatenFood: number; // 人口1単位あたりの食料消費量

  // 基地の経験値
  maxExpPoint: number; // 経験値の最大値（ただし、最大でも255まで）
  baseLevelUp: number[]; // ミサイル基地（経験値がいくつでレベルアップか）
  sBaseLevelUp: number[]; // 海底基地（経験値がいくつでレベルアップか）

  // 防衛施設の自爆
  dBaseAuto: number; // 怪獣に踏まれた時自爆するなら1、しないなら0

  // 災害（通常災害発生率、確率は0.1%単位）
  disEarthquake: number; // 地震
  disTsunami: number; // 津波
  disTyphoon: number; // 台風
  disMeteo: number; // 隕石
  disHugeMeteo: number; // 巨大隕石
  disEruption: number; // 噴火
  disFire: number; // 火災
  disMaizo: number; // 埋蔵金

  // 地盤沈下
  disFallBorder: number; // 安全限界の広さ(Hex数)
  disFalldown: number; // その広さを超えた場合の確率

  // 怪獣
  disMonsBorder1: number; // 人口基準1(怪獣レベル1)
  disMonsBorder2: number; // 人口基準2(怪獣レベル2)
  disMonsBorder3: number; // 人口基準3(怪獣レベル3)
  disMonster: number; // 単位面積あたりの出現率(0.01%単位)
  monsterLevel: number[]; // 各基準において出てくる怪獣の番号の最大値
  monsterName: string[]; // 怪獣の名前（0は人造）
  monsterBHP: number[]; // 最低体力
  monsterDHP: number[]; // 体力の幅
  /**
   * 特殊能力の内容:
   * 0: 特になし
   * 1: 足が速い（最大2歩あるく）
   * 2: 足がとても速い（最大何歩あるくか不明）
   * 3: 奇数ターンは硬化
   * 4: 偶数ターンは硬化
   */
  monsterSpecial: number[];
  monsterExp: number[]; // 経験値
  monsterValue: number[]; // 死体の値段
  monsterImage: string[]; // 画像ファイル
  monsterImage2: string[]; // 画像ファイルその2(硬化中)

  // 油田
  oilMoney: number; // 油田の収入
  oilRatio: number; // 油田の枯渇確率

  // 記念碑
  monumentName: string[]; // 記念碑の名前
  monumentImage: string[]; // 画像ファイル

  // 賞関係
  turnPrizeUnit: number; // ターン杯を何ターン毎に出すか
  prize: string[]; // 賞の名前

  // 地形番号
  landSea: number; // 海
  landWaste: number; // 荒地
  landPlains: number; // 平地
  landTown: number; // 町系
  landForest: number; // 森
  landFarm: number; // 農場
  landFactory: number; // 工場
  landBase: number; // ミサイル基地
  landDefence: number; // 防衛施設
  landMountain: number; // 山
  landMonster: number; // 怪獣
  landSbase: number; // 海底基地
  landOil: number; // 海底油田
  landMonument: number; // 記念碑
  landHaribote: number; // ハリボテ
}

export const RULESET_PRESETS: Record<Ruleset, Partial<Settings>> = {
  classic: {
    commandMax: 20,
    islandSize: 12,
    maxExpPoint: 200,
    baseLevelUp: [20, 60, 120, 200],
    sBaseLevelUp: [50, 200],
    maxMoney: 9999,
    maxFood: 9999,
    maxOre: 99999,
    maxOil: 99999,
    maxWeapon: 99999,
    aidMinPop: 0,
    attackRestrictTurn: 0,
    initialArea: 0,
    initialBase: 1,
    possessThreshold: 0,
    unProtectionTurns: 0,
    guestPassword: "guest",
    monsterLevel: [2, 5, 7],
    monsterName: [
      "メカいのら",
      "いのら",
      "サンジラ",
      "レッドいのら",
      "ダークいのら",
      "いのらゴースト",
      "クジラ",
      "キングいのら",
    ],
    monsterBHP: [2, 1, 1, 3, 2, 1, 4, 5],
    monsterDHP: [0, 2, 2, 2, 2, 0, 2, 2],
    monsterSpecial: [0, 0, 3, 0, 1, 2, 4, 0],
    monsterExp: [5, 5, 7, 12, 15, 10, 20, 30],
    monsterValue: [0, 400, 500, 1000, 800, 300, 1500, 2000],
    monsterImage: [
      "monster7.gif",
      "monster0.gif",
      "monster5.gif",
      "monster1.gif",
      "monster2.gif",
      "monster8.gif",
      "monster6.gif",
      "monster3.gif",
    ],
    monsterImage2: ["", "", "monster4.gif", "", "", "", "monster4.gif", ""],
    monumentName: ["モノリス", "平和記念碑", "戦いの碑"],
    monumentImage: ["monument0.gif", "monument1.gif", "monument2.gif"],
  },
  qhako: {
    commandMax: 30,
    islandSize: 16,
    maxExpPoint: 255,
    baseLevelUp: [20, 60, 120, 200, 250],
    sBaseLevelUp: [50, 200, 250],
    maxMoney: 99999,
    maxFood: 99999,
    maxOre: 99999,
    maxOil: 99999,
    maxWeapon: 99999,
    aidMinPop: 1000,
    attackRestrictTurn: 10,
    initialArea: 45,
    initialBase: 1,
    possessThreshold: 70,
    unProtectionTurns: 50,
    guestPassword: "guest",
    monsterLevel: [7, 14, 21, 28, 35],
    monsterName: Array.from(
      { length: 36 },
      (_, i) =>
        [
          "メカいのら",
          "いのら",
          "サンジラ",
          "レッドいのら",
          "ダークいのら",
          "いのらゴースト",
          "クジラ",
          "キングいのら",
        ][i] ?? `怪獣#${i}`,
    ),
    monsterBHP: Array.from({ length: 36 }, (_, i) => (i % 5) + 2),
    monsterDHP: Array.from({ length: 36 }, (_, i) => (i % 3) + 1),
    monsterSpecial: Array.from({ length: 36 }, (_, i) => i % 10),
    monsterExp: Array.from({ length: 36 }, (_, i) => 5 + i * 2),
    monsterValue: Array.from({ length: 36 }, (_, i) =>
      i === 0 ? 0 : 400 + i * 150,
    ),
    monsterImage: Array.from({ length: 36 }, (_, i) => `monster${i % 10}.gif`),
    monsterImage2: Array.from({ length: 36 }, (_, i) =>
      i % 10 === 3 || i % 10 === 4 ? "monster4.gif" : "",
    ),
    monumentName: [
      "モノリス",
      "平和記念碑",
      "戦いの碑",
      "廉価記念碑",
      "予備記念碑",
      "予備記念碑",
      "予備記念碑",
      "予備記念碑",
      "災害の碑",
      "純金の碑",
      "怪獣記念碑",
      "ロケット記念碑",
      "ロケット台(LV1)",
      "ロケット台(LV2)",
      "ロケット台(LV3)",
      "ロケット台(LV4)",
      "ロケット台(LV5)",
      "ロケット台(LV6)",
      "ロケット台(LV7)",
    ],
    monumentImage: [
      "monument0.gif",
      "monument1.gif",
      "monument2.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monumentP.gif",
      "monumentG.gif",
      "monumentM.gif",
      "monument3.gif",
      "monument4.gif",
      "monument4.gif",
      "monument4.gif",
      "monument4.gif",
      "monument4.gif",
      "monument4.gif",
      "monument4.gif",
    ],
  },
};

const rawPartial = rawSettings as Partial<Settings>;
const initialRuleset: Ruleset = isValidRuleset(rawPartial.ruleset)
  ? rawPartial.ruleset
  : "classic";
const defaultSettings: Settings = {
  ...structuredClone(RULESET_PRESETS[initialRuleset]),
  ...structuredClone(rawPartial),
  ruleset: initialRuleset,
} as Settings;
const settings: Settings = structuredClone(defaultSettings);

export function isValidRuleset(value: unknown): value is Ruleset {
  return value === "classic" || value === "qhako";
}

export function getRuleset(): Ruleset {
  return settings.ruleset;
}

export function isQhakoRuleset(): boolean {
  return settings.ruleset === "qhako";
}

export function resetSettingsToDefaults(): void {
  Object.assign(settings, structuredClone(defaultSettings));
}

export function applyRuleset(
  ruleset: Ruleset,
  overrides?: Partial<Settings>,
): void {
  Object.assign(settings, structuredClone(RULESET_PRESETS[ruleset]));
  settings.ruleset = ruleset;
  if (overrides) {
    Object.assign(settings, overrides);
  }
}

export function applySettingsOverrides(overrides: Partial<Settings>): void {
  if (isValidRuleset(overrides.ruleset)) {
    Object.assign(
      settings,
      structuredClone(RULESET_PRESETS[overrides.ruleset]),
    );
  }
  Object.assign(settings, overrides);
}

export default settings;
