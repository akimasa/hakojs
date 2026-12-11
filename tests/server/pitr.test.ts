import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Hakojima from "../../src/core/Hakojima";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../src/core/settings";
import {
  PITR_MAX_RETENTION_DAYS,
  PITR_RESTART_HEADER,
  type PitrController,
  validatePitrTimestampMs,
} from "../../src/server/api";
import { type ApiRoutesOptions, createApp } from "../../src/server/app";
import { openNodeRepository } from "../../src/server/db/node-driver";
import type { GameRepository } from "../../src/server/db/repository";

describe("PITR & autoBackupOnTurn API behavior", () => {
  const repos: GameRepository[] = [];

  function setupServer(options?: ApiRoutesOptions) {
    const repo = openNodeRepository(":memory:");
    repos.push(repo);
    const hako = new Hakojima();
    repo.saveAll(hako);
    const app = createApp(hako, repo, options);
    return { app, hako, repo };
  }

  beforeEach(() => {
    applyRuleset("classic");
  });

  afterEach(() => {
    resetSettingsToDefaults();
    while (repos.length > 0) {
      repos.pop()?.close();
    }
  });

  it("skips automatic backups on turn advance and /api/debug when autoBackupOnTurn is false, while keeping manual backups working", async () => {
    settings.backupTurn = 1;
    settings.backupTimes = 5;
    settings.debug = 1;

    const { app, hako, repo } = setupServer({ autoBackupOnTurn: false });

    // Backdate last update so /api/islands triggers maybeAdvanceTurn
    hako.islandLastTime = Date.now() - settings.unitTime * 1000 - 1000;
    repo.saveGameState(hako);

    const summaryRes = await app.request("/api/islands");
    expect(summaryRes.status).toBe(200);
    expect(hako.islandTurn).toBe(2);
    expect(repo.listBackups()).toHaveLength(0);

    // /api/debug also advances turn without creating an automatic backup
    const debugRes = await app.request("/api/debug");
    expect(debugRes.status).toBe(200);
    expect(hako.islandTurn).toBe(3);
    expect(repo.listBackups()).toHaveLength(0);

    // Status reflects autoBackupOnTurn: false
    const statusRes = await app.request("/api/maintenance/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(statusRes.status).toBe(200);
    const statusBody = (await statusRes.json()) as {
      autoBackupOnTurn: boolean;
      backups: unknown[];
      pitr: { supported: boolean; available: boolean };
    };
    expect(statusBody.autoBackupOnTurn).toBe(false);
    expect(statusBody.backups).toHaveLength(0);
    expect(statusBody.pitr.supported).toBe(false);

    // Manual backup via maintenance endpoint still works
    const manualRes = await app.request("/api/maintenance/backup/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(manualRes.status).toBe(200);
    expect(repo.listBackups()).toHaveLength(1);
    expect(repo.listBackups()[0]?.turn).toBe(3);
  });

  it("still creates automatic backups on turn advance when autoBackupOnTurn is default (true)", async () => {
    settings.backupTurn = 1;
    settings.backupTimes = 5;
    settings.debug = 1;

    const { app, repo } = setupServer();
    const debugRes = await app.request("/api/debug");
    expect(debugRes.status).toBe(200);
    expect(repo.listBackups()).toHaveLength(1);
  });

  it("returns 501 PITR_NOT_SUPPORTED when PITR controller is not provided", async () => {
    const { app } = setupServer();

    const badAuth = await app.request("/api/maintenance/pitr/bookmark", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "wrong" }),
    });
    expect(badAuth.status).toBe(403);
    expect(await badAuth.json()).toMatchObject({
      errCode: "MASTER_PASSWORD_INVALID",
    });

    const bmRes = await app.request("/api/maintenance/pitr/bookmark", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(bmRes.status).toBe(501);
    expect(await bmRes.json()).toMatchObject({
      errCode: "PITR_NOT_SUPPORTED",
    });

    const restoreRes = await app.request("/api/maintenance/pitr/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        bookmark: "bm-1",
      }),
    });
    expect(restoreRes.status).toBe(501);
    expect(await restoreRes.json()).toMatchObject({
      errCode: "PITR_NOT_SUPPORTED",
    });
  });

  it("supports PITR status, bookmark lookup, timestamp validation, and restore with restart header", async () => {
    const getCurrentBookmark = vi.fn(async () => "bm-current-001");
    const getBookmarkForTime = vi.fn(
      async (ts: number) => `bm-at-${Math.floor(ts / 1000)}`,
    );
    const restoreBookmark = vi.fn(async (bookmark: string) => ({
      restoredBookmark: bookmark,
      undoBookmark: "bm-undo-999",
      requiresRestart: true,
    }));

    const pitr: PitrController = {
      getStatus: async () => ({
        supported: true,
        available: true,
        maxRetentionDays: PITR_MAX_RETENTION_DAYS,
        currentBookmark: await getCurrentBookmark(),
      }),
      getCurrentBookmark,
      getBookmarkForTime,
      restoreBookmark,
    };

    const { app } = setupServer({ autoBackupOnTurn: false, pitr });

    // Status exposes PITR metadata
    const statusRes = await app.request("/api/maintenance/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as {
      autoBackupOnTurn: boolean;
      pitr: {
        supported: boolean;
        available: boolean;
        maxRetentionDays: number;
        currentBookmark: string | null;
      };
    };
    expect(statusJson.autoBackupOnTurn).toBe(false);
    expect(statusJson.pitr).toEqual({
      supported: true,
      available: true,
      maxRetentionDays: 30,
      currentBookmark: "bm-current-001",
    });

    // Current bookmark lookup
    const curBmRes = await app.request("/api/maintenance/pitr/bookmark", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(curBmRes.status).toBe(200);
    expect(await curBmRes.json()).toMatchObject({
      ok: true,
      bookmark: "bm-current-001",
    });

    // Reject future timestamp
    const futureRes = await app.request("/api/maintenance/pitr/bookmark", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        timestamp: Date.now() + 60_000,
      }),
    });
    expect(futureRes.status).toBe(400);
    expect(await futureRes.json()).toMatchObject({
      errCode: "PITR_INVALID_TIMESTAMP",
    });

    // Reject timestamp older than 30 days
    const tooOldRes = await app.request("/api/maintenance/pitr/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        timestamp: Date.now() - 31 * 24 * 60 * 60 * 1000,
      }),
    });
    expect(tooOldRes.status).toBe(400);
    expect(await tooOldRes.json()).toMatchObject({
      errCode: "PITR_TIMESTAMP_OUT_OF_RANGE",
    });

    // Restore by valid timestamp
    const oneHourAgo = Date.now() - 60 * 60 * 1000;
    const restoreTimeRes = await app.request("/api/maintenance/pitr/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        timestamp: oneHourAgo,
      }),
    });
    expect(restoreTimeRes.status).toBe(200);
    expect(restoreTimeRes.headers.get(PITR_RESTART_HEADER)).toBe("1");
    expect(getBookmarkForTime).toHaveBeenCalledWith(oneHourAgo);
    expect(restoreBookmark).toHaveBeenCalledWith(
      `bm-at-${Math.floor(oneHourAgo / 1000)}`,
    );
    expect(await restoreTimeRes.json()).toEqual({
      ok: true,
      restoredBookmark: `bm-at-${Math.floor(oneHourAgo / 1000)}`,
      undoBookmark: "bm-undo-999",
      timestamp: oneHourAgo,
    });

    // Restore directly by bookmark (e.g. Undo)
    getBookmarkForTime.mockClear();
    restoreBookmark.mockClear();
    const restoreBmRes = await app.request("/api/maintenance/pitr/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        bookmark: "bm-undo-999",
      }),
    });
    expect(restoreBmRes.status).toBe(200);
    expect(restoreBmRes.headers.get(PITR_RESTART_HEADER)).toBe("1");
    expect(getBookmarkForTime).not.toHaveBeenCalled();
    expect(restoreBookmark).toHaveBeenCalledWith("bm-undo-999");
    expect(await restoreBmRes.json()).toEqual({
      ok: true,
      restoredBookmark: "bm-undo-999",
      undoBookmark: "bm-undo-999",
    });
  });

  it("maps local development NotSupportedError to 503 PITR_UNAVAILABLE", async () => {
    const pitr: PitrController = {
      getStatus: async () => ({
        supported: true,
        available: false,
        maxRetentionDays: 30,
        currentBookmark: null,
        unavailableReason: "PITR is not supported in local development",
      }),
      getCurrentBookmark: async () => {
        throw new Error("PITR is not supported in local development");
      },
      getBookmarkForTime: async () => {
        throw new Error("PITR is not supported in local development");
      },
      restoreBookmark: async () => {
        throw new Error("PITR is not supported in local development");
      },
    };

    const { app } = setupServer({ autoBackupOnTurn: false, pitr });
    const res = await app.request("/api/maintenance/pitr/bookmark", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({
      errCode: "PITR_UNAVAILABLE",
      detail: "PITR is not supported in local development",
    });
  });

  it("validates PITR timestamp boundaries accurately", () => {
    const now = Date.UTC(2026, 11, 9, 12, 0, 0);
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    expect(validatePitrTimestampMs(now, now)).toBeNull();
    expect(validatePitrTimestampMs(now - thirtyDaysMs, now)).toBeNull();
    expect(validatePitrTimestampMs(now + 1, now)).toBe(
      "PITR_INVALID_TIMESTAMP",
    );
    expect(validatePitrTimestampMs(-1, now)).toBe("PITR_INVALID_TIMESTAMP");
    expect(validatePitrTimestampMs(now - thirtyDaysMs - 1, now)).toBe(
      "PITR_TIMESTAMP_OUT_OF_RANGE",
    );
  });
});
