import {
  createDefaultCommunityState,
  type WorldCommunityState,
} from "../../core/community";
import {
  createSpaceMap,
  createSubmap,
  type Hakojima,
} from "../../core/Hakojima";
import { estimateIsland } from "../../core/hex";
import {
  type Command,
  type DelayedCommand,
  Island,
  type Land,
  lands as LandKind,
  type PetMonster,
  type SubmapState,
  type UndergroundSlot,
} from "../../core/Island";
import type Log from "../../core/Log";
import type { HistoryData, LogData } from "../../core/Log";
import settings, { isQhakoRuleset } from "../../core/settings";
import {
  clearOceanShield,
  loadSnapshot,
  serializeSnapshot,
} from "../../core/snapshot";
import { ORDER_FLAGS_PERSIST_MASK } from "../../core/turn/economy";
import { hasActiveDokanAt } from "../../core/turn/underground";
import { parseLogEvent } from "../../i18n/events";
import type { SyncSqlDriver } from "./driver";
import { SCHEMA_STATEMENTS, SCHEMA_VERSION_TABLE_SQL } from "./schema";

type GameStateRow = {
  id: number;
  next_id: number;
  island_last_time: number;
  island_turn: number;
};

type IslandRow = {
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
  lands_json: string;
  commands_json?: string;
  meta_json?: string;
};

type LegacyLandRow = {
  island_id: number;
  x: number;
  y: number;
  kind: number;
  value: number;
};

type LegacyCommandRow = {
  island_id: number;
  seq: number;
  kind: number;
  target: number;
  x: number;
  y: number;
  arg: number;
  tx?: number;
  ty?: number;
};

type DelayedCommandRow = {
  id: number;
  execute_turn: number;
  turn2?: number;
  island_id: number;
  kind: number;
  target: number;
  x: number;
  y: number;
  arg: number;
  tx: number;
  ty: number;
};

type BbsRow = {
  island_id: number;
  seq: number;
  message: string;
};

type LogRow = {
  id: number;
  turn: number;
  island_id: number;
  target_id: number;
  secret: number;
  log: string;
};

type HistoryRow = {
  id: number;
  turn: number;
  log: string;
};

export interface BackupMeta {
  slot: number;
  turn: number;
  islandLastTime: number;
  createdAt: number;
}

export interface Migration {
  version: number;
  name: string;
  up: (driver: SyncSqlDriver) => void;
}

export interface AppliedMigration {
  version: number;
  name: string;
  appliedAt: number;
}

function migrateLegacyIslandLandsWithDriver(driver: SyncSqlDriver): void {
  const islandRows = driver.all<{ id: number }>("SELECT id FROM islands");
  const landRows = driver.all<LegacyLandRow>(
    "SELECT island_id, x, y, kind, value FROM island_lands ORDER BY island_id, x, y",
  );

  const grids = new Map<number, Land[][]>();
  for (const row of islandRows) {
    grids.set(row.id, createEmptyGrid());
  }
  for (const row of landRows) {
    const grid = grids.get(row.island_id);
    if (
      grid &&
      row.x >= 0 &&
      row.x < settings.islandSize &&
      row.y >= 0 &&
      row.y < settings.islandSize
    ) {
      grid[row.x][row.y] = {
        kind: row.kind as LandKind,
        value: row.value,
      };
    }
  }

  for (const [islandId, grid] of grids) {
    driver.run(
      "UPDATE islands SET lands_json = ? WHERE id = ?",
      serializeLands(grid),
      islandId,
    );
  }

  driver.exec("DROP TABLE island_lands;");
}

function migrateLegacyIslandCommandsWithDriver(driver: SyncSqlDriver): void {
  const islandRows = driver.all<{ id: number }>("SELECT id FROM islands");
  const cmdCols = driver.all<{ name: string }>(
    "PRAGMA table_info(island_commands)",
  );
  const hasTx = cmdCols.some((col) => col.name === "tx");
  const hasTy = cmdCols.some((col) => col.name === "ty");
  const selectSql =
    hasTx && hasTy
      ? "SELECT island_id, seq, kind, target, x, y, arg, tx, ty FROM island_commands ORDER BY island_id, seq ASC"
      : "SELECT island_id, seq, kind, target, x, y, arg FROM island_commands ORDER BY island_id, seq ASC";
  const commandRows = driver.all<LegacyCommandRow>(selectSql);

  const commandsByIsland = new Map<number, Command[]>();
  for (const row of islandRows) {
    commandsByIsland.set(row.id, []);
  }
  for (const row of commandRows) {
    const list = commandsByIsland.get(row.island_id);
    if (!list) continue;
    const cmd: Command = {
      kind: row.kind,
      target: row.target,
      x: row.x,
      y: row.y,
      arg: row.arg,
    };
    if (typeof row.tx === "number" && row.tx >= 0) cmd.tx = row.tx;
    if (typeof row.ty === "number" && row.ty >= 0) cmd.ty = row.ty;
    list.push(cmd);
  }

  for (const [islandId, commands] of commandsByIsland) {
    driver.run(
      "UPDATE islands SET commands_json = ? WHERE id = ?",
      serializeCommands(commands),
      islandId,
    );
  }

  driver.exec("DROP TABLE island_commands;");
}

export const DEFAULT_MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: "initial_schema",
    up: (driver) => {
      for (const stmt of SCHEMA_STATEMENTS) {
        driver.exec(stmt);
      }
    },
  },
  {
    version: 2,
    name: "legacy_logs_target_id_and_lands_json",
    up: (driver) => {
      const logCols = driver.all<{ name: string }>("PRAGMA table_info(logs)");
      if (!logCols.some((col) => col.name === "target_id")) {
        driver.exec(
          "ALTER TABLE logs ADD COLUMN target_id INTEGER NOT NULL DEFAULT 0;",
        );
      }

      const islandCols = driver.all<{ name: string }>(
        "PRAGMA table_info(islands)",
      );
      if (!islandCols.some((col) => col.name === "lands_json")) {
        driver.exec(
          "ALTER TABLE islands ADD COLUMN lands_json TEXT NOT NULL DEFAULT '[]';",
        );
      }

      const legacyLandsTable = driver.get<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'island_lands'",
      );
      if (legacyLandsTable) {
        migrateLegacyIslandLandsWithDriver(driver);
      }
    },
  },
  {
    version: 3,
    name: "phase1_commands_tx_ty_delayed_and_island_meta",
    up: (driver) => {
      const islandCols = driver.all<{ name: string }>(
        "PRAGMA table_info(islands)",
      );
      if (!islandCols.some((col) => col.name === "meta_json")) {
        driver.exec(
          "ALTER TABLE islands ADD COLUMN meta_json TEXT NOT NULL DEFAULT '{}';",
        );
      }

      const cmdCols = driver.all<{ name: string }>(
        "PRAGMA table_info(island_commands)",
      );
      if (cmdCols.length > 0 && !cmdCols.some((col) => col.name === "tx")) {
        driver.exec(
          "ALTER TABLE island_commands ADD COLUMN tx INTEGER NOT NULL DEFAULT 0;",
        );
      }
      if (cmdCols.length > 0 && !cmdCols.some((col) => col.name === "ty")) {
        driver.exec(
          "ALTER TABLE island_commands ADD COLUMN ty INTEGER NOT NULL DEFAULT 0;",
        );
      }

      driver.exec(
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
      );
      driver.exec(
        "CREATE INDEX IF NOT EXISTS idx_delayed_commands_turn ON delayed_commands (execute_turn);",
      );
    },
  },
  {
    version: 4,
    name: "phase4_submaps",
    up: (driver) => {
      driver.exec(
        `CREATE TABLE IF NOT EXISTS submaps (
          key TEXT PRIMARY KEY,
          data_json TEXT NOT NULL
        );`,
      );
    },
  },
  {
    version: 5,
    name: "island_commands_json",
    up: (driver) => {
      const islandCols = driver.all<{ name: string }>(
        "PRAGMA table_info(islands)",
      );
      if (!islandCols.some((col) => col.name === "commands_json")) {
        driver.exec(
          "ALTER TABLE islands ADD COLUMN commands_json TEXT NOT NULL DEFAULT '[]';",
        );
      }

      const legacyCommandsTable = driver.get<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'island_commands'",
      );
      if (legacyCommandsTable) {
        migrateLegacyIslandCommandsWithDriver(driver);
      }
    },
  },
  {
    version: 6,
    name: "secret_rain_forest_growth_logs",
    up: (driver) => {
      const rows = driver.all<{ id: number; log: string }>(
        "SELECT id, log FROM logs WHERE secret = 0 AND log LIKE '%rainForestGrowth%'",
      );
      for (const row of rows) {
        const ev = parseLogEvent(row.log);
        if (ev?.kind === "qhako.event" && ev.eventKey === "rainForestGrowth") {
          driver.run("UPDATE logs SET secret = 1 WHERE id = ?", row.id);
        }
      }
    },
  },
];

function createEmptyGrid(): Land[][] {
  const grid: Land[][] = [];
  for (let x = 0; x < settings.islandSize; x++) {
    grid[x] = [];
    for (let y = 0; y < settings.islandSize; y++) {
      grid[x][y] = { kind: LandKind.Sea, value: 0 };
    }
  }
  return grid;
}

export function serializeLands(lands: Land[][]): string {
  return JSON.stringify(
    lands.map((col) =>
      col.map((cell) => {
        const k2 = cell.kind2 ?? 0;
        const v2 = cell.value2 ?? 0;
        const nat = cell.nation ?? 0;
        if (k2 !== 0 || v2 !== 0 || nat !== 0) {
          return [cell.kind, cell.value, k2, v2, nat];
        }
        return [cell.kind, cell.value];
      }),
    ),
  );
}

export function deserializeLands(raw: string | null | undefined): Land[][] {
  const grid = createEmptyGrid();
  if (!raw) {
    return grid;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return grid;
    }
    for (let x = 0; x < settings.islandSize; x++) {
      const col = parsed[x];
      if (!Array.isArray(col)) continue;
      for (let y = 0; y < settings.islandSize; y++) {
        const cell = col[y];
        if (Array.isArray(cell) && cell.length >= 2) {
          const land: Land = {
            kind: Number(cell[0]) as LandKind,
            value: Number(cell[1]) || 0,
          };
          if (cell.length >= 5) {
            const k2 = Number(cell[2]) || 0;
            const v2 = Number(cell[3]) || 0;
            const nat = Number(cell[4]) || 0;
            if (k2 !== 0) land.kind2 = k2 as LandKind;
            if (v2 !== 0) land.value2 = v2;
            if (nat !== 0) land.nation = nat;
          }
          grid[x][y] = land;
        } else if (cell && typeof cell === "object") {
          const obj = cell as {
            kind?: unknown;
            value?: unknown;
            kind2?: unknown;
            value2?: unknown;
            nation?: unknown;
          };
          const land: Land = {
            kind: Number(obj.kind) as LandKind,
            value: Number(obj.value) || 0,
          };
          const k2 = Number(obj.kind2) || 0;
          const v2 = Number(obj.value2) || 0;
          const nat = Number(obj.nation) || 0;
          if (k2 !== 0) land.kind2 = k2 as LandKind;
          if (v2 !== 0) land.value2 = v2;
          if (nat !== 0) land.nation = nat;
          grid[x][y] = land;
        }
      }
    }
  } catch {
    return grid;
  }
  return grid;
}

export function serializeCommands(commands: Command[]): string {
  return JSON.stringify(
    commands.map((cmd) => {
      const hasTx = typeof cmd.tx === "number" && cmd.tx >= 0;
      const hasTy = typeof cmd.ty === "number" && cmd.ty >= 0;
      if (hasTx || hasTy) {
        return [
          cmd.kind,
          cmd.target,
          cmd.x,
          cmd.y,
          cmd.arg,
          hasTx ? cmd.tx : -1,
          hasTy ? cmd.ty : -1,
        ];
      }
      return [cmd.kind, cmd.target, cmd.x, cmd.y, cmd.arg];
    }),
  );
}

export function deserializeCommands(raw: string | null | undefined): Command[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    const result: Command[] = [];
    for (const item of parsed) {
      if (Array.isArray(item) && item.length >= 5) {
        const cmd: Command = {
          kind: Number(item[0]) || 0,
          target: Number(item[1]) || 0,
          x: Number(item[2]) || 0,
          y: Number(item[3]) || 0,
          arg: Number(item[4]) || 0,
        };
        if (item.length >= 6) {
          const tx = Number(item[5]);
          if (Number.isFinite(tx) && tx >= 0) cmd.tx = tx;
        }
        if (item.length >= 7) {
          const ty = Number(item[6]);
          if (Number.isFinite(ty) && ty >= 0) cmd.ty = ty;
        }
        result.push(cmd);
      } else if (item && typeof item === "object") {
        const obj = item as {
          kind?: unknown;
          target?: unknown;
          x?: unknown;
          y?: unknown;
          arg?: unknown;
          tx?: unknown;
          ty?: unknown;
        };
        const cmd: Command = {
          kind: Number(obj.kind) || 0,
          target: Number(obj.target) || 0,
          x: Number(obj.x) || 0,
          y: Number(obj.y) || 0,
          arg: Number(obj.arg) || 0,
        };
        if (typeof obj.tx === "number" && obj.tx >= 0) cmd.tx = obj.tx;
        if (typeof obj.ty === "number" && obj.ty >= 0) cmd.ty = obj.ty;
        result.push(cmd);
      }
    }
    return result;
  } catch {
    return [];
  }
}

interface IslandMetaJson {
  ownerName?: string;
  ally?: number;
  orderFlags?: number;
  turnsu?: number;
  zyuni?: number;
  evil?: number;
  startTurn?: number;
  predelete?: boolean;
  commentLabels?: string[];
  ore?: number;
  oil?: number;
  weapon?: number;
  sfarm?: number;
  farmDeduct?: number;
  tower?: number;
  seisei?: number;
  bank?: number;
  port?: number;
  forest?: number;
  fireStation?: number;
  police?: number;
  hospital?: number;
  windmill?: number;
  school?: number;
  weather?: number;
  weatherHistory?: number[];
  presents?: number[];
  vprizes?: number[];
  status?: number;
  rankPoint?: number;
  rocketLevel?: number;
  disasterCount?: number;
  foilTurns?: number;
  restoredCells?: Array<[number, number]>;
  antiNuke?: number;
  isBattleField?: boolean;
  underground?: UndergroundSlot[];
  satellites?: number[];
  spaceDissatisfaction?: number;
  petMonster?: PetMonster | null;
  monsterFeed?: number;
  esa?: number;
  allex?: number;
  missileA?: number;
  popspace?: number;
  spa?: number;
  winP?: number;
  loseP?: number;
  winS?: number;
  possess?: number;
  cmdTurn?: number;
  cmdIp?: string;
  oceanX?: number;
  oceanY?: number;
  cmdId?: number;
  cmdtime?: number;
}

function serializeIslandMeta(island: Island): string {
  const meta: IslandMetaJson = {};
  if (island.ownerName) meta.ownerName = island.ownerName;
  if (island.ally) meta.ally = island.ally;
  const persistedOrderFlags = island.orderFlags & ORDER_FLAGS_PERSIST_MASK;
  if (persistedOrderFlags) meta.orderFlags = persistedOrderFlags;
  if (island.turnsu) meta.turnsu = island.turnsu;
  if (island.zyuni) meta.zyuni = island.zyuni;
  if (island.evil) meta.evil = island.evil;
  if (island.startTurn) meta.startTurn = island.startTurn;
  if (island.predelete) meta.predelete = island.predelete;
  if (island.commentLabels.length > 0)
    meta.commentLabels = island.commentLabels;
  if (island.ore) meta.ore = island.ore;
  if (island.oil) meta.oil = island.oil;
  if (island.weapon) meta.weapon = island.weapon;
  if (island.sfarm) meta.sfarm = island.sfarm;
  if (island.farmDeduct) meta.farmDeduct = island.farmDeduct;
  if (island.tower) meta.tower = island.tower;
  if (island.seisei) meta.seisei = island.seisei;
  if (island.bank) meta.bank = island.bank;
  if (island.port) meta.port = island.port;
  if (island.forest) meta.forest = island.forest;
  if (island.fireStation) meta.fireStation = island.fireStation;
  if (island.police) meta.police = island.police;
  if (island.hospital) meta.hospital = island.hospital;
  if (island.windmill) meta.windmill = island.windmill;
  if (island.school) meta.school = island.school;
  if (island.weather !== 14) meta.weather = island.weather;
  if (island.weatherHistory.length > 0)
    meta.weatherHistory = island.weatherHistory;
  if (island.presents.some((v) => v !== 0)) meta.presents = island.presents;
  if (island.vprizes.some((v) => v !== 0)) meta.vprizes = island.vprizes;
  if (island.status) meta.status = island.status;
  if (island.rankPoint) meta.rankPoint = island.rankPoint;
  if (island.rocketLevel) meta.rocketLevel = island.rocketLevel;
  if (island.disasterCount) meta.disasterCount = island.disasterCount;
  if (island.foilTurns) meta.foilTurns = island.foilTurns;
  if (island.restoredCells) meta.restoredCells = island.restoredCells;
  if (island.antiNuke) meta.antiNuke = island.antiNuke;
  if (island.isBattleField) meta.isBattleField = island.isBattleField;
  if (island.underground.length > 0) {
    // Perl hako-main.cgi:1280-1288 (writeIsland): 地上出口(land/land2)に土管がないスロットの座標は (-1, -1) で永続化
    meta.underground = island.underground.map((slot) =>
      (slot.x >= 0 || slot.y >= 0) && !hasActiveDokanAt(island, slot.x, slot.y)
        ? { ...slot, x: -1, y: -1 }
        : slot,
    );
  }
  if (island.satellites.some((v) => v !== 0))
    meta.satellites = island.satellites;
  if (island.spaceDissatisfaction)
    meta.spaceDissatisfaction = island.spaceDissatisfaction;
  if (island.petMonster) meta.petMonster = island.petMonster;
  if (island.monsterFeed) meta.monsterFeed = island.monsterFeed;
  if (island.esa) meta.esa = island.esa;
  if (island.allex) meta.allex = island.allex;
  if (island.missileA) meta.missileA = island.missileA;
  if (island.popspace) meta.popspace = island.popspace;
  if (island.spa) meta.spa = island.spa;
  if (island.winP) meta.winP = island.winP;
  if (island.loseP) meta.loseP = island.loseP;
  if (island.winS) meta.winS = island.winS;
  if (island.possess) meta.possess = island.possess;
  if (typeof island.oceanX === "number") meta.oceanX = island.oceanX;
  if (typeof island.oceanY === "number") meta.oceanY = island.oceanY;
  if (island.cmdTurn) meta.cmdTurn = island.cmdTurn;
  if (island.cmdIp) meta.cmdIp = island.cmdIp;
  if (island.cmdId) meta.cmdId = island.cmdId;
  if (island.cmdtime) meta.cmdtime = island.cmdtime;
  return JSON.stringify(meta);
}

function applyIslandMeta(island: Island, raw?: string): void {
  if (!raw) return;
  try {
    const meta = JSON.parse(raw) as IslandMetaJson;
    if (meta.ownerName) island.ownerName = meta.ownerName;
    if (typeof meta.ally === "number") island.ally = meta.ally;
    if (typeof meta.orderFlags === "number")
      island.orderFlags = meta.orderFlags & ORDER_FLAGS_PERSIST_MASK;
    if (typeof meta.turnsu === "number") island.turnsu = meta.turnsu;
    if (typeof meta.zyuni === "number") island.zyuni = meta.zyuni;
    if (typeof meta.evil === "number") island.evil = meta.evil;
    if (typeof meta.startTurn === "number") island.startTurn = meta.startTurn;
    if (typeof meta.predelete === "boolean") island.predelete = meta.predelete;
    if (Array.isArray(meta.commentLabels))
      island.commentLabels = meta.commentLabels;
    if (typeof meta.ore === "number") island.ore = meta.ore;
    if (typeof meta.oil === "number") island.oil = meta.oil;
    if (typeof meta.weapon === "number") island.weapon = meta.weapon;
    if (typeof meta.sfarm === "number") island.sfarm = meta.sfarm;
    if (typeof meta.farmDeduct === "number")
      island.farmDeduct = meta.farmDeduct;
    if (typeof meta.tower === "number") island.tower = meta.tower;
    if (typeof meta.seisei === "number") island.seisei = meta.seisei;
    if (typeof meta.bank === "number") island.bank = meta.bank;
    if (typeof meta.port === "number") island.port = meta.port;
    if (typeof meta.forest === "number") island.forest = meta.forest;
    if (typeof meta.fireStation === "number")
      island.fireStation = meta.fireStation;
    if (typeof meta.police === "number") island.police = meta.police;
    if (typeof meta.hospital === "number") island.hospital = meta.hospital;
    if (typeof meta.windmill === "number") island.windmill = meta.windmill;
    if (typeof meta.school === "number") island.school = meta.school;
    if (typeof meta.weather === "number") island.weather = meta.weather;
    if (Array.isArray(meta.weatherHistory))
      island.weatherHistory = meta.weatherHistory;
    if (Array.isArray(meta.presents)) island.presents = meta.presents;
    if (Array.isArray(meta.vprizes)) island.vprizes = meta.vprizes;
    if (typeof meta.status === "number") island.status = meta.status;
    if (typeof meta.rankPoint === "number") island.rankPoint = meta.rankPoint;
    if (typeof meta.rocketLevel === "number")
      island.rocketLevel = meta.rocketLevel;
    if (typeof meta.disasterCount === "number")
      island.disasterCount = meta.disasterCount;
    if (typeof meta.foilTurns === "number") island.foilTurns = meta.foilTurns;
    if (Array.isArray(meta.restoredCells))
      island.restoredCells = meta.restoredCells;
    if (typeof meta.antiNuke === "number") island.antiNuke = meta.antiNuke;
    if (typeof meta.isBattleField === "boolean")
      island.isBattleField = meta.isBattleField;
    if (Array.isArray(meta.underground)) island.underground = meta.underground;
    if (Array.isArray(meta.satellites)) island.satellites = meta.satellites;
    if (typeof meta.spaceDissatisfaction === "number")
      island.spaceDissatisfaction = meta.spaceDissatisfaction;
    if (meta.petMonster !== undefined) island.petMonster = meta.petMonster;
    if (typeof meta.monsterFeed === "number")
      island.monsterFeed = meta.monsterFeed;
    if (typeof meta.esa === "number") island.esa = meta.esa;
    if (typeof meta.allex === "number") island.allex = meta.allex;
    if (typeof meta.missileA === "number") island.missileA = meta.missileA;
    if (typeof meta.popspace === "number") island.popspace = meta.popspace;
    if (typeof meta.spa === "number") island.spa = meta.spa;
    if (typeof meta.winP === "number") island.winP = meta.winP;
    if (typeof meta.loseP === "number") island.loseP = meta.loseP;
    if (typeof meta.winS === "number") island.winS = meta.winS;
    if (typeof meta.possess === "number") island.possess = meta.possess;
    if (typeof meta.oceanX === "number") island.oceanX = meta.oceanX;
    if (typeof meta.oceanY === "number") island.oceanY = meta.oceanY;
    if (typeof meta.cmdTurn === "number") island.cmdTurn = meta.cmdTurn;
    if (typeof meta.cmdIp === "string") island.cmdIp = meta.cmdIp;
    if (typeof meta.cmdId === "number") island.cmdId = meta.cmdId;
    if (typeof meta.cmdtime === "number") island.cmdtime = meta.cmdtime;
  } catch {
    // ignore malformed meta
  }
}

/** estimateIsland が書き換える集計値。qhako ではターン処理が決めた値を保存し、読み込みで計算し直さない。 */
function pickEstimatedValues(island: Island) {
  const { pop, area, farm, factory, mountain, sfarm, tower, seisei } = island;
  const { bank, port, forest, fireStation, police, hospital } = island;
  const { windmill, school } = island;
  return {
    pop,
    area,
    farm,
    factory,
    mountain,
    sfarm,
    tower,
    seisei,
    bank,
    port,
    forest,
    fireStation,
    police,
    hospital,
    windmill,
    school,
  };
}

export class GameRepository {
  public readonly driver: SyncSqlDriver;
  private readonly syncedLogState = new WeakMap<
    Log,
    { revision: number; count: number }
  >();

  constructor(driver: SyncSqlDriver) {
    this.driver = driver;
  }

  public initSchema(): void {
    this.runMigrations(DEFAULT_MIGRATIONS);
    this.ensureDelayedTurn2Column();
  }

  private ensureDelayedTurn2Column(): void {
    const cols = this.driver.all<{ name: string }>(
      "PRAGMA table_info(delayed_commands)",
    );
    if (cols.length > 0 && !cols.some((col) => col.name === "turn2")) {
      this.driver.exec(
        "ALTER TABLE delayed_commands ADD COLUMN turn2 INTEGER NOT NULL DEFAULT -1;",
      );
    }
  }

  public runMigrations(migrations: readonly Migration[]): void {
    this.driver.exec(SCHEMA_VERSION_TABLE_SQL);
    const currentVersion = this.getSchemaVersion();
    const pending = [...migrations]
      .filter((m) => m.version > currentVersion)
      .sort((a, b) => a.version - b.version);

    for (const migration of pending) {
      this.driver.transaction(() => {
        migration.up(this.driver);
        this.driver.run(
          "INSERT INTO schema_version (version, name, applied_at) VALUES (?, ?, ?)",
          migration.version,
          migration.name,
          Date.now(),
        );
      });
    }
  }

  public getSchemaVersion(): number {
    const row = this.driver.get<{ version: number | null }>(
      "SELECT MAX(version) AS version FROM schema_version",
    );
    return row?.version ?? 0;
  }

  public listAppliedMigrations(): AppliedMigration[] {
    const rows = this.driver.all<{
      version: number;
      name: string;
      applied_at: number;
    }>(
      "SELECT version, name, applied_at FROM schema_version ORDER BY version ASC",
    );
    return rows.map((row) => ({
      version: row.version,
      name: row.name,
      appliedAt: row.applied_at,
    }));
  }

  public hasState(): boolean {
    const row = this.driver.get<{ present: number }>(
      "SELECT 1 AS present FROM game_state WHERE id = 1",
    );
    return row !== undefined;
  }

  public loadInto(hako: Hakojima): boolean {
    const state = this.driver.get<GameStateRow>(
      "SELECT id, next_id, island_last_time, island_turn FROM game_state WHERE id = 1",
    );

    if (!state) {
      return false;
    }

    hako.nextId = state.next_id;
    hako.islandLastTime = state.island_last_time;
    hako.islandTurn = state.island_turn;

    const islandRows = this.driver.all<IslandRow>(
      `SELECT id, name, prize, absent, comment, password, money, food, pop, area, farm, factory, mountain, score, sort_order, lands_json, commands_json, meta_json
       FROM islands
       ORDER BY sort_order ASC, id ASC`,
    );

    const bbsRows = this.driver.all<BbsRow>(
      "SELECT island_id, seq, message FROM island_bbs ORDER BY island_id, seq ASC",
    );

    const bbsByIsland = new Map<number, string[]>();

    for (const row of islandRows) {
      bbsByIsland.set(row.id, []);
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
      island.lands = deserializeLands(row.lands_json);
      island.commands = deserializeCommands(row.commands_json);
      island.bbs = bbsByIsland.get(row.id) ?? [];
      applyIslandMeta(island, row.meta_json);
      const saved = pickEstimatedValues(island);
      estimateIsland(island, { betweenTurns: true });
      // Perl は人口などを保存した値のまま読む (hako-main.cgi:1104)。計算し直すと、宇宙人口が抜け、
      // Battle Field の人口も変わる。meta_json が空の古いデータだけは、計算した値を使う
      if (isQhakoRuleset() && row.meta_json && row.meta_json !== "{}") {
        Object.assign(island, saved);
      }
      return island;
    });

    const logRows = this.driver.all<LogRow>(
      "SELECT id, turn, island_id, target_id, secret, log FROM logs ORDER BY id ASC",
    );

    hako.logData.replaceLogs(
      logRows.map(
        (row): LogData => ({
          turn: row.turn,
          id: row.island_id,
          targetId: row.target_id ?? 0,
          secret: row.secret !== 0,
          log: row.log,
        }),
      ),
    );
    this.syncedLogState.set(hako.logData, {
      revision: hako.logData.getRevision(),
      count: logRows.length,
    });

    const historyRows = this.driver.all<HistoryRow>(
      "SELECT id, turn, log FROM history ORDER BY id ASC",
    );

    hako.history = historyRows.map(
      (row): HistoryData => ({
        turn: row.turn,
        log: row.log,
      }),
    );

    this.ensureDelayedTurn2Column();
    const delayedRows = this.driver.all<DelayedCommandRow>(
      "SELECT id, execute_turn, turn2, island_id, kind, target, x, y, arg, tx, ty FROM delayed_commands ORDER BY execute_turn ASC, id ASC",
    );
    hako.delayedCommands = delayedRows.map((row): DelayedCommand => {
      const cmd: DelayedCommand = {
        id: row.id,
        executeTurn: row.execute_turn,
        islandId: row.island_id,
        kind: row.kind,
        target: row.target,
        x: row.x,
        y: row.y,
        arg: row.arg,
      };
      if (typeof row.turn2 === "number" && row.turn2 >= 0) {
        cmd.turn2 = row.turn2;
      }
      if (typeof row.tx === "number" && row.tx >= 0) {
        cmd.tx = row.tx;
      }
      if (typeof row.ty === "number" && row.ty >= 0) {
        cmd.ty = row.ty;
      }
      return cmd;
    });

    const oceanRow = this.driver.get<{ data_json: string }>(
      "SELECT data_json FROM submaps WHERE key = 'ocean'",
    );
    hako.oceanMap = oceanRow
      ? (JSON.parse(oceanRow.data_json) as SubmapState)
      : createSubmap(12);
    clearOceanShield(hako.oceanMap);
    const spaceRow = this.driver.get<{ data_json: string }>(
      "SELECT data_json FROM submaps WHERE key = 'space'",
    );
    hako.spaceMap = spaceRow
      ? (JSON.parse(spaceRow.data_json) as SubmapState)
      : createSpaceMap(settings.islandSize, hako.islandTurn);
    const commRow = this.driver.get<{ data_json: string }>(
      "SELECT data_json FROM submaps WHERE key = 'community'",
    );
    hako.community = commRow
      ? (JSON.parse(commRow.data_json) as WorldCommunityState)
      : createDefaultCommunityState();
    // 以前の版が保存した敗戦時の地図は、誰でも見られたため引き継がない
    if (hako.community.tournament) {
      delete (hako.community.tournament as { loserMaps?: unknown }).loserMaps;
    }
    const accessRow = this.driver.get<{ data_json: string }>(
      "SELECT data_json FROM submaps WHERE key = 'access_stats'",
    );
    if (accessRow) {
      try {
        hako.community.accessStats = JSON.parse(
          accessRow.data_json,
        ) as WorldCommunityState["accessStats"];
      } catch {
        // ignore malformed access_stats
      }
    }

    return true;
  }

  public saveAll(hako: Hakojima): void {
    let nextLogState: { revision: number; count: number } | undefined;
    this.driver.transaction(() => {
      this.upsertGameState(hako);

      if (hako.islands.length === 0) {
        this.driver.exec("DELETE FROM islands;");
      } else {
        const placeholders = hako.islands.map(() => "?").join(", ");
        this.driver.run(
          `DELETE FROM islands WHERE id NOT IN (${placeholders})`,
          ...hako.islands.map((island) => island.id),
        );
      }

      hako.islands.forEach((island, index) => {
        this.upsertIsland(island, index);
        this.replaceIslandBbs(island.id, island.bbs);
      });

      nextLogState = this.syncLogs(hako.logData);

      this.replaceHistory(hako.history);
      this.replaceDelayedCommands(hako.delayedCommands);
      this.upsertSubmap("ocean", hako.oceanMap);
      this.upsertSubmap("space", hako.spaceMap);
      this.upsertSubmapRaw("community", JSON.stringify(hako.community));
      this.upsertSubmapRaw(
        "access_stats",
        JSON.stringify(hako.community.accessStats),
      );
    });
    if (nextLogState) {
      this.syncedLogState.set(hako.logData, nextLogState);
    }
  }

  private syncLogs(logStore: Log): { revision: number; count: number } {
    const entries = logStore.getLog();
    const revision = logStore.getRevision();
    const prev = this.syncedLogState.get(logStore);

    if (prev && prev.revision === revision && entries.length >= prev.count) {
      for (let i = prev.count; i < entries.length; i++) {
        const entry = entries[i];
        this.driver.run(
          "INSERT INTO logs (turn, island_id, target_id, secret, log) VALUES (?, ?, ?, ?, ?)",
          entry.turn,
          entry.id,
          entry.targetId ?? 0,
          entry.secret ? 1 : 0,
          entry.log,
        );
      }
      return { revision, count: entries.length };
    }

    this.driver.exec("DELETE FROM logs;");
    for (const entry of entries) {
      this.driver.run(
        "INSERT INTO logs (turn, island_id, target_id, secret, log) VALUES (?, ?, ?, ?, ?)",
        entry.turn,
        entry.id,
        entry.targetId ?? 0,
        entry.secret ? 1 : 0,
        entry.log,
      );
    }
    return { revision, count: entries.length };
  }

  public saveCommunity(hako: Hakojima): void {
    this.driver.transaction(() => {
      this.upsertSubmapRaw("community", JSON.stringify(hako.community));
      this.upsertSubmapRaw(
        "access_stats",
        JSON.stringify(hako.community.accessStats),
      );
    });
  }

  public saveAccessStats(hako: Hakojima): void {
    this.driver.transaction(() => {
      this.upsertSubmapRaw(
        "access_stats",
        JSON.stringify(hako.community.accessStats),
      );
    });
  }

  public saveSubmaps(hako: Hakojima): void {
    this.driver.transaction(() => {
      this.upsertSubmap("ocean", hako.oceanMap);
      this.upsertSubmap("space", hako.spaceMap);
    });
  }

  private upsertSubmap(key: string, submap: SubmapState): void {
    this.upsertSubmapRaw(key, JSON.stringify(submap));
  }

  private upsertSubmapRaw(key: string, dataJson: string): void {
    this.driver.run(
      `INSERT INTO submaps (key, data_json) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET data_json = excluded.data_json`,
      key,
      dataJson,
    );
  }

  public saveNewIsland(hako: Hakojima, island: Island): void {
    this.driver.transaction(() => {
      this.upsertGameState(hako);
      const sortOrder = Math.max(
        0,
        hako.islands.findIndex((item) => item.id === island.id),
      );
      this.upsertIsland(island, sortOrder);
      this.replaceIslandBbs(island.id, island.bbs);
      this.replaceHistory(hako.history);
      this.upsertSubmap("ocean", hako.oceanMap);
    });
  }

  public saveIslandAndHistory(hako: Hakojima, island: Island): void {
    this.driver.transaction(() => {
      const sortOrder = Math.max(
        0,
        hako.islands.findIndex((item) => item.id === island.id),
      );
      this.upsertIsland(island, sortOrder);
      this.replaceHistory(hako.history);
    });
  }

  public saveCommands(
    islandId: number,
    commands: Command[],
    island?: Island,
  ): void {
    this.driver.transaction(() => {
      if (island) {
        this.driver.run(
          "UPDATE islands SET commands_json = ?, meta_json = ? WHERE id = ?",
          serializeCommands(commands),
          serializeIslandMeta(island),
          islandId,
        );
      } else {
        this.driver.run(
          "UPDATE islands SET commands_json = ? WHERE id = ?",
          serializeCommands(commands),
          islandId,
        );
      }
    });
  }

  public saveBbs(islandId: number, bbs: string[]): void {
    this.driver.transaction(() => {
      this.replaceIslandBbs(islandId, bbs);
    });
  }

  public saveGameState(hako: Hakojima): void {
    this.driver.transaction(() => {
      this.upsertGameState(hako);
    });
  }

  public createBackup(hako: Hakojima, maxBackups: number): void {
    if (maxBackups <= 0) return;
    const snapshot = serializeSnapshot(hako);
    const now = Date.now();
    this.driver.transaction(() => {
      this.driver.run("DELETE FROM backups WHERE slot >= ?", maxBackups - 1);
      for (let slot = maxBackups - 2; slot >= 0; slot--) {
        this.driver.run(
          "UPDATE backups SET slot = slot + 1 WHERE slot = ?",
          slot,
        );
      }
      this.driver.run(
        "INSERT INTO backups (slot, turn, island_last_time, created_at, snapshot_json) VALUES (?, ?, ?, ?, ?)",
        0,
        hako.islandTurn,
        hako.islandLastTime,
        now,
        snapshot,
      );
    });
  }

  public listBackups(): BackupMeta[] {
    const rows = this.driver.all<{
      slot: number;
      turn: number;
      island_last_time: number;
      created_at: number;
    }>(
      "SELECT slot, turn, island_last_time, created_at FROM backups ORDER BY slot ASC",
    );
    return rows.map((row) => ({
      slot: row.slot,
      turn: row.turn,
      islandLastTime: row.island_last_time,
      createdAt: row.created_at,
    }));
  }

  public restoreBackup(slot: number, hako: Hakojima): boolean {
    const row = this.driver.get<{ snapshot_json: string }>(
      "SELECT snapshot_json FROM backups WHERE slot = ?",
      slot,
    );
    if (!row) {
      return false;
    }
    loadSnapshot(hako, row.snapshot_json);
    this.saveAll(hako);
    return true;
  }

  public deleteBackup(slot: number): boolean {
    const result = this.driver.run("DELETE FROM backups WHERE slot = ?", slot);
    return result.changes > 0;
  }

  public close(): void {
    this.driver.close();
  }

  private upsertGameState(hako: Hakojima): void {
    this.driver.run(
      `INSERT INTO game_state (id, next_id, island_last_time, island_turn)
       VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         next_id = excluded.next_id,
         island_last_time = excluded.island_last_time,
         island_turn = excluded.island_turn`,
      hako.nextId,
      hako.islandLastTime,
      hako.islandTurn,
    );
  }

  private upsertIsland(island: Island, sortOrder: number): void {
    this.driver.run(
      `INSERT INTO islands (
         id, name, prize, absent, comment, password,
         money, food, pop, area, farm, factory, mountain, score, sort_order, lands_json, commands_json, meta_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
         sort_order = excluded.sort_order,
         lands_json = excluded.lands_json,
         commands_json = excluded.commands_json,
         meta_json = excluded.meta_json`,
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
      serializeLands(island.lands),
      serializeCommands(island.commands),
      serializeIslandMeta(island),
    );
  }

  private replaceDelayedCommands(delayed: DelayedCommand[]): void {
    this.ensureDelayedTurn2Column();
    this.driver.exec("DELETE FROM delayed_commands;");
    for (const cmd of delayed) {
      this.driver.run(
        "INSERT INTO delayed_commands (execute_turn, turn2, island_id, kind, target, x, y, arg, tx, ty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        cmd.executeTurn,
        cmd.turn2 ?? -1,
        cmd.islandId,
        cmd.kind,
        cmd.target,
        cmd.x,
        cmd.y,
        cmd.arg,
        cmd.tx ?? -1,
        cmd.ty ?? -1,
      );
    }
  }

  private replaceIslandBbs(islandId: number, bbs: string[]): void {
    this.driver.run("DELETE FROM island_bbs WHERE island_id = ?", islandId);
    bbs.forEach((message, seq) => {
      this.driver.run(
        "INSERT INTO island_bbs (island_id, seq, message) VALUES (?, ?, ?)",
        islandId,
        seq,
        message,
      );
    });
  }

  private replaceHistory(history: HistoryData[]): void {
    this.driver.exec("DELETE FROM history;");
    for (const item of history) {
      this.driver.run(
        "INSERT INTO history (turn, log) VALUES (?, ?)",
        item.turn,
        item.log,
      );
    }
  }
}
