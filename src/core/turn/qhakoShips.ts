import coms from "../coms";
import { encodeShipValue, inBounds, shipSpec, stepHex } from "../hex";
import * as Island from "../Island";
import settings from "../settings";
import type { TurnContext } from "./context";

const SHIP_KIND_BY_ARG: readonly Island.lands[] = [
  Island.lands.FishSShip, // 0
  Island.lands.FishMShip, // 1
  Island.lands.FishLShip, // 2
  Island.lands.MonsShip, // 3
  Island.lands.AegisShip, // 4
  Island.lands.ProbeShip, // 5
  Island.lands.Pirate, // 6
  Island.lands.Titanic, // 7
  Island.lands.TreasureS, // 8
  Island.lands.BalloonS, // 9
  Island.lands.GhostShip, // 10
  Island.lands.WingDragon, // 11
  Island.lands.IceFloe, // 12
  Island.lands.CoupleRock, // 13
];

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
    const shipLand = SHIP_KIND_BY_ARG[arg % SHIP_KIND_BY_ARG.length];
    island.lands[x][y] = {
      kind: shipLand,
      value: encodeShipValue(1, 3, island.id),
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
        shipKind: shipLand,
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
    island.lands[x][y] = {
      kind: cell.kind2 ?? Island.lands.Sea,
      value: cell.value2 ?? 0,
    };
    island.money = Math.min(settings.maxMoney, island.money + 500);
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

    // 各艦種アクション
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
    } else if (shipKind === Island.lands.ProbeShip && ctx.random(20) === 0) {
      if ((cell.kind2 ?? Island.lands.Sea) === Island.lands.Sea) {
        cell.kind2 = Island.lands.Oil;
        cell.value2 = 0;
      }
    } else if (shipKind === Island.lands.Pirate && spec.ownerId !== island.id) {
      const loot = Math.min(island.money, 100);
      island.money -= loot;
    }

    // 移動（指令 0 = 停泊、それ以外は周囲の海へ移動し裏地形を退避・復元）
    if (spec.order > 0 && shipKind !== Island.lands.CoupleRock) {
      const dir = ctx.random(6) + 1;
      const pt = stepHex(x, y, dir);
      if (inBounds(pt.sx, pt.sy)) {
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
        }
      }
    }
  }
}
