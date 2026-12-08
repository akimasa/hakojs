export const SCHEMA_VERSION_TABLE_SQL = `CREATE TABLE IF NOT EXISTS schema_version (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at INTEGER NOT NULL
);`;

export const CURRENT_SCHEMA_VERSION = 4;

export const SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS game_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    next_id INTEGER NOT NULL,
    island_last_time INTEGER NOT NULL,
    island_turn INTEGER NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS islands (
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
  );`,
  `CREATE TABLE IF NOT EXISTS island_commands (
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
  );`,
  `CREATE TABLE IF NOT EXISTS island_bbs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    island_id INTEGER NOT NULL REFERENCES islands(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    message TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_island_bbs_island_seq ON island_bbs (island_id, seq);`,
  `CREATE TABLE IF NOT EXISTS logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    turn INTEGER NOT NULL,
    island_id INTEGER NOT NULL,
    target_id INTEGER NOT NULL DEFAULT 0,
    secret INTEGER NOT NULL DEFAULT 0,
    log TEXT NOT NULL
  );`,
  `CREATE INDEX IF NOT EXISTS idx_logs_turn ON logs (turn);`,
  `CREATE TABLE IF NOT EXISTS history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    turn INTEGER NOT NULL,
    log TEXT NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS backups (
    slot INTEGER PRIMARY KEY,
    turn INTEGER NOT NULL,
    island_last_time INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    snapshot_json TEXT NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS delayed_commands (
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
  );`,
  `CREATE INDEX IF NOT EXISTS idx_delayed_commands_turn ON delayed_commands (execute_turn);`,
  `CREATE TABLE IF NOT EXISTS submaps (
    key TEXT PRIMARY KEY,
    data_json TEXT NOT NULL
  );`,
];

export const SCHEMA_SQL = SCHEMA_STATEMENTS.join("\n\n");
