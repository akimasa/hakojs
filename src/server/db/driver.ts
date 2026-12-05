export type SqlParam = string | number | null | Uint8Array;

export interface SqlRunResult {
  changes: number;
}

/**
 * Synchronous SQL driver interface shared between Node.js (`node:sqlite`)
 * and Cloudflare Durable Objects (`ctx.storage.sql`).
 */
export interface SyncSqlDriver {
  exec(sql: string): void;
  get<T extends Record<string, unknown>>(
    sql: string,
    ...params: SqlParam[]
  ): T | undefined;
  all<T extends Record<string, unknown>>(
    sql: string,
    ...params: SqlParam[]
  ): T[];
  run(sql: string, ...params: SqlParam[]): SqlRunResult;
  transaction<T>(fn: () => T): T;
  close(): void;
}
