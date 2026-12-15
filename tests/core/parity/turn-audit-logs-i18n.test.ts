import { afterEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import {
  encodeMonsterValue,
  encodeShipValue,
  landName,
  stepHex,
} from "../../../src/core/hex";
import { lands as LandKind } from "../../../src/core/Island";
import Log from "../../../src/core/Log";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { executeSingleCommand } from "../../../src/core/turn/commands";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import {
  evaluateIslandProsperityAndDisasterPrizes,
  processIslandDisastersAndPrizes,
} from "../../../src/core/turn/disasters";
import { processEachHex } from "../../../src/core/turn/growth";
import { tryMergeGiantPairAtHex } from "../../../src/core/turn/merge";
import {
  executeQhakoMissileUnified,
  wideDamageQhako,
} from "../../../src/core/turn/missile";
import {
  executePetMonsterCommand,
  processPetMonsterBattles,
} from "../../../src/core/turn/monsterBattle";
import { executeQhakoCombatCommand } from "../../../src/core/turn/qhakoCombat";
import { executeQhakoCommand } from "../../../src/core/turn/qhakoCommands";
import { processHexOnsenSubsidence } from "../../../src/core/turn/qhakoEvents";
import { executeShipCommand } from "../../../src/core/turn/qhakoShips";
import {
  en,
  encodeLogEvent,
  formatLogText,
  ja,
  type LogEvent,
} from "../../../src/i18n";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

function makeFilledLands(kind: LandKind, value = 0) {
  const lands = makeEmptyLands();
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      lands[x][y] = { kind, value };
    }
  }
  return lands;
}

function makeOrderedGrid(): { rpx: number[]; rpy: number[] } {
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

interface RecordedLog {
  event: LogEvent;
  id: number;
  targetId: number;
  mode: "public" | "late" | "secret";
}

function makeCtx(
  hako: Hakojima,
  random: (n: number) => number,
): {
  ctx: TurnContext;
  logs: RecordedLog[];
  monsterKills: Array<{ id: number; targetId: number; monsterKind: number }>;
  shipSinks: Array<{
    id: number;
    count: number;
    shipKind?: number;
    byMissile?: boolean;
  }>;
} {
  const logs: RecordedLog[] = [];
  const monsterKills: Array<{
    id: number;
    targetId: number;
    monsterKind: number;
  }> = [];
  const shipSinks: Array<{
    id: number;
    count: number;
    shipKind?: number;
    byMissile?: boolean;
  }> = [];
  const islandMemo: TurnContext["islandMemo"] = {};
  for (const isl of hako.islands) {
    islandMemo[isl.id] = createIslandMemo();
  }
  const basePushEvent = Log.prototype.pushEvent.bind(hako.logData);
  hako.logData.pushEvent = (event, turn, id, targetId = 0, mode = "public") => {
    logs.push({ event, id, targetId, mode });
    basePushEvent(event, turn, id, targetId, mode);
  };
  const ctx: TurnContext = {
    turn: hako.islandTurn,
    islandMemo,
    logData: hako.logData,
    random,
    getIsland: (id) => hako.islands.find((isl) => isl.id === id),
    getAllIslands: () => hako.islands,
    logEvent: (event, id, targetId = 0, mode = "public") => {
      hako.logData.pushEvent(event, hako.islandTurn, id, targetId, mode);
    },
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: () => {},
    recordMonsterKill: (id, targetId, monsterKind) => {
      monsterKills.push({ id, targetId, monsterKind });
    },
    addShipSink: (id, count = 1, shipKind, byMissile) => {
      shipSinks.push({ id, count, shipKind, byMissile });
    },
  };
  return { ctx, logs, monsterKills, shipSinks };
}

describe("hako_turn_audit logs & i18n quality parity", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("[C17-01] suppresses pet monster recover log when HP is already full (healed === 0)", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ExpFull");
    const idB = await mustCreateIsland(hako, "DefFull");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    islA.petMonster = {
      name: "Attacker",
      imageUrl: "",
      kind: 1,
      special: 0,
      stage: 1,
      hp: 40,
      maxHp: 40,
      atk: 5,
      def: 10,
      spd: 10,
      exp: 0,
      wins: 0,
      away: true,
      targetId: idB,
    };
    islB.petMonster = {
      name: "FullHealer",
      imageUrl: "",
      kind: 30,
      special: 11,
      stage: 1,
      hp: 40,
      maxHp: 40,
      atk: 5,
      def: 10,
      spd: 6, // MONSTER_BATTLE_AGI[30](9) + 6 === MONSTER_BATTLE_AGI[1](5) + 10 -> speed tie (no damage)
      exp: 0,
      wins: 0,
      away: false,
      targetId: idA,
    };

    const { ctx, logs } = makeCtx(hako, () => 0);
    processPetMonsterBattles(ctx, hako, () => 0);

    const recoverLogs = logs.filter(
      (l) =>
        l.event.kind === "qhako.monsterBattle" &&
        l.event.eventKey === "recover",
    );
    expect(recoverLogs).toHaveLength(0);
    expect(islB.petMonster?.hp).toBe(40);
  });

  it("[C17-02][C17-03] hides direction in ST manipulate/shipMove late logs, formats shipMove cleanly, and shows target island name", async () => {
    applyRuleset("qhako", {
      attackRestrictTurn: 0,
      unProtectionTurns: 0,
      giveupTurn: 999,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "OpSrc");
    const idB = await mustCreateIsland(hako, "OpDst");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.money = 50000;
    islA.turnsu = 100;
    islB.turnsu = 100;
    islB.evil = 100;

    const { rpx, rpy } = makeOrderedGrid();
    const { ctx, logs } = makeCtx(hako, () => 0);

    // 1) 通常怪獣操作
    executeQhakoCombatCommand(
      ctx,
      islA,
      {
        kind: coms.coms.manipulateMonster.id,
        target: idB,
        x: 0,
        y: 0,
        arg: 3,
      },
      100,
      rpx,
      rpy,
    );
    // 2) ST怪獣操作
    executeQhakoCombatCommand(
      ctx,
      islA,
      {
        kind: coms.coms.manipulateMonsterST.id,
        target: idB,
        x: 0,
        y: 0,
        arg: 4,
      },
      200,
      rpx,
      rpy,
    );
    // 3) 船全体移動
    executeShipCommand(
      ctx,
      islA,
      { kind: coms.coms.shipOrderAll.id, target: idB, x: 0, y: 0, arg: 5 },
      200,
    );

    const pubManip = logs.find(
      (l) =>
        l.event.kind === "qhako.event" &&
        l.event.eventKey === "manipulateMonster" &&
        l.mode === "public",
    );
    expect(pubManip).toBeDefined();
    if (pubManip) {
      const jaText = formatLogText(encodeLogEvent(pubManip.event), ja);
      const enText = formatLogText(encodeLogEvent(pubManip.event), en);
      expect(jaText).toBe("OpSrc島がOpDst島で怪獣操作を行いました。");
      expect(enText).toContain("OpSrc");
      expect(enText).toContain("OpDst");
    }

    const lateStManip = logs.find(
      (l) =>
        l.event.kind === "qhako.event" &&
        l.event.eventKey === "manipulateMonsterST" &&
        l.mode === "late",
    );
    expect(lateStManip).toBeDefined();
    if (lateStManip && lateStManip.event.kind === "qhako.event") {
      expect(lateStManip.event.amount).toBeUndefined();
      expect(lateStManip.event.island).toBe("");
      const jaText = formatLogText(encodeLogEvent(lateStManip.event), ja);
      const enText = formatLogText(encodeLogEvent(lateStManip.event), en);
      expect(jaText).toBe("何者かがOpDst島でST怪獣操作を行っているようです。");
      expect(jaText).not.toContain("4");
      expect(enText).toContain("Someone");
      expect(enText).toContain("OpDst");
    }

    const secretShipMove = logs.find(
      (l) =>
        l.event.kind === "qhako.event" &&
        l.event.eventKey === "shipMove" &&
        l.mode === "secret",
    );
    const lateShipMove = logs.find(
      (l) =>
        l.event.kind === "qhako.event" &&
        l.event.eventKey === "shipMove" &&
        l.mode === "late",
    );
    expect(secretShipMove).toBeDefined();
    expect(lateShipMove).toBeDefined();
    if (secretShipMove) {
      const jaText = formatLogText(encodeLogEvent(secretShipMove.event), ja);
      const enText = formatLogText(encodeLogEvent(secretShipMove.event), en);
      expect(jaText).toBe("OpSrc島がOpDst島で船全体移動を行いました。");
      expect(jaText).not.toContain("shipMove");
      expect(enText).toContain("Fleet Movement");
    }
    if (lateShipMove && lateShipMove.event.kind === "qhako.event") {
      expect(lateShipMove.event.amount).toBeUndefined();
      const jaText = formatLogText(encodeLogEvent(lateShipMove.event), ja);
      expect(jaText).toBe("何者かがOpDst島で船全体移動を行っているようです。");
      expect(jaText).not.toContain("5");
    }
  });

  it("[C17-04][C06-03][C06-04][C07-01] deduplicates missile monster/ship logs, differentiates ST ship damage/sink/balloonPop, logs Gold Ghost ST kill, and fixes LD sea/land log kinds", async () => {
    applyRuleset("qhako", {
      attackRestrictTurn: 0,
      unProtectionTurns: 0,
      giveupTurn: 999,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "MsAtk");
    const idB = await mustCreateIsland(hako, "MsDef");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    for (const isl of [islA, islB]) {
      isl.lands = makeEmptyLands();
      isl.lands[12][12] = { kind: LandKind.Town, value: 100 };
      isl.money = 100000;
      isl.weapon = 1000;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1111;
    }
    islA.lands[1][1] = { kind: LandKind.Base, value: 200 };
    const { rpx, rpy } = makeOrderedGrid();

    // 1) STミサイルでHP2艦船に命中 -> 損傷(missileShipDamage)のsecret+lateのみ。missile.hitは出ない
    islB.lands[4][4] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(0, 2, idB),
    };
    const run1 = makeCtx(hako, (n) => (n === 7 || n === 19 ? 0 : n - 1));
    executeQhakoMissileUnified(
      run1.ctx,
      islA,
      coms.coms.missileST.id,
      idB,
      4,
      4,
      1,
      50,
      rpx,
      rpy,
    );
    expect(run1.logs.some((l) => l.event.kind === "missile.hit")).toBe(false);
    const stDmgSecret = run1.logs.find(
      (l) =>
        l.event.kind === "qhako.event" &&
        l.event.eventKey === "missileShipDamage" &&
        l.mode === "secret",
    );
    const stDmgLate = run1.logs.find(
      (l) =>
        l.event.kind === "qhako.event" &&
        l.event.eventKey === "missileShipDamage" &&
        l.mode === "late",
    );
    expect(stDmgSecret).toBeDefined();
    expect(stDmgLate).toBeDefined();
    if (stDmgLate) {
      const textJa = formatLogText(encodeLogEvent(stDmgLate.event), ja);
      expect(textJa).toContain("何者か");
      expect(textJa).toContain("小型漁船(MsDef島所属)");
      expect(textJa).toContain("ダメージを受けました。");
      expect(textJa).not.toContain("壊滅");
    }

    // 2) 通常ミサイルでHP1艦船を撃沈 -> missileShipSink 1本のみ、missile.hit 二重出力なし
    islB.lands[4][4] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(0, 1, idB),
    };
    const run2 = makeCtx(hako, (n) => (n === 7 ? 0 : n - 1));
    executeQhakoMissileUnified(
      run2.ctx,
      islA,
      coms.coms.missilePP.id,
      idB,
      4,
      4,
      1,
      50,
      rpx,
      rpy,
    );
    expect(run2.logs.some((l) => l.event.kind === "missile.hit")).toBe(false);
    const sinkLogs = run2.logs.filter(
      (l) =>
        l.event.kind === "qhako.event" &&
        l.event.eventKey === "missileShipSink",
    );
    expect(sinkLogs).toHaveLength(1);
    expect(formatLogText(encodeLogEvent(sinkLogs[0].event), ja)).toBe(
      "--- (4, 4)の小型漁船(MsDef島所属)に命中。小型漁船(MsDef島所属)は沈没しました。",
    );

    // 3) STミサイルで海風船を割る -> balloonPop (secret + late) のみ
    islB.lands[4][5] = {
      kind: LandKind.BalloonS,
      value: encodeShipValue(1, 1, 0),
    };
    const run3 = makeCtx(hako, (n) => (n === 7 || n === 19 ? 0 : n - 1));
    executeQhakoMissileUnified(
      run3.ctx,
      islA,
      coms.coms.missileST.id,
      idB,
      4,
      5,
      1,
      50,
      rpx,
      rpy,
    );
    expect(run3.logs.some((l) => l.event.kind === "missile.hit")).toBe(false);
    const stPopLate = run3.logs.find(
      (l) =>
        l.event.kind === "qhako.event" &&
        l.event.eventKey === "balloonPop" &&
        l.mode === "late",
    );
    expect(stPopLate).toBeDefined();
    if (stPopLate) {
      expect(formatLogText(encodeLogEvent(stPopLate.event), ja)).toContain(
        "割れました。",
      );
    }

    // 4) 無所属海賊船の観念時に addShipSink が記録される ([C06-04])
    islB.lands[5][5] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 1, 0),
    };
    const run4 = makeCtx(hako, (n) => (n === 7 ? 0 : n - 1));
    executeQhakoMissileUnified(
      run4.ctx,
      islA,
      coms.coms.missilePP.id,
      idB,
      5,
      5,
      1,
      50,
      rpx,
      rpy,
    );
    expect(run4.shipSinks).toHaveLength(1);
    expect(run4.shipSinks[0]).toMatchObject({
      id: idA,
      shipKind: LandKind.Pirate,
      byMissile: true,
    });

    // 5) 怪獣撃破（通常弾・バイオ弾）で missile.hit / bioMissileHit が二重出力されない ([C06-03][C07-01])
    islB.lands[6][6] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 1),
    };
    const run5 = makeCtx(hako, (n) => (n === 7 ? 0 : n - 1));
    executeQhakoMissileUnified(
      run5.ctx,
      islA,
      coms.coms.missilePP.id,
      idB,
      6,
      6,
      1,
      50,
      rpx,
      rpy,
    );
    expect(
      run5.logs.filter((l) => l.event.kind === "missile.monsterKill"),
    ).toHaveLength(1);
    expect(run5.logs.some((l) => l.event.kind === "missile.hit")).toBe(false);

    islB.lands[6][7] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 1),
    };
    const run5b = makeCtx(hako, (n) => (n === 7 ? 0 : n - 1));
    executeQhakoMissileUnified(
      run5b.ctx,
      islA,
      coms.coms.bioMissile.id,
      idB,
      6,
      7,
      1,
      50,
      rpx,
      rpy,
    );
    expect(
      run5b.logs.filter((l) => l.event.kind === "missile.monsterKill"),
    ).toHaveLength(1);
    expect(
      run5b.logs.some(
        (l) =>
          l.event.kind === "qhako.event" &&
          l.event.eventKey === "bioMissileHit",
      ),
    ).toBe(false);

    // 6) ゴールドゴースト ST 撃破で recordMonsterKill が呼ばれ、goldMonumentSpawn のみ 1件出力 ([C06-03])
    islB.lands[7][7] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(31, 1),
    };
    const run6 = makeCtx(hako, (n) =>
      n === 4 || n === 7 || n === 19 ? 0 : n - 1,
    );
    executeQhakoMissileUnified(
      run6.ctx,
      islA,
      coms.coms.missileST.id,
      idB,
      7,
      7,
      1,
      50,
      rpx,
      rpy,
    );
    expect(run6.monsterKills).toEqual([
      { id: idA, targetId: idB, monsterKind: 31 },
    ]);
    expect(run6.logs.some((l) => l.event.kind === "missile.monsterKill")).toBe(
      false,
    );
    const goldLog = run6.logs.find(
      (l) =>
        l.event.kind === "qhako.event" &&
        l.event.eventKey === "goldMonumentSpawn",
    );
    expect(goldLog).toBeDefined();
    if (goldLog) {
      expect(formatLogText(encodeLogEvent(goldLog.event), ja)).toContain(
        "純金の碑が造られました。",
      );
    }

    // 7) LD/PLD: Oil は ldLand、Breakwater は ldSea ([C06-04])
    islB.lands[8][8] = { kind: LandKind.Oil, value: 0 };
    islB.lands[8][9] = { kind: LandKind.Breakwater, value: 1 };
    const run7 = makeCtx(hako, (n) => (n === 7 ? 0 : n - 1));
    executeQhakoMissileUnified(
      run7.ctx,
      islA,
      coms.coms.missilePLD.id,
      idB,
      8,
      8,
      1,
      50,
      rpx,
      rpy,
    );
    expect(run7.logs.some((l) => l.event.kind === "missile.ldLand")).toBe(true);
    expect(run7.logs.some((l) => l.event.kind === "missile.ldSea")).toBe(false);

    const run7b = makeCtx(hako, (n) => (n === 7 ? 0 : n - 1));
    executeQhakoMissileUnified(
      run7b.ctx,
      islA,
      coms.coms.missilePLD.id,
      idB,
      8,
      9,
      1,
      50,
      rpx,
      rpy,
    );
    expect(run7b.logs.some((l) => l.event.kind === "missile.ldSea")).toBe(true);

    // 8) 海風船の全 7 種追加効果ログ (money / food / flower / bigMissile / quake / seaGhost / goldGhost) ([C06-03])
    const balloonCases: Array<{
      roll: number;
      expectedKey: string;
      jaExpect: string;
    }> = [
      {
        roll: 10,
        expectedKey: "balloonMoney",
        jaExpect: "億円が降ってきました",
      },
      {
        roll: 25,
        expectedKey: "balloonFood",
        jaExpect: "食料が降ってきました",
      },
      {
        roll: 35,
        expectedKey: "balloonFlower",
        jaExpect: "大量のお花が降ってきました",
      },
      {
        roll: 65,
        expectedKey: "balloonBigMissile",
        jaExpect: "巨大隕石が現れました",
      },
      { roll: 75, expectedKey: "balloonQuake", jaExpect: "海風船が割れました" },
      {
        roll: 90,
        expectedKey: "balloonMonster",
        jaExpect: "怪獣シーゴーストが出現しました",
      },
      {
        roll: 99,
        expectedKey: "balloonMonster",
        jaExpect: "怪獣ゴールドゴーストが出現しました",
      },
    ];
    for (const tc of balloonCases) {
      islB.lands[9][9] = {
        kind: LandKind.BalloonS,
        value: encodeShipValue(1, 1, 0),
      };
      const r = makeCtx(hako, (n) => {
        if (n === 7) return 0;
        if (n === 100) return tc.roll;
        if (n === 10000) return 1234;
        if (n === 13) return 0;
        return n - 1;
      });
      executeQhakoMissileUnified(
        r.ctx,
        islA,
        coms.coms.missilePP.id,
        idB,
        9,
        9,
        1,
        50,
        rpx,
        rpy,
      );
      expect(r.logs.some((l) => l.event.kind === "missile.hit")).toBe(false);
      expect(
        r.logs.some(
          (l) =>
            l.event.kind === "qhako.event" &&
            l.event.eventKey === "missileShipSink",
        ),
      ).toBe(false);
      const bLog = r.logs.find(
        (l) =>
          l.event.kind === "qhako.event" && l.event.eventKey === tc.expectedKey,
      );
      expect(bLog).toBeDefined();
      if (bLog) {
        expect(formatLogText(encodeLogEvent(bLog.event), ja)).toContain(
          tc.jaExpect,
        );
      }
    }
  });

  it("[C16-01][C16-02] formats rocket launch failure as failed launch (not pad build) and formats autoTree cleanly", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "RocketForest");
    const isl = mustGetIsland(hako, id);
    isl.lands = makeFilledLands(LandKind.Plains, 0);
    isl.money = 50000;
    isl.weather = 1111;
    // ロケット台 LV1 (lv=12) で打ち上げ失敗させる (random(10) = 9 >= 1)
    isl.lands[2][2] = { kind: LandKind.Monument, value: 12 };
    // 森 lv=200 で自動伐採・再植林
    isl.lands[3][3] = { kind: LandKind.Forest, value: 200 };

    const { rpx, rpy } = makeOrderedGrid();
    const { ctx, logs } = makeCtx(hako, (n) => (n > 0 ? n - 1 : 0));

    executeSingleCommand(
      ctx,
      isl,
      { kind: coms.coms.monument.id, target: id, x: 2, y: 2, arg: 0 },
      rpx,
      rpy,
    );
    const rocketLog = logs.find((l) => l.event.kind === "qhako.rocket");
    expect(rocketLog).toBeDefined();
    if (rocketLog && rocketLog.event.kind === "qhako.rocket") {
      expect(rocketLog.event.launched).toBe(false);
      expect(rocketLog.event.failed).toBe(true);
      const jaText = formatLogText(encodeLogEvent(rocketLog.event), ja);
      const enText = formatLogText(encodeLogEvent(rocketLog.event), en);
      expect(jaText).toBe(
        "RocketForest島がロケットを打ち上げましたが、失敗しました。",
      );
      expect(jaText).not.toContain("建設");
      expect(enText).toContain("failed");
    }

    processEachHex(ctx, isl, rpx, rpy);
    const autoTreeLog = logs.find(
      (l) => l.event.kind === "qhako.event" && l.event.eventKey === "autoTree",
    );
    expect(autoTreeLog).toBeDefined();
    if (autoTreeLog) {
      const jaText = formatLogText(encodeLogEvent(autoTreeLog.event), ja);
      const enText = formatLogText(encodeLogEvent(autoTreeLog.event), en);
      expect(jaText).toBe("RocketForest島の森を伐採、新たに植林しました。");
      expect(jaText).not.toContain("autoTree");
      expect(enText).toContain("replanted");
    }
  });

  it("[C12-03][C12-05][C15-02][C17-05][C17-06][C17-07][C18-01][C18-02][C18-03] formats earthquake partial damage, starvation hugecity revert, expo milestone, megaMerge pair, onsen subsidence, nuke wideDamageOsen, eruption previous land, landName ship owner, emigration/bank/monsEvo, and generic qhako.event points", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "FmtAlpha");
    const idB = await mustCreateIsland(hako, "FmtBeta");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.lands = makeFilledLands(LandKind.Plains, 0);
    islB.lands = makeFilledLands(LandKind.Plains, 0);
    islA.money = 50000;
    islA.food = 50000;

    // 1) [C18-01] landName 艦船所属島名
    expect(landName(LandKind.FishSShip, 0, "ja", "FmtAlpha")).toBe(
      "小型漁船(FmtAlpha島所属)",
    );
    expect(landName(LandKind.FishSShip, 0, "en", "FmtAlpha")).toBe(
      "Small Fishing Boat (FmtAlpha Island)",
    );

    // 2) [C15-02] 博覧会マイルストーン (30/50/100/150万)
    const { ctx: prizeCtx, logs: prizeLogs } = makeCtx(hako, () => 0);
    islA.pop = 3000;
    evaluateIslandProsperityAndDisasterPrizes(prizeCtx, islA);
    const expoLog = prizeLogs.find(
      (l) => l.event.kind === "qhako.event" && l.event.eventKey === "expoAward",
    );
    expect(expoLog).toBeDefined();
    if (expoLog && expoLog.event.kind === "qhako.event") {
      expect(expoLog.event.amount).toBe(30);
      expect(formatLogText(encodeLogEvent(expoLog.event), ja)).toContain(
        "30万人達成記念の博覧会",
      );
    }

    // 3) [C12-03][C17-06] 地震一部損壊
    const { rpx, rpy } = makeOrderedGrid();
    islA.lands = makeFilledLands(LandKind.Plains, 0);
    // 震源 (5,5) の 1hex 隣に Factory lv=100 -> d=(0+3)*10=30, lv(100) >= 30+30 なので一部損壊(damaged:true)
    const adj1 = stepHex(5, 5, 1);
    islA.lands[adj1.sx][adj1.sy] = { kind: LandKind.Factory, value: 100 };
    const { ctx: eqCtx, logs: eqLogs } = makeCtx(hako, () => 0);
    processIslandDisastersAndPrizes(
      eqCtx,
      islA,
      rpx,
      rpy,
      { kind: 1, x: 5, y: 5 },
      true,
    );
    const eqHit = eqLogs.find((l) => l.event.kind === "disaster.earthquakeHit");
    expect(eqHit).toBeDefined();
    if (eqHit && eqHit.event.kind === "disaster.earthquakeHit") {
      expect(eqHit.event.damaged).toBe(true);
      expect(formatLogText(encodeLogEvent(eqHit.event), ja)).toContain(
        "地震により被害を受けました。",
      );
      expect(formatLogText(encodeLogEvent(eqHit.event), en)).toContain(
        "was damaged by the earthquake",
      );
    }
  });

  it("[C18-02] includes previous terrain name in eruptionStart log", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ErupAlpha");
    const islA = mustGetIsland(hako, idA);
    islA.lands = makeFilledLands(LandKind.Plains, 0);
    islA.lands[4][4] = { kind: LandKind.Town, value: 100 };
    const { rpx, rpy } = makeOrderedGrid();
    const { ctx: erupCtx, logs: erupLogs } = makeCtx(hako, () => 0);
    processIslandDisastersAndPrizes(
      erupCtx,
      islA,
      rpx,
      rpy,
      { kind: 8, x: 4, y: 4 },
      true,
    );
    const erupStart = erupLogs.find(
      (l) => l.event.kind === "disaster.eruptionStart",
    );
    expect(erupStart).toBeDefined();
    if (erupStart) {
      expect(formatLogText(encodeLogEvent(erupStart.event), ja)).toContain(
        "都市が山になりました。",
      );
      expect(formatLogText(encodeLogEvent(erupStart.event), en)).toContain(
        "turning the City into a Mountain",
      );
    }
  });

  it("[C12-05] formats starvation Hugecity reversion to Monument", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "StarvAlpha");
    const islA = mustGetIsland(hako, idA);
    islA.lands = makeFilledLands(LandKind.Plains, 0);
    islA.lands[3][3] = { kind: LandKind.Hugecity, value: 0 };
    islA.food = 0;
    const { rpx, rpy } = makeOrderedGrid();
    const { ctx: starvCtx, logs: starvLogs } = makeCtx(hako, (n) =>
      n === 4 ? 0 : n - 1,
    );
    processIslandDisastersAndPrizes(
      starvCtx,
      islA,
      rpx,
      rpy,
      undefined,
      false,
      true,
    );
    const starvHit = starvLogs.find(
      (l) =>
        l.event.kind === "disaster.starvationHit" &&
        l.event.landKind === LandKind.Hugecity,
    );
    expect(starvHit).toBeDefined();
    if (starvHit) {
      expect(formatLogText(encodeLogEvent(starvHit.event), ja)).toContain(
        "に戻ってしまいました。",
      );
      expect(formatLogText(encodeLogEvent(starvHit.event), en)).toContain(
        "reverting it to",
      );
    }
  });

  it("[C12-05][C17-05][C17-07][C18-03] formats megaMerge pair, onsen subsidence, nuke wideDamageOsen, emigration/bank/monsEvo, and generic qhako.event points", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "FmtAlpha");
    const idB = await mustCreateIsland(hako, "FmtBeta");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.lands = makeFilledLands(LandKind.Plains, 0);
    islB.lands = makeFilledLands(LandKind.Plains, 0);
    islA.money = 50000;
    islA.food = 50000;
    const { rpx, rpy } = makeOrderedGrid();

    // 4) [C12-05] 2マス合体 (megaMerge) 相手座標 + 地形名
    islA.lands = makeFilledLands(LandKind.Plains, 0);
    islA.lands[5][5] = { kind: LandKind.Town, value: 200 };
    const p2 = stepHex(5, 5, 1);
    islA.lands[p2.sx][p2.sy] = { kind: LandKind.Town, value: 200 };
    const { ctx: mergeCtx, logs: mergeLogs } = makeCtx(hako, () => 0);
    tryMergeGiantPairAtHex(islA, 5, 5, 201, 1, {
      ctx: mergeCtx,
      random: () => 0,
      strictPerl: true,
    });
    const mergeLog = mergeLogs.find(
      (l) => l.event.kind === "qhako.event" && l.event.eventKey === "megaMerge",
    );
    expect(mergeLog).toBeDefined();
    if (mergeLog) {
      const jaText = formatLogText(encodeLogEvent(mergeLog.event), ja);
      expect(jaText).toContain(`(${p2.sx}, ${p2.sy})`);
      expect(jaText).toContain("巨大都市");
    }

    // 5) [C12-05][C18-03] 温泉地盤沈下 (旧地形名 + 座標、"(0)"なし)
    islA.lands = makeFilledLands(LandKind.Plains, 0);
    islA.lands[6][6] = { kind: LandKind.Farm, value: 10 };
    const onsenAdj = stepHex(6, 6, 1);
    islA.lands[onsenAdj.sx][onsenAdj.sy] = { kind: LandKind.Waste, value: 20 };
    const { ctx: onsenCtx, logs: onsenLogs } = makeCtx(hako, () => 0);
    processHexOnsenSubsidence(onsenCtx, islA, 6, 6);
    const onsenLog = onsenLogs.find(
      (l) =>
        l.event.kind === "qhako.event" && l.event.eventKey === "onsenEvent",
    );
    expect(onsenLog).toBeDefined();
    if (onsenLog) {
      const jaText = formatLogText(encodeLogEvent(onsenLog.event), ja);
      expect(jaText).toBe(
        "FmtAlpha島(6, 6)の農場は温泉のくみ上げすぎにより海の中へ沈みました。",
      );
      expect(jaText).not.toContain("（0）");
    }

    // 6) [C18-03] 核広域汚染 (wideDamageOsen)
    islA.lands = makeFilledLands(LandKind.Plains, 0);
    const ring2 = stepHex(5, 5, 7);
    islA.lands[ring2.sx][ring2.sy] = { kind: LandKind.Farm, value: 10 };
    const { ctx: nukeCtx, logs: nukeLogs } = makeCtx(hako, () => 0);
    wideDamageQhako(nukeCtx, islA, 5, 5, true);
    const osenLog = nukeLogs.find(
      (l) =>
        l.event.kind === "qhako.event" &&
        l.event.eventKey === "wideDamageOsen" &&
        Array.isArray(l.event.point) &&
        l.event.point[0] === ring2.sx &&
        l.event.point[1] === ring2.sy,
    );
    expect(osenLog).toBeDefined();
    if (osenLog) {
      expect(formatLogText(encodeLogEvent(osenLog.event), ja)).toBe(
        `FmtAlpha島(${ring2.sx}, ${ring2.sy})の荒地は放射能で汚染しました。`,
      );
    }

    // 7) [C17-07] 移民 (送り先島名 + 単位), 銀行漂着 (単位), 育成怪獣進化 (前後怪獣名)
    islA.lands = makeFilledLands(LandKind.Plains, 0);
    islA.lands[2][2] = { kind: LandKind.Town, value: 40 };
    islB.lands = makeEmptyLands();
    islB.lands[2][2] = { kind: LandKind.Town, value: 10 };
    const { ctx: emigCtx, logs: emigLogs } = makeCtx(hako, () => 0);
    executeQhakoCommand(
      emigCtx,
      islA,
      { kind: coms.coms.emigration.id, target: idB, x: 2, y: 2, arg: 0 },
      -100,
      rpx,
      rpy,
    );
    const emigLog = emigLogs.find(
      (l) =>
        l.event.kind === "qhako.event" && l.event.eventKey === "emigration",
    );
    expect(emigLog).toBeDefined();
    if (emigLog) {
      expect(formatLogText(encodeLogEvent(emigLog.event), ja)).toBe(
        "FmtAlpha島がFmtBeta島に2000人もの移民を送りこみました。",
      );
    }

    const bankJa = formatLogText(
      encodeLogEvent({
        v: 1,
        kind: "qhako.event",
        eventKey: "missileBankReward",
        island: "FmtAlpha",
        amount: 5000,
      }),
      ja,
    );
    expect(bankJa).toBe(
      "FmtAlpha島にどこからともなく5000億円ものお金が漂着しました。FmtAlpha島は快く受けとったようです。",
    );

    islA.esa = 1;
    islA.petMonster = {
      name: "Pochi",
      imageUrl: "",
      kind: 7,
      special: 0,
      stage: 1,
      hp: 30,
      maxHp: 30,
      atk: 10,
      def: 10,
      spd: 10,
      exp: 0,
      wins: 0,
      away: false,
      targetId: 0,
    };
    const { ctx: evoCtx, logs: evoLogs } = makeCtx(hako, () => 0);
    executePetMonsterCommand(
      evoCtx,
      islA,
      { kind: coms.coms.monsFeed.id, target: idA, x: 0, y: 0, arg: 0 },
      100,
    );
    const evoLog = evoLogs.find(
      (l) => l.event.kind === "qhako.event" && l.event.eventKey === "monsEvo",
    );
    expect(evoLog).toBeDefined();
    if (evoLog) {
      expect(formatLogText(encodeLogEvent(evoLog.event), ja)).toBe(
        "FmtAlpha島で怪獣に餌を与えるを行い怪獣キングいのらの元怪獣が怪獣いのらに突然変異しました。",
      );
    }

    // 8) [C17-05] 汎用フォーマッタの point 表示が 8 種固定でなく全イベントで機能する
    const fireExtJa = formatLogText(
      encodeLogEvent({
        v: 1,
        kind: "qhako.event",
        eventKey: "fireExtinguish",
        island: "FmtAlpha",
        point: [3, 4],
      }),
      ja,
    );
    const fireExtEn = formatLogText(
      encodeLogEvent({
        v: 1,
        kind: "qhako.event",
        eventKey: "fireExtinguish",
        island: "FmtAlpha",
        point: [3, 4],
      }),
      en,
    );
    expect(fireExtJa).toContain("(3, 4)");
    expect(fireExtEn).toContain("(3, 4)");
  });
});
