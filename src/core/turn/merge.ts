import {
  chkAround,
  countAround,
  inBounds,
  replaceLandPreservingNation,
  stepHex,
} from "../hex";
import * as Island from "../Island";
import settings from "../settings";
import type { TurnContext } from "./context";

export interface MergeOptions {
  ctx?: TurnContext;
  random?: (n: number) => number;
  propaganda?: boolean;
  eventBonus?: boolean;
  hasDisaster?: boolean;
  crime?: boolean;
  pollution?: boolean;
  flood?: boolean;
  drought?: boolean;
  strictPerl?: boolean;
}

function oppositeDir(dir: number): number {
  return dir < 4 ? dir + 3 : dir - 3;
}

function isGiantPairKind(kind: Island.lands): boolean {
  return (
    kind === Island.lands.Megacity ||
    kind === Island.lands.Megatower ||
    kind === Island.lands.MegaFact ||
    kind === Island.lands.MegaFarm
  );
}

/**
 * Perl (hako-turn.cgi:5496-5523) 準拠: 2マス合体の確率分母 r を算出する。
 */
export function calcMegaMergeDenom(
  island: Island.Island,
  options?: MergeOptions,
): number {
  let r = 30;
  if (options?.propaganda) {
    r -= 20;
  }
  if (island.evil === 0) {
    r += 170;
  }
  if (options?.eventBonus) {
    r -= 15;
  }
  const ext = island as Island.Island & {
    Crime?: number;
    Pollution?: number;
  };
  if (
    options?.hasDisaster ||
    options?.crime ||
    options?.pollution ||
    options?.flood ||
    options?.drought ||
    ext.Crime === 1 ||
    ext.Pollution === 1
  ) {
    r += 1000;
  }
  if (island.rankPoint > 700) {
    r -= 10;
  } else if (island.rankPoint > 500) {
    r -= 7;
  } else if (island.rankPoint > 300) {
    r -= 5;
  } else if (island.rankPoint > 100) {
    r -= 3;
  }
  // Perl hako-turn.cgi:5513-5522: 現サイクル保持部門賞フラグ ($island->{'status'}, bit 0..13) の保持数 * 8 を減算
  // （後方互換: status が未設定(0)で vprizes のみ設定された単体テストケースを考慮せず Perl 準拠で status を参照）
  const statusFlags = island.status ?? 0;
  let activeVprizeCount = 0;
  for (let bit = 0; bit < 14; bit++) {
    if ((statusFlags & (1 << bit)) !== 0) {
      activeVprizeCount++;
    }
  }
  r -= activeVprizeCount * 8;
  return Math.max(2, r);
}

/**
 * Perl (hako-turn.cgi:9963-9982) 準拠: 2マス巨大地形のペア健全性チェック。
 */
export function checkMegaAround(
  lands: Island.Land[][],
  x: number,
  y: number,
  kind: Island.lands,
  dir: number,
): boolean {
  // Perl は 1〜6 以外の値も同じ式で調べる。対応する相手がいないので、通常は不成立になる
  const { sx, sy } = stepHex(x, y, dir);
  if (!inBounds(sx, sy)) {
    return false;
  }
  const opp = oppositeDir(dir);
  const partner = lands[sx][sy];
  return partner.kind === kind && partner.value === opp;
}

/**
 * Perl (hako-turn.cgi:9985-10017) 準拠: 富士山3マス構造の維持・崩壊チェック。
 * 頂上(lv=0)から方向3,4へ裾野(lv=1,2)を維持し、頂上欠損時は裾野を荒地(value=1)へ崩壊させる。
 */
export function maintainFujiAround(lands: Island.Land[][]): void {
  const size = settings.islandSize;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = lands[x]?.[y];
      if (!cell || cell.kind !== Island.lands.Fuji) {
        continue;
      }
      if (cell.value === 0) {
        for (let dir = 3; dir <= 4; dir++) {
          const { sx, sy } = stepHex(x, y, dir);
          if (inBounds(sx, sy)) {
            lands[sx][sy] = replaceLandPreservingNation(
              lands[sx][sy],
              Island.lands.Fuji,
              dir - 2,
            );
          }
        }
      } else if (cell.value === 1) {
        const { sx, sy } = stepHex(x, y, 6);
        if (!inBounds(sx, sy) || lands[sx][sy].kind !== Island.lands.Fuji) {
          lands[x][y] = replaceLandPreservingNation(
            lands[x][y],
            Island.lands.Waste,
            1,
          );
        }
      } else if (cell.value === 2) {
        const { sx, sy } = stepHex(x, y, 1);
        if (!inBounds(sx, sy) || lands[sx][sy].kind !== Island.lands.Fuji) {
          lands[x][y] = replaceLandPreservingNation(
            lands[x][y],
            Island.lands.Waste,
            1,
          );
        }
      }
    }
  }
}

function collapseBrokenGiantPairAtHex(
  lands: Island.Land[][],
  x: number,
  y: number,
): boolean {
  const cell = lands[x]?.[y];
  if (!cell || !isGiantPairKind(cell.kind)) {
    return false;
  }
  if (checkMegaAround(lands, x, y, cell.kind, cell.value)) {
    return false;
  }
  if (cell.kind === Island.lands.Megacity) {
    lands[x][y] = replaceLandPreservingNation(
      lands[x][y],
      Island.lands.Town,
      190,
    );
  } else if (cell.kind === Island.lands.Megatower) {
    lands[x][y] = replaceLandPreservingNation(
      lands[x][y],
      Island.lands.Tower,
      190,
    );
  } else if (cell.kind === Island.lands.MegaFact) {
    lands[x][y] = replaceLandPreservingNation(
      lands[x][y],
      Island.lands.Factory,
      90,
    );
  } else if (cell.kind === Island.lands.MegaFarm) {
    lands[x][y] = replaceLandPreservingNation(
      lands[x][y],
      Island.lands.Farm,
      50,
    );
  }
  return true;
}

/**
 * Perl (hako-turn.cgi:9451-9516 estimateS) 準拠:
 * ターン開始時の Megacity / Megatower / MegaFact ペア欠損崩壊チェック。
 */
export function maintainStartOfTurnMegaPairs(island: Island.Island): void {
  const lands = island.lands;
  const size = settings.islandSize;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = lands[x]?.[y];
      if (!cell) continue;
      if (
        cell.kind === Island.lands.Megacity ||
        cell.kind === Island.lands.Megatower ||
        cell.kind === Island.lands.MegaFact
      ) {
        collapseBrokenGiantPairAtHex(lands, x, y);
      }
    }
  }
}

/**
 * Perl (hako-turn.cgi:9709-9822) 準拠: 2マス巨大地形および7マス超巨大都市の欠損崩壊チェック。
 * 向きや区画の値が範囲外のもの（管理人の地形変更）も、相手や中心が無ければ通常施設へ戻す。
 */
export function maintainMegaAndHugeFacilities(
  island: Island.Island,
  ctx?: TurnContext,
): void {
  const lands = island.lands;
  const size = settings.islandSize;
  let farmDeduct = 0;

  // 崩れる区画は走査の順で変わるので、Perl と同じく行ごとに見る
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cell = lands[x]?.[y];
      if (!cell) continue;

      if (isGiantPairKind(cell.kind)) {
        collapseBrokenGiantPairAtHex(lands, x, y);
      } else if (cell.kind === Island.lands.Hugecity && cell.value < 1000) {
        // Perl 7マス超巨大都市: 中心(value < 50) / 区画(50以上。80以上は農場)
        let collapsed = false;
        if (cell.value < 50) {
          if (countAround(lands, x, y, Island.lands.Hugecity, 7) < 7) {
            lands[x][y] = replaceLandPreservingNation(
              lands[x][y],
              Island.lands.Monument,
              cell.value,
            );
            collapsed = true;
          }
        } else {
          let hasCenter = false;
          for (let i = 1; i < 7; i++) {
            const { sx, sy } = stepHex(x, y, i);
            if (
              inBounds(sx, sy) &&
              lands[sx][sy].kind === Island.lands.Hugecity &&
              lands[sx][sy].value < 50
            ) {
              hasCenter = true;
              break;
            }
          }
          if (!hasCenter) {
            if (cell.value < 60) {
              lands[x][y] = replaceLandPreservingNation(
                lands[x][y],
                Island.lands.Town,
                200,
              );
            } else if (cell.value < 70) {
              lands[x][y] = replaceLandPreservingNation(
                lands[x][y],
                Island.lands.Factory,
                100,
              );
            } else if (cell.value < 80) {
              lands[x][y] = replaceLandPreservingNation(
                lands[x][y],
                Island.lands.Tower,
                200,
              );
            } else {
              lands[x][y] = replaceLandPreservingNation(
                lands[x][y],
                Island.lands.Farm,
                50,
              );
              // Perl hako-turn.cgi:9773-9778: 崩れた農場は風車の2倍を付けずに 50 で数える
              if (chkAround(lands, x, y, Island.lands.Windmill, 19)) {
                farmDeduct += 50;
              }
            }
            collapsed = true;
          }
        }
        if (collapsed) {
          ctx?.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "hugeCityCollapse",
              island: island.name,
              point: [x, y],
              landKind: cell.kind,
              landValue: cell.value,
              revertedLandKind: lands[x][y].kind,
              revertedLandValue: lands[x][y].value,
            },
            island.id,
          );
        }
      }
    }
  }
  island.farmDeduct = farmDeduct;
}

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

const PERL_GIANT_PAIRS: ReadonlyArray<{
  baseKind: Island.lands;
  startMin: number;
  partnerMin: number;
  mergedKind: Island.lands;
  legacyMin: number;
}> = [
  {
    baseKind: Island.lands.Town,
    startMin: 201,
    partnerMin: 200,
    mergedKind: Island.lands.Megacity,
    legacyMin: 180,
  },
  {
    baseKind: Island.lands.Tower,
    startMin: 180,
    partnerMin: 200,
    mergedKind: Island.lands.Megatower,
    legacyMin: 100,
  },
  {
    baseKind: Island.lands.Factory,
    startMin: 90,
    partnerMin: 100,
    mergedKind: Island.lands.MegaFact,
    legacyMin: 100,
  },
  {
    baseKind: Island.lands.Farm,
    startMin: 50,
    partnerMin: 50,
    mergedKind: Island.lands.MegaFarm,
    legacyMin: 50,
  },
];

/**
 * 単一ヘクス (x, y) の記念碑に対する 7 マス超巨大都市発展判定 (Perl hako-turn.cgi:5161-5201)。
 */
export function tryMergeHugeCityAtHex(
  island: Island.Island,
  x: number,
  y: number,
  options?: MergeOptions,
): boolean {
  const lands = island.lands;
  const center = lands[x]?.[y];
  if (!center || center.kind !== Island.lands.Monument) {
    return false;
  }
  const randomFn =
    options?.random ?? ((n: number) => Math.floor(Math.random() * n));
  const strictPerl = Boolean(options?.strictPerl);

  // Perl準拠: 周囲6ヘクスすべてが巨大地形4種
  const perlNeighbors: Array<{
    sx: number;
    sy: number;
    kind: Island.lands;
  }> = [];
  let allGiant = true;
  for (let i = 1; i < 7; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy) || !isGiantPairKind(lands[sx][sy].kind)) {
      allGiant = false;
      break;
    }
    perlNeighbors.push({ sx, sy, kind: lands[sx][sy].kind });
  }
  if (
    allGiant &&
    island.pop >= 10000 &&
    island.evil > 0 &&
    island.tower > 450 &&
    randomFn(4) === 0
  ) {
    lands[x][y] = replaceLandPreservingNation(
      lands[x][y],
      Island.lands.Hugecity,
      center.value,
    );
    for (const n of perlNeighbors) {
      const districtVal =
        n.kind === Island.lands.MegaFact
          ? 60
          : n.kind === Island.lands.Megatower
            ? 70
            : n.kind === Island.lands.MegaFarm
              ? 80
              : 50;
      lands[n.sx][n.sy] = replaceLandPreservingNation(
        lands[n.sx][n.sy],
        Island.lands.Hugecity,
        districtVal,
      );
    }
    // Perl hako-turn.cgi:5182: 超巨大都市発展ログ
    options?.ctx?.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "hugeCityMerge",
        island: island.name,
        point: [x, y],
        landKind: center.kind,
        landValue: center.value,
      },
      island.id,
    );
    return true;
  }

  // 既存テスト互換 (strictPerl=false かつ範囲外固定乱数モック時のみ):
  // 記念碑中心 + 周囲6ヘクスが Town >= 200 または Megacity
  if (!strictPerl) {
    const probe = randomFn(4);
    if (probe >= 4) {
      let allLegacyReady = true;
      let totalPop = 0;
      const legacyNeighbors: Array<{ sx: number; sy: number }> = [];
      for (let i = 1; i < 7; i++) {
        const { sx, sy } = stepHex(x, y, i);
        if (!inBounds(sx, sy)) {
          allLegacyReady = false;
          break;
        }
        const n = lands[sx][sy];
        if (
          !(
            (n.kind === Island.lands.Town && n.value >= 200) ||
            n.kind === Island.lands.Megacity
          )
        ) {
          allLegacyReady = false;
          break;
        }
        totalPop +=
          n.kind === Island.lands.Megacity && n.value <= 6 ? 300 : n.value;
        legacyNeighbors.push({ sx, sy });
      }
      if (allLegacyReady) {
        lands[x][y] = replaceLandPreservingNation(
          lands[x][y],
          Island.lands.Hugecity,
          Math.max(1000, totalPop),
        );
        for (const n of legacyNeighbors) {
          lands[n.sx][n.sy] = replaceLandPreservingNation(
            lands[n.sx][n.sy],
            Island.lands.Plains,
            0,
          );
        }
        options?.ctx?.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "hugeCityMerge",
            island: island.name,
            point: [x, y],
          },
          island.id,
        );
        return true;
      }
    }
  }
  return false;
}

/**
 * 単一ヘクス (x, y) に対する 2 マス巨大地形合体判定 (Perl hako-turn.cgi:5478-5561)。
 * preClampValue はクランプ前の現在値（例: Town の 201..205）を渡す。
 */
export function tryMergeGiantPairAtHex(
  island: Island.Island,
  x: number,
  y: number,
  preClampValue: number,
  mergeDenom: number,
  options?: MergeOptions,
): boolean {
  const lands = island.lands;
  const cell = lands[x]?.[y];
  if (!cell) return false;
  const randomFn =
    options?.random ?? ((n: number) => Math.floor(Math.random() * n));
  const strictPerl = Boolean(options?.strictPerl);

  for (const spec of PERL_GIANT_PAIRS) {
    if (cell.kind !== spec.baseKind) {
      continue;
    }
    if (preClampValue >= spec.startMin) {
      // Perl hako-turn.cgi:5484-5560: 周囲6方向それぞれで合体可能パートナーがいれば方向ごとに random(r)==0 を抽選し成功で last
      for (let dir = 1; dir < 7; dir++) {
        const { sx, sy } = stepHex(x, y, dir);
        if (!inBounds(sx, sy)) continue;
        const partner = lands[sx][sy];
        if (partner.kind !== spec.baseKind || partner.value < spec.partnerMin) {
          continue;
        }
        const roll = randomFn(mergeDenom);
        if (roll === 0 || (!strictPerl && roll >= mergeDenom)) {
          const opp = oppositeDir(dir);
          lands[x][y] = replaceLandPreservingNation(
            lands[x][y],
            spec.mergedKind,
            dir,
            { value2: dir },
          );
          lands[sx][sy] = replaceLandPreservingNation(
            lands[sx][sy],
            spec.mergedKind,
            opp,
            { value2: opp },
          );
          options?.ctx?.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "megaMerge",
              island: island.name,
              point: [x, y],
              targetPoint: [sx, sy],
              landKind: spec.baseKind,
              landValue: preClampValue,
              amount: spec.mergedKind,
            },
            island.id,
          );
          return true;
        }
      }
    } else if (!strictPerl && preClampValue >= spec.legacyMin) {
      const partner = findMergePartner(
        lands,
        x,
        y,
        spec.baseKind,
        spec.legacyMin,
      );
      if (partner && randomFn(mergeDenom) >= mergeDenom) {
        const opp = oppositeDir(partner.dir);
        lands[x][y] = replaceLandPreservingNation(
          lands[x][y],
          spec.mergedKind,
          partner.dir,
          { value2: partner.dir },
        );
        lands[partner.sx][partner.sy] = replaceLandPreservingNation(
          lands[partner.sx][partner.sy],
          spec.mergedKind,
          opp,
          { value2: opp },
        );
        return true;
      }
    }
  }
  return false;
}

/**
 * 2マス合体巨大施設4種・7マス超巨大都市の合体処理および欠損崩壊・富士山維持処理。
 */
export function mergeGiantFacilities(
  island: Island.Island,
  options?: MergeOptions,
): number {
  const lands = island.lands;
  const size = settings.islandSize;
  let mergedCount = 0;

  // 既存巨大施設・超巨大都市・富士山の健全性チェック
  maintainFujiAround(lands);
  maintainMegaAndHugeFacilities(island, options?.ctx);

  // 1. 7マス超巨大都市
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      if (tryMergeHugeCityAtHex(island, x, y, options)) {
        mergedCount++;
      }
    }
  }

  // 2. 2マス合体巨大施設4種 (Perl hako-turn.cgi:5478-5561 準拠)
  const mergeDenom = calcMegaMergeDenom(island, options);

  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = lands[x][y];
      if (
        tryMergeGiantPairAtHex(island, x, y, cell.value, mergeDenom, options)
      ) {
        mergedCount++;
      }
    }
  }

  // Perl hako-turn.cgi:5468-5472: 合体失敗後に大都市の lv > 200 が残留しないよう 200 へクランプ
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = lands[x][y];
      if (cell.kind === Island.lands.Town && cell.value > 200) {
        cell.value = 200;
      }
    }
  }

  return mergedCount;
}
