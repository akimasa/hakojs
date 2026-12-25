import { afterEach, describe, expect, it } from "vitest";
import Hakojima from "../../src/core/Hakojima";
import { type Land, lands as LandKind } from "../../src/core/Island";
import { createNewIsland } from "../../src/core/islandActions";
import settings from "../../src/core/settings";
import { resetWorld } from "../../src/core/snapshot";
import { createApp } from "../../src/server/app";
import { openNodeRepository } from "../../src/server/db/node-driver";
import type { GameRepository } from "../../src/server/db/repository";

describe("Maintenance ocean map preview & apply API", () => {
  const repos: GameRepository[] = [];

  afterEach(() => {
    while (repos.length > 0) {
      repos.pop()?.close();
    }
  });

  async function setup() {
    const repo = openNodeRepository(":memory:");
    repos.push(repo);
    const hako = new Hakojima();
    resetWorld(hako);
    const r1 = await createNewIsland(hako, {
      name: "OceanA",
      password: "pw1",
      password2: "pw1",
    });
    const r2 = await createNewIsland(hako, {
      name: "OceanB",
      password: "pw2",
      password2: "pw2",
    });
    if (!r1.ok || !r2.ok) {
      throw new Error("Failed to create test islands");
    }
    // 旧版のシールド耐久 (引き継がれない) と海域BBS (保持される) を設定する
    for (let x = 0; x < hako.oceanMap.size; x++) {
      for (let y = 0; y < hako.oceanMap.size; y++) {
        const cell = hako.oceanMap.grid[x][y];
        if (cell.kind === LandKind.OceanPlayer && cell.value === r1.id) {
          cell.value2 = 3;
        }
      }
    }
    hako.oceanMap.bbs = ["0<Tester<1>1>Keep this ocean BBS message"];
    repo.saveAll(hako);
    const app = createApp(hako, repo);
    return { app, hako, repo, id1: r1.id, id2: r2.id };
  }

  it("previews regenerated ocean map without mutating current state and applies it cleanly", async () => {
    const { app, hako, repo, id1, id2 } = await setup();

    // 誤パスワードは 403
    const badPreview = await app.request("/api/maintenance/ocean/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "wrong-password" }),
    });
    expect(badPreview.status).toBe(403);

    const beforeGridJson = JSON.stringify(hako.oceanMap.grid);
    const previewRes = await app.request("/api/maintenance/ocean/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(previewRes.status).toBe(200);
    const previewBody = (await previewRes.json()) as {
      ok: boolean;
      size: number;
      grid: Land[][];
      currentGrid: Land[][];
      islandNames: Array<{ id: number; name: string }>;
    };
    expect(previewBody.ok).toBe(true);
    expect(previewBody.size).toBe(hako.oceanMap.size);
    // プレビューだけでは元の海域マップは変更されない
    expect(JSON.stringify(hako.oceanMap.grid)).toBe(beforeGridJson);
    expect(JSON.stringify(previewBody.currentGrid)).toBe(beforeGridJson);

    // 現役島2つが配置され、旧版のシールド耐久が引き継がれないこと
    const foundPlayers = new Map<
      number,
      { x: number; y: number; shield?: number }
    >();
    let uninhabitedCount = 0;
    const quadrants = new Set<string>();
    const half = previewBody.size / 2;
    for (let x = 0; x < previewBody.size; x++) {
      for (let y = 0; y < previewBody.size; y++) {
        const cell = previewBody.grid[x][y];
        if (cell.kind === LandKind.OceanPlayer) {
          foundPlayers.set(cell.value, { x, y, shield: cell.value2 });
          quadrants.add(`${x < half ? "L" : "R"}${y < half ? "T" : "B"}`);
        } else if (cell.kind === LandKind.OceanIsland) {
          uninhabitedCount++;
          quadrants.add(`${x < half ? "L" : "R"}${y < half ? "T" : "B"}`);
        }
      }
    }
    expect(foundPlayers.has(id1)).toBe(true);
    expect(foundPlayers.has(id2)).toBe(true);
    expect(foundPlayers.get(id1)?.shield).toBe(0);
    expect(uninhabitedCount).toBeGreaterThanOrEqual(4);
    // 4象限すべてに島が分散配置されていること
    expect(quadrants.size).toBe(4);

    // 不正グリッド（現役島欠落）は 400 で拒否
    const emptyGrid: Land[][] = Array.from({ length: previewBody.size }, () =>
      Array.from({ length: previewBody.size }, () => ({
        kind: LandKind.Sea,
        value: 0,
      })),
    );
    const badApply = await app.request("/api/maintenance/ocean/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        size: previewBody.size,
        grid: emptyGrid,
      }),
    });
    expect(badApply.status).toBe(400);

    // プレビュー結果を反映
    const applyRes = await app.request("/api/maintenance/ocean/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        size: previewBody.size,
        grid: previewBody.grid,
      }),
    });
    expect(applyRes.status).toBe(200);

    // 海域BBSが保持され、現役島の oceanX/oceanY が同期されていること
    expect(hako.oceanMap.bbs).toEqual([
      "0<Tester<1>1>Keep this ocean BBS message",
    ]);
    const isl1 = hako.islands.find((i) => i.id === id1);
    const isl2 = hako.islands.find((i) => i.id === id2);
    expect(isl1?.oceanX).toBe(foundPlayers.get(id1)?.x);
    expect(isl1?.oceanY).toBe(foundPlayers.get(id1)?.y);
    expect(isl2?.oceanX).toBe(foundPlayers.get(id2)?.x);
    expect(isl2?.oceanY).toBe(foundPlayers.get(id2)?.y);

    // SQLite 永続化されていること
    const reloaded = new Hakojima();
    expect(repo.loadInto(reloaded)).toBe(true);
    expect(reloaded.oceanMap.grid).toEqual(previewBody.grid);
    expect(reloaded.oceanMap.bbs).toEqual([
      "0<Tester<1>1>Keep this ocean BBS message",
    ]);
  });
});
