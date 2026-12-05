export interface LogData {
  log: string;
  turn: number;
  id: number;
  targetId: number;
  secret: boolean;
}

export interface HistoryData {
  turn: number;
  log: string;
}

export default class Log {
  public logData: LogData[];
  private logPool: LogData[] = [];
  private lateLogPool: LogData[] = [];
  private secretLogPool: LogData[] = [];
  private inTurn = false;

  constructor() {
    this.logData = [];
  }

  public getLog(): LogData[] {
    return this.logData;
  }

  public beginTurn(): void {
    this.logPool = [];
    this.lateLogPool = [];
    this.secretLogPool = [];
    this.inTurn = true;
  }

  public pushPublic(log: string, turn: number, id: number, targetId = 0): void {
    const entry: LogData = { log, turn, id, targetId, secret: false };
    if (this.inTurn) {
      this.logPool.push(entry);
    } else {
      this.logData.push(entry);
    }
  }

  public pushLate(log: string, turn: number, id: number, targetId = 0): void {
    const entry: LogData = { log, turn, id, targetId, secret: false };
    if (this.inTurn) {
      this.lateLogPool.push(entry);
    } else {
      this.logData.push(entry);
    }
  }

  public pushSecret(log: string, turn: number, id: number, targetId = 0): void {
    const entry: LogData = { log, turn, id, targetId, secret: true };
    if (this.inTurn) {
      this.secretLogPool.push(entry);
    } else {
      this.logData.push(entry);
    }
  }

  public pushLog(obj: Omit<LogData, "targetId"> & { targetId?: number }): void {
    const targetId = obj.targetId ?? 0;
    if (obj.secret) {
      this.pushSecret(obj.log, obj.turn, obj.id, targetId);
    } else {
      this.pushPublic(obj.log, obj.turn, obj.id, targetId);
    }
  }

  /**
   * Append turn pools in order so reverse chronological display shows:
   * secret logs -> delayed stealth logs -> normal public logs.
   */
  public flushTurn(): void {
    this.logData.push(
      ...this.logPool,
      ...this.lateLogPool,
      ...this.secretLogPool,
    );
    this.logPool = [];
    this.lateLogPool = [];
    this.secretLogPool = [];
    this.inTurn = false;
  }

  public pruneOlderThan(minTurn: number): void {
    this.logData = this.logData.filter((entry) => entry.turn >= minTurn);
  }

  public getPublicLogs(minTurn: number): LogData[] {
    return this.logData.filter(
      (entry) => !entry.secret && entry.turn >= minTurn,
    );
  }

  public getIslandLogs(
    islandId: number,
    ownerMode: boolean,
    minTurn: number,
  ): LogData[] {
    return this.logData.filter((entry) => {
      if (entry.turn < minTurn) return false;
      if (entry.secret) {
        return ownerMode && entry.id === islandId;
      }
      return entry.id === islandId || entry.targetId === islandId;
    });
  }

  public logLandFail(obj: {
    id: number;
    name: string;
    comName: string;
    landName: string;
    point: string;
    turn: number;
  }): void {
    const { id, name, comName, landName, point, turn } = obj;
    this.pushPublic(
      `<span class="name">${name}島</span>で予定されていた` +
        `<span class="command">${comName}</span>は、` +
        `予定地の<span class="point">${point}</span>が` +
        `<b>${landName}</b>だったため中止されました。`,
      turn,
      id,
      0,
    );
  }

  public logLandSuc(obj: {
    id: number;
    name: string;
    comName: string;
    point: string;
    turn: number;
  }): void {
    const { id, turn, name, point, comName } = obj;
    this.pushPublic(
      `<span class="name">${name}島${point}</span>で` +
        `<span class="command">${comName}</span>が行われました。`,
      turn,
      id,
      0,
    );
  }
}
