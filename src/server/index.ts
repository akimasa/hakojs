import * as fs from "node:fs";
import * as path from "node:path";
import { serve } from "@hono/node-server";
import Hakojima from "../core/Hakojima";
import {
  applySettingsOverrides,
  isValidRuleset,
  type Settings,
} from "../core/settings";
import { resetWorld } from "../core/snapshot";
import { createApp } from "./app";
import { openNodeRepository } from "./db/node-driver";

function loadNodeSettingsOverrides(): void {
  const settingsPath = process.env.SETTINGS_PATH
    ? path.resolve(process.env.SETTINGS_PATH)
    : path.resolve(process.cwd(), "settings.json");

  if (fs.existsSync(settingsPath)) {
    const parsed = JSON.parse(
      fs.readFileSync(settingsPath, "utf-8"),
    ) as Partial<Settings>;
    applySettingsOverrides(parsed);
  }
  // settings.json が存在しない場合は settings.sample.json 由来の defaultSettings をそのまま使用する

  const overrides: Partial<Settings> = {};
  if (process.env.MASTER_PASSWORD) {
    overrides.masterPassword = process.env.MASTER_PASSWORD;
  }
  if (process.env.SPECIAL_PASSWORD) {
    overrides.specialPassword = process.env.SPECIAL_PASSWORD;
  }
  if (process.env.GUEST_PASSWORD) {
    overrides.guestPassword = process.env.GUEST_PASSWORD;
  }
  if (process.env.DEBUG !== undefined) {
    const debugVal = Number.parseInt(process.env.DEBUG, 10);
    if (!Number.isNaN(debugVal)) {
      overrides.debug = debugVal;
    }
  }
  if (isValidRuleset(process.env.RULESET)) {
    overrides.ruleset = process.env.RULESET;
  }
  if (Object.keys(overrides).length > 0) {
    applySettingsOverrides(overrides);
  }
}

loadNodeSettingsOverrides();

const dbPath = process.env.DB_PATH || "data/hakojs.db";
const port = Number.parseInt(process.env.PORT || "3000", 10);

const repo = openNodeRepository(dbPath);
const hako = new Hakojima();

if (repo.hasState()) {
  repo.loadInto(hako);
} else {
  resetWorld(hako);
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
