import coms from "../coms";
import { isWarMode } from "../gameMode";
import type Hakojima from "../Hakojima";
import {
  addBaseExp,
  countGrow,
  encodeMonsterValue,
  expToLevel,
  getBaseExpCap,
  HEX_RANGE_1,
  HEX_RANGE_2,
  monsterSpec,
  replaceLandPreservingNation,
  shipSpec,
  stepHex,
} from "../hex";
import * as Island from "../Island";
import { addMonsterPrize, formatPrize, parsePrize } from "../prize";
import settings from "../settings";
import { encodeWeather, parseWeather } from "../weather";
import { randomPointArray, type TurnContext } from "./context";
import { slideBackRepeatCommand } from "./qhakoCommands";

export const OCEAN_LOG_ID = 888;
export const SPACE_LOG_ID = 999;

// Perl init-game.cgi:150, 153
export const SPACE_EFFICIENCY = 5;
export const SPACE_INCOME = 5;

export interface SpaceSubmapState extends Island.SubmapState {
  solarWindActive?: boolean;
  solarWindLastTurn?: number;
  lastEstimate0Turn?: number;
  food?: number;
  foodP?: number;
  foodC?: number;
  area?: number;
  pop?: number;
  farm?: number;
  factory?: number;
  space?: string | number;
  earthAttack?: number;
  spaceMonsterCount?: number;
}

interface SpaceIslandExt extends Island.Island {
  spop?: number;
  spop2?: number;
  spaceHasFarm?: number;
  spaceHasFactory?: number;
  comsfood?: number;
  displus?: number;
}

export function isSolarWindActive(space: Island.SubmapState): boolean {
  const ext = space as SpaceSubmapState;
  if (!ext.solarWindActive) return false;
  if (
    ext.solarWindTurn !== undefined &&
    ext.solarWindLastTurn !== undefined &&
    ext.solarWindTurn > ext.solarWindLastTurn
  ) {
    return false;
  }
  return true;
}

export function getEarthAttackCount(space: Island.SubmapState): number {
  return (space as SpaceSubmapState).earthAttack ?? 0;
}

function getSatelliteType(cell: Island.Land): number {
  return cell.value >= 1000 ? Math.floor(cell.value / 1000) : cell.value;
}

/**
 * 宇宙セルの不満度取得。
 * SpaceSatellite は value2 に燃料を保持しているため、別フィールド dis で不満度を管理する。
 */
export function getSpaceDis(cell: Island.Land): number {
  return cell.kind === Island.lands.SpaceSatellite
    ? (cell.dis ?? 0)
    : (cell.value2 ?? 0);
}

/**
 * 宇宙セルの不満度をクランプせずそのまま設定する。
 * Perl hako-turn.cgi では宇宙コマンド実行時は即時 0 クランプを行わず、
 * ターン処理の spaceEstimate 末尾 (L9086-9090) で [0, 200] に正規化する。
 */
function setSpaceDisRaw(cell: Island.Land, value: number): void {
  if (cell.kind === Island.lands.SpaceSatellite) {
    cell.dis = value;
  } else {
    cell.value2 = value;
  }
}

function setSpaceDis(cell: Island.Land, value: number): void {
  const clamped = Math.max(0, Math.min(200, value));
  setSpaceDisRaw(cell, clamped);
}

// 維持費切れで種類が0に変わったターン。保有数は変わる前の種類で数えてあるので、そのターンは減らさない
const lapsedSatelliteTurn = new WeakMap<Island.Land, number>();

function decrementSatelliteOwner(
  ctx: TurnContext,
  ownerId: number | undefined,
  cell: Island.Land,
): void {
  if (!ownerId || cell.kind !== Island.lands.SpaceSatellite) return;
  if (lapsedSatelliteTurn.get(cell) === ctx.turn) return;
  const satType = getSatelliteType(cell);
  const owner = ctx.getIsland(ownerId);
  if (owner && satType >= 0 && satType < owner.satellites.length) {
    owner.satellites[satType] = Math.max(
      0,
      (owner.satellites[satType] ?? 0) - 1,
    );
  }
}

function incrementSatelliteOwner(
  owner: Island.Island | undefined,
  cell: Island.Land,
): void {
  if (!owner || cell.kind !== Island.lands.SpaceSatellite) return;
  const satType = getSatelliteType(cell);
  if (satType >= 0 && satType < owner.satellites.length) {
    owner.satellites[satType] = (owner.satellites[satType] ?? 0) + 1;
  }
}

function inSubmapBounds(size: number, x: number, y: number): boolean {
  return x >= 0 && x < size && y >= 0 && y < size;
}

function safeRand(random: (n: number) => number, n: number): number {
  if (n <= 1) return 0;
  const r = random(n);
  return ((r % n) + n) % n;
}

function ensureSpaceEarth(space: Island.SubmapState): {
  ex: number;
  ey: number;
} {
  const center = Math.max(0, Math.floor(space.size / 2) - 1);
  const ex = center;
  const ey = center;
  // 既に地球があればその座標を返す
  for (let x = 0; x < space.size; x++) {
    for (let y = 0; y < space.size; y++) {
      if (space.grid[x]?.[y]?.kind === Island.lands.SpaceEarth) {
        return { ex: x, ey: y };
      }
    }
  }
  if (inSubmapBounds(space.size, ex, ey)) {
    space.grid[ex][ey] = { kind: Island.lands.SpaceEarth, value: 0, nation: 0 };
  }
  return { ex, ey };
}

/**
 * 共通海域マップ整備 (Perl hako-main.cgi:2332-2351 `sub OceanMente` 準拠)。
 * 対象島 (islandId) に所属する海域マスをすべて走査し、
 * OceanPlayer / OceanIsland は無人島(OceanIsland=71)へ戻し、
 * それ以外（艦船・海域施設など）は海(Sea=0)へ戻した上で、
 * value / kind2 / value2 / nation をすべて 0 クリアする。
 */
export function oceanMente(hako: Hakojima, islandId: number): void {
  if (!hako.oceanMap?.grid || islandId <= 0) return;
  const ocean = hako.oceanMap;
  const size = ocean.size;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = ocean.grid[x]?.[y];
      if (!cell) continue;
      const isPlayerOfIsland =
        cell.kind === Island.lands.OceanPlayer && cell.value === islandId;
      const isShipOfIsland =
        cell.kind >= 101 &&
        cell.kind <= 116 &&
        shipSpec(cell.value).ownerId === islandId;
      if (cell.nation === islandId || isPlayerOfIsland || isShipOfIsland) {
        const nextKind =
          cell.kind === Island.lands.OceanPlayer ||
          cell.kind === Island.lands.OceanIsland
            ? Island.lands.OceanIsland
            : Island.lands.Sea;
        ocean.grid[x][y] = {
          kind: nextKind,
          value: 0,
          kind2: Island.lands.Sea,
          value2: 0,
          nation: 0,
        };
      }
    }
  }
}

/**
 * 共通海域マップ (12x12) を現役島リストと同期する (Perl OceanMente 準拠)。
 * - 消滅・削除島の所属マスを整備し、OceanPlayer / OceanIsland は無人島(71)へ、
 *   それ以外（艦船・海域施設など）は海(0)へ戻して各値を 0 クリアする。
 * - 新規島は既存無人島(71)をランダム置換して配置する。
 */
/**
 * Perl hako-main.cgi:2267-2290 `seaAround($Hocean->{'land'}, $x, $y, 7) == 7` 準拠:
 * 中心および周囲6ヘクス（範囲外は海扱い）がすべて海(Sea)であるかを判定する。
 */
export function isOceanSeaAround7(
  ocean: Island.SubmapState,
  x: number,
  y: number,
): boolean {
  const size = ocean.size;
  for (let d = 0; d < 7; d++) {
    const { sx, sy } = stepHex(x, y, d);
    if (!inSubmapBounds(size, sx, sy)) continue;
    if (ocean.grid[sx][sy].kind !== Island.lands.Sea) {
      return false;
    }
  }
  return true;
}

/**
 * Perl hako-make.cgi:160-196 準拠: 新規島を共通海域マップへ配置し座標を記録する。
 * 1. 無人島 (OceanIsland=71) をランダム探索して置換配置
 * 2. 無人島枯渇時は周囲1ヘクスが全て海 (seaAround == 7) のマスをランダム探索
 * 3. いずれも存在しない場合は配置不可として null を返す（海域満杯時拒否）
 */
export function placeIslandOnOceanMap(
  hako: Hakojima,
  island: Island.Island,
  random: (n: number) => number = (n) => Math.floor(Math.random() * n),
): { x: number; y: number } | null {
  const ocean = hako.oceanMap;
  const size = ocean.size;

  // 既に配置済みであればその座標を返す
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = ocean.grid[x][y];
      if (
        cell.kind === Island.lands.OceanPlayer &&
        (cell.value === island.id || cell.nation === island.id)
      ) {
        island.oceanX = x;
        island.oceanY = y;
        return { x, y };
      }
    }
  }

  // 1. 無人島(OceanIsland=71)を探索
  const uninhabitedSpots: Array<[number, number]> = [];
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      if (ocean.grid[x][y].kind === Island.lands.OceanIsland) {
        uninhabitedSpots.push([x, y]);
      }
    }
  }

  let chosen: [number, number] | null = null;
  if (uninhabitedSpots.length > 0) {
    chosen = uninhabitedSpots[safeRand(random, uninhabitedSpots.length)];
  } else {
    // 2. 無人島枯渇時: 周囲1ヘクスが全て海 (seaAround == 7) のマスを探索
    const seaAround7Spots: Array<[number, number]> = [];
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        if (isOceanSeaAround7(ocean, x, y)) {
          seaAround7Spots.push([x, y]);
        }
      }
    }
    if (seaAround7Spots.length > 0) {
      chosen = seaAround7Spots[safeRand(random, seaAround7Spots.length)];
    }
  }

  if (!chosen) {
    return null;
  }

  const [px, py] = chosen;
  ocean.grid[px][py] = {
    kind: Island.lands.OceanPlayer,
    value: island.id,
    value2: 0, // Perl hako-make.cgi:192-194: 耐久 (landValue2) は設定しない
    nation: island.id,
  };
  island.oceanX = px;
  island.oceanY = py;
  return { x: px, y: py };
}

export function syncOceanMap(
  hako: Hakojima,
  random: (n: number) => number = (n) => Math.floor(Math.random() * n),
): void {
  const ocean = hako.oceanMap;
  const size = ocean.size;
  const activeById = new Map(hako.islands.map((i) => [i.id, i]));
  const placedIds = new Set<number>();

  // 1. 消滅・削除した島の海域マスを Perl OceanMente 仕様で整備
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = ocean.grid[x][y];
      if (cell.kind === Island.lands.OceanPlayer) {
        const playerId = cell.value > 0 ? cell.value : (cell.nation ?? 0);
        const activeIsl = playerId > 0 ? activeById.get(playerId) : undefined;
        if (activeIsl) {
          placedIds.add(playerId);
          activeIsl.oceanX = x;
          activeIsl.oceanY = y;
          if (cell.value !== playerId) {
            cell.value = playerId;
          }
          if (cell.nation !== playerId) {
            cell.nation = playerId;
          }
        } else {
          ocean.grid[x][y] = {
            kind: Island.lands.OceanIsland,
            value: 0,
            kind2: Island.lands.Sea,
            value2: 0,
            nation: 0,
          };
        }
      } else {
        const nationOwner = cell.nation ?? 0;
        const shipOwner =
          cell.kind >= 101 && cell.kind <= 116
            ? shipSpec(cell.value).ownerId
            : 0;
        const isDeadNation = nationOwner > 0 && !activeById.has(nationOwner);
        const isDeadShip = shipOwner > 0 && !activeById.has(shipOwner);
        if (isDeadNation || isDeadShip) {
          const nextKind =
            cell.kind === Island.lands.OceanIsland
              ? Island.lands.OceanIsland
              : Island.lands.Sea;
          ocean.grid[x][y] = {
            kind: nextKind,
            value: 0,
            kind2: Island.lands.Sea,
            value2: 0,
            nation: 0,
          };
        }
      }
    }
  }

  // 2. 無人島(OceanIsland=71)が不足していれば周囲全海 (seaAround == 7) マスへ分散配置
  const uninhabitedSpots: Array<[number, number]> = [];
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      if (ocean.grid[x][y].kind === Island.lands.OceanIsland) {
        uninhabitedSpots.push([x, y]);
      }
    }
  }
  const desiredUninhabited = Math.max(8, hako.islands.length + 4);
  if (uninhabitedSpots.length < desiredUninhabited) {
    const seaCells: Array<[number, number]> = [];
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        if (isOceanSeaAround7(ocean, x, y)) {
          seaCells.push([x, y]);
        }
      }
    }
    while (
      uninhabitedSpots.length < desiredUninhabited &&
      seaCells.length > 0
    ) {
      const idx = safeRand(random, seaCells.length);
      const [ux, uy] = seaCells.splice(idx, 1)[0];
      if (!isOceanSeaAround7(ocean, ux, uy)) continue;
      ocean.grid[ux][uy] = { kind: Island.lands.OceanIsland, value: 0 };
      uninhabitedSpots.push([ux, uy]);
    }
  }

  // 3. 未配置の現役島を無人島(71)または周囲全海(seaAround == 7)マスへ配置
  for (const island of hako.islands) {
    if (placedIds.has(island.id)) continue;
    const placed = placeIslandOnOceanMap(hako, island, random);
    if (placed) {
      placedIds.add(island.id);
    }
  }
}

/**
 * 共通海域マップを偏りなく再生成したプレビュー用グリッドを返す（hako.oceanMap は変更しない）。
 * - 現役島はすべて配置する
 * - 無人島とあわせて maxIsland 以上（最低でも 現役島数+4）の島をマップ全体へ均等に分散配置する
 */
export function generateRegeneratedOceanMap(
  hako: Hakojima,
  random: (n: number) => number = (n) => Math.floor(Math.random() * n),
): { size: number; grid: Island.Land[][] } {
  const size = hako.oceanMap?.size || 12;
  const grid: Island.Land[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => ({
      kind: Island.lands.Sea,
      value: 0,
    })),
  );
  const tempOcean: Island.SubmapState = {
    size,
    grid,
    bbs: [],
  };

  const innerSpan = Math.max(0, size - 2);
  const maxInnerCells = innerSpan * innerSpan;
  const desiredTotal = Math.min(
    maxInnerCells,
    Math.max(settings.maxIsland, hako.islands.length + 4, 8),
  );

  const spots: Array<[number, number]> = [];
  if (innerSpan > 0 && desiredTotal > 0) {
    // 1点目は内側マスからランダムに配置
    const firstX = safeRand(random, innerSpan) + 1;
    const firstY = safeRand(random, innerSpan) + 1;
    spots.push([firstX, firstY]);
    grid[firstX][firstY] = { kind: Island.lands.OceanIsland, value: 0 };

    // 2点目以降は既存配置点からの最小距離が大きい上位候補からランダム選択し、偏りを抑える
    while (spots.length < desiredTotal) {
      const seaAroundCandidates: Array<[number, number]> = [];
      const fallbackCandidates: Array<[number, number]> = [];
      for (let x = 1; x < size - 1; x++) {
        for (let y = 1; y < size - 1; y++) {
          if (grid[x][y].kind !== Island.lands.Sea) continue;
          if (isOceanSeaAround7(tempOcean, x, y)) {
            seaAroundCandidates.push([x, y]);
          } else {
            fallbackCandidates.push([x, y]);
          }
        }
      }
      const pool =
        seaAroundCandidates.length > 0
          ? seaAroundCandidates
          : fallbackCandidates;
      if (pool.length === 0) break;

      const scored = pool.map(([cx, cy]) => {
        let minDistSq = Number.POSITIVE_INFINITY;
        for (const [sx, sy] of spots) {
          const dx = cx - sx;
          const dy = cy - sy;
          const d = dx * dx + dy * dy;
          if (d < minDistSq) minDistSq = d;
        }
        return { x: cx, y: cy, minDistSq };
      });
      scored.sort((a, b) => b.minDistSq - a.minDistSq);
      const topK = Math.min(6, scored.length);
      const chosen = scored[safeRand(random, topK)];
      spots.push([chosen.x, chosen.y]);
      grid[chosen.x][chosen.y] = { kind: Island.lands.OceanIsland, value: 0 };
    }
  }

  // 配置スポットをシャッフルして現役島を割り当て
  for (let i = spots.length - 1; i > 0; i--) {
    const j = safeRand(random, i + 1);
    const tmp = spots[i];
    spots[i] = spots[j];
    spots[j] = tmp;
  }

  for (let i = 0; i < hako.islands.length && i < spots.length; i++) {
    const isl = hako.islands[i];
    const [px, py] = spots[i];
    grid[px][py] = {
      kind: Island.lands.OceanPlayer,
      value: isl.id,
      value2: 0,
      nation: isl.id,
    };
  }

  return { size, grid };
}

/**
 * プレビュー済みの海域マップグリッドを検証のうえ hako.oceanMap へ反映する。
 * - 海域BBS (hako.oceanMap.bbs) は保持する
 * - 現役島の oceanX / oceanY を新座標へ同期する
 */
export function applyRegeneratedOceanMap(
  hako: Hakojima,
  nextGrid: Island.Land[][],
): { ok: true } | { ok: false; err: string } {
  const size = hako.oceanMap?.size || 12;
  if (!Array.isArray(nextGrid) || nextGrid.length !== size) {
    return { ok: false, err: "Invalid ocean map size." };
  }

  const activeIds = new Set(hako.islands.map((i) => i.id));
  const placedCoords = new Map<number, { x: number; y: number }>();
  const clonedGrid: Island.Land[][] = [];

  for (let x = 0; x < size; x++) {
    const col = nextGrid[x];
    if (!Array.isArray(col) || col.length !== size) {
      return { ok: false, err: "Invalid ocean map column length." };
    }
    const nextCol: Island.Land[] = [];
    for (let y = 0; y < size; y++) {
      const cell = col[y];
      if (!cell || typeof cell.kind !== "number") {
        return { ok: false, err: "Invalid ocean map cell." };
      }
      const sanitized: Island.Land = {
        kind: cell.kind,
        value: typeof cell.value === "number" ? cell.value : 0,
        ...(cell.kind2 !== undefined ? { kind2: cell.kind2 } : {}),
        ...(cell.value2 !== undefined ? { value2: cell.value2 } : {}),
        ...(cell.nation !== undefined ? { nation: cell.nation } : {}),
      };
      if (sanitized.kind === Island.lands.OceanPlayer) {
        const id =
          sanitized.value > 0 ? sanitized.value : (sanitized.nation ?? 0);
        if (!activeIds.has(id)) {
          return {
            ok: false,
            err: `Ocean map contains unknown island id #${id}.`,
          };
        }
        if (placedCoords.has(id)) {
          return {
            ok: false,
            err: `Ocean map contains duplicate island id #${id}.`,
          };
        }
        sanitized.value = id;
        sanitized.nation = id;
        placedCoords.set(id, { x, y });
      }
      nextCol.push(sanitized);
    }
    clonedGrid.push(nextCol);
  }

  for (const isl of hako.islands) {
    if (!placedCoords.has(isl.id)) {
      return {
        ok: false,
        err: `Ocean map is missing active island #${isl.id}.`,
      };
    }
  }

  hako.oceanMap = {
    ...hako.oceanMap,
    size,
    grid: clonedGrid,
  };
  for (const isl of hako.islands) {
    const coord = placedCoords.get(isl.id);
    if (coord) {
      isl.oceanX = coord.x;
      isl.oceanY = coord.y;
    }
  }

  return { ok: true };
}

export function executeOceanCommand(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
  cost: number,
  rpx?: number[],
  rpy?: number[],
): number | null {
  const Commands = coms.coms;
  const { kind, x, y } = command;
  if (
    kind !== Commands.oceanMissileNM.id &&
    kind !== Commands.oceanMissilePP.id &&
    kind !== Commands.oceanMissileST.id
  ) {
    return null;
  }
  const ocean = ctx.oceanMap;
  if (!ocean || !inSubmapBounds(ocean.size, x, y)) {
    return 0;
  }

  // Perl hako-turn.cgi:4052-4064: 自島基地（Base/Sbase/Dokan/SS防衛）を rpx/rpy ランダム座標順で探索・Lv分ループ
  const scanPoints =
    rpx && rpy && rpx.length === rpy.length ? { rpx, rpy } : randomPointArray();
  const bases: Array<{ bx: number; by: number; level: number }> = [];
  for (let i = 0; i < scanPoints.rpx.length; i++) {
    const bx = scanPoints.rpx[i];
    const by = scanPoints.rpy[i];
    const c = island.lands[bx]?.[by];
    if (!c) continue;
    if (
      c.kind === Island.lands.Base ||
      c.kind === Island.lands.Sbase ||
      c.kind === Island.lands.Dokan ||
      (c.kind === Island.lands.Defence && c.value === 3)
    ) {
      bases.push({ bx, by, level: expToLevel(c, ctx.warMode) });
    }
  }
  if (bases.length === 0) {
    ctx.logEvent(
      {
        v: 1,
        kind: "missile.noBase",
        island: island.name,
        comId: kind,
      },
      island.id,
    );
    return 0;
  }

  let remaining = command.arg > 0 ? command.arg : 10000;
  // Perl hako-turn.cgi:4034-4043: NM=19, SPP=8, PP=7
  const err =
    kind === Commands.oceanMissileNM.id
      ? 19
      : kind === Commands.oceanMissileST.id
        ? 8
        : kind === Commands.oceanMissilePP.id
          ? 7
          : 1;

  // Perl hako-turn.cgi:4045-4049: 戦争モードではコスト500未満のミサイルは資金の代わりに兵器消費
  const useWeapon = (Boolean(ctx.warMode) || isWarMode(ctx.hako)) && cost < 500;
  const unitCost = useWeapon ? Math.trunc(cost / 10) : cost;

  let flag = false;
  let fired = 0;
  let mslogCtM = 0;
  const mslogCtW = 0;
  let mslogCtD = 0;
  for (const base of bases) {
    // Perl hako-turn.cgi:4051, 4063: 外側ループは >= $cost で判定し基地到達時に $flag = 1
    if (
      remaining <= 0 ||
      !(useWeapon ? island.weapon >= unitCost : island.money >= unitCost)
    ) {
      break;
    }
    flag = true;
    let shots = base.level;
    // Perl hako-turn.cgi:4067: while(($level > 0) && ($island->{$mcost} > $cost))
    while (
      shots > 0 &&
      remaining > 0 &&
      (useWeapon ? island.weapon > unitCost : island.money > unitCost)
    ) {
      shots--;
      remaining--;
      fired++;
      if (useWeapon) {
        island.weapon -= unitCost;
      } else {
        island.money -= unitCost;
      }

      let r = err > 1 ? ctx.random(err) : 0;
      if (kind === Commands.oceanMissileST.id && r === 7) {
        r = 0;
      }
      const pt = stepHex(x, y, r);
      if (!inSubmapBounds(ocean.size, pt.sx, pt.sy)) {
        mslogCtM++;
        continue;
      }
      const tx = pt.sx;
      const ty = pt.sy;
      const cell = ocean.grid[tx][ty];

      if (cell.kind === Island.lands.OceanPlayer) {
        // Perl hako-turn.cgi:4099-4113: 他島攻撃（国連保護チェック→シールド減算→巨大隕石/隕石）
        const targetIsl = ctx.getIsland(cell.value);
        if (!targetIsl) {
          mslogCtM++;
          continue;
        }
        // Perl hako-turn.cgi:4100: ($tIsland->{'turnsu'} + $tIsland->{'evil'} < $HdisUN) || ($tIsland->{'evil'} == 0)
        // evil === 0 は unProtectionTurns === 0 でも独立して国連保護対象
        const underUN =
          (settings.unProtectionTurns > 0 &&
            targetIsl.turnsu + targetIsl.evil < settings.unProtectionTurns) ||
          targetIsl.evil === 0;
        if (underUN) {
          mslogCtD++;
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.oceanEvent",
              island: island.name,
              eventKey: "missileSplash",
              point: [tx, ty],
            },
            island.id,
            OCEAN_LOG_ID,
          );
        } else if ((cell.value2 ?? 0) > 0) {
          cell.value2 = (cell.value2 ?? 0) - 1;
          mslogCtD++;
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.oceanEvent",
              island: island.name,
              eventKey: "shieldHit",
              point: [tx, ty],
            },
            island.id,
            OCEAN_LOG_ID,
          );
        } else {
          // Perl hako-turn.cgi:4103-4109: シールド0は1%で巨大ミサイル、99%で相手島の隕石カウント Meteo += 5
          if (ctx.random(100) === 0) {
            const tMemo = ctx.islandMemo[targetIsl.id];
            if (tMemo) tMemo.bigmissile++;
          } else {
            const targetExt = targetIsl as Island.Island & { meteo?: number };
            targetExt.meteo = (targetExt.meteo ?? 0) + 5;
          }
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.oceanEvent",
              island: targetIsl.name,
              eventKey: "playerHit",
              point: [tx, ty],
            },
            island.id,
            OCEAN_LOG_ID,
          );
        }
      } else if (cell.kind === Island.lands.OceanIsland) {
        // Perl hako-turn.cgi:4114-4115: 無人島($HlandOcean)は空中爆破（消去しない）
        mslogCtD++;
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.oceanEvent",
            island: island.name,
            eventKey: "missileSplash",
            point: [tx, ty],
          },
          island.id,
          OCEAN_LOG_ID,
        );
      } else if (cell.kind === Island.lands.OceanMonster) {
        // Perl hako-turn.cgi:4116-4155: 海域怪獣（monsterSpec デコード・ダメージ1固定・賞金2倍・経験値・餌・怪獣賞）
        const { kind: mKind, hp: curHp } = monsterSpec(cell.value);
        const nextHp = curHp - 1;
        if (nextHp <= 0) {
          ocean.grid[tx][ty] = { kind: Island.lands.Sea, value: 0 };
          const expGain = settings.monsterExp[mKind] ?? 10;
          const baseCell = island.lands[base.bx]?.[base.by];
          if (
            baseCell &&
            (baseCell.kind === Island.lands.Base ||
              baseCell.kind === Island.lands.Sbase)
          ) {
            addBaseExp(
              island,
              base.bx,
              base.by,
              expGain,
              ctx.warMode ?? ctx.hako,
            );
            island.allex += expGain;
          }
          (island as SpaceIslandExt).displus = 200;
          // Perl hako-turn.cgi:4131-4132: 餌は一時値に入れ、ターン後半にストックへ移す
          if (ctx.islandMemo[island.id]) {
            ctx.islandMemo[island.id].esaAcquired = mKind;
          }
          // 怪獣賞付与
          const updatedPrize = addMonsterPrize(parsePrize(island.prize), mKind);
          island.prize = formatPrize(updatedPrize);
          // Perl hako-turn.cgi:4122,7984-7991 (logMsMonKillSpace, tId=888): 海域怪獣撃破をランキング記録
          ctx.recordMonsterKill?.(island.id, OCEAN_LOG_ID, mKind);
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.oceanEvent",
              island: island.name,
              eventKey: "monsterKilled",
              point: [tx, ty],
            },
            island.id,
            OCEAN_LOG_ID,
          );
          // 海域怪獣賞金2倍 (Perl hako-turn.cgi:4143-4148: monsterValue===0 なら賞金0、logMsMonMoney出力)
          const baseValue = settings.monsterValue[mKind] ?? 0;
          if (baseValue > 0) {
            const bounty = baseValue * 2;
            island.money += bounty;
            ctx.addPrizeMoney?.(island.id, bounty);
            ctx.logEvent(
              {
                v: 1,
                kind: "missile.monsterMoney",
                monsterKind: mKind,
                amount: bounty,
              },
              island.id,
            );
          }
        } else {
          ocean.grid[tx][ty].value = encodeMonsterValue(mKind, nextHp);
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.oceanEvent",
              island: island.name,
              eventKey: "monsterHit",
              point: [tx, ty],
            },
            island.id,
            OCEAN_LOG_ID,
          );
        }
      } else {
        // Perl hako-turn.cgi:4156-4161: その他地形（艦船等）を海(Sea)へ消去
        mslogCtM++;
        ocean.grid[tx][ty] = {
          kind: Island.lands.Sea,
          value: 0,
          value2: 0,
          nation: 0,
        };
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.oceanEvent",
            island: island.name,
            eventKey: "missileSplash",
            point: [tx, ty],
          },
          island.id,
          OCEAN_LOG_ID,
        );
      }
    }
  }

  // Perl hako-turn.cgi:4165-4170: $flag == 0 なら logMsMiss + return 0、到達時は logMissileSpace + return 1
  if (!flag) {
    ctx.logEvent(
      {
        v: 1,
        kind: "missile.noBase",
        island: island.name,
        comId: kind,
      },
      island.id,
    );
    return 0;
  }

  ctx.logEvent(
    {
      v: 1,
      kind: "qhako.missileSummary",
      island: island.name,
      target: "海域",
      point: [x, y],
      comId: kind,
      fired,
      hits: Math.max(0, fired - mslogCtM - mslogCtW - mslogCtD),
      harmless: mslogCtM,
      weather: mslogCtW,
      intercepted: mslogCtD,
    },
    island.id,
    OCEAN_LOG_ID,
  );
  return 1;
}

export function processOceanTurn(
  ctx: TurnContext,
  hako: Hakojima,
  random: (n: number) => number,
): void {
  const ocean = hako.oceanMap;
  const size = ocean.size;

  // Perl oceanHex (hako-turn.cgi:9310-9355): ランダム順走査 & 移動済みフラグで二重移動バグ防止
  const coords: Array<[number, number]> = [];
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      coords.push([x, y]);
    }
  }
  for (let i = coords.length - 1; i > 0; i--) {
    const j = safeRand(random, i + 1);
    const tmp = coords[i];
    coords[i] = coords[j];
    coords[j] = tmp;
  }

  const moved: number[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => 0),
  );

  for (const [x, y] of coords) {
    const cell = ocean.grid[x][y];
    if (cell.kind === Island.lands.Sea) {
      // Perl hako-turn.cgi:9322-9331: 各海マスごとに 1/$HdisSeaMonster (1/8000) で海域怪獣出現（HP 3倍）
      if (
        settings.disMonster > 0 &&
        settings.disSeaMonster > 0 &&
        random(settings.disSeaMonster) === 1
      ) {
        const mKind = random(2) === 0 ? 9 : 21;
        const bhp = settings.monsterBHP[mKind] ?? 3;
        const dhp = settings.monsterDHP[mKind] ?? 2;
        const hp = (bhp + (dhp > 0 ? random(dhp) : 0)) * 3;
        ocean.grid[x][y] = {
          kind: Island.lands.OceanMonster,
          value: encodeMonsterValue(mKind, Math.min(99, hp)),
        };
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.oceanEvent",
            island: "海域",
            eventKey: "monsterCome",
            point: [x, y],
            monsterKind: mKind,
          },
          OCEAN_LOG_ID,
        );
      }
      continue;
    }
    if (cell.kind !== Island.lands.OceanMonster) continue;
    if (moved[x][y] >= 2) continue;

    const encoded = cell.value >= 100;
    const mKind = encoded
      ? Math.floor(cell.value / 100)
      : random(2) === 0
        ? 9
        : 21;
    const mHp = encoded
      ? Math.max(1, cell.value % 100)
      : Math.max(1, cell.value);

    // Perl hako-turn.cgi:10211-10241 (monmove mode=4): 最大3回方向抽選し範囲外・障害物を避ける
    let destX = -1;
    let destY = -1;
    for (let attempt = 0; attempt < 3; attempt++) {
      const pt = stepHex(x, y, safeRand(random, 6) + 1);
      if (!inSubmapBounds(size, pt.sx, pt.sy)) continue;
      const cand = ocean.grid[pt.sx][pt.sy];
      if (
        (cand.kind === Island.lands.Defence && cand.value === 3) ||
        cand.kind === Island.lands.Mountain ||
        cand.kind === Island.lands.KInora ||
        cand.kind === Island.lands.Myhome ||
        cand.kind === Island.lands.OceanIsland ||
        cand.kind === Island.lands.Fuji ||
        cand.kind === Island.lands.Monument ||
        cand.kind === Island.lands.SMonument ||
        cand.kind === Island.lands.Monster ||
        cand.kind === Island.lands.OceanMonster
      ) {
        continue;
      }
      destX = pt.sx;
      destY = pt.sy;
      break;
    }
    if (destX < 0 || destY < 0) continue;

    const dest = ocean.grid[destX][destY];

    if (dest.kind === Island.lands.OceanPlayer) {
      const targetIsl = hako.islands.find((i) => i.id === dest.value);
      if (targetIsl) {
        // Perl準拠: 同種別・同HPのまま外周の海マスへ上陸（資金減なし・HPクランプなし）
        const iSize = settings.islandSize;
        const perimeterSea: Array<[number, number]> = [];
        for (let lx = 0; lx < iSize; lx++) {
          for (let ly = 0; ly < iSize; ly++) {
            const isEdge =
              lx === 0 || ly === 0 || lx === iSize - 1 || ly === iSize - 1;
            if (isEdge && targetIsl.lands[lx][ly].kind === Island.lands.Sea) {
              perimeterSea.push([lx, ly]);
            }
          }
        }
        let landingSpot: [number, number] | null = null;
        if (perimeterSea.length > 0) {
          landingSpot = perimeterSea[safeRand(random, perimeterSea.length)];
        } else {
          for (let lx = 0; lx < iSize && !landingSpot; lx++) {
            for (let ly = 0; ly < iSize && !landingSpot; ly++) {
              if (targetIsl.lands[lx][ly].kind === Island.lands.Sea) {
                landingSpot = [lx, ly];
              }
            }
          }
        }
        if (landingSpot) {
          const [lx, ly] = landingSpot;
          targetIsl.lands[lx][ly] = replaceLandPreservingNation(
            targetIsl.lands[lx][ly],
            Island.lands.Monster,
            encodeMonsterValue(mKind, mHp),
          );
          ocean.grid[x][y] = {
            kind: Island.lands.Sea,
            value: 0,
            kind2: Island.lands.Sea,
            value2: 0,
            nation: 0,
          };
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.oceanEvent",
              island: targetIsl.name,
              eventKey: "monsterAttack",
              point: [destX, destY],
            },
            targetIsl.id,
            OCEAN_LOG_ID,
          );
        }
      }
    } else {
      // Perl hako-turn.cgi:10261-10265, 10324-10334: 海だけでなく海域上の艦船等も踏み潰して移動
      const prevKind = dest.kind;
      ocean.grid[destX][destY] = {
        kind: Island.lands.OceanMonster,
        value: cell.value,
        kind2: Island.lands.Sea,
        value2: 0,
        nation: 0,
      };
      ocean.grid[x][y] = {
        kind: Island.lands.Sea,
        value: 0,
        kind2: Island.lands.Sea,
        value2: 0,
        nation: 0,
      };
      const special = settings.monsterSpecial[mKind] ?? 0;
      if (special === 1) {
        moved[destX][destY] = moved[x][y] + 1;
      } else if (special !== 2) {
        moved[destX][destY] = 2;
      }
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.oceanEvent",
          island: "海域",
          eventKey:
            prevKind === Island.lands.Sea ? "monsterMove" : "monsterTrample",
          point: [destX, destY],
          monsterKind: mKind,
        },
        OCEAN_LOG_ID,
      );
    }
  }
}

/**
 * 宇宙広域被害ルーチン (Perl hako-turn.cgi:7520 wideDamageSpace)。
 * mode===0 または中心(i===0)は虚無(Sea)化、それ以外は破壊ユニット(SpaceUnit lv=20)化。
 */
export function wideDamageSpace(
  ctx: TurnContext,
  space: Island.SubmapState,
  x: number,
  y: number,
  range: number,
  mode: 0 | 1,
): void {
  const size = space.size;
  for (let i = 0; i < range; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inSubmapBounds(size, sx, sy)) continue;
    const cell = space.grid[sx][sy];
    if (
      cell.kind === Island.lands.SpaceEarth ||
      cell.kind === Island.lands.Sea
    ) {
      continue;
    }
    const prevKind = cell.kind;
    const prevValue = cell.value;
    if (prevKind === Island.lands.SpaceSatellite && cell.nation) {
      decrementSatelliteOwner(ctx, cell.nation, cell);
    }
    if (mode === 0 || i === 0) {
      space.grid[sx][sy] = {
        kind: Island.lands.Sea,
        value: 0,
        value2: 0,
        nation: 0,
      };
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.spaceEvent",
          island: "宇宙",
          eventKey: "wideDamageSpaceVoid",
          point: [sx, sy],
        },
        SPACE_LOG_ID,
      );
    } else {
      const alreadyDebris =
        prevKind === Island.lands.SpaceUnit && prevValue === 20;
      space.grid[sx][sy] = {
        kind: Island.lands.SpaceUnit,
        value: 20,
        value2: 0,
        nation: 0,
      };
      if (!alreadyDebris) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.spaceEvent",
            island: "宇宙",
            eventKey: "wideDamageSpaceShatter",
            point: [sx, sy],
          },
          SPACE_LOG_ID,
        );
      }
    }
  }
}

function hasSpaceFactory(space: Island.SubmapState, islandId: number): boolean {
  for (let x = 0; x < space.size; x++) {
    for (let y = 0; y < space.size; y++) {
      const c = space.grid[x][y];
      if (c.kind === Island.lands.SpaceFactory && c.nation === islandId) {
        return true;
      }
    }
  }
  return false;
}

export function executeSpaceCommand(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
  cost: number,
): number | null {
  const Commands = coms.coms;
  const { kind, x, y, arg } = command;
  if ((kind < 120 || kind > 139) && kind !== Commands.spacePioneer.id) {
    return null;
  }
  const space = ctx.spaceMap;
  if (!space || !inSubmapBounds(space.size, x, y)) return 0;

  // 地球初期配置保証
  ensureSpaceEarth(space);

  // Perl hako-turn.cgi:3553-3560: 宇宙賞必須 (bit 9 = 512) & 太陽風中は宇宙開発中止
  const isMissileOrBuild =
    kind !== Commands.satControl.id && kind !== Commands.spaceTransport.id;
  if (isMissileOrBuild) {
    const flags = parsePrize(island.prize).flags;
    if ((flags & 512) === 0) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.spaceEvent",
          island: island.name,
          eventKey: "noSpacePrize",
          point: [x, y],
        },
        island.id,
        SPACE_LOG_ID,
      );
      return 0;
    }
    if (isSolarWindActive(space)) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.spaceEvent",
          island: island.name,
          eventKey: "solarWindAbort",
          point: [x, y],
        },
        island.id,
        SPACE_LOG_ID,
      );
      return 0;
    }
  }

  // 宇宙ミサイル系 (126, 137, 138, 139)
  if (
    kind === Commands.spaceMissile.id ||
    kind === Commands.spaceMissileGM.id ||
    kind === Commands.spaceMissilePP.id ||
    kind === Commands.spaceMissileMGM.id
  ) {
    // Perl hako-turn.cgi:3605-3820: 自島 SpaceBase 必須・ランダム座標順で基地を探索
    const spaceCoords: Array<[number, number]> = [];
    for (let cx = 0; cx < space.size; cx++) {
      for (let cy = 0; cy < space.size; cy++) {
        spaceCoords.push([cx, cy]);
      }
    }
    for (let i = spaceCoords.length - 1; i > 0; i--) {
      const j = safeRand(ctx.random, i + 1);
      const tmp = spaceCoords[i];
      spaceCoords[i] = spaceCoords[j];
      spaceCoords[j] = tmp;
    }

    let remaining =
      kind === Commands.spaceMissileMGM.id ? 1 : arg > 0 ? arg : 10000;
    const err =
      kind === Commands.spaceMissile.id
        ? 19
        : kind === Commands.spaceMissilePP.id
          ? 7
          : 1;

    // Perl hako-turn.cgi:3598-3602: 戦争モードではコスト500未満の宇宙ミサイルは兵器消費
    const useWeapon =
      (Boolean(ctx.warMode) || isWarMode(ctx.hako)) && cost < 500;
    const unitCost = useWeapon ? Math.trunc(cost / 10) : cost;

    let flag = false;
    let fired = 0;
    let harmless = 0;
    let missed = 0;
    let interceptedCount = 0;
    for (const [bx, by] of spaceCoords) {
      // Perl hako-turn.cgi:3605, 3615: 外側ループは >= $cost で判定し基地到達時に $flag = 1
      if (
        remaining <= 0 ||
        !(useWeapon ? island.weapon >= unitCost : island.money >= unitCost)
      ) {
        break;
      }
      // Perl hako-turn.cgi:3607-3618: 発射中に失った基地は飛ばし、レベルもその時点の経験値で決める
      const base = space.grid[bx][by];
      if (base.kind !== Island.lands.SpaceBase || base.nation !== island.id) {
        continue;
      }
      flag = true;
      let shots = Math.max(1, expToLevel(base, ctx.warMode));
      // Perl hako-turn.cgi:3620: 基地内ループの残高判定は >= ではなく > ($island->{$mcost} > $cost)
      while (
        shots > 0 &&
        remaining > 0 &&
        (useWeapon ? island.weapon > unitCost : island.money > unitCost)
      ) {
        shots--;
        remaining--;
        fired++;

        let aimX = x;
        let aimY = y;
        if (kind === Commands.spaceMissileMGM.id) {
          // Perl hako-turn.cgi:3625-3645: 怪獣誘導弾はランダム座標順で硬化していない宇宙怪獣を自動追尾攻撃
          let foundMonster = false;
          for (const [mx, my] of spaceCoords) {
            const mc = space.grid[mx][my];
            if (mc.kind === Island.lands.Monster) {
              const mKind = monsterSpec(mc.value).kind;
              const sp = settings.monsterSpecial[mKind] ?? 0;
              const hardened =
                (sp === 3 && ctx.turn % 2 === 1) ||
                (sp === 4 && ctx.turn % 2 === 0);
              if (!hardened) {
                aimX = mx;
                aimY = my;
                foundMonster = true;
                break;
              }
            }
          }
          if (!foundMonster) {
            ctx.logEvent(
              {
                v: 1,
                kind: "command.cancel.noMonster",
                island: island.name,
                comId: kind,
              },
              island.id,
            );
            return 0;
          }
        } else if (ctx.random(2) === 0) {
          // Perl hako-turn.cgi:3646: 通常宇宙ミサイルは50%で外れる
          missed++;
          continue;
        }

        if (useWeapon) {
          island.weapon -= unitCost;
        } else {
          island.money -= unitCost;
        }

        const r = err > 1 ? ctx.random(err) : 0;
        const pt = stepHex(aimX, aimY, r);
        if (!inSubmapBounds(space.size, pt.sx, pt.sy)) {
          harmless++;
          continue;
        }
        const tx = pt.sx;
        const ty = pt.sy;
        const dest = space.grid[tx][ty];

        // Perl hako-turn.cgi:3677-3704: 周囲2hex 宇宙防衛施設による迎撃（MGM・防衛直撃を除く）
        // Perl L3683-3694: 着弾点 (tx, ty) ではなく照準座標 (x, y) を起点に周囲2hexを探索
        if (
          kind !== Commands.spaceMissileMGM.id &&
          dest.kind !== Island.lands.SpaceDefence
        ) {
          let intercepted = false;
          for (let d = 1; d < HEX_RANGE_2; d++) {
            const dp = stepHex(x, y, d);
            if (!inSubmapBounds(space.size, dp.sx, dp.sy)) continue;
            const dc = space.grid[dp.sx][dp.sy];
            if (
              dc.kind === Island.lands.SpaceDefence &&
              (dc.nation === dest.nation || !dest.nation || !dc.nation)
            ) {
              intercepted = true;
              break;
            }
          }
          if (intercepted) {
            interceptedCount++;
            continue;
          }
        }

        // Perl hako-turn.cgi:3803-3812: 何も無い所と地球への着弾は、迎撃の判定後に無害として数える
        if (
          dest.kind === Island.lands.Sea ||
          dest.kind === Island.lands.SpaceEarth
        ) {
          harmless++;
          continue;
        }

        const destOwner = dest.nation
          ? ctx.getIsland(dest.nation)?.name
          : undefined;
        const destLand = {
          landKind: dest.kind,
          landValue: dest.value,
          ...(destOwner ? { landOwner: destOwner } : {}),
        };
        const logHit = (
          eventKey: "missileDust" | "missileDestroyed" | "missileDamaged",
        ): void => {
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.spaceEvent",
              island: island.name,
              eventKey,
              point: [tx, ty],
              ...destLand,
            },
            island.id,
            SPACE_LOG_ID,
          );
        };

        if (dest.kind === Island.lands.SpaceUnit) {
          logHit(dest.value < 10 ? "missileDust" : "missileDestroyed");
          if (dest.value < 10) {
            space.grid[tx][ty] = {
              kind: Island.lands.Sea,
              value: 0,
              value2: 0,
              nation: 0,
            };
          } else {
            // Perl hako-turn.cgi:3713-3717: 完成済み宇宙ユニット(>= 10)被弾時は value=20, nation=0 とし value2(不満度 dis) を保持
            space.grid[tx][ty] = {
              kind: Island.lands.SpaceUnit,
              value: 20,
              value2: dest.value2 ?? 0,
              nation: 0,
            };
          }
        } else if (dest.kind === Island.lands.Monster) {
          const spec = monsterSpec(dest.value);
          if (spec.hp <= 1) {
            // Perl 3781-3784: 不満度は消さない (ターン末の spaceEstimate で0になる)
            space.grid[tx][ty] = {
              kind: Island.lands.Sea,
              value: 0,
              value2: dest.value2 ?? 0,
              nation: 0,
            };
            const expGain = settings.monsterExp[spec.kind] ?? 10;
            const baseCell = space.grid[bx][by];
            if (baseCell.kind === Island.lands.SpaceBase) {
              const spaceBaseExpCap = getBaseExpCap(
                Island.lands.SpaceBase,
                ctx.warMode ?? ctx.hako,
              );
              if (baseCell.value < spaceBaseExpCap) {
                baseCell.value = Math.min(
                  spaceBaseExpCap,
                  baseCell.value + expGain,
                );
              }
              baseCell.value2 = (baseCell.value2 ?? 0) - 6;
            }
            (island as SpaceIslandExt).displus = 200;
            island.allex += expGain;
            // Perl hako-turn.cgi:3778-3779: 餌は一時値に入れ、ターン後半にストックへ移す
            if (ctx.islandMemo[island.id]) {
              ctx.islandMemo[island.id].esaAcquired = spec.kind;
            }
            const updatedPrize = addMonsterPrize(
              parsePrize(island.prize),
              spec.kind,
            );
            island.prize = formatPrize(updatedPrize);
            // Perl hako-turn.cgi:3766,7984-7991 (logMsMonKillSpace, tId=999): 宇宙怪獣撃破をランキング記録・ログ出力
            ctx.recordMonsterKill?.(island.id, SPACE_LOG_ID, spec.kind);
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.spaceEvent",
                island: island.name,
                eventKey: "monsterKilled",
                point: [tx, ty],
                monsterKind: spec.kind,
              },
              island.id,
              SPACE_LOG_ID,
            );
            // Perl hako-turn.cgi:3790-3794: 討伐賞金付与・logMsMonMoney出力
            const bounty = settings.monsterValue[spec.kind] ?? 0;
            if (bounty > 0) {
              island.money += bounty;
              ctx.addPrizeMoney?.(island.id, bounty);
              ctx.logEvent(
                {
                  v: 1,
                  kind: "missile.monsterMoney",
                  monsterKind: spec.kind,
                  amount: bounty,
                },
                island.id,
              );
            }
          } else {
            dest.value = encodeMonsterValue(spec.kind, spec.hp - 1);
            // Perl hako-turn.cgi:3796-3797 (logMsMonSpace, tId=999)
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.spaceEvent",
                island: island.name,
                eventKey: "monsterHit",
                point: [tx, ty],
                monsterKind: spec.kind,
              },
              island.id,
              SPACE_LOG_ID,
            );
          }
        } else {
          // Perl hako-turn.cgi:3718-3759: 施設耐久ダメージ・破壊時ユニット化・20%中立化
          let dmg = 10;
          let minThreshold = 10;
          if (dest.kind === Island.lands.SpaceCity) {
            dmg = ctx.random(40) + 10;
          } else if (dest.kind === Island.lands.SpaceFarm) {
            dmg = 5;
          } else if (dest.kind === Island.lands.SpaceFactory) {
            dmg = 10;
            minThreshold = 30;
          } else if (dest.kind === Island.lands.SpaceSatellite) {
            dmg = 40;
          }

          if (dest.kind === Island.lands.SpaceSatellite) {
            const curFuel = (dest.value2 ?? 100) - dmg;
            logHit(
              curFuel < minThreshold ? "missileDestroyed" : "missileDamaged",
            );
            if (curFuel < minThreshold) {
              const prevOwner = dest.nation
                ? ctx.getIsland(dest.nation)
                : undefined;
              if (prevOwner && (prevOwner.satellites[dest.value] ?? 0) > 0) {
                prevOwner.satellites[dest.value]--;
              }
              space.grid[tx][ty] = {
                kind: Island.lands.SpaceUnit,
                value: 10,
                value2: 0,
                nation: 0,
              };
            } else {
              dest.value2 = curFuel;
              // Perl hako-turn.cgi:3747: 宇宙衛星も非破壊被弾時に不満度 +8
              setSpaceDisRaw(dest, getSpaceDis(dest) + 8);
              if (ctx.random(5) === 0) {
                decrementSatelliteOwner(ctx, dest.nation, dest);
                dest.nation = 0;
              }
            }
          } else {
            dest.value -= dmg;
            logHit(
              dest.value < minThreshold ? "missileDestroyed" : "missileDamaged",
            );
            if (dest.value < minThreshold) {
              space.grid[tx][ty] = {
                kind: Island.lands.SpaceUnit,
                value: 10,
                value2: 0,
                nation: 0,
              };
            } else {
              dest.value2 = (dest.value2 ?? 0) + 8;
              if (ctx.random(5) === 0) {
                dest.nation = 0;
              }
            }
          }

          const baseCell = space.grid[bx][by];
          if (baseCell.kind === Island.lands.SpaceBase) {
            const spaceBaseExpCap = getBaseExpCap(
              Island.lands.SpaceBase,
              ctx.warMode ?? ctx.hako,
            );
            if (baseCell.value < spaceBaseExpCap) {
              baseCell.value = Math.min(spaceBaseExpCap, baseCell.value + 2);
            }
            baseCell.value2 = (baseCell.value2 ?? 0) - 6;
            island.allex += 2;
          }
        }
      }
    }

    // Perl hako-turn.cgi:3815-3820: $flag == 0 (基地不在または戦争時兵器不足等) は logMsMiss + return 0、
    // 外側ループ到達時は 0 発終了 (残高 === unitCost) でもサマリーログ出力 + return 1
    if (!flag) {
      ctx.logEvent(
        {
          v: 1,
          kind: "missile.noBase",
          island: island.name,
          comId: kind,
        },
        island.id,
        SPACE_LOG_ID,
      );
      return 0;
    }

    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.missileSummary",
        island: island.name,
        target: "宇宙",
        point: [x, y],
        comId: kind,
        fired,
        hits: fired - harmless - missed - interceptedCount,
        harmless,
        weather: missed,
        intercepted: interceptedCount,
      },
      island.id,
      SPACE_LOG_ID,
    );
    return 1;
  }

  // 宇宙食料打上げ (123) (Perl hako-turn.cgi:3565-3574, 4002)
  if (kind === Commands.spaceFood.id) {
    const launchQty = (arg <= 0 ? 1 : arg) * 100;
    const foodUse = Math.min(island.food, launchQty);
    island.food = Math.max(0, island.food - foodUse);
    island.money -= cost;
    const spaceExt = space as SpaceSubmapState;
    spaceExt.food = (spaceExt.food ?? 0) + foodUse;
    const islExt = island as SpaceIslandExt;
    islExt.comsfood = foodUse;
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.spaceEvent",
        island: island.name,
        eventKey: `cmd_${kind}`,
        point: [x, y],
      },
      island.id,
      SPACE_LOG_ID,
    );
    return 1;
  }

  // 宇宙占領 (135)
  if (kind === Commands.spaceOccupy.id) {
    const dest = space.grid[x][y];
    if (
      dest.nation !== island.id &&
      dest.kind !== Island.lands.Sea &&
      dest.kind !== Island.lands.SpaceEarth &&
      dest.kind !== Island.lands.Monster
    ) {
      let count = 1;
      if (dest.nation && dest.nation > 0) {
        for (let d = 1; d < HEX_RANGE_1; d++) {
          const pt = stepHex(x, y, d);
          if (!inSubmapBounds(space.size, pt.sx, pt.sy)) continue;
          const adj = space.grid[pt.sx][pt.sy];
          if (adj.nation === dest.nation) {
            if (adj.kind === Island.lands.SpaceCity) {
              return 0;
            }
            count++;
          }
        }
        count = Math.min(5, count);
      }
      island.money -= cost;
      if (ctx.random(count) === 0) {
        if (dest.kind === Island.lands.SpaceSatellite) {
          decrementSatelliteOwner(ctx, dest.nation, dest);
          incrementSatelliteOwner(island, dest);
        }
        dest.nation = island.id;
        setSpaceDisRaw(dest, getSpaceDis(dest) - 20);
      } else {
        setSpaceDisRaw(dest, getSpaceDis(dest) + 20);
      }
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.spaceEvent",
          island: island.name,
          eventKey: `cmd_${kind}`,
          point: [x, y],
        },
        island.id,
        SPACE_LOG_ID,
      );
      return 1;
    }
    return 0;
  }

  // 輸送・衛星制御（非建設コマンド）
  if (kind === Commands.spaceTransport.id) {
    island.money += 300 - cost;
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.spaceEvent",
        island: island.name,
        eventKey: `cmd_${kind}`,
        point: [x, y],
      },
      island.id,
      SPACE_LOG_ID,
    );
    return 1;
  }

  if (kind === Commands.satControl.id) {
    island.money -= cost;
    const satType = arg % 5;
    let satCell: Island.Land | null = null;
    for (let sx = 0; sx < space.size && !satCell; sx++) {
      for (let sy = 0; sy < space.size && !satCell; sy++) {
        const c = space.grid[sx][sy];
        if (
          c.kind === Island.lands.SpaceSatellite &&
          c.nation === island.id &&
          c.value === satType
        ) {
          satCell = c;
        }
      }
    }
    const curEn = satCell?.value2 ?? 100;
    if (satType === 0 && (island.satellites[0] ?? 0) > 0 && curEn >= 10) {
      const w = parseWeather(island.weather);
      island.weather = encodeWeather(
        Math.max(0, w.dayAfter - 1),
        Math.max(0, w.tomorrow - 1),
        Math.max(0, w.today - 1),
        Math.max(0, w.whp - 1),
      );
      if (satCell) satCell.value2 = curEn - 4;
    } else if (
      satType === 1 &&
      (island.satellites[1] ?? 0) > 0 &&
      curEn >= 10
    ) {
      island.money += 100;
      if (satCell) satCell.value2 = curEn - 10;
    } else if (
      satType === 3 &&
      (island.satellites[3] ?? 0) > 0 &&
      curEn >= 20
    ) {
      const targetCell = space.grid[x][y];
      if (
        targetCell.kind !== Island.lands.Sea &&
        targetCell.kind !== Island.lands.SpaceEarth &&
        targetCell.nation !== island.id
      ) {
        decrementSatelliteOwner(ctx, targetCell.nation, targetCell);
        space.grid[x][y] = { kind: Island.lands.Sea, value: 0 };
      }
      if (satCell) satCell.value2 = curEn - 20;
    } else if (
      satType === 4 &&
      (island.satellites[4] ?? 0) > 0 &&
      curEn >= 10
    ) {
      island.spaceDissatisfaction = Math.max(
        0,
        island.spaceDissatisfaction - 25,
      );
      if (satCell) satCell.value2 = curEn - 10;
    } else {
      island.spaceDissatisfaction = Math.max(
        0,
        island.spaceDissatisfaction - (10 + (arg % 20)),
      );
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.spaceEvent",
        island: island.name,
        eventKey: `cmd_${kind}`,
        point: [x, y],
      },
      island.id,
      SPACE_LOG_ID,
    );
    return 1;
  }

  // 以下、宇宙建設・撤去系: Perl hako-turn.cgi:3865: 他島所有セルは保護
  const dest = space.grid[x][y];
  if (dest.nation && dest.nation !== 0 && dest.nation !== island.id) {
    return 0;
  }

  const isCompletedUnit =
    dest.kind === Island.lands.SpaceUnit && dest.value === 10;
  const isBuildBase = isCompletedUnit || dest.kind === Island.lands.SpaceCity;

  if (kind === Commands.spaceDestroy.id) {
    if (
      dest.kind === Island.lands.SpaceEarth ||
      dest.kind === Island.lands.Monster
    ) {
      return 0;
    }
    const wasOwn = dest.nation === island.id;
    decrementSatelliteOwner(ctx, dest.nation, dest);
    island.money -= cost;
    space.grid[x][y] = {
      kind: Island.lands.Sea,
      value: 0,
      value2: 0,
      nation: 0,
    };
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.spaceEvent",
        island: island.name,
        eventKey: `cmd_${kind}`,
        point: [x, y],
      },
      island.id,
      SPACE_LOG_ID,
    );
    return wasOwn ? 0 : 1;
  }

  if (kind === Commands.spaceLaunch.id) {
    if (
      dest.kind === Island.lands.SpaceEarth ||
      dest.kind === Island.lands.Monster
    ) {
      return 0;
    }
    if (dest.kind !== Island.lands.SpaceUnit) {
      // Perl hako-turn.cgi:3869-3880,3997-3999: 衛星上書き時は衛星保有数を減算し、燃料ではなく不満度(getSpaceDis)から-30する
      decrementSatelliteOwner(ctx, dest.nation, dest);
      space.grid[x][y] = {
        kind: Island.lands.SpaceUnit,
        value: 0,
        value2: getSpaceDis(dest) - 30,
        nation: island.id,
      };
    } else if (dest.value === 0) {
      dest.value = 1;
      dest.value2 = (dest.value2 ?? 0) - 30;
      dest.nation = island.id;
    } else {
      dest.value = 10;
      dest.value2 = (dest.value2 ?? 0) - 30;
      dest.nation = island.id;
    }
  } else if (
    kind === Commands.spaceCity.id ||
    kind === Commands.spacePioneer.id
  ) {
    if (isCompletedUnit) {
      space.grid[x][y] = {
        kind: Island.lands.SpaceCity,
        value: 1,
        value2: (dest.value2 ?? 0) - 30,
        nation: island.id,
      };
    } else if (dest.kind === Island.lands.SpaceCity) {
      // Perl hako-turn.cgi:3890: ここでは丸めず、上限200は spaceHex の都市成長 (9187-9188) で適用する
      dest.value += 30;
      dest.value2 = (dest.value2 ?? 0) - 30;
      dest.nation = island.id;
    } else {
      return 0;
    }
  } else if (kind === Commands.spaceFarm.id) {
    if (dest.kind === Island.lands.SpaceFarm) {
      dest.value = Math.min(50, dest.value + 5);
      dest.value2 = (dest.value2 ?? 0) - 30;
      dest.nation = island.id;
    } else if (isBuildBase) {
      space.grid[x][y] = {
        kind: Island.lands.SpaceFarm,
        value: 10,
        value2: (dest.value2 ?? 0) - 30,
        nation: island.id,
      };
    } else {
      return 0;
    }
  } else if (kind === Commands.spaceFactory.id) {
    if (dest.kind === Island.lands.SpaceFactory) {
      dest.value = Math.min(100, dest.value + 10);
      dest.value2 = (dest.value2 ?? 0) - 30;
      dest.nation = island.id;
    } else if (isBuildBase) {
      space.grid[x][y] = {
        kind: Island.lands.SpaceFactory,
        value: 30,
        value2: (dest.value2 ?? 0) - 30,
        nation: island.id,
      };
    } else {
      return 0;
    }
  } else if (kind === Commands.spaceBase.id) {
    if (!hasSpaceFactory(space, island.id)) {
      return 0;
    }
    if (dest.kind === Island.lands.SpaceBase) {
      const spaceBaseExpCap = getBaseExpCap(
        Island.lands.SpaceBase,
        ctx.warMode ?? ctx.hako,
      );
      if (dest.value < spaceBaseExpCap) {
        dest.value = Math.min(spaceBaseExpCap, dest.value + 4);
      }
      dest.value2 = (dest.value2 ?? 0) - 30;
      dest.nation = island.id;
    } else if (isBuildBase) {
      space.grid[x][y] = {
        kind: Island.lands.SpaceBase,
        value: 0,
        value2: (dest.value2 ?? 0) - 30,
        nation: island.id,
      };
    } else {
      return 0;
    }
  } else if (kind === Commands.spaceDefence.id) {
    if (isBuildBase) {
      space.grid[x][y] = {
        kind: Island.lands.SpaceDefence,
        value: 0,
        value2: (dest.value2 ?? 0) - 30,
        nation: island.id,
      };
    } else {
      return 0;
    }
  } else if (kind >= Commands.satWeather.id && kind <= Commands.satDefence.id) {
    if (!hasSpaceFactory(space, island.id)) {
      return 0;
    }
    const satIdx = kind - Commands.satWeather.id;
    if (dest.kind === Island.lands.SpaceSatellite) {
      // 追加建設: 燃料 +75 (上限200) & 不満度 -30
      const prevNation = dest.nation ?? 0;
      dest.value2 = Math.min(200, (dest.value2 ?? 0) + 75);
      setSpaceDisRaw(dest, getSpaceDis(dest) - 30);
      dest.nation = island.id;
      if (prevNation !== island.id) {
        decrementSatelliteOwner(ctx, prevNation, dest);
        incrementSatelliteOwner(island, dest);
      }
    } else if (isBuildBase) {
      island.satellites[satIdx] = (island.satellites[satIdx] ?? 0) + 1;
      // Perl hako-turn.cgi:3950-3954, 3997: 新規建設時も既存セルの不満度から -30 を引き継ぐ
      space.grid[x][y] = {
        kind: Island.lands.SpaceSatellite,
        value: satIdx,
        value2: 100, // 衛星EN (初期100)
        dis: getSpaceDis(dest) - 30,
        nation: island.id,
      };
    } else {
      return 0;
    }
  } else {
    return 0;
  }

  island.money -= cost;
  // Perl hako-turn.cgi:4003-4012: 宇宙建設4コマンドは回数付き (arg > 1) なら arg-1 で差し戻す（天候で戻された命令の後ろ）
  if (
    (kind === Commands.spaceLaunch.id ||
      kind === Commands.spaceFarm.id ||
      kind === Commands.spaceFactory.id ||
      kind === Commands.spaceBase.id) &&
    arg > 1
  ) {
    slideBackRepeatCommand(ctx, island, {
      ...command,
      arg: arg - 1,
    });
  }
  ctx.logEvent(
    {
      v: 1,
      kind: "qhako.spaceEvent",
      island: island.name,
      eventKey: `cmd_${kind}`,
      point: [x, y],
    },
    island.id,
    SPACE_LOG_ID,
  );
  return 1;
}

/**
 * Perl hako-turn.cgi:8910-9132 `spaceEstimate($mode)` 準拠。
 * - mode=0: 太陽風判定（永続 `space.solarWindTurn`/`solarWindActive`）、ユニット建設自動進行、
 *           宇宙労働力 `spop2` (`$HspaceEfficiency = 5`)、宇宙食料収支 (`foodP`/`foodC`/`food`)、
 *           衛星フラグ同期（太陽風中は衛星無効化＆宇宙王除外）、異常値リセット。
 * - mode=1: 宇宙不満度 (`$di`) 詳細計算、`popspace`・宇宙資産スコア `spa` 集計、
 *           食料上限カット、宇宙資産トップ5 (`space.space`) 更新。
 */
export function spaceEstimate(
  ctx: TurnContext,
  hako: Hakojima,
  mode: 0 | 1,
  random: (n: number) => number,
  deadIslands?: readonly Island.Island[],
): void {
  const space = hako.spaceMap as SpaceSubmapState;
  const size = space.size;
  ensureSpaceEarth(space);

  if (mode === 0) {
    // 1. 太陽風判定 (Perl spaceEstimate:8916-8935)
    const wasActive = isSolarWindActive(space);
    let swActive = false;
    if (space.solarWindTurn === undefined || space.solarWindTurn < 10) {
      space.solarWindTurn = ctx.turn + random(30) + 30;
    } else if (space.solarWindTurn < ctx.turn - 8) {
      if (random(5) === 0) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.spaceEvent",
            island: "宇宙",
            eventKey: "solarWindEnd",
          },
          SPACE_LOG_ID,
        );
        space.solarWindTurn = ctx.turn + random(30) + 30;
      } else {
        swActive = true;
      }
    } else if (space.solarWindTurn <= ctx.turn) {
      swActive = true;
      if (!wasActive) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.spaceEvent",
            island: "宇宙",
            eventKey: "solarWind",
          },
          SPACE_LOG_ID,
        );
      }
    }
    space.solarWindActive = swActive;
    space.solarWindLastTurn = ctx.turn;
    space.earthAttack = 0;

    for (const isl of hako.islands) {
      const ext = isl as SpaceIslandExt;
      ext.spop = 0;
      ext.spop2 = 0;
      ext.spaceHasFarm = 0;
      ext.spaceHasFactory = 0;
      ext.spa = 0;
      ext.popspace = 0;
      isl.satellites = [0, 0, 0, 0, 0];
    }
  } else {
    // 宇宙資産点 spa は消さない。Perl では estimateS (hako-turn.cgi:9590) でだけ0に戻り、開始時と終了時の合計になる
    for (const isl of hako.islands) {
      const ext = isl as SpaceIslandExt;
      ext.popspace = 0;
      isl.satellites = [0, 0, 0, 0, 0];
    }
  }

  const solarWind = isSolarWindActive(space);
  const islandById = new Map<number, Island.Island>();
  for (const isl of hako.islands) {
    islandById.set(isl.id, isl);
  }
  if (deadIslands) {
    for (const isl of deadIslands) {
      if (!islandById.has(isl.id)) {
        islandById.set(isl.id, isl);
      }
    }
  }

  let pop = 0;
  let area = 0;
  let farm = 0;
  let factory = 0;
  let spaceMonsterCount = 0;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let cell = space.grid[x][y];
      const kind = cell.kind;
      if (kind === Island.lands.Sea || kind === Island.lands.SpaceEarth) {
        cell.nation = 0;
        cell.value2 = 0;
      } else {
        area++;
      }

      const id = cell.nation ?? 0;
      let owner = id > 0 ? islandById.get(id) : undefined;
      if (!owner) {
        cell.nation = 0;
      }

      // mode=1 かつ非太陽風時: 宇宙不満度 ($di) 詳細計算 (Perl L8951-8999)
      if (mode === 1 && !solarWind && owner) {
        const ext = owner as SpaceIslandExt;
        const spop = Math.trunc(ext.spop ?? 0);
        let di = 0;
        if (owner.pop < spop * 3) {
          di = 7;
        } else if (owner.pop < spop * 4) {
          di = 3;
        } else if (owner.pop < spop * 5) {
          di = 1;
        } else if (spop < 1) {
          di = 3;
        }
        if ((ext.spaceHasFarm ?? 0) !== 1) {
          di += 4;
        }
        if ((ext.comsfood ?? 0) > 0) {
          di -= 6;
        }
        const oldPop = ctx.islandMemo[owner.id]?.oldPop ?? owner.pop;
        const displus = ext.displus ?? 0;
        const damage = oldPop - (owner.pop + displus);
        if (damage >= 3000) {
          di += 24;
        } else if (damage >= 1000) {
          di += 18;
        } else if (damage >= 400) {
          di += 12;
        } else if (damage >= 200) {
          di += 8;
        } else if (damage >= 70) {
          di += 4;
        } else if (damage >= 30) {
          di += 2;
        } else if (damage > -50) {
          di -= 3;
        } else if (damage > -100) {
          di -= 6;
        } else if (damage > -200) {
          di -= 10;
        } else {
          di -= 15;
        }
        if (cell.nation === owner.id) {
          setSpaceDisRaw(cell, getSpaceDis(cell) + di);
        }
      }

      // 宗主島滅亡・放棄時 (Perl L9001-9007)
      if (owner && (ctx.islandMemo[owner.id]?.dead === 1 || owner.pop <= 0)) {
        owner = undefined;
        cell.nation = 0;
        setSpaceDis(cell, getSpaceDis(cell) - 30);
      }

      const ownerExt = owner as SpaceIslandExt | undefined;
      if (kind === Island.lands.SpaceCity) {
        if (cell.value > 200) cell.value = 200;
        pop += cell.value;
        if (ownerExt) {
          if (mode === 1) {
            ownerExt.popspace = (ownerExt.popspace ?? 0) + cell.value;
          } else {
            ownerExt.spop = (ownerExt.spop ?? 0) + cell.value;
            // Perl init-game.cgi:150 ($HspaceEfficiency = 5)
            ownerExt.spop2 =
              (ownerExt.spop2 ?? 0) + cell.value * SPACE_EFFICIENCY;
          }
          ownerExt.spa = (ownerExt.spa ?? 0) + cell.value + 20;
        } else {
          cell.nation = 0;
        }
      } else if (kind === Island.lands.SpaceUnit) {
        if (mode === 0) {
          if (cell.value === 0) {
            cell.value = 1;
          } else if (cell.value !== 20) {
            cell.value = 10;
          }
        }
        if (ownerExt) {
          ownerExt.spa = (ownerExt.spa ?? 0) + 20;
        }
      } else if (kind === Island.lands.SpaceFarm) {
        farm += cell.value;
        if (ownerExt) {
          ownerExt.spaceHasFarm = 1;
          ownerExt.spa = (ownerExt.spa ?? 0) + cell.value * 5;
        } else {
          cell.nation = 0;
        }
      } else if (kind === Island.lands.SpaceFactory) {
        factory += cell.value;
        if (ownerExt) {
          ownerExt.spaceHasFactory = 1;
          ownerExt.spa = (ownerExt.spa ?? 0) + cell.value * 5;
        } else {
          cell.nation = 0;
        }
      } else if (kind === Island.lands.SpaceSatellite && !solarWind) {
        // Perl L9055-9063: 太陽風中は宇宙衛星を無効化＆宇宙王スコア除外
        if (owner && ownerExt) {
          const satType = getSatelliteType(cell);
          const satEn =
            cell.value >= 1000 ? cell.value % 1000 : (cell.value2 ?? 0);
          ownerExt.spa = (ownerExt.spa ?? 0) + satEn * 2;
          if (satType >= 0 && satType < owner.satellites.length) {
            owner.satellites[satType] = (owner.satellites[satType] ?? 0) + 1;
          }
        } else {
          cell.nation = 0;
        }
      } else if (kind === Island.lands.SpaceBase) {
        if (ownerExt) {
          ownerExt.spa = (ownerExt.spa ?? 0) + 150;
        }
      } else if (kind === Island.lands.SpaceDefence) {
        if (ownerExt) {
          ownerExt.spa = (ownerExt.spa ?? 0) + 120;
        }
      } else if (kind === Island.lands.Monster) {
        spaceMonsterCount++;
      }

      // 異常値リセット (Perl L9072-9090)
      if (cell.kind === Island.lands.Monster) {
        if (cell.value > 4000) {
          cell = {
            kind: Island.lands.SpaceUnit,
            value: 10,
            value2: 0,
            nation: 0,
          };
          space.grid[x][y] = cell;
        }
      } else if (
        cell.value > 500 &&
        cell.kind !== Island.lands.SpaceSatellite
      ) {
        cell = {
          kind: Island.lands.SpaceUnit,
          value: 10,
          value2: 0,
          nation: 0,
        };
        space.grid[x][y] = cell;
      }

      setSpaceDis(cell, getSpaceDis(cell));
    }
  }

  space.area = area;
  space.pop = pop;
  space.farm = farm;
  space.factory = factory;
  space.spaceMonsterCount = spaceMonsterCount;

  if (mode === 0) {
    // Perl L9098-9106: 宇宙食料収支 (foodP, foodC, food)
    space.foodP = farm * 10;
    space.foodC = Math.trunc(pop * settings.eatenFood);
    space.food = (space.food ?? 0) + space.foodP - space.foodC;
    space.lastEstimate0Turn = ctx.turn;
  } else {
    // Perl L9107-9131: 食料上限カット・宇宙資産トップ5更新
    if ((space.food ?? 0) > settings.maxFood) {
      space.food = settings.maxFood;
    }
    for (const isl of hako.islands) {
      const ext = isl as SpaceIslandExt;
      ext.comsfood = 0;
      ext.displus = 0;
    }
    if (deadIslands) {
      for (const isl of deadIslands) {
        const ext = isl as SpaceIslandExt;
        ext.comsfood = 0;
        ext.displus = 0;
      }
    }
    const ranked = hako.islands
      .map((isl, idx) => ({
        id: isl.id,
        spa: (isl as SpaceIslandExt).spa ?? 0,
        idx,
      }))
      .sort((a, b) => b.spa - a.spa || a.idx - b.idx);
    if (ranked.length > 0 && ranked[0].spa > 0) {
      const pairs: Array<number | string> = [];
      for (let i = 0; i < 5; i++) {
        if (i < ranked.length) {
          pairs.push(ranked[i].id, ranked[i].spa);
        } else {
          pairs.push("", "");
        }
      }
      space.space = pairs.join(",");
    } else {
      space.space = 0;
    }
  }
}

/**
 * Perl hako-turn.cgi:9135-9307 `spaceHex` & 10181-10323 `monmove(mode=3)` 準拠。
 */
export function spaceHex(
  ctx: TurnContext,
  hako: Hakojima,
  random: (n: number) => number,
): void {
  const space = hako.spaceMap as SpaceSubmapState;
  space.earthAttack = 0;
  const size = space.size;
  const { ex: earthX, ey: earthY } = ensureSpaceEarth(space);
  const solarWind = isSolarWindActive(space);
  const spaceArea = space.area ?? 0;
  const monsterSpawnDenom =
    (space.spaceMonsterCount ?? 0) > 0
      ? settings.disSpaceMonster1
      : settings.disSpaceMonster2;

  // ランダム順走査 (Perl L9147)
  const coords: Array<[number, number]> = [];
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      coords.push([x, y]);
    }
  }
  for (let i = coords.length - 1; i > 0; i--) {
    const j = safeRand(random, i + 1);
    const tmp = coords[i];
    coords[i] = coords[j];
    coords[j] = tmp;
  }

  const spaceMove: number[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => 0),
  );

  for (const [x, y] of coords) {
    const cell = space.grid[x][y];
    if (
      cell.kind === Island.lands.Sea ||
      cell.kind === Island.lands.SpaceEarth
    ) {
      continue;
    }
    const owner = cell.nation
      ? hako.islands.find((i) => i.id === cell.nation)
      : undefined;
    const ownerExt = owner as SpaceIslandExt | undefined;

    // 収入: 宇宙農場・宇宙工場は spop2 消費で lv * 5 億 (Perl L9155-9164)
    if (
      owner &&
      ownerExt &&
      (cell.kind === Island.lands.SpaceFarm ||
        cell.kind === Island.lands.SpaceFactory)
    ) {
      const avail = ownerExt.spop2 ?? 0;
      const used = Math.min(avail, cell.value);
      if (used > 0) {
        owner.money += used * SPACE_INCOME;
        ownerExt.spop2 = avail - used;
      }
    }

    if (cell.kind === Island.lands.SpaceCity) {
      // Perl L9166-9197: 宇宙怪獣出現 (spaceArea / 30000 or 10000) or 宇宙都市成長
      const monRoll = monsterSpawnDenom > 0 ? random(monsterSpawnDenom) : 0;
      if (
        !solarWind &&
        settings.disMonster > 0 &&
        monsterSpawnDenom > 0 &&
        spaceArea > 0 &&
        monRoll >= 1 &&
        monRoll <= spaceArea
      ) {
        const mKind = spaceArea < 80 ? 32 : 32 + safeRand(random, 4);
        const bhp = settings.monsterBHP[mKind] ?? 2;
        const dhp = settings.monsterDHP[mKind] ?? 2;
        const hp = bhp + (dhp > 0 ? safeRand(random, dhp) : 0);
        space.grid[x][y] = {
          kind: Island.lands.Monster,
          // Perl 9178-9179: 地形だけを変えるので、所有者と不満度は次に動く (monmove) まで残る
          value: encodeMonsterValue(mKind, hp),
          value2: cell.value2 ?? 0,
          nation: cell.nation ?? 0,
        };
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.spaceEvent",
            island: "宇宙",
            eventKey: "spaceMonsterCome",
            point: [x, y],
            monsterKind: mKind,
          },
          SPACE_LOG_ID,
        );
      } else {
        const growMax = cell.value < 100 ? 18 : cell.value < 150 ? 9 : 3;
        const nextVal = cell.value + random(growMax);
        if (nextVal > 200) {
          cell.value = 200;
        } else if (nextVal <= 0) {
          space.grid[x][y] = {
            kind: Island.lands.SpaceUnit,
            value: 10,
            value2: cell.value2 ?? 0,
            nation: cell.nation ?? 0,
          };
        } else {
          cell.value = nextVal;
        }
        if (owner) {
          owner.spaceDissatisfaction++;
        }
      }
    } else if (cell.kind === Island.lands.SpaceUnit && cell.value === 10) {
      // 完成ユニットの自動都市化 (1/10 & countGrow)
      // Perl hako-turn.cgi:9257-9266: 都市化直後の # 不満度変動 で $kind == $HlandSunit により dis=20 が設定される
      if (random(10) === 0 && countGrow(space.grid, x, y) > 0) {
        space.grid[x][y] = {
          kind: Island.lands.SpaceCity,
          value: 1,
          value2: 20,
          nation: cell.nation ?? 0,
        };
      }
    } else if (cell.kind === Island.lands.SpaceSatellite) {
      // Perl spaceHex:9198-9225: 衛星燃料毎ターン-1、維持費 (e+1)*50億、燃料0で落下
      const fuel = cell.value2 ?? 0;
      const satType = getSatelliteType(cell);
      if (fuel > 0) {
        // Perl 9202-9208: 防衛衛星は迎撃回数+1 を消費する。払うのは所有者ごとに最初に処理した1基だけ
        const memo = owner ? ctx.islandMemo[owner.id] : undefined;
        let used = 1;
        if (satType === 4 && memo?.defenseSatelliteHits) {
          used += memo.defenseSatelliteHits;
          memo.defenseSatelliteHits = 0;
        }
        cell.value2 = Math.max(0, fuel - used);
        if (owner) {
          const upkeep = (satType + 1) * 50;
          owner.money -= upkeep;
          if (owner.money < 0) {
            // Perl 9214-9217: 値を丸ごと0にするので、燃料だけでなく種類も0 (気象衛星) になる
            owner.money = 0;
            cell.value = 0;
            cell.value2 = 0;
            lapsedSatelliteTurn.set(cell, ctx.turn);
          }
        }
      } else {
        // Perl の eis0〜eis4 はターン開始時の集計のままなので、落ちるターンの終わりまで効果は残る
        // (satellites は spaceEstimate(1) で数え直す)
        space.grid[x][y] = {
          kind: Island.lands.Sea,
          value: 0,
          value2: 0,
          nation: 0,
        };
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.spaceEvent",
            island: owner?.name ?? "宇宙",
            eventKey: "satelliteFall",
            point: [x, y],
          },
          owner?.id ?? SPACE_LOG_ID,
          SPACE_LOG_ID,
        );
        continue;
      }
    } else if (
      cell.kind === Island.lands.SpaceFactory &&
      (cell.value2 ?? 0) > 30 &&
      !solarWind &&
      random(1000000) < spaceArea * settings.disSHugeMeteo
    ) {
      // Perl init-game.cgi:294, hako-turn.cgi:9247-9252: 宇宙巨大隕石 (25 * area)
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.spaceEvent",
          island: owner?.name ?? "宇宙",
          eventKey: "spaceHugeMeteo",
          point: [x, y],
        },
        owner?.id ?? SPACE_LOG_ID,
        SPACE_LOG_ID,
      );
      wideDamageSpace(ctx, space, x, y, HEX_RANGE_1, 1);
      continue;
    } else if (cell.kind === Island.lands.Monster && !solarWind) {
      // Perl hako-turn.cgi:9226-9246, 10181-10323: 宇宙怪獣移動
      if (spaceMove[x][y] >= 2) continue;

      const { kind: mKind } = monsterSpec(cell.value);
      const special = settings.monsterSpecial[mKind] ?? 0;

      // 移動方向決定 (mKind 32/33/35 は 75% で中心(地球)方向へ誘導)
      let dir = 0;
      if (random(4) !== 0 && (mKind === 32 || mKind === 33 || mKind === 35)) {
        if (random(3) === 0) {
          if (x > earthX) {
            dir = 5;
          } else if (x < earthX) {
            dir = 2;
          }
        } else {
          if (y > earthY) {
            dir = random(2) === 0 ? 1 : 6;
          } else if (y < earthY) {
            dir = random(2) === 0 ? 3 : 4;
          }
        }
      }

      let destX = -1;
      let destY = -1;
      for (let attempt = 0; attempt < 3; attempt++) {
        const d = dir === 0 ? safeRand(random, 6) + 1 : dir;
        const pt = stepHex(x, y, d);
        if (!inSubmapBounds(size, pt.sx, pt.sy)) continue;
        const cand = space.grid[pt.sx][pt.sy];
        if (
          cand.kind === Island.lands.Monster ||
          cand.kind === Island.lands.Mountain ||
          cand.kind === Island.lands.KInora ||
          cand.kind === Island.lands.Myhome ||
          cand.kind === Island.lands.OceanPlayer ||
          cand.kind === Island.lands.Fuji ||
          cand.kind === Island.lands.Monument ||
          cand.kind === Island.lands.SMonument ||
          (cand.kind === Island.lands.Defence && cand.value === 3)
        ) {
          continue;
        }
        destX = pt.sx;
        destY = pt.sy;
        break;
      }

      if (destX < 0 || destY < 0) continue;

      const destCell = space.grid[destX][destY];
      const destKind = destCell.kind;

      // 移動元を虚無(Sea)へクリア
      space.grid[x][y] = {
        kind: Island.lands.Sea,
        value: 0,
        value2: 0,
        nation: 0,
      };

      if (destKind === Island.lands.SpaceEarth) {
        // Perl hako-turn.cgi:10249-10252, 10316-10317: 地球到達時は HearthAttack++ とログ出力のみ
        // (地上災害フェーズ disasters.ts で 2**earthAttack 倍化と森/基地フォールバック出現が適用される)
        space.earthAttack = (space.earthAttack ?? 0) + 1;
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.spaceEvent",
            island: "宇宙",
            eventKey: "spaceMonsterEarthAttack",
            point: [destX, destY],
            monsterKind: mKind,
          },
          SPACE_LOG_ID,
        );
      } else {
        if (destKind === Island.lands.SpaceSatellite && destCell.nation) {
          decrementSatelliteOwner(ctx, destCell.nation, destCell);
        }
        space.grid[destX][destY] = {
          kind: Island.lands.Monster,
          value: cell.value,
          value2: 0,
          nation: 0,
        };
        if (destKind === Island.lands.SpaceDefence) {
          // Perl L10312-10315: 宇宙防衛施設を踏むと自衛自爆 (wideDamageSpace range=7, mode=0)
          wideDamageSpace(ctx, space, destX, destY, HEX_RANGE_1, 0);
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.spaceEvent",
              island: "宇宙",
              eventKey: "spaceDefenceSelfDestruct",
              point: [destX, destY],
              monsterKind: mKind,
            },
            SPACE_LOG_ID,
          );
        } else {
          // 移動済みフラグ更新 (Perl L9238-9246)
          if (special === 2) {
            // 移動済みフラグを立てない
          } else if (special === 1) {
            spaceMove[destX][destY] = spaceMove[x][y] + 1;
          } else {
            spaceMove[destX][destY] = 2;
          }
          // Perl hako-turn.cgi:8277-8283, 10318-10322: 通常移動(Sea) / 施設踏み潰しログ
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.spaceEvent",
              island: "宇宙",
              eventKey:
                destKind === Island.lands.Sea
                  ? "spaceMonsterMove"
                  : "spaceMonsterTrample",
              point: [destX, destY],
              monsterKind: mKind,
            },
            SPACE_LOG_ID,
          );
        }
      }
      continue;
    }

    // 不満度変動 & 独立蜂起＆周囲1hex波及 (Perl spaceHex:9264-9305: 宇宙衛星も対象)
    const currentCell = space.grid[x][y];
    if (cell.kind === Island.lands.SpaceUnit) {
      currentCell.value2 = 20;
    } else if (!currentCell.nation) {
      setSpaceDis(currentCell, getSpaceDis(currentCell) - 4);
    }

    const dis = getSpaceDis(currentCell);
    if (dis > 30 && currentCell.nation && owner) {
      const prob = dis < 45 ? 1 : dis < 60 ? 3 : dis < 100 ? 8 : 20;
      if (random(100) < prob) {
        const prevNation = currentCell.nation;
        setSpaceDis(currentCell, dis - 25);
        if (currentCell.kind === Island.lands.SpaceSatellite) {
          decrementSatelliteOwner(ctx, prevNation, currentCell);
        }
        currentCell.nation = 0;
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.spaceEvent",
            island: owner.name,
            eventKey: "rebellion",
            point: [x, y],
          },
          owner.id,
          SPACE_LOG_ID,
        );
        // 周囲1hexへ不満度波及 (同所属+10 / 他所属-5、宇宙衛星も対象)
        for (let d = 1; d < HEX_RANGE_1; d++) {
          const pt = stepHex(x, y, d);
          if (!inSubmapBounds(size, pt.sx, pt.sy)) continue;
          const adj = space.grid[pt.sx][pt.sy];
          if (adj.nation === prevNation) {
            setSpaceDis(adj, getSpaceDis(adj) + 10);
          } else if (adj.nation && adj.nation > 0) {
            setSpaceDis(adj, getSpaceDis(adj) - 5);
          }
        }
      }
    }
  }
}

export function processSpaceTurn(
  ctx: TurnContext,
  hako: Hakojima,
  random: (n: number) => number,
): void {
  const space = hako.spaceMap as SpaceSubmapState;
  if (space.lastEstimate0Turn !== ctx.turn) {
    spaceEstimate(ctx, hako, 0, random);
  }
  spaceHex(ctx, hako, random);
  spaceEstimate(ctx, hako, 1, random);
}
