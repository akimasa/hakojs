import { serve } from "@hono/node-server";
import Hakojima from "../core/Hakojima";
import { createApp } from "./app";
import { GameRepository } from "./db/repository";

const dbPath = process.env.DB_PATH || "data/hakojs.db";
const port = Number.parseInt(process.env.PORT || "3000", 10);

const repo = GameRepository.open(dbPath);
const hako = new Hakojima();

if (repo.hasState()) {
  repo.loadInto(hako);
} else {
  repo.saveAll(hako);
}

const app = createApp(hako, repo);

const server = serve(
  {
    fetch: app.fetch,
    port,
  },
  (info) => {
    console.log(`hakojs server listening on http://localhost:${info.port}`);
  },
);

function shutdown() {
  server.close(() => {
    repo.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
