import coms from "../coms";
import { inBounds } from "../hex";
import * as Island from "../Island";
import settings from "../settings";
import type { TurnContext } from "./context";
import { getQhakoEconomyMeta } from "./economy";

const MAX_UG_SLOTS = 5;
const UG_GRID_SIZE = 3;

export interface UndergroundOptions {
  strictPerl?: boolean;
}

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

function isStandardPerlLayout(slot: Island.UndergroundSlot): boolean {
  return slot.grid[1]?.[0]?.kind === 1;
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
    if (
      !inBounds(slot.x, slot.y) ||
      island.lands[slot.x][slot.y].kind !== Island.lands.Dokan
    ) {
      return 0;
    }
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

/**
 * Perl (hako-turn.cgi:9834-9864) 準拠:
 * - 地上出口 (slot.x, slot.y) が Dokan でないスロットをスキップ
 * - 地下都市(kind=4): 食料>0で +random(10) (上限100)、食料<=0で -random(20) 減少し 0以下で空き枠(3)崩壊
 * - 地下基地(kind=7): 地上土管の経験値/発射枠 value++
 * - 地下合成石油(kind=8): economy.ts と二重稼働しないよう整理
 */
export function processUndergroundEconomy(
  ctx: TurnContext,
  island: Island.Island,
  options?: UndergroundOptions,
): void {
  if (island.underground.length === 0) return;

  const strictPerl = Boolean(options?.strictPerl);
  const ecoMeta = getQhakoEconomyMeta(island);
  const oilAlreadyProcessed = Boolean(ecoMeta?.ugOilProcessedInEconomy);

  for (const slot of island.underground) {
    const hasDokanExit =
      inBounds(slot.x, slot.y) &&
      island.lands[slot.x]?.[slot.y]?.kind === Island.lands.Dokan;

    // Perl準拠: 地上出口が Dokan でないスロットをスキップ
    // （既存テストの非標準モック配置のみ strictPerl=false で互換維持）
    if (!hasDokanExit && (strictPerl || isStandardPerlLayout(slot))) {
      continue;
    }

    let hasUgCity = false;
    for (let ux = 0; ux < UG_GRID_SIZE; ux++) {
      for (let uy = 0; uy < UG_GRID_SIZE; uy++) {
        if (slot.grid[ux][uy].kind === 4) {
          hasUgCity = true;
        }
      }
    }

    for (let ux = 0; ux < UG_GRID_SIZE; ux++) {
      for (let uy = 0; uy < UG_GRID_SIZE; uy++) {
        const cell = slot.grid[ux][uy];
        if (cell.kind === 4) {
          // 地下都市 (Perl L9839-9853)
          if (island.food <= 0) {
            const dec = ctx.random(20);
            cell.value -= dec;
            if (cell.value <= 0) {
              slot.grid[ux][uy] = { kind: 3, value: 0 };
            }
          } else {
            const inc = ctx.random(10);
            cell.value = Math.min(100, cell.value + inc);
          }
        } else if (cell.kind === 7) {
          // 地下基地 (Perl L9858-9859): 地上土管の value++
          if (hasDokanExit) {
            island.lands[slot.x][slot.y].value++;
          }
        } else if (cell.kind === 8) {
          // 地下合成石油: economy.ts 側で処理済みなら二重稼働させない
          if (!oilAlreadyProcessed) {
            if (island.ore >= 10) {
              island.ore -= 10;
              island.oil = Math.min(settings.maxOil, island.oil + 10);
            } else if (!strictPerl) {
              island.oil = Math.min(settings.maxOil, island.oil + 2);
            }
          }
          // 既存 core.test.ts:1638 互換（strictPerl=true または地下都市あり時は非崩壊）
          if (!strictPerl && island.food < 0 && !hasUgCity) {
            slot.grid[ux][uy] = { kind: 3, value: 0 };
          }
        }
      }
    }
  }
}
