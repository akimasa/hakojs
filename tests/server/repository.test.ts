import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import coms from "../../src/core/coms";
import Hakojima from "../../src/core/Hakojima";
import { estimateIsland } from "../../src/core/hex";
import { lands as LandKind } from "../../src/core/Island";
import { createNewIsland } from "../../src/core/islandActions";
import {
  getIsland,
  getIslandsCamouflagedSummary,
} from "../../src/core/queries";
import { applyRuleset, resetSettingsToDefaults } from "../../src/core/settings";
import { loadSnapshot, serializeSnapshot } from "../../src/core/snapshot";
import { turnMain } from "../../src/core/turn/engine";
import { formatHistoryText, getLocale } from "../../src/i18n";
import {
  NodeSqliteDriver,
  openNodeRepository,
} from "../../src/server/db/node-driver";
import {
  DEFAULT_MIGRATIONS,
  GameRepository,
  type Migration,
} from "../../src/server/db/repository";
import { CURRENT_SCHEMA_VERSION, SCHEMA_SQL } from "../../src/server/db/schema";

describe("GameRepository (SQLite with lands_json)", () => {
  const repos: GameRepository[] = [];

  function openMemoryRepo(): GameRepository {
    const repo = openNodeRepository(":memory:");
    repos.push(repo);
    return repo;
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
    const remainingBbs = repo.driver.get<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM island_bbs",
    );
    expect(remainingIslands?.cnt).toBe(0);
    expect(remainingBbs?.cnt).toBe(0);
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

  it("tracks schema_version, runs incremental migrations atomically, and stays forward-compatible", () => {
    const repo = openMemoryRepo();
    expect(repo.getSchemaVersion()).toBe(CURRENT_SCHEMA_VERSION);
    expect(repo.listAppliedMigrations().map((m) => m.version)).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);

    // Idempotent re-run
    repo.initSchema();
    expect(repo.getSchemaVersion()).toBe(CURRENT_SCHEMA_VERSION);

    // Incremental v7 migration
    const customMigrations: Migration[] = [
      ...DEFAULT_MIGRATIONS,
      {
        version: 7,
        name: "add_test_meta_table",
        up: (driver) => {
          driver.exec(
            "CREATE TABLE IF NOT EXISTS test_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);",
          );
          driver.run("INSERT INTO test_meta (k, v) VALUES (?, ?)", "ok", "1");
        },
      },
    ];
    repo.runMigrations(customMigrations);
    expect(repo.getSchemaVersion()).toBe(7);
    expect(
      repo.driver.get<{ v: string }>(
        "SELECT v FROM test_meta WHERE k = ?",
        "ok",
      )?.v,
    ).toBe("1");

    // Failed v8 migration rolls back both DDL/DML and schema_version insert
    const failingMigrations: Migration[] = [
      ...customMigrations,
      {
        version: 8,
        name: "failing_migration",
        up: (driver) => {
          driver.run("INSERT INTO test_meta (k, v) VALUES (?, ?)", "bad", "1");
          throw new Error("simulated migration failure");
        },
      },
    ];
    expect(() => repo.runMigrations(failingMigrations)).toThrow(
      "simulated migration failure",
    );
    expect(repo.getSchemaVersion()).toBe(7);
    expect(
      repo.driver.get<{ v: string }>(
        "SELECT v FROM test_meta WHERE k = ?",
        "bad",
      ),
    ).toBeUndefined();

    // Forward-compatible: newer DB version than known migrations does not fail
    repo.driver.run(
      "INSERT INTO schema_version (version, name, applied_at) VALUES (?, ?, ?)",
      99,
      "future_version",
      Date.now(),
    );
    expect(() => repo.initSchema()).not.toThrow();
    expect(repo.getSchemaVersion()).toBe(99);
  });

  it("migrates v5 to v6 without hiding public rainForestGrowth logs", () => {
    const repo = openMemoryRepo();
    // Simulate a v5 database before v6 ran
    repo.driver.run("DELETE FROM schema_version WHERE version = 6");
    repo.driver.run(
      "INSERT INTO logs (turn, island_id, target_id, secret, log) VALUES (?, ?, ?, ?, ?)",
      10,
      1,
      0,
      0,
      JSON.stringify({
        v: 1,
        kind: "qhako.event",
        eventKey: "rainForestGrowth",
        island: "TestIsland",
      }),
    );
    repo.driver.run(
      "INSERT INTO logs (turn, island_id, target_id, secret, log) VALUES (?, ?, ?, ?, ?)",
      11,
      2,
      0,
      0,
      JSON.stringify({
        v: 1,
        kind: "qhako.event",
        eventKey: "flood",
        island: "rainForestGrowth",
        amount: 100,
      }),
    );
    repo.driver.run(
      "INSERT INTO logs (turn, island_id, target_id, secret, log) VALUES (?, ?, ?, ?, ?)",
      12,
      3,
      0,
      0,
      "rainForestGrowth plain text",
    );
    repo.driver.run(
      "INSERT INTO logs (turn, island_id, target_id, secret, log) VALUES (?, ?, ?, ?, ?)",
      13,
      4,
      0,
      1,
      JSON.stringify({
        v: 1,
        kind: "qhako.event",
        eventKey: "rainForestGrowth",
        island: "AlreadySecret",
      }),
    );

    repo.initSchema();
    expect(repo.getSchemaVersion()).toBe(6);

    const rows = repo.driver.all<{ turn: number; secret: number }>(
      "SELECT turn, secret FROM logs ORDER BY turn ASC",
    );
    expect(rows).toEqual([
      { turn: 10, secret: 0 },
      { turn: 11, secret: 0 },
      { turn: 12, secret: 0 },
      { turn: 13, secret: 1 },
    ]);
  });

  it("runs migrations and round-trips state through a generic SyncSqlDriver implementation", async () => {
    const db = new DatabaseSync(":memory:");
    const customDriver = {
      exec(sql: string) {
        db.exec(sql);
      },
      get<T extends Record<string, unknown>>(
        sql: string,
        ...params: unknown[]
      ) {
        return db.prepare(sql).get(...(params as [])) as T | undefined;
      },
      all<T extends Record<string, unknown>>(
        sql: string,
        ...params: unknown[]
      ) {
        return db.prepare(sql).all(...(params as [])) as unknown as T[];
      },
      run(sql: string, ...params: unknown[]) {
        const res = db.prepare(sql).run(...(params as []));
        return { changes: Number(res.changes) };
      },
      transaction<T>(fn: () => T): T {
        db.exec("BEGIN IMMEDIATE;");
        try {
          const result = fn();
          db.exec("COMMIT;");
          return result;
        } catch (err) {
          db.exec("ROLLBACK;");
          throw err;
        }
      },
      close() {
        db.close();
      },
    };

    const repo = new GameRepository(customDriver);
    repos.push(repo);

    repo.initSchema();
    expect(repo.getSchemaVersion()).toBe(CURRENT_SCHEMA_VERSION);

    const hako = new Hakojima();
    await createNewIsland(hako, {
      name: "CustomDriverIsland",
      password: "pw",
      password2: "pw",
    });
    repo.saveAll(hako);

    const restored = new Hakojima();
    expect(repo.loadInto(restored)).toBe(true);
    expect(restored.islands).toHaveLength(1);
    expect(restored.islands[0]?.name).toBe("CustomDriverIsland");
  });

  it("round-trips 5-layer cells, command tx/ty, island meta_json, and delayed_commands", async () => {
    applyRuleset("qhako");
    const repo = openMemoryRepo();
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "MetaIsland",
      password: "pw",
      password2: "pw",
    });
    if (!res.ok) throw new Error("failed");
    const isl = getIsland(hako, res.id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.lands[14][15] = {
      kind: LandKind.Town,
      value: 30,
      kind2: LandKind.Plains,
      value2: 5,
      nation: 2,
    };
    isl.commands[0] = {
      kind: coms.coms.prepare.id,
      target: res.id,
      x: 1,
      y: 2,
      arg: 0,
      tx: 10,
      ty: 11,
    };
    isl.ownerName = "Tester";
    isl.ally = 3;
    isl.predelete = true;
    hako.delayedCommands.push({
      executeTurn: 10,
      islandId: res.id,
      kind: coms.coms.prepare.id,
      target: res.id,
      x: 3,
      y: 4,
      arg: 0,
      tx: 12,
      ty: 13,
    });

    repo.saveAll(hako);

    const restored = new Hakojima();
    expect(repo.loadInto(restored)).toBe(true);
    const restoredIsl = getIsland(restored, res.id);
    expect(restoredIsl?.lands[14]?.[15]).toEqual({
      kind: LandKind.Town,
      value: 30,
      kind2: LandKind.Plains,
      value2: 5,
      nation: 2,
    });
    expect(restoredIsl?.commands[0]?.tx).toBe(10);
    expect(restoredIsl?.commands[0]?.ty).toBe(11);
    expect(restoredIsl?.ownerName).toBe("Tester");
    expect(restoredIsl?.ally).toBe(3);
    expect(restoredIsl?.predelete).toBe(true);
    expect(restored.delayedCommands).toHaveLength(1);
    expect(restored.delayedCommands[0]?.tx).toBe(12);
    expect(restored.delayedCommands[0]?.ty).toBe(13);
  });

  it("round-trips Phase 4 submaps (oceanMap/spaceMap), underground slots, and petMonster", async () => {
    applyRuleset("qhako");
    const repo = openMemoryRepo();
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "SubmapIsl",
      password: "pw",
      password2: "pw",
    });
    if (!res.ok) throw new Error("failed");
    const isl = getIsland(hako, res.id);
    if (!isl) return;

    isl.underground.push({
      x: 3,
      y: 3,
      grid: [
        [
          { kind: 4, value: 10 },
          { kind: 0, value: 0 },
          { kind: 0, value: 0 },
        ],
        [
          { kind: 0, value: 0 },
          { kind: 1, value: 0 },
          { kind: 0, value: 0 },
        ],
        [
          { kind: 0, value: 0 },
          { kind: 0, value: 0 },
          { kind: 0, value: 0 },
        ],
      ],
    });
    isl.petMonster = {
      name: "Rex",
      imageUrl: "",
      kind: 1,
      hp: 20,
      maxHp: 20,
      atk: 10,
      def: 8,
      spd: 7,
      exp: 15,
      stage: 0,
      special: 2,
      away: false,
      wins: 1,
    };
    hako.oceanMap.bbs.push("0>1：Guest>ocean hello");
    hako.spaceMap.grid[5][5] = {
      kind: LandKind.SpaceCity,
      value: 50,
      nation: res.id,
    };

    repo.saveAll(hako);

    const restored = new Hakojima();
    expect(repo.loadInto(restored)).toBe(true);
    const restoredIsl = getIsland(restored, res.id);
    expect(restoredIsl?.underground).toHaveLength(1);
    expect(restoredIsl?.underground[0]?.grid[0][0].kind).toBe(4);
    expect(restoredIsl?.petMonster?.name).toBe("Rex");
    expect(restored.oceanMap.bbs).toEqual(["0>1：Guest>ocean hello"]);
    expect(restored.spaceMap.grid[5][5].kind).toBe(LandKind.SpaceCity);
  });

  it("persists and recalculates aggregate facility fields on DB load (including legacy meta_json without them)", async () => {
    applyRuleset("qhako");
    const repo = openMemoryRepo();
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "FacilityIsl",
      password: "pw",
      password2: "pw",
    });
    if (!res.ok) throw new Error("failed");
    const isl = getIsland(hako, res.id);
    if (!isl) return;

    // Clear map to Sea first for deterministic aggregate assertions
    for (let x = 0; x < isl.lands.length; x++) {
      for (let y = 0; y < isl.lands[x].length; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    // Place representative tiles for all aggregate facility fields
    isl.lands[0][0] = {
      kind: LandKind.Sea,
      value: 30,
      kind2: LandKind.Farm,
      value2: 12,
    }; // farm: 12 (海底農場), sfarm: 30 (Perl: 養殖場のみ sfarm に加算)
    isl.lands[1][0] = { kind: LandKind.Tower, value: 25 };
    isl.lands[2][0] = { kind: LandKind.Seisei, value: 18 };
    isl.lands[3][0] = { kind: LandKind.Bank, value: 0 };
    isl.lands[4][0] = { kind: LandKind.Port, value: 7 };
    isl.lands[5][0] = { kind: LandKind.Forest, value: 10 };
    isl.lands[6][0] = { kind: LandKind.Fire, value: 0 };
    isl.lands[7][0] = { kind: LandKind.Police, value: 0 };
    isl.lands[8][0] = { kind: LandKind.Hospital, value: 0 };
    isl.lands[9][0] = { kind: LandKind.Windmill, value: 0 };
    isl.lands[10][0] = { kind: LandKind.School, value: 0 };
    estimateIsland(isl);

    repo.saveAll(hako);

    // 1) Verify meta_json persists facility fields (yousyoku is not added to sfarm)
    const row = repo.driver.get<{ meta_json: string }>(
      "SELECT meta_json FROM islands WHERE id = ?",
      res.id,
    );
    const meta = JSON.parse(row?.meta_json ?? "{}") as Record<string, unknown>;
    expect(meta.sfarm).toBeUndefined();
    expect(meta.tower).toBe(25);
    expect(meta.seisei).toBe(18);
    expect(meta.bank).toBe(1);
    expect(meta.port).toBe(7);
    expect(meta.forest).toBe(1);
    expect(meta.fireStation).toBe(1);
    expect(meta.police).toBe(1);
    expect(meta.hospital).toBe(1);
    expect(meta.windmill).toBe(1);
    expect(meta.school).toBe(1);

    // 2) Verify fresh load restores all aggregate facility fields immediately
    const restored = new Hakojima();
    expect(repo.loadInto(restored)).toBe(true);
    const restoredIsl = getIsland(restored, res.id);
    expect(restoredIsl?.sfarm).toBe(0);
    expect(restoredIsl?.tower).toBe(25);
    expect(restoredIsl?.seisei).toBe(18);
    expect(restoredIsl?.bank).toBe(1);
    expect(restoredIsl?.port).toBe(7);
    expect(restoredIsl?.forest).toBe(1);
    expect(restoredIsl?.fireStation).toBe(1);
    expect(restoredIsl?.police).toBe(1);
    expect(restoredIsl?.hospital).toBe(1);
    expect(restoredIsl?.windmill).toBe(1);
    expect(restoredIsl?.school).toBe(1);

    // 3) Simulate legacy DB row without facility fields in meta_json -> loadInto recalculates via estimateIsland
    repo.driver.run("UPDATE islands SET meta_json = '{}' WHERE id = ?", res.id);
    const legacyRestored = new Hakojima();
    expect(repo.loadInto(legacyRestored)).toBe(true);
    const legacyIsl = getIsland(legacyRestored, res.id);
    expect(legacyIsl?.sfarm).toBe(0);
    expect(legacyIsl?.tower).toBe(25);
    expect(legacyIsl?.seisei).toBe(18);
    expect(legacyIsl?.bank).toBe(1);
    expect(legacyIsl?.port).toBe(7);
    expect(legacyIsl?.forest).toBe(1);
    expect(legacyIsl?.fireStation).toBe(1);
    expect(legacyIsl?.police).toBe(1);
    expect(legacyIsl?.hospital).toBe(1);
    expect(legacyIsl?.windmill).toBe(1);
    expect(legacyIsl?.school).toBe(1);
  });

  it("includes turn2 in SCHEMA_SQL delayed_commands and round-trips island popspace/spa and delayedCommand turn2/tx/ty", async () => {
    applyRuleset("qhako");
    // SCHEMA_SQL 初期 DDL に turn2 カラムが存在すること
    expect(SCHEMA_SQL).toContain("turn2 INTEGER NOT NULL DEFAULT -1");

    const repo = openMemoryRepo();
    const cols = repo.driver.all<{ name: string }>(
      "PRAGMA table_info(delayed_commands)",
    );
    expect(cols.some((c) => c.name === "turn2")).toBe(true);

    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "SpaceMetaIsl",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.popspace = 340;
    isl.spa = 1280;
    hako.delayedCommands.push({
      executeTurn: 25,
      turn2: 23,
      islandId: isl.id,
      kind: coms.coms.colonyDrop.id,
      target: isl.id,
      x: 5,
      y: 6,
      arg: 0,
      tx: 9,
      ty: 10,
    });

    repo.saveAll(hako);

    const restored = new Hakojima();
    expect(repo.loadInto(restored)).toBe(true);
    const restoredIsl = getIsland(restored, res.id);
    expect(restoredIsl?.popspace).toBe(340);
    expect(restoredIsl?.spa).toBe(1280);
    expect(restored.delayedCommands).toHaveLength(1);
    expect(restored.delayedCommands[0]?.executeTurn).toBe(25);
    expect(restored.delayedCommands[0]?.turn2).toBe(23);
    expect(restored.delayedCommands[0]?.tx).toBe(9);
    expect(restored.delayedCommands[0]?.ty).toBe(10);
  });

  it("persists and restores winP/loseP/winS/possess across repository, snapshot, and summary queries", async () => {
    applyRuleset("qhako");
    const repo = openMemoryRepo();
    const hako = new Hakojima();
    const resA = await createNewIsland(hako, {
      name: "WinStatsA",
      password: "pw",
      password2: "pw",
    });
    const resB = await createNewIsland(hako, {
      name: "WinStatsB",
      password: "pw",
      password2: "pw",
    });
    expect(resA.ok && resB.ok).toBe(true);
    if (!resA.ok || !resB.ok) return;

    const islA = getIsland(hako, resA.id);
    const islB = getIsland(hako, resB.id);
    if (!islA || !islB) throw new Error("missing islands");

    // 初期値は 0
    expect(islA.winP).toBe(0);
    expect(islA.loseP).toBe(0);
    expect(islA.winS).toBe(0);
    expect(islA.possess).toBe(0);

    // 累積値を設定して SQLite DB へ永続化・復元
    islA.winP = 120;
    islA.loseP = 15;
    islA.winS = 2;
    islA.possess = 140;
    repo.saveAll(hako);

    const row = repo.driver.get<{ meta_json: string }>(
      "SELECT meta_json FROM islands WHERE id = ?",
      resA.id,
    );
    const meta = JSON.parse(row?.meta_json ?? "{}") as Record<string, unknown>;
    expect(meta.winP).toBe(120);
    expect(meta.loseP).toBe(15);
    expect(meta.winS).toBe(2);
    expect(meta.possess).toBe(140);

    const dbRestored = new Hakojima();
    expect(repo.loadInto(dbRestored)).toBe(true);
    const dbIslA = getIsland(dbRestored, resA.id);
    expect(dbIslA?.winP).toBe(120);
    expect(dbIslA?.loseP).toBe(15);
    expect(dbIslA?.winS).toBe(2);
    expect(dbIslA?.possess).toBe(140);

    // Snapshot シリアライズ・復元および欠損時の 0 フォールバック
    const snapJson = serializeSnapshot(hako);
    const snapRestored = new Hakojima();
    loadSnapshot(snapRestored, snapJson);
    const snapIslA = getIsland(snapRestored, resA.id);
    expect(snapIslA?.winP).toBe(120);
    expect(snapIslA?.loseP).toBe(15);
    expect(snapIslA?.winS).toBe(2);
    expect(snapIslA?.possess).toBe(140);

    const legacySnap = JSON.parse(snapJson) as {
      islands: Array<Record<string, unknown>>;
    };
    delete legacySnap.islands[0].winP;
    delete legacySnap.islands[0].loseP;
    delete legacySnap.islands[0].winS;
    delete legacySnap.islands[0].possess;
    const legacyRestored = new Hakojima();
    loadSnapshot(legacyRestored, JSON.stringify(legacySnap));
    const legacyIsl = legacyRestored.islands[0];
    expect(legacyIsl?.winP).toBe(0);
    expect(legacyIsl?.loseP).toBe(0);
    expect(legacyIsl?.winS).toBe(0);
    expect(legacyIsl?.possess).toBe(0);

    // queries.ts: winP/loseP は 0 でも保存値を出す (Perl hako-top.cgi:576-577)。possess だけは 0 の場合にライブ占有マスへフォールバック
    islB.lands[0][0].nation = islA.id;
    islB.lands[0][1].nation = islA.id;
    const summaries = getIslandsCamouflagedSummary(hako);
    const sumA = summaries.find((s) => s.id === islA.id);
    const sumB = summaries.find((s) => s.id === islB.id);
    expect(sumA?.winP).toBe(120);
    expect(sumA?.loseP).toBe(15);
    expect(sumA?.possess).toBe(140);
    expect(sumB?.loseP).toBe(0);
    expect(sumB?.possess).toBe(islB.lands.length * islB.lands.length - 2);
  });

  it("persists and restores island.oceanX and island.oceanY including coordinate 0 across DB and snapshot (w1_08)", async () => {
    applyRuleset("qhako");
    const repo = openMemoryRepo();
    const hako = new Hakojima();
    const resA = await createNewIsland(hako, {
      name: "OceanZeroX",
      password: "pw",
      password2: "pw",
    });
    const resB = await createNewIsland(hako, {
      name: "OceanZeroY",
      password: "pw",
      password2: "pw",
    });
    const resC = await createNewIsland(hako, {
      name: "OceanUnset",
      password: "pw",
      password2: "pw",
    });
    expect(resA.ok && resB.ok && resC.ok).toBe(true);
    if (!resA.ok || !resB.ok || !resC.ok) return;

    const islA = getIsland(hako, resA.id);
    const islB = getIsland(hako, resB.id);
    const islC = getIsland(hako, resC.id);
    if (!islA || !islB || !islC) throw new Error("missing islands");

    islA.oceanX = 0;
    islA.oceanY = 7;
    islB.oceanX = 9;
    islB.oceanY = 0;
    islC.oceanX = undefined;
    islC.oceanY = undefined;

    repo.saveAll(hako);

    const rowA = repo.driver.get<{ meta_json: string }>(
      "SELECT meta_json FROM islands WHERE id = ?",
      resA.id,
    );
    const metaA = JSON.parse(rowA?.meta_json ?? "{}") as Record<
      string,
      unknown
    >;
    expect(metaA.oceanX).toBe(0);
    expect(metaA.oceanY).toBe(7);

    const dbRestored = new Hakojima();
    expect(repo.loadInto(dbRestored)).toBe(true);
    const dbIslA = getIsland(dbRestored, resA.id);
    const dbIslB = getIsland(dbRestored, resB.id);
    const dbIslC = getIsland(dbRestored, resC.id);
    expect(dbIslA?.oceanX).toBe(0);
    expect(dbIslA?.oceanY).toBe(7);
    expect(dbIslB?.oceanX).toBe(9);
    expect(dbIslB?.oceanY).toBe(0);
    expect(dbIslC?.oceanX).toBeUndefined();
    expect(dbIslC?.oceanY).toBeUndefined();

    // Snapshot シリアライズ・復元でも oceanX / oceanY が保持されること
    const snapJson = serializeSnapshot(hako);
    const snapRestored = new Hakojima();
    loadSnapshot(snapRestored, snapJson);
    const snapIslA = getIsland(snapRestored, resA.id);
    const snapIslB = getIsland(snapRestored, resB.id);
    const snapIslC = getIsland(snapRestored, resC.id);
    expect(snapIslA?.oceanX).toBe(0);
    expect(snapIslA?.oceanY).toBe(7);
    expect(snapIslB?.oceanX).toBe(9);
    expect(snapIslB?.oceanY).toBe(0);
    expect(snapIslC?.oceanX).toBeUndefined();
    expect(snapIslC?.oceanY).toBeUndefined();
  });

  it("masks lower 3 temporary bits of orderFlags with & 0xff8 on DB and snapshot persistence (w1_08)", async () => {
    applyRuleset("qhako");
    const repo = openMemoryRepo();
    const hako = new Hakojima();
    const resA = await createNewIsland(hako, {
      name: "OrderMaskAll",
      password: "pw",
      password2: "pw",
    });
    const resB = await createNewIsland(hako, {
      name: "OrderMaskTempOnly",
      password: "pw",
      password2: "pw",
    });
    const resC = await createNewIsland(hako, {
      name: "OrderMaskMixed",
      password: "pw",
      password2: "pw",
    });
    expect(resA.ok && resB.ok && resC.ok).toBe(true);
    if (!resA.ok || !resB.ok || !resC.ok) return;

    const islA = getIsland(hako, resA.id);
    const islB = getIsland(hako, resB.id);
    const islC = getIsland(hako, resC.id);
    if (!islA || !islB || !islC) throw new Error("missing islands");

    islA.orderFlags = 0xfff; // 全12ビット ON
    islB.orderFlags = 1 | 2 | 4; // 下位3ビット（一時フラグ）のみ ON
    islC.orderFlags = 1 | 2 | 4 | 32 | 128 | 2048; // 一時フラグ + 上位永続ビット

    repo.saveAll(hako);

    const rowA = repo.driver.get<{ meta_json: string }>(
      "SELECT meta_json FROM islands WHERE id = ?",
      resA.id,
    );
    const metaA = JSON.parse(rowA?.meta_json ?? "{}") as Record<
      string,
      unknown
    >;
    expect(metaA.orderFlags).toBe(0xff8);

    const rowB = repo.driver.get<{ meta_json: string }>(
      "SELECT meta_json FROM islands WHERE id = ?",
      resB.id,
    );
    const metaB = JSON.parse(rowB?.meta_json ?? "{}") as Record<
      string,
      unknown
    >;
    expect(metaB.orderFlags).toBeUndefined();

    const dbRestored = new Hakojima();
    expect(repo.loadInto(dbRestored)).toBe(true);
    expect(getIsland(dbRestored, resA.id)?.orderFlags).toBe(0xff8);
    expect(getIsland(dbRestored, resB.id)?.orderFlags).toBe(0);
    expect(getIsland(dbRestored, resC.id)?.orderFlags).toBe(32 | 128 | 2048);

    // Snapshot シリアライズ・復元でも & 0xff8 が適用されること
    const snapJson = serializeSnapshot(hako);
    const parsedSnap = JSON.parse(snapJson) as {
      islands: Array<{ id: number; orderFlags: number }>;
    };
    expect(parsedSnap.islands.find((i) => i.id === resA.id)?.orderFlags).toBe(
      0xff8,
    );
    expect(parsedSnap.islands.find((i) => i.id === resB.id)?.orderFlags).toBe(
      0,
    );
    expect(parsedSnap.islands.find((i) => i.id === resC.id)?.orderFlags).toBe(
      32 | 128 | 2048,
    );

    const snapRestored = new Hakojima();
    loadSnapshot(snapRestored, snapJson);
    expect(getIsland(snapRestored, resA.id)?.orderFlags).toBe(0xff8);
    expect(getIsland(snapRestored, resB.id)?.orderFlags).toBe(0);
    expect(getIsland(snapRestored, resC.id)?.orderFlags).toBe(32 | 128 | 2048);

    // 下位3ビットが残存する旧DBデータ読込時にも & 0xff8 でマスクされること
    repo.driver.run(
      "UPDATE islands SET meta_json = ? WHERE id = ?",
      JSON.stringify({ orderFlags: 128 | 7 }),
      resC.id,
    );
    const legacyRestored = new Hakojima();
    expect(repo.loadInto(legacyRestored)).toBe(true);
    expect(getIsland(legacyRestored, resC.id)?.orderFlags).toBe(128);
  });

  it("migrates legacy v4 island_commands table into islands.commands_json and drops island_commands", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE schema_version (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      );
      INSERT INTO schema_version (version, name, applied_at) VALUES
        (1, 'initial_schema', 1000),
        (2, 'legacy_logs_target_id_and_lands_json', 1000),
        (3, 'phase1_commands_tx_ty_delayed_and_island_meta', 1000),
        (4, 'phase4_submaps', 1000);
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
        sort_order INTEGER NOT NULL DEFAULT 0,
        lands_json TEXT NOT NULL DEFAULT '[]',
        meta_json TEXT NOT NULL DEFAULT '{}'
      );
      CREATE TABLE island_commands (
        island_id INTEGER NOT NULL REFERENCES islands(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        kind INTEGER NOT NULL,
        target INTEGER NOT NULL,
        x INTEGER NOT NULL,
        y INTEGER NOT NULL,
        arg INTEGER NOT NULL,
        tx INTEGER NOT NULL DEFAULT 0,
        ty INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (island_id, seq)
      );
      CREATE TABLE island_bbs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        island_id INTEGER NOT NULL REFERENCES islands(id) ON DELETE CASCADE,
        seq INTEGER NOT NULL,
        message TEXT NOT NULL
      );
      CREATE TABLE logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        turn INTEGER NOT NULL,
        island_id INTEGER NOT NULL,
        target_id INTEGER NOT NULL DEFAULT 0,
        secret INTEGER NOT NULL DEFAULT 0,
        log TEXT NOT NULL
      );
      CREATE TABLE history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        turn INTEGER NOT NULL,
        log TEXT NOT NULL
      );
      CREATE TABLE backups (
        slot INTEGER PRIMARY KEY,
        turn INTEGER NOT NULL,
        island_last_time INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        snapshot_json TEXT NOT NULL
      );
      CREATE TABLE delayed_commands (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        execute_turn INTEGER NOT NULL,
        turn2 INTEGER NOT NULL DEFAULT -1,
        island_id INTEGER NOT NULL,
        kind INTEGER NOT NULL,
        target INTEGER NOT NULL,
        x INTEGER NOT NULL,
        y INTEGER NOT NULL,
        arg INTEGER NOT NULL,
        tx INTEGER NOT NULL DEFAULT 0,
        ty INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE submaps (
        key TEXT PRIMARY KEY,
        data_json TEXT NOT NULL
      );
      INSERT INTO game_state (id, next_id, island_last_time, island_turn) VALUES (1, 3, 2000, 10);
      INSERT INTO islands (id, name, prize, absent, comment, password, money, food, pop, area, farm, factory, mountain, score, sort_order)
      VALUES
        (1, 'CmdLegacyA', '0,0,', 25, '', 'salt:hash', 100, 100, 10, 1, 0, 0, 0, 10, 0),
        (2, 'CmdLegacyB', '0,0,', 25, '', 'salt:hash', 100, 100, 10, 1, 0, 0, 0, 10, 1);
      INSERT INTO island_commands (island_id, seq, kind, target, x, y, arg, tx, ty) VALUES
        (1, 0, ${coms.coms.farm.id}, 1, 3, 4, 2, -1, -1),
        (1, 1, ${coms.coms.prepare.id}, 2, 5, 6, 0, 8, 9),
        (2, 0, ${coms.coms.money.id}, 1, 0, 0, 5, -1, -1);
    `);

    const driver = new NodeSqliteDriver(db);
    const repo = new GameRepository(driver);
    repos.push(repo);
    repo.initSchema();

    expect(repo.getSchemaVersion()).toBe(CURRENT_SCHEMA_VERSION);

    const islandCols = driver.all<{ name: string }>(
      "PRAGMA table_info(islands)",
    );
    expect(islandCols.some((c) => c.name === "commands_json")).toBe(true);

    const legacyTable = driver.get<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'island_commands'",
    );
    expect(legacyTable).toBeUndefined();

    const restored = new Hakojima();
    expect(repo.loadInto(restored)).toBe(true);

    const islA = getIsland(restored, 1);
    const islB = getIsland(restored, 2);
    expect(islA?.commands).toEqual([
      { kind: coms.coms.farm.id, target: 1, x: 3, y: 4, arg: 2 },
      {
        kind: coms.coms.prepare.id,
        target: 2,
        x: 5,
        y: 6,
        arg: 0,
        tx: 8,
        ty: 9,
      },
    ]);
    expect(islB?.commands).toEqual([
      { kind: coms.coms.money.id, target: 1, x: 0, y: 0, arg: 5 },
    ]);
  });

  it("appends new logs incrementally on saveAll without deleting existing rows, and replaces on log reset", async () => {
    const repo = openMemoryRepo();
    const hako = new Hakojima();
    hako.logData.pushPublic("log-1", 1, 1, 0);
    hako.logData.pushPublic("log-2", 1, 1, 0);
    repo.saveAll(hako);

    const firstRows = repo.driver.all<{ id: number; log: string }>(
      "SELECT id, log FROM logs ORDER BY id ASC",
    );
    expect(firstRows.map((r) => r.log)).toEqual(["log-1", "log-2"]);
    const firstIds = firstRows.map((r) => r.id);

    // 新規ログを追記して再保存 -> 既存行の ID が変わらず新規行のみ追記される
    hako.logData.pushPublic("log-3", 2, 1, 0);
    repo.saveAll(hako);

    const secondRows = repo.driver.all<{ id: number; log: string }>(
      "SELECT id, log FROM logs ORDER BY id ASC",
    );
    expect(secondRows.map((r) => r.log)).toEqual(["log-1", "log-2", "log-3"]);
    expect(secondRows.slice(0, 2).map((r) => r.id)).toEqual(firstIds);

    // loadInto 後のインスタンスでも差分追記が機能すること
    const loaded = new Hakojima();
    expect(repo.loadInto(loaded)).toBe(true);
    loaded.logData.pushPublic("log-4", 3, 1, 0);
    repo.saveAll(loaded);

    const thirdRows = repo.driver.all<{ id: number; log: string }>(
      "SELECT id, log FROM logs ORDER BY id ASC",
    );
    expect(thirdRows.map((r) => r.log)).toEqual([
      "log-1",
      "log-2",
      "log-3",
      "log-4",
    ]);
    expect(thirdRows.slice(0, 2).map((r) => r.id)).toEqual(firstIds);

    // replaceLogs で差し替えた場合は安全に全置換されること
    loaded.logData.replaceLogs([
      { turn: 1, id: 1, targetId: 0, secret: false, log: "reset-only" },
    ]);
    repo.saveAll(loaded);

    const resetRows = repo.driver.all<{ id: number; log: string }>(
      "SELECT id, log FROM logs ORDER BY id ASC",
    );
    expect(resetRows.map((r) => r.log)).toEqual(["reset-only"]);
  });

  it("M09: clears orphaned underground slot exits to (-1, -1) on save when Dokan is missing on both land and land2", async () => {
    applyRuleset("qhako");
    const repo = openMemoryRepo();
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "UgSaveIsl",
      password: "pw",
      password2: "pw",
    });
    if (!res.ok) throw new Error("failed");
    const isl = getIsland(hako, res.id);
    if (!isl) return;

    const grid = [
      [
        { kind: 0, value: 0 },
        { kind: 3, value: 0 },
        { kind: 3, value: 0 },
      ],
      [
        { kind: 1, value: 0 },
        { kind: 2, value: 0 },
        { kind: 2, value: 0 },
      ],
      [
        { kind: 0, value: 0 },
        { kind: 3, value: 0 },
        { kind: 3, value: 0 },
      ],
    ];
    isl.lands[2][2] = { kind: LandKind.Dokan, value: 0 };
    isl.lands[3][3] = { kind: LandKind.Plains, value: 0 };
    isl.underground.push(
      { x: 2, y: 2, grid },
      { x: 3, y: 3, grid }, // 地上にも裏地形にも土管がない孤立スロット
    );

    repo.saveAll(hako);

    const restored = new Hakojima();
    expect(repo.loadInto(restored)).toBe(true);
    const restoredIsl = getIsland(restored, res.id);
    expect(restoredIsl?.underground).toHaveLength(2);
    expect(restoredIsl?.underground[0]?.x).toBe(2);
    expect(restoredIsl?.underground[0]?.y).toBe(2);
    expect(restoredIsl?.underground[1]?.x).toBe(-1);
    expect(restoredIsl?.underground[1]?.y).toBe(-1);
  });
});
