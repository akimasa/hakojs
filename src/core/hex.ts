import { getLocale, type LogEvent } from "../i18n";
import * as Island from "./Island";
import { expToLevel as computeExpToLevel } from "./lands";
import settings from "./settings";

// 周囲2ヘックスの座標
const AX = [0, 1, 1, 1, 0, -1, 0, 1, 2, 2, 2, 1, 0, -1, -1, -2, -1, -1, 0];
const AY = [0, -1, 0, 1, 1, 0, -1, -2, -1, 0, 1, 2, 2, 2, 1, 0, -1, -2, -2];

export function stepHex(
  x: number,
  y: number,
  dirIndex: number,
): { sx: number; sy: number } {
  let sx = x + AX[dirIndex];
  const sy = y + AY[dirIndex];
  // 行による位置調整
  if (sy % 2 === 0 && y % 2 === 1) {
    sx--;
  }
  return { sx, sy };
}

export function inBounds(x: number, y: number): boolean {
  return x >= 0 && x < settings.islandSize && y >= 0 && y < settings.islandSize;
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

// 周囲の町、農場があるか判定
export function countGrow(land: Island.Land[][], x: number, y: number): number {
  for (let i = 1; i < 7; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (inBounds(sx, sy)) {
      // 範囲内の場合
      if (
        (land[sx][sy].kind === Island.lands.Town ||
          land[sx][sy].kind === Island.lands.Farm) &&
        land[sx][sy].value !== 1
      ) {
        return 1;
      }
    }
  }
  return 0;
}

// 怪獣の情報
export function monsterSpec(lv: number): {
  kind: number;
  name: string;
  hp: number;
} {
  const kind = Math.floor(lv / 10); // 種類
  const name = settings.monsterName[kind]; // 名前
  const hp = lv - kind * 10; // 体力
  return { kind, name, hp };
}

// 地形の呼び方
export function landName(
  land: number,
  lv: number,
  localeCode?: string,
): string {
  return getLocale(localeCode).lands.name(land, lv);
}

// 経験値からレベルを算出
export function expToLevel(land: Island.Land): number {
  return computeExpToLevel(
    land.kind,
    land.value,
    settings.baseLevelUp,
    settings.sBaseLevelUp,
  );
}

// まだ基地の場合のみ経験値を加算
export function addBaseExp(
  island: Island.Island,
  bx: number,
  by: number,
  delta: number,
): void {
  const cell = island.lands[bx][by];
  if (cell.kind === Island.lands.Base || cell.kind === Island.lands.Sbase) {
    cell.value = Math.min(settings.maxExpPoint, cell.value + delta);
  }
}

// 人口その他の値を算出
export function estimateIsland(island: Island.Island): void {
  let pop = 0;
  let area = 0;
  let farm = 0;
  let factory = 0;
  let mountain = 0;

  // 数える
  for (let y = 0; y < settings.islandSize; y++) {
    for (let x = 0; x < settings.islandSize; x++) {
      const kind = island.lands[x][y].kind;
      const value = island.lands[x][y].value;
      if (
        kind !== Island.lands.Sea &&
        kind !== Island.lands.Sbase &&
        kind !== Island.lands.Oil
      ) {
        area++;
        if (kind === Island.lands.Town) {
          // 町
          pop += value;
        } else if (kind === Island.lands.Farm) {
          // 農場
          farm += value;
        } else if (kind === Island.lands.Factory) {
          // 工場
          factory += value;
        } else if (kind === Island.lands.Mountain) {
          // 山
          mountain += value;
        }
      }
    }
  }
  // 代入
  island.pop = pop;
  island.area = area;
  island.farm = farm;
  island.factory = factory;
  island.mountain = mountain;
}

// 観光者向け地形偽装
export function camouflageLands(rawLands: Island.Land[][]): Island.Land[][] {
  const camouflagedLands: Island.Land[][] = [[]];
  for (let x = 0; x < settings.islandSize; x++) {
    camouflagedLands[x] = [];
    for (let y = 0; y < settings.islandSize; y++) {
      camouflagedLands[x][y] = {
        kind: rawLands[x][y].kind,
        value: rawLands[x][y].value,
      };
      if (
        camouflagedLands[x][y].kind === Island.lands.Base ||
        camouflagedLands[x][y].kind === Island.lands.Sbase
      ) {
        camouflagedLands[x][y].value = 0;
      }
      if (camouflagedLands[x][y].kind === Island.lands.Base) {
        // 観光者の場合は森のふり
        camouflagedLands[x][y].kind = Island.lands.Forest;
      }
      if (camouflagedLands[x][y].kind === Island.lands.Forest) {
        // 観光者の場合は木の本数隠す
        camouflagedLands[x][y].value = 0;
      }
      if (camouflagedLands[x][y].kind === Island.lands.Sbase) {
        // 観光者の場合は海のふり
        camouflagedLands[x][y].kind = Island.lands.Sea;
      }
      if (camouflagedLands[x][y].kind === Island.lands.Haribote) {
        // 観光者の場合は防衛施設のふり
        camouflagedLands[x][y].kind = Island.lands.Defence;
        camouflagedLands[x][y].value = 0;
      }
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
  // 中央の4*4に荒地を配置
  const center = settings.islandSize / 2 - 1;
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

// 広域被害ルーチン
export function wideDamage(obj: {
  id: number;
  name: string;
  lands: Island.Land[][];
  x: number;
  y: number;
  logEvent: (event: LogEvent, id: number) => void;
}): void {
  const { id, name, lands, x, y, logEvent } = obj;

  for (let i = 0; i < 19; i++) {
    const { sx, sy } = stepHex(x, y, i);
    // 範囲外判定
    if (!inBounds(sx, sy)) {
      continue;
    }

    const landKind = lands[sx][sy].kind;
    const lv = lands[sx][sy].value;
    const point: [number, number] = [sx, sy];

    // 範囲による分岐
    if (i < 7) {
      // 中心、および1ヘックス
      if (landKind === Island.lands.Sea) {
        lands[sx][sy].value = 0;
      } else if (
        landKind === Island.lands.Sbase ||
        landKind === Island.lands.Oil
      ) {
        logEvent(
          {
            v: 1,
            kind: "wideDamage.vanish",
            island: name,
            point,
            landKind,
            landValue: lv,
          },
          id,
        );
        lands[sx][sy] = { kind: Island.lands.Sea, value: 0 };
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
        lands[sx][sy].kind = Island.lands.Sea;
        // 中心は海、周囲1ヘックスは浅瀬
        lands[sx][sy].value = i === 0 ? 0 : 1;
      }
    } else {
      // 2ヘックス
      if (
        landKind === Island.lands.Sea ||
        landKind === Island.lands.Oil ||
        landKind === Island.lands.Waste ||
        landKind === Island.lands.Mountain ||
        landKind === Island.lands.Sbase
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
      lands[sx][sy] = { kind: Island.lands.Waste, value: 0 };
    }
  }
}
