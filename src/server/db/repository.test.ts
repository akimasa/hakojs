import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import coms from "../../core/coms";
import Hakojima from "../../core/Hakojima";
import { lands as LandKind } from "../../core/Island";
import { createNewIsland } from "../../core/islandActions";
import { getIsland } from "../../core/queries";
import { turnMain } from "../../core/turn/engine";
import { formatHistoryText, getLocale } from "../../i18n";
import { NodeSqliteDriver, openNodeRepository } from "./node-driver";
import { GameRepository } from "./repository";

describe("GameRepository (SQLite with lands_json)", () => {
  const repos: GameRepository[] = [];

  function openMemoryRepo(): GameRepository {
    const repo = openNodeRepository(":memory:");
    repos.push(repo);
    return repo;
  }

  afterEach(() => {
    while (repos.length > 0) {
      repos.pop()?.close();
    }
  });

  it("initializes schema and round-trips full game state including lands_json, target_id, and history", async () => {
    const repo = openMemoryRepo();
    expect(repo.hasState()).toBe(false);

    const hako = new Hakojima();
    const res1 = await createNewIsland(hako, {
      name: "Alpha",
      password: "pw1",
      password2: "pw1",
    });
    const res2 = await createNewIsland(hako, {
      name: "Beta",
      password: "pw2",
      password2: "pw2",
    });
    if (!res1.ok || !res2.ok) {
      throw new Error("Failed to create test islands");
    }
    const id1 = res1.id;
    const id2 = res2.id;

    const island1 = getIsland(hako, id1);
    expect(island1).toBeDefined();
    if (!island1) return;

    island1.comment = "hello world";
    island1.bbs = ["0>1：Guest>first post", "1>1：Owner>second post"];
    island1.lands[3][4] = { kind: LandKind.Town, value: 42 };
    island1.commands[0] = {
      kind: coms.coms.money.id,
      target: id2,
      x: 0,
      y: 0,
      arg: 1,
    };

    turnMain(hako);
    repo.saveAll(hako);

    expect(repo.hasState()).toBe(true);

    const logCount = repo.driver.get<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM logs",
    );
    expect(logCount?.cnt).toBe(hako.logData.getLog().length);

    const historyCount = repo.driver.get<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM history",
    );
    expect(historyCount?.cnt).toBe(hako.history.length);

    const restored = new Hakojima();
    expect(repo.loadInto(restored)).toBe(true);
    expect(restored.nextId).toBe(hako.nextId);
    expect(restored.islandLastTime).toBe(hako.islandLastTime);
    expect(restored.islandTurn).toBe(hako.islandTurn);
    expect(restored.islands).toHaveLength(2);
    const restored1 = getIsland(restored, id1);
    expect(restored1?.comment).toBe("hello world");
    expect(restored1?.lands[3]?.[4]).toEqual(island1.lands[3]?.[4]);
    expect(restored1?.bbs).toEqual([
      "0>1：Guest>first post",
      "1>1：Owner>second post",
    ]);
    expect(restored.logData.getLog()).toEqual(hako.logData.getLog());
    expect(restored.history).toEqual(hako.history);
  });

  it("migrates legacy logs table without target_id and legacy island_lands table into lands_json", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE game_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        next_id INTEGER NOT NULL,
        island_last_time INTEGER NOT NULL,
        island_turn INTEGER NOT NULL
      );
      CREATE TABLE islands (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        prize TEXT NOT NULL DEFAULT '',
        absent INTEGER NOT NULL,
        comment TEXT NOT NULL DEFAULT '',
        password TEXT NOT NULL,
        money INTEGER NOT NULL,
        food INTEGER NOT NULL,
        pop INTEGER NOT NULL,
        area INTEGER NOT NULL,
        farm INTEGER NOT NULL,
        factory INTEGER NOT NULL,
        mountain INTEGER NOT NULL,
        score INTEGER NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE island_lands (
        island_id INTEGER NOT NULL REFERENCES islands(id) ON DELETE CASCADE,
        x INTEGER NOT NULL,
        y INTEGER NOT NULL,
        kind INTEGER NOT NULL,
        value INTEGER NOT NULL,
        PRIMARY KEY (island_id, x, y)
      );
      CREATE TABLE logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        turn INTEGER NOT NULL,
        island_id INTEGER NOT NULL,
        secret INTEGER NOT NULL DEFAULT 0,
        log TEXT NOT NULL
      );
      INSERT INTO game_state (id, next_id, island_last_time, island_turn) VALUES (1, 2, 1000, 5);
      INSERT INTO islands (id, name, prize, absent, comment, password, money, food, pop, area, farm, factory, mountain, score, sort_order)
      VALUES (1, 'LegacyIsl', '0,0,', 25, 'legacy', 'salt:hash', 100, 100, 10, 1, 0, 0, 0, 10, 0);
      INSERT INTO island_lands (island_id, x, y, kind, value) VALUES (1, 2, 3, ${LandKind.Town}, 77);
      INSERT INTO island_lands (island_id, x, y, kind, value) VALUES (1, 4, 5, ${LandKind.Base}, 15);
    `);

    const driver = new NodeSqliteDriver(db);
    const repo = new GameRepository(driver);
    repos.push(repo);
    repo.initSchema();

    const logCols = driver.all<{ name: string }>("PRAGMA table_info(logs)");
    expect(logCols.some((c) => c.name === "target_id")).toBe(true);

    const islandCols = driver.all<{ name: string }>(
      "PRAGMA table_info(islands)",
    );
    expect(islandCols.some((c) => c.name === "lands_json")).toBe(true);

    const legacyTable = driver.get<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'island_lands'",
    );
    expect(legacyTable).toBeUndefined();

    const restored = new Hakojima();
    expect(repo.loadInto(restored)).toBe(true);
    const loaded = getIsland(restored, 1);
    expect(loaded?.name).toBe("LegacyIsl");
    expect(loaded?.lands[2]?.[3]).toEqual({ kind: LandKind.Town, value: 77 });
    expect(loaded?.lands[4]?.[5]).toEqual({ kind: LandKind.Base, value: 15 });
    expect(loaded?.lands[0]?.[0]).toEqual({ kind: LandKind.Sea, value: 0 });
  });

  it("persists saveNewIsland and saveCommands incrementally, and cascades deletes", async () => {
    const repo = openMemoryRepo();
    const hako = new Hakojima();
    repo.saveAll(hako);

    const createRes = await createNewIsland(hako, {
      name: "Gamma",
      password: "secret",
      password2: "secret",
    });
    expect(createRes.ok).toBe(true);
    if (!createRes.ok) return;
    const newId = createRes.id;
    const island = getIsland(hako, newId);
    expect(island).toBeDefined();
    if (!island) return;

    repo.saveNewIsland(hako, island);

    const updatedCommands = [...island.commands];
    updatedCommands[0] = {
      kind: coms.coms.farm.id,
      target: newId,
      x: 5,
      y: 6,
      arg: 3,
    };
    repo.saveCommands(newId, updatedCommands);

    const restored = new Hakojima();
    repo.loadInto(restored);
    const loadedIsland = getIsland(restored, newId);
    expect(loadedIsland?.commands[0]).toEqual(updatedCommands[0]);
    expect(loadedIsland?.lands[0]?.[0]?.kind).toBe(LandKind.Sea);
    expect(
      restored.history.some((h) =>
        formatHistoryText(h.log, getLocale("ja")).includes("Gamma島"),
      ),
    ).toBe(true);

    hako.islands = [];
    repo.saveAll(hako);

    const remainingIslands = repo.driver.get<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM islands",
    );
    const remainingCmds = repo.driver.get<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM island_commands",
    );
    expect(remainingIslands?.cnt).toBe(0);
    expect(remainingCmds?.cnt).toBe(0);
  });

  it("creates, rotates, restores, and deletes backups", async () => {
    const repo = openMemoryRepo();
    const hako = new Hakojima();
    await createNewIsland(hako, {
      name: "Snap1",
      password: "pw",
      password2: "pw",
    });
    repo.saveAll(hako);
    repo.createBackup(hako, 2);

    turnMain(hako);
    repo.createBackup(hako, 2);

    turnMain(hako);
    repo.createBackup(hako, 2);

    const list = repo.listBackups();
    expect(list).toHaveLength(2);
    expect(list[0].turn).toBe(3);
    expect(list[1].turn).toBe(2);

    const target = new Hakojima();
    expect(repo.restoreBackup(1, target)).toBe(true);
    expect(target.islandTurn).toBe(2);

    expect(repo.deleteBackup(1)).toBe(true);
    expect(repo.listBackups()).toHaveLength(1);
    expect(repo.restoreBackup(99, target)).toBe(false);
  });
});
