import { afterEach, describe, expect, it } from "vitest";
import {
  computeWorldStatsSnapshot,
  recordCampShareHistory,
  recordWorldStatsHistory,
} from "../../../src/core/community";
import Hakojima from "../../../src/core/Hakojima";
import { estimateIsland } from "../../../src/core/hex";
import { lands as LandKind } from "../../../src/core/Island";
import { createBattleField } from "../../../src/core/islandActions";
import { formatPrize, parsePrize } from "../../../src/core/prize";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { turnMain } from "../../../src/core/turn/engine";
import { calcMegaMergeDenom } from "../../../src/core/turn/merge";
import { checkPossessVictory } from "../../../src/core/turn/qhakoCombat";
import {
  evaluateDepartmentPrizes,
  finalizeQhakoIslandTurn,
  recordTurnStartBalance,
} from "../../../src/core/turn/qhakoEvents";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

afterEach(() => {
  resetSettingsToDefaults();
});

function makeTurnCtx(
  hako: Hakojima,
  random: (n: number) => number = (n) => Math.max(0, n - 1),
): TurnContext {
  const islandMemo: Record<number, ReturnType<typeof createIslandMemo>> = {};
  for (const isl of hako.islands) {
    islandMemo[isl.id] = createIslandMemo();
  }
  return {
    hako,
    turn: hako.islandTurn,
    logData: hako.logData,
    islandMemo,
    getAllIslands: () => hako.islands,
    getIsland: (id) => hako.islands.find((i) => i.id === id),
    random,
    logEvent: (event, id, targetId = 0, mode = "public") => {
      hako.logData.pushEvent(event, hako.islandTurn, id, targetId, mode);
    },
    pushHistoryEvent: (event) => {
      hako.history.push({ turn: hako.islandTurn, log: JSON.stringify(event) });
    },
    logPrize: (id, name, prizeKind, turnPrize) => {
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "island.prize",
          island: name,
          prizeKind,
          ...(turnPrize !== undefined ? { turnPrize } : {}),
        },
        hako.islandTurn,
        id,
      );
    },
    enqueueDelayedCommand: () => {},
  };
}

describe("hako_turn_audit 塊C: ターン末集計・部門賞・ターン杯/降伏・統計差分回帰テスト", () => {
  it("[C01-01] recordCampShareHistory が同ターンの worldStatsHistory を上書きしない", async () => {
    applyRuleset("qhako", { turnPrizeVarious: 20 });
    const hako = new Hakojima();
    const id1 = await mustCreateIsland(hako, "A");
    const id2 = await mustCreateIsland(hako, "B");
    mustGetIsland(hako, id1).pop = 500;
    mustGetIsland(hako, id2).pop = 300;
    hako.islandTurn = 20;

    // 予選落ち/サバイバル削除前に記録されたスナップショット (2島)
    recordWorldStatsHistory(hako, computeWorldStatsSnapshot(hako));
    expect(hako.community.worldStatsHistory).toHaveLength(1);
    expect(hako.community.worldStatsHistory?.[0]?.islandCount).toBe(2);

    // その後 1 島削除されてから recordCampShareHistory が呼ばれても上書きされない
    hako.islands = hako.islands.filter((i) => i.id !== id2);
    recordCampShareHistory(hako);
    expect(hako.community.worldStatsHistory).toHaveLength(1);
    expect(hako.community.worldStatsHistory?.[0]?.islandCount).toBe(2);
  });

  it("[C01-03][C12-01][C14-01][C19-06] 部門賞はBF・凍結島を除外し、災害王はscore>0のみ、status分離で合体確率分母に現サイクルのみ反映し宇宙王を先行評価する", async () => {
    applyRuleset("qhako", { turnPrizeVarious: 20 });
    const hako = new Hakojima();
    const idNormal = await mustCreateIsland(hako, "Normal");
    const idFrozen = await mustCreateIsland(hako, "Frozen");
    createBattleField(hako, "BF");

    const normal = mustGetIsland(hako, idNormal);
    const frozen = mustGetIsland(hako, idFrozen);
    const bf = hako.islands.find((i) => i.isBattleField);
    expect(bf).toBeDefined();

    normal.lands = makeEmptyLands();
    frozen.lands = makeEmptyLands();
    if (bf) bf.lands = makeEmptyLands();

    // BF や凍結島が最大値を持っていても部門賞は取らない
    frozen.predelete = true;
    frozen.farm = 9999;
    if (bf) bf.farm = 8888;
    normal.farm = 100;
    normal.factory = 0;
    normal.port = 0;
    normal.mountain = 0;
    normal.tower = 0;
    normal.oil = 0;
    normal.seisei = 0;
    normal.rankPoint = 0;

    // 災害王: score === 0 のときは disasterCount > 0 でも受賞しない
    normal.score = 0;
    normal.disasterCount = 50;

    // 宇宙王用に宇宙都市を配置
    hako.spaceMap.grid[0][0] = {
      kind: LandKind.SpaceCity,
      value: 50,
      nation: idNormal,
    };
    normal.spa = 70; // spaceEstimate を通さないので、宇宙資産点を直接入れる

    // 過去の累計 vprizes が多数あっても、現サイクル status のみが calcMegaMergeDenom に効く
    normal.evil = 0;
    normal.vprizes = [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5];
    normal.status = 0;
    expect(calcMegaMergeDenom(normal)).toBe(200); // evil=0 -> 30 + 170 = 200 (vprizes累計は無視)

    hako.islandTurn = 20;
    const ctx = makeTurnCtx(hako);
    evaluateDepartmentPrizes(ctx, hako);

    // 凍結島・BF は受賞せず Normal が農業王(0)と宇宙王(12)を受賞、災害王(9)は未受賞
    expect((normal.status & (1 << 0)) !== 0).toBe(true);
    expect((normal.status & (1 << 12)) !== 0).toBe(true);
    expect((normal.status & (1 << 9)) !== 0).toBe(false);
    expect(frozen.status).toBe(0);
    expect(bf?.status ?? 0).toBe(0);

    // 現サイクル 2 冠なので分母から 2*8=16 だけ減算される
    expect(calcMegaMergeDenom(normal)).toBe(184);

    // 宇宙王(12)のログが農業王(0)より先に出力される (Perl spaceEstimate(1) 順)
    const vprizeLogs = hako.logData
      .getLog()
      .filter((l) => l.log.includes('"qhako.vprize"'));
    const spaceIdx = vprizeLogs.findIndex((l) =>
      l.log.includes('"prizeIndex":12'),
    );
    const farmIdx = vprizeLogs.findIndex((l) =>
      l.log.includes('"prizeIndex":0'),
    );
    expect(spaceIdx).toBeGreaterThanOrEqual(0);
    expect(farmIdx).toBeGreaterThan(spaceIdx);

    // 次サイクル(40T)で条件が消えると status がリセットされる
    normal.farm = 0;
    hako.spaceMap.grid[0][0] = { kind: LandKind.Sea, value: 0, nation: 0 };
    normal.spa = 0;
    hako.islandTurn = 40;
    const ctx2 = makeTurnCtx(hako);
    evaluateDepartmentPrizes(ctx2, hako);
    expect(normal.status).toBe(0);
    expect(calcMegaMergeDenom(normal)).toBe(200);
  });

  it("[C20-04] ターン杯ターンに占有清算が降伏判定より先に実行され、nation===island.id は未占有扱いされない", async () => {
    applyRuleset("qhako", { turnPrizeUnit: 100, possessThreshold: 50 });
    const hako = new Hakojima();
    const idAtk = await mustCreateIsland(hako, "Attacker");
    const idDef = await mustCreateIsland(hako, "Defender");
    const atk = mustGetIsland(hako, idAtk);
    const def = mustGetIsland(hako, idDef);

    atk.lands = makeEmptyLands();
    def.lands = makeEmptyLands();
    atk.lands[0][0] = { kind: LandKind.Town, value: 100 };
    def.lands[0][0] = { kind: LandKind.Town, value: 100 };
    atk.weather = 1111;
    def.weather = 1111;
    atk.evil = 500;
    atk.turnsu = 100;
    def.evil = 500;
    def.turnsu = 100;

    // 防御島の全マスを攻撃島が占有 -> ターン杯占有清算(+totalPoints)と降伏(+int(100)+int(200)=+300)の両方が加算される
    const size = settings.islandSize;
    const totalPoints = size * size;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        def.lands[x][y].nation = idAtk;
      }
    }

    hako.islandTurn = 99; // turnMain で 100 (ターン杯ターン)
    turnMain(hako, { random: (n) => Math.max(0, n - 1) });

    // ターン杯清算分(totalPoints) + 降伏分(300) が両方計上され、終了時は nation=0 にクリア
    expect(atk.winP).toBe(totalPoints + 300);
    expect(def.loseP).toBe(totalPoints + 300);
    expect(def.lands[0][0].nation).toBe(0);

    // nation === defender.id のセルは未占有($LandCount{0})に数えられないこと
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        def.lands[x][y].nation = x === 0 && y < 10 ? idAtk : idDef;
      }
    }
    const prevWinP = atk.winP;
    const ctx = makeTurnCtx(hako);
    checkPossessVictory(ctx, hako);
    // nation===0 が 0 マス (< possessThreshold) なので降伏が発動する
    expect(atk.winP).toBeGreaterThan(prevWinP);
  });

  it("[C20-05][C14-03][C14-04][C15-03] 終了時towerD再計算・全海底島forestRate=7%・宇宙賞ログ順序がPerl準拠になる", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SubIsle");
    const isl = mustGetIsland(hako, id);
    isl.lands = makeEmptyLands();
    isl.area = 0;
    isl.pop = 3000;
    isl.factory = 10;
    isl.port = 0;
    isl.tower = 0; // (tower===0 && pop>=2000) -> 終了時 towerD=1000 -> commerceUnder 意見が出る
    isl.prize = formatPrize({ ...parsePrize(""), flags: 0 });
    hako.islandTurn = 10;

    recordTurnStartBalance(isl, isl.money, isl.food, false);
    // ターン中に宇宙賞 (bit 9 = 512) を獲得
    isl.prize = formatPrize({ ...parsePrize(""), flags: 512 });

    const ctx = makeTurnCtx(hako);
    finalizeQhakoIslandTurn(ctx, isl, { includePrizes: true });

    const logs = hako.logData.getLog();
    // 終了時 towerD=1000 により commerceUnder 意見が出力される
    expect(logs.some((l) => l.log.includes('"commerceUnder"'))).toBe(true);
    // 全海底島 (area===0) は森割合 7% となり、抗議デモ (lowForestProtest) が出ない
    expect(logs.some((l) => l.log.includes("森7%"))).toBe(true);
    expect(logs.some((l) => l.log.includes('"lowForestProtest"'))).toBe(false);
    // 宇宙賞ログは収支機密ログより後に出力される (Perl L7037)
    const summaryIdx = logs.findIndex((l) => l.log.includes("処理した天気は"));
    const spacePrizeIdx = logs.findIndex((l) =>
      l.log.includes('"prizeKind":10'),
    );
    expect(summaryIdx).toBeGreaterThanOrEqual(0);
    expect(spacePrizeIdx).toBeGreaterThan(summaryIdx);
  });

  it("[C20-06][C20-08][C20-09] 海裏地形復帰の翌ターン反映・森0マス時totalForest=0・地下農場ugCell.value加算とSlum>=130復帰", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "EstIsle");
    const isl = mustGetIsland(hako, id);
    isl.lands = makeEmptyLands();

    // 1. 海セルの裏地形 (Town 50) は estimateS(restoreSeaBacking:false) で復帰せず、estimateE でも当ターン集計後に復帰する
    isl.lands[1][1] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Park,
      value2: 0,
    };
    // 2. Slum >= 130 は Town へ復帰
    isl.lands[2][2] = { kind: LandKind.Slum, value: 150 };
    // 3. 地下農場 ugCell.value = 35 をそのまま加算
    isl.lands[3][3] = { kind: LandKind.Dokan, value: 1 };
    isl.underground = [
      {
        x: 3,
        y: 3,
        grid: [
          [
            { kind: 5, value: 35 },
            { kind: 0, value: 0 },
            { kind: 0, value: 0 },
          ],
          [
            { kind: 0, value: 0 },
            { kind: 0, value: 0 },
            { kind: 0, value: 0 },
          ],
          [
            { kind: 0, value: 0 },
            { kind: 0, value: 0 },
            { kind: 0, value: 0 },
          ],
        ],
      },
    ];
    // 4. 森0マスだが花(Flower)あり -> isl.forest > 0 だが computeWorldStatsSnapshot.totalForest は 0
    isl.lands[4][4] = { kind: LandKind.Flower, value: 1 };

    // estimateS: 裏地形は復帰しない
    estimateIsland(isl, {
      includeUgOilInFactory: false,
      restoreSeaBacking: false,
    });
    expect(isl.lands[1][1].kind).toBe(LandKind.Sea);

    // estimateE: 集計時はまだ Sea のままなので area は 3 (Slum->Town, Dokan, Flower) で、集計後に Park へ復帰する
    estimateIsland(isl, {
      includeUgOilInFactory: true,
      restoreSeaBacking: true,
      settleSlum: true,
    });
    expect(isl.area).toBe(3);
    expect(isl.lands[1][1].kind).toBe(LandKind.Park);
    expect(isl.lands[2][2].kind).toBe(LandKind.Town);
    expect(isl.farm).toBe(35);

    // 森 0 マスなので totalForest は 0（花による isl.forest=1 を誤加算しない）
    expect(isl.forest).toBe(1);
    const snap = computeWorldStatsSnapshot(hako);
    expect(snap.totalForest).toBe(0);
  });
});
