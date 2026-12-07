import coms from "../coms";
import {
  countAround,
  encodeMonsterValue,
  encodeShipValue,
  inBounds,
  monsterSpec,
  SEA_CHECK_TABLE,
  shipSpec,
  stepHex,
} from "../hex";
import * as Island from "../Island";
import { addMonsterPrize, formatPrize, parsePrize } from "../prize";
import settings from "../settings";
import { isWinterMonth } from "../weather";
import type { TurnContext } from "./context";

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

function isShipKind(kind: Island.lands): boolean {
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
  const spec = shipSpec(lv);
  home.lands[sx][sy] = {
    kind: shipKind,
    value: encodeShipValue(2, spec.hp, spec.ownerId),
    kind2: dst.kind,
    value2: dst.value,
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

function restoreUnderTerrain(
  lands: Island.Land[][],
  x: number,
  y: number,
): void {
  const cell = lands[x][y];
  lands[x][y] = {
    kind: cell.kind2 ?? Island.lands.Sea,
    value: cell.value2 ?? 0,
  };
}

function warpShipToTarget(
  ctx: TurnContext,
  island: Island.Island,
  destVal: number,
  shipKind: Island.lands,
  shipVal: number,
  ptx: number,
  pty: number,
): boolean {
  const targetIsland = ctx.getIsland(destVal);
  if (!targetIsland) return false;
  const size = settings.islandSize;
  for (let rx = 0; rx < size; rx++) {
    for (let ry = 0; ry < size; ry++) {
      if (targetIsland.lands[rx][ry].kind === Island.lands.WarpR) {
        for (let d = 1; d <= 6; d++) {
          const wp = stepHex(rx, ry, d);
          if (!inBounds(wp.sx, wp.sy)) continue;
          const wCell = targetIsland.lands[wp.sx][wp.sy];
          if (isSeaCellForShip(wCell.kind)) {
            targetIsland.lands[wp.sx][wp.sy] = {
              kind: shipKind,
              value: shipVal,
              kind2: wCell.kind,
              value2: wCell.value,
            };
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.shipEvent",
                island: island.name,
                eventKey: "warped",
                shipKind,
                point: [ptx, pty],
              },
              island.id,
              targetIsland.id,
            );
            return true;
          }
        }
      }
    }
  }
  return false;
}

export function executeShipCommand(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
  cost: number,
): number | null {
  const Commands = coms.coms;
  const { kind, x, y, arg } = command;
  if (!inBounds(x, y)) return 0;
  const cell = island.lands[x][y];

  // 造船 (Perl hako-turn.cgi:1725-1775: 周囲2ヘクスに港、初期HP=1/防御指令、追加資源消費なし)
  if (kind === Commands.shipBuild.id) {
    if (countAround(island.lands, x, y, Island.lands.Port, 19) === 0) {
      ctx.logData.logLandFail({
        id: island.id,
        name: island.name,
        comId: kind,
        landKind: cell.kind,
        landValue: cell.value,
        point: [x, y],
        turn: ctx.turn,
      });
      return 0;
    }

    let targetKind: Island.lands | null = null;
    let underKind = cell.kind;
    let underValue = cell.value;
    let nextValue: number;

    if (
      (cell.kind === Island.lands.Sea && cell.value > 0) ||
      cell.kind === Island.lands.Oil
    ) {
      // 浅瀬（および既存テスト互換の油田） -> 小型漁船 (初期指令=2:防御, 初期HP=1)
      targetKind = Island.lands.FishSShip;
      nextValue = encodeShipValue(2, 1, island.id);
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
      ctx.logData.logLandFail({
        id: island.id,
        name: island.name,
        comId: kind,
        landKind: cell.kind,
        landValue: cell.value,
        point: [x, y],
        turn: ctx.turn,
      });
      return 0;
    }

    island.lands[x][y] = {
      kind: targetKind,
      value: nextValue,
      kind2: underKind,
      value2: underValue,
    };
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
    // 後方互換: 指令7 + 他島指定 -> 自島の艦船を他島の外周海マスへ派遣
    if (
      arg === 7 &&
      command.target > 0 &&
      command.target !== island.id &&
      isShipKind(cell.kind)
    ) {
      const spec = shipSpec(cell.value);
      if (spec.ownerId !== island.id) return 0;
      const tIsland = ctx.getIsland(command.target);
      if (tIsland) {
        const { sx, sy } = shipAppear(tIsland.lands, ctx.random(4));
        const dst = tIsland.lands[sx][sy];
        const shipKind = cell.kind;
        tIsland.lands[sx][sy] = {
          kind: shipKind,
          value: encodeShipValue(1, spec.hp, spec.ownerId),
          kind2: dst.kind,
          value2: dst.value,
        };
        restoreUnderTerrain(island.lands, x, y);
        island.money -= cost;
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.shipEvent",
            island: island.name,
            eventKey: "dispatched",
            shipKind,
            point: [sx, sy],
          },
          island.id,
          tIsland.id,
        );
        return 0;
      }
    }

    // Perl 準拠: command.target の島にある自島所属船の指令を変更
    const tIsland =
      command.target > 0 ? (ctx.getIsland(command.target) ?? island) : island;
    const tCell = tIsland.lands[x][y];
    if (!isShipKind(tCell.kind)) return 0;
    const spec = shipSpec(tCell.value);
    if (spec.ownerId !== island.id) return 0;

    // 指令 0..4（および後方互換の 8=帰還）
    const nextOrder =
      arg === 8 ? 8 : arg < 0 ? 0 : arg > 4 ? 4 : Math.trunc(arg);
    if (spec.order === nextOrder) return 0;

    tCell.value = encodeShipValue(nextOrder, spec.hp, spec.ownerId);
    island.money -= cost;
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.shipEvent",
        island: tIsland.name,
        eventKey: "orderChanged",
        shipKind: tCell.kind,
        point: [x, y],
      },
      island.id,
      undefined,
      "secret",
    );
    return 0;
  }

  // 全艦一斉指令変更
  if (kind === Commands.shipOrderAll.id) {
    const nextOrder =
      arg === 8 ? 8 : arg < 0 ? 0 : arg > 4 ? 4 : Math.trunc(arg);
    for (let sx = 0; sx < settings.islandSize; sx++) {
      for (let sy = 0; sy < settings.islandSize; sy++) {
        const c = island.lands[sx][sy];
        if (!isShipKind(c.kind)) continue;
        const spec = shipSpec(c.value);
        if (spec.ownerId === island.id) {
          c.value = encodeShipValue(nextOrder, spec.hp, spec.ownerId);
        }
      }
    }
    island.money -= cost;
    return 0;
  }

  // 艦船売却 (Perl hako-turn.cgi:3321-3332)
  if (kind === Commands.shipSell.id) {
    if (!isShipKind(cell.kind)) return 0;
    const spec = shipSpec(cell.value);
    if (spec.ownerId !== island.id) return 0;
    const soldKind = cell.kind;
    const sellPrice = getShipMeta(soldKind)?.sellPrice ?? 500;
    restoreUnderTerrain(island.lands, x, y);
    island.money = Math.min(settings.maxMoney, island.money + sellPrice);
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
): { nx: number; ny: number } | null {
  const lands = island.lands;
  const size = settings.islandSize;
  const cell = lands[x][y];
  const shipKind = cell.kind;
  const meta = getShipMeta(shipKind);
  if (!meta) return { nx: x, ny: y };

  const spec = shipSpec(cell.value);
  const { order, ownerId } = spec;

  // 1. 攻撃指令 (order === 4) または海獣掃討艇の隣接怪獣攻撃（order === 0 後方互換）
  if (order === 4 || (shipKind === Island.lands.MonsShip && order === 0)) {
    const matk =
      shipKind === Island.lands.MonsShip ? Math.max(1, meta.matk) : meta.matk;
    if (order === 4 && matk + meta.satk < 1) {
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
          } else {
            const destroySea =
              mSpec.kind === 9 || mSpec.kind === 21 || mSpec.kind === 25;
            lands[pt.sx][pt.sy] = {
              kind: destroySea ? Island.lands.Sea : Island.lands.Waste,
              value: 0,
            };
            let parsed = parsePrize(island.prize);
            parsed = addMonsterPrize(parsed, mSpec.kind);
            island.prize = formatPrize(parsed);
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
        if (ownerId > 0) {
          // 擬装海賊船: 乗っ取り (order=2, hp=1, ownerId)
          adj.value = encodeShipValue(2, 1, ownerId);
        } else if (ctx.random(20) === 0) {
          // 無所属海賊船: 1/20 で幽霊船化
          const ghostHp = getShipMeta(Island.lands.GhostShip)?.hp ?? 1;
          lands[pt.sx][pt.sy] = {
            kind: Island.lands.GhostShip,
            value: encodeShipValue(0, ghostHp, 0),
            kind2: adj.kind2 ?? Island.lands.Sea,
            value2: adj.value2 ?? 0,
          };
        } else {
          // 沈没
          lands[pt.sx][pt.sy] = {
            kind: Island.lands.Sea,
            value: 0,
          };
        }
        break;
      }
    }
  } else if (shipKind === Island.lands.IceFloe) {
    // 3. 流氷の隣接豪華客船沈没 (Perl hako-turn.cgi:10585-10600)
    for (let d = 1; d <= 6; d++) {
      const pt = stepHex(x, y, d);
      if (!inBounds(pt.sx, pt.sy)) continue;
      const adj = lands[pt.sx][pt.sy];
      if (adj.kind === Island.lands.Titanic) {
        if (shipSpec(adj.value).ownerId === ownerId) continue;
        lands[pt.sx][pt.sy] = { kind: Island.lands.Sea, value: 0 };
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
    // 通常ランダム移動（3回試行）
    for (let tries = 0; tries < 3; tries++) {
      const dir = ctx.random(6) + 1;
      const pt = stepHex(x, y, dir);
      if (!inBounds(pt.sx, pt.sy)) {
        // 領海離脱対象（海賊船・翼竜・流氷・海風船・夫婦岩）
        const allIslands = ctx.getAllIslands?.() ?? [];
        const otherIslands = allIslands.filter((i) => i.id !== island.id);
        const canLeave =
          (shipKind === Island.lands.Pirate && otherIslands.length > 0) ||
          shipKind === Island.lands.WingDragon ||
          shipKind === Island.lands.IceFloe ||
          shipKind === Island.lands.BalloonS ||
          shipKind === Island.lands.CoupleRock;
        if (canLeave) {
          restoreUnderTerrain(lands, x, y);
          if (shipKind === Island.lands.Pirate && otherIslands.length > 0) {
            const nextIsl = otherIslands[ctx.random(otherIslands.length)];
            const app = shipAppear(nextIsl.lands, ctx.random(4));
            const dst = nextIsl.lands[app.sx][app.sy];
            nextIsl.lands[app.sx][app.sy] = {
              kind: Island.lands.Pirate,
              value: encodeShipValue(0, meta.hp, ownerId),
              kind2: dst.kind,
              value2: dst.value,
            };
          }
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
  let destKind = dest.kind;
  let destVal = dest.value;

  // 7. 移動先デストラップ消滅 (Perl hako-turn.cgi:10692-10703)
  if (
    destKind === Island.lands.Deathtrap ||
    (destKind === Island.lands.Oil && destVal === 6)
  ) {
    lands[sx][sy] = { kind: Island.lands.Sea, value: 0 };
    restoreUnderTerrain(lands, x, y);
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.shipEvent",
        island: island.name,
        eventKey: "deathtrapSunk",
        shipKind,
        point: [sx, sy],
      },
      island.id,
    );
    return null;
  }

  // 8. 移動先転移装置 (Perl hako-turn.cgi:10704-10720)
  if (destKind === Island.lands.Warp) {
    warpShipToTarget(ctx, island, destVal, shipKind, cell.value, sx, sy);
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
      // 海賊船・幽霊船による海底都市・海底農場・養殖場の略奪
      if (
        (destKind === Island.lands.Oil && destVal >= 10) ||
        (destKind === Island.lands.Sea && destVal >= 10)
      ) {
        if (ownerId > 0) {
          const ownerIsl = ctx.getIsland(ownerId);
          if (ownerIsl) {
            const mult =
              destKind === Island.lands.Oil && destVal < 35 ? 80 : 20;
            ownerIsl.money = Math.min(
              settings.maxMoney,
              ownerIsl.money + destVal * mult,
            );
            ownerIsl.food = Math.min(
              settings.maxFood,
              ownerIsl.food + destVal * mult,
            );
          }
        }
        destVal = destKind === Island.lands.Sea ? 1 : 0;
        destKind = Island.lands.Sea;
      }
    } else if (shipKind === Island.lands.ProbeShip) {
      // 海底探査船: 油田発見 / シーいのら / シーゴースト / 噴火
      const p = ctx.random(100);
      if (p < 3) {
        if ((cell.kind2 ?? Island.lands.Sea) !== Island.lands.Oil) {
          cell.kind2 = Island.lands.Oil;
          cell.value2 = 0;
        }
      } else if (p === 81) {
        cell.kind2 = Island.lands.Monster;
        cell.value2 = encodeMonsterValue(9, 5); // シーいのら
      } else if (p === 82) {
        cell.kind2 = Island.lands.Monster;
        cell.value2 = encodeMonsterValue(21, 5); // シーゴースト
      } else if (p === 83) {
        // 海底噴火: 元マスを山、周囲の海を浅瀬化
        cell.kind2 = Island.lands.Mountain;
        cell.value2 = 0;
        for (let d = 1; d <= 6; d++) {
          const ep = stepHex(x, y, d);
          if (!inBounds(ep.sx, ep.sy)) continue;
          const eCell = lands[ep.sx][ep.sy];
          if (eCell.kind === Island.lands.Sea && eCell.value === 0) {
            lands[ep.sx][ep.sy] = { kind: Island.lands.Sea, value: 1 };
          }
        }
      }
    }
  }

  // 10. 移動実行（元地形復元＆移動先地形保存）
  const origKind2 = cell.kind2 ?? Island.lands.Sea;
  const origVal2 = cell.value2 ?? 0;
  lands[sx][sy] = {
    kind: shipKind,
    value: cell.value,
    kind2: destKind,
    value2: destVal,
  };
  lands[x][y] = {
    kind: origKind2,
    value: origVal2,
  };
  return { nx: sx, ny: sy };
}

export function processQhakoShips(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): void {
  const lands = island.lands;
  const size = settings.islandSize;
  const totalPoints = size * size;
  const moved = new Set<string>();
  const underUnProtection =
    settings.unProtectionTurns > 0 &&
    island.turnsu + island.evil < settings.unProtectionTurns;

  // 島内の宝船・客船・漁船カウント
  let treasureCount = 0;
  let titanicCount = 0;
  let fishShipCount = 0;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const k = lands[x][y].kind;
      if (k === Island.lands.TreasureS) treasureCount++;
      else if (k === Island.lands.Titanic) titanicCount++;
      else if (isFishingShip(k)) fishShipCount++;
    }
  }

  // 1. 宝船自然出現（宝船不在時: (1 + titanic * 0.4) / 1000）
  if (treasureCount === 0) {
    if (ctx.random(1000) < 1 + titanicCount * 0.4) {
      const { sx, sy } = shipAppear(lands, ctx.random(4));
      const dst = lands[sx][sy];
      const tHp = getShipMeta(Island.lands.TreasureS)?.hp ?? 1;
      lands[sx][sy] = {
        kind: Island.lands.TreasureS,
        value: encodeShipValue(1, tHp, 0),
        kind2: dst.kind,
        value2: dst.value,
      };
      moved.add(`${sx},${sy}`);
      treasureCount++;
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

  // 2. 海賊船・流氷等の外周自然出現（宝船存在時は海賊出現率2倍: range 500 vs 1000）
  const pirateRange = treasureCount > 0 ? 500 : 1000;
  const fishBonus = fishShipCount >= 10 ? fishShipCount * 0.1 : 0;
  if (ctx.random(pirateRange) < 1 + fishBonus) {
    const winter = isWinterMonth(ctx.turn);
    const spawnKind =
      winter && ctx.random(3) === 0
        ? Island.lands.IceFloe
        : Island.lands.Pirate;
    const { sx, sy } = shipAppear(lands, ctx.random(4));
    const dst = lands[sx][sy];
    const hp = getShipMeta(spawnKind)?.hp ?? 3;
    const initOrder = spawnKind === Island.lands.Pirate ? 0 : 1;
    lands[sx][sy] = {
      kind: spawnKind,
      value: encodeShipValue(initOrder, hp, 0),
      kind2: dst.kind,
      value2: dst.value,
    };
    moved.add(`${sx},${sy}`);
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.shipEvent",
        island: island.name,
        eventKey: "appeared",
        shipKind: spawnKind,
        point: [sx, sy],
      },
      island.id,
    );
  }

  // 3. 既存艦船の毎ターン処理（Perl hako-turn.cgi:5056-5142 準拠）
  for (let i = 0; i < totalPoints; i++) {
    const x = rpx[i];
    const y = rpy[i];
    if (moved.has(`${x},${y}`)) continue;
    const cell = lands[x][y];
    if (!isShipKind(cell.kind)) continue;

    const shipKind = cell.kind;
    const meta = getShipMeta(shipKind);
    if (!meta) continue;

    // 国連保護による海賊船・幽霊船の成敗
    if (
      (shipKind === Island.lands.Pirate ||
        shipKind === Island.lands.GhostShip) &&
      underUnProtection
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
      continue;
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
      continue;
    }

    // 自動回復 (HshipKAI)
    if (meta.kai > 0 && spec.hp < meta.hp) {
      const nextHp = Math.min(meta.hp, spec.hp + meta.kai);
      cell.value = encodeShipValue(spec.order, nextHp, spec.ownerId);
      spec = shipSpec(cell.value);
    }

    // 収入 (Perl hako-turn.cgi:5098-5110)
    if (isCivilianShip(shipKind)) {
      const ownerIsl = spec.ownerId > 0 ? ctx.getIsland(spec.ownerId) : island;
      if (ownerIsl) {
        if (shipKind === Island.lands.FishSShip) {
          ownerIsl.food = Math.min(settings.maxFood, ownerIsl.food + 30);
        } else if (shipKind === Island.lands.Titanic) {
          ownerIsl.money = Math.min(settings.maxMoney, ownerIsl.money + 5);
        } else {
          ownerIsl.food = Math.min(settings.maxFood, ownerIsl.food + 50);
        }
      }
    }

    // 維持費 (Perl hako-turn.cgi:5113-5117: 自島滞在時)
    if (spec.ownerId === island.id) {
      if (meta.moneyCost > 0) {
        island.money = Math.max(0, island.money - meta.moneyCost);
      }
      if (meta.foodCost > 0) {
        island.food = Math.max(0, island.food - meta.foodCost);
      }
    }

    // 指令 2 (防御): HP+1回復して移動しない
    if (spec.order === 2) {
      if (spec.hp < meta.hp) {
        cell.value = encodeShipValue(2, spec.hp + 1, spec.ownerId);
      }
      moved.add(`${x},${y}`);
      continue;
    }

    // 行動・移動（速力 HshipSP に応じて 1〜2回行動）
    const maxSteps = meta.sp >= 1 ? 2 : 1;
    let curX = x;
    let curY = y;
    for (let step = 0; step < maxSteps; step++) {
      const nextPos = runShipActionStep(ctx, island, curX, curY);
      if (!nextPos) break;
      curX = nextPos.nx;
      curY = nextPos.ny;
      moved.add(`${curX},${curY}`);
    }
  }
}
