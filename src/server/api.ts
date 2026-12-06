import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import coms from "../core/coms";
import type Hakojima from "../core/Hakojima";
import type { Island } from "../core/Island";
import {
  changeIslandInfo,
  createNewIsland,
  deleteIslandBbs,
  postIslandBbs,
  updateIslandComment,
} from "../core/islandActions";
import { verifyMasterPassword } from "../core/lib";
import {
  authIsland,
  getCamouflagedIsland,
  getIsland,
  getIslandNames,
  getIslandRank,
  getSummary,
} from "../core/queries";
import settings from "../core/settings";
import { getDebugSnapshotJson, resetWorld } from "../core/snapshot";
import { checkAndAdvanceTurn, debugAdvanceTurn } from "../core/turn/engine";
import { type ErrorCode, formatError } from "../i18n";
import type { GameRepository } from "./db/repository";

const newIslandSchema = z.object({
  name: z.string(),
  password: z.string(),
  password2: z.string(),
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
});

const postBbsSchema = z.object({
  mode: z.enum(["tourist", "owner"]),
  name: z.string(),
  message: z.string(),
  password: z.string().optional(),
});

const deleteBbsSchema = z.object({
  index: z.number().int().min(0),
  password: z.string(),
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

function apiErr(errCode: ErrorCode) {
  return { errCode, err: formatError(errCode) };
}

function toOwnerIsland(island: Island, rank: number) {
  const { password: _password, ...safeIsland } = island;
  return { ...safeIsland, rank };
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
  return (
    new Hono()
      .basePath("/api")
      .use("*", async (c, next) => {
        const reqPath = c.req.path;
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
        return c.json(coms.coms, 200);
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
        const topIds = hako.islands.slice(0, 5).map((i) => i.id);
        return c.json(
          {
            spaceMap: hako.spaceMap,
            topIds,
            islands: hako.islands.map((i) => ({
              id: i.id,
              name: i.name,
              satellites: i.satellites,
              spaceDissatisfaction: i.spaceDissatisfaction,
            })),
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
                island: toOwnerIsland(island, getIslandRank(hako, id)),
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
        return c.json({ ok: true, bbs: res.bbs }, 200);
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
          return c.json({ ok: true, bbs: res.bbs }, 200);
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
              backups: repo.listBackups(),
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
  );
}

export type AppType = ReturnType<typeof createApiRoutes>;
