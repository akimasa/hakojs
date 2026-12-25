import { afterEach, beforeEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import {
  computeIslandMetrics,
  estimateIsland,
  makeNewLand,
  monsterSpec,
  stepHex,
} from "../../../src/core/hex";
import type * as Island from "../../../src/core/Island";
import {
  createBattleField,
  createNewIsland,
} from "../../../src/core/islandActions";
import { lands as LandKind } from "../../../src/core/lands";
import { parsePrize } from "../../../src/core/prize";
import { getIsland } from "../../../src/core/queries";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  executeCommand,
  executeSingleCommand,
} from "../../../src/core/turn/commands";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import {
  applyQhakoIncome,
  capAndConvertResources,
  ORDER_FLAG_FIRE_AUTO_RECOVER,
  ORDER_FLAG_KEEP_WEATHER_ABORT,
  ORDER_FLAG_OIL_MONEY,
} from "../../../src/core/turn/economy";
import { checkAndAdvanceTurn, turnMain } from "../../../src/core/turn/engine";
import { processEachHex, triggerHexFire } from "../../../src/core/turn/growth";
import {
  calcMegaMergeDenom,
  checkMegaAround,
  maintainFujiAround,
  maintainMegaAndHugeFacilities,
  mergeGiantFacilities,
} from "../../../src/core/turn/merge";
import { queueFireAutoRecoverCommands } from "../../../src/core/turn/qhakoCommands";
import {
  evaluateDepartmentPrizes,
  processQhakoDisastersAndEvents,
} from "../../../src/core/turn/qhakoEvents";
import { collectTurnStart } from "../../../src/core/turn/turnStart";
import { processUndergroundEconomy } from "../../../src/core/turn/underground";
import { formatLogText, getLocale, parseLogEvent } from "../../../src/i18n";

function makeEmptyLands(): Island.Land[][] {
  return Array.from({ length: settings.islandSize }, () =>
    Array.from({ length: settings.islandSize }, () => ({
      kind: LandKind.Sea,
      value: 0,
    })),
  );
}

function makeAllPointArrays(): { rpx: number[]; rpy: number[] } {
  const rpx: number[] = [];
  const rpy: number[] = [];
  for (let y = 0; y < settings.islandSize; y++) {
    for (let x = 0; x < settings.islandSize; x++) {
      rpx.push(x);
      rpy.push(y);
    }
  }
  return { rpx, rpy };
}

function makeMockCtx(
  hako: Hakojima,
  island: Island.Island,
  random: (n: number) => number,
): TurnContext {
  const islandMemo = { [island.id]: createIslandMemo() };
  return {
    get turn() {
      return hako.islandTurn;
    },
    get logData() {
      return hako.logData;
    },
    get islandMemo() {
      return islandMemo;
    },
    getIsland: (id) => getIsland(hako, id),
    random,
    logEvent: (event, id, targetId = 0, mode = "public") => {
      hako.logData.pushEvent(event, hako.islandTurn, id, targetId, mode);
    },
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: () => {},
  };
}

async function createCleanIsland(
  hako: Hakojima,
  name: string,
): Promise<Island.Island> {
  const res = await createNewIsland(hako, {
    name,
    password: "pw",
    password2: "pw",
  });
  if (!res.ok) throw new Error(`createNewIsland failed: ${res.err}`);
  const isl = getIsland(hako, res.id);
  if (!isl) throw new Error("island missing");
  isl.lands = makeEmptyLands();
  isl.money = 1000;
  isl.food = 1000;
  isl.ore = 0;
  isl.oil = 0;
  isl.weapon = 0;
  isl.evil = 0;
  isl.weather = 2224; // 曇り (whp = 4)
  return isl;
}

describe("qhako 5.54 parity (agent-02: economy, growth, merge, underground, engine)", () => {
  beforeEach(() => {
    applyRuleset("qhako");
  });

  afterEach(() => {
    resetSettingsToDefaults();
  });

  describe("economy.ts", () => {
    it("excludes slum pop, disables tower under 100k pop, boosts factory via port, and cascades ore->oil->weapon", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "CascadeIsl");
      // Slum(200) は除外されるため有効労働人口は 500 (<1000 で商業ビル無効)
      isl.pop = 700;
      isl.lands[1][1] = { kind: LandKind.Slum, value: 200 };
      isl.farm = 0;
      isl.sfarm = 0;
      isl.mountain = 0;
      isl.factory = 0;
      isl.port = 0;
      isl.tower = 500;
      isl.money = 100;
      applyQhakoIncome(isl, () => 0);
      // 人口10万(1000)未満のため商業収入 0
      expect(isl.money).toBe(100);

      // 労働カスケード: 食料 -> 鉱石 -> 地下合成石油 -> 兵器(鉱石・原油消費) -> 資金
      const isl2 = await createCleanIsland(hako, "ChainIsl");
      isl2.pop = 3000;
      isl2.farm = 10; // 100 労働
      isl2.mountain = 30; // 300 労働 -> 鉱石 +30
      isl2.factory = 10;
      isl2.port = 10; // 工場底上げ 10 + min(10, 10) = 20
      isl2.tower = 100;
      isl2.ore = 0;
      isl2.oil = 0;
      isl2.weapon = 0;
      isl2.money = 0;
      isl2.orderFlags = 0;
      // 地上土管 + 地下合成石油(value=30 -> oilFactory=10, 労働300, 鉱石10消費 -> 原油+10)
      isl2.lands[2][2] = { kind: LandKind.Dokan, value: 0 };
      isl2.underground.push({
        x: 2,
        y: 2,
        grid: [
          [
            { kind: 0, value: 0 },
            { kind: 8, value: 30 },
            { kind: 3, value: 0 },
          ],
          [
            { kind: 1, value: 0 },
            { kind: 2, value: 0 },
            { kind: 2, value: 0 },
          ],
          [
            { kind: 0, value: 0 },
            { kind: 3, value: 0 },
            { kind: 3, value: 0 },
          ],
        ],
      });

      const meta = applyQhakoIncome(isl2, () => 0);
      expect(meta.ugOilProcessedInEconomy).toBe(true);
      // 鉱石: +30 - 10(合成石油) - 10(兵器) = 10
      expect(isl2.ore).toBe(10);
      // 原油: +10(合成石油) - 10(兵器) = 0
      expect(isl2.oil).toBe(0);
      // 兵器: min(factory=20, ore=20, oil=10) = 10
      expect(isl2.weapon).toBe(10);
      // 資金収入 > 0 (pop >= 1000 で商業有効)
      expect(isl2.money).toBeGreaterThan(0);
    });

    it("updates evil per turn (no missile -2, with missile floor 10, cap 300, >10000 golden age)", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "EvilIsl");
      isl.pop = 100;

      // ミサイル非保有: -2 (下限 0)
      isl.evil = 3;
      applyQhakoIncome(isl, () => 0);
      expect(isl.evil).toBe(1);
      applyQhakoIncome(isl, () => 0);
      expect(isl.evil).toBe(0);

      // ミサイル保有: 下限 10
      isl.lands[3][3] = { kind: LandKind.Base, value: 0 };
      isl.evil = 2;
      applyQhakoIncome(isl, () => 0);
      expect(isl.evil).toBe(10);

      // 上限 300
      isl.evil = 500;
      applyQhakoIncome(isl, () => 0);
      expect(isl.evil).toBe(300);

      // >10000 で -1000 & 黄金期
      isl.evil = 12500;
      const meta = applyQhakoIncome(isl, () => 0);
      expect(isl.evil).toBe(11500);
      expect(meta.goldenAge).toBe(true);
    });

    it("converts overflow resources at Perl rates (ore*1, oil*2, weapon*6, food/10) and clamps negative money to 0", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "CapIsl");
      isl.money = 100;
      isl.ore = settings.maxOre + 10; // +10
      isl.oil = settings.maxOil + 10; // +20
      isl.weapon = settings.maxWeapon + 10; // +60
      isl.food = settings.maxFood + 100; // +10
      capAndConvertResources(isl);
      expect(isl.ore).toBe(settings.maxOre);
      expect(isl.oil).toBe(settings.maxOil);
      expect(isl.weapon).toBe(settings.maxWeapon);
      expect(isl.food).toBe(settings.maxFood);
      expect(isl.money).toBe(200);

      isl.money = -500;
      capAndConvertResources(isl);
      expect(isl.money).toBe(0);
    });

    it("does not add custom Seisei ore/oil/money in economy.ts, and applies cactus (Flower=13), Fuji event+2, and Trump flags", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "ValIsl");
      isl.pop = 2000;
      isl.seisei = 41;
      isl.lands[1][1] = { kind: LandKind.Seisei, value: 30 }; // 精製場収入は growth.ts 側で lv*100
      isl.lands[1][2] = { kind: LandKind.Seisei, value: 10 };
      isl.lands[1][3] = { kind: LandKind.Seisei, value: 1 };
      isl.lands[2][1] = { kind: LandKind.Flower, value: 13 }; // サボテン: +12億
      isl.lands[3][3] = { kind: LandKind.Fuji, value: 0 };
      isl.lands[3][4] = { kind: LandKind.Fuji, value: 1 };
      isl.lands[4][3] = { kind: LandKind.Fuji, value: 2 };
      isl.lands[5][5] = { kind: LandKind.Trump, value: 7 };
      isl.lands[5][6] = { kind: LandKind.Trump, value: 14 };
      isl.money = 0;

      applyQhakoIncome(isl, () => 0);
      expect(isl.ore).toBe(0);
      expect(isl.oil).toBe(0);
      const start = collectTurnStart(isl);
      expect(start.fujiEventBonus).toBe(6); // 3マス × 2
      expect(start.trump[7]).toBe(true);
      expect(start.trump[14]).toBe(true);
      expect(start.trump[1]).toBe(false);
    });

    it("removes custom weatherFactor and matches Perl weapon/money branching (hako-turn.cgi:627-637, 693-723)", async () => {
      const hako = new Hakojima();

      // 1) 快晴(0)・曇り(2)・豪雨(4) で食料・資金生産が同一（天候倍率補正なし）
      const results: Array<{ food: number; money: number }> = [];
      for (const weatherCode of [1004, 2224, 4444]) {
        const isl = await createCleanIsland(hako, `Weather_${weatherCode}`);
        isl.weather = weatherCode;
        isl.pop = 2000;
        isl.farm = 50; // farmCap = 500
        isl.sfarm = 0;
        isl.mountain = 0;
        isl.factory = 20; // factory * 10 = 200 < remainingPop(1500)
        isl.port = 0;
        isl.tower = 500;
        isl.ore = 10;
        isl.oil = 10;
        isl.weapon = 0;
        isl.food = 0;
        isl.money = 0;
        isl.orderFlags = 0;
        // agRoll = 500 -> 通常作 (harvestMult = 1)
        applyQhakoIncome(isl, () => 500);
        results.push({ food: isl.food, money: isl.money });
        // 兵器: min(20, 10, 10) = 10
        expect(isl.weapon).toBe(10);
        // 資金: min(floor((1500 - 10) / 10), 500) = 149 (Perl L714: (pop - produced) / 10)
        expect(isl.money).toBe(149);
      }
      expect(results[0]).toEqual(results[1]);
      expect(results[1]).toEqual(results[2]);

      // 2) remainingPop <= factory * 10 のときは兵器を生産せず、資金 += floor(pop / 10) (tower上限なし)
      const islLowPop = await createCleanIsland(hako, "LowPopFactoryIsl");
      islLowPop.pop = 1500;
      islLowPop.farm = 100; // farmCap = 1000 -> remainingPop = 500
      islLowPop.sfarm = 0;
      islLowPop.mountain = 0;
      islLowPop.factory = 60; // factory * 10 = 600 >= remainingPop(500)
      islLowPop.port = 0;
      islLowPop.tower = 0; // tower = 0 でも else 側は上限なし
      islLowPop.ore = 50;
      islLowPop.oil = 50;
      islLowPop.weapon = 0;
      islLowPop.money = 0;
      islLowPop.food = 1000;
      islLowPop.orderFlags = 0;
      applyQhakoIncome(islLowPop, () => 500);
      expect(islLowPop.weapon).toBe(0);
      expect(islLowPop.ore).toBe(50);
      expect(islLowPop.oil).toBe(50);
      expect(islLowPop.money).toBe(50); // floor(500 / 10) = 50
    });
  });

  describe("growth.ts", () => {
    it("runs 3-stage pop growth, surrounding 1-hex modifiers, giant degradation, and undersea city upkeep/reversion", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "GrowIsl");
      isl.money = 5000;
      isl.food = 5000;
      isl.weather = 2224;

      // 周囲1hexに森2・学校1を配置した都市(110)が第2段階成長する (Perl: 森+2, 学校+2, slumFlag=-1で-3 => localPop2=+1)
      isl.lands[5][5] = { kind: LandKind.Town, value: 110 };
      const n1 = stepHex(5, 5, 1);
      const n2 = stepHex(5, 5, 2);
      const n3 = stepHex(5, 5, 3);
      isl.lands[n1.sx][n1.sy] = { kind: LandKind.Forest, value: 10 };
      isl.lands[n2.sx][n2.sy] = { kind: LandKind.School, value: 0 };
      isl.lands[n3.sx][n3.sy] = { kind: LandKind.Forest, value: 10 };

      // 周囲1hexにスラムがある町(50)と汚染土壌がある町(50)
      isl.lands[10][10] = { kind: LandKind.Town, value: 50 };
      const osenPos = stepHex(10, 10, 1);
      isl.lands[osenPos.sx][osenPos.sy] = { kind: LandKind.Osen, value: 5 };

      // 海底都市 (Oil, lv=35) が資金不足で海化する
      const islSea = await createCleanIsland(hako, "SeaCityIsl");
      islSea.money = 0;
      islSea.food = 0;
      islSea.lands[4][4] = { kind: LandKind.Oil, value: 35 };

      const { rpx, rpy } = makeAllPointArrays();
      const ctx1 = makeMockCtx(hako, isl, (n) => (n > 0 ? n - 1 : 0));
      processEachHex(ctx1, isl, rpx, rpy);
      expect(isl.lands[5][5].value).toBeGreaterThan(110);
      expect(isl.lands[10][10].value).toBeLessThan(50);

      const ctxSea = makeMockCtx(hako, islSea, () => 0);
      processEachHex(ctxSea, islSea, rpx, rpy);
      expect(islSea.lands[4][4].kind).toBe(LandKind.Sea);

      // 巨大地形悪条件退化
      const islDeg = await createCleanIsland(hako, "DegIsl");
      islDeg.food = -100;
      islDeg.lands[6][6] = { kind: LandKind.Megacity, value: 1 };
      const ctxDeg = makeMockCtx(hako, islDeg, (n) => (n === 5 ? 4 : 999));
      processEachHex(ctxDeg, islDeg, rpx, rpy);
      expect(islDeg.lands[6][6]).toEqual({ kind: LandKind.Town, value: 190 });
    });

    it("handles facility upkeep/collapse, S-Fire 1% evolution, MAX Tower<->Tcity, and logs crude oil unit in oilIncome", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "UpkeepIsl");
      isl.money = 0; // 資金不足
      isl.lands[1][1] = { kind: LandKind.Fire, value: 0 };
      isl.lands[2][2] = { kind: LandKind.Police, value: 0 };
      isl.lands[3][3] = { kind: LandKind.Hospital, value: 0 };
      isl.lands[4][4] = { kind: LandKind.Windmill, value: 0 };
      isl.lands[5][5] = { kind: LandKind.Oil, value: 7 }; // 海底消防署
      isl.lands[6][6] = { kind: LandKind.Defence, value: 20 }; // 霧防衛

      const { rpx, rpy } = makeAllPointArrays();
      hako.logData.beginTurn();
      const ctx = makeMockCtx(hako, isl, (n) => (n > 0 ? n - 1 : 0));
      processEachHex(ctx, isl, rpx, rpy);
      hako.logData.flushTurn();

      expect(isl.lands[1][1].kind).toBe(LandKind.Waste);
      expect(isl.lands[2][2].kind).toBe(LandKind.Waste);
      expect(isl.lands[3][3].kind).toBe(LandKind.Waste);
      expect(isl.lands[4][4].kind).toBe(LandKind.Waste);
      expect(isl.lands[5][5].kind).toBe(LandKind.Sea);
      expect(isl.lands[6][6].kind).toBe(LandKind.Sea); // 自爆広域被害で海化

      // S消防署発展 (random(100) === 0) & MAX商業ビル -> 商業都市発展 & 油田原油モードログ抑制
      const isl2 = await createCleanIsland(hako, "EvoIsl");
      isl2.money = 1000;
      isl2.food = 10000;
      isl2.pop = 9000;
      isl2.tower = 500;
      isl2.orderFlags = 0; // 原油産出モード (bit11 OFF)
      isl2.lands[1][1] = { kind: LandKind.Fire, value: 0 };
      isl2.lands[2][2] = { kind: LandKind.Tower, value: 200 };
      isl2.lands[10][10] = { kind: LandKind.Oil, value: 0 }; // 油田
      hako.logData.beginTurn();
      const ctx2 = makeMockCtx(hako, isl2, (n) => (n === 1000 ? 999 : 0));
      ctx2.islandMemo[isl2.id].propaganda = 1; // pop3 = 4 > 2
      processEachHex(ctx2, isl2, rpx, rpy);
      hako.logData.flushTurn();

      expect(isl2.lands[1][1].value).toBe(10); // S消防署
      expect(isl2.lands[2][2].kind).toBe(LandKind.Tcity);
      expect(isl2.oil).toBe(400);
      // 原油産出モードでも unit: "oil" で growth.oilIncome が公開ログ出力されること (Perl L5295-5296)
      const crudeOilLogs = hako.logData
        .getLog()
        .map((l) => parseLogEvent(l.log))
        .filter((e) => e?.kind === "growth.oilIncome");
      expect(crudeOilLogs).toHaveLength(1);
      if (crudeOilLogs[0]?.kind === "growth.oilIncome") {
        expect(crudeOilLogs[0].unit).toBe("oil");
        expect(crudeOilLogs[0].amount).toBe(400);
      }

      // 資金モードでは unit 未指定(資金)の growth.oilIncome が出力されること
      isl2.orderFlags = ORDER_FLAG_OIL_MONEY;
      hako.logData.beginTurn();
      processEachHex(ctx2, isl2, rpx, rpy);
      hako.logData.flushTurn();
      const moneyOilLogs = hako.logData
        .getLog()
        .map((l) => parseLogEvent(l.log))
        .filter((e) => e?.kind === "growth.oilIncome");
      expect(
        moneyOilLogs.some(
          (e) => e?.kind === "growth.oilIncome" && e.unit !== "oil",
        ),
      ).toBe(true);
    });

    it("extinguishes fires via Fire/S-Fire (50) and Undersea Fire (100), and queues 2 auto-recover commands", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "FireIsl");
      isl.money = 500;
      isl.food = 5000;
      isl.weather = 1110; // 乾燥 (2倍)
      isl.orderFlags = ORDER_FLAG_FIRE_AUTO_RECOVER;

      // 周囲に S消防署(3hex以内) がある町(80) -> 消火費50億で助かる
      isl.lands[5][5] = { kind: LandKind.Town, value: 80 };
      isl.lands[8][5] = { kind: LandKind.Fire, value: 10 };
      // 孤立消防署 -> 焼失して prepare2 + fireStation の2命令が挿入される (Perl hako-turn.cgi:5738-5739)
      isl.lands[12][12] = { kind: LandKind.Fire, value: 5 };

      const { rpx, rpy } = makeAllPointArrays();
      hako.logData.beginTurn();
      const ctx = makeMockCtx(hako, isl, (n) =>
        n === 500 || n === 1000 ? 0 : n - 1,
      );
      processEachHex(ctx, isl, rpx, rpy);
      hako.logData.flushTurn();

      expect(isl.lands[5][5].kind).toBe(LandKind.Town);
      expect(isl.lands[12][12].kind).toBe(LandKind.Waste);
      expect(isl.commands[0]?.kind).toBe(coms.coms.prepare2.id);
      expect(isl.commands[1]?.kind).toBe(coms.coms.fireStation.id);
      expect(
        hako.logData
          .getLog()
          .some((l) => l.log.includes('"eventKey":"fireExtinguish"')),
      ).toBe(true);
    });

    it("pays Seisei income (lv * 100) with growth.oilIncome log and depletes to Waste on oilRatio", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "SeiseiIsl");
      isl.money = 0;
      isl.food = 5000;
      // 石炭(lv=1 -> 100億), 銅(lv=10 -> 1000億), 金(lv=30 -> 3000億)
      isl.lands[1][1] = { kind: LandKind.Seisei, value: 1 };
      isl.lands[1][2] = { kind: LandKind.Seisei, value: 10 };
      isl.lands[1][3] = { kind: LandKind.Seisei, value: 30 };

      const { rpx, rpy } = makeAllPointArrays();
      hako.logData.beginTurn();
      // random(1000)=999 >= oilRatio(40) なので枯渇せず全額収入のみ
      const ctxKeep = makeMockCtx(hako, isl, () => 999);
      processEachHex(ctxKeep, isl, rpx, rpy);
      hako.logData.flushTurn();

      expect(isl.money).toBe(4100); // 100 + 1000 + 3000
      expect(isl.lands[1][1].kind).toBe(LandKind.Seisei);
      expect(isl.lands[1][2].kind).toBe(LandKind.Seisei);
      expect(isl.lands[1][3].kind).toBe(LandKind.Seisei);

      const incomeLogs = hako.logData
        .getLog()
        .map((l) => parseLogEvent(l.log))
        .filter((e) => e?.kind === "growth.oilIncome");
      const amounts = incomeLogs
        .map((e) => (e?.kind === "growth.oilIncome" ? e.amount : 0))
        .sort((a, b) => a - b);
      expect(amounts).toEqual([100, 1000, 3000]);

      // random(1000)=0 < oilRatio(40) で収入後に枯渇 (Waste 化 + growth.oilDry)
      // ※隣接精製場からの 1% 汚染 (random(100)===0) とは分離して枯渇を検証
      hako.logData.beginTurn();
      const ctxDry = makeMockCtx(hako, isl, (n) => (n === 100 ? 1 : 0));
      processEachHex(ctxDry, isl, rpx, rpy);
      hako.logData.flushTurn();

      expect(isl.money).toBe(8200);
      expect(isl.lands[1][1]).toEqual({ kind: LandKind.Waste, value: 0 });
      expect(isl.lands[1][2]).toEqual({ kind: LandKind.Waste, value: 0 });
      expect(isl.lands[1][3]).toEqual({ kind: LandKind.Waste, value: 0 });
      const dryLogs = hako.logData
        .getLog()
        .map((l) => parseLogEvent(l.log))
        .filter((e) => e?.kind === "growth.oilDry");
      expect(dryLogs).toHaveLength(3);
    });
  });

  describe("merge.ts", () => {
    it("calculates Perl merge denominator, forms 2-cell pairs and 7-cell Hugecity, and collapses broken pairs/Fuji", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "MergePerlIsl");
      isl.evil = 10;
      isl.rankPoint = 600;
      isl.vprizes[0] = 1;
      isl.status = 1;
      expect(
        calcMegaMergeDenom(isl, { propaganda: true, eventBonus: false }),
      ).toBe(2); // 30 - 20 - 7 - 8 = -5 -> min 2
      isl.evil = 0;
      expect(calcMegaMergeDenom(isl)).toBeGreaterThanOrEqual(180);

      // 2マス合体 (Perl 構造: 両マスとも MegaFact で対向方向を保持)
      isl.evil = 10;
      isl.lands[2][2] = { kind: LandKind.Factory, value: 90 };
      const adj = stepHex(2, 2, 1);
      isl.lands[adj.sx][adj.sy] = { kind: LandKind.Factory, value: 100 };
      const merged = mergeGiantFacilities(isl, {
        random: () => 0,
        strictPerl: true,
      });
      expect(merged).toBe(1);
      expect(isl.lands[2][2].kind).toBe(LandKind.MegaFact);
      expect(isl.lands[adj.sx][adj.sy].kind).toBe(LandKind.MegaFact);
      expect(
        checkMegaAround(
          isl.lands,
          2,
          2,
          LandKind.MegaFact,
          isl.lands[2][2].value,
        ),
      ).toBe(true);

      // 片方欠損 -> maintainMegaAndHugeFacilities で通常工場(90)へ崩壊
      isl.lands[adj.sx][adj.sy] = { kind: LandKind.Waste, value: 0 };
      maintainMegaAndHugeFacilities(isl);
      expect(isl.lands[2][2]).toEqual({ kind: LandKind.Factory, value: 90 });

      // 7マス超巨大都市 (Perl 構造: 中心 Monument + 周囲6マス巨大地形4種)
      const islHuge = await createCleanIsland(hako, "HugePerlIsl");
      islHuge.pop = 12000;
      islHuge.evil = 20;
      islHuge.tower = 500;
      islHuge.lands[8][8] = { kind: LandKind.Monument, value: 2 };
      const aroundKinds = [
        LandKind.Megacity,
        LandKind.MegaFact,
        LandKind.Megatower,
        LandKind.MegaFarm,
        LandKind.Megacity,
        LandKind.MegaFact,
      ];
      for (let d = 1; d <= 6; d++) {
        const p = stepHex(8, 8, d);
        islHuge.lands[p.sx][p.sy] = { kind: aroundKinds[d - 1], value: d };
        const partner = stepHex(p.sx, p.sy, d);
        islHuge.lands[partner.sx][partner.sy] = {
          kind: aroundKinds[d - 1],
          value: d < 4 ? d + 3 : d - 3,
        };
      }
      mergeGiantFacilities(islHuge, { random: () => 0, strictPerl: true });
      expect(islHuge.lands[8][8]).toEqual({
        kind: LandKind.Hugecity,
        value: 2,
      });
      const pFact = stepHex(8, 8, 2);
      const pTower = stepHex(8, 8, 3);
      const pFarm = stepHex(8, 8, 4);
      expect(islHuge.lands[pFact.sx][pFact.sy]).toEqual({
        kind: LandKind.Hugecity,
        value: 60,
      });
      expect(islHuge.lands[pTower.sx][pTower.sy]).toEqual({
        kind: LandKind.Hugecity,
        value: 70,
      });
      expect(islHuge.lands[pFarm.sx][pFarm.sy]).toEqual({
        kind: LandKind.Hugecity,
        value: 80,
      });

      // 欠損崩壊: 1マス壊れると中心が記念碑へ戻り、次チェックで周囲も通常施設へ崩壊
      islHuge.lands[pFarm.sx][pFarm.sy] = { kind: LandKind.Waste, value: 0 };
      maintainMegaAndHugeFacilities(islHuge);
      expect(islHuge.lands[8][8].kind).toBe(LandKind.Monument);
      maintainMegaAndHugeFacilities(islHuge);
      expect(islHuge.lands[pFact.sx][pFact.sy]).toEqual({
        kind: LandKind.Factory,
        value: 100,
      });
      expect(islHuge.lands[pTower.sx][pTower.sy]).toEqual({
        kind: LandKind.Tower,
        value: 200,
      });

      // 富士山3マス維持・頂上欠損崩壊 (fujiAround)
      const fujiLands = makeEmptyLands();
      fujiLands[6][6] = { kind: LandKind.Fuji, value: 0 };
      maintainFujiAround(fujiLands);
      const foot1 = stepHex(6, 6, 3);
      const foot2 = stepHex(6, 6, 4);
      expect(fujiLands[foot1.sx][foot1.sy]).toEqual({
        kind: LandKind.Fuji,
        value: 1,
      });
      expect(fujiLands[foot2.sx][foot2.sy]).toEqual({
        kind: LandKind.Fuji,
        value: 2,
      });
      // 頂上欠損で裾野が荒地(1)へ崩壊
      fujiLands[6][6] = { kind: LandKind.Waste, value: 0 };
      maintainFujiAround(fujiLands);
      expect(fujiLands[foot1.sx][foot1.sy]).toEqual({
        kind: LandKind.Waste,
        value: 1,
      });
      expect(fujiLands[foot2.sx][foot2.sy]).toEqual({
        kind: LandKind.Waste,
        value: 1,
      });
    });
  });

  describe("underground.ts", () => {
    it("skips non-Dokan exits, grows ugCity by +random(10), collapses only ugCity on starvation, and avoids double oil production", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "UgPerlIsl");
      isl.food = 1000;
      isl.ore = 50;

      // 地上出口が Dokan でないスロットはスキップ
      isl.lands[3][3] = { kind: LandKind.Plains, value: 0 };
      isl.underground.push({
        x: 3,
        y: 3,
        grid: [
          [
            { kind: 0, value: 0 },
            { kind: 4, value: 20 },
            { kind: 3, value: 0 },
          ],
          [
            { kind: 1, value: 0 },
            { kind: 2, value: 0 },
            { kind: 2, value: 0 },
          ],
          [
            { kind: 0, value: 0 },
            { kind: 3, value: 0 },
            { kind: 3, value: 0 },
          ],
        ],
      });

      // 地上出口が Dokan のスロット
      isl.lands[4][4] = { kind: LandKind.Dokan, value: 0 };
      isl.underground.push({
        x: 4,
        y: 4,
        grid: [
          [
            { kind: 0, value: 0 },
            { kind: 4, value: 15 }, // 地下都市
            { kind: 5, value: 10 }, // 地下農場
          ],
          [
            { kind: 1, value: 0 },
            { kind: 2, value: 0 },
            { kind: 2, value: 0 },
          ],
          [
            { kind: 0, value: 0 },
            { kind: 7, value: 10 }, // 地下基地
            { kind: 8, value: 30 }, // 地下合成石油
          ],
        ],
      });

      const ctx = makeMockCtx(hako, isl, (n) => (n === 10 ? 7 : 19));
      processUndergroundEconomy(ctx, isl, { strictPerl: true });

      // 非Dokanスロットは不変
      expect(isl.underground[0].grid[0][1].value).toBe(20);
      // Dokanスロット: 地下都市 +7 -> 22, 地下基地 -> 土管 value++
      expect(isl.underground[1].grid[0][1].value).toBe(22);
      expect(isl.lands[4][4].value).toBe(1);

      // 食料難時は地下都市のみ減少崩壊し、他施設(5,7,8)は維持される
      isl.food = -50;
      isl.underground[1].grid[0][1].value = 10;
      processUndergroundEconomy(ctx, isl, { strictPerl: true });
      expect(isl.underground[1].grid[0][1]).toEqual({ kind: 3, value: 0 });
      expect(isl.underground[1].grid[0][2].kind).toBe(5);
      expect(isl.underground[1].grid[2][1].kind).toBe(7);
      expect(isl.underground[1].grid[2][2].kind).toBe(8);
    });
  });

  describe("engine.ts", () => {
    it("reflects spacePop before population sort and turn prize, and uses getEffectiveUnitTime for islandLastTime", async () => {
      applyRuleset("qhako", {
        flexTime: [{ startHour: 0, endHour: 24, unitTime: 120 }],
        unitTime: 3600,
      });
      const hako = new Hakojima();
      const islA = await createCleanIsland(hako, "SurfaceTop");
      const islB = await createCleanIsland(hako, "SpaceTop");

      islA.lands[5][5] = { kind: LandKind.Town, value: 150 };
      islB.lands[5][5] = { kind: LandKind.Town, value: 100 };
      // islB に宇宙都市(人口 200)を配置 -> 合計人口で islB > islA
      hako.spaceMap.grid[3][3] = {
        kind: LandKind.SpaceCity,
        value: 200,
        nation: islB.id,
      };
      hako.islandTurn = settings.turnPrizeUnit - 1;
      hako.islandLastTime = 0;

      const advanced = checkAndAdvanceTurn(hako, 120_000, {
        random: () => 999,
      });
      expect(advanced).toBe(true);
      // flexTime (120秒) で加算され、unitTime (3600秒) ではないこと
      expect(hako.islandLastTime).toBe(120_000);
      // 宇宙人口込みで SpaceTop が1位・ターン杯受賞
      expect(hako.islands[0]?.id).toBe(islB.id);
      expect(parsePrize(islB.prize).turns).toContain(settings.turnPrizeUnit);
    });
  });

  describe("commands.ts & qhakoCommands.ts (Commit 1 parity)", () => {
    it("skips weather-aborted rocket/scity commands without consuming turn when order&512 is set, and retries next turn", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "WeatherAbortIsl");
      isl.money = 50000;
      isl.food = 50000;
      isl.orderFlags = ORDER_FLAG_KEEP_WEATHER_ABORT;
      isl.weather = 5555; // 豪雨 (today=5 > 1, > 2)
      isl.lands[2][2] = { kind: LandKind.Monument, value: 18 }; // Rocket Lv7
      isl.lands[3][3] = { kind: LandKind.Sea, value: 0 };
      isl.lands[4][4] = { kind: LandKind.Waste, value: 0 };

      isl.commands[0] = {
        kind: coms.coms.rocket.id,
        target: isl.id,
        x: 2,
        y: 2,
        arg: 0,
      };
      isl.commands[1] = {
        kind: coms.coms.scity.id,
        target: isl.id,
        x: 3,
        y: 3,
        arg: 0,
      };
      isl.commands[2] = {
        kind: coms.coms.prepare.id,
        target: isl.id,
        x: 4,
        y: 4,
        arg: 0,
      };

      const { rpx, rpy } = makeAllPointArrays();
      const ctx = makeMockCtx(hako, isl, () => 0);
      // 1回目: rocket 天候中止 -> 戻して return 0
      expect(executeCommand(ctx, isl, rpx, rpy)).toBe(0);
      // 2回目: scity 天候中止 -> 戻して return 0
      expect(executeCommand(ctx, isl, rpx, rpy)).toBe(0);
      // 3回目: prepare 実行 -> 平地化して return 1
      expect(executeCommand(ctx, isl, rpx, rpy)).toBe(1);

      expect(isl.lands[4][4].kind).toBe(LandKind.Plains);
      expect(isl.commands[0]?.kind).toBe(coms.coms.rocket.id);
      expect(isl.commands[1]?.kind).toBe(coms.coms.scity.id);

      // 次ターンに晴れに変われば rocket が再実行されて成功する
      hako.islandTurn++;
      isl.weather = 1114; // 晴れ
      const ctx2 = makeMockCtx(hako, isl, () => 0);
      expect(executeCommand(ctx2, isl, rpx, rpy)).toBe(1);
      expect(isl.rocketLevel).toBe(1);
    });

    it("adds rocket reward before deducting cost (no premature maxMoney cap loss)", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "RocketCapIsl");
      isl.money = 50000;
      isl.food = 50000;
      isl.weather = 1114;
      isl.lands[2][2] = { kind: LandKind.Monument, value: 18 };

      const { rpx, rpy } = makeAllPointArrays();
      const ctx = makeMockCtx(hako, isl, () => 0);
      const res = executeSingleCommand(
        ctx,
        isl,
        {
          kind: coms.coms.monument.id,
          target: isl.id,
          x: 2,
          y: 2,
          arg: 0,
        },
        rpx,
        rpy,
      );
      expect(res).toBe(1);
      // 50000 + 64999 - 9999 = 105000 (>= maxMoney 99999; 以前は min(99999) - 9999 = 90000 になっていた)
      expect(isl.money).toBe(105000);
    });

    it("handles mountain max 200 no-cost/no-turn abort and gold vein discovery", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "MtnIsl");
      isl.money = 5000;
      isl.lands[2][2] = { kind: LandKind.Mountain, value: 200 };
      isl.lands[2][3] = { kind: LandKind.Mountain, value: 100 };

      const { rpx, rpy } = makeAllPointArrays();
      const ctx = makeMockCtx(hako, isl, () => 0); // random(250)=0 < disMaizo, random(1001)=0 -> +200
      hako.logData.beginTurn();
      const resMax = executeSingleCommand(
        ctx,
        isl,
        { kind: coms.coms.mountain.id, target: isl.id, x: 2, y: 2, arg: 2 },
        rpx,
        rpy,
      );
      hako.logData.flushTurn();
      expect(resMax).toBe(0);
      expect(isl.money).toBe(5000);
      expect(isl.lands[2][2].value).toBe(200);
      const maxLogs = hako.logData
        .getLog()
        .map((l) => parseLogEvent(l.log))
        .filter((e) => e !== null);
      expect(
        maxLogs.some(
          (e) =>
            e.kind === "command.cancel.maxLevel" &&
            e.island === "MtnIsl" &&
            e.comId === coms.coms.mountain.id,
        ),
      ).toBe(true);
      expect(maxLogs.some((e) => e.kind === "command.cancel.landFail")).toBe(
        false,
      );

      hako.logData.beginTurn();
      const resGold = executeSingleCommand(
        ctx,
        isl,
        { kind: coms.coms.mountain.id, target: isl.id, x: 2, y: 3, arg: 1 },
        rpx,
        rpy,
      );
      hako.logData.flushTurn();
      expect(resGold).toBe(1);
      expect(isl.lands[2][3].value).toBe(110);
      // 5000 + 200 (gold) - 300 (cost) = 4900
      expect(isl.money).toBe(4900);

      const goldEntry = hako.logData
        .getLog()
        .find((l) => parseLogEvent(l.log)?.kind === "command.gold");
      expect(goldEntry).toBeDefined();
      expect(
        hako.logData
          .getLog()
          .some((l) => parseLogEvent(l.log)?.kind === "command.maizo"),
      ).toBe(false);
      if (!goldEntry) throw new Error("goldEntry missing");
      expect(parseLogEvent(goldEntry.log)).toEqual({
        v: 1,
        kind: "command.gold",
        island: "MtnIsl",
        comId: coms.coms.mountain.id,
        amount: 200,
      });
      const jaGold = formatLogText(goldEntry.log, getLocale("ja"));
      const enGold = formatLogText(goldEntry.log, getLocale("en"));
      expect(jaGold).toContain(
        "MtnIsl島での採掘場整備中に金鉱脈発見、200億円相当の金が採掘されました。",
      );
      expect(enGold).toContain(
        "A gold vein was discovered during Build Mine on MtnIsl Island, yielding $200M worth of gold!",
      );
      expect(enGold).toContain("worth of gold!");
    });

    it("records treasure prizeMoney on prepare maizo and mountain gold vein discovery via turnMain", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "MaizoRankIsl");
      settings.disMaizo = 1000;
      isl.money = 5000;
      isl.food = 5000;
      isl.lands[1][1] = { kind: LandKind.Town, value: 100 };
      isl.lands[1][2] = { kind: LandKind.Farm, value: 50 };
      isl.lands[2][2] = { kind: LandKind.Waste, value: 0 };
      isl.lands[2][3] = { kind: LandKind.Mountain, value: 100 };

      // 1. 整地で埋蔵金発見 (random(1000)=999 < disMaizo(1000), random(901)=50 -> 150億)
      isl.commands[0] = {
        kind: coms.coms.prepare.id,
        target: isl.id,
        x: 2,
        y: 2,
        arg: 0,
      };
      turnMain(hako, {
        random: (n) => (n === 901 ? 50 : n - 1),
      });
      expect(hako.community.rankings.prizeMoney[isl.id]).toBe(150);
      expect(
        hako.community.rankings.prizeMoneyDetails?.[isl.id]?.treasure,
      ).toBe(150);

      // 2. 採掘場整備で金鉱脈発見 (random(250)=249 < disMaizo(1000), random(1001)=300 -> 500億)
      isl.commands[0] = {
        kind: coms.coms.mountain.id,
        target: isl.id,
        x: 2,
        y: 3,
        arg: 1,
      };
      turnMain(hako, {
        random: (n) => (n === 1001 ? 300 : n - 1),
      });
      expect(hako.community.rankings.prizeMoney[isl.id]).toBe(650);
      expect(
        hako.community.rankings.prizeMoneyDetails?.[isl.id]?.treasure,
      ).toBe(650);

      // 3. ロケット打ち上げの報酬は賞金ランキングに入らない (Perl hako-turn.cgi:1470-1484)
      isl.money = 20000;
      isl.weather = 1111;
      isl.lands[3][3] = { kind: LandKind.Monument, value: 18 };
      isl.commands[0] = {
        kind: coms.coms.monument.id,
        target: isl.id,
        x: 3,
        y: 3,
        arg: 1,
      };
      turnMain(hako, {
        random: (n) => (n === 10 ? 0 : n - 1),
      });
      expect(isl.rocketLevel).toBe(1);
      expect(
        hako.community.rankings.prizeMoneyDetails?.[isl.id]?.monster,
      ).toBeUndefined();
      expect(
        hako.community.rankings.prizeMoneyDetails?.[isl.id]?.treasure,
      ).toBe(650);
      expect(hako.community.rankings.prizeMoney[isl.id]).toBe(650);
    });

    it("supports propaganda repeat(arg>1), blocks sbase on undersea city/farm, maps present slot 0=Park / 1=Stadium", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "CmdMiscIsl");
      isl.money = 50000;
      isl.presents[0] = 1;
      isl.presents[1] = 1;
      isl.lands[1][1] = { kind: LandKind.Plains, value: 0 };
      isl.lands[1][2] = { kind: LandKind.Plains, value: 0 };
      isl.lands[3][3] = {
        kind: LandKind.Sea,
        value: 0,
        kind2: LandKind.Town,
        value2: 35,
      };
      isl.lands[3][4] = {
        kind: LandKind.Sea,
        value: 0,
        kind2: LandKind.Farm,
        value2: 10,
      };

      const { rpx, rpy } = makeAllPointArrays();
      const ctx = makeMockCtx(hako, isl, () => 0);

      // propaganda arg=3 -> slideBack arg=2
      expect(
        executeSingleCommand(
          ctx,
          isl,
          { kind: coms.coms.propaganda.id, target: isl.id, x: 0, y: 0, arg: 3 },
          rpx,
          rpy,
        ),
      ).toBe(1);
      expect(isl.commands[0]?.kind).toBe(coms.coms.propaganda.id);
      expect(isl.commands[0]?.arg).toBe(2);

      // sbase cannot overwrite undersea city/farm
      expect(
        executeSingleCommand(
          ctx,
          isl,
          { kind: coms.coms.sbase.id, target: isl.id, x: 3, y: 3, arg: 0 },
          rpx,
          rpy,
        ),
      ).toBe(0);
      expect(
        executeSingleCommand(
          ctx,
          isl,
          { kind: coms.coms.sbase.id, target: isl.id, x: 3, y: 4, arg: 0 },
          rpx,
          rpy,
        ),
      ).toBe(0);

      // Present slot 0 => Park, slot 1 => Stadium
      expect(
        executeSingleCommand(
          ctx,
          isl,
          {
            kind: coms.coms.buildPresent.id,
            target: isl.id,
            x: 1,
            y: 1,
            arg: 0,
          },
          rpx,
          rpy,
        ),
      ).toBe(1);
      expect(isl.lands[1][1].kind).toBe(LandKind.Park);

      expect(
        executeSingleCommand(
          ctx,
          isl,
          {
            kind: coms.coms.buildPresent.id,
            target: isl.id,
            x: 1,
            y: 2,
            arg: 1,
          },
          rpx,
          rpy,
        ),
      ).toBe(1);
      expect(isl.lands[1][2].kind).toBe(LandKind.Stadium);
    });

    it("clamps out-of-range coordinates, normalizes fire auto-recover order, fixes emigration/haribote/buy boundary", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "BoundaryIsl");
      const islB = await createCleanIsland(hako, "TargetIsl");
      isl.money = 1000;
      isl.food = 50; // < 100
      isl.lands[2][2] = { kind: LandKind.Town, value: 40 };
      isl.lands[5][5] = { kind: LandKind.Waste, value: 0 };
      isl.lands[6][6] = { kind: LandKind.Plains, value: 0 };
      isl.lands[settings.islandSize - 1][0] = {
        kind: LandKind.Waste,
        value: 0,
      };

      const { rpx, rpy } = makeAllPointArrays();
      const ctx = makeMockCtx(hako, isl, () => 0);

      // 座標クランプ: x=99, y=-5 -> (size-1, 0)
      expect(
        executeSingleCommand(
          ctx,
          isl,
          { kind: coms.coms.prepare.id, target: isl.id, x: 99, y: -5, arg: 0 },
          rpx,
          rpy,
        ),
      ).toBe(1);
      expect(isl.lands[settings.islandSize - 1][0].kind).toBe(LandKind.Plains);

      // 移民: food < 100 は失敗、food >= 100 で成功し資金 +100
      expect(
        executeSingleCommand(
          ctx,
          isl,
          {
            kind: coms.coms.emigration.id,
            target: islB.id,
            x: 2,
            y: 2,
            arg: 0,
          },
          rpx,
          rpy,
        ),
      ).toBe(0);
      expect(isl.lands[2][2].kind).toBe(LandKind.Town);

      isl.food = 100;
      const beforeMoney = isl.money;
      expect(
        executeSingleCommand(
          ctx,
          isl,
          {
            kind: coms.coms.emigration.id,
            target: islB.id,
            x: 2,
            y: 2,
            arg: 0,
          },
          rpx,
          rpy,
        ),
      ).toBe(0);
      expect(isl.lands[2][2].kind).toBe(LandKind.Plains);
      expect(isl.money).toBe(beforeMoney + 100);
      expect(isl.food).toBe(100);

      // ハリボテ設置: Perl 通り資金非消費・ターン非消費 (return 0)
      const beforeHariMoney = isl.money;
      expect(
        executeSingleCommand(
          ctx,
          isl,
          { kind: coms.coms.haribote.id, target: isl.id, x: 6, y: 6, arg: 0 },
          rpx,
          rpy,
        ),
      ).toBe(0);
      expect(isl.lands[6][6].kind).toBe(LandKind.Haribote);
      expect(isl.money).toBe(beforeHariMoney);

      // 資源購入境界: money > totalCost (同額は不可、+1 で可)
      isl.money = 20; // buyOre arg=10 -> totalCost=20
      expect(
        executeSingleCommand(
          ctx,
          isl,
          { kind: coms.coms.buyOre.id, target: isl.id, x: 0, y: 0, arg: 10 },
          rpx,
          rpy,
        ),
      ).toBe(0);
      isl.money = 21;
      expect(
        executeSingleCommand(
          ctx,
          isl,
          { kind: coms.coms.buyOre.id, target: isl.id, x: 0, y: 0, arg: 10 },
          rpx,
          rpy,
        ),
      ).toBe(1);
      expect(isl.ore).toBe(10);
      expect(isl.money).toBe(1);

      // 火災自動復旧: ヘルパーは [prepare2, fireStation] 順で挿入
      queueFireAutoRecoverCommands(isl, 5, 5);
      expect(isl.commands[0]?.kind).toBe(coms.coms.prepare2.id);
      expect(isl.commands[1]?.kind).toBe(coms.coms.fireStation.id);

      // 手入力の [fireStation, prepare2] は入れ替えない: 荒地への建設に失敗し、平地になるだけ (Perl hako-turn.cgi:1223-1248)
      isl.money = 1000;
      isl.orderFlags = ORDER_FLAG_FIRE_AUTO_RECOVER;
      isl.commands[0] = {
        kind: coms.coms.fireStation.id,
        target: isl.id,
        x: 5,
        y: 5,
        arg: 0,
      };
      isl.commands[1] = {
        kind: coms.coms.prepare2.id,
        target: isl.id,
        x: 5,
        y: 5,
        arg: 0,
      };
      expect(executeCommand(ctx, isl, rpx, rpy)).toBe(0); // fireStation (失敗)
      expect(isl.lands[5][5].kind).toBe(LandKind.Waste);
      expect(executeCommand(ctx, isl, rpx, rpy)).toBe(0); // prepare2
      expect(isl.lands[5][5].kind).toBe(LandKind.Plains);
    });
  });

  describe("makeNewLand & islandActions (Commit 2 parity)", () => {
    it("supports initialArea > 60 (7x7 waste, cap 80), initialBase cap (5/10), initialBaseEx, and sea overwrite guard at target area", () => {
      // initialArea > 60 -> 7x7 荒地スタート (49マス以上)、上限80、基地上限10、initialBaseEx 反映
      applyRuleset("qhako", { initialArea: 95, initialBase: 20 });
      (settings as { initialBaseEx?: number }).initialBaseEx = 15;
      try {
        let seed = 1;
        const lcg = (n: number): number => {
          seed = (seed * 1103515245 + 12345) & 0x7fffffff;
          return n > 0 ? seed % n : 0;
        };
        const land = makeNewLand(lcg);
        let nonSea = 0;
        let bases = 0;
        let baseExOk = true;
        for (const col of land) {
          for (const cell of col) {
            if (cell.kind !== LandKind.Sea) nonSea++;
            if (cell.kind === LandKind.Base) {
              bases++;
              if (cell.value !== 15) baseExOk = false;
            }
          }
        }
        expect(nonSea).toBeGreaterThanOrEqual(49);
        expect(nonSea).toBeLessThanOrEqual(80);
        expect(bases).toBe(10);
        expect(baseExOk).toBe(true);
      } finally {
        delete (settings as { initialBaseEx?: number }).initialBaseEx;
      }

      // initialArea <= 44 -> initialBase 上限 5
      applyRuleset("qhako", { initialArea: 40, initialBase: 9 });
      let seed2 = 7;
      const lcg2 = (n: number): number => {
        seed2 = (seed2 * 1103515245 + 12345) & 0x7fffffff;
        return n > 0 ? seed2 % n : 0;
      };
      const landSmall = makeNewLand(lcg2);
      const baseCountSmall = landSmall
        .flat()
        .filter((c) => c.kind === LandKind.Base).length;
      expect(baseCountSmall).toBe(5);
    });

    it("applies spacePrize=512 on new islands and validates Battle Field name/duplicate/forbidden/password2", async () => {
      applyRuleset("qhako");
      (settings as { spacePrize?: number }).spacePrize = 1;
      try {
        const hako = new Hakojima();
        const res = await createNewIsland(hako, {
          name: "SpaceStart",
          password: "pw",
          password2: "pw",
        });
        expect(res.ok).toBe(true);
        if (res.ok) {
          const isl = getIsland(hako, res.id);
          expect(isl?.prize).toBe("512,0,");
        }

        // BF: 禁止文字・重複名・パスワード不一致を拒否
        const badChar = createBattleField(hako, "BF$Bad");
        expect(badChar.ok).toBe(false);
        if (!badChar.ok) expect(badChar.errCode).toBe("ISLAND_NAME_INVALID");

        const dup = createBattleField(hako, "SpaceStart");
        expect(dup.ok).toBe(false);
        if (!dup.ok) expect(dup.errCode).toBe("ISLAND_NAME_TAKEN");

        const mismatch = createBattleField(hako, "BF-Valid", {
          password: "a",
          password2: "b",
        });
        expect(mismatch.ok).toBe(false);
        if (!mismatch.ok) expect(mismatch.errCode).toBe("PASSWORD_MISMATCH");

        const okBf = createBattleField(hako, "BF-Valid", {
          password: "a",
          password2: "a",
        });
        expect(okBf.ok).toBe(true);
        if (okBf.ok) {
          const bfIsl = getIsland(hako, okBf.id);
          expect(bfIsl?.prize).toBe("512,0,");
          const discoverCount = hako.history.filter((h) =>
            h.log.includes("BF-Valid"),
          ).length;
          expect(discoverCount).toBe(1);
        }
      } finally {
        delete (settings as { spacePrize?: number }).spacePrize;
      }
    });
  });
});

describe("qhako 5.54 parity (estimateIsland: Town/Bigcity/Megacity/Hugecity/Tcity/Mega*/Airport/Expo/Windmill)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("computes Perl estimateS/estimateE formulas for giant facilities, Hugecity districts, Bigcity, Tcity, Airport/Expo, and Windmill", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const isl = await createCleanIsland(hako, "EstParity");

    // Town: value > 200 は 200 クランプ
    isl.lands[0][0] = { kind: LandKind.Town, value: 250 }; // pop +200
    // Bigcity: 固定 1000 (value=0 でも 1000)
    isl.lands[0][1] = { kind: LandKind.Bigcity, value: 0 }; // pop +1000
    // Megacity: 固定 300 (value は方向コード 1..6)
    isl.lands[0][2] = { kind: LandKind.Megacity, value: 2 }; // pop +300
    // Tcity: 人口 300 + 商業 200 固定
    isl.lands[0][3] = { kind: LandKind.Tcity, value: 0 }; // pop +300, tower +200
    // Hugecity 各区画
    isl.lands[1][0] = { kind: LandKind.Hugecity, value: 0 }; // 中央 (<60): pop +400
    isl.lands[1][1] = { kind: LandKind.Hugecity, value: 55 }; // 住宅 (<60): pop +400
    isl.lands[1][2] = { kind: LandKind.Hugecity, value: 65 }; // 工場 (60..69): factory +200
    isl.lands[1][3] = { kind: LandKind.Hugecity, value: 75 }; // 商業 (70..79): tower +300
    isl.lands[1][4] = { kind: LandKind.Hugecity, value: 85 }; // 農場 (80..89, 風車なし): farm +60
    // 巨大工場・巨大ビル・巨大農場(風車なし)
    isl.lands[2][0] = { kind: LandKind.MegaFact, value: 1 }; // factory +200
    isl.lands[2][1] = { kind: LandKind.Megatower, value: 3 }; // tower +300
    isl.lands[2][2] = { kind: LandKind.MegaFarm, value: 4 }; // farm +60
    // 空港・博覧会: 各 tower +50
    isl.lands[2][3] = { kind: LandKind.Airport, value: 0 }; // tower +50
    isl.lands[2][4] = { kind: LandKind.Expo, value: 0 }; // tower +50
    // Perl形式 海底都市 (Oil lv>=35) & 海底農場 (Oil lv>=10 -> farm) & 養殖場 (Sea lv>=10 は独立集計のため sfarm=0)
    isl.lands[3][0] = { kind: LandKind.Oil, value: 45 }; // pop +45
    isl.lands[3][1] = { kind: LandKind.Oil, value: 20 }; // farm +20
    isl.lands[3][2] = { kind: LandKind.Sea, value: 25 }; // 養殖場 -> sfarm に合算しない

    estimateIsland(isl);

    expect(isl.pop).toBe(200 + 1000 + 300 + 300 + 400 + 400 + 45);
    expect(isl.factory).toBe(200 + 200);
    expect(isl.tower).toBe(200 + 300 + 300 + 50 + 50);
    expect(isl.farm).toBe(60 + 60 + 20);
    expect(isl.sfarm).toBe(0);

    // 周囲2hexに風車を配置: Hugecity農場(85) が 60->120、MegaFarm が 60->120、通常Farm(25) が 25->50
    isl.lands[8][8] = { kind: LandKind.Windmill, value: 0 };
    isl.lands[8][9] = { kind: LandKind.Hugecity, value: 85 }; // farm +120
    isl.lands[9][8] = { kind: LandKind.MegaFarm, value: 1 }; // farm +120
    isl.lands[9][9] = { kind: LandKind.Farm, value: 25 }; // farm +50

    estimateIsland(isl);

    expect(isl.farm).toBe(60 + 60 + 20 + 120 + 120 + 50);
  });

  it("uses Perl fire denominator wf (500/1000/2000/4000), logs fireExtinguish, and records onsen prizeMoney for oil/onsen income", async () => {
    const hako = new Hakojima();
    const isl = await createCleanIsland(hako, "WfOnsenIsl");
    isl.money = 1000;
    isl.food = 5000;
    isl.orderFlags = ORDER_FLAG_OIL_MONEY;

    // 1) Fire denominator wf checks across 4 weather conditions
    const { rpx, rpy } = makeAllPointArrays();
    const seenWf: number[] = [];
    for (const [weather, expectedWf] of [
      [1110, 500], // dry (whp=0, wkind=1)
      [1114, 1000], // normal (whp=4, wkind=1)
      [1144, 2000], // rain (whp=4, wkind=4)
      [1148, 4000], // heavy rain + high whp (whp=8, wkind=4)
    ] as const) {
      seenWf.length = 0;
      isl.weather = weather;
      isl.lands[5][5] = { kind: LandKind.Factory, value: 50 };
      const ctx = makeMockCtx(hako, isl, (n) => {
        if (n === 500 || n === 1000 || n === 2000 || n === 4000) {
          seenWf.push(n);
        }
        return n > 0 ? n - 1 : 0;
      });
      processEachHex(ctx, isl, rpx, rpy);
      expect(seenWf).toContain(expectedWf);
    }

    // 2) Oil money income & Onsen income both call addPrizeMoney(..., "onsen") and log growth.oilIncome
    const prizeCalls: Array<{ id: number; amount: number; category?: string }> =
      [];
    isl.weather = 1114;
    isl.lands[3][3] = { kind: LandKind.Oil, value: 0 };
    isl.lands[4][4] = { kind: LandKind.Waste, value: 20 }; // Onsen (lv >= 10)
    hako.logData.beginTurn();
    const ctx = makeMockCtx(hako, isl, (n) =>
      n === 23 ? 0 : n > 0 ? n - 1 : 0,
    );
    ctx.addPrizeMoney = (islandId, amount, category) => {
      prizeCalls.push({ id: islandId, amount, category });
    };
    processEachHex(ctx, isl, rpx, rpy);
    processQhakoDisastersAndEvents(ctx, isl, rpx, rpy);
    hako.logData.flushTurn();

    expect(
      prizeCalls.some(
        (c) => c.category === "onsen" && c.amount === settings.oilMoney * 2,
      ),
    ).toBe(true);
    expect(
      prizeCalls.some((c) => c.category === "onsen" && c.amount === 20),
    ).toBe(true);
    const oilLogs = hako.logData
      .getLog()
      .filter((l) => parseLogEvent(l.log)?.kind === "growth.oilIncome");
    expect(oilLogs.length).toBeGreaterThanOrEqual(2);
  });

  it("rolls mergeGiantFacilities per eligible direction (1..6), applies Crime/Pollution/Flood/Drought +1000 penalty, and logs merge & Hugecity collapse", async () => {
    const hako = new Hakojima();
    const isl = await createCleanIsland(hako, "MergeLogIsl");
    isl.evil = 100;

    // 1) Crime / Pollution / Flood / Drought each add +1000 to merge denominator
    expect(calcMegaMergeDenom(isl, { crime: true })).toBe(1030);
    expect(calcMegaMergeDenom(isl, { pollution: true })).toBe(1030);
    expect(calcMegaMergeDenom(isl, { flood: true })).toBe(1030);
    expect(calcMegaMergeDenom(isl, { drought: true })).toBe(1030);

    // 2) 6-direction per-neighbor roll: 2 eligible neighbors, 1st roll=1 (miss), 2nd roll=0 (hit) -> merges with 2nd neighbor and logs megaMerge
    isl.lands[5][5] = { kind: LandKind.Town, value: 201 };
    const p1 = stepHex(5, 5, 1);
    const p2 = stepHex(5, 5, 2);
    isl.lands[p1.sx][p1.sy] = { kind: LandKind.Town, value: 200 };
    isl.lands[p2.sx][p2.sy] = { kind: LandKind.Town, value: 200 };

    // Only scan rolls: 1st eligible dir fails (returns 1), 2nd eligible dir succeeds (returns 0)
    let rollIdx = 0;
    const seq = [1, 0, 1, 1, 1, 1, 1, 1];
    hako.logData.beginTurn();
    const ctx = makeMockCtx(hako, isl, () => seq[rollIdx++] ?? 1);
    const merged = mergeGiantFacilities(isl, {
      ctx,
      random: () => seq[rollIdx++] ?? 1,
      strictPerl: true,
    });
    hako.logData.flushTurn();

    expect(merged).toBe(1);
    expect(
      hako.logData
        .getLog()
        .some((l) => l.log.includes('"eventKey":"megaMerge"')),
    ).toBe(true);

    // 3) Hugecity collapse logs hugeCityCollapse when center is missing or incomplete
    isl.lands[9][9] = { kind: LandKind.Hugecity, value: 55 }; // outer district without center
    hako.logData.beginTurn();
    maintainMegaAndHugeFacilities(isl, ctx);
    hako.logData.flushTurn();

    expect(isl.lands[9][9]).toEqual({ kind: LandKind.Town, value: 200 });
    expect(
      hako.logData
        .getLog()
        .some((l) => l.log.includes('"eventKey":"hugeCityCollapse"')),
    ).toBe(true);
  });

  it("treats yousyoku (Sea value>=10) as 1x sfarm and undersea farm (Oil>=10 / Sea kind2=Farm) as 10x farm in economy (hako-turn.cgi:618, 9646-9688)", async () => {
    const hako = new Hakojima();
    const isl = await createCleanIsland(hako, "YousyokuCapIsl");
    // Town pop=300, Mountain=10, Sea(yousyoku)=30, Oil(undersea farm)=10, Sea(kind2=Farm)=5
    isl.lands[0][0] = { kind: LandKind.Town, value: 150 };
    isl.lands[0][1] = { kind: LandKind.Town, value: 150 };
    isl.lands[0][2] = { kind: LandKind.Mountain, value: 10 };
    isl.lands[1][0] = { kind: LandKind.Sea, value: 30 }; // 養殖場 -> sfarm +30 (1x)
    isl.lands[1][1] = { kind: LandKind.Oil, value: 10 }; // 海底農場 -> farm +10 (10x)
    isl.lands[1][2] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 5,
    }; // 海底農場 (kind2) -> farm +5 (10x)
    estimateIsland(isl);

    expect(isl.pop).toBe(300);
    expect(isl.farm).toBe(15);
    expect(isl.sfarm).toBe(0);

    // farmCap = farm * 10 + sfarm = 15 * 10 + 30 = 180
    // remainingPop after farm = 300 - 180 = 120 > mountain*10 (100) -> ore += 10
    // food consumption = trunc(300 * 0.2) = 60 -> net food delta = +180 - 60 = +120
    isl.food = 1000;
    isl.ore = 0;
    isl.money = 0;
    applyQhakoIncome(isl, () => 999);

    expect(isl.food).toBe(1000 + 180 - 60);
    expect(isl.ore).toBe(10);

    // Pure yousyoku only (farm=0, sfarm=30, pop=100):
    // farmCap = 30 (NOT 300), so food += 30 - 20 = +10 and remainingPop = 70 -> ore += 7
    const islY = await createCleanIsland(hako, "PureYousyokuIsl");
    islY.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islY.lands[0][1] = { kind: LandKind.Mountain, value: 20 };
    islY.lands[1][0] = { kind: LandKind.Sea, value: 30 };
    estimateIsland(islY);
    expect(islY.farm).toBe(0);
    expect(islY.sfarm).toBe(0);

    islY.food = 500;
    islY.ore = 0;
    applyQhakoIncome(islY, () => 999);

    expect(islY.food).toBe(500 + 30 - 20);
    expect(islY.ore).toBe(7);
  });

  it("pays uniform +40 money for Expo/Stadium/Dome/Amusement/Airport/Zoo in processEachHex without double-counting (hako-turn.cgi:5328-5331)", async () => {
    const hako = new Hakojima();
    const { rpx, rpy } = makeAllPointArrays();
    const facilityKinds = [
      LandKind.Expo,
      LandKind.Stadium,
      LandKind.Dome,
      LandKind.Amusement,
      LandKind.Airport,
      LandKind.Zoo,
    ] as const;

    for (const kind of facilityKinds) {
      const isl = await createCleanIsland(hako, `Fac40_${kind}`);
      isl.lands[2][2] = { kind, value: 0 };
      estimateIsland(isl);
      isl.money = 100;
      isl.food = 1000;
      // applyQhakoIncome (sub income) では固定 +40 しない
      applyQhakoIncome(isl, () => 999);
      expect(isl.money).toBe(100);
      const ctx = makeMockCtx(hako, isl, (n) => (n > 0 ? n - 1 : 0));
      processEachHex(ctx, isl, rpx, rpy);
      expect(isl.money).toBe(140);
    }

    // Verify Expo is NOT double-counted (+100) during processQhakoDisastersAndEvents
    const { processQhakoDisastersAndEvents } = await import(
      "../../../src/core/turn/qhakoEvents"
    );
    const islExpo = await createCleanIsland(hako, "ExpoNoDouble");
    islExpo.lands[2][2] = { kind: LandKind.Expo, value: 0 };
    estimateIsland(islExpo);
    islExpo.money = 100;
    islExpo.food = 1000;
    applyQhakoIncome(islExpo, () => 999);
    expect(islExpo.money).toBe(100);

    const ctx = makeMockCtx(hako, islExpo, (n) => (n > 0 ? n - 1 : 0));
    processEachHex(ctx, islExpo, rpx, rpy);
    expect(islExpo.money).toBe(140);
    processQhakoDisastersAndEvents(ctx, islExpo, rpx, rpy);
    expect(islExpo.money).toBe(140);
  });

  it("runs oilfield depletion before income, aggregates total yield into a single log on the last oilfield, and logs crude oil unit (Perl hako-turn.cgi:5273-5297)", async () => {
    const hako = new Hakojima();
    const { rpx, rpy } = makeAllPointArrays();

    // 1) 原油モード: 油田3基中1基目が枯渇しても枯渇ログが先に出力され、最後の1基で 3*400=1200 万バレルを一括加算・1行ログ出力
    const islCrude = await createCleanIsland(hako, "OilCrudeIsl");
    islCrude.orderFlags = 0; // 原油モード
    islCrude.oil = 0;
    islCrude.lands[1][1] = { kind: LandKind.Oil, value: 0 };
    islCrude.lands[2][2] = { kind: LandKind.Oil, value: 0 };
    islCrude.lands[3][3] = { kind: LandKind.Oil, value: 0 };

    let oilDryRollCount = 0;
    hako.logData.beginTurn();
    const ctxCrude = makeMockCtx(hako, islCrude, (n) => {
      if (n === 1000) {
        oilDryRollCount++;
        return oilDryRollCount === 1 ? 0 : 999; // 1基目のみ枯渇
      }
      return n > 0 ? n - 1 : 0;
    });
    processEachHex(ctxCrude, islCrude, rpx, rpy);
    hako.logData.flushTurn();

    expect(islCrude.oil).toBe(3 * settings.oilMoney);
    expect(islCrude.lands[1][1]).toEqual({ kind: LandKind.Sea, value: 0 });
    expect(islCrude.lands[2][2]).toEqual({ kind: LandKind.Oil, value: 0 });
    expect(islCrude.lands[3][3]).toEqual({ kind: LandKind.Oil, value: 0 });

    const crudeLogs = hako.logData.getLog().map((l) => l.log);
    const crudeEvents = crudeLogs.map((raw) => parseLogEvent(raw));
    const dryIdx = crudeEvents.findIndex((e) => e?.kind === "growth.oilDry");
    const incIndices = crudeEvents
      .map((e, idx) => (e?.kind === "growth.oilIncome" ? idx : -1))
      .filter((idx) => idx >= 0);
    expect(dryIdx).toBeGreaterThanOrEqual(0);
    expect(incIndices).toHaveLength(1);
    // 枯渇ログ (oilDry) が収入ログ (oilIncome) より先に出力されていること
    expect(dryIdx).toBeLessThan(incIndices[0]);

    const incEv = crudeEvents[incIndices[0]];
    expect(incEv?.kind).toBe("growth.oilIncome");
    if (incEv?.kind === "growth.oilIncome") {
      expect(incEv.unit).toBe("oil");
      expect(incEv.amount).toBe(1200);
    }
    const jaCrudeText = formatLogText(
      crudeLogs[incIndices[0]],
      getLocale("ja"),
    );
    const enCrudeText = formatLogText(
      crudeLogs[incIndices[0]],
      getLocale("en"),
    );
    expect(jaCrudeText).toContain(
      "の海底油田から、1200万バレルの収益が上がりました。",
    );
    expect(enCrudeText).toContain("12,000,000 bbl");

    // 2) 資金モード (order & 2048): 油田3基で 3*400*2=2400 億円を一括加算・1行ログ出力
    const islMoney = await createCleanIsland(hako, "OilMoneyIsl");
    islMoney.orderFlags = ORDER_FLAG_OIL_MONEY;
    islMoney.money = 100;
    islMoney.lands[1][1] = { kind: LandKind.Oil, value: 0 };
    islMoney.lands[2][2] = { kind: LandKind.Oil, value: 0 };
    islMoney.lands[3][3] = { kind: LandKind.Oil, value: 0 };

    const hakoMoney = new Hakojima();
    hakoMoney.islands.push(islMoney);
    hakoMoney.logData.beginTurn();
    const ctxMoney = makeMockCtx(hakoMoney, islMoney, (n) =>
      n > 0 ? n - 1 : 0,
    );
    processEachHex(ctxMoney, islMoney, rpx, rpy);
    hakoMoney.logData.flushTurn();

    expect(islMoney.money).toBe(100 + 3 * settings.oilMoney * 2);
    const moneyIncEvents = hakoMoney.logData
      .getLog()
      .map((l) => parseLogEvent(l.log))
      .filter((e) => e?.kind === "growth.oilIncome");
    expect(moneyIncEvents).toHaveLength(1);
    if (moneyIncEvents[0]?.kind === "growth.oilIncome") {
      expect(moneyIncEvents[0].unit).toBeUndefined();
      expect(moneyIncEvents[0].amount).toBe(2400);
    }
  });

  it("removes port/Tcity/Fuji/Flower/Trump surplus income, Hugecity extra food, uses Casino random(150)-50, and defers resource capping (hako-turn.cgi:615-726, 5334, 6915-6941)", async () => {
    const hako = new Hakojima();
    const isl = await createCleanIsland(hako, "NoSurplusIncomeIsl");
    isl.lands[0][0] = { kind: LandKind.Port, value: 10 };
    isl.lands[0][1] = { kind: LandKind.Tcity, value: 0 };
    isl.lands[0][2] = { kind: LandKind.Fuji, value: 0 };
    isl.lands[0][3] = { kind: LandKind.Flower, value: 13 };
    isl.lands[0][4] = { kind: LandKind.Trump, value: 7 };
    isl.lands[0][5] = { kind: LandKind.Trump, value: 14 };
    isl.lands[1][0] = { kind: LandKind.Hugecity, value: 0 };
    estimateIsland(isl);

    // pop = 300 (Tcity) + 400 (Hugecity) = 700 (< 1000 => tower = 0)
    // Set farm = 70 (farmCap = 700 >= remainingPop = 700 => all-farm branch, workIncome = 0)
    isl.farm = 70;
    isl.money = 100;
    isl.food = 1000;
    isl.ore = settings.maxOre + 50; // overflowing ore should NOT be clamped inside applyQhakoIncome
    applyQhakoIncome(isl, () => 999);

    // No port*10, Tcity+25, Fuji+30, Flower+12, Trump income
    expect(isl.money).toBe(100);
    // Fuji event bonus & Trump flags are still tracked
    const start = collectTurnStart(isl);
    expect(start.fujiEventBonus).toBe(2);
    expect(start.trump[7]).toBe(true);
    expect(start.trump[14]).toBe(true);
    // Food: +700 (all-farm) - trunc(700 * 0.2) = +560 (NO -40 Hugecity extra food!)
    expect(isl.food).toBe(1000 + 700 - Math.trunc(700 * settings.eatenFood));
    // Overflowing ore is NOT capped/converted during applyQhakoIncome
    expect(isl.ore).toBe(settings.maxOre + 50);

    // Casino uses random(150) - 50 inside processEachHex (not applyQhakoIncome) and negative money is NOT clamped inside processEachHex
    const { rpx, rpy } = makeAllPointArrays();
    const islCasino = await createCleanIsland(hako, "CasinoRandIsl");
    islCasino.lands[2][2] = { kind: LandKind.Casino, value: 0 };
    estimateIsland(islCasino);
    islCasino.money = 10;
    const seenArgs: number[] = [];
    const ctxCasino = makeMockCtx(hako, islCasino, (n) => {
      seenArgs.push(n);
      return n === 150 ? 0 : n > 0 ? n - 1 : 0; // Casino rolls 0 => -50
    });
    processEachHex(ctxCasino, islCasino, rpx, rpy);
    expect(seenArgs).toContain(150);
    expect(seenArgs).not.toContain(151);
    expect(islCasino.money).toBe(-40);

    // End-of-turn capAndConvertResources clamps negative money to 0
    capAndConvertResources(islCasino);
    expect(islCasino.money).toBe(0);
  });

  it("includes underground synthetic oil factory (ugCell.kind === 8) in estimateIsland factory without double-counting in towerD (hako-turn.cgi:9860-9871)", async () => {
    const hako = new Hakojima();
    const isl = await createCleanIsland(hako, "UgOilFactoryIsl");
    isl.lands[0][0] = { kind: LandKind.Town, value: 200 };
    isl.lands[0][1] = { kind: LandKind.Bigcity, value: 0 }; // pop +1000
    isl.lands[0][2] = { kind: LandKind.Bigcity, value: 0 }; // pop +1000 -> pop = 2200 >= 2000
    isl.lands[1][0] = { kind: LandKind.Tower, value: 70 };
    isl.lands[2][2] = { kind: LandKind.Dokan, value: 0 };
    isl.underground.push({
      x: 2,
      y: 2,
      grid: [
        [
          { kind: 8, value: 30 }, // 地下合成石油工場 (+30)
          { kind: 6, value: 0 },
        ],
      ],
    });
    // Non-Dokan underground slot must be ignored
    isl.lands[3][3] = { kind: LandKind.Plains, value: 0 };
    isl.underground.push({
      x: 3,
      y: 3,
      grid: [[{ kind: 8, value: 50 }]],
    });

    estimateIsland(isl);
    expect(isl.factory).toBe(30);

    // Perl estimateS (hako-turn.cgi:9564-9565):
    // 条件: (baseFactory(0) + port(0) + oilfactory(30)) * 2 = 60 < tower(70) -> true
    // 値:   1001 + tower(70) - baseFactory(0) - port(0) = 1071 (oilfactory は差し引かない)
    const meta = applyQhakoIncome(isl, () => 999);
    expect(meta.towerD).toBe(1071);
  });

  it("reflects underground city growth immediately in same-turn island.pop and preserves underground synthetic oil factory on starvation without strictPerl (Perl hako-turn.cgi:9835-9864)", async () => {
    const hako = new Hakojima();
    const isl = await createCleanIsland(hako, "UgGrowthTimingIsl");
    isl.food = 50000;
    isl.money = 50000;
    isl.ore = 20;
    // 地上人口は固定値の大都市(1000)のみにし、自然成長による変動を排除
    isl.lands[1][1] = { kind: LandKind.Bigcity, value: 0 };
    isl.lands[4][4] = { kind: LandKind.Dokan, value: 0 };
    isl.underground.push({
      x: 4,
      y: 4,
      grid: [
        [
          { kind: 0, value: 0 },
          { kind: 4, value: 15 }, // 地下都市 (初期15)
          { kind: 3, value: 0 },
        ],
        [
          { kind: 1, value: 0 },
          { kind: 2, value: 0 },
          { kind: 2, value: 0 },
        ],
        [
          { kind: 0, value: 0 },
          { kind: 7, value: 0 }, // 地下基地
          { kind: 8, value: 30 }, // 地下合成石油工場
        ],
      ],
    });

    // random(10) -> 7 を返す決定論的乱数（災害発生は回避するよう n>10 では n-1 を返す）
    const detRandom = (n: number) => {
      if (n === 10) return 7;
      return n > 0 ? n - 1 : 0;
    };

    turnMain(hako, { random: detRandom });

    // 地下都市が 15 + 7 = 22 に成長し、当ターンの island.pop (= 1000 + 22) に即座に反映されること
    expect(isl.underground[0].grid[0][1].value).toBe(22);
    expect(isl.pop).toBe(1022);
    expect(isl.lands[4][4].value).toBe(1);

    // 地下都市が無い状態で食糧不足にしても、非 strictPerl で地下合成石油工場(kind=8)が崩壊しないこと
    isl.underground[0].grid[0][1] = { kind: 3, value: 0 };
    isl.food = -100;
    const ctx = makeMockCtx(hako, isl, detRandom);
    processUndergroundEconomy(ctx, isl);
    expect(isl.underground[0].grid[2][2]).toEqual({ kind: 8, value: 30 });

    // turnMain 経由でも食糧不足で地下合成石油工場が維持されること
    isl.food = -100;
    turnMain(hako, { random: detRandom });
    expect(isl.underground[0].grid[2][2]).toEqual({ kind: 8, value: 30 });
  });

  it("excludes Breakwater and SMonument (@HseaChk=3) from estimateIsland area while keeping SMonument green count (hako-turn.cgi:9380, 9619, w4_01)", async () => {
    const hako = new Hakojima();
    const isl = await createCleanIsland(hako, "BreakwaterAreaIsl");

    // 陸地 2 マス (Plains, Forest)
    isl.lands[1][1] = { kind: LandKind.Plains, value: 0 };
    isl.lands[1][2] = { kind: LandKind.Forest, value: 5 };
    estimateIsland(isl);
    expect(isl.area).toBe(2);
    expect(isl.forest).toBe(1);

    // 防波堤 (Breakwater) と海底記念碑 (SMonument) を追加しても area は増えず、SMonument の緑地カウントは維持される
    isl.lands[2][1] = { kind: LandKind.Breakwater, value: 1 };
    isl.lands[2][2] = { kind: LandKind.Breakwater, value: 0 };
    isl.lands[2][3] = { kind: LandKind.SMonument, value: 0 };
    isl.lands[2][4] = { kind: LandKind.SMonument, value: 2 };
    estimateIsland(isl);
    expect(isl.area).toBe(2);
    expect(isl.forest).toBe(3);
  });

  it("does not add yousyoku (Sea value>=10) to sfarm in estimateIsland, keeps it out of agriculture prize, and avoids double-counting in fishery prize (hako-turn.cgi:9646-9688, w4_01)", async () => {
    const hako = new Hakojima();
    // 島B (配列先頭): 養殖場 2 マス (20 + 20 = 40) -> 二重計上/マス数×10混入があれば 60 になり誤受賞する
    const islB = await createCleanIsland(hako, "YousyokuTwoCellsIsl");
    islB.lands[1][1] = { kind: LandKind.Sea, value: 20 };
    islB.lands[1][2] = { kind: LandKind.Sea, value: 20 };

    // 島A (配列2番目): 養殖場 1 マス (45) -> 正しい水産王スコアは 45 > 40
    const islA = await createCleanIsland(hako, "YousyokuSingleCellIsl");
    islA.lands[1][1] = { kind: LandKind.Sea, value: 45 };

    estimateIsland(islB);
    estimateIsland(islA);

    // 養殖場のみの島では farm === 0 かつ sfarm === 0
    expect(islB.farm).toBe(0);
    expect(islB.sfarm).toBe(0);
    expect(islA.farm).toBe(0);
    expect(islA.sfarm).toBe(0);

    // 20ターン部門賞を評価
    hako.islandTurn = 20;
    const ctx = makeMockCtx(hako, islA, () => 999);
    evaluateDepartmentPrizes(ctx, hako);

    // 農業王 (index 0) には養殖場が混入しない
    expect(islA.vprizes[0] ?? 0).toBe(0);
    expect(islB.vprizes[0] ?? 0).toBe(0);

    // 水産王 (index 3) は二重計上されず、規模合計 45 > 40 の島Aのみ受賞する
    expect(islA.vprizes[3] ?? 0).toBe(1);
    expect(islB.vprizes[3] ?? 0).toBe(0);
  });
});

describe("qhako 5.54 parity (giant degeneration, Hugecity merge, Tcity upgrade/downgrade, GoldMonument income logs)", () => {
  beforeEach(() => {
    applyRuleset("qhako");
  });

  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("logs megaDegenerate, hugeCityMerge, tcityUpgrade/tcityDowngrade, and goldMonumentIncome with ja/en formatting", async () => {
    const hako = new Hakojima();
    const { rpx, rpy } = makeAllPointArrays();
    const ja = getLocale("ja");
    const en = getLocale("en");

    // 1. 巨大地形4種の悪条件退化ログ (Perl hako-turn.cgi:5006)
    const islDeg = await createCleanIsland(hako, "DegLogIsl");
    islDeg.food = -100; // addpop=-30, addpop2=-10, pop3=-10
    islDeg.lands[3][3] = { kind: LandKind.Megacity, value: 1 };
    islDeg.lands[5][5] = { kind: LandKind.MegaFact, value: 1 };
    hako.logData.beginTurn();
    const ctxDeg = makeMockCtx(hako, islDeg, (n) => (n === 5 ? 4 : n - 1));
    processEachHex(ctxDeg, islDeg, rpx, rpy);
    hako.logData.flushTurn();

    expect(islDeg.lands[3][3]).toEqual({ kind: LandKind.Town, value: 190 });
    expect(islDeg.lands[5][5]).toEqual({ kind: LandKind.Factory, value: 90 });
    const degEntries = hako.logData
      .getLog()
      .filter((l) => !l.secret && l.log.includes('"megaDegenerate"'));
    expect(degEntries).toHaveLength(2);
    for (const entry of degEntries) {
      expect(formatLogText(entry.log, ja)).toMatch(
        /の巨大(都市|工場)−南西が(都市|工場)に戻ってしまいました。/,
      );
      expect(formatLogText(entry.log, ja)).not.toContain("megaDegenerate");
      expect(formatLogText(entry.log, en)).toContain("reverted to a");
      expect(formatLogText(entry.log, en)).not.toContain("megaDegenerate");
    }
    expect(formatLogText(degEntries[0].log, ja)).toMatch(/\((3, 3|5, 5)\)/);

    // 2. 超巨大都市発展ログ (Perl hako-turn.cgi:5182)
    const islHuge = await createCleanIsland(hako, "HugeLogIsl");
    islHuge.pop = 12000;
    islHuge.evil = 10;
    islHuge.tower = 500;
    islHuge.lands[6][6] = { kind: LandKind.Monument, value: 1 };
    for (let dir = 1; dir < 7; dir++) {
      const { sx, sy } = stepHex(6, 6, dir);
      const partner = stepHex(sx, sy, dir);
      const opp = dir < 4 ? dir + 3 : dir - 3;
      islHuge.lands[sx][sy] = { kind: LandKind.Megacity, value: dir };
      islHuge.lands[partner.sx][partner.sy] = {
        kind: LandKind.Megacity,
        value: opp,
      };
    }
    hako.logData.beginTurn();
    const ctxHuge = makeMockCtx(hako, islHuge, () => 0);
    const mergedCount = mergeGiantFacilities(islHuge, {
      ctx: ctxHuge,
      random: () => 0,
      strictPerl: true,
    });
    hako.logData.flushTurn();

    expect(mergedCount).toBe(1);
    expect(islHuge.lands[6][6].kind).toBe(LandKind.Hugecity);
    const hugeEntry = hako.logData
      .getLog()
      .find((l) => !l.secret && l.log.includes('"hugeCityMerge"'));
    expect(hugeEntry).toBeDefined();
    expect(formatLogText(hugeEntry?.log ?? "", ja)).toContain("(6, 6)");
    expect(formatLogText(hugeEntry?.log ?? "", ja)).toContain(
      "を中核として周囲が超巨大都市に発展しました。",
    );
    expect(formatLogText(hugeEntry?.log ?? "", en)).toContain(
      "grew into a Huge City",
    );

    // 3. 商業都市発展・退化ログ (Perl hako-turn.cgi:5356, 5366)
    const islTcity = await createCleanIsland(hako, "TcityLogIsl");
    islTcity.money = 1000;
    islTcity.food = 10000;
    islTcity.pop = 9000;
    islTcity.tower = 500;
    islTcity.lands[2][4] = { kind: LandKind.Tower, value: 200 };
    hako.logData.beginTurn();
    const ctxUp = makeMockCtx(hako, islTcity, (n) => (n === 5 ? 0 : n - 1));
    ctxUp.islandMemo[islTcity.id].propaganda = 1; // pop3 = 4 > 2
    processEachHex(ctxUp, islTcity, rpx, rpy);
    hako.logData.flushTurn();

    expect(islTcity.lands[2][4]).toEqual({ kind: LandKind.Tcity, value: 200 });
    const upEntry = hako.logData
      .getLog()
      .find((l) => !l.secret && l.log.includes('"tcityUpgrade"'));
    expect(upEntry).toBeDefined();
    expect(formatLogText(upEntry?.log ?? "", ja)).toContain("(2, 4)");
    expect(formatLogText(upEntry?.log ?? "", ja)).toContain(
      "商業ビルが、商業都市に発展しました。",
    );
    expect(formatLogText(upEntry?.log ?? "", en)).toContain("grew into a");

    // 退化 (pop < 7000)
    islTcity.pop = 6000;
    hako.logData.beginTurn();
    const ctxDown = makeMockCtx(hako, islTcity, (n) => n - 1);
    processEachHex(ctxDown, islTcity, rpx, rpy);
    hako.logData.flushTurn();

    expect(islTcity.lands[2][4]).toEqual({ kind: LandKind.Tower, value: 200 });
    const downEntry = hako.logData
      .getLog()
      .find((l) => !l.secret && l.log.includes('"tcityDowngrade"'));
    expect(downEntry).toBeDefined();
    expect(formatLogText(downEntry?.log ?? "", ja)).toContain("(2, 4)");
    expect(formatLogText(downEntry?.log ?? "", ja)).toContain(
      "商業都市が、商業ビルにレベルダウンしました。",
    );
    expect(formatLogText(downEntry?.log ?? "", en)).toContain(
      "was downgraded to a",
    );

    // 4. 純金の碑収益ログ (Perl hako-turn.cgi:5209, 6891-6893, 8412-8415)
    const islGold = await createCleanIsland(hako, "GoldMonuIsl");
    islGold.money = 100;
    islGold.food = 10000;
    islGold.lands[1][1] = { kind: LandKind.Monument, value: 9 };
    islGold.lands[1][2] = { kind: LandKind.Monument, value: 9 };
    islGold.lands[1][3] = { kind: LandKind.Monument, value: 1 }; // 通常記念碑は対象外
    hako.logData.beginTurn();
    const ctxGold = makeMockCtx(hako, islGold, (n) => (n > 0 ? n - 1 : 0));
    processEachHex(ctxGold, islGold, rpx, rpy);
    hako.logData.flushTurn();

    expect(islGold.money).toBe(700); // 100 + 2 * 300
    const goldEntries = hako.logData
      .getLog()
      .filter((l) => !l.secret && l.log.includes('"goldMonumentIncome"'));
    expect(goldEntries).toHaveLength(1);
    const goldEv = parseLogEvent(goldEntries[0].log);
    expect(goldEv?.kind === "qhako.event" && goldEv.amount).toBe(600);
    expect(formatLogText(goldEntries[0].log, ja)).toContain("純金の碑");
    expect(formatLogText(goldEntries[0].log, ja)).toContain("600億円");
    expect(formatLogText(goldEntries[0].log, en)).toContain(
      "Pure Gold Monument",
    );
    expect(formatLogText(goldEntries[0].log, en)).toContain("$600M");
  });

  it("computes Casino income using random(150) - 50 at bounds 0 (-50) and 149 (+99) in processEachHex (Perl hako-turn.cgi:5332-5335)", async () => {
    const hako = new Hakojima();
    const { rpx, rpy } = makeAllPointArrays();

    // random(150) === 0 => -50
    const islMin = await createCleanIsland(hako, "CasinoMinIsl");
    islMin.lands[2][2] = { kind: LandKind.Casino, value: 0 };
    estimateIsland(islMin);
    islMin.money = 100;
    const minArgs: number[] = [];
    const ctxMin = makeMockCtx(hako, islMin, (n) => {
      minArgs.push(n);
      return n === 150 ? 0 : n > 0 ? n - 1 : 0;
    });
    processEachHex(ctxMin, islMin, rpx, rpy);
    expect(minArgs).toContain(150);
    expect(islMin.money).toBe(50);

    // random(150) === 149 => +99
    const islMax = await createCleanIsland(hako, "CasinoMaxIsl");
    islMax.lands[2][2] = { kind: LandKind.Casino, value: 0 };
    estimateIsland(islMax);
    islMax.money = 100;
    const maxArgs: number[] = [];
    const ctxMax = makeMockCtx(hako, islMax, (n) => {
      maxArgs.push(n);
      return n === 150 ? 149 : n > 0 ? n - 1 : 0;
    });
    processEachHex(ctxMax, islMax, rpx, rpy);
    expect(maxArgs).toContain(150);
    expect(islMax.money).toBe(199);
  });

  it("applies -3 slum penalty whenever slumFlag !== 0 including School adjacency (Perl hako-turn.cgi:4935-4951)", async () => {
    const hako = new Hakojima();
    const { rpx, rpy } = makeAllPointArrays();

    const runSingleTown = async (
      name: string,
      townLv: number,
      neighbors: Array<{ dir: number; kind: LandKind; value: number }>,
    ) => {
      const isl = await createCleanIsland(hako, name);
      isl.money = 5000;
      isl.food = 5000;
      isl.weather = 2224;
      isl.lands[5][5] = { kind: LandKind.Town, value: townLv };
      for (const nb of neighbors) {
        const pos = stepHex(5, 5, nb.dir);
        isl.lands[pos.sx][pos.sy] = { kind: nb.kind, value: nb.value };
      }
      // random(n) returns n - 1 so growth equals localPop1 (for lv < 100) or localPop2 (for 100 <= lv < 130)
      const ctx = makeMockCtx(hako, isl, (n) => (n > 0 ? n - 1 : 0));
      processEachHex(ctx, isl, rpx, rpy);
      return isl.lands[5][5].value;
    };

    // 1. 学校もスラムも非近接: slumFlag === 0 => localPop1 = 10 => 50 + (10 - 1) + 1 = 60
    const noAdj = await runSingleTown("NoAdjIsl", 50, []);
    expect(noAdj).toBe(60);

    // 2. 学校非近接 + スラム近接: slumFlag === 1 !== 0 => localPop1 = 10 - 3 = 7 => 50 + (7 - 1) + 1 = 57
    const slumOnly = await runSingleTown("SlumOnlyIsl", 50, [
      { dir: 1, kind: LandKind.Slum, value: 50 },
    ]);
    expect(slumOnly).toBe(57);

    // 3. 学校近接のみ (スラムなし): slumFlag === -1 !== 0 => localPop1 = 10 + 2 - 3 = 9 => 50 + (9 - 1) + 1 = 59
    const schoolOnly = await runSingleTown("SchoolOnlyIsl", 50, [
      { dir: 1, kind: LandKind.School, value: 0 },
    ]);
    expect(schoolOnly).toBe(59);

    // 4. 学校 + スラム両方近接: slumFlag === -1 !== 0 (-3 は1回のみ) => localPop1 = 10 + 2 - 3 = 9 => 59
    const schoolAndSlum = await runSingleTown("SchoolAndSlumIsl", 50, [
      { dir: 1, kind: LandKind.Slum, value: 50 },
      { dir: 2, kind: LandKind.School, value: 0 },
    ]);
    expect(schoolAndSlum).toBe(59);

    // 5. 第2段階成長 (lv=110): 森1(+1) + 学校1(+2, slumFlag=-1 => -3) => localPop2 = 0 で成長しない
    const stage2Blocked = await runSingleTown("Stage2SchoolIsl", 110, [
      { dir: 1, kind: LandKind.Forest, value: 10 },
      { dir: 2, kind: LandKind.School, value: 0 },
    ]);
    expect(stage2Blocked).toBe(110);
  });
});

describe("qhako 5.54 parity (w3_02 giant terrain degeneration preserves nation)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("巨大地形4種の悪条件退化(growth.ts)およびペア崩壊退化(merge.ts)で既存nationを保持する (w3_02)", async () => {
    applyRuleset("qhako");
    const { maintainMegaAndHugeFacilities } = await import(
      "../../../src/core/turn/merge"
    );
    const hako = new Hakojima();
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    // 1) growth.ts による悪条件退化 (MegaFact / MegaFarm / Megacity / Megatower)
    const cases = [
      {
        src: LandKind.MegaFact,
        expectedKind: LandKind.Factory,
        expectedValue: 90,
      },
      {
        src: LandKind.MegaFarm,
        expectedKind: LandKind.Farm,
        expectedValue: 50,
      },
      {
        src: LandKind.Megacity,
        expectedKind: LandKind.Town,
        expectedValue: 190,
      },
      {
        src: LandKind.Megatower,
        expectedKind: LandKind.Tower,
        expectedValue: 190,
      },
    ];

    for (const tc of cases) {
      const isl = await createCleanIsland(hako, `MegaNation_${tc.src}`);
      isl.food = 0; // 食料不足で localPop1 < -1 を引き起こす
      isl.hospital = 0;
      isl.lands[4][4] = { kind: tc.src, value: 1, nation: 7 };
      // 周囲に汚染を置いて環境悪化させ、確実に退化条件を満たす
      isl.lands[4][3] = { kind: LandKind.Osen, value: 5 };
      isl.lands[5][4] = { kind: LandKind.Osen, value: 5 };
      isl.lands[3][4] = { kind: LandKind.Osen, value: 5 };

      const ctx = makeMockCtx(hako, isl, (n) => (n > 0 ? n - 1 : 0));
      processEachHex(ctx, isl, rpx, rpy);

      expect(isl.lands[4][4]).toEqual({
        kind: tc.expectedKind,
        value: tc.expectedValue,
        nation: 7,
      });
    }

    // 2) merge.ts によるペア崩壊退化でも nation が保持される
    const islPair = await createCleanIsland(hako, "MegaPairNation");
    islPair.lands[2][2] = { kind: LandKind.Megacity, value: 1, nation: 9 };
    islPair.lands[5][5] = { kind: LandKind.MegaFact, value: 1, nation: 10 };
    islPair.lands[8][8] = { kind: LandKind.MegaFarm, value: 1, nation: 11 };
    islPair.lands[10][10] = { kind: LandKind.Megatower, value: 1, nation: 12 };

    maintainMegaAndHugeFacilities(islPair);

    expect(islPair.lands[2][2]).toEqual({
      kind: LandKind.Town,
      value: 190,
      nation: 9,
    });
    expect(islPair.lands[5][5]).toEqual({
      kind: LandKind.Factory,
      value: 90,
      nation: 10,
    });
    expect(islPair.lands[8][8]).toEqual({
      kind: LandKind.Farm,
      value: 50,
      nation: 11,
    });
    expect(islPair.lands[10][10]).toEqual({
      kind: LandKind.Tower,
      value: 190,
      nation: 12,
    });
  });

  it("sanitizes out-of-range terrain kinds and values in doEachHex (Perl hako-turn.cgi:5436-5472)", async () => {
    applyRuleset("qhako", { disFire: 0 });
    const hako = new Hakojima();
    const isl = await createCleanIsland(hako, "SanitizeIsl");
    isl.money = 10000;
    isl.food = 10000;
    isl.weather = 1114;

    // 1. ありえない地形種別 (> 51 で船系以外、負値) -> 荒地(Waste, 0)
    isl.lands[0][0] = { kind: 60 as LandKind, value: 123 };
    isl.lands[0][1] = { kind: -1 as LandKind, value: 50 };

    // 2. Monster / Haribote: value > 4000 -> 荒地(Waste, 0)、4000以下は保持
    isl.lands[1][0] = { kind: LandKind.Monster, value: 4001 };
    isl.lands[1][1] = { kind: LandKind.Haribote, value: 4001 };
    isl.lands[1][2] = { kind: LandKind.Haribote, value: 4000 };

    // 3. Base / Sbase: value > 250 -> 250
    isl.lands[2][0] = { kind: LandKind.Base, value: 300 };
    isl.lands[2][1] = { kind: LandKind.Sbase, value: 999 };
    isl.lands[2][2] = { kind: LandKind.Base, value: 250 };

    // 4. 一般地形: value > 200 -> 200, 負値 -> 0
    isl.lands[3][0] = { kind: LandKind.Farm, value: 250 };
    isl.lands[3][1] = { kind: LandKind.Factory, value: 500 };
    isl.lands[3][2] = { kind: LandKind.Tower, value: 205 };
    isl.lands[3][3] = { kind: LandKind.Farm, value: -10 };

    // 5. Town: 異常値 (> 200) は 2マス合体判定用 preClampValue を保持した上で 200 へクランプされる
    isl.lands[4][0] = { kind: LandKind.Town, value: 250 };
    isl.lands[4][1] = { kind: LandKind.Town, value: 202 };

    // 6. 除外対象: Warp (>200), 船系 (>100), KInora (41) は上限クランプされない
    isl.lands[5][0] = { kind: LandKind.Warp, value: 1234 };
    isl.lands[5][1] = { kind: LandKind.Pirate, value: 11005 };
    isl.lands[5][2] = { kind: LandKind.KInora, value: 51000 };

    const { rpx, rpy } = makeAllPointArrays();
    // ランダム発火を抑制（火災・公害・スラム化・商業都市発展等）
    const ctx = makeMockCtx(hako, isl, (n) => (n > 0 ? n - 1 : 0));
    processEachHex(ctx, isl, rpx, rpy);

    expect(isl.lands[0][0]).toEqual({ kind: LandKind.Waste, value: 0 });
    expect(isl.lands[0][1]).toEqual({ kind: LandKind.Waste, value: 0 });

    expect(isl.lands[1][0]).toEqual({ kind: LandKind.Waste, value: 0 });
    expect(isl.lands[1][1]).toEqual({ kind: LandKind.Waste, value: 0 });
    expect(isl.lands[1][2]).toEqual({ kind: LandKind.Haribote, value: 4000 });

    expect(isl.lands[2][0]).toEqual({ kind: LandKind.Base, value: 250 });
    expect(isl.lands[2][1]).toEqual({ kind: LandKind.Sbase, value: 250 });
    expect(isl.lands[2][2]).toEqual({ kind: LandKind.Base, value: 250 });

    expect(isl.lands[3][0]).toEqual({ kind: LandKind.Farm, value: 200 });
    expect(isl.lands[3][1]).toEqual({ kind: LandKind.Factory, value: 200 });
    expect(isl.lands[3][2]).toEqual({ kind: LandKind.Tower, value: 200 });
    expect(isl.lands[3][3]).toEqual({ kind: LandKind.Farm, value: 0 });

    expect(isl.lands[4][0]).toEqual({ kind: LandKind.Town, value: 200 });
    expect(isl.lands[4][1]).toEqual({ kind: LandKind.Town, value: 200 });

    expect(isl.lands[5][0]).toEqual({ kind: LandKind.Warp, value: 1234 });
    expect(isl.lands[5][1]).toEqual({ kind: LandKind.Pirate, value: 11005 });
    expect(isl.lands[5][2]).toEqual({ kind: LandKind.KInora, value: 51000 });
  });
});

describe("qhako 5.54 parity (H07: Sea+kind2 undersea city/farm fire, kaitei seaRate, and excess Sea Inora)", () => {
  beforeEach(() => {
    applyRuleset("qhako", {
      disFire: 1000,
      disKLimit: 50,
      disPollution: 0,
      disCrime: 0,
      disAkasio: 0,
      disTinka: 0,
      disMonsterU: 1,
      disMonsBorder1: 100,
    });
  });

  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("applies undersea fire rules (100-oku extinguish, SMonument immunity, Sea(0) burn with kind2 clear) to Sea+kind2 Town/Farm (Perl hako-turn.cgi:5669-5733)", async () => {
    const hako = new Hakojima();
    const isl = await createCleanIsland(hako, "UnderseaFireIsl");
    isl.money = 1000;
    isl.weather = 1114;

    // 1. 海底都市 (2,2): 隣に森があっても防火されず焼失 -> Sea(0), kind2/value2 クリア、ログは Oil(>=35)
    isl.lands[2][2] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 50,
    };
    isl.lands[2][3] = { kind: LandKind.Forest, value: 100 };

    // 2. 海底農場 (5,5): 隣に海底記念碑があれば防火され残存
    isl.lands[5][5] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 10,
    };
    const adjSmon = stepHex(5, 5, 1);
    isl.lands[adjSmon.sx][adjSmon.sy] = { kind: LandKind.SMonument, value: 0 };

    // 3. 海底都市 (9,9): 周囲2hexに海底消防署 (Oil,7) があれば消火費100億で消火され残存
    isl.lands[9][9] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 60,
    };
    const adjUFire = stepHex(9, 9, 1);
    isl.lands[adjUFire.sx][adjUFire.sy] = { kind: LandKind.Oil, value: 7 };

    const events: Array<Record<string, unknown>> = [];
    const ctx: TurnContext = {
      ...makeMockCtx(hako, isl, () => 0),
      logEvent: (ev) => {
        events.push(ev as unknown as Record<string, unknown>);
      },
    };

    triggerHexFire(ctx, isl, 2, 2, true);
    expect(isl.lands[2][2]).toEqual({ kind: LandKind.Sea, value: 0 });
    expect(
      events.some(
        (e) =>
          e.kind === "disaster.fire" &&
          e.landKind === LandKind.Oil &&
          Number(e.landValue) >= 35,
      ),
    ).toBe(true);

    triggerHexFire(ctx, isl, 5, 5, true);
    expect(isl.lands[5][5].kind2).toBe(LandKind.Farm);

    triggerHexFire(ctx, isl, 9, 9, true);
    expect(isl.lands[9][9].kind2).toBe(LandKind.Town);
    expect(isl.money).toBe(900);
    expect(
      events.some(
        (e) =>
          e.kind === "qhako.event" &&
          e.eventKey === "fireExtinguish" &&
          e.landKind === LandKind.Oil,
      ),
    ).toBe(true);
  });

  it("counts Sea+kind2 undersea cities/farms in kaitei seaRate and spawns excess Sea Inora while preventing Umetate/Balloon overwrite when <= disKLimit (Perl hako-turn.cgi:5637, 9631-9688)", async () => {
    const hako = new Hakojima();
    const isl = await createCleanIsland(hako, "UnderseaKaiteiIsl");
    isl.money = 10000;
    isl.food = 10000;
    isl.pop = 1000;
    isl.weather = 1114;

    const size = settings.islandSize;
    const total = size * size;
    // 1. 海底都市・海底農場を全体の60%以上配置 -> computeIslandMetrics().seaRate > 50
    let placed = 0;
    const targetCount = Math.ceil(total * 0.65);
    for (let x = 0; x < size && placed < targetCount; x++) {
      for (let y = 0; y < size && placed < targetCount; y++) {
        isl.lands[x][y] = {
          kind: LandKind.Sea,
          value: 0,
          kind2: placed % 2 === 0 ? LandKind.Town : LandKind.Farm,
          value2: placed % 2 === 0 ? 50 : 15,
        };
        placed++;
      }
    }

    const metrics = computeIslandMetrics(isl);
    expect(metrics.seaRate).toBeGreaterThan(50);

    const { rpx, rpy } = makeAllPointArrays();
    const events: Array<Record<string, unknown>> = [];
    const ctx: TurnContext = {
      ...makeMockCtx(hako, isl, () => 0),
      logEvent: (ev) => {
        events.push(ev as unknown as Record<string, unknown>);
      },
    };
    processQhakoDisastersAndEvents(ctx, isl, rpx, rpy);

    // 海底過剰により Sea+kind2 マスからシーいのら (kind=9) が出現し、ログは Oil 相当
    const seaInoraCells = isl.lands
      .flat()
      .filter(
        (c) => c.kind === LandKind.Monster && monsterSpec(c.value).kind === 9,
      );
    expect(seaInoraCells.length).toBeGreaterThan(0);
    expect(
      events.some(
        (e) =>
          e.kind === "disaster.monsterAppear" &&
          e.monsterKind === 9 &&
          e.landKind === LandKind.Oil,
      ),
    ).toBe(true);

    // 2. seaRate <= disKLimit のときは Sea+kind2 マスが埋立いのら (kind=16) で上書きされない
    const islLow = await createCleanIsland(hako, "UnderseaLowRateIsl");
    islLow.pop = 1000;
    islLow.weather = 1114;
    islLow.lands[3][3] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 50,
    };
    expect(computeIslandMetrics(islLow).seaRate).toBeLessThanOrEqual(50);
    const ctxLow = makeMockCtx(hako, islLow, () => 0);
    processQhakoDisastersAndEvents(ctxLow, islLow, rpx, rpy);
    expect(islLow.lands[3][3].kind).toBe(LandKind.Sea);
    expect(islLow.lands[3][3].kind2).toBe(LandKind.Town);
  });
});

describe("qhako 5.54 parity (H10: underground synthetic oil factory excluded from income factory/port boost/weapon/factoryProducesMoney)", () => {
  beforeEach(() => {
    applyRuleset("qhako");
  });

  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("does not double-count HugOil into port boost, weapon production, or factory-to-money conversion after estimateIsland (Perl hako-turn.cgi:677-717, 9550-9568)", async () => {
    const hako = new Hakojima();
    const isl = await createCleanIsland(hako, "UgOilNoDoubleIsl");
    isl.lands[0][0] = { kind: LandKind.Bigcity, value: 0 }; // pop 1000
    isl.lands[0][1] = { kind: LandKind.Bigcity, value: 0 }; // pop 1000
    isl.lands[0][2] = { kind: LandKind.Bigcity, value: 0 }; // pop 1000 -> pop 3000
    isl.lands[1][0] = { kind: LandKind.Factory, value: 10 }; // 通常工場 10
    isl.lands[1][1] = { kind: LandKind.Port, value: 30 }; // 港 30
    isl.lands[1][2] = { kind: LandKind.Tower, value: 150 }; // 商業 150
    isl.lands[2][2] = { kind: LandKind.Dokan, value: 0 };
    isl.underground.push({
      x: 2,
      y: 2,
      grid: [
        [
          { kind: 0, value: 0 },
          { kind: 8, value: 30 }, // 地下合成石油工場 30 -> oilFactory = 10
          { kind: 3, value: 0 },
        ],
        [
          { kind: 1, value: 0 },
          { kind: 2, value: 0 },
          { kind: 2, value: 0 },
        ],
        [
          { kind: 0, value: 0 },
          { kind: 3, value: 0 },
          { kind: 3, value: 0 },
        ],
      ],
    });
    isl.ore = 100;
    isl.oil = 100;
    isl.weapon = 0;
    isl.money = 0;
    isl.food = 10000;
    isl.orderFlags = 0;

    // estimateIsland (estimateE 相当) では island.factory = 10 + 30 = 40
    estimateIsland(isl);
    expect(isl.factory).toBe(40);

    // applyQhakoIncome では通常工場 baseFactory = 10 のみを使用
    // 港底上げ: 10 + min(10, 30) = 20（二重計上なら 40 + 30 = 70 になってしまう）
    // 合成石油: oilFactory = 10 (ore -10, oil +10)
    // 兵器生産: min(20, 90, 110) = 20 (ore -20, oil -20, weapon +20)
    // towerD: (10 + 30 + 30) * 2 = 140 < 150 -> 1001 + 150 - 10 - 30 = 1111
    const meta = applyQhakoIncome(isl, () => 500);
    expect(meta.ugOilProcessedInEconomy).toBe(true);
    expect(isl.weapon).toBe(20);
    expect(isl.ore).toBe(70); // 100 - 10 - 20
    expect(isl.oil).toBe(90); // 100 + 10 - 20
    expect(meta.towerD).toBe(1111);

    // 工場資金振替 (ORDER_FLAG_FACTORY_MONEY = 128) でも baseFactory 分 (+20) のみ tower へ加算される
    const islMoney = await createCleanIsland(hako, "UgOilMoneyIsl");
    islMoney.lands[0][0] = { kind: LandKind.Bigcity, value: 0 };
    islMoney.lands[0][1] = { kind: LandKind.Bigcity, value: 0 };
    islMoney.lands[0][2] = { kind: LandKind.Bigcity, value: 0 }; // pop = 3000
    islMoney.lands[1][0] = { kind: LandKind.Factory, value: 10 };
    islMoney.lands[1][1] = { kind: LandKind.Port, value: 30 };
    islMoney.lands[1][2] = { kind: LandKind.Tower, value: 10 };
    islMoney.lands[2][2] = { kind: LandKind.Dokan, value: 0 };
    islMoney.underground.push({
      x: 2,
      y: 2,
      grid: [[{ kind: 8, value: 30 }]],
    });
    islMoney.ore = 100;
    islMoney.oil = 100;
    islMoney.weapon = 0;
    islMoney.money = 0;
    islMoney.food = 10000;
    islMoney.orderFlags = 128; // ORDER_FLAG_FACTORY_MONEY

    estimateIsland(islMoney);
    expect(islMoney.factory).toBe(40);
    applyQhakoIncome(islMoney, () => 500);
    // tower = 10 + (10 + min(10, 30)) = 30（二重計上なら 10 + 70 = 80）
    // remainingPop = 3000 - 300(合成石油) = 2700 -> min(floor(2700/10), 30) = 30
    expect(islMoney.weapon).toBe(0);
    expect(islMoney.money).toBe(30);
  });

  it("excludes HugOil in turnMain income (estimateS) while preserving HugOil in end-of-turn island.factory (estimateE)", async () => {
    applyRuleset("qhako", {
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      disFalldown: 0,
      disPollution: 0,
      disCrime: 0,
      disAkasio: 0,
      disTinka: 0,
      disMonsterU: 0,
      disPirate: 0,
      disVGHarvest: 0,
      disGHarvest: 0,
      disBHarvest: 0,
    });
    const hako = new Hakojima();
    const isl = await createCleanIsland(hako, "UgOilTurnMainIsl");
    isl.lands[0][0] = { kind: LandKind.Bigcity, value: 0 };
    isl.lands[0][1] = { kind: LandKind.Bigcity, value: 0 };
    isl.lands[0][2] = { kind: LandKind.Bigcity, value: 0 };
    isl.lands[1][0] = { kind: LandKind.Factory, value: 10 };
    isl.lands[1][1] = { kind: LandKind.Port, value: 30 };
    isl.lands[2][2] = { kind: LandKind.Dokan, value: 0 };
    isl.underground.push({
      x: 2,
      y: 2,
      grid: [
        [
          { kind: 0, value: 0 },
          { kind: 8, value: 30 },
          { kind: 3, value: 0 },
        ],
        [
          { kind: 1, value: 0 },
          { kind: 2, value: 0 },
          { kind: 2, value: 0 },
        ],
        [
          { kind: 0, value: 0 },
          { kind: 3, value: 0 },
          { kind: 3, value: 0 },
        ],
      ],
    });
    isl.ore = 100;
    isl.oil = 100;
    isl.weapon = 0;
    isl.food = 10000;
    isl.money = 1000;
    isl.orderFlags = 0;
    isl.commands[0] = {
      kind: coms.coms.donothing.id,
      target: isl.id,
      x: 0,
      y: 0,
      arg: 0,
    };

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    // 収入フェーズの兵器生産は baseFactory=10 + port底上げ10 = 20 のみ
    expect(isl.weapon).toBe(20);
    // ターン終了時の estimateE 集計では地下合成石油工場(30)を含む 40 が残る
    expect(isl.factory).toBe(40);
  });
});
