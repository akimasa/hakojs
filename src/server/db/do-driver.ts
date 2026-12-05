import type { SqlParam, SqlRunResult, SyncSqlDriver } from "./driver";

/**
 * Cloudflare Durable Objects SQLite (`ctx.storage.sql`) implementation of `SyncSqlDriver`.
 */
export class DurableObjectSqlDriver implements SyncSqlDriver {
  private readonly storage: DurableObjectStorage;

  constructor(storage: DurableObjectStorage) {
    this.storage = storage;
    this.storage.sql.exec("PRAGMA foreign_keys = ON;");
  }

  public exec(sql: string): void {
    this.storage.sql.exec(sql);
  }

  public get<T extends Record<string, unknown>>(
    sql: string,
    ...params: SqlParam[]
  ): T | undefined {
    const rows = this.storage.sql.exec(sql, ...params).toArray();
    return rows[0] as T | undefined;
  }

  public all<T extends Record<string, unknown>>(
    sql: string,
    ...params: SqlParam[]
  ): T[] {
    return this.storage.sql.exec(sql, ...params).toArray() as unknown as T[];
  }

  public run(sql: string, ...params: SqlParam[]): SqlRunResult {
    const cursor = this.storage.sql.exec(sql, ...params);
    cursor.toArray();
    return { changes: cursor.rowsWritten };
  }

  public transaction<T>(fn: () => T): T {
    return this.storage.transactionSync(fn);
  }

  public close(): void {
    // Durable Object storage lifecycle is managed by the runtime.
  }
}
