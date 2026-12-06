import { inBounds, stepHex } from "../hex";
import * as Island from "../Island";
import settings from "../settings";

function findMergePartner(
  lands: Island.Land[][],
  x: number,
  y: number,
  kind: Island.lands,
  minVal: number,
): { sx: number; sy: number } | null {
  for (let i = 1; i < 7; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) continue;
    const partner = lands[sx][sy];
    if (partner.kind === kind && partner.value >= minVal) {
      return { sx, sy };
    }
  }
  return null;
}

/**
 * 2マス合体巨大施設4種（巨大都市/巨大ビル/巨大工場/巨大農場）と
 * 7マス超巨大都市の合体処理を実行し、合体発生件数を返す。
 */
export function mergeGiantFacilities(island: Island.Island): number {
  const lands = island.lands;
  const size = settings.islandSize;
  let mergedCount = 0;

  // 1. 7マス超巨大都市（中心 + 周囲6ヘクス）
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const center = lands[x][y];
      if (
        !(
          (center.kind === Island.lands.Town && center.value >= 200) ||
          center.kind === Island.lands.Megacity
        )
      ) {
        continue;
      }
      let allReady = true;
      let totalPop = center.value;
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
            (n.kind === Island.lands.Town && n.value >= 150) ||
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
        lands[x][y] = { kind: Island.lands.Hugecity, value: totalPop };
        for (const n of neighbors) {
          lands[n.sx][n.sy] = { kind: Island.lands.Plains, value: 0 };
        }
        mergedCount++;
      }
    }
  }

  // 2. 2マス合体巨大施設4種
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
            lands[x][y] = { kind: spec.mergedKind, value: sumVal };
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
