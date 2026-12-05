import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import coms from "../../core/coms";
import Hakojima from "../../core/Hakojima";
import { lands as LandKind } from "../../core/Island";
import { GameRepository } from "./repository";

describe("GameRepository (normalized SQLite)", () => {
  const repos: GameRepository[] = [];

  function openMemoryRepo(): GameRepository {
    const repo = GameRepository.open(":memory:");
    repos.push(repo);
    return repo;
  }

  afterEach(() => {
    while (repos.length > 0) {
      repos.pop()?.close();
    }
  });

  it("initializes schema and round-trips full game state across normalized tables including target_id and history", () => {
    const repo = openMemoryRepo();
    expect(repo.hasState()).toBe(false);

    const hako = new Hakojima();
    const id1 = hako.newIslandMain({
      name: "Alpha",
      password: "pw1",
      password2: "pw1",
    }) as number;
    const id2 = hako.newIslandMain({
      name: "Beta",
      password: "pw2",
      password2: "pw2",
    }) as number;

    const island1 = hako.getIsland(id1);
    expect(island1).toBeDefined();
    if (!island1) return;

    island1.comment = "hello world";
    island1.bbs = ["0>1：Guest>first post", "1>1：Owner>second post"];
    island1.commands[0] = {
      kind: coms.coms.money.id,
      target: id2,
      x: 0,
      y: 0,
      arg: 1,
    };

    hako.turnMain();
    repo.saveAll(hako);

    expect(repo.hasState()).toBe(true);

    const logCount = repo.db
      .prepare("SELECT COUNT(*) AS cnt FROM logs")
      .get() as { cnt: number };
    expect(logCount.cnt).toBe(hako.logData.getLog().length);

    const historyCount = repo.db
      .prepare("SELECT COUNT(*) AS cnt FROM history")
      .get() as { cnt: number };
    expect(historyCount.cnt).toBe(hako.history.length);

    const restored = new Hakojima();
    expect(repo.loadInto(restored)).toBe(true);
    expect(restored.nextId).toBe(hako.nextId);
    expect(restored.islandLastTime).toBe(hako.islandLastTime);
    expect(restored.islandTurn).toBe(hako.islandTurn);
    expect(restored.islands).toHaveLength(2);
    expect(restored.getIsland(id1)?.comment).toBe("hello world");
    expect(restored.getIsland(id1)?.bbs).toEqual([
      "0>1：Guest>first post",
      "1>1：Owner>second post",
    ]);
    expect(restored.logData.getLog()).toEqual(hako.logData.getLog());
    expect(restored.history).toEqual(hako.history);
  });

  it("migrates legacy logs table without target_id column", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`
      CREATE TABLE game_state (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        next_id INTEGER NOT NULL,
        island_last_time INTEGER NOT NULL,
        island_turn INTEGER NOT NULL
      );
      CREATE TABLE logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        turn INTEGER NOT NULL,
        island_id INTEGER NOT NULL,
        secret INTEGER NOT NULL DEFAULT 0,
        log TEXT NOT NULL
      );
    `);
    const repo = new GameRepository(db);
    repos.push(repo);
    repo.initSchema();

    const cols = db.prepare("PRAGMA table_info(logs)").all() as Array<{
      name: string;
    }>;
    expect(cols.some((c) => c.name === "target_id")).toBe(true);
  });

  it("persists saveNewIsland and saveCommands incrementally, and cascades deletes", () => {
    const repo = openMemoryRepo();
    const hako = new Hakojima();
    repo.saveAll(hako);

    const newId = hako.newIslandMain({
      name: "Gamma",
      password: "secret",
      password2: "secret",
    }) as number;
    const island = hako.getIsland(newId);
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
    const loadedIsland = restored.getIsland(newId);
    expect(loadedIsland?.commands[0]).toEqual(updatedCommands[0]);
    expect(loadedIsland?.lands[0]?.[0]?.kind).toBe(LandKind.Sea);
    expect(restored.history.some((h) => h.log.includes("Gamma島"))).toBe(true);

    hako.islands = [];
    repo.saveAll(hako);

    const remainingLands = repo.db
      .prepare("SELECT COUNT(*) AS cnt FROM island_lands")
      .get() as { cnt: number };
    const remainingCmds = repo.db
      .prepare("SELECT COUNT(*) AS cnt FROM island_commands")
      .get() as { cnt: number };
    expect(remainingLands.cnt).toBe(0);
    expect(remainingCmds.cnt).toBe(0);
  });

  it("creates, rotates, restores, and deletes backups", () => {
    const repo = openMemoryRepo();
    const hako = new Hakojima();
    hako.newIslandMain({
      name: "Snap1",
      password: "pw",
      password2: "pw",
    });
    repo.saveAll(hako);
    repo.createBackup(hako, 2);

    hako.turnMain();
    repo.createBackup(hako, 2);

    hako.turnMain();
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
