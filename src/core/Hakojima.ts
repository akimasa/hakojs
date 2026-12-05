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
  public nextId: number;
  public islandLastTime: number;
  public islandTurn: number;
  public islands: Island.Island[];
  public logData: Log;
  public history: HistoryData[];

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
