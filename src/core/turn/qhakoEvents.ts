import type Hakojima from "../Hakojima";
import { countAround, HEX_RANGE_4, inBounds, stepHex } from "../hex";
import * as Island from "../Island";
import { parsePrize } from "../prize";
import settings from "../settings";
import {
  evaluateIslandOpinions,
  isWinterMonth,
  parseWeather,
  WEATHER_CLEAR,
  WEATHER_HEAVY_RAIN,
  WEATHER_RAIN,
} from "../weather";
import type { TurnContext } from "./context";
import { capAndConvertResources } from "./economy";

function logQhakoEvent(
  ctx: TurnContext,
  island: Island.Island,
  eventKey: string,
  amount?: number,
  point?: [number, number],
): void {
  ctx.logEvent(
    {
      v: 1,
      kind: "qhako.event",
      eventKey,
      island: island.name,
      amount,
      point,
    },
    island.id,
  );
}

/**
 * qhako 拡張災害・農業/環境イベント・防災軽減・良性ランダムイベント・島民意見。
 */
export function processQhakoDisastersAndEvents(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): void {
  const lands = island.lands;
  const totalPoints = settings.islandSize * settings.islandSize;
  const weather = parseWeather(island.weather);
  const winter = isWinterMonth(ctx.turn);

  // 1. 農業イベント（大豊作 / 豊作 / 凶作）
  const agRoll = ctx.random(1000);
  if (agRoll < 15 && island.farm > 0) {
    const bonus = Math.max(50, island.farm * 5);
    island.food += bonus;
    logQhakoEvent(ctx, island, "greatHarvest", bonus);
  } else if (agRoll < 45 && island.farm > 0) {
    const bonus = Math.max(20, island.farm * 2);
    island.food += bonus;
    logQhakoEvent(ctx, island, "goodHarvest", bonus);
  } else if (agRoll < 70 && island.farm > 0) {
    const loss = Math.min(island.food, Math.max(20, island.farm * 2));
    island.food -= loss;
    logQhakoEvent(ctx, island, "badHarvest", loss);
  }

  // 2. 気象災害（洪水・日照り）
  if (
    (weather.today === WEATHER_HEAVY_RAIN || weather.today === WEATHER_RAIN) &&
    weather.whp >= 7 &&
    ctx.random(100) < 25
  ) {
    const loss = Math.min(island.food, 100);
    island.food -= loss;
    island.disasterCount++;
    logQhakoEvent(ctx, island, "flood", loss);
  } else if (
    weather.today === WEATHER_CLEAR &&
    weather.whp <= 2 &&
    ctx.random(100) < 25
  ) {
    const loss = Math.min(island.food, 80);
    island.food -= loss;
    island.disasterCount++;
    logQhakoEvent(ctx, island, "drought", loss);
  }

  // 3. 環境・社会災害（公害・犯罪・赤潮・銀行倒産/港閉鎖）
  const halfLife = Math.floor(ctx.turn / 100) % 2 === 0;
  if (
    island.factory > island.forest * 20 + 40 &&
    ctx.random(100) < (halfLife ? 10 : 20)
  ) {
    for (let i = 0; i < totalPoints; i++) {
      const px = rpx[i];
      const py = rpy[i];
      if (
        lands[px][py].kind === Island.lands.Plains &&
        countAround(lands, px, py, Island.lands.Hospital, 19) === 0
      ) {
        lands[px][py] = { kind: Island.lands.Osen, value: 0 };
        island.disasterCount++;
        logQhakoEvent(ctx, island, "pollution", undefined, [px, py]);
        break;
      }
    }
  }

  if (island.pop >= 1000 && island.police === 0 && ctx.random(100) < 15) {
    for (let i = 0; i < totalPoints; i++) {
      const px = rpx[i];
      const py = rpy[i];
      if (lands[px][py].kind === Island.lands.Town) {
        lands[px][py] = {
          kind: Island.lands.Slum,
          value: Math.max(1, Math.floor(lands[px][py].value / 2)),
        };
        island.disasterCount++;
        logQhakoEvent(ctx, island, "crime", undefined, [px, py]);
        break;
      }
    }
  }

  // 公害の周囲連鎖（既存の汚染土壌から周囲1hexへ拡散、周囲2hexに病院があれば抑止）
  if (ctx.random(100) < 25) {
    let chained = false;
    for (let i = 0; i < totalPoints && !chained; i++) {
      const px = rpx[i];
      const py = rpy[i];
      if (lands[px][py].kind !== Island.lands.Osen) continue;
      for (let d = 1; d <= 6; d++) {
        const adj = stepHex(px, py, d);
        if (!inBounds(adj.sx, adj.sy)) continue;
        const aCell = lands[adj.sx][adj.sy];
        if (
          (aCell.kind === Island.lands.Plains ||
            aCell.kind === Island.lands.Town ||
            aCell.kind === Island.lands.Farm) &&
          countAround(lands, adj.sx, adj.sy, Island.lands.Hospital, 19) === 0
        ) {
          lands[adj.sx][adj.sy] = { kind: Island.lands.Osen, value: 0 };
          island.disasterCount++;
          logQhakoEvent(ctx, island, "pollutionChain", undefined, [
            adj.sx,
            adj.sy,
          ]);
          chained = true;
          break;
        }
      }
    }
  }

  // 銀行倒産（銀行が平地化し、資金の一部を喪失）
  if (ctx.random(1000) < 5) {
    for (let i = 0; i < totalPoints; i++) {
      const px = rpx[i];
      const py = rpy[i];
      if (lands[px][py].kind === Island.lands.Bank) {
        const loss = Math.floor(island.money * 0.25);
        island.money = Math.max(0, island.money - loss);
        lands[px][py] = { kind: Island.lands.Plains, value: 0 };
        island.disasterCount++;
        logQhakoEvent(ctx, island, "bankruptcy", loss, [px, py]);
        break;
      }
    }
  }

  // 港閉鎖（港が閉鎖・荒地化）
  if (ctx.random(1000) < 5) {
    for (let i = 0; i < totalPoints; i++) {
      const px = rpx[i];
      const py = rpy[i];
      if (lands[px][py].kind === Island.lands.Port) {
        lands[px][py] = { kind: Island.lands.Waste, value: 0 };
        island.disasterCount++;
        logQhakoEvent(ctx, island, "portClosed", undefined, [px, py]);
        break;
      }
    }
  }

  // 温泉沈下・再噴火（Sea value===2 の温泉が沈下または再噴火）
  if (ctx.random(1000) < 8) {
    for (let i = 0; i < totalPoints; i++) {
      const px = rpx[i];
      const py = rpy[i];
      if (
        lands[px][py].kind === Island.lands.Sea &&
        lands[px][py].value === 2
      ) {
        const erupt = ctx.random(2) === 0;
        lands[px][py] = erupt
          ? { kind: Island.lands.Mountain, value: 0 }
          : { kind: Island.lands.Sea, value: 1 };
        island.disasterCount++;
        logQhakoEvent(ctx, island, "onsenEvent", erupt ? 1 : 0, [px, py]);
        break;
      }
    }
  }

  // 赤潮（12〜3月は発生しない）
  if (!winter && island.sfarm > 0 && ctx.random(1000) < (halfLife ? 7 : 15)) {
    for (let i = 0; i < totalPoints; i++) {
      const px = rpx[i];
      const py = rpy[i];
      if (
        lands[px][py].kind === Island.lands.Sea &&
        lands[px][py].value >= 10
      ) {
        lands[px][py].value = 1;
        island.disasterCount++;
        logQhakoEvent(ctx, island, "redTide", undefined, [px, py]);
        break;
      }
    }
  }

  // 4. 4ヘクス減衰地震（消防署・学校・風車・防波堤の防御効果付き）
  if (ctx.random(1000) < 8) {
    const cx = rpx[0];
    const cy = rpy[0];
    let hitCount = 0;
    for (let idx = 0; idx < HEX_RANGE_4; idx++) {
      const { sx, sy } = stepHex(cx, cy, idx);
      if (!inBounds(sx, sy)) continue;
      const distFactor = idx < 7 ? 1 : idx < 19 ? 2 : idx < 37 ? 3 : 4;
      const defenseBonus = island.school * 5 + island.fireStation * 5;
      const hitChance = Math.max(5, Math.floor(40 / distFactor) - defenseBonus);
      const cell = lands[sx][sy];
      if (
        (cell.kind === Island.lands.Town ||
          cell.kind === Island.lands.Factory ||
          cell.kind === Island.lands.Tower) &&
        ctx.random(100) < hitChance
      ) {
        lands[sx][sy] = { kind: Island.lands.Waste, value: 0 };
        hitCount++;
      }
    }
    if (hitCount > 0) {
      island.disasterCount++;
      logQhakoEvent(ctx, island, "quake4hex", hitCount, [cx, cy]);
    }
  }

  // 5. 良性ランダムイベント（プレゼント獲得・博覧会副賞・純金の碑）
  if (ctx.random(1000) < 12) {
    const slot = ctx.random(9);
    island.presents[slot] = (island.presents[slot] ?? 0) + 1;
    logQhakoEvent(ctx, island, "giftFound", slot);
  }
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      const cell = lands[x][y];
      if (cell.kind === Island.lands.Expo) {
        island.money += 100;
      } else if (cell.kind === Island.lands.Monument && cell.value === 9) {
        // 純金の碑ボーナス
        island.money += 50;
      }
    }
  }

  // 6. 島民意見ログ（代表1件）
  const opinions = evaluateIslandOpinions(island);
  if (opinions.length > 0 && ctx.random(10) === 0) {
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.opinion",
        island: island.name,
        opinionKey: opinions[0],
      },
      island.id,
    );
  }

  capAndConvertResources(island);
}

/**
 * 20ターン毎の部門賞14種（Vprize1..14）および最多災害島への災害の碑授与。
 */
export function evaluateDepartmentPrizes(
  ctx: TurnContext,
  hako: Hakojima,
): void {
  if (hako.islands.length === 0 || ctx.turn % 20 !== 0) {
    return;
  }

  const countIslandCells = (
    isl: Island.Island,
    pred: (cell: Island.Land) => boolean,
  ): number => {
    let total = 0;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        const cell = isl.lands[x]?.[y];
        if (cell && pred(cell)) total++;
      }
    }
    return total;
  };

  // Perl 原本 @HprizeV (1..14) 準拠:
  // 農業王・工業王・商業王・水産王・森林王・ミサイル王・ハリボテ王・怪獣王・石油王・災害王・船舶王・記念碑王・宇宙王・園芸王
  const metrics: Array<(isl: Island.Island) => number> = [
    (i) => i.farm + i.sfarm, // 0: 農業王 (Vprize1)
    (i) => i.factory, // 1: 工業王 (Vprize2)
    (i) => i.tower, // 2: 商業王 (Vprize3)
    (i) =>
      i.sfarm +
      countIslandCells(
        i,
        (c) =>
          (c.kind === Island.lands.Sea && c.value >= 2) ||
          c.kind === Island.lands.FishSShip ||
          c.kind === Island.lands.FishMShip ||
          c.kind === Island.lands.FishLShip,
      ) *
        10, // 3: 水産王 (Vprize4)
    (i) => i.forest, // 4: 森林王 (Vprize5)
    (i) =>
      countIslandCells(
        i,
        (c) => c.kind === Island.lands.Base || c.kind === Island.lands.Sbase,
      ) +
      i.underground.reduce(
        (acc, slot) =>
          acc + slot.grid.flat().filter((cell) => cell.kind === 7).length,
        0,
      ), // 5: ミサイル王 (Vprize6)
    (i) => countIslandCells(i, (c) => c.kind === Island.lands.Haribote), // 6: ハリボテ王 (Vprize7)
    (i) => {
      let mask = parsePrize(i.prize).monstersMask;
      let count = 0;
      while (mask > 0n) {
        count += Number(mask & 1n);
        mask >>= 1n;
      }
      return count;
    }, // 7: 怪獣王 (Vprize8)
    (i) =>
      i.oil +
      i.seisei +
      countIslandCells(i, (c) => c.kind === Island.lands.Oil) * 10, // 8: 石油王 (Vprize9)
    (i) => i.disasterCount, // 9: 災害王 (Vprize10)
    (i) => countIslandCells(i, (c) => c.kind >= 101 && c.kind <= 116), // 10: 船舶王 (Vprize11)
    (i) =>
      countIslandCells(
        i,
        (c) =>
          c.kind === Island.lands.Monument || c.kind === Island.lands.SMonument,
      ), // 11: 記念碑王 (Vprize12)
    (i) => {
      let count = 0;
      for (let sx = 0; sx < hako.spaceMap.size; sx++) {
        for (let sy = 0; sy < hako.spaceMap.size; sy++) {
          if (hako.spaceMap.grid[sx][sy].nation === i.id) count++;
        }
      }
      return count;
    }, // 12: 宇宙王 (Vprize13)
    (i) =>
      countIslandCells(
        i,
        (c) => c.kind === Island.lands.Flower || c.kind === Island.lands.Park,
      ), // 13: 園芸王 (Vprize14)
  ];

  metrics.forEach((metricFn, prizeIdx) => {
    let bestIsland = hako.islands[0];
    let bestValue = metricFn(bestIsland);
    for (let i = 1; i < hako.islands.length; i++) {
      const candidate = hako.islands[i];
      const val = metricFn(candidate);
      if (val > bestValue) {
        bestValue = val;
        bestIsland = candidate;
      }
    }
    if (bestValue > 0) {
      bestIsland.vprizes[prizeIdx] = (bestIsland.vprizes[prizeIdx] ?? 0) + 1;
      bestIsland.rankPoint += 10;
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.vprize",
          island: bestIsland.name,
          prizeIndex: prizeIdx,
          turn: ctx.turn,
        },
        bestIsland.id,
      );

      // 災害部門1位には「災害の碑」(Monument value=8) を贈呈
      if (prizeIdx === 9) {
        for (let x = 0; x < settings.islandSize; x++) {
          let placed = false;
          for (let y = 0; y < settings.islandSize; y++) {
            if (bestIsland.lands[x][y].kind === Island.lands.Plains) {
              bestIsland.lands[x][y] = {
                kind: Island.lands.Monument,
                value: 8,
              };
              placed = true;
              break;
            }
          }
          if (placed) break;
        }
      }
    }
  });
}
