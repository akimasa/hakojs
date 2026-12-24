import settings, {
  getEffectiveBaseLevelUp,
  getEffectiveSBaseLevelUp,
  isWarFlagEnabled,
  type WarFlagLikeHako,
} from "./settings";

// 地形番号
export enum lands {
  Sea = 0, // 海（value >= 10 で養殖場、value == 1 で浅瀬）
  Waste = 1, // 荒地
  Plains = 2, // 平地
  Town = 3, // 町系
  Forest = 4, // 森
  Farm = 5, // 農場
  Factory = 6, // 工場
  Base = 7, // ミサイル基地
  Defence = 8, // 防衛施設
  Mountain = 9, // 山
  Monster = 10, // 怪獣
  Sbase = 11, // 海底基地
  Oil = 12, // 海底油田
  Monument = 13, // 記念碑
  Haribote = 14, // ハリボテ
  Osen = 15, // 汚染土壌
  Slum = 16, // スラム街
  Tower = 17, // 商業ビル
  Seisei = 18, // 精製場
  Bank = 19, // 銀行
  Stadium = 20, // スタジアム
  Amusement = 21, // 遊園地
  Casino = 22, // カジノ
  Park = 23, // 公園
  School = 24, // 学校
  Dome = 25, // ドーム
  Airport = 26, // 空港
  Fire = 27, // 消防署
  Warp = 28, // 転移装置
  Zoo = 29, // 動物園
  Bigcity = 30, // 大都市
  Expo = 31, // 博覧会
  Megacity = 32, // 巨大都市
  Megatower = 33, // 巨大ビル
  MegaFact = 34, // 巨大工場
  Deathtrap = 35, // デストラップ
  Windmill = 36, // 風車
  Myhome = 37, // マイホーム
  WarpR = 38, // 転移先装置
  Port = 39, // 港
  Police = 40, // 警察署
  KInora = 41, // 究想いのら
  Trump = 42, // トランプ
  Flower = 43, // 花
  Dokan = 44, // 土管
  Fuji = 45, // 富士山
  Tcity = 46, // 商業都市
  MegaFarm = 47, // 巨大農場
  Hugecity = 48, // 超巨大都市
  Breakwater = 49, // 防波堤
  SMonument = 50, // 海底記念碑
  Hospital = 51, // 病院

  // 艦船14実体種
  Pirate = 101, // 海賊船
  MonsShip = 102, // 海獣掃討艇
  AegisShip = 103, // イージス艦
  ProbeShip = 104, // 海底探査船
  GhostShip = 107, // 幽霊船
  TreasureS = 108, // 宝船
  FishSShip = 109, // 小型漁船
  FishMShip = 110, // 中型漁船
  FishLShip = 111, // 大型漁船
  WingDragon = 112, // 翼竜
  IceFloe = 113, // 流氷
  CoupleRock = 114, // 夫婦岩
  Titanic = 115, // 豪華客船
  BalloonS = 116, // 海風船

  // 海域用
  OceanIsland = 71, // 無人島
  OceanPlayer = 72, // プレイヤー島
  OceanMonster = 73, // 海域怪獣

  // 宇宙用
  SpaceEarth = 201, // 地球
  SpaceUnit = 202, // 宇宙ユニット
  SpaceCity = 203, // 宇宙都市
  SpaceFarm = 205, // 宇宙農場
  SpaceFactory = 206, // 宇宙工場
  SpaceBase = 207, // 宇宙ミサイル基地
  SpaceDefence = 208, // 宇宙防衛施設
  SpaceSatellite = 210, // 宇宙衛星
}

/**
 * 経験値から基地レベルを算出する。
 * Compute base, space base, pipe (Dokan), or submerged base level from accumulated experience points.
 */
export function expToLevel(
  kind: lands,
  exp: number,
  baseLevelUp?: number[],
  sBaseLevelUp?: number[],
  warModeOrHako?: boolean | WarFlagLikeHako,
): number {
  if (kind === lands.Dokan) {
    return exp % 100;
  }
  const isWar =
    settings.ruleset === "qhako" &&
    (typeof warModeOrHako === "boolean"
      ? warModeOrHako
      : isWarFlagEnabled(settings, warModeOrHako));
  const effectiveBase = isWar
    ? getEffectiveBaseLevelUp(settings, true)
    : (baseLevelUp ?? getEffectiveBaseLevelUp(settings, warModeOrHako));
  const effectiveSBase = isWar
    ? getEffectiveSBaseLevelUp(settings, true)
    : (sBaseLevelUp ?? getEffectiveSBaseLevelUp(settings, warModeOrHako));
  // ミサイル基地 / 宇宙ミサイル基地 / 海底基地に応じた経験値テーブルを選択
  const table =
    kind === lands.Base || kind === lands.SpaceBase
      ? effectiveBase
      : effectiveSBase;
  for (let i = table.length + 1; i > 1; i--) {
    if (exp >= table[i - 2]) {
      return i;
    }
  }
  return 1;
}

/**
 * 基地のレベル（発射可能ミサイル数）が上限に達する経験値上限を返す。
 * ミサイル数上限到達後に経験値を増やさないため、settings.maxExpPoint とレベルテーブル最終値の小さい方を返す。
 */
export function getBaseExpCap(
  kind: lands,
  baseLevelUp?: number[],
  sBaseLevelUp?: number[],
  warModeOrHako?: boolean | WarFlagLikeHako,
): number {
  if (kind === lands.Dokan) {
    return settings.maxExpPoint;
  }
  const isWar =
    settings.ruleset === "qhako" &&
    (typeof warModeOrHako === "boolean"
      ? warModeOrHako
      : isWarFlagEnabled(settings, warModeOrHako));
  const effectiveBase = isWar
    ? getEffectiveBaseLevelUp(settings, true)
    : (baseLevelUp ?? getEffectiveBaseLevelUp(settings, warModeOrHako));
  const effectiveSBase = isWar
    ? getEffectiveSBaseLevelUp(settings, true)
    : (sBaseLevelUp ?? getEffectiveSBaseLevelUp(settings, warModeOrHako));
  const table =
    kind === lands.Base || kind === lands.SpaceBase
      ? effectiveBase
      : effectiveSBase;
  if (table.length === 0) {
    return settings.maxExpPoint;
  }
  const maxTableExp = table[table.length - 1];
  return Math.min(settings.maxExpPoint, maxTableExp);
}

// 艦船情報エンコード/デコード (order * 10000 + hp * 1000 + ownerId)
export function encodeShipValue(
  order: number,
  hp: number,
  ownerId: number,
): number {
  return order * 10000 + hp * 1000 + ownerId;
}

export function shipSpec(lv: number): {
  order: number;
  hp: number;
  ownerId: number;
} {
  const order = Math.floor(lv / 10000);
  const rem = lv - order * 10000;
  const hp = Math.floor(rem / 1000);
  const ownerId = rem - hp * 1000;
  return { order, hp, ownerId };
}

// 巨大怪獣（究想いのら等）エンコード/デコード
export function encodeBigMonsterValue(
  limit: number,
  hp: number,
  landKind: number,
  pos: number,
): number {
  return limit * 10000 + hp * 100 + landKind * 10 + pos;
}

export function bigMonsterSpec(lv: number): {
  limit: number;
  hp: number;
  landKind: number;
  pos: number;
} {
  const limit = Math.floor(lv / 10000);
  const d = lv - limit * 10000;
  const hp = Math.floor(d / 100);
  const d2 = d - hp * 100;
  const landKind = Math.floor(d2 / 10);
  const pos = d2 - landKind * 10;
  return { limit, hp, landKind, pos };
}
