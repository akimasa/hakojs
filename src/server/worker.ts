import { DurableObject } from "cloudflare:workers";
import Hakojima from "../core/Hakojima";
import {
  applySettingsOverrides,
  isValidRuleset,
  type Settings,
} from "../core/settings";
import { resetWorld } from "../core/snapshot";
import { createApiRoutes } from "./api";
import { DurableObjectSqlDriver } from "./db/do-driver";
import { GameRepository } from "./db/repository";

export interface Env {
  HAKOJIMA_WORLD: DurableObjectNamespace<HakojimaWorld>;
  ASSETS: Fetcher;
  MASTER_PASSWORD?: string;
  SPECIAL_PASSWORD?: string;
  DEBUG?: string;
  RULESET?: string;
}

function applyEnvSettings(env: Env): void {
  const overrides: Partial<Settings> = {};
  if (env.MASTER_PASSWORD) {
    overrides.masterPassword = env.MASTER_PASSWORD;
  }
  if (env.SPECIAL_PASSWORD) {
    overrides.specialPassword = env.SPECIAL_PASSWORD;
  }
  if (env.DEBUG !== undefined) {
    const debugVal = Number.parseInt(env.DEBUG, 10);
    if (!Number.isNaN(debugVal)) {
      overrides.debug = debugVal;
    }
  }
  if (isValidRuleset(env.RULESET)) {
    overrides.ruleset = env.RULESET;
  }
  if (Object.keys(overrides).length > 0) {
    applySettingsOverrides(overrides);
  }
}

export class HakojimaWorld extends DurableObject<Env> {
  private readonly hako: Hakojima;
  private readonly repo: GameRepository;
  private readonly api: ReturnType<typeof createApiRoutes>;
  private queue: Promise<void> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    applyEnvSettings(env);
    const driver = new DurableObjectSqlDriver(ctx.storage);
    this.repo = new GameRepository(driver);
    this.hako = new Hakojima();
    this.api = createApiRoutes(this.hako, this.repo);

    ctx.blockConcurrencyWhile(async () => {
      this.repo.initSchema();
      if (this.repo.hasState()) {
        this.repo.loadInto(this.hako);
      } else {
        resetWorld(this.hako);
        this.repo.saveAll(this.hako);
      }
    });
  }

  public override async fetch(request: Request): Promise<Response> {
    const run = this.queue.then(() => this.api.fetch(request));
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const id = env.HAKOJIMA_WORLD.idFromName("default");
      const stub = env.HAKOJIMA_WORLD.get(id);
      return stub.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
