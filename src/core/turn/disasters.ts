import {
  countAround,
  encodeMonsterValue,
  estimateIsland,
  inBounds,
  isSeaKind,
  monsterSpec,
  seaAround,
  stepHex,
  wideDamage,
} from "../hex";
import * as Island from "../Island";
import { formatPrize, parsePrize } from "../prize";
import settings, { isQhakoRuleset } from "../settings";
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

  // 1. 地震判定（qhako: 遊園地で軽減）
  let amusementCount = 0;
  let zooCount = 0;
  if (isQhakoRuleset()) {
    for (let cx = 0; cx < settings.islandSize; cx++) {
      for (let cy = 0; cy < settings.islandSize; cy++) {
        const ck = lands[cx][cy].kind;
        if (ck === Island.lands.Amusement) amusementCount++;
        if (ck === Island.lands.Zoo) zooCount++;
      }
    }
  }
  const halfLifeDiv =
    isQhakoRuleset() && Math.floor(ctx.turn / 100) % 2 === 0 ? 2 : 1;
  const effRate = (r: number) => Math.floor(r / halfLifeDiv);

  const eqThreshold = isQhakoRuleset()
    ? Math.max(
        1,
        (memo.prepare2 + 1) * effRate(settings.disEarthquake) -
          amusementCount * 2,
      )
    : (memo.prepare2 + 1) * settings.disEarthquake;
  if (ctx.random(1000) < eqThreshold) {
    // 地震発生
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
        // 1/4で壊滅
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
    // qhako: 地震発生時に一定確率で海底大津波が連動発生（防波堤除く海隣接陸地へ被害）
    if (isQhakoRuleset() && ctx.random(4) === 0) {
      let tsunamiHits = 0;
      for (let i = 0; i < totalPoints && tsunamiHits < 4; i++) {
        const tx = rpx[i];
        const ty = rpy[i];
        const c = lands[tx][ty];
        if (
          !isSeaKind(c.kind, true) &&
          c.kind !== Island.lands.Mountain &&
          c.kind !== Island.lands.Hugecity &&
          seaAround(lands, tx, ty, 7, true) > 0
        ) {
          lands[tx][ty] = { kind: Island.lands.Waste, value: 0 };
          tsunamiHits++;
        }
      }
      if (tsunamiHits > 0) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "quakeTsunami",
            island: name,
            amount: tsunamiHits,
          },
          id,
        );
      }
    }
  }

  // 2. 食料不足（飢餓）
  if (island.food <= 0) {
    // 不足メッセージ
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
        // 1/4で壊滅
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
  if (ctx.random(1000) < effRate(settings.disTsunami)) {
    // 津波発生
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
        // 1d12 <= (周囲の海 - 1) で崩壊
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
      (rMon <
        Math.max(
          1,
          effRate(settings.disMonster) * island.area -
            (isQhakoRuleset() ? zooCount * 5 : 0),
        ) &&
        pop >= settings.disMonsBorder1) ||
      memo.monstersend > 0
    ) {
      // 怪獣出現：種類を決める
      let kind: number;
      if (memo.monstersend > 0) {
        // 人造
        kind = 0;
        memo.monstersend--;
      } else if (pop >= settings.disMonsBorder3) {
        // level3まで
        kind = ctx.random(settings.monsterLevel[2]) + 1;
      } else if (pop >= settings.disMonsBorder2) {
        // level2まで
        kind = ctx.random(settings.monsterLevel[1]) + 1;
      } else {
        // level1のみ
        kind = ctx.random(settings.monsterLevel[0]) + 1;
      }

      // lvの値を決める
      const monLv = encodeMonsterValue(
        kind,
        settings.monsterBHP[kind] + ctx.random(settings.monsterDHP[kind]),
      );

      // どこに現れるか決める
      for (let i = 0; i < totalPoints; i++) {
        const bx = rpx[i];
        const by = rpy[i];
        if (lands[bx][by].kind === Island.lands.Town) {
          // そのヘックスを怪獣に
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
    // 地盤沈下発生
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
        // 周囲に海があれば沈下対象にマーク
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
        // 沈下対象の所を浅瀬に
        lands[x][y] = { kind: Island.lands.Sea, value: 1 };
      } else if (lands[x][y].kind === Island.lands.Sea) {
        // 浅瀬は海に
        lands[x][y].value = 0;
      }
    }
  }

  // 6. 台風判定
  if (ctx.random(1000) < effRate(settings.disTyphoon)) {
    // 台風発生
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
        // 1d12 <= (6 - 周囲の森・記念碑) で崩壊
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
  if (ctx.random(1000) < effRate(settings.disHugeMeteo)) {
    // 落下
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
    // 広域被害ルーチン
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
    // 落下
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
    // 広域被害ルーチン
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
  let spaceInoraBonus = 0;
  if (isQhakoRuleset()) {
    for (let sx = 0; sx < settings.islandSize; sx++) {
      for (let sy = 0; sy < settings.islandSize; sy++) {
        const c = lands[sx][sy];
        if (
          c.kind === Island.lands.Monster &&
          Math.floor(c.value / 100) === 20
        ) {
          spaceInoraBonus += 20;
        }
      }
    }
  }
  if (ctx.random(1000) < effRate(settings.disMeteo) + spaceInoraBonus) {
    let first = true;
    while (first || ctx.random(2) === 0) {
      first = false;
      // 落下
      const x = ctx.random(settings.islandSize);
      const y = ctx.random(settings.islandSize);
      const landKind = lands[x][y].kind;
      const lv = lands[x][y].value;
      const point: [number, number] = [x, y];

      if (landKind === Island.lands.Sea && lv === 0) {
        // 海ポチャ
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
        // 山破壊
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
      } else if (isQhakoRuleset() && landKind === Island.lands.Warp) {
        // qhako: 転移装置への隕石落下は相手島の転移先装置へ転送（Perl logWarpMeteo 準拠）
        const tIsland = ctx.getIsland(lv);
        if (tIsland) {
          const size = settings.islandSize;
          outer: for (let rx = 0; rx < size; rx++) {
            for (let ry = 0; ry < size; ry++) {
              if (tIsland.lands[rx][ry].kind === Island.lands.WarpR) {
                const wp = stepHex(rx, ry, ctx.random(6) + 1);
                if (inBounds(wp.sx, wp.sy)) {
                  tIsland.lands[wp.sx][wp.sy] = {
                    kind: Island.lands.Sea,
                    value: 0,
                  };
                  ctx.logEvent(
                    {
                      v: 1,
                      kind: "qhako.event",
                      eventKey: "warpMeteor",
                      island: name,
                      point,
                    },
                    id,
                    tIsland.id,
                  );
                }
                break outer;
              }
            }
          }
        }
        continue;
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
        // 浅瀬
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

  // 10. 噴火判定（qhako: 周囲2hexに学校があれば抑止）
  if (ctx.random(1000) < effRate(settings.disEruption)) {
    const x = ctx.random(settings.islandSize);
    const y = ctx.random(settings.islandSize);
    if (
      isQhakoRuleset() &&
      countAround(lands, x, y, Island.lands.School, 19) > 0
    ) {
      // 学校により噴火抑止
    } else {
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
          // 海の場合
          if (nLv === 1) {
            // 浅瀬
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
          // それ以外の場合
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
  }

  // 11. 食料・資金の上限処理
  // 食料があふれてたら換金
  if (island.food > settings.maxFood) {
    island.money += Math.trunc((island.food - settings.maxFood) / 10);
    island.food = settings.maxFood;
  }
  // 金があふれてたら切り捨て
  if (island.money > settings.maxMoney) {
    island.money = settings.maxMoney;
  }

  // 12. ターン終了時の再集計
  estimateIsland(island);

  // 13. 繁栄賞・災難賞判定
  pop = island.pop;
  const damage = memo.oldPop - pop;
  const parsed = parsePrize(island.prize);

  // 繁栄賞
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

  // 災難賞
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

  // qhako: 人口150万人達成時の博覧会プレゼント授与＆重複防止フラグ (bit 10)
  if (isQhakoRuleset() && !(parsed.flags & (1 << 10)) && pop >= 15000) {
    parsed.flags |= 1 << 10;
    island.presents[9] = (island.presents[9] ?? 0) + 1;
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "expoAward",
        island: name,
      },
      id,
    );
  }

  // qhako: 反核運動カウントの自然鎮静化
  if (isQhakoRuleset() && island.antiNuke > 0 && ctx.random(10) === 0) {
    island.antiNuke--;
  }

  island.prize = formatPrize(parsed);
}
