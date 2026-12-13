import { DurableObject } from "cloudflare:workers";
import { applyPersistedGameSettings } from "../core/community";
import Hakojima from "../core/Hakojima";
import {
  applySettingsOverrides,
  isValidRuleset,
  resetSettingsToDefaults,
  type Settings,
} from "../core/settings";
import { resetWorld } from "../core/snapshot";
import {
  createApiRoutes,
  PITR_MAX_RETENTION_DAYS,
  PITR_RESTART_HEADER,
  type PitrController,
} from "./api";
import { DurableObjectSqlDriver } from "./db/do-driver";
import { GameRepository } from "./db/repository";

export interface Env {
  HAKOJIMA_WORLD: DurableObjectNamespace<HakojimaWorld>;
  ASSETS: Fetcher;
  MASTER_PASSWORD?: string;
  SPECIAL_PASSWORD?: string;
  GUEST_PASSWORD?: string;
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
  if (env.GUEST_PASSWORD) {
    overrides.guestPassword = env.GUEST_PASSWORD;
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
  private pendingPitrRestart = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    resetSettingsToDefaults();
    applyEnvSettings(env);
    const driver = new DurableObjectSqlDriver(ctx.storage);
    this.repo = new GameRepository(driver);
    this.hako = new Hakojima();

    const pitr: PitrController = {
      getStatus: async () => {
        try {
          const currentBookmark = await this.ctx.storage.getCurrentBookmark();
          return {
            supported: true,
            available: true,
            maxRetentionDays: PITR_MAX_RETENTION_DAYS,
            currentBookmark,
          };
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          return {
            supported: true,
            available: false,
            maxRetentionDays: PITR_MAX_RETENTION_DAYS,
            currentBookmark: null,
            unavailableReason: reason,
          };
        }
      },
      getCurrentBookmark: async () => this.ctx.storage.getCurrentBookmark(),
      getBookmarkForTime: async (timestampMs: number) =>
        this.ctx.storage.getBookmarkForTime(timestampMs),
      restoreBookmark: async (bookmark: string) => {
        const undoBookmark =
          await this.ctx.storage.onNextSessionRestoreBookmark(bookmark);
        this.pendingPitrRestart = true;
        return {
          restoredBookmark: bookmark,
          undoBookmark,
          requiresRestart: true,
        };
      },
    };

    // Cloudflare Workers では SQLite DO の PITR を利用するため、
    // ターン進行時のバックアップスロットへの自動バックアップは無効化する（手動バックアップのみ許可）。
    this.api = createApiRoutes(this.hako, this.repo, {
      autoBackupOnTurn: false,
      pitr,
    });

    ctx.blockConcurrencyWhile(async () => {
      this.repo.initSchema();
      if (this.repo.hasState()) {
        this.repo.loadInto(this.hako);
        applyPersistedGameSettings(this.hako);
      } else {
        resetWorld(this.hako);
        this.repo.saveAll(this.hako);
      }
    });
  }

  public override async fetch(request: Request): Promise<Response> {
    const run = this.queue.then(() => {
      if (this.pendingPitrRestart) {
        this.ctx.abort("PITR restore pending");
      }
      return this.api.fetch(request);
    });
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  public async restartAfterPitr(): Promise<void> {
    if (this.pendingPitrRestart) {
      this.ctx.abort("PITR restore");
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      const id = env.HAKOJIMA_WORLD.idFromName("default");
      const stub = env.HAKOJIMA_WORLD.get(id);
      const response = await stub.fetch(request);
      if (response.headers.get(PITR_RESTART_HEADER) === "1") {
        // ctx.abort() の前にレスポンス本文を読み切ってから DO を再起動する
        const bodyText = await response.text();
        const headers = new Headers(response.headers);
        headers.delete(PITR_RESTART_HEADER);
        try {
          await stub.restartAfterPitr();
        } catch {
          // ctx.abort() による意図的なセッション終了を吸収する
        }
        return new Response(bodyText, {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
      }
      return response;
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
