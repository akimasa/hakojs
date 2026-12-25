import * as fs from "node:fs";
import * as path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import type Hakojima from "../core/Hakojima";
import { type ApiRoutesOptions, type AppType, createApiRoutes } from "./api";
import type { GameRepository } from "./db/repository";

export { type ApiRoutesOptions, type AppType, createApiRoutes };

export function createApp(
  hako: Hakojima,
  repo: GameRepository,
  options?: ApiRoutesOptions,
): Hono {
  const app = new Hono();
  const api = createApiRoutes(hako, repo, {
    cpuUsage: () => process.cpuUsage(),
    ...options,
  });

  // PBKDF2 等の非同期処理中に複数リクエストが競合して不整合や SQLite ロックを起こさないよう、
  // /api 以下のリクエストを FIFO キューで単一直列化する（worker.ts の HakojimaWorld と同等の排他制御）。
  let apiQueue: Promise<void> = Promise.resolve();
  app.use("/api/*", async (_c, next) => {
    let release!: () => void;
    const nextTurn = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = apiQueue;
    apiQueue = nextTurn;
    await prev;
    try {
      await next();
    } finally {
      release();
    }
  });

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
