import coms from "../coms";
import { inBounds } from "../hex";
import * as Island from "../Island";
import settings from "../settings";
import type { TurnContext } from "./context";

const MAX_UG_SLOTS = 5;
const UG_GRID_SIZE = 3;

// Perl qhako 5.54 ($HcomDokan) 準拠の 3x3 地下レイアウト:
// y=0: [0=地下空間, 1=出口(土管), 0=地下空間]
// y=1: [3=地下(建設可), 2=梯子, 3=地下(建設可)]
// y=2: [3=地下(建設可), 2=梯子, 3=地下(建設可)]
function createUndergroundSlot(x: number, y: number): Island.UndergroundSlot {
  const grid: Island.UndergroundCell[][] = [
    [
      { kind: 0, value: 0 },
      { kind: 3, value: 0 },
      { kind: 3, value: 0 },
    ],
    [
      { kind: 1, value: 0 },
      { kind: 2, value: 0 },
      { kind: 2, value: 0 },
    ],
    [
      { kind: 0, value: 0 },
      { kind: 3, value: 0 },
      { kind: 3, value: 0 },
    ],
  ];
  return { x, y, grid };
}

function isBuildableUndergroundCell(cell: Island.UndergroundCell): boolean {
  // 地下(3)または既存の地下施設(4..8)のみ建設・建替可（空間0/出口1/梯子2は不可）
  return cell.kind === 3 || (cell.kind >= 4 && cell.kind <= 8);
}

export function executeUndergroundCommand(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
  cost: number,
): number | null {
  const Commands = coms.coms;
  const { kind, x, y, arg } = command;
  const tx = command.tx ?? 0;
  const ty = command.ty ?? 0;

  if (kind === Commands.dokan.id) {
    if (!inBounds(x, y)) return 0;
    const cell = island.lands[x][y];
    if (cell.kind !== Island.lands.Plains && cell.kind !== Island.lands.Town) {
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
    if (island.underground.some((s) => s.x === x && s.y === y)) {
      return 0;
    }
    if (island.underground.length >= MAX_UG_SLOTS) {
      return 0;
    }
    island.lands[x][y] = { kind: Island.lands.Dokan, value: 0 };
    island.underground.push(createUndergroundSlot(x, y));
    island.money -= cost;
    ctx.logData.logLandSuc({
      id: island.id,
      name: island.name,
      comId: kind,
      point: [x, y],
      turn: ctx.turn,
      secret: true,
    });
    return 1;
  }

  if (kind === Commands.ugBuild.id) {
    const slot = island.underground.find((s) => s.x === x && s.y === y);
    if (!slot) return 0;
    const ux = tx % UG_GRID_SIZE;
    const uy = ty % UG_GRID_SIZE;
    if (!isBuildableUndergroundCell(slot.grid[ux][uy])) return 0; // 空間(0)・出口(1)・梯子(2)には建設不可

    // 地下5施設: 4=地下都市, 5=地下農場, 6=地下工場, 7=地下基地, 8=地下合成石油
    const facilityKinds = [4, 5, 6, 7, 8] as const;
    const ugKind = facilityKinds[arg % facilityKinds.length];
    slot.grid[ux][uy] = { kind: ugKind, value: 10 };
    island.money -= cost;
    ctx.logData.logLandSuc({
      id: island.id,
      name: island.name,
      comId: kind,
      point: "hidden",
      turn: ctx.turn,
      secret: true,
    });
    return 1;
  }

  return null;
}

export function processUndergroundEconomy(
  _ctx: TurnContext,
  island: Island.Island,
): void {
  if (island.underground.length === 0) return;

  for (const slot of island.underground) {
    for (let ux = 0; ux < UG_GRID_SIZE; ux++) {
      for (let uy = 0; uy < UG_GRID_SIZE; uy++) {
        const cell = slot.grid[ux][uy];
        if (cell.kind === 4) {
          // 地下都市（人口は estimateIsland 側で合算、最大100=1万人まで成長）
          if (island.food >= 0 && cell.value < 100) {
            cell.value = Math.min(100, cell.value + 5);
          }
          island.money = Math.min(settings.maxMoney, island.money + 20);
        } else if (cell.kind === 5) {
          // 地下農場
          island.food = Math.min(
            settings.maxFood,
            island.food + cell.value * 5,
          );
        } else if (cell.kind === 6) {
          // 地下工場
          island.money = Math.min(
            settings.maxMoney,
            island.money + cell.value * 3,
          );
        } else if (cell.kind === 8) {
          // 地下合成石油工場（Perl準拠: 鉱石10消費で原油10生産、鉱石不足時は少量生産）
          if (island.ore >= 10) {
            island.ore -= 10;
            island.oil = Math.min(settings.maxOil, island.oil + 10);
          } else {
            island.oil = Math.min(settings.maxOil, island.oil + 2);
          }
        }

        // 食料不足時の地下施設崩壊（地下空き枠 3 へ戻す）
        if (island.food < 0 && cell.kind >= 4 && cell.kind <= 8) {
          slot.grid[ux][uy] = { kind: 3, value: 0 };
        }
      }
    }
  }
}
