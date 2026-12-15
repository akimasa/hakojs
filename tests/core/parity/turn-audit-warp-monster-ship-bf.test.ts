import { afterEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import {
  bigMonsterSpec,
  camouflageLands,
  encodeBigMonsterValue,
  encodeMonsterValue,
  encodeShipValue,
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
import { processIslandDisastersAndPrizes } from "../../../src/core/turn/disasters";
import {
  resetBattleFieldStatus,
  turnMain,
} from "../../../src/core/turn/engine";
import {
  executeQhakoMissileUnified,
  setSss1Active,
} from "../../../src/core/turn/missile";
import { evaluatePreHexQhakoEvents } from "../../../src/core/turn/qhakoEvents";
import {
  processQhakoMonsters,
  spawnKInoraMultiHex,
} from "../../../src/core/turn/qhakoMonsters";
import {
  executeShipCommand,
  processQhakoShips,
  processShipSpawns,
} from "../../../src/core/turn/qhakoShips";
import { en, formatLogText, ja, type LogEvent } from "../../../src/i18n";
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
  };
  return { ctx, events };
}

describe("hako_turn_audit: ワープ・野生怪獣・艦船出現/行動・BF制御のPerl準拠回帰テスト", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("[C22-03][C06-02] ミサイル転移装置着弾時に転送先島へ warpMissileArrive (logMWarp) を出力し深海化する", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idAtk = await mustCreateIsland(hako, "WarpAtk");
    const idMid = await mustCreateIsland(hako, "WarpMid");
    const idDst = await mustCreateIsland(hako, "WarpDst");
    const islAtk = mustGetIsland(hako, idAtk);
    const islMid = mustGetIsland(hako, idMid);
    const islDst = mustGetIsland(hako, idDst);

    islAtk.lands = makeEmptyLands();
    islMid.lands = makeEmptyLands();
    islDst.lands = makeEmptyLands();
    islAtk.money = 50000;
    islAtk.turnsu = 100;
    islAtk.evil = 100;
    islMid.turnsu = 100;
    islMid.evil = 100;
    islDst.turnsu = 100;
    islDst.evil = 100;

    islAtk.lands[1][1] = { kind: LandKind.Base, value: 0 };
    islMid.lands[5][5] = { kind: LandKind.Warp, value: idDst };
    islDst.lands[6][6] = { kind: LandKind.WarpR, value: 1 };
    const destAdj = stepHex(6, 6, 1);
    islDst.lands[destAdj.sx][destAdj.sy] = { kind: LandKind.Town, value: 100 };

    const { rpx, rpy } = makeOrderedGrid();
    const { ctx, events } = makeCtx(hako, () => 0);
    executeQhakoMissileUnified(
      ctx,
      islAtk,
      coms.coms.missilePP.id,
      idMid,
      5,
      5,
      1,
      coms.coms.missilePP.cost,
      rpx,
      rpy,
    );

    expect(islDst.lands[destAdj.sx][destAdj.sy].kind).toBe(LandKind.Sea);
    expect(islDst.lands[destAdj.sx][destAdj.sy].value).toBe(0);

    const arriveEvt = events.find(
      (e) => e.kind === "qhako.event" && e.eventKey === "warpMissileArrive",
    );
    expect(arriveEvt).toBeDefined();
    if (arriveEvt && arriveEvt.kind === "qhako.event") {
      expect(arriveEvt.island).toBe("WarpAtk");
      expect(arriveEvt.target).toBe("WarpDst");
      expect(arriveEvt.point).toEqual([destAdj.sx, destAdj.sy]);
      const jaText = formatLogText(JSON.stringify(arriveEvt), ja);
      const enText = formatLogText(JSON.stringify(arriveEvt), en);
      expect(jaText).toContain("WarpDst島");
      expect(jaText).toContain("ミサイル");
      expect(jaText).toContain("WarpAtk島");
      expect(enText).toContain("WarpDst");
      expect(enText).toContain("missile");
    }
  });

  it("[C21-06] 怪獣・艦船の転移装置踏破時は成否に関わらず先に吸い込まれログ (logWarpMons) を出力する", async () => {
    applyRuleset("qhako", { unProtectionTurns: 100 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "WarpSrc");
    const idB = await mustCreateIsland(hako, "WarpBlocked");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.turnsu = 100;
    islA.evil = 100;
    islB.turnsu = 100;
    islB.evil = 100;
    islA.lands = makeEmptyLands();
    islB.lands = makeEmptyLands();

    // 転送先島に転移装置を置き、周囲6ヘクスをすべて山で埋めて転送失敗(no_space)にする
    islB.lands[5][5] = { kind: LandKind.Warp, value: idA };
    for (let d = 1; d <= 6; d++) {
      const p = stepHex(5, 5, d);
      islB.lands[p.sx][p.sy] = { kind: LandKind.Mountain, value: 0 };
    }

    // 1) 怪獣の転移装置踏破（no_space 失敗時でも warpMonsterEnter -> warpMonsterMiss の順で出力）
    islA.lands[4][4] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 5),
    };
    const monNext = stepHex(4, 4, 1);
    islA.lands[monNext.sx][monNext.sy] = { kind: LandKind.Warp, value: idB };
    (islA as { manipulate?: number }).manipulate = 1;

    const { rpx, rpy } = makeOrderedGrid();
    const { ctx: ctxMon, events: evMon } = makeCtx(hako, () => 0);
    processQhakoMonsters(ctxMon, hako, islA, rpx, rpy, {
      skipOverloadSpawn: true,
    });

    const enterIdx = evMon.findIndex(
      (e) => e.kind === "qhako.event" && e.eventKey === "warpMonsterEnter",
    );
    const missIdx = evMon.findIndex(
      (e) => e.kind === "qhako.event" && e.eventKey === "warpMonsterMiss",
    );
    expect(enterIdx).toBeGreaterThanOrEqual(0);
    expect(missIdx).toBeGreaterThan(enterIdx);
    const enterEvt = evMon[enterIdx];
    if (enterEvt) {
      expect(formatLogText(JSON.stringify(enterEvt), ja)).toContain(
        "時空の狭間に吸い込まれました",
      );
    }

    // 2) 艦船の転移装置踏破（no_space 失敗時でも warpEnter -> warpMonsterMiss の順で出力）
    islA.lands = makeEmptyLands();
    islA.lands[4][4] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(1, 2, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    islA.lands[monNext.sx][monNext.sy] = { kind: LandKind.Warp, value: idB };
    (islA as { shipMoveM?: number; shipMoveMid?: number }).shipMoveM = 1;
    (islA as { shipMoveM?: number; shipMoveMid?: number }).shipMoveMid = idA;

    const { ctx: ctxShip, events: evShip } = makeCtx(hako, () => 0);
    processQhakoShips(ctxShip, islA, rpx, rpy, {
      skipUpkeep: true,
      skipSpawns: true,
    });

    const shipEnterIdx = evShip.findIndex(
      (e) => e.kind === "qhako.shipEvent" && e.eventKey === "warpEnter",
    );
    const shipMissIdx = evShip.findIndex(
      (e) => e.kind === "qhako.event" && e.eventKey === "warpMonsterMiss",
    );
    expect(shipEnterIdx).toBeGreaterThanOrEqual(0);
    expect(shipMissIdx).toBeGreaterThan(shipEnterIdx);
    const shipEnterEvt = evShip[shipEnterIdx];
    if (shipEnterEvt) {
      expect(formatLogText(JSON.stringify(shipEnterEvt), ja)).toContain(
        "時空の狭間に吸い込まれました",
      );
    }
  });

  it("[C10-02][C11-03][C12-04] BF島では通常怪獣が移動/回復/成敗されず、resetBattleFieldStatus が vprizes/disasterCount を初期化する", async () => {
    applyRuleset("qhako", {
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
    const bf = createBattleField(hako, "BFTest");
    expect(bf.ok).toBe(true);
    if (!bf.ok) return;
    const bfIsl = mustGetIsland(hako, bf.id);
    bfIsl.lands = makeEmptyLands();
    bfIsl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(30, 1), // 回復いのら(special=9), HP=1
    };
    const adj = stepHex(5, 5, 1);
    bfIsl.lands[adj.sx][adj.sy] = { kind: LandKind.Plains, value: 0 };
    bfIsl.vprizes = [1, 2, 0];
    bfIsl.disasterCount = 7;

    turnMain(hako, { random: () => 0 });

    // 通常怪獣は移動も回復も成敗もされず (5,5) に HP=1 のまま留まる
    expect(bfIsl.lands[5][5].kind).toBe(LandKind.Monster);
    expect(bfIsl.lands[5][5].value).toBe(encodeMonsterValue(30, 1));
    // resetBattleFieldStatus により vprizes / disasterCount も初期化される
    expect(bfIsl.vprizes).toEqual([]);
    expect(bfIsl.disasterCount).toBe(0);

    // 直接呼び出しでも初期化されることを確認
    bfIsl.vprizes = [3];
    bfIsl.disasterCount = 5;
    resetBattleFieldStatus(bfIsl);
    expect(bfIsl.vprizes).toEqual([]);
    expect(bfIsl.disasterCount).toBe(0);
  });

  it("[C11-02] S怪獣派遣 (HcomSSendMonster) を受けた島の既存怪獣が移動スキップされない", async () => {
    applyRuleset("qhako", {
      unProtectionTurns: 0,
      attackRestrictTurn: 0,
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
    const idA = await mustCreateIsland(hako, "SSendSrc");
    const idB = await mustCreateIsland(hako, "SSendDst");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    islA.turnsu = 100;
    islA.evil = 100;
    islA.money = 50000;
    islA.weapon = 5000;
    islB.turnsu = 100;
    islB.evil = 100;
    islB.lands = makeEmptyLands();
    // 周囲6ヘクスすべて平地にして必ず1歩動ける状態にする
    islB.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 5),
    };
    for (let d = 1; d <= 6; d++) {
      const p = stepHex(5, 5, d);
      islB.lands[p.sx][p.sy] = { kind: LandKind.Plains, value: 0 };
    }
    islB.lands[10][10] = { kind: LandKind.Town, value: 100 };
    islA.lands[10][10] = { kind: LandKind.Town, value: 100 };

    // A から B へ S怪獣派遣を実行（command.sendMonster ログが出るが memo.monstersend は増えない）
    islA.commands[0] = {
      kind: coms.coms.sendSMonster.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 1,
    };

    turnMain(hako, { random: () => 0 });

    // 既存怪獣がスキップされず移動し、元マス (5,5) が荒地になっていること
    expect(islB.lands[5][5].kind).toBe(LandKind.Waste);
  });

  it("[C11-05] 霧怪獣 (special=8) は生マップセルへ永続 cell.fog を書き込まず、消滅後は霧が解除される", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "FogMonIsl");
    const isl = mustGetIsland(hako, id);
    isl.turnsu = 100;
    isl.evil = 100;
    isl.lands = makeEmptyLands();
    // 反撃いのら (kind=18, special=8) を周囲海で動けない状態で配置
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(18, 5),
    };
    const adj = stepHex(5, 5, 1);
    isl.lands[adj.sx][adj.sy] = { kind: LandKind.Sea, value: 0 };

    const { rpx, rpy } = makeOrderedGrid();
    const { ctx } = makeCtx(hako, () => 0);
    processQhakoMonsters(ctx, hako, isl, rpx, rpy, { skipOverloadSpawn: true });

    // 生マップセルに fog が永続書き込みされないこと
    expect(isl.lands[5][5].fog).toBeUndefined();
    expect(isl.lands[adj.sx][adj.sy].fog).toBeUndefined();

    // 一方、存在中の表示用 camouflageLands では動的に霧が掛かる
    const camBefore = camouflageLands(isl.lands, { isOwner: true });
    expect(camBefore[adj.sx][adj.sy].fog).toBe(true);

    // 怪獣消滅後は霧が完全に消える
    isl.lands[5][5] = { kind: LandKind.Waste, value: 0 };
    const camAfter = camouflageLands(isl.lands, { isOwner: true });
    expect(camAfter[adj.sx][adj.sy].fog).toBeUndefined();
  });

  it("[C21-02] 究想いのら他島飛来は既存究想いのらがいる島でも飛来し、kinoraFly/kinoraArrive に島名・踏み潰し地形名を記録する", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "KFlyA");
    const idB = await mustCreateIsland(hako, "KFlyB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.turnsu = 100;
    islA.evil = 100;
    islB.turnsu = 100;
    islB.evil = 100;
    islA.lands = makeEmptyLands();
    islB.lands = makeEmptyLands();

    spawnKInoraMultiHex(islA, 3, 3, 0, 20);
    // 飛来先 islB の (7,7) 付近に既に別個体 KInora がいるが、Perl L10146-10160 は重複除外しない
    spawnKInoraMultiHex(islB, 7, 8, 5, 30);
    islB.lands[7][7] = { kind: LandKind.Town, value: 120 };

    const { rpx, rpy } = makeOrderedGrid();
    const { ctx, events } = makeCtx(hako, (n) =>
      n === settings.islandSize ? 7 : n === hako.islands.length ? 1 : 0,
    );
    processQhakoMonsters(ctx, hako, islA, rpx, rpy, {
      skipOverloadSpawn: true,
    });

    expect(islB.lands[7][7].kind).toBe(LandKind.KInora);
    expect(bigMonsterSpec(islB.lands[7][7].value).limit).toBe(5);

    const flyEvt = events.find(
      (e) => e.kind === "qhako.event" && e.eventKey === "kinoraFly",
    );
    const arriveEvt = events.find(
      (e) => e.kind === "qhako.event" && e.eventKey === "kinoraArrive",
    );
    expect(flyEvt).toBeDefined();
    expect(arriveEvt).toBeDefined();
    if (flyEvt) {
      expect(formatLogText(JSON.stringify(flyEvt), ja)).toContain("KFlyB島");
    }
    if (arriveEvt && arriveEvt.kind === "qhako.event") {
      expect(arriveEvt.landKind).toBe(LandKind.Town);
      expect(formatLogText(JSON.stringify(arriveEvt), ja)).toContain("都市");
    }
  });

  it("[C21-03] 分裂いのら (kind=27, HP=1) が分裂消滅しても移動先防衛施設の広域自爆や通常移動ログが実行される", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0, dBaseAuto: 1 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SplitIsl");
    const isl = mustGetIsland(hako, id);
    isl.turnsu = 100;
    isl.evil = 100;
    isl.lands = makeEmptyLands();

    // 1) 防衛施設踏破時に HP=1 分裂消滅 (random(2)===0) でも防衛施設自爆が発火する
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(27, 1),
    };
    const nextPt = stepHex(5, 5, 1);
    isl.lands[nextPt.sx][nextPt.sy] = { kind: LandKind.Defence, value: 0 };
    (isl as { manipulate?: number }).manipulate = 1;

    const { rpx, rpy } = makeOrderedGrid();
    const { ctx: ctxDef, events: evDef } = makeCtx(hako, () => 0);
    processQhakoMonsters(ctxDef, hako, isl, rpx, rpy, {
      skipOverloadSpawn: true,
    });

    expect(evDef.some((e) => e.kind === "growth.monsterDbaseTrigger")).toBe(
      true,
    );
    // 防衛施設の広域自爆 (wideDamage) により周囲1hexの元マス(5,5)も水没する
    expect(isl.lands[5][5].kind).toBe(LandKind.Sea);

    // 2) 通常平地踏破時に HP=1 分裂消滅でも移動ログ (growth.monsterTrample) が出力され両マス荒地化する
    isl.lands = makeEmptyLands();
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(27, 1),
    };
    isl.lands[nextPt.sx][nextPt.sy] = { kind: LandKind.Town, value: 50 };
    (isl as { manipulate?: number }).manipulate = 1;

    const { ctx: ctxTrample, events: evTrample } = makeCtx(hako, () => 0);
    processQhakoMonsters(ctxTrample, hako, isl, rpx, rpy, {
      skipOverloadSpawn: true,
    });

    expect(evTrample.some((e) => e.kind === "growth.monsterTrample")).toBe(
      true,
    );
    expect(isl.lands[5][5].kind).toBe(LandKind.Waste);
    expect(isl.lands[nextPt.sx][nextPt.sy].kind).toBe(LandKind.Waste);
  });

  it("[C21-04] 究想いのら撃破報酬およびカネゴン/リッチいのらの資金加算が maxMoney で即時クランプされない", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0, maxMoney: 99999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "MoneyClampIsl");
    const isl = mustGetIsland(hako, id);
    isl.turnsu = 100;
    isl.evil = 100;
    isl.money = 99500;
    isl.lands = makeEmptyLands();

    // 1) 究想いのら撃破 (+20000)
    spawnKInoraMultiHex(isl, 6, 6, 5, 1);
    const outer = stepHex(6, 6, 1);
    isl.lands[outer.sx][outer.sy].value = encodeBigMonsterValue(0, 1, 0, 1);
    (isl as { lastKInoraDamageId?: number }).lastKInoraDamageId = id;

    const { rpx, rpy } = makeOrderedGrid();
    const { ctx } = makeCtx(hako, () => 0);
    processQhakoMonsters(ctx, hako, isl, rpx, rpy, { skipOverloadSpawn: true });
    expect(isl.money).toBe(119500);

    // 2) カネゴン (+1000)
    isl.money = 99500;
    isl.lands = makeEmptyLands();
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(23, 5),
    };
    const nextPt = stepHex(5, 5, 1);
    isl.lands[nextPt.sx][nextPt.sy] = { kind: LandKind.Plains, value: 0 };
    (isl as { manipulate?: number }).manipulate = 1;
    const { ctx: ctxK } = makeCtx(hako, (n) => (n === 25 ? 1 : 0));
    processQhakoMonsters(ctxK, hako, isl, rpx, rpy, {
      skipOverloadSpawn: true,
    });
    expect(isl.money).toBe(100500);
  });

  it("[C10-03][C13-02][C13-03] 翼竜/流氷/夫婦岩はSSS発動中に出現せず、海賊船出現率に客船/掃討艇/イージス艦/探査船の7艦種が加算される", async () => {
    applyRuleset("qhako", {
      disPirate: 20,
      disTreasureS: 0,
      disHangen: 0,
    });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "ShipSpawnIsl");
    const isl = mustGetIsland(hako, id);
    isl.lands = makeEmptyLands();
    isl.police = 1;

    // 1) SSS発動中は良性イベントで予約された翼竜でも processShipSpawns されない
    hako.islandTurn = 20;
    setSss1Active(isl, true);
    const { rpx, rpy } = makeOrderedGrid();
    let call100 = 0;
    const { ctx: ctxSss } = makeCtx(hako, (n) => {
      if (n === 100) {
        call100++;
        return call100 === 1 ? 0 : 5; // 良性イベント -> 翼竜予約
      }
      return n - 1;
    });
    evaluatePreHexQhakoEvents(ctxSss, isl, rpx, rpy);
    processShipSpawns(ctxSss, isl);
    expect(isl.lands.flat().some((c) => c.kind === LandKind.WingDragon)).toBe(
      false,
    );

    // 2) 漁船0隻でも客船・掃討艇・イージス艦・探査船の合計が10隻以上なら fishShip*0.1 が加算される
    // disPirate=20, 10隻 -> 閾値 21 なので random(1000)=20 で出現する
    const hako2 = new Hakojima();
    const id2 = await mustCreateIsland(hako2, "SevenShipIsl");
    const isl2 = mustGetIsland(hako2, id2);
    isl2.lands = makeEmptyLands();
    const nonFishingShips = [
      LandKind.Titanic,
      LandKind.Titanic,
      LandKind.Titanic,
      LandKind.MonsShip,
      LandKind.MonsShip,
      LandKind.MonsShip,
      LandKind.AegisShip,
      LandKind.AegisShip,
      LandKind.ProbeShip,
      LandKind.ProbeShip,
    ];
    for (let i = 0; i < nonFishingShips.length; i++) {
      isl2.lands[2 + i][2] = {
        kind: nonFishingShips[i],
        value: encodeShipValue(0, 2, id2),
        kind2: LandKind.Sea,
        value2: 0,
      };
    }
    const { ctx: ctxRate } = makeCtx(hako2, (n) => (n === 1000 ? 20 : 0));
    processShipSpawns(ctxRate, isl2);
    expect(isl2.lands.flat().some((c) => c.kind === LandKind.Pirate)).toBe(
      true,
    );
  });

  it("[C13-04] 赤潮判定が巨大隕石より前（台風直後）に実行され、破壊前の養殖場へ赤潮が発生する", async () => {
    applyRuleset("qhako", {
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMonster: 0,
      disFalldown: 0,
      disMeteo: 0,
      disHugeMeteo: 1000,
      disEruption: 0,
      disAkasio: 1000,
      disPirate: 0,
      disTreasureS: 0,
      disHangen: 0,
    });
    const hako = new Hakojima();
    hako.islandTurn = 6; // 夏季 (month=7)
    const id = await mustCreateIsland(hako, "RedTideOrderIsl");
    const isl = mustGetIsland(hako, id);
    isl.lands = makeEmptyLands();
    isl.lands[5][5] = { kind: LandKind.Sea, value: 30 }; // 養殖場
    isl.lands[5][6] = { kind: LandKind.Town, value: 100 }; // 周囲2hexの町で赤潮被害率を確保

    const { rpx, rpy } = makeOrderedGrid();
    // 巨大隕石が (5,5) に落ちて養殖場を消し飛ばす設定でも、赤潮が先に判定・出力される
    const { ctx, events } = makeCtx(hako, (n) =>
      n === settings.islandSize ? 5 : 0,
    );
    processIslandDisastersAndPrizes(ctx, isl, rpx, rpy, undefined, false, true);

    const redTideIdx = events.findIndex(
      (e) => e.kind === "qhako.event" && e.eventKey === "redTideStart",
    );
    const hugeMeteoIdx = events.findIndex(
      (e) => e.kind === "disaster.hugeMeteo",
    );
    expect(redTideIdx).toBeGreaterThanOrEqual(0);
    expect(hugeMeteoIdx).toBeGreaterThan(redTideIdx);
  });

  it("[C07-03] HcomShip (shipOrder) と HcomShipM (shipOrderAll) は target <= 0 で自島フォールバックせず中止する", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "ShipTargetZero");
    const isl = mustGetIsland(hako, id);
    isl.money = 10000;
    isl.lands = makeEmptyLands();
    isl.lands[3][3] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(1, 2, id),
      kind2: LandKind.Sea,
      value2: 0,
    };

    const { ctx, events } = makeCtx(hako, () => 0);
    const resOrder = executeShipCommand(
      ctx,
      isl,
      {
        kind: coms.coms.shipOrder.id,
        target: 0,
        x: 3,
        y: 3,
        arg: 2,
      },
      coms.coms.shipOrder.cost,
    );
    expect(resOrder).toBe(0);
    expect(isl.money).toBe(10000);
    expect(isl.lands[3][3].value).toBe(encodeShipValue(1, 2, id));

    const resAll = executeShipCommand(
      ctx,
      isl,
      {
        kind: coms.coms.shipOrderAll.id,
        target: 0,
        x: 0,
        y: 0,
        arg: 3,
      },
      coms.coms.shipOrderAll.cost,
    );
    expect(resAll).toBe(0);
    expect(isl.money).toBe(10000);
    expect((isl as { shipMoveM?: number }).shipMoveM).toBeUndefined();
    expect(events).toHaveLength(0);
  });
});
