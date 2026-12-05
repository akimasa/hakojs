import type { HistoryEvent, LogEvent } from "../../i18n";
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
}

export interface TurnContext {
  readonly turn: number;
  readonly logData: Log;
  readonly islandMemo: Record<number, IslandMemo>;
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
}

export function createIslandMemo(): IslandMemo {
  return {
    bigmissile: 0,
    propaganda: 0,
    dead: 0,
    oldPop: 0,
    prepare2: 0,
    monstersend: 0,
  };
}

export function randomArray(num: number): number[] {
  const arr: number[] = [];
  for (let i = 0; i < num; i++) {
    arr[i] = i;
  }
  let m = arr.length;
  while (m) {
    const i = Math.floor(Math.random() * m--);
    const t = arr[m];
    arr[m] = arr[i];
    arr[i] = t;
  }
  return arr;
}

export function randomPointArray(): { rpx: number[]; rpy: number[] } {
  const rpx: number[] = [];
  const rpy: number[] = [];
  for (let j = 0; j < settings.islandSize; j++) {
    for (let i = 0; i < settings.islandSize; i++) {
      rpx[i + j * settings.islandSize] = i;
      rpy[i + j * settings.islandSize] = j;
    }
  }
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

export function applyIncome(island: Island.Island): void {
  const [pop, farm, factory, mountain] = [
    island.pop,
    island.farm * 10,
    island.factory,
    island.mountain,
  ];

  if (pop > farm) {
    island.food += farm;
    island.money += Math.min(Math.floor((pop - farm) / 10), factory + mountain);
  } else {
    island.food += pop;
  }

  island.food = Math.trunc(island.food - pop * settings.eatenFood);
}
