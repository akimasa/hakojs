import {
  createDefaultCommunityState,
  type WorldCommunityState,
} from "./community";
import * as Island from "./Island";
import Log, { type HistoryData, type LogData } from "./Log";
import settings from "./settings";

export function createSubmap(size: number): Island.SubmapState {
  const grid: Island.Land[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => ({ kind: Island.lands.Sea, value: 0 })),
  );
  return {
    size,
    grid,
    bbs: [],
  };
}

export interface HakojimaSnapshot {
  nextId: number;
  islandLastTime: number;
  islandTurn: number;
  islands: Island.Island[];
  logData: LogData[];
  history: HistoryData[];
  delayedCommands: Island.DelayedCommand[];
  oceanMap?: Island.SubmapState;
  spaceMap?: Island.SubmapState;
  community?: WorldCommunityState;
}

export interface HakojimaSnapshotInput {
  nextId?: number;
  islandLastTime?: number;
  islandTurn?: number;
  islands?: Island.Island[];
  logData?: Array<Omit<LogData, "targetId"> & { targetId?: number }>;
  history?: HistoryData[];
  delayedCommands?: Island.DelayedCommand[];
  oceanMap?: Island.SubmapState;
  spaceMap?: Island.SubmapState;
  community?: WorldCommunityState;
}

export class Hakojima {
  public nextId: number; // 次に割り当てる島ID
  public islandLastTime: number; // 最終ターン経過時刻
  public islandTurn: number; // ターン数
  public islands: Island.Island[]; // 島データのリスト
  public logData: Log; // ログデータ
  public history: HistoryData[]; // 発見の記録
  public delayedCommands: Island.DelayedCommand[]; // 遅延実行キュー
  public oceanMap: Island.SubmapState; // 共通海域マップ (12x12)
  public spaceMap: Island.SubmapState; // 宇宙マップ (16x16)
  public community: WorldCommunityState; // 取引所・陣営・ランキング・プロフィール・解析

  constructor() {
    const unitMs = settings.unitTime * 1000;
    const now = Date.now();
    this.nextId = 1;
    this.islandLastTime = now - (now % unitMs);
    this.islandTurn = 1;
    this.islands = [];
    this.logData = new Log();
    this.history = [];
    this.delayedCommands = [];
    this.oceanMap = createSubmap(12);
    this.spaceMap = createSubmap(16);
    this.community = createDefaultCommunityState();
  }
}

export default Hakojima;
