import * as fs from "node:fs";
import * as path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import coms from "../core/coms";
import type Hakojima from "../core/Hakojima";
import type { Island } from "../core/Island";
import settings from "../core/settings";
import type { GameRepository } from "./db/repository";

const newIslandSchema = z.object({
  name: z.string(),
  password: z.string(),
  password2: z.string(),
});

const passwordSchema = z.object({
  password: z.string(),
});

const commandSchema = z.object({
  kind: z.number().int(),
  target: z.number().int(),
  x: z
    .number()
    .int()
    .min(0)
    .max(settings.islandSize - 1),
  y: z
    .number()
    .int()
    .min(0)
    .max(settings.islandSize - 1),
  arg: z.number().int().min(0),
});

const updateCommandsSchema = z.object({
  password: z.string(),
  commands: z.array(commandSchema).max(settings.commandMax),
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

function toOwnerIsland(island: Island, rank: number) {
  const { password: _password, ...safeIsland } = island;
  return { ...safeIsland, rank };
}

function maybeAdvanceTurn(hako: Hakojima, repo: GameRepository): void {
  if (hako.checkAndAdvanceTurn()) {
    repo.saveAll(hako);
    if (hako.islandTurn % settings.backupTurn === 0) {
      repo.createBackup(hako, settings.backupTimes);
    }
  }
}

export function createApiRoutes(hako: Hakojima, repo: GameRepository) {
  return new Hono()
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
    .get("/islands", (c) => {
      return c.json(hako.getSummary(), 200);
    })
    .get("/islands/names", (c) => {
      return c.json(hako.getIslandNames(), 200);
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
    .get("/debug", (c) => {
      if (hako.debugButton()) {
        repo.saveAll(hako);
        if (hako.islandTurn % settings.backupTurn === 0) {
          repo.createBackup(hako, settings.backupTimes);
        }
        return c.json({ ok: true }, 200);
      }
      return c.json({ err: "Debug not activated" }, 403);
    })
    .get("/debug/data", (c) => {
      const json = hako.getJSON();
      if (json) {
        return c.text(json, 200, {
          "Content-Type": "application/json; charset=utf-8",
        });
      }
      return c.json({ err: "Debug not activated" }, 403);
    })
    .get("/island/:id", (c) => {
      const id = Number.parseInt(c.req.param("id"), 10);
      if (Number.isNaN(id)) {
        return c.json({ err: "Island not found." }, 404);
      }
      const island = hako.getCamouflagedIsland(id);
      if (!island) {
        return c.json({ err: "Island not found." }, 404);
      }
      const minTurn = hako.islandTurn - settings.logMax + 1;
      const logs = hako.logData.getIslandLogs(id, false, minTurn);
      return c.json({ island, turn: hako.islandTurn, logs }, 200);
    })
    .post("/island/new", zValidator("json", newIslandSchema), (c) => {
      const body = c.req.valid("json");
      const ret = hako.newIslandMain(body);
      if (typeof ret === "number") {
        const island = hako.getIsland(ret);
        if (island) {
          repo.saveNewIsland(hako, island);
        }
        return c.json({ id: ret }, 200);
      }
      return c.json({ err: ret }, 400);
    })
    .post(
      "/island/:id/login",
      zValidator("json", passwordSchema),
      async (c) => {
        const id = Number.parseInt(c.req.param("id"), 10);
        if (Number.isNaN(id)) {
          return c.json({ err: "Island not found." }, 404);
        }
        const island = hako.getIsland(id);
        if (!island) {
          return c.json({ err: "Island not found." }, 404);
        }
        const { password } = c.req.valid("json");
        try {
          await hako.authIsland(id, password);
          const minTurn = hako.islandTurn - settings.logMax + 1;
          const logs = hako.logData.getIslandLogs(id, true, minTurn);
          return c.json(
            {
              island: toOwnerIsland(island, hako.getIslandRank(id)),
              turn: hako.islandTurn,
              logs,
            },
            200,
          );
        } catch {
          return c.json({ err: "Island Forbidden" }, 403);
        }
      },
    )
    .post(
      "/island/:id/command/get",
      zValidator("json", passwordSchema),
      async (c) => {
        const id = Number.parseInt(c.req.param("id"), 10);
        if (Number.isNaN(id)) {
          return c.json({ err: "Island not found." }, 404);
        }
        const island = hako.getIsland(id);
        if (!island) {
          return c.json({ err: "Island not found." }, 404);
        }
        const { password } = c.req.valid("json");
        try {
          await hako.authIsland(id, password);
          return c.json({ commands: island.commands }, 200);
        } catch {
          return c.json({ err: "Island Forbidden" }, 403);
        }
      },
    )
    .post(
      "/island/:id/command/update",
      zValidator("json", updateCommandsSchema),
      async (c) => {
        const id = Number.parseInt(c.req.param("id"), 10);
        if (Number.isNaN(id)) {
          return c.json({ err: "Island not found." }, 404);
        }
        const island = hako.getIsland(id);
        if (!island) {
          return c.json({ err: "Island not found." }, 404);
        }
        const { password, commands } = c.req.valid("json");
        for (const cmd of commands) {
          if (!coms.isExecutableCommand(cmd.kind)) {
            return c.json({ err: "Invalid command kind" }, 400);
          }
        }
        try {
          await hako.authIsland(id, password);
          const normalized = [...commands];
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
          return c.json({ err: "Island Forbidden" }, 403);
        }
      },
    )
    .post(
      "/island/:id/comment",
      zValidator("json", commentSchema),
      async (c) => {
        const id = Number.parseInt(c.req.param("id"), 10);
        if (Number.isNaN(id)) {
          return c.json({ err: "Island not found." }, 404);
        }
        const island = hako.getIsland(id);
        if (!island) {
          return c.json({ err: "Island not found." }, 404);
        }
        const { password, comment } = c.req.valid("json");
        const res = await hako.updateComment(id, password, comment);
        if ("err" in res) {
          return c.json({ err: res.err }, 403);
        }
        repo.saveIslandAndHistory(hako, island);
        return c.json({ ok: true, comment: island.comment }, 200);
      },
    )
    .post(
      "/island/:id/change",
      zValidator("json", changeIslandSchema),
      async (c) => {
        const id = Number.parseInt(c.req.param("id"), 10);
        if (Number.isNaN(id)) {
          return c.json({ err: "Island not found." }, 404);
        }
        const island = hako.getIsland(id);
        if (!island) {
          return c.json({ err: "Island not found." }, 404);
        }
        const body = c.req.valid("json");
        const res = await hako.changeIslandInfo({ id, ...body });
        if ("err" in res) {
          const status = res.err === "パスワードが違います。" ? 403 : 400;
          return c.json({ err: res.err }, status);
        }
        repo.saveIslandAndHistory(hako, island);
        return c.json({ ok: true }, 200);
      },
    )
    .post("/island/:id/bbs", zValidator("json", postBbsSchema), async (c) => {
      const id = Number.parseInt(c.req.param("id"), 10);
      if (Number.isNaN(id)) {
        return c.json({ err: "Island not found." }, 404);
      }
      if (settings.useLbbs === 0) {
        return c.json({ err: "Local BBS is disabled." }, 403);
      }
      const island = hako.getIsland(id);
      if (!island) {
        return c.json({ err: "Island not found." }, 404);
      }
      const body = c.req.valid("json");
      const res = await hako.postBbs(id, body);
      if ("err" in res) {
        const status = res.err === "パスワードが違います。" ? 403 : 400;
        return c.json({ err: res.err }, status);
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
          return c.json({ err: "Island not found." }, 404);
        }
        const island = hako.getIsland(id);
        if (!island) {
          return c.json({ err: "Island not found." }, 404);
        }
        const body = c.req.valid("json");
        const res = await hako.deleteBbs(id, body);
        if ("err" in res) {
          return c.json({ err: res.err }, 403);
        }
        repo.saveBbs(id, res.bbs);
        return c.json({ ok: true, bbs: res.bbs }, 200);
      },
    )
    .post("/maintenance/status", zValidator("json", passwordSchema), (c) => {
      const { password } = c.req.valid("json");
      if (password !== settings.masterPassword) {
        return c.json({ err: "Master password invalid" }, 403);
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
    })
    .post("/maintenance/reset", zValidator("json", passwordSchema), (c) => {
      const { password } = c.req.valid("json");
      if (password !== settings.masterPassword) {
        return c.json({ err: "Master password invalid" }, 403);
      }
      hako.reset();
      repo.saveAll(hako);
      return c.json(
        {
          ok: true,
          islandTurn: hako.islandTurn,
          islandLastTime: hako.islandLastTime,
        },
        200,
      );
    })
    .post("/maintenance/time", zValidator("json", timeSchema), (c) => {
      const { password, islandLastTime } = c.req.valid("json");
      if (password !== settings.masterPassword) {
        return c.json({ err: "Master password invalid" }, 403);
      }
      hako.islandLastTime = islandLastTime;
      repo.saveGameState(hako);
      return c.json({ ok: true, islandLastTime: hako.islandLastTime }, 200);
    })
    .post(
      "/maintenance/backup/create",
      zValidator("json", passwordSchema),
      (c) => {
        const { password } = c.req.valid("json");
        if (password !== settings.masterPassword) {
          return c.json({ err: "Master password invalid" }, 403);
        }
        repo.createBackup(hako, settings.backupTimes);
        return c.json({ ok: true, backups: repo.listBackups() }, 200);
      },
    )
    .post(
      "/maintenance/backup/restore",
      zValidator("json", backupSlotSchema),
      (c) => {
        const { password, slot } = c.req.valid("json");
        if (password !== settings.masterPassword) {
          return c.json({ err: "Master password invalid" }, 403);
        }
        if (!repo.restoreBackup(slot, hako)) {
          return c.json({ err: "Backup not found" }, 404);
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
      (c) => {
        const { password, slot } = c.req.valid("json");
        if (password !== settings.masterPassword) {
          return c.json({ err: "Master password invalid" }, 403);
        }
        if (!repo.deleteBackup(slot)) {
          return c.json({ err: "Backup not found" }, 404);
        }
        return c.json({ ok: true, backups: repo.listBackups() }, 200);
      },
    );
}

export type AppType = ReturnType<typeof createApiRoutes>;

export function createApp(hako: Hakojima, repo: GameRepository): Hono {
  const app = new Hono();
  const api = createApiRoutes(hako, repo);

  app.route("/", api);

  app.use("/img/*", serveStatic({ root: "./static" }));

  const distWebDir = path.resolve(process.cwd(), "dist/web");
  const indexHtmlPath = path.join(distWebDir, "index.html");
  if (fs.existsSync(indexHtmlPath)) {
    app.use("/*", serveStatic({ root: "./dist/web" }));
    app.get("*", (c) => {
      return c.html(fs.readFileSync(indexHtmlPath, "utf-8"));
    });
  }

  return app;
}
