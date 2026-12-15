import { afterEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import { estimateIsland, stepHex } from "../../../src/core/hex";
import { lands as LandKind } from "../../../src/core/Island";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  randomPointArray,
  type TurnContext,
} from "../../../src/core/turn/context";
import { processIslandDisastersAndPrizes } from "../../../src/core/turn/disasters";
import { ORDER_FLAG_STOP_OIL } from "../../../src/core/turn/economy";
import { turnMain } from "../../../src/core/turn/engine";
import {
  executeQhakoMissileUnified,
  setSss1Active,
} from "../../../src/core/turn/missile";
import {
  consumeIslandRefugeeAchive,
  setIslandRefugeeAchive,
} from "../../../src/core/turn/qhakoEvents";
import { processUndergroundEconomy } from "../../../src/core/turn/underground";
import { parseLogEvent } from "../../../src/i18n";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

function safeRandom(n: number): number {
  return n > 0 ? n - 1 : 0;
}

function makeCtx(
  hako: Hakojima,
  random: (n: number) => number,
  warMode = false,
): TurnContext {
  const islandMemo: TurnContext["islandMemo"] = {};
  for (const isl of hako.islands) {
    islandMemo[isl.id] = createIslandMemo();
  }
  return {
    hako,
    turn: hako.islandTurn,
    warMode,
    logData: hako.logData,
    islandMemo,
    oceanMap: hako.oceanMap,
    spaceMap: hako.spaceMap,
    getAllIslands: () => hako.islands,
    getIsland: (id: number) => hako.islands.find((i) => i.id === id),
    random,
    logEvent: (event, id, targetId = 0, mode = "public") => {
      hako.logData.pushEvent(event, hako.islandTurn, id, targetId, mode);
    },
    logPrize: () => {},
    pushHistoryEvent: () => {},
    enqueueDelayedCommand: (cmd) => {
      hako.delayedCommands.push({
        id: hako.delayedCommands.length + 1,
        ...cmd,
      });
    },
  };
}

describe("hako_turn_audit High priority fixes (Batches A-D)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("[C21-01] does not double-count refugee achive between WeakMap store and island.achive", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "RefugeeAtk", "pass");
    const idB = await mustCreateIsland(hako, "RefugeeDef", "pass");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    islA.lands = makeEmptyLands();
    islB.lands = makeEmptyLands();
    islA.money = 50000;
    islA.weapon = 100;
    islA.turnsu = 100;
    islB.turnsu = 100;
    islB.evil = 100;

    // 攻撃側の基地 + 受け入れ先となる空き町 (100 -> 上限200で最大100人受入)
    islA.lands[2][2] = { kind: LandKind.Base, value: 0 };
    islA.lands[4][4] = { kind: LandKind.Town, value: 100 };
    // 防御側に人口100の町 -> PP弾直撃で残人口0・boat=100 (非戦争時 /2 = 50人到着 -> achive=50)
    islB.lands[5][5] = { kind: LandKind.Town, value: 100 };
    estimateIsland(islA);
    estimateIsland(islB);

    const ctx = makeCtx(hako, () => 0);
    const { rpx, rpy } = randomPointArray();
    executeQhakoMissileUnified(
      ctx,
      islA,
      coms.coms.missilePP.id,
      idB,
      5,
      5,
      1,
      coms.coms.missilePP.cost,
      rpx,
      rpy,
    );

    // 到着難民は 50 であり、consumeIslandRefugeeAchive で 2 倍 (100) にならないこと
    expect((islA as typeof islA & { achive?: number }).achive).toBe(50);
    expect(consumeIslandRefugeeAchive(islA, hako)).toBe(50);
    expect(consumeIslandRefugeeAchive(islA, hako)).toBe(0);

    // 直接 setIslandRefugeeAchive した場合も二重計上されないこと
    setIslandRefugeeAchive(islA, 80, hako);
    expect((islA as typeof islA & { achive?: number }).achive).toBe(80);
    expect(consumeIslandRefugeeAchive(islA, hako)).toBe(80);
  });

  it("[C20-02][C13-01] counts Bigcity/Megacity/Hugecity/Tcity and underground cities in isKaiteiPopDominant", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idBig = await mustCreateIsland(hako, "BigcityLand", "pass");
    const islBig = mustGetIsland(hako, idBig);
    islBig.lands = makeEmptyLands();
    islBig.food = 10000;
    islBig.money = 10000;
    // 大都市 (value=0, 実人口1000) > 海底都市 (100) -> kaiteipop=false で森/基地へフォールバック出現しない
    islBig.lands[3][3] = { kind: LandKind.Bigcity, value: 0 };
    islBig.lands[4][4] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 100,
    };
    islBig.lands[6][6] = { kind: LandKind.Forest, value: 10 };
    islBig.lands[6][7] = { kind: LandKind.Base, value: 0 };
    estimateIsland(islBig);

    const { rpx, rpy } = randomPointArray();
    const ctxBig = makeCtx(hako, () => 0);
    processIslandDisastersAndPrizes(
      ctxBig,
      islBig,
      rpx,
      rpy,
      { kind: 3, x: 0, y: 0 },
      true,
      true,
    );
    expect(islBig.lands[6][6].kind).toBe(LandKind.Forest);
    expect(islBig.lands[6][7].kind).toBe(LandKind.Base);

    // 地下都市 (600) > 海底都市 (500), 合計人口 1100 >= 1000 -> 同様にフォールバック出現しない
    const idUg = await mustCreateIsland(hako, "UgCityLand", "pass");
    const islUg = mustGetIsland(hako, idUg);
    islUg.lands = makeEmptyLands();
    islUg.food = 10000;
    islUg.money = 10000;
    islUg.lands[2][2] = { kind: LandKind.Dokan, value: 0 };
    islUg.underground.push({
      x: 2,
      y: 2,
      grid: [
        [
          { kind: 0, value: 0 },
          { kind: 4, value: 100 },
          { kind: 4, value: 100 },
        ],
        [
          { kind: 1, value: 0 },
          { kind: 4, value: 100 },
          { kind: 4, value: 100 },
        ],
        [
          { kind: 0, value: 0 },
          { kind: 4, value: 100 },
          { kind: 4, value: 100 },
        ],
      ],
    });
    islUg.lands[4][4] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 500,
    };
    islUg.lands[6][6] = { kind: LandKind.Forest, value: 10 };
    estimateIsland(islUg);

    const ctxUg = makeCtx(hako, () => 0);
    processIslandDisastersAndPrizes(
      ctxUg,
      islUg,
      rpx,
      rpy,
      { kind: 3, x: 0, y: 0 },
      true,
      true,
    );
    expect(islUg.lands[6][6].kind).toBe(LandKind.Forest);

    // 対照: 海底都市 (700) > 地下都市 (600) なら kaiteipop=true で森へフォールバック出現する
    islUg.lands[4][4].value2 = 700;
    estimateIsland(islUg);
    const ctxSeaWin = makeCtx(hako, () => 0);
    processIslandDisastersAndPrizes(
      ctxSeaWin,
      islUg,
      rpx,
      rpy,
      { kind: 3, x: 0, y: 0 },
      true,
      true,
    );
    expect(islUg.lands[6][6].kind).toBe(LandKind.Monster);
  });

  it("[C06-01] handles RM/SRM/PP/LD missiles correctly against undersea city and undersea farm (Sea + kind2)", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SeaMsAtk", "pass");
    const idB = await mustCreateIsland(hako, "SeaMsDef", "pass");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    islA.lands = makeEmptyLands();
    islB.lands = makeEmptyLands();
    islA.money = 100000;
    islA.weapon = 200;
    islA.turnsu = 100;
    islB.turnsu = 100;
    islB.evil = 100;

    islA.lands[2][2] = { kind: LandKind.Base, value: 0 };
    islA.lands[3][3] = { kind: LandKind.Plains, value: 0 };
    islB.lands[5][5] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 80,
    };
    islB.lands[5][6] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 20,
    };
    islB.lands[5][7] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 60,
    };
    islB.lands[5][8] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 15,
    };
    islB.lands[1][1] = { kind: LandKind.Town, value: 100 };
    estimateIsland(islA);
    estimateIsland(islB);

    const { rpx, rpy } = randomPointArray();
    const ctx = makeCtx(hako, () => 0);

    // 1) 埋立弾 (RM) は海底都市・海底農場を浅瀬化せず無効化 (温存)
    executeQhakoMissileUnified(
      ctx,
      islA,
      coms.coms.missileRM.id,
      idB,
      5,
      5,
      1,
      coms.coms.missileRM.cost,
      rpx,
      rpy,
    );
    expect(islB.lands[5][5]).toMatchObject({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 80,
    });

    executeQhakoMissileUnified(
      ctx,
      islA,
      coms.coms.missileRM.id,
      idB,
      5,
      6,
      1,
      coms.coms.missileRM.cost,
      rpx,
      rpy,
    );
    expect(islB.lands[5][6]).toMatchObject({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 20,
    });

    // 2) PP弾が海底都市(80)へ命中 -> 深海化 (kind2消去)、経験値 +floor(80/20)=+4、難民なし
    const expBeforeCity = islA.lands[2][2].value;
    executeQhakoMissileUnified(
      ctx,
      islA,
      coms.coms.missilePP.id,
      idB,
      5,
      5,
      1,
      coms.coms.missilePP.cost,
      rpx,
      rpy,
    );
    expect(islB.lands[5][5].kind).toBe(LandKind.Sea);
    expect(islB.lands[5][5].value).toBe(0);
    expect(islB.lands[5][5].kind2).toBeUndefined();
    expect(islA.lands[2][2].value).toBe(expBeforeCity + 4);
    expect(islA.lands[3][3].kind).toBe(LandKind.Plains);

    // 3) PP弾が海底農場(20)へ命中 -> 深海化 (kind2消去)、経験値 +floor(20/5)=+4
    const expBeforeFarm = islA.lands[2][2].value;
    executeQhakoMissileUnified(
      ctx,
      islA,
      coms.coms.missilePP.id,
      idB,
      5,
      6,
      1,
      coms.coms.missilePP.cost,
      rpx,
      rpy,
    );
    expect(islB.lands[5][6].kind).toBe(LandKind.Sea);
    expect(islB.lands[5][6].value).toBe(0);
    expect(islB.lands[5][6].kind2).toBeUndefined();
    expect(islA.lands[2][2].value).toBe(expBeforeFarm + 4);

    // 4) LD弾が海底都市(60)へ命中 -> 深海化 (kind2消去)、area 非減算
    const areaBeforeLd = islB.area;
    executeQhakoMissileUnified(
      ctx,
      islA,
      coms.coms.missileLD.id,
      idB,
      5,
      7,
      1,
      coms.coms.missileLD.cost,
      rpx,
      rpy,
    );
    expect(islB.lands[5][7].kind).toBe(LandKind.Sea);
    expect(islB.lands[5][7].value).toBe(0);
    expect(islB.lands[5][7].kind2).toBeUndefined();
    expect(islB.area).toBe(areaBeforeLd);

    // 5) 戦争用埋立弾 (SRM) が海底農場(15)へ命中 -> 浅瀬化 (Sea(1))・kind2消去
    executeQhakoMissileUnified(
      ctx,
      islA,
      coms.coms.missileSRM.id,
      idB,
      5,
      8,
      1,
      coms.coms.missileSRM.cost,
      rpx,
      rpy,
    );
    expect(islB.lands[5][8].kind).toBe(LandKind.Sea);
    expect(islB.lands[5][8].value).toBe(1);
    expect(islB.lands[5][8].kind2).toBeUndefined();

    // 命中ログに Oil(80) / Oil(20) として海底施設種別が出力されていること
    const hitEvents = hako.logData
      .getLog()
      .map((entry) => parseLogEvent(entry.log))
      .filter((ev) => ev?.kind === "missile.hit");
    expect(
      hitEvents.some(
        (ev) =>
          ev?.kind === "missile.hit" &&
          ev.landKind === LandKind.Oil &&
          ev.landValue === 80,
      ),
    ).toBe(true);
    expect(
      hitEvents.some(
        (ev) =>
          ev?.kind === "missile.hit" &&
          ev.landKind === LandKind.Oil &&
          ev.landValue === 20,
      ),
    ).toBe(true);
  });

  it("[C20-03] removes underground synthetic oil fallback and runs processUndergroundEconomy after disasters", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "UgAfterDis", "pass");
    const isl = mustGetIsland(hako, id);

    isl.lands = makeEmptyLands();
    isl.money = 10000;
    isl.food = 10000;
    isl.ore = 50;
    isl.oil = 0;
    isl.weather = 4445;
    isl.orderFlags = ORDER_FLAG_STOP_OIL;
    isl.lands[2][2] = { kind: LandKind.Bigcity, value: 0 };
    isl.lands[5][5] = { kind: LandKind.Dokan, value: 0 };
    isl.underground.push({
      x: 5,
      y: 5,
      grid: [
        [
          { kind: 0, value: 0 },
          { kind: 4, value: 20 },
          { kind: 8, value: 30 },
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
    estimateIsland(isl);

    // 1) processUndergroundEconomy 単体では地下合成石油を一切稼働させない
    const ctx = makeCtx(hako, (n) => (n === 10 ? 5 : safeRandom(n)));
    processUndergroundEconomy(ctx, isl);
    expect(isl.ore).toBe(50);
    expect(isl.oil).toBe(0);
    expect(isl.underground[0].grid[0][1].value).toBe(25);

    // 2) turnMain 中に強制噴火 (kind=8) で土管 (5,5) が破壊された場合、
    //    災害後に processUndergroundEconomy が走るため地下都市は成長せず出口座標が (-1, -1) クリアされる
    isl.underground[0].grid[0][1].value = 25;
    hako.community.punishQueue = [
      { islandId: id, kind: 8, x: 5, y: 5, turn: hako.islandTurn + 1 },
    ];
    turnMain(hako, {
      random: (n) => (n === 10 ? 7 : safeRandom(n)),
    });
    expect(isl.lands[5][5].kind).toBe(LandKind.Mountain);
    expect(isl.underground[0].x).toBe(-1);
    expect(isl.underground[0].y).toBe(-1);
    expect(isl.underground[0].grid[0][1].value).toBe(25);
    expect(isl.ore).toBe(50);
    expect(isl.oil).toBe(0);
  });

  it("[C20-01][C19-01] collapses damaged Megacity and Fuji at end-of-turn estimateE after disasters", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "MegaCollapse", "pass");
    const isl = mustGetIsland(hako, id);

    isl.lands = makeEmptyLands();
    isl.money = 10000;
    isl.food = 10000;
    isl.weather = 4445;

    // 巨大都市ペア (4,4) <-> dir=1 の相方
    const partner = stepHex(4, 4, 1);
    isl.lands[4][4] = { kind: LandKind.Megacity, value: 1 };
    isl.lands[partner.sx][partner.sy] = { kind: LandKind.Megacity, value: 4 };

    // 富士山 (10,10 頂上 + 方向3,4裾野)
    const foot1 = stepHex(10, 10, 3);
    const foot2 = stepHex(10, 10, 4);
    isl.lands[10][10] = { kind: LandKind.Fuji, value: 0 };
    isl.lands[foot1.sx][foot1.sy] = { kind: LandKind.Fuji, value: 1 };
    isl.lands[foot2.sx][foot2.sy] = { kind: LandKind.Fuji, value: 2 };
    // 死滅防止用の町
    isl.lands[1][1] = { kind: LandKind.Town, value: 100 };
    estimateIsland(isl);

    // 強制隕石 (kind=7) で partner 座標1マスのみ破壊 -> ターン終了時 estimateE で (4,4) が即 Town(190) へ崩壊
    let coordStep = 0;
    const meteoToPartnerRandom = (n: number): number => {
      if (n === settings.islandSize) {
        const val = coordStep % 2 === 0 ? partner.sx : partner.sy;
        coordStep++;
        return val;
      }
      return safeRandom(n);
    };
    hako.community.punishQueue = [
      { islandId: id, kind: 7, x: 0, y: 0, turn: hako.islandTurn + 1 },
    ];
    turnMain(hako, {
      random: meteoToPartnerRandom,
    });

    expect(isl.lands[4][4]).toEqual({ kind: LandKind.Town, value: 190 });
    // Town(1,1) (最大200) + 崩壊した Town(190) <= 390 となり、Megacity 満額(300)が残留していないこと
    expect(isl.pop).toBeLessThanOrEqual(390);

    // 同様に富士山の頂上 (10,10) を強制隕石で破壊 -> 同ターン終了時に裾野が Waste(1) へ崩壊
    let fujiStep = 0;
    const meteoToFujiRandom = (n: number): number => {
      if (n === settings.islandSize) {
        const val = fujiStep % 2 === 0 ? 10 : 10;
        fujiStep++;
        return val;
      }
      return safeRandom(n);
    };
    hako.community.punishQueue = [
      { islandId: id, kind: 7, x: 0, y: 0, turn: hako.islandTurn + 1 },
    ];
    turnMain(hako, {
      random: meteoToFujiRandom,
    });

    expect(isl.lands[10][10].kind).not.toBe(LandKind.Fuji);
    expect(isl.lands[foot1.sx][foot1.sy]).toEqual({
      kind: LandKind.Waste,
      value: 1,
    });
    expect(isl.lands[foot2.sx][foot2.sy]).toEqual({
      kind: LandKind.Waste,
      value: 1,
    });
  });

  it("[C10-01] routes delayed spyAgent earthquake (arg=0) through doIslandProcess standard earthquake rules", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SpyEqAtk", "pass");
    const idB = await mustCreateIsland(hako, "SpyEqDef", "pass");
    const islB = mustGetIsland(hako, idB);

    islB.lands = makeEmptyLands();
    islB.money = 10000;
    islB.food = 10000;
    islB.weather = 4445;
    // 震源 (6,6) は人口30の小さな町 -> Perl 通常地震 (Town >= 50) の対象外なので無傷
    // 隣接 (dir=1) は人口120の町 -> 対象 (d >= 90 -> 破壊)
    const adj = stepHex(6, 6, 1);
    islB.lands[6][6] = { kind: LandKind.Town, value: 30 };
    islB.lands[adj.sx][adj.sy] = { kind: LandKind.Town, value: 120 };
    // 死滅防止の遠方の町
    islB.lands[0][0] = { kind: LandKind.Town, value: 100 };
    estimateIsland(islB);

    hako.delayedCommands.push({
      executeTurn: hako.islandTurn + 1,
      turn2: hako.islandTurn - 2,
      islandId: idA,
      kind: coms.coms.spyAgent.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 0,
    });

    const disBefore = islB.disasterCount;
    turnMain(hako, { random: safeRandom });

    // doIslandProcess 経由の地震が実行され、Town(30) は対象外として維持され、disasterCount が増える
    const eqLogs = hako.logData
      .getPublicLogs(hako.islandTurn)
      .map((entry) => parseLogEvent(entry.log))
      .filter((ev) => ev?.kind === "disaster.earthquakeStart");
    expect(eqLogs).toHaveLength(1);
    expect(islB.disasterCount).toBe(disBefore + 1);
    expect(islB.lands[6][6].kind).toBe(LandKind.Town);
    expect(islB.lands[adj.sx][adj.sy].kind).toBe(LandKind.Waste);

    // SSS1 発動中のターンは doIslandProcess でブロックされるため工作員地震も発生しない
    islB.lands[adj.sx][adj.sy] = { kind: LandKind.Town, value: 120 };
    const disBeforeSss = islB.disasterCount;
    setSss1Active(islB, true, hako.islandTurn + 1);
    hako.delayedCommands.push({
      executeTurn: hako.islandTurn + 1,
      turn2: hako.islandTurn - 2,
      islandId: idA,
      kind: coms.coms.spyAgent.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 0,
    });
    turnMain(hako, { random: safeRandom });

    const eqLogsSss = hako.logData
      .getPublicLogs(hako.islandTurn)
      .map((entry) => parseLogEvent(entry.log))
      .filter((ev) => ev?.kind === "disaster.earthquakeStart");
    expect(eqLogsSss).toHaveLength(0);
    expect(islB.disasterCount).toBe(disBeforeSss);
    expect(islB.lands[adj.sx][adj.sy].kind).toBe(LandKind.Town);
  });
});
