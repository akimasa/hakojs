import type { LogEvent } from "../../i18n";
import coms from "../coms";
import {
  getWeaponCostMultiplier,
  isAntiNukeDisabled,
  isSurvivalMode,
  isUnderUnProtection,
  isWarMode,
} from "../gameMode";
import {
  addBaseExp,
  bigMonsterSpec,
  countAround,
  encodeBigMonsterValue,
  encodeMonsterValue,
  encodeShipValue,
  expToLevel,
  HEX_RANGE_2,
  HEX_RANGE_3,
  inBounds,
  isSeaKind,
  isUnderseaCityOrFarm,
  monsterSpec,
  resolveShipOwnerName,
  resolveUnderseaLogLand,
  shipSpec,
  stepHex,
} from "../hex";
import * as Island from "../Island";
import { addMonsterPrize, formatPrize, parsePrize } from "../prize";
import settings, { isQhakoRuleset } from "../settings";
import { parseWeather } from "../weather";
import type { TurnContext } from "./context";
import { setIslandRefugeeAchive } from "./qhakoEvents";

type MissileEventPayload = Extract<
  LogEvent,
  {
    kind:
      | "missile.outOfBounds"
      | "missile.caught"
      | "missile.noDamage"
      | "missile.ldMountain"
      | "missile.ldSbase"
      | "missile.ldMonster"
      | "missile.ldSea"
      | "missile.ldLand"
      | "missile.waste"
      | "missile.monsterHard"
      | "missile.monsterKill"
      | "missile.monsterDamage"
      | "missile.hit"
      | "missile.trumpFlip";
  }
>;

// Perl init-game.cgi @HshipEX (index = landKind - 101)
const SHIP_SINK_EXP = [
  10, 5, 12, 4, 40, 35, 20, 30, 2, 4, 6, 60, 10, 10, 5, 5,
] as const;

// SSS1 / SSS2 / NCMトランプ無効化 / イージス艦ターン内共有プールの島単位状態（Island.ts を変更せず保持）
const sss1State = new WeakMap<Island.Island, boolean>();
const sss1TurnState = new WeakMap<Island.Island, number>();
const sss2TurnState = new WeakMap<Island.Island, number>();
const trumpCancelledState = new WeakMap<Island.Island, number>();
const aegisPoolState = new WeakMap<
  Island.Island,
  { turn: number; remaining: number }
>();

export function setSss1Active(
  island: Island.Island,
  active: boolean,
  turn?: number,
): void {
  sss1State.set(island, active);
  if (active && turn !== undefined) {
    sss1TurnState.set(island, turn);
  } else if (!active) {
    sss1TurnState.delete(island);
  }
}

export function isSss1Active(island: Island.Island): boolean {
  return sss1State.get(island) ?? false;
}

export function isSss1ActiveTurn(island: Island.Island, turn: number): boolean {
  if (sss1TurnState.has(island)) {
    return sss1TurnState.get(island) === turn;
  }
  return sss1State.get(island) ?? false;
}

export function setSss2ActiveTurn(island: Island.Island, turn: number): void {
  sss2TurnState.set(island, turn);
}

export function isSss2ActiveTurn(island: Island.Island, turn: number): boolean {
  return sss2TurnState.get(island) === turn;
}

// Perl hako-turn.cgi:9415-9418, 9583, 2432-2441, 6389: 1隻5回・ターン内共有のイージス艦迎撃プール
export function getAegisPool(island: Island.Island, turn: number): number {
  const entry = aegisPoolState.get(island);
  if (entry && entry.turn === turn) {
    return entry.remaining;
  }
  const initial = countAegisPool(island);
  aegisPoolState.set(island, { turn, remaining: initial });
  return initial;
}

export function setAegisPool(
  island: Island.Island,
  turn: number,
  remaining: number,
): void {
  aegisPoolState.set(island, { turn, remaining: Math.max(0, remaining) });
}

function replaceLandPreservingNation(
  prev: Island.Land,
  kind: Island.lands,
  value: number,
  extra?: Pick<Island.Land, "kind2" | "value2">,
): Island.Land {
  const next: Island.Land = extra ? { kind, value, ...extra } : { kind, value };
  if (prev.nation !== undefined) {
    next.nation = prev.nation;
  }
  return next;
}

export function clearTrumpCancelled(island: Island.Island): void {
  trumpCancelledState.delete(island);
}

export function isTrumpCancelled(
  island: Island.Island,
  turn?: number,
): boolean {
  const cancelledTurn = trumpCancelledState.get(island);
  if (cancelledTurn === undefined) return false;
  return turn === undefined ? true : cancelledTurn === turn;
}

// Perl hako-turn.cgi L7405-7461: wideDamage (isNuke=true で2hex圏の荒地を汚染土壌化)
export function wideDamageQhako(
  ctx: TurnContext,
  island: Island.Island,
  x: number,
  y: number,
  isNuke = false,
): void {
  const { id, name, lands } = island;
  for (let i = 0; i < HEX_RANGE_2; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) continue;
    const cell = lands[sx][sy];
    const landKind = cell.kind;
    const lv = cell.value;
    const isUnderseaFacility = isUnderseaCityOrFarm(cell);
    const point: [number, number] = [sx, sy];

    if (i < 7) {
      if (landKind === Island.lands.Sea && lv === 0 && !isUnderseaFacility) {
        cell.value = 0;
      } else if (isSeaKind(landKind)) {
        const logLand = isUnderseaFacility
          ? resolveUnderseaLogLand(cell)
          : { landKind, landValue: lv };
        const ownerName = resolveShipOwnerName(
          logLand.landKind,
          logLand.landValue,
          (oid) => ctx.getIsland(oid)?.name,
        );
        ctx.logEvent(
          {
            v: 1,
            kind: "wideDamage.vanish",
            island: name,
            point,
            landKind: logLand.landKind,
            landValue: logLand.landValue,
            ...(ownerName ? { landOwner: ownerName } : {}),
          },
          id,
        );
        cell.kind = Island.lands.Sea;
        cell.value = 0;
        delete cell.kind2;
        delete cell.value2;
      } else {
        if (landKind === Island.lands.Monster) {
          ctx.logEvent(
            {
              v: 1,
              kind: "wideDamage.monsterSink",
              island: name,
              point,
              monsterKind: monsterSpec(lv).kind,
            },
            id,
          );
        } else {
          ctx.logEvent(
            {
              v: 1,
              kind: "wideDamage.sink",
              island: name,
              point,
              landKind,
              landValue: lv,
            },
            id,
          );
        }
        lands[sx][sy].kind = Island.lands.Sea;
        lands[sx][sy].value = i === 0 ? 0 : 1;
        delete lands[sx][sy].kind2;
        delete lands[sx][sy].value2;
      }
      continue;
    }

    // 2ヘックス圏
    if (
      isSeaKind(landKind) ||
      landKind === Island.lands.Waste ||
      landKind === Island.lands.Mountain
    ) {
      continue;
    }
    if (landKind === Island.lands.Monster) {
      ctx.logEvent(
        {
          v: 1,
          kind: "wideDamage.monsterBlown",
          island: name,
          point,
          monsterKind: monsterSpec(lv).kind,
        },
        id,
      );
    } else {
      ctx.logEvent(
        {
          v: 1,
          kind: "wideDamage.waste",
          island: name,
          point,
          landKind,
          landValue: lv,
        },
        id,
      );
    }
    lands[sx][sy].kind = isNuke ? Island.lands.Osen : Island.lands.Waste;
    lands[sx][sy].value = isNuke ? 1 : 0;
    delete lands[sx][sy].kind2;
    delete lands[sx][sy].value2;
    if (isNuke) {
      // Perl hako-turn.cgi:7455-7459 (logWideDamageOsen)
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "wideDamageOsen",
          island: name,
          point,
          landKind: Island.lands.Waste,
          landValue: 0,
        },
        id,
      );
    }
  }
}

// Perl hako-turn.cgi L7463-7518: SuperDamage (コロニー落し着弾)
export function superDamageQhako(
  ctx: TurnContext,
  island: Island.Island,
  x: number,
  y: number,
): void {
  const { id, name, lands } = island;
  for (let i = 0; i < HEX_RANGE_3; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) continue;
    const cell = lands[sx][sy];
    const landKind = cell.kind;
    const lv = cell.value;
    const isUnderseaFacility = isUnderseaCityOrFarm(cell);
    const point: [number, number] = [sx, sy];

    if (i === 0) {
      const logLand = isUnderseaFacility
        ? resolveUnderseaLogLand(cell)
        : { landKind, landValue: lv };
      const ownerName = resolveShipOwnerName(
        logLand.landKind,
        logLand.landValue,
        (oid) => ctx.getIsland(oid)?.name,
      );
      ctx.logEvent(
        {
          v: 1,
          kind: "wideDamage.vanish",
          island: name,
          point,
          landKind: logLand.landKind,
          landValue: logLand.landValue,
          ...(ownerName ? { landOwner: ownerName } : {}),
        },
        id,
      );
      cell.kind = Island.lands.Mountain;
      cell.value = 0;
      delete cell.kind2;
      delete cell.value2;
    } else if (i < 7) {
      const logLand = isUnderseaFacility
        ? resolveUnderseaLogLand(cell)
        : { landKind, landValue: lv };
      const ownerName = resolveShipOwnerName(
        logLand.landKind,
        logLand.landValue,
        (oid) => ctx.getIsland(oid)?.name,
      );
      ctx.logEvent(
        {
          v: 1,
          kind: "wideDamage.vanish",
          island: name,
          point,
          landKind: logLand.landKind,
          landValue: logLand.landValue,
          ...(ownerName ? { landOwner: ownerName } : {}),
        },
        id,
      );
      if (landKind === Island.lands.Mountain) {
        cell.kind = Island.lands.Waste;
        cell.value = 1;
      } else {
        cell.kind = Island.lands.Sea;
        cell.value = 0;
      }
      delete cell.kind2;
      delete cell.value2;
    } else if (i < 19) {
      if (
        (landKind === Island.lands.Sea && lv === 0 && !isUnderseaFacility) ||
        landKind === Island.lands.Mountain
      ) {
        continue;
      }
      const logLand = isUnderseaFacility
        ? resolveUnderseaLogLand(cell)
        : { landKind, landValue: lv };
      const ownerName = resolveShipOwnerName(
        logLand.landKind,
        logLand.landValue,
        (oid) => ctx.getIsland(oid)?.name,
      );
      ctx.logEvent(
        {
          v: 1,
          kind: "wideDamage.vanish",
          island: name,
          point,
          landKind: logLand.landKind,
          landValue: logLand.landValue,
          ...(ownerName ? { landOwner: ownerName } : {}),
        },
        id,
      );
      cell.kind = Island.lands.Sea;
      cell.value = 1;
      delete cell.kind2;
      delete cell.value2;
    } else {
      if (
        isSeaKind(landKind) ||
        landKind === Island.lands.Waste ||
        landKind === Island.lands.Mountain
      ) {
        continue;
      }
      if (landKind === Island.lands.Monster) {
        ctx.logEvent(
          {
            v: 1,
            kind: "wideDamage.monsterBlown",
            island: name,
            point,
            monsterKind: monsterSpec(lv).kind,
          },
          id,
        );
      } else {
        ctx.logEvent(
          {
            v: 1,
            kind: "wideDamage.waste",
            island: name,
            point,
            landKind,
            landValue: lv,
          },
          id,
        );
      }
      lands[sx][sy].kind = Island.lands.Waste;
      lands[sx][sy].value = 0;
      delete lands[sx][sy].kind2;
      delete lands[sx][sy].value2;
    }
  }
}

function countUndergroundBasesAt(
  island: Island.Island,
  x: number,
  y: number,
): number {
  let count = 0;
  for (const slot of island.underground) {
    if (slot.x === x && slot.y === y) {
      for (const row of slot.grid) {
        for (const cell of row) {
          if (cell.kind === 7) count++;
        }
      }
    }
  }
  return count;
}

function getLaunchBaseLevel(
  island: Island.Island,
  bx: number,
  by: number,
  warMode?: boolean,
): number {
  const cell = island.lands[bx][by];
  if (cell.kind === Island.lands.Base || cell.kind === Island.lands.Sbase) {
    return expToLevel(cell, warMode);
  }
  if (cell.kind === Island.lands.Defence && cell.value === 3) {
    return 1;
  }
  if (cell.kind === Island.lands.Dokan) {
    const encoded = cell.value % 100;
    return encoded > 0 ? encoded : countUndergroundBasesAt(island, bx, by);
  }
  return 0;
}

function isLaunchBaseCell(cell: Island.Land): boolean {
  return (
    cell.kind === Island.lands.Base ||
    cell.kind === Island.lands.Sbase ||
    cell.kind === Island.lands.Dokan ||
    (cell.kind === Island.lands.Defence && cell.value === 3)
  );
}

export function calcMissileCapacity(island: Island.Island): number {
  let total = 0;
  const linkedCoords = new Set<string>();
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      const cell = island.lands[x][y];
      if (isLaunchBaseCell(cell)) {
        total += getLaunchBaseLevel(island, x, y);
        if (cell.kind === Island.lands.Dokan) {
          linkedCoords.add(`${x},${y}`);
        }
      }
    }
  }
  for (const slot of island.underground) {
    if (linkedCoords.has(`${slot.x},${slot.y}`)) continue;
    for (const row of slot.grid) {
      for (const cell of row) {
        if (cell.kind === 7) total++;
      }
    }
  }
  return total;
}

function countUnderseaDefenceAround(
  lands: Island.Land[][],
  x: number,
  y: number,
  range: number,
): number {
  let count = 0;
  for (let i = 0; i < range; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) continue;
    const cell = lands[sx][sy];
    if (cell.kind === Island.lands.Oil && cell.value === 5) {
      count++;
    }
  }
  return count;
}

function countAegisPool(island: Island.Island): number {
  let pool = 0;
  const lands = island.lands;
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      const cell = lands[x][y];
      if (cell.kind === Island.lands.AegisShip) {
        const spec = shipSpec(cell.value);
        if (spec.order === 0 && spec.ownerId === island.id) {
          pool += 5;
        }
      }
    }
  }
  return pool;
}

// Perl hako-turn.cgi:2443-2449, 9202-9211: 防衛衛星 (eis4) 迎撃時のエネルギー消費反映
// 同ターンの processSpaceTurn で基礎消費 -1 と合算され、残燃料 < 消費量なら即座に燃料切れ落下させる
function consumeDefenseSatelliteFuel(
  ctx: TurnContext,
  targetIsland: Island.Island,
): void {
  const space = ctx.spaceMap;
  if (!space) return;
  for (let sx = 0; sx < space.size; sx++) {
    for (let sy = 0; sy < space.size; sy++) {
      const cell = space.grid[sx]?.[sy];
      if (
        cell &&
        cell.kind === Island.lands.SpaceSatellite &&
        cell.value === 4 &&
        cell.nation === targetIsland.id &&
        (cell.value2 ?? 0) > 0
      ) {
        cell.value2 = Math.max(0, (cell.value2 ?? 0) - 1);
        return;
      }
    }
  }
}

function getMissileWeaponCost(kind: number): number {
  const Commands = coms.coms;
  if (kind === Commands.missileGM.id || kind === Commands.missileMGM.id) {
    return 0;
  }
  if (kind === Commands.missileNCM.id) {
    return 30;
  }
  if (kind === Commands.missileLD.id || kind === Commands.missilePLD.id) {
    return 10;
  }
  return 1;
}

function getMissileErrorRange(kind: number): number {
  const Commands = coms.coms;
  if (kind === Commands.missileGM.id || kind === Commands.missileMGM.id) {
    return 1;
  }
  if (
    kind === Commands.missilePP.id ||
    kind === Commands.bioMissile.id ||
    kind === Commands.missilePLD.id ||
    kind === Commands.missileRM.id
  ) {
    return 7;
  }
  if (kind === Commands.missileSPP.id) {
    return 8;
  }
  if (kind === Commands.missileDM.id) {
    return 37;
  }
  if (kind === Commands.missileRNG.id) {
    return 18;
  }
  if (kind === Commands.missileNCM.id) {
    return 61;
  }
  return 19;
}

function isDestructiveMissile(kind: number): boolean {
  const Commands = coms.coms;
  return (
    kind === Commands.missileLD.id ||
    kind === Commands.missilePLD.id ||
    kind === Commands.missileNCM.id
  );
}

function findTrumpPair(
  lands: Island.Land[][],
  cardNumber: number,
  excludeX: number,
  excludeY: number,
): boolean {
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      if (x === excludeX && y === excludeY) continue;
      const c = lands[x][y];
      if (c.kind === Island.lands.Trump && c.value === cardNumber) {
        return true;
      }
    }
  }
  return false;
}

// Perl hako-turn.cgi:10812-10891: 転移装置 (Warp) からのミサイル(z=11) / 隕石(z=12) 転送先解決
export function resolveWarpProjectileTarget(
  ctx: TurnContext,
  warpTargetId: number,
  rpx: number[],
  rpy: number[],
): { targetIsland: Island.Island; wx: number; wy: number } | null {
  if (warpTargetId <= 0) return null;
  const destIsland = ctx.getIsland(warpTargetId);
  if (!destIsland) return null;
  // Perl L10819: 相手が途上国・国連保護（evil==0 は unProtectionTurns===0 でも独立して有効）なら中止
  if (isUnderUnProtection(destIsland)) {
    return null;
  }

  const totalPoints = settings.islandSize * settings.islandSize;
  for (let idx = 0; idx < totalPoints; idx++) {
    const rx = rpx[idx];
    const ry = rpy[idx];
    const cell = destIsland.lands[rx][ry];
    if (cell.kind === Island.lands.Warp || cell.kind === Island.lands.WarpR) {
      // 転移先装置の場合は方向値(1..60)を使用（0以下は1へクランプし自身破壊を防止）
      const startDir =
        cell.kind === Island.lands.WarpR
          ? Math.max(1, Math.min(60, cell.value))
          : 1;
      for (let i = startDir; i < 61; i++) {
        const pt = stepHex(rx, ry, i);
        if (inBounds(pt.sx, pt.sy)) {
          return { targetIsland: destIsland, wx: pt.sx, wy: pt.sy };
        }
      }
      // startDir..60 がすべて範囲外の場合も 1..startDir-1 を探索して自身破壊を回避
      for (let i = 1; i < startDir; i++) {
        const pt = stepHex(rx, ry, i);
        if (inBounds(pt.sx, pt.sy)) {
          return { targetIsland: destIsland, wx: pt.sx, wy: pt.sy };
        }
      }
      break;
    }
  }

  // 転移装置・転移先装置が見つからない場合はランダム座標へ着弾
  return {
    targetIsland: destIsland,
    wx: ctx.random(settings.islandSize),
    wy: ctx.random(settings.islandSize),
  };
}

function distributeRefugees(
  ctx: TurnContext,
  island: Island.Island,
  rawBoat: number,
  rpx: number[],
  rpy: number[],
  qhakoMode: boolean,
): void {
  const totalPoints = settings.islandSize * settings.islandSize;
  const warMode = Boolean(ctx.warMode) || isWarMode(ctx.hako);
  let boat = qhakoMode && warMode ? rawBoat : Math.floor(rawBoat / 2);
  if (boat <= 0) return;

  let achive = 0;
  for (let i = 0; i < totalPoints && boat > 0; i++) {
    const bx = rpx[i];
    const by = rpy[i];
    const cell = island.lands[bx][by];
    if (
      cell.kind === Island.lands.Town ||
      (qhakoMode && cell.kind === Island.lands.Slum)
    ) {
      let bLv = cell.value;
      if (boat > 50) {
        bLv += 50;
        boat -= 50;
        achive += 50;
      } else {
        bLv += boat;
        achive += boat;
        boat = 0;
      }
      if (bLv > 200) {
        boat += bLv - 200;
        achive -= bLv - 200;
        bLv = 200;
      }
      cell.value = bLv;
    } else if (cell.kind === Island.lands.Plains) {
      if (boat > 10) {
        cell.kind = Island.lands.Town;
        cell.value = 5;
        boat -= 10;
        achive += qhakoMode ? 5 : 10;
      } else if (boat > 5) {
        cell.kind = Island.lands.Town;
        cell.value = boat - 5;
        achive += qhakoMode ? boat - 5 : boat;
        boat = 0;
      } else {
        cell.kind = Island.lands.Town;
        cell.value = 0;
      }
    }
    if (boat <= 0) break;
  }

  if (achive > 0) {
    if (qhakoMode) {
      const recordedAchive = warMode ? 0 : achive;
      setIslandRefugeeAchive(island, recordedAchive, ctx.hako);
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "missile.refugees",
        island: island.name,
        amount: achive,
      },
      island.id,
    );

    if (achive >= 200) {
      const parsed = parsePrize(island.prize);
      if (!(parsed.flags & 8) && achive >= 200) {
        parsed.flags |= 8;
        ctx.logPrize(island.id, island.name, 4);
      } else if (!(parsed.flags & 16) && achive > 500) {
        parsed.flags |= 16;
        ctx.logPrize(island.id, island.name, 5);
      } else if (!(parsed.flags & 32) && achive > 800) {
        parsed.flags |= 32;
        ctx.logPrize(island.id, island.name, 6);
      }
      island.prize = formatPrize(parsed);
    }
  } else if (qhakoMode) {
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "refugeesRejected",
        island: island.name,
      },
      island.id,
    );
  }
}

export interface QhakoMissileOptions {
  specialSpp?: boolean;
}

// 統一 qhako ミサイル処理（全14種 + 海獣掃討艇 SpecialSPP）
export function executeQhakoMissileUnified(
  ctx: TurnContext,
  island: Island.Island,
  initialKind: number,
  initialTarget: number,
  initialX: number,
  initialY: number,
  initialArg: number,
  initialCost: number,
  rpx: number[],
  rpy: number[],
  cNo = 0,
  options?: QhakoMissileOptions,
): number {
  const Commands = coms.coms;
  const id = island.id;
  const name = island.name;
  const turn = ctx.turn;
  const totalPoints = settings.islandSize * settings.islandSize;
  const specialSpp = Boolean(options?.specialSpp);
  const shipExt = island as Island.Island & { monsship?: number };

  let kind = initialKind;
  let target = initialTarget;
  let x = initialX;
  let y = initialY;
  let cost = initialCost;

  let tIsland = ctx.getIsland(target);
  if (!tIsland) {
    ctx.logEvent(
      {
        v: 1,
        kind: "command.cancel.noTargetPeople",
        island: name,
        comId: kind,
      },
      id,
    );
    return 0;
  }

  // Perl hako-turn.cgi:886-891: 開始後攻撃禁止 ($Hatkturn)
  if (
    id !== target &&
    settings.attackRestrictTurn > 0 &&
    turn - island.startTurn <= settings.attackRestrictTurn
  ) {
    ctx.logEvent(
      {
        v: 1,
        kind: "command.cancel.noTargetPeople",
        island: name,
        comId: kind,
      },
      id,
    );
    return 0;
  }

  // Perl hako-turn.cgi:902-905: SSS2 発動中の他島は攻撃を完全遮断
  if (id !== target && isSss2ActiveTurn(tIsland, turn)) {
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "sss2Blocked",
        island: tIsland.name,
        point: [x, y],
      },
      tIsland.id,
      id,
    );
    return 1;
  }

  // Perl hako-turn.cgi:906-918: Battle Field ($target > 90) は通常ミサイル/PPのみ許可
  if (
    (Boolean(tIsland.isBattleField) || target > 90) &&
    kind !== Commands.missileNM.id &&
    kind !== Commands.missilePP.id
  ) {
    ctx.logEvent(
      {
        v: 1,
        kind: "command.cancel.noTargetPeople",
        island: name,
        comId: kind,
      },
      id,
    );
    return 0;
  }

  // 国連保護チェック & evil += 30 (Perl hako-turn.cgi:2199-2204: evil+=30のみ他島限定、国連保護は自島撃ちも対象)
  if (id !== target) {
    island.evil += 30;
  }
  if (
    (settings.unProtectionTurns > 0 &&
      tIsland.turnsu + tIsland.evil < settings.unProtectionTurns) ||
    tIsland.evil === 0
  ) {
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "unProtected",
        island: name,
      },
      id,
      target,
    );
    return 0;
  }

  // 撃てる数算出（GM / MGM は arg=1 固定）
  let arg =
    kind === Commands.missileGM.id || kind === Commands.missileMGM.id
      ? 1
      : initialArg === 0
        ? 10000
        : initialArg;

  // コマンド単位の兵器消費（他島攻撃時）
  const weaponReq = getMissileWeaponCost(kind);
  if (id !== target) {
    if (island.weapon < weaponReq) {
      ctx.logEvent(
        {
          v: 1,
          kind: "command.cancel.noMoney",
          island: name,
          comId: kind,
        },
        id,
      );
      return 0;
    }
    island.weapon -= weaponReq;
  }

  // 核ミサイル反核チェック & 労力9設定 (Perl hako-turn.cgi:2251-2257)
  let rouryoku = 0;
  let ncmFired = false;
  if (kind === Commands.missileNCM.id) {
    if (id !== target && !ctx.warMode && !isAntiNukeDisabled(ctx.hako)) {
      const targetMissileK = calcMissileCapacity(tIsland);
      if (targetMissileK < 30) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "antiNukeBlock",
            island: name,
          },
          id,
        );
        return 0;
      }
    }
    rouryoku = 9;
  }

  // 連続発射判定（NM / PP）(Perl hako-turn.cgi:2242-2249: $comArray->[$cNo] を参照)
  let renzoku = 0;
  if (kind === Commands.missilePP.id || kind === Commands.missileNM.id) {
    const nextPeek = island.commands[cNo];
    if (
      nextPeek &&
      (nextPeek.kind === Commands.missilePP.id ||
        nextPeek.kind === Commands.missileNM.id)
    ) {
      renzoku = 1;
    }
  }

  // 戦争モード時の資金→兵器代替 (cost < 500 で floor(cost/10))
  const computeCostSpec = (
    curTarget: number,
    baseCost: number,
  ): { payWithWeapon: boolean; unitCost: number } => {
    if (
      (Boolean(ctx.warMode) || isWarMode(ctx.hako)) &&
      id !== curTarget &&
      baseCost < 500
    ) {
      return { payWithWeapon: true, unitCost: Math.floor(baseCost / 10) };
    }
    return { payWithWeapon: false, unitCost: baseCost };
  };

  let costSpec = computeCostSpec(target, cost);
  const canAfford = (): boolean =>
    costSpec.payWithWeapon
      ? island.weapon >= costSpec.unitCost
      : island.money >= costSpec.unitCost;
  // Perl hako-turn.cgi:2302: 基地内ループの残資材判定は厳密不等号 ($island->{$mcost} > $cost)
  const canAffordInner = (): boolean =>
    costSpec.payWithWeapon
      ? island.weapon > costSpec.unitCost
      : island.money > costSpec.unitCost;
  const deductUnitCost = (): void => {
    if (costSpec.payWithWeapon) {
      island.weapon -= costSpec.unitCost;
    } else {
      island.money -= costSpec.unitCost;
    }
  };
  const refundUnitCost = (): void => {
    if (costSpec.payWithWeapon) {
      island.weapon += costSpec.unitCost;
    } else {
      island.money += costSpec.unitCost;
    }
  };

  let err = getMissileErrorRange(kind);
  let destMissile = isDestructiveMissile(kind);
  let isStealth = kind === Commands.missileST.id;
  let flag = 0;
  let boat = 0;

  let msCt = 0;
  let mslogCtM = 0;
  let mslogCtW = 0;
  let mslogCtD = 0;

  const emitSummaryLog = (): void => {
    if (msCt <= 0 || !tIsland) return;
    const hits = Math.max(0, msCt - mslogCtM - mslogCtW - mslogCtD);
    if (isStealth) {
      // 発信元向け機密ログ + 被弾側向け遅延ログ（遅延ログに攻撃側 id を残さない）
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.missileSummary",
          island: name,
          target: tIsland.name,
          point: [x, y],
          comId: kind,
          fired: msCt,
          hits,
          harmless: mslogCtM,
          weather: mslogCtW,
          intercepted: mslogCtD,
        },
        id,
        target,
        "secret",
      );
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.missileSummary",
          island: undefined,
          target: tIsland.name,
          point: [x, y],
          comId: kind,
          fired: msCt,
          hits,
          harmless: mslogCtM,
          weather: mslogCtW,
          intercepted: mslogCtD,
        },
        target,
        undefined,
        "late",
      );
    } else {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.missileSummary",
          island: name,
          target: tIsland.name,
          point: [x, y],
          comId: kind,
          fired: msCt,
          hits,
          harmless: mslogCtM,
          weather: mslogCtW,
          intercepted: mslogCtD,
        },
        id,
        target,
        "public",
      );
    }
  };

  const emitDetailLog = (
    event: MissileEventPayload,
    stealth = isStealth,
  ): void => {
    ctx.logData.logMissileEvent({
      id,
      name,
      targetId: target,
      turn,
      stealth,
      event,
    });
  };

  const addExp = (bx: number, by: number, pts: number): void => {
    if (pts <= 0) return;
    const baseCell = island.lands[bx][by];
    if (
      baseCell.kind === Island.lands.Base ||
      baseCell.kind === Island.lands.Sbase
    ) {
      addBaseExp(island, bx, by, pts, ctx.warMode ?? ctx.hako);
      island.allex += pts;
    }
  };

  let count = 0;
  let bx = 0;
  let by = 0;

  while (
    ((arg > 0 && canAfford()) || (renzoku === 1 && canAfford())) &&
    (specialSpp || count < totalPoints)
  ) {
    let level: number;
    if (specialSpp) {
      // Perl hako-turn.cgi:2274-2285: 海獣掃討艇によるSPPは基地探索せず monsship プールから最大5発チャンクを取り出す
      const pool = shipExt.monsship ?? 0;
      if (pool < 1) {
        if (flag === 0) {
          return 0;
        }
        break;
      }
      if (pool < 5) {
        level = pool;
        shipExt.monsship = 0;
      } else {
        level = 5;
        shipExt.monsship = pool - 5;
      }
    } else {
      while (count < totalPoints) {
        bx = rpx[count];
        by = rpy[count];
        if (isLaunchBaseCell(island.lands[bx][by])) {
          break;
        }
        count++;
      }
      if (count >= totalPoints) break;

      level = getLaunchBaseLevel(island, bx, by, ctx.warMode);
      if (level <= 0) {
        count++;
        continue;
      }
    }
    flag = 1;

    while (level > 0 && canAffordInner()) {
      if (arg <= 0 && renzoku === 0) break;

      level--;
      if (rouryoku > 0) {
        rouryoku--;
        continue;
      }

      // 連続発射 (NM / PP) 残レベル引き継ぎ (Perl hako-turn.cgi:2309-2377)
      if (arg <= 0 && renzoku === 1) {
        island.missileA += msCt;
        emitSummaryLog();
        msCt = 0;
        mslogCtM = 0;
        mslogCtW = 0;
        mslogCtD = 0;

        const [nextCmd] = island.commands.splice(cNo, 1);
        if (!nextCmd) {
          renzoku = 0;
          break;
        }
        island.commands.push({
          kind: Commands.donothing.id,
          x: 0,
          y: 0,
          arg: 0,
          target: 0,
        });

        kind = nextCmd.kind;
        target = nextCmd.target;
        const nextTarget = ctx.getIsland(target);
        if (!nextTarget) {
          ctx.logEvent(
            {
              v: 1,
              kind: "command.cancel.noTargetPeople",
              island: name,
              comId: kind,
            },
            id,
          );
          return 1;
        }
        tIsland = nextTarget;
        x = nextCmd.x;
        y = nextCmd.y;
        arg = nextCmd.arg === 0 ? 10000 : nextCmd.arg;
        if (!isSurvivalMode(ctx.hako) && id !== target && arg > 5) {
          arg = 5;
        }
        err = getMissileErrorRange(kind);
        destMissile = isDestructiveMissile(kind);
        isStealth = kind === Commands.missileST.id;
        const nextDef = coms.comFromId(kind);
        cost = nextDef
          ? coms.getEffectiveCommandCost(nextDef, ctx.warMode)
          : cost;
        costSpec = computeCostSpec(target, cost);

        if (
          id !== target &&
          settings.attackRestrictTurn > 0 &&
          turn - island.startTurn <= settings.attackRestrictTurn
        ) {
          return 1;
        }
        if (id !== target && isSss2ActiveTurn(tIsland, turn)) {
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "sss2Blocked",
              island: tIsland.name,
              point: [x, y],
            },
            tIsland.id,
            id,
          );
          return 1;
        }
        if (
          (Boolean(tIsland.isBattleField) || target > 90) &&
          kind !== Commands.missileNM.id &&
          kind !== Commands.missilePP.id
        ) {
          return 1;
        }

        if (id !== target) {
          island.evil += 30;
        }
        if (
          (settings.unProtectionTurns > 0 &&
            tIsland.turnsu + tIsland.evil < settings.unProtectionTurns) ||
          tIsland.evil === 0
        ) {
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "unProtected",
              island: name,
            },
            id,
            target,
          );
          return 1;
        }

        const peekAfter = island.commands[cNo];
        renzoku =
          peekAfter &&
          (peekAfter.kind === Commands.missilePP.id ||
            peekAfter.kind === Commands.missileNM.id)
            ? 1
            : 0;
        rouryoku = isSurvivalMode(ctx.hako) ? 0 : 2;
        continue;
      }

      msCt++;
      arg--;
      deductUnitCost();

      if (kind === Commands.missileNCM.id) {
        ncmFired = true;
        rouryoku = 9;
      }

      // 怪獣誘導弾 (MGM): 硬化していない通常怪獣 (Monster) のみを自動捕捉 (Perl hako-turn.cgi:2389-2410)
      if (kind === Commands.missileMGM.id) {
        let foundMonster = false;
        for (let mIdx = 0; mIdx < totalPoints; mIdx++) {
          const mx = rpx[mIdx];
          const my = rpy[mIdx];
          const mc = tIsland.lands[mx][my];
          if (mc.kind === Island.lands.Monster) {
            const spec = monsterSpec(mc.value);
            const sp = settings.monsterSpecial[spec.kind] ?? 0;
            const hardened =
              (sp === 3 && turn % 2 === 1) || (sp === 4 && turn % 2 === 0);
            if (!hardened) {
              x = mx;
              y = my;
              foundMonster = true;
              break;
            }
          }
        }
        if (!foundMonster) {
          ctx.logEvent(
            {
              v: 1,
              kind: "command.cancel.noTarget",
              island: name,
              comId: kind,
            },
            id,
          );
          refundUnitCost();
          msCt--;
          return 0;
        }
      }

      // 着弾点算出
      const rawR = ctx.random(err);
      let r = err > 0 ? ((rawR % err) + err) % err : 0;
      if (kind === Commands.missileSPP.id && r === 7) {
        r = 0;
      }
      if (kind === Commands.missileRNG.id) {
        r += 19;
      }
      const landed = stepHex(x, y, r);
      const tx = landed.sx;
      const ty = landed.sy;

      if (kind !== Commands.missileMGM.id) {
        // 天候ミス（自島・相手島 wkind>=2、軍事衛星 satellites[3] なし）
        if (
          id !== target &&
          kind !== Commands.missileRM.id &&
          (island.satellites[3] ?? 0) <= 0
        ) {
          const wkind = parseWeather(island.weather).today;
          const twkind = parseWeather(tIsland.weather).today;
          if (
            (wkind >= 2 && ctx.random(6) === 0) ||
            (twkind >= 2 && ctx.random(6) === 0)
          ) {
            mslogCtW++;
            continue;
          }
        }

        // イージス艦迎撃（ターン内共有プール・1隻5回・1/3 & 資金100消費）
        if (id !== target) {
          const curAegis = getAegisPool(tIsland, turn);
          if (curAegis > 0) {
            setAegisPool(tIsland, turn, curAegis - 1);
            if (ctx.random(3) === 0 && tIsland.money > 100) {
              tIsland.money -= 100;
              mslogCtD++;
              continue;
            }
          }
        }

        // 防衛衛星 (satellites[4] = eis4) 1/2迎撃 & 燃料消費
        if (
          id !== target &&
          (tIsland.satellites[4] ?? 0) > 0 &&
          ctx.random(2) === 0
        ) {
          consumeDefenseSatelliteFuel(ctx, tIsland);
          mslogCtD++;
          continue;
        }

        // 範囲外チェック
        if (!inBounds(tx, ty)) {
          mslogCtM++;
          continue;
        }
      } else if (!inBounds(tx, ty)) {
        mslogCtM++;
        continue;
      }

      const tLand = tIsland.lands;
      // hakojs の海底都市・海底農場 (Sea + kind2=Town/Farm) は Perl 準拠の Oil (lv>=35 / 10..34) として着弾・埋立判定を行う
      const resolvedTarget = resolveUnderseaLogLand(tLand[tx][ty]);
      const tL = resolvedTarget.landKind;
      const tLv = resolvedTarget.landValue;
      const targetOwnerName = resolveShipOwnerName(
        tL,
        tLv,
        (oid) => ctx.getIsland(oid)?.name,
      );
      const point: [number, number] = [x, y];
      const targetPoint: [number, number] = [tx, ty];
      let skipPostHitLog = false;

      // 防衛施設・海底防衛 (Oil lv=5) 迎撃判定（Perl L2465-2512: 直撃降格判定はアルミ箔より優先）
      const foilLocal =
        ctx.islandMemo[tIsland.id]?.foilHexes?.has(`${tx},${ty}`) ?? false;
      let defence = 0;

      if (kind !== Commands.missileMGM.id) {
        if (
          tL === Island.lands.Defence ||
          (tL === Island.lands.Oil && tLv === 5)
        ) {
          // 防衛施設／海底防衛への直撃時はアルミ箔範囲内でも S/SS 降格迎撃
          if (tL === Island.lands.Defence) {
            if (tLv === 2) {
              tLand[tx][ty].value = 0;
              defence = 1;
            } else if (tLv === 3) {
              tLand[tx][ty].value = 2;
              defence = 1;
            } else if (tLv === 11) {
              tLand[tx][ty].value = 10;
              defence = 1;
            } else if (tLv === 21) {
              tLand[tx][ty].value = 20;
              defence = 1;
            }
            if (defence === 1) {
              ctx.logEvent(
                {
                  v: 1,
                  kind: "qhako.event",
                  eventKey: "defenceDowngrade",
                  island: tIsland.name,
                  // Perl hako-turn.cgi:2478-2481: 擬装防衛施設 (lv=11->10) は座標秘匿 "(?, ?)"
                  point: tLv === 11 ? "hidden" : targetPoint,
                },
                isStealth ? target : id,
                isStealth ? undefined : target,
              );
            }
          }
        } else if (
          !foilLocal &&
          (countAround(tLand, tx, ty, Island.lands.Defence, HEX_RANGE_2) > 0 ||
            countUnderseaDefenceAround(tLand, tx, ty, HEX_RANGE_2) > 0)
        ) {
          defence = 1;
        }
      }

      if (defence === 1) {
        mslogCtD++;
        // ステルス迎撃時 1/25 で発射元判明 (logMsCaughtH)
        if (isStealth && ctx.random(25) === 0) {
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "stCaughtReveal",
              island: name,
              point: targetPoint,
              amount: kind,
            },
            target,
            undefined,
            "secret",
          );
        }
        // Perl L2520-2547: 迎撃時 1/25 で周囲防衛施設(i=1..18)が S / SS 進化
        if (ctx.random(25) === 0) {
          for (let di = 1; di < HEX_RANGE_2; di++) {
            const pt = stepHex(tx, ty, di);
            if (!inBounds(pt.sx, pt.sy)) continue;
            const dc = tLand[pt.sx][pt.sy];
            if (dc.kind !== Island.lands.Defence) continue;
            const prevLv = dc.value;
            let upgraded = false;
            if (dc.value === 0) {
              dc.value = 2;
              upgraded = true;
            } else if (dc.value === 2) {
              dc.value = 3;
              upgraded = true;
            } else if (dc.value === 10) {
              dc.value = 11;
              upgraded = true;
            } else if (dc.value === 20) {
              dc.value = 21;
              upgraded = true;
            }
            if (upgraded) {
              ctx.logEvent(
                {
                  v: 1,
                  kind: "qhako.event",
                  eventKey: "defenceUpgrade",
                  island: tIsland.name,
                  // Perl hako-turn.cgi:2537-2539: 擬装防衛施設 (lv=10->11) は座標秘匿 "(?, ?)"
                  point: prevLv === 10 ? "hidden" : [pt.sx, pt.sy],
                },
                isStealth ? target : id,
                isStealth ? undefined : target,
              );
              break;
            }
          }
        }
        continue;
      }

      // 転移装置 (Warp): Perl L2553-2559, L10812-10891
      if (tL === Island.lands.Warp) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "warpMissile",
            island: tIsland.name,
            point: targetPoint,
          },
          isStealth ? target : id,
          isStealth ? undefined : target,
        );
        const warped = resolveWarpProjectileTarget(ctx, tLv, rpx, rpy);
        if (warped) {
          // Perl hako-turn.cgi:10881-10884 (warp $z == 11, logMWarp): 転送先島へ出現ログ出力後に深海化
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "warpMissileArrive",
              island: island.name,
              target: warped.targetIsland.name,
              point: [warped.wx, warped.wy],
            },
            id,
            warped.targetIsland.id,
          );
          warped.targetIsland.lands[warped.wx][warped.wy] =
            replaceLandPreservingNation(
              warped.targetIsland.lands[warped.wx][warped.wy],
              Island.lands.Sea,
              0,
            );
        }
        continue;
      }

      // 埋立弾 (RM): 面積上限未満かつ海/浅瀬のみ段階埋立
      if (kind === Commands.missileRM.id) {
        const areaLimit =
          settings.disFallBorder > 0 ? settings.disFallBorder : 100;
        if (tIsland.area < areaLimit && tL === Island.lands.Sea && tLv <= 1) {
          if (tLv === 0) {
            tLand[tx][ty] = replaceLandPreservingNation(
              tLand[tx][ty],
              Island.lands.Sea,
              1,
            );
          } else {
            tLand[tx][ty] = replaceLandPreservingNation(
              tLand[tx][ty],
              Island.lands.Waste,
              1,
            );
            tIsland.area++;
          }
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "missileReclaim",
              island: tIsland.name,
              point: targetPoint,
            },
            id,
            target,
          );
        } else {
          mslogCtD++;
        }
        continue;
      }

      // 戦争用埋立弾 (SRM): 段階埋立
      if (kind === Commands.missileSRM.id) {
        if (tL === Island.lands.Sea && tLv > 0) {
          tLand[tx][ty] = replaceLandPreservingNation(
            tLand[tx][ty],
            Island.lands.Waste,
            1,
          );
          tIsland.area++;
        } else if (isSeaKind(tL)) {
          tLand[tx][ty] = replaceLandPreservingNation(
            tLand[tx][ty],
            Island.lands.Sea,
            1,
          );
        } else {
          tLand[tx][ty] = replaceLandPreservingNation(
            tLand[tx][ty],
            Island.lands.Waste,
            1,
          );
        }
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "missileReclaim",
            island: tIsland.name,
            point: targetPoint,
          },
          id,
          target,
        );
        continue;
      }

      // 核ミサイル (NCM): wideDamage (中心深海・1hex浅瀬・2hex汚染) + trump[15]=1 (Perl hako-turn.cgi:2600-2605)
      if (kind === Commands.missileNCM.id) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "missileNuke",
            island: tIsland.name,
            point: targetPoint,
          },
          id,
          target,
        );
        wideDamageQhako(ctx, tIsland, tx, ty, true);
        trumpCancelledState.set(tIsland, turn);
        continue;
      }

      // 効果なし hex 判定 (Perl init-game.cgi:491 $HmonumentMissile=1, hako-turn.cgi:2608-2617)
      if (
        (tL === Island.lands.Sea && tLv === 0) ||
        (((tL === Island.lands.Sea && tLv <= 1) ||
          (tL === Island.lands.Osen && kind !== Commands.bioMissile.id) ||
          tL === Island.lands.Monument ||
          tL === Island.lands.SMonument ||
          tL === Island.lands.Sbase ||
          tL === Island.lands.Mountain) &&
          !destMissile)
      ) {
        mslogCtM++;
        continue;
      }

      // 陸地破壊弾 (LD / PLD)
      if (destMissile) {
        if (tL === Island.lands.Mountain) {
          emitDetailLog({
            v: 1,
            kind: "missile.ldMountain",
            island: name,
            target: tIsland.name,
            point,
            targetPoint,
            comId: kind,
            landKind: tL,
            landValue: tLv,
          });
          tLand[tx][ty] = replaceLandPreservingNation(
            tLand[tx][ty],
            Island.lands.Waste,
            0,
          );
          continue;
        }
        if (tL === Island.lands.KInora) {
          mslogCtD++;
          continue;
        }
        if (tL === Island.lands.Town) {
          addExp(bx, by, Math.floor(tLv / 20));
        }
        const seaType = isSeaKind(tL);
        // Perl hako-turn.cgi:2637-2647: ldSea は浅瀬/養殖場/防波堤のみ。Oil/SMonument/艦船は ldLand 相当
        const isSeaLog =
          tL === Island.lands.Sea || tL === Island.lands.Breakwater;
        if (tL === Island.lands.Sbase) {
          emitDetailLog({
            v: 1,
            kind: "missile.ldSbase",
            island: name,
            target: tIsland.name,
            point,
            targetPoint,
            comId: kind,
            landKind: tL,
            landValue: tLv,
          });
        } else if (tL === Island.lands.Monster) {
          emitDetailLog({
            v: 1,
            kind: "missile.ldMonster",
            island: name,
            target: tIsland.name,
            point,
            targetPoint,
            comId: kind,
            monsterKind: monsterSpec(tLv).kind,
          });
        } else if (isSeaLog) {
          emitDetailLog({
            v: 1,
            kind: "missile.ldSea",
            island: name,
            target: tIsland.name,
            point,
            targetPoint,
            comId: kind,
            landKind: tL,
            landValue: tLv,
          });
        } else {
          emitDetailLog({
            v: 1,
            kind: "missile.ldLand",
            island: name,
            target: tIsland.name,
            point,
            targetPoint,
            comId: kind,
            landKind: tL,
            landValue: tLv,
            ...(targetOwnerName ? { landOwner: targetOwnerName } : {}),
          });
        }
        tLand[tx][ty] = {
          kind: Island.lands.Sea,
          value: seaType ? 0 : 1,
          nation: id !== target ? id : tLand[tx][ty].nation,
        };
        if (!seaType) {
          tIsland.area--;
        }
        continue;
      }

      // 通常系・バイオ・SPP・GM・MGM・RNG・DM・ST 命中処理
      if (tL === Island.lands.Waste && tLv <= 1) {
        // Perl hako-turn.cgi:2670-2677, 3110-3119: 荒地着弾ではバイオ弾・ステルス弾を含め nation を占有しない
        const preservedNation = tLand[tx][ty].nation;
        if (kind === Commands.bioMissile.id) {
          tLand[tx][ty] = {
            kind: Island.lands.Osen,
            value: 1,
            nation: preservedNation,
          };
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "bioMissileHit",
              island: tIsland.name,
              point: targetPoint,
              landKind: tL,
              landValue: tLv,
            },
            id,
            target,
          );
        } else {
          mslogCtM++;
          // Perl hako-turn.cgi:2670-2677, 3140-3141: 荒地着弾でも着弾跡 (Waste lv=1) に更新
          tLand[tx][ty] = {
            kind: Island.lands.Waste,
            value: 1,
            nation: preservedNation,
          };
        }
        continue;
      }

      if (tL === Island.lands.Hugecity) {
        mslogCtM++;
        continue;
      }

      // 怪獣
      if (tL === Island.lands.Monster) {
        const mSpec = monsterSpec(tLv);
        const special = settings.monsterSpecial[mSpec.kind] ?? 0;

        // 反撃いのら(18): ST以外で1/2ダメージ無効 + 隕石/巨大隕石反撃
        if (mSpec.kind === 18 && !isStealth && ctx.random(2) === 0) {
          if (ctx.random(20) === 0) {
            ctx.islandMemo[id].bigmissile++;
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.event",
                eventKey: "monsterCounterHugeMeteo",
                island: name,
                point: targetPoint,
              },
              id,
              target,
            );
          } else {
            const extAttacker = island as Island.Island & { meteo?: number };
            extAttacker.meteo = (extAttacker.meteo ?? 0) + 10;
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.event",
                eventKey: "monsterCounterMeteo",
                island: name,
                point: targetPoint,
                amount: 10,
              },
              id,
              target,
            );
          }
          continue;
        }

        // 硬化判定 (special 3, 4, 5)
        if (
          (special === 3 && turn % 2 === 1) ||
          (special === 4 && turn % 2 === 0) ||
          (special === 5 && ctx.random(4) !== 0)
        ) {
          emitDetailLog({
            v: 1,
            kind: "missile.monsterHard",
            target: tIsland.name,
            point,
            targetPoint,
            comId: kind,
            monsterKind: mSpec.kind,
          });
          continue;
        }

        if (mSpec.hp <= 1) {
          // いのらゴースト(5) -> 1/5でジバクレイ(15)変異
          if (mSpec.kind === 5 && ctx.random(5) === 0) {
            const jHp =
              (settings.monsterBHP[15] ?? 2) +
              ctx.random(settings.monsterDHP[15] ?? 2);
            tLand[tx][ty].value = encodeMonsterValue(15, jHp);
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.event",
                eventKey: "monsterMutateJibakurei",
                island: tIsland.name,
                point: targetPoint,
              },
              isStealth ? target : id,
              isStealth ? undefined : target,
            );
            continue;
          }

          const gainedExp = settings.monsterExp[mSpec.kind] ?? 0;
          addExp(bx, by, gainedExp);
          island.esa = mSpec.kind;
          tIsland.esa = mSpec.kind;
          if (ctx.islandMemo[island.id]) {
            ctx.islandMemo[island.id].esaAcquired = mSpec.kind;
          }
          if (ctx.islandMemo[tIsland.id]) {
            ctx.islandMemo[tIsland.id].esaAcquired = mSpec.kind;
          }
          island.monsterFeed += 1;

          const parsed = addMonsterPrize(parsePrize(island.prize), mSpec.kind);
          island.prize = formatPrize(parsed);

          // Perl hako-turn.cgi:2736-2747, 7942-7950, 8018-8026:
          // ゴールドゴースト(31)は ST 撃破でも logMonsGold 1件のみ出力し ranking.log へ記録
          if (mSpec.kind === 31) {
            ctx.recordMonsterKill?.(id, target, mSpec.kind);
            tLand[tx][ty] = replaceLandPreservingNation(
              tLand[tx][ty],
              Island.lands.Monument,
              9,
            );
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.event",
                eventKey: "goldMonumentSpawn",
                island: name,
                target: tIsland.name,
                point: targetPoint,
                amount: kind,
              },
              id,
              target,
            );
          } else {
            emitDetailLog({
              v: 1,
              kind: "missile.monsterKill",
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              monsterKind: mSpec.kind,
            });
            if (!isStealth) {
              ctx.recordMonsterKill?.(id, target, mSpec.kind);
            }
            skipPostHitLog = true;
          }

          const bounty = settings.monsterValue[mSpec.kind] ?? 0;
          if (bounty > 0) {
            const isBfTarget = Boolean(tIsland.isBattleField) || target > 90;
            const receiver = isBfTarget ? island : tIsland;
            receiver.money = Math.min(
              settings.maxMoney,
              receiver.money + bounty,
            );
            ctx.addPrizeMoney?.(receiver.id, bounty);
            ctx.logEvent(
              {
                v: 1,
                kind: "missile.monsterMoney",
                monsterKind: mSpec.kind,
                amount: bounty,
              },
              receiver.id,
            );
          }

          if (mSpec.kind === 31) {
            continue;
          }
        } else {
          emitDetailLog({
            v: 1,
            kind: "missile.monsterDamage",
            target: tIsland.name,
            point,
            targetPoint,
            comId: kind,
            monsterKind: mSpec.kind,
          });
          tLand[tx][ty].value--;
          if (
            kind === Commands.bioMissile.id &&
            (mSpec.kind === 6 || mSpec.kind === 7 || mSpec.kind === 8) &&
            ctx.random(4) === 0
          ) {
            const mutKind = ctx.random(2) === 0 ? 13 : 14;
            const mutHp =
              (settings.monsterBHP[mutKind] ?? 2) +
              ctx.random(settings.monsterDHP[mutKind] ?? 2);
            tLand[tx][ty].value = encodeMonsterValue(mutKind, mutHp);
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.event",
                eventKey: "bioMonsterMutate",
                island: tIsland.name,
                point: targetPoint,
              },
              id,
              target,
            );
          }
          continue;
        }
      } else if (
        // 施設耐久 (Perl L2786-2849)
        tL === Island.lands.Town ||
        tL === Island.lands.Tower ||
        tL === Island.lands.Factory ||
        tL === Island.lands.Port ||
        tL === Island.lands.Farm ||
        tL === Island.lands.Base
      ) {
        const mult = kind === Commands.missileGM.id ? 2 : 1;
        let nextVal = tLv;
        let broken = false;
        let ept = 2;

        if (tL === Island.lands.Farm) {
          nextVal -= 5 * mult;
          if (nextVal < 10) {
            broken = true;
            ept = 4;
          }
        } else if (tL === Island.lands.Base) {
          nextVal -= 50 * mult;
          if (nextVal < 0) {
            broken = true;
            ept = 4;
          }
        } else if (tL === Island.lands.Port) {
          nextVal -= 40 * mult;
          if (nextVal < 40) {
            broken = true;
            ept = 4;
          }
        } else if (tL === Island.lands.Town) {
          const hasHospital =
            tIsland.hospital > 0 ||
            countAround(tLand, tx, ty, Island.lands.Hospital, HEX_RANGE_2) > 0;
          const p = hasHospital ? 80 : 100;
          nextVal -= p * mult;
          if (nextVal < 1) {
            broken = true;
            ept = 0;
          } else {
            ept = 5;
            boat += p;
          }
        } else {
          // Factory / Tower
          nextVal -= 10 * mult;
          if (nextVal < 30) {
            broken = true;
            ept = 4;
          }
        }

        addExp(bx, by, ept);
        if (!broken) {
          tLand[tx][ty].value = nextVal;
          emitDetailLog({
            v: 1,
            kind: "missile.hit",
            target: tIsland.name,
            point,
            targetPoint,
            comId: kind,
            landKind: tL,
            landValue: tLv,
          });
          continue;
        }
      } else if (
        // 巨大地形の通常施設降格 (Perl L2850-2887)
        tL === Island.lands.Megacity ||
        tL === Island.lands.MegaFarm ||
        tL === Island.lands.MegaFact ||
        tL === Island.lands.Megatower
      ) {
        if (tL === Island.lands.MegaFact) {
          tLand[tx][ty] = replaceLandPreservingNation(
            tLand[tx][ty],
            Island.lands.Factory,
            90,
          );
        } else if (tL === Island.lands.MegaFarm) {
          tLand[tx][ty] = replaceLandPreservingNation(
            tLand[tx][ty],
            Island.lands.Farm,
            50,
          );
        } else if (tL === Island.lands.Megacity) {
          tLand[tx][ty] = replaceLandPreservingNation(
            tLand[tx][ty],
            Island.lands.Town,
            190,
          );
          boat += 300;
        } else {
          tLand[tx][ty] = replaceLandPreservingNation(
            tLand[tx][ty],
            Island.lands.Tower,
            190,
          );
        }
        emitDetailLog({
          v: 1,
          kind: "missile.hit",
          target: tIsland.name,
          point,
          targetPoint,
          comId: kind,
          landKind: tL,
          landValue: tLv,
        });
        addExp(bx, by, 10);
        continue;
      } else if (tL >= 101 && tL <= 116) {
        // 艦船命中・撃沈特典 (Perl L2888-3000)
        const sSpec = shipSpec(tLv);
        if (sSpec.hp <= 1 || tL === Island.lands.BalloonS) {
          let replaced = false;
          if (tL === Island.lands.Pirate) {
            if (ctx.random(5) === 0) {
              // Perl L2894-2896: 幽霊船出現キューへ設定し通常通り沈没
              (tIsland as Island.Island & { ghost?: number }).ghost = target;
            } else if (sSpec.ownerId === 0 && !isStealth) {
              // 無所属海賊船は観念して攻撃側へ帰属 (Perl hako-turn.cgi:2897-2901: logMsShip 経由で ship.log も記録)
              tLand[tx][ty].value = encodeShipValue(2, 1, id);
              ctx.addShipSink?.(id, 1, tL, true);
              ctx.logEvent(
                {
                  v: 1,
                  kind: "qhako.event",
                  eventKey: "pirateSurrender",
                  island: tIsland.name,
                  point: targetPoint,
                  landKind: tL,
                  landValue: tLv,
                },
                id,
                target,
              );
              continue;
            }
          } else if (tL === Island.lands.TreasureS) {
            // 宝船: 攻撃側・防御側双方に +5000 (Perl hako-turn.cgi:2903-2911: カテゴリ "宝船")
            island.money = Math.min(settings.maxMoney, island.money + 5000);
            tIsland.money = Math.min(settings.maxMoney, tIsland.money + 5000);
            ctx.addPrizeMoney?.(id, 5000, "treasureShip");
            ctx.addPrizeMoney?.(target, 5000, "treasureShip");
          } else if (tL === Island.lands.BalloonS) {
            if (isStealth) {
              // Perl hako-turn.cgi:2914-2915 (logMsShipS: "割れました。")
              ctx.logEvent(
                {
                  v: 1,
                  kind: "qhako.event",
                  eventKey: "balloonPop",
                  island: name,
                  target: tIsland.name,
                  point: targetPoint,
                  landKind: tL,
                  landValue: tLv,
                  amount: kind,
                },
                id,
                target,
                "secret",
              );
              ctx.logEvent(
                {
                  v: 1,
                  kind: "qhako.event",
                  eventKey: "balloonPop",
                  island: "",
                  target: tIsland.name,
                  point: targetPoint,
                  landKind: tL,
                  landValue: tLv,
                  amount: kind,
                },
                target,
                undefined,
                "late",
              );
            } else {
              // 海風船8種効果 (Perl hako-turn.cgi:2920-2962)
              const p = ctx.random(100);
              if (p < 20) {
                const bonus = ctx.random(10000);
                tIsland.money = Math.min(
                  settings.maxMoney,
                  tIsland.money + bonus,
                );
                ctx.addPrizeMoney?.(id, bonus, "balloon");
                ctx.logEvent(
                  {
                    v: 1,
                    kind: "qhako.event",
                    eventKey: "balloonMoney",
                    island: tIsland.name,
                    point: targetPoint,
                    amount: bonus,
                  },
                  id,
                  target,
                );
              } else if (p < 30) {
                tIsland.food = Math.min(settings.maxFood, tIsland.food + 10000);
                ctx.logEvent(
                  {
                    v: 1,
                    kind: "qhako.event",
                    eventKey: "balloonFood",
                    island: tIsland.name,
                    point: targetPoint,
                  },
                  id,
                  target,
                );
              } else if (p < 45) {
                const flowerVal = ctx.random(13) + 1;
                tLand[tx][ty] = replaceLandPreservingNation(
                  tLand[tx][ty],
                  Island.lands.Flower,
                  flowerVal,
                  { kind2: Island.lands.Sea, value2: 0 },
                );
                replaced = true;
                ctx.logEvent(
                  {
                    v: 1,
                    kind: "qhako.event",
                    eventKey: "balloonFlower",
                    island: tIsland.name,
                    point: targetPoint,
                    landKind: Island.lands.Flower,
                    landValue: flowerVal,
                  },
                  id,
                  target,
                );
              } else if (p < 60) {
                const extTarget = tIsland as Island.Island & { meteo?: number };
                extTarget.meteo = (extTarget.meteo ?? 0) + 10;
                ctx.logEvent(
                  {
                    v: 1,
                    kind: "qhako.event",
                    eventKey: "balloonMeteo",
                    island: tIsland.name,
                    point: targetPoint,
                  },
                  id,
                  target,
                );
              } else if (p < 68) {
                ctx.islandMemo[target].bigmissile++;
                ctx.logEvent(
                  {
                    v: 1,
                    kind: "qhako.event",
                    eventKey: "balloonBigMissile",
                    island: tIsland.name,
                    point: targetPoint,
                  },
                  id,
                  target,
                );
              } else if (p < 88) {
                ctx.islandMemo[target].prepare2 += 10;
                ctx.logEvent(
                  {
                    v: 1,
                    kind: "qhako.event",
                    eventKey: "balloonQuake",
                    island: tIsland.name,
                    point: targetPoint,
                  },
                  id,
                  target,
                );
              } else if (p < 98) {
                tLand[tx][ty] = replaceLandPreservingNation(
                  tLand[tx][ty],
                  Island.lands.Monster,
                  encodeMonsterValue(21, 5),
                  { kind2: Island.lands.Sea, value2: 0 },
                );
                replaced = true;
                ctx.logEvent(
                  {
                    v: 1,
                    kind: "qhako.event",
                    eventKey: "balloonMonster",
                    island: tIsland.name,
                    point: targetPoint,
                    amount: 21,
                  },
                  id,
                  target,
                );
              } else {
                const gDhp = settings.monsterDHP[31] ?? 2;
                const gHp =
                  (settings.monsterBHP[31] ?? 2) +
                  (gDhp > 0 ? ctx.random(gDhp) : 0);
                tLand[tx][ty] = replaceLandPreservingNation(
                  tLand[tx][ty],
                  Island.lands.Monster,
                  encodeMonsterValue(31, gHp),
                  { kind2: Island.lands.Sea, value2: 0 },
                );
                replaced = true;
                ctx.logEvent(
                  {
                    v: 1,
                    kind: "qhako.event",
                    eventKey: "balloonMonster",
                    island: tIsland.name,
                    point: targetPoint,
                    amount: 31,
                  },
                  id,
                  target,
                );
              }
            }
          }

          const sinkExp = SHIP_SINK_EXP[tL - 101] ?? 5;
          addExp(bx, by, sinkExp);
          if (!isStealth) {
            ctx.addShipSink?.(id, 1, tL, true);
          }

          if (!replaced) {
            const shipNextNation =
              !isStealth && id !== target ? id : tLand[tx][ty].nation;
            tLand[tx][ty] = {
              kind: Island.lands.Sea,
              value: 0,
              nation: shipNextNation,
            };
          }
          // Perl hako-turn.cgi:2978-2986: 海風船は専用ログ済み。通常船は logMsShip / logMsShipS 1本のみ（missile.hit と二重出力しない）
          if (tL !== Island.lands.BalloonS) {
            if (isStealth) {
              ctx.logEvent(
                {
                  v: 1,
                  kind: "qhako.event",
                  eventKey: "missileShipSink",
                  island: name,
                  target: tIsland.name,
                  point: targetPoint,
                  landKind: tL,
                  landValue: tLv,
                  ...(targetOwnerName ? { landOwner: targetOwnerName } : {}),
                  amount: kind,
                },
                id,
                target,
                "secret",
              );
              ctx.logEvent(
                {
                  v: 1,
                  kind: "qhako.event",
                  eventKey: "missileShipSink",
                  island: "",
                  target: tIsland.name,
                  point: targetPoint,
                  landKind: tL,
                  landValue: tLv,
                  ...(targetOwnerName ? { landOwner: targetOwnerName } : {}),
                  amount: kind,
                },
                target,
                undefined,
                "late",
              );
            } else {
              ctx.logEvent(
                {
                  v: 1,
                  kind: "qhako.event",
                  eventKey: "missileShipSink",
                  island: tIsland.name,
                  point: targetPoint,
                  landKind: tL,
                  landValue: tLv,
                  ...(targetOwnerName ? { landOwner: targetOwnerName } : {}),
                },
                id,
                target,
              );
            }
          }
          continue;
        }
        tLand[tx][ty].value = encodeShipValue(
          sSpec.order,
          sSpec.hp - 1,
          sSpec.ownerId,
        );
        // Perl hako-turn.cgi:2990-2996: 艦船ダメージは logMsShipD / logMsShipS 1本のみ（STでも「壊滅」誤出力・二重出力しない）
        if (isStealth) {
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "missileShipDamage",
              island: name,
              target: tIsland.name,
              point: targetPoint,
              landKind: tL,
              landValue: tLv,
              ...(targetOwnerName ? { landOwner: targetOwnerName } : {}),
              amount: kind,
            },
            id,
            target,
            "secret",
          );
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "missileShipDamage",
              island: "",
              target: tIsland.name,
              point: targetPoint,
              landKind: tL,
              landValue: tLv,
              ...(targetOwnerName ? { landOwner: targetOwnerName } : {}),
              amount: kind,
            },
            target,
            undefined,
            "late",
          );
        } else {
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "missileShipDamage",
              island: tIsland.name,
              point: targetPoint,
              landKind: tL,
              landValue: tLv,
              ...(targetOwnerName ? { landOwner: targetOwnerName } : {}),
            },
            id,
            target,
          );
        }
        continue;
      } else if (tL === Island.lands.KInora) {
        // 究想いのら (Perl L3001-3023: STは空中爆破、通常弾は中心/外周とも+100蓄積し個別ログ出力)
        if (isStealth) {
          mslogCtD++;
          continue;
        }
        const bSpec = bigMonsterSpec(tLv);
        if (bSpec.hp < 100) {
          tLand[tx][ty].value = encodeBigMonsterValue(
            bSpec.limit,
            bSpec.hp + 1,
            bSpec.landKind,
            bSpec.pos,
          );
        }
        if (bSpec.pos === 0) {
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "kinoraMissileHeal",
              island: tIsland.name,
              point: targetPoint,
            },
            id,
            target,
          );
        } else {
          addExp(bx, by, 2);
          (
            tIsland as Island.Island & { lastKInoraDamageId?: number }
          ).lastKInoraDamageId = id;
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "kinoraMissileDamage",
              island: tIsland.name,
              point: targetPoint,
            },
            id,
            target,
          );
        }
        continue;
      } else if (tL === Island.lands.Trump && tLv === 0) {
        // トランプめくり (1..14) & ペア賞金 / ジョーカー (Perl hako-turn.cgi:3024-3080)
        const tNumber = ctx.random(14) + 1;
        tLand[tx][ty].value = tNumber;
        emitDetailLog({
          v: 1,
          kind: "missile.trumpFlip",
          target: tIsland.name,
          point,
          targetPoint,
          comId: kind,
          cardNumber: tNumber,
        });
        if (
          !isTrumpCancelled(tIsland, turn) &&
          tNumber <= 13 &&
          findTrumpPair(tLand, tNumber, tx, ty)
        ) {
          if (tNumber < 6) {
            island.money = Math.min(settings.maxMoney, island.money + 10000);
            ctx.addPrizeMoney?.(id, 10000, "trump");
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.event",
                eventKey: "trumpPairMoney",
                island: name,
                amount: 10000,
              },
              id,
              target,
            );
          } else if (tNumber < 10) {
            island.money = Math.min(settings.maxMoney, island.money + 5000);
            ctx.addPrizeMoney?.(id, 5000, "trump");
            (island as Island.Island & { event2?: number }).event2 = 1;
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.event",
                eventKey: "trumpPairMoney",
                island: name,
                amount: 5000,
              },
              id,
              target,
            );
          } else if (tNumber < 13) {
            island.money = Math.min(settings.maxMoney, island.money + 4000);
            ctx.addPrizeMoney?.(id, 4000, "trump");
            island.presents[4] = (island.presents[4] ?? 0) + 1;
            island.presents[5] = (island.presents[5] ?? 0) + 1;
            island.presents[8] = (island.presents[8] ?? 0) + 1;
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.event",
                eventKey: "trumpPairPresent",
                island: name,
                amount: 4000,
              },
              id,
              target,
            );
          } else {
            island.presents[7] = (island.presents[7] ?? 0) + 1;
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.event",
                eventKey: "trumpPairMegaCity",
                island: name,
              },
              id,
              target,
            );
          }
          tLand[tx][ty] = replaceLandPreservingNation(
            tLand[tx][ty],
            Island.lands.Waste,
            1,
          );
        }
        if (tNumber === 14) {
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "trumpJoker",
              island: name,
            },
            id,
            target,
          );
          ctx.islandMemo[id].monstersend2 =
            (ctx.islandMemo[id].monstersend2 ?? 0) + 1;
        }
        continue;
      }

      // 破壊完了後の経験値・難民・銀行報酬・占有・地形更新 (Perl L3092-3143)
      if (
        tL === Island.lands.Town ||
        tL === Island.lands.Slum ||
        (tL === Island.lands.Oil && tLv >= 35)
      ) {
        const baseKind = island.lands[bx][by].kind;
        if (baseKind === Island.lands.Base || baseKind === Island.lands.Sbase) {
          addExp(bx, by, Math.floor(tLv / 20));
          if (tL !== Island.lands.Oil) {
            boat += tLv;
          }
        }
      } else if (tL === Island.lands.Oil && tLv >= 10 && tLv <= 30) {
        addExp(bx, by, Math.floor(tLv / 5));
      }

      const nextNation =
        !isStealth && tL !== Island.lands.Waste && id !== target
          ? id
          : tLand[tx][ty].nation;

      if (!isStealth && tL === Island.lands.Bank) {
        // Perl L3112-3116: 銀行破壊時は攻撃側へ tLv * 500 加算（防御側資金は減らない）
        const bankReward = tLv * 500;
        island.money = Math.min(settings.maxMoney, island.money + bankReward);
        if (bankReward > 0) {
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "missileBankReward",
              island: name,
              amount: bankReward,
            },
            id,
          );
        }
      }

      if (tL === Island.lands.Oil || (tL >= 101 && tL <= 116)) {
        tLand[tx][ty] = {
          kind: Island.lands.Sea,
          value: 0,
          nation: nextNation,
        };
        if (!skipPostHitLog) {
          emitDetailLog({
            v: 1,
            kind: "missile.hit",
            target: tIsland.name,
            point,
            targetPoint,
            comId: kind,
            landKind: tL,
            landValue: tLv,
            ...(targetOwnerName ? { landOwner: targetOwnerName } : {}),
          });
        }
      } else if (
        (tL === Island.lands.Sea && tLv >= 10) ||
        (tL === Island.lands.Breakwater && tLv >= 1)
      ) {
        tLand[tx][ty] = {
          kind: Island.lands.Sea,
          value: 1,
          nation: nextNation,
        };
        if (!skipPostHitLog) {
          emitDetailLog({
            v: 1,
            kind: "missile.hit",
            target: tIsland.name,
            point,
            targetPoint,
            comId: kind,
            landKind: tL,
            landValue: tLv,
          });
        }
      } else if (kind === Commands.bioMissile.id) {
        if (tL === Island.lands.Osen) {
          tLand[tx][ty] = {
            kind: Island.lands.Osen,
            value: Math.min(10, tLv + 1),
            nation: nextNation,
          };
        } else {
          tLand[tx][ty] = {
            kind: Island.lands.Osen,
            value: 1,
            nation: nextNation,
          };
        }
        if (!skipPostHitLog) {
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "bioMissileHit",
              island: tIsland.name,
              point: targetPoint,
              landKind: tL,
              landValue: tLv,
            },
            id,
            target,
          );
        }
      } else {
        tLand[tx][ty] = {
          kind: Island.lands.Waste,
          value: 1,
          nation: nextNation,
        };
        if (!skipPostHitLog) {
          emitDetailLog({
            v: 1,
            kind: "missile.hit",
            target: tIsland.name,
            point,
            targetPoint,
            comId: kind,
            landKind: tL,
            landValue: tLv,
          });
        }
      }
    }
    if (!specialSpp) {
      count++;
    }
  }

  if (flag === 0) {
    ctx.logEvent(
      {
        v: 1,
        kind: "missile.noBase",
        island: name,
        comId: kind,
      },
      id,
    );
    return 0;
  }

  island.missileA += msCt;
  emitSummaryLog();

  // 難民判定
  if (boat > 0 && id !== target && !isStealth) {
    distributeRefugees(ctx, island, boat, rpx, rpy, true);
  }

  // Perl hako-turn.cgi:3198-3200: 海獣掃討艇によるSPP ($HcomSpecialSPP) は afMissile を設定せずターン非消費 (return 0)
  if (specialSpp) {
    return 0;
  }

  // ST / NCM はターン消費 (return 1)、それ以外は afMissile = 2 かつ return 0
  if (kind === Commands.missileST.id || kind === Commands.missileNCM.id) {
    if (kind === Commands.missileNCM.id && !ncmFired) {
      ctx.logEvent(
        {
          v: 1,
          kind: "missile.noBase",
          island: name,
          comId: kind,
        },
        id,
      );
      return 0;
    }
    return 1;
  }

  ctx.islandMemo[id].afMissile = 2;
  return 0;
}

// ミサイル系（classic 互換 + qhako 統一エンジンへディスパッチ）
export function executeMissileCommand(
  ctx: TurnContext,
  island: Island.Island,
  kind: number,
  target: number,
  x: number,
  y: number,
  initialArg: number,
  cost: number,
  rpx: number[],
  rpy: number[],
  cNo = 0,
): number {
  if (isQhakoRuleset()) {
    return executeQhakoMissileUnified(
      ctx,
      island,
      kind,
      target,
      x,
      y,
      initialArg,
      cost,
      rpx,
      rpy,
      cNo,
    );
  }

  // Classic ルールセット専用パス（既存 classic テスト互換を完全維持）
  const Commands = coms.coms;
  const id = island.id;
  const name = island.name;
  const turn = ctx.turn;
  const point: [number, number] = [x, y];
  const tIsland = ctx.getIsland(target);
  if (tIsland === undefined) {
    ctx.logEvent(
      {
        v: 1,
        kind: "command.cancel.noTargetPeople",
        island: name,
        comId: kind,
      },
      id,
    );
    return 0;
  }

  const isStealth = kind === Commands.missileST.id;
  const logMissileResult = (
    event: MissileEventPayload,
    stealth = isStealth,
  ): void => {
    ctx.logData.logMissileEvent({
      id,
      name,
      targetId: target,
      turn,
      stealth,
      event,
    });
  };

  let arg = initialArg === 0 ? 10000 : initialArg;
  let flag = 0;
  const tLand = tIsland.lands;
  const err = kind === Commands.missilePP.id ? 7 : 19;
  let boat = 0;
  let [bx, by, count] = [0, 0, 0];
  const totalPoints = settings.islandSize * settings.islandSize;

  while (arg > 0 && island.money >= cost) {
    while (count < totalPoints) {
      bx = rpx[count];
      by = rpy[count];
      if (
        island.lands[bx][by].kind === Island.lands.Base ||
        island.lands[bx][by].kind === Island.lands.Sbase
      ) {
        break;
      }
      count++;
    }
    if (count >= totalPoints) {
      break;
    }

    flag = 1;
    let level = expToLevel(island.lands[bx][by], ctx.warMode);
    const effectiveCost = Math.max(
      1,
      Math.floor(cost * getWeaponCostMultiplier(ctx.hako)),
    );

    while (level > 0 && arg > 0 && island.money > effectiveCost) {
      level--;
      arg--;
      island.money -= effectiveCost;

      const r = ctx.random(err);
      const { sx: tx, sy: ty } = stepHex(x, y, r);

      if (!inBounds(tx, ty)) {
        logMissileResult({
          v: 1,
          kind: "missile.outOfBounds",
          target: tIsland.name,
          point,
          comId: kind,
        });
        continue;
      }

      let tL = tLand[tx][ty].kind;
      const tLv = tLand[tx][ty].value;
      const targetPoint: [number, number] = [tx, ty];

      let defence = 0;
      if (
        tL !== Island.lands.Defence &&
        countAround(tLand, tx, ty, Island.lands.Defence, 19)
      ) {
        defence = 1;
      }

      if (defence === 1) {
        logMissileResult({
          v: 1,
          kind: "missile.caught",
          target: tIsland.name,
          point,
          targetPoint,
          comId: kind,
        });
        continue;
      }

      if (
        (tL === Island.lands.Sea && tLv === 0) ||
        ((tL === Island.lands.Sea ||
          tL === Island.lands.Sbase ||
          tL === Island.lands.Mountain) &&
          kind !== Commands.missileLD.id)
      ) {
        if (tL === Island.lands.Sbase) {
          tL = Island.lands.Sea;
        }
        logMissileResult({
          v: 1,
          kind: "missile.noDamage",
          target: tIsland.name,
          point,
          targetPoint,
          comId: kind,
          landKind: tL,
          landValue: tLv,
        });
        continue;
      }

      if (kind === Commands.missileLD.id) {
        if (tL === Island.lands.Mountain) {
          logMissileResult(
            {
              v: 1,
              kind: "missile.ldMountain",
              island: name,
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              landKind: tL,
              landValue: tLv,
            },
            false,
          );
          tLand[tx][ty] = { kind: Island.lands.Waste, value: 0 };
          continue;
        }
        if (tL === Island.lands.Sbase) {
          logMissileResult(
            {
              v: 1,
              kind: "missile.ldSbase",
              island: name,
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              landKind: tL,
              landValue: tLv,
            },
            false,
          );
        } else if (tL === Island.lands.Monster) {
          logMissileResult(
            {
              v: 1,
              kind: "missile.ldMonster",
              island: name,
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              monsterKind: monsterSpec(tLv).kind,
            },
            false,
          );
        } else if (tL === Island.lands.Sea) {
          logMissileResult(
            {
              v: 1,
              kind: "missile.ldSea",
              island: name,
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              landKind: tL,
              landValue: tLv,
            },
            false,
          );
        } else {
          logMissileResult(
            {
              v: 1,
              kind: "missile.ldLand",
              island: name,
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              landKind: tL,
              landValue: tLv,
            },
            false,
          );
        }

        if (tL === Island.lands.Town) {
          addBaseExp(
            island,
            bx,
            by,
            Math.floor(tLv / 20),
            ctx.warMode ?? ctx.hako,
          );
        }

        tLand[tx][ty] = { kind: Island.lands.Sea, value: 1 };
        tIsland.area--;
        if (
          tL === Island.lands.Oil ||
          tL === Island.lands.Sea ||
          tL === Island.lands.Sbase
        ) {
          tLand[tx][ty].value = 0;
        }
      } else {
        if (tL === Island.lands.Waste) {
          logMissileResult({
            v: 1,
            kind: "missile.waste",
            target: tIsland.name,
            point,
            targetPoint,
            comId: kind,
            landKind: tL,
            landValue: tLv,
          });
        } else if (tL === Island.lands.Monster) {
          const mSpec = monsterSpec(tLv);
          const special = settings.monsterSpecial[mSpec.kind];

          if (
            (special === 3 && ctx.turn % 2 === 1) ||
            (special === 4 && ctx.turn % 2 === 0)
          ) {
            logMissileResult({
              v: 1,
              kind: "missile.monsterHard",
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              monsterKind: mSpec.kind,
            });
            continue;
          }
          if (mSpec.hp <= 1) {
            const gainedExp = settings.monsterExp[mSpec.kind] ?? 0;
            addBaseExp(island, bx, by, gainedExp, ctx.warMode ?? ctx.hako);
            logMissileResult({
              v: 1,
              kind: "missile.monsterKill",
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              monsterKind: mSpec.kind,
            });

            const value = settings.monsterValue[mSpec.kind] ?? 0;
            if (value > 0) {
              tIsland.money = Math.min(
                settings.maxMoney,
                tIsland.money + value,
              );
              ctx.addPrizeMoney?.(tIsland.id, value);
              ctx.logEvent(
                {
                  v: 1,
                  kind: "missile.monsterMoney",
                  monsterKind: mSpec.kind,
                  amount: value,
                },
                tIsland.id,
              );
            }

            const parsed = addMonsterPrize(
              parsePrize(island.prize),
              mSpec.kind,
            );
            island.prize = formatPrize(parsed);
            if (kind !== Commands.missileST.id) {
              ctx.recordMonsterKill?.(id, target, mSpec.kind);
            }
          } else {
            logMissileResult({
              v: 1,
              kind: "missile.monsterDamage",
              target: tIsland.name,
              point,
              targetPoint,
              comId: kind,
              monsterKind: mSpec.kind,
            });
            tLand[tx][ty].value--;
            continue;
          }
        } else {
          logMissileResult({
            v: 1,
            kind: "missile.hit",
            target: tIsland.name,
            point,
            targetPoint,
            comId: kind,
            landKind: tL,
            landValue: tLv,
          });
        }

        if (tL === Island.lands.Town) {
          if (
            island.lands[bx][by].kind === Island.lands.Base ||
            island.lands[bx][by].kind === Island.lands.Sbase
          ) {
            addBaseExp(
              island,
              bx,
              by,
              Math.floor(tLv / 20),
              ctx.warMode ?? ctx.hako,
            );
            boat += tLv;
          }
        }

        tLand[tx][ty] = { kind: Island.lands.Waste, value: 1 };
        if (tL === Island.lands.Oil) {
          tLand[tx][ty] = { kind: Island.lands.Sea, value: 0 };
        }
      }
    }
    count++;
  }

  if (flag === 0) {
    ctx.logEvent(
      {
        v: 1,
        kind: "missile.noBase",
        island: name,
        comId: kind,
      },
      id,
    );
    return 0;
  }

  if (boat > 0 && id !== target && kind !== Commands.missileST.id) {
    distributeRefugees(ctx, island, boat, rpx, rpy, false);
  }

  return 1;
}
