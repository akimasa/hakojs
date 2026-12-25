import coms from "../coms";
import { isUnderUnProtection } from "../gameMode";
import {
  countAround,
  encodeMonsterValue,
  encodeShipValue,
  inBounds,
  isUnderseaCityOrFarm,
  landLogFields,
  monsterSpec,
  replaceLandPreservingNation,
  resolveShipOwnerName,
  SEA_CHECK_TABLE,
  shipSpec,
  stepHex,
} from "../hex";
import * as Island from "../Island";
import settings, { isDisasterHalvingTurn } from "../settings";
import { createIslandMemo, type TurnContext } from "./context";
import {
  executeQhakoMissileUnified,
  isSss1ActiveTurn,
  isSss2ActiveTurn,
} from "./missile";
import { MONSTER_DESTROY } from "./qhakoMonsters";
import { getTurnStart } from "./turnStart";

// Perl init-game.cgi:924 特殊命令（海獣掃討艇用SPP）
export const COM_SPECIAL_SPP = 200;
// Perl init-game.cgi:276 海賊船自然出現率 ($HdisPirate = 20)
export const DIS_PIRATE = 20;

export type QhakoShipIslandExt = Island.Island & {
  monsship?: number;
  shipMoveM?: number;
  shipMoveMt?: number;
  shipMoveMid?: number;
  shipMoveT?: number;
  shipMoveTt?: number;
  shipMoveTid?: number;
  piratesend?: number;
  ghost?: number;
  wingdragon?: number;
  icefloe?: number;
  couplerock?: number;
};

export interface ShipMeta {
  kind: Island.lands;
  hp: number;
  kai: number; // HshipKAI (自動回復)
  sp: number; // HshipSP (速力: 0=普通, 1=速い, 2=超速い)
  matk: number; // HshipMATK (対怪攻撃力)
  satk: number; // HshipSATK (対艦攻撃力)
  ex: number; // HshipEX (経験値)
  moneyCost: number; // HshipMoney (維持費)
  foodCost: number; // HshipFood (維持食料)
  sellPrice: number; // HshipSell (売却額)
  playerBuildable: boolean;
}

// Perl init-game.cgi:603-625 準拠の艦船スペック
export const SHIP_SPECS: readonly ShipMeta[] = [
  {
    kind: Island.lands.Pirate,
    hp: 3,
    kai: 0,
    sp: 1,
    matk: 1,
    satk: 1,
    ex: 10,
    moneyCost: 0,
    foodCost: 0,
    sellPrice: 2000,
    playerBuildable: false,
  },
  {
    kind: Island.lands.MonsShip,
    hp: 2,
    kai: 0,
    sp: 0,
    matk: 0,
    satk: 0,
    ex: 5,
    moneyCost: 50,
    foodCost: 0,
    sellPrice: 800,
    playerBuildable: true,
  },
  {
    kind: Island.lands.AegisShip,
    hp: 4,
    kai: 0,
    sp: 1,
    matk: 1,
    satk: 1,
    ex: 12,
    moneyCost: 50,
    foodCost: 0,
    sellPrice: 1500,
    playerBuildable: true,
  },
  {
    kind: Island.lands.ProbeShip,
    hp: 2,
    kai: 0,
    sp: 1,
    matk: 0,
    satk: 0,
    ex: 4,
    moneyCost: 100,
    foodCost: 100,
    sellPrice: 600,
    playerBuildable: true,
  },
  {
    kind: Island.lands.GhostShip,
    hp: 1,
    kai: 0,
    sp: 2,
    matk: 0,
    satk: 0,
    ex: 20,
    moneyCost: 0,
    foodCost: 0,
    sellPrice: 1000,
    playerBuildable: false,
  },
  {
    kind: Island.lands.TreasureS,
    hp: 1,
    kai: 0,
    sp: 2,
    matk: 0,
    satk: 0,
    ex: 30,
    moneyCost: 0,
    foodCost: 0,
    sellPrice: 9999,
    playerBuildable: false,
  },
  {
    kind: Island.lands.FishSShip,
    hp: 1,
    kai: 0,
    sp: 0,
    matk: 0,
    satk: 0,
    ex: 2,
    moneyCost: 0,
    foodCost: 0,
    sellPrice: 300,
    playerBuildable: true,
  },
  {
    kind: Island.lands.FishMShip,
    hp: 2,
    kai: 0,
    sp: 0,
    matk: 0,
    satk: 0,
    ex: 4,
    moneyCost: 0,
    foodCost: 0,
    sellPrice: 700,
    playerBuildable: true,
  },
  {
    kind: Island.lands.FishLShip,
    hp: 3,
    kai: 0,
    sp: 0,
    matk: 0,
    satk: 0,
    ex: 6,
    moneyCost: 0,
    foodCost: 0,
    sellPrice: 1200,
    playerBuildable: true,
  },
  {
    kind: Island.lands.WingDragon,
    hp: 4,
    kai: 1,
    sp: 2,
    matk: 1,
    satk: 0,
    ex: 60,
    moneyCost: 0,
    foodCost: 0,
    sellPrice: 1000,
    playerBuildable: false,
  },
  {
    kind: Island.lands.IceFloe,
    hp: 1,
    kai: 0,
    sp: 0,
    matk: 0,
    satk: 0,
    ex: 10,
    moneyCost: 0,
    foodCost: 0,
    sellPrice: 2000,
    playerBuildable: false,
  },
  {
    kind: Island.lands.CoupleRock,
    hp: 2,
    kai: 0,
    sp: 0,
    matk: 0,
    satk: 0,
    ex: 10,
    moneyCost: 0,
    foodCost: 0,
    sellPrice: 2000,
    playerBuildable: false,
  },
  {
    kind: Island.lands.Titanic,
    hp: 2,
    kai: 0,
    sp: 0,
    matk: 0,
    satk: 0,
    ex: 5,
    moneyCost: 0,
    foodCost: 0,
    sellPrice: 1200,
    playerBuildable: true,
  },
  {
    kind: Island.lands.BalloonS,
    hp: 6,
    kai: 0,
    sp: 1,
    matk: 0,
    satk: 0,
    ex: 5,
    moneyCost: 0,
    foodCost: 0,
    sellPrice: 1000,
    playerBuildable: false,
  },
];

export function getShipMeta(kind: Island.lands): ShipMeta | undefined {
  return SHIP_SPECS.find((s) => s.kind === kind);
}

export function isShipKind(kind: Island.lands): boolean {
  return kind >= 101 && kind <= 116;
}

function isSeaCellForShip(kind: Island.lands): boolean {
  return (SEA_CHECK_TABLE[kind] ?? 0) === 1;
}

function isCivilianShip(kind: Island.lands): boolean {
  return (
    kind === Island.lands.FishSShip ||
    kind === Island.lands.FishMShip ||
    kind === Island.lands.FishLShip ||
    kind === Island.lands.Titanic
  );
}

function isFishingShip(kind: Island.lands): boolean {
  return (
    kind === Island.lands.FishSShip ||
    kind === Island.lands.FishMShip ||
    kind === Island.lands.FishLShip
  );
}

/**
 * Perl hako-turn.cgi:9399-9410 ($island->{'fishShip'}) 準拠:
 * 海賊船出現率補正に加算される 7 艦種（漁船3種・豪華客船・掃討艇・イージス艦・海底探査船）。
 */
export function isPirateRateShip(kind: Island.lands): boolean {
  return (
    isFishingShip(kind) ||
    kind === Island.lands.Titanic ||
    kind === Island.lands.MonsShip ||
    kind === Island.lands.AegisShip ||
    kind === Island.lands.ProbeShip
  );
}

function isSeaMonsterKind(mKind: number): boolean {
  return (
    mKind === 9 || mKind === 21 || mKind === 25 || (mKind >= 32 && mKind <= 35)
  );
}

/**
 * Perl hako-turn.cgi:6221-6222 準拠: 幽霊船セルを生成（初期HP=1, order=0, owner=0）
 */
export function createGhostShipCell(
  underKind: Island.lands = Island.lands.Sea,
  underValue = 0,
): Island.Land {
  const ghostHp = getShipMeta(Island.lands.GhostShip)?.hp ?? 1;
  return {
    kind: Island.lands.GhostShip,
    value: encodeShipValue(0, ghostHp, 0),
    kind2: underKind,
    value2: underValue,
  };
}

/**
 * Perl hako-turn.cgi:9410-9415 準拠: 自島の海獣掃討艇(order=0)によるSPP発射可能数を集計
 */
export function countMonsShipPool(island: Island.Island): number {
  const size = settings.islandSize;
  let pool = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cell = island.lands[x][y];
      if (cell.kind === Island.lands.MonsShip) {
        const spec = shipSpec(cell.value);
        if (spec.order === 0 && spec.ownerId === island.id) {
          pool += 5;
        }
      }
    }
  }
  return pool;
}

/**
 * Perl hako-turn.cgi:9410-9422, 9483-9486 準拠:
 * 海獣掃討艇の発射プールを集計し、他所属海賊船・海獣に対し $HcomSpecialSPP(200) を先頭へ自動挿入する
 * 制裁9 (船の強制退避) を受けた島では船を数えず、海獣だけを対象にする (L9387-9397)。
 */
export function enqueueSpecialSppCommands(
  island: Island.Island,
  shipsUncounted = false,
): number {
  const ext = island as QhakoShipIslandExt;
  const size = settings.islandSize;
  let monsship = 0;
  let inserted = 0;

  // Perl hako-main.cgi:454-474 (slideBack): ターン処理中の自動挿入では commandMax 切り詰めを行わず、
  // ターン終了時の正規化/保存時のみ切り詰める（ターン非消費命令で後続ユーザー命令を消失させない）
  const slideBackFront = (x: number, y: number): void => {
    island.commands.unshift({
      kind: COM_SPECIAL_SPP,
      target: island.id,
      x,
      y,
      arg: 5,
    });
    inserted++;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cell = island.lands[x][y];
      if (shipsUncounted && isShipKind(cell.kind)) continue;
      if (cell.kind === Island.lands.MonsShip) {
        const spec = shipSpec(cell.value);
        if (spec.order === 0 && spec.ownerId === island.id) {
          monsship += 5;
        }
      } else if (cell.kind === Island.lands.Pirate) {
        const spec = shipSpec(cell.value);
        if (spec.ownerId !== island.id) {
          slideBackFront(x, y);
        }
      } else if (cell.kind === Island.lands.Monster) {
        const mSpec = monsterSpec(cell.value);
        if (isSeaMonsterKind(mSpec.kind)) {
          slideBackFront(x, y);
        }
      }
    }
  }

  ext.monsship = monsship;
  return inserted;
}

/**
 * Perl hako-turn.cgi:857-865, 2274-2286, 3198-3200 準拠:
 * 海獣掃討艇用特殊命令 ($HcomSpecialSPP = 200) を $HcomMissileSPP として統一ミサイル処理へ委譲（ターン非消費: return 0）
 */
export function executeSpecialSppCommand(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
  rpx: number[] = [],
  rpy: number[] = [],
  cNo = 0,
): number {
  const ext = island as QhakoShipIslandExt;
  if (ext.monsship === undefined) {
    ext.monsship = countMonsShipPool(island);
  }
  // Perl hako-turn.cgi:859: 国連保護中（evil == 0 含む）または海獣掃討艇不在時はカット
  const underUnProtection =
    (settings.unProtectionTurns > 0 &&
      island.turnsu + island.evil < settings.unProtectionTurns) ||
    island.evil === 0;
  if (underUnProtection || ext.monsship < 1) {
    return 0;
  }

  const maxCoord = Math.max(0, settings.islandSize - 1);
  const x = Math.max(0, Math.min(maxCoord, Math.trunc(command.x || 0)));
  const y = Math.max(0, Math.min(maxCoord, Math.trunc(command.y || 0)));
  const target = command.target > 0 ? command.target : island.id;
  const sppDef = coms.coms.missileSPP;
  const sppCost = coms.getEffectiveCommandCost(sppDef, ctx.warMode);

  // Perl hako-turn.cgi:945-950: 事前資金チェック (< cost で中止ログ + return 0)
  if (sppCost > 0 && island.money < sppCost) {
    ctx.logEvent(
      {
        v: 1,
        kind: "command.cancel.noMoney",
        island: island.name,
        comId: sppDef.id,
      },
      island.id,
    );
    return 0;
  }

  // rpx/rpy 未指定時でも Warp 解決等で安全に参照できるようフォールバック配列を用意
  const totalPoints = settings.islandSize * settings.islandSize;
  let safeRpx = rpx;
  let safeRpy = rpy;
  if (rpx.length < totalPoints || rpy.length < totalPoints) {
    safeRpx = [];
    safeRpy = [];
    for (let cx = 0; cx < settings.islandSize; cx++) {
      for (let cy = 0; cy < settings.islandSize; cy++) {
        safeRpx.push(cx);
        safeRpy.push(cy);
      }
    }
  }

  return executeQhakoMissileUnified(
    ctx,
    island,
    sppDef.id,
    target,
    x,
    y,
    command.arg,
    sppCost,
    safeRpx,
    safeRpy,
    cNo,
    { specialSpp: true },
  );
}

/**
 * Perl hako-turn.cgi:7258-7311 shipAppear 準拠: 4辺外周の海から出現座標を決定
 */
export function shipAppear(
  lands: Island.Land[][],
  direction: number,
): { sx: number; sy: number } {
  const max = settings.islandSize - 1;
  if (direction === 0) {
    // 右上 -> 右下
    const sx = max;
    let sy = max;
    for (let i = 0; i <= max; i++) {
      if (isSeaCellForShip(lands[sx][i].kind)) {
        sy = i;
        break;
      }
    }
    return { sx, sy };
  }
  if (direction === 1) {
    // 右下 -> 左下
    let sx = max;
    const sy = max;
    for (let i = max; i >= 0; i--) {
      if (isSeaCellForShip(lands[i][sy].kind)) {
        sx = i;
        break;
      }
    }
    return { sx, sy };
  }
  if (direction === 2) {
    // 左下 -> 左上
    const sx = 0;
    let sy = max;
    for (let i = max; i >= 0; i--) {
      if (isSeaCellForShip(lands[sx][i].kind)) {
        sy = i;
        break;
      }
    }
    return { sx, sy };
  }
  // 左上 -> 右上
  let sx = max;
  const sy = 0;
  for (let i = 0; i <= max; i++) {
    if (isSeaCellForShip(lands[i][sy].kind)) {
      sx = i;
      break;
    }
  }
  return { sx, sy };
}

/**
 * Perl hako-turn.cgi:7314-7402 shipEvacuation 準拠: 最寄り外周へ向けた撤退方向候補を返す
 */
export function shipEvacuation(
  sx: number,
  sy: number,
  random: (n: number) => number,
): number[] {
  const size = settings.islandSize;
  const center = Math.floor(size / 2) - 1;
  const dirs: number[] = [];

  if (sx <= center && sy <= center) {
    // 左上
    if (sx >= sy) {
      dirs.push(1, 6);
      if (sx === sy) {
        dirs.push(5);
        if (sy % 2 === 1) dirs.push(4);
      }
    } else {
      dirs.push(5);
      if (sy % 2 === 1) dirs.push(4, 6);
    }
  } else if (sx > center && sy <= center) {
    // 右上
    const rx = size - sx - 1;
    if (rx >= sy) {
      dirs.push(1, 6);
      if (rx === sy) {
        dirs.push(2);
        if (sy % 2 === 0) dirs.push(3);
      }
    } else {
      dirs.push(2);
      if (sy % 2 === 0) dirs.push(1, 3);
    }
  } else if (sx <= center && sy > center) {
    // 左下
    const ry = size - sy - 1;
    if (sx >= ry) {
      dirs.push(3, 4);
      if (sx === ry) {
        dirs.push(5);
        if (ry % 2 === 0) dirs.push(6);
      }
    } else {
      dirs.push(5);
      if (ry % 2 === 0) dirs.push(4, 6);
    }
  } else {
    // 右下
    const rx = size - sx - 1;
    const ry = size - sy - 1;
    if (rx >= ry) {
      dirs.push(3, 4);
      if (rx === ry) {
        dirs.push(2);
        if (ry % 2 === 1) dirs.push(1);
      }
    } else {
      dirs.push(2);
      if (ry % 2 === 1) dirs.push(1, 3);
    }
  }

  // Fisher-Yates シャッフル
  for (let i = dirs.length - 1; i > 0; i--) {
    const j = random(i + 1);
    const tmp = dirs[i];
    dirs[i] = dirs[j];
    dirs[j] = tmp;
  }
  return dirs;
}

/**
 * Perl hako-turn.cgi:10797-10808 shipComeBack 準拠: 母島の外周へ防御指令(order=2)で生還
 */
export function shipComeBack(
  ctx: TurnContext,
  ownerId: number,
  shipKind: Island.lands,
  lv: number,
): boolean {
  const home = ctx.getIsland(ownerId);
  if (!home) return false;
  const { sx, sy } = shipAppear(home.lands, ctx.random(4));
  const dst = home.lands[sx][sy];
  const under = extractShipUnderTerrain(dst);
  const spec = shipSpec(lv);
  home.lands[sx][sy] = {
    kind: shipKind,
    value: encodeShipValue(2, spec.hp, spec.ownerId),
    kind2: under.kind2,
    value2: under.value2,
    ...(dst.nation ? { nation: dst.nation } : {}),
  };
  ctx.logEvent(
    {
      v: 1,
      kind: "qhako.shipEvent",
      island: home.name,
      eventKey: "returned",
      shipKind,
      point: [sx, sy],
    },
    home.id,
  );
  return true;
}

/**
 * 艦船が移動・出現・帰還・転移する先 (dst) から、艦船セルの裏地形スロット (kind2/value2) に保存すべき地形を取り出す。
 * 海底都市・海底農場 (Sea + kind2=Town/Farm) は裏地形の Town/Farm と規模をそのまま保持する。
 */
export function extractShipUnderTerrain(dst: Island.Land): {
  kind2: Island.lands;
  value2: number;
} {
  if (isUnderseaCityOrFarm(dst) && dst.kind2 !== undefined) {
    return {
      kind2: dst.kind2,
      value2: dst.value2 ?? 0,
    };
  }
  return {
    kind2: dst.kind,
    value2: dst.value,
  };
}

export function restoreUnderTerrain(
  lands: Island.Land[][],
  x: number,
  y: number,
): void {
  const cell = lands[x][y];
  const k2 = cell.kind2 ?? Island.lands.Sea;
  const v2 = cell.value2 ?? 0;
  const restored: Island.Land =
    k2 === Island.lands.Town || k2 === Island.lands.Farm
      ? {
          kind: Island.lands.Sea,
          value: 0,
          kind2: k2,
          value2: v2,
        }
      : {
          kind: k2,
          value: v2,
        };
  if (cell.nation) {
    restored.nation = cell.nation;
  }
  lands[x][y] = restored;
}

/**
 * Perl hako-turn.cgi:9387-9396 (制裁9: 船を強制退避)
 * 選択した島にいる無所属以外の船 (ownerId > 0) を全て母島へ帰還させ、裏地形を復帰する。
 */
export function evacuateIslandShips(
  ctx: TurnContext,
  island: Island.Island,
): number {
  const size = settings.islandSize;
  const toEvacuate: Array<{
    x: number;
    y: number;
    kind: Island.lands;
    value: number;
    ownerId: number;
  }> = [];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cell = island.lands[x]?.[y];
      if (!cell || !isShipKind(cell.kind)) continue;
      const spec = shipSpec(cell.value);
      if (spec.ownerId > 0) {
        toEvacuate.push({
          x,
          y,
          kind: cell.kind,
          value: cell.value,
          ownerId: spec.ownerId,
        });
      }
    }
  }

  for (const ship of toEvacuate) {
    restoreUnderTerrain(island.lands, ship.x, ship.y);
  }
  for (const ship of toEvacuate) {
    shipComeBack(ctx, ship.ownerId, ship.kind, ship.value);
  }
  return toEvacuate.length;
}

function warpShipToTarget(
  ctx: TurnContext,
  island: Island.Island,
  destVal: number,
  shipKind: Island.lands,
  shipVal: number,
  rpx: number[],
  rpy: number[],
): "warped" | "aborted" | "no_space" {
  const targetIsland = ctx.getIsland(destVal);
  if (!targetIsland) return "aborted";
  // Perl hako-turn.cgi:10819: 相手島が途上国・国連保護（evil == 0 含む）のため中止
  if (isUnderUnProtection(targetIsland)) return "aborted";

  const size = settings.islandSize;
  const totalPoints = size * size;
  let wx = -1;
  let wy = -1;
  let foundDevice = false;

  // Perl hako-turn.cgi:10825-10871: ランダム順 (rpx/rpy) で Warp / WarpR を探索
  for (let count = 0; count < totalPoints; count++) {
    const rx = rpx[count];
    const ry = rpy[count];
    const dev = targetIsland.lands[rx][ry];
    if (dev.kind === Island.lands.Warp || dev.kind === Island.lands.WarpR) {
      foundDevice = true;
      // 転移先装置 (WarpR) は value から開始、通常 Warp は 1 から開始 (i = j..6)
      const startDir = dev.kind === Island.lands.WarpR ? dev.value : 1;
      for (let i = startDir; i <= 6; i++) {
        if (i < 1) continue;
        const wp = stepHex(rx, ry, i);
        if (!inBounds(wp.sx, wp.sy)) continue;
        const wCell = targetIsland.lands[wp.sx][wp.sy];
        if (isSeaCellForShip(wCell.kind)) {
          wx = wp.sx;
          wy = wp.sy;
          break;
        }
      }
      // Perl hako-turn.cgi:10844-10845, 10869: 最初の装置周囲に適合マスが無ければ即転送失敗
      if (wx < 0) {
        return "no_space";
      }
      break;
    }
  }

  // Perl hako-turn.cgi:10872-10876: 相手島に転移装置が1つも無い場合はランダム座標へ強制ワープ
  if (!foundDevice) {
    wx = ctx.random(size);
    wy = ctx.random(size);
  }

  const wCell = targetIsland.lands[wx][wy];
  const under = extractShipUnderTerrain(wCell);
  targetIsland.lands[wx][wy] = {
    kind: shipKind,
    value: shipVal,
    kind2: under.kind2,
    value2: under.value2,
    ...(wCell.nation ? { nation: wCell.nation } : {}),
  };
  const warpedOwnerName = resolveShipOwnerName(
    shipKind,
    shipVal,
    (oid) => ctx.getIsland(oid)?.name,
  );
  ctx.logEvent(
    {
      v: 1,
      kind: "qhako.shipEvent",
      island: island.name,
      target: targetIsland.name,
      eventKey: "warped",
      shipKind,
      point: [wx, wy],
      ...(warpedOwnerName ? { landOwner: warpedOwnerName } : {}),
    },
    island.id,
    targetIsland.id,
  );
  return "warped";
}

export function executeShipCommand(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
  cost: number,
): number | null {
  const Commands = coms.coms;
  const { kind, x, y, arg } = command;

  // 特殊命令: 海獣掃討艇用SPP ($HcomSpecialSPP = 200)
  if (kind === COM_SPECIAL_SPP) {
    return executeSpecialSppCommand(ctx, island, command);
  }

  if (!inBounds(x, y)) return 0;
  const cell = island.lands[x][y];

  // 造船 (Perl hako-turn.cgi:1725-1775: 周囲2ヘクスに港、初期HP=1/防御指令、追加資源消費なし)
  if (kind === Commands.shipBuild.id) {
    // Perl hako-turn.cgi:1728: 周囲2マスに港がない場合はログを出さずサイレント中止
    if (countAround(island.lands, x, y, Island.lands.Port, 19) === 0) {
      return 0;
    }

    let targetKind: Island.lands | null = null;
    let underKind = cell.kind;
    let underValue = cell.value;
    let nextValue: number;

    if (cell.kind === Island.lands.Sea && cell.value > 0) {
      // Perl hako-turn.cgi:1731-1737: 浅瀬(Sea lv>0)のみ造船可（油田は禁止）、下地は一律 Sea(1)
      targetKind = Island.lands.FishSShip;
      nextValue = encodeShipValue(2, 1, island.id);
      underKind = Island.lands.Sea;
      underValue = 1;
    } else if (
      cell.kind === Island.lands.FishSShip ||
      cell.kind === Island.lands.FishMShip
    ) {
      const curSpec = shipSpec(cell.value);
      if (curSpec.ownerId !== island.id) return 0;
      underKind = cell.kind2 ?? Island.lands.Sea;
      underValue = cell.value2 ?? 1;
      if (cell.kind === Island.lands.FishSShip) {
        targetKind =
          arg === 1
            ? Island.lands.ProbeShip
            : arg === 2
              ? Island.lands.MonsShip
              : Island.lands.FishMShip;
      } else {
        targetKind =
          arg === 1
            ? Island.lands.Titanic
            : arg === 2
              ? Island.lands.AegisShip
              : Island.lands.FishLShip;
      }
      // Perl: アップグレード時は既存の landValue (指令・HP・所属) を引き継ぐ
      nextValue = cell.value;
    } else {
      // Perl hako-turn.cgi:1770-1772: 不適地形時はログを出さずサイレント中止
      return 0;
    }

    island.lands[x][y] = replaceLandPreservingNation(
      cell,
      targetKind,
      nextValue,
      { kind2: underKind, value2: underValue },
    );
    island.money -= cost;
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.shipEvent",
        island: island.name,
        eventKey: "built",
        shipKind: targetKind,
        point: [x, y],
      },
      island.id,
    );
    return 1;
  }

  // 艦船指令変更 (Perl hako-turn.cgi:3296-3320: 他島滞在中の自船も対象、コスト消費、機密ログ)
  if (kind === Commands.shipOrder.id) {
    // Perl hako-turn.cgi:3298-3299 準拠: ターゲット島が存在しない場合（target <= 0 含む）は自島フォールバックせず中止
    if (command.target <= 0) return 0;
    const tIsland = ctx.getIsland(command.target);
    if (!tIsland) return 0;
    const tCell = tIsland.lands[x][y];
    if (!isShipKind(tCell.kind)) return 0;
    const spec = shipSpec(tCell.value);
    if (spec.ownerId !== island.id) return 0;

    // Perl hako-turn.cgi:3311-3315 準拠: arg < 0 -> 0, arg >= 4 -> 4
    const nextOrder = arg < 0 ? 0 : arg >= 4 ? 4 : Math.trunc(arg);
    if (spec.order === nextOrder) return 0;

    tCell.value = encodeShipValue(nextOrder, spec.hp, spec.ownerId);
    island.money -= cost;
    const orderOwnerName = resolveShipOwnerName(
      tCell.kind,
      tCell.value,
      (oid) => ctx.getIsland(oid)?.name,
    );
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.shipEvent",
        island: tIsland.name,
        eventKey: "orderChanged",
        shipKind: tCell.kind,
        point: [x, y],
        order: nextOrder,
        ...(orderOwnerName ? { landOwner: orderOwnerName } : {}),
      },
      island.id,
      undefined,
      "secret",
    );
    return 0;
  }

  // 船全体移動 ($HcomShipM, ID=82): Perl hako-turn.cgi:3263-3295 準拠の方向移動指定（ターン消費）
  if (kind === Commands.shipOrderAll.id) {
    // Perl hako-turn.cgi:3265-3266 準拠: ターゲット島が存在しない場合（target <= 0 含む）は中止
    if (command.target <= 0) return 0;
    const targetId = command.target;
    const tIsland = ctx.getIsland(targetId);
    if (!tIsland) return 0;
    const dir = arg < 1 ? 1 : arg >= 7 ? 6 : Math.trunc(arg);
    const tExt = tIsland as QhakoShipIslandExt;
    if (island.id === targetId) {
      tExt.shipMoveM = dir;
      tExt.shipMoveMt = targetId;
      tExt.shipMoveMid = island.id;
    } else {
      tExt.shipMoveT = dir;
      tExt.shipMoveTt = targetId;
      tExt.shipMoveTid = island.id;
    }
    island.money -= cost;
    // Perl hako-turn.cgi:3285, 8359-8363 (logManipulateS):
    // 実行側へ secret ログ、対象島へ発信元・移動方向を伏せた late ログを出力
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "shipMove",
        island: island.name,
        target: tIsland.name,
      },
      island.id,
      tIsland.id,
      "secret",
    );
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "shipMove",
        island: "",
        target: tIsland.name,
      },
      tIsland.id,
      undefined,
      "late",
    );
    return 1;
  }

  // 艦船売却 (Perl hako-turn.cgi:3321-3332)
  if (kind === Commands.shipSell.id) {
    if (!isShipKind(cell.kind)) return 0;
    const spec = shipSpec(cell.value);
    if (spec.ownerId !== island.id) return 0;
    const soldKind = cell.kind;
    const sellPrice = getShipMeta(soldKind)?.sellPrice ?? 500;
    restoreUnderTerrain(island.lands, x, y);
    island.money += sellPrice;
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.shipEvent",
        island: island.name,
        eventKey: "sold",
        shipKind: soldKind,
        point: [x, y],
      },
      island.id,
    );
    return 0;
  }

  return null;
}

/**
 * 艦船1ステップ分の行動・移動 (Perl hako-turn.cgi:10461-10794 shipAction 準拠)
 * 戻り値: 新座標 { nx, ny }、消滅・撤退・転移した場合は null
 */
function runShipActionStep(
  ctx: TurnContext,
  island: Island.Island,
  x: number,
  y: number,
  rpx: number[],
  rpy: number[],
): { nx: number; ny: number } | null {
  const lands = island.lands;
  const size = settings.islandSize;
  const cell = lands[x][y];
  const shipKind = cell.kind;
  const meta = getShipMeta(shipKind);
  if (!meta) return { nx: x, ny: y };

  const spec = shipSpec(cell.value);
  const { order, ownerId } = spec;
  const ext = island as QhakoShipIslandExt;

  // 1. 攻撃指令 (order === 4) — Perl hako-turn.cgi:10476-10510 準拠（海獣掃討艇は $HcomSpecialSPP で攻撃）
  if (order === 4) {
    const matk = meta.matk;
    if (matk + meta.satk < 1) {
      return { nx: x, ny: y };
    }
    if (matk > 0) {
      for (let d = 1; d <= 6; d++) {
        const pt = stepHex(x, y, d);
        if (!inBounds(pt.sx, pt.sy)) continue;
        const target = lands[pt.sx][pt.sy];
        if (target.kind === Island.lands.Monster) {
          const mSpec = monsterSpec(target.value);
          const mSpecial = settings.monsterSpecial[mSpec.kind] ?? 0;
          // 硬化中チェック
          if (
            (mSpecial === 3 && ctx.turn % 2 === 1) ||
            (mSpecial === 4 && ctx.turn % 2 === 0) ||
            (mSpecial === 5 && ctx.random(4) !== 0)
          ) {
            continue;
          }
          const nextHp = mSpec.hp - matk;
          if (nextHp > 0) {
            lands[pt.sx][pt.sy].value = encodeMonsterValue(mSpec.kind, nextHp);
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.shipEvent",
                island: island.name,
                eventKey: "monsterHit",
                shipKind,
                point: [pt.sx, pt.sy],
                monsterKind: mSpec.kind,
              },
              island.id,
            );
          } else {
            // Perl hako-turn.cgi:10504-10508: 対怪獣攻撃による消滅は討伐賞ビットを付与せずログ出力のみ
            // 跡地は $HmonsterDestroy[$mKind] を参照（デビルいのら mKind===10 は Osen）
            const destroyKind =
              MONSTER_DESTROY[mSpec.kind] ?? Island.lands.Waste;
            lands[pt.sx][pt.sy] = replaceLandPreservingNation(
              lands[pt.sx][pt.sy],
              destroyKind,
              0,
            );
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.shipEvent",
                island: island.name,
                eventKey: "monsterKilled",
                shipKind,
                point: [pt.sx, pt.sy],
                monsterKind: mSpec.kind,
              },
              island.id,
            );
          }
          break;
        }
      }
    }
  }

  // 2. 海賊船の隣接民間船襲撃 (乗っ取り / 沈没 / 1/20幽霊船化)
  if (shipKind === Island.lands.Pirate) {
    for (let d = 1; d <= 6; d++) {
      const pt = stepHex(x, y, d);
      if (!inBounds(pt.sx, pt.sy)) continue;
      const adj = lands[pt.sx][pt.sy];
      if (isCivilianShip(adj.kind)) {
        const adjSpec = shipSpec(adj.value);
        if (adjSpec.ownerId === ownerId) continue;
        const victimKind = adj.kind;
        if (ownerId > 0) {
          // 擬装海賊船: 乗っ取り (order=2, hp=1, ownerId) (Perl hako-turn.cgi:10569-10570)
          adj.value = encodeShipValue(2, 1, ownerId);
          const hijackerIsland = ctx.getIsland(ownerId);
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.shipEvent",
              island: island.name,
              ...(hijackerIsland ? { target: hijackerIsland.name } : {}),
              eventKey: "pirateHijack",
              shipKind: victimKind,
              point: [pt.sx, pt.sy],
            },
            island.id,
          );
        } else {
          // 無所属海賊船: 沈没（1/20 で幽霊船化）(Perl hako-turn.cgi:10572-10580)
          if (ctx.random(20) === 0) {
            lands[pt.sx][pt.sy] = {
              ...createGhostShipCell(
                adj.kind2 ?? Island.lands.Sea,
                adj.value2 ?? 0,
              ),
              ...(adj.nation ? { nation: adj.nation } : {}),
            };
          } else {
            // Perl hako-turn.cgi:10578-10579: 裏地形はターン末に戻る
            lands[pt.sx][pt.sy] = replaceLandPreservingNation(
              adj,
              Island.lands.Sea,
              0,
            );
          }
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.shipEvent",
              island: island.name,
              eventKey: "pirateSink",
              shipKind: victimKind,
              point: [pt.sx, pt.sy],
            },
            island.id,
          );
        }
        break;
      }
    }
  } else if (
    shipKind === Island.lands.IceFloe &&
    getTurnStart(ctx, island).titanics > 0
  ) {
    // 3. 流氷の隣接豪華客船沈没 (Perl hako-turn.cgi:10585-10600)
    for (let d = 1; d <= 6; d++) {
      const pt = stepHex(x, y, d);
      if (!inBounds(pt.sx, pt.sy)) continue;
      const adj = lands[pt.sx][pt.sy];
      if (adj.kind === Island.lands.Titanic) {
        if (shipSpec(adj.value).ownerId === ownerId) continue;
        lands[pt.sx][pt.sy] = replaceLandPreservingNation(
          adj,
          Island.lands.Sea,
          0,
        );
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.shipEvent",
            island: island.name,
            eventKey: "icebergSink",
            shipKind: Island.lands.Titanic,
            point: [pt.sx, pt.sy],
          },
          island.id,
        );
        break;
      }
    }
  }

  // 4. 漁船(order=0: 特殊, 自島所属)の流氷・夫婦岩拿捕 (Perl hako-turn.cgi:10602-10618)
  if (order === 0 && isFishingShip(shipKind) && ownerId === island.id) {
    for (let d = 1; d <= 6; d++) {
      const pt = stepHex(x, y, d);
      if (!inBounds(pt.sx, pt.sy)) continue;
      const adj = lands[pt.sx][pt.sy];
      if (
        adj.kind === Island.lands.IceFloe ||
        adj.kind === Island.lands.CoupleRock
      ) {
        if (shipSpec(adj.value).ownerId === ownerId) continue;
        adj.value = encodeShipValue(2, 1, island.id);
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.shipEvent",
            island: island.name,
            eventKey: "captured",
            shipKind: adj.kind,
            point: [pt.sx, pt.sy],
          },
          island.id,
        );
        break;
      }
    }
  }

  // 5. 後方互換: 指令 8 (即時帰還)
  if (order === 8 && ownerId > 0 && ownerId !== island.id) {
    if (shipComeBack(ctx, ownerId, shipKind, cell.value)) {
      restoreUnderTerrain(lands, x, y);
      return null;
    }
  }

  // 6. 移動処理
  let sx = x;
  let sy = y;
  let canMove = false;

  if (order === 3) {
    // 撤退指令: 外周到達で母島外周へ生還、それ以外は外周へ移動
    if (x === 0 || x === size - 1 || y === 0 || y === size - 1) {
      const savedVal = cell.value;
      restoreUnderTerrain(lands, x, y);
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.shipEvent",
          island: island.name,
          eventKey: "evacuated",
          shipKind,
          point: [x, y],
        },
        island.id,
      );
      if (ownerId > 0) {
        shipComeBack(ctx, ownerId, shipKind, savedVal);
      }
      return null;
    }
    const evacDirs = shipEvacuation(x, y, (n) => ctx.random(n));
    for (const dir of evacDirs) {
      const pt = stepHex(x, y, dir);
      if (!inBounds(pt.sx, pt.sy)) continue;
      if (isSeaCellForShip(lands[pt.sx][pt.sy].kind)) {
        sx = pt.sx;
        sy = pt.sy;
        canMove = true;
        break;
      }
    }
  } else {
    // 通常移動 / 船操作による方向移動（Perl hako-turn.cgi:10647-10681: 3回試行）
    const allIslands = ctx.getAllIslands?.() ?? [];
    const randIsland =
      allIslands.length > 0
        ? allIslands[ctx.random(allIslands.length)]
        : undefined;

    for (let tries = 0; tries < 3; tries++) {
      let dir: number;
      if (
        ext.shipMoveMid === ownerId &&
        ext.shipMoveMt === island.id &&
        ext.shipMoveM
      ) {
        dir = ext.shipMoveM;
      } else if (
        ext.shipMoveTid === ownerId &&
        ext.shipMoveTt === island.id &&
        ext.shipMoveT
      ) {
        dir = ext.shipMoveT;
      } else {
        dir = ctx.random(6) + 1;
      }
      const pt = stepHex(x, y, dir);
      if (!inBounds(pt.sx, pt.sy)) {
        // 領海離脱対象（Perl hako-turn.cgi:10663-10676: 海賊船は piratesend へ予約し次フェイズで出現）
        const canLeave =
          (shipKind === Island.lands.Pirate &&
            Boolean(randIsland) &&
            randIsland?.id !== island.id) ||
          shipKind === Island.lands.WingDragon ||
          shipKind === Island.lands.IceFloe ||
          shipKind === Island.lands.BalloonS ||
          shipKind === Island.lands.CoupleRock;
        if (canLeave) {
          restoreUnderTerrain(lands, x, y);
          if (shipKind === Island.lands.Pirate && randIsland) {
            (randIsland as QhakoShipIslandExt).piratesend = ownerId;
          }
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.shipEvent",
              island: island.name,
              eventKey: "left",
              shipKind,
              point: [x, y],
            },
            island.id,
          );
          return null;
        }
        continue;
      }
      const dest = lands[pt.sx][pt.sy];
      if (isSeaCellForShip(dest.kind) || dest.kind === Island.lands.Warp) {
        sx = pt.sx;
        sy = pt.sy;
        canMove = true;
        break;
      }
    }
  }

  if (!canMove) {
    return { nx: x, ny: y };
  }

  const dest = lands[sx][sy];
  const destKind = dest.kind;
  const destVal = dest.value;
  let { kind2: nextUnderKind, value2: nextUnderVal } =
    extractShipUnderTerrain(dest);

  // 7. 移動先デストラップ消滅 (Perl hako-turn.cgi:10692-10703)
  if (
    destKind === Island.lands.Deathtrap ||
    (destKind === Island.lands.Oil && destVal === 6)
  ) {
    const trapShipOwnerName = resolveShipOwnerName(
      shipKind,
      cell.value,
      (oid) => ctx.getIsland(oid)?.name,
    );
    lands[sx][sy] = replaceLandPreservingNation(
      lands[sx][sy],
      Island.lands.Sea,
      0,
    );
    restoreUnderTerrain(lands, x, y);
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.shipEvent",
        island: island.name,
        eventKey: "deathtrapSunk",
        shipKind,
        point: [sx, sy],
        landKind: destKind,
        landValue: destVal,
        ...(trapShipOwnerName ? { landOwner: trapShipOwnerName } : {}),
      },
      island.id,
    );
    return null;
  }

  // 8. 移動先転移装置 (Perl hako-turn.cgi:10704-10720: 成否に関わらず先に logWarpMons を出力)
  if (destKind === Island.lands.Warp) {
    const warpShipOwnerName = resolveShipOwnerName(
      shipKind,
      cell.value,
      (oid) => ctx.getIsland(oid)?.name,
    );
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.shipEvent",
        island: island.name,
        eventKey: "warpEnter",
        shipKind,
        point: [sx, sy],
        ...(warpShipOwnerName ? { landOwner: warpShipOwnerName } : {}),
      },
      island.id,
    );
    const warpResult = warpShipToTarget(
      ctx,
      island,
      destVal,
      shipKind,
      cell.value,
      rpx,
      rpy,
    );
    if (warpResult === "no_space") {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "warpMonsterMiss",
          ...landLogFields(
            shipKind,
            cell.value,
            (oid) => ctx.getIsland(oid)?.name,
          ),
          island: island.name,
          point: [sx, sy],
        },
        island.id,
      );
    }
    restoreUnderTerrain(lands, x, y);
    return null;
  }

  // 9. 指令 0 (特殊) 移動先効果
  if (order === 0) {
    if (
      (shipKind === Island.lands.Pirate ||
        shipKind === Island.lands.GhostShip) &&
      ownerId !== island.id
    ) {
      // 海賊船・幽霊船による海底都市・海底農場・養殖場の略奪 (Perl hako-turn.cgi:10721-10745)
      // hakojs表現 (Sea + kind2=Town/Farm) と Perl表現 (Oil && lv>=10) および養殖場 (Sea && lv>=10) の全てに対応
      const isHakoUnderseaFarm =
        destKind === Island.lands.Sea &&
        dest.kind2 === Island.lands.Farm &&
        (dest.value2 ?? 0) > 0;
      const isHakoUnderseaCity =
        destKind === Island.lands.Sea &&
        dest.kind2 === Island.lands.Town &&
        (dest.value2 ?? 0) > 0;
      const isPerlUndersea = destKind === Island.lands.Oil && destVal >= 10;
      const isAquaculture = destKind === Island.lands.Sea && destVal >= 10;

      if (
        isHakoUnderseaFarm ||
        isHakoUnderseaCity ||
        isPerlUndersea ||
        isAquaculture
      ) {
        const plunderLv =
          isHakoUnderseaFarm || isHakoUnderseaCity
            ? (dest.value2 ?? 0)
            : destVal;
        const isUnderseaFarm =
          isHakoUnderseaFarm || (isPerlUndersea && destVal < 35);
        if (ownerId > 0) {
          const ownerIsl = ctx.getIsland(ownerId);
          if (ownerIsl) {
            const mult = isUnderseaFarm ? 80 : 20;
            ownerIsl.money += plunderLv * mult;
            ownerIsl.food += plunderLv * mult;
          }
        }
        const plunderLandKind =
          isHakoUnderseaFarm || isHakoUnderseaCity
            ? Island.lands.Oil
            : destKind;
        const plunderLandValue = isHakoUnderseaFarm
          ? 10
          : isHakoUnderseaCity
            ? 35
            : destVal;
        const plunderOwnerName = resolveShipOwnerName(
          shipKind,
          cell.value,
          (oid) => ctx.getIsland(oid)?.name,
        );
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.shipEvent",
            island: island.name,
            eventKey: "plundered",
            shipKind,
            point: [sx, sy],
            landKind: plunderLandKind,
            landValue: plunderLandValue,
            ...(plunderOwnerName ? { landOwner: plunderOwnerName } : {}),
          },
          island.id,
          ownerId > 0 ? ownerId : undefined,
        );
        // 養殖場は浅瀬(1)、海底都市・海底農場は海(0)に戻す
        nextUnderVal =
          isAquaculture && !isHakoUnderseaFarm && !isHakoUnderseaCity ? 1 : 0;
        nextUnderKind = Island.lands.Sea;
      }
    } else if (shipKind === Island.lands.ProbeShip) {
      // 海底探査船 (Perl hako-turn.cgi:10746-10770): 油田発見 / シーいのら / シーゴースト / 噴火
      const p = ctx.random(100);
      if (p < 3) {
        const underKind = cell.kind2 ?? Island.lands.Sea;
        const underVal = cell.value2 ?? 0;
        // 油田・海底都市・海底農場・養殖場は上書き保護
        const isProtectedUndersea =
          underKind === Island.lands.Oil ||
          underKind === Island.lands.Town ||
          underKind === Island.lands.Farm ||
          (underKind === Island.lands.Sea && underVal >= 10);
        if (!isProtectedUndersea) {
          cell.kind2 = Island.lands.Oil;
          cell.value2 = 0;
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.shipEvent",
              island: island.name,
              eventKey: "probeOilFound",
              shipKind,
              point: [x, y],
            },
            island.id,
          );
        }
      } else if (p === 81) {
        cell.kind2 = Island.lands.Monster;
        cell.value2 = encodeMonsterValue(9, 5); // シーいのら
        ctx.logEvent(
          {
            v: 1,
            kind: "disaster.monsterAppear",
            island: island.name,
            point: [x, y],
            landKind: Island.lands.Sea,
            landValue: 0,
            monsterKind: 9,
          },
          island.id,
        );
      } else if (p === 82) {
        cell.kind2 = Island.lands.Monster;
        cell.value2 = encodeMonsterValue(21, 5); // シーゴースト
        ctx.logEvent(
          {
            v: 1,
            kind: "disaster.monsterAppear",
            island: island.name,
            point: [x, y],
            landKind: Island.lands.Sea,
            landValue: 0,
            monsterKind: 21,
          },
          island.id,
        );
      } else if (p === 83) {
        // Perl hako-turn.cgi:10765-10770: 噴火(制裁8ロジックを利用し Phase 6 で実行)
        if (!ctx.islandMemo[island.id]) {
          ctx.islandMemo[island.id] = createIslandMemo();
        }
        ctx.islandMemo[island.id].pendingPunish = { kind: 8, x, y };
      }
    }
  }

  // 10. 移動実行（元地形復元＆移動先地形保存）
  const destNation = dest.nation;
  lands[sx][sy] = {
    kind: shipKind,
    value: cell.value,
    kind2: nextUnderKind,
    value2: nextUnderVal,
    ...(destNation ? { nation: destNation } : {}),
  };
  restoreUnderTerrain(lands, x, y);

  return { nx: sx, ny: sy };
}

export interface ProcessQhakoShipsOptions {
  /** processEachHex 内で既に自島滞在船の維持費を減算済みの場合 true */
  skipUpkeep?: boolean;
  /** doIslandProcess (disasters.ts) 側で艦船出現判定を行う場合 true */
  skipSpawns?: boolean;
}

/**
 * Perl hako-turn.cgi:6259-6326 (doIslandProcess 台風・赤潮後、巨大隕石前) 準拠:
 * 宝船・海賊船・幽霊船・翼竜・流氷・夫婦岩の自然出現および予約フラグ消費。
 */
export function processShipSpawns(
  ctx: TurnContext,
  island: Island.Island,
): void {
  const isBfIsland = Boolean(island.isBattleField) || island.id > 90;
  const sssActive =
    isSss1ActiveTurn(island, ctx.turn) || isSss2ActiveTurn(island, ctx.turn);
  if (sssActive || isBfIsland) {
    return;
  }

  const lands = island.lands;
  const ext = island as QhakoShipIslandExt;

  // 島内の宝船・客船・海賊出現率対象7艦種はターン開始時の数を使う (Perl hako-turn.cgi:6259-6280, 9398-9410)
  const start = getTurnStart(ctx, island);
  // ターン開始時に宝船が既に存在していた場合のみ海賊船出現確率2倍
  const hadTreasureAtStart = start.treasureShips > 0;

  // 1. 宝船自然出現（宝船不在時: (1 + titanic * 0.4) / 1000）
  if (!hadTreasureAtStart) {
    if (ctx.random(1000) < settings.disTreasureS + start.titanics * 0.4) {
      const { sx, sy } = shipAppear(lands, ctx.random(4));
      const dst = lands[sx][sy];
      const under = extractShipUnderTerrain(dst);
      const tHp = getShipMeta(Island.lands.TreasureS)?.hp ?? 1;
      lands[sx][sy] = {
        kind: Island.lands.TreasureS,
        value: encodeShipValue(1, tHp, 0),
        kind2: under.kind2,
        value2: under.value2,
        ...(dst.nation ? { nation: dst.nation } : {}),
      };
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.shipEvent",
          island: island.name,
          eventKey: "appeared",
          shipKind: Island.lands.TreasureS,
          point: [sx, sy],
        },
        island.id,
      );
    }
  }

  // 2. 海賊船・幽霊船・翼竜・流氷・夫婦岩の出現判定＆派遣キュー処理
  // Perl hako-turn.cgi:58, 6278-6326 準拠: disPirate=20 (災害半減期は /2), (< disPirate + fish*0.1)
  const effectiveDisPirate =
    settings.disPirate * (isDisasterHalvingTurn(ctx.turn) ? 0.5 : 1);
  const pirateRange = hadTreasureAtStart ? 500 : 1000;
  const fishship = start.pirateRateShips < 10 ? 0 : start.pirateRateShips;
  let shipRoll = ctx.random(pirateRange);
  const queueTotal = (): number =>
    (ext.piratesend ?? 0) +
    (ext.ghost ?? 0) +
    (ext.wingdragon ?? 0) +
    (ext.icefloe ?? 0) +
    (ext.couplerock ?? 0);

  do {
    const naturalTrigger = shipRoll < effectiveDisPirate + fishship * 0.1;
    shipRoll = pirateRange; // 自然出現判定は1回のみ
    if (naturalTrigger || queueTotal() > 0) {
      const { sx, sy } = shipAppear(lands, ctx.random(4));
      const dst = lands[sx][sy];
      let spawnKind: Island.lands;
      let initOrder = 0;
      let spawnOwner = 0;

      if ((ext.wingdragon ?? 0) > 0) {
        spawnKind = Island.lands.WingDragon;
        initOrder = 1;
        ext.wingdragon = 0;
      } else if ((ext.icefloe ?? 0) > 0) {
        spawnKind = Island.lands.IceFloe;
        initOrder = 1;
        ext.icefloe = 0;
      } else if ((ext.couplerock ?? 0) > 0) {
        spawnKind = Island.lands.CoupleRock;
        initOrder = 1;
        ext.couplerock = 0;
      } else if ((ext.ghost ?? 0) > 0) {
        spawnKind = Island.lands.GhostShip;
        initOrder = 0;
        ext.ghost = 0;
      } else {
        spawnKind = Island.lands.Pirate;
        initOrder = 0;
        spawnOwner = ext.piratesend ?? 0;
        ext.piratesend = 0;
      }

      const hp = getShipMeta(spawnKind)?.hp ?? 1;
      const under = extractShipUnderTerrain(dst);
      lands[sx][sy] = {
        kind: spawnKind,
        value: encodeShipValue(initOrder, hp, spawnOwner),
        kind2: under.kind2,
        value2: under.value2,
        ...(dst.nation ? { nation: dst.nation } : {}),
      };
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.shipEvent",
          island: island.name,
          eventKey: "appeared",
          shipKind: spawnKind,
          point: spawnKind === Island.lands.GhostShip ? "hidden" : [sx, sy],
        },
        island.id,
      );
    }
  } while (queueTotal() > 0);
}

export function processQhakoShips(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
  options?: ProcessQhakoShipsOptions,
): void {
  const { visit, finish } = createShipVisitor(ctx, island, rpx, rpy, options);
  const totalPoints = settings.islandSize * settings.islandSize;
  for (let i = 0; i < totalPoints; i++) {
    visit(rpx[i], rpy[i]);
  }

  // 単体呼び出し後方互換: engine.ts 経由では disasters.ts (doIslandProcess) から processShipSpawns を呼ぶ
  if (!options?.skipSpawns) {
    processShipSpawns(ctx, island);
  }
  finish();
}

/**
 * 1島分の船の処理を、マスごとに呼べる形で返す (Perl hako-turn.cgi:5056-5142)。
 * visit は、Perl が next でこのマスの残りの判定を飛ばすときに true を返す。
 */
export function createShipVisitor(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
  options?: Pick<ProcessQhakoShipsOptions, "skipUpkeep">,
): { visit: (x: number, y: number) => boolean; finish: () => void } {
  const lands = island.lands;
  const size = settings.islandSize;
  const shipMove: number[][] = Array.from({ length: size }, () =>
    Array<number>(size).fill(0),
  );
  // Perl hako-turn.cgi:5056, 5658-5662: doEachHex 後半で同ターン新規出現した海風船は当ターン行動しない
  const spawnedShips = ctx.islandMemo[island.id]?.spawnedShipsInGrowth;
  if (spawnedShips && spawnedShips.size > 0) {
    for (const key of spawnedShips) {
      const [sxStr, syStr] = key.split(",");
      const sx = Number(sxStr);
      const sy = Number(syStr);
      if (inBounds(sx, sy) && isShipKind(lands[sx][sy].kind)) {
        shipMove[sx][sy] = 2;
      }
    }
    spawnedShips.clear();
  }
  const ext = island as QhakoShipIslandExt;

  // 既存艦船の毎ターン処理（Perl hako-turn.cgi:5056-5142 準拠）
  const visit = (x: number, y: number): boolean => {
    const cell = lands[x][y];
    if (!isShipKind(cell.kind)) return false;
    const moveState = shipMove[x][y];
    if (moveState === 2) return true;

    const shipKind = cell.kind;
    const meta = getShipMeta(shipKind);
    if (!meta) return false;

    // 国連保護による海賊船・幽霊船の成敗（evil == 0 含む）
    if (
      (shipKind === Island.lands.Pirate ||
        shipKind === Island.lands.GhostShip) &&
      isUnderUnProtection(island)
    ) {
      restoreUnderTerrain(lands, x, y);
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.shipEvent",
          island: island.name,
          eventKey: "unShipKill",
          shipKind,
          point: [x, y],
        },
        island.id,
      );
      return true;
    }

    let spec = shipSpec(cell.value);

    // 保有島消滅による遭難
    if (spec.ownerId > 0 && !ctx.getIsland(spec.ownerId)) {
      restoreUnderTerrain(lands, x, y);
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.shipEvent",
          island: island.name,
          eventKey: "shipWreck",
          shipKind,
          point: [x, y],
        },
        island.id,
      );
      return true;
    }

    // 自動回復 (HshipKAI: Perl hako-turn.cgi:5089-5095 準拠で初回行動時のみ)
    if (moveState === 0 && meta.kai > 0 && spec.hp < meta.hp) {
      const nextHp = Math.min(meta.hp, spec.hp + meta.kai);
      cell.value = encodeShipValue(spec.order, nextHp, spec.ownerId);
      spec = shipSpec(cell.value);
    }

    // 収入 (Perl hako-turn.cgi:5098-5110)
    if (isCivilianShip(shipKind)) {
      const ownerIsl = spec.ownerId > 0 ? ctx.getIsland(spec.ownerId) : island;
      if (ownerIsl) {
        if (shipKind === Island.lands.FishSShip) {
          ownerIsl.food += 30;
        } else if (shipKind === Island.lands.Titanic) {
          ownerIsl.money += 5;
        } else {
          ownerIsl.food += 50;
        }
      }
    }

    // 維持費 (Perl hako-turn.cgi:5113-5117: 自島滞在時・初回行動時のみ、資金・食料とも0クランプしない)
    // processEachHex が減算済みのときは skipUpkeep=true で二重減算を防止
    if (!options?.skipUpkeep && spec.ownerId === island.id && moveState === 0) {
      if (meta.moneyCost > 0) {
        island.money -= meta.moneyCost;
      }
      if (meta.foodCost > 0) {
        island.food -= meta.foodCost;
      }
    }

    // 指令 2 (防御): HP+1回復して移動しない
    if (spec.order === 2) {
      if (spec.hp < meta.hp) {
        cell.value = encodeShipValue(2, spec.hp + 1, spec.ownerId);
      }
      shipMove[x][y] = 2;
      return true;
    }

    // 行動・移動（Perl hako-turn.cgi:5127-5142: $shipMove 配列による速力制御）
    const nextPos = runShipActionStep(ctx, island, x, y, rpx, rpy);
    if (!nextPos) return false;
    if (meta.sp === 2) {
      // とても早い船（幽霊船・宝船・翼竜）: 残り走査で再踏破される限り連続行動可能
      shipMove[nextPos.nx][nextPos.ny] = 1;
    } else if (meta.sp === 1) {
      // 速い船: 移動先が残り走査で再踏破された場合のみ2歩目（最大2歩）
      shipMove[nextPos.nx][nextPos.ny] = moveState + 1;
    } else {
      // 普通の船: 1歩で終了
      shipMove[nextPos.nx][nextPos.ny] = 2;
    }
    return false;
  };

  // ターン終了時に船操作の一時指令をリセット
  const finish = (): void => {
    ext.shipMoveM = undefined;
    ext.shipMoveMt = undefined;
    ext.shipMoveMid = undefined;
    ext.shipMoveT = undefined;
    ext.shipMoveTt = undefined;
    ext.shipMoveTid = undefined;
  };
  return { visit, finish };
}
