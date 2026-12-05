import * as Island from "./Island";
import { expToLevel as computeExpToLevel } from "./lands";
import settings from "./settings";

const AX = [0, 1, 1, 1, 0, -1, 0, 1, 2, 2, 2, 1, 0, -1, -1, -2, -1, -1, 0];
const AY = [0, -1, 0, 1, 1, 0, -1, -2, -1, 0, 1, 2, 2, 2, 1, 0, -1, -2, -2];

export function stepHex(
  x: number,
  y: number,
  dirIndex: number,
): { sx: number; sy: number } {
  let sx = x + AX[dirIndex];
  const sy = y + AY[dirIndex];
  if (sy % 2 === 0 && y % 2 === 1) {
    sx--;
  }
  return { sx, sy };
}

export function inBounds(x: number, y: number): boolean {
  return x >= 0 && x < settings.islandSize && y >= 0 && y < settings.islandSize;
}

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
      if (kind === Island.lands.Sea) {
        count++;
      }
    } else if (land[sx][sy].kind === kind) {
      count++;
    }
  }
  return count;
}

export function countGrow(land: Island.Land[][], x: number, y: number): number {
  for (let i = 1; i < 7; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (inBounds(sx, sy)) {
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

export function monsterSpec(lv: number): {
  kind: number;
  name: string;
  hp: number;
} {
  const kind = Math.floor(lv / 10);
  const name = settings.monsterName[kind];
  const hp = lv - kind * 10;
  return { kind, name, hp };
}

export function landName(land: number, lv: number): string {
  if (land === Island.lands.Sea) {
    return lv === 1 ? "浅瀬" : "海";
  }
  if (land === Island.lands.Waste) return "荒地";
  if (land === Island.lands.Plains) return "平地";
  if (land === Island.lands.Town) {
    if (lv < 30) return "村";
    if (lv < 100) return "町";
    return "都市";
  }
  if (land === Island.lands.Forest) return "森";
  if (land === Island.lands.Farm) return "農場";
  if (land === Island.lands.Factory) return "工場";
  if (land === Island.lands.Base) return "ミサイル基地";
  if (land === Island.lands.Defence) return "防衛施設";
  if (land === Island.lands.Mountain) return "山";
  if (land === Island.lands.Monster) return monsterSpec(lv).name;
  if (land === Island.lands.Sbase) return "海底基地";
  if (land === Island.lands.Oil) return "海底油田";
  if (land === Island.lands.Monument) {
    return settings.monumentName[lv] ?? "記念碑";
  }
  if (land === Island.lands.Haribote) return "ハリボテ";
  return "不明";
}

export function expToLevel(land: Island.Land): number {
  return computeExpToLevel(
    land.kind,
    land.value,
    settings.baseLevelUp,
    settings.sBaseLevelUp,
  );
}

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

export function estimateIsland(island: Island.Island): void {
  let pop = 0;
  let area = 0;
  let farm = 0;
  let factory = 0;
  let mountain = 0;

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
          pop += value;
        } else if (kind === Island.lands.Farm) {
          farm += value;
        } else if (kind === Island.lands.Factory) {
          factory += value;
        } else if (kind === Island.lands.Mountain) {
          mountain += value;
        }
      }
    }
  }
  island.pop = pop;
  island.area = area;
  island.farm = farm;
  island.factory = factory;
  island.mountain = mountain;
}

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
        camouflagedLands[x][y].kind = Island.lands.Forest;
      }
      if (camouflagedLands[x][y].kind === Island.lands.Forest) {
        camouflagedLands[x][y].value = 0;
      }
      if (camouflagedLands[x][y].kind === Island.lands.Sbase) {
        camouflagedLands[x][y].kind = Island.lands.Sea;
      }
      if (camouflagedLands[x][y].kind === Island.lands.Haribote) {
        camouflagedLands[x][y].kind = Island.lands.Defence;
        camouflagedLands[x][y].value = 0;
      }
    }
  }
  return camouflagedLands;
}

export function makeNewLand(random: (i: number) => number): Island.Land[][] {
  const land: Island.Land[][] = [];

  for (let x = 0; x < settings.islandSize; x++) {
    land[x] = [];
    for (let y = 0; y < settings.islandSize; y++) {
      land[x][y] = { kind: Island.lands.Sea, value: 0 };
    }
  }
  const center = settings.islandSize / 2 - 1;
  for (let y = center - 1; y < center + 3; y++) {
    for (let x = center - 1; x < center + 3; x++) {
      land[x][y].kind = Island.lands.Waste;
    }
  }

  // 8*8範囲内に陸地を増殖
  for (let i = 0; i < 120; i++) {
    const x = random(8) + center - 3;
    const y = random(8) + center - 3;

    if (countAround(land, x, y, Island.lands.Sea, 7) !== 7) {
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
    if (land[x][y].kind !== Island.lands.Forest) {
      land[x][y].kind = Island.lands.Forest;
      land[x][y].value = 5;
      count++;
    }
  }

  // 町を作る
  count = 0;
  while (count < 2) {
    const x = random(4) + center - 1;
    const y = random(4) + center - 1;
    if (
      land[x][y].kind !== Island.lands.Town &&
      land[x][y].kind !== Island.lands.Forest
    ) {
      land[x][y].kind = Island.lands.Town;
      land[x][y].value = 5;
      count++;
    }
  }

  // 山を作る
  count = 0;
  while (count < 1) {
    const x = random(4) + center - 1;
    const y = random(4) + center - 1;
    if (
      land[x][y].kind !== Island.lands.Town &&
      land[x][y].kind !== Island.lands.Forest
    ) {
      land[x][y].kind = Island.lands.Mountain;
      land[x][y].value = 0;
      count++;
    }
  }

  // 基地を作る（1個）
  count = 0;
  while (count < 1) {
    const x = random(4) + center - 1;
    const y = random(4) + center - 1;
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

export function wideDamage(obj: {
  id: number;
  name: string;
  lands: Island.Land[][];
  x: number;
  y: number;
  publicLog: (log: string, id: number, targetId?: number) => void;
}): void {
  const { id, name, lands, x, y, publicLog } = obj;

  for (let i = 0; i < 19; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) {
      continue;
    }

    const landKind = lands[sx][sy].kind;
    const lv = lands[sx][sy].value;
    const lName = landName(landKind, lv);
    const point = `(${sx}, ${sy})`;

    if (i < 7) {
      if (landKind === Island.lands.Sea) {
        lands[sx][sy].value = 0;
      } else if (
        landKind === Island.lands.Sbase ||
        landKind === Island.lands.Oil
      ) {
        publicLog(
          `<span class="name">${name}島${point}</span>の` +
            `<b>${lName}</b>は跡形もなくなりました。`,
          id,
        );
        lands[sx][sy] = { kind: Island.lands.Sea, value: 0 };
      } else {
        if (landKind === Island.lands.Monster) {
          publicLog(
            `<span class="name">${name}島${point}</span>の陸地は` +
              `<b>怪獣${lName}</b>もろとも水没しました。`,
            id,
          );
        } else {
          publicLog(
            `<span class="name">${name}島${point}</span>の` +
              `<b>${lName}</b>は<b>水没</b>しました。`,
            id,
          );
        }
        lands[sx][sy].kind = Island.lands.Sea;
        lands[sx][sy].value = i === 0 ? 0 : 1;
      }
    } else {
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
        publicLog(
          `<span class="name">${name}島${point}</span>の` +
            `<b>怪獣${lName}</b>は消し飛びました。`,
          id,
        );
      } else {
        publicLog(
          `<span class="name">${name}島${point}</span>の` +
            `<b>${lName}</b>は一瞬にして<b>荒地</b>と化しました。`,
          id,
        );
      }
      lands[sx][sy] = { kind: Island.lands.Waste, value: 0 };
    }
  }
}
