import * as fs from "node:fs";
import * as path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import type Hakojima from "../core/Hakojima";
import { type AppType, createApiRoutes } from "./api";
import type { GameRepository } from "./db/repository";

export { type AppType, createApiRoutes };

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
