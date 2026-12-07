import { inBounds, stepHex } from "../hex";
import * as Island from "../Island";
import settings from "../settings";

function findMergePartner(
  lands: Island.Land[][],
  x: number,
  y: number,
  kind: Island.lands,
  minVal: number,
): { sx: number; sy: number; dir: number } | null {
  for (let i = 1; i < 7; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) continue;
    const partner = lands[sx][sy];
    if (partner.kind === kind && partner.value >= minVal) {
      return { sx, sy, dir: i };
    }
  }
  return null;
}

/**
 * 2マス合体巨大施設4種（巨大都市/巨大ビル/巨大工場/巨大農場、方角1..6をvalue2へ保持）と
 * 7マス超巨大都市（Perl原本準拠: 記念碑中心＋周囲6ヘクスが都市Lv200または巨大都市）の合体処理。
 */
export function mergeGiantFacilities(island: Island.Island): number {
  const lands = island.lands;
  const size = settings.islandSize;
  let mergedCount = 0;

  // 1. 7マス超巨大都市（記念碑中心 + 周囲6ヘクスが都市>=200 または 巨大都市）
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const center = lands[x][y];
      if (center.kind !== Island.lands.Monument) {
        continue;
      }
      let allReady = true;
      let totalPop = 0;
      const neighbors: Array<{ sx: number; sy: number }> = [];
      for (let i = 1; i < 7; i++) {
        const { sx, sy } = stepHex(x, y, i);
        if (!inBounds(sx, sy)) {
          allReady = false;
          break;
        }
        const n = lands[sx][sy];
        if (
          !(
            (n.kind === Island.lands.Town && n.value >= 200) ||
            n.kind === Island.lands.Megacity
          )
        ) {
          allReady = false;
          break;
        }
        totalPop += n.value;
        neighbors.push({ sx, sy });
      }
      if (allReady) {
        lands[x][y] = {
          kind: Island.lands.Hugecity,
          value: Math.max(1000, totalPop),
        };
        for (const n of neighbors) {
          lands[n.sx][n.sy] = { kind: Island.lands.Plains, value: 0 };
        }
        mergedCount++;
      }
    }
  }

  // 2. 2マス合体巨大施設4種（合体方角 1..6 を value2 へ保持）
  const pairs: Array<{
    baseKind: Island.lands;
    minValue: number;
    mergedKind: Island.lands;
  }> = [
    {
      baseKind: Island.lands.Town,
      minValue: 180,
      mergedKind: Island.lands.Megacity,
    },
    {
      baseKind: Island.lands.Tower,
      minValue: 100,
      mergedKind: Island.lands.Megatower,
    },
    {
      baseKind: Island.lands.Factory,
      minValue: 100,
      mergedKind: Island.lands.MegaFact,
    },
    {
      baseKind: Island.lands.Farm,
      minValue: 50,
      mergedKind: Island.lands.MegaFarm,
    },
  ];

  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = lands[x][y];
      for (const spec of pairs) {
        if (cell.kind === spec.baseKind && cell.value >= spec.minValue) {
          const partner = findMergePartner(
            lands,
            x,
            y,
            spec.baseKind,
            spec.minValue,
          );
          if (partner) {
            const sumVal = cell.value + lands[partner.sx][partner.sy].value;
            lands[x][y] = {
              kind: spec.mergedKind,
              value: sumVal,
              value2: partner.dir,
            };
            lands[partner.sx][partner.sy] = {
              kind: Island.lands.Plains,
              value: 0,
            };
            mergedCount++;
            break;
          }
        }
      }
    }
  }

  return mergedCount;
}
