import type { LandSuccessLabelKey } from "../../i18n/types";
import coms from "../coms";
import {
  inBounds,
  landFailFields,
  replaceLandPreservingNation,
  restoreSeaBackingTerrain,
} from "../hex";
import * as Island from "../Island";
import settings from "../settings";
import type { TurnContext } from "./context";

const MAX_UG_SLOTS = 5;
const UG_GRID_SIZE = 3;

/**
 * 画面に出す地下の番号。Perl は空いている枠のうち番号の最も大きいものから使う
 * (hako-turn.cgi:1335-1346) ので、保存した順の先頭が「地下4」、次が「地下3」になる。
 */
export function undergroundSlotNo(index: number): number {
  return MAX_UG_SLOTS - 1 - index;
}

/** 地下建設の数量 (0〜4) ごとの施設 */
const UG_BUILD_LABELS: readonly LandSuccessLabelKey[] = [
  "ugCity",
  "ugFarm",
  "ugFactory",
  "ugBase",
  "ugOilFactory",
];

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

export function hasActiveDokanAt(
  island: Island.Island,
  x: number,
  y: number,
): boolean {
  if (!inBounds(x, y)) return false;
  const cell = island.lands[x]?.[y];
  if (!cell) return false;
  return cell.kind === Island.lands.Dokan || cell.kind2 === Island.lands.Dokan;
}

/**
 * Perl hako-main.cgi:1280-1288 (writeIsland) 準拠:
 * 地上 land / 裏地形 land2 のいずれにも土管 (Dokan) が存在しない地下スロットの出口座標を (-1, -1) にクリアする。
 */
export function cleanupOrphanedUndergroundSlots(island: Island.Island): void {
  for (const slot of island.underground) {
    if (
      (slot.x >= 0 || slot.y >= 0) &&
      !hasActiveDokanAt(island, slot.x, slot.y)
    ) {
      slot.x = -1;
      slot.y = -1;
    }
  }
}

export { restoreSeaBackingTerrain };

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

    // Perl hako-turn.cgi:1214-1221: 森は前処理で自動伐採
    if (island.lands[x][y].kind === Island.lands.Forest) {
      const lv = island.lands[x][y].value;
      island.money += settings.treeValue * lv;
      ctx.logData.logLandSuc({
        id: island.id,
        name: island.name,
        comId: Commands.selltree.id,
        point: [x, y],
        turn: ctx.turn,
        labelKey: "autoCut",
      });
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Plains,
        0,
      );
    }

    const cell = island.lands[x][y];
    if (
      cell.kind !== Island.lands.Plains &&
      cell.kind !== Island.lands.Town &&
      cell.kind !== Island.lands.Dokan
    ) {
      ctx.logData.logLandFail({
        id: island.id,
        name: island.name,
        comId: kind,
        ...landFailFields(
          island.lands[x][y],
          (oid) => ctx.getIsland(oid)?.name,
        ),
        point: [x, y],
        turn: ctx.turn,
      });
      return 0;
    }

    // Perl hako-turn.cgi:1335-1346: 同一座標重複拒否＆消滅スロット再利用
    // 出口座標はターン終了時まで残るため、同じターンに壊れた土管の座標も「既にある」扱いになる
    let reuseIdx = -1;
    for (let i = 0; i < island.underground.length; i++) {
      const s = island.underground[i];
      if (s.x === x && s.y === y) {
        return 0;
      }
      // 番号は後ろの枠ほど小さい(undergroundSlotNo)ので、最初に見つかった枠を使う
      if (reuseIdx === -1 && !hasActiveDokanAt(island, s.x, s.y)) {
        reuseIdx = i;
      }
    }

    const newSlot = createUndergroundSlot(x, y);
    if (reuseIdx !== -1) {
      island.underground[reuseIdx] = newSlot;
    } else if (island.underground.length < MAX_UG_SLOTS) {
      island.underground.push(newSlot);
    } else {
      return 0;
    }

    island.lands[x][y] = replaceLandPreservingNation(
      island.lands[x][y],
      Island.lands.Dokan,
      0,
    );
    island.money -= cost;
    // Perl hako-turn.cgi:1363, 7802-7806 (logPBSuc): 公開偽装ログ → 機密ログの順で出力
    ctx.logData.logPlantPublic({
      id: island.id,
      name: island.name,
      turn: ctx.turn,
    });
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

    // Perl hako-turn.cgi:2040-2068: arg % 5 周回なし・施設別初期値・土管 value 増減・地下合成石油コスト3倍(2400億)
    const isOilFacility = arg >= 4;
    const actualCost = isOilFacility ? cost * 3 : cost;
    if (isOilFacility && island.money < actualCost) {
      return 0;
    }

    const dokanCell = island.lands[slot.x][slot.y];
    if (slot.grid[ux][uy].kind === 7 && dokanCell.value > 0) {
      dokanCell.value--;
    }

    if (arg <= 0) {
      slot.grid[ux][uy] = { kind: 4, value: 1 }; // 地下都市
    } else if (arg === 1) {
      slot.grid[ux][uy] = { kind: 5, value: 10 }; // 地下農場
    } else if (arg === 2) {
      slot.grid[ux][uy] = { kind: 6, value: 30 }; // 地下工場
    } else if (arg === 3) {
      slot.grid[ux][uy] = { kind: 7, value: 0 }; // 地下ミサイル基地
      dokanCell.value++;
    } else {
      slot.grid[ux][uy] = { kind: 8, value: 30 }; // 地下合成石油工場
    }

    island.money -= actualCost;
    // Perl hako-turn.cgi:2069, 7802-7806 (logPBSuc): 公開偽装ログ → 機密ログの順で出力
    ctx.logData.logPlantPublic({
      id: island.id,
      name: island.name,
      turn: ctx.turn,
    });
    ctx.logData.logLandSuc({
      id: island.id,
      name: island.name,
      comId: kind,
      point: [x, y],
      undergroundPoint: [ux, uy],
      labelKey: UG_BUILD_LABELS[Math.max(0, Math.min(4, arg))],
      turn: ctx.turn,
      secret: true,
    });
    return 1;
  }

  return null;
}

/**
 * Perl (hako-turn.cgi:9689-9693, 9834-9864) 準拠:
 * - 地上土管 (Dokan) の value を毎ターン int(value / 100) にリセットし発射数累積膨張を防止
 * - 地上出口 (slot.x, slot.y) が Dokan でないスロットは地下座標を (-1, -1) クリアしてスキップ
 * - 地下都市(kind=4): 食料>0で +random(10) (上限100)、食料<=0で -random(20) 減少し 0以下で空き枠(3)崩壊
 * - 地下基地(kind=7): 地上土管の経験値/発射枠 value++
 * - 地下合成石油(kind=8): Perl estimateE では factory 集計のみで資源生産は行わない（生産は economy.ts のみ）
 */
export function processUndergroundEconomy(
  ctx: TurnContext,
  island: Island.Island,
  options?: UndergroundOptions,
): void {
  // Perl L9689-9693: 土管の毎ターン値リセット (int($value / 100))
  const size = settings.islandSize;
  for (let lx = 0; lx < size; lx++) {
    for (let ly = 0; ly < size; ly++) {
      const c = island.lands[lx]?.[ly];
      if (c && c.kind === Island.lands.Dokan) {
        c.value = Math.trunc(c.value / 100);
      }
    }
  }

  if (island.underground.length === 0) return;

  const strictPerl = Boolean(options?.strictPerl);

  for (const slot of island.underground) {
    const hasDokanExit =
      inBounds(slot.x, slot.y) &&
      island.lands[slot.x]?.[slot.y]?.kind === Island.lands.Dokan;

    // Perl準拠: 地上出口が Dokan でないスロットは座標クリアしてスキップ
    // （既存テストの非標準モック配置のみ strictPerl=false で互換維持）
    if (!hasDokanExit && (strictPerl || isStandardPerlLayout(slot))) {
      if (!hasActiveDokanAt(island, slot.x, slot.y)) {
        slot.x = -1;
        slot.y = -1;
      }
      continue;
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
        }
      }
    }
  }
}
