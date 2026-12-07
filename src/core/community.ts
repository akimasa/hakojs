import type Hakojima from "./Hakojima";
import {
  encodeMonsterValue,
  expToLevel,
  HEX_RANGE_2,
  inBounds,
  isSeaKind,
  shipSpec,
  stepHex,
} from "./hex";
import * as Island from "./Island";
import { parsePrize } from "./prize";
import settings from "./settings";

export type ResourceKey = "money" | "food" | "ore" | "oil" | "weapon";

export const EXCHANGE_RATE = 10;
export const EXCHANGE_PENALTY_SELLER_ID = -99999;

export interface ExchangeOffer {
  id: number;
  sellerId: number;
  sellResource: ResourceKey;
  sellAmount: number;
  wantResource: ResourceKey;
  wantAmount: number;
  bidStage: number; // 累積入札回数
  bidderId: number;
  bidAmount: number;
  expireTurn: number;
  npc?: string;
}

export interface CampBbsEntry {
  ally: number;
  turn: number;
  author: string;
  message: string;
}

export interface OwnerProfile {
  islandId: number;
  bio: string;
  myhomeImage: string;
  customBg: string;
  customCss: string;
  hideProfile: boolean;
  lastModify?: number;
  address?: string;
  age?: string;
  sex?: "male" | "female" | "other" | "";
  job?: string;
  email?: string;
  webTitle?: string;
  webAddress?: string;
  photo?: string;
  bestWebsites?: string[];
  useBgImage?: boolean;
}

export interface GameModeFlags {
  war?: boolean;
  survival?: boolean;
  tournament?: 0 | 1 | 2;
}

export interface PersistedGameSettings {
  unitTime?: number;
  lastTurn?: number;
  repeatTurn?: number;
  gameMode?:
    | "normal"
    | "war"
    | "survival"
    | "tournament"
    | "tournament_monster";
  gameModeFlags?: GameModeFlags;
  possessThreshold?: number;
  debug?: number;
  topLogTurn?: number;
  logMax?: number;
  exchangeAutoMode?: boolean;
  exchangePenaltySwitch?: boolean;
  exchangePenaltyAttack?: 0 | 1 | 2 | 3;
}

export interface PunishQueueEntry {
  turn: number;
  islandId: number;
  kind: number;
  x: number;
  y: number;
}

export interface CampInfoEntry {
  ally: number;
  islandCount: number;
  totalPop: number;
  totalArea: number;
  totalMoney: number;
  totalMilitary: number;
  sharePercent: number;
}

export interface WorldStatsSnapshot {
  turn: number;
  totalPop: number;
  totalMoney: number;
  totalArea: number;
  totalBank: number;
  totalMissileA: number;
  totalFarm: number;
  totalTower: number;
  totalIndustry: number;
  totalYousyoku: number;
  totalForest: number;
  islandCount: number;
}

export function sanitizeSafeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (
    trimmed.startsWith("/img/") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://")
  ) {
    return trimmed.replace(/[<>"'\s]/g, "").slice(0, 200);
  }
  return "";
}

export function sanitizeCustomCss(raw: string): string {
  const trimmed = raw.trim().slice(0, 2000);
  if (!trimmed) return "";
  return trimmed
    .replace(/<\/?style[^>]*>/gi, "")
    .replace(/<\/?script[^>]*>/gi, "")
    .replace(/@import\b[^;]*;?/gi, "")
    .replace(/expression\s*\([^)]*\)/gi, "")
    .replace(/javascript\s*:/gi, "")
    .replace(/behavior\s*:[^;]*;?/gi, "")
    .replace(/-moz-binding\s*:[^;]*;?/gi, "");
}

// Perl ranking.cgi:83 怪獣37種の撃退ポイント重み
// settings.ts:342-345 の順序 (32..35=宇宙怪獣 緑/黄/赤/青, 36=究想いのら) に整合
export const MONSTER_RANKING_POINTS: readonly number[] = [
  5, 3, 3, 4, 4, 4, 5, 7, 6, 6, 9, 5, 12, 16, 18, 6, 4, 10, 15, 10, 14, 13, 5,
  12, 5, 5, 10, 2, 4, 4, 14, 40, 15, 17, 16, 20, 30,
];

// Perl ranking.cgi:89 艦船14種の撃沈ポイント重み (予備枠 index 4, 5 を除外し SHIP_SPECS 14要素と整合)
// 賊(6), 獣(3), イ(6), 探(3), 霊(11), 宝(5), 漁小(2), 漁中(3), 漁大(4), 竜(10), 流(4), 夫(5), 客(4), 風(4)
export const SHIP_RANKING_POINTS: readonly number[] = [
  6, 3, 6, 3, 11, 5, 2, 3, 4, 10, 4, 5, 4, 4,
];

// Perl ranking.cgi:532-537 賞金6カテゴリ
export const PRIZE_MONEY_CATEGORIES = [
  "monster",
  "treasure",
  "onsen",
  "treasureShip",
  "balloon",
  "trump",
] as const;

export type PrizeMoneyCategory = (typeof PRIZE_MONEY_CATEGORIES)[number];

export interface MonsterKillBreakdown {
  own: Record<number, number>;
  ext: Record<number, number>;
}

export interface ShipSinkBreakdown {
  ship: Record<number, number>;
  missile: Record<number, number>;
}

export interface RankingStats {
  monsterKills: Record<number, number>;
  prizeMoney: Record<number, number>;
  shipSinks: Record<number, number>;
  maxPop: Record<number, { name: string; pop: number; turn: number }>;
  monsterKillDetails?: Record<number, MonsterKillBreakdown>;
  shipSinkDetails?: Record<number, ShipSinkBreakdown>;
  prizeMoneyDetails?: Record<
    number,
    Partial<Record<PrizeMoneyCategory, number>>
  >;
}

export interface AccessLogMeta {
  ip?: string;
  host?: string;
  userAgent?: string;
  referer?: string;
  islandId?: number;
}

export interface AccessLogStats {
  total: number;
  byCategory: Record<string, number>;
  byDate?: Record<string, number>;
  byHour?: Record<string, number>;
  byIp?: Record<string, number>;
  byHost?: Record<string, number>;
  byUa?: Record<string, number>;
  byReferer?: Record<string, number>;
  byIsland?: Record<number, number>;
  recent: Array<{
    path: string;
    category: string;
    at: number;
    ip?: string;
    host?: string;
    userAgent?: string;
    referer?: string;
    islandId?: number;
  }>;
}

export interface TournamentPair {
  islandAId: number;
  islandBId: number;
  winnerId?: number;
}

export type TournamentPhase =
  | "idle"
  | "qualifying"
  | "develop"
  | "battle"
  | "repechage"
  | "final"
  | "finished";

export type TournamentMatchOutcome =
  | "win"
  | "bye"
  | "opponent_sunk"
  | "lose_out"
  | "consolation";

export interface TournamentMatchRecord {
  turn: number;
  phase: TournamentPhase;
  winnerId: number;
  winnerName: string;
  loserId: number;
  loserName: string;
  outcome?: TournamentMatchOutcome;
  winnerPop?: number;
  loserPop?: number;
}

export interface TournamentLoserMap {
  islandName: string;
  turn: number;
  phase: TournamentPhase;
  lands: Island.Land[][];
}

export interface TournamentState {
  phase: TournamentPhase;
  round: number;
  turnCount?: number;
  pairs: TournamentPair[];
  eliminatedIds: number[];
  logs: string[];
  matchRecords?: TournamentMatchRecord[];
  loserMaps?: Record<number, TournamentLoserMap>;
}

export interface WorldCommunityState {
  maintenanceLock: boolean;
  adminOnlyCreate: boolean;
  nextOfferId: number;
  offers: ExchangeOffer[];
  punishQueue?: PunishQueueEntry[];
  campBbs: CampBbsEntry[];
  campShareHistory: Array<{ turn: number; shares: Record<number, number> }>;
  worldStatsHistory?: WorldStatsSnapshot[];
  settingsOverrides?: PersistedGameSettings;
  profiles: Record<number, OwnerProfile>;
  rankings: RankingStats;
  accessStats: AccessLogStats;
  gameEnded: boolean;
  gameWinnerId: number | null;
  gameWinnerName: string;
  tournament: TournamentState;
}

export function createDefaultTournamentState(): TournamentState {
  return {
    phase: "idle",
    round: 0,
    turnCount: 0,
    pairs: [],
    eliminatedIds: [],
    logs: [],
    matchRecords: [],
    loserMaps: {},
  };
}

export function createDefaultCommunityState(): WorldCommunityState {
  return {
    maintenanceLock: false,
    adminOnlyCreate: false,
    nextOfferId: 1,
    offers: [],
    punishQueue: [],
    campBbs: [],
    campShareHistory: [],
    worldStatsHistory: [],
    settingsOverrides: {},
    profiles: {},
    rankings: {
      monsterKills: {},
      prizeMoney: {},
      shipSinks: {},
      maxPop: {},
      monsterKillDetails: {},
      shipSinkDetails: {},
      prizeMoneyDetails: {},
    },
    accessStats: {
      total: 0,
      byCategory: {},
      byDate: {},
      byHour: {},
      byIp: {},
      byHost: {},
      byUa: {},
      byReferer: {},
      byIsland: {},
      recent: [],
    },
    gameEnded: false,
    gameWinnerId: null,
    gameWinnerName: "",
    tournament: createDefaultTournamentState(),
  };
}

export function applyPersistedGameSettings(hako: Hakojima): void {
  const overrides = hako.community.settingsOverrides;
  if (!overrides) return;
  if (overrides.unitTime !== undefined) settings.unitTime = overrides.unitTime;
  if (overrides.lastTurn !== undefined) settings.lastTurn = overrides.lastTurn;
  if (overrides.repeatTurn !== undefined)
    settings.repeatTurn = overrides.repeatTurn;
  if (overrides.gameMode !== undefined) settings.gameMode = overrides.gameMode;
  if (overrides.gameModeFlags !== undefined) {
    (settings as unknown as { gameModeFlags?: GameModeFlags }).gameModeFlags = {
      ...overrides.gameModeFlags,
    };
  }
  if (overrides.possessThreshold !== undefined)
    settings.possessThreshold = overrides.possessThreshold;
  if (overrides.debug !== undefined) settings.debug = overrides.debug;
  if (overrides.topLogTurn !== undefined)
    settings.topLogTurn = overrides.topLogTurn;
  if (overrides.logMax !== undefined) settings.logMax = overrides.logMax;
}

export function classifyAccessPath(reqPath: string): string {
  if (
    reqPath.startsWith("/api/maintenance") ||
    reqPath.startsWith("/api/analyzer")
  ) {
    return "maintenance";
  }
  if (
    reqPath.startsWith("/api/exchange") ||
    reqPath.startsWith("/api/camp") ||
    reqPath.startsWith("/api/ranking") ||
    reqPath.startsWith("/api/stats") ||
    reqPath.startsWith("/api/profiles") ||
    reqPath.startsWith("/api/lbbs")
  ) {
    return "community";
  }
  if (
    reqPath.startsWith("/api/ocean") ||
    reqPath.startsWith("/api/space") ||
    reqPath.startsWith("/api/monsters")
  ) {
    return "submap";
  }
  if (reqPath.includes("/login") || reqPath.includes("/command")) {
    return "login";
  }
  if (reqPath.startsWith("/api/island/")) {
    return "island";
  }
  if (
    reqPath === "/api/islands" ||
    reqPath === "/api/logs" ||
    reqPath === "/api/history"
  ) {
    return "top";
  }
  if (reqPath.startsWith("/api/")) {
    return "api";
  }
  return "other";
}

function incrementCappedRecord(
  record: Record<string, number>,
  key: string,
  maxKeys = 200,
): void {
  if (key in record || Object.keys(record).length < maxKeys) {
    record[key] = (record[key] ?? 0) + 1;
  }
}

/**
 * Perl analyzer.cgi:207-212 準拠のホスト名正規化。
 */
export function normalizeAccessHost(rawHost: string): string {
  const trimmed = rawHost.trim().slice(0, 120);
  if (!trimmed) return "";
  const jpMatch = trimmed.match(/^.+\.([^.]+)\.(ac|ne|go|gr|co|or|ad)\.jp$/i);
  if (jpMatch) {
    return `*.${jpMatch[1]}.${jpMatch[2]}.jp`;
  }
  if (/^YahooBB\d+\.bbtec\.net$/i.test(trimmed)) {
    return "YahooBB***.bbtec.net";
  }
  return trimmed;
}

function formatJstDateAndHour(timestampMs: number): {
  dateKey: string;
  hourKey: string;
} {
  // JST (UTC+9) 固定オフセットで日付・時刻を算出
  const jst = new Date(timestampMs + 9 * 60 * 60 * 1000);
  const yyyy = jst.getUTCFullYear();
  const mm = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(jst.getUTCDate()).padStart(2, "0");
  const hh = String(jst.getUTCHours()).padStart(2, "0");
  return { dateKey: `${yyyy}-${mm}-${dd}`, hourKey: hh };
}

export function recordAccessStat(
  hako: Hakojima,
  reqPath: string,
  meta?: AccessLogMeta,
  nowMs = Date.now(),
): void {
  const stats = hako.community.accessStats;
  const category = classifyAccessPath(reqPath);
  const now = nowMs;
  stats.total++;
  stats.byCategory[category] = (stats.byCategory[category] ?? 0) + 1;

  const { dateKey, hourKey } = formatJstDateAndHour(now);
  if (!stats.byDate) stats.byDate = {};
  incrementCappedRecord(stats.byDate, dateKey, 90);

  if (!stats.byHour) stats.byHour = {};
  incrementCappedRecord(stats.byHour, hourKey, 24);

  if (meta?.ip) {
    if (!stats.byIp) stats.byIp = {};
    incrementCappedRecord(stats.byIp, meta.ip.slice(0, 64), 200);
  }
  const normalizedHost = meta?.host ? normalizeAccessHost(meta.host) : "";
  if (normalizedHost) {
    if (!stats.byHost) stats.byHost = {};
    incrementCappedRecord(stats.byHost, normalizedHost, 200);
  }
  if (meta?.userAgent) {
    if (!stats.byUa) stats.byUa = {};
    incrementCappedRecord(stats.byUa, meta.userAgent.slice(0, 80), 200);
  }
  if (meta?.referer) {
    if (!stats.byReferer) stats.byReferer = {};
    incrementCappedRecord(stats.byReferer, meta.referer.slice(0, 120), 200);
  }

  let islandId = meta?.islandId;
  if (islandId === undefined) {
    const match = reqPath.match(/^\/api\/island\/([0-9]+)(?:\/|$)/);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (!Number.isNaN(parsed) && parsed > 0) {
        islandId = parsed;
      }
    }
  }
  if (islandId !== undefined && islandId > 0) {
    if (!stats.byIsland) stats.byIsland = {};
    stats.byIsland[islandId] = (stats.byIsland[islandId] ?? 0) + 1;
  }

  stats.recent.unshift({
    path: reqPath,
    category,
    at: now,
    ...(meta?.ip ? { ip: meta.ip.slice(0, 64) } : {}),
    ...(normalizedHost ? { host: normalizedHost } : {}),
    ...(meta?.userAgent ? { userAgent: meta.userAgent.slice(0, 80) } : {}),
    ...(meta?.referer ? { referer: meta.referer.slice(0, 120) } : {}),
    ...(islandId !== undefined && islandId > 0 ? { islandId } : {}),
  });
  if (stats.recent.length > 50) {
    stats.recent = stats.recent.slice(0, 50);
  }
}

export function postCampBbs(
  hako: Hakojima,
  ally: number,
  author: string,
  message: string,
): CampBbsEntry[] {
  const entry: CampBbsEntry = {
    ally,
    turn: hako.islandTurn,
    author: author.slice(0, 32),
    message: message.slice(0, 200),
  };
  const sameAlly = [
    entry,
    ...hako.community.campBbs.filter((b) => b.ally === ally),
  ].slice(0, 50);
  const otherAllies = hako.community.campBbs.filter((b) => b.ally !== ally);
  hako.community.campBbs = [...sameAlly, ...otherAllies];
  return sameAlly;
}

export function recordMonsterKill(
  hako: Hakojima,
  killerId: number,
  targetIslandId: number,
  monsterKind: number,
): void {
  const rawKind = Math.trunc(monsterKind);
  const inRange = rawKind >= 0 && rawKind < MONSTER_RANKING_POINTS.length;
  const kind = Math.max(
    0,
    Math.min(MONSTER_RANKING_POINTS.length - 1, rawKind),
  );
  const rankings = hako.community.rankings;
  if (!rankings.monsterKillDetails) rankings.monsterKillDetails = {};
  const entry = rankings.monsterKillDetails[killerId] ?? { own: {}, ext: {} };
  const isExternal = killerId !== targetIslandId;
  if (isExternal) {
    entry.ext[kind] = (entry.ext[kind] ?? 0) + 1;
  } else {
    entry.own[kind] = (entry.own[kind] ?? 0) + 1;
  }
  rankings.monsterKillDetails[killerId] = entry;
  // Perl ranking.cgi: 範囲外怪獣indexは20pt丸め
  const basePts = inRange ? MONSTER_RANKING_POINTS[kind] : 20;
  const pts = basePts * (isExternal ? 0.5 : 1);
  rankings.monsterKills[killerId] =
    (rankings.monsterKills[killerId] ?? 0) + pts;
}

export function recordShipSink(
  hako: Hakojima,
  attackerId: number,
  shipIndex: number,
  byMissile: boolean,
): void {
  const idx =
    shipIndex >= 0 && shipIndex < SHIP_RANKING_POINTS.length
      ? Math.trunc(shipIndex)
      : 0;
  const rankings = hako.community.rankings;
  if (!rankings.shipSinkDetails) rankings.shipSinkDetails = {};
  const entry = rankings.shipSinkDetails[attackerId] ?? {
    ship: {},
    missile: {},
  };
  if (byMissile) {
    entry.missile[idx] = (entry.missile[idx] ?? 0) + 1;
  } else {
    entry.ship[idx] = (entry.ship[idx] ?? 0) + 1;
  }
  rankings.shipSinkDetails[attackerId] = entry;
  const pts = SHIP_RANKING_POINTS[idx] * (byMissile ? 0.5 : 1);
  rankings.shipSinks[attackerId] = (rankings.shipSinks[attackerId] ?? 0) + pts;
}

export function recordPrizeMoney(
  hako: Hakojima,
  islandId: number,
  category: PrizeMoneyCategory,
  amount: number,
): void {
  const val = Math.max(0, Math.trunc(amount));
  if (val <= 0) return;
  const rankings = hako.community.rankings;
  if (!rankings.prizeMoneyDetails) rankings.prizeMoneyDetails = {};
  const detail = rankings.prizeMoneyDetails[islandId] ?? {};
  detail[category] = (detail[category] ?? 0) + val;
  rankings.prizeMoneyDetails[islandId] = detail;
  rankings.prizeMoney[islandId] = (rankings.prizeMoney[islandId] ?? 0) + val;
}

function getResourceCap(key: ResourceKey): number {
  if (key === "money") return settings.maxMoney;
  if (key === "food") return settings.maxFood;
  if (key === "ore") return settings.maxOre;
  if (key === "oil") return settings.maxOil;
  return settings.maxWeapon;
}

/**
 * Perl hako-make.cgi:859-913 準拠の管理人プレゼント（資金・食料＋任意ログ）。
 * マイナス値も許容し、[0, max] にクランプして発見の記録へ出力する。
 */
export function applyAdminPresent(
  hako: Hakojima,
  island: Island.Island,
  options: { money?: number; food?: number; logMessage?: string },
): { ok: true; money: number; food: number } | { ok: false; reason: string } {
  const addMoney = Math.trunc(options.money ?? 0);
  const addFood = Math.trunc(options.food ?? 0);
  if (addMoney === 0 && addFood === 0) {
    return { ok: false, reason: "EMPTY_PRESENT" };
  }
  island.money = Math.max(
    0,
    Math.min(settings.maxMoney, island.money + addMoney),
  );
  island.food = Math.max(0, Math.min(settings.maxFood, island.food + addFood));

  const trimmedLog = (options.logMessage ?? "").trim().slice(0, 256);
  const historyText = trimmedLog
    ? `${island.name}${trimmedLog}`
    : `${island.name}に管理人からプレゼントが贈られました。`;
  hako.history.push({ turn: hako.islandTurn, log: historyText });
  if (hako.history.length > settings.historyMax) {
    hako.history = hako.history.slice(
      hako.history.length - settings.historyMax,
    );
  }
  hako.logData.pushEvent(
    {
      v: 1,
      kind: "qhako.event",
      eventKey: "admin_present",
      island: island.name,
      amount: addMoney !== 0 ? addMoney : addFood,
    },
    hako.islandTurn,
    island.id,
  );
  return { ok: true, money: island.money, food: island.food };
}

/**
 * Perl hako-make.cgi:960-1004 準拠の管理人制裁予約キュー登録。
 * kind===0 は予約解除。同一島は最新予約で上書きする。
 */
export function enqueueAdminPunish(
  hako: Hakojima,
  islandId: number,
  kind: number,
  x = 0,
  y = 0,
): PunishQueueEntry[] {
  if (!hako.community.punishQueue) {
    hako.community.punishQueue = [];
  }
  const normalizedKind = Math.max(0, Math.min(11, Math.trunc(kind)));
  hako.community.punishQueue = hako.community.punishQueue.filter(
    (entry) => entry.islandId !== islandId,
  );
  if (normalizedKind > 0) {
    const maxCoord = Math.max(0, settings.islandSize - 1);
    hako.community.punishQueue.push({
      turn: hako.islandTurn,
      islandId,
      kind: normalizedKind,
      x: Math.max(0, Math.min(maxCoord, Math.trunc(x))),
      y: Math.max(0, Math.min(maxCoord, Math.trunc(y))),
    });
  }
  return hako.community.punishQueue;
}

function findFirstTargetLand(island: Island.Island): { x: number; y: number } {
  const size = settings.islandSize;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const c = island.lands[x]?.[y];
      if (c && !isSeaKind(c.kind, true) && c.kind !== Island.lands.Waste) {
        return { x, y };
      }
    }
  }
  return { x: -1, y: -1 };
}

function isShipLandKind(kind: Island.lands): boolean {
  return kind >= 101 && kind <= 116;
}

/**
 * Perl hako-make.cgi:1022-1034 / hako-turn.cgi:584-603 準拠の予約制裁実行。
 * 1:地震(座標), 2:津波, 3:怪獣, 4:地盤沈下, 5:台風, 6:巨大隕石(座標),
 * 7:隕石, 8:噴火(座標), 9:船強制退避, 10:究想いのら降臨(座標), 11:火災(座標)
 */
export function executeQueuedAdminPunish(
  hako: Hakojima,
  island: Island.Island,
  entry: PunishQueueEntry,
): void {
  const k = Math.max(0, Math.min(11, Math.trunc(entry.kind)));
  if (k === 0) return;
  const size = settings.islandSize;
  const cx = inBounds(entry.x, entry.y)
    ? entry.x
    : findFirstTargetLand(island).x;
  const cy = inBounds(entry.x, entry.y)
    ? entry.y
    : findFirstTargetLand(island).y;

  if (k === 4) {
    // 地盤沈下（面積条件クリア時のみ: Perl disFallBorder 基準）
    if (island.area > settings.disFallBorder) {
      for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
          const c = island.lands[x]?.[y];
          if (!c || isSeaKind(c.kind, true)) continue;
          let touchesSea = false;
          for (let d = 1; d <= 6; d++) {
            const pt = stepHex(x, y, d);
            if (!inBounds(pt.sx, pt.sy)) {
              touchesSea = true;
              break;
            }
            if (isSeaKind(island.lands[pt.sx][pt.sy].kind, true)) {
              touchesSea = true;
              break;
            }
          }
          if (touchesSea && c.kind !== Island.lands.Hugecity) {
            island.lands[x][y] = { kind: Island.lands.Sea, value: 1 };
          }
        }
      }
    }
  } else if (k === 9) {
    // 船を強制退避（無所属以外の船を全て帰還＝海へ戻す）
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        const c = island.lands[x]?.[y];
        if (!c || !isShipLandKind(c.kind)) continue;
        const spec = shipSpec(c.value);
        if (spec.ownerId > 0) {
          island.lands[x][y] =
            c.kind2 !== undefined
              ? { kind: c.kind2, value: c.value2 ?? 0 }
              : { kind: Island.lands.Sea, value: 0 };
        }
      }
    }
  } else if (k === 10) {
    // 究想いのら降臨（座標指定）
    if (cx >= 0 && cy >= 0) {
      const prev = island.lands[cx][cy];
      island.lands[cx][cy] = {
        kind: Island.lands.KInora,
        value: 30,
        kind2: prev.kind,
        value2: prev.value,
      };
    }
  } else if (k === 3) {
    // 怪獣（人口条件クリア時のみ）
    if (island.pop >= settings.disMonsBorder1 && cx >= 0 && cy >= 0) {
      island.lands[cx][cy] = {
        kind: Island.lands.Monster,
        value: encodeMonsterValue(1, 5),
      };
    }
  } else if (k === 6) {
    // 巨大隕石（座標指定）
    if (cx >= 0 && cy >= 0) {
      island.lands[cx][cy] = { kind: Island.lands.Sea, value: 0 };
      for (let d = 1; d <= 6; d++) {
        const pt = stepHex(cx, cy, d);
        if (!inBounds(pt.sx, pt.sy)) continue;
        const c = island.lands[pt.sx][pt.sy];
        if (c.kind !== Island.lands.Hugecity) {
          island.lands[pt.sx][pt.sy] = {
            kind: isSeaKind(c.kind, true)
              ? Island.lands.Sea
              : Island.lands.Waste,
            value: 0,
          };
        }
      }
    }
  } else if (k === 7) {
    // 隕石
    if (cx >= 0 && cy >= 0) {
      island.lands[cx][cy] = { kind: Island.lands.Sea, value: 1 };
    }
  } else if (k === 8) {
    // 噴火（座標指定）
    if (cx >= 0 && cy >= 0) {
      island.lands[cx][cy] = { kind: Island.lands.Mountain, value: 0 };
      for (let d = 1; d <= 6; d++) {
        const pt = stepHex(cx, cy, d);
        if (!inBounds(pt.sx, pt.sy)) continue;
        const c = island.lands[pt.sx][pt.sy];
        if (!isSeaKind(c.kind, true) && c.kind !== Island.lands.Hugecity) {
          island.lands[pt.sx][pt.sy] = { kind: Island.lands.Waste, value: 0 };
        }
      }
    }
  } else if (k === 11) {
    // 火災（座標指定: 燃える地形のみ）
    if (cx >= 0 && cy >= 0) {
      const c = island.lands[cx][cy];
      if (
        c.kind === Island.lands.Town ||
        c.kind === Island.lands.Factory ||
        c.kind === Island.lands.Forest ||
        c.kind === Island.lands.Farm
      ) {
        island.lands[cx][cy] = { kind: Island.lands.Waste, value: 0 };
      }
    }
  } else {
    // 1:地震(座標), 2:津波, 5:台風
    if (cx >= 0 && cy >= 0) {
      let hits = 0;
      for (let i = 0; i < HEX_RANGE_2 && hits < 4; i++) {
        const pt = stepHex(cx, cy, i);
        if (!inBounds(pt.sx, pt.sy)) continue;
        const c = island.lands[pt.sx][pt.sy];
        if (
          !isSeaKind(c.kind, true) &&
          c.kind !== Island.lands.Waste &&
          c.kind !== Island.lands.Mountain &&
          c.kind !== Island.lands.Hugecity
        ) {
          island.lands[pt.sx][pt.sy] = { kind: Island.lands.Waste, value: 0 };
          hits++;
        }
      }
    }
  }

  island.disasterCount++;
  hako.logData.pushEvent(
    {
      v: 1,
      kind: "qhako.event",
      eventKey: `punish_${k}`,
      island: island.name,
    },
    hako.islandTurn,
    island.id,
  );
}

/**
 * 予約された管理人制裁キューをすべて実行してクリアする (Perl hako-turn.cgi:584-603)。
 */
export function processAdminPunishQueue(hako: Hakojima): number {
  const queue = hako.community.punishQueue;
  if (!queue || queue.length === 0) return 0;
  let executed = 0;
  for (const entry of queue) {
    const island = hako.islands.find((i) => i.id === entry.islandId);
    if (!island) continue;
    executeQueuedAdminPunish(hako, island, entry);
    executed++;
  }
  hako.community.punishQueue = [];
  return executed;
}

/**
 * 管理人制裁即時実行 (既存 0..10 API 互換＋座標指定オプション対応)。
 */
export function applyAdminPunish(
  hako: Hakojima,
  island: Island.Island,
  kind: number,
  coords?: { x: number; y: number },
): void {
  const k = Math.abs(Math.trunc(kind)) % 11;
  if (k === 0) {
    island.money = Math.floor(island.money / 2);
  } else if (k === 1) {
    island.food = Math.floor(island.food / 2);
  } else if (k >= 2 && k <= 8) {
    // 地震(2)・津波(3)・台風(4)・隕石(5)・巨大隕石(6)・噴火(7)・火災(8)の本格災害処理
    const fallback = findFirstTargetLand(island);
    const cx = coords && inBounds(coords.x, coords.y) ? coords.x : fallback.x;
    const cy = coords && inBounds(coords.x, coords.y) ? coords.y : fallback.y;
    if (cx >= 0 && cy >= 0) {
      if (k === 5) {
        // 隕石: 1マス浅瀬化
        island.lands[cx][cy] = { kind: Island.lands.Sea, value: 1 };
      } else if (k === 6) {
        // 巨大隕石: 中心深海化＋周囲6マス浅瀬/荒地化
        island.lands[cx][cy] = { kind: Island.lands.Sea, value: 0 };
        for (let d = 1; d <= 6; d++) {
          const pt = stepHex(cx, cy, d);
          if (!inBounds(pt.sx, pt.sy)) continue;
          const c = island.lands[pt.sx][pt.sy];
          if (c.kind !== Island.lands.Hugecity) {
            island.lands[pt.sx][pt.sy] = {
              kind: isSeaKind(c.kind, true)
                ? Island.lands.Sea
                : Island.lands.Waste,
              value: 0,
            };
          }
        }
      } else if (k === 7) {
        // 噴火: 中心を山化＋周囲6マス荒地化
        island.lands[cx][cy] = { kind: Island.lands.Mountain, value: 0 };
        for (let d = 1; d <= 6; d++) {
          const pt = stepHex(cx, cy, d);
          if (!inBounds(pt.sx, pt.sy)) continue;
          const c = island.lands[pt.sx][pt.sy];
          if (!isSeaKind(c.kind, true) && c.kind !== Island.lands.Hugecity) {
            island.lands[pt.sx][pt.sy] = { kind: Island.lands.Waste, value: 0 };
          }
        }
      } else {
        // 地震(2)・津波(3)・台風(4)・火災(8): 周囲2hex範囲の該当施設を最大4マス破壊
        let hits = 0;
        const limit = k === 8 ? 3 : 4;
        for (let i = 0; i < HEX_RANGE_2 && hits < limit; i++) {
          const pt = stepHex(cx, cy, i);
          if (!inBounds(pt.sx, pt.sy)) continue;
          const c = island.lands[pt.sx][pt.sy];
          if (
            !isSeaKind(c.kind, true) &&
            c.kind !== Island.lands.Waste &&
            c.kind !== Island.lands.Mountain &&
            c.kind !== Island.lands.Hugecity
          ) {
            island.lands[pt.sx][pt.sy] = { kind: Island.lands.Waste, value: 0 };
            hits++;
          }
        }
      }
    }
  } else if (k === 9) {
    // 怪獣出現
    if (coords && inBounds(coords.x, coords.y)) {
      island.lands[coords.x][coords.y] = {
        kind: Island.lands.Monster,
        value: encodeMonsterValue(1, 5),
      };
    } else {
      for (let x = 0; x < settings.islandSize; x++) {
        let placed = false;
        for (let y = 0; y < settings.islandSize; y++) {
          if (island.lands[x][y].kind === Island.lands.Town) {
            island.lands[x][y] = {
              kind: Island.lands.Monster,
              value: encodeMonsterValue(1, 5),
            };
            placed = true;
            break;
          }
        }
        if (placed) break;
      }
    }
  } else {
    // 汚染
    if (coords && inBounds(coords.x, coords.y)) {
      island.lands[coords.x][coords.y] = { kind: Island.lands.Osen, value: 0 };
    } else {
      for (let x = 0; x < settings.islandSize; x++) {
        let placed = false;
        for (let y = 0; y < settings.islandSize; y++) {
          if (island.lands[x][y].kind === Island.lands.Plains) {
            island.lands[x][y] = { kind: Island.lands.Osen, value: 0 };
            placed = true;
            break;
          }
        }
        if (placed) break;
      }
    }
  }
  island.disasterCount++;
  hako.logData.pushEvent(
    {
      v: 1,
      kind: "qhako.event",
      eventKey: `punish_${k}`,
      island: island.name,
    },
    hako.islandTurn,
    island.id,
  );
}

export const MAX_OFFERS_PER_ISLAND = 5;
export const DEFAULT_EXCHANGE_DURATION_TURNS = 12;

function getExchangeSettings(hako: Hakojima): {
  autoMode: boolean;
  penaltySwitch: boolean;
  penaltyAttack: 0 | 1 | 2 | 3;
} {
  const overrides = hako.community.settingsOverrides;
  return {
    autoMode: overrides?.exchangeAutoMode ?? true,
    penaltySwitch: overrides?.exchangePenaltySwitch ?? true,
    penaltyAttack: overrides?.exchangePenaltyAttack ?? 3,
  };
}

function quantizeExchangeAmount(raw: number): number {
  const truncated = Math.trunc(raw);
  if (truncated <= EXCHANGE_RATE) return EXCHANGE_RATE;
  return Math.floor(truncated / EXCHANGE_RATE) * EXCHANGE_RATE;
}

function isIslandDeadForExchange(island: Island.Island | undefined): boolean {
  if (!island) return true;
  const ext = island as unknown as { dead?: boolean };
  return Boolean(ext.dead) || island.pop <= 0;
}

export function createExchangeOffer(
  hako: Hakojima,
  sellerId: number,
  sellResource: ResourceKey,
  sellAmount: number,
  wantResource: ResourceKey,
  wantAmount: number,
  durationTurns = DEFAULT_EXCHANGE_DURATION_TURNS,
): ExchangeOffer {
  if (sellResource === wantResource) {
    throw new Error("SAME_RESOURCE_EXCHANGE");
  }
  if (sellerId > 0) {
    const ownCount = hako.community.offers.filter(
      (o) => o.sellerId === sellerId,
    ).length;
    if (ownCount >= MAX_OFFERS_PER_ISLAND) {
      throw new Error("OFFER_LIMIT_REACHED");
    }
  }
  const normalizedSell = quantizeExchangeAmount(sellAmount);
  const normalizedWant = quantizeExchangeAmount(wantAmount);
  const offer: ExchangeOffer = {
    id: hako.community.nextOfferId++,
    sellerId,
    sellResource,
    sellAmount: normalizedSell,
    wantResource,
    wantAmount: normalizedWant,
    bidStage: 0,
    bidderId: 0,
    bidAmount: normalizedWant,
    expireTurn: hako.islandTurn + Math.max(1, durationTurns),
  };
  hako.community.offers.push(offer);
  return offer;
}

export function bidExchangeOffer(
  hako: Hakojima,
  offerId: number,
  bidderId: number,
  bidAmount: number,
): { ok: true; offer: ExchangeOffer } | { ok: false; reason: string } {
  const offer = hako.community.offers.find(
    (o) => o.id === offerId && o.sellerId !== EXCHANGE_PENALTY_SELLER_ID,
  );
  if (!offer) return { ok: false, reason: "OFFER_NOT_FOUND" };
  if (offer.sellerId === bidderId) return { ok: false, reason: "SELF_BID" };
  // 他島同士の競り合い回数は無制限。同一島が連続で自らの最高入札を3回以上吊り上げる場合のみ抑止
  if (offer.bidderId === bidderId && offer.bidStage >= 2) {
    return { ok: false, reason: "MAX_BID_STAGE" };
  }
  const normalizedBid = quantizeExchangeAmount(bidAmount);
  const minNext =
    offer.bidderId <= 0 ? offer.wantAmount : offer.bidAmount + EXCHANGE_RATE;
  if (normalizedBid < minNext) {
    return { ok: false, reason: "BID_TOO_LOW" };
  }
  offer.bidStage++;
  offer.bidderId = bidderId;
  offer.bidAmount = normalizedBid;
  return { ok: true, offer };
}

export function deleteExchangeOffer(
  hako: Hakojima,
  offerId: number,
  sellerId: number,
): boolean {
  const idx = hako.community.offers.findIndex(
    (o) => o.id === offerId && o.sellerId === sellerId,
  );
  if (idx < 0) return false;
  hako.community.offers.splice(idx, 1);
  return true;
}

/**
 * Perl exchange.cgi:388-436 準拠: 遅延予約 (-99999) による箱庭資源取引委員会制裁を実行する。
 * $HexchangePenaltyAttack: 0=通常ミサイル(最大16×5発), 1=人造怪獣(最大16匹), 2=記念碑(最大8個), 3=ランダム
 */
export function processExchangePenalties(
  hako: Hakojima,
  random: (n: number) => number = (n) => Math.floor(Math.random() * n),
): number {
  const { penaltySwitch, penaltyAttack } = getExchangeSettings(hako);
  const penalties = hako.community.offers.filter(
    (o) => o.sellerId === EXCHANGE_PENALTY_SELLER_ID,
  );
  if (penalties.length === 0) return 0;

  hako.community.offers = hako.community.offers.filter(
    (o) => o.sellerId !== EXCHANGE_PENALTY_SELLER_ID,
  );
  if (!penaltySwitch) return 0;

  let executed = 0;
  const size = settings.islandSize;
  for (const record of penalties) {
    const targetIsland = hako.islands.find((i) => i.id === record.bidderId);
    if (isIslandDeadForExchange(targetIsland) || !targetIsland) {
      continue;
    }
    const rawPenalty = Math.max(1, Math.trunc(record.bidAmount));
    const mode =
      penaltyAttack === 3 ? Math.abs(Math.trunc(random(3))) % 3 : penaltyAttack;

    if (mode === 0) {
      // 通常ミサイル: 最大16回 × 5発 = 80発
      const shots = Math.min(16, rawPenalty) * 5;
      let hits = 0;
      for (let s = 0; s < shots; s++) {
        const tx = Math.abs(Math.trunc(random(size))) % size;
        const ty = Math.abs(Math.trunc(random(size))) % size;
        const cell = targetIsland.lands[tx]?.[ty];
        if (
          cell &&
          !isSeaKind(cell.kind, true) &&
          cell.kind !== Island.lands.Waste &&
          cell.kind !== Island.lands.Hugecity &&
          cell.kind !== Island.lands.Monument
        ) {
          targetIsland.lands[tx][ty] = { kind: Island.lands.Waste, value: 0 };
          hits++;
        }
      }
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "exchangePenaltyMissile",
          island: targetIsland.name,
          amount: hits,
        },
        hako.islandTurn,
        targetIsland.id,
      );
    } else if (mode === 1) {
      // 人造怪獣: 最大16匹
      const count = Math.min(16, rawPenalty);
      let placed = 0;
      for (let x = 0; x < size && placed < count; x++) {
        for (let y = 0; y < size && placed < count; y++) {
          const cell = targetIsland.lands[x]?.[y];
          if (
            cell &&
            !isSeaKind(cell.kind, true) &&
            cell.kind !== Island.lands.Monster &&
            cell.kind !== Island.lands.KInora &&
            cell.kind !== Island.lands.Hugecity
          ) {
            targetIsland.lands[x][y] = {
              kind: Island.lands.Monster,
              value: encodeMonsterValue(0, 2),
            };
            placed++;
          }
        }
      }
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "exchangePenaltyMonster",
          island: targetIsland.name,
          amount: placed,
        },
        hako.islandTurn,
        targetIsland.id,
      );
    } else {
      // 記念碑落とし: 最大8個
      const count = Math.min(8, rawPenalty);
      let hits = 0;
      for (let m = 0; m < count; m++) {
        const tx = Math.abs(Math.trunc(random(size))) % size;
        const ty = Math.abs(Math.trunc(random(size))) % size;
        for (let d = 0; d <= 6; d++) {
          const pt = stepHex(tx, ty, d);
          if (!inBounds(pt.sx, pt.sy)) continue;
          const cell = targetIsland.lands[pt.sx]?.[pt.sy];
          if (
            cell &&
            !isSeaKind(cell.kind, true) &&
            cell.kind !== Island.lands.Hugecity
          ) {
            targetIsland.lands[pt.sx][pt.sy] = {
              kind: Island.lands.Waste,
              value: 0,
            };
            hits++;
          }
        }
      }
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "exchangePenaltyMonument",
          island: targetIsland.name,
          amount: hits,
        },
        hako.islandTurn,
        targetIsland.id,
      );
    }
    executed++;
  }
  return executed;
}

export function settleExchangeOffer(
  hako: Hakojima,
  offerId: number,
): { ok: boolean; reason: string } {
  const idx = hako.community.offers.findIndex(
    (o) => o.id === offerId && o.sellerId !== EXCHANGE_PENALTY_SELLER_ID,
  );
  if (idx < 0) return { ok: false, reason: "OFFER_NOT_FOUND" };
  const offer = hako.community.offers[idx];
  if (offer.bidderId <= 0) {
    return { ok: false, reason: "NO_BIDDER" };
  }

  const seller =
    offer.sellerId <= 0
      ? null
      : hako.islands.find((i) => i.id === offer.sellerId);
  const bidder = hako.islands.find((i) => i.id === offer.bidderId);
  const sellerDead =
    offer.sellerId > 0 && isIslandDeadForExchange(seller ?? undefined);
  const bidderDead = isIslandDeadForExchange(bidder);

  // 出品者放棄時は取引を無効化 (Perl exchange.cgi:482-488: 宛先は入札島 bid)
  if (sellerDead) {
    hako.logData.pushEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "exchangeSellerAbandoned",
        island: seller?.name ?? `#${offer.sellerId}`,
        amount: offer.id,
      },
      hako.islandTurn,
      Math.max(offer.bidderId, 0),
    );
    hako.community.offers.splice(idx, 1);
    return { ok: false, reason: "PARTICIPANT_MISSING" };
  }

  // 入札島放棄時 (Perl exchange.cgi:491-503): プレイヤー出品なら入札のみリセットし募集継続、宛先は出品島 iid・名前は入札島名
  if (bidderDead || !bidder) {
    const bidderName = bidder?.name ?? `#${offer.bidderId}`;
    if (offer.sellerId > 0 && seller) {
      offer.bidderId = 0;
      offer.bidStage = 0;
      offer.bidAmount = offer.wantAmount;
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "exchangeBidderAbandoned",
          island: bidderName,
          amount: offer.id,
        },
        hako.islandTurn,
        seller.id,
      );
      return { ok: false, reason: "BIDDER_ABANDONED" };
    }
    hako.logData.pushEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "exchangeSellerAbandoned",
        island: bidderName,
        amount: offer.id,
      },
      hako.islandTurn,
      0,
    );
    hako.community.offers.splice(idx, 1);
    return { ok: false, reason: "PARTICIPANT_MISSING" };
  }

  const { autoMode, penaltySwitch } = getExchangeSettings(hako);

  // 不履行判定と不足倍率ペナルティ計算 (Perl exchange.cgi:538-557)
  const sellerDefaulted = Boolean(
    seller && seller[offer.sellResource] < offer.sellAmount,
  );
  const buyerDefaulted = bidder[offer.wantResource] < offer.bidAmount;

  const enqueuePenalty = (
    offender: Island.Island,
    required: number,
    available: number,
  ) => {
    const penaltyCount = Math.max(
      1,
      Math.floor(required / Math.max(1, available)),
    );
    if (penaltySwitch) {
      hako.community.offers.push({
        id: hako.community.nextOfferId++,
        sellerId: EXCHANGE_PENALTY_SELLER_ID,
        sellResource: "money",
        sellAmount: 0,
        wantResource: "money",
        wantAmount: 0,
        bidStage: 0,
        bidderId: offender.id,
        bidAmount: penaltyCount,
        expireTurn: hako.islandTurn + 1,
      });
      offender.money = Math.floor(offender.money / 2);
      offender.disasterCount++;
    }
    return penaltyCount;
  };

  if (sellerDefaulted || buyerDefaulted) {
    const shouldSanctionPlayerTrade = offer.sellerId <= 0 || autoMode;
    if (sellerDefaulted && seller && shouldSanctionPlayerTrade) {
      const penaltyCount = enqueuePenalty(
        seller,
        offer.sellAmount,
        seller[offer.sellResource],
      );
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "exchangeDefault",
          island: seller.name,
          amount: penaltyCount,
        },
        hako.islandTurn,
        seller.id,
        bidder.id,
      );
    }
    if (buyerDefaulted && shouldSanctionPlayerTrade) {
      const penaltyCount = enqueuePenalty(
        bidder,
        offer.bidAmount,
        bidder[offer.wantResource],
      );
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "exchangeDefault",
          island: bidder.name,
          amount: penaltyCount,
        },
        hako.islandTurn,
        bidder.id,
        seller?.id ?? 0,
      );
    }
    hako.community.offers.splice(idx, 1);
    return {
      ok: false,
      reason:
        sellerDefaulted && buyerDefaulted
          ? "BOTH_DEFAULTED"
          : sellerDefaulted
            ? "SELLER_DEFAULTED"
            : "BUYER_DEFAULTED",
    };
  }

  // 資源交換の履行 (Perl exchange.cgi:573-604: 商人取引は常時自動、島同士は autoMode 時のみ自動決済)
  if (seller) {
    if (autoMode) {
      seller[offer.sellResource] -= offer.sellAmount;
      seller[offer.wantResource] = Math.min(
        getResourceCap(offer.wantResource),
        seller[offer.wantResource] + offer.bidAmount,
      );
      bidder[offer.wantResource] -= offer.bidAmount;
      bidder[offer.sellResource] = Math.min(
        getResourceCap(offer.sellResource),
        bidder[offer.sellResource] + offer.sellAmount,
      );
    }
  } else {
    bidder[offer.wantResource] -= offer.bidAmount;
    bidder[offer.sellResource] = Math.min(
      getResourceCap(offer.sellResource),
      bidder[offer.sellResource] + offer.sellAmount,
    );
  }

  hako.logData.pushEvent(
    {
      v: 1,
      kind: "qhako.event",
      eventKey: "exchangeSettled",
      island: `${seller ? seller.name : (offer.npc ?? "NPC")}→${bidder.name}`,
      amount: offer.id,
    },
    hako.islandTurn,
    seller?.id ?? 0,
    bidder.id,
  );

  hako.community.offers.splice(idx, 1);
  return { ok: true, reason: "SETTLED" };
}

interface NpcGuildSpec {
  npc: string;
  percent: number;
  sellResource: ResourceKey;
  wantResource: ResourceKey;
  generate: (randInt: (n: number) => number) => {
    sellAmount: number;
    wantAmount: number;
  };
}

// Perl exchange.cgi:52-57, 784-835 に準拠した4組合（独立確率・相場変動・1ターン有効）
const NPC_GUILDS: readonly NpcGuildSpec[] = [
  {
    npc: "農業組合",
    percent: 80,
    sellResource: "food",
    wantResource: "money",
    generate: (randInt) => {
      const base = randInt(8) + 3; // 3..10
      const sellAmount = base * 100; // 300..1000
      const wantAmount = Math.max(
        10,
        Math.floor((base * (20 - randInt(9))) / 10) * 10,
      );
      return { sellAmount, wantAmount };
    },
  },
  {
    npc: "鉱石組合",
    percent: 60,
    sellResource: "ore",
    wantResource: "money",
    generate: (randInt) => {
      const base = randInt(91) + 10; // 10..100
      const sellAmount = base * 10; // 100..1000
      const wantAmount = Math.max(
        10,
        Math.floor((base * (19 - randInt(9))) / 10) * 10,
      );
      return { sellAmount, wantAmount };
    },
  },
  {
    npc: "原油組合",
    percent: 50,
    sellResource: "oil",
    wantResource: "money",
    generate: (randInt) => {
      const base = randInt(91) + 10; // 10..100
      const sellAmount = base * 10; // 100..1000
      const wantAmount = Math.max(
        10,
        Math.floor((base * (48 - randInt(23))) / 10) * 10,
      );
      return { sellAmount, wantAmount };
    },
  },
  {
    npc: "武器組合",
    percent: 40,
    sellResource: "weapon",
    wantResource: "money",
    generate: (randInt) => {
      const base = randInt(36) + 5; // 5..40
      const sellAmount = base * 10; // 50..400
      const wantAmount = Math.max(10, base * (22 - randInt(12)) * 10);
      return { sellAmount, wantAmount };
    },
  },
];

export function processExchangeTurn(
  hako: Hakojima,
  random: (n: number) => number = (n) => Math.floor(Math.random() * n),
): void {
  // 前ターンまでに予約された -99999 制裁を実行 (Perl exchange.cgi:388-436)
  processExchangePenalties(hako, random);

  const snapshotOffers = hako.community.offers.filter(
    (o) => o.sellerId !== EXCHANGE_PENALTY_SELLER_ID,
  );
  for (const offer of snapshotOffers) {
    if (offer.bidderId > 0) {
      // 入札がある出品は次ターン更新で自動成立
      const res = settleExchangeOffer(hako, offer.id);
      if (res.reason !== "BIDDER_ABANDONED") {
        continue;
      }
    }

    // 出品者放棄/死滅チェック
    const seller =
      offer.sellerId > 0
        ? hako.islands.find((i) => i.id === offer.sellerId)
        : undefined;
    if (offer.sellerId > 0 && isIslandDeadForExchange(seller)) {
      const idx = hako.community.offers.findIndex((o) => o.id === offer.id);
      if (idx >= 0) {
        hako.logData.pushEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "exchangeSellerAbandoned",
            island: seller?.name ?? `#${offer.sellerId}`,
            amount: offer.id,
          },
          hako.islandTurn,
          Math.max(offer.bidderId, 0),
        );
        hako.community.offers.splice(idx, 1);
      }
      continue;
    }

    // 未入札のまま有効期限切れ（プレイヤー12T / NPC 1T）で破棄
    if (offer.expireTurn <= hako.islandTurn) {
      const idx = hako.community.offers.findIndex((o) => o.id === offer.id);
      if (idx >= 0) {
        if (offer.sellerId > 0) {
          hako.logData.pushEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "exchangeExpired",
              island: seller?.name ?? `#${offer.sellerId}`,
              amount: offer.id,
            },
            hako.islandTurn,
            offer.sellerId,
          );
        }
        hako.community.offers.splice(idx, 1);
      }
    }
  }

  // NPC組合4種を毎ターン独立確率・相場価格変動・1ターン有効で出品
  for (const guild of NPC_GUILDS) {
    if (random(100) >= guild.percent) continue;
    const { sellAmount, wantAmount } = guild.generate(random);
    const offer = createExchangeOffer(
      hako,
      0,
      guild.sellResource,
      sellAmount,
      guild.wantResource,
      wantAmount,
      1,
    );
    offer.npc = guild.npc;
  }
}

export function updateRankingsOnTurn(hako: Hakojima): void {
  const maxPop = hako.community.rankings.maxPop;
  for (const isl of hako.islands) {
    const prev = maxPop[isl.id];
    if (!prev || isl.pop > prev.pop) {
      maxPop[isl.id] = {
        name: isl.name,
        pop: isl.pop,
        turn: hako.islandTurn,
      };
    }
  }
}

export function computeWorldStatsSnapshot(hako: Hakojima): WorldStatsSnapshot {
  let totalPop = 0;
  let totalMoney = 0;
  let totalArea = 0;
  let totalBank = 0;
  let totalMissileA = 0;
  let totalFarm = 0;
  let totalTower = 0;
  let totalIndustry = 0;
  let totalYousyoku = 0;
  let totalForest = 0;

  for (const isl of hako.islands) {
    totalPop += isl.pop;
    totalMoney += isl.money;
    totalArea += isl.area;
    totalBank += isl.bank;
    totalFarm += isl.farm;
    totalTower += isl.tower;
    totalIndustry += isl.factory + isl.port + isl.mountain;
    totalYousyoku += isl.sfarm;
    totalForest += isl.forest;
    // Perl hako-turn.cgi:9954: $allMissileA += $island->{'MissileA'} (発射総数、基地value合計ではない)
    const ext = isl as unknown as { missileA?: number };
    if (typeof ext.missileA === "number" && Number.isFinite(ext.missileA)) {
      totalMissileA += Math.max(0, ext.missileA);
    }
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        const cell = isl.lands[x]?.[y];
        if (!cell) continue;
        if (cell.kind === Island.lands.Sea && cell.value >= 10) {
          totalYousyoku += cell.value;
        }
      }
    }
  }

  return {
    turn: hako.islandTurn,
    totalPop,
    totalMoney,
    totalArea,
    totalBank,
    totalMissileA,
    totalFarm,
    totalTower,
    totalIndustry,
    totalYousyoku,
    totalForest,
    islandCount: hako.islands.length,
  };
}

export function recordWorldStatsHistory(hako: Hakojima): void {
  if (!hako.community.worldStatsHistory) {
    hako.community.worldStatsHistory = [];
  }
  const shouldRecord =
    hako.islandTurn % 20 === 0 ||
    (hako.community.worldStatsHistory.length === 0 && hako.islandTurn >= 1);
  if (!shouldRecord) return;

  const snap = computeWorldStatsSnapshot(hako);
  const existingIdx = hako.community.worldStatsHistory.findIndex(
    (s) => s.turn === snap.turn,
  );
  if (existingIdx >= 0) {
    hako.community.worldStatsHistory[existingIdx] = snap;
  } else {
    hako.community.worldStatsHistory.push(snap);
  }
  if (hako.community.worldStatsHistory.length > 100) {
    hako.community.worldStatsHistory = hako.community.worldStatsHistory.slice(
      hako.community.worldStatsHistory.length - 100,
    );
  }
}

function computeIslandMissileKForCamp(island: Island.Island): number {
  let total = 0;
  const size = settings.islandSize;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = island.lands[x]?.[y];
      if (!cell) continue;
      if (cell.kind === Island.lands.Base || cell.kind === Island.lands.Sbase) {
        total += expToLevel(cell);
      }
    }
  }
  for (const slot of island.underground) {
    if (
      slot.x >= 0 &&
      slot.y >= 0 &&
      island.lands[slot.x]?.[slot.y]?.kind !== Island.lands.Dokan
    ) {
      continue;
    }
    for (const row of slot.grid) {
      for (const uCell of row) {
        if (uCell.kind === 7) {
          total += expToLevel({ kind: Island.lands.Base, value: uCell.value });
        }
      }
    }
  }
  return total;
}

/**
 * Perl hako-turn.cgi:480-510 / hako-top.cgi:800-855 準拠の陣営集計 (campInfoList)。
 * BF島除外・総経済力(money + int(food/10 + ore*1.2 + oil*2.6 + weapon*7))・
 * 総軍事力(MissileK*200 + weapon + (prize&512 ? 3000 : 0))・占有率小数2桁丸め。
 */
export function computeCampInfoList(hako: Hakojima): CampInfoEntry[] {
  const nonBf = hako.islands.filter((isl) => !isl.isBattleField);
  const totalPop = nonBf.reduce((acc, isl) => acc + Math.max(0, isl.pop), 0);
  const map = new Map<
    number,
    {
      ally: number;
      islandCount: number;
      totalPop: number;
      totalArea: number;
      totalMoney: number;
      totalMilitary: number;
    }
  >();

  for (const isl of nonBf) {
    const cur = map.get(isl.ally) ?? {
      ally: isl.ally,
      islandCount: 0,
      totalPop: 0,
      totalArea: 0,
      totalMoney: 0,
      totalMilitary: 0,
    };
    const missileK = computeIslandMissileKForCamp(isl);
    const prizeFlags = parsePrize(isl.prize).flags;
    cur.islandCount++;
    cur.totalPop += Math.max(0, isl.pop);
    cur.totalArea += Math.max(0, isl.area);
    cur.totalMoney +=
      isl.money +
      Math.floor(
        isl.food / 10 + isl.ore * 1.2 + isl.oil * 2.6 + isl.weapon * 7,
      );
    cur.totalMilitary +=
      missileK * 200 + isl.weapon + ((prizeFlags & 512) !== 0 ? 3000 : 0);
    map.set(isl.ally, cur);
  }

  return [...map.values()]
    .map((c) => ({
      ...c,
      sharePercent:
        totalPop > 0
          ? Math.floor((c.totalPop * 10000) / totalPop + 0.5) / 100
          : 0,
    }))
    .sort((a, b) => b.totalPop - a.totalPop);
}

export const CAMP_SHARE_HISTORY_MAX = 200;

export function recordCampShareHistory(hako: Hakojima): void {
  const camps = computeCampInfoList(hako);
  const shares: Record<number, number> = {};
  for (const c of camps) {
    shares[c.ally] = c.sharePercent;
  }
  hako.community.campShareHistory.push({ turn: hako.islandTurn, shares });
  if (hako.community.campShareHistory.length > CAMP_SHARE_HISTORY_MAX) {
    hako.community.campShareHistory = hako.community.campShareHistory.slice(
      hako.community.campShareHistory.length - CAMP_SHARE_HISTORY_MAX,
    );
  }
  recordWorldStatsHistory(hako);
}
