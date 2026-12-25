import {
  encodeLogEvent,
  type LandSuccessLabelKey,
  type LogEvent,
  type Point,
  type SeichiLogPoint,
} from "../i18n";
import { lands } from "./lands";
import { isQhakoRuleset } from "./settings";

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

export type LogMode = "public" | "late" | "secret";

export type StealthMissileEvent = Extract<
  LogEvent,
  {
    kind:
      | "missile.outOfBounds"
      | "missile.caught"
      | "missile.noDamage"
      | "missile.waste"
      | "missile.monsterHard"
      | "missile.monsterKill"
      | "missile.monsterDamage"
      | "missile.hit"
      | "missile.trumpFlip";
  }
>;

export type LandDestroyerMissileEvent = Extract<
  LogEvent,
  {
    kind:
      | "missile.ldMountain"
      | "missile.ldSbase"
      | "missile.ldMonster"
      | "missile.ldSea"
      | "missile.ldLand";
  }
>;

function isLandDestroyerEvent(
  event: StealthMissileEvent | LandDestroyerMissileEvent,
): event is LandDestroyerMissileEvent {
  return (
    event.kind === "missile.ldMountain" ||
    event.kind === "missile.ldSbase" ||
    event.kind === "missile.ldMonster" ||
    event.kind === "missile.ldSea" ||
    event.kind === "missile.ldLand"
  );
}

export default class Log {
  private logData: LogData[];
  private logPool: LogData[] = []; // 通常ログ
  private lateLogPool: LogData[] = []; // 遅延ログ
  private secretLogPool: LogData[] = []; // 機密ログ
  private inTurn = false;
  private revision = 0;

  constructor() {
    this.logData = [];
  }

  public getLog(): LogData[] {
    return this.logData;
  }

  public getRevision(): number {
    return this.revision;
  }

  public replaceLogs(entries: LogData[]): void {
    this.logData = entries;
    this.revision++;
  }

  public beginTurn(): void {
    this.logPool = [];
    this.lateLogPool = [];
    this.secretLogPool = [];
    this.inTurn = true;
  }

  public resetTurn(): void {
    this.logPool = [];
    this.lateLogPool = [];
    this.secretLogPool = [];
    this.inTurn = false;
  }

  // 通常ログ
  public pushPublic(log: string, turn: number, id: number, targetId = 0): void {
    const entry: LogData = { log, turn, id, targetId, secret: false };
    if (this.inTurn) {
      this.logPool.push(entry);
    } else {
      this.logData.push(entry);
    }
  }

  // 遅延ログ
  public pushLate(log: string, turn: number, id: number, targetId = 0): void {
    const entry: LogData = { log, turn, id, targetId, secret: false };
    if (this.inTurn) {
      this.lateLogPool.push(entry);
    } else {
      this.logData.push(entry);
    }
  }

  // 機密ログ
  public pushSecret(log: string, turn: number, id: number, targetId = 0): void {
    const entry: LogData = { log, turn, id, targetId, secret: true };
    if (this.inTurn) {
      this.secretLogPool.push(entry);
    } else {
      this.logData.push(entry);
    }
  }

  public pushEvent(
    event: LogEvent,
    turn: number,
    id: number,
    targetId = 0,
    mode: LogMode = "public",
  ): void {
    const encoded = encodeLogEvent(event);
    if (mode === "secret") {
      this.pushSecret(encoded, turn, id, targetId);
    } else if (mode === "late") {
      this.pushLate(encoded, turn, id, targetId);
    } else {
      this.pushPublic(encoded, turn, id, targetId);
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
    this.revision++;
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
      // 機密関係
      if (entry.secret) {
        // 機密表示権利チェック
        return ownerMode && entry.id === islandId;
      }
      // 表示対象チェック
      return entry.id === islandId || entry.targetId === islandId;
    });
  }

  // 対象地形の種類による失敗 (Perl hako-turn.cgi:7696-7708: 幽霊船→海、迷彩いのら→荒地へ擬装)
  public logLandFail(obj: {
    id: number;
    name: string;
    comId: number;
    landKind: number;
    landValue: number;
    landOwner?: string;
    point: Point;
    turn: number;
  }): void {
    let { landKind, landValue, landOwner } = obj;
    if (isQhakoRuleset()) {
      if (landKind === lands.GhostShip) {
        landKind = lands.Sea;
        landValue = 0;
        landOwner = undefined;
      } else if (
        landKind === lands.Monster &&
        Math.floor(landValue / 100) === 26
      ) {
        landKind = lands.Waste;
        landValue = 0;
      }
    }
    this.pushEvent(
      {
        v: 1,
        kind: "command.cancel.landFail",
        island: obj.name,
        comId: obj.comId,
        point: obj.point,
        landKind,
        landValue,
        ...(landOwner ? { landOwner } : {}),
      },
      obj.turn,
      obj.id,
      0,
    );
  }

  // 整地系成功
  public logLandSuc(obj: {
    id: number;
    name: string;
    comId: number;
    point?: Point | "hidden";
    turn: number;
    secret?: boolean;
    labelKey?: LandSuccessLabelKey;
    undergroundPoint?: Point;
  }): void {
    this.pushEvent(
      {
        v: 1,
        kind: "command.landSuccess",
        island: obj.name,
        comId: obj.comId,
        point: obj.point,
        ...(obj.undergroundPoint
          ? { undergroundPoint: obj.undergroundPoint }
          : {}),
        ...(obj.labelKey ? { labelKey: obj.labelKey } : {}),
      },
      obj.turn,
      obj.id,
      0,
      obj.secret ? "secret" : "public",
    );
  }

  // 整地系ログまとめ (Perl hako-turn.cgi:7552-7591, 7728-7731)
  public logPrepareSummary(obj: {
    id: number;
    name: string;
    count: number;
    points?: SeichiLogPoint[];
    turn: number;
  }): void {
    this.pushEvent(
      {
        v: 1,
        kind: "qhako.prepareSummary",
        island: obj.name,
        count: obj.count,
        ...(obj.points && obj.points.length > 0 ? { points: obj.points } : {}),
      },
      obj.turn,
      obj.id,
      0,
    );
  }

  // 植林orミサイル基地の公開偽装ログ
  public logPlantPublic(obj: { id: number; name: string; turn: number }): void {
    this.pushEvent(
      {
        v: 1,
        kind: "command.plantPublic",
        island: obj.name,
      },
      obj.turn,
      obj.id,
      0,
    );
  }

  // 毎ターンの「箱庭諸島統計」全体公開ログ (Perl hako-turn.cgi:167-174)
  public logWorldStats(obj: {
    turn: number;
    pop: number;
    area: number;
    money: number;
    bank: number;
  }): void {
    this.pushEvent(
      {
        v: 1,
        kind: "qhako.worldStats",
        pop: obj.pop,
        area: obj.area,
        money: obj.money,
        bank: obj.bank,
      },
      obj.turn,
      0,
      0,
      "public",
    );
  }

  public logMissileEvent(obj: {
    id: number;
    name: string;
    targetId: number;
    turn: number;
    stealth?: boolean;
    event: StealthMissileEvent | LandDestroyerMissileEvent;
  }): void {
    const { id, name, targetId, turn, stealth = false, event } = obj;
    if (stealth && !isLandDestroyerEvent(event)) {
      // ステルスミサイルは発信元を伏せた遅延ログと発信元付きの機密ログへ分離
      const publicEvent: StealthMissileEvent = { ...event, island: undefined };
      const secretEvent: StealthMissileEvent = { ...event, island: name };
      this.pushEvent(publicEvent, turn, targetId, 0, "late");
      this.pushEvent(secretEvent, turn, id, targetId, "secret");
    } else {
      const publicEvent: LogEvent = { ...event, island: name };
      this.pushEvent(publicEvent, turn, id, targetId, "public");
    }
  }
}
