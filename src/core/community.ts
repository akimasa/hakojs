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
  bidStage: number; // 0: 初期, 1: 1次競り, 2: 最終競り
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

export interface RankingStats {
  monsterKills: Record<number, number>;
  prizeMoney: Record<number, number>;
  shipSinks: Record<number, number>;
  maxPop: Record<number, { name: string; pop: number; turn: number }>;
}

export interface AccessLogStats {
  total: number;
  byCategory: Record<string, number>;
  recent: Array<{ path: string; category: string; at: number }>;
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

export interface TournamentMatchRecord {
  turn: number;
  phase: TournamentPhase;
  winnerId: number;
  winnerName: string;
  loserId: number;
  loserName: string;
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
    profiles: {},
    rankings: {
      monsterKills: {},
      prizeMoney: {},
      shipSinks: {},
      maxPop: {},
    },
    accessStats: {
      total: 0,
      byCategory: {},
      recent: [],
    },
    gameEnded: false,
    gameWinnerId: null,
    gameWinnerName: "",
    tournament: createDefaultTournamentState(),
  };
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

export function recordAccessStat(hako: Hakojima, reqPath: string): void {
  const stats = hako.community.accessStats;
  const category = classifyAccessPath(reqPath);
  stats.total++;
  stats.byCategory[category] = (stats.byCategory[category] ?? 0) + 1;
  stats.recent.unshift({ path: reqPath, category, at: Date.now() });
  if (stats.recent.length > 50) {
    stats.recent = stats.recent.slice(0, 50);
  }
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

export function createExchangeOffer(
  hako: Hakojima,
  sellerId: number,
  sellResource: ResourceKey,
  sellAmount: number,
  wantResource: ResourceKey,
  wantAmount: number,
  durationTurns = 10,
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
  if (offer.bidStage >= 2) return { ok: false, reason: "MAX_BID_STAGE" };
  const minNext = offer.bidStage === 0 ? offer.wantAmount : offer.bidAmount + 1;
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
    offer.sellerId === 0
      ? null
      : hako.islands.find((i) => i.id === offer.sellerId);
  const bidder = hako.islands.find((i) => i.id === offer.bidderId);
  if (!bidder || (offer.sellerId > 0 && !seller)) {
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

  // 不履行判定と取引委員会制裁
  if (seller && seller[offer.sellResource] < offer.sellAmount) {
    applyAdminPunish(hako, seller, 0);
    fireExchangePenaltyMissiles(seller);
    hako.community.offers.splice(idx, 1);
    return { ok: false, reason: "SELLER_DEFAULTED" };
  }
  if (bidder[offer.wantResource] < offer.bidAmount) {
    applyAdminPunish(hako, bidder, 0);
    fireExchangePenaltyMissiles(bidder);
    hako.community.offers.splice(idx, 1);
    return { ok: false, reason: "BUYER_DEFAULTED" };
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

  hako.community.offers.splice(idx, 1);
  return { ok: true, reason: "SETTLED" };
}

const NPC_GUILDS = [
  {
    npc: "農協組合",
    sellResource: "food" as ResourceKey,
    sellAmount: 500,
    wantResource: "money" as ResourceKey,
    wantAmount: 200,
  },
  {
    npc: "鉱山組合",
    sellResource: "ore" as ResourceKey,
    sellAmount: 100,
    wantResource: "money" as ResourceKey,
    wantAmount: 300,
  },
  {
    npc: "石油組合",
    sellResource: "oil" as ResourceKey,
    sellAmount: 100,
    wantResource: "money" as ResourceKey,
    wantAmount: 350,
  },
  {
    npc: "武器商人",
    sellResource: "weapon" as ResourceKey,
    sellAmount: 50,
    wantResource: "money" as ResourceKey,
    wantAmount: 400,
  },
];

export function processExchangeTurn(hako: Hakojima): void {
  const snapshotOffers = [...hako.community.offers];
  for (const offer of snapshotOffers) {
    if (offer.expireTurn <= hako.islandTurn) {
      if (offer.bidderId > 0) {
        settleExchangeOffer(hako, offer.id);
      } else {
        const idx = hako.community.offers.findIndex((o) => o.id === offer.id);
        if (idx >= 0) hako.community.offers.splice(idx, 1);
      }
    }
  }

  // NPC商人組合4種の定期出品（在庫が少ないとき）
  if (hako.islandTurn % 5 === 1 && hako.community.offers.length < 4) {
    const guild = NPC_GUILDS[hako.islandTurn % NPC_GUILDS.length];
    const offer = createExchangeOffer(
      hako,
      0,
      guild.sellResource,
      guild.sellAmount,
      guild.wantResource,
      guild.wantAmount,
      10,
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

export function recordCampShareHistory(hako: Hakojima): void {
  const shares: Record<number, number> = {};
  for (const isl of hako.islands) {
    shares[isl.ally] = (shares[isl.ally] ?? 0) + isl.area;
  }
  hako.community.campShareHistory.push({ turn: hako.islandTurn, shares });
  if (hako.community.campShareHistory.length > 30) {
    hako.community.campShareHistory = hako.community.campShareHistory.slice(
      hako.community.campShareHistory.length - 30,
    );
  }
}
