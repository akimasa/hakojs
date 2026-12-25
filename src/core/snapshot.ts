import {
  createDefaultCommunityState,
  createDefaultTournamentState,
  repairAccessStats,
} from "./community";
import { isTournamentMode, TOURNAMENT_QUALIFYING_TURN } from "./gameMode";
import Hakojima, {
  createSpaceMap,
  createSubmap,
  type HakojimaSnapshot,
  type HakojimaSnapshotInput,
} from "./Hakojima";
import Log from "./Log";
import { lands } from "./lands";
import settings, { isQhakoRuleset } from "./settings";
import { ORDER_FLAGS_PERSIST_MASK } from "./turn/economy";

const OCEAN_AX = [0, 1, 1, 1, 0, -1, 0];
const OCEAN_AY = [0, -1, 0, 1, 1, 0, -1];

function countAroundOceanSea(
  grid: Hakojima["oceanMap"]["grid"],
  size: number,
  x: number,
  y: number,
): number {
  if (grid[x]?.[y]?.kind !== lands.Sea) {
    return 0;
  }
  let count = 0;
  for (let i = 1; i < 7; i++) {
    let sx = x + OCEAN_AX[i];
    const sy = y + OCEAN_AY[i];
    if (sy % 2 === 0 && y % 2 !== 0) {
      sx--;
    }
    if (sx >= 0 && sx < size && sy >= 0 && sy < size) {
      if (grid[sx][sy].kind === lands.Sea) {
        count++;
      }
    }
  }
  return count;
}

function populateOceanUninhabitedIslands(
  oceanMap: Hakojima["oceanMap"],
  count: number,
  random: () => number,
): void {
  const size = oceanMap.size;
  if (size <= 2 || count <= 0) {
    return;
  }
  const innerSpan = size - 2;
  const maxAttempts = size * size * 8;
  let placed = 0;
  let attempts = 0;

  while (placed < count && attempts < maxAttempts) {
    attempts++;
    const x = Math.floor(random() * innerSpan) + 1;
    const y = Math.floor(random() * innerSpan) + 1;
    if (countAroundOceanSea(oceanMap.grid, size, x, y) >= 6) {
      oceanMap.grid[x][y] = { kind: lands.OceanIsland, value: 0 };
      placed++;
    }
  }

  // 高密度設定で周囲6海確保が困難な場合のみ、内側の空き海マスへフォールバック配置
  if (placed < count) {
    for (let y = 1; y < size - 1 && placed < count; y++) {
      for (let x = 1; x < size - 1 && placed < count; x++) {
        if (oceanMap.grid[x][y].kind === lands.Sea) {
          oceanMap.grid[x][y] = { kind: lands.OceanIsland, value: 0 };
          placed++;
        }
      }
    }
  }
}

export function alignedTimestamp(now = Date.now()): number {
  const unitMs = settings.unitTime * 1000;
  return now - (now % unitMs);
}

export function resetWorld(
  hako: Hakojima,
  now = Date.now(),
  random: () => number = Math.random,
): void {
  const isTournament = isQhakoRuleset() && isTournamentMode(hako);
  hako.nextId = 1; // 次に割り当てるID
  hako.islandLastTime = alignedTimestamp(now); // 開始時間
  hako.islandTurn = isTournament ? 2 : 1; // トーナメント時はターン2開始 (Perl hako-mente.cgi:141-145)
  hako.islands = []; // 島の数0
  hako.logData = new Log();
  hako.history = [];
  hako.delayedCommands = [];
  hako.oceanMap = createSubmap(12);
  if (isQhakoRuleset()) {
    populateOceanUninhabitedIslands(hako.oceanMap, settings.maxIsland, random);
  }
  hako.spaceMap = createSpaceMap(settings.islandSize, hako.islandTurn, random);
  const prevOverrides = hako.community?.settingsOverrides
    ? { ...hako.community.settingsOverrides }
    : {};
  hako.community = createDefaultCommunityState();
  hako.community.settingsOverrides = prevOverrides;
  if (isTournament) {
    // Perl hako-mente.cgi:152-161: 簡易トーナメント初期化 (予選モード, 切替ターン=$HyosenTurn, round=0, turnCount=0)
    hako.community.tournament = createDefaultTournamentState({
      phase: "qualifying",
      round: 0,
      turnCount: 0,
      switchTurn: settings.yosenTurn ?? TOURNAMENT_QUALIFYING_TURN,
    });
  }
}

export function toSnapshotData(hako: Hakojima): HakojimaSnapshot {
  return {
    nextId: hako.nextId,
    islandLastTime: hako.islandLastTime,
    islandTurn: hako.islandTurn,
    islands: hako.islands.map((island) => ({
      ...island,
      orderFlags: island.orderFlags & ORDER_FLAGS_PERSIST_MASK,
    })),
    logData: hako.logData.getLog(),
    history: hako.history,
    delayedCommands: hako.delayedCommands,
    oceanMap: hako.oceanMap,
    spaceMap: hako.spaceMap,
    community: hako.community,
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

/**
 * 旧版が島の配置時に入れていた海域のシールド耐久 (value2=5) を、読み込み時に取り除く。
 * Perl には耐久を正の値にする処理が無いため (hako-turn.cgi:4099-4113)、残っている値はすべて旧版のもの。
 */
export function clearOceanShield(ocean: Hakojima["oceanMap"]): void {
  for (const col of ocean.grid) {
    for (const cell of col) {
      if (cell.kind === lands.OceanPlayer && (cell.value2 ?? 0) > 0) {
        cell.value2 = 0;
      }
    }
  }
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
      orderFlags: (raw.orderFlags ?? 0) & ORDER_FLAGS_PERSIST_MASK,
      turnsu: raw.turnsu ?? 0,
      zyuni: raw.zyuni ?? 0,
      evil: raw.evil ?? 0,
      startTurn: raw.startTurn ?? 0,
      predelete: Boolean(raw.predelete),
      commentLabels: Array.isArray(raw.commentLabels) ? raw.commentLabels : [],
      ore: raw.ore ?? 0,
      oil: raw.oil ?? 0,
      weapon: raw.weapon ?? 0,
      sfarm: raw.sfarm ?? 0,
      tower: raw.tower ?? 0,
      seisei: raw.seisei ?? 0,
      bank: raw.bank ?? 0,
      port: raw.port ?? 0,
      forest: raw.forest ?? 0,
      fireStation: raw.fireStation ?? 0,
      police: raw.police ?? 0,
      hospital: raw.hospital ?? 0,
      windmill: raw.windmill ?? 0,
      school: raw.school ?? 0,
      weather: raw.weather ?? 14,
      weatherHistory: Array.isArray(raw.weatherHistory)
        ? raw.weatherHistory
        : [],
      presents: Array.isArray(raw.presents) ? raw.presents : Array(14).fill(0),
      vprizes: Array.isArray(raw.vprizes) ? raw.vprizes : Array(14).fill(0),
      status: raw.status ?? 0,
      rankPoint: raw.rankPoint ?? 0,
      rocketLevel: raw.rocketLevel ?? 0,
      disasterCount: raw.disasterCount ?? 0,
      foilTurns: raw.foilTurns ?? 0,
      antiNuke: raw.antiNuke ?? 0,
      isBattleField: Boolean(raw.isBattleField),
      underground: Array.isArray(raw.underground) ? raw.underground : [],
      satellites: Array.isArray(raw.satellites)
        ? raw.satellites
        : [0, 0, 0, 0, 0],
      spaceDissatisfaction: raw.spaceDissatisfaction ?? 0,
      petMonster: raw.petMonster ?? null,
      monsterFeed: raw.monsterFeed ?? 0,
      esa: raw.esa ?? 0,
      allex: raw.allex ?? 0,
      missileA: raw.missileA ?? 0,
      popspace: raw.popspace ?? 0,
      spa: raw.spa ?? 0,
      winP: raw.winP ?? 0,
      loseP: raw.loseP ?? 0,
      winS: raw.winS ?? 0,
      possess: raw.possess ?? 0,
      oceanX: typeof raw.oceanX === "number" ? raw.oceanX : undefined,
      oceanY: typeof raw.oceanY === "number" ? raw.oceanY : undefined,
      cmdTurn: raw.cmdTurn ?? 0,
      cmdIp: raw.cmdIp ?? "",
      cmdId: raw.cmdId ?? 0,
      cmdtime: raw.cmdtime ?? 0,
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
  hako.oceanMap = json.oceanMap ?? createSubmap(12);
  clearOceanShield(hako.oceanMap);
  hako.spaceMap =
    json.spaceMap ?? createSpaceMap(settings.islandSize, hako.islandTurn);
  const defaultCommunity = createDefaultCommunityState();
  hako.community = json.community
    ? {
        ...defaultCommunity,
        ...json.community,
        tournament: json.community.tournament ?? defaultCommunity.tournament,
      }
    : defaultCommunity;
  // 以前の版が保存した敗戦時の地図は、誰でも見られたため引き継がない
  delete (hako.community.tournament as { loserMaps?: unknown }).loserMaps;
  repairAccessStats(hako.community.accessStats);
}
