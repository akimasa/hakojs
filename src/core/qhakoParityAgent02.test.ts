import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseLogEvent } from "../i18n";
import coms from "./coms";
import Hakojima from "./Hakojima";
import { stepHex } from "./hex";
import type * as Island from "./Island";
import { createNewIsland } from "./islandActions";
import { lands as LandKind } from "./lands";
import { parsePrize } from "./prize";
import { getIsland } from "./queries";
import settings, { applyRuleset, resetSettingsToDefaults } from "./settings";
import { createIslandMemo, type TurnContext } from "./turn/context";
import {
  applyQhakoIncome,
  capAndConvertResources,
  ORDER_FLAG_FIRE_AUTO_RECOVER,
  ORDER_FLAG_OIL_MONEY,
} from "./turn/economy";
import { checkAndAdvanceTurn } from "./turn/engine";
import { processEachHex } from "./turn/growth";
import {
  calcMegaMergeDenom,
  checkMegaAround,
  maintainFujiAround,
  maintainMegaAndHugeFacilities,
  mergeGiantFacilities,
} from "./turn/merge";
import { processUndergroundEconomy } from "./turn/underground";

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
  isl.weather = 2224; // 曇り (weatherFactor = 1.0, whp = 4)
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

    it("applies Perl Seisei (10=copper, 30=gold, else=coal), cactus (Flower=13), Fuji event+2, and Trump flags", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "ValIsl");
      isl.pop = 2000;
      isl.lands[1][1] = { kind: LandKind.Seisei, value: 30 }; // 金: +40億, +3鉱石
      isl.lands[1][2] = { kind: LandKind.Seisei, value: 10 }; // 銅: +20億, +2鉱石
      isl.lands[1][3] = { kind: LandKind.Seisei, value: 0 }; // 石炭: +0億, +1鉱石
      isl.lands[2][1] = { kind: LandKind.Flower, value: 13 }; // サボテン: +12億
      isl.lands[3][3] = { kind: LandKind.Fuji, value: 0 };
      isl.lands[3][4] = { kind: LandKind.Fuji, value: 1 };
      isl.lands[4][3] = { kind: LandKind.Fuji, value: 2 };
      isl.lands[5][5] = { kind: LandKind.Trump, value: 7 };
      isl.lands[5][6] = { kind: LandKind.Trump, value: 14 };
      isl.money = 0;

      const meta = applyQhakoIncome(isl, () => 0);
      expect(isl.ore).toBe(6); // 3 + 2 + 1
      expect(meta.fujiEventBonus).toBe(6); // 3マス × 2
      expect(meta.trumpFlags[7]).toBe(true);
      expect(meta.trumpFlags[14]).toBe(true);
      expect(meta.trumpFlags[1]).toBe(false);
    });
  });

  describe("growth.ts", () => {
    it("runs 3-stage pop growth, surrounding 1-hex modifiers, giant degradation, and undersea city upkeep/reversion", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "GrowIsl");
      isl.money = 5000;
      isl.food = 5000;
      isl.weather = 2224;

      // 周囲1hexに森・学校を配置した都市(110)が第2段階成長する
      isl.lands[5][5] = { kind: LandKind.Town, value: 110 };
      const n1 = stepHex(5, 5, 1);
      const n2 = stepHex(5, 5, 2);
      isl.lands[n1.sx][n1.sy] = { kind: LandKind.Forest, value: 10 };
      isl.lands[n2.sx][n2.sy] = { kind: LandKind.School, value: 0 };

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

    it("handles facility upkeep/collapse, S-Fire 1% evolution, MAX Tower<->Tcity, and suppresses oilIncome log in crude oil mode", async () => {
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
      // 原油産出モードで growth.oilIncome が誤出力されないこと
      expect(
        hako.logData
          .getLog()
          .some((l) => parseLogEvent(l.log)?.kind === "growth.oilIncome"),
      ).toBe(false);

      // 資金モードでは growth.oilIncome が出力されること
      isl2.orderFlags = ORDER_FLAG_OIL_MONEY;
      hako.logData.beginTurn();
      processEachHex(ctx2, isl2, rpx, rpy);
      hako.logData.flushTurn();
      expect(
        hako.logData
          .getLog()
          .some((l) => parseLogEvent(l.log)?.kind === "growth.oilIncome"),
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
      // 孤立消防署 -> 焼失して fireStation + prepare2 の2命令が挿入される
      isl.lands[12][12] = { kind: LandKind.Fire, value: 5 };

      const { rpx, rpy } = makeAllPointArrays();
      hako.logData.beginTurn();
      const ctx = makeMockCtx(hako, isl, (n) => (n === 1000 ? 0 : n - 1));
      processEachHex(ctx, isl, rpx, rpy);
      hako.logData.flushTurn();

      expect(isl.lands[5][5].kind).toBe(LandKind.Town);
      expect(isl.lands[12][12].kind).toBe(LandKind.Waste);
      expect(isl.commands[0]?.kind).toBe(coms.coms.fireStation.id);
      expect(isl.commands[1]?.kind).toBe(coms.coms.prepare2.id);
    });
  });

  describe("merge.ts", () => {
    it("calculates Perl merge denominator, forms 2-cell pairs and 7-cell Hugecity, and collapses broken pairs/Fuji", async () => {
      const hako = new Hakojima();
      const isl = await createCleanIsland(hako, "MergePerlIsl");
      isl.evil = 10;
      isl.rankPoint = 600;
      isl.vprizes[0] = 1;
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
        islHuge.lands[p.sx][p.sy] = { kind: aroundKinds[d - 1], value: 100 };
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
});
