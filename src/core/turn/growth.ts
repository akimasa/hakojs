import coms from "../coms";
import { isTournamentMode } from "../gameMode";
import {
  chkAround,
  countAround,
  countAroundEX,
  countGrow,
  encodeMonsterValue,
  HEX_RANGE_1,
  inBounds,
  isUnderseaCityOrFarm,
  landLogFields,
  monsterSpec,
  replaceLandPreservingNation,
  resolveUnderseaLogLand,
  seaAround,
  shipSpec,
  stepHex,
  wideDamage,
} from "../hex";
import * as Island from "../Island";
import settings, { isDisasterHalvingTurn, isQhakoRuleset } from "../settings";
import { getWeatherTurnFlags, parseWeather } from "../weather";
import { markGrowthMonsterSpawned, type TurnContext } from "./context";
import {
  getQhakoEconomyMeta,
  ORDER_FLAG_FIRE_AUTO_RECOVER,
  ORDER_FLAG_OIL_MONEY,
} from "./economy";
import {
  calcMegaMergeDenom,
  tryMergeGiantPairAtHex,
  tryMergeHugeCityAtHex,
} from "./merge";
import { queueFireAutoRecoverCommands } from "./qhakoCommands";
import {
  evaluatePreHexQhakoEvents,
  processHexBank,
  processHexOnsenSubsidence,
  processHexPollutionSpreadAndSeisei,
  processHexRainForestGrowth,
  processHexSeaInoraAndBalloon,
} from "./qhakoEvents";
import { getShipMeta, isShipKind } from "./qhakoShips";
import { getTurnStart } from "./turnStart";

function countAroundWithMinValue(
  lands: Island.Land[][],
  x: number,
  y: number,
  kind: Island.lands,
  minValue: number,
  range: number,
): number {
  let count = 0;
  for (let i = 0; i < range; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) continue;
    const c = lands[sx][sy];
    if (c.kind === kind && c.value >= minValue) {
      count++;
    }
  }
  return count;
}

function countAroundWithExactValue(
  lands: Island.Land[][],
  x: number,
  y: number,
  kind: Island.lands,
  exactValue: number,
  range: number,
): number {
  let count = 0;
  for (let i = 0; i < range; i++) {
    const { sx, sy } = stepHex(x, y, i);
    if (!inBounds(sx, sy)) continue;
    const c = lands[sx][sy];
    if (c.kind === kind && c.value === exactValue) {
      count++;
    }
  }
  return count;
}

function isGiantPairTerrain(kind: Island.lands): boolean {
  return (
    kind === Island.lands.Megacity ||
    kind === Island.lands.MegaFarm ||
    kind === Island.lands.MegaFact ||
    kind === Island.lands.Megatower
  );
}

/**
 * 単ヘックス火災判定・処理 (Perl hako-turn.cgi:5665-5747)
 * forced=true (制裁11: 座標指定火災) のときは燃える地形であれば確率を 100% として通常火災ロジックを実行する。
 */
export function triggerHexFire(
  ctx: TurnContext,
  island: Island.Island,
  x: number,
  y: number,
  forced = false,
): void {
  if (!inBounds(x, y)) return;
  const [name, id] = [island.name, island.id];
  const qhakoMode = isQhakoRuleset();
  const parsedWeather = qhakoMode ? parseWeather(island.weather) : null;
  const wkind = parsedWeather?.today ?? 1;
  const whp = parsedWeather?.whp ?? 4;

  const cell = island.lands[x][y];
  const landKind = cell.kind;
  const lv = cell.value;
  const isUnderseaFacility = qhakoMode && isUnderseaCityOrFarm(cell);
  const isOilOrUndersea = landKind === Island.lands.Oil || isUnderseaFacility;
  const fireLogLand = isUnderseaFacility
    ? resolveUnderseaLogLand(cell)
    : { landKind, landValue: lv };

  const isFireTarget = qhakoMode
    ? (landKind === Island.lands.Town && lv > 30) ||
      landKind === Island.lands.Megacity ||
      (landKind === Island.lands.Slum && lv > 30) ||
      (landKind === Island.lands.Oil && lv >= 5) ||
      isUnderseaFacility ||
      landKind === Island.lands.Haribote ||
      landKind === Island.lands.Fire ||
      landKind === Island.lands.Police ||
      landKind === Island.lands.Hospital ||
      landKind === Island.lands.Factory
    : (landKind === Island.lands.Town && lv > 30) ||
      landKind === Island.lands.Haribote ||
      landKind === Island.lands.Factory;

  if (!isFireTarget) return;

  let shouldBurn = forced;
  if (!shouldBurn) {
    // 災害半減期 ($Hdishangen) を反映 (Perl hako-turn.cgi:55)
    const effDisFire =
      settings.disFire * (isDisasterHalvingTurn(ctx.turn) ? 0.5 : 1);

    // Perl hako-turn.cgi:5676-5690: 分母 wf で天候倍率を表現（乾燥500・通常1000・雨2000・大雨&高保水4000）
    let wf = 1000;
    if (qhakoMode && !isOilOrUndersea) {
      if (whp < 2 && wkind < 3) {
        wf = 500;
      } else if (wkind > 3) {
        wf = whp > 7 ? 4000 : 2000;
      }
    }
    shouldBurn = ctx.random(wf) < effDisFire;
  }

  if (!shouldBurn) return;

  if (qhakoMode) {
    const sMonAround = countAround(
      island.lands,
      x,
      y,
      Island.lands.SMonument,
      7,
    );
    const landSafeAround =
      countAround(island.lands, x, y, Island.lands.Forest, 7) +
      countAround(island.lands, x, y, Island.lands.Monument, 7) +
      countAround(island.lands, x, y, Island.lands.Flower, 7) +
      countAround(island.lands, x, y, Island.lands.Windmill, 7) +
      countAround(island.lands, x, y, Island.lands.Park, 7) +
      sMonAround;

    const vulnerable =
      landSafeAround === 0 ||
      (isOilOrUndersea && sMonAround === 0) ||
      (landKind === Island.lands.Oil && lv === 7) ||
      landKind === Island.lands.Fire;

    if (vulnerable) {
      const fire1 = countAround(island.lands, x, y, Island.lands.Fire, 19);
      const fire2 = countAroundWithMinValue(
        island.lands,
        x,
        y,
        Island.lands.Fire,
        10,
        37,
      );
      const fire3 = countAroundWithExactValue(
        island.lands,
        x,
        y,
        Island.lands.Oil,
        7,
        19,
      );

      if (
        fire1 + fire2 > 0 &&
        landKind !== Island.lands.Fire &&
        !isOilOrUndersea
      ) {
        // 陸の火災を消防署/S消防署で消火 (消火費50億, Perl hako-turn.cgi:5707-5709 logFireD)
        if (island.money > 50) {
          island.money -= 50;
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "fireExtinguish",
              island: name,
              point: [x, y],
              ...fireLogLand,
            },
            id,
          );
        } else {
          ctx.logEvent(
            {
              v: 1,
              kind: "disaster.fire",
              island: name,
              point: [x, y],
              landKind: fireLogLand.landKind,
              landValue: fireLogLand.landValue,
            },
            id,
          );
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Waste,
            0,
          );
        }
      } else if (
        fire2 + fire3 > 0 &&
        isOilOrUndersea &&
        !(landKind === Island.lands.Oil && lv === 7)
      ) {
        // 海底火災をS消防署/海底消防署で消火 (消火費100億, Perl hako-turn.cgi:5717-5719 logFireD)
        if (island.money > 100) {
          island.money -= 100;
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "fireExtinguish",
              island: name,
              point: [x, y],
              ...fireLogLand,
            },
            id,
          );
        } else {
          ctx.logEvent(
            {
              v: 1,
              kind: "disaster.fire",
              island: name,
              point: [x, y],
              landKind: fireLogLand.landKind,
              landValue: fireLogLand.landValue,
            },
            id,
          );
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Sea,
            0,
          );
        }
      } else if (isOilOrUndersea) {
        if (
          landKind === Island.lands.Oil &&
          (island.orderFlags & ORDER_FLAG_FIRE_AUTO_RECOVER) !== 0
        ) {
          if (lv === 5) {
            island.commands.unshift({
              kind: coms.coms.dbase.id,
              target: id,
              x,
              y,
              arg: 0,
            });
          } else if (lv === 7) {
            island.commands.unshift({
              kind: coms.coms.fireStation.id,
              target: id,
              x,
              y,
              arg: 0,
            });
          }
          if (island.commands.length > settings.commandMax) {
            island.commands.length = settings.commandMax;
          }
        }
        ctx.logEvent(
          {
            v: 1,
            kind: "disaster.fire",
            island: name,
            point: [x, y],
            landKind: fireLogLand.landKind,
            landValue: fireLogLand.landValue,
          },
          id,
        );
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Sea,
          0,
        );
      } else {
        ctx.logEvent(
          {
            v: 1,
            kind: "disaster.fire",
            island: name,
            point: [x, y],
            landKind,
            landValue: lv,
          },
          id,
        );
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Waste,
          0,
        );
        if (
          landKind === Island.lands.Fire &&
          (island.orderFlags & ORDER_FLAG_FIRE_AUTO_RECOVER) !== 0
        ) {
          queueFireAutoRecoverCommands(island, x, y);
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "fireAutoRecover",
              island: name,
              point: [x, y],
            },
            id,
          );
        }
      }
    }
  } else {
    // classic 火災判定
    if (
      countAround(island.lands, x, y, Island.lands.Forest, 7) +
        countAround(island.lands, x, y, Island.lands.Monument, 7) ===
      0
    ) {
      ctx.logEvent(
        {
          v: 1,
          kind: "disaster.fire",
          island: name,
          point: [x, y],
          landKind,
          landValue: lv,
        },
        id,
      );
      island.lands[x][y] = replaceLandPreservingNation(
        island.lands[x][y],
        Island.lands.Waste,
        0,
      );
    }
  }
}

/**
 * 船と怪獣の処理。Perl の doEachHex と同じく、成長と同じ1周の中でマスに来た順に呼ぶ。
 * visit は、Perl が next でこのマスの残りの判定を飛ばすときに true を返す。
 */
export interface HexMovers {
  visit: (x: number, y: number) => boolean;
  spawnBattleFieldKInora: (x: number, y: number) => boolean;
}

function isMoverTerrain(kind: Island.lands): boolean {
  return (
    isShipKind(kind) ||
    kind === Island.lands.Monster ||
    kind === Island.lands.KInora
  );
}

// 成長および単ヘックス災害
export function processEachHex(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
  forcedFirePoint?: { x: number; y: number },
  movers?: HexMovers,
): void {
  const [name, id] = [island.name, island.id];
  const qhakoMode = isQhakoRuleset();

  // Perl hako-turn.cgi:4643-4703: Battle Field ($id > 90) 専用 doEachHex 処理
  // 通常島の成長・スラム化・保水力/洪水/日照り・火災等を通らず専用ブロックで早期リターンする
  // （究想いのらの出現・移動は movers に任せる）
  if (qhakoMode && (Boolean(island.isBattleField) || id > 90)) {
    const BF_MONSTER_L3 = [1, 2, 3, 4, 5, 6, 7] as const;
    const memo = ctx.islandMemo[id];
    const totalPoints = settings.islandSize * settings.islandSize;
    for (let i = 0; i < totalPoints; i++) {
      const x = rpx[i];
      const y = rpy[i];
      const cell = island.lands[x][y];
      const landKind = cell.kind;
      const lv = cell.value;

      if (landKind === Island.lands.Town) {
        const hasPendingMonsterSend =
          memo &&
          (memo.monstersend > 0 ||
            (memo.monstersend1 ?? 0) > 0 ||
            (memo.monstersend2 ?? 0) > 0 ||
            (memo.monstersend3 ?? 0) > 0);
        if (ctx.random(500) === 0 || hasPendingMonsterSend) {
          let kind: number =
            BF_MONSTER_L3[ctx.random(BF_MONSTER_L3.length)] ?? 1;
          if (memo && memo.monstersend > 0) {
            kind = 0;
            memo.monstersend--;
          } else if (memo && (memo.monstersend1 ?? 0) > 0) {
            kind = 11;
            memo.monstersend1 = (memo.monstersend1 ?? 0) - 1;
          } else if (memo && (memo.monstersend2 ?? 0) > 0) {
            kind = 22;
            memo.monstersend2 = (memo.monstersend2 ?? 0) - 1;
          } else if (memo && (memo.monstersend3 ?? 0) > 0) {
            kind = 25;
            memo.monstersend3 = (memo.monstersend3 ?? 0) - 1;
          }
          const bhp = settings.monsterBHP[kind] ?? 2;
          const dhp = settings.monsterDHP[kind] ?? 1;
          const monLv = encodeMonsterValue(
            kind,
            bhp + (dhp > 0 ? ctx.random(dhp) : 0),
          );
          ctx.logEvent(
            {
              v: 1,
              kind: "disaster.monsterAppear",
              island: name,
              point: [x, y],
              landKind,
              landValue: lv,
              monsterKind: monsterSpec(monLv).kind,
            },
            id,
          );
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Monster,
            monLv,
          );
        } else {
          cell.value = Math.min(200, lv + ctx.random(20));
        }
      } else if (landKind === Island.lands.Slum) {
        if (ctx.random(2) === 0) {
          cell.kind = Island.lands.Town;
        }
      } else if (landKind === Island.lands.Plains) {
        if (ctx.random(5) === 0) {
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Town,
            1,
          );
        }
      } else if (landKind === Island.lands.Waste) {
        if (ctx.random(2) === 0) {
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Plains,
            0,
          );
        }
      } else if (landKind === Island.lands.Sea) {
        movers?.spawnBattleFieldKInora(x, y);
      } else if (landKind === Island.lands.KInora) {
        movers?.visit(x, y);
      }
    }
    return;
  }

  const monsterMove: number[][] = Array.from(
    { length: settings.islandSize },
    () => Array.from({ length: settings.islandSize }, () => 0),
  );

  // 増える人口のタネ値
  let addpop = 10; // 村、町
  let addpop2 = 0; // 都市
  let pop3 = 0; // 大都市 (qhako 3段階目)

  const wFlags = qhakoMode ? getWeatherTurnFlags(island) : undefined;

  if (island.food < 0) {
    // 食料不足
    addpop = -30;
    if (qhakoMode) {
      addpop2 = -10;
      pop3 = -10;
    }
  } else if (ctx.islandMemo[island.id]?.propaganda === 1) {
    // 誘致活動中
    addpop = 30;
    addpop2 = qhakoMode ? 4 : 3;
    pop3 = qhakoMode ? 4 : 0;
  }

  let preHexEvents: ReturnType<typeof evaluatePreHexQhakoEvents> | undefined;
  let ecoMeta: ReturnType<typeof getQhakoEconomyMeta>;
  let pollutionActive = false;
  let kaiteiRate = 0;
  // Perl hako-turn.cgi:5494-5523: 合体の判定ごとに計算するので、公害の連鎖が止まれば確率が戻る
  const currentMergeDenom = () =>
    calcMegaMergeDenom(island, {
      ctx,
      propaganda: ctx.islandMemo[id]?.propaganda === 1,
      eventBonus: Boolean(preHexEvents?.event),
      crime: Boolean(preHexEvents?.crime),
      pollution: pollutionActive,
      flood: Boolean(wFlags?.floodTriggered),
      drought: Boolean(wFlags?.droughtTriggered),
    });

  if (qhakoMode) {
    ctx.islandMemo[id]?.spawnedMonstersInGrowth?.clear();
    ctx.islandMemo[id]?.spawnedShipsInGrowth?.clear();
    const isBattleField = Boolean(island.isBattleField) || island.id > 90;
    // ヘックス成長ループ前に犯罪多発 (Crime)・公害 (Pollution)・良性イベント (event) を判定 (Perl hako-turn.cgi:4770-4829)
    preHexEvents = isBattleField
      ? undefined
      : evaluatePreHexQhakoEvents(ctx, island, rpx, rpy);
    if (preHexEvents) {
      preHexEvents.handledInGrowth = true;
      pollutionActive = preHexEvents.pollution;
      if (wFlags?.rainForestGrowth) {
        // Perl hako-turn.cgi:4626 (logEvent)
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "rainForestGrowth",
            island: name,
          },
          id,
        );
        preHexEvents.rainForestGrowthLogged = true;
      }
    }
    ecoMeta = getQhakoEconomyMeta(island);
    kaiteiRate = getTurnStart(ctx, island).seaRate;
    // 洪水・日照り補正 (Perl hako-turn.cgi:4756-4767, 4842-4851)
    // advanceWeather が洪水時に whp=8、日照り時に whp=1 へリセットするため確定フラグを参照する
    if (wFlags?.floodTriggered) {
      addpop -= ctx.random(30) + 5;
      addpop2 -= ctx.random(15) + 4;
      pop3 -= ctx.random(10) + 4;
    }
    if (wFlags?.droughtTriggered) {
      addpop -= ctx.random(20) + 5;
      addpop2 -= 5;
      pop3 -= 5;
    }
    // 犯罪多発補正 (Perl L4852-4856)
    if (preHexEvents?.crime) {
      addpop -= ctx.random(10) + 5;
      addpop2 -= 4;
      pop3 -= 5;
    }
    // 商業過剰補正 (Perl L4857-4862)
    if (ecoMeta && ecoMeta.towerD > 0) {
      addpop -= 3;
      addpop2 -= 1;
      pop3 -= 2;
    }
    // 良性イベント補正 (Perl L4863-4867)
    if (preHexEvents?.event) {
      addpop += 30;
      addpop2 += 5;
      pop3 += 5;
    }
    // 人口増イベント2補正: 究想いのら撃破・トランプ一致ボーナス (Perl L4868-4872)
    const extIsland = island as Island.Island & {
      event2?: number;
      displus?: number;
    };
    if (extIsland.event2 === 1) {
      addpop += 50;
      addpop2 += 15;
      pop3 += 10;
      extIsland.event2 = 0;
    }
    // 宝船補正 (Perl L4873-4878)
    if (ecoMeta?.hasTreasureShip) {
      addpop += 5;
      addpop2 += 2;
      pop3 += 1;
      extIsland.displus = 70;
    }
    // 黄金期補正 (Perl L4879-4884)
    if (ecoMeta?.goldenAge) {
      addpop += 20;
      addpop2 += 6;
      pop3 += 4;
      extIsland.displus = 150;
    }
  }

  // Perl hako-turn.cgi:4712: 油田の残数カウンタ（最後の1油田で一括加算・1行ログ出力）
  let oilFieldCount = 0;
  let oilPoint: [number, number] = [0, 0];
  if (qhakoMode) {
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        const cell = island.lands[x]?.[y];
        if (cell && cell.kind === Island.lands.Oil && cell.value === 0) {
          oilFieldCount++;
          oilPoint = [x, y];
        }
      }
    }
  }
  let oilFlag = oilFieldCount;
  const payOilIncome = (x: number, y: number): void => {
    const point: [number, number] = [x, y];
    const landKind = Island.lands.Oil;
    const landValue = 0;
    if ((island.orderFlags & ORDER_FLAG_OIL_MONEY) !== 0) {
      const totalMoney = oilFieldCount * settings.oilMoney * 2;
      island.money += totalMoney;
      ctx.addPrizeMoney?.(id, totalMoney, "onsen");
      ctx.logEvent(
        {
          v: 1,
          kind: "growth.oilIncome",
          island: name,
          point,
          landKind,
          landValue,
          amount: totalMoney,
        },
        id,
      );
    } else {
      const totalOil = oilFieldCount * settings.oilMoney;
      island.oil += totalOil;
      ctx.logEvent(
        {
          v: 1,
          kind: "growth.oilIncome",
          island: name,
          point,
          landKind,
          landValue,
          amount: totalOil,
          unit: "oil",
        },
        id,
      );
    }
  };
  let goldMonumentCount = 0;

  // ループ
  const totalPoints = settings.islandSize * settings.islandSize;
  for (let i = 0; i < totalPoints; i++) {
    const x = rpx[i];
    const y = rpy[i];
    let landKind = island.lands[x][y].kind;
    let lv = island.lands[x][y].value;
    let degenerated = false;
    // 海底都市 (Sea + kind2=Town) は Perl の $HlandOil (lv >= 35) として成長させる
    const isUnderseaCity =
      qhakoMode &&
      landKind === Island.lands.Sea &&
      island.lands[x][y].kind2 === Island.lands.Town;
    if (isUnderseaCity) {
      landKind = Island.lands.Oil;
      lv = island.lands[x][y].value2 ?? 35;
    }

    if (
      qhakoMode &&
      (landKind === Island.lands.Town ||
        landKind === Island.lands.Slum ||
        isGiantPairTerrain(landKind) ||
        isUnderseaCity ||
        (landKind === Island.lands.Oil && lv >= 35))
    ) {
      // Perl (hako-turn.cgi:4897-4917) 準拠:
      // スラム化・スラム復帰・公害連鎖（変化時は同ターン成長をスキップ）
      if (preHexEvents) {
        const slumThreshold =
          preHexEvents.unemployment + (ecoMeta?.towerD ?? 0);
        if (
          landKind === Island.lands.Town &&
          lv < 130 &&
          slumThreshold > 0 &&
          ctx.random(preHexEvents.crimeDenom) < slumThreshold
        ) {
          ctx.logEvent(
            {
              v: 1,
              kind: "growth.slum",
              island: name,
              point: [x, y],
              landKind,
              landValue: lv,
            },
            id,
          );
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Slum,
            lv,
          );
          island.disasterCount++;
          continue;
        }
        if (
          landKind === Island.lands.Slum &&
          preHexEvents.unemployment === 0 &&
          ctx.random(3) === 0
        ) {
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Town,
            lv,
          );
          continue;
        }
        if (
          pollutionActive &&
          landKind === Island.lands.Town &&
          island.hospital === 0
        ) {
          if (ctx.random(100) > 30) {
            pollutionActive = false;
            (island as Island.Island & { Pollution?: number }).Pollution = 0;
          }
          const hasForest = chkAround(
            island.lands,
            x,
            y,
            Island.lands.Forest,
            7,
          );
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Osen,
            hasForest ? 1 : ctx.random(3) + 1,
          );
          island.disasterCount++;
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "pollution",
              island: name,
              point: [x, y],
              landKind,
              landValue: lv,
            },
            id,
          );
          continue;
        }
      }

      // Perl (hako-turn.cgi:4919-5043) 準拠:
      // 3段階成長 + 周囲1hex補正 + 海底都市維持費/海化 + 巨大地形悪条件退化
      let localPop1 = addpop;
      let localPop2 = addpop2;
      let localPop3 = pop3;
      let slumFlag = 0;

      for (let j = 0; j < 7; j++) {
        const { sx, sy } = stepHex(x, y, j);
        if (!inBounds(sx, sy)) continue;
        const nCell = island.lands[sx][sy];
        if (
          nCell.kind === Island.lands.Monument ||
          nCell.kind === Island.lands.SMonument ||
          nCell.kind === Island.lands.Forest ||
          (nCell.kind === Island.lands.Waste && nCell.value >= 10)
        ) {
          // 記念碑・海底記念碑・森・温泉
          localPop1 += 2;
          localPop2 += 1;
        } else if (nCell.kind === Island.lands.School) {
          // 学校 (Perl hako-turn.cgi:4935-4951: $count = -1 でも if($count) が真のため -3 ペナルティが発動)
          localPop1 += 2;
          localPop2 += 2;
          slumFlag = -1;
        } else if (nCell.kind === Island.lands.Slum) {
          if (slumFlag === 0) slumFlag = 1;
        } else if (nCell.kind === Island.lands.Osen) {
          localPop1 -= 15;
        }
      }
      if (slumFlag !== 0) {
        localPop1 -= 3;
        localPop2 -= 3;
        localPop3 -= 3;
      }

      if (landKind === Island.lands.Oil) {
        // 海底都市維持費 (Perl L4954-4965)
        island.money -= 1;
        island.food -= Math.trunc(lv * settings.eatenFood);
        if (island.money < 0) {
          localPop1 -= 20;
          island.money = 0;
        }
        if (island.food < 0) {
          localPop1 -= 20;
          island.food = 0;
        }
      }

      if (isGiantPairTerrain(landKind)) {
        // 巨大地形4種の悪条件退化 (Perl L4976-5007)
        let r1 = 3;
        let r2 = -3;
        let r3 = 0;
        if (island.hospital > 0) {
          r1 = 0;
          r2 = -4;
          r3 = 1;
        }
        if (landKind !== Island.lands.Megacity) {
          r1 = -1;
          r2 = -7;
          r3 = 2;
        }
        if (
          ctx.random(5) > r3 &&
          (localPop1 < r1 || localPop2 < r2 || localPop3 < r2)
        ) {
          const megaLand = island.lands[x][y];
          if (landKind === Island.lands.MegaFact) {
            island.lands[x][y] = replaceLandPreservingNation(
              island.lands[x][y],
              Island.lands.Factory,
              90,
            );
          } else if (landKind === Island.lands.MegaFarm) {
            island.lands[x][y] = replaceLandPreservingNation(
              island.lands[x][y],
              Island.lands.Farm,
              50,
            );
          } else if (landKind === Island.lands.Megacity) {
            island.lands[x][y] = replaceLandPreservingNation(
              island.lands[x][y],
              Island.lands.Town,
              190,
            );
          } else if (landKind === Island.lands.Megatower) {
            island.lands[x][y] = replaceLandPreservingNation(
              island.lands[x][y],
              Island.lands.Tower,
              190,
            );
          }
          landKind = island.lands[x][y].kind;
          degenerated = true;
          // Perl hako-turn.cgi:5006: 巨大地形退化ログ
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "megaDegenerate",
              island: name,
              point: [x, y],
              landKind: megaLand.kind,
              landValue: megaLand.value,
              revertedLandKind: landKind,
              revertedLandValue: island.lands[x][y].value,
            },
            id,
          );
        }
      } else {
        if (localPop1 < 0) {
          lv -= ctx.random(-localPop1) + 1;
          if (landKind === Island.lands.Oil && lv < 35) {
            island.lands[x][y] = replaceLandPreservingNation(
              island.lands[x][y],
              Island.lands.Sea,
              0,
            );
            continue;
          }
          if (
            (landKind === Island.lands.Town ||
              landKind === Island.lands.Slum) &&
            lv <= 0
          ) {
            island.lands[x][y] = replaceLandPreservingNation(
              island.lands[x][y],
              Island.lands.Plains,
              0,
            );
            continue;
          }
        } else {
          if (lv < 100) {
            // 村町
            lv = Math.min(100, lv + ctx.random(localPop1) + 1);
          } else if (lv < 130) {
            // 都市
            if (localPop2 > 0) {
              lv = Math.min(130, lv + ctx.random(localPop2 + 1));
            }
          } else {
            // 大都市 (130..201+)
            if (localPop3 > 0) {
              lv = Math.min(205, lv + ctx.random(localPop3));
            }
          }
        }
        if (isUnderseaCity) {
          // 上限 200 は通常地形のクランプ (Perl hako-turn.cgi:5468-5472) に相当
          island.lands[x][y].value2 = Math.min(200, lv);
        } else {
          island.lands[x][y].value = lv;
        }
      }
    } else if (
      qhakoMode &&
      landKind === Island.lands.Oil &&
      lv >= 10 &&
      lv < 35
    ) {
      // 海底農場維持費 (Perl L4966-4973)
      island.money -= Math.trunc(lv / 5);
      if (island.money < 0) {
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Sea,
          0,
        );
        island.money = 0;
        continue;
      }
    } else if (!qhakoMode && landKind === Island.lands.Town) {
      // classic 町系
      if (addpop < 0) {
        lv -= ctx.random(-addpop) + 1;
        if (lv <= 0) {
          island.lands[x][y].kind = Island.lands.Plains;
          island.lands[x][y].value = 0;
          continue;
        }
      } else if (lv < 100) {
        lv += ctx.random(addpop) + 1;
        if (lv > 100) {
          lv = 100;
        }
      } else if (addpop2 > 0) {
        lv += ctx.random(addpop2) + 1;
      }
      if (lv > 200) {
        lv = 200;
      }
      island.lands[x][y].value = lv;
    } else if (landKind === Island.lands.Plains) {
      // 平地
      if (ctx.random(5) === 0 && countGrow(island.lands, x, y)) {
        // 周りに農場、町があれば、ここも町になる
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Town,
          1,
        );
      }
    } else if (qhakoMode && landKind === Island.lands.Sea && lv >= 10) {
      // 養殖場成長/減衰 (Perl hako-turn.cgi:5044-5055)
      if (wFlags?.droughtTriggered || wFlags?.floodTriggered) {
        const nextLv = lv - 5;
        island.lands[x][y].value = nextLv < 10 ? 1 : nextLv;
      } else if (lv < 200) {
        island.lands[x][y].value++;
      } else {
        island.lands[x][y].value = 200;
      }
    } else if (qhakoMode && movers && isMoverTerrain(landKind)) {
      // 船・怪獣・究想いのら (Perl hako-turn.cgi:5056-5142, 5384-5435)。去った後のマスには以下の判定を続ける
      if (movers.visit(x, y)) {
        continue;
      }
    } else if (qhakoMode && isShipKind(landKind)) {
      // 自島滞在船の維持費 (Perl hako-turn.cgi:5113-5117: 単一ヘクスループ内で0クランプせず減算し、後続マスの施設維持費不足判定へ波及させる)
      const sSpec = shipSpec(lv);
      if (sSpec.ownerId === id) {
        const meta = getShipMeta(landKind);
        if (meta) {
          if (meta.moneyCost > 0) {
            island.money -= meta.moneyCost;
          }
          if (meta.foodCost > 0) {
            island.food -= meta.foodCost;
          }
        }
      }
    } else if (landKind === Island.lands.Forest) {
      // 森 (Perl hako-turn.cgi:5143-5160: 雨+5 / 日照り-5 / 通常+1 / lv>=200自動伐採)
      if (lv < 200) {
        if (qhakoMode && wFlags?.rainForestGrowth) {
          island.lands[x][y].value = Math.min(200, lv + 5);
        } else if (qhakoMode && wFlags?.droughtTriggered) {
          island.lands[x][y].value = Math.max(1, lv - 5);
        } else {
          island.lands[x][y].value++;
        }
      } else if (qhakoMode && lv >= 200) {
        const gain = settings.treeValue * lv;
        island.money += gain;
        island.lands[x][y].value = 1;
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "autoTree",
            island: name,
          },
          id,
        );
      }
    } else if (qhakoMode && landKind === Island.lands.Monument) {
      // 記念碑: 超巨大都市発展(7マス) + 1/10000 でゴールドゴースト化、純金の碑(lv=9)は300億収入 (Perl hako-turn.cgi:5161-5210)
      tryMergeHugeCityAtHex(island, x, y, {
        ctx,
        random: ctx.random,
      });
      // 超巨大都市へ発展した後も、碑としての抽選と収入は続く (5202-5210)
      if (ctx.random(10000) === 0) {
        const bhp = settings.monsterBHP[31] ?? 1;
        const dhp = settings.monsterDHP[31] ?? 3;
        const hp = bhp + (dhp > 0 ? ctx.random(dhp) : 0);
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Monster,
          3100 + hp,
        );
        markGrowthMonsterSpawned(ctx, id, x, y);
        ctx.logEvent(
          {
            v: 1,
            kind: "disaster.monsterAppear",
            island: name,
            point: [x, y],
            landKind,
            landValue: lv,
            monsterKind: 31,
          },
          id,
        );
      } else if (lv === 9) {
        island.money += 300;
        goldMonumentCount++;
      }
    } else if (landKind === Island.lands.Defence) {
      if (lv === 1) {
        // 防衛施設自爆
        ctx.logEvent(
          {
            v: 1,
            kind: "growth.dbaseSelfDestruct",
            island: name,
            point: [x, y],
            landKind,
            landValue: lv,
          },
          id,
        );
        // 広域被害ルーチン
        wideDamage({
          id,
          name,
          lands: island.lands,
          x,
          y,
          logEvent: (event, targetId) => ctx.logEvent(event, targetId),
          getIslandName: (oid) => ctx.getIsland(oid)?.name,
        });
      } else if (qhakoMode && (lv === 20 || lv === 21)) {
        // 霧付き防衛施設の維持費50億＆不足時自爆 (Perl L5227-5235)
        if (island.money < 50) {
          ctx.logEvent(
            {
              v: 1,
              kind: "growth.dbaseSelfDestruct",
              island: name,
              point: [x, y],
              landKind,
              landValue: lv,
            },
            id,
          );
          wideDamage({
            id,
            name,
            lands: island.lands,
            x,
            y,
            logEvent: (event, targetId) => ctx.logEvent(event, targetId),
            getIslandName: (oid) => ctx.getIsland(oid)?.name,
          });
        } else {
          island.money -= 50;
        }
      }
    } else if (qhakoMode && landKind === Island.lands.Port) {
      // 港閉鎖 (Perl hako-turn.cgi:5236-5243: 周囲1hexに海系が無い場合 1/3 で閉鎖・荒地化)
      if (
        seaAround(island.lands, x, y, 7, false) === 0 &&
        ctx.random(3) === 0
      ) {
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Waste,
          0,
        );
        island.disasterCount++;
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "portClosed",
            island: name,
            point: [x, y],
          },
          id,
        );
      }
    } else if (qhakoMode && landKind === Island.lands.Bank) {
      // 銀行倒産判定・公的資金注入・収入 (Perl hako-turn.cgi:5244-5256)
      processHexBank(ctx, island, x, y);
    } else if (qhakoMode && landKind === Island.lands.Waste && lv >= 10) {
      // 温泉収入・湧出変動・枯渇 (Perl hako-turn.cgi:5298-5318)
      // 単一ヘクスループ内で加算するため、後続ヘクスの維持費支払いに即座に使用可能
      if (preHexEvents) {
        preHexEvents.hadOnsen = true;
      }
      const income = lv * (ctx.random(23) + 1);
      island.money += income;
      ctx.addPrizeMoney?.(id, income, "onsen");
      ctx.logEvent(
        {
          v: 1,
          kind: "growth.oilIncome",
          island: name,
          point: [x, y],
          landKind,
          landValue: lv,
          amount: income,
        },
        id,
      );
      if (ctx.random(10) < 6) {
        const nextVal = lv - ctx.random(21);
        if (nextVal < 10) {
          ctx.logEvent(
            {
              v: 1,
              kind: "growth.oilDry",
              island: name,
              point: [x, y],
              landKind,
              landValue: lv,
            },
            id,
          );
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Waste,
            1,
          );
        } else {
          island.lands[x][y].value = nextVal;
        }
      } else {
        island.lands[x][y].value = Math.min(200, lv + ctx.random(21));
      }
    } else if (
      qhakoMode &&
      landKind === Island.lands.Oil &&
      (lv === 6 || lv === 7)
    ) {
      // 海底消防署(7)・海底デストラップ(6)の維持費5億＆不足時海化 (Perl L5257-5264)
      if (island.money < 5) {
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Sea,
          0,
        );
      } else {
        island.money -= 5;
      }
    } else if (landKind === Island.lands.Oil && (!qhakoMode || lv === 0)) {
      if (qhakoMode) {
        // 海底油田 (Perl hako-turn.cgi:5273-5297):
        // 1) 先に枯渇判定を行い、枯渇時は logOilEnd 後に海化
        if (ctx.random(1000) < settings.oilRatio) {
          ctx.logEvent(
            {
              v: 1,
              kind: "growth.oilDry",
              island: name,
              point: [x, y],
              landKind,
              landValue: lv,
            },
            id,
          );
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Sea,
            0,
          );
        }
        // 2) 最後の1油田でのみ全油田分の収益を一括加算し1行だけ公開ログ出力
        oilFlag--;
        if (oilFlag > 0) {
          continue;
        }
        if (oilFlag === 0) {
          payOilIncome(x, y);
        }
      } else {
        // classic: 各油田ごとに資金加算＋枯渇判定
        island.money = Math.min(
          settings.maxMoney,
          island.money + settings.oilMoney,
        );
        ctx.addPrizeMoney?.(id, settings.oilMoney, "onsen");
        ctx.logEvent(
          {
            v: 1,
            kind: "growth.oilIncome",
            island: name,
            point: [x, y],
            landKind,
            landValue: lv,
            amount: settings.oilMoney,
          },
          id,
        );
        if (ctx.random(1000) < settings.oilRatio) {
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Sea,
            0,
          );
          ctx.logEvent(
            {
              v: 1,
              kind: "growth.oilDry",
              island: name,
              point: [x, y],
              landKind,
              landValue: lv,
            },
            id,
          );
        }
      }
    } else if (landKind === Island.lands.Monster && !qhakoMode) {
      // 怪獣 (classic)
      if (monsterMove[x][y] === 2) {
        continue;
      }

      const mSpec = monsterSpec(lv);
      const special = settings.monsterSpecial[mSpec.kind];
      if (
        (special === 3 && ctx.turn % 2 === 1) ||
        (special === 4 && ctx.turn % 2 === 0)
      ) {
        continue;
      }

      let sx = x;
      let sy = y;
      let moved = false;
      for (let j = 0; j < 3; j++) {
        const d = ctx.random(6) + 1;
        const next = stepHex(x, y, d);
        sx = next.sx;
        sy = next.sy;

        if (!inBounds(sx, sy)) {
          continue;
        }
        const candKind = island.lands[sx][sy].kind;
        if (
          candKind !== Island.lands.Sea &&
          candKind !== Island.lands.Sbase &&
          candKind !== Island.lands.Oil &&
          candKind !== Island.lands.Mountain &&
          candKind !== Island.lands.Monument &&
          candKind !== Island.lands.Monster
        ) {
          moved = true;
          break;
        }
      }
      if (!moved) {
        continue;
      }

      const destKind = island.lands[sx][sy].kind;
      const destLv = island.lands[sx][sy].value;

      island.lands[sx][sy].kind = island.lands[x][y].kind;
      island.lands[sx][sy].value = island.lands[x][y].value;
      island.lands[x][y].kind = Island.lands.Waste;
      island.lands[x][y].value = 0;

      if (special === 2) {
        // 移動済みフラグを立てない
      } else if (special === 1) {
        monsterMove[sx][sy] = monsterMove[x][y] + 1;
      } else {
        monsterMove[sx][sy] = 2;
      }

      if (destKind === Island.lands.Defence && settings.dBaseAuto === 1) {
        ctx.logEvent(
          {
            v: 1,
            kind: "growth.monsterDbaseTrigger",
            island: name,
            point: [sx, sy],
            landKind: destKind,
            landValue: destLv,
            monsterKind: mSpec.kind,
          },
          id,
        );
        wideDamage({
          id,
          name,
          lands: island.lands,
          x: sx,
          y: sy,
          logEvent: (event, targetId) => ctx.logEvent(event, targetId),
          getIslandName: (oid) => ctx.getIsland(oid)?.name,
        });
      } else {
        ctx.logEvent(
          {
            v: 1,
            kind: "growth.monsterTrample",
            island: name,
            point: [sx, sy],
            ...landLogFields(
              destKind,
              destLv,
              (oid) => ctx.getIsland(oid)?.name,
            ),
            monsterKind: mSpec.kind,
          },
          id,
        );
      }
    } else if (qhakoMode) {
      // qhako 公共施設維持費・S消防署発展・MAX商業ビル↔商業都市
      if (landKind === Island.lands.Fire) {
        // 消防署維持費3億＆不足時荒地化＆1%で S消防署(lv=10)発展 (Perl L5265-5272)
        if (island.money < 3) {
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Waste,
            0,
          );
        } else {
          island.money -= 3;
          if (lv < 10 && ctx.random(100) < 1) {
            island.lands[x][y].value = 10;
            lv = 10;
          }
        }
      } else if (
        landKind === Island.lands.Windmill ||
        landKind === Island.lands.Police ||
        landKind === Island.lands.Hospital
      ) {
        // 風車・警察署・病院の維持費5億＆不足時荒地化 (Perl L5342-5349)
        if (island.money < 5) {
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Waste,
            0,
          );
        } else {
          island.money -= 5;
        }
      } else if (landKind === Island.lands.Tower && lv >= 200) {
        // MAX商業ビル → 商業都市発展 (Perl L5350-5359)
        if (
          island.pop >= 8000 &&
          island.tower > 450 &&
          pop3 > 2 &&
          ctx.random(5) === 0
        ) {
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Tcity,
            200,
          );
          landKind = Island.lands.Tcity;
          lv = 200;
          // Perl hako-turn.cgi:5356: MAX商業ビル → 商業都市発展ログ
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "tcityUpgrade",
              island: name,
              point: [x, y],
            },
            id,
          );
        }
      } else if (landKind === Island.lands.Tcity) {
        // 商業都市 → 商業ビル退化 (Perl L5360-5369)
        if (island.pop < 7000 || (pop3 < -3 && ctx.random(5) === 0)) {
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Tower,
            200,
          );
          landKind = Island.lands.Tower;
          lv = 200;
          // Perl hako-turn.cgi:5366: 商業都市 → 商業ビル退化ログ
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "tcityDowngrade",
              island: name,
              point: [x, y],
            },
            id,
          );
        }
      } else if (landKind === Island.lands.Seisei) {
        // 精製場収入・枯渇判定 (Perl hako-turn.cgi:5370-5383)
        const value = lv * 100;
        island.money += value;
        ctx.addPrizeMoney?.(id, value, "onsen");
        ctx.logEvent(
          {
            v: 1,
            kind: "growth.oilIncome",
            island: name,
            point: [x, y],
            landKind,
            landValue: lv,
            amount: value,
          },
          id,
        );
        if (ctx.random(1000) < settings.oilRatio) {
          island.lands[x][y] = replaceLandPreservingNation(
            island.lands[x][y],
            Island.lands.Waste,
            0,
          );
          ctx.logEvent(
            {
              v: 1,
              kind: "growth.oilDry",
              island: name,
              point: [x, y],
              landKind,
              landValue: lv,
            },
            id,
          );
        }
      } else if (landKind === Island.lands.Osen) {
        // 汚染土壌の自然浄化 (Perl L5211-5220)
        if (lv > 10) {
          island.lands[x][y].value = 10;
          lv = 10;
        }
        if (ctx.random(3) === 0) {
          island.lands[x][y].value--;
          if (island.lands[x][y].value <= 0) {
            island.lands[x][y] = replaceLandPreservingNation(
              island.lands[x][y],
              Island.lands.Waste,
              0,
            );
          }
        }
      } else if (
        landKind === Island.lands.Expo ||
        landKind === Island.lands.Stadium ||
        landKind === Island.lands.Dome ||
        landKind === Island.lands.Amusement ||
        landKind === Island.lands.Airport ||
        landKind === Island.lands.Zoo
      ) {
        // 博覧会・スタジアム・ドーム・遊園地・空港・動物園 (+40億, Perl hako-turn.cgi:5328-5331)
        island.money += 40;
      } else if (landKind === Island.lands.Casino) {
        // カジノ (random(150) - 50, Perl hako-turn.cgi:5332-5335)
        island.money += ctx.random(150) - 50;
      } else if (landKind === Island.lands.Bigcity) {
        // 大都市の食料追加消費 (-400, Perl hako-turn.cgi:5336-5338)
        if (!settings.bigcityFood) {
          island.food -= 400;
        }
      }
    }

    // クランプ前の地形値を保持 (Perl hako-turn.cgi:5475-5481: Town >= 201 の 2マス合体判定用)
    // 巨大地形から戻ったマスは、Perl では $lv が向きの値 (1〜6) のままなので合体の起点にならない (4982-5007)
    const preClampValue = degenerated ? lv : island.lands[x][y].value;

    // Perl hako-turn.cgi:5436-5472: 汎用地形・地形値の上下限サニタイズクランプ
    if (qhakoMode) {
      const curCell = island.lands[x][y];
      const curKind = curCell.kind;
      // ありえない地形（船系以外で > 51、または負値）は荒地へリセット (Perl L5436-5440)
      if ((curKind > 51 && !isShipKind(curKind)) || curKind < 0) {
        island.lands[x][y] = replaceLandPreservingNation(
          island.lands[x][y],
          Island.lands.Waste,
          0,
        );
      } else {
        // Perl hako-turn.cgi:5441-5454: 簡易トーナメント非戦闘期間の転移装置(Warp)はお花へ変換
        if (
          ctx.hako &&
          isTournamentMode(ctx.hako) &&
          curKind === Island.lands.Warp
        ) {
          const phase = ctx.hako.community.tournament.phase;
          if (phase !== "battle" && phase !== "final") {
            const flowerVal = (Math.abs(Math.trunc(ctx.random(13))) % 13) + 1;
            island.lands[x][y] = replaceLandPreservingNation(
              curCell,
              Island.lands.Flower,
              flowerVal,
            );
            ctx.logEvent(
              {
                v: 1,
                kind: "qhako.event",
                eventKey: "tournament_warp_to_flower",
                island: name,
                point: [x, y],
              },
              id,
            );
          }
        }
        const postWarpCell = island.lands[x][y];
        const postWarpKind = postWarpCell.kind;
        if (postWarpCell.value < 0) {
          postWarpCell.value = 0;
        }
        if (
          postWarpKind > 100 ||
          postWarpKind === Island.lands.KInora ||
          (postWarpKind === Island.lands.Hugecity && postWarpCell.value >= 1000)
        ) {
          // 船系・究想いのら・レガシー1マス超巨大都市表現は上限クランプ対象外
        } else if (
          postWarpKind === Island.lands.Monster ||
          postWarpKind === Island.lands.Haribote
        ) {
          if (postWarpCell.value > 4000) {
            island.lands[x][y] = replaceLandPreservingNation(
              island.lands[x][y],
              Island.lands.Waste,
              0,
            );
          }
        } else if (
          postWarpKind === Island.lands.Base ||
          postWarpKind === Island.lands.Sbase
        ) {
          if (postWarpCell.value > 250) {
            postWarpCell.value = 250;
          }
        } else if (postWarpKind !== Island.lands.Warp) {
          if (postWarpCell.value > 200) {
            postWarpCell.value = 200;
          }
        }
      }
    }

    // Perl hako-turn.cgi:5478-5663: 2マス巨大合体 -> 汚染拡散/精製場汚染 -> 雨森増殖 -> 温泉地盤沈下 -> 再噴火 -> シーいのら -> 埋立いのら/海風船
    if (qhakoMode) {
      tryMergeGiantPairAtHex(island, x, y, preClampValue, currentMergeDenom(), {
        ctx,
        random: ctx.random,
      });
      processHexPollutionSpreadAndSeisei(ctx, island, x, y);
      if (wFlags?.rainForestGrowth) {
        processHexRainForestGrowth(ctx, island, x, y);
      }
      processHexOnsenSubsidence(ctx, island, x, y);

      const curCell = island.lands[x][y];
      if (curCell.kind === Island.lands.Mountain && curCell.value >= 1) {
        const adjOnsen = countAroundEX(
          island.lands,
          x,
          y,
          Island.lands.Waste,
          10,
          HEX_RANGE_1,
        );
        const hangenFactor = isDisasterHalvingTurn(ctx.turn) ? 0.5 : 1;
        const disAEruption = (settings.disAEruption ?? 4) * hangenFactor;
        if (adjOnsen > 0 && ctx.random(1000) < adjOnsen * disAEruption) {
          const ext = island as Island.Island & {
            AEruption?: number;
            AEruptionX?: number;
            AEruptionY?: number;
          };
          ext.AEruption = 1;
          ext.AEruptionX = x;
          ext.AEruptionY = y;
        }
      }

      processHexSeaInoraAndBalloon(ctx, island, x, y, kaiteiRate, true);
    }

    // 最新の地形状態を再取得して火災判定 (Perl hako-turn.cgi:5664-5747)
    // 海底探査船が噴火の予約を入れた後は、火災の制裁は消える (10765-10770)
    const isForcedFire =
      forcedFirePoint !== undefined &&
      !ctx.islandMemo[id]?.pendingPunish &&
      forcedFirePoint.x === x &&
      forcedFirePoint.y === y;
    triggerHexFire(ctx, island, x, y, isForcedFire);
  }

  // 船や怪獣に覆われるなどして巡回できなかった油田があっても、収入は必ず1回入れる
  if (oilFlag > 0) {
    payOilIncome(...oilPoint);
  }

  // Perl hako-turn.cgi:5209, 6891-6893, 8412-8415: 純金の碑の300億収入をターン末に一括公開ログ出力
  if (qhakoMode && goldMonumentCount > 0) {
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "goldMonumentIncome",
        island: name,
        amount: goldMonumentCount * 300,
      },
      id,
    );
  }
}
