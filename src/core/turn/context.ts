import type { HistoryEvent, LogEvent } from "../../i18n";
import type { PrizeMoneyCategory } from "../community";
import type Hakojima from "../Hakojima";
import type * as Island from "../Island";
import type Log from "../Log";
import type { LogMode } from "../Log";
import settings from "../settings";

export interface IslandMemo {
  bigmissile: number;
  propaganda: number;
  dead: number;
  oldPop: number;
  prepare2: number;
  monstersend: number;
  monstersend1?: number;
  monstersend2?: number;
  monstersend3?: number;
  monsEnsei?: number;
  esaAcquired?: number;
  afMissile: number;
  autoMgmChecked?: boolean;
  prepareCount: number;
  weatherAbortRemaining: number;
  afEmigra: number;
  foilHexes: Set<string>;
}

export interface TurnContext {
  readonly hako?: Hakojima;
  readonly turn: number;
  readonly warMode?: boolean;
  readonly logData: Log;
  readonly islandMemo: Record<number, IslandMemo>;
  readonly oceanMap?: Island.SubmapState;
  readonly spaceMap?: Island.SubmapState;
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
    weatherAbortRemaining: 10,
    afEmigra: 0,
    foilHexes: new Set<string>(),
  };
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
