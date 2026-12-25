import { zValidator } from "@hono/zod-validator";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { normalizeCommandArgs } from "../core/commandArgs";
import {
  type AccessLogStats,
  applyPersistedGameSettings,
  bidExchangeOffer,
  buildMaxPopRanking,
  cleanupExchangeForRemovedIslands,
  computeWorldStatsSnapshot,
  createExchangeOffer,
  deleteExchangeOffer,
  EXCHANGE_PENALTY_SELLER_ID,
  enqueueAdminPunish,
  getExchangeExpireTurn,
  getExchangeRate,
  getExchangeSettings,
  MONSTER_RANKING_POINTS,
  type OwnerProfile,
  PRIZE_MONEY_CATEGORIES,
  type PrizeMoneyCategory,
  postCampBbs,
  type ResourceKey,
  recordAccessStat,
  SHIP_RANKING_POINTS,
  sanitizeCustomCss,
  sanitizeSafeUrl,
  settleExchangeOffer,
} from "../core/community";
import coms, { type CommandDef } from "../core/coms";
import {
  getEffectivePossessThreshold,
  getEffectiveUnitTime,
  getGameModeFlags,
  getTournamentMode,
  isSurvivalMode,
  isTournamentEntryClosed,
  isTournamentMode,
  isWarMode,
  setGameModeFlags,
  TOURNAMENT_DEVELOP_TURNS,
  TOURNAMENT_FIGHT_TURNS,
  TOURNAMENT_FINAL_TURNS,
  TOURNAMENT_INTER_TIME,
  TOURNAMENT_INTER_TIME_2,
  TOURNAMENT_QUALIFYING_MAX,
  TOURNAMENT_QUALIFYING_TURN,
  TOURNAMENT_TIME_DEVELOP,
  TOURNAMENT_TIME_FIGHT,
  TOURNAMENT_TIME_QUALIFYING,
  toGameModeFlags,
  toRepresentativeGameMode,
} from "../core/gameMode";
import type Hakojima from "../core/Hakojima";
import {
  camouflageLands,
  computeIslandMetrics,
  countYousyoku,
  estimateIsland,
  monsterSpec,
  replaceLandPreservingNation,
} from "../core/hex";
import { type Island, type Land, lands as LandKind } from "../core/Island";
import {
  canViewBbsEntry,
  changeIslandInfo,
  checkPassLocalBbs,
  createBattleField,
  createNewIsland,
  deleteIslandBbs,
  maskBbsForViewer,
  maskBbsSpeakerLine,
  parseBbsEntry,
  postIslandBbs,
  resolveBbsClientAddr,
  updateIslandComment,
} from "../core/islandActions";
import type { LogData } from "../core/Log";
import {
  cutColumnEuc,
  encodepass,
  escapeBbsName,
  sanitizeControlText,
  sanitizeMultilineControlText,
  verifyMasterPassword,
  verifySpecialPassword,
} from "../core/lib";
import { parsePrize } from "../core/prize";
import {
  authIsland,
  getCamouflagedIsland,
  getIsland,
  getIslandNames,
  getIslandRank,
  getPublicProfile,
  getSolarWindForecast,
  getSummary,
  pushHistory,
  toPublicMoney,
  toPublicPetMonster,
} from "../core/queries";
import settings, {
  getEffectiveBaseLevelUp,
  isQhakoRuleset,
} from "../core/settings";
import { getDebugSnapshotJson, resetWorld } from "../core/snapshot";
import {
  capAndConvertResources,
  ORDER_FLAGS_PERSIST_MASK,
} from "../core/turn/economy";
import { checkAndAdvanceTurn, debugAdvanceTurn } from "../core/turn/engine";
import {
  POSSESS_WIN_FOOD,
  POSSESS_WIN_MONEY,
  POSSESS_WIN_WEAPON,
} from "../core/turn/qhakoCombat";
import { computeMissileK } from "../core/turn/qhakoMonsters";
import {
  applyRegeneratedOceanMap,
  generateRegeneratedOceanMap,
  OCEAN_LOG_ID,
  SPACE_EFFICIENCY,
  SPACE_INCOME,
  SPACE_LOG_ID,
  type SpaceSubmapState,
  syncOceanMap,
} from "../core/turn/submaps";
import { undergroundSlotNo } from "../core/turn/underground";
import { type ErrorCode, formatError } from "../i18n";
import { sanitizeLogForApi } from "../i18n/publicLog";
import type { GameRepository } from "./db/repository";

const newIslandSchema = z.object({
  name: z.string(),
  password: z.string(),
  password2: z.string(),
  ownerName: z.string().optional(),
  masterPassword: z.string().optional(),
  tournamentMonsterId: z.number().int().min(1).max(35).optional(),
});

const islandSettingsSchema = z.object({
  password: z.string(),
  orderFlags: z.number().int().min(0).max(4095).optional(),
  ownerName: z.string().optional(),
  commentLabels: z.array(z.string().max(64)).max(5).optional(),
});

const passwordSchema = z.object({
  password: z.string(),
});

const commandSchema = z
  .object({
    kind: z.number().int(),
    target: z.number().int(),
    x: z.number().int().min(0),
    y: z.number().int().min(0),
    arg: z.number().int().min(0),
    tx: z.number().int().min(0).optional(),
    ty: z.number().int().min(0).optional(),
  })
  .refine(
    (cmd) =>
      cmd.x < settings.islandSize &&
      cmd.y < settings.islandSize &&
      (cmd.tx === undefined || cmd.tx < settings.islandSize) &&
      (cmd.ty === undefined || cmd.ty < settings.islandSize),
    { message: "Command coordinates out of bounds" },
  );

const updateCommandsSchema = z.object({
  password: z.string(),
  commands: z
    .array(commandSchema)
    .refine((cmds) => cmds.length <= settings.commandMax, {
      message: "Too many commands",
    }),
});

const commentSchema = z.object({
  password: z.string(),
  comment: z.string(),
  commentLabels: z.array(z.string().max(64)).max(5).optional(),
});

const changeIslandSchema = z.object({
  name: z.string(),
  oldPassword: z.string(),
  password: z.string(),
  password2: z.string(),
  ownerName: z.string().optional(),
});

const postBbsSchema = z.object({
  mode: z.enum(["tourist", "owner", "foreigner"]),
  postType: z.enum(["public", "secret", "ally_secret", "anon"]).optional(),
  name: z.string(),
  message: z.string(),
  password: z.string().optional(),
  foreignerId: z.number().int().min(1).optional(),
});

const deleteBbsSchema = z.object({
  index: z.number().int().min(0),
  password: z.string(),
  foreignerId: z.number().int().min(1).optional(),
});

const timeSchema = z.object({
  password: z.string(),
  islandLastTime: z.number().int().min(0),
});

const backupSlotSchema = z.object({
  password: z.string(),
  slot: z.number().int().min(0),
});

const pitrBookmarkSchema = z.object({
  password: z.string(),
  timestamp: z.number().int().min(0).optional(),
});

const pitrRestoreSchema = z
  .object({
    password: z.string(),
    timestamp: z.number().int().min(0).optional(),
    bookmark: z.string().trim().min(1).max(512).optional(),
  })
  .refine(
    (data) => data.timestamp !== undefined || data.bookmark !== undefined,
    { message: "Either timestamp or bookmark is required" },
  );

const authVisitSchema = z.object({
  viewerIslandId: z.number().int().min(1).optional(),
  password: z.string().optional(),
});

const submapBbsSchema = z.object({
  name: z.string(),
  message: z.string(),
  mode: z.enum(["tourist", "owner", "foreigner"]).optional(),
  postType: z.enum(["public", "secret", "ally_secret", "anon"]).optional(),
  password: z.string().optional(),
  foreignerId: z.number().int().min(1).optional(),
  islandId: z.number().int().min(1).optional(),
});

const submapDeleteBbsSchema = z.object({
  index: z.number().int().min(0),
  password: z.string(),
  foreignerId: z.number().int().min(1).optional(),
  islandId: z.number().int().min(1).optional(),
});

const monsterProfileSchema = z.object({
  password: z.string(),
  name: z.string(),
  imageUrl: z.string(),
});

const resourceKeySchema = z.enum(["money", "food", "ore", "oil", "weapon"]);

const exchangeOfferSchema = z.object({
  islandId: z.number().int().min(1),
  password: z.string(),
  sellResource: resourceKeySchema,
  sellAmount: z.number().int().min(1), // 上限は倍率で変わるため createExchangeOffer で見る
  wantResource: resourceKeySchema,
  wantAmount: z.number().int().min(1),
});

const exchangeBidSchema = z.object({
  offerId: z.number().int().min(1),
  islandId: z.number().int().min(1),
  password: z.string(),
  bidAmount: z.number().int().min(1),
});

const exchangeActionSchema = z.object({
  offerId: z.number().int().min(1),
  islandId: z.number().int().min(1),
  password: z.string(),
});

const campAuthSchema = z.object({
  islandId: z.number().int().min(1),
  password: z.string(),
});

const campJoinSchema = z.object({
  islandId: z.number().int().positive(),
  password: z.string(),
  ally: z.number().int().min(0).max(7),
  masterPassword: z.string().optional(),
});

const campBbsPostSchema = z.object({
  islandId: z.number().int().min(1),
  password: z.string(),
  author: z.string(),
  message: z.string(),
});

const historyLogsFilterSchema = z.object({
  turn: z.number().int().min(1).optional(),
  islandId: z.number().int().min(1).optional(),
  password: z.string().optional(),
  page: z.number().int().min(1).optional(),
  pageSize: z.number().int().min(1).max(200).optional(),
});

const profileUpdateSchema = z.object({
  password: z.string(),
  bio: z.string(),
  myhomeImage: z.string().optional(),
  customBg: z.string().optional(),
  customCss: z.string().optional(),
  hideProfile: z.boolean(),
  address: z.string().max(80).optional(),
  age: z
    .string()
    .max(16)
    .regex(/^[0-9]*$/)
    .optional(),
  sex: z.enum(["male", "female", "other", ""]).optional(),
  job: z.string().max(80).optional(),
  email: z.string().max(100).optional(),
  icq: z.string().max(32).optional(),
  webTitle: z.string().max(80).optional(),
  webAddress: z.string().max(200).optional(),
  photo: z.string().max(200).optional(),
  bestWebsites: z.array(z.string().max(200)).max(3).optional(),
  useBgImage: z.boolean().optional(),
});

const lbbsQuerySchema = z.object({
  masterPassword: z.string().optional(),
  viewerIslandId: z.number().int().min(1).optional(),
  password: z.string().optional(),
});

const lbbsDirectPostSchema = z.object({
  targetType: z.enum(["island", "ocean", "space"]).optional(),
  targetIslandId: z.number().int().min(1).optional(),
  mode: z.enum(["tourist", "owner", "foreigner"]).optional(),
  postType: z.enum(["public", "secret", "ally_secret", "anon"]).optional(),
  name: z.string(),
  message: z.string(),
  password: z.string().optional(),
  foreignerId: z.number().int().min(1).optional(),
});

const lockSchema = z.object({
  password: z.string(),
  maintenanceLock: z.boolean(),
  adminOnlyCreate: z.boolean().optional(),
});

const adminIslandTargetSchema = z.object({
  password: z.string(),
  islandId: z.number().int().min(1),
});

const oceanCellSchema = z.object({
  kind: z.number().int(),
  value: z.number().int(),
  kind2: z.number().int().optional(),
  value2: z.number().int().optional(),
  nation: z.number().int().optional(),
});

const adminOceanPreviewSchema = z.object({
  password: z.string(),
});

const adminOceanApplySchema = z.object({
  password: z.string(),
  size: z.number().int().min(4).max(32),
  grid: z.array(z.array(oceanCellSchema)),
});

const adminPresentSchema = z.object({
  password: z.string(),
  islandId: z.number().int().min(1),
  money: z.number().int().optional(),
  food: z.number().int().optional(),
  log: z.string().max(256).optional(),
});

const adminPunishSchema = z.object({
  password: z.string(),
  islandId: z.number().int().min(1),
  kind: z.number().int().min(0).max(11),
  x: z.number().int().min(0).optional(),
  y: z.number().int().min(0).optional(),
  // Perl hako-make.cgi:981-1003: 予約だけで、その場では実行しない
  queued: z.literal(true).optional(),
});

const adminEditLandSchema = z.object({
  password: z.string(),
  islandId: z.number().int().min(1),
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  kind: z.number().int().min(0),
  value: z.number().int().min(0).max(999999),
});

const adminEditIslandSchema = z.object({
  password: z.string(),
  islandId: z.number().int().min(1),
  money: z.number().int().optional(),
  food: z.number().int().optional(),
  ore: z.number().int().optional(),
  oil: z.number().int().optional(),
  weapon: z.number().int().optional(),
  ally: z.number().int().optional(),
  evil: z.number().int().optional(),
  comment: z.string().optional(),
  icSpace: z.boolean().optional(),
});

const adminBfSchema = z.object({
  password: z.string(),
  name: z.string(),
  preset: z.number().int().min(1).max(4).optional(),
  bfPassword: z.string().optional(),
  bfPassword2: z.string().optional(),
  islandPassword: z.string().optional(),
  islandPassword2: z.string().optional(),
  ownerName: z.string().optional(),
});

const adminGameSettingsSchema = z.object({
  password: z.string(),
  unitTime: z.number().int().min(1).max(864000).optional(),
  lastTurn: z.number().int().min(0).max(100000).optional(),
  repeatTurn: z.number().int().min(1).max(100).optional(),
  maxIsland: z.number().int().min(1).max(100).optional(),
  gameMode: z
    .enum(["normal", "war", "survival", "tournament", "tournament_monster"])
    .optional(),
  // 戦争・サバイバル・トーナメントの組み合わせ。gameMode より優先する
  gameModeFlags: z
    .object({
      war: z.boolean(),
      survival: z.boolean(),
      tournament: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    })
    .optional(),
  possessThreshold: z.number().int().min(0).max(10000).optional(),
  debug: z.number().int().min(0).max(1).optional(),
  topLogTurn: z.number().int().min(1).max(100).optional(),
  logMax: z.number().int().min(1).max(100).optional(),
  // 資源取引所 (Perl exchange.cgi:24-60)
  exchange: z
    .object({
      delTurns: z.number().int().min(1).max(1000),
      rates: z.array(z.number().int().min(1).max(1000)).length(5),
      merchantPercents: z.array(z.number().int().min(0).max(100)).length(4),
      autoMode: z.boolean(),
      penaltySwitch: z.boolean(),
      penaltyAttack: z.union([
        z.literal(0),
        z.literal(1),
        z.literal(2),
        z.literal(3),
      ]),
    })
    .partial()
    .optional(),
});

function apiErr(errCode: ErrorCode) {
  return { errCode, err: formatError(errCode) };
}

function extractClientIp(c: {
  req: { header: (name: string) => string | undefined };
}): string {
  const forwardedFor = c.req.header("x-forwarded-for");
  return (
    c.req.header("cf-connecting-ip") ??
    (forwardedFor ? forwardedFor.split(",")[0]?.trim() : undefined) ??
    c.req.header("x-real-ip") ??
    ""
  );
}

function parsePositiveIslandId(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) return undefined;
  const parsed = Number.parseInt(trimmed, 10);
  return !Number.isNaN(parsed) && parsed > 0 ? parsed : undefined;
}

function extractOwnerIslandIdHeader(c: {
  req: {
    header: (name: string) => string | undefined;
  };
}): number | undefined {
  return parsePositiveIslandId(c.req.header("x-owner-island-id"));
}

function extractDefaultIslandId(c: {
  req: {
    header: (name: string) => string | undefined;
    query: (name: string) => string | undefined;
  };
}): number {
  return (
    parsePositiveIslandId(c.req.header("x-owner-island-id")) ??
    parsePositiveIslandId(c.req.header("x-default-island-id")) ??
    parsePositiveIslandId(c.req.query("defaultId")) ??
    0
  );
}

function toOwnerIsland(
  hako: Hakojima,
  island: Island,
  rank: number,
  isAdmin = false,
) {
  const { password: _password, ...safeIsland } = island;
  const lands = camouflageLands(island.lands, {
    isOwner: true,
    isAdmin,
    viewerIslandId: island.id,
    islandId: island.id,
  });
  const fogActive = lands.some((col) => col.some((cell) => cell.fog));
  // Perl hako-map.cgi:389-407: 自動整地・自動地ならしは偽装前の地形を調べる。
  // 霧で「平地」に変えて送るマスのうち対象になるもの (荒地 lv<=1 と迷彩いのら) は座標だけ別に渡す
  const foggedWaste = lands.flatMap((col, x) =>
    col.flatMap((cell, y) => {
      if (!cell.fog) return [];
      const raw = island.lands[x][y];
      const isTarget =
        raw.kind === LandKind.Monster
          ? monsterSpec(raw.value).kind === 26
          : raw.kind === LandKind.Waste && raw.value <= 1;
      return isTarget ? [{ x, y }] : [];
    }),
  );
  const solarWindActive = getSolarWindForecast(
    hako.islandTurn,
    hako.spaceMap.solarWindTurn,
  ).active;
  const metrics = computeIslandMetrics(island, hako.spaceMap);
  const missileK = computeMissileK(island, hako);
  const yousyoku = countYousyoku(island);
  const visibleBbs = maskBbsForViewer(
    island.bbs,
    island,
    {
      isOwner: true,
      isAdmin,
      viewerIslandId: island.id,
      viewerAlly: island.ally,
    },
    hako,
  );
  return {
    ...safeIsland,
    bbs: visibleBbs,
    lands,
    // Perl hako-map.cgi:2746-2751 (ugMap): 地上に土管が無い地下は表示しない
    // 番号の小さい順に並べる
    underground: island.underground
      .flatMap((slot, idx) =>
        island.lands[slot.x]?.[slot.y]?.kind === LandKind.Dokan
          ? [{ ...slot, no: undergroundSlotNo(idx) }]
          : [],
      )
      .reverse(),
    fogActive,
    foggedWaste,
    solarWindActive,
    rank,
    ...metrics,
    missileK,
    yousyoku,
    profile: getPublicProfile(hako, island.id),
  };
}

function isBattleFieldIsland(island: Island): boolean {
  return island.isBattleField || island.id > 90;
}

type ExtendedOwnerProfile = OwnerProfile & { icq?: string };
type ExtendedAccessLogEntry = AccessLogStats["recent"][number] & {
  host?: string;
  ua?: string;
};
type ExtendedAccessLogStats = AccessLogStats & {
  byHost?: Record<string, number>;
  recent: ExtendedAccessLogEntry[];
};

const OUT_OF_RANGE_MONSTER_POINTS = 20;
// Perl ranking.cgi:87-92, 643-652 / init-game.cgi:622-625 準拠:
// 予備枠2つを除外した14要素とし SHIP_RANKING_POINTS (0..13) と1対1で一致させる
const SHIP_RANKING_NAMES: readonly string[] = [
  "海賊船",
  "海獣掃討艇",
  "イージス艦",
  "海底探査船",
  "幽霊船",
  "宝船",
  "小型漁船",
  "中型漁船",
  "大型漁船",
  "翼竜",
  "流氷",
  "夫婦岩",
  "豪華客船",
  "海風船",
];
const LBBS_ORDER_BITS: readonly number[] = [4, 5, 7, 11, 3, 8, 6, 9, 10];
const EXTERNAL_CSS_URL_REGEX = /^https?:\/\/[^\s<>"']+\.css(?:\?[^\s<>"']*)?$/i;

function formatOrderMarks(orderFlags: number): string {
  return LBBS_ORDER_BITS.map((bit) =>
    (orderFlags & (1 << bit)) !== 0 ? "■" : "□",
  ).join("");
}

function sanitizeProfileCss(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (EXTERNAL_CSS_URL_REGEX.test(trimmed)) {
    return sanitizeSafeUrl(trimmed);
  }
  return sanitizeCustomCss(trimmed);
}

function formatAnalyzerResponse(
  rawStats: AccessLogStats,
  authenticated: boolean,
) {
  const stats = rawStats as ExtendedAccessLogStats;
  const byDate = stats.byDate ?? {};
  const byHour = stats.byHour ?? {};
  const byHost = stats.byHost ?? {};
  const byUa = stats.byUa ?? {};
  // Perl analyzer.cgi:40, 98: 未認証時は強制非表示、認証時も $referer_hide 既定で非表示
  const refererHide = !authenticated || settings.refererHide;
  if (!authenticated) {
    return {
      total: stats.total,
      byCategory: stats.byCategory,
      byDate,
      byDay: byDate,
      byHour,
      byUa,
      byHost: {},
      byIp: {},
      byReferer: {},
      byIsland: {},
      recent: [],
      authenticated: false,
      refererHide: true,
    };
  }
  return {
    ...stats,
    byDate,
    byDay: byDate,
    byHour,
    byHost,
    byReferer: refererHide ? {} : (stats.byReferer ?? {}),
    recent: stats.recent.map((entry) => {
      const { referer, ...rest } = entry;
      return {
        ...rest,
        ...(!refererHide && referer ? { referer } : {}),
        ...(entry.userAgent ? { ua: entry.userAgent } : {}),
      };
    }),
    authenticated: true,
    refererHide,
  };
}

/**
 * 宇宙資産の点数。Perl (hako-turn.cgi:9112-9127, hako-map.cgi:914-943) が表示するのは今の宇宙の点数ではなく、
 * ターンの開始時と終了時に数えて足した点 ($island->{'spa'})。太陽風の間に数えた回は衛星を含まない。
 */
function getSpaceAssetScore(hako: Hakojima, island: Island): number {
  return isQhakoRuleset()
    ? island.spa
    : computeSpaceAssetScore(hako, island.id);
}

/** ターン末に保存した上位5島の ID ("ID,点数,…")。Perl は人口順に並べ直す前の順で同点の順位を決める。 */
function getSavedSpaceTopIds(hako: Hakojima): number[] {
  return String((hako.spaceMap as SpaceSubmapState).space ?? "")
    .split(",")
    .filter((_, i) => i % 2 === 0)
    .map(Number);
}

function computeSpaceAssetScore(hako: Hakojima, islandId: number): number {
  let score = 0;
  const space = hako.spaceMap;
  if (!space?.grid) return 0;
  for (let x = 0; x < space.size; x++) {
    for (let y = 0; y < space.size; y++) {
      const cell = space.grid[x]?.[y];
      if (!cell || cell.nation !== islandId) continue;
      switch (cell.kind) {
        case LandKind.SpaceCity:
          score += cell.value + 20;
          break;
        case LandKind.SpaceUnit:
          score += 20;
          break;
        case LandKind.SpaceFarm:
        case LandKind.SpaceFactory:
          score += cell.value * 5;
          break;
        case LandKind.SpaceSatellite:
          score += (cell.value2 ?? 100) * 2;
          break;
        case LandKind.SpaceBase:
          score += 150;
          break;
        case LandKind.SpaceDefence:
          score += 120;
          break;
        default:
          break;
      }
    }
  }
  return score;
}

const FORBIDDEN_BF_NAME_REGEX = /[,?()<>$\\]|^無人$|^匿名$/;

const MONSTER_SPECIAL_LABELS: readonly string[] = [
  "特になし",
  "足が速い(最大2歩あるく)",
  "足がとても速い(最大何歩あるくか不明)",
  "奇数ターンは硬化",
  "偶数ターンは硬化",
  "常に硬化だが２５％であたる",
  "命令処理より先に移動(0-1歩)",
  "命令処理より先に移動(最大何歩あるくか不明)",
  "周囲１へクスに霧を出す",
  "回復する（毎ターンMAX）",
];

export type CommunityWithSecurityChecks = Hakojima["community"] & {
  securityChecks?: {
    checkID?: boolean;
    checkImg?: boolean;
    linkCheck?: boolean;
    allowedReferers?: string[];
    defaultImageDir?: string;
    freePassIds?: number[];
  };
};

export { cutColumnEuc, sanitizeControlText, sanitizeMultilineControlText };

export function isHotlinkExemptPath(reqPath: string): boolean {
  if (reqPath.startsWith("/api/maintenance")) return true;
  if (reqPath === "/api/ocean" || reqPath === "/api/space") return true;
  return /^\/api\/island\/\d+(?:\/(?:visit|login))?$/.test(reqPath);
}

// Perl で hako-main.cgi を通らない画面 (ranking / history / lbbslist / monsterlist /
// profile / analyzer.cgi) は mente_lock を見ないので、メンテナンス中も一般の人が使える。
// 読み取りだけを通し、書き込みは止めたままにする
const MAINTENANCE_PUBLIC_REQUESTS: readonly RegExp[] = [
  /^GET \/api\/(?:islands\/names|ranking|stats|monsters|analyzer)$/,
  /^GET \/api\/profiles(?:\/\d+)?$/,
  /^POST \/api\/(?:history\/logs|lbbs|analyzer)$/,
  /^POST \/api\/profiles\/\d+\/get$/,
];

function isAllowedDuringMaintenance(method: string, reqPath: string): boolean {
  if (reqPath === "/api/view-info") return true;
  return (
    isQhakoRuleset() &&
    MAINTENANCE_PUBLIC_REQUESTS.some((re) => re.test(`${method} ${reqPath}`))
  );
}

/** メンテナンス中に応答したことを画面へ知らせる */
const MAINTENANCE_HEADER = "X-Maintenance";

function getRequestSelfOrigin(c: Context): string | undefined {
  const originHeader = c.req.header("origin")?.trim();
  const forwardedProto = c.req
    .header("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  const host =
    c.req.header("x-forwarded-host")?.split(",")[0]?.trim() ||
    c.req.header("host")?.trim();
  try {
    const reqUrl = new URL(c.req.url);
    const proto = forwardedProto || reqUrl.protocol.replace(/:$/, "");
    const effectiveHost = host || reqUrl.host;
    if (effectiveHost) {
      return `${proto}://${effectiveHost}`;
    }
  } catch {
    // ignore malformed URL
  }
  if (originHeader && originHeader !== "null") {
    return originHeader;
  }
  return undefined;
}

export function checkHotlink(
  referer: string | undefined,
  allowedOrigins: readonly string[],
  selfOrigin?: string,
): boolean {
  if (!referer) return false;
  const nonEmptyAllowed = allowedOrigins.filter((origin) => origin !== "");
  if (nonEmptyAllowed.some((origin) => referer.startsWith(origin))) {
    return true;
  }
  if (selfOrigin && selfOrigin !== "") {
    const normalizedSelf = selfOrigin.endsWith("/")
      ? selfOrigin.slice(0, -1)
      : selfOrigin;
    if (
      referer === normalizedSelf ||
      referer.startsWith(`${normalizedSelf}/`)
    ) {
      return true;
    }
  }
  return false;
}

function resolveSecurityChecks(hako: Hakojima): {
  checkID: boolean;
  checkImg: boolean;
  linkCheck: boolean;
  allowedReferers: readonly string[];
  defaultImageDir: string;
  freePassIds: readonly number[];
} {
  const secChecks = (hako.community as CommunityWithSecurityChecks)
    .securityChecks;
  return {
    checkID: secChecks?.checkID ?? Boolean(settings.checkID),
    checkImg: secChecks?.checkImg ?? Boolean(settings.checkImg),
    linkCheck: secChecks?.linkCheck ?? Boolean(settings.linkCheck),
    allowedReferers:
      secChecks?.allowedReferers ?? settings.allowedReferers ?? [],
    defaultImageDir:
      secChecks?.defaultImageDir ?? settings.defaultImageDir ?? "/img",
    freePassIds: secChecks?.freePassIds ?? settings.freePassIds ?? [],
  };
}

/**
 * Perl hako-main.cgi:178-186:
 * `@freepass` の各要素がクライアント保持ID (`$defaultID`) または `$HcurrentID` に一致した回数を数え、
 * `$free == 2` のときのみ重複管理・ローカル画像チェック（`$checkID` / `$checkImg`）を免除する。
 */
export function isFreePassExempt(
  targetIslandId: number | undefined,
  ownerIslandId: number | undefined,
  freePassIds: readonly number[] = [],
): boolean {
  if (targetIslandId === undefined || freePassIds.length === 0) {
    return false;
  }
  const hasOwnerId = ownerIslandId !== undefined && ownerIslandId > 0;
  let free = 0;
  for (const fid of freePassIds) {
    if (fid === targetIslandId || (hasOwnerId && fid === ownerIslandId)) {
      free += 1;
    }
  }
  return free === 2;
}

export function checkOwnerIdGuard(
  targetIslandId: number,
  ownerIslandId: number | undefined,
  isMaster: boolean,
  freePassIds: readonly number[] = [],
): boolean {
  if (isMaster) return true;
  if (!ownerIslandId || ownerIslandId <= 0) return true;
  if (targetIslandId === ownerIslandId) return true;
  if (isFreePassExempt(targetIslandId, ownerIslandId, freePassIds)) {
    return true;
  }
  return false;
}

export function checkLocalImageGuard(
  imgLine: string | undefined,
  defaultImageDir = "/img",
  islandId?: number,
  freePassIds: readonly number[] = [],
  ownerIslandId?: number,
): boolean {
  if (isFreePassExempt(islandId, ownerIslandId, freePassIds)) {
    return true;
  }
  const trimmed = (imgLine ?? "").trim();
  if (!trimmed || trimmed === defaultImageDir) return false;
  return true;
}

async function verifyAdminPassword(password: string): Promise<boolean> {
  return (
    (await verifyMasterPassword(password)) ||
    (await verifySpecialPassword(password))
  );
}

function isValidEditLandKind(kind: number): boolean {
  return (
    (kind >= 0 && kind <= 51) ||
    (kind >= 101 && kind <= 104) ||
    (kind >= 107 && kind <= 116)
  );
}

// Perl hako-make.cgi:1301-1357 landCheck
export function checkEditLandValue(kind: number, value: number): boolean {
  if (!isValidEditLandKind(kind) || value < 0) return false;
  switch (kind) {
    case LandKind.Sea:
    case LandKind.Waste:
    case LandKind.Defence:
    case LandKind.Mountain:
    case LandKind.Oil:
    case LandKind.Monument:
    case LandKind.Slum:
    case LandKind.Tower:
      return value <= 200;
    case LandKind.Plains:
      return value === 0;
    case LandKind.Town:
    case LandKind.Forest:
      return value >= 1 && value <= 200;
    case LandKind.Farm:
      return value >= 10 && value <= 50;
    case LandKind.Factory:
      return value >= 30 && value <= 100;
    case LandKind.Base:
    case LandKind.Sbase:
      return value <= settings.maxExpPoint;
    case LandKind.Monster:
    case LandKind.Haribote:
      return value <= 3199;
    case LandKind.Osen:
      return value <= 9;
    case LandKind.Seisei:
      return value <= 30;
    case LandKind.Bank:
      return value <= 100;
    case LandKind.Trump:
      return value <= 14;
    default:
      if (kind >= LandKind.Pirate) {
        return value <= 59999;
      }
      return value <= 200;
  }
}

// Perl hako-make.cgi:1991-1997 (timeToString): 年と秒は出さない
function formatJstScheduleTime(epochSec: number): string {
  const d = new Date((epochSec + 9 * 3600) * 1000);
  const text = `${d.getUTCMonth() + 1}月 ${d.getUTCDate()}日 ${d.getUTCHours()}時 ${d.getUTCMinutes()}分`;
  return isQhakoRuleset()
    ? text
    : `${d.getUTCFullYear()}年 ${text} ${d.getUTCSeconds()}秒`;
}

// Perl hako-make.cgi:1748-1795 トーナメント更新時間早見表 (ALIST)
function _buildTournamentSchedule(hako: Hakojima): {
  rows: Array<{
    turn: number;
    islandCount: number;
    phase: string;
    time: string;
  }>;
  alistText: string;
} {
  const yosenTurn = settings.yosenTurn ?? TOURNAMENT_QUALIFYING_TURN;
  const developeTurn = TOURNAMENT_DEVELOP_TURNS;
  let fightTurn = TOURNAMENT_FIGHT_TURNS;
  const finalTurn = TOURNAMENT_FINAL_TURNS;
  const fightMem = TOURNAMENT_QUALIFYING_MAX;
  const tmTime1 = TOURNAMENT_TIME_QUALIFYING;
  const tmTime2 = TOURNAMENT_TIME_DEVELOP;
  const tmTime3 = TOURNAMENT_TIME_FIGHT;
  const interTime = TOURNAMENT_INTER_TIME;
  const interTime2 = TOURNAMENT_INTER_TIME_2;
  const extSettings = settings as unknown as {
    consolationMatch?: number | boolean;
  };
  const consolationMatch =
    extSettings.consolationMatch === undefined
      ? true
      : Boolean(extSettings.consolationMatch);

  let turn = Math.max(1, hako.islandTurn);
  let lastTimeSec = Math.floor((hako.islandLastTime || Date.now()) / 1000);
  // Perl hako-make.cgi:1749 ($HislandNumber): 実際の進行と同じく Battle Field も1島と数える
  let islandNumber = isQhakoRuleset()
    ? hako.islands.length
    : hako.islands.filter((i) => !isBattleFieldIsland(i)).length;
  if (islandNumber <= 1) {
    return { rows: [], alistText: "" };
  }
  let fturn = 0;
  if (islandNumber <= 2) fightTurn = finalTurn;
  while (turn >= yosenTurn + developeTurn + fightTurn + fturn) {
    fturn += developeTurn + fightTurn;
  }
  const tournamentState = hako.community?.tournament;
  const currentPhase = tournamentState?.phase ?? "idle";
  let fightMode =
    currentPhase === "develop"
      ? 2
      : currentPhase === "battle" ||
          currentPhase === "final" ||
          currentPhase === "repechage" ||
          currentPhase === "finished"
        ? 3
        : 1;
  let turnCount = Math.max(0, Math.trunc(tournamentState?.turnCount ?? 0));
  const rows: Array<{
    turn: number;
    islandCount: number;
    phase: string;
    time: string;
  }> = [];
  const lines = ["ターン\t島数\t進行状態\t更新時間"];
  const maxSteps = 10000;
  let steps = 0;
  while (islandNumber > 1 && steps < maxSteps) {
    steps++;
    if (turn < yosenTurn) {
      fightMode = 1;
      lastTimeSec += 3600 * tmTime1[turnCount % tmTime1.length];
      const time = formatJstScheduleTime(lastTimeSec);
      rows.push({ turn, islandCount: islandNumber, phase: "予選", time });
      lines.push(`${turn}\t${islandNumber}\t予選\t${time}`);
    } else if (turn < yosenTurn + developeTurn + fturn) {
      if (fightMode === 1 && islandNumber > fightMem) {
        islandNumber = fightMem;
      }
      fightMode = 2;
      lastTimeSec += 3600 * tmTime2[turnCount % tmTime2.length];
      if (islandNumber <= 2) fightTurn = finalTurn;
      const time = formatJstScheduleTime(lastTimeSec);
      rows.push({ turn, islandCount: islandNumber, phase: "開発", time });
      lines.push(`${turn}\t${islandNumber}\t開発\t${time}`);
    } else if (turn < yosenTurn + developeTurn + fightTurn + fturn) {
      if (fightMode !== 3) {
        turnCount = 0;
        if (islandNumber > 2) lastTimeSec += interTime;
      }
      fightMode = 3;
      lastTimeSec += 3600 * tmTime3[turnCount % tmTime3.length];
      const time = formatJstScheduleTime(lastTimeSec);
      rows.push({ turn, islandCount: islandNumber, phase: "戦闘♪", time });
      lines.push(`${turn}\t${islandNumber}\t戦闘♪\t${time}`);
    } else {
      turnCount = 0;
      if (fightMode !== 2) lastTimeSec += interTime2;
      fightMode = 2;
      lastTimeSec += 3600 * tmTime2[turnCount % tmTime2.length];
      fturn += developeTurn + fightTurn;
      islandNumber = Math.floor(islandNumber / 2 + 0.5);
      if (islandNumber > 2 && islandNumber % 2 !== 0 && consolationMatch) {
        islandNumber++;
      }
      if (islandNumber <= 2) fightTurn = finalTurn;
      if (islandNumber > 1) {
        const time = formatJstScheduleTime(lastTimeSec);
        rows.push({ turn, islandCount: islandNumber, phase: "開発", time });
        lines.push(`${turn}\t${islandNumber}\t開発\t${time}`);
      }
    }
    turnCount++;
    turn++;
  }
  return { rows, alistText: lines.join("\n") };
}

function maskSubmapBbs(
  bbs: string[],
  viewer?: {
    isAdmin?: boolean;
    viewerIslandId?: number;
    viewerAlly?: number;
  },
): string[] {
  return bbs.map((line) => {
    const parsed = parseBbsEntry(line);
    if (!parsed) return line;
    if (canViewBbsEntry(parsed, 0, viewer)) {
      return maskBbsSpeakerLine(line, parsed, viewer?.isAdmin);
    }
    const code = parsed.postType === "ally_secret" ? 2 : 1;
    return `${code}<<0>->- 極秘 -`;
  });
}

// 保存済みのログは書き換わらないので、変換結果はエントリ単位で使い回す
const apiLogCache = new WeakMap<LogData, LogData>();

function toApiLogs(entries: LogData[]): LogData[] {
  return entries.map((entry) => {
    let dto = apiLogCache.get(entry);
    if (!dto) {
      dto = { ...entry, log: sanitizeLogForApi(entry.log, entry.secret) };
      apiLogCache.set(entry, dto);
    }
    return dto;
  });
}

// 海域のシールド残り回数 (value2) は Perl のどの画面にも出ないため公開しない
function toPublicOceanGrid(grid: Land[][]): Land[][] {
  return grid.map((col) =>
    col.map(({ kind, value, nation }) => ({
      kind,
      value,
      ...(nation !== undefined ? { nation } : {}),
    })),
  );
}

// Perl hako-map.cgi:1780-1789: 不満度は3段階 (>30, >45, >100) の文言だけなので、各段階の下限値に丸めて返す
function toPublicSpaceGrid(grid: Land[][]): Land[][] {
  const roundDis = (dis = 0) =>
    dis > 100 ? 101 : dis > 45 ? 46 : dis > 30 ? 31 : 0;
  return grid.map((col) =>
    col.map(({ kind, value, value2, nation, dis }) => ({
      kind,
      value,
      // 衛星だけは value2 が画面に出る EN で、不満度は dis に入る
      ...(kind === LandKind.SpaceSatellite
        ? { value2, dis: roundDis(dis) }
        : { value2: roundDis(value2) }),
      ...(nation !== undefined ? { nation } : {}),
    })),
  );
}

function getSubmapRecentLogs(
  hako: Hakojima,
  submap: "ocean" | "space",
): ReturnType<Hakojima["logData"]["getPublicLogs"]> {
  const minTurn = hako.islandTurn - settings.topLogTurn + 1;
  // Perl hako-map.cgi:295,307,323,334, hako-main.cgi:2377-2380: 宇宙・海域の番号が付いた公開ログだけを出す
  const logId = submap === "ocean" ? OCEAN_LOG_ID : SPACE_LOG_ID;
  return toApiLogs(hako.logData.getIslandLogs(logId, false, minTurn));
}

interface SocketWithRemoteAddress {
  remoteAddress?: unknown;
}

interface IncomingWithSocket {
  socket?: SocketWithRemoteAddress;
}

interface RuntimeEnvWithRemoteAddr {
  incoming?: IncomingWithSocket;
  server?: {
    incoming?: IncomingWithSocket;
  };
  REMOTE_ADDR?: unknown;
}

function normalizeRemoteAddress(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  // Node.js デュアルスタックソケットの IPv4-mapped IPv6 (::ffff:127.0.0.1) を IPv4 形式へ正規化
  const ipv4Mapped = trimmed.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  return ipv4Mapped ? ipv4Mapped[1] : trimmed;
}

function extractRemoteAddressFromEnv(env: unknown): string | undefined {
  if (!env || typeof env !== "object") return undefined;
  const bindings = env as RuntimeEnvWithRemoteAddr;
  const socketAddr =
    bindings.server?.incoming?.socket?.remoteAddress ??
    bindings.incoming?.socket?.remoteAddress ??
    bindings.REMOTE_ADDR;
  return typeof socketAddr === "string"
    ? normalizeRemoteAddress(socketAddr)
    : undefined;
}

export function extractClientNetworkInfo(c: {
  req: { header: (name: string) => string | undefined };
  env?: unknown;
}): { clientIp?: string; clientHost?: string } {
  const cfIp = c.req.header("cf-connecting-ip")?.trim() || undefined;
  const forwardedFor = c.req.header("x-forwarded-for");
  const forwardedIp = forwardedFor
    ? forwardedFor.split(",")[0]?.trim() || undefined
    : undefined;
  const realIp = c.req.header("x-real-ip")?.trim() || undefined;
  const socketIp = extractRemoteAddressFromEnv(c.env);
  const clientIp = cfIp ?? forwardedIp ?? realIp ?? socketIp;
  const clientHost =
    c.req.header("x-remote-host")?.trim() ||
    c.req.header("x-client-host")?.trim() ||
    c.req.header("remote-host")?.trim() ||
    undefined;
  return { clientIp, clientHost };
}

async function handleSubmapBbsPost(
  hako: Hakojima,
  repo: GameRepository,
  submap: "ocean" | "space",
  body: z.infer<typeof submapBbsSchema>,
  clientInfo?: { clientIp?: string; clientHost?: string },
): Promise<
  | { ok: true; bbs: string[] }
  | { ok: false; status: 400 | 403; errCode: ErrorCode }
> {
  if (settings.useLbbs === 0) {
    return { ok: false, status: 403, errCode: "BBS_DISABLED" };
  }
  const postType = body.postType ?? "public";
  const rawName = postType === "anon" && !body.name.trim() ? "匿名" : body.name;
  const cleanName = sanitizeControlText(rawName).trim();
  const cleanMsg = cutColumnEuc(sanitizeControlText(body.message).trim(), 100);
  if (!cleanName || !cleanMsg) {
    return { ok: false, status: 400, errCode: "BBS_EMPTY" };
  }
  if (postType === "anon" && settings.lbbsAnon === 0) {
    return { ok: false, status: 400, errCode: "BBS_DISABLED" };
  }
  const inputPass = body.password ?? "";
  const foreignerId = body.foreignerId ?? body.islandId;
  // Perl hako-io.cgi:135-150 (checkPasslocalbbs): 3:管理人, 2:GUEST, 1:島名, 0:不一致
  const passCheck = await checkPassLocalBbs(hako, foreignerId, inputPass);
  const isMaster = passCheck === 3;
  const { host: clientHostMeta, addrSuffix } = resolveBbsClientAddr(
    clientInfo?.clientIp,
    clientInfo?.clientHost,
  );
  let verifiedForeignerId: number | undefined;
  let speaker = "";
  if (postType === "anon") {
    speaker = clientHostMeta ? `匿名(${clientHostMeta})` : "匿名";
  } else if (passCheck === 3) {
    speaker = `管理人${addrSuffix}`;
  } else if (passCheck === 2) {
    speaker = `GUEST${addrSuffix}`;
  } else if (foreignerId !== undefined) {
    if (passCheck !== 1) {
      return { ok: false, status: 403, errCode: "PASSWORD_INVALID" };
    }
    verifiedForeignerId = foreignerId;
    const fIsl = getIsland(hako, foreignerId);
    if (fIsl) {
      speaker = `${fIsl.name.replace(/[<>]/g, "")}${addrSuffix},${fIsl.id}`;
    }
  } else if (
    body.mode === "foreigner" ||
    body.mode === "owner" ||
    postType === "secret" ||
    postType === "ally_secret" ||
    settings.lbbsAuth !== 0 ||
    inputPass !== ""
  ) {
    return { ok: false, status: 403, errCode: "PASSWORD_INVALID" };
  } else {
    speaker = addrSuffix;
  }
  const secretCode =
    postType === "secret"
      ? 1
      : postType === "ally_secret"
        ? 2
        : postType === "anon"
          ? 3
          : 0;
  // Perl hako-map.cgi:585-634: 海域・宇宙の記帳は管理人でも島主の扱い (1) にしない
  const ownerFlag = 0;
  const safeName = escapeBbsName(cleanName.slice(0, 32));
  const safeMsg = cleanMsg.slice(0, 200);
  const map = submap === "ocean" ? hako.oceanMap : hako.spaceMap;
  map.bbs.unshift(
    `${secretCode}<${speaker}<${ownerFlag}>${hako.islandTurn}：${safeName}>${safeMsg}`,
  );
  map.bbs = map.bbs.slice(0, settings.lbbsMax);
  repo.saveSubmaps(hako);
  const viewerAlly =
    verifiedForeignerId !== undefined
      ? getIsland(hako, verifiedForeignerId)?.ally
      : undefined;
  return {
    ok: true,
    bbs: maskSubmapBbs(map.bbs, {
      isAdmin: isMaster,
      viewerIslandId: verifiedForeignerId,
      viewerAlly,
    }),
  };
}

async function handleSubmapBbsDelete(
  hako: Hakojima,
  repo: GameRepository,
  submap: "ocean" | "space",
  body: z.infer<typeof submapDeleteBbsSchema>,
): Promise<
  | { ok: true; bbs: string[] }
  | { ok: false; status: 400 | 403; errCode: ErrorCode }
> {
  const map = submap === "ocean" ? hako.oceanMap : hako.spaceMap;
  if (body.index < 0 || body.index >= map.bbs.length) {
    return { ok: false, status: 400, errCode: "INVALID_COMMAND" };
  }
  const isMaster = await verifyMasterPassword(body.password);
  const foreignerId = body.foreignerId ?? body.islandId;
  let verifiedForeignerId: number | undefined;
  if (!isMaster) {
    if (foreignerId === undefined) {
      return { ok: false, status: 403, errCode: "PASSWORD_INVALID" };
    }
    try {
      await authIsland(hako, foreignerId, body.password);
      verifiedForeignerId = foreignerId;
    } catch {
      return { ok: false, status: 403, errCode: "PASSWORD_INVALID" };
    }
    const parsed = parseBbsEntry(map.bbs[body.index] ?? "");
    if (!parsed || parsed.speakerIslandId !== verifiedForeignerId) {
      return { ok: false, status: 403, errCode: "FORBIDDEN" };
    }
  }
  map.bbs.splice(body.index, 1);
  while (map.bbs.length < settings.lbbsMax) {
    map.bbs.push("0>>");
  }
  repo.saveSubmaps(hako);
  const viewerAlly =
    verifiedForeignerId !== undefined
      ? getIsland(hako, verifiedForeignerId)?.ally
      : undefined;
  return {
    ok: true,
    bbs: maskSubmapBbs(map.bbs, {
      isAdmin: isMaster,
      viewerIslandId: verifiedForeignerId,
      viewerAlly,
    }),
  };
}

async function hasMasterBypassOnMaintenance(c: Context): Promise<boolean> {
  const headerPw = c.req.header("x-master-password");
  if (headerPw && (await verifyMasterPassword(headerPw))) {
    return true;
  }
  const queryPw = c.req.query("masterPassword");
  if (queryPw && (await verifyMasterPassword(queryPw))) {
    return true;
  }
  const contentType = c.req.header("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      const cloned = (await c.req.raw.clone().json()) as {
        masterPassword?: unknown;
        password?: unknown;
      };
      if (
        typeof cloned?.masterPassword === "string" &&
        cloned.masterPassword.length > 0 &&
        (await verifyMasterPassword(cloned.masterPassword))
      ) {
        return true;
      }
      if (
        typeof cloned?.password === "string" &&
        cloned.password.length > 0 &&
        (await verifyMasterPassword(cloned.password))
      ) {
        return true;
      }
    } catch {
      // ignore malformed JSON
    }
  }
  return false;
}

export const PITR_MAX_RETENTION_DAYS = 30;
export const PITR_MAX_RETENTION_MS =
  PITR_MAX_RETENTION_DAYS * 24 * 60 * 60 * 1000;
export const PITR_RESTART_HEADER = "x-hako-pitr-restart";

export interface PitrStatus {
  supported: boolean;
  available: boolean;
  maxRetentionDays: number;
  currentBookmark: string | null;
  unavailableReason?: string;
}

export interface PitrRestoreResult {
  restoredBookmark: string;
  undoBookmark: string;
  requiresRestart?: boolean;
}

export interface PitrController {
  getStatus(): Promise<PitrStatus>;
  getCurrentBookmark(): Promise<string>;
  getBookmarkForTime(timestampMs: number): Promise<string>;
  restoreBookmark(bookmark: string): Promise<PitrRestoreResult>;
}

export interface ApiRoutesOptions {
  /**
   * ターン進行時にバックアップスロットへ自動バックアップを行うか。
   * Cloudflare Workers (Durable Objects SQLite PITR 環境) では false を指定し、
   * ユーザーによる手動バックアップのみ許可する。デフォルトは true。
   */
  autoBackupOnTurn?: boolean;
  /**
   * Cloudflare Durable Objects SQLite Point-in-Time Recovery (PITR) コントローラ。
   */
  pitr?: PitrController;
  /**
   * プロセスの累計 CPU 時間 (マイクロ秒)。計測できない環境 (Cloudflare Workers) では省略し、
   * その場合は CPU 時間を返さない。
   */
  cpuUsage?: () => { user: number; system: number };
}

/** リクエスト1件の CPU 時間「user;system」(秒)。Perl hako-main.cgi:2534-2551 の表示用 */
const CPU_TIME_HEADER = "X-Cpu-Time";

export function validatePitrTimestampMs(
  timestampMs: number,
  nowMs = Date.now(),
  maxRetentionDays = PITR_MAX_RETENTION_DAYS,
): "PITR_INVALID_TIMESTAMP" | "PITR_TIMESTAMP_OUT_OF_RANGE" | null {
  if (!Number.isFinite(timestampMs) || timestampMs < 0 || timestampMs > nowMs) {
    return "PITR_INVALID_TIMESTAMP";
  }
  const minAllowedMs = nowMs - maxRetentionDays * 24 * 60 * 60 * 1000;
  if (timestampMs < minAllowedMs) {
    return "PITR_TIMESTAMP_OUT_OF_RANGE";
  }
  return null;
}

function isPitrUnavailableError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const text = `${err.name} ${err.message}`.toLowerCase();
  return (
    text.includes("notsupported") ||
    text.includes("not supported") ||
    text.includes("unimplemented") ||
    text.includes("not implemented") ||
    text.includes("local development")
  );
}

// ターン処理判定およびバックアップターン処理
function maybeAdvanceTurn(
  hako: Hakojima,
  repo: GameRepository,
  autoBackupOnTurn: boolean,
): void {
  if (checkAndAdvanceTurn(hako)) {
    repo.saveAll(hako);
    // バックアップターンであれば自動バックアップを作成（Cloudflare Workers では無効）
    if (
      autoBackupOnTurn &&
      settings.backupTurn > 0 &&
      hako.islandTurn % settings.backupTurn === 0
    ) {
      repo.createBackup(hako, settings.backupTimes);
    }
  }
}

export function createApiRoutes(
  hako: Hakojima,
  repo: GameRepository,
  options?: ApiRoutesOptions,
) {
  const autoBackupOnTurn = options?.autoBackupOnTurn ?? true;
  const pitr = options?.pitr;
  // DB復元済みの設定オーバーライドを適用
  applyPersistedGameSettings(hako);

  return (
    new Hono()
      .basePath("/api")
      // ページ下部の管理者名・連絡先。Perl の tempFooter はメンテナンス中も出るので、
      // 下のロック判定・アクセス記録・ターン更新より前で返す
      .get("/site-info", (c) =>
        c.json(
          {
            adminName: settings.adminName?.trim() ?? "",
            adminEmail: settings.adminEmail?.trim() ?? "",
            ruleset: settings.ruleset,
          },
          200,
        ),
      )
      .use("*", async (c, next) => {
        const cpuUsage = options?.cpuUsage;
        if (!cpuUsage || !isQhakoRuleset() || !settings.performance) {
          return next();
        }
        const start = cpuUsage();
        await next();
        const end = cpuUsage();
        const seconds = (us: number) => (us / 1_000_000).toFixed(3);
        c.header(
          CPU_TIME_HEADER,
          `${seconds(end.user - start.user)};${seconds(end.system - start.system)}`,
        );
      })
      .use("*", async (c, next) => {
        const reqPath = c.req.path;
        const referer = c.req.header("referer") ?? undefined;
        const secChecks = resolveSecurityChecks(hako);

        // Perl hako-main.cgi:128-148: linkCheck / maintenanceLock 拒否時は axeslog() を実行せず即終了
        if (
          secChecks.linkCheck &&
          !isHotlinkExemptPath(reqPath) &&
          !checkHotlink(
            referer,
            secChecks.allowedReferers,
            getRequestSelfOrigin(c),
          )
        ) {
          return c.json(apiErr("FORBIDDEN"), 403);
        }

        if (
          hako.community.maintenanceLock &&
          !reqPath.startsWith("/api/maintenance")
        ) {
          if (
            !isAllowedDuringMaintenance(c.req.method, reqPath) &&
            !(await hasMasterBypassOnMaintenance(c))
          ) {
            return c.json(apiErr("MAINTENANCE"), 503);
          }
          c.header(MAINTENANCE_HEADER, "1");
        }

        const { clientIp: ip, clientHost } = extractClientNetworkInfo(c);
        const userAgent = c.req.header("user-agent") ?? undefined;
        // Perl hako-io.cgi:191-196 (axeslog): クライアント側ホスト名（REMOTE_HOST）を優先し、
        // 空の場合はクライアントIP（直接接続時はソケット REMOTE_ADDR）にフォールバック。
        // サーバー自身の HTTP Host / X-Forwarded-Host は使用しない。
        const rawHost = clientHost || ip || undefined;
        // Perl hako-main.cgi:1855-1857 / hako-io.cgi:209-215 (axeslog):
        // OWNISLANDID 相当の x-owner-island-id を最優先し、未設定時は選択島ID/クエリへフォールバック
        const defaultIslandId =
          parsePositiveIslandId(c.req.header("x-owner-island-id")) ??
          parsePositiveIslandId(c.req.header("x-default-island-id")) ??
          parsePositiveIslandId(c.req.header("x-viewer-island-id")) ??
          parsePositiveIslandId(c.req.query("defaultId")) ??
          parsePositiveIslandId(c.req.query("viewerIslandId"));
        const prevTotal = hako.community.accessStats.total;
        recordAccessStat(hako, reqPath, {
          method: c.req.method,
          ip,
          host: rawHost,
          userAgent,
          referer,
          defaultIslandId,
        });
        if (hako.community.accessStats.total > prevTotal) {
          const extStats = hako.community.accessStats as ExtendedAccessLogStats;
          if (userAgent && extStats.recent[0]) {
            extStats.recent[0].ua = extStats.recent[0].userAgent;
          }
          repo.saveCommunity(hako);
        }
        if (
          !hako.community.maintenanceLock &&
          !reqPath.startsWith("/api/maintenance") &&
          !reqPath.startsWith("/api/debug")
        ) {
          maybeAdvanceTurn(hako, repo, autoBackupOnTurn);
        }
        await next();
      })
      // トップページ・島一覧・ログ・履歴
      .get("/islands", (c) => {
        return c.json(getSummary(hako), 200);
      })
      // トップページを開けないメンテナンス中に、順位表・歴史・掲示板一覧などが使う値
      .get("/view-info", (c) => {
        const {
          settings: viewSettings,
          islandTurn,
          islands,
        } = getSummary(hako);
        return c.json(
          {
            settings: viewSettings,
            islandTurn,
            islands: islands.map((i) => ({
              id: i.id,
              name: i.name,
              comment: i.comment,
              orderFlags: i.orderFlags,
            })),
            // Perl history.cgi:674-717: 陣営の履歴
            campShareHistory:
              settings.allyFlg !== 0 && !isTournamentMode(hako)
                ? hako.community.campShareHistory
                : [],
          },
          200,
        );
      })
      .get("/islands/names", (c) => {
        return c.json(getIslandNames(hako), 200);
      })
      .get("/commands", (c) => {
        const effective: Record<string, CommandDef> = {};
        for (const [k, def] of Object.entries(coms.coms) as Array<
          [string, CommandDef]
        >) {
          // Perl init-game.cgi 非存在の独自拡張コマンドは標準コマンドリストから除外
          if (def.hakojsExt) continue;
          // Perl hako-map.cgi:38-42 ($Hbuycommand): disableBuyCommand 時は資源購入系コマンドを除外
          if (
            settings.disableBuyCommand &&
            (def.id === coms.coms.buyOre.id ||
              def.id === coms.coms.buyOil.id ||
              def.id === coms.coms.buyWeapon.id)
          ) {
            continue;
          }
          effective[k] = {
            ...def,
            cost: coms.getEffectiveCommandCost(def, hako),
          };
        }
        return c.json(effective, 200);
      })
      .get("/logs", (c) => {
        const minTurn = hako.islandTurn - settings.topLogTurn + 1;
        return c.json(toApiLogs(hako.logData.getPublicLogs(minTurn)), 200);
      })
      .get("/history", (c) => {
        return c.json(hako.history, 200);
      })
      // 共通海域・宇宙・育成怪獣一覧
      .get("/ocean", (c) => {
        return c.json(
          {
            oceanMap: {
              ...hako.oceanMap,
              grid: toPublicOceanGrid(hako.oceanMap.grid),
              bbs: maskSubmapBbs(hako.oceanMap.bbs),
            },
            islands: getIslandNames(hako),
            turn: hako.islandTurn,
            logs: getSubmapRecentLogs(hako, "ocean"),
          },
          200,
        );
      })
      .post("/ocean/bbs", zValidator("json", submapBbsSchema), async (c) => {
        const res = await handleSubmapBbsPost(
          hako,
          repo,
          "ocean",
          c.req.valid("json"),
          extractClientNetworkInfo(c),
        );
        if (!res.ok) {
          return c.json(apiErr(res.errCode), res.status);
        }
        return c.json({ ok: true, bbs: res.bbs }, 200);
      })
      .post(
        "/ocean/bbs/delete",
        zValidator("json", submapDeleteBbsSchema),
        async (c) => {
          const res = await handleSubmapBbsDelete(
            hako,
            repo,
            "ocean",
            c.req.valid("json"),
          );
          if (!res.ok) {
            return c.json(apiErr(res.errCode), res.status);
          }
          return c.json({ ok: true, bbs: res.bbs }, 200);
        },
      )
      .get("/space", (c) => {
        const scoredIslands = hako.islands.map((i) => ({
          id: i.id,
          name: i.name,
          ally: i.ally ?? 0,
          isBattleField: i.isBattleField || i.id > 90,
          spaceScore: getSpaceAssetScore(hako, i),
        }));
        const savedIds = getSavedSpaceTopIds(hako);
        const orderOf = (id: number) =>
          savedIds.includes(id) ? savedIds.indexOf(id) : savedIds.length;
        const topIds = [...scoredIslands]
          .filter((i) => i.spaceScore > 0)
          .sort(
            (a, b) =>
              b.spaceScore - a.spaceScore || orderOf(a.id) - orderOf(b.id),
          )
          .slice(0, 5)
          .map((i) => i.id);
        // Perl hako-map.cgi:873-942: 食料の収支と6位以下の宇宙資産は出さない
        const {
          foodP: _foodP,
          foodC: _foodC,
          ...publicSpaceMap
        } = hako.spaceMap as SpaceSubmapState;
        return c.json(
          {
            spaceMap: {
              ...publicSpaceMap,
              grid: toPublicSpaceGrid(hako.spaceMap.grid),
              bbs: maskSubmapBbs(hako.spaceMap.bbs),
            },
            solarFlareTurn: hako.spaceMap.solarWindTurn,
            topIds,
            islands: scoredIslands.map(({ spaceScore, ...rest }) => ({
              ...rest,
              ...(topIds.includes(rest.id) ? { spaceScore } : {}),
            })),
            turn: hako.islandTurn,
            baseLevelUp: getEffectiveBaseLevelUp(settings, hako),
            logs: getSubmapRecentLogs(hako, "space"),
          },
          200,
        );
      })
      .post("/space/bbs", zValidator("json", submapBbsSchema), async (c) => {
        const res = await handleSubmapBbsPost(
          hako,
          repo,
          "space",
          c.req.valid("json"),
          extractClientNetworkInfo(c),
        );
        if (!res.ok) {
          return c.json(apiErr(res.errCode), res.status);
        }
        return c.json({ ok: true, bbs: res.bbs }, 200);
      })
      .post(
        "/space/bbs/delete",
        zValidator("json", submapDeleteBbsSchema),
        async (c) => {
          const res = await handleSubmapBbsDelete(
            hako,
            repo,
            "space",
            c.req.valid("json"),
          );
          if (!res.ok) {
            return c.json(apiErr(res.errCode), res.status);
          }
          return c.json({ ok: true, bbs: res.bbs }, 200);
        },
      )
      .get("/monsters", (c) => {
        const list = hako.islands
          .filter((i) => i.petMonster !== null)
          .map((i) => {
            const pm = i.petMonster as NonNullable<Island["petMonster"]> & {
              loses?: number;
              losses?: number;
              skl?: number;
            };
            const loses = pm.loses ?? pm.losses ?? 0;
            const esa = Math.max(i.esa, 0);
            const feedName =
              esa > 0 ? (settings.monsterName[esa] ?? "無") : "無";
            const baseMonsterName =
              pm.kind > 0 ? (settings.monsterName[pm.kind] ?? "") : "";
            const skl = pm.skl ?? 0;
            const growthTotal = pm.atk + pm.def + pm.spd + skl;
            const growthStage = growthTotal < 12 ? 0 : growthTotal < 25 ? 1 : 2;
            const growthStageLabel =
              growthStage === 0 ? "幼年" : growthStage === 1 ? "壮年" : "老年";
            const targetIsland =
              pm.targetId && pm.targetId > 0
                ? getIsland(hako, pm.targetId)
                : undefined;
            const stayIslandId = pm.away
              ? (targetIsland?.id ?? pm.targetId ?? i.id)
              : i.id;
            const stayIslandName = pm.away
              ? (targetIsland?.name ?? "")
              : i.name;
            const opponentId = targetIsland?.id;
            const opponentIslandName = targetIsland?.name ?? "";
            const opponentName = targetIsland?.petMonster?.name ?? "";
            const statusText = targetIsland
              ? opponentName
                ? `${stayIslandName || targetIsland.name}島で${opponentName}と戦闘中`
                : pm.away
                  ? `${targetIsland.name}島へ遠征中`
                  : `${i.name}島で${targetIsland.name}島と戦闘中`
              : pm.away
                ? "遠征中"
                : "自島";
            return {
              islandId: i.id,
              islandName: i.name,
              loses,
              esa,
              feedName,
              growthStage,
              growthStageLabel,
              stayIslandId,
              stayIslandName,
              opponentId,
              opponentIslandName,
              opponentName,
              statusText,
              monster: {
                ...toPublicPetMonster(pm),
                loses,
                losses: loses,
                lose: loses,
                esa,
                feed: esa,
                feedName,
                baseMonsterName,
                growthStage,
                growthStageLabel,
                stayIslandId,
                stayIslandName,
                opponentId,
                opponentIslandName,
                opponentName,
                statusText,
                skl,
              },
            };
          });
        return c.json({ monsters: list, turn: hako.islandTurn }, 200);
      })
      .post(
        "/island/:id/monster/profile",
        zValidator("json", monsterProfileSchema),
        async (c) => {
          const id = Number.parseInt(c.req.param("id"), 10);
          if (Number.isNaN(id)) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const island = getIsland(hako, id);
          if (!island?.petMonster) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const { password, name, imageUrl } = c.req.valid("json");
          try {
            await authIsland(hako, id, password);
          } catch {
            return c.json(apiErr("FORBIDDEN"), 403);
          }
          // Perl hako-main.cgi:1424-1429, hako-map.cgi:3370-3371:
          // 空の名前も http:// 以外の URL もそのまま保存する（使えるかは表示側で判定）
          island.petMonster.name = cutColumnEuc(
            sanitizeControlText(name).trim(),
            32,
          );
          island.petMonster.imageUrl = cutColumnEuc(
            sanitizeControlText(imageUrl).trim(),
            80,
          );
          repo.saveIslandAndHistory(hako, island);
          return c.json({ ok: true, monster: island.petMonster }, 200);
        },
      )
      // デバッグモード（ターンを進める / スナップショット出力）
      .get("/debug", (c) => {
        if (debugAdvanceTurn(hako)) {
          repo.saveAll(hako);
          if (
            autoBackupOnTurn &&
            settings.backupTurn > 0 &&
            hako.islandTurn % settings.backupTurn === 0
          ) {
            repo.createBackup(hako, settings.backupTimes);
          }
          return c.json({ ok: true }, 200);
        }
        return c.json(apiErr("DEBUG_DISABLED"), 403);
      })
      .get("/debug/data", (c) => {
        const json = getDebugSnapshotJson(hako);
        if (json) {
          return c.text(json, 200, {
            "Content-Type": "application/json; charset=utf-8",
          });
        }
        return c.json(apiErr("DEBUG_DISABLED"), 403);
      })
      // 観光モード（通常・認証観光）
      .get("/island/:id", (c) => {
        const id = Number.parseInt(c.req.param("id"), 10);
        if (Number.isNaN(id)) {
          return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
        }
        const island = getCamouflagedIsland(hako, id);
        if (!island) {
          return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
        }
        const minTurn = hako.islandTurn - settings.logMax + 1;
        const logs = toApiLogs(hako.logData.getIslandLogs(id, false, minTurn));
        return c.json({ island, turn: hako.islandTurn, logs }, 200);
      })
      .post(
        "/island/:id/visit",
        zValidator("json", authVisitSchema),
        async (c) => {
          const id = Number.parseInt(c.req.param("id"), 10);
          if (Number.isNaN(id)) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const { viewerIslandId, password } = c.req.valid("json");
          let verifiedViewerId: number | undefined;
          if (viewerIslandId !== undefined && password !== undefined) {
            try {
              await authIsland(hako, viewerIslandId, password);
              verifiedViewerId = viewerIslandId;
            } catch {
              // Perl hako-map.cgi:178-190: 閲覧者の島が消滅済み・パスワード不一致時は
              // 403 にせず $HprintID = 0; $HprintAlly = 0; として通常観光へフォールバックする
              verifiedViewerId = undefined;
            }
          }
          const island = getCamouflagedIsland(hako, id, {
            viewerIslandId: verifiedViewerId,
          });
          if (!island) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const minTurn = hako.islandTurn - settings.logMax + 1;
          const logs = toApiLogs(
            hako.logData.getIslandLogs(id, false, minTurn),
          );
          return c.json(
            {
              island,
              turn: hako.islandTurn,
              logs,
              authVerified: verifiedViewerId !== undefined,
            },
            200,
          );
        },
      )
      // 島の新規作成モード
      .post("/island/new", zValidator("json", newIslandSchema), async (c) => {
        const body = c.req.valid("json");
        if (hako.community.adminOnlyCreate) {
          const adminCandidate =
            body.masterPassword ?? c.req.header("x-master-password") ?? "";
          const isAdminAuthorized =
            (adminCandidate !== "" &&
              ((await verifyMasterPassword(adminCandidate)) ||
                (await verifySpecialPassword(adminCandidate)))) ||
            (await verifyMasterPassword(body.password)) ||
            (await verifySpecialPassword(body.password));
          if (!isAdminAuthorized) {
            return c.json(apiErr("FORBIDDEN"), 403);
          }
        }
        // トーナメント非予選フェーズ（開発・戦闘・終了）は新規島作成を拒否 (Perl hako-top.cgi:37-44)
        if (isTournamentEntryClosed(hako)) {
          return c.json(apiErr("ISLAND_FULL"), 400);
        }
        const sanitizedBody = {
          ...body,
          name: cutColumnEuc(sanitizeControlText(body.name), 32),
          ...(body.ownerName !== undefined
            ? {
                ownerName: cutColumnEuc(
                  sanitizeControlText(body.ownerName).trim(),
                  32,
                ),
              }
            : {}),
        };
        const ret = await createNewIsland(hako, sanitizedBody);
        if (ret.ok) {
          const island = getIsland(hako, ret.id);
          if (island) {
            repo.saveNewIsland(hako, island);
          }
          return c.json({ id: ret.id }, 200);
        }
        return c.json({ errCode: ret.errCode, err: ret.err }, 400);
      })
      // 開発モード（オーナーログイン）
      .post(
        "/island/:id/login",
        zValidator("json", passwordSchema),
        async (c) => {
          const id = Number.parseInt(c.req.param("id"), 10);
          if (Number.isNaN(id)) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const island = getIsland(hako, id);
          if (!island) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const { password } = c.req.valid("json");
          try {
            await authIsland(hako, id, password);
            const secChecks = resolveSecurityChecks(hako);
            const isMaster = await verifyMasterPassword(password);
            const ownId = extractOwnerIslandIdHeader(c);
            if (
              secChecks.checkID &&
              !checkOwnerIdGuard(id, ownId, isMaster, secChecks.freePassIds)
            ) {
              return c.json(apiErr("FORBIDDEN"), 403);
            }
            if (secChecks.checkImg && !isMaster) {
              const imgLine = c.req.header("x-local-image-dir");
              if (
                !checkLocalImageGuard(
                  imgLine,
                  secChecks.defaultImageDir,
                  id,
                  secChecks.freePassIds,
                  ownId,
                )
              ) {
                return c.json(apiErr("FORBIDDEN"), 403);
              }
            }
            const minTurn = hako.islandTurn - settings.logMax + 1;
            const logs = toApiLogs(
              hako.logData.getIslandLogs(id, true, minTurn),
            );
            return c.json(
              {
                island: toOwnerIsland(
                  hako,
                  island,
                  getIslandRank(hako, id),
                  isMaster,
                ),
                turn: hako.islandTurn,
                logs,
              },
              200,
            );
          } catch {
            return c.json(apiErr("FORBIDDEN"), 403);
          }
        },
      )
      // コマンドモード（取得・更新）
      .post(
        "/island/:id/command/get",
        zValidator("json", passwordSchema),
        async (c) => {
          const id = Number.parseInt(c.req.param("id"), 10);
          if (Number.isNaN(id)) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const island = getIsland(hako, id);
          if (!island) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const { password } = c.req.valid("json");
          try {
            await authIsland(hako, id, password);
            return c.json({ commands: island.commands }, 200);
          } catch {
            return c.json(apiErr("FORBIDDEN"), 403);
          }
        },
      )
      .post(
        "/island/:id/command/update",
        zValidator("json", updateCommandsSchema),
        async (c) => {
          const id = Number.parseInt(c.req.param("id"), 10);
          if (Number.isNaN(id)) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const island = getIsland(hako, id);
          if (!island) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const { password, commands } = c.req.valid("json");
          for (const cmd of commands) {
            if (!coms.isExecutableCommand(cmd.kind)) {
              return c.json(apiErr("INVALID_COMMAND"), 400);
            }
          }
          try {
            await authIsland(hako, id, password);
            const normalized = normalizeCommandArgs(commands);
            // 空き枠は資金繰りで埋める
            while (normalized.length < settings.commandMax) {
              normalized.push({
                kind: coms.coms.donothing.id,
                target: 0,
                x: 0,
                y: 0,
                arg: 0,
              });
            }
            island.commands = normalized;
            island.cmdTurn = hako.islandTurn;
            island.cmdIp = extractClientIp(c);
            island.cmdId = extractDefaultIslandId(c);
            island.cmdtime = Math.floor(Date.now() / 1000);
            repo.saveCommands(id, normalized, island);
            return c.json(
              {
                ok: true,
                cmdTurn: island.cmdTurn,
                cmdIp: island.cmdIp,
                cmdId: island.cmdId,
                cmdtime: island.cmdtime,
              },
              200,
            );
          } catch {
            return c.json(apiErr("FORBIDDEN"), 403);
          }
        },
      )
      // コメント入力モード
      .post(
        "/island/:id/comment",
        zValidator("json", commentSchema),
        async (c) => {
          const id = Number.parseInt(c.req.param("id"), 10);
          if (Number.isNaN(id)) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const island = getIsland(hako, id);
          if (!island) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const { password, comment, commentLabels } = c.req.valid("json");
          const cleanComment = cutColumnEuc(sanitizeControlText(comment), 120);
          const res = await updateIslandComment(
            hako,
            id,
            password,
            cleanComment,
          );
          if ("errCode" in res) {
            return c.json({ errCode: res.errCode, err: res.err }, 403);
          }
          if (commentLabels !== undefined) {
            island.commentLabels = commentLabels
              .map((label) => sanitizeControlText(label).trim())
              .filter((label) => label.length > 0)
              .slice(0, 5);
          }
          repo.saveIslandAndHistory(hako, island);
          return c.json(
            {
              ok: true,
              comment: island.comment,
              commentLabels: island.commentLabels,
            },
            200,
          );
        },
      )
      // 情報変更モード
      .post(
        "/island/:id/change",
        zValidator("json", changeIslandSchema),
        async (c) => {
          const id = Number.parseInt(c.req.param("id"), 10);
          if (Number.isNaN(id)) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const island = getIsland(hako, id);
          if (!island) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const rawBody = c.req.valid("json");
          const body = {
            ...rawBody,
            name: cutColumnEuc(sanitizeControlText(rawBody.name), 32),
            ...(rawBody.ownerName !== undefined
              ? {
                  ownerName: cutColumnEuc(
                    sanitizeControlText(rawBody.ownerName).trim(),
                    32,
                  ),
                }
              : {}),
          };
          const res = await changeIslandInfo(hako, { id, ...body });
          if ("errCode" in res) {
            const status = res.errCode === "PASSWORD_INVALID" ? 403 : 400;
            return c.json({ errCode: res.errCode, err: res.err }, status);
          }
          if (res.deleted) {
            repo.saveAll(hako);
            return c.json({ ok: true, deleted: true }, 200);
          }
          repo.saveIslandAndHistory(hako, island);
          return c.json({ ok: true }, 200);
        },
      )
      // ローカル掲示板モード（記帳・削除）
      .post("/island/:id/bbs", zValidator("json", postBbsSchema), async (c) => {
        const id = Number.parseInt(c.req.param("id"), 10);
        if (Number.isNaN(id)) {
          return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
        }
        if (settings.useLbbs === 0) {
          return c.json(apiErr("BBS_DISABLED"), 403);
        }
        const island = getIsland(hako, id);
        if (!island) {
          return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
        }
        const rawBody = c.req.valid("json");
        const body = {
          ...rawBody,
          name: sanitizeControlText(rawBody.name),
          message: cutColumnEuc(sanitizeControlText(rawBody.message), 100),
          ...extractClientNetworkInfo(c),
        };
        const res = await postIslandBbs(hako, id, body);
        if ("errCode" in res) {
          const status = res.errCode === "PASSWORD_INVALID" ? 403 : 400;
          return c.json({ errCode: res.errCode, err: res.err }, status);
        }
        repo.saveBbs(id, res.bbs);
        const isMaster = body.password
          ? await verifyMasterPassword(body.password)
          : false;
        let verifiedForeignerId: number | undefined;
        if (body.foreignerId !== undefined && body.password) {
          try {
            await authIsland(hako, body.foreignerId, body.password);
            verifiedForeignerId = body.foreignerId;
          } catch {
            verifiedForeignerId = undefined;
          }
        }
        const viewerIsland =
          verifiedForeignerId !== undefined
            ? getIsland(hako, verifiedForeignerId)
            : undefined;
        const visibleBbs = maskBbsForViewer(
          res.bbs,
          island,
          {
            isOwner: body.mode === "owner",
            isAdmin: isMaster,
            viewerIslandId: verifiedForeignerId,
            viewerAlly: viewerIsland?.ally,
          },
          hako,
        );
        return c.json({ ok: true, bbs: visibleBbs }, 200);
      })
      .post(
        "/island/:id/bbs/delete",
        zValidator("json", deleteBbsSchema),
        async (c) => {
          const id = Number.parseInt(c.req.param("id"), 10);
          if (Number.isNaN(id)) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const island = getIsland(hako, id);
          if (!island) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const body = c.req.valid("json");
          const res = await deleteIslandBbs(hako, id, body);
          if ("errCode" in res) {
            return c.json({ errCode: res.errCode, err: res.err }, 403);
          }
          repo.saveBbs(id, res.bbs);
          const isMaster = await verifyMasterPassword(body.password);
          let isOwner = false;
          try {
            await authIsland(hako, id, body.password);
            isOwner = true;
          } catch {
            isOwner = false;
          }
          let verifiedForeignerId: number | undefined;
          if (body.foreignerId !== undefined && body.password) {
            try {
              await authIsland(hako, body.foreignerId, body.password);
              verifiedForeignerId = body.foreignerId;
            } catch {
              verifiedForeignerId = undefined;
            }
          }
          const viewerIsland =
            verifiedForeignerId !== undefined
              ? getIsland(hako, verifiedForeignerId)
              : undefined;
          const visibleBbs = maskBbsForViewer(
            res.bbs,
            island,
            {
              isOwner,
              isAdmin: isMaster,
              viewerIslandId: verifiedForeignerId,
              viewerAlly: viewerIsland?.ally,
            },
            hako,
          );
          return c.json({ ok: true, bbs: visibleBbs }, 200);
        },
      )
      // メンテナンスモード（現役・バックアップデータ管理）
      .post(
        "/maintenance/status",
        zValidator("json", passwordSchema),
        async (c) => {
          const { password } = c.req.valid("json");
          if (!(await verifyMasterPassword(password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          const pitrStatus: PitrStatus = pitr
            ? await pitr.getStatus()
            : {
                supported: false,
                available: false,
                maxRetentionDays: PITR_MAX_RETENTION_DAYS,
                currentBookmark: null,
              };
          return c.json(
            {
              islandTurn: hako.islandTurn,
              islandLastTime: hako.islandLastTime,
              islandCount: hako.islands.length,
              maintenanceLock: hako.community.maintenanceLock,
              adminOnlyCreate: hako.community.adminOnlyCreate,
              // Perl hako-make.cgi:1123-1144: 予約中の制裁の一覧
              punishQueue: hako.community.punishQueue ?? [],
              autoBackupOnTurn,
              pitr: pitrStatus,
              backups: repo.listBackups(),
              gameSettings: {
                unitTime: settings.unitTime,
                lastTurn: settings.lastTurn,
                repeatTurn: settings.repeatTurn,
                maxIsland: settings.maxIsland,
                gameMode: settings.gameMode,
                gameModeFlags: getGameModeFlags(hako),
                exchange: getExchangeSettings(hako),
                possessThreshold: settings.possessThreshold,
                debug: settings.debug,
                topLogTurn: settings.topLogTurn,
                logMax: settings.logMax,
              },
            },
            200,
          );
        },
      )
      .post(
        "/maintenance/reset",
        zValidator("json", passwordSchema),
        async (c) => {
          const { password } = c.req.valid("json");
          if (!(await verifyMasterPassword(password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          resetWorld(hako);
          repo.saveAll(hako);
          return c.json(
            {
              ok: true,
              islandTurn: hako.islandTurn,
              islandLastTime: hako.islandLastTime,
            },
            200,
          );
        },
      )
      .post("/maintenance/time", zValidator("json", timeSchema), async (c) => {
        const { password, islandLastTime } = c.req.valid("json");
        if (!(await verifyMasterPassword(password))) {
          return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
        }
        hako.islandLastTime = islandLastTime;
        repo.saveGameState(hako);
        return c.json({ ok: true, islandLastTime: hako.islandLastTime }, 200);
      })
      .post(
        "/maintenance/backup/create",
        zValidator("json", passwordSchema),
        async (c) => {
          const { password } = c.req.valid("json");
          if (!(await verifyMasterPassword(password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          repo.createBackup(hako, settings.backupTimes);
          return c.json({ ok: true, backups: repo.listBackups() }, 200);
        },
      )
      .post(
        "/maintenance/backup/restore",
        zValidator("json", backupSlotSchema),
        async (c) => {
          const { password, slot } = c.req.valid("json");
          if (!(await verifyMasterPassword(password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          if (!repo.restoreBackup(slot, hako)) {
            return c.json(apiErr("BACKUP_NOT_FOUND"), 404);
          }
          applyPersistedGameSettings(hako);
          return c.json(
            {
              ok: true,
              islandTurn: hako.islandTurn,
              islandLastTime: hako.islandLastTime,
            },
            200,
          );
        },
      )
      .post(
        "/maintenance/backup/delete",
        zValidator("json", backupSlotSchema),
        async (c) => {
          const { password, slot } = c.req.valid("json");
          if (!(await verifyMasterPassword(password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          if (!repo.deleteBackup(slot)) {
            return c.json(apiErr("BACKUP_NOT_FOUND"), 404);
          }
          return c.json({ ok: true, backups: repo.listBackups() }, 200);
        },
      )
      .post(
        "/maintenance/pitr/bookmark",
        zValidator("json", pitrBookmarkSchema),
        async (c) => {
          const { password, timestamp } = c.req.valid("json");
          if (!(await verifyMasterPassword(password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          if (!pitr) {
            return c.json(apiErr("PITR_NOT_SUPPORTED"), 501);
          }
          if (timestamp !== undefined) {
            const validationErr = validatePitrTimestampMs(timestamp);
            if (validationErr) {
              return c.json(apiErr(validationErr), 400);
            }
          }
          try {
            const resolvedTimestamp = timestamp ?? Date.now();
            const bookmark =
              timestamp !== undefined
                ? await pitr.getBookmarkForTime(timestamp)
                : await pitr.getCurrentBookmark();
            return c.json(
              {
                ok: true,
                bookmark,
                timestamp: resolvedTimestamp,
              },
              200,
            );
          } catch (err) {
            const detail = err instanceof Error ? err.message : String(err);
            if (isPitrUnavailableError(err)) {
              return c.json({ ...apiErr("PITR_UNAVAILABLE"), detail }, 503);
            }
            return c.json({ ...apiErr("PITR_FAILED"), detail }, 400);
          }
        },
      )
      .post(
        "/maintenance/pitr/restore",
        zValidator("json", pitrRestoreSchema),
        async (c) => {
          const { password, timestamp, bookmark } = c.req.valid("json");
          if (!(await verifyMasterPassword(password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          if (!pitr) {
            return c.json(apiErr("PITR_NOT_SUPPORTED"), 501);
          }
          if (bookmark === undefined && timestamp !== undefined) {
            const validationErr = validatePitrTimestampMs(timestamp);
            if (validationErr) {
              return c.json(apiErr(validationErr), 400);
            }
          }
          try {
            const targetBookmark =
              bookmark ?? (await pitr.getBookmarkForTime(timestamp as number));
            const result = await pitr.restoreBookmark(targetBookmark);
            if (result.requiresRestart) {
              c.header(PITR_RESTART_HEADER, "1");
            }
            return c.json(
              {
                ok: true,
                restoredBookmark: result.restoredBookmark,
                undoBookmark: result.undoBookmark,
                ...(timestamp !== undefined ? { timestamp } : {}),
              },
              200,
            );
          } catch (err) {
            const detail = err instanceof Error ? err.message : String(err);
            if (isPitrUnavailableError(err)) {
              return c.json({ ...apiErr("PITR_UNAVAILABLE"), detail }, 503);
            }
            return c.json({ ...apiErr("PITR_FAILED"), detail }, 400);
          }
        },
      )
      // 資源取引所 (/exchange)
      .get("/exchange", (c) => {
        const offers = hako.community.offers.filter(
          (o) => o.sellerId !== EXCHANGE_PENALTY_SELLER_ID,
        );
        return c.json(
          {
            offers: offers.map((o) => ({
              ...o,
              expireTurn: getExchangeExpireTurn(hako, o),
            })),
            turn: hako.islandTurn,
            rates: getExchangeSettings(hako).rates,
            autoMode: getExchangeSettings(hako).autoMode,
            delTurns: getExchangeSettings(hako).delTurns,
            penaltySwitch: getExchangeSettings(hako).penaltySwitch,
          },
          200,
        );
      })
      .post(
        "/exchange/offer",
        zValidator("json", exchangeOfferSchema),
        async (c) => {
          const body = c.req.valid("json");
          try {
            await authIsland(hako, body.islandId, body.password);
          } catch {
            return c.json(apiErr("FORBIDDEN"), 403);
          }
          if (body.sellResource === body.wantResource) {
            return c.json({ err: "SAME_RESOURCE_EXCHANGE" }, 400);
          }
          for (const [amount, resource] of [
            [body.sellAmount, body.sellResource],
            [body.wantAmount, body.wantResource],
          ] as const) {
            const rate = getExchangeRate(hako, resource as ResourceKey);
            if (amount % rate !== 0) {
              return c.json({ err: `AMOUNT_MUST_BE_MULTIPLE_OF_${rate}` }, 400);
            }
          }
          try {
            const offer = createExchangeOffer(
              hako,
              body.islandId,
              body.sellResource as ResourceKey,
              body.sellAmount,
              body.wantResource as ResourceKey,
              body.wantAmount,
            );
            repo.saveCommunity(hako);
            return c.json({ ok: true, offer }, 200);
          } catch (err) {
            return c.json(
              { err: err instanceof Error ? err.message : "OFFER_FAILED" },
              400,
            );
          }
        },
      )
      .post(
        "/exchange/bid",
        zValidator("json", exchangeBidSchema),
        async (c) => {
          const body = c.req.valid("json");
          try {
            await authIsland(hako, body.islandId, body.password);
          } catch {
            return c.json(apiErr("FORBIDDEN"), 403);
          }
          const bidOffer = hako.community.offers.find(
            (o) => o.id === body.offerId,
          );
          const bidRate = getExchangeRate(
            hako,
            bidOffer?.wantResource ?? "money",
          );
          if (bidOffer && body.bidAmount % bidRate !== 0) {
            return c.json(
              { ok: false, reason: `AMOUNT_MUST_BE_MULTIPLE_OF_${bidRate}` },
              400,
            );
          }
          const res = bidExchangeOffer(
            hako,
            body.offerId,
            body.islandId,
            body.bidAmount,
          );
          if (!res.ok) {
            return c.json({ ok: false, reason: res.reason }, 400);
          }
          repo.saveCommunity(hako);
          return c.json({ ok: true, offer: res.offer }, 200);
        },
      )
      .post(
        "/exchange/settle",
        zValidator("json", exchangeActionSchema),
        async (c) => {
          const body = c.req.valid("json");
          const offer = hako.community.offers.find(
            (o) => o.id === body.offerId,
          );
          if (!offer) {
            return c.json({ ok: false, reason: "OFFER_NOT_FOUND" }, 400);
          }
          // Perl exchange.cgi: オークション途中の一般プレイヤー手動即時精算を禁止（管理人のみ許可）
          const isMaster = await verifyMasterPassword(body.password);
          if (!isMaster) {
            return c.json(apiErr("FORBIDDEN"), 403);
          }
          if (offer.bidderId <= 0) {
            return c.json({ ok: false, reason: "NO_BIDDER" }, 400);
          }
          const res = settleExchangeOffer(hako, body.offerId);
          if (res.ok) {
            const seller =
              offer.sellerId > 0
                ? hako.islands.find((i) => i.id === offer.sellerId)
                : undefined;
            const bidder = hako.islands.find((i) => i.id === offer.bidderId);
            if (seller) capAndConvertResources(seller);
            if (bidder) capAndConvertResources(bidder);
          }
          repo.saveAll(hako);
          return c.json(res, res.ok ? 200 : 400);
        },
      )
      .post(
        "/exchange/delete",
        zValidator("json", exchangeActionSchema),
        async (c) => {
          const body = c.req.valid("json");
          try {
            await authIsland(hako, body.islandId, body.password);
          } catch {
            return c.json(apiErr("FORBIDDEN"), 403);
          }
          if (!deleteExchangeOffer(hako, body.offerId, body.islandId)) {
            // 他島の取引と、もう無い取引を分ける (Perl exchange.cgi:760-774)
            const exists = hako.community.offers.some(
              (o) =>
                o.id === body.offerId &&
                o.sellerId !== EXCHANGE_PENALTY_SELLER_ID,
            );
            return exists
              ? c.json({ ok: false, reason: "NOT_OWNER" }, 403)
              : c.json({ ok: false, reason: "OFFER_NOT_FOUND" }, 404);
          }
          repo.saveCommunity(hako);
          return c.json({ ok: true }, 200);
        },
      )
      // 陣営・同盟 (/camp)
      .get("/camp", (c) => {
        const effectiveAllyFlg = isTournamentMode(hako) ? 0 : settings.allyFlg;
        const effectiveAllyDisp = isTournamentMode(hako)
          ? 0
          : settings.allyDisp;
        const enabled = effectiveAllyFlg !== 0;
        if (!enabled) {
          return c.json(
            {
              camps: [],
              shareHistory: [],
              allyFlg: effectiveAllyFlg,
              allyDisp: effectiveAllyDisp,
              enabled: false,
            },
            200,
          );
        }
        const camps = new Map<
          number,
          {
            ally: number;
            count: number;
            totalPop: number;
            totalArea: number;
            islands: Array<{
              id: number;
              name: string;
              pop: number;
              area: number;
            }>;
          }
        >();
        for (const isl of hako.islands) {
          if (isBattleFieldIsland(isl)) continue;
          const entry = camps.get(isl.ally) ?? {
            ally: isl.ally,
            count: 0,
            totalPop: 0,
            totalArea: 0,
            islands: [],
          };
          entry.count++;
          entry.totalPop += isl.pop;
          entry.totalArea += isl.area;
          entry.islands.push({
            id: isl.id,
            name: isl.name,
            pop: isl.pop,
            area: isl.area,
          });
          camps.set(isl.ally, entry);
        }
        return c.json(
          {
            camps: Array.from(camps.values()),
            shareHistory: hako.community.campShareHistory,
            allyFlg: effectiveAllyFlg,
            allyDisp: effectiveAllyDisp,
            enabled: true,
          },
          200,
        );
      })
      .post("/camp/hq", zValidator("json", campAuthSchema), async (c) => {
        if (
          isTournamentMode(hako) ||
          settings.allyFlg === 0 ||
          settings.allyDisp === 0
        ) {
          return c.json(apiErr("FORBIDDEN"), 403);
        }
        const { islandId, password } = c.req.valid("json");
        try {
          await authIsland(hako, islandId, password);
        } catch {
          return c.json(apiErr("FORBIDDEN"), 403);
        }
        const viewer = getIsland(hako, islandId);
        if (!viewer) {
          return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
        }
        // 無所属(ally <= 0)および Battle Field は作戦本部閲覧対象外
        if (viewer.ally <= 0 || isBattleFieldIsland(viewer)) {
          return c.json(
            {
              ally: viewer.ally,
              allies: [],
              bbs: [],
              allyFlg: settings.allyFlg,
              allyDisp: settings.allyDisp,
            },
            200,
          );
        }
        const allies = hako.islands
          .filter((i) => i.ally === viewer.ally && !isBattleFieldIsland(i))
          .map((i) => {
            const missileK = computeMissileK(i, hako);
            return {
              id: i.id,
              name: i.name,
              ownerName: i.ownerName,
              absent: i.absent,
              money: i.money,
              food: i.food,
              ore: i.ore,
              oil: i.oil,
              weapon: i.weapon,
              missileK,
              commands: i.commands.slice(0, 15).map((cmd) => ({
                kind: cmd.kind,
                target: cmd.target,
                targetName: getIsland(hako, cmd.target)?.name ?? "",
                x: cmd.x,
                y: cmd.y,
                arg: cmd.arg,
                tx: cmd.tx ?? 0,
                ty: cmd.ty ?? 0,
              })),
            };
          });
        const bbs = hako.community.campBbs.filter(
          (b) => b.ally === viewer.ally,
        );
        return c.json(
          {
            ally: viewer.ally,
            allies,
            bbs,
            allyFlg: settings.allyFlg,
            allyDisp: settings.allyDisp,
          },
          200,
        );
      })
      .post("/camp/join", zValidator("json", campJoinSchema), async (c) => {
        if (isTournamentMode(hako)) {
          return c.json(apiErr("FORBIDDEN"), 403);
        }
        const { islandId, password, ally, masterPassword } =
          c.req.valid("json");
        const island = getIsland(hako, islandId);
        if (!island) return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
        if (isBattleFieldIsland(island)) {
          return c.json(apiErr("FORBIDDEN"), 403);
        }

        const isMaster =
          (await verifyMasterPassword(password)) ||
          (masterPassword !== undefined &&
            masterPassword !== "" &&
            (await verifyMasterPassword(masterPassword)));
        if (!isMaster) {
          // Perl hako-make.cgi:1477-1497: 陣営は管理人が島データ変更で割り当てる
          if (settings.ruleset === "qhako") {
            return c.json(apiErr("FORBIDDEN"), 403);
          }
          try {
            await authIsland(hako, islandId, password);
          } catch {
            return c.json(apiErr("FORBIDDEN"), 403);
          }
          // 既に陣営所属済みの場合、他陣営への自由乗り換え・脱退は禁止（管理人のみ許可）
          if (island.ally > 0 && ally !== island.ally) {
            return c.json(apiErr("FORBIDDEN"), 403);
          }
        }
        island.ally = ally;
        repo.saveIslandAndHistory(hako, island);
        return c.json({ ok: true, ally: island.ally }, 200);
      })
      .post("/camp/bbs", zValidator("json", campBbsPostSchema), async (c) => {
        if (isTournamentMode(hako) || settings.allyFlg === 0) {
          return c.json(apiErr("FORBIDDEN"), 403);
        }
        const { islandId, password, author, message } = c.req.valid("json");
        try {
          await authIsland(hako, islandId, password);
        } catch {
          return c.json(apiErr("FORBIDDEN"), 403);
        }
        const viewer = getIsland(hako, islandId);
        if (!viewer) {
          return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
        }
        if (viewer.ally <= 0 || isBattleFieldIsland(viewer)) {
          return c.json(apiErr("FORBIDDEN"), 403);
        }
        const cleanAuthor = cutColumnEuc(
          sanitizeControlText(author).trim(),
          32,
        );
        const cleanMessage = cutColumnEuc(
          sanitizeControlText(message).trim(),
          100,
        );
        if (!cleanAuthor || !cleanMessage) {
          return c.json(apiErr("BBS_EMPTY"), 400);
        }
        const bbs = postCampBbs(hako, viewer.ally, cleanAuthor, cleanMessage);
        repo.saveCommunity(hako);
        return c.json({ ok: true, bbs }, 200);
      })
      // ランキング5種 (/ranking)
      .get("/tournament/fights", (c) => {
        const t = hako.community.tournament;
        return c.json(
          {
            phase: t.phase,
            round: t.round,
            pairs: t.pairs,
            logs: t.logs,
            matchRecords: (t.matchRecords ?? []).map((m) => ({
              ...m,
              round:
                typeof m.round === "number"
                  ? m.round
                  : m.phase === "qualifying"
                    ? 0
                    : m.phase === "final"
                      ? 99
                      : Math.max(1, t.round || 1),
            })),
          },
          200,
        );
      })
      .get("/ranking", (c) => {
        const startTurnRaw = Number.parseInt(
          c.req.query("startTurn") ?? "1",
          10,
        );
        const startTurn =
          Number.isNaN(startTurnRaw) || startTurnRaw < 1 ? 1 : startTurnRaw;
        const withinRange = hako.islandTurn >= startTurn;
        const rankings = hako.community.rankings;
        // Perl ranking.cgi:31, 241, 289, 323, 359: startTurn以降かつID再利用時の旧島(turn <= sturn)を除外
        const isEventInPeriod = (
          evTurn: number,
          islandStartTurn: number,
        ): boolean => {
          if (evTurn < startTurn) return false;
          if (islandStartTurn > 0 && evTurn <= islandStartTurn) return false;
          return true;
        };

        // 累計にはターンが無いので、前の島の記録 (turn <= sturn) が残っている島はイベントから数え直す
        const hasPreviousOwnerEvent = (
          events: ReadonlyArray<{ turn: number }>,
          islandStartTurn: number,
        ): boolean =>
          islandStartTurn > 0 &&
          events.some((ev) => ev.turn <= islandStartTurn);

        // 1. 怪獣撃退ランキング（種別ポイント重み・他島0.5倍・範囲外index 20pt丸め・現役島対象[predelete含む]）
        // Perl ranking.cgi:103, 466-476: index 32..35=宇宙怪獣、index 36=究想いのら、STミサイル撃退は除外
        const EXTRA_MONSTER_NAMES: Record<number, string> = {
          32: "宇宙怪獣(緑)",
          33: "宇宙怪獣(黄)",
          34: "宇宙怪獣(赤)",
          35: "宇宙怪獣(青)",
          36: "究想いのら",
        };
        const resolveRankingMonsterLabel = (k: number): string =>
          settings.monsterName[k] ?? EXTRA_MONSTER_NAMES[k] ?? `怪獣#${k}`;
        const hasMonsterKillTracking =
          rankings.monsterKillDetails !== undefined;
        const monsterKillEvents = rankings.monsterKillEvents;
        const hasMonsterKillEvents =
          Array.isArray(monsterKillEvents) && monsterKillEvents.length > 0;
        const monsterKills = hako.islands
          .map((isl, _idx) => {
            const legacyDetail = rankings.monsterKillDetails?.[isl.id];
            const useEventsForIsland =
              hasMonsterKillEvents &&
              (startTurn > 1 ||
                !legacyDetail ||
                hasPreviousOwnerEvent(
                  monsterKillEvents.filter((ev) => ev.killerId === isl.id),
                  isl.startTurn,
                ));
            let detail:
              | { own: Record<number, number>; ext: Record<number, number> }
              | undefined;
            if (useEventsForIsland) {
              const filteredOwn: Record<number, number> = {};
              const filteredExt: Record<number, number> = {};
              const allEventOwn: Record<number, number> = {};
              const allEventExt: Record<number, number> = {};
              for (const ev of monsterKillEvents) {
                if (ev.killerId !== isl.id) continue;
                const isExt = ev.killerId !== ev.targetIslandId;
                if (isExt) {
                  allEventExt[ev.monsterKind] =
                    (allEventExt[ev.monsterKind] ?? 0) + 1;
                } else {
                  allEventOwn[ev.monsterKind] =
                    (allEventOwn[ev.monsterKind] ?? 0) + 1;
                }
                if (!isEventInPeriod(ev.turn, isl.startTurn)) continue;
                if (isExt) {
                  filteredExt[ev.monsterKind] =
                    (filteredExt[ev.monsterKind] ?? 0) + 1;
                } else {
                  filteredOwn[ev.monsterKind] =
                    (filteredOwn[ev.monsterKind] ?? 0) + 1;
                }
              }
              // イベント未記録の手動注入・レガシー差分は withinRange 時に後方互換として維持
              if (withinRange && legacyDetail) {
                for (const [kStr, v] of Object.entries(legacyDetail.own)) {
                  const k = Number(kStr);
                  const diff = v - (allEventOwn[k] ?? 0);
                  if (diff > 0) {
                    filteredOwn[k] = (filteredOwn[k] ?? 0) + diff;
                  }
                }
                for (const [kStr, v] of Object.entries(legacyDetail.ext)) {
                  const k = Number(kStr);
                  const diff = v - (allEventExt[k] ?? 0);
                  if (diff > 0) {
                    filteredExt[k] = (filteredExt[k] ?? 0) + diff;
                  }
                }
              }
              detail = { own: filteredOwn, ext: filteredExt };
            } else if (withinRange) {
              detail = legacyDetail;
            }
            const own: number[] = Array(MONSTER_RANKING_POINTS.length).fill(0);
            const ext: number[] = Array(MONSTER_RANKING_POINTS.length).fill(0);
            const breakdown: Record<string, number> = {};
            let points = 0;
            let count = 0;
            if (detail) {
              const allKeys = new Set<number>();
              for (let k = 0; k < MONSTER_RANKING_POINTS.length; k++) {
                allKeys.add(k);
              }
              for (const key of Object.keys(detail.own)) {
                allKeys.add(Number(key));
              }
              for (const key of Object.keys(detail.ext)) {
                allKeys.add(Number(key));
              }
              for (const k of allKeys) {
                const o = detail.own[k] ?? 0;
                const e = detail.ext[k] ?? 0;
                if (k >= 0 && k < MONSTER_RANKING_POINTS.length) {
                  own[k] = o;
                  ext[k] = e;
                }
                const pt =
                  k >= 0 && k < MONSTER_RANKING_POINTS.length
                    ? MONSTER_RANKING_POINTS[k]
                    : OUT_OF_RANGE_MONSTER_POINTS;
                count += o + e;
                points += pt * (o + e * 0.5);
                if (o + e > 0) {
                  const label = resolveRankingMonsterLabel(k);
                  breakdown[label] = (breakdown[label] ?? 0) + o + e;
                }
              }
            } else if (withinRange && !hasMonsterKillTracking) {
              // monsterKillDetails が未導入の旧スナップショット向けフォールバック
              const mask = parsePrize(isl.prize).monstersMask;
              for (let b = 0; b < MONSTER_RANKING_POINTS.length; b++) {
                if ((mask & (1n << BigInt(b))) !== 0n) {
                  own[b] = 1;
                  count++;
                  points += MONSTER_RANKING_POINTS[b];
                  const label = resolveRankingMonsterLabel(b);
                  breakdown[label] = (breakdown[label] ?? 0) + 1;
                }
              }
              if (points === 0 && (rankings.monsterKills[isl.id] ?? 0) > 0) {
                points = rankings.monsterKills[isl.id];
              }
            }
            return {
              _idx,
              id: isl.id,
              name: isl.name,
              count,
              points,
              own,
              ext,
              breakdown,
            };
          })
          .sort((a, b) => b.points - a.points || a._idx - b._idx)
          .map(({ _idx: _, ...row }) => row);

        // 2. 部門賞ランキング（総部門賞数を第1キー、配列順を第2キーでソート）
        const vprizeEvents = rankings.vprizeEvents;
        const hasVprizeEvents =
          Array.isArray(vprizeEvents) && vprizeEvents.length > 0;
        const vprizes = hako.islands
          .map((isl, _idx) => {
            const hasLegacyVprizes = isl.vprizes.some((v) => v > 0);
            const useEventsForIsland =
              hasVprizeEvents && (startTurn > 1 || !hasLegacyVprizes);
            let counts: number[];
            if (useEventsForIsland) {
              counts = Array(isl.vprizes.length).fill(0);
              for (const ev of vprizeEvents) {
                if (ev.islandId !== isl.id) continue;
                if (!isEventInPeriod(ev.turn, isl.startTurn)) continue;
                if (ev.prizeIndex >= 0 && ev.prizeIndex < counts.length) {
                  counts[ev.prizeIndex] = (counts[ev.prizeIndex] ?? 0) + 1;
                }
              }
            } else {
              counts = withinRange
                ? isl.vprizes
                : Array(isl.vprizes.length).fill(0);
            }
            return {
              _idx,
              id: isl.id,
              name: isl.name,
              vprizes: counts,
              total: counts.reduce((a, b) => a + b, 0),
              rankPoint: isl.rankPoint,
            };
          })
          .sort((a, b) => b.total - a.total || a._idx - b._idx)
          .map(({ _idx: _, ...row }) => row);

        // 3. 船撃沈ランキング（艦種別ポイント・ミサイル0.5倍・現役島のみ対象[predelete含む]）
        const shipSinkEvents = rankings.shipSinkEvents;
        const hasShipSinkEvents =
          Array.isArray(shipSinkEvents) && shipSinkEvents.length > 0;
        const filteredShipSinks: Record<number, number> = {};
        const shipSinkRanking = hako.islands
          .map((isl, _idx) => {
            const legacyDetail = rankings.shipSinkDetails?.[isl.id];
            const useEventsForIsland =
              hasShipSinkEvents && (startTurn > 1 || !legacyDetail);
            let detail:
              | {
                  ship: Record<number, number>;
                  missile: Record<number, number>;
                }
              | undefined;
            if (useEventsForIsland) {
              const ship: Record<number, number> = {};
              const missile: Record<number, number> = {};
              for (const ev of shipSinkEvents) {
                if (ev.attackerId !== isl.id) continue;
                if (!isEventInPeriod(ev.turn, isl.startTurn)) continue;
                if (ev.byMissile) {
                  missile[ev.shipIndex] = (missile[ev.shipIndex] ?? 0) + 1;
                } else {
                  ship[ev.shipIndex] = (ship[ev.shipIndex] ?? 0) + 1;
                }
              }
              detail = { ship, missile };
            } else if (withinRange) {
              detail = legacyDetail;
            }
            const byShip: number[] = Array(SHIP_RANKING_POINTS.length).fill(0);
            const byMissile: number[] = Array(SHIP_RANKING_POINTS.length).fill(
              0,
            );
            const breakdown: Record<string, number> = {};
            let count = 0;
            let points = 0;
            if (detail) {
              for (let s = 0; s < SHIP_RANKING_POINTS.length; s++) {
                const sv = detail.ship[s] ?? 0;
                const mv = detail.missile[s] ?? 0;
                byShip[s] = sv;
                byMissile[s] = mv;
                count += sv + mv;
                points += SHIP_RANKING_POINTS[s] * (sv + mv * 0.5);
                if (sv + mv > 0) {
                  const shipLabel = SHIP_RANKING_NAMES[s] ?? `艦船#${s}`;
                  breakdown[shipLabel] = sv + mv;
                }
              }
            } else if (withinRange && !useEventsForIsland) {
              points = rankings.shipSinks[isl.id] ?? 0;
              count = points;
            }
            if (count > 0) {
              filteredShipSinks[isl.id] = count;
            }
            return {
              _idx,
              id: isl.id,
              name: isl.name,
              count,
              points,
              byShip,
              byMissile,
              breakdown,
            };
          })
          .sort((a, b) => b.points - a.points || a._idx - b._idx)
          .map(({ _idx: _, ...row }) => row);

        // 4. 賞金ランキング（6カテゴリ内訳・現役島のみ対象[predelete含む]）
        const prizeMoneyEvents = rankings.prizeMoneyEvents;
        const hasPrizeMoneyEvents =
          Array.isArray(prizeMoneyEvents) && prizeMoneyEvents.length > 0;
        const filteredPrizeMoney: Record<number, number> = {};
        const prizeMoneyRanking = hako.islands
          .map((isl, _idx) => {
            const legacyDetail = rankings.prizeMoneyDetails?.[isl.id];
            const useEventsForIsland =
              hasPrizeMoneyEvents &&
              (startTurn > 1 ||
                !legacyDetail ||
                hasPreviousOwnerEvent(
                  prizeMoneyEvents.filter((ev) => ev.islandId === isl.id),
                  isl.startTurn,
                ));
            let detail: Partial<Record<PrizeMoneyCategory, number>> | undefined;
            if (useEventsForIsland) {
              const filtered: Partial<Record<PrizeMoneyCategory, number>> = {};
              for (const ev of prizeMoneyEvents) {
                if (ev.islandId !== isl.id) continue;
                if (!isEventInPeriod(ev.turn, isl.startTurn)) continue;
                filtered[ev.category] =
                  (filtered[ev.category] ?? 0) + ev.amount;
              }
              detail = filtered;
            } else if (withinRange) {
              detail = legacyDetail;
            }
            const breakdown: Record<string, number> = {};
            let total = 0;
            for (const cat of PRIZE_MONEY_CATEGORIES) {
              const val = detail?.[cat] ?? 0;
              breakdown[cat] = val;
              total += val;
            }
            if (
              withinRange &&
              !useEventsForIsland &&
              total === 0 &&
              (rankings.prizeMoney[isl.id] ?? 0) > 0
            ) {
              total = rankings.prizeMoney[isl.id];
            }
            if (total > 0) {
              filteredPrizeMoney[isl.id] = total;
            }
            return {
              _idx,
              id: isl.id,
              name: isl.name,
              total,
              breakdown,
            };
          })
          .sort((a, b) => b.total - a.total || a._idx - b._idx)
          .map(({ _idx: _, ...row }) => row);

        // 5. 最大人口ランキング（Perl hako-make.cgi rekidaiPopMain 準拠: ID再利用時も旧島記録を保持）
        const maxPop = buildMaxPopRanking(hako, startTurn);

        return c.json(
          {
            turn: hako.islandTurn,
            startTurn,
            monsterKills,
            vprizes,
            maxPop,
            prizeMoney: filteredPrizeMoney,
            prizeMoneyRanking,
            prizeMoneyDetails: prizeMoneyRanking,
            shipSinks: filteredShipSinks,
            shipSinkRanking,
            shipSinkDetails: shipSinkRanking,
          },
          200,
        );
      })
      // 統計・履歴 (/history, /stats)
      .get("/stats", (c) => {
        const islands = hako.islands.map((i) => ({
          id: i.id,
          name: i.name,
          weather: i.weather,
          weatherHistory: i.weatherHistory,
          pop: i.pop,
          area: i.area,
          money: toPublicMoney(i.money),
          food: i.food,
          farm: i.farm,
          factory: i.factory,
          mountain: i.mountain,
          tower: i.tower,
        }));
        const savedHistory = hako.community.worldStatsHistory ?? [];
        // Perl history.cgi:420-431: 統計の表は20ターンごとの記録だけで、今の値の行は無い
        const worldStatsHistory =
          settings.ruleset === "qhako" ||
          savedHistory.at(-1)?.turn === hako.islandTurn
            ? savedHistory
            : [...savedHistory, computeWorldStatsSnapshot(hako)];
        // Perl history.cgi:632-670: 一覧は全項目を誰にでも見せる。保存用の id だけ除く
        const delayedCommands = hako.delayedCommands.map(({ id, ...dc }) => ({
          ...dc,
          islandName: getIsland(hako, dc.islandId)?.name ?? "",
          targetName: getIsland(hako, dc.target)?.name ?? "",
        }));
        return c.json(
          {
            turn: hako.islandTurn,
            islands,
            delayedCommands,
            shareHistory: hako.community.campShareHistory,
            worldStatsHistory,
            worldHistory: worldStatsHistory.map((s) => ({
              ...s,
              pop: s.totalPop,
              area: s.totalArea,
              money: s.totalMoney,
              farm: s.totalFarm,
              factory: s.totalIndustry,
              tower: s.totalTower,
            })),
          },
          200,
        );
      })
      .post(
        "/history/logs",
        zValidator("json", historyLogsFilterSchema),
        async (c) => {
          const {
            turn,
            islandId,
            password,
            page: rawPage,
            pageSize: rawPageSize,
          } = c.req.valid("json");
          let includeSecret = false;
          if (islandId !== undefined && password) {
            try {
              await authIsland(hako, islandId, password);
              includeSecret = true;
            } catch {
              includeSecret = false;
            }
          }
          const filtered = hako.logData.getLog().filter((entry) => {
            if (entry.secret) {
              // 機密ログは認証済み自島が主体 (entry.id === islandId) のもののみ許可
              if (
                !includeSecret ||
                islandId === undefined ||
                entry.id !== islandId
              ) {
                return false;
              }
            }
            if (turn !== undefined && entry.turn !== turn) return false;
            if (
              islandId !== undefined &&
              entry.id !== islandId &&
              entry.targetId !== islandId
            ) {
              return false;
            }
            return true;
          });
          const total = filtered.length;
          const pageSize = rawPageSize ?? 100;
          const totalPages = Math.max(1, Math.ceil(total / pageSize));
          const page = Math.min(Math.max(1, rawPage ?? 1), totalPages);
          const end = Math.max(0, total - (page - 1) * pageSize);
          const start = Math.max(0, end - pageSize);
          const pagedLogs = toApiLogs(filtered.slice(start, end));
          return c.json(
            {
              logs: pagedLogs,
              total,
              page,
              pageSize,
              totalPages,
            },
            200,
          );
        },
      )
      // オーナープロフィール (/profiles)
      .get("/profiles", (c) => {
        const list = hako.islands
          .map((isl) => {
            const p = hako.community.profiles[isl.id] as
              | ExtendedOwnerProfile
              | undefined;
            // Perl profile.cgi:579-584 (htmlProfileList): 未登録島 (lastModify === 0) と hideProfile を一覧から除外
            if (!p || p.hideProfile || !((p.lastModify ?? 0) > 0)) {
              return null;
            }
            return {
              islandId: isl.id,
              islandName: isl.name,
              ownerName: isl.ownerName,
              bio: p?.bio ?? "",
              myhomeImage: sanitizeSafeUrl(p?.myhomeImage ?? ""),
              customBg: sanitizeSafeUrl(p?.customBg ?? ""),
              customCss: sanitizeProfileCss(p?.customCss ?? ""),
              lastModify: p?.lastModify ?? 0,
              address: p?.address ?? "",
              age: p?.age ?? "",
              sex: p?.sex ?? "",
              job: p?.job ?? "",
              email: p?.email ?? "",
              icq: p?.icq ?? "",
              webTitle: p?.webTitle ?? "",
              webAddress: sanitizeSafeUrl(p?.webAddress ?? ""),
              photo: sanitizeSafeUrl(p?.photo ?? ""),
              bestWebsites: (p?.bestWebsites ?? [])
                .map(sanitizeSafeUrl)
                .filter(Boolean),
              useBgImage: p?.useBgImage ?? true,
            };
          })
          .filter((x) => x !== null)
          .sort((a, b) => b.lastModify - a.lastModify);
        return c.json({ profiles: list }, 200);
      })
      .get("/profiles/:id", (c) => {
        const id = Number.parseInt(c.req.param("id"), 10);
        const isl = Number.isNaN(id) ? undefined : getIsland(hako, id);
        if (!isl) {
          return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
        }
        const p = hako.community.profiles[id] as
          | ExtendedOwnerProfile
          | undefined;
        if (p?.hideProfile) {
          return c.json(apiErr("FORBIDDEN"), 403);
        }
        return c.json(
          {
            ok: true,
            profile: {
              islandId: isl.id,
              islandName: isl.name,
              ownerName: isl.ownerName,
              bio: p?.bio ?? "",
              myhomeImage: sanitizeSafeUrl(p?.myhomeImage ?? ""),
              customBg: sanitizeSafeUrl(p?.customBg ?? ""),
              customCss: sanitizeProfileCss(p?.customCss ?? ""),
              lastModify: p?.lastModify ?? 0,
              address: p?.address ?? "",
              age: p?.age ?? "",
              sex: p?.sex ?? "",
              job: p?.job ?? "",
              email: p?.email ?? "",
              icq: p?.icq ?? "",
              webTitle: p?.webTitle ?? "",
              webAddress: sanitizeSafeUrl(p?.webAddress ?? ""),
              photo: sanitizeSafeUrl(p?.photo ?? ""),
              bestWebsites: (p?.bestWebsites ?? [])
                .map(sanitizeSafeUrl)
                .filter(Boolean),
              useBgImage: p?.useBgImage ?? true,
            },
          },
          200,
        );
      })
      .post(
        "/profiles/:id/get",
        zValidator("json", passwordSchema),
        async (c) => {
          const id = Number.parseInt(c.req.param("id"), 10);
          const isl = Number.isNaN(id) ? undefined : getIsland(hako, id);
          if (!isl) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const { password } = c.req.valid("json");
          const isMaster = await verifyMasterPassword(password);
          if (!isMaster) {
            try {
              await authIsland(hako, id, password);
            } catch {
              return c.json(apiErr("FORBIDDEN"), 403);
            }
          }
          const p = hako.community.profiles[id] as
            | ExtendedOwnerProfile
            | undefined;
          return c.json(
            {
              ok: true,
              profile: p
                ? {
                    ...p,
                    icq: p.icq ?? "",
                    useBgImage: p.useBgImage ?? true,
                    islandName: isl.name,
                    ownerName: isl.ownerName,
                    lastModify: p.lastModify ?? 0,
                  }
                : {
                    islandId: id,
                    islandName: isl.name,
                    ownerName: isl.ownerName,
                    bio: "",
                    myhomeImage: "",
                    customBg: "",
                    customCss: "",
                    hideProfile: false,
                    lastModify: 0,
                    address: "",
                    age: "",
                    sex: "",
                    job: "",
                    email: "",
                    icq: "",
                    webTitle: "",
                    webAddress: "",
                    photo: "",
                    bestWebsites: [],
                    useBgImage: true,
                  },
            },
            200,
          );
        },
      )
      .post(
        "/profiles/:id",
        // 長すぎる欄などを画面で案内できるように、断った欄の名前を返す
        zValidator("json", profileUpdateSchema, (result, c) => {
          if (!result.success) {
            const fields = [
              ...new Set(result.error.issues.map((i) => String(i.path[0]))),
            ];
            return c.json({ err: "INVALID_PROFILE", fields }, 400);
          }
        }),
        async (c) => {
          const id = Number.parseInt(c.req.param("id"), 10);
          if (Number.isNaN(id) || !getIsland(hako, id)) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const body = c.req.valid("json");
          try {
            await authIsland(hako, id, body.password);
          } catch {
            return c.json(apiErr("FORBIDDEN"), 403);
          }
          const updated: ExtendedOwnerProfile = {
            islandId: id,
            bio: cutColumnEuc(sanitizeMultilineControlText(body.bio), 250),
            myhomeImage: sanitizeSafeUrl(
              sanitizeControlText(body.myhomeImage ?? ""),
            ),
            customBg: sanitizeSafeUrl(sanitizeControlText(body.customBg ?? "")),
            customCss: sanitizeProfileCss(
              sanitizeControlText(body.customCss ?? ""),
            ),
            hideProfile: body.hideProfile,
            lastModify: Date.now(),
            address: sanitizeControlText(body.address ?? "")
              .trim()
              .slice(0, 80),
            age: sanitizeControlText(body.age ?? "")
              .trim()
              .slice(0, 16),
            sex: body.sex ?? "",
            job: sanitizeControlText(body.job ?? "")
              .trim()
              .slice(0, 80),
            email: sanitizeControlText(body.email ?? "")
              .trim()
              .slice(0, 100),
            icq: sanitizeControlText(body.icq ?? "")
              .trim()
              .slice(0, 32),
            webTitle: sanitizeControlText(body.webTitle ?? "")
              .trim()
              .slice(0, 80),
            webAddress: sanitizeSafeUrl(
              sanitizeControlText(body.webAddress ?? ""),
            ),
            photo: sanitizeSafeUrl(sanitizeControlText(body.photo ?? "")),
            bestWebsites: (body.bestWebsites ?? [])
              .slice(0, 3)
              .map((u) => sanitizeSafeUrl(sanitizeControlText(u)))
              .filter(Boolean),
            useBgImage: body.useBgImage ?? true,
          };
          hako.community.profiles[id] = updated;
          repo.saveCommunity(hako);
          return c.json({ ok: true, profile: updated }, 200);
        },
      )
      // 横断BBS (/lbbs)
      .post("/lbbs", zValidator("json", lbbsQuerySchema), async (c) => {
        const { masterPassword, viewerIslandId, password } =
          c.req.valid("json");
        // パスワードが違っても断らず、極秘を伏せた一覧を返す (Perl lbbslist.cgi:390-393)
        const isMaster =
          masterPassword !== undefined && masterPassword !== ""
            ? await verifyMasterPassword(masterPassword)
            : false;
        let verifiedViewerId: number | undefined;
        let viewerAlly: number | undefined;
        if (viewerIslandId !== undefined && password) {
          try {
            await authIsland(hako, viewerIslandId, password);
            verifiedViewerId = viewerIslandId;
            viewerAlly = getIsland(hako, viewerIslandId)?.ally;
          } catch {
            verifiedViewerId = undefined;
          }
        }
        const recentThreshold = Math.max(1, hako.islandTurn - 30);
        const entries: Array<{
          source: string;
          sourceIslandId?: number;
          turn: number;
          isRecent: boolean;
          secret: boolean;
          masked?: boolean;
          postType?: "public" | "secret" | "ally_secret" | "anon";
          speakerName?: string;
          speakerIslandId?: number;
          raw: string;
        }> = [];
        for (const isl of hako.islands) {
          for (const line of isl.bbs) {
            const parsed = parseBbsEntry(line);
            if (!parsed) continue;
            const visible = canViewBbsEntry(
              parsed,
              isl.ally,
              {
                isOwner: verifiedViewerId === isl.id,
                isAdmin: isMaster,
                viewerIslandId: verifiedViewerId,
                viewerAlly,
              },
              hako,
            );
            const isSecret =
              parsed.postType === "secret" || parsed.postType === "ally_secret";
            if (!visible) {
              entries.push({
                source: isl.name,
                sourceIslandId: isl.id,
                turn: 0,
                isRecent: parsed.turn >= recentThreshold,
                secret: true,
                masked: true,
                raw: "1<<0>->- 極秘 -",
              });
              continue;
            }
            const maskedLine = maskBbsSpeakerLine(line, parsed, isMaster);
            const hideSpeaker = settings.lbbsSpeaker === 0 && !isMaster;
            const visibleSpeakerName = hideSpeaker
              ? ""
              : parsed.postType === "anon" && !isMaster
                ? "匿名"
                : parsed.speakerName;
            const visibleSpeakerIslandId = hideSpeaker
              ? 0
              : parsed.speakerIslandId;
            entries.push({
              source: isl.name,
              sourceIslandId: isl.id,
              turn: parsed.turn,
              isRecent: parsed.turn >= recentThreshold,
              secret: isSecret,
              masked: false,
              postType: parsed.postType,
              speakerName: visibleSpeakerName,
              speakerIslandId: visibleSpeakerIslandId,
              raw: maskedLine,
            });
          }
        }
        for (const line of hako.spaceMap.bbs) {
          const parsed = parseBbsEntry(line);
          if (!parsed) continue;
          const visible = canViewBbsEntry(parsed, 0, {
            isOwner: false,
            isAdmin: isMaster,
            viewerIslandId: verifiedViewerId,
            viewerAlly,
          });
          const isSecret =
            parsed.postType === "secret" || parsed.postType === "ally_secret";
          if (!visible) {
            entries.push({
              source: "Space",
              turn: 0,
              isRecent: parsed.turn >= recentThreshold,
              secret: true,
              masked: true,
              raw: "1<<0>->- 極秘 -",
            });
            continue;
          }
          const maskedLine = maskBbsSpeakerLine(line, parsed, isMaster);
          const hideSpeaker = settings.lbbsSpeaker === 0 && !isMaster;
          const visibleSpeakerName = hideSpeaker
            ? undefined
            : parsed.postType === "anon" && !isMaster
              ? "匿名"
              : parsed.speakerName || undefined;
          const visibleSpeakerIslandId = hideSpeaker
            ? undefined
            : parsed.speakerIslandId || undefined;
          entries.push({
            source: "Space",
            turn: parsed.turn,
            isRecent: parsed.turn >= recentThreshold,
            secret: isSecret,
            masked: false,
            postType: parsed.postType,
            speakerName: visibleSpeakerName,
            speakerIslandId: visibleSpeakerIslandId,
            raw: maskedLine,
          });
        }
        for (const line of hako.oceanMap.bbs) {
          const parsed = parseBbsEntry(line);
          if (!parsed) continue;
          const visible = canViewBbsEntry(parsed, 0, {
            isOwner: false,
            isAdmin: isMaster,
            viewerIslandId: verifiedViewerId,
            viewerAlly,
          });
          const isSecret =
            parsed.postType === "secret" || parsed.postType === "ally_secret";
          if (!visible) {
            entries.push({
              source: "Ocean",
              turn: 0,
              isRecent: parsed.turn >= recentThreshold,
              secret: true,
              masked: true,
              raw: "1<<0>->- 極秘 -",
            });
            continue;
          }
          const maskedLine = maskBbsSpeakerLine(line, parsed, isMaster);
          const hideSpeaker = settings.lbbsSpeaker === 0 && !isMaster;
          const visibleSpeakerName = hideSpeaker
            ? undefined
            : parsed.postType === "anon" && !isMaster
              ? "匿名"
              : parsed.speakerName || undefined;
          const visibleSpeakerIslandId = hideSpeaker
            ? undefined
            : parsed.speakerIslandId || undefined;
          entries.push({
            source: "Ocean",
            turn: parsed.turn,
            isRecent: parsed.turn >= recentThreshold,
            secret: isSecret,
            masked: false,
            postType: parsed.postType,
            speakerName: visibleSpeakerName,
            speakerIslandId: visibleSpeakerIslandId,
            raw: maskedLine,
          });
        }
        const islands = hako.islands.map((isl) => ({
          id: isl.id,
          name: isl.name,
          comment: isl.comment,
          orderFlags: isl.orderFlags,
          orderMarks: formatOrderMarks(isl.orderFlags),
          entryCount: isl.bbs.filter((line) => parseBbsEntry(line) !== null)
            .length,
        }));
        const submaps = [
          {
            source: "Space" as const,
            id: 999,
            entryCount: hako.spaceMap.bbs.filter(
              (line) => parseBbsEntry(line) !== null,
            ).length,
          },
          {
            source: "Ocean" as const,
            id: 888,
            entryCount: hako.oceanMap.bbs.filter(
              (line) => parseBbsEntry(line) !== null,
            ).length,
          },
        ];
        return c.json({ entries, islands, submaps }, 200);
      })
      .post(
        "/lbbs/post",
        zValidator("json", lbbsDirectPostSchema),
        async (c) => {
          if (settings.useLbbs === 0) {
            return c.json(apiErr("BBS_DISABLED"), 403);
          }
          const body = c.req.valid("json");
          const targetType =
            body.targetType ??
            (body.targetIslandId === 888
              ? "ocean"
              : body.targetIslandId === 999
                ? "space"
                : "island");
          if (targetType === "ocean" || targetType === "space") {
            const res = await handleSubmapBbsPost(
              hako,
              repo,
              targetType,
              {
                name: body.name,
                message: body.message,
                mode: body.mode ?? (body.foreignerId ? "foreigner" : "tourist"),
                postType: body.postType,
                password: body.password,
                foreignerId: body.foreignerId,
              },
              extractClientNetworkInfo(c),
            );
            if (!res.ok) {
              return c.json(apiErr(res.errCode), res.status);
            }
            return c.json({ ok: true, bbs: res.bbs }, 200);
          }
          const targetId = body.targetIslandId;
          if (!targetId) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const island = getIsland(hako, targetId);
          if (!island) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const res = await postIslandBbs(hako, targetId, {
            mode: body.mode ?? (body.foreignerId ? "foreigner" : "tourist"),
            postType: body.postType,
            name: body.name,
            message: body.message,
            password: body.password,
            foreignerId: body.foreignerId,
            ...extractClientNetworkInfo(c),
          });
          if ("errCode" in res) {
            const status = res.errCode === "PASSWORD_INVALID" ? 403 : 400;
            return c.json({ errCode: res.errCode, err: res.err }, status);
          }
          repo.saveBbs(targetId, res.bbs);
          const isMaster = body.password
            ? await verifyMasterPassword(body.password)
            : false;
          let verifiedForeignerId: number | undefined;
          if (body.foreignerId !== undefined && body.password) {
            try {
              await authIsland(hako, body.foreignerId, body.password);
              verifiedForeignerId = body.foreignerId;
            } catch {
              verifiedForeignerId = undefined;
            }
          }
          const viewerIsland =
            verifiedForeignerId !== undefined
              ? getIsland(hako, verifiedForeignerId)
              : undefined;
          const visibleBbs = maskBbsForViewer(
            res.bbs,
            island,
            {
              isOwner: body.mode === "owner",
              isAdmin: isMaster,
              viewerIslandId: verifiedForeignerId,
              viewerAlly: viewerIsland?.ally,
            },
            hako,
          );
          return c.json({ ok: true, bbs: visibleBbs }, 200);
        },
      )
      // 管理人室9機能拡張 & アクセス解析
      .post("/maintenance/lock", zValidator("json", lockSchema), async (c) => {
        const body = c.req.valid("json");
        if (!(await verifyMasterPassword(body.password))) {
          return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
        }
        hako.community.maintenanceLock = body.maintenanceLock;
        if (body.adminOnlyCreate !== undefined) {
          hako.community.adminOnlyCreate = body.adminOnlyCreate;
        }
        repo.saveCommunity(hako);
        return c.json(
          {
            ok: true,
            maintenanceLock: hako.community.maintenanceLock,
            adminOnlyCreate: hako.community.adminOnlyCreate,
          },
          200,
        );
      })
      .post(
        "/maintenance/present",
        zValidator("json", adminPresentSchema),
        async (c) => {
          const body = c.req.valid("json");
          // Perl hako-make.cgi:868, hako-io.cgi:100-133: checkPassword($HspecialPassword, ...) は
          // salt が違うため特殊パスワードでは通らず、マスターパスワードだけが通る（以下の管理操作も同じ）
          if (!(await verifyMasterPassword(body.password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          const isl = getIsland(hako, body.islandId);
          if (!isl) return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          // Perl hako-make.cgi:871-894: 贈れるのは資金と食料だけ。両方0ならエラー
          const deltaMoney = body.money ?? 0;
          const deltaFood = body.food ?? 0;
          if (deltaMoney === 0 && deltaFood === 0) {
            return c.json(apiErr("INVALID_COMMAND"), 400);
          }
          isl.money = Math.max(
            0,
            Math.min(settings.maxMoney, isl.money + deltaMoney),
          );
          isl.food = Math.max(
            0,
            Math.min(settings.maxFood, isl.food + deltaFood),
          );
          // Perl hako-make.cgi:2121-2124: $log が空文字の場合は logHistory に何も出力しない
          const customLog = sanitizeControlText(body.log ?? "").trim();
          if (customLog !== "") {
            pushHistory(hako, `${isl.name}島${customLog}`);
          }
          repo.saveIslandAndHistory(hako, isl);
          return c.json(
            {
              ok: true,
              money: isl.money,
              food: isl.food,
            },
            200,
          );
        },
      )
      .post(
        "/maintenance/freeze",
        zValidator("json", adminIslandTargetSchema),
        async (c) => {
          const body = c.req.valid("json");
          // Perl hako-make.cgi:1361
          if (!(await verifyMasterPassword(body.password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          const isl = getIsland(hako, body.islandId);
          if (!isl) return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          if (!isl.predelete && isBattleFieldIsland(isl)) {
            return c.json(apiErr("FORBIDDEN"), 400);
          }
          isl.predelete = !isl.predelete;
          repo.saveIslandAndHistory(hako, isl);
          return c.json({ ok: true, predelete: isl.predelete }, 200);
        },
      )
      .post(
        "/maintenance/punish",
        zValidator("json", adminPunishSchema),
        async (c) => {
          const body = c.req.valid("json");
          // Perl hako-make.cgi:961
          if (!(await verifyMasterPassword(body.password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          const isl = getIsland(hako, body.islandId);
          if (!isl) return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          if (
            (body.x !== undefined && body.x >= settings.islandSize) ||
            (body.y !== undefined && body.y >= settings.islandSize)
          ) {
            return c.json(apiErr("INVALID_COMMAND"), 400);
          }
          const queue = enqueueAdminPunish(
            hako,
            body.islandId,
            body.kind,
            body.x ?? 0,
            body.y ?? 0,
          );
          repo.saveCommunity(hako);
          return c.json({ ok: true, queued: true, queue }, 200);
        },
      )
      // Perl hako-make.cgi:1204-1208: 地形変更で座標を選ぶための、偽装の無い地図
      .post(
        "/maintenance/land-map",
        zValidator("json", adminIslandTargetSchema),
        async (c) => {
          const body = c.req.valid("json");
          if (!(await verifyMasterPassword(body.password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          const isl = getIsland(hako, body.islandId);
          if (!isl) return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          return c.json({ turn: hako.islandTurn, lands: isl.lands }, 200);
        },
      )
      .post(
        "/maintenance/edit-land",
        zValidator("json", adminEditLandSchema),
        async (c) => {
          const body = c.req.valid("json");
          // Perl hako-make.cgi:1150
          if (!(await verifyMasterPassword(body.password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          const isl = getIsland(hako, body.islandId);
          if (!isl) return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          if (
            body.x >= settings.islandSize ||
            body.y >= settings.islandSize ||
            !checkEditLandValue(body.kind, body.value)
          ) {
            return c.json(apiErr("INVALID_COMMAND"), 400);
          }
          // kind2/value2 等をクリアして純粋な地形として書き換える
          isl.lands[body.x][body.y] = replaceLandPreservingNation(
            isl.lands[body.x][body.y],
            body.kind as LandKind,
            body.value,
            {},
          );
          // Perl hako-make.cgi:1148-1189: 人口などは次のターンまで変わらない
          if (!isQhakoRuleset()) {
            estimateIsland(isl, { betweenTurns: true });
          }
          repo.saveIslandAndHistory(hako, isl);
          return c.json({ ok: true }, 200);
        },
      )
      .post(
        "/maintenance/edit-island",
        zValidator("json", adminEditIslandSchema),
        async (c) => {
          const body = c.req.valid("json");
          // Perl hako-make.cgi:1477
          if (!(await verifyMasterPassword(body.password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          const isl = getIsland(hako, body.islandId);
          if (!isl) return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          if (body.money !== undefined) {
            isl.money = Math.max(0, Math.min(settings.maxMoney, body.money));
          }
          if (body.food !== undefined) {
            isl.food = Math.max(0, Math.min(settings.maxFood, body.food));
          }
          if (body.ore !== undefined) {
            isl.ore = Math.max(0, Math.min(settings.maxOre, body.ore));
          }
          if (body.oil !== undefined) {
            isl.oil = Math.max(0, Math.min(settings.maxOil, body.oil));
          }
          if (body.weapon !== undefined) {
            isl.weapon = Math.max(0, Math.min(settings.maxWeapon, body.weapon));
          }
          if (body.ally !== undefined) isl.ally = body.ally;
          if (body.evil !== undefined) isl.evil = body.evil;
          if (body.comment !== undefined) {
            isl.comment = cutColumnEuc(sanitizeControlText(body.comment), 120);
          }
          if (body.icSpace) {
            const parts = (isl.prize || "0,0,").split(",");
            const flags = (Number.parseInt(parts[0] ?? "0", 10) || 0) | 512;
            const monsters = parts[1] ?? "0";
            const turns = parts.slice(2).join(",");
            isl.prize = `${flags},${monsters},${turns}`;
          }
          repo.saveIslandAndHistory(hako, isl);
          return c.json({ ok: true }, 200);
        },
      )
      .post(
        "/maintenance/force-delete",
        zValidator("json", adminIslandTargetSchema),
        async (c) => {
          const body = c.req.valid("json");
          // Perl hako-make.cgi:526-531: 島の強制削除は特殊パスワードだけ
          if (!(await verifySpecialPassword(body.password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          const target = getIsland(hako, body.islandId);
          if (!target) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          hako.islands = hako.islands.filter((i) => i.id !== body.islandId);
          delete hako.community.profiles[body.islandId];
          cleanupExchangeForRemovedIslands(hako, [body.islandId]);
          syncOceanMap(hako);
          pushHistory(
            hako,
            `${target.name}島に、突然天罰が降りあっというまに海に沈没し跡形もなくなりました。`,
          );
          repo.saveAll(hako);
          return c.json({ ok: true }, 200);
        },
      )
      .post("/maintenance/bf", zValidator("json", adminBfSchema), async (c) => {
        const body = c.req.valid("json");
        // Perl hako-make.cgi:804: 作成画面はマスターパスワードだけで開く
        if (!(await verifyMasterPassword(body.password))) {
          return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
        }
        const bfName = cutColumnEuc(sanitizeControlText(body.name).trim(), 32);
        if (!bfName) {
          return c.json(apiErr("ISLAND_NAME_INVALID"), 400);
        }
        if (FORBIDDEN_BF_NAME_REGEX.test(bfName)) {
          return c.json(apiErr("ISLAND_NAME_INVALID"), 400);
        }
        if (hako.islands.some((i) => i.name === bfName)) {
          return c.json(apiErr("ISLAND_NAME_TAKEN"), 400);
        }
        // Perl hako-make.cgi:50-65, 140: BF パスワード必須・一致確認・ハッシュ化保存
        const rawBfPass = body.bfPassword ?? body.islandPassword ?? "";
        const rawBfPass2 = body.bfPassword2 ?? body.islandPassword2;
        if (!rawBfPass) {
          return c.json(apiErr("PASSWORD_REQUIRED"), 400);
        }
        if (rawBfPass2 !== undefined && rawBfPass !== rawBfPass2) {
          return c.json(apiErr("PASSWORD_MISMATCH"), 400);
        }
        const encodedBfPass = await encodepass(rawBfPass);
        const preset = (
          body.preset !== undefined && body.preset >= 1 && body.preset <= 4
            ? body.preset
            : 1
        ) as 1 | 2 | 3 | 4;
        const res = createBattleField(hako, bfName, {
          preset,
          password: encodedBfPass,
          ownerName: body.ownerName,
        });
        if (!res.ok) return c.json({ errCode: res.errCode, err: res.err }, 400);
        repo.saveAll(hako);
        return c.json({ ok: true, id: res.id }, 200);
      })
      .post(
        "/maintenance/settings",
        zValidator("json", adminGameSettingsSchema),
        async (c) => {
          const body = c.req.valid("json");
          if (!(await verifyMasterPassword(body.password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          const overrides = { ...(hako.community.settingsOverrides ?? {}) };
          if (body.unitTime !== undefined) {
            settings.unitTime = body.unitTime;
            overrides.unitTime = body.unitTime;
          }
          if (body.lastTurn !== undefined) {
            settings.lastTurn = body.lastTurn;
            overrides.lastTurn = body.lastTurn;
          }
          if (body.repeatTurn !== undefined) {
            settings.repeatTurn = body.repeatTurn;
            overrides.repeatTurn = body.repeatTurn;
          }
          if (body.maxIsland !== undefined) {
            settings.maxIsland = body.maxIsland;
            overrides.maxIsland = body.maxIsland;
          }
          const nextGameMode = body.gameModeFlags
            ? toRepresentativeGameMode(body.gameModeFlags)
            : body.gameMode;
          if (nextGameMode !== undefined) {
            const flags = body.gameModeFlags ?? toGameModeFlags(nextGameMode);
            settings.gameMode = nextGameMode;
            overrides.gameMode = nextGameMode;
            const current = getGameModeFlags(hako);
            if (
              current.war !== flags.war ||
              current.survival !== flags.survival ||
              current.tournament !== flags.tournament
            ) {
              // gameMode だけでは表せない組み合わせと、前に指定されたフラグの解除
              setGameModeFlags(flags);
              overrides.gameModeFlags = flags;
            }
          }
          if (body.possessThreshold !== undefined) {
            settings.possessThreshold = body.possessThreshold;
            overrides.possessThreshold = body.possessThreshold;
          }
          if (body.debug !== undefined) {
            settings.debug = body.debug;
            overrides.debug = body.debug;
          }
          if (body.topLogTurn !== undefined) {
            settings.topLogTurn = body.topLogTurn;
            overrides.topLogTurn = body.topLogTurn;
          }
          if (body.logMax !== undefined) {
            settings.logMax = body.logMax;
            overrides.logMax = body.logMax;
          }
          const ex = body.exchange;
          if (ex?.delTurns !== undefined) {
            overrides.exchangeDelTurns = ex.delTurns;
          }
          if (ex?.rates !== undefined) {
            overrides.exchangeRates = ex.rates;
          }
          if (ex?.merchantPercents !== undefined) {
            overrides.exchangeMerchantPercents = ex.merchantPercents;
          }
          if (ex?.autoMode !== undefined) {
            overrides.exchangeAutoMode = ex.autoMode;
          }
          if (ex?.penaltySwitch !== undefined) {
            overrides.exchangePenaltySwitch = ex.penaltySwitch;
          }
          if (ex?.penaltyAttack !== undefined) {
            overrides.exchangePenaltyAttack = ex.penaltyAttack;
          }
          hako.community.settingsOverrides = overrides;
          repo.saveCommunity(hako);
          return c.json(
            {
              ok: true,
              gameSettings: {
                unitTime: settings.unitTime,
                lastTurn: settings.lastTurn,
                repeatTurn: settings.repeatTurn,
                maxIsland: settings.maxIsland,
                gameMode: settings.gameMode,
                gameModeFlags: getGameModeFlags(hako),
                exchange: getExchangeSettings(hako),
                possessThreshold: settings.possessThreshold,
                debug: settings.debug,
                topLogTurn: settings.topLogTurn,
                logMax: settings.logMax,
              },
            },
            200,
          );
        },
      )
      .post(
        "/maintenance/ocean/preview",
        zValidator("json", adminOceanPreviewSchema),
        async (c) => {
          const body = c.req.valid("json");
          if (!(await verifyAdminPassword(body.password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          const preview = generateRegeneratedOceanMap(hako);
          return c.json(
            {
              ok: true,
              turn: hako.islandTurn,
              size: preview.size,
              grid: preview.grid,
              currentGrid: hako.oceanMap.grid,
              islandNames: hako.islands.map((i) => ({
                id: i.id,
                name: i.name,
              })),
            },
            200,
          );
        },
      )
      .post(
        "/maintenance/ocean/apply",
        zValidator("json", adminOceanApplySchema),
        async (c) => {
          const body = c.req.valid("json");
          if (!(await verifyAdminPassword(body.password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          if (body.size !== hako.oceanMap.size) {
            return c.json({ err: "Ocean map size mismatch." }, 400);
          }
          const result = applyRegeneratedOceanMap(hako, body.grid);
          if (!result.ok) {
            return c.json({ err: result.err }, 400);
          }
          repo.saveAll(hako);
          return c.json(
            {
              ok: true,
              size: hako.oceanMap.size,
              grid: hako.oceanMap.grid,
            },
            200,
          );
        },
      )
      .get("/analyzer", (c) => {
        return c.json(
          formatAnalyzerResponse(hako.community.accessStats, false),
          200,
        );
      })
      .post("/analyzer", zValidator("json", passwordSchema), async (c) => {
        const { password } = c.req.valid("json");
        if (!(await verifyMasterPassword(password))) {
          return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
        }
        return c.json(
          formatAnalyzerResponse(hako.community.accessStats, true),
          200,
        );
      })
      .post(
        "/island/:id/settings",
        zValidator("json", islandSettingsSchema),
        async (c) => {
          const id = Number.parseInt(c.req.param("id"), 10);
          if (Number.isNaN(id)) return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          const island = getIsland(hako, id);
          if (!island) return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          const body = c.req.valid("json");
          try {
            await authIsland(hako, id, body.password);
          } catch {
            return c.json(apiErr("PASSWORD_INVALID"), 401);
          }
          if (body.orderFlags !== undefined) {
            // Perl hako-main.cgi:1572-1583, hako-map.cgi:2675-2681: bit 0..2 の一時フラグをマスクして代入
            island.orderFlags = body.orderFlags & ORDER_FLAGS_PERSIST_MASK;
          }
          if (body.ownerName !== undefined) {
            island.ownerName = cutColumnEuc(
              sanitizeControlText(body.ownerName).trim(),
              32,
            );
          }
          if (body.commentLabels !== undefined) {
            island.commentLabels = body.commentLabels
              .map((label) => sanitizeControlText(label).trim())
              .filter((label) => label.length > 0);
          }
          repo.saveIslandAndHistory(hako, island);
          return c.json(
            {
              ok: true,
              orderFlags: island.orderFlags,
              ownerName: island.ownerName,
              commentLabels: island.commentLabels,
            },
            200,
          );
        },
      )
      .get("/rules", async (c) => {
        const adminCandidate =
          c.req.header("x-admin-password") ??
          c.req.header("x-master-password") ??
          c.req.query("password") ??
          c.req.query("adminPassword") ??
          "";
        const isAdminAuthenticated =
          adminCandidate !== "" && (await verifyAdminPassword(adminCandidate));
        // Perl hako-make.cgi:1720-1799: トーナメント開催中 ($Htournament) の簡易更新時間早見表 (ALIST) は
        // 一般参加者向けにも返却する。非トーナメント時のプレビュー要求のみ管理人認証必須とする。
        const includeSchedule =
          isTournamentMode(hako) ||
          (isAdminAuthenticated &&
            c.req.query("includeTournamentSchedule") === "1");
        const tournamentSchedule = includeSchedule
          ? _buildTournamentSchedule(hako)
          : { rows: [], alistText: "" };
        const monsterBorders = [
          settings.disMonsBorder1,
          settings.disMonsBorder2,
          settings.disMonsBorder3,
          settings.disMonsBorder4,
          settings.disMonsBorder5,
        ];
        const monsterLevels = monsterBorders.map((border, idx) => {
          const ids = settings.monsterLevels[idx] ?? [];
          return {
            level: idx + 1,
            border,
            monsterIds: ids,
            monsterNames: ids.map((id) => settings.monsterName[id] ?? ""),
          };
        });
        const monsterCatalog = settings.monsterName.map((name, idx) => {
          const bhp = settings.monsterBHP[idx] ?? 1;
          const dhp = settings.monsterDHP[idx] ?? 0;
          const maxHp = dhp === 0 ? bhp : bhp + dhp - 1;
          const special = settings.monsterSpecial[idx] ?? 0;
          return {
            id: idx,
            name,
            image: settings.monsterImage[idx] ?? "",
            image2: settings.monsterImage2[idx] ?? "",
            minHp: bhp,
            maxHp,
            exp: settings.monsterExp[idx] ?? 0,
            value: settings.monsterValue[idx] ?? 0,
            special,
            specialLabel: MONSTER_SPECIAL_LABELS[special] ?? "特になし",
          };
        });
        return c.json(
          {
            ruleset: settings.ruleset,
            gameMode: settings.gameMode,
            unitTime: settings.unitTime,
            effectiveUnitTime: getEffectiveUnitTime(hako.islandTurn, hako),
            flexTime: settings.flexTime,
            lastTurn: settings.lastTurn,
            repeatTurn: settings.repeatTurn,
            maxIsland: settings.maxIsland,
            islandSize: settings.islandSize,
            commandMax: settings.commandMax,
            initialMoney: settings.initialMoney,
            initialFood: settings.initialFood,
            maxMoney: settings.maxMoney,
            maxFood: settings.maxFood,
            maxOre: settings.maxOre,
            maxOil: settings.maxOil,
            maxWeapon: settings.maxWeapon,
            unProtectionTurns: settings.unProtectionTurns,
            possessThreshold: getEffectivePossessThreshold(hako),
            survivalInterval: settings.survivalInterval,
            survivalPrize: settings.survivalPrize,
            aidMinPop: settings.aidMinPop,
            attackRestrictTurn: settings.attackRestrictTurn,
            turnPrizeUnit: settings.turnPrizeUnit,
            eatenFood: settings.eatenFood,
            treeValue: settings.treeValue,
            oilMoney: settings.oilMoney,
            oilRatio: settings.oilRatio,
            allyFlg: isTournamentMode(hako) ? 0 : settings.allyFlg,
            allyBbs: isTournamentMode(hako) ? 0 : settings.allyBbs,
            allyDisp: isTournamentMode(hako) ? 0 : settings.allyDisp,
            disHangen: settings.disHangen,
            dBaseAuto: settings.dBaseAuto,
            maxExpPoint: settings.maxExpPoint,
            costChangeName: settings.costChangeName,
            giveupTurn: settings.giveupTurn,
            colonyDelayTurns: settings.colonyDelayTurns,
            sSendMonsterDelayTurns: settings.sSendMonsterDelayTurns,
            sendMonsterDelayTurns: settings.sendMonsterDelayTurns,
            warFlg: isWarMode(hako) ? 1 : 0,
            survFlg: isSurvivalMode(hako) ? 1 : 0,
            tournamentMode: getTournamentMode(hako),
            bigcityFood: settings.bigcityFood ?? 0,
            bigCityMFlg: settings.bigCityMFlg,
            disableBuyCommand: Boolean(settings.disableBuyCommand),
            spaceEfficiency: SPACE_EFFICIENCY,
            spaceIncome: SPACE_INCOME,
            winMoney: POSSESS_WIN_MONEY,
            winFood: POSSESS_WIN_FOOD,
            winWeapon: POSSESS_WIN_WEAPON,
            disasters: {
              earthquake: settings.disEarthquake,
              tsunami: settings.disTsunami,
              typhoon: settings.disTyphoon,
              meteo: settings.disMeteo,
              hugeMeteo: settings.disHugeMeteo,
              eruption: settings.disEruption,
              fire: settings.disFire,
              maizo: settings.disMaizo,
              fallBorder: settings.disFallBorder,
              falldown: settings.disFalldown,
              akasio: settings.disAkasio,
              vgHarvest: settings.disVGHarvest,
              gHarvest: settings.disGHarvest,
              bHarvest: settings.disBHarvest,
              aEruption: settings.disAEruption,
              pirate: settings.disPirate,
              treasureShip: settings.disTreasureS,
              tinka: settings.disTinka,
              pollution: settings.disPollution,
              maxPollution: settings.maxdisPollution,
              crime: settings.disCrime,
              spaceHugeMeteo: settings.disSHugeMeteo,
              monster: settings.disMonster,
              monsterU: settings.disMonsterU,
              spaceMonster1: settings.disSpaceMonster1,
              spaceMonster2: settings.disSpaceMonster2,
              seaMonster: settings.disSeaMonster,
              hangen: settings.disHangen,
            },
            monsterName: settings.monsterName,
            monumentName: settings.monumentName,
            monsterBorders,
            monsterLevels,
            monsterCatalog,
            tournamentSchedule: tournamentSchedule.rows,
            tournamentAlist: tournamentSchedule.alistText,
            ...(isAdminAuthenticated
              ? {
                  adminSettings: {
                    debug: settings.debug,
                    logMax: settings.logMax,
                    topLogTurn: settings.topLogTurn,
                    backupTurn: settings.backupTurn,
                    backupTimes: settings.backupTimes,
                    historyMax: settings.historyMax,
                    weatherMax: settings.weatherMax,
                    lipdisp: settings.lipdisp,
                    lbbsAuth: settings.lbbsAuth,
                    lbbsAnon: settings.lbbsAnon,
                    lbbsSpeaker: settings.lbbsSpeaker,
                  },
                }
              : {}),
          },
          200,
        );
      })
  );
}

export type AppType = ReturnType<typeof createApiRoutes>;
