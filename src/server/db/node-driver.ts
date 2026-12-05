import * as fs from "node:fs";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SqlParam, SqlRunResult, SyncSqlDriver } from "./driver";
import { GameRepository } from "./repository";

/**
 * Node.js `node:sqlite` implementation of `SyncSqlDriver`.
 */
export class NodeSqliteDriver implements SyncSqlDriver {
  public readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
    this.db.exec("PRAGMA foreign_keys = ON;");
  }

  public static open(dbPath: string): NodeSqliteDriver {
    if (dbPath !== ":memory:") {
      const dir = path.dirname(path.resolve(dbPath));
      fs.mkdirSync(dir, { recursive: true });
    }
    const db = new DatabaseSync(dbPath);
    if (dbPath !== ":memory:") {
      db.exec("PRAGMA journal_mode = WAL;");
    }
    return new NodeSqliteDriver(db);
  }

  public exec(sql: string): void {
    this.db.exec(sql);
  }

  public get<T extends Record<string, unknown>>(
    sql: string,
    ...params: SqlParam[]
  ): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  public all<T extends Record<string, unknown>>(
    sql: string,
    ...params: SqlParam[]
  ): T[] {
    return this.db.prepare(sql).all(...params) as unknown as T[];
  }

  public run(sql: string, ...params: SqlParam[]): SqlRunResult {
    const result = this.db.prepare(sql).run(...params);
    return { changes: Number(result.changes) };
  }

  public transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const result = fn();
      this.db.exec("COMMIT;");
      return result;
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }

  public close(): void {
    this.db.close();
  }
}

export function openNodeRepository(dbPath: string): GameRepository {
  const driver = NodeSqliteDriver.open(dbPath);
  const repo = new GameRepository(driver);
  repo.initSchema();
  return repo;
}
