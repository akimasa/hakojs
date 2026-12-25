import { isIslandFrozenForTurn } from "./gameMode";
import type Hakojima from "./Hakojima";
import {
  bigMonsterSpec,
  chkAroundEX,
  countAround,
  encodeBigMonsterValue,
  encodeMonsterValue,
  encodeShipValue,
  expToLevel,
  HEX_RANGE_2,
  inBounds,
  isRestoredCell,
  isSeaKind,
  monsterSpec,
  shipSpec,
  stepHex,
  wideDamage,
} from "./hex";
import * as Island from "./Island";
import { sanitizePetImageUrl } from "./lib";
import { parsePrize } from "./prize";
import settings from "./settings";
import {
  createIslandMemo,
  type IslandMemo,
  randomPointArray,
  type TurnContext,
} from "./turn/context";
import { processIslandDisastersAndPrizes } from "./turn/disasters";
import { triggerHexFire } from "./turn/growth";
import {
  getAegisPool,
  isSss1ActiveTurn,
  isSss2ActiveTurn,
  setAegisPool,
} from "./turn/missile";
import { evacuateIslandShips } from "./turn/qhakoShips";

export type ResourceKey = "money" | "food" | "ore" | "oil" | "weapon";

export const EXCHANGE_RATE = 10; // 数量倍率の既定値 (@HexchangeRate)
export const EXCHANGE_MAX_UNITS = 9999; // 倍率を掛ける前に入力できる最大数 (Perl は2桁の選択欄が2つ)
export const EXCHANGE_PENALTY_SELLER_ID = -99999;

export interface ExchangeOffer {
  id: number;
  sellerId: number;
  turn?: number; // 登録ターン (Perl exchange.cgi:84)
  sellResource: ResourceKey;
  sellAmount: number;
  wantResource: ResourceKey;
  wantAmount: number;
  bidStage: number; // 累積入札回数
  bidderId: number;
  bidAmount: number;
  expireTurn: number;
  rtime?: number; // 更新時刻 (UNIX秒, Perl exchange.cgi:91, 723, 752, 832)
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
  maxIsland?: number;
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
  exchangeDelTurns?: number;
  exchangeRates?: number[];
  exchangeMerchantPercents?: number[];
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

export { sanitizePetImageUrl };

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

export interface MaxPopRecord {
  id: number;
  name: string;
  pop: number;
  turn: number;
  /** 記録を残した島の開始ターン（ID再利用時の旧島/新島区別に利用） */
  startTurn?: number;
  /** 島消滅またはID再利用により過去世代となったレコード */
  retired?: boolean;
}

export interface MaxPopRankingEntry {
  id: number;
  name: string;
  pop: number;
  turn: number;
  /** 現存島としてリンク表示すべきか */
  alive: boolean;
}

export interface MonsterKillEvent {
  turn: number;
  killerId: number;
  targetIslandId: number;
  monsterKind: number;
}

export interface VprizeEvent {
  turn: number;
  islandId: number;
  prizeIndex: number;
}

export interface PrizeMoneyEvent {
  turn: number;
  islandId: number;
  category: PrizeMoneyCategory;
  amount: number;
}

export interface ShipSinkEvent {
  turn: number;
  attackerId: number;
  shipIndex: number;
  byMissile: boolean;
}

export interface RankingStats {
  monsterKills: Record<number, number>;
  prizeMoney: Record<number, number>;
  shipSinks: Record<number, number>;
  maxPop: Record<number, { name: string; pop: number; turn: number }>;
  maxPopRecords?: MaxPopRecord[];
  monsterKillDetails?: Record<number, MonsterKillBreakdown>;
  shipSinkDetails?: Record<number, ShipSinkBreakdown>;
  prizeMoneyDetails?: Record<
    number,
    Partial<Record<PrizeMoneyCategory, number>>
  >;
  monsterKillEvents?: MonsterKillEvent[];
  vprizeEvents?: VprizeEvent[];
  prizeMoneyEvents?: PrizeMoneyEvent[];
  shipSinkEvents?: ShipSinkEvent[];
}

export interface AccessLogMeta {
  method?: string;
  ip?: string;
  host?: string;
  userAgent?: string;
  referer?: string;
  islandId?: number | string;
  defaultIslandId?: number;
  currentIslandId?: number;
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
  byIsland?: Record<string, number>;
  recent: Array<{
    path: string;
    category: string;
    at: number;
    ip?: string;
    host?: string;
    userAgent?: string;
    referer?: string;
    islandId?: number | string;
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
  /** Perl hako-map.cgi:3400-3405 / hako-turn.cgi:11001-11003,11070: 0=予選落ち, 1..N=N回戦, 99=決勝戦 */
  round?: number;
  winnerId: number;
  winnerName: string;
  loserId: number;
  loserName: string;
  outcome?: TournamentMatchOutcome;
  winnerPop?: number;
  loserPop?: number;
}

export interface TournamentState {
  phase: TournamentPhase;
  round: number;
  turnCount?: number;
  switchTurn?: number;
  pairs: TournamentPair[];
  eliminatedIds: number[];
  logs: string[];
  matchRecords?: TournamentMatchRecord[];
}

export interface WorldCommunityState {
  maintenanceLock: boolean;
  adminOnlyCreate: boolean;
  nextOfferId: number;
  offers: ExchangeOffer[];
  punishQueue?: PunishQueueEntry[];
  campBbs: CampBbsEntry[];
  campShareHistory: Array<{
    turn: number;
    shares: Record<number, number>;
    pops?: Record<number, number>;
    islandCounts?: Record<number, number>;
    areas?: Record<number, number>;
    moneys?: Record<number, number>; // 総経済力
    militaries?: Record<number, number>; // 総軍事力
  }>;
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

export function createDefaultTournamentState(
  overrides?: Partial<TournamentState>,
): TournamentState {
  return {
    phase: "idle",
    round: 0,
    turnCount: 0,
    pairs: [],
    eliminatedIds: [],
    logs: [],
    matchRecords: [],
    ...overrides,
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
      maxPopRecords: [],
      monsterKillDetails: {},
      shipSinkDetails: {},
      prizeMoneyDetails: {},
      monsterKillEvents: [],
      vprizeEvents: [],
      prizeMoneyEvents: [],
      shipSinkEvents: [],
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
  if (overrides.maxIsland !== undefined)
    settings.maxIsland = overrides.maxIsland;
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

/**
 * Perl hako-main.cgi:162-164 ($HmainMode eq 'owner') および
 * hako-main.cgi:365-370 ($HmainMode eq 'exchange' && $HexchangeMode ne 'show') 準拠:
 * $HtopAxes == 1 時のアクセスログ記録対象（開発ログイン・資源取引操作）かを判定する。
 */
export function isTopAxes1Target(reqPath: string, method?: string): boolean {
  const upperMethod = method?.toUpperCase();
  if (
    upperMethod !== undefined &&
    (upperMethod === "GET" ||
      upperMethod === "HEAD" ||
      upperMethod === "OPTIONS")
  ) {
    return false;
  }
  if (/^\/api\/island\/[0-9]+\/(?:login|owner)$/.test(reqPath)) {
    return true;
  }
  if (/^\/api\/exchange\/.+/.test(reqPath)) {
    return true;
  }
  return false;
}

export function recordAccessStat(
  hako: Hakojima,
  reqPath: string,
  meta?: AccessLogMeta,
  nowMs = Date.now(),
): void {
  const topAxes = settings.topAxes ?? 1;
  if (topAxes === 0) {
    return;
  }
  if (topAxes === 1 && !isTopAxes1Target(reqPath, meta?.method)) {
    return;
  }
  const category = classifyAccessPath(reqPath);
  if (topAxes === 2 && category !== "top") {
    return;
  }

  const stats = hako.community.accessStats;
  const now = nowMs;
  stats.total++;
  stats.byCategory[category] = (stats.byCategory[category] ?? 0) + 1;

  const { dateKey, hourKey } = formatJstDateAndHour(now);
  if (!stats.byDate) stats.byDate = {};
  incrementCappedRecord(stats.byDate, dateKey, 90);

  if (!stats.byHour) stats.byHour = {};
  incrementCappedRecord(stats.byHour, hourKey, 24);

  const ipVal = meta?.ip ? meta.ip.slice(0, 64) : "";
  if (!stats.byIp) stats.byIp = {};
  incrementCappedRecord(stats.byIp, ipVal || "none", 200);

  const rawHostVal = meta?.host ? meta.host.trim().slice(0, 120) : "";
  const normalizedHost = rawHostVal ? normalizeAccessHost(rawHostVal) : "";
  if (!stats.byHost) stats.byHost = {};
  incrementCappedRecord(stats.byHost, normalizedHost || "none", 200);

  const uaVal = meta?.userAgent ? meta.userAgent.slice(0, 80) : "";
  if (!stats.byUa) stats.byUa = {};
  incrementCappedRecord(stats.byUa, uaVal || "none", 200);

  // Perl hako-io.cgi:193: $HtopAxes == 1 のときはリファラを記録しない
  const refererVal =
    topAxes === 1 ? "" : meta?.referer ? meta.referer.trim().slice(0, 120) : "";
  if (!stats.byReferer) stats.byReferer = {};
  incrementCappedRecord(stats.byReferer, refererVal || "none", 200);

  // Perl hako-io.cgi:209-214: $HtopAxes == 1 のとき defaultID=>currentID 遷移を記録
  let currentId =
    meta?.currentIslandId !== undefined && meta.currentIslandId > 0
      ? meta.currentIslandId
      : typeof meta?.islandId === "number" && meta.islandId > 0
        ? meta.islandId
        : undefined;
  if (currentId === undefined) {
    const match = reqPath.match(/^\/api\/island\/([0-9]+)(?:\/|$)/);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (!Number.isNaN(parsed) && parsed > 0) {
        currentId = parsed;
      }
    }
  }
  const defaultId =
    meta?.defaultIslandId !== undefined && meta.defaultIslandId > 0
      ? meta.defaultIslandId
      : undefined;

  let islandIdValue: number | string | undefined;
  if (typeof meta?.islandId === "string" && meta.islandId.trim()) {
    islandIdValue = meta.islandId.trim().slice(0, 32);
  } else if (topAxes === 1 && defaultId !== undefined) {
    islandIdValue =
      currentId !== undefined && currentId !== defaultId
        ? `${defaultId}=>${currentId}`
        : defaultId;
  } else if (defaultId !== undefined) {
    islandIdValue = defaultId;
  } else if (currentId !== undefined) {
    islandIdValue = currentId;
  }

  if (!stats.byIsland) stats.byIsland = {};
  const islandKey =
    islandIdValue !== undefined ? String(islandIdValue) : "none";
  incrementCappedRecord(stats.byIsland, islandKey, 200);

  stats.recent.unshift({
    path: reqPath,
    category,
    at: now,
    ...(ipVal ? { ip: ipVal } : {}),
    ...(rawHostVal ? { host: rawHostVal } : {}),
    ...(uaVal ? { userAgent: uaVal } : {}),
    ...(refererVal ? { referer: refererVal } : {}),
    ...(islandIdValue !== undefined ? { islandId: islandIdValue } : {}),
  });
  const maxRecent = Math.max(1, settings.axesMax ?? 500);
  if (stats.recent.length > maxRecent) {
    stats.recent = stats.recent.slice(0, maxRecent);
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
  if (!rankings.monsterKillEvents) rankings.monsterKillEvents = [];
  rankings.monsterKillEvents.push({
    turn: hako.islandTurn,
    killerId,
    targetIslandId,
    monsterKind: inRange ? kind : rawKind,
  });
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
  if (!rankings.shipSinkEvents) rankings.shipSinkEvents = [];
  rankings.shipSinkEvents.push({
    turn: hako.islandTurn,
    attackerId,
    shipIndex: idx,
    byMissile,
  });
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
  if (!rankings.prizeMoneyEvents) rankings.prizeMoneyEvents = [];
  rankings.prizeMoneyEvents.push({
    turn: hako.islandTurn,
    islandId,
    category,
    amount: val,
  });
}

export function recordVprize(
  hako: Hakojima,
  islandId: number,
  prizeIndex: number,
  turn?: number,
): void {
  const rankings = hako.community.rankings;
  if (!rankings.vprizeEvents) rankings.vprizeEvents = [];
  rankings.vprizeEvents.push({
    turn: turn ?? hako.islandTurn,
    islandId,
    prizeIndex,
  });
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

function createPunishTurnContext(
  hako: Hakojima,
  random: (i: number) => number,
): TurnContext {
  const islandMemo: Record<number, IslandMemo> = {};
  for (const isl of hako.islands) {
    islandMemo[isl.id] = createIslandMemo();
  }
  return {
    get turn() {
      return hako.islandTurn;
    },
    get logData() {
      return hako.logData;
    },
    get islandMemo() {
      return islandMemo;
    },
    get oceanMap() {
      return hako.oceanMap;
    },
    get spaceMap() {
      return hako.spaceMap;
    },
    getAllIslands: () => hako.islands,
    getIsland: (id) => hako.islands.find((isl) => isl.id === id),
    random,
    logEvent: (event, id, targetId = 0, mode = "public") => {
      hako.logData.pushEvent(event, hako.islandTurn, id, targetId, mode);
    },
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: (cmd) => {
      hako.delayedCommands.push({
        id:
          hako.delayedCommands.reduce((m, c) => Math.max(m, c.id ?? 0), 0) + 1,
        ...cmd,
      });
    },
  };
}

/**
 * Perl hako-make.cgi:1022-1054 / hako-turn.cgi:584-603, 5677-6450, 9387-9396 準拠の予約制裁実行。
 * 1:地震(座標), 2:津波, 3:怪獣, 4:地盤沈下, 5:台風, 6:巨大隕石(座標),
 * 7:隕石, 8:噴火(座標), 9:船強制退避, 10:究想いのら降臨(座標), 11:火災(座標)
 * 極秘原則 (hako-make.cgi:1045) により専用「制裁」ログは一切出さず、通常の自然災害/船帰還ログのみを出力する。
 */
export function executeQueuedAdminPunish(
  hako: Hakojima,
  island: Island.Island,
  entry: PunishQueueEntry,
  options?: { random?: (i: number) => number },
): void {
  const k = Math.max(0, Math.min(11, Math.trunc(entry.kind)));
  if (k === 0) return;

  const randomFn =
    options?.random ?? ((i: number) => Math.floor(Math.random() * i));
  const ctx = createPunishTurnContext(hako, randomFn);
  const cx = inBounds(entry.x, entry.y)
    ? entry.x
    : findFirstTargetLand(island).x;
  const cy = inBounds(entry.x, entry.y)
    ? entry.y
    : findFirstTargetLand(island).y;

  if (k === 9) {
    // Perl hako-turn.cgi:9387-9396: 無所属以外の船を全て母島へ帰還させ裏地形を復帰
    evacuateIslandShips(ctx, island);
    return;
  }

  if (k === 11) {
    // Perl hako-turn.cgi:5677-5690: 指定座標の燃える地形で通常火災ロジックを強制実行
    if (cx >= 0 && cy >= 0) {
      triggerHexFire(ctx, island, cx, cy, true);
    }
    return;
  }

  const { rpx, rpy } = randomPointArray();
  processIslandDisastersAndPrizes(
    ctx,
    island,
    rpx,
    rpy,
    { kind: k, x: cx, y: cy },
    true,
  );
}

/**
 * 予約された管理人制裁キューをすべて実行してクリアする (Perl hako-turn.cgi:584-603)。
 */
export function processAdminPunishQueue(
  hako: Hakojima,
  options?: { random?: (i: number) => number },
): number {
  const queue = hako.community.punishQueue;
  if (!queue || queue.length === 0) return 0;
  let executed = 0;
  for (const entry of queue) {
    const island = hako.islands.find((i) => i.id === entry.islandId);
    if (!island) continue;
    executeQueuedAdminPunish(hako, island, entry, options);
    executed++;
  }
  hako.community.punishQueue = [];
  return executed;
}

/**
 * 管理人制裁即時実行 (Perl hako-make.cgi:1022-1054 統一ID 0..11 ＋ 座標指定対応)。
 * 0:なし, 1:地震, 2:津波, 3:怪獣, 4:地盤沈下, 5:台風, 6:巨大隕石,
 * 7:隕石, 8:噴火, 9:船を強制退避, 10:究想いのら降臨, 11:火災
 * 予約制裁 executeQueuedAdminPunish と同一ロジック・極秘原則で実行する。
 */
export function applyAdminPunish(
  hako: Hakojima,
  island: Island.Island,
  kind: number,
  xOrCoords?: number | { x: number; y: number },
  y?: number,
  options?: { random?: (i: number) => number },
): void {
  const k = Math.max(0, Math.min(11, Math.trunc(kind)));
  if (k === 0) return;

  let px = -1;
  let py = -1;
  if (typeof xOrCoords === "object" && xOrCoords !== null) {
    px = xOrCoords.x;
    py = xOrCoords.y;
  } else if (typeof xOrCoords === "number" && typeof y === "number") {
    px = xOrCoords;
    py = y;
  }

  executeQueuedAdminPunish(
    hako,
    island,
    {
      turn: hako.islandTurn,
      islandId: island.id,
      kind: k,
      x: px,
      y: py,
    },
    options,
  );
}

export const DEFAULT_EXCHANGE_DURATION_TURNS = 12;

// @HexchangeName の並び (倍率の設定もこの順)
const EXCHANGE_RESOURCES: readonly ResourceKey[] = [
  "money",
  "food",
  "ore",
  "oil",
  "weapon",
];

export interface ExchangeSettings {
  delTurns: number;
  rates: number[]; // 資金・食料・鉱石・原油・兵器
  merchantPercents: number[]; // 農業・鉱石・原油・武器組合
  autoMode: boolean;
  penaltySwitch: boolean;
  penaltyAttack: 0 | 1 | 2 | 3;
}

/** 管理画面の指定、設定ファイル、Perl の既定値の順に取引所の設定を決める (Perl exchange.cgi:24-60) */
export function getExchangeSettings(hako: Hakojima): ExchangeSettings {
  const overrides = hako.community.settingsOverrides;
  const delTurns = overrides?.exchangeDelTurns ?? settings.exchangeDelTurns;
  const rates = overrides?.exchangeRates ?? settings.exchangeRates;
  const percents =
    overrides?.exchangeMerchantPercents ?? settings.exchangeMerchantPercents;
  return {
    delTurns: Math.max(
      1,
      Math.trunc(delTurns ?? DEFAULT_EXCHANGE_DURATION_TURNS),
    ),
    rates: EXCHANGE_RESOURCES.map((_, i) =>
      Math.max(1, Math.trunc(rates?.[i] ?? EXCHANGE_RATE)),
    ),
    merchantPercents: NPC_GUILDS.map((g, i) => percents?.[i] ?? g.percent),
    autoMode: Boolean(
      overrides?.exchangeAutoMode ?? settings.exchangeAutoMode ?? true,
    ),
    penaltySwitch: Boolean(
      overrides?.exchangePenaltySwitch ??
        settings.exchangePenaltySwitch ??
        true,
    ),
    penaltyAttack:
      overrides?.exchangePenaltyAttack ?? settings.exchangePenaltyAttack ?? 3,
  };
}

/** 取引品目の数量倍率 (@HexchangeRate) */
export function getExchangeRate(hako: Hakojima, resource: ResourceKey): number {
  return getExchangeSettings(hako).rates[EXCHANGE_RESOURCES.indexOf(resource)];
}

/**
 * 募集が破棄されるターン。Perl は登録ターンだけを保存して処理のたびに期限と比べるので、
 * 期限の変更は出ている募集にも効く (exchange.cgi:508)。商人の募集は常に1ターン。
 */
export function getExchangeExpireTurn(
  hako: Hakojima,
  offer: ExchangeOffer,
): number {
  if (offer.sellerId <= 0 || offer.turn === undefined) return offer.expireTurn;
  return offer.turn + getExchangeSettings(hako).delTurns;
}

function quantizeExchangeAmount(raw: number, rate: number): number {
  const truncated = Math.trunc(raw);
  if (truncated <= rate) return rate;
  return Math.floor(truncated / rate) * rate;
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
  durationTurns = getExchangeSettings(hako).delTurns,
  nowSec = Math.floor(Date.now() / 1000),
): ExchangeOffer {
  if (sellResource === wantResource) {
    throw new Error("SAME_RESOURCE_EXCHANGE");
  }
  const sellRate = getExchangeRate(hako, sellResource);
  const wantRate = getExchangeRate(hako, wantResource);
  if (
    sellAmount > EXCHANGE_MAX_UNITS * sellRate ||
    wantAmount > EXCHANGE_MAX_UNITS * wantRate
  ) {
    throw new Error("AMOUNT_EXCEEDS_MAX");
  }
  const normalizedSell = quantizeExchangeAmount(sellAmount, sellRate);
  const normalizedWant = quantizeExchangeAmount(wantAmount, wantRate);
  const offer: ExchangeOffer = {
    id: hako.community.nextOfferId++,
    sellerId,
    turn: hako.islandTurn,
    sellResource,
    sellAmount: normalizedSell,
    wantResource,
    wantAmount: normalizedWant,
    bidStage: 0,
    bidderId: 0,
    bidAmount: normalizedWant,
    expireTurn: hako.islandTurn + Math.max(1, durationTurns),
    rtime: nowSec,
  };
  hako.community.offers.push(offer);
  return offer;
}

export function bidExchangeOffer(
  hako: Hakojima,
  offerId: number,
  bidderId: number,
  bidAmount: number,
  nowSec = Math.floor(Date.now() / 1000),
): { ok: true; offer: ExchangeOffer } | { ok: false; reason: string } {
  const offer = hako.community.offers.find(
    (o) => o.id === offerId && o.sellerId !== EXCHANGE_PENALTY_SELLER_ID,
  );
  if (!offer) return { ok: false, reason: "OFFER_NOT_FOUND" };
  if (offer.sellerId === bidderId) return { ok: false, reason: "SELF_BID" };
  const rate = getExchangeRate(hako, offer.wantResource);
  if (bidAmount > EXCHANGE_MAX_UNITS * rate) {
    return { ok: false, reason: "AMOUNT_EXCEEDS_MAX" };
  }
  const normalizedBid = quantizeExchangeAmount(bidAmount, rate);
  const minNext =
    offer.bidderId <= 0 ? offer.wantAmount : offer.bidAmount + rate;
  if (normalizedBid < minNext) {
    return { ok: false, reason: "BID_TOO_LOW" };
  }
  offer.bidStage++;
  offer.bidderId = bidderId;
  offer.bidAmount = normalizedBid;
  offer.rtime = nowSec;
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
 * 島消滅・強制削除・敗退沈没時に、該当島が関与する取引所レコードを即時クリーンアップする。
 * - 出品者または制裁対象が消滅島であるレコードは即時削除
 * - 入札者が消滅島であるレコードは、NPC出品なら削除、プレイヤー出品なら入札状態をリセットして募集継続
 */
export function cleanupExchangeForRemovedIslands(
  hako: Hakojima,
  removedIslandIds: Iterable<number>,
): number {
  const removedSet =
    removedIslandIds instanceof Set
      ? removedIslandIds
      : new Set(removedIslandIds);
  if (removedSet.size === 0 || hako.community.offers.length === 0) {
    return 0;
  }
  let changed = 0;
  const nextOffers: ExchangeOffer[] = [];
  for (const offer of hako.community.offers) {
    if (offer.sellerId === EXCHANGE_PENALTY_SELLER_ID) {
      if (removedSet.has(offer.bidderId)) {
        changed++;
        continue;
      }
      nextOffers.push(offer);
      continue;
    }
    if (offer.sellerId > 0 && removedSet.has(offer.sellerId)) {
      changed++;
      continue;
    }
    if (offer.bidderId > 0 && removedSet.has(offer.bidderId)) {
      if (offer.sellerId <= 0) {
        changed++;
        continue;
      }
      offer.bidderId = 0;
      offer.bidStage = 0;
      offer.bidAmount = offer.wantAmount;
      changed++;
    }
    nextOffers.push(offer);
  }
  if (changed > 0) {
    hako.community.offers = nextOffers;
  }
  return changed;
}

/**
 * Perl exchange.cgi:388-436 準拠: 遅延予約 (-99999) による箱庭資源取引委員会制裁を実行する。
 * $HexchangePenaltyAttack: 0=通常ミサイル(最大16×5発), 1=人造怪獣(最大16匹), 2=記念碑(最大8個), 3=ランダム
 */
export function processExchangePenalties(
  hako: Hakojima,
  random: (n: number) => number = (n) => Math.floor(Math.random() * n),
  ctx?: TurnContext,
): number {
  const { penaltySwitch, penaltyAttack } = getExchangeSettings(hako);
  // Perl exchange.cgi:391-392: 制裁を「行わない」間は予約を残し、「行う」に戻した次のターンに実行する
  if (!penaltySwitch) return 0;
  const penalties = hako.community.offers.filter(
    (o) => o.sellerId === EXCHANGE_PENALTY_SELLER_ID,
  );
  if (penalties.length === 0) return 0;

  hako.community.offers = hako.community.offers.filter(
    (o) => o.sellerId !== EXCHANGE_PENALTY_SELLER_ID,
  );

  let executed = 0;
  const size = settings.islandSize;
  const randInt = (n: number): number =>
    n > 0 ? Math.abs(Math.trunc(random(n))) % n : 0;
  // Perl exchange.cgi:408: $HexchangePenaltyAttack = random(3) if ($HexchangePenaltyAttack == 3);
  // 1ターンに1回だけランダム判定し、同一ターン内の全ペナルティで同じ制裁手段を使う
  let resolvedPenaltyAttack: 0 | 1 | 2 | undefined =
    penaltyAttack === 3 ? undefined : penaltyAttack;

  for (const record of penalties) {
    const targetIsland = hako.islands.find((i) => i.id === record.bidderId);
    if (isIslandDeadForExchange(targetIsland) || !targetIsland) {
      continue;
    }
    const rawPenalty = Math.max(1, Math.trunc(record.bidAmount));
    if (resolvedPenaltyAttack === undefined) {
      resolvedPenaltyAttack = randInt(3) as 0 | 1 | 2;
    }
    const mode = resolvedPenaltyAttack;

    const innerSpan = Math.max(1, size - 2);
    const pickInnerCoord = () => (size > 2 ? randInt(innerSpan) + 1 : 0);
    const sssBlocked =
      isSss1ActiveTurn(targetIsland, hako.islandTurn) ||
      isSss2ActiveTurn(targetIsland, hako.islandTurn);

    if (mode === 0) {
      // 通常ミサイル: 最大16回 × 5発 = 80発 (Perl exchange.cgi:409-420, 870-876: 内側座標 1..size-2、誤差2hex、正規着弾ルール)
      const salvos = Math.min(16, rawPenalty);
      let hits = 0;
      if (!sssBlocked) {
        const tLands = targetIsland.lands;
        for (let salvo = 0; salvo < salvos; salvo++) {
          const ax = pickInnerCoord();
          const ay = pickInnerCoord();
          for (let shot = 0; shot < 5; shot++) {
            const errIdx = randInt(HEX_RANGE_2);
            const landed = stepHex(ax, ay, errIdx);
            const tx = landed.sx;
            const ty = landed.sy;

            // イージス艦迎撃 (ターン内共有プール・1/3 & 資金100消費)
            const curAegis = getAegisPool(targetIsland, hako.islandTurn);
            if (curAegis > 0) {
              setAegisPool(targetIsland, hako.islandTurn, curAegis - 1);
              if (randInt(3) === 0 && targetIsland.money > 100) {
                targetIsland.money -= 100;
                continue;
              }
            }

            if (!inBounds(tx, ty)) continue;
            const cell = tLands[tx]?.[ty];
            if (!cell) continue;
            const tL = cell.kind;
            const tLv = cell.value;

            // 防衛施設・海底防衛 (Oil lv=5) 迎撃判定 (直撃降格・2hex圏迎撃)
            if (
              tL === Island.lands.Defence ||
              (tL === Island.lands.Oil && tLv === 5)
            ) {
              if (tL === Island.lands.Defence) {
                if (tLv === 2) {
                  cell.value = 0;
                  continue;
                }
                if (tLv === 3) {
                  cell.value = 2;
                  continue;
                }
                if (tLv === 11) {
                  cell.value = 10;
                  continue;
                }
                if (tLv === 21) {
                  cell.value = 20;
                  continue;
                }
              }
            } else if (
              countAround(tLands, tx, ty, Island.lands.Defence, HEX_RANGE_2) >
                0 ||
              chkAroundEX(tLands, tx, ty, Island.lands.Oil, 5, HEX_RANGE_2)
            ) {
              continue;
            }

            // 転移装置は弾を逸らすため破壊しない
            if (tL === Island.lands.Warp) {
              continue;
            }

            // 効果なし・保護地形 (Perl hako-turn.cgi:2608-2617 + 超巨大都市・富士山)
            if (
              (tL === Island.lands.Sea && tLv <= 1) ||
              tL === Island.lands.Osen ||
              tL === Island.lands.Monument ||
              tL === Island.lands.SMonument ||
              tL === Island.lands.Sbase ||
              tL === Island.lands.Mountain ||
              tL === Island.lands.Hugecity ||
              tL === Island.lands.Fuji
            ) {
              continue;
            }

            if (tL === Island.lands.Waste && tLv <= 1) {
              tLands[tx][ty] = { kind: Island.lands.Waste, value: 1 };
              continue;
            }

            // 怪獣: 硬化判定・HPダメージ・撃退 (Perl hako-turn.cgi:2678-2785)
            if (tL === Island.lands.Monster) {
              const mSpec = monsterSpec(tLv);
              const special = settings.monsterSpecial[mSpec.kind] ?? 0;
              if (
                (special === 3 && hako.islandTurn % 2 === 1) ||
                (special === 4 && hako.islandTurn % 2 === 0) ||
                (special === 5 && randInt(4) !== 0)
              ) {
                continue;
              }
              hits++;
              if (mSpec.hp > 1) {
                cell.value = tLv - 1;
                continue;
              }
              const bounty = settings.monsterValue[mSpec.kind] ?? 0;
              if (bounty > 0) {
                targetIsland.money = Math.min(
                  settings.maxMoney,
                  targetIsland.money + bounty,
                );
              }
              if (mSpec.kind === 31) {
                tLands[tx][ty] = { kind: Island.lands.Monument, value: 9 };
              } else {
                tLands[tx][ty] = { kind: Island.lands.Waste, value: 1 };
              }
              continue;
            }

            // 究想いのら: 通常弾は破壊せずHP蓄積 (Perl hako-turn.cgi:3001-3023)
            if (tL === Island.lands.KInora) {
              const bSpec = bigMonsterSpec(tLv);
              if (bSpec.hp < 100) {
                cell.value = encodeBigMonsterValue(
                  bSpec.limit,
                  bSpec.hp + 1,
                  bSpec.landKind,
                  bSpec.pos,
                );
              }
              hits++;
              continue;
            }

            // マイホーム耐久: 増築段階(3刻み)を1段階減衰、段階0で破壊
            if (tL === Island.lands.Myhome) {
              hits++;
              if (tLv >= 3) {
                cell.value = tLv - 3;
              } else {
                tLands[tx][ty] = { kind: Island.lands.Waste, value: 1 };
              }
              continue;
            }

            // 施設耐久 (Perl hako-turn.cgi:2786-2849)
            if (
              tL === Island.lands.Town ||
              tL === Island.lands.Tower ||
              tL === Island.lands.Factory ||
              tL === Island.lands.Port ||
              tL === Island.lands.Farm ||
              tL === Island.lands.Base
            ) {
              let nextVal = tLv;
              let broken = false;
              if (tL === Island.lands.Farm) {
                nextVal -= 5;
                if (nextVal < 10) broken = true;
              } else if (tL === Island.lands.Base) {
                nextVal -= 50;
                if (nextVal < 0) broken = true;
              } else if (tL === Island.lands.Port) {
                nextVal -= 40;
                if (nextVal < 40) broken = true;
              } else if (tL === Island.lands.Town) {
                const hasHospital =
                  targetIsland.hospital > 0 ||
                  countAround(
                    tLands,
                    tx,
                    ty,
                    Island.lands.Hospital,
                    HEX_RANGE_2,
                  ) > 0;
                nextVal -= hasHospital ? 80 : 100;
                if (nextVal < 1) broken = true;
              } else {
                // Factory / Tower
                nextVal -= 10;
                if (nextVal < 30) broken = true;
              }
              hits++;
              if (!broken) {
                cell.value = nextVal;
              } else {
                tLands[tx][ty] = { kind: Island.lands.Waste, value: 1 };
              }
              continue;
            }

            // 巨大地形の通常施設降格 (Perl hako-turn.cgi:2850-2887)
            if (
              tL === Island.lands.Megacity ||
              tL === Island.lands.MegaFarm ||
              tL === Island.lands.MegaFact ||
              tL === Island.lands.Megatower
            ) {
              if (tL === Island.lands.MegaFact) {
                tLands[tx][ty] = { kind: Island.lands.Factory, value: 90 };
              } else if (tL === Island.lands.MegaFarm) {
                tLands[tx][ty] = { kind: Island.lands.Farm, value: 50 };
              } else if (tL === Island.lands.Megacity) {
                tLands[tx][ty] = { kind: Island.lands.Town, value: 190 };
              } else {
                tLands[tx][ty] = { kind: Island.lands.Tower, value: 190 };
              }
              hits++;
              continue;
            }

            // 艦船命中・HP減衰・撃沈 (Perl hako-turn.cgi:2888-3000)
            if (tL >= 101 && tL <= 116) {
              const sSpec = shipSpec(tLv);
              hits++;
              if (sSpec.hp > 1 && tL !== Island.lands.BalloonS) {
                cell.value = encodeShipValue(
                  sSpec.order,
                  sSpec.hp - 1,
                  sSpec.ownerId,
                );
              } else {
                tLands[tx][ty] = { kind: Island.lands.Sea, value: 0 };
              }
              continue;
            }

            // トランプめくり
            if (tL === Island.lands.Trump && tLv === 0) {
              cell.value = randInt(14) + 1;
              hits++;
              continue;
            }

            // 海底油田・海底都市・海底防衛直撃 -> 深海
            if (tL === Island.lands.Oil) {
              tLands[tx][ty] = { kind: Island.lands.Sea, value: 0 };
              hits++;
              continue;
            }

            // 養殖場・防波堤 -> 浅瀬
            if (
              (tL === Island.lands.Sea && tLv >= 10) ||
              (tL === Island.lands.Breakwater && tLv >= 1)
            ) {
              tLands[tx][ty] = { kind: Island.lands.Sea, value: 1 };
              hits++;
              continue;
            }

            // その他陸地は荒地(着弾跡 lv=1)
            tLands[tx][ty] = { kind: Island.lands.Waste, value: 1 };
            hits++;
          }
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
      // 人造怪獣: 最大16匹 (Perl exchange.cgi:421-425: $island->{'monstersend'} += $penalty)
      const count = Math.min(16, rawPenalty);
      const targetMemo = ctx?.islandMemo[targetIsland.id];
      let amount = 0;
      if (!sssBlocked) {
        if (targetMemo) {
          targetMemo.monstersend += count;
          amount = count;
        } else {
          // 単体呼び出し時: SSS保護＋山・記念碑・富士山・マイホーム・究想いのら等の上書き保護に従い配置
          const candidates: Array<{ x: number; y: number }> = [];
          for (let x = 0; x < size; x++) {
            for (let y = 0; y < size; y++) {
              const cell = targetIsland.lands[x]?.[y];
              if (
                cell &&
                !isSeaKind(cell.kind, true) &&
                cell.kind !== Island.lands.Monster &&
                cell.kind !== Island.lands.KInora &&
                cell.kind !== Island.lands.Hugecity &&
                cell.kind !== Island.lands.Mountain &&
                cell.kind !== Island.lands.Monument &&
                cell.kind !== Island.lands.SMonument &&
                cell.kind !== Island.lands.Fuji &&
                cell.kind !== Island.lands.Myhome &&
                cell.kind !== Island.lands.Sbase &&
                cell.kind !== Island.lands.Warp &&
                cell.kind !== Island.lands.WarpR
              ) {
                candidates.push({ x, y });
              }
            }
          }
          const bhp = settings.monsterBHP[0] ?? 2;
          const dhp = settings.monsterDHP[0] ?? 1;
          while (amount < count && candidates.length > 0) {
            const pickIdx = randInt(candidates.length);
            const pos = candidates.splice(pickIdx, 1)[0];
            if (!pos) break;
            targetIsland.lands[pos.x][pos.y] = {
              kind: Island.lands.Monster,
              value: encodeMonsterValue(0, bhp + (dhp > 0 ? randInt(dhp) : 0)),
            };
            amount++;
          }
        }
      }
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "exchangePenaltyMonster",
          island: targetIsland.name,
          amount,
        },
        hako.islandTurn,
        targetIsland.id,
      );
    } else {
      // 記念碑落とし: 最大8個 (Perl exchange.cgi:426-431: $island->{'bigmissile'} += $penalty -> wideDamage(..., 0))
      const count = Math.min(8, rawPenalty);
      const targetMemo = ctx?.islandMemo[targetIsland.id];
      let amount = 0;
      if (!sssBlocked) {
        if (targetMemo) {
          targetMemo.bigmissile += count;
          amount = count;
        } else {
          for (let m = 0; m < count; m++) {
            const tx = randInt(size);
            const ty = randInt(size);
            wideDamage({
              id: targetIsland.id,
              name: targetIsland.name,
              lands: targetIsland.lands,
              x: tx,
              y: ty,
              z: 0,
              logEvent: (event, targetId) =>
                hako.logData.pushEvent(event, hako.islandTurn, targetId),
              getIslandName: (oid) =>
                ctx?.getIsland(oid)?.name ??
                hako.islands.find((isl) => isl.id === oid)?.name,
            });
            amount++;
          }
        }
      }
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "exchangePenaltyMonument",
          island: targetIsland.name,
          amount,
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
    }
    return penaltyCount;
  };

  const pushSettledLog = () => {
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
  };

  if (sellerDefaulted || buyerDefaulted) {
    // Perl exchange.cgi:609-652: 資源不足時もまず成立通知ログ(logExcSuccess)を出力し、
    // 手動取引(autoMode===false)の島同士取引では制裁を行わず手動取引成立ログのみ残す
    pushSettledLog();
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
  // 上限クランプせず加算し、直後の capAndConvertResources (Perl hako-turn.cgi:6915-6934) で超過分を資金へ自動換金する
  if (seller) {
    if (autoMode) {
      seller[offer.sellResource] -= offer.sellAmount;
      seller[offer.wantResource] += offer.bidAmount;
      bidder[offer.wantResource] -= offer.bidAmount;
      bidder[offer.sellResource] += offer.sellAmount;
    }
  } else {
    bidder[offer.wantResource] -= offer.bidAmount;
    bidder[offer.sellResource] += offer.sellAmount;
  }

  pushSettledLog();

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
  nowSec = Math.floor(Date.now() / 1000),
): void {
  // ペナルティ予約 (-99999) の実行は turnMain 冒頭の processExchangePenalties で行う (Perl hako-turn.cgi:41)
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

    // 未入札のまま有効期限切れ（プレイヤー $HexchangeDelTurns / NPC 1T）で破棄
    if (getExchangeExpireTurn(hako, offer) <= hako.islandTurn) {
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
  const { merchantPercents } = getExchangeSettings(hako);
  for (const [i, guild] of NPC_GUILDS.entries()) {
    if (random(100) >= merchantPercents[i]) continue;
    // generate は既定の倍率 (10) を掛けた数量を返すので、設定の倍率に直す
    const generated = guild.generate(random);
    const sellAmount =
      (generated.sellAmount / EXCHANGE_RATE) *
      getExchangeRate(hako, guild.sellResource);
    const wantAmount =
      (generated.wantAmount / EXCHANGE_RATE) *
      getExchangeRate(hako, guild.wantResource);
    const offer = createExchangeOffer(
      hako,
      0,
      guild.sellResource,
      sellAmount,
      guild.wantResource,
      wantAmount,
      1,
      nowSec,
    );
    offer.npc = guild.npc;
  }
}

function isSameIslandRecord(
  rec: MaxPopRecord,
  isl: { id: number; name: string; startTurn: number },
): boolean {
  if (rec.retired || rec.id !== isl.id) return false;
  if (rec.startTurn !== undefined) {
    return rec.startTurn === isl.startTurn;
  }
  if (isl.startTurn > 0 && rec.turn < isl.startTurn) {
    return false;
  }
  return true;
}

function hydrateMaxPopRecords(rankings: RankingStats): MaxPopRecord[] {
  const existing = Array.isArray(rankings.maxPopRecords)
    ? rankings.maxPopRecords.map((r) => ({ ...r }))
    : [];
  const legacyEntries = Object.entries(rankings.maxPop ?? {});
  if (existing.length === 0) {
    return legacyEntries.map(([idStr, rec]) => ({
      id: Number(idStr),
      name: rec.name,
      pop: rec.pop,
      turn: rec.turn,
    }));
  }
  for (const [idStr, rec] of legacyEntries) {
    const id = Number(idStr);
    const alreadyPresent = existing.some(
      (r) =>
        r.id === id &&
        r.pop === rec.pop &&
        r.turn === rec.turn &&
        r.name === rec.name,
    );
    if (!alreadyPresent) {
      existing.push({
        id,
        name: rec.name,
        pop: rec.pop,
        turn: rec.turn,
      });
    }
  }
  return existing;
}

export function updateRankingsOnTurn(hako: Hakojima): void {
  const rankings = hako.community.rankings;
  const records = hydrateMaxPopRecords(rankings);

  const activeById = new Map<
    number,
    { id: number; name: string; pop: number; startTurn: number }
  >();
  for (const isl of hako.islands) {
    activeById.set(isl.id, isl);
  }

  // Perl hako-turn.cgi:10933-10944 (islandReki):
  // 消滅島やID再利用で別島に置き換わった旧レコードは retired として配列に残し、
  // 現存島のアクティブレコード位置のみを紐付ける。
  const activeRecordIndex = new Map<number, number>();
  for (let idx = 0; idx < records.length; idx++) {
    const rec = records[idx];
    const activeIsl = activeById.get(rec.id);
    if (!activeIsl || !isSameIslandRecord(rec, activeIsl)) {
      rec.retired = true;
      continue;
    }
    if (!activeRecordIndex.has(rec.id)) {
      activeRecordIndex.set(rec.id, idx);
      if (rec.startTurn === undefined) {
        rec.startTurn = activeIsl.startTurn;
      }
    } else {
      rec.retired = true;
    }
  }

  // Perl hako-turn.cgi:10947-10966: 現存島ごとに最大人口を更新、未登録なら配列末尾へ追加
  for (const isl of hako.islands) {
    const idx = activeRecordIndex.get(isl.id);
    if (idx !== undefined) {
      const prev = records[idx];
      if (isl.pop > prev.pop) {
        prev.pop = isl.pop;
        prev.turn = hako.islandTurn;
        prev.name = isl.name;
        prev.startTurn = isl.startTurn;
      }
    } else {
      records.push({
        id: isl.id,
        name: isl.name,
        pop: isl.pop,
        turn: hako.islandTurn,
        startTurn: isl.startTurn,
      });
    }
  }

  // Perl hako-turn.cgi:10969-10982 (islandReki):
  // 人口降順（同人口時は直前ターンの順番維持）で上位 Math.max(15, settings.maxIsland) 件にトリミング
  records.sort((a, b) => b.pop - a.pop);
  const limit = Math.max(15, settings.maxIsland);
  const trimmedRecords = records.slice(0, limit);
  rankings.maxPopRecords = trimmedRecords;

  // 後方互換用 Record<number, ...> も同期（同一IDが複数ある場合は最大人口レコードを保持）
  const compatMap: Record<number, { name: string; pop: number; turn: number }> =
    {};
  for (const rec of trimmedRecords) {
    const existing = compatMap[rec.id];
    if (!existing || rec.pop > existing.pop) {
      compatMap[rec.id] = {
        name: rec.name,
        pop: rec.pop,
        turn: rec.turn,
      };
    }
  }
  rankings.maxPop = compatMap;
}

/**
 * Perl hako-make.cgi:716-782 (rekidaiPopMain) 準拠:
 * 配列レコードから歴代最多人口ランキングを構築する。
 * 消滅島やID再利用後の旧島記録も除外せず保持し、現存島一致時のみ alive=true（リンク対象）とする。
 */
export function buildMaxPopRanking(
  hako: Hakojima,
  startTurn = 0,
): MaxPopRankingEntry[] {
  const rankings = hako.community.rankings;
  const records = hydrateMaxPopRecords(rankings);
  const activeById = new Map(hako.islands.map((i) => [i.id, i]));

  return records
    .filter((rec) => {
      if (rec.turn < startTurn) return false;
      const activeIsl = activeById.get(rec.id);
      return Boolean(activeIsl) || rec.pop > 0;
    })
    .map((rec) => {
      const activeIsl = activeById.get(rec.id);
      const alive = Boolean(
        activeIsl &&
          !rec.retired &&
          (rec.startTurn !== undefined
            ? rec.startTurn === activeIsl.startTurn
            : activeIsl.startTurn > 0
              ? rec.turn >= activeIsl.startTurn && activeIsl.name === rec.name
              : activeIsl.name === rec.name),
      );
      return {
        id: rec.id,
        name: rec.name,
        pop: rec.pop,
        turn: rec.turn,
        alive,
      };
    })
    .sort((a, b) => b.pop - a.pop);
}

/** Perl estimateE (hako-turn.cgi:9604-9959) が島ごとに数える、部門賞と統計用の地形の集計。 */
export interface TurnEndTerrain {
  missileK: number; // 発射可能数 (基地のレベルの合計)
  oilfield: number; // 油田の数
  yousyoku: number; // 養殖場の規模の合計
  forestV: number; // 森の木の合計
  flower: number;
  haribote: number;
  mons: number;
  monument: number;
  bank: number; // 預金の合計
  ships: Map<number, number>; // この島にいる船の数 (所有島ID別)
}

export function countTurnEndTerrain(
  hako: Hakojima,
  island: Island.Island,
): TurnEndTerrain {
  const t: TurnEndTerrain = {
    missileK: 0,
    oilfield: 0,
    yousyoku: 0,
    forestV: 0,
    flower: 0,
    haribote: 0,
    mons: 0,
    monument: 0,
    bank: 0,
    ships: new Map(),
  };
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      const cell = island.lands[x]?.[y];
      if (!cell) continue;
      const { kind, value } = cell;
      if (kind >= Island.lands.Pirate && kind <= 116) {
        const { ownerId } = shipSpec(value);
        if (ownerId > 0) {
          t.ships.set(ownerId, (t.ships.get(ownerId) ?? 0) + 1);
        }
      } else if (kind === Island.lands.Sea) {
        if (value >= 10) t.yousyoku += value;
      } else if (kind === Island.lands.Oil) {
        if (value === 0) t.oilfield++;
      } else if (kind === Island.lands.Forest) {
        t.forestV += value;
      } else if (kind === Island.lands.Flower) {
        t.flower++;
      } else if (
        kind === Island.lands.Monument ||
        kind === Island.lands.SMonument
      ) {
        t.monument++;
      } else if (
        kind === Island.lands.Base ||
        kind === Island.lands.Sbase ||
        kind === Island.lands.Dokan
      ) {
        // 土管の値の下2桁は、前のターン末に数えた地下基地の数
        t.missileK += expToLevel(cell, hako);
      } else if (kind === Island.lands.Defence) {
        if (value === 3) t.missileK++;
      } else if (kind === Island.lands.Haribote) {
        t.haribote++;
      } else if (kind === Island.lands.Monster) {
        t.mons++;
      } else if (kind === Island.lands.Bank) {
        t.bank += value;
      }
    }
  }
  return t;
}

/** 残っている島の集計。Perl の estimateE が通らない Battle Field と凍結島は除く。 */
export function countAllTurnEndTerrain(
  hako: Hakojima,
): Map<number, TurnEndTerrain> {
  const map = new Map<number, TurnEndTerrain>();
  for (const isl of hako.islands) {
    if (isl.isBattleField || isl.id > 90 || isIslandFrozenForTurn(hako, isl)) {
      continue;
    }
    map.set(isl.id, countTurnEndTerrain(hako, isl));
  }
  return map;
}

/**
 * 箱庭諸島統計 (Perl estimateE, hako-turn.cgi:9951-9959)。人口に宇宙人口を含まない。
 * ターン処理では、取引・換金の前、死滅島を除く前に呼ぶ。
 */
export function computeWorldStatsSnapshot(
  hako: Hakojima,
  terrain?: ReadonlyMap<number, TurnEndTerrain>,
): WorldStatsSnapshot {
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
    // Perl hako-turn.cgi:124, 5777-5810: 管理人あずかり・トーナメント不戦勝・Battle Field 島は統計集計対象外
    const isTournamentBye =
      hako.community.tournament.phase !== "finished" &&
      hako.community.tournament.pairs.some(
        (p) =>
          p.winnerId === undefined &&
          p.islandAId === isl.id &&
          p.islandBId === -1,
      );
    if (isl.predelete || isTournamentBye || isl.isBattleField || isl.id > 90) {
      continue;
    }
    totalPop += isl.pop - isl.popspace;
    totalMoney += isl.money;
    totalArea += isl.area;
    totalFarm += isl.farm;
    totalTower += isl.tower;
    totalIndustry += isl.factory + isl.port + isl.mountain;
    // Perl hako-turn.cgi:9954: $allMissileA += $island->{'MissileA'} (発射総数、基地value合計ではない)
    const ext = isl as unknown as { missileA?: number };
    if (typeof ext.missileA === "number" && Number.isFinite(ext.missileA)) {
      totalMissileA += Math.max(0, ext.missileA);
    }
    // Perl hako-turn.cgi:9658, 9827, 9959: totalBank は銀行預金額合計、totalForest は森の木数 ($forestV) 合計
    const counts = terrain?.get(isl.id) ?? countTurnEndTerrain(hako, isl);
    totalBank += counts.bank;
    totalYousyoku += counts.yousyoku;
    totalForest += counts.forestV;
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

export function recordWorldStatsHistory(
  hako: Hakojima,
  snapshot?: WorldStatsSnapshot,
): void {
  if (!hako.community.worldStatsHistory) {
    hako.community.worldStatsHistory = [];
  }
  const interval = settings.turnPrizeVarious;
  const shouldRecord =
    hako.islandTurn > 0 && interval > 0 && hako.islandTurn % interval === 0;
  if (!shouldRecord) return;

  const snap = snapshot ?? computeWorldStatsSnapshot(hako);
  const existingIdx = hako.community.worldStatsHistory.findIndex(
    (s) => s.turn === snap.turn,
  );
  if (existingIdx >= 0) {
    hako.community.worldStatsHistory[existingIdx] = snap;
  } else {
    hako.community.worldStatsHistory.push(snap);
  }
}

function computeIslandMissileKForCamp(
  island: Island.Island,
  hako?: Hakojima,
): number {
  let total = 0;
  const size = settings.islandSize;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = island.lands[x]?.[y];
      if (!cell || isRestoredCell(island, x, y)) continue;
      if (cell.kind === Island.lands.Base || cell.kind === Island.lands.Sbase) {
        total += expToLevel(cell, hako);
      } else if (cell.kind === Island.lands.Defence && cell.value === 3) {
        // Perl hako-turn.cgi:9689-9693 (estimateE): SS防衛施設 (Defence value===3) も発射可能数 +1
        total += 1;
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
          total += expToLevel(
            { kind: Island.lands.Base, value: uCell.value },
            hako,
          );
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
  const nonBf = hako.islands.filter(
    (isl) => !isl.isBattleField && isl.id <= 90,
  );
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
    const missileK = computeIslandMissileKForCamp(isl, hako);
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

// Perl hako-turn.cgi:480-511: 人口のある陣営の 島数・総人口・総領土・総経済力・総軍事力・占有率
export function recordCampShareHistory(hako: Hakojima): void {
  const camps = computeCampInfoList(hako);
  const shares: Record<number, number> = {};
  const pops: Record<number, number> = {};
  const islandCounts: Record<number, number> = {};
  const areas: Record<number, number> = {};
  const moneys: Record<number, number> = {};
  const militaries: Record<number, number> = {};
  for (const c of camps) {
    if (c.totalPop <= 0) continue;
    shares[c.ally] = c.sharePercent;
    pops[c.ally] = c.totalPop;
    islandCounts[c.ally] = c.islandCount;
    areas[c.ally] = c.totalArea;
    moneys[c.ally] = c.totalMoney;
    militaries[c.ally] = c.totalMilitary;
  }
  hako.community.campShareHistory.push({
    turn: hako.islandTurn,
    shares,
    pops,
    islandCounts,
    areas,
    moneys,
    militaries,
  });
  if (hako.community.campShareHistory.length > CAMP_SHARE_HISTORY_MAX) {
    hako.community.campShareHistory = hako.community.campShareHistory.slice(
      hako.community.campShareHistory.length - CAMP_SHARE_HISTORY_MAX,
    );
  }
}
