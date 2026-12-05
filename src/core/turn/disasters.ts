import {
  countAround,
  estimateIsland,
  inBounds,
  monsterSpec,
  stepHex,
  wideDamage,
} from "../hex";
import * as Island from "../Island";
import { formatPrize, parsePrize } from "../prize";
import settings from "../settings";
import type { TurnContext } from "./context";

export function processIslandDisastersAndPrizes(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): void {
  const id = island.id;
  const name = island.name;
  const lands = island.lands;
  const memo = ctx.islandMemo[id];
  const totalPoints = settings.islandSize * settings.islandSize;

  // 1. 地震判定
  if (ctx.random(1000) < (memo.prepare2 + 1) * settings.disEarthquake) {
    ctx.logEvent({ v: 1, kind: "disaster.earthquakeStart", island: name }, id);
    for (let i = 0; i < totalPoints; i++) {
      const x = rpx[i];
      const y = rpy[i];
      const landKind = lands[x][y].kind;
      const lv = lands[x][y].value;
      if (
        (landKind === Island.lands.Town && lv >= 100) ||
        landKind === Island.lands.Haribote ||
        landKind === Island.lands.Factory
      ) {
        if (ctx.random(4) === 0) {
          ctx.logEvent(
            {
              v: 1,
              kind: "disaster.earthquakeHit",
              island: name,
              point: [x, y],
              landKind,
              landValue: lv,
            },
            id,
          );
          lands[x][y] = { kind: Island.lands.Waste, value: 0 };
        }
      }
    }
  }

  // 2. 食料不足（飢餓）
  if (island.food <= 0) {
    ctx.logEvent({ v: 1, kind: "disaster.starvationStart", island: name }, id);
    island.food = 0;
    for (let i = 0; i < totalPoints; i++) {
      const x = rpx[i];
      const y = rpy[i];
      const landKind = lands[x][y].kind;
      const lv = lands[x][y].value;
      if (
        landKind === Island.lands.Farm ||
        landKind === Island.lands.Factory ||
        landKind === Island.lands.Base ||
        landKind === Island.lands.Defence
      ) {
        if (ctx.random(4) === 0) {
          ctx.logEvent(
            {
              v: 1,
              kind: "disaster.starvationHit",
              island: name,
              point: [x, y],
              landKind,
              landValue: lv,
            },
            id,
          );
          lands[x][y] = { kind: Island.lands.Waste, value: 0 };
        }
      }
    }
  }

  // 3. 津波判定
  if (ctx.random(1000) < settings.disTsunami) {
    ctx.logEvent({ v: 1, kind: "disaster.tsunamiStart", island: name }, id);
    for (let i = 0; i < totalPoints; i++) {
      const x = rpx[i];
      const y = rpy[i];
      const landKind = lands[x][y].kind;
      const lv = lands[x][y].value;
      if (
        landKind === Island.lands.Town ||
        landKind === Island.lands.Farm ||
        landKind === Island.lands.Factory ||
        landKind === Island.lands.Base ||
        landKind === Island.lands.Defence ||
        landKind === Island.lands.Haribote
      ) {
        const seaAround =
          countAround(lands, x, y, Island.lands.Oil, 7) +
          countAround(lands, x, y, Island.lands.Sbase, 7) +
          countAround(lands, x, y, Island.lands.Sea, 7);
        if (ctx.random(12) < seaAround - 1) {
          ctx.logEvent(
            {
              v: 1,
              kind: "disaster.tsunamiHit",
              island: name,
              point: [x, y],
              landKind,
              landValue: lv,
            },
            id,
          );
          lands[x][y] = { kind: Island.lands.Waste, value: 0 };
        }
      }
    }
  }

  // 4. 怪獣出現判定
  const rMon = ctx.random(10000);
  let pop = island.pop;
  do {
    if (
      (rMon < settings.disMonster * island.area &&
        pop >= settings.disMonsBorder1) ||
      memo.monstersend > 0
    ) {
      let kind: number;
      if (memo.monstersend > 0) {
        kind = 0;
        memo.monstersend--;
      } else if (pop >= settings.disMonsBorder3) {
        kind = ctx.random(settings.monsterLevel[2]) + 1;
      } else if (pop >= settings.disMonsBorder2) {
        kind = ctx.random(settings.monsterLevel[1]) + 1;
      } else {
        kind = ctx.random(settings.monsterLevel[0]) + 1;
      }

      const monLv =
        kind * 10 +
        settings.monsterBHP[kind] +
        ctx.random(settings.monsterDHP[kind]);

      for (let i = 0; i < totalPoints; i++) {
        const bx = rpx[i];
        const by = rpy[i];
        if (lands[bx][by].kind === Island.lands.Town) {
          const townVal = lands[bx][by].value;
          lands[bx][by] = { kind: Island.lands.Monster, value: monLv };
          const mSpec = monsterSpec(monLv);
          ctx.logEvent(
            {
              v: 1,
              kind: "disaster.monsterAppear",
              island: name,
              point: [bx, by],
              landKind: Island.lands.Town,
              landValue: townVal,
              monsterKind: mSpec.kind,
            },
            id,
          );
          break;
        }
      }
    }
  } while (memo.monstersend > 0);

  // 5. 地盤沈下判定
  if (
    island.area > settings.disFallBorder &&
    ctx.random(1000) < settings.disFalldown
  ) {
    ctx.logEvent({ v: 1, kind: "disaster.falldownStart", island: name }, id);
    const sinking: boolean[][] = Array.from(
      { length: settings.islandSize },
      () => Array.from({ length: settings.islandSize }, () => false),
    );
    for (let i = 0; i < totalPoints; i++) {
      const x = rpx[i];
      const y = rpy[i];
      const landKind = lands[x][y].kind;
      const lv = lands[x][y].value;
      if (
        landKind !== Island.lands.Sea &&
        landKind !== Island.lands.Sbase &&
        landKind !== Island.lands.Oil &&
        landKind !== Island.lands.Mountain
      ) {
        if (
          countAround(lands, x, y, Island.lands.Sea, 7) +
            countAround(lands, x, y, Island.lands.Sbase, 7) >
          0
        ) {
          ctx.logEvent(
            {
              v: 1,
              kind: "disaster.falldownHit",
              island: name,
              point: [x, y],
              landKind,
              landValue: lv,
            },
            id,
          );
          sinking[x][y] = true;
        }
      }
    }
    for (let i = 0; i < totalPoints; i++) {
      const x = rpx[i];
      const y = rpy[i];
      if (sinking[x][y]) {
        lands[x][y] = { kind: Island.lands.Sea, value: 1 };
      } else if (lands[x][y].kind === Island.lands.Sea) {
        lands[x][y].value = 0;
      }
    }
  }

  // 6. 台風判定
  if (ctx.random(1000) < settings.disTyphoon) {
    ctx.logEvent({ v: 1, kind: "disaster.typhoonStart", island: name }, id);
    for (let i = 0; i < totalPoints; i++) {
      const x = rpx[i];
      const y = rpy[i];
      const landKind = lands[x][y].kind;
      const lv = lands[x][y].value;
      if (
        landKind === Island.lands.Farm ||
        landKind === Island.lands.Haribote
      ) {
        const shield =
          countAround(lands, x, y, Island.lands.Forest, 7) +
          countAround(lands, x, y, Island.lands.Monument, 7);
        if (ctx.random(12) < 6 - shield) {
          ctx.logEvent(
            {
              v: 1,
              kind: "disaster.typhoonHit",
              island: name,
              point: [x, y],
              landKind,
              landValue: lv,
            },
            id,
          );
          lands[x][y] = { kind: Island.lands.Plains, value: 0 };
        }
      }
    }
  }

  // 7. 巨大隕石判定
  if (ctx.random(1000) < settings.disHugeMeteo) {
    const x = ctx.random(settings.islandSize);
    const y = ctx.random(settings.islandSize);
    ctx.logEvent(
      {
        v: 1,
        kind: "disaster.hugeMeteo",
        island: name,
        point: [x, y],
      },
      id,
    );
    wideDamage({
      id,
      name,
      lands,
      x,
      y,
      logEvent: (event, targetId) => ctx.logEvent(event, targetId),
    });
  }

  // 8. 巨大ミサイル（記念碑落下）判定
  while (memo.bigmissile > 0) {
    memo.bigmissile--;
    const x = ctx.random(settings.islandSize);
    const y = ctx.random(settings.islandSize);
    ctx.logEvent(
      {
        v: 1,
        kind: "disaster.bigMissile",
        island: name,
        point: [x, y],
      },
      id,
    );
    wideDamage({
      id,
      name,
      lands,
      x,
      y,
      logEvent: (event, targetId) => ctx.logEvent(event, targetId),
    });
  }

  // 9. 隕石判定
  if (ctx.random(1000) < settings.disMeteo) {
    let first = true;
    while (first || ctx.random(2) === 0) {
      first = false;
      const x = ctx.random(settings.islandSize);
      const y = ctx.random(settings.islandSize);
      const landKind = lands[x][y].kind;
      const lv = lands[x][y].value;
      const point: [number, number] = [x, y];

      if (landKind === Island.lands.Sea && lv === 0) {
        ctx.logEvent(
          {
            v: 1,
            kind: "disaster.meteoSea",
            island: name,
            point,
            landKind,
            landValue: lv,
          },
          id,
        );
      } else if (landKind === Island.lands.Mountain) {
        ctx.logEvent(
          {
            v: 1,
            kind: "disaster.meteoMountain",
            island: name,
            point,
            landKind,
            landValue: lv,
          },
          id,
        );
        lands[x][y] = { kind: Island.lands.Waste, value: 0 };
        continue;
      } else if (landKind === Island.lands.Sbase) {
        ctx.logEvent(
          {
            v: 1,
            kind: "disaster.meteoSbase",
            island: name,
            point,
            landKind,
            landValue: lv,
          },
          id,
        );
      } else if (landKind === Island.lands.Monster) {
        ctx.logEvent(
          {
            v: 1,
            kind: "disaster.meteoMonster",
            island: name,
            point,
            monsterKind: monsterSpec(lv).kind,
          },
          id,
        );
      } else if (landKind === Island.lands.Sea) {
        ctx.logEvent(
          {
            v: 1,
            kind: "disaster.meteoShallow",
            island: name,
            point,
          },
          id,
        );
      } else {
        ctx.logEvent(
          {
            v: 1,
            kind: "disaster.meteoLand",
            island: name,
            point,
            landKind,
            landValue: lv,
          },
          id,
        );
      }
      lands[x][y] = { kind: Island.lands.Sea, value: 0 };
    }
  }

  // 10. 噴火判定
  if (ctx.random(1000) < settings.disEruption) {
    const x = ctx.random(settings.islandSize);
    const y = ctx.random(settings.islandSize);
    ctx.logEvent(
      {
        v: 1,
        kind: "disaster.eruptionStart",
        island: name,
        point: [x, y],
      },
      id,
    );
    lands[x][y] = { kind: Island.lands.Mountain, value: 0 };

    for (let i = 1; i < 7; i++) {
      const { sx, sy } = stepHex(x, y, i);
      if (!inBounds(sx, sy)) {
        continue;
      }
      const nKind = lands[sx][sy].kind;
      const nLv = lands[sx][sy].value;
      const point: [number, number] = [sx, sy];

      if (
        nKind === Island.lands.Sea ||
        nKind === Island.lands.Oil ||
        nKind === Island.lands.Sbase
      ) {
        if (nLv === 1) {
          ctx.logEvent(
            {
              v: 1,
              kind: "disaster.eruptionLand",
              island: name,
              point,
              landKind: nKind,
              landValue: nLv,
            },
            id,
          );
        } else {
          ctx.logEvent(
            {
              v: 1,
              kind: "disaster.eruptionShallow",
              island: name,
              point,
              landKind: nKind,
              landValue: nLv,
            },
            id,
          );
          lands[sx][sy] = { kind: Island.lands.Sea, value: 1 };
          continue;
        }
      } else if (
        nKind === Island.lands.Mountain ||
        nKind === Island.lands.Monster ||
        nKind === Island.lands.Waste
      ) {
        continue;
      } else {
        ctx.logEvent(
          {
            v: 1,
            kind: "disaster.eruptionDamage",
            island: name,
            point,
            landKind: nKind,
            landValue: nLv,
          },
          id,
        );
      }
      lands[sx][sy] = { kind: Island.lands.Waste, value: 0 };
    }
  }

  // 11. 食料・資金の上限処理
  if (island.food > 9999) {
    island.money += Math.trunc((island.food - 9999) / 10);
    island.food = 9999;
  }
  if (island.money > 9999) {
    island.money = 9999;
  }

  // 12. ターン終了時の再集計
  estimateIsland(island);

  // 13. 繁栄賞・災難賞判定
  pop = island.pop;
  const damage = memo.oldPop - pop;
  const parsed = parsePrize(island.prize);

  if (!(parsed.flags & 1) && pop >= 3000) {
    parsed.flags |= 1;
    ctx.logPrize(id, name, 1);
  } else if (!(parsed.flags & 2) && pop >= 5000) {
    parsed.flags |= 2;
    ctx.logPrize(id, name, 2);
  } else if (!(parsed.flags & 4) && pop >= 10000) {
    parsed.flags |= 4;
    ctx.logPrize(id, name, 3);
  }

  if (!(parsed.flags & 64) && damage >= 500) {
    parsed.flags |= 64;
    ctx.logPrize(id, name, 7);
  } else if (!(parsed.flags & 128) && damage >= 1000) {
    parsed.flags |= 128;
    ctx.logPrize(id, name, 8);
  } else if (!(parsed.flags & 256) && damage >= 2000) {
    parsed.flags |= 256;
    ctx.logPrize(id, name, 9);
  }

  island.prize = formatPrize(parsed);
}
