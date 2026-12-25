import { getLocale, type LogEvent } from "../i18n";
import * as Island from "./Island";
import {
  bigMonsterSpec,
  getBaseExpCap as computeBaseExpCap,
  expToLevel as computeExpToLevel,
  encodeBigMonsterValue,
  encodeShipValue,
  shipSpec,
} from "./lands";
import settings, { isQhakoRuleset, type WarFlagLikeHako } from "./settings";

// 周囲4ヘックス（61マス）の座標テーブル
export const AX = [
  0, 1, 1, 1, 0, -1, 0, 1, 2, 2, 2, 1, 0, -1, -1, -2, -1, -1, 0, 2, 2, 3, 3, 3,
  2, 2, 1, 0, -1, -2, -2, -3, -2, -2, -1, 0, 1, 2, 3, 3, 4, 4, 4, 3, 3, 2, 1, 0,
  -1, -2, -2, -3, -3, -4, -3, -3, -2, -2, -1, 0, 1,
] as const;
export const AY = [
  0, -1, 0, 1, 1, 0, -1, -2, -1, 0, 1, 2, 2, 2, 1, 0, -1, -2, -2, -3, -2, -1, 0,
  1, 2, 3, 3, 3, 3, 2, 1, 0, -1, -2, -3, -3, -3, -4, -3, -2, -1, 0, 1, 2, 3, 4,
  4, 4, 4, 4, 3, 2, 1, 0, -1, -2, -3, -4, -4, -4, -4,
] as const;

export const HEX_RANGE_1 = 7;
export const HEX_RANGE_2 = 19;
export const HEX_RANGE_3 = 37;
export const HEX_RANGE_4 = 61;

// 統一海判定テーブル（@HseaChk: 0=陸, 1=海/海底基地/油田, 2=艦船, 3=防波堤）
export const SEA_CHECK_TABLE: readonly (0 | 1 | 2 | 3)[] = [
  1,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  1,
  1,
  0,
  0,
  0,
  0,
  0,
  0,
  0, // 0..19
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0, // 20..39
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  3,
  3,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0, // 40..59 (49,50=防波堤)
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0, // 60..79
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0,
  0, // 80..99
  0,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2, // 100..119 (101..119=艦船)
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  2,
  0, // 120..139 (120..138=艦船)
];

export function getSeaCheckType(kind: number): 0 | 1 | 2 | 3 {
  if (kind < 0 || kind >= SEA_CHECK_TABLE.length) {
    return 0;
  }
  return SEA_CHECK_TABLE[kind];
}

export function isSeaKind(kind: number, excludeBreakwater = false): boolean {
  const chk = getSeaCheckType(kind);
  if (chk === 3 && excludeBreakwater) {
    return false;
  }
  return chk > 0;
}

/**
 * hakojs では海底都市 (Sea + kind2=Town)・海底農場 (Sea + kind2=Farm) を
 * Sea セルの裏地形スロットで保持している (Perl 版では $HlandOil, lv >= 10)。
 */
export function isUnderseaCityOrFarm(cell: Island.Land): boolean {
  return (
    cell.kind === Island.lands.Sea &&
    (cell.kind2 === Island.lands.Town || cell.kind2 === Island.lands.Farm)
  );
}

/** 船の下の地形を裏地形として持ちうるマス (海系・艦船と、船を踏んだ怪獣) */
function canHoldBackingTerrain(kind: Island.lands): boolean {
  return (
    isSeaKind(kind) ||
    kind === Island.lands.Monster ||
    kind === Island.lands.KInora
  );
}

/**
 * 地形を置き換えた後も残す裏地形 (Perl の land2 / landValue2) を返す。無ければ null。
 * 海底都市・海底農場 (Sea + kind2=Town/Farm) は施設そのものなので裏地形ではない。
 * 沈んだ船の下にあった場合は、Sea のままで施設と区別できるよう Oil 表現に直す。
 */
function carryBackingTerrain(
  prev: Island.Land,
  nextKind: Island.lands,
): Pick<Island.Land, "kind2" | "value2"> | null {
  if (
    isUnderseaCityOrFarm(prev) ||
    !canHoldBackingTerrain(prev.kind) ||
    !canHoldBackingTerrain(nextKind)
  ) {
    return null;
  }
  const kind2 = prev.kind2 ?? Island.lands.Sea;
  const value2 = prev.value2 ?? 0;
  if (kind2 === Island.lands.Town) {
    return { kind2: Island.lands.Oil, value2: Math.max(35, value2) };
  }
  if (kind2 === Island.lands.Farm) {
    return {
      kind2: Island.lands.Oil,
      value2: Math.min(34, Math.max(10, value2)),
    };
  }
  return kind2 !== Island.lands.Sea || value2 !== 0 ? { kind2, value2 } : null;
}

/**
 * マスの地形を置き換える。Perl は占有 ($island->{'nation'}) を地形と別の配列に持ち、
 * 消すのはターン杯の清算と降伏 (hako-turn.cgi:9617, 9906) だけなので、占有を引き継ぐ。
 * 裏地形も別の配列なので引き継ぎ、海になったマスはターン末に restoreSeaBackingTerrain が戻す。
 * 裏地形を消す・差し替えるときは extra を渡す。
 */
export function replaceLandPreservingNation(
  prev: Island.Land,
  kind: Island.lands,
  value: number,
  extra?: Pick<Island.Land, "kind2" | "value2">,
): Island.Land {
  const next: Island.Land = {
    kind,
    value,
    ...(extra ?? carryBackingTerrain(prev, kind)),
  };
  if (prev.nation !== undefined) {
    next.nation = prev.nation;
  }
  return next;
}

/**
 * Perl hako-turn.cgi:9622-9630 (estimateE) 準拠:
 * 海地形 (Sea) の裏地形 (kind2 / value2) が海以外または非0なら自動復帰する。
 * ただし hakojs では海底都市 (Sea + kind2=Town)・海底農場 (Sea + kind2=Farm) を
 * 裏地形スロットで保持しているため除外する。
 * 戻したマスは次のターン末まで集計に入らないので、island.restoredCells に記録する。
 */
export function restoreSeaBackingTerrain(island: Island.Island): void {
  const restored: Array<[number, number]> = [];
  const size = settings.islandSize;
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = island.lands[x]?.[y];
      if (!cell) continue;
      if (cell.kind === Island.lands.Sea) {
        if (isUnderseaCityOrFarm(cell)) {
          continue;
        }
        const kind2 = cell.kind2 ?? Island.lands.Sea;
        const value2 = cell.value2 ?? 0;
        if (kind2 !== Island.lands.Sea || value2 !== 0) {
          if (kind2 === Island.lands.Oil && value2 >= 10) {
            // 海底都市・海底農場は hakojs の表現 (Sea + kind2=Town/Farm) へ戻す
            cell.value = 0;
            cell.kind2 = value2 >= 35 ? Island.lands.Town : Island.lands.Farm;
          } else {
            cell.kind = kind2;
            cell.value = value2;
            cell.kind2 = Island.lands.Sea;
            cell.value2 = 0;
          }
          restored.push([x, y]);
        }
      }
    }
  }
  if (restored.length > 0) {
    island.restoredCells = [...(island.restoredCells ?? []), ...restored];
  }
}

/**
 * 前のターン末に裏地形から戻ったマスか。Perl の estimateE は集計した後で地形を戻すので
 * (hako-turn.cgi:9622-9630)、農場・養殖場・ミサイル保有数は次のターン末まで数えない。
 */
export function isRestoredCell(
  island: Island.Island,
  x: number,
  y: number,
): boolean {
  return (
    island.restoredCells?.some(([rx, ry]) => rx === x && ry === y) ?? false
  );
}

/**
 * ログ出力用の地形種別・値を解決する。
 * 海底都市 (Sea + kind2=Town)・海底農場 (Sea + kind2=Farm) は
 * getLandName が認識する Oil (lv>=35 / 10..34) にマッピングする。
 */
export function resolveUnderseaLogLand(cell: Island.Land): {
  landKind: number;
  landValue: number;
} {
  if (isUnderseaCityOrFarm(cell)) {
    return {
      landKind: Island.lands.Oil,
      landValue:
        cell.kind2 === Island.lands.Town
          ? Math.max(35, cell.value2 ?? 35)
          : Math.min(34, Math.max(10, cell.value2 ?? 10)),
    };
  }
  return { landKind: cell.kind, landValue: cell.value };
}

export function seaAround(
  land: Island.Land[][],
  x: number,
  y: number,
  range: number,
  excludeBreakwater = false,
): number {
  let count = 0;
  for (let i = 0; i < range; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) {
      count++;
    } else if (isSeaKind(land[sx][sy].kind, excludeBreakwater)) {
      count++;
    }
  }
  return count;
}

export function stepHex(
  x: number,
  y: number,
  dirIndex: number,
): { sx: number; sy: number } {
  let sx = x + AX[dirIndex];
  const sy = y + AY[dirIndex];
  // 行による位置調整 (Perl の % は負の y でも 1 を返すため、-1 % 2 === -1 の JS では !== 0 で判定する)
  if (sy % 2 === 0 && y % 2 !== 0) {
    sx--;
  }
  return { sx, sy };
}

export function inBounds(x: number, y: number): boolean {
  return x >= 0 && x < settings.islandSize && y >= 0 && y < settings.islandSize;
}

// 範囲内の地形をチェックする (Perl chkAround)
export function chkAround(
  land: Island.Land[][],
  x: number,
  y: number,
  kind: number,
  range: number,
): boolean {
  for (let i = 0; i < range; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) {
      if (kind === Island.lands.Sea) {
        return true;
      }
    } else if (land[sx][sy].kind === kind) {
      return true;
    }
  }
  return false;
}

// 範囲内の地形をチェックする拡張版 (Perl hako-turn.cgi:7173 chkAroundEX)
export function chkAroundEX(
  land: Island.Land[][],
  x: number,
  y: number,
  kind: number,
  lv: number,
  range: number,
): boolean {
  for (let i = 0; i < range; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) {
      if (kind === Island.lands.Sea) {
        return true;
      }
    } else if (lv < 10) {
      if (land[sx][sy].kind === kind && land[sx][sy].value === lv) {
        return true;
      }
    } else if (land[sx][sy].kind === kind && land[sx][sy].value >= lv) {
      return true;
    }
  }
  return false;
}

// 範囲内の地形を数える
export function countAround(
  land: Island.Land[][],
  x: number,
  y: number,
  kind: number,
  range: number,
): number {
  let count = 0;
  for (let i = 0; i < range; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) {
      // 範囲外の場合
      if (kind === Island.lands.Sea) {
        // 海なら加算
        count++;
      }
    } else if (land[sx][sy].kind === kind) {
      // 範囲内の場合
      count++;
    }
  }
  return count;
}

// 範囲内の地形を数える拡張版 (Perl hako-turn.cgi:7213 countAroundEX)
export function countAroundEX(
  land: Island.Land[][],
  x: number,
  y: number,
  kind: number,
  lv: number,
  range: number,
): number {
  let count = 0;
  for (let i = 0; i < range; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) {
      if (kind === Island.lands.Sea) {
        count++;
      }
    } else if (lv < 10) {
      if (land[sx][sy].kind === kind && land[sx][sy].value === lv) {
        count++;
      }
    } else if (land[sx][sy].kind === kind && land[sx][sy].value >= lv) {
      count++;
    }
  }
  return count;
}

// 周囲の町・農場系があるか判定 (Perl hako-turn.cgi:7046 countGrow: 6種対応)
export function countGrow(land: Island.Land[][], x: number, y: number): number {
  for (let i = 1; i < 7; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (inBounds(sx, sy)) {
      const k = land[sx][sy].kind;
      if (
        (k === Island.lands.Town ||
          k === Island.lands.Farm ||
          k === Island.lands.SpaceFarm ||
          k === Island.lands.MegaFarm ||
          k === Island.lands.Megacity ||
          k === Island.lands.Hugecity) &&
        land[sx][sy].value !== 1
      ) {
        return 1;
      }
    }
  }
  return 0;
}

// 怪獣の値エンコード
export function encodeMonsterValue(kind: number, hp: number): number {
  const stride = isQhakoRuleset() ? 100 : 10;
  return kind * stride + hp;
}

// 怪獣の情報
export function monsterSpec(lv: number): {
  kind: number;
  name: string;
  hp: number;
} {
  const stride = isQhakoRuleset() ? 100 : 10;
  const kind = Math.floor(lv / stride); // 種類
  const name = settings.monsterName[kind] ?? ""; // 名前
  const hp = lv - kind * stride; // 体力
  return { kind, name, hp };
}

// 艦船セルの所属島名を解決 (Perl hako-turn.cgi:8865-8872 landName)
export function resolveShipOwnerName(
  landKind: number,
  landValue: number,
  getIslandName: (islandId: number) => string | undefined,
): string | undefined {
  if (landKind < Island.lands.Pirate || landKind > Island.lands.BalloonS) {
    return undefined;
  }
  const { ownerId } = shipSpec(landValue);
  if (ownerId <= 0) {
    return undefined;
  }
  return getIslandName(ownerId);
}

/** ログに載せる地形。船は所属の島名を添える */
export function landLogFields(
  landKind: number,
  landValue: number,
  getIslandName: (islandId: number) => string | undefined,
): { landKind: number; landValue: number; landOwner?: string } {
  const landOwner = resolveShipOwnerName(landKind, landValue, getIslandName);
  return { landKind, landValue, ...(landOwner ? { landOwner } : {}) };
}

/** 予定地に建てられないときのログに載せる地形。海底都市・海底農場は「海」にしない */
export function landFailFields(
  cell: Island.Land,
  getIslandName: (islandId: number) => string | undefined,
): ReturnType<typeof landLogFields> {
  const { landKind, landValue } = resolveUnderseaLogLand(cell);
  return landLogFields(landKind, landValue, getIslandName);
}

// 地形の呼び方
export function landName(
  land: number,
  lv: number,
  localeCode?: string,
  ownerIslandName?: string,
): string {
  return getLocale(localeCode).lands.name(land, lv, ownerIslandName);
}

// 経験値からレベルを算出
export function expToLevel(
  land: Island.Land,
  warModeOrHako?: boolean | WarFlagLikeHako,
): number {
  return computeExpToLevel(
    land.kind,
    land.value,
    settings.baseLevelUp,
    settings.sBaseLevelUp,
    warModeOrHako,
  );
}

// 基地のレベル（発射可能ミサイル数）が上限に達する経験値上限を算出
export function getBaseExpCap(
  kind: Island.lands,
  warModeOrHako?: boolean | WarFlagLikeHako,
): number {
  return computeBaseExpCap(
    kind,
    settings.baseLevelUp,
    settings.sBaseLevelUp,
    warModeOrHako,
  );
}

// まだ基地の場合のみ経験値を加算（ミサイル数上限に達している場合は増やさない）
export function addBaseExp(
  island: Island.Island,
  bx: number,
  by: number,
  delta: number,
  warModeOrHako?: boolean | WarFlagLikeHako,
): void {
  if (delta <= 0) return;
  const cell = island.lands[bx][by];
  if (cell.kind === Island.lands.Base || cell.kind === Island.lands.Sbase) {
    const cap = getBaseExpCap(cell.kind, warModeOrHako);
    if (cell.value < cap) {
      cell.value = Math.min(cap, cell.value + delta);
    }
  }
}

// Perl estimateE (hako-turn.cgi:9646-9648): 養殖場 (Sea, value >= 10) の規模合計 ($yousyoku)
export function countYousyoku(island: Island.Island): number {
  let total = 0;
  for (let y = 0; y < settings.islandSize; y++) {
    for (let x = 0; x < settings.islandSize; x++) {
      const cell = island.lands[x]?.[y];
      if (
        cell &&
        cell.kind === Island.lands.Sea &&
        cell.value >= 10 &&
        !isRestoredCell(island, x, y)
      ) {
        total += cell.value;
      }
    }
  }
  return total;
}

export interface EstimateIslandOptions {
  /**
   * Perl `estimateE` (ターン終了・表示用) では地下合成石油工場 (`ugCell.kind === 8`) を `island.factory` へ合算する。
   * Perl `estimateS` (ターン開始・`income` 前) では別枠 `$oilfactory` のみとし `island.factory` へは合算しない。
   * 既定値 `true` (`estimateE` 相当)。
   */
  includeUgOilInFactory?: boolean;
  /**
   * Perl `estimateE` (hako-turn.cgi:9622-9630) のみ集計後に海セル裏地形の復帰を行う。
   * Perl `estimateS` (ターン開始時) では復帰を行わない (`false`)。
   */
  restoreSeaBacking?: boolean;
  /**
   * 保存データの読み込みや管理人の地形変更など、ターン処理の外での再集計。
   * 裏地形を戻さず、直前のターン末に戻ったマスも (Perl の保存値と同じく) 数えない。
   */
  betweenTurns?: boolean;
  /**
   * Perl はターン開始時の `estimateS` (hako-turn.cgi:9487-9494) とターン終了時の `estimateE` (9796-9799) でだけ
   * 規模130以上のスラム街を町へ戻す。読み込みや管理人の地形変更での再集計では地形を変えない (既定値 `false`)。
   */
  settleSlum?: boolean;
}

const estimatedUgOilFactoryStore = new WeakMap<
  Island.Island,
  { ugOilFactory: number; factoryAtEstimate: number }
>();

/**
 * 直近の `estimateIsland()` が `island.factory` に合算した地下合成石油工場 (`ugCell.kind === 8`) の規模を返す。
 * `island.factory` が手動上書きされている場合や `includeUgOilInFactory: false` の場合は `0` を返す。
 */
export function getEstimatedUgOilInFactory(island: Island.Island): number {
  const rec = estimatedUgOilFactoryStore.get(island);
  if (!rec || rec.factoryAtEstimate !== island.factory) {
    return 0;
  }
  return rec.ugOilFactory;
}

// 人口その他の値を算出
export function estimateIsland(
  island: Island.Island,
  options?: EstimateIslandOptions,
): void {
  const includeUgOilInFactory = options?.includeUgOilInFactory ?? true;
  const betweenTurns = options?.betweenTurns ?? false;
  const restoreSeaBacking =
    !betweenTurns && (options?.restoreSeaBacking ?? true);
  if (restoreSeaBacking) {
    island.restoredCells = undefined;
  }
  let ugOilInFactory = 0;
  let pop = 0;
  let area = 0;
  let farm = 0;
  let factory = 0;
  let mountain = 0;
  let tower = 0;
  let seisei = 0;
  let bank = 0;
  let port = 0;
  let forest = 0;
  let fireStation = 0;
  let police = 0;
  let hospital = 0;
  let windmill = 0;
  let school = 0;

  const qhakoMode = isQhakoRuleset();

  // 数える
  for (let y = 0; y < settings.islandSize; y++) {
    for (let x = 0; x < settings.islandSize; x++) {
      const cell = island.lands[x]?.[y];
      if (!cell) continue;
      const kind = cell.kind;
      const value = cell.value;
      const restored = isRestoredCell(island, x, y);
      if (restored && betweenTurns) continue;

      if (qhakoMode && kind === Island.lands.Sea) {
        if (cell.kind2 === Island.lands.Town) {
          pop += cell.value2 ?? 0;
        } else if (cell.kind2 === Island.lands.Farm && !restored) {
          // 海底農場は farm に計上（10倍対象: Perl hako-turn.cgi:9665-9688）
          farm += cell.value2 ?? 0;
        }
        // Perl estimateE (hako-turn.cgi:9646-9648): 養殖場 (Sea, value >= 10) は $yousyoku として独立集計し farm/sfarm に合算しない
        continue;
      }

      if (qhakoMode && kind === Island.lands.Oil) {
        // Perl estimateS/E (hako-turn.cgi:9649-9688): Oil lv>=35 は海底都市、lv>=10 は海底農場 ($farm += $value)
        if (value >= 35) {
          pop += value;
        } else if (value >= 10 && !restored) {
          farm += value;
        }
        continue;
      }

      if (qhakoMode && kind === Island.lands.SMonument) {
        // Perl estimateS/E (hako-turn.cgi:9380, 9619): 海底記念碑 (@HseaChk=3) は area に含めず緑地カウントのみ維持
        forest++;
        continue;
      }

      const isLandTile = qhakoMode
        ? getSeaCheckType(kind) === 0
        : kind !== Island.lands.Sea &&
          kind !== Island.lands.Sbase &&
          kind !== Island.lands.Oil;

      if (isLandTile) {
        area++;
        if (kind === Island.lands.Town) {
          // Perl estimateS/E: Town は 200 上限
          pop += qhakoMode ? Math.min(200, value) : value;
        } else if (kind === Island.lands.Bigcity) {
          // Perl estimateS/E: 大都市は固定 1000 (10万人)
          pop += 1000;
        } else if (kind === Island.lands.Megacity) {
          // Perl estimateS/E: 巨大都市(2マス構造・valueは方向1..6)は 300/マス
          pop += 300;
        } else if (kind === Island.lands.Hugecity) {
          // Perl estimateS/E: 超巨大都市は区画(value)別集計
          if (value < 60) {
            pop += 400;
          } else if (value < 70) {
            factory += 200;
          } else if (value < 80) {
            tower += 300;
          } else {
            farm += chkAround(
              island.lands,
              x,
              y,
              Island.lands.Windmill,
              HEX_RANGE_2,
            )
              ? 120
              : 60;
          }
        } else if (kind === Island.lands.Tcity) {
          // Perl estimateS/E: 商業都市は人口300・商業200固定
          pop += 300;
          tower += 200;
        } else if (kind === Island.lands.Slum) {
          // Perl hako-turn.cgi:9796-9799 (estimateE): スラム人口 130 以上は町へ復帰
          if (qhakoMode && options?.settleSlum && value >= 130) {
            cell.kind = Island.lands.Town;
          }
          pop += value;
        } else if (kind === Island.lands.Farm) {
          const hasWindmill =
            qhakoMode &&
            chkAround(island.lands, x, y, Island.lands.Windmill, HEX_RANGE_2);
          farm += hasWindmill ? value * 2 : value;
        } else if (kind === Island.lands.MegaFarm) {
          // Perl estimateE: 巨大農場は 60/マス（周囲2hexに風車で2倍）
          const baseFarm = qhakoMode ? 60 : value;
          const hasWindmill =
            qhakoMode &&
            chkAround(island.lands, x, y, Island.lands.Windmill, HEX_RANGE_2);
          farm += hasWindmill ? baseFarm * 2 : baseFarm;
        } else if (kind === Island.lands.Factory) {
          factory += value;
        } else if (kind === Island.lands.MegaFact) {
          // Perl estimateS/E: 巨大工場(2マス構造・valueは方向1..6)は 200/マス
          factory += qhakoMode ? 200 : value;
        } else if (kind === Island.lands.Mountain) {
          mountain += value;
        } else if (kind === Island.lands.Tower) {
          tower += value;
        } else if (kind === Island.lands.Megatower) {
          // Perl estimateS/E: 巨大ビル(2マス構造・valueは方向1..6)は 300/マス
          tower += qhakoMode ? 300 : value;
        } else if (
          kind === Island.lands.Airport ||
          kind === Island.lands.Expo
        ) {
          // Perl estimateS/E: 空港・博覧会は商業 50
          tower += 50;
        } else if (kind === Island.lands.Seisei) {
          seisei += value;
        } else if (kind === Island.lands.Bank) {
          bank++;
        } else if (kind === Island.lands.Port) {
          // Perl estimateS/E (hako-turn.cgi:9445-9447, 9703-9705): 港は規模(value)合計をそのまま集計
          port += value;
        } else if (
          kind === Island.lands.Forest ||
          (qhakoMode &&
            (kind === Island.lands.Monument ||
              kind === Island.lands.Flower ||
              kind === Island.lands.Park))
        ) {
          // Perl estimateS: 森・記念碑系・お花・公園を緑地カウント
          forest++;
        } else if (kind === Island.lands.Fire) {
          fireStation++;
        } else if (kind === Island.lands.Police) {
          police++;
        } else if (kind === Island.lands.Hospital) {
          hospital++;
        } else if (kind === Island.lands.Windmill) {
          windmill++;
        } else if (kind === Island.lands.School) {
          school++;
        }
      }
    }
  }
  // qhako: 地下施設（地下都市・地下農場・地下工場）を島集計へ合算 (Perl hako-turn.cgi:9541-9558)
  if (qhakoMode && island.underground.length > 0) {
    for (const slot of island.underground) {
      if (
        !inBounds(slot.x, slot.y) ||
        island.lands[slot.x]?.[slot.y]?.kind !== Island.lands.Dokan
      ) {
        continue;
      }
      for (const row of slot.grid) {
        for (const ugCell of row) {
          if (ugCell.kind === 4) {
            pop += Math.min(100, ugCell.value); // 地下都市(最大1万)
          } else if (ugCell.kind === 5) {
            farm += ugCell.value; // 地下農場 (Perl hako-turn.cgi:9854-9855: $ugV)
          } else if (ugCell.kind === 6) {
            factory += ugCell.value; // 地下工場: value加算
          } else if (ugCell.kind === 8) {
            if (includeUgOilInFactory) {
              factory += ugCell.value; // 地下合成石油工場 (Perl hako-turn.cgi:9860-9862: estimateE)
              ugOilInFactory += ugCell.value;
            }
          }
        }
      }
    }
  }

  if (qhakoMode && restoreSeaBacking) {
    // Perl hako-turn.cgi:9622-9630 (estimateE): 集計後に海裏地形を復帰させ、翌ターンから反映する
    restoreSeaBackingTerrain(island);
  }

  if (qhakoMode) {
    // Perl の $island->{'farm'} はターン末 (estimateE) の値のまま次のターンの収入と成長に使われる
    farm = Math.max(0, farm - (island.farmDeduct ?? 0));
  }

  // 代入
  island.pop = pop;
  island.area = area;
  island.farm = farm;
  island.factory = factory;
  island.mountain = mountain;
  island.sfarm = 0;
  island.tower = tower;
  island.seisei = seisei;
  island.bank = bank;
  island.port = port;
  island.forest = forest;
  island.fireStation = fireStation;
  island.police = police;
  island.hospital = hospital;
  island.windmill = windmill;
  island.school = school;
  estimatedUgOilFactoryStore.set(island, {
    ugOilFactory: ugOilInFactory,
    factoryAtEstimate: factory,
  });
}

// 艦船・巨大怪獣情報エンコード/デコードは lands.ts から再エクスポート
export { bigMonsterSpec, encodeBigMonsterValue, encodeShipValue, shipSpec };

export interface CamouflageOptions {
  viewerIslandId?: number;
  fog?: boolean;
  isOwner?: boolean;
  isAdmin?: boolean;
  islandId?: number;
}

// 観光者向け地形偽装
export interface IslandMetrics {
  militaryPower: number;
  shipCount: number;
  spacePop: number;
  forestRate: number;
  seaRate: number;
}

export function computeIslandMetrics(
  island: Island.Island,
  spaceMap?: Island.SubmapState,
  /** 前のターン末に裏地形から戻ったマスも海底系に数える (Perl estimateS)。既定は estimateE の値 */
  includeRestored = false,
): IslandMetrics {
  const size = settings.islandSize;
  const totalCells = Math.max(1, size * size);
  const qhakoMode = isQhakoRuleset();
  let militaryPower = 0;
  let shipCount = 0;
  let forestCells = 0;
  let kaiteiCells = 0;
  let seaCells = 0;
  let area = 0;

  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = island.lands[x]?.[y];
      if (!cell) continue;
      if (cell.kind === Island.lands.Base) {
        militaryPower += 20 + cell.value;
      } else if (cell.kind === Island.lands.Sbase) {
        militaryPower += 40 + cell.value;
      } else if (cell.kind === Island.lands.Defence) {
        militaryPower += 15 + cell.value * 5;
      } else if (cell.kind >= 101 && cell.kind <= 116) {
        shipCount++;
        militaryPower += 25;
      }
      if (qhakoMode) {
        // Perl estimateS: 森+記念碑+海底記念碑+花+公園
        if (
          cell.kind === Island.lands.Forest ||
          cell.kind === Island.lands.Monument ||
          cell.kind === Island.lands.SMonument ||
          cell.kind === Island.lands.Flower ||
          cell.kind === Island.lands.Park
        ) {
          forestCells++;
        }
        // Perl estimateS/E: 海底系 = Sbase + Oil + SMonument (+ hakojs の海底都市/海底農場 Sea+kind2=Town/Farm)
        if (
          (cell.kind === Island.lands.Sbase ||
            cell.kind === Island.lands.Oil ||
            cell.kind === Island.lands.SMonument ||
            isUnderseaCityOrFarm(cell)) &&
          (includeRestored || !isRestoredCell(island, x, y))
        ) {
          kaiteiCells++;
        }
        if (getSeaCheckType(cell.kind) === 0) {
          area++;
        }
      } else {
        if (cell.kind === Island.lands.Forest) {
          forestCells++;
        }
        if (isSeaKind(cell.kind, true)) {
          seaCells++;
        }
      }
    }
  }
  militaryPower += Math.floor(island.weapon / 5);

  let spacePop = 0;
  if (spaceMap) {
    for (let x = 0; x < spaceMap.size; x++) {
      for (let y = 0; y < spaceMap.size; y++) {
        const sc = spaceMap.grid[x]?.[y];
        if (
          sc &&
          sc.kind === Island.lands.SpaceCity &&
          sc.nation === island.id
        ) {
          spacePop += sc.value;
        }
      }
    }
  }

  if (qhakoMode) {
    // Perl estimateS:9580-9581:
    // kaitei = int($kaitei * 100 / ($HpointNumber + 1 - $area))
    // forest = ($area == 0) ? 7 : int($forest * 100 / $area)
    const forestRate = area === 0 ? 7 : Math.trunc((forestCells * 100) / area);
    const seaRate = Math.trunc(
      (kaiteiCells * 100) / Math.max(1, totalCells + 1 - area),
    );
    return {
      militaryPower,
      shipCount,
      spacePop,
      forestRate,
      seaRate,
    };
  }

  const landCells = Math.max(1, totalCells - seaCells);
  return {
    militaryPower,
    shipCount,
    spacePop,
    forestRate: Math.round((forestCells / landCells) * 1000) / 10,
    seaRate: Math.round((seaCells / totalCells) * 1000) / 10,
  };
}

export function camouflageLands(
  rawLands: Island.Land[][],
  options?: CamouflageOptions,
): Island.Land[][] {
  const isAdmin = Boolean(options?.isAdmin);
  const isOwner = Boolean(options?.isOwner) || isAdmin;
  const viewerIslandId =
    options?.viewerIslandId ??
    (options?.isOwner ? (options?.islandId ?? 0) : 0);
  const fog = Boolean(options?.fog);
  // localFog: 0=なし, 1=霧怪獣/ハリボテ(オーナー含む), 2=霧防衛(観光者のみ)
  const localFog: (0 | 1 | 2)[][] = Array.from(
    { length: settings.islandSize },
    () => Array.from({ length: settings.islandSize }, () => 0),
  );
  if (isQhakoRuleset()) {
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        const raw = rawLands[x]?.[y];
        if (!raw) continue;
        let range = 0;
        let start = 0;
        let fogType: 0 | 1 | 2 = 0;
        if (
          raw.kind === Island.lands.Monster ||
          raw.kind === Island.lands.Haribote
        ) {
          const mKind = monsterSpec(raw.value).kind;
          if (settings.monsterSpecial[mKind] === 8) {
            range = HEX_RANGE_1;
            start = 1;
            fogType = 1;
          }
        } else if (raw.kind === Island.lands.Defence) {
          // Perl hako-map.cgi:1920-1928: lv=20 (1hex), lv=21 (2hex) のみ
          if (raw.value === 20) {
            range = HEX_RANGE_1;
            start = 0;
            fogType = 2;
          } else if (raw.value === 21) {
            range = HEX_RANGE_2;
            start = 0;
            fogType = 2;
          }
        }
        if (fogType > 0) {
          for (let i = start; i < range; i++) {
            const { sx, sy } = stepHex(x, y, i);
            if (inBounds(sx, sy) && localFog[sx][sy] !== 1) {
              localFog[sx][sy] = fogType;
            }
          }
        }
      }
    }
  }
  const camouflagedLands: Island.Land[][] = [[]];
  for (let x = 0; x < settings.islandSize; x++) {
    camouflagedLands[x] = [];
    for (let y = 0; y < settings.islandSize; y++) {
      const raw = rawLands[x][y];
      const cell: Island.Land = {
        kind: raw.kind,
        value: raw.value,
        ...(raw.nation ? { nation: raw.nation } : {}),
        ...(isUnderseaCityOrFarm(raw)
          ? {
              kind2: raw.kind2,
              value2: raw.value2 ?? 0,
            }
          : isAdmin && (raw.kind2 !== undefined || raw.value2 !== undefined)
            ? {
                ...(raw.kind2 !== undefined ? { kind2: raw.kind2 } : {}),
                ...(raw.value2 !== undefined ? { value2: raw.value2 } : {}),
              }
            : {}),
      };

      if (!isOwner) {
        if (
          cell.kind === Island.lands.Base ||
          cell.kind === Island.lands.Sbase
        ) {
          cell.value = 0;
        }
        if (
          cell.kind === Island.lands.Base ||
          (isQhakoRuleset() &&
            (cell.kind === Island.lands.Bank ||
              cell.kind === Island.lands.Dokan ||
              (cell.kind === Island.lands.Defence &&
                (cell.value === 10 || cell.value === 11))))
        ) {
          // 観光者の場合は森のふり（qhako: 銀行・土管・ST/SST防衛(10/11)も森擬態）
          cell.kind = Island.lands.Forest;
          cell.value = 0;
        }
        if (
          isQhakoRuleset() &&
          cell.kind === Island.lands.Haribote &&
          cell.value > 0 &&
          monsterSpec(cell.value).kind === 26
        ) {
          // 観光者向け: 迷彩いのらハリボテは荒地擬態（オーナー自身のハリボテはマスクしない）
          cell.kind = Island.lands.Waste;
          cell.value = 0;
        }
        if (
          isQhakoRuleset() &&
          cell.kind === Island.lands.Haribote &&
          cell.value > 0
        ) {
          // Perl hako-map.cgi:1298-1311, 1616-1638: ハリボテいのらは怪獣と同じ表示なので種別も揃える
          cell.kind = Island.lands.Monster;
        }
        if (cell.kind === Island.lands.Forest) {
          // 観光者の場合は木の本数隠す
          cell.value = 0;
        }
        if (cell.kind === Island.lands.Sbase) {
          // 観光者の場合は海のふり（Perl: Deathtrap は海擬態しない）
          cell.kind = Island.lands.Sea;
          cell.value = 0;
        }
        if (cell.kind === Island.lands.Haribote && cell.value === 0) {
          // 観光者の場合は防衛施設のふり
          cell.kind = Island.lands.Defence;
          cell.value = 0;
        }
      }

      if (!isAdmin) {
        if (
          isQhakoRuleset() &&
          cell.kind === Island.lands.Monster &&
          monsterSpec(cell.value).kind === 26
        ) {
          // Perl hako-map.cgi:1629-1632: 迷彩いのら(26)はオーナー画面でも荒地擬態
          cell.kind = Island.lands.Waste;
          cell.value = 0;
        }
        if (cell.kind >= 101 && cell.kind <= 116) {
          const spec = shipSpec(cell.value);
          // Perl hako-map.cgi:1602-1604, 1609-1614:
          // オーナー画面でも幽霊船は海擬態、他島艦船は所属ID(ownerId)を0マスク（自島艦船は保持）
          if (
            cell.kind === Island.lands.GhostShip &&
            !(viewerIslandId > 0 && spec.ownerId === viewerIslandId)
          ) {
            cell.kind = Island.lands.Sea;
            cell.value = 0;
          } else if (viewerIslandId > 0 && spec.ownerId === viewerIslandId) {
            // Perl hako-map.cgi:1211-1217, 1597-1615 は船の下の地形を出さない。
            // 自島の開発画面だけは残し、他島にいる自島船の下は隠す
            if (isOwner && raw.kind2 !== undefined) {
              cell.kind2 = raw.kind2;
            }
            if (isOwner && raw.value2 !== undefined) {
              cell.value2 = raw.value2;
            }
          } else {
            cell.value = encodeShipValue(spec.order, spec.hp, 0);
          }
        }
      }

      // 霧判定: localFog===1 はオーナー画面でも濃霧、localFog===2 または天候霧は観光者のみ（管理人は除外）
      const cellFog = localFog[x][y];
      const applyFog =
        !isAdmin && (cellFog === 1 || (!isOwner && (fog || cellFog === 2)));
      if (applyFog) {
        if (cellFog > 0) {
          // Perl landString2: 霧範囲内は海・怪獣も含め全面隠蔽
          cell.kind = Island.lands.Plains;
          cell.value = 0;
          delete cell.kind2;
          delete cell.value2;
          cell.fog = true;
        } else if (
          !isSeaKind(cell.kind) &&
          cell.kind !== Island.lands.Monster &&
          cell.kind !== Island.lands.KInora
        ) {
          // 天候濃霧時は地上施設を平地に偽装し fog フラグを付与
          cell.kind = Island.lands.Plains;
          cell.value = 0;
          cell.fog = true;
        }
      }

      camouflagedLands[x][y] = cell;
    }
  }
  return camouflagedLands;
}

// 新しい島の地形を作成する
export function makeNewLand(random: (i: number) => number): Island.Land[][] {
  const land: Island.Land[][] = [];

  // 海に初期化
  for (let x = 0; x < settings.islandSize; x++) {
    land[x] = [];
    for (let y = 0; y < settings.islandSize; y++) {
      land[x][y] = { kind: Island.lands.Sea, value: 0 };
    }
  }

  const baseCenter = Math.floor(settings.islandSize / 2) - 1;

  if (isQhakoRuleset()) {
    // Perl hako-make.cgi:354-510 準拠
    let center = baseCenter;
    const r = random(100);
    if (r < 60) {
      // no offset
    } else if (r < 70) {
      center += 1;
    } else if (r < 80) {
      center += 2;
    } else if (r < 90) {
      center -= 1;
    } else {
      center -= 2;
    }

    let initialArea = settings.initialArea;
    let initialBase = Math.max(0, Math.trunc(settings.initialBase ?? 3));
    const initialBaseEx =
      (settings as { initialBaseEx?: number }).initialBaseEx ?? 0;

    let rct = 999;
    let range = 8;
    let range2 = 3;
    let area = 25;

    if (initialArea < 35) {
      initialArea = 44;
      rct = 100;
    }

    if (initialArea > 60) {
      if (initialArea > 80) initialArea = 80;
      center = baseCenter;
      // 7x7 荒地を配置 (area = 49)
      for (let y = center - 3; y < center + 4; y++) {
        for (let x = center - 3; x < center + 4; x++) {
          if (inBounds(x, y)) {
            land[x][y].kind = Island.lands.Waste;
          }
        }
      }
      range = 12;
      range2 = 5;
      area = 49;
      if (initialBase > 10) initialBase = 10;
    } else {
      if (initialArea > 44) {
        center = baseCenter;
        range = 10;
        range2 = 4;
        if (initialBase > 10) initialBase = 10;
      } else {
        if (initialBase > 5) initialBase = 5;
      }
      // 5x5 荒地を配置 (area = 25)
      for (let y = center - 2; y < center + 3; y++) {
        for (let x = center - 2; x < center + 3; x++) {
          if (inBounds(x, y)) {
            land[x][y].kind = Island.lands.Waste;
          }
        }
      }
      area = 25;
    }

    // 範囲内に陸地を増殖
    for (let i = 0; i < rct; i++) {
      const x = random(range) + center - range2;
      const y = random(range) + center - range2;
      if (!inBounds(x, y)) continue;

      if (countAround(land, x, y, Island.lands.Sea, 7) !== 7) {
        if (land[x][y].kind === Island.lands.Waste) {
          land[x][y] = { kind: Island.lands.Plains, value: 0 };
        } else if (land[x][y].kind === Island.lands.Sea) {
          if (land[x][y].value === 1) {
            land[x][y] = { kind: Island.lands.Waste, value: 0 };
            area++;
            if (initialArea <= area) {
              break;
            }
          } else {
            land[x][y].value = 1;
          }
        }
      }
    }

    const canOverwriteSea = (x: number, y: number): boolean =>
      !(land[x][y].kind === Island.lands.Sea && initialArea === area);

    // 森を作る (value = 10)
    let count = 0;
    let attempts = 0;
    while (count < 4 && attempts < 2000) {
      attempts++;
      const x = random(4) + center - 1;
      const y = random(4) + center - 1;
      if (
        inBounds(x, y) &&
        canOverwriteSea(x, y) &&
        land[x][y].kind !== Island.lands.Forest
      ) {
        land[x][y] = { kind: Island.lands.Forest, value: 10 };
        count++;
      }
    }

    // 町を作る (value = 10)
    count = 0;
    attempts = 0;
    while (count < 2 && attempts < 2000) {
      attempts++;
      const x = random(4) + center - 1;
      const y = random(4) + center - 1;
      if (
        inBounds(x, y) &&
        canOverwriteSea(x, y) &&
        land[x][y].kind !== Island.lands.Town &&
        land[x][y].kind !== Island.lands.Forest
      ) {
        land[x][y] = { kind: Island.lands.Town, value: 10 };
        count++;
      }
    }

    // 山を作る
    count = 0;
    attempts = 0;
    while (count < 1 && attempts < 2000) {
      attempts++;
      const x = random(range) + center - 3;
      const y = random(range) + center - 3;
      if (
        inBounds(x, y) &&
        canOverwriteSea(x, y) &&
        land[x][y].kind !== Island.lands.Town &&
        land[x][y].kind !== Island.lands.Forest &&
        land[x][y].kind !== Island.lands.Mountain
      ) {
        land[x][y] = { kind: Island.lands.Mountain, value: 0 };
        count++;
      }
    }

    // 基地を作る ($HinitialBase > 3 なら range=6, それ以外は 4, 初期経験値 $HinitialBaseEx)
    count = 0;
    attempts = 0;
    const baseRange = initialBase > 3 ? 6 : 4;
    while (count < initialBase && attempts < 2000) {
      attempts++;
      const x = random(baseRange) + center - 1;
      const y = random(baseRange) + center - 1;
      if (
        inBounds(x, y) &&
        canOverwriteSea(x, y) &&
        land[x][y].kind !== Island.lands.Town &&
        land[x][y].kind !== Island.lands.Forest &&
        land[x][y].kind !== Island.lands.Mountain &&
        land[x][y].kind !== Island.lands.Base
      ) {
        land[x][y] = { kind: Island.lands.Base, value: initialBaseEx };
        count++;
      }
    }

    // Perl hako-make.cgi:494-510: 初期農場 (Farm, value=10) を1マス生成
    count = 0;
    attempts = 0;
    while (count < 1 && attempts < 2000) {
      attempts++;
      const x = random(4) + center - 1;
      const y = random(4) + center - 1;
      if (
        inBounds(x, y) &&
        canOverwriteSea(x, y) &&
        land[x][y].kind !== Island.lands.Town &&
        land[x][y].kind !== Island.lands.Forest &&
        land[x][y].kind !== Island.lands.Mountain &&
        land[x][y].kind !== Island.lands.Base &&
        land[x][y].kind !== Island.lands.Farm
      ) {
        land[x][y] = { kind: Island.lands.Farm, value: 10 };
        count++;
      }
    }
    return land;
  }

  const center = baseCenter;

  // classic モード: 中央の4*4に荒地を配置
  for (let y = center - 1; y < center + 3; y++) {
    for (let x = center - 1; x < center + 3; x++) {
      land[x][y].kind = Island.lands.Waste;
    }
  }

  // 8*8範囲内に陸地を増殖
  for (let i = 0; i < 120; i++) {
    // ランダム座標
    const x = random(8) + center - 3;
    const y = random(8) + center - 3;

    if (countAround(land, x, y, Island.lands.Sea, 7) !== 7) {
      // 周りに陸地がある場合、浅瀬にする
      // 浅瀬は荒地にする
      // 荒地は平地にする
      if (land[x][y].kind === Island.lands.Waste) {
        land[x][y].kind = Island.lands.Plains;
        land[x][y].value = 0;
      } else if (land[x][y].value === 1) {
        land[x][y].kind = Island.lands.Waste;
        land[x][y].value = 0;
      } else {
        land[x][y].value = 1;
      }
    }
  }

  // 森を作る
  let count = 0;
  while (count < 4) {
    const x = random(4) + center - 1;
    const y = random(4) + center - 1;
    // そこがすでに森でなければ、森を作る
    if (land[x][y].kind !== Island.lands.Forest) {
      land[x][y].kind = Island.lands.Forest;
      land[x][y].value = 5; // 最初は500本
      count++;
    }
  }

  // 町を作る
  count = 0;
  while (count < 2) {
    const x = random(4) + center - 1;
    const y = random(4) + center - 1;
    // そこが森か町でなければ、町を作る
    if (
      land[x][y].kind !== Island.lands.Town &&
      land[x][y].kind !== Island.lands.Forest
    ) {
      land[x][y].kind = Island.lands.Town;
      land[x][y].value = 5; // 最初は500人
      count++;
    }
  }

  // 山を作る
  count = 0;
  while (count < 1) {
    const x = random(4) + center - 1;
    const y = random(4) + center - 1;
    // そこが森か町でなければ、山を作る
    if (
      land[x][y].kind !== Island.lands.Town &&
      land[x][y].kind !== Island.lands.Forest
    ) {
      land[x][y].kind = Island.lands.Mountain;
      land[x][y].value = 0; // 最初は採掘場なし
      count++;
    }
  }

  // 基地を作る（1個）
  count = 0;
  while (count < 1) {
    const x = random(4) + center - 1;
    const y = random(4) + center - 1;
    // そこが森か町か山でなければ、基地
    if (
      land[x][y].kind !== Island.lands.Town &&
      land[x][y].kind !== Island.lands.Forest &&
      land[x][y].kind !== Island.lands.Mountain
    ) {
      land[x][y].kind = Island.lands.Base;
      land[x][y].value = 0;
      count++;
    }
  }
  return land;
}

// 広域被害ルーチン (Perl hako-turn.cgi:7405 wideDamage: @HseaChk + 核放射能汚染モード z=1 対応)
export function wideDamage(obj: {
  id: number;
  name: string;
  lands: Island.Land[][];
  x: number;
  y: number;
  z?: number;
  logEvent: (event: LogEvent, id: number) => void;
  getIslandName?: (islandId: number) => string | undefined;
}): void {
  const { id, name, lands, x, y, z = 0, logEvent, getIslandName } = obj;
  const qhakoMode = isQhakoRuleset();

  for (let i = 0; i < 19; i++) {
    const { sx, sy } = stepHex(x, y, i);
    // 範囲外判定
    if (!inBounds(sx, sy)) {
      continue;
    }

    const cell = lands[sx][sy];
    const landKind = cell.kind;
    const lv = cell.value;
    const isUnderseaFacility = qhakoMode && isUnderseaCityOrFarm(cell);
    const point: [number, number] = [sx, sy];

    // 範囲による分岐
    if (i < 7) {
      // 中心、および1ヘックス
      if (
        landKind === Island.lands.Sea &&
        (lv === 0 || !qhakoMode) &&
        !isUnderseaFacility
      ) {
        cell.value = 0;
      } else if (
        qhakoMode
          ? isSeaKind(landKind)
          : landKind === Island.lands.Sbase || landKind === Island.lands.Oil
      ) {
        const logLand = isUnderseaFacility
          ? resolveUnderseaLogLand(cell)
          : { landKind, landValue: lv };
        const ownerName = getIslandName
          ? resolveShipOwnerName(
              logLand.landKind,
              logLand.landValue,
              getIslandName,
            )
          : undefined;
        logEvent(
          {
            v: 1,
            kind: "wideDamage.vanish",
            island: name,
            point,
            landKind: logLand.landKind,
            landValue: logLand.landValue,
            ...(ownerName ? { landOwner: ownerName } : {}),
          },
          id,
        );
        lands[sx][sy] = replaceLandPreservingNation(cell, Island.lands.Sea, 0);
      } else {
        if (landKind === Island.lands.Monster) {
          logEvent(
            {
              v: 1,
              kind: "wideDamage.monsterSink",
              island: name,
              point,
              monsterKind: monsterSpec(lv).kind,
            },
            id,
          );
        } else {
          logEvent(
            {
              v: 1,
              kind: "wideDamage.sink",
              island: name,
              point,
              landKind,
              landValue: lv,
            },
            id,
          );
        }
        lands[sx][sy] = replaceLandPreservingNation(
          cell,
          Island.lands.Sea,
          i === 0 ? 0 : 1,
        );
      }
    } else {
      // 2ヘックス
      if (
        (qhakoMode
          ? isSeaKind(landKind)
          : landKind === Island.lands.Sea ||
            landKind === Island.lands.Oil ||
            landKind === Island.lands.Sbase) ||
        landKind === Island.lands.Waste ||
        landKind === Island.lands.Mountain
      ) {
        continue;
      }
      if (landKind === Island.lands.Monster) {
        logEvent(
          {
            v: 1,
            kind: "wideDamage.monsterBlown",
            island: name,
            point,
            monsterKind: monsterSpec(lv).kind,
          },
          id,
        );
      } else {
        logEvent(
          {
            v: 1,
            kind: "wideDamage.waste",
            island: name,
            point,
            landKind,
            landValue: lv,
          },
          id,
        );
      }
      lands[sx][sy] = replaceLandPreservingNation(cell, Island.lands.Waste, 0);
      // Perl wideDamage: z==1 (核ミサイル等) は2hex圏の荒地を汚染土壌(lv=1)へ (logWideDamageOsen)
      if (z === 1 && lands[sx][sy].kind === Island.lands.Waste) {
        lands[sx][sy].kind = Island.lands.Osen;
        lands[sx][sy].value = 1;
        logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "wideDamageOsen",
            island: name,
            point,
            landKind: Island.lands.Waste,
            landValue: 0,
          },
          id,
        );
      }
    }
  }
}

// 超広域被害ルーチン (Perl hako-turn.cgi:7463 SuperDamage: コロニー落し37マス破壊)
export function SuperDamage(obj: {
  id: number;
  name: string;
  lands: Island.Land[][];
  x: number;
  y: number;
  logEvent: (event: LogEvent, id: number) => void;
  getIslandName?: (islandId: number) => string | undefined;
}): void {
  const { id, name, lands, x, y, logEvent, getIslandName } = obj;

  for (let i = 0; i < HEX_RANGE_3; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) {
      continue;
    }

    const cell = lands[sx][sy];
    const landKind = cell.kind;
    const lv = cell.value;
    const isUnderseaFacility = isUnderseaCityOrFarm(cell);
    const point: [number, number] = [sx, sy];

    if (i === 0) {
      // 中心: 山隆起
      const logLand = isUnderseaFacility
        ? resolveUnderseaLogLand(cell)
        : { landKind, landValue: lv };
      const ownerName = getIslandName
        ? resolveShipOwnerName(
            logLand.landKind,
            logLand.landValue,
            getIslandName,
          )
        : undefined;
      logEvent(
        {
          v: 1,
          kind: "wideDamage.vanish",
          island: name,
          point,
          landKind: logLand.landKind,
          landValue: logLand.landValue,
          ...(ownerName ? { landOwner: ownerName } : {}),
        },
        id,
      );
      lands[sx][sy] = replaceLandPreservingNation(
        cell,
        Island.lands.Mountain,
        0,
      );
    } else if (i < HEX_RANGE_1) {
      // 1ヘックス: 山は荒地(lv=1)、それ以外は深海(lv=0)
      const logLand = isUnderseaFacility
        ? resolveUnderseaLogLand(cell)
        : { landKind, landValue: lv };
      const ownerName = getIslandName
        ? resolveShipOwnerName(
            logLand.landKind,
            logLand.landValue,
            getIslandName,
          )
        : undefined;
      logEvent(
        {
          v: 1,
          kind: "wideDamage.vanish",
          island: name,
          point,
          landKind: logLand.landKind,
          landValue: logLand.landValue,
          ...(ownerName ? { landOwner: ownerName } : {}),
        },
        id,
      );
      if (landKind === Island.lands.Mountain) {
        lands[sx][sy] = replaceLandPreservingNation(
          cell,
          Island.lands.Waste,
          1,
        );
      } else {
        lands[sx][sy] = replaceLandPreservingNation(cell, Island.lands.Sea, 0);
      }
    } else if (i < HEX_RANGE_2) {
      // 2ヘックス: 深海・山はスキップ(海底都市・海底農場は破壊)、それ以外は浅瀬(lv=1)
      if (
        (landKind === Island.lands.Sea && lv === 0 && !isUnderseaFacility) ||
        landKind === Island.lands.Mountain
      ) {
        continue;
      }
      const logLand = isUnderseaFacility
        ? resolveUnderseaLogLand(cell)
        : { landKind, landValue: lv };
      const ownerName = getIslandName
        ? resolveShipOwnerName(
            logLand.landKind,
            logLand.landValue,
            getIslandName,
          )
        : undefined;
      logEvent(
        {
          v: 1,
          kind: "wideDamage.vanish",
          island: name,
          point,
          landKind: logLand.landKind,
          landValue: logLand.landValue,
          ...(ownerName ? { landOwner: ownerName } : {}),
        },
        id,
      );
      lands[sx][sy] = replaceLandPreservingNation(cell, Island.lands.Sea, 1);
    } else {
      // 3ヘックス: 海系・荒地・山はスキップ、それ以外は荒地(lv=0)
      if (
        isSeaKind(landKind) ||
        landKind === Island.lands.Waste ||
        landKind === Island.lands.Mountain
      ) {
        continue;
      }
      if (landKind === Island.lands.Monster) {
        logEvent(
          {
            v: 1,
            kind: "wideDamage.monsterBlown",
            island: name,
            point,
            monsterKind: monsterSpec(lv).kind,
          },
          id,
        );
      } else {
        logEvent(
          {
            v: 1,
            kind: "wideDamage.waste",
            island: name,
            point,
            landKind,
            landValue: lv,
          },
          id,
        );
      }
      lands[sx][sy] = replaceLandPreservingNation(cell, Island.lands.Waste, 0);
    }
  }
}
