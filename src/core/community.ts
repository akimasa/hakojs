import type Hakojima from "./Hakojima";
import {
  encodeMonsterValue,
  HEX_RANGE_2,
  inBounds,
  isSeaKind,
  stepHex,
} from "./hex";
import * as Island from "./Island";
import settings from "./settings";

export type ResourceKey = "money" | "food" | "ore" | "oil" | "weapon";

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
export const MONSTER_RANKING_POINTS: readonly number[] = [
  5, 3, 3, 4, 4, 4, 5, 7, 6, 6, 9, 5, 12, 16, 18, 6, 4, 10, 15, 10, 14, 13, 5,
  12, 5, 5, 10, 2, 4, 4, 14, 40, 30, 15, 17, 16, 20,
];

// Perl ranking.cgi:89 艦船16種の撃沈ポイント重み
export const SHIP_RANKING_POINTS: readonly number[] = [
  6, 3, 6, 3, 10, 10, 11, 5, 2, 3, 4, 10, 4, 5, 4, 4,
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
  userAgent?: string;
  referer?: string;
  islandId?: number;
}

export interface AccessLogStats {
  total: number;
  byCategory: Record<string, number>;
  byDate?: Record<string, number>;
  byIp?: Record<string, number>;
  byUa?: Record<string, number>;
  byReferer?: Record<string, number>;
  byIsland?: Record<number, number>;
  recent: Array<{
    path: string;
    category: string;
    at: number;
    ip?: string;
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
      byIp: {},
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

export function recordAccessStat(
  hako: Hakojima,
  reqPath: string,
  meta?: AccessLogMeta,
): void {
  const stats = hako.community.accessStats;
  const category = classifyAccessPath(reqPath);
  const now = Date.now();
  stats.total++;
  stats.byCategory[category] = (stats.byCategory[category] ?? 0) + 1;

  if (!stats.byDate) stats.byDate = {};
  const dateKey = new Date(now).toISOString().slice(0, 10);
  incrementCappedRecord(stats.byDate, dateKey, 90);

  if (meta?.ip) {
    if (!stats.byIp) stats.byIp = {};
    incrementCappedRecord(stats.byIp, meta.ip.slice(0, 64), 200);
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
  const kind = Math.max(
    0,
    Math.min(MONSTER_RANKING_POINTS.length - 1, Math.trunc(monsterKind)),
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
  const pts = MONSTER_RANKING_POINTS[kind] * (isExternal ? 0.5 : 1);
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
 * 管理人制裁11種災害 (0..10)。
 */
export function applyAdminPunish(
  hako: Hakojima,
  island: Island.Island,
  kind: number,
): void {
  const k = Math.abs(Math.trunc(kind)) % 11;
  if (k === 0) {
    island.money = Math.floor(island.money / 2);
  } else if (k === 1) {
    island.food = Math.floor(island.food / 2);
  } else if (k >= 2 && k <= 8) {
    // 地震(2)・津波(3)・台風(4)・隕石(5)・巨大隕石(6)・噴火(7)・火災(8)の本格災害処理
    const size = settings.islandSize;
    let cx = -1;
    let cy = -1;
    for (let x = 0; x < size && cx < 0; x++) {
      for (let y = 0; y < size && cx < 0; y++) {
        const c = island.lands[x][y];
        if (!isSeaKind(c.kind, true) && c.kind !== Island.lands.Waste) {
          cx = x;
          cy = y;
        }
      }
    }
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
  } else {
    // 汚染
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
  const offer: ExchangeOffer = {
    id: hako.community.nextOfferId++,
    sellerId,
    sellResource,
    sellAmount: Math.max(1, Math.trunc(sellAmount)),
    wantResource,
    wantAmount: Math.max(1, Math.trunc(wantAmount)),
    bidStage: 0,
    bidderId: 0,
    bidAmount: Math.max(1, Math.trunc(wantAmount)),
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
  const offer = hako.community.offers.find((o) => o.id === offerId);
  if (!offer) return { ok: false, reason: "OFFER_NOT_FOUND" };
  if (offer.sellerId === bidderId) return { ok: false, reason: "SELF_BID" };
  // 他島同士の競り合い回数は無制限。同一島が連続で自らの最高入札を3回以上吊り上げる場合のみ抑止
  if (offer.bidderId === bidderId && offer.bidStage >= 2) {
    return { ok: false, reason: "MAX_BID_STAGE" };
  }
  const minNext = offer.bidderId <= 0 ? offer.wantAmount : offer.bidAmount + 1;
  if (bidAmount < minNext) {
    return { ok: false, reason: "BID_TOO_LOW" };
  }
  offer.bidStage++;
  offer.bidderId = bidderId;
  offer.bidAmount = Math.trunc(bidAmount);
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

export function settleExchangeOffer(
  hako: Hakojima,
  offerId: number,
): { ok: boolean; reason: string } {
  const idx = hako.community.offers.findIndex((o) => o.id === offerId);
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

  // 出品者放棄時は取引を無効化
  if (offer.sellerId > 0 && !seller) {
    hako.logData.pushEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "exchangeSellerAbandoned",
        island: `#${offer.sellerId}`,
        amount: offer.id,
      },
      hako.islandTurn,
      offer.sellerId,
    );
    hako.community.offers.splice(idx, 1);
    return { ok: false, reason: "PARTICIPANT_MISSING" };
  }

  // 入札島放棄時：プレイヤー出品なら取引削除せず入札のみリセットして募集継続
  if (!bidder) {
    if (offer.sellerId > 0 && seller) {
      offer.bidderId = 0;
      offer.bidStage = 0;
      offer.bidAmount = offer.wantAmount;
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "exchangeBidderAbandoned",
          island: seller.name,
          amount: offer.id,
        },
        hako.islandTurn,
        seller.id,
      );
      return { ok: false, reason: "BIDDER_ABANDONED" };
    }
    hako.community.offers.splice(idx, 1);
    return { ok: false, reason: "PARTICIPANT_MISSING" };
  }

  const fireExchangePenaltyMissiles = (targetIsland: Island.Island) => {
    const size = settings.islandSize;
    let hits = 0;
    for (let x = 0; x < size && hits < 3; x++) {
      for (let y = 0; y < size && hits < 3; y++) {
        const cell = targetIsland.lands[x][y];
        if (
          cell.kind === Island.lands.Town ||
          cell.kind === Island.lands.Farm ||
          cell.kind === Island.lands.Factory ||
          cell.kind === Island.lands.Base ||
          cell.kind === Island.lands.Tower
        ) {
          targetIsland.lands[x][y] = { kind: Island.lands.Waste, value: 0 };
          hits++;
        }
      }
    }
    if (hits > 0) {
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
    }
  };

  // 不履行判定と取引委員会制裁（売り手・買い手双方不足時は双方へ制裁）
  const sellerDefaulted = Boolean(
    seller && seller[offer.sellResource] < offer.sellAmount,
  );
  const buyerDefaulted = bidder[offer.wantResource] < offer.bidAmount;

  if (sellerDefaulted || buyerDefaulted) {
    if (sellerDefaulted && seller) {
      applyAdminPunish(hako, seller, 0);
      fireExchangePenaltyMissiles(seller);
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "exchangeDefault",
          island: seller.name,
          amount: offer.id,
        },
        hako.islandTurn,
        seller.id,
        bidder.id,
      );
    }
    if (buyerDefaulted) {
      applyAdminPunish(hako, bidder, 0);
      fireExchangePenaltyMissiles(bidder);
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "exchangeDefault",
          island: bidder.name,
          amount: offer.id,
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

  // 資源交換の履行
  if (seller) {
    seller[offer.sellResource] -= offer.sellAmount;
    seller[offer.wantResource] = Math.min(
      getResourceCap(offer.wantResource),
      seller[offer.wantResource] + offer.bidAmount,
    );
  }
  bidder[offer.wantResource] -= offer.bidAmount;
  bidder[offer.sellResource] = Math.min(
    getResourceCap(offer.sellResource),
    bidder[offer.sellResource] + offer.sellAmount,
  );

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
  const snapshotOffers = [...hako.community.offers];
  for (const offer of snapshotOffers) {
    if (offer.bidderId > 0) {
      // 入札がある出品は次ターン更新で自動成立
      const res = settleExchangeOffer(hako, offer.id);
      if (res.reason !== "BIDDER_ABANDONED") {
        continue;
      }
    }

    // 出品者放棄チェック
    if (
      offer.sellerId > 0 &&
      !hako.islands.some((i) => i.id === offer.sellerId)
    ) {
      const idx = hako.community.offers.findIndex((o) => o.id === offer.id);
      if (idx >= 0) {
        hako.logData.pushEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "exchangeSellerAbandoned",
            island: `#${offer.sellerId}`,
            amount: offer.id,
          },
          hako.islandTurn,
          offer.sellerId,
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
          const seller = hako.islands.find((i) => i.id === offer.sellerId);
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
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        const cell = isl.lands[x]?.[y];
        if (!cell) continue;
        if (
          cell.kind === Island.lands.Base ||
          cell.kind === Island.lands.Sbase
        ) {
          totalMissileA += cell.value;
        } else if (cell.kind === Island.lands.Sea && cell.value >= 10) {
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

export function recordCampShareHistory(hako: Hakojima): void {
  const popByAlly: Record<number, number> = {};
  let totalPop = 0;
  for (const isl of hako.islands) {
    const pop = Math.max(0, isl.pop);
    popByAlly[isl.ally] = (popByAlly[isl.ally] ?? 0) + pop;
    totalPop += pop;
  }
  const shares: Record<number, number> = {};
  for (const [allyKey, allyPop] of Object.entries(popByAlly)) {
    const ally = Number(allyKey);
    shares[ally] =
      totalPop > 0 ? Math.round((allyPop / totalPop) * 1000) / 10 : 0;
  }
  hako.community.campShareHistory.push({ turn: hako.islandTurn, shares });
  if (hako.community.campShareHistory.length > 30) {
    hako.community.campShareHistory = hako.community.campShareHistory.slice(
      hako.community.campShareHistory.length - 30,
    );
  }
  recordWorldStatsHistory(hako);
}
