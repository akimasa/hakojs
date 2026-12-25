import type {
  HistoryEvent,
  LogEvent,
  SeichiLogPoint,
  SeichiPointKind,
} from "../../i18n";
import type { PrizeMoneyCategory } from "../community";
import type Hakojima from "../Hakojima";
import type * as Island from "../Island";
import type Log from "../Log";
import type { LogMode } from "../Log";
import settings, { isQhakoRuleset } from "../settings";
import type { TurnStartStats } from "./turnStart";

export interface ForcedPunish {
  kind: number;
  x: number;
  y: number;
}

export interface IslandMemo {
  bigmissile: number;
  colony?: number;
  tunami?: number;
  propaganda: number;
  dead: number;
  oldPop: number;
  prepare2: number;
  monstersend: number;
  monstersend1?: number;
  monstersend2?: number;
  monstersend3?: number;
  monsEnsei?: number;
  /** Perl hako-turn.cgi:2446: 防衛衛星がこのターンに迎撃した回数 ($island->{'eis4'} - 1)。燃料は spaceHex でまとめて引く */
  defenseSatelliteHits?: number;
  /** Perl $island->{'esa'}: このターンに倒した怪獣の餌。ターン後半に island.esa へ移す（0 は移らない） */
  esaAcquired?: number;
  afMissile: number;
  /** Perl hako-turn.cgi:846, 9485: ターン開始時 (estimateS) に通常怪獣 (Monster) が存在したフラグ */
  monsmgmflg?: boolean;
  autoMgmChecked?: boolean;
  /** Perl hako-turn.cgi:9525: ターン開始時 (estimateS) にマイホームが存在したフラグ */
  hadMyhome?: boolean;
  prepareCount: number;
  seichiPoints?: SeichiLogPoint[];
  weatherAbortRemaining: number;
  afEmigra: number;
  foilHexes: Set<string>;
  /** Perl $HdefenceHex: この島のマスの防衛判定の結果 (true = 防衛内)。ターン中に使い回す。アルミ箔は foilHexes */
  defenceHexes?: Map<string, boolean>;
  /** Perl $HdefenceSpace: この島の宇宙ミサイルが迎撃されずに着弾したマス。後の弾は迎撃されない */
  spaceDefencePassed?: Set<string>;
  pendingPunish?: ForcedPunish;
  spawnedMonstersInGrowth?: Set<string>;
  spawnedShipsInGrowth?: Set<string>;
  /** ターン開始時の集計。qhako のターン処理でだけ入る。読むときは getTurnStart を使う */
  start?: TurnStartStats;
  /** ターン末の集計 (Perl estimateE) の時点の海底の割合と人口。後から落ちた隕石などでは変わらない */
  endSea?: { seaRate: number; popSea: number };
}

export interface TurnContext {
  readonly hako?: Hakojima;
  readonly turn: number;
  readonly warMode?: boolean;
  readonly logData: Log;
  readonly islandMemo: Record<number, IslandMemo>;
  readonly oceanMap?: Island.SubmapState;
  readonly spaceMap?: Island.SubmapState;
  /** Perl hako-turn.cgi:98-101, 4689-4696: BF用究想いのら出現フラグ（1体出現で消費し全BFで共有） */
  kinoraFlg?: boolean;
  /** Perl hako-turn.cgi:7084-7086: このターンに移動・出現済みの究想いのら中心 (`島ID:x,y`、全島で共有) */
  kinoraMoved?: Set<string>;
  getAllIslands?(): Island.Island[];
  getIsland(id: number): Island.Island | undefined;
  random(i: number): number;
  logEvent(
    event: LogEvent,
    id: number,
    targetId?: number,
    mode?: LogMode,
  ): void;
  pushHistoryEvent(event: HistoryEvent): void;
  logPrize(
    id: number,
    name: string,
    prizeKind: number,
    turnPrize?: number,
  ): void;
  enqueueDelayedCommand(cmd: Omit<Island.DelayedCommand, "id">): void;
  addPrizeMoney?: (
    islandId: number,
    amount: number,
    category?: PrizeMoneyCategory,
  ) => void;
  recordMonsterKill?: (
    killerId: number,
    targetId: number,
    monsterKind: number,
  ) => void;
  addShipSink?: (
    islandId: number,
    count?: number,
    shipKind?: number,
    byMissile?: boolean,
  ) => void;
}

export function createIslandMemo(): IslandMemo {
  return {
    bigmissile: 0,
    colony: 0,
    tunami: 0,
    propaganda: 0,
    dead: 0,
    oldPop: 0,
    prepare2: 0,
    monstersend: 0,
    monstersend1: 0,
    monstersend2: 0,
    monstersend3: 0,
    monsEnsei: 0,
    esaAcquired: 0,
    afMissile: 0,
    prepareCount: 0,
    seichiPoints: [],
    weatherAbortRemaining: 10,
    afEmigra: 0,
    foilHexes: new Set<string>(),
    defenceHexes: new Map<string, boolean>(),
    spaceDefencePassed: new Set<string>(),
    spawnedMonstersInGrowth: new Set<string>(),
    spawnedShipsInGrowth: new Set<string>(),
  };
}

export function markGrowthMonsterSpawned(
  ctx: TurnContext,
  islandId: number,
  x: number,
  y: number,
): void {
  const memo = ctx.islandMemo[islandId];
  if (!memo) return;
  if (!memo.spawnedMonstersInGrowth) {
    memo.spawnedMonstersInGrowth = new Set<string>();
  }
  memo.spawnedMonstersInGrowth.add(`${x},${y}`);
}

export function markGrowthShipSpawned(
  ctx: TurnContext,
  islandId: number,
  x: number,
  y: number,
): void {
  const memo = ctx.islandMemo[islandId];
  if (!memo) return;
  if (!memo.spawnedShipsInGrowth) {
    memo.spawnedShipsInGrowth = new Set<string>();
  }
  memo.spawnedShipsInGrowth.add(`${x},${y}`);
}

/**
 * 整地系コマンド成功ログの記録 (Perl hako-turn.cgi:981-991, 1066-1076, 1152-1162, 2010-2020)
 * - qhako かつ logOmit2 === 1: 座標と種別を収集してターン末尾に1本化
 * - qhako かつ logOmit2 === 2: 回数のみ収集してターン末尾に座標なしで1本化
 * - classic または logOmit2 === 0: 個別に logLandSuc を出力
 */
export function recordSeichiLog(
  ctx: TurnContext,
  island: Island.Island,
  seichiKind: SeichiPointKind,
  comId: number,
  point: [number, number],
): void {
  const omitMode = isQhakoRuleset() ? (settings.logOmit2 ?? 1) : 0;
  if (omitMode > 0) {
    const memo = ctx.islandMemo[island.id];
    memo.prepareCount++;
    if (omitMode === 1) {
      if (!memo.seichiPoints) memo.seichiPoints = [];
      memo.seichiPoints.push({ x: point[0], y: point[1], kind: seichiKind });
    }
  } else {
    ctx.logData.logLandSuc({
      id: island.id,
      name: island.name,
      comId,
      point,
      turn: ctx.turn,
    });
  }
}

// 0から(n - 1)までの数字が一回づつ出てくる数列を作る
export function randomArray(num: number): number[] {
  const arr: number[] = [];
  for (let i = 0; i < num; i++) {
    arr[i] = i;
  }
  // シャッフル
  let m = arr.length;
  while (m) {
    const i = Math.floor(Math.random() * m--);
    const t = arr[m];
    arr[m] = arr[i];
    arr[i] = t;
  }
  return arr;
}

// (0,0)から(size - 1, size - 1)までの座標が一回づつ出てくる配列を作る
export function randomPointArray(): { rpx: number[]; rpy: number[] } {
  // 元の箱庭諸島と厳密には非互換
  const rpx: number[] = [];
  const rpy: number[] = [];
  for (let j = 0; j < settings.islandSize; j++) {
    for (let i = 0; i < settings.islandSize; i++) {
      rpx[i + j * settings.islandSize] = i;
      rpy[i + j * settings.islandSize] = j;
    }
  }
  // シャッフル
  let m = rpx.length;
  while (m) {
    const i = Math.floor(Math.random() * m--);
    let t = rpx[m];
    rpx[m] = rpx[i];
    rpx[i] = t;

    t = rpy[m];
    rpy[m] = rpy[i];
    rpy[i] = t;
  }
  return { rpx, rpy };
}

// 収入、消費フェイズ
export function applyIncome(island: Island.Island): void {
  const [pop, farm, factory, mountain] = [
    island.pop,
    island.farm * 10,
    island.factory,
    island.mountain,
  ];

  // 収入
  if (pop > farm) {
    // 農業だけじゃ手が余る場合
    island.food += farm; // 農場フル稼働
    island.money += Math.min(Math.floor((pop - farm) / 10), factory + mountain);
  } else {
    // 農業だけで手一杯の場合
    island.food += pop; // 全員野良仕事
  }

  // 食料消費
  island.food = Math.trunc(island.food - pop * settings.eatenFood);
}
