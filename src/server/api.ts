import { zValidator } from "@hono/zod-validator";
import { type Context, Hono } from "hono";
import { z } from "zod";
import {
  applyAdminPunish,
  applyPersistedGameSettings,
  bidExchangeOffer,
  computeWorldStatsSnapshot,
  createExchangeOffer,
  deleteExchangeOffer,
  MONSTER_RANKING_POINTS,
  PRIZE_MONEY_CATEGORIES,
  postCampBbs,
  type ResourceKey,
  recordAccessStat,
  SHIP_RANKING_POINTS,
  sanitizeCustomCss,
  sanitizeSafeUrl,
  settleExchangeOffer,
} from "../core/community";
import coms, { type CommandDef } from "../core/coms";
import { getEffectiveUnitTime } from "../core/gameMode";
import type Hakojima from "../core/Hakojima";
import { computeIslandMetrics, estimateIsland } from "../core/hex";
import { type Island, type Land, lands as LandKind } from "../core/Island";
import {
  canViewBbsEntry,
  changeIslandInfo,
  createBattleField,
  createNewIsland,
  deleteIslandBbs,
  maskBbsForViewer,
  parseBbsEntry,
  postIslandBbs,
  updateIslandComment,
} from "../core/islandActions";
import { expToLevel } from "../core/lands";
import {
  encodepass,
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
  getSummary,
  pushHistoryEvent,
} from "../core/queries";
import settings from "../core/settings";
import { getDebugSnapshotJson, resetWorld } from "../core/snapshot";
import { checkAndAdvanceTurn, debugAdvanceTurn } from "../core/turn/engine";
import { syncOceanMap } from "../core/turn/submaps";
import { type ErrorCode, formatError } from "../i18n";
import type { GameRepository } from "./db/repository";

const newIslandSchema = z.object({
  name: z.string(),
  password: z.string(),
  password2: z.string(),
  ownerName: z.string().max(40).optional(),
  masterPassword: z.string().optional(),
});

const islandSettingsSchema = z.object({
  password: z.string(),
  orderFlags: z.number().int().min(0).max(4095).optional(),
  ownerName: z.string().max(40).optional(),
  commentLabels: z.array(z.string().max(24)).max(5).optional(),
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
});

const changeIslandSchema = z.object({
  name: z.string(),
  oldPassword: z.string(),
  password: z.string(),
  password2: z.string(),
  ownerName: z.string().max(40).optional(),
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

const authVisitSchema = z.object({
  viewerIslandId: z.number().int().min(1).optional(),
  password: z.string().optional(),
});

const submapBbsSchema = z.object({
  name: z.string(),
  message: z.string(),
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
  sellAmount: z.number().int().min(1),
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
});

const profileUpdateSchema = z.object({
  password: z.string(),
  bio: z.string(),
  myhomeImage: z.string(),
  customBg: z.string(),
  customCss: z.string(),
  hideProfile: z.boolean(),
  address: z.string().max(80).optional(),
  age: z.string().max(16).optional(),
  sex: z.enum(["male", "female", "other", ""]).optional(),
  job: z.string().max(80).optional(),
  email: z.string().max(100).optional(),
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

const lockSchema = z.object({
  password: z.string(),
  maintenanceLock: z.boolean(),
  adminOnlyCreate: z.boolean().optional(),
});

const adminIslandTargetSchema = z.object({
  password: z.string(),
  islandId: z.number().int().min(1),
});

const adminPresentSchema = z.object({
  password: z.string(),
  islandId: z.number().int().min(1),
  slot: z.number().int().min(0).max(13),
  count: z.number().int().min(1).max(99).optional(),
});

const adminPunishSchema = z.object({
  password: z.string(),
  islandId: z.number().int().min(1),
  kind: z.number().int().min(0).max(10),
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
});

const adminBfSchema = z.object({
  password: z.string(),
  name: z.string().min(1),
  preset: z.number().int().min(1).max(4).optional(),
  bfPassword: z.string().optional(),
  islandPassword: z.string().optional(),
  ownerName: z.string().max(40).optional(),
});

const adminGameSettingsSchema = z.object({
  password: z.string(),
  unitTime: z.number().int().min(1).max(864000).optional(),
  lastTurn: z.number().int().min(0).max(100000).optional(),
  repeatTurn: z.number().int().min(1).max(100).optional(),
  gameMode: z
    .enum(["normal", "war", "survival", "tournament", "tournament_monster"])
    .optional(),
  possessThreshold: z.number().int().min(0).max(100).optional(),
  debug: z.number().int().min(0).max(1).optional(),
  topLogTurn: z.number().int().min(1).max(100).optional(),
  logMax: z.number().int().min(1).max(100).optional(),
});

function apiErr(errCode: ErrorCode) {
  return { errCode, err: formatError(errCode) };
}

function toOwnerIsland(hako: Hakojima, island: Island, rank: number) {
  const { password: _password, ...safeIsland } = island;
  const metrics = computeIslandMetrics(island, hako.spaceMap);
  return {
    ...safeIsland,
    rank,
    ...metrics,
    profile: getPublicProfile(hako, island.id),
  };
}

function isBattleFieldIsland(island: Island): boolean {
  return island.isBattleField || island.id > 90;
}

function computeMissileK(island: Island): number {
  let total = 0;
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      const cell = island.lands[x]?.[y];
      if (!cell) continue;
      if (cell.kind === LandKind.Base) {
        total += expToLevel(
          LandKind.Base,
          cell.value,
          settings.baseLevelUp,
          settings.sBaseLevelUp,
        );
      } else if (cell.kind === LandKind.Sbase) {
        total += expToLevel(
          LandKind.Sbase,
          cell.value,
          settings.baseLevelUp,
          settings.sBaseLevelUp,
        );
      } else if (cell.kind === LandKind.Dokan) {
        total += cell.value % 100;
      } else if (cell.kind === LandKind.Defence && cell.value === 3) {
        total += 1;
      }
    }
  }
  return total;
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
          score += (cell.value % 1000) * 2;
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

function isValidEditLandKind(kind: number): boolean {
  return (
    (kind >= 0 && kind <= 51) ||
    (kind >= 101 && kind <= 104) ||
    (kind >= 107 && kind <= 116)
  );
}

function buildBattleFieldPresetLands(preset: number): Land[][] {
  const size = settings.islandSize;
  const grid: Land[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => ({ kind: LandKind.Sea, value: 0 })),
  );
  if (preset === 2) {
    // 全て海
    return grid;
  }
  const center = Math.floor(size / 2) - 1;
  const fillKind = preset === 4 ? LandKind.Town : LandKind.Plains;
  const fillValue = preset === 4 ? 200 : 0;
  for (let y = 1; y < size - 1; y++) {
    let st = Math.abs(y - center) - 1;
    if (st < 1) st = 1;
    let en = size - Math.abs(y - center) + 1;
    if (en > size - 1) en = size - 1;
    for (let x = st; x < en; x++) {
      grid[x][y] = { kind: fillKind, value: fillValue };
    }
  }
  for (let count = 0; count < 5; count++) {
    const rx = Math.max(
      0,
      Math.min(size - 1, Math.floor(Math.random() * 6) + center - 1),
    );
    const ry = Math.max(
      0,
      Math.min(size - 1, Math.floor(Math.random() * 6) + center - 1),
    );
    if (Math.random() < 0.5) {
      grid[rx][ry] = { kind: LandKind.Forest, value: 5 };
    } else {
      grid[rx][ry] = { kind: LandKind.Sea, value: 1 };
    }
  }
  return grid;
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
      };
      if (
        typeof cloned?.masterPassword === "string" &&
        cloned.masterPassword.length > 0 &&
        (await verifyMasterPassword(cloned.masterPassword))
      ) {
        return true;
      }
    } catch {
      // ignore malformed JSON
    }
  }
  return false;
}

// ターン処理判定およびバックアップターン処理
function maybeAdvanceTurn(hako: Hakojima, repo: GameRepository): void {
  if (checkAndAdvanceTurn(hako)) {
    repo.saveAll(hako);
    // バックアップターンであればバックアップを作成
    if (hako.islandTurn % settings.backupTurn === 0) {
      repo.createBackup(hako, settings.backupTimes);
    }
  }
}

export function createApiRoutes(hako: Hakojima, repo: GameRepository) {
  // DB復元済みの設定オーバーライドを適用
  applyPersistedGameSettings(hako);

  return (
    new Hono()
      .basePath("/api")
      .use("*", async (c, next) => {
        const reqPath = c.req.path;
        const forwardedFor = c.req.header("x-forwarded-for");
        const ip =
          c.req.header("cf-connecting-ip") ??
          (forwardedFor ? forwardedFor.split(",")[0]?.trim() : undefined) ??
          c.req.header("x-real-ip") ??
          undefined;
        const userAgent = c.req.header("user-agent") ?? undefined;
        const referer = c.req.header("referer") ?? undefined;
        recordAccessStat(hako, reqPath, { ip, userAgent, referer });

        if (
          hako.community.maintenanceLock &&
          !reqPath.startsWith("/api/maintenance")
        ) {
          if (!(await hasMasterBypassOnMaintenance(c))) {
            return c.json(apiErr("FORBIDDEN"), 503);
          }
        }
        if (
          !reqPath.startsWith("/api/maintenance") &&
          !reqPath.startsWith("/api/debug")
        ) {
          maybeAdvanceTurn(hako, repo);
        }
        await next();
      })
      // トップページ・島一覧・ログ・履歴
      .get("/islands", (c) => {
        return c.json(getSummary(hako), 200);
      })
      .get("/islands/names", (c) => {
        return c.json(getIslandNames(hako), 200);
      })
      .get("/commands", (c) => {
        const effective: Record<string, CommandDef> = {};
        for (const [k, def] of Object.entries(coms.coms)) {
          effective[k] = { ...def, cost: coms.getEffectiveCommandCost(def) };
        }
        return c.json(effective, 200);
      })
      .get("/logs", (c) => {
        const minTurn = hako.islandTurn - settings.topLogTurn + 1;
        return c.json(hako.logData.getPublicLogs(minTurn), 200);
      })
      .get("/history", (c) => {
        return c.json(hako.history, 200);
      })
      // 共通海域・宇宙・育成怪獣一覧
      .get("/ocean", (c) => {
        return c.json(
          {
            oceanMap: hako.oceanMap,
            islands: getIslandNames(hako),
            turn: hako.islandTurn,
          },
          200,
        );
      })
      .post("/ocean/bbs", zValidator("json", submapBbsSchema), (c) => {
        const { name, message } = c.req.valid("json");
        if (!name.trim() || !message.trim()) {
          return c.json(apiErr("BBS_EMPTY"), 400);
        }
        const safeName = name.replace(/>/g, "＞");
        hako.oceanMap.bbs.unshift(
          `0>${hako.islandTurn}：${safeName}>${message}`,
        );
        hako.oceanMap.bbs = hako.oceanMap.bbs.slice(0, settings.lbbsMax);
        repo.saveSubmaps(hako);
        return c.json({ ok: true, bbs: hako.oceanMap.bbs }, 200);
      })
      .get("/space", (c) => {
        const scoredIslands = hako.islands.map((i) => ({
          id: i.id,
          name: i.name,
          satellites: i.satellites,
          spaceDissatisfaction: i.spaceDissatisfaction,
          spaceScore: computeSpaceAssetScore(hako, i.id),
        }));
        const topIds = [...scoredIslands]
          .filter((i) => i.spaceScore > 0)
          .sort((a, b) => b.spaceScore - a.spaceScore)
          .slice(0, 5)
          .map((i) => i.id);
        return c.json(
          {
            spaceMap: hako.spaceMap,
            solarFlareTurn: hako.spaceMap.solarWindTurn,
            topIds,
            islands: scoredIslands,
            turn: hako.islandTurn,
          },
          200,
        );
      })
      .post("/space/bbs", zValidator("json", submapBbsSchema), (c) => {
        const { name, message } = c.req.valid("json");
        if (!name.trim() || !message.trim()) {
          return c.json(apiErr("BBS_EMPTY"), 400);
        }
        const safeName = name.replace(/>/g, "＞");
        hako.spaceMap.bbs.unshift(
          `0>${hako.islandTurn}：${safeName}>${message}`,
        );
        hako.spaceMap.bbs = hako.spaceMap.bbs.slice(0, settings.lbbsMax);
        repo.saveSubmaps(hako);
        return c.json({ ok: true, bbs: hako.spaceMap.bbs }, 200);
      })
      .get("/monsters", (c) => {
        const list = hako.islands
          .filter((i) => i.petMonster !== null)
          .map((i) => ({
            islandId: i.id,
            islandName: i.name,
            monster: i.petMonster,
          }));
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
          if (name.trim()) {
            island.petMonster.name = name.trim().slice(0, 32);
          }
          island.petMonster.imageUrl = imageUrl.trim().slice(0, 200);
          repo.saveIslandAndHistory(hako, island);
          return c.json({ ok: true, monster: island.petMonster }, 200);
        },
      )
      // デバッグモード（ターンを進める / スナップショット出力）
      .get("/debug", (c) => {
        if (debugAdvanceTurn(hako)) {
          repo.saveAll(hako);
          if (hako.islandTurn % settings.backupTurn === 0) {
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
        const logs = hako.logData.getIslandLogs(id, false, minTurn);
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
              return c.json(apiErr("FORBIDDEN"), 403);
            }
          }
          const island = getCamouflagedIsland(hako, id, {
            viewerIslandId: verifiedViewerId,
          });
          if (!island) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          const minTurn = hako.islandTurn - settings.logMax + 1;
          const logs = hako.logData.getIslandLogs(id, false, minTurn);
          return c.json({ island, turn: hako.islandTurn, logs }, 200);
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
        const ret = await createNewIsland(hako, body);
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
            const minTurn = hako.islandTurn - settings.logMax + 1;
            const logs = hako.logData.getIslandLogs(id, true, minTurn);
            return c.json(
              {
                island: toOwnerIsland(hako, island, getIslandRank(hako, id)),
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
            const normalized = [...commands];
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
            repo.saveCommands(id, normalized);
            return c.json({ ok: true }, 200);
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
          const { password, comment } = c.req.valid("json");
          const res = await updateIslandComment(hako, id, password, comment);
          if ("errCode" in res) {
            return c.json({ errCode: res.errCode, err: res.err }, 403);
          }
          repo.saveIslandAndHistory(hako, island);
          return c.json({ ok: true, comment: island.comment }, 200);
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
          const body = c.req.valid("json");
          const res = await changeIslandInfo(hako, { id, ...body });
          if ("errCode" in res) {
            const status = res.errCode === "PASSWORD_INVALID" ? 403 : 400;
            return c.json({ errCode: res.errCode, err: res.err }, status);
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
        const body = c.req.valid("json");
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
        const visibleBbs = maskBbsForViewer(res.bbs, island, {
          isOwner: body.mode === "owner",
          isAdmin: isMaster,
          viewerIslandId: verifiedForeignerId,
          viewerAlly: viewerIsland?.ally,
        });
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
          const visibleBbs = maskBbsForViewer(res.bbs, island, {
            isOwner,
            isAdmin: isMaster,
            viewerIslandId: verifiedForeignerId,
            viewerAlly: viewerIsland?.ally,
          });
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
          return c.json(
            {
              islandTurn: hako.islandTurn,
              islandLastTime: hako.islandLastTime,
              islandCount: hako.islands.length,
              maintenanceLock: hako.community.maintenanceLock,
              adminOnlyCreate: hako.community.adminOnlyCreate,
              backups: repo.listBackups(),
              gameSettings: {
                unitTime: settings.unitTime,
                lastTurn: settings.lastTurn,
                repeatTurn: settings.repeatTurn,
                gameMode: settings.gameMode,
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
      // 資源取引所 (/exchange)
      .get("/exchange", (c) => {
        return c.json(
          { offers: hako.community.offers, turn: hako.islandTurn },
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
          const isMaster = await verifyMasterPassword(body.password);
          if (!isMaster) {
            try {
              await authIsland(hako, body.islandId, body.password);
            } catch {
              return c.json(apiErr("FORBIDDEN"), 403);
            }
            if (
              body.islandId !== offer.sellerId &&
              body.islandId !== offer.bidderId
            ) {
              return c.json(apiErr("FORBIDDEN"), 403);
            }
          }
          const res = settleExchangeOffer(hako, body.offerId);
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
          const deleted = deleteExchangeOffer(
            hako,
            body.offerId,
            body.islandId,
          );
          repo.saveCommunity(hako);
          return c.json({ ok: deleted }, deleted ? 200 : 404);
        },
      )
      // 陣営・同盟 (/camp)
      .get("/camp", (c) => {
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
          },
          200,
        );
      })
      .post("/camp/hq", zValidator("json", campAuthSchema), async (c) => {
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
          return c.json({ ally: viewer.ally, allies: [], bbs: [] }, 200);
        }
        const allies = hako.islands
          .filter((i) => i.ally === viewer.ally && !isBattleFieldIsland(i))
          .map((i) => ({
            id: i.id,
            name: i.name,
            ownerName: i.ownerName,
            money: i.money,
            food: i.food,
            ore: i.ore,
            oil: i.oil,
            weapon: i.weapon,
            missileK: computeMissileK(i),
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
          }));
        const bbs = hako.community.campBbs.filter(
          (b) => b.ally === viewer.ally,
        );
        return c.json({ ally: viewer.ally, allies, bbs }, 200);
      })
      .post("/camp/join", zValidator("json", campJoinSchema), async (c) => {
        const { islandId, password, ally, masterPassword } =
          c.req.valid("json");
        const island = getIsland(hako, islandId);
        if (!island) return c.json(apiErr("ISLAND_NOT_FOUND"), 404);

        const isMaster =
          (await verifyMasterPassword(password)) ||
          (masterPassword !== undefined &&
            masterPassword !== "" &&
            (await verifyMasterPassword(masterPassword)));
        if (!isMaster) {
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
        const bbs = postCampBbs(hako, viewer.ally, author, message);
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
            matchRecords: t.matchRecords ?? [],
            loserMapIds: Object.keys(t.loserMaps ?? {}).map((k) => Number(k)),
          },
          200,
        );
      })
      .get("/tournament/fight-map/:id", (c) => {
        const id = Number(c.req.param("id"));
        const snap = hako.community.tournament.loserMaps?.[id];
        if (!snap) {
          return c.json({ error: "FIGHT_MAP_NOT_FOUND" }, 404);
        }
        return c.json(
          {
            islandId: id,
            islandName: snap.islandName,
            turn: snap.turn,
            phase: snap.phase,
            lands: snap.lands,
          },
          200,
        );
      })
      .get("/ranking", (c) => {
        const activeIds = new Set(hako.islands.map((i) => i.id));
        const rankings = hako.community.rankings;

        // 1. 怪獣撃退ランキング（種別ポイント重み・他島0.5倍・37種内訳）
        const monsterKills = hako.islands
          .map((isl) => {
            const detail = rankings.monsterKillDetails?.[isl.id];
            const own: number[] = Array(MONSTER_RANKING_POINTS.length).fill(0);
            const ext: number[] = Array(MONSTER_RANKING_POINTS.length).fill(0);
            let points = 0;
            let count = 0;
            if (detail) {
              for (let k = 0; k < MONSTER_RANKING_POINTS.length; k++) {
                const o = detail.own[k] ?? 0;
                const e = detail.ext[k] ?? 0;
                own[k] = o;
                ext[k] = e;
                count += o + e;
                points += MONSTER_RANKING_POINTS[k] * (o + e * 0.5);
              }
            } else {
              const mask = parsePrize(isl.prize).monstersMask;
              for (let b = 0; b < MONSTER_RANKING_POINTS.length; b++) {
                if ((mask & (1n << BigInt(b))) !== 0n) {
                  own[b] = 1;
                  count++;
                  points += MONSTER_RANKING_POINTS[b];
                }
              }
              if (points === 0 && (rankings.monsterKills[isl.id] ?? 0) > 0) {
                points = rankings.monsterKills[isl.id];
              }
            }
            return {
              id: isl.id,
              name: isl.name,
              count,
              points,
              own,
              ext,
            };
          })
          .sort((a, b) => b.points - a.points || b.count - a.count);

        // 2. 部門賞ランキング（総部門賞数を第1キーで降順ソート）
        const vprizes = hako.islands
          .map((isl) => ({
            id: isl.id,
            name: isl.name,
            vprizes: isl.vprizes,
            total: isl.vprizes.reduce((a, b) => a + b, 0),
            rankPoint: isl.rankPoint,
          }))
          .sort((a, b) => b.total - a.total || b.rankPoint - a.rankPoint);

        // 3. 船撃沈ランキング（艦種別ポイント・ミサイル0.5倍・放棄島除外）
        const filteredShipSinks: Record<number, number> = {};
        const shipSinkRanking = hako.islands
          .map((isl) => {
            const detail = rankings.shipSinkDetails?.[isl.id];
            const byShip: number[] = Array(SHIP_RANKING_POINTS.length).fill(0);
            const byMissile: number[] = Array(SHIP_RANKING_POINTS.length).fill(
              0,
            );
            let points = 0;
            if (detail) {
              for (let s = 0; s < SHIP_RANKING_POINTS.length; s++) {
                const sv = detail.ship[s] ?? 0;
                const mv = detail.missile[s] ?? 0;
                byShip[s] = sv;
                byMissile[s] = mv;
                points += SHIP_RANKING_POINTS[s] * (sv + mv * 0.5);
              }
            } else {
              points = rankings.shipSinks[isl.id] ?? 0;
            }
            if (points > 0) {
              filteredShipSinks[isl.id] = points;
            }
            return {
              id: isl.id,
              name: isl.name,
              points,
              byShip,
              byMissile,
            };
          })
          .sort((a, b) => b.points - a.points);

        // 4. 賞金ランキング（6カテゴリ内訳・放棄島除外）
        const filteredPrizeMoney: Record<number, number> = {};
        const prizeMoneyRanking = hako.islands
          .map((isl) => {
            const detail = rankings.prizeMoneyDetails?.[isl.id];
            const breakdown: Record<string, number> = {};
            let total = 0;
            for (const cat of PRIZE_MONEY_CATEGORIES) {
              const val = detail?.[cat] ?? 0;
              breakdown[cat] = val;
              total += val;
            }
            if (total === 0 && (rankings.prizeMoney[isl.id] ?? 0) > 0) {
              total = rankings.prizeMoney[isl.id];
            }
            if (total > 0) {
              filteredPrizeMoney[isl.id] = total;
            }
            return {
              id: isl.id,
              name: isl.name,
              total,
              breakdown,
            };
          })
          .sort((a, b) => b.total - a.total);

        // 5. 最大人口ランキング
        const maxPop = Object.entries(rankings.maxPop)
          .map(([id, rec]) => ({ id: Number(id), ...rec }))
          .filter((rec) => activeIds.has(rec.id) || rec.pop > 0)
          .sort((a, b) => b.pop - a.pop);

        return c.json(
          {
            monsterKills,
            vprizes,
            maxPop,
            prizeMoney: filteredPrizeMoney,
            prizeMoneyRanking,
            shipSinks: filteredShipSinks,
            shipSinkRanking,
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
          money: i.money,
          food: i.food,
          ore: i.ore,
          oil: i.oil,
          weapon: i.weapon,
          farm: i.farm,
          factory: i.factory,
          mountain: i.mountain,
          tower: i.tower,
        }));
        const savedHistory = hako.community.worldStatsHistory ?? [];
        const currentSnapshot = computeWorldStatsSnapshot(hako);
        const worldStatsHistory =
          savedHistory.length > 0 &&
          savedHistory[savedHistory.length - 1]?.turn === currentSnapshot.turn
            ? savedHistory
            : [...savedHistory, currentSnapshot];
        const delayedCommands = hako.delayedCommands.map((dc) => ({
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
          },
          200,
        );
      })
      .post(
        "/history/logs",
        zValidator("json", historyLogsFilterSchema),
        async (c) => {
          const { turn, islandId, password } = c.req.valid("json");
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
          return c.json({ logs: filtered }, 200);
        },
      )
      // オーナープロフィール (/profiles)
      .get("/profiles", (c) => {
        const list = hako.islands
          .map((isl) => {
            const p = hako.community.profiles[isl.id];
            if (p?.hideProfile) return null;
            return {
              islandId: isl.id,
              islandName: isl.name,
              ownerName: isl.ownerName,
              bio: p?.bio ?? "",
              myhomeImage: sanitizeSafeUrl(p?.myhomeImage ?? ""),
              customBg: sanitizeSafeUrl(p?.customBg ?? ""),
              customCss: sanitizeCustomCss(p?.customCss ?? ""),
              lastModify: p?.lastModify ?? 0,
              address: p?.address ?? "",
              age: p?.age ?? "",
              sex: p?.sex ?? "",
              job: p?.job ?? "",
              email: p?.email ?? "",
              webTitle: p?.webTitle ?? "",
              webAddress: sanitizeSafeUrl(p?.webAddress ?? ""),
              photo: sanitizeSafeUrl(p?.photo ?? ""),
              bestWebsites: (p?.bestWebsites ?? [])
                .map(sanitizeSafeUrl)
                .filter(Boolean),
              useBgImage: p?.useBgImage ?? false,
            };
          })
          .filter((x) => x !== null)
          .sort((a, b) => b.lastModify - a.lastModify);
        return c.json({ profiles: list }, 200);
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
          const p = hako.community.profiles[id];
          return c.json(
            {
              ok: true,
              profile: p
                ? {
                    ...p,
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
                    webTitle: "",
                    webAddress: "",
                    photo: "",
                    bestWebsites: [],
                    useBgImage: false,
                  },
            },
            200,
          );
        },
      )
      .post(
        "/profiles/:id",
        zValidator("json", profileUpdateSchema),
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
          hako.community.profiles[id] = {
            islandId: id,
            bio: body.bio.slice(0, 500),
            myhomeImage: sanitizeSafeUrl(body.myhomeImage),
            customBg: sanitizeSafeUrl(body.customBg),
            customCss: sanitizeCustomCss(body.customCss),
            hideProfile: body.hideProfile,
            lastModify: Date.now(),
            address: (body.address ?? "").trim().slice(0, 80),
            age: (body.age ?? "").trim().slice(0, 16),
            sex: body.sex ?? "",
            job: (body.job ?? "").trim().slice(0, 80),
            email: (body.email ?? "").trim().slice(0, 100),
            webTitle: (body.webTitle ?? "").trim().slice(0, 80),
            webAddress: sanitizeSafeUrl(body.webAddress ?? ""),
            photo: sanitizeSafeUrl(body.photo ?? ""),
            bestWebsites: (body.bestWebsites ?? [])
              .slice(0, 3)
              .map(sanitizeSafeUrl)
              .filter(Boolean),
            useBgImage: body.useBgImage ?? false,
          };
          repo.saveCommunity(hako);
          return c.json(
            { ok: true, profile: hako.community.profiles[id] },
            200,
          );
        },
      )
      // 横断BBS (/lbbs)
      .post("/lbbs", zValidator("json", lbbsQuerySchema), async (c) => {
        const { masterPassword, viewerIslandId, password } =
          c.req.valid("json");
        const isMaster = masterPassword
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
            return c.json(apiErr("FORBIDDEN"), 403);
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
            const visible = canViewBbsEntry(parsed, isl.ally, {
              isOwner: verifiedViewerId === isl.id,
              isAdmin: isMaster,
              viewerIslandId: verifiedViewerId,
              viewerAlly,
            });
            const isSecret =
              parsed.postType === "secret" || parsed.postType === "ally_secret";
            if (!visible) {
              const secretCode = parsed.postType === "ally_secret" ? 2 : 1;
              entries.push({
                source: isl.name,
                sourceIslandId: isl.id,
                turn: parsed.turn,
                isRecent: parsed.turn >= recentThreshold,
                secret: true,
                masked: true,
                postType: parsed.postType,
                raw: `${secretCode}<<0>->- 極秘 -`,
              });
              continue;
            }
            entries.push({
              source: isl.name,
              sourceIslandId: isl.id,
              turn: parsed.turn,
              isRecent: parsed.turn >= recentThreshold,
              secret: isSecret,
              masked: false,
              postType: parsed.postType,
              speakerName: parsed.speakerName,
              speakerIslandId: parsed.speakerIslandId,
              raw: line,
            });
          }
        }
        for (const line of hako.oceanMap.bbs) {
          const parsed = parseBbsEntry(line);
          const turn = parsed?.turn ?? 0;
          entries.push({
            source: "Ocean",
            turn,
            isRecent: turn >= recentThreshold,
            secret: false,
            raw: line,
          });
        }
        for (const line of hako.spaceMap.bbs) {
          const parsed = parseBbsEntry(line);
          const turn = parsed?.turn ?? 0;
          entries.push({
            source: "Space",
            turn,
            isRecent: turn >= recentThreshold,
            secret: false,
            raw: line,
          });
        }
        return c.json({ entries }, 200);
      })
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
          if (!(await verifyMasterPassword(body.password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          const isl = getIsland(hako, body.islandId);
          if (!isl) return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          isl.presents[body.slot] =
            (isl.presents[body.slot] ?? 0) + (body.count ?? 1);
          repo.saveIslandAndHistory(hako, isl);
          return c.json({ ok: true, presents: isl.presents }, 200);
        },
      )
      .post(
        "/maintenance/freeze",
        zValidator("json", adminIslandTargetSchema),
        async (c) => {
          const body = c.req.valid("json");
          if (!(await verifyMasterPassword(body.password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          const isl = getIsland(hako, body.islandId);
          if (!isl) return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          if (isl.isBattleField) return c.json(apiErr("FORBIDDEN"), 400);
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
          if (!(await verifyMasterPassword(body.password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          const isl = getIsland(hako, body.islandId);
          if (!isl) return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          applyAdminPunish(hako, isl, body.kind);
          repo.saveAll(hako);
          return c.json({ ok: true }, 200);
        },
      )
      .post(
        "/maintenance/edit-land",
        zValidator("json", adminEditLandSchema),
        async (c) => {
          const body = c.req.valid("json");
          if (!(await verifyMasterPassword(body.password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          const isl = getIsland(hako, body.islandId);
          if (!isl) return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          if (
            body.x >= settings.islandSize ||
            body.y >= settings.islandSize ||
            !isValidEditLandKind(body.kind)
          ) {
            return c.json(apiErr("INVALID_COMMAND"), 400);
          }
          // kind2/value2 等をクリアして純粋な地形として書き換え、島指標を再計算
          isl.lands[body.x][body.y] = {
            kind: body.kind as LandKind,
            value: body.value,
          };
          estimateIsland(isl);
          repo.saveIslandAndHistory(hako, isl);
          return c.json({ ok: true }, 200);
        },
      )
      .post(
        "/maintenance/edit-island",
        zValidator("json", adminEditIslandSchema),
        async (c) => {
          const body = c.req.valid("json");
          if (!(await verifyMasterPassword(body.password))) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          const isl = getIsland(hako, body.islandId);
          if (!isl) return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          if (body.money !== undefined) isl.money = body.money;
          if (body.food !== undefined) isl.food = body.food;
          if (body.ore !== undefined) isl.ore = body.ore;
          if (body.oil !== undefined) isl.oil = body.oil;
          if (body.weapon !== undefined) isl.weapon = body.weapon;
          if (body.ally !== undefined) isl.ally = body.ally;
          if (body.evil !== undefined) isl.evil = body.evil;
          if (body.comment !== undefined) isl.comment = body.comment;
          repo.saveIslandAndHistory(hako, isl);
          return c.json({ ok: true }, 200);
        },
      )
      .post(
        "/maintenance/force-delete",
        zValidator("json", adminIslandTargetSchema),
        async (c) => {
          const body = c.req.valid("json");
          const isOk =
            (await verifyMasterPassword(body.password)) ||
            (await verifySpecialPassword(body.password));
          if (!isOk) {
            return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
          }
          const target = getIsland(hako, body.islandId);
          if (!target) {
            return c.json(apiErr("ISLAND_NOT_FOUND"), 404);
          }
          hako.islands = hako.islands.filter((i) => i.id !== body.islandId);
          delete hako.community.profiles[body.islandId];
          syncOceanMap(hako);
          pushHistoryEvent(hako, {
            v: 1,
            kind: "history.dead",
            island: target.name,
          });
          repo.saveAll(hako);
          return c.json({ ok: true }, 200);
        },
      )
      .post("/maintenance/bf", zValidator("json", adminBfSchema), async (c) => {
        const body = c.req.valid("json");
        if (!(await verifyMasterPassword(body.password))) {
          return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
        }
        const res = createBattleField(hako, body.name);
        if (!res.ok) return c.json({ errCode: res.errCode, err: res.err }, 400);
        const bf = getIsland(hako, res.id);
        if (bf) {
          const preset = body.preset ?? 1;
          if (preset >= 2 && preset <= 4) {
            bf.lands = buildBattleFieldPresetLands(preset);
          }
          const rawBfPass = body.bfPassword ?? body.islandPassword;
          if (rawBfPass && rawBfPass.length > 0) {
            bf.password = await encodepass(rawBfPass);
          }
          if (body.ownerName !== undefined) {
            bf.ownerName = body.ownerName.trim().slice(0, 40);
          }
          estimateIsland(bf);
          syncOceanMap(hako);
          pushHistoryEvent(hako, {
            v: 1,
            kind: "history.discover",
            island: bf.name,
          });
        }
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
          if (body.gameMode !== undefined) {
            settings.gameMode = body.gameMode;
            overrides.gameMode = body.gameMode;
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
          hako.community.settingsOverrides = overrides;
          repo.saveCommunity(hako);
          return c.json(
            {
              ok: true,
              gameSettings: {
                unitTime: settings.unitTime,
                lastTurn: settings.lastTurn,
                repeatTurn: settings.repeatTurn,
                gameMode: settings.gameMode,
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
      .post("/analyzer", zValidator("json", passwordSchema), async (c) => {
        const { password } = c.req.valid("json");
        if (!(await verifyMasterPassword(password))) {
          return c.json(apiErr("MASTER_PASSWORD_INVALID"), 403);
        }
        return c.json(hako.community.accessStats, 200);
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
            island.orderFlags = body.orderFlags;
          }
          if (body.ownerName !== undefined) {
            island.ownerName = body.ownerName;
          }
          if (body.commentLabels !== undefined) {
            island.commentLabels = body.commentLabels.filter(
              (s) => s.trim().length > 0,
            );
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
      .get("/rules", (c) => {
        return c.json(
          {
            ruleset: settings.ruleset,
            gameMode: settings.gameMode,
            unitTime: settings.unitTime,
            effectiveUnitTime: getEffectiveUnitTime(),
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
            possessThreshold: settings.possessThreshold,
            survivalInterval: settings.survivalInterval,
            survivalPrize: settings.survivalPrize,
            aidMinPop: settings.aidMinPop,
            attackRestrictTurn: settings.attackRestrictTurn,
            turnPrizeUnit: settings.turnPrizeUnit,
            eatenFood: settings.eatenFood,
            treeValue: settings.treeValue,
            oilMoney: settings.oilMoney,
            oilRatio: settings.oilRatio,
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
            },
            monsterName: settings.monsterName,
            monumentName: settings.monumentName,
          },
          200,
        );
      })
  );
}

export type AppType = ReturnType<typeof createApiRoutes>;
