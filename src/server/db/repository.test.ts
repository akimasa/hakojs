import { afterEach, describe, expect, it } from "vitest";
import coms from "../../core/coms";
import Hakojima from "../../core/Hakojima";
import { lands as LandKind } from "../../core/Island";
import settings from "../../core/settings";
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

  it("initializes schema and round-trips full game state across normalized tables", () => {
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
    island1.bbs = ["first post", "second post"];
    island1.commands[0] = {
      kind: coms.coms.plant.id,
      target: id1,
      x: 3,
      y: 4,
      arg: 1,
    };

    hako.turnMain();
    repo.saveAll(hako);

    expect(repo.hasState()).toBe(true);

    // Verify normalized tables directly via SQL
    const stateRow = repo.db
      .prepare("SELECT next_id, island_turn FROM game_state WHERE id = 1")
      .get() as { next_id: number; island_turn: number };
    expect(stateRow.next_id).toBe(hako.nextId);
    expect(stateRow.island_turn).toBe(hako.islandTurn);

    const islandCount = repo.db
      .prepare("SELECT COUNT(*) AS cnt FROM islands")
      .get() as {
      cnt: number;
    };
    expect(islandCount.cnt).toBe(2);

    const landCount = repo.db
      .prepare("SELECT COUNT(*) AS cnt FROM island_lands WHERE island_id = ?")
      .get(id1) as { cnt: number };
    expect(landCount.cnt).toBe(settings.islandSize * settings.islandSize);

    const cmdCount = repo.db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM island_commands WHERE island_id = ?",
      )
      .get(id1) as { cnt: number };
    expect(cmdCount.cnt).toBe(settings.commandMax);

    const bbsRows = repo.db
      .prepare(
        "SELECT message FROM island_bbs WHERE island_id = ? ORDER BY seq ASC",
      )
      .all(id1) as Array<{ message: string }>;
    expect(bbsRows.map((r) => r.message)).toEqual([
      "first post",
      "second post",
    ]);

    const logCount = repo.db
      .prepare("SELECT COUNT(*) AS cnt FROM logs")
      .get() as { cnt: number };
    expect(logCount.cnt).toBe(hako.logData.getLog().length);

    // Load into a fresh Hakojima instance
    const restored = new Hakojima();
    expect(repo.loadInto(restored)).toBe(true);
    expect(restored.nextId).toBe(hako.nextId);
    expect(restored.islandLastTime).toBe(hako.islandLastTime);
    expect(restored.islandTurn).toBe(hako.islandTurn);
    expect(restored.islands).toHaveLength(2);
    expect(restored.getIsland(id1)?.comment).toBe("hello world");
    expect(restored.getIsland(id1)?.bbs).toEqual(["first post", "second post"]);
    expect(restored.getIsland(id2)?.name).toBe("Beta");
    expect(restored.logData.getLog()).toEqual(hako.logData.getLog());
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

    // Removing the island in saveAll cascades to child tables
    hako.islands = [];
    repo.saveAll(hako);

    const remainingLands = repo.db
      .prepare("SELECT COUNT(*) AS cnt FROM island_lands")
      .get() as {
      cnt: number;
    };
    const remainingCmds = repo.db
      .prepare("SELECT COUNT(*) AS cnt FROM island_commands")
      .get() as {
      cnt: number;
    };
    expect(remainingLands.cnt).toBe(0);
    expect(remainingCmds.cnt).toBe(0);
  });
});
