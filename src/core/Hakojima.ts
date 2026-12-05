import type * as Island from "./Island";
import Log, { type HistoryData, type LogData } from "./Log";
import settings from "./settings";

export interface HakojimaSnapshot {
  nextId: number;
  islandLastTime: number;
  islandTurn: number;
  islands: Island.Island[];
  logData: LogData[];
  history: HistoryData[];
}

export interface HakojimaSnapshotInput {
  nextId?: number;
  islandLastTime?: number;
  islandTurn?: number;
  islands?: Island.Island[];
  logData?: Array<Omit<LogData, "targetId"> & { targetId?: number }>;
  history?: HistoryData[];
}

export class Hakojima {
  public nextId: number; // 次に割り当てる島ID
  public islandLastTime: number; // 最終ターン経過時刻
  public islandTurn: number; // ターン数
  public islands: Island.Island[]; // 島データのリスト
  public logData: Log; // ログデータ
  public history: HistoryData[]; // 発見の記録

  constructor() {
    const unitMs = settings.unitTime * 1000;
    const now = Date.now();
    this.nextId = 1;
    this.islandLastTime = now - (now % unitMs);
    this.islandTurn = 1;
    this.islands = [];
    this.logData = new Log();
    this.history = [];
  }
}

export default Hakojima;
