import {
  countAround,
  estimateIsland,
  inBounds,
  landName,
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
    ctx.publicLog(
      `<span class="name">${name}島</span>で大規模な<span class="disaster">地震</span>が発生！！`,
      id,
    );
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
          ctx.logData.logDisasterDamage({
            id,
            name,
            point: `(${x}, ${y})`,
            landName: landName(landKind, lv),
            disaster: "地震",
            result: "により壊滅しました。",
            turn: ctx.turn,
          });
          lands[x][y] = { kind: Island.lands.Waste, value: 0 };
        }
      }
    }
  }

  // 2. 食料不足（飢餓）
  if (island.food <= 0) {
    ctx.publicLog(
      `<span class="name">${name}島</span>の<span class="disaster">食料が不足</span>しています！！`,
      id,
    );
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
          const lName = landName(landKind, lv);
          ctx.publicLog(
            `<span class="name">${name}島(${x}, ${y})</span>の<b>${lName}</b>に<b>食料を求めて住民が殺到</b>。<b>${lName}</b>は壊滅しました。`,
            id,
          );
          lands[x][y] = { kind: Island.lands.Waste, value: 0 };
        }
      }
    }
  }

  // 3. 津波判定
  if (ctx.random(1000) < settings.disTsunami) {
    ctx.publicLog(
      `<span class="name">${name}島</span>付近で<span class="disaster">津波</span>発生！！`,
      id,
    );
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
          ctx.logData.logDisasterDamage({
            id,
            name,
            point: `(${x}, ${y})`,
            landName: landName(landKind, lv),
            disaster: "津波",
            result: "により崩壊しました。",
            turn: ctx.turn,
          });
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
          const lName = landName(Island.lands.Town, lands[bx][by].value);
          lands[bx][by] = { kind: Island.lands.Monster, value: monLv };
          const mSpec = monsterSpec(monLv);
          ctx.publicLog(
            `<span class="name">${name}島</span>に<b>怪獣${mSpec.name}</b>出現！！<span class="name">(${bx}, ${by})</span>の<b>${lName}</b>が踏み荒らされました。`,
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
    ctx.publicLog(
      `<span class="name">${name}島</span>で<span class="disaster">地盤沈下</span>が発生しました！！`,
      id,
    );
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
          ctx.publicLog(
            `<span class="name">${name}島(${x}, ${y})</span>の<b>${landName(landKind, lv)}</b>は海の中へ沈みました。`,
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
    ctx.publicLog(
      `<span class="name">${name}島</span>に<span class="disaster">台風</span>上陸！！`,
      id,
    );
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
          ctx.logData.logDisasterDamage({
            id,
            name,
            point: `(${x}, ${y})`,
            landName: landName(landKind, lv),
            disaster: "台風",
            result: "で飛ばされました。",
            turn: ctx.turn,
          });
          lands[x][y] = { kind: Island.lands.Plains, value: 0 };
        }
      }
    }
  }

  // 7. 巨大隕石判定
  if (ctx.random(1000) < settings.disHugeMeteo) {
    const x = ctx.random(settings.islandSize);
    const y = ctx.random(settings.islandSize);
    ctx.publicLog(
      `<span class="name">${name}島(${x}, ${y})</span>地点に<span class="disaster">巨大隕石</span>が落下！！`,
      id,
    );
    wideDamage({ id, name, lands, x, y, publicLog: ctx.publicLog });
  }

  // 8. 巨大ミサイル（記念碑落下）判定
  while (memo.bigmissile > 0) {
    memo.bigmissile--;
    const x = ctx.random(settings.islandSize);
    const y = ctx.random(settings.islandSize);
    ctx.publicLog(
      `<b>何かとてつもないもの</b>が<span class="name">${name}島(${x}, ${y})</span>地点に落下しました！！`,
      id,
    );
    wideDamage({ id, name, lands, x, y, publicLog: ctx.publicLog });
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
      const lName = landName(landKind, lv);
      const point = `(${x}, ${y})`;

      if (landKind === Island.lands.Sea && lv === 0) {
        ctx.publicLog(
          `<span class="name">${name}島${point}</span>の<b>${lName}</b>に<span class="disaster">隕石</span>が落下しました。`,
          id,
        );
      } else if (landKind === Island.lands.Mountain) {
        ctx.publicLog(
          `<span class="name">${name}島${point}</span>の<b>${lName}</b>に<span class="disaster">隕石</span>が落下、<b>${lName}</b>は消し飛びました。`,
          id,
        );
        lands[x][y] = { kind: Island.lands.Waste, value: 0 };
        continue;
      } else if (landKind === Island.lands.Sbase) {
        ctx.publicLog(
          `<span class="name">${name}島${point}</span>の<b>${lName}</b>に<span class="disaster">隕石</span>が落下、<b>${lName}</b>は崩壊しました。`,
          id,
        );
      } else if (landKind === Island.lands.Monster) {
        ctx.publicLog(
          `<b>怪獣${lName}</b>がいた<span class="name">${name}島${point}</span>地点に<span class="disaster">隕石</span>が落下、陸地は<b>怪獣${lName}</b>もろとも水没しました。`,
          id,
        );
      } else if (landKind === Island.lands.Sea) {
        ctx.publicLog(
          `<span class="name">${name}島${point}</span>地点に<span class="disaster">隕石</span>が落下、海底がえぐられました。`,
          id,
        );
      } else {
        ctx.publicLog(
          `<span class="name">${name}島${point}</span>地点の<b>${lName}</b>に<span class="disaster">隕石</span>が落下、一帯が水没しました。`,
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
    ctx.publicLog(
      `<span class="name">${name}島(${x}, ${y})</span>地点で<span class="disaster">火山が噴火</span>、<b>山</b>が出来ました。`,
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
      const nName = landName(nKind, nLv);
      const point = `(${sx}, ${sy})`;

      if (
        nKind === Island.lands.Sea ||
        nKind === Island.lands.Oil ||
        nKind === Island.lands.Sbase
      ) {
        if (nLv === 1) {
          ctx.logData.logDisasterDamage({
            id,
            name,
            point,
            pointSuffix: "地点",
            landName: nName,
            particle: "は、",
            disaster: "噴火",
            result: "の影響で陸地になりました。",
            turn: ctx.turn,
          });
        } else {
          ctx.logData.logDisasterDamage({
            id,
            name,
            point,
            pointSuffix: "地点",
            landName: nName,
            particle: "は、",
            disaster: "噴火",
            result: "の影響で海底が隆起、浅瀬になりました。",
            turn: ctx.turn,
          });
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
        ctx.logData.logDisasterDamage({
          id,
          name,
          point,
          pointSuffix: "地点",
          landName: nName,
          particle: "は、",
          disaster: "噴火",
          result: "の影響で壊滅しました。",
          turn: ctx.turn,
        });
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
    ctx.logPrize(id, name, settings.prize[1]);
  } else if (!(parsed.flags & 2) && pop >= 5000) {
    parsed.flags |= 2;
    ctx.logPrize(id, name, settings.prize[2]);
  } else if (!(parsed.flags & 4) && pop >= 10000) {
    parsed.flags |= 4;
    ctx.logPrize(id, name, settings.prize[3]);
  }

  if (!(parsed.flags & 64) && damage >= 500) {
    parsed.flags |= 64;
    ctx.logPrize(id, name, settings.prize[7]);
  } else if (!(parsed.flags & 128) && damage >= 1000) {
    parsed.flags |= 128;
    ctx.logPrize(id, name, settings.prize[8]);
  } else if (!(parsed.flags & 256) && damage >= 2000) {
    parsed.flags |= 256;
    ctx.logPrize(id, name, settings.prize[9]);
  }

  island.prize = formatPrize(parsed);
}
