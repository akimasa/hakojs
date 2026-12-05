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

function toOwnerIsland(island: Island) {
  const { password: _password, ...safeIsland } = island;
  return safeIsland;
}

export function createApiRoutes(hako: Hakojima, repo: GameRepository) {
  return new Hono()
    .basePath("/api")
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
      return c.json(hako.logData.getLog(), 200);
    })
    .get("/debug", (c) => {
      if (hako.debugButton()) {
        repo.saveAll(hako);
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
      return c.json({ island, turn: hako.islandTurn }, 200);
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
          return c.json(
            { island: toOwnerIsland(island), turn: hako.islandTurn },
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
        try {
          await hako.authIsland(id, password);
          island.commands = commands;
          repo.saveCommands(id, commands);
          return c.json({ ok: true }, 200);
        } catch {
          return c.json({ err: "Island Forbidden" }, 403);
        }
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
