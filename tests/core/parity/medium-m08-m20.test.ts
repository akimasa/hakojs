import { afterEach, describe, expect, it } from "vitest";
import { computeCampInfoList } from "../../../src/core/community";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import {
  encodeMonsterValue,
  encodeShipValue,
  shipSpec,
} from "../../../src/core/hex";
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
import { ORDER_FLAG_AUTO_MONSTER_MISSILE } from "../../../src/core/turn/economy";
import { turnMain } from "../../../src/core/turn/engine";
import { evaluatePreHexQhakoEvents } from "../../../src/core/turn/qhakoEvents";
import { spawnKInoraMultiHex } from "../../../src/core/turn/qhakoMonsters";
import { processShipSpawns } from "../../../src/core/turn/qhakoShips";
import {
  executeOceanCommand,
  executeSpaceCommand,
} from "../../../src/core/turn/submaps";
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

function safeRandom(n: number): number {
  return n > 0 ? n - 1 : 0;
}

function collectPublicEvents(hako: Hakojima): LogEvent[] {
  const out: LogEvent[] = [];
  for (const entry of hako.logData.getLog()) {
    const parsed = parseLogEvent(entry.log);
    if (parsed) out.push(parsed);
  }
  return out;
}

function makeSimpleCtx(
  hako: Hakojima,
  random: (n: number) => number,
  warMode = false,
): { ctx: TurnContext; events: LogEvent[] } {
  const events: LogEvent[] = [];
  const islandMemo: TurnContext["islandMemo"] = {};
  for (const isl of hako.islands) {
    islandMemo[isl.id] = createIslandMemo();
  }
  const ctx: TurnContext = {
    hako,
    turn: hako.islandTurn,
    warMode,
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

describe("qhako 5.54 parity (M08..M20)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("M08: preserves trailing user commands on SpecialSPP and expandPrepare2AllWaste, clears >commandMax waste cells, and trims at turn end", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "QueueIsl");
    const isl = mustGetIsland(hako, id);
    isl.lands = makeEmptyLands();
    isl.lands[0][0] = { kind: LandKind.Town, value: 100 };
    isl.lands[5][5] = { kind: LandKind.Plains, value: 0 };
    isl.lands[1][1] = {
      kind: LandKind.MonsShip,
      value: encodeShipValue(0, 2, id),
    };
    // 敵対海賊船2隻 → COM_SPECIAL_SPP が2件先頭挿入される
    isl.lands[2][2] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 3, 99),
    };
    isl.lands[2][3] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 3, 99),
    };
    isl.money = 50000;
    isl.food = 50000;
    isl.turnsu = 100;
    isl.evil = 100;

    // コマンド枠 (commandMax=30) をすべてユーザー命令で埋める（先頭はターン消費する植林、末尾にマーカー命令）
    isl.commands = Array.from({ length: settings.commandMax }, (_, idx) => ({
      kind: coms.coms.plant.id,
      target: id,
      x: 5,
      y: idx === settings.commandMax - 1 ? 15 : 5,
      arg: idx === settings.commandMax - 1 ? 77 : 0,
    }));

    turnMain(hako, { random: safeRandom });

    // COM_SPECIAL_SPP 2件はターン非消費で消化され、ユーザー命令1件だけ実行されるので
    // 末尾マーカー (arg=77, y=15) は押し出されず 29番目 (index 28) に残存する
    expect(isl.commands).toHaveLength(settings.commandMax);
    expect(
      isl.commands.some((c) => c.arg === 77 && c.x === 5 && c.y === 15),
    ).toBe(true);

    // 2) 全荒地地ならし (prepare2 arg=22): commandMax(30) を超える 35 マスの荒地を一括消化しつつ末尾命令も保持
    const hako2 = new Hakojima();
    const id2 = await mustCreateIsland(hako2, "WasteAllIsl");
    const isl2 = mustGetIsland(hako2, id2);
    isl2.lands = makeEmptyLands();
    isl2.lands[0][0] = { kind: LandKind.Town, value: 100 };
    isl2.lands[10][10] = { kind: LandKind.Plains, value: 0 };
    let placed = 0;
    for (let x = 1; x < 8 && placed < 35; x++) {
      for (let y = 1; y < 8 && placed < 35; y++) {
        isl2.lands[x][y] = { kind: LandKind.Waste, value: 0 };
        placed++;
      }
    }
    isl2.money = 90000;
    isl2.food = 50000;
    isl2.commands = Array.from({ length: settings.commandMax }, (_, idx) =>
      idx === 0
        ? {
            kind: coms.coms.prepare2.id,
            target: id2,
            x: 0,
            y: 0,
            arg: 22,
          }
        : {
            kind: coms.coms.plant.id,
            target: id2,
            x: 10,
            y: idx === settings.commandMax - 1 ? 14 : 10,
            arg: idx === settings.commandMax - 1 ? 88 : 0,
          },
    );

    turnMain(hako2, { random: safeRandom });

    const remainingWaste = isl2.lands
      .flat()
      .filter((c) => c.kind === LandKind.Waste).length;
    expect(remainingWaste).toBe(0);
    expect(isl2.commands).toHaveLength(settings.commandMax);
    expect(
      isl2.commands.some((c) => c.arg === 88 && c.x === 10 && c.y === 14),
    ).toBe(true);
  });

  it("M09: clears orphaned underground slot exits at turn end and allows re-digging Dokan at the same coordinates", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "DokanIsl");
    const isl = mustGetIsland(hako, id);
    isl.lands = makeEmptyLands();
    isl.lands[0][0] = { kind: LandKind.Town, value: 100 };
    isl.lands[4][4] = { kind: LandKind.Plains, value: 0 };
    isl.money = 50000;
    isl.food = 50000;

    // 1ターン目: (4,4) に土管を掘る
    const { ctx } = makeSimpleCtx(hako, safeRandom);
    const dig1 = executeUndergroundCommand(
      ctx,
      isl,
      { kind: coms.coms.dokan.id, target: id, x: 4, y: 4, arg: 0 },
      500,
    );
    expect(dig1).toBe(1);
    expect(isl.underground).toHaveLength(1);
    expect(isl.underground[0].x).toBe(4);
    expect(isl.underground[0].y).toBe(4);

    // 災害等で (4,4) の土管が平地へ消滅 → ターン終了時に出口座標が (-1, -1) へクリアされる
    isl.lands[4][4] = { kind: LandKind.Plains, value: 0 };
    turnMain(hako, { random: safeRandom });
    expect(isl.underground[0].x).toBe(-1);
    expect(isl.underground[0].y).toBe(-1);

    // 翌ターン: 同一座標 (4,4) に再度「土管を掘る」コマンドを実行すると成功しスロット再利用される
    isl.lands[4][4] = { kind: LandKind.Plains, value: 0 };
    isl.commands[0] = {
      kind: coms.coms.dokan.id,
      target: id,
      x: 4,
      y: 4,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(isl.lands[4][4].kind).toBe(LandKind.Dokan);
    expect(isl.underground).toHaveLength(1);
    expect(isl.underground[0].x).toBe(4);
    expect(isl.underground[0].y).toBe(4);
  });

  it("M11: shares BF kinoraFlg across Battle Fields so KInora spawns on only one BF and emits monsterAppear log", async () => {
    applyRuleset("qhako", { giveupTurn: 999, turnPrizeUnit: 100 });
    const hako = new Hakojima();
    await mustCreateIsland(hako, "NormalIsl");
    const bf1Res = createBattleField(hako, "BF1", { preset: 1 });
    const bf2Res = createBattleField(hako, "BF2", { preset: 1 });
    if (!bf1Res.ok || !bf2Res.ok) {
      throw new Error("Failed to create Battle Fields");
    }
    const bf1 = mustGetIsland(hako, bf1Res.id);
    const bf2 = mustGetIsland(hako, bf2Res.id);
    bf1.lands = makeEmptyLands();
    bf2.lands = makeEmptyLands();
    // ターン300になるよう299に設定してターン進行
    hako.islandTurn = 299;

    turnMain(hako, { random: safeRandom });

    const bf1Has = bf1.lands.flat().some((c) => c.kind === LandKind.KInora);
    const bf2Has = bf2.lands.flat().some((c) => c.kind === LandKind.KInora);
    expect(Number(bf1Has) + Number(bf2Has)).toBe(1);

    const appearLogs = collectPublicEvents(hako).filter(
      (e) => e.kind === "disaster.monsterAppear" && e.monsterKind === 36,
    );
    expect(appearLogs).toHaveLength(1);
  });

  it("M12: computeCampInfoList includes Lv3 SS Defence (+200 military) and excludes id>90 BF islands", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "CampA");
    const islA = mustGetIsland(hako, idA);
    islA.ally = 1;
    islA.lands = makeEmptyLands();
    islA.lands[2][2] = { kind: LandKind.Defence, value: 3 }; // SS 防衛施設 -> MissileK +1 (+200)
    islA.lands[2][3] = { kind: LandKind.Defence, value: 2 }; // S 防衛施設 -> 0
    islA.weapon = 50;
    islA.prize = "0,";

    // isBattleField 未設定でも id > 90 の BF 島は集計から除外される
    const bfId = await mustCreateIsland(hako, "ImplicitBF");
    const bfIsl = mustGetIsland(hako, bfId);
    bfIsl.id = 95;
    bfIsl.isBattleField = false;
    bfIsl.ally = 1;
    bfIsl.weapon = 9999;

    const camps = computeCampInfoList(hako);
    expect(camps).toHaveLength(1);
    expect(camps[0].islandCount).toBe(1);
    expect(camps[0].totalMilitary).toBe(1 * 200 + 50);
  });

  it("M13: auto monster missile (order & 16) ignores KInora and logs command.cancel.noMoney when money is insufficient for Monster", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });

    // 1) KInora のみの島では自動怪獣誘導弾は発動せず資金消費されない
    const hako1 = new Hakojima();
    const id1 = await mustCreateIsland(hako1, "KInoraAutoIsl");
    const isl1 = mustGetIsland(hako1, id1);
    isl1.lands = makeEmptyLands();
    isl1.lands[0][0] = { kind: LandKind.Town, value: 100 };
    isl1.lands[1][1] = { kind: LandKind.Base, value: 50 };
    spawnKInoraMultiHex(isl1, 8, 8, 5, 60);
    isl1.orderFlags = ORDER_FLAG_AUTO_MONSTER_MISSILE;
    isl1.money = 5000;
    isl1.food = 50000;
    isl1.missileA = 0;

    turnMain(hako1, { random: safeRandom });
    expect(isl1.missileA).toBe(0);

    // 2) 通常怪獣がいて資金不足のときは command.cancel.noMoney ログが出力される
    const hako2 = new Hakojima();
    const id2 = await mustCreateIsland(hako2, "NoMoneyAutoIsl");
    const isl2 = mustGetIsland(hako2, id2);
    isl2.lands = makeEmptyLands();
    isl2.lands[0][0] = { kind: LandKind.Town, value: 100 };
    isl2.lands[1][1] = { kind: LandKind.Base, value: 50 };
    isl2.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    isl2.orderFlags = ORDER_FLAG_AUTO_MONSTER_MISSILE;
    isl2.money = 100; // MGM cost 1000 未満
    isl2.food = 50000;
    isl2.commands[0] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };

    turnMain(hako2, { random: safeRandom });
    const noMoneyLogs = collectPublicEvents(hako2).filter(
      (e) =>
        e.kind === "command.cancel.noMoney" &&
        e.comId === coms.coms.missileMGM.id,
    );
    expect(noMoneyLogs.length).toBeGreaterThanOrEqual(1);
  });

  it("M14: terrestrial fireStation requires full 600 pre-check cost while deducting 300 on build", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });

    // money=599 -> 600未満のため資金不足で中止
    const hakoLow = new Hakojima();
    const idLow = await mustCreateIsland(hakoLow, "FireLow");
    const islLow = mustGetIsland(hakoLow, idLow);
    islLow.lands = makeEmptyLands();
    islLow.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islLow.lands[3][3] = { kind: LandKind.Plains, value: 0 };
    islLow.money = 599;
    islLow.food = 50000;
    islLow.commands[0] = {
      kind: coms.coms.fireStation.id,
      target: idLow,
      x: 3,
      y: 3,
      arg: 0,
    };
    turnMain(hakoLow, { random: safeRandom });
    expect(islLow.lands[3][3].kind).toBe(LandKind.Plains);
    expect(
      collectPublicEvents(hakoLow).some(
        (e) =>
          e.kind === "command.cancel.noMoney" &&
          e.comId === coms.coms.fireStation.id,
      ),
    ).toBe(true);

    // money=600 -> 事前チェック通過、建築成功かつ実消費は半額の300
    const hakoOk = new Hakojima();
    const idOk = await mustCreateIsland(hakoOk, "FireOk");
    const islOk = mustGetIsland(hakoOk, idOk);
    islOk.lands = makeEmptyLands();
    islOk.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islOk.lands[3][3] = { kind: LandKind.Plains, value: 0 };
    islOk.money = 600;
    islOk.food = 50000;
    islOk.commands[0] = {
      kind: coms.coms.fireStation.id,
      target: idOk,
      x: 3,
      y: 3,
      arg: 0,
    };
    turnMain(hakoOk, { random: safeRandom });
    expect(islOk.lands[3][3].kind).toBe(LandKind.Fire);
    // 維持費3億などが差し引かれても300億消費ベース (600 - 300 - 維持費 = 297) であり全額600消費ではない
    expect(islOk.money).toBeGreaterThanOrEqual(290);
    expect(islOk.money).toBeLessThanOrEqual(310);
  });

  it("M15: emits public colonyLaunch event log with target name when colonyDrop is launched", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0, giveupTurn: 999 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ColonySrc");
    const idB = await mustCreateIsland(hako, "ColonyDst");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.lands = makeEmptyLands();
    islA.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islB.lands = makeEmptyLands();
    islB.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islA.money = 90000;
    islA.food = 50000;
    islA.weapon = 500;
    islA.turnsu = 100;
    islA.evil = 100;
    const p = parsePrize(islA.prize);
    p.flags |= 512;
    islA.prize = formatPrize(p);
    islB.turnsu = 100;
    islB.evil = 100;
    islB.weather = 14; // 晴れ

    islA.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 0,
    };

    turnMain(hako, { random: safeRandom });

    const launchLog = collectPublicEvents(hako).find(
      (e) => e.kind === "qhako.event" && e.eventKey === "colonyLaunch",
    );
    expect(launchLog).toBeDefined();
    if (launchLog && launchLog.kind === "qhako.event") {
      expect(launchLog.island).toBe("ColonySrc");
      expect(launchLog.target).toBe("ColonyDst");
      const jaText = formatLogText(JSON.stringify(launchLog), ja);
      expect(jaText).toContain("スペースコロニー");
      expect(jaText).toContain("ColonyDst島");
    }
  });

  it("M16: passes ctx.hako to isAntiNukeDisabled and isSurvivalMode inside missile.ts so world overrides take effect", async () => {
    // グローバル settings.gameMode は normal のまま、hako.community.settingsOverrides.gameModeFlags で war + survival を上書き
    applyRuleset("qhako", {
      gameMode: "normal",
      attackRestrictTurn: 0,
      giveupTurn: 999,
    });
    const hako = new Hakojima();
    hako.community.settingsOverrides = {
      ...(hako.community.settingsOverrides ?? {}),
      gameModeFlags: {
        war: true,
        survival: true,
        tournament: 0,
      },
    };
    const idA = await mustCreateIsland(hako, "OverrideSrc");
    const idB = await mustCreateIsland(hako, "OverrideDst");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.lands = makeEmptyLands();
    islA.lands[0][0] = { kind: LandKind.Town, value: 100 };
    // NCM は労力 9 を消費するため Lv5基地2基 (発射可能数10) を配置
    islA.lands[1][1] = { kind: LandKind.Base, value: 200 };
    islA.lands[1][2] = { kind: LandKind.Base, value: 200 };
    islB.lands = makeEmptyLands();
    islB.lands[0][0] = { kind: LandKind.Town, value: 100 }; // MissileK=0 (<30)
    islB.lands[5][5] = { kind: LandKind.Town, value: 100 };
    islA.money = 90000;
    islA.food = 50000;
    islA.weapon = 5000;
    islA.turnsu = 100;
    islA.evil = 100;
    islB.turnsu = 100;
    islB.evil = 100;

    const hitSafeRandom = (n: number) =>
      n === 7 || n === 19 ? 0 : safeRandom(n);
    // 1) war オーバーライドにより反核運動が無効化され、MissileK<30 の島にも NCM が発射される
    islA.commands[0] = {
      kind: coms.coms.missileNCM.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: hitSafeRandom });
    expect(
      collectPublicEvents(hako).some(
        (e) => e.kind === "qhako.event" && e.eventKey === "antiNukeBlock",
      ),
    ).toBe(false);
    expect(islA.missileA).toBeGreaterThanOrEqual(1);

    // 2) survival オーバーライドにより連続発射時の他島5発上限が解除される
    const prevMissileA = islA.missileA;
    // Lv5基地2基 (10発発射可能)
    islA.lands[1][2] = { kind: LandKind.Base, value: 200 };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 8, // 通常は5発に制限されるが survival では8発撃てる
    };
    turnMain(hako, { random: hitSafeRandom });
    expect(islA.missileA - prevMissileA).toBe(9);
  });

  it("M17 & M18: handles war-mode weapon shortage (noBase + return 0) and emits ocean missileSummary with non-Island target label", async () => {
    applyRuleset("qhako", { gameMode: "war" });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SubMsA");
    const islA = mustGetIsland(hako, idA);
    const p = parsePrize(islA.prize);
    p.flags |= 512;
    islA.prize = formatPrize(p);

    // 宇宙基地・地上基地を配置
    hako.spaceMap.grid[1][1] = {
      kind: LandKind.SpaceBase,
      value: 100,
      value2: 0,
      nation: idA,
    };
    islA.lands = makeEmptyLands();
    islA.lands[1][1] = { kind: LandKind.Base, value: 50 };
    islA.money = 10000;

    // 戦争モードで weapon < unitCost(20): 宇宙・海域とも missile.noBase を出力して return 0
    islA.weapon = 10;
    const spaceShort = makeSimpleCtx(hako, () => 0, true);
    const resSpaceShort = executeSpaceCommand(
      spaceShort.ctx,
      islA,
      { kind: coms.coms.spaceMissilePP.id, target: idA, x: 4, y: 4, arg: 2 },
      200,
    );
    expect(resSpaceShort).toBe(0);
    expect(spaceShort.events.some((e) => e.kind === "missile.noBase")).toBe(
      true,
    );

    const oceanShort = makeSimpleCtx(hako, () => 0, true);
    const resOceanShort = executeOceanCommand(
      oceanShort.ctx,
      islA,
      { kind: coms.coms.oceanMissilePP.id, target: idA, x: 4, y: 4, arg: 2 },
      200,
    );
    expect(resOceanShort).toBe(0);
    expect(oceanShort.events.some((e) => e.kind === "missile.noBase")).toBe(
      true,
    );

    // 海域ミサイル発射成功時: qhako.missileSummary が出力され、海域/Ocean 表記で整形される
    islA.weapon = 500;
    hako.oceanMap.grid[4][4] = { kind: LandKind.OceanIsland, value: 0 };
    const oceanHit = makeSimpleCtx(hako, () => 0, true);
    const resOceanHit = executeOceanCommand(
      oceanHit.ctx,
      islA,
      { kind: coms.coms.oceanMissilePP.id, target: idA, x: 4, y: 4, arg: 2 },
      200,
    );
    expect(resOceanHit).toBe(1);
    const summary = oceanHit.events.find(
      (e) => e.kind === "qhako.missileSummary",
    );
    expect(summary).toBeDefined();
    if (summary && summary.kind === "qhako.missileSummary") {
      expect(summary.target).toBe("海域");
      expect(summary.fired).toBe(2);
      expect(summary.intercepted).toBe(2);
      const jaText = formatLogText(JSON.stringify(summary), ja);
      const enText = formatLogText(JSON.stringify(summary), en);
      expect(jaText).toContain("海域(4, 4)");
      expect(jaText).not.toContain("海域島");
      expect(enText).toContain("Ocean (4, 4)");
    }
  });

  it("M19: spawns WingDragon (14000), IceFloe (11000), and CoupleRock (12000) with order=1 and Perl HshipHP", async () => {
    applyRuleset("qhako");
    const cases: Array<{
      eveVal: number;
      expectedKind: LandKind;
      expectedHp: number;
    }> = [
      { eveVal: 5, expectedKind: LandKind.WingDragon, expectedHp: 4 },
      { eveVal: 15, expectedKind: LandKind.IceFloe, expectedHp: 1 },
      { eveVal: 35, expectedKind: LandKind.CoupleRock, expectedHp: 2 },
    ];

    for (const { eveVal, expectedKind, expectedHp } of cases) {
      const hako = new Hakojima();
      const id = await mustCreateIsland(hako, `Scenic${eveVal}`);
      const isl = mustGetIsland(hako, id);
      isl.lands = makeEmptyLands();
      isl.lands[0][0] = { kind: LandKind.Town, value: 100 };
      isl.police = 1; // 犯罪抑止
      const rpx = Array.from(
        { length: settings.islandSize * settings.islandSize },
        (_, i) => i % settings.islandSize,
      );
      const rpy = Array.from(
        { length: settings.islandSize * settings.islandSize },
        (_, i) => Math.floor(i / settings.islandSize),
      );
      let hundredCalls = 0;
      const rand = (n: number) => {
        if (n === 100) {
          hundredCalls++;
          // 1回目: 良性イベント判定 (< 5) -> 0
          // 2回目: eve 値
          return hundredCalls === 1 ? 0 : eveVal;
        }
        return n - 1;
      };
      const { ctx, events } = makeSimpleCtx(hako, rand);
      evaluatePreHexQhakoEvents(ctx, isl, rpx, rpy);

      // Perl hako-turn.cgi:4787-4795, 6283-6325: doEachHex 前では予約フラグのみ立て、
      // doIslandProcess の processShipSpawns (shipAppear) で配置＋出現ログ出力される
      expect(
        isl.lands.flat().find((c) => c.kind === expectedKind),
      ).toBeUndefined();
      processShipSpawns(ctx, isl);

      const spawned = isl.lands.flat().find((c) => c.kind === expectedKind);
      expect(spawned).toBeDefined();
      if (spawned) {
        const spec = shipSpec(spawned.value);
        expect(spec.order).toBe(1);
        expect(spec.hp).toBe(expectedHp);
        expect(spawned.value).toBe(10000 + expectedHp * 1000);
      }
      expect(
        events.some(
          (e) =>
            e.kind === "qhako.shipEvent" &&
            e.eventKey === "appeared" &&
            e.shipKind === expectedKind,
        ),
      ).toBe(true);
    }
  });

  it("M20: executes delayed commands even when the sender island becomes frozen (predelete) before executeTurn", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "FrozenSender");
    const idB = await mustCreateIsland(hako, "DelayedTarget");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.predelete = true; // 発信元島が管理人あずかり（凍結中）
    islB.lands = makeEmptyLands();
    islB.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islB.lands[4][4] = { kind: LandKind.Town, value: 100 };
    islB.money = 50000;
    islB.food = 50000;

    hako.delayedCommands.push({
      id: 1,
      executeTurn: hako.islandTurn + 1,
      turn2: hako.islandTurn,
      islandId: idA,
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 4,
      y: 4,
      arg: 0,
    });

    turnMain(hako, { random: safeRandom });

    expect(hako.delayedCommands).toHaveLength(0);
    expect(
      collectPublicEvents(hako).some(
        (e) => e.kind === "qhako.event" && e.eventKey === "colonyDrop",
      ),
    ).toBe(true);
  });
});
