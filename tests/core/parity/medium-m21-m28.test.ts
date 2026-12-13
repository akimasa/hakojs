import { afterEach, describe, expect, it, vi } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import {
  encodeMonsterValue,
  encodeShipValue,
  estimateIsland,
  monsterSpec,
  stepHex,
} from "../../../src/core/hex";
import { lands as LandKind } from "../../../src/core/Island";
import { createBattleField } from "../../../src/core/islandActions";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { applyQhakoIncome } from "../../../src/core/turn/economy";
import {
  settleTurnPrizeOccupation,
  turnMain,
} from "../../../src/core/turn/engine";
import { processEachHex } from "../../../src/core/turn/growth";
import { checkPossessVictory } from "../../../src/core/turn/qhakoCombat";
import { processQhakoMonsters } from "../../../src/core/turn/qhakoMonsters";
import { processQhakoShips } from "../../../src/core/turn/qhakoShips";
import type { LogEvent } from "../../../src/i18n";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

function makePlainsLands() {
  return Array.from({ length: settings.islandSize }, () =>
    Array.from({ length: settings.islandSize }, () => ({
      kind: LandKind.Plains,
      value: 0,
    })),
  );
}

function safeRandom(n: number): number {
  return n > 0 ? n - 1 : 0;
}

function makeAllPoints(): { rpx: number[]; rpy: number[] } {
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

function makeTestCtx(
  hako: Hakojima,
  random: (n: number) => number,
): { ctx: TurnContext; events: LogEvent[] } {
  const events: LogEvent[] = [];
  const islandMemo: TurnContext["islandMemo"] = {};
  for (const isl of hako.islands) {
    islandMemo[isl.id] = createIslandMemo();
  }
  const ctx: TurnContext = {
    hako,
    turn: hako.islandTurn,
    warMode: false,
    logData: hako.logData,
    islandMemo,
    oceanMap: hako.oceanMap,
    spaceMap: hako.spaceMap,
    getAllIslands: () => hako.islands,
    getIsland: (id) => hako.islands.find((i) => i.id === id),
    random,
    logEvent: (event, id, targetId = 0, mode = "public") => {
      events.push(event);
      hako.logData.pushEvent(event, hako.islandTurn, id, targetId, mode);
    },
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: (cmd) => {
      hako.delayedCommands.push({
        id: hako.delayedCommands.length + 1,
        ...cmd,
      });
    },
  };
  return { ctx, events };
}

function disableDisasters(): void {
  applyRuleset("qhako", {
    giveupTurn: 999,
    disEarthquake: 0,
    disTsunami: 0,
    disTyphoon: 0,
    disMeteo: 0,
    disHugeMeteo: 0,
    disEruption: 0,
    disFire: 0,
    disMonster: 0,
    disFalldown: 0,
    disPollution: 0,
    disCrime: 0,
    disAkasio: 0,
    disTinka: 0,
    disPirate: 0,
    disTreasureS: 0,
    disMonsterU: 0,
    disVGHarvest: 0,
    disGHarvest: 0,
    disBHarvest: 0,
    disSpaceMonster1: 0,
    disSpaceMonster2: 0,
    disSeaMonster: 0,
  });
}

describe("qhako 5.54 parity: Medium M21-M23, M25-M28", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetSettingsToDefaults();
  });

  it("M21: executes bank income/bailout inside processEachHex so bank income covers subsequent upkeep and survives same-turn disasters without double run", async () => {
    disableDisasters();
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "BankOrderIsl");
    const isl = mustGetIsland(hako, id);
    isl.lands = makePlainsLands();
    isl.lands[1][1] = { kind: LandKind.Bank, value: 30 }; // (1,1) -> +90億 (random(3)=2)
    isl.lands[2][1] = { kind: LandKind.Defence, value: 20 }; // (2,1) -> 霧維持費 50億
    isl.lands[3][1] = { kind: LandKind.Fire, value: 0 }; // (3,1) -> 維持費 3億
    isl.money = 10; // 銀行収入前は 50億に足りないが、銀行処理後なら 100億で維持可能
    isl.food = 10000;

    const { rpx, rpy } = makeAllPoints();
    const { ctx } = makeTestCtx(hako, (n) => (n === 3 ? 2 : safeRandom(n)));
    processEachHex(ctx, isl, rpx, rpy);

    expect(isl.lands[2][1].kind).toBe(LandKind.Defence);
    expect(isl.lands[3][1].kind).toBe(LandKind.Fire);
    // 10 + 30*3 - 50 - 3 = 47
    expect(isl.money).toBe(47);

    // turnMain 経路で地震が銀行を破壊しても同ターン銀行収入は加算済みであり、二重加算も起きない
    applyRuleset("qhako", {
      giveupTurn: 999,
      disEarthquake: 10000, // 地震確定
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      disMonster: 0,
      disFalldown: 0,
      disPollution: 0,
      disCrime: 0,
      disAkasio: 0,
      disTinka: 0,
      disPirate: 0,
      disTreasureS: 0,
      disMonsterU: 0,
      disVGHarvest: 0,
      disGHarvest: 0,
      disBHarvest: 0,
      disSpaceMonster1: 0,
      disSpaceMonster2: 0,
      disSeaMonster: 0,
    });
    const hako2 = new Hakojima();
    const id2 = await mustCreateIsland(hako2, "BankDisasterIsl");
    const isl2 = mustGetIsland(hako2, id2);
    isl2.lands = makePlainsLands();
    isl2.lands[2][2] = { kind: LandKind.Town, value: 100 };
    isl2.lands[3][3] = { kind: LandKind.Bank, value: 40 };
    isl2.money = 100;
    isl2.food = 50000;
    isl2.weather = 1114;
    isl2.commands[0] = {
      kind: coms.coms.donothing.id,
      target: isl2.id,
      x: 0,
      y: 0,
      arg: 0,
    };

    const mathSpy = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      turnMain(hako2, {
        random: (n) => {
          if (n === 10000) return 0; // 地震発火
          if (n === 4) return 0; // 地震対象へ命中
          if (n === 3) return 2; // 銀行収入 *3 (40*3=120)
          return safeRandom(n);
        },
      });
    } finally {
      mathSpy.mockRestore();
    }

    // 銀行は地震で破壊された場合でも、doEachHex 時点で +120 が1回だけ反映されている
    // (100 + Town(100)のworkIncome 10 + 銀行 120 = 230)
    expect(isl2.money).toBe(230);
  });

  it("M22: executes Expo/Casino +40/random(150)-50 and Bigcity -400 food inside processEachHex after starvation check and command phase", async () => {
    disableDisasters();
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "PhaseM22Isl");
    const isl = mustGetIsland(hako, id);
    isl.lands = makePlainsLands();
    // 人口 1000 (Bigcity 1000)、農場 100 (farmCap=1000 -> all-farm branch なので食料生産=1000)
    isl.lands[2][2] = { kind: LandKind.Bigcity, value: 0 };
    isl.lands[3][3] = { kind: LandKind.Town, value: 10 };
    isl.lands[4][4] = { kind: LandKind.Farm, value: 100 };
    isl.lands[5][5] = { kind: LandKind.Expo, value: 0 };
    isl.money = 1000;
    // 開始食料 200 -> applyQhakoIncome で +1000(all-farm? いや pop=1010>1000 なので farmCap=1000 生産)
    // - 1010*0.2(=202) => +998。開始食料を -700 にすると income 後は +98 (>=0) になる！
    // つまり doEachHex 冒頭の food < 0 飢餓判定は偽となり、その後に Bigcity -400 で food = -302 になる
    isl.food = -700;
    isl.weather = 1114;
    isl.commands[0] = {
      kind: coms.coms.donothing.id,
      target: isl.id,
      x: 0,
      y: 0,
      arg: 0,
    };

    const mathSpy = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      turnMain(hako, { random: safeRandom });
    } finally {
      mathSpy.mockRestore();
    }

    // 当ターンの食料不足判定は未発動のため Town(10) は減少せず成長している
    expect(isl.lands[3][3].value).toBeGreaterThan(10);
    // Bigcity -400 が doEachHex で引かれた結果 food が負になり、disasters 末尾の負食料クランプで 0 になる
    expect(isl.food).toBe(0);
    // Expo(+40) + 資金収入が反映されている
    expect(isl.money).toBeGreaterThanOrEqual(1040);

    // bigcityFood=0 時と 1 時を processEachHex 単体で比較し、正確に -400 消費されることを確認
    const islSingle = mustGetIsland(
      hako,
      await mustCreateIsland(hako, "BigcitySingle"),
    );
    islSingle.lands = makePlainsLands();
    islSingle.lands[2][2] = { kind: LandKind.Bigcity, value: 0 };
    const { rpx, rpy } = makeAllPoints();
    const { ctx: singleCtx } = makeTestCtx(hako, safeRandom);
    islSingle.food = 1000;
    settings.bigcityFood = 0;
    processEachHex(singleCtx, islSingle, rpx, rpy);
    expect(islSingle.food).toBe(600);
    islSingle.food = 1000;
    settings.bigcityFood = 1;
    processEachHex(singleCtx, islSingle, rpx, rpy);
    expect(islSingle.food).toBe(1000);

    // applyQhakoIncome 単体では Expo/Casino/Bigcity 消費が走らないことを確認
    const islOnlyInc = mustGetIsland(
      hako,
      await mustCreateIsland(hako, "IncOnly"),
    );
    islOnlyInc.lands = makePlainsLands();
    islOnlyInc.lands[1][1] = { kind: LandKind.Expo, value: 0 };
    islOnlyInc.lands[1][2] = { kind: LandKind.Casino, value: 0 };
    islOnlyInc.lands[1][3] = { kind: LandKind.Bigcity, value: 0 };
    estimateIsland(islOnlyInc);
    islOnlyInc.money = 500;
    islOnlyInc.food = 1000;
    applyQhakoIncome(islOnlyInc, () => 0);
    // Bigcity(pop=1000) + Expo(tower=50) の労働資金収入 +50 のみ加算され、Expo(+40)/Casino は含まれない
    expect(islOnlyInc.money).toBe(550);
    expect(islOnlyInc.food).toBe(1000 - Math.trunc(1000 * settings.eatenFood));
  });

  it("M23: runs rain forest growth & 2-cell Megacity merge before hex fire, and prevents post-disaster Osen/onsen/BalloonS in same turn", async () => {
    // 1) 雨による森増殖が同一ループ内の後続 Town の火災を防ぐ
    applyRuleset("qhako", {
      giveupTurn: 999,
      disFire: 1000, // 火災確定
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disMonster: 0,
      disFalldown: 0,
      disPollution: 0,
      disCrime: 0,
      disAkasio: 0,
      disTinka: 0,
      disPirate: 0,
      disTreasureS: 0,
      disMonsterU: 0,
      disVGHarvest: 0,
      disGHarvest: 0,
      disBHarvest: 0,
      disSpaceMonster1: 0,
      disSpaceMonster2: 0,
      disSeaMonster: 0,
    });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "RainFireIsl");
    const isl = mustGetIsland(hako, id);
    isl.lands = makeEmptyLands();
    // (3,3)=Forest, (4,3)=Plains(隣接森あり -> 雨増殖でForest化), (5,3)=Town(50)
    // rpx/rpy を無回転順 (x内側, y外側) にすると (4,3) -> (5,3) の順に処理される
    isl.lands[3][3] = { kind: LandKind.Forest, value: 10 };
    isl.lands[4][3] = { kind: LandKind.Plains, value: 0 };
    isl.lands[5][3] = { kind: LandKind.Town, value: 50 };
    isl.weather = 1144; // today=4(雨), whp=4 (<8)
    isl.food = 50000;
    isl.money = 1000;
    isl.commands[0] = {
      kind: coms.coms.donothing.id,
      target: isl.id,
      x: 0,
      y: 0,
      arg: 0,
    };

    const mathSpy = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      turnMain(hako, {
        random: (n) => {
          if (n === 4) return 0; // rainForestGrowth 発火
          if (n === 2) return 0; // 雨森増殖 (random(2)===0)
          if (n === 5) return 4; // 平地→町成長は抑制
          return safeRandom(n);
        },
      });
    } finally {
      mathSpy.mockRestore();
    }

    // (4,3) が森に増殖した後に (5,3) の火災判定が走るため、(5,3) は燃えず Town のまま残る
    expect(isl.lands[4][3].kind).toBe(LandKind.Forest);
    expect(isl.lands[5][3].kind).toBe(LandKind.Town);

    // 2) 2マス合体で誕生した Megacity が同ターンの triggerHexFire 火災対象になる
    const hakoMergeFire = new Hakojima();
    const idMF = await mustCreateIsland(hakoMergeFire, "MergeFireIsl");
    const islMF = mustGetIsland(hakoMergeFire, idMF);
    islMF.lands = makeEmptyLands();
    islMF.lands[4][4] = { kind: LandKind.Town, value: 201 };
    // 方向 4 (4,5) は (4,4) より後に走査されるため、(4,4) 合体前に相方が火災焼失しない
    const partnerPt = stepHex(4, 4, 4);
    islMF.lands[partnerPt.sx][partnerPt.sy] = {
      kind: LandKind.Town,
      value: 200,
    };
    islMF.evil = 10;
    islMF.food = 50000;
    islMF.money = 1000;
    islMF.weather = 1114;
    const { rpx, rpy } = makeAllPoints();
    const { ctx: ctxMF, events: eventsMF } = makeTestCtx(hakoMergeFire, (n) => {
      if (n === 30) return 0; // 2マス合体成功
      if (n === 1000) return 0; // disFire=1000 で火災発生
      return safeRandom(n);
    });
    processEachHex(ctxMF, islMF, rpx, rpy);
    expect(
      eventsMF.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "megaMerge",
      ),
    ).toBe(true);
    expect(
      eventsMF.some(
        (e) =>
          e.kind === "disaster.fire" &&
          e.landKind === LandKind.Megacity &&
          e.point?.[0] === 4 &&
          e.point?.[1] === 4,
      ),
    ).toBe(true);

    // 3) 全体災害（地震）で新たに Waste に変わったマスが同ターン内に Osen 汚染拡散されない
    applyRuleset("qhako", {
      giveupTurn: 999,
      disEarthquake: 10000, // 地震確定
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      disMonster: 0,
      disFalldown: 0,
      disPollution: 0,
      disCrime: 0,
      disAkasio: 0,
      disTinka: 0,
      disPirate: 0,
      disTreasureS: 0,
      disMonsterU: 0,
      disVGHarvest: 0,
      disGHarvest: 0,
      disBHarvest: 0,
      disSpaceMonster1: 0,
      disSpaceMonster2: 0,
      disSeaMonster: 0,
    });
    const hakoEq = new Hakojima();
    const idEq = await mustCreateIsland(hakoEq, "PostEqNoSpread");
    const islEq = mustGetIsland(hakoEq, idEq);
    islEq.lands = makeEmptyLands();
    islEq.lands[5][5] = { kind: LandKind.Osen, value: 5 };
    const adjFactory = stepHex(5, 5, 1);
    // Factory は汚染拡散対象外だが、地震で Waste になると本来 Waste は拡散対象になる
    // Perl では doEachHex が地震より先に終わるため、当ターン地震でできた Waste へは拡散しない
    islEq.lands[adjFactory.sx][adjFactory.sy] = {
      kind: LandKind.Factory,
      value: 50,
    };
    islEq.lands[10][10] = { kind: LandKind.Town, value: 200 };
    islEq.food = 50000;
    islEq.money = 1000;
    islEq.weather = 1114;
    islEq.commands[0] = {
      kind: coms.coms.donothing.id,
      target: islEq.id,
      x: 0,
      y: 0,
      arg: 0,
    };
    // 制裁1(座標指定地震)で adjFactory を震源にして確実に Waste 化させる
    hakoEq.community.punishQueue = [
      {
        turn: hakoEq.islandTurn,
        islandId: islEq.id,
        kind: 1,
        x: adjFactory.sx,
        y: adjFactory.sy,
      },
    ];
    const mathSpy2 = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      turnMain(hakoEq, {
        random: (n) => {
          if (n === 1000) return 0; // 地震発火
          if (n === 4) return 0; // 地震で Factory -> Waste 化
          if (n === 5) return 0; // もし後段で汚染拡散が走れば Osen になる
          return safeRandom(n);
        },
      });
    } finally {
      mathSpy2.mockRestore();
    }
    expect(islEq.lands[adjFactory.sx][adjFactory.sy].kind).toBe(LandKind.Waste);

    // 4) processEachHex 内で新規出現したシーいのら・埋立いのら・ゴールドゴースト・海風船は
    //    出現ターン中には移動も国連成敗 (unMonsterKill) も受けず、次ターンから行動/成敗される
    applyRuleset("qhako", {
      giveupTurn: 999,
      disKLimit: 0, // 海底施設があれば確実にシーいのら判定対象
      disMonsterU: 777, // 浅瀬/海で埋立いのら(r=0) / 海風船(1<=r<5) 判定（他乱数と非衝突）
      disMonsBorder1: 100,
      unProtectionTurns: 50,
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      disMonster: 1,
      disFalldown: 0,
      disPollution: 0,
      disCrime: 0,
      disAkasio: 0,
      disTinka: 0,
      disPirate: 0,
      disTreasureS: 0,
      disVGHarvest: 0,
      disGHarvest: 0,
      disBHarvest: 0,
      disSpaceMonster1: 0,
      disSpaceMonster2: 0,
      disSeaMonster: 0,
    });
    const hakoSpawn = new Hakojima();
    const idProt = await mustCreateIsland(hakoSpawn, "UnProtSpawn");
    const idAct = await mustCreateIsland(hakoSpawn, "ActiveSpawn");
    const islProt = mustGetIsland(hakoSpawn, idProt);
    const islAct = mustGetIsland(hakoSpawn, idAct);

    // 国連保護中の島 (evil=0): 記念碑(2,2) -> ゴールドゴースト(31), 海底防衛(4,4) -> シーいのら(9)
    // 全平地ベース + Sbase 4マスにすることで seaRate = int(4 * 100 / (257 - 252)) = 80 > 0 かつ Sea マス無し
    islProt.lands = makePlainsLands();
    islProt.lands[8][8] = { kind: LandKind.Bigcity, value: 0 };
    islProt.lands[2][2] = { kind: LandKind.Monument, value: 0 };
    islProt.lands[4][4] = { kind: LandKind.Sbase, value: 1 };
    islProt.lands[4][5] = { kind: LandKind.Sbase, value: 1 };
    islProt.lands[4][6] = { kind: LandKind.Sbase, value: 1 };
    islProt.lands[4][7] = { kind: LandKind.Sbase, value: 1 };
    islProt.evil = 0;
    islProt.turnsu = 10;
    islProt.food = 50000;
    islProt.money = 1000;
    islProt.weather = 1114;
    islProt.commands[0] = {
      kind: coms.coms.donothing.id,
      target: islProt.id,
      x: 0,
      y: 0,
      arg: 0,
    };

    // 非保護島 (evil=20, turnsu=100): 全平地ベースで (3,3)=浅瀬 & 方向1=海、(7,7)=海 & 方向1=海 のみ配置
    islAct.lands = makePlainsLands();
    islAct.lands[10][10] = { kind: LandKind.Bigcity, value: 0 };
    const monDest = stepHex(3, 3, 1);
    islAct.lands[3][3] = { kind: LandKind.Sea, value: 1 };
    islAct.lands[monDest.sx][monDest.sy] = { kind: LandKind.Sea, value: 0 };
    const shipDest = stepHex(7, 7, 1);
    islAct.lands[7][7] = { kind: LandKind.Sea, value: 0 };
    islAct.lands[shipDest.sx][shipDest.sy] = { kind: LandKind.Sea, value: 0 };
    islAct.evil = 20;
    islAct.turnsu = 100;
    islAct.food = 50000;
    islAct.money = 1000;
    islAct.weather = 1114;
    islAct.commands[0] = {
      kind: coms.coms.donothing.id,
      target: islAct.id,
      x: 0,
      y: 0,
      arg: 0,
    };

    let monsterURolls = 0;
    const mathSpy3 = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      turnMain(hakoSpawn, {
        random: (n) => {
          if (n === 10000) {
            // Monument の 1/10000 ゴールドゴーストのみ 0 を返し、通常怪獣出現は抑止
            return islProt.lands[2][2].kind === LandKind.Monument ? 0 : 9999;
          }
          if (n === 1000) {
            // 海底過剰シーいのら (4,4)
            return islProt.lands[4][4].kind === LandKind.Sbase ? 0 : 999;
          }
          if (n === 777) {
            // disMonsterU=777 (走査順 y外側・x内側):
            // 1回目: monDest(y=2) -> 9(不発), 2回目: (3,3)(y=3) -> 0(埋立いのら),
            // 3回目: shipDest(y=6) -> 9(不発), 4回目: (7,7)(y=7) -> 1(海風船)
            monsterURolls++;
            if (monsterURolls === 2) return 0; // (3,3)
            if (monsterURolls === 4) return 1; // (7,7)
            return 9;
          }
          if (n === 6) return 0; // 移動方向 1 を強制
          return safeRandom(n);
        },
      });
    } finally {
      mathSpy3.mockRestore();
    }

    // 国連保護島でも、出現したそのターン中は unMonsterKill されず盤面に怪獣として残る
    expect(islProt.lands[2][2].kind).toBe(LandKind.Monster);
    expect(monsterSpec(islProt.lands[2][2].value).kind).toBe(31);
    expect(islProt.lands[4][4].kind).toBe(LandKind.Monster);
    expect(monsterSpec(islProt.lands[4][4].value).kind).toBe(9);

    // 非保護島でも、出現したそのターン中は埋立いのらが (3,3) から移動せず、海風船も出現座標に留まる
    expect(islAct.lands[3][3].kind).toBe(LandKind.Monster);
    expect(monsterSpec(islAct.lands[3][3].value).kind).toBe(16);
    let balloonPos: [number, number] | null = null;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        if (islAct.lands[x][y].kind === LandKind.BalloonS) {
          balloonPos = [x, y];
        }
      }
    }
    expect(balloonPos).not.toBeNull();

    // 次ターンを実行すると、国連保護島の怪獣は成敗され、非保護島の埋立いのら・海風船は移動する
    islProt.commands[0] = {
      kind: coms.coms.donothing.id,
      target: islProt.id,
      x: 0,
      y: 0,
      arg: 0,
    };
    islAct.commands[0] = {
      kind: coms.coms.donothing.id,
      target: islAct.id,
      x: 0,
      y: 0,
      arg: 0,
    };
    const mathSpy4 = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      turnMain(hakoSpawn, {
        random: (n) => {
          if (n === 6) return 0; // 方向 1 へ移動
          return safeRandom(n);
        },
      });
    } finally {
      mathSpy4.mockRestore();
    }
    expect(islProt.lands[2][2].kind).toBe(LandKind.Waste);
    expect(islProt.lands[4][4].kind).toBe(LandKind.Waste);
    expect(islAct.lands[3][3].kind).not.toBe(LandKind.Monster);
    if (balloonPos) {
      expect(islAct.lands[balloonPos[0]][balloonPos[1]].kind).toBe(
        LandKind.Sea,
      );
    }
  });

  it("M25: collapses broken Megacity/Megatower/MegaFact pairs at turn start (estimateS) before income calculation", async () => {
    disableDisasters();
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "StartCollapseIsl");
    const isl = mustGetIsland(hako, id);
    isl.lands = makeEmptyLands();
    // 片割れ欠損状態の Megacity, Megatower, MegaFact (dir=1 だが隣接(1方向)は海)
    isl.lands[2][2] = { kind: LandKind.Megacity, value: 1 };
    isl.lands[4][4] = { kind: LandKind.Megatower, value: 1 };
    isl.lands[6][6] = { kind: LandKind.MegaFact, value: 1 };
    isl.lands[8][8] = { kind: LandKind.Bigcity, value: 0 }; // +1000 (商業ビル有効化 >=1000)
    isl.money = 0;
    isl.food = 50000;
    isl.ore = 100;
    isl.oil = 100;
    isl.weapon = 0;
    isl.orderFlags = 0;
    isl.weather = 1114;
    isl.commands[0] = {
      kind: coms.coms.donothing.id,
      target: isl.id,
      x: 0,
      y: 0,
      arg: 0,
    };

    const mathSpy = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      turnMain(hako, { random: safeRandom });
    } finally {
      mathSpy.mockRestore();
    }

    // Megacity->190, Megatower->190, MegaFact->90 に戻った上で収入が計算される
    // もし崩壊前なら MegaFact(200) で兵器生産 200 になるところが 90 に抑えられる
    expect(isl.weapon).toBe(90);
    expect(isl.lands[2][2].kind).toBe(LandKind.Town);
    expect(isl.lands[4][4].kind).toBe(LandKind.Tower);
    expect(isl.lands[6][6].kind).toBe(LandKind.Factory);
  });

  it("M26: tallies self-id nation into winP only (not loseP) on active islands while skipping Battle Field and frozen islands", async () => {
    applyRuleset("qhako", { turnPrizeUnit: 100 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "OccActiveA");
    const idB = await mustCreateIsland(hako, "OccActiveB");
    const idFrozen = await mustCreateIsland(hako, "OccFrozen");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    const islFrozen = mustGetIsland(hako, idFrozen);
    const bfRes = createBattleField(hako, "OccBF91");
    expect(bfRes.ok).toBe(true);
    const bfIsl = hako.islands.find((i) => i.id > 90);
    expect(bfIsl).toBeDefined();
    if (!bfIsl) return;

    islFrozen.predelete = true; // 凍結島 (Perl hako-turn.cgi:124 で estimateE スキップ)

    // 通常島 B 上の占有: 他島 A、自島 B、凍結島 Frozen
    islB.lands[0][0].nation = idA;
    islB.lands[0][1].nation = idB; // 自島 ID -> winP のみ加算、loseP は加算しない
    islB.lands[0][2].nation = idFrozen; // 凍結島が保持する他島上の占有マス -> 凍結島の winP へ加算

    // 凍結島・Battle Field 上の占有マスは estimateE を通らないため清算・クリアされない
    islFrozen.lands[0][0].nation = idA;
    bfIsl.lands[0][0].nation = idA;

    hako.islandTurn = 100;
    settleTurnPrizeOccupation(hako);

    expect(islA.winP).toBe(1);
    expect(islB.winP).toBe(1);
    expect(islFrozen.winP).toBe(1);
    expect(islB.loseP).toBe(2); // idA と idFrozen の 2 マス分のみ
    expect(islFrozen.loseP).toBe(0);
    expect(bfIsl.loseP).toBe(0);

    expect(islB.lands[0][0].nation).toBe(0);
    expect(islB.lands[0][1].nation).toBe(0);
    expect(islB.lands[0][2].nation).toBe(0);
    expect(islFrozen.lands[0][0].nation).toBe(idA);
    expect(bfIsl.lands[0][0].nation).toBe(idA);
  });

  it("M27: excludes Battle Field (id > 90) and frozen islands from checkPossessVictory", async () => {
    applyRuleset("qhako", { possessThreshold: 20 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "Attacker");
    const idFrozen = await mustCreateIsland(hako, "FrozenDef");
    const islA = mustGetIsland(hako, idA);
    const islFrozen = mustGetIsland(hako, idFrozen);
    islFrozen.predelete = true;

    const bfRes = createBattleField(hako, "BF91");
    expect(bfRes.ok).toBe(true);
    const bfIsl = hako.islands.find((i) => i.id > 90);
    expect(bfIsl).toBeDefined();
    if (!bfIsl) return;

    // 凍結島と BF の全マスを islA が占有
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islFrozen.lands[x][y] = {
          kind: LandKind.Base,
          value: 0,
          nation: idA,
        };
        bfIsl.lands[x][y] = {
          kind: LandKind.Base,
          value: 0,
          nation: idA,
        };
      }
    }

    const { ctx, events } = makeTestCtx(hako, safeRandom);
    checkPossessVictory(ctx, hako);

    expect(islA.winP).toBe(0);
    expect(islFrozen.loseP).toBe(0);
    expect(bfIsl.loseP).toBe(0);
    expect(islFrozen.lands[0][0].kind).toBe(LandKind.Base);
    expect(bfIsl.lands[0][0].kind).toBe(LandKind.Base);
    expect(events.some((e) => e.kind === "qhako.possessVictory")).toBe(false);
  });

  it("M28: blocks warp when target evil===0 even if unProtectionTurns===0, and omits warpMonsterMiss on missing target or UN protection", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "WarpSrc");
    const idB = await mustCreateIsland(hako, "WarpZeroEvil");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    islA.turnsu = 100;
    islA.evil = 10;
    islB.turnsu = 100;
    islB.evil = 0; // unProtectionTurns=0 でも evil===0 は国連保護

    const { rpx, rpy } = makeAllPoints();
    const size = settings.islandSize;

    // 1) 船ワープ: evil===0 の島へワープせず、warpMonsterMiss も出ない
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        islA.lands[x][y] = { kind: LandKind.Mountain, value: 0 };
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    const warpPt = stepHex(4, 4, 1);
    islA.lands[4][4] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(1, 1, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    islA.lands[warpPt.sx][warpPt.sy] = { kind: LandKind.Warp, value: idB };
    const { ctx: shipCtx, events: shipEvents } = makeTestCtx(hako, () => 0);
    processQhakoShips(shipCtx, islA, rpx, rpy);

    expect(
      shipEvents.some(
        (e) =>
          e.kind === "qhako.shipEvent" &&
          (e as { eventKey?: string }).eventKey === "warped",
      ),
    ).toBe(false);
    expect(
      shipEvents.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "warpMonsterMiss",
      ),
    ).toBe(false);
    expect(islB.lands.flat().some((c) => c.kind === LandKind.FishSShip)).toBe(
      false,
    );

    // 2) 怪獣ワープ: evil===0 の島へワープせず、転移装置復元・warpMonsterMiss なし
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    const mWarpPt = stepHex(4, 4, 2);
    islA.lands[4][4] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    islA.lands[mWarpPt.sx][mWarpPt.sy] = { kind: LandKind.Warp, value: idB };
    (islA as typeof islA & { manipulate?: number }).manipulate = 2;
    const { ctx: monCtx, events: monEvents } = makeTestCtx(hako, () => 0);
    processQhakoMonsters(monCtx, hako, islA, rpx, rpy);

    expect(
      monEvents.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "warpMonster",
      ),
    ).toBe(false);
    expect(
      monEvents.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "warpMonsterMiss",
      ),
    ).toBe(false);
    expect(islA.lands[mWarpPt.sx][mWarpPt.sy].kind).toBe(LandKind.Warp);
    expect(islB.lands.flat().some((c) => c.kind === LandKind.Monster)).toBe(
      false,
    );
  });
});
