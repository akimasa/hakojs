import coms from "../coms";
import {
  encodeMonsterValue,
  encodeShipValue,
  inBounds,
  isSeaKind,
  monsterSpec,
  shipSpec,
  stepHex,
} from "../hex";
import * as Island from "../Island";
import { addMonsterPrize, formatPrize, parsePrize } from "../prize";
import settings from "../settings";
import type { TurnContext } from "./context";

interface ShipMeta {
  kind: Island.lands;
  hp: number;
  sellPrice: number;
  playerBuildable: boolean;
}

const SHIP_SPECS: readonly ShipMeta[] = [
  {
    kind: Island.lands.FishSShip,
    hp: 2,
    sellPrice: 200,
    playerBuildable: true,
  }, // 0
  {
    kind: Island.lands.FishMShip,
    hp: 3,
    sellPrice: 400,
    playerBuildable: true,
  }, // 1
  {
    kind: Island.lands.FishLShip,
    hp: 4,
    sellPrice: 800,
    playerBuildable: true,
  }, // 2
  {
    kind: Island.lands.MonsShip,
    hp: 5,
    sellPrice: 1200,
    playerBuildable: true,
  }, // 3
  {
    kind: Island.lands.AegisShip,
    hp: 5,
    sellPrice: 1500,
    playerBuildable: true,
  }, // 4
  {
    kind: Island.lands.ProbeShip,
    hp: 3,
    sellPrice: 600,
    playerBuildable: true,
  }, // 5
  { kind: Island.lands.Pirate, hp: 4, sellPrice: 700, playerBuildable: false }, // 6
  { kind: Island.lands.Titanic, hp: 4, sellPrice: 1000, playerBuildable: true }, // 7
  {
    kind: Island.lands.TreasureS,
    hp: 3,
    sellPrice: 900,
    playerBuildable: true,
  }, // 8
  { kind: Island.lands.BalloonS, hp: 2, sellPrice: 500, playerBuildable: true }, // 9
  {
    kind: Island.lands.GhostShip,
    hp: 4,
    sellPrice: 800,
    playerBuildable: false,
  }, // 10
  {
    kind: Island.lands.WingDragon,
    hp: 6,
    sellPrice: 1200,
    playerBuildable: false,
  }, // 11
  { kind: Island.lands.IceFloe, hp: 3, sellPrice: 300, playerBuildable: false }, // 12
  {
    kind: Island.lands.CoupleRock,
    hp: 5,
    sellPrice: 500,
    playerBuildable: false,
  }, // 13
];

const BUILDABLE_SHIPS = SHIP_SPECS.filter((s) => s.playerBuildable);

function getShipMeta(kind: Island.lands): ShipMeta | undefined {
  return SHIP_SPECS.find((s) => s.kind === kind);
}

function isShipKind(kind: Island.lands): boolean {
  return kind >= 101 && kind <= 116;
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

  if (kind === Commands.shipBuild.id) {
    if (cell.kind !== Island.lands.Sea && cell.kind !== Island.lands.Oil) {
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
    const rawMeta = SHIP_SPECS[arg % SHIP_SPECS.length];
    const meta = rawMeta.playerBuildable
      ? rawMeta
      : BUILDABLE_SHIPS[arg % BUILDABLE_SHIPS.length];
    island.lands[x][y] = {
      kind: meta.kind,
      value: encodeShipValue(1, meta.hp, island.id),
      kind2: cell.kind,
      value2: cell.value,
    };
    island.money -= cost;
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.shipEvent",
        island: island.name,
        eventKey: "built",
        shipKind: meta.kind,
        point: [x, y],
      },
      island.id,
    );
    return 1;
  }

  if (kind === Commands.shipOrder.id) {
    if (!isShipKind(cell.kind)) return 0;
    const spec = shipSpec(cell.value);
    if (spec.ownerId !== island.id) return 0;
    cell.value = encodeShipValue(arg % 10, spec.hp, spec.ownerId);
    return 0;
  }

  if (kind === Commands.shipOrderAll.id) {
    for (let sx = 0; sx < settings.islandSize; sx++) {
      for (let sy = 0; sy < settings.islandSize; sy++) {
        const c = island.lands[sx][sy];
        if (!isShipKind(c.kind)) continue;
        const spec = shipSpec(c.value);
        if (spec.ownerId === island.id) {
          c.value = encodeShipValue(arg % 10, spec.hp, spec.ownerId);
        }
      }
    }
    return 0;
  }

  if (kind === Commands.shipSell.id) {
    if (!isShipKind(cell.kind)) return 0;
    const spec = shipSpec(cell.value);
    if (spec.ownerId !== island.id) return 0;
    const soldKind = cell.kind;
    const sellPrice = getShipMeta(soldKind)?.sellPrice ?? 500;
    island.lands[x][y] = {
      kind: cell.kind2 ?? Island.lands.Sea,
      value: cell.value2 ?? 0,
    };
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

export function processQhakoShips(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): void {
  const lands = island.lands;
  const totalPoints = settings.islandSize * settings.islandSize;
  const moved = new Set<string>();

  for (let i = 0; i < totalPoints; i++) {
    const x = rpx[i];
    const y = rpy[i];
    if (moved.has(`${x},${y}`)) continue;
    const cell = lands[x][y];
    if (!isShipKind(cell.kind)) continue;

    const shipKind = cell.kind;
    const spec = shipSpec(cell.value);

    // 各艦種アクション（全14種対応）
    if (shipKind === Island.lands.FishSShip) {
      island.food += 20;
    } else if (shipKind === Island.lands.FishMShip) {
      island.food += 50;
    } else if (shipKind === Island.lands.FishLShip) {
      island.food += 100;
    } else if (shipKind === Island.lands.Titanic) {
      island.money += 100;
    } else if (shipKind === Island.lands.TreasureS) {
      island.money += 300;
    } else if (shipKind === Island.lands.BalloonS) {
      island.money = Math.min(settings.maxMoney, island.money + 30);
    } else if (shipKind === Island.lands.CoupleRock) {
      island.money = Math.min(settings.maxMoney, island.money + 20);
    } else if (shipKind === Island.lands.ProbeShip && ctx.random(20) === 0) {
      if ((cell.kind2 ?? Island.lands.Sea) === Island.lands.Sea) {
        cell.kind2 = Island.lands.Oil;
        cell.value2 = 0;
      }
    } else if (shipKind === Island.lands.Pirate && spec.ownerId !== island.id) {
      const loot = Math.min(island.money, 100);
      island.money -= loot;
    } else if (
      shipKind === Island.lands.GhostShip &&
      spec.ownerId !== island.id
    ) {
      island.money = Math.max(0, island.money - 50);
      island.food = Math.max(0, island.food - 50);
    } else if (shipKind === Island.lands.MonsShip) {
      // 怪獣船(海獣掃討艇): 周囲1hexの怪獣を自動攻撃、なければ悪島へ自動SPP発射($HcomSpecialSPP準拠)
      let attackedMonster = false;
      for (let d = 1; d <= 6; d++) {
        const pt = stepHex(x, y, d);
        if (!inBounds(pt.sx, pt.sy)) continue;
        const target = lands[pt.sx][pt.sy];
        if (target.kind === Island.lands.Monster) {
          const mSpec = monsterSpec(target.value);
          if (mSpec.hp <= 1) {
            lands[pt.sx][pt.sy] = { kind: Island.lands.Waste, value: 0 };
            let parsed = parsePrize(island.prize);
            parsed = addMonsterPrize(parsed, mSpec.kind);
            island.prize = formatPrize(parsed);
          } else {
            lands[pt.sx][pt.sy].value = encodeMonsterValue(
              mSpec.kind,
              mSpec.hp - 1,
            );
          }
          attackedMonster = true;
          break;
        }
      }
      if (
        !attackedMonster &&
        island.evil > 0 &&
        island.turnsu + island.evil >= settings.unProtectionTurns
      ) {
        const evilTargets = (ctx.getAllIslands?.() ?? []).filter(
          (isl) =>
            isl.evil > 0 && isl.turnsu + isl.evil >= settings.unProtectionTurns,
        );
        const targetIsl =
          evilTargets.find((isl) => isl.id !== island.id) ?? island;
        const tx = ctx.random(settings.islandSize);
        const ty = ctx.random(settings.islandSize);
        const tCell = targetIsl.lands[tx][ty];
        if (
          !isSeaKind(tCell.kind) &&
          tCell.kind !== Island.lands.Mountain &&
          tCell.kind !== Island.lands.Hugecity
        ) {
          targetIsl.lands[tx][ty] = { kind: Island.lands.Waste, value: 0 };
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "specialSpp",
              island: island.name,
              point: [tx, ty],
            },
            island.id,
            targetIsl.id,
          );
        }
      }
    } else if (shipKind === Island.lands.WingDragon && ctx.random(4) === 0) {
      // ウイングドラゴン: 隣接陸地を荒地化
      const pt = stepHex(x, y, ctx.random(6) + 1);
      if (inBounds(pt.sx, pt.sy)) {
        const adj = lands[pt.sx][pt.sy];
        if (
          !isSeaKind(adj.kind) &&
          adj.kind !== Island.lands.Mountain &&
          adj.kind !== Island.lands.Hugecity
        ) {
          lands[pt.sx][pt.sy] = { kind: Island.lands.Waste, value: 0 };
        }
      }
    } else if (shipKind === Island.lands.IceFloe && ctx.random(5) === 0) {
      // 流氷: 隣接する漁船や農場に被害
      const pt = stepHex(x, y, ctx.random(6) + 1);
      if (inBounds(pt.sx, pt.sy)) {
        const adj = lands[pt.sx][pt.sy];
        if (
          adj.kind === Island.lands.Farm ||
          adj.kind === Island.lands.FishSShip
        ) {
          lands[pt.sx][pt.sy] = { kind: Island.lands.Waste, value: 0 };
        }
      }
    }

    // 移動（指令 0 = 停泊、1..6 = 指定方向移動優先、7以上 = ランダム巡回）
    if (spec.order > 0 && shipKind !== Island.lands.CoupleRock) {
      const preferredDir =
        spec.order >= 1 && spec.order <= 6 ? spec.order : ctx.random(6) + 1;
      const tryDirs = [preferredDir, ctx.random(6) + 1];
      for (const dir of tryDirs) {
        const pt = stepHex(x, y, dir);
        if (!inBounds(pt.sx, pt.sy)) continue;
        const dest = lands[pt.sx][pt.sy];
        if (dest.kind === Island.lands.Sea || dest.kind === Island.lands.Oil) {
          const restoredKind = cell.kind2 ?? Island.lands.Sea;
          const restoredVal = cell.value2 ?? 0;
          lands[pt.sx][pt.sy] = {
            kind: shipKind,
            value: cell.value,
            kind2: dest.kind,
            value2: dest.value,
          };
          lands[x][y] = {
            kind: restoredKind,
            value: restoredVal,
          };
          moved.add(`${pt.sx},${pt.sy}`);
          break;
        }
      }
    }
  }
}
