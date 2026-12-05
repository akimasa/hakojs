import * as fs from "node:fs";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type Hakojima from "../../core/Hakojima";
import {
  type Command,
  Island,
  type Land,
  lands as LandKind,
} from "../../core/Island";
import type { HistoryData, LogData } from "../../core/Log";
import settings from "../../core/settings";
import { SCHEMA_SQL } from "./schema";

interface GameStateRow {
  id: number;
  next_id: number;
  island_last_time: number;
  island_turn: number;
}

interface IslandRow {
  id: number;
  name: string;
  prize: string;
  absent: number;
  comment: string;
  password: string;
  money: number;
  food: number;
  pop: number;
  area: number;
  farm: number;
  factory: number;
  mountain: number;
  score: number;
  sort_order: number;
}

interface LandRow {
  island_id: number;
  x: number;
  y: number;
  kind: number;
  value: number;
}

interface CommandRow {
  island_id: number;
  seq: number;
  kind: number;
  target: number;
  x: number;
  y: number;
  arg: number;
}

interface BbsRow {
  island_id: number;
  seq: number;
  message: string;
}

interface LogRow {
  id: number;
  turn: number;
  island_id: number;
  target_id: number;
  secret: number;
  log: string;
}

interface HistoryRow {
  id: number;
  turn: number;
  log: string;
}

export interface BackupMeta {
  slot: number;
  turn: number;
  islandLastTime: number;
  createdAt: number;
}

export class GameRepository {
  public readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
    this.db.exec("PRAGMA foreign_keys = ON;");
  }

  public static open(dbPath: string): GameRepository {
    if (dbPath !== ":memory:") {
      const dir = path.dirname(path.resolve(dbPath));
      fs.mkdirSync(dir, { recursive: true });
    }
    const db = new DatabaseSync(dbPath);
    if (dbPath !== ":memory:") {
      db.exec("PRAGMA journal_mode = WAL;");
    }
    const repo = new GameRepository(db);
    repo.initSchema();
    return repo;
  }

  public initSchema(): void {
    this.db.exec(SCHEMA_SQL);
    const cols = this.db.prepare("PRAGMA table_info(logs)").all() as Array<{
      name: string;
    }>;
    if (!cols.some((col) => col.name === "target_id")) {
      this.db.exec(
        "ALTER TABLE logs ADD COLUMN target_id INTEGER NOT NULL DEFAULT 0;",
      );
    }
  }

  public hasState(): boolean {
    const row = this.db
      .prepare("SELECT 1 AS present FROM game_state WHERE id = 1")
      .get() as { present: number } | undefined;
    return row !== undefined;
  }

  public loadInto(hako: Hakojima): boolean {
    const state = this.db
      .prepare(
        "SELECT id, next_id, island_last_time, island_turn FROM game_state WHERE id = 1",
      )
      .get() as GameStateRow | undefined;

    if (!state) {
      return false;
    }

    hako.nextId = state.next_id;
    hako.islandLastTime = state.island_last_time;
    hako.islandTurn = state.island_turn;

    const islandRows = this.db
      .prepare(
        `SELECT id, name, prize, absent, comment, password, money, food, pop, area, farm, factory, mountain, score, sort_order
         FROM islands
         ORDER BY sort_order ASC, id ASC`,
      )
      .all() as unknown as IslandRow[];

    const landRows = this.db
      .prepare(
        "SELECT island_id, x, y, kind, value FROM island_lands ORDER BY island_id, x, y",
      )
      .all() as unknown as LandRow[];

    const commandRows = this.db
      .prepare(
        "SELECT island_id, seq, kind, target, x, y, arg FROM island_commands ORDER BY island_id, seq ASC",
      )
      .all() as unknown as CommandRow[];

    const bbsRows = this.db
      .prepare(
        "SELECT island_id, seq, message FROM island_bbs ORDER BY island_id, seq ASC",
      )
      .all() as unknown as BbsRow[];

    const landsByIsland = new Map<number, Land[][]>();
    const commandsByIsland = new Map<number, Command[]>();
    const bbsByIsland = new Map<number, string[]>();

    for (const row of islandRows) {
      const grid: Land[][] = [];
      for (let x = 0; x < settings.islandSize; x++) {
        grid[x] = [];
        for (let y = 0; y < settings.islandSize; y++) {
          grid[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      landsByIsland.set(row.id, grid);
      commandsByIsland.set(row.id, []);
      bbsByIsland.set(row.id, []);
    }

    for (const row of landRows) {
      const grid = landsByIsland.get(row.island_id);
      if (
        grid &&
        row.x >= 0 &&
        row.x < settings.islandSize &&
        row.y >= 0 &&
        row.y < settings.islandSize
      ) {
        grid[row.x][row.y] = { kind: row.kind as LandKind, value: row.value };
      }
    }

    for (const row of commandRows) {
      const list = commandsByIsland.get(row.island_id);
      if (list) {
        list.push({
          kind: row.kind,
          target: row.target,
          x: row.x,
          y: row.y,
          arg: row.arg,
        });
      }
    }

    for (const row of bbsRows) {
      const list = bbsByIsland.get(row.island_id);
      if (list) {
        list.push(row.message);
      }
    }

    hako.islands = islandRows.map((row) => {
      const island = new Island();
      island.id = row.id;
      island.name = row.name;
      island.prize = row.prize || "0,0,";
      island.absent = row.absent;
      island.comment = row.comment;
      island.password = row.password;
      island.money = row.money;
      island.food = row.food;
      island.pop = row.pop;
      island.area = row.area;
      island.farm = row.farm;
      island.factory = row.factory;
      island.mountain = row.mountain;
      island.score = row.score;
      island.lands = landsByIsland.get(row.id) ?? [[]];
      island.commands = commandsByIsland.get(row.id) ?? [];
      island.bbs = bbsByIsland.get(row.id) ?? [];
      return island;
    });

    const logRows = this.db
      .prepare(
        "SELECT id, turn, island_id, target_id, secret, log FROM logs ORDER BY id ASC",
      )
      .all() as unknown as LogRow[];

    hako.logData.logData = logRows.map(
      (row): LogData => ({
        turn: row.turn,
        id: row.island_id,
        targetId: row.target_id ?? 0,
        secret: row.secret !== 0,
        log: row.log,
      }),
    );

    const historyRows = this.db
      .prepare("SELECT id, turn, log FROM history ORDER BY id ASC")
      .all() as unknown as HistoryRow[];

    hako.history = historyRows.map(
      (row): HistoryData => ({
        turn: row.turn,
        log: row.log,
      }),
    );

    return true;
  }

  public saveAll(hako: Hakojima): void {
    this.withTransaction(() => {
      this.upsertGameState(hako);

      if (hako.islands.length === 0) {
        this.db.exec("DELETE FROM islands;");
      } else {
        const placeholders = hako.islands.map(() => "?").join(", ");
        this.db
          .prepare(`DELETE FROM islands WHERE id NOT IN (${placeholders})`)
          .run(...hako.islands.map((island) => island.id));
      }

      hako.islands.forEach((island, index) => {
        this.upsertIsland(island, index);
        this.replaceIslandLands(island.id, island.lands);
        this.replaceIslandCommands(island.id, island.commands);
        this.replaceIslandBbs(island.id, island.bbs);
      });

      this.db.exec("DELETE FROM logs;");
      const insertLog = this.db.prepare(
        "INSERT INTO logs (turn, island_id, target_id, secret, log) VALUES (?, ?, ?, ?, ?)",
      );
      for (const entry of hako.logData.getLog()) {
        insertLog.run(
          entry.turn,
          entry.id,
          entry.targetId ?? 0,
          entry.secret ? 1 : 0,
          entry.log,
        );
      }

      this.replaceHistory(hako.history);
    });
  }

  public saveNewIsland(hako: Hakojima, island: Island): void {
    this.withTransaction(() => {
      this.upsertGameState(hako);
      const sortOrder = Math.max(
        0,
        hako.islands.findIndex((item) => item.id === island.id),
      );
      this.upsertIsland(island, sortOrder);
      this.replaceIslandLands(island.id, island.lands);
      this.replaceIslandCommands(island.id, island.commands);
      this.replaceIslandBbs(island.id, island.bbs);
      this.replaceHistory(hako.history);
    });
  }

  public saveIslandAndHistory(hako: Hakojima, island: Island): void {
    this.withTransaction(() => {
      const sortOrder = Math.max(
        0,
        hako.islands.findIndex((item) => item.id === island.id),
      );
      this.upsertIsland(island, sortOrder);
      this.replaceHistory(hako.history);
    });
  }

  public saveCommands(islandId: number, commands: Command[]): void {
    this.withTransaction(() => {
      this.replaceIslandCommands(islandId, commands);
    });
  }

  public saveBbs(islandId: number, bbs: string[]): void {
    this.withTransaction(() => {
      this.replaceIslandBbs(islandId, bbs);
    });
  }

  public saveGameState(hako: Hakojima): void {
    this.withTransaction(() => {
      this.upsertGameState(hako);
    });
  }

  public createBackup(hako: Hakojima, maxBackups: number): void {
    if (maxBackups <= 0) return;
    const snapshot = hako.serializeSnapshot();
    const now = Date.now();
    this.withTransaction(() => {
      this.db
        .prepare("DELETE FROM backups WHERE slot >= ?")
        .run(maxBackups - 1);
      for (let slot = maxBackups - 2; slot >= 0; slot--) {
        this.db
          .prepare("UPDATE backups SET slot = slot + 1 WHERE slot = ?")
          .run(slot);
      }
      this.db
        .prepare(
          "INSERT INTO backups (slot, turn, island_last_time, created_at, snapshot_json) VALUES (?, ?, ?, ?, ?)",
        )
        .run(0, hako.islandTurn, hako.islandLastTime, now, snapshot);
    });
  }

  public listBackups(): BackupMeta[] {
    const rows = this.db
      .prepare(
        "SELECT slot, turn, island_last_time, created_at FROM backups ORDER BY slot ASC",
      )
      .all() as Array<{
      slot: number;
      turn: number;
      island_last_time: number;
      created_at: number;
    }>;
    return rows.map((row) => ({
      slot: row.slot,
      turn: row.turn,
      islandLastTime: row.island_last_time,
      createdAt: row.created_at,
    }));
  }

  public restoreBackup(slot: number, hako: Hakojima): boolean {
    const row = this.db
      .prepare("SELECT snapshot_json FROM backups WHERE slot = ?")
      .get(slot) as { snapshot_json: string } | undefined;
    if (!row) {
      return false;
    }
    hako.load(row.snapshot_json);
    this.saveAll(hako);
    return true;
  }

  public deleteBackup(slot: number): boolean {
    const result = this.db
      .prepare("DELETE FROM backups WHERE slot = ?")
      .run(slot);
    return Number(result.changes) > 0;
  }

  public close(): void {
    this.db.close();
  }

  private withTransaction(fn: () => void): void {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      fn();
      this.db.exec("COMMIT;");
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }

  private upsertGameState(hako: Hakojima): void {
    this.db
      .prepare(
        `INSERT INTO game_state (id, next_id, island_last_time, island_turn)
         VALUES (1, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           next_id = excluded.next_id,
           island_last_time = excluded.island_last_time,
           island_turn = excluded.island_turn`,
      )
      .run(hako.nextId, hako.islandLastTime, hako.islandTurn);
  }

  private upsertIsland(island: Island, sortOrder: number): void {
    this.db
      .prepare(
        `INSERT INTO islands (
           id, name, prize, absent, comment, password,
           money, food, pop, area, farm, factory, mountain, score, sort_order
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           prize = excluded.prize,
           absent = excluded.absent,
           comment = excluded.comment,
           password = excluded.password,
           money = excluded.money,
           food = excluded.food,
           pop = excluded.pop,
           area = excluded.area,
           farm = excluded.farm,
           factory = excluded.factory,
           mountain = excluded.mountain,
           score = excluded.score,
           sort_order = excluded.sort_order`,
      )
      .run(
        island.id,
        island.name,
        String(island.prize ?? "0,0,"),
        island.absent,
        island.comment ?? "",
        island.password,
        island.money,
        island.food,
        island.pop,
        island.area,
        island.farm,
        island.factory,
        island.mountain,
        island.score,
        sortOrder,
      );
  }

  private replaceIslandLands(islandId: number, lands: Land[][]): void {
    this.db
      .prepare("DELETE FROM island_lands WHERE island_id = ?")
      .run(islandId);
    const insert = this.db.prepare(
      "INSERT INTO island_lands (island_id, x, y, kind, value) VALUES (?, ?, ?, ?, ?)",
    );
    for (let x = 0; x < lands.length; x++) {
      const col = lands[x];
      if (!col) continue;
      for (let y = 0; y < col.length; y++) {
        const cell = col[y];
        insert.run(islandId, x, y, cell.kind, cell.value);
      }
    }
  }

  private replaceIslandCommands(islandId: number, commands: Command[]): void {
    this.db
      .prepare("DELETE FROM island_commands WHERE island_id = ?")
      .run(islandId);
    const insert = this.db.prepare(
      "INSERT INTO island_commands (island_id, seq, kind, target, x, y, arg) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    commands.forEach((cmd, seq) => {
      insert.run(islandId, seq, cmd.kind, cmd.target, cmd.x, cmd.y, cmd.arg);
    });
  }

  private replaceIslandBbs(islandId: number, bbs: string[]): void {
    this.db.prepare("DELETE FROM island_bbs WHERE island_id = ?").run(islandId);
    const insert = this.db.prepare(
      "INSERT INTO island_bbs (island_id, seq, message) VALUES (?, ?, ?)",
    );
    bbs.forEach((message, seq) => {
      insert.run(islandId, seq, message);
    });
  }

  private replaceHistory(history: HistoryData[]): void {
    this.db.exec("DELETE FROM history;");
    const insert = this.db.prepare(
      "INSERT INTO history (turn, log) VALUES (?, ?)",
    );
    for (const item of history) {
      insert.run(item.turn, item.log);
    }
  }
}
