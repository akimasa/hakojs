import type Hakojima from "./Hakojima";
import type { HakojimaSnapshot, HakojimaSnapshotInput } from "./Hakojima";
import Log from "./Log";
import settings from "./settings";

export function alignedTimestamp(now = Date.now()): number {
  const unitMs = settings.unitTime * 1000;
  return now - (now % unitMs);
}

export function resetWorld(hako: Hakojima, now = Date.now()): void {
  hako.nextId = 1; // 次に割り当てるID
  hako.islandLastTime = alignedTimestamp(now); // 開始時間
  hako.islandTurn = 1; // ターン数1
  hako.islands = []; // 島の数0
  hako.logData = new Log();
  hako.history = [];
  hako.delayedCommands = [];
}

export function toSnapshotData(hako: Hakojima): HakojimaSnapshot {
  return {
    nextId: hako.nextId,
    islandLastTime: hako.islandLastTime,
    islandTurn: hako.islandTurn,
    islands: hako.islands,
    logData: hako.logData.getLog(),
    history: hako.history,
    delayedCommands: hako.delayedCommands,
  };
}

export function serializeSnapshot(hako: Hakojima): string {
  return JSON.stringify(toSnapshotData(hako));
}

export function getDebugSnapshotJson(hako: Hakojima): string | undefined {
  if (!settings.debug) {
    return undefined;
  }
  return serializeSnapshot(hako);
}

export function loadSnapshot(hako: Hakojima, jsonstr: string): void {
  const json = JSON.parse(jsonstr) as HakojimaSnapshotInput;

  hako.islandLastTime =
    typeof json.islandLastTime === "number"
      ? json.islandLastTime
      : alignedTimestamp();
  hako.islandTurn = typeof json.islandTurn === "number" ? json.islandTurn : 1;

  const loadedIslands = Array.isArray(json.islands) ? json.islands : [];
  let maxId = 0;
  hako.islands = loadedIslands.map((raw) => {
    if (raw.id > maxId) {
      maxId = raw.id;
    }
    return {
      ...raw,
      prize: raw.prize && raw.prize.length > 0 ? raw.prize : "0,0,",
      score: raw.score ?? 0,
      comment: raw.comment ?? "",
      bbs: Array.isArray(raw.bbs) ? raw.bbs : [],
      commands: Array.isArray(raw.commands) ? raw.commands : [],
      ownerName: raw.ownerName ?? "",
      ally: raw.ally ?? 0,
      orderFlags: raw.orderFlags ?? 0,
      turnsu: raw.turnsu ?? 0,
      zyuni: raw.zyuni ?? 0,
      evil: raw.evil ?? 0,
      startTurn: raw.startTurn ?? 0,
      predelete: Boolean(raw.predelete),
      commentLabels: Array.isArray(raw.commentLabels) ? raw.commentLabels : [],
    };
  });

  hako.nextId = Math.max(json.nextId ?? 1, maxId + 1);
  hako.logData = new Log();
  if (Array.isArray(json.logData)) {
    hako.logData.replaceLogs(
      json.logData.map((entry) => ({
        log: entry.log,
        turn: entry.turn,
        id: entry.id,
        targetId: entry.targetId ?? 0,
        secret: Boolean(entry.secret),
      })),
    );
  }
  hako.history = Array.isArray(json.history) ? json.history : [];
  hako.delayedCommands = Array.isArray(json.delayedCommands)
    ? json.delayedCommands
    : [];
}
