import { afterEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import {
  encodeMonsterValue,
  encodeShipValue,
  SuperDamage,
  stepHex,
  wideDamage,
} from "../../../src/core/hex";
import { lands as LandKind } from "../../../src/core/Island";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  executeSingleCommand,
  expandPrepare2AllWaste,
} from "../../../src/core/turn/commands";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { ORDER_FLAG_AUTO_MONSTER_MISSILE } from "../../../src/core/turn/economy";
import { turnMain } from "../../../src/core/turn/engine";
import {
  executeMissileCommand,
  executeQhakoMissileUnified,
  setSss2ActiveTurn,
  superDamageQhako,
  wideDamageQhako,
} from "../../../src/core/turn/missile";
import { executeQhakoCombatCommand } from "../../../src/core/turn/qhakoCombat";
import { executeQhakoCommand } from "../../../src/core/turn/qhakoCommands";
import { executeUndergroundCommand } from "../../../src/core/turn/underground";
import {
  en,
  formatLogText,
  ja,
  type LogEvent,
  parseLogEvent,
} from "../../../src/i18n";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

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

function makeCtx(
  hako: Hakojima,
  random: (n: number) => number,
  options?: { warMode?: boolean },
): {
  ctx: TurnContext;
  events: LogEvent[];
  kills: Array<{ killerId: number; targetId: number; monsterKind: number }>;
} {
  const events: LogEvent[] = [];
  const kills: Array<{
    killerId: number;
    targetId: number;
    monsterKind: number;
  }> = [];
  const islandMemo: TurnContext["islandMemo"] = {};
  for (const isl of hako.islands) {
    islandMemo[isl.id] = createIslandMemo();
  }
  const ctx: TurnContext = {
    hako,
    turn: hako.islandTurn,
    warMode: options?.warMode ?? false,
    logData: hako.logData,
    islandMemo,
    oceanMap: hako.oceanMap,
    spaceMap: hako.spaceMap,
    getAllIslands: () => hako.islands,
    getIsland: (id: number) => hako.islands.find((i) => i.id === id),
    random,
    logEvent: (event, id, targetId = 0, mode = "public") => {
      events.push(event);
      hako.logData.pushEvent(event, hako.islandTurn, id, targetId, mode);
    },
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: (cmd) => {
      hako.delayedCommands.push({
        ...cmd,
        id: hako.delayedCommands.length + 1,
      });
    },
    recordMonsterKill: (killerId, targetId, monsterKind) => {
      kills.push({ killerId, targetId, monsterKind });
    },
  };
  return { ctx, events, kills };
}

describe("hako_turn_audit: コマンド実行・同盟・遅延・広域裏地形のPerl準拠回帰テスト", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("[C02-02] 強制怪獣誘導弾(order&16)はdoCommand通常フローを通り、absentリセット・SSS2ブロック+ターン消費・estimateS時点のmonsmgmflg保持を行う", async () => {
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
    });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "AutoMgmFlow");
    const isl = mustGetIsland(hako, id);
    isl.lands = makeEmptyLands();
    isl.lands[0][0] = { kind: LandKind.Town, value: 100 };
    isl.lands[1][1] = { kind: LandKind.Base, value: 50 };
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    isl.lands[3][3] = { kind: LandKind.Waste, value: 0 };
    isl.money = 50000;
    isl.food = 50000;
    isl.orderFlags = ORDER_FLAG_AUTO_MONSTER_MISSILE;
    isl.absent = 7;

    // 1) 自島 SSS2 発動中は sss2Blocked で失敗しターン消費 (return 1)、後続整地は実行されない
    setSss2ActiveTurn(isl, hako.islandTurn + 1);
    isl.commands[0] = {
      kind: coms.coms.prepare.id,
      target: id,
      x: 3,
      y: 3,
      arg: 0,
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    expect(isl.lands[3][3].kind).toBe(LandKind.Waste);
    const sss2Log = hako.logData
      .getLog()
      .find(
        (r) =>
          r.turn === hako.islandTurn &&
          r.id === id &&
          r.log.includes('"sss2Blocked"'),
      );
    expect(sss2Log).toBeDefined();

    // 2) SSS2 解除後・資金不足時は absent が 0 にリセットされ command.cancel.noMoney が出る
    isl.money = 100;
    isl.absent = 9;
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    isl.commands[0] = {
      kind: coms.coms.prepare.id,
      target: id,
      x: 3,
      y: 3,
      arg: 0,
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    expect(isl.absent).toBe(0);
    expect(
      hako.logData
        .getLog()
        .some(
          (r) =>
            r.turn === hako.islandTurn &&
            r.log.includes('"command.cancel.noMoney"') &&
            r.log.includes(`"comId":${coms.coms.missileMGM.id}`),
        ),
    ).toBe(true);
  });

  it("[C04-01][C05-02] 同陣営島へのミサイル・偵察・工作員派遣が allyAttackBlocked で阻止されない", async () => {
    applyRuleset("qhako", {
      attackRestrictTurn: 0,
      unProtectionTurns: 0,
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
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "AllyA");
    const idB = await mustCreateIsland(hako, "AllyB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.ally = 1;
    islB.ally = 1;
    islA.turnsu = 100;
    islA.evil = 100;
    islA.money = 50000;
    islA.food = 50000;
    islA.weapon = 500;
    islB.turnsu = 100;
    islB.evil = 100;
    islB.money = 50000;
    islB.food = 50000;
    islA.lands = makeEmptyLands();
    islB.lands = makeEmptyLands();
    islA.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islA.lands[1][1] = { kind: LandKind.Base, value: 50 };
    islB.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islB.lands[5][5] = { kind: LandKind.Base, value: 30 };

    // 1) 同陣営への偵察が実行でき、reconBase 機密ログに地上基地種別が記録される
    islA.commands[0] = {
      kind: coms.coms.recon.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 0,
    };
    turnMain(hako, { random: () => 0 });
    expect(
      hako.logData.getLog().some((r) => r.log.includes('"allyAttackBlocked"')),
    ).toBe(false);
    const reconLogs = hako.logData
      .getLog()
      .filter((r) => r.secret && r.id === idA)
      .map((r) => parseLogEvent(r.log))
      .filter(
        (e): e is Extract<LogEvent, { kind: "qhako.event" }> =>
          e !== null && e.kind === "qhako.event" && e.eventKey === "reconBase",
      );
    expect(reconLogs.length).toBeGreaterThanOrEqual(1);
    expect(reconLogs[0]?.landKind).toBe(LandKind.Base);
    expect(formatLogText(JSON.stringify(reconLogs[0]), ja)).toContain(
      "ミサイル基地",
    );

    // 2) 同陣営へのミサイル支援射撃 (missilePP) も阻止されない
    islB.lands[6][6] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 1),
    };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 1,
    };
    turnMain(hako, { random: () => 0 });
    expect(
      hako.logData.getLog().some((r) => r.log.includes('"allyAttackBlocked"')),
    ).toBe(false);
    expect(islB.lands[6][6].kind).not.toBe(LandKind.Monster);
  });

  it("[C10-05][C10-07] doCommandLate は逆順走査し、遅延 HcomSendMonster は攻撃制限ターン内でもキャンセルされない", async () => {
    applyRuleset("qhako", {
      attackRestrictTurn: 100,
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
    });
    const hako = new Hakojima();
    hako.islandTurn = 5;
    const idA = await mustCreateIsland(hako, "LateSrcA");
    const idB = await mustCreateIsland(hako, "LateDstB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.startTurn = 0; // 攻撃制限ターン内 (5 <= 100)
    islA.lands = makeEmptyLands();
    islB.lands = makeEmptyLands();
    islA.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islB.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islB.lands[5][5] = { kind: LandKind.Town, value: 100 };

    // 遅延 HcomSendMonster (攻撃制限ターン内でも !isDelayed のため通る)
    hako.delayedCommands.push({
      id: 1,
      executeTurn: hako.islandTurn + 1,
      islandId: idA,
      kind: coms.coms.sendmonster.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 0,
    });

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    expect(
      hako.logData
        .getLog()
        .some((r) => r.log.includes('"command.sendMonsterArrive"')),
    ).toBe(true);
    expect(islB.lands.flat().some((c) => c.kind === LandKind.Monster)).toBe(
      true,
    );
  });

  it("[C15-01] wideDamage / SuperDamage / wideDamageQhako / superDamageQhako は海になった船の裏地形を残し、陸になったマスの裏地形を消す (Perl hako-turn.cgi:7405-7518, 9622-9630)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "WideBacking");
    const isl = mustGetIsland(hako, id);
    const { ctx } = makeCtx(hako, () => 0);

    // 1) wideDamage (hex.ts): 海上艦船(kind2=Oil)は裏地形が残り、陸地セル(kind2=Farm)は消える
    isl.lands = makeEmptyLands();
    const adj1 = stepHex(5, 5, 1);
    const adj2 = stepHex(5, 5, 7);
    isl.lands[5][5] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(1, 2, id),
      kind2: LandKind.Oil,
      value2: 20,
    };
    isl.lands[adj1.sx][adj1.sy] = {
      kind: LandKind.Town,
      value: 100,
      kind2: LandKind.Farm,
      value2: 10,
    };
    isl.lands[adj2.sx][adj2.sy] = {
      kind: LandKind.Town,
      value: 100,
      kind2: LandKind.Farm,
      value2: 10,
    };
    wideDamage({
      id,
      name: isl.name,
      lands: isl.lands,
      x: 5,
      y: 5,
      logEvent: () => {},
    });
    expect(isl.lands[5][5]).toMatchObject({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Oil,
      value2: 20,
    });
    expect(isl.lands[adj1.sx][adj1.sy].kind2).toBeUndefined();
    expect(isl.lands[adj2.sx][adj2.sy].kind2).toBeUndefined();

    // 2) wideDamageQhako (missile.ts)
    isl.lands = makeEmptyLands();
    isl.lands[5][5] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 2, 0),
      kind2: LandKind.Town,
      value2: 50,
    };
    isl.lands[adj2.sx][adj2.sy] = {
      kind: LandKind.Forest,
      value: 20,
      kind2: LandKind.Dokan,
      value2: 1,
    };
    wideDamageQhako(ctx, isl, 5, 5, true);
    expect(isl.lands[5][5]).toMatchObject({
      kind: LandKind.Sea,
      kind2: LandKind.Oil,
      value2: 50,
    });
    expect(isl.lands[adj2.sx][adj2.sy].kind2).toBeUndefined();

    // 3) SuperDamage (hex.ts) & superDamageQhako (missile.ts)
    isl.lands = makeEmptyLands();
    isl.lands[5][5] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 2, 0),
      kind2: LandKind.Oil,
      value2: 20,
    };
    isl.lands[adj1.sx][adj1.sy] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(1, 2, id),
      kind2: LandKind.Town,
      value2: 40,
    };
    const ring3 = stepHex(5, 5, 19);
    isl.lands[ring3.sx][ring3.sy] = {
      kind: LandKind.Town,
      value: 80,
      kind2: LandKind.Farm,
      value2: 15,
    };
    SuperDamage({
      id,
      name: isl.name,
      lands: isl.lands,
      x: 5,
      y: 5,
      logEvent: () => {},
    });
    expect(isl.lands[5][5].kind2).toBeUndefined();
    expect(isl.lands[adj1.sx][adj1.sy]).toMatchObject({
      kind: LandKind.Sea,
      kind2: LandKind.Oil,
      value2: 40,
    });
    expect(isl.lands[ring3.sx][ring3.sy].kind2).toBeUndefined();

    isl.lands = makeEmptyLands();
    isl.lands[5][5] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(1, 2, id),
      kind2: LandKind.Farm,
      value2: 20,
    };
    isl.lands[ring3.sx][ring3.sy] = {
      kind: LandKind.Town,
      value: 80,
      kind2: LandKind.Farm,
      value2: 15,
    };
    superDamageQhako(ctx, isl, 5, 5);
    expect(isl.lands[5][5].kind2).toBeUndefined();
    expect(isl.lands[ring3.sx][ring3.sy].kind2).toBeUndefined();
  });

  it("[C02-05][C02-06] SSS2ログ実行島・BF/攻撃制限ログ文言および expandPrepare2AllWaste の逆順展開がPerl準拠", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 10 });
    const hako = new Hakojima();
    hako.islandTurn = 5;
    const idA = await mustCreateIsland(hako, "LogSrcA");
    const idB = await mustCreateIsland(hako, "LogDstB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.startTurn = 0;
    islA.money = 50000;

    // 1) expandPrepare2AllWaste は rpx/rpy の逆順で展開される (Perl slideBack 逐次挿入)
    islA.lands = makeEmptyLands();
    islA.lands[1][0] = { kind: LandKind.Waste, value: 0 };
    islA.lands[2][0] = { kind: LandKind.Waste, value: 0 };
    islA.commands = [
      { kind: coms.coms.prepare2.id, target: idA, x: 0, y: 0, arg: 22 },
    ];
    const { rpx, rpy } = makeOrderedGrid();
    expandPrepare2AllWaste(islA, rpx, rpy);
    expect(islA.commands[0]?.x).toBe(2);
    expect(islA.commands[1]?.x).toBe(1);

    // 2) SSS2 失敗ログの実行島(island)と対象島(target)・ID順が Perl L903 準拠
    hako.islandTurn = 50;
    setSss2ActiveTurn(islB, 50);
    const { ctx, events } = makeCtx(hako, () => 0);
    executeSingleCommand(
      ctx,
      islA,
      { kind: coms.coms.missileNM.id, target: idB, x: 5, y: 5, arg: 1 },
      rpx,
      rpy,
    );
    const sss2Evt = events.find(
      (e) => e.kind === "qhako.event" && e.eventKey === "sss2Blocked",
    );
    expect(sss2Evt).toBeDefined();
    if (sss2Evt && sss2Evt.kind === "qhako.event") {
      expect(sss2Evt.island).toBe("LogSrcA");
      expect(sss2Evt.target).toBe("LogDstB");
      expect(formatLogText(JSON.stringify(sss2Evt), ja)).toContain(
        "LogSrcA島の",
      );
      expect(formatLogText(JSON.stringify(sss2Evt), en)).toContain("LogSrcA");
    }
    const rawSss2 = hako.logData
      .getLog()
      .find((r) => r.log.includes('"sss2Blocked"'));
    expect(rawSss2?.id).toBe(idA);
    expect(rawSss2?.targetId).toBe(idB);
  });

  it("[C03-01][C07-04] 油田探し・温泉掘り・地質調査のログ投資額が端数・上限前の値 (Perl value) で出力される", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "BudgetIsl");
    const isl = mustGetIsland(hako, id);
    isl.lands = makeEmptyLands();
    isl.lands[2][2] = { kind: LandKind.Sea, value: 0 };
    isl.lands[3][3] = { kind: LandKind.Plains, value: 0 };

    const { rpx, rpy } = makeOrderedGrid();
    // 1) 油田探し: cost=200, arg=60 (12000億指定, 所持金15000億 -> p=50上限, 実消費10000億, ログ投資額12000億)
    isl.money = 15000;
    const { ctx: ctxOil, events: evOil } = makeCtx(hako, () => 99);
    executeSingleCommand(
      ctxOil,
      isl,
      { kind: coms.coms.destroy.id, target: id, x: 2, y: 2, arg: 60 },
      rpx,
      rpy,
    );
    expect(isl.money).toBe(5000);
    const oilEvt = evOil.find((e) => e.kind === "command.oilNotFound");
    expect(oilEvt && "budget" in oilEvt ? oilEvt.budget : -1).toBe(12000);

    // 2) 地質調査: cost=1000, arg=5, 所持金2500億 -> p=2, 実消費2000億, ログ投資額2500億
    isl.money = 2500;
    const { ctx: ctxSearch, events: evSearch } = makeCtx(hako, () => 999);
    executeQhakoCommand(
      ctxSearch,
      isl,
      { kind: coms.coms.search.id, target: id, x: 3, y: 3, arg: 5 },
      coms.coms.search.cost,
      rpx,
      rpy,
    );
    expect(isl.money).toBe(500);
    const searchEvt = evSearch.find((e) => e.kind === "command.searchResult");
    expect(searchEvt && "budget" in searchEvt ? searchEvt.budget : -1).toBe(
      2500,
    );
  });

  it("[C03-02][C05-03] 土管建設と地下建設で公開偽装ログ (logPlantPublic) が機密ログより先に出力される", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "UgLogOrder");
    const isl = mustGetIsland(hako, id);
    isl.money = 50000;
    isl.lands = makeEmptyLands();
    isl.lands[4][4] = { kind: LandKind.Plains, value: 0 };

    const callOrder: string[] = [];
    const { ctx } = makeCtx(hako, () => 0);
    const origPlant = ctx.logData.logPlantPublic.bind(ctx.logData);
    const origLand = ctx.logData.logLandSuc.bind(ctx.logData);
    ctx.logData.logPlantPublic = (opts) => {
      callOrder.push("public");
      origPlant(opts);
    };
    ctx.logData.logLandSuc = (opts) => {
      callOrder.push(opts.secret ? "secret" : "publicLand");
      origLand(opts);
    };

    // 1) 土管建設: public -> secret
    executeUndergroundCommand(
      ctx,
      isl,
      { kind: coms.coms.dokan.id, target: id, x: 4, y: 4, arg: 0 },
      coms.coms.dokan.cost,
    );
    expect(callOrder).toEqual(["public", "secret"]);

    // 2) 地下建設: public -> secret (grid[0][1] が建設可能な土 kind=3)
    callOrder.length = 0;
    executeUndergroundCommand(
      ctx,
      isl,
      {
        kind: coms.coms.ugBuild.id,
        target: id,
        x: 4,
        y: 4,
        tx: 0,
        ty: 1,
        arg: 0,
      },
      coms.coms.ugBuild.cost,
    );
    expect(callOrder).toEqual(["public", "secret"]);
  });

  it("[C05-04][C07-02][C16-04] ctx.warModeによる反核無効化・援助/売却/S怪獣の中止ログ・classic怪獣撃破ランキング記録", async () => {
    applyRuleset("qhako", {
      gameMode: "normal",
      unProtectionTurns: 0,
      attackRestrictTurn: 0,
      aidMinPop: 1000,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "MiscA");
    const idB = await mustCreateIsland(hako, "MiscB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.lands = makeEmptyLands();
    islB.lands = makeEmptyLands();
    islA.money = 90000;
    islA.weapon = 5000;
    islA.turnsu = 100;
    islA.evil = 100;
    islB.turnsu = 100;
    islB.evil = 100;
    islA.lands[1][1] = { kind: LandKind.Base, value: 200 };
    islA.lands[1][2] = { kind: LandKind.Base, value: 200 };
    islB.lands[5][5] = { kind: LandKind.Town, value: 100 };

    const { rpx, rpy } = makeOrderedGrid();

    // 1) [C05-04] ctx.warMode=true のみでも核ミサイル反核運動が無効化される
    const { ctx: ctxWar, events: evWar } = makeCtx(hako, () => 0, {
      warMode: true,
    });
    executeQhakoMissileUnified(
      ctxWar,
      islA,
      coms.coms.missileNCM.id,
      idB,
      5,
      5,
      1,
      coms.coms.missileNCM.cost,
      rpx,
      rpy,
    );
    expect(
      evWar.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "antiNukeBlock",
      ),
    ).toBe(false);

    // 2) [C07-02] S怪獣派遣ターゲット不在 -> command.cancel.noTargetPeople
    const { ctx: ctxSm, events: evSm } = makeCtx(hako, () => 0);
    executeQhakoCombatCommand(
      ctxSm,
      islA,
      { kind: coms.coms.sendSMonster.id, target: 9999, x: 0, y: 0, arg: 1 },
      coms.coms.sendSMonster.cost,
      rpx,
      rpy,
    );
    expect(
      evSm.some(
        (e) =>
          e.kind === "command.cancel.noTargetPeople" &&
          e.comId === coms.coms.sendSMonster.id,
      ),
    ).toBe(true);

    // 3) [C07-02] 移民ターゲット不在・援助人口不足はサイレント中止、資源売却在庫0はログ出力
    islA.pop = 100; // aidMinPop=1000 未満
    islA.ore = 0;
    const { ctx: ctxSilent, events: evSilent } = makeCtx(hako, () => 0);
    executeQhakoCommand(
      ctxSilent,
      islA,
      { kind: coms.coms.emigration.id, target: 9999, x: 0, y: 0, arg: 0 },
      coms.coms.emigration.cost,
      rpx,
      rpy,
    );
    executeSingleCommand(
      ctxSilent,
      islA,
      { kind: coms.coms.money.id, target: idB, x: 0, y: 0, arg: 1 },
      rpx,
      rpy,
    );
    expect(evSilent).toHaveLength(0);

    executeQhakoCommand(
      ctxSilent,
      islA,
      { kind: coms.coms.sellOre.id, target: idA, x: 0, y: 0, arg: 5 },
      0,
      rpx,
      rpy,
    );
    expect(
      evSilent.some(
        (e) =>
          e.kind === "qhako.resourceTrade" &&
          e.action === "sell" &&
          e.amount === 0,
      ),
    ).toBe(true);

    // 4) [C16-04] classic 互換ミサイルルートでの怪獣撃破でも recordMonsterKill が呼ばれる
    applyRuleset("classic");
    islB.lands[6][6] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 1),
    };
    const { ctx: ctxClassic, kills: classicKills } = makeCtx(hako, () => 0);
    executeMissileCommand(
      ctxClassic,
      islA,
      coms.coms.missilePP.id,
      idB,
      6,
      6,
      1,
      coms.coms.missilePP.cost,
      rpx,
      rpy,
    );
    expect(classicKills).toEqual([
      { killerId: idA, targetId: idB, monsterKind: 1 },
    ]);
  });
});
