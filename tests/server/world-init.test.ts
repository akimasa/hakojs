import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { recordAccessStat } from "../../src/core/community";
import coms from "../../src/core/coms";
import Hakojima from "../../src/core/Hakojima";
import type { DelayedCommand } from "../../src/core/Island";
import { lands as LandKind } from "../../src/core/Island";
import { createNewIsland } from "../../src/core/islandActions";
import { getIsland } from "../../src/core/queries";
import { applyRuleset, resetSettingsToDefaults } from "../../src/core/settings";
import { resetWorld } from "../../src/core/snapshot";
import { openNodeRepository } from "../../src/server/db/node-driver";
import type { GameRepository } from "../../src/server/db/repository";

describe("qhako 5.54 parity (agent-02 server: repository & world init)", () => {
  const repos: GameRepository[] = [];

  function openMemoryRepo(): GameRepository {
    const repo = openNodeRepository(":memory:");
    repos.push(repo);
    return repo;
  }

  beforeEach(() => {
    applyRuleset("qhako");
  });

  afterEach(() => {
    resetSettingsToDefaults();
    while (repos.length > 0) {
      repos.pop()?.close();
    }
  });

  it("preserves delayed command turn2 and tx=0/ty=0 coordinates across SQLite round-trip", async () => {
    const repo = openMemoryRepo();
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "ZeroCoordIsl",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const isl = getIsland(hako, res.id);
    expect(isl).toBeDefined();
    if (!isl) return;

    // 通常コマンドの tx=0, ty=0 と undefined の区別が維持されること
    isl.commands[0] = {
      kind: coms.coms.warp.id,
      target: isl.id,
      x: 5,
      y: 5,
      arg: 0,
      tx: 0,
      ty: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.prepare.id,
      target: isl.id,
      x: 3,
      y: 4,
      arg: 0,
    };

    // ターン差命令の turn2 と tx=0, ty=0 が維持されること
    const dc: DelayedCommand & { turn2?: number } = {
      executeTurn: 12,
      turn2: 2,
      islandId: isl.id,
      kind: coms.coms.colonyDrop.id,
      target: isl.id,
      x: 7,
      y: 8,
      arg: 1,
      tx: 0,
      ty: 0,
    };
    hako.delayedCommands.push(dc);

    repo.saveAll(hako);

    const restored = new Hakojima();
    expect(repo.loadInto(restored)).toBe(true);

    const rIsl = getIsland(restored, res.id);
    expect(rIsl?.commands[0]?.tx).toBe(0);
    expect(rIsl?.commands[0]?.ty).toBe(0);
    expect(rIsl?.commands[1]?.tx).toBeUndefined();
    expect(rIsl?.commands[1]?.ty).toBeUndefined();

    expect(restored.delayedCommands).toHaveLength(1);
    const rDc = restored.delayedCommands[0] as DelayedCommand & {
      turn2?: number;
    };
    expect(rDc.executeTurn).toBe(12);
    expect(rDc.turn2).toBe(2);
    expect(rDc.tx).toBe(0);
    expect(rDc.ty).toBe(0);
  });

  it("persists island esa and allex in serializeIslandMeta", async () => {
    const repo = openMemoryRepo();
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "MetaIsl",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const isl = getIsland(hako, res.id);
    if (!isl) return;
    isl.esa = 4;
    isl.allex = 1234;

    repo.saveAll(hako);

    const restored = new Hakojima();
    expect(repo.loadInto(restored)).toBe(true);
    const rIsl = getIsland(restored, res.id);
    expect(rIsl?.esa).toBe(4);
    expect(rIsl?.allex).toBe(1234);
  });

  it("persists accessStats via saveAccessStats and restores them on loadInto", () => {
    const repo = openMemoryRepo();
    const hako = new Hakojima();
    resetWorld(hako);
    repo.saveAll(hako);

    recordAccessStat(hako, "/api/island/1/login", {
      method: "POST",
      ip: "203.0.113.10",
      userAgent: "TestAgent/1.0",
    });
    repo.saveAccessStats(hako);

    const restored = new Hakojima();
    expect(repo.loadInto(restored)).toBe(true);
    expect(restored.community.accessStats.total).toBe(1);
    expect(restored.community.accessStats.recent[0]?.path).toBe(
      "/api/island/1/login",
    );
  });

  it("preserves settingsOverrides across resetWorld and populates ocean islands / tournament start turn", () => {
    applyRuleset("qhako", { gameMode: "tournament", maxIsland: 6 });
    const hako = new Hakojima();
    hako.community.settingsOverrides = {
      gameMode: "tournament",
      unitTime: 1800,
    };

    resetWorld(hako, Date.now(), () => 0.25);

    expect(hako.islandTurn).toBe(2);
    expect(hako.community.tournament.phase).toBe("qualifying");
    expect(hako.community.tournament.round).toBe(0);
    expect(hako.community.tournament.turnCount).toBe(0);
    expect(hako.community.tournament.switchTurn).toBe(48);
    expect(hako.community.settingsOverrides).toEqual({
      gameMode: "tournament",
      unitTime: 1800,
    });
    const oceanIslands = hako.oceanMap.grid
      .flat()
      .filter((c) => c.kind === LandKind.OceanIsland);
    expect(oceanIslands.length).toBeGreaterThan(0);
  });

  it("initializes tournament state with custom yosenTurn on resetWorld and keeps idle in normal mode", () => {
    applyRuleset("qhako", { gameMode: "tournament_monster", yosenTurn: 60 });
    const hako = new Hakojima();
    resetWorld(hako, Date.now(), () => 0.25);
    expect(hako.islandTurn).toBe(2);
    expect(hako.community.tournament).toMatchObject({
      phase: "qualifying",
      round: 0,
      turnCount: 0,
      switchTurn: 60,
    });

    applyRuleset("qhako", { gameMode: "normal" });
    resetWorld(hako, Date.now(), () => 0.25);
    expect(hako.islandTurn).toBe(1);
    expect(hako.community.tournament.phase).toBe("idle");
    expect(hako.community.tournament.switchTurn).toBeUndefined();
  });
});
