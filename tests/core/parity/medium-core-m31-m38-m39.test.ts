import { afterEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import { lands as LandKind } from "../../../src/core/Island";
import {
  maskBbsForViewer,
  maskBbsSpeakerLine,
  parseBbsEntry,
} from "../../../src/core/islandActions";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  randomPointArray,
  type TurnContext,
} from "../../../src/core/turn/context";
import { turnMain } from "../../../src/core/turn/engine";
import {
  consumeIslandRefugeeAchive,
  evaluatePreHexQhakoEvents,
  setIslandRefugeeAchive,
} from "../../../src/core/turn/qhakoEvents";
import { type LogEvent, parseLogEvent } from "../../../src/i18n";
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
    getIsland: (id) => hako.islands.find((i) => i.id === id),
    random,
    logEvent: (event, id, targetId = 0, mode = "public") => {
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
}

describe("qhako 5.54 parity (M31 core, M38, M39)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("M31 (core): masks speaker info in maskBbsForViewer and maskBbsSpeakerLine when settings.lbbsSpeaker === 0 for non-admins", async () => {
    applyRuleset("qhako", { lbbsSpeaker: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "TargetIsl");
    const target = mustGetIsland(hako, id);

    const bbs = [
      "0<GuestIsl,2<0>10：旅人>こんにちは",
      "0<TargetIsl<1>10：島主>ようこそ",
      "3<匿名(192.0.2.10)<0>10：名無し>匿名メッセージ",
      "1<GuestIsl,2<0>10：密使>極秘メッセージ",
    ];

    // 一般観光者 (speaker はすべて秘匿、極秘は本文ごとマスク)
    const guestVisible = maskBbsForViewer(bbs, target, undefined, hako);
    expect(guestVisible[0]).toBe("0<<0>10：旅人>こんにちは");
    expect(guestVisible[1]).toBe("0<<1>10：島主>ようこそ");
    expect(guestVisible[2]).toBe("3<<0>10：名無し>匿名メッセージ");
    expect(guestVisible[3]).toBe("1<<0>->- 極秘 -");

    // 島主閲覧時でも非管理人なら lbbsSpeaker=0 により発言者名は非表示
    const ownerVisible = maskBbsForViewer(bbs, target, { isOwner: true }, hako);
    expect(ownerVisible[0]).toBe("0<<0>10：旅人>こんにちは");
    expect(ownerVisible[1]).toBe("0<<1>10：島主>ようこそ");
    expect(ownerVisible[2]).toBe("3<<0>10：名無し>匿名メッセージ");
    expect(ownerVisible[3]).toBe("1<<0>10：密使>極秘メッセージ");

    // 管理人閲覧時は元の発言者・匿名ホストを保持
    const adminVisible = maskBbsForViewer(bbs, target, { isAdmin: true }, hako);
    expect(adminVisible).toEqual(bbs);

    // lbbsSpeaker = 1 に戻した場合は通常通り発言者名を保持し、匿名投稿のみ一般閲覧者向けに "匿名" へマスク
    settings.lbbsSpeaker = 1;
    const parsedAnon = parseBbsEntry(bbs[2]);
    expect(parsedAnon).not.toBeNull();
    if (parsedAnon) {
      expect(maskBbsSpeakerLine(bbs[2], parsedAnon, false)).toBe(
        "3<匿名<0>10：名無し>匿名メッセージ",
      );
      expect(maskBbsSpeakerLine(bbs[2], parsedAnon, true)).toBe(bbs[2]);
    }
    const normalGuest = maskBbsForViewer(bbs, target, undefined, hako);
    expect(normalGuest[0]).toBe(bbs[0]);
    expect(normalGuest[1]).toBe(bbs[1]);
    expect(normalGuest[2]).toBe("3<匿名<0>10：名無し>匿名メッセージ");
  });

  it("M38: does not reset sender island.absent on delayed command execution for both idle and frozen senders", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0, giveupTurn: 999 });
    const hako = new Hakojima();
    const srcIdleId = await mustCreateIsland(hako, "IdleSrc");
    const srcFrozenId = await mustCreateIsland(hako, "FrozenSrc");
    const dstId = await mustCreateIsland(hako, "DelayDst");
    const srcIdle = mustGetIsland(hako, srcIdleId);
    const srcFrozen = mustGetIsland(hako, srcFrozenId);
    const dst = mustGetIsland(hako, dstId);

    for (const isl of [srcIdle, srcFrozen, dst]) {
      isl.lands = makeEmptyLands();
      isl.lands[0][0] = { kind: LandKind.Town, value: 100 };
      isl.lands[4][4] = { kind: LandKind.Plains, value: 0 };
      isl.lands[5][5] = { kind: LandKind.Town, value: 80 };
      isl.lands[6][6] = { kind: LandKind.Town, value: 80 };
      isl.money = 50000;
      isl.food = 50000;
      isl.turnsu = 100;
      isl.evil = 100;
    }

    // 発信元1: 資金繰り放置中 (absent = 5)
    srcIdle.absent = 5;
    srcIdle.commands[0] = {
      kind: coms.coms.donothing.id,
      target: srcIdleId,
      x: 0,
      y: 0,
      arg: 0,
    };

    // 発信元2: 管理人あずかり凍結中 (predelete = true, absent = 20)
    srcFrozen.predelete = true;
    srcFrozen.absent = 20;

    // 次のターン (turn 2) に発動する遅延コマンドを積む（放置中・凍結中の両方）
    hako.delayedCommands.push(
      {
        id: 1,
        islandId: srcIdleId,
        kind: coms.coms.sendSMonster.id,
        target: dstId,
        x: 4,
        y: 4,
        arg: 1,
        executeTurn: hako.islandTurn + 1,
      },
      {
        id: 2,
        islandId: srcFrozenId,
        kind: coms.coms.sendSMonster.id,
        target: dstId,
        x: 4,
        y: 4,
        arg: 2,
        executeTurn: hako.islandTurn + 1,
      },
    );

    turnMain(hako, { random: safeRandom });

    // 放置中の発信元1は資金繰り +1 で 6 のまま（遅延コマンド到着で 0 にリセットされない）
    expect(srcIdle.absent).toBe(6);
    // 凍結中の発信元2は 20 のまま維持（0 にリセットされない）
    expect(srcFrozen.absent).toBe(20);
    // 遅延コマンド自体は発動し、Perl L4546 逆順走査のため先頭登録の arg=1 が最後に上書きして出現する
    const spawnedMonsterKind = (() => {
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          const cell = dst.lands[x][y];
          if (cell.kind === LandKind.Monster) {
            return Math.floor(cell.value / 100);
          }
        }
      }
      return -1;
    })();
    expect(spawnedMonsterKind).toBe(1);
  });

  it("M39: respects world-level survival override in qhakoCombat sSendMonster restriction", async () => {
    // グローバル settings.gameMode は normal のまま、hako 単位で survival を上書き
    applyRuleset("qhako", {
      gameMode: "normal",
      survivalStartTurn: 50,
      attackRestrictTurn: 0,
      giveupTurn: 999,
      sSendMonsterDelayTurns: 2,
    });
    const hako = new Hakojima();
    hako.islandTurn = 60;
    hako.community.settingsOverrides = {
      ...(hako.community.settingsOverrides ?? {}),
      gameModeFlags: { survival: true, war: false, tournament: 0 },
    };

    const srcId = await mustCreateIsland(hako, "SurvSrc");
    const dstId = await mustCreateIsland(hako, "SurvDst");
    const src = mustGetIsland(hako, srcId);
    const dst = mustGetIsland(hako, dstId);
    for (const isl of [src, dst]) {
      isl.lands = makeEmptyLands();
      isl.lands[0][0] = { kind: LandKind.Town, value: 100 };
      isl.money = 90000;
      isl.food = 50000;
      isl.weapon = 500;
      isl.turnsu = 100;
      isl.evil = 100;
    }

    // arg=12 は通常建造禁止だが survival オーバーライド + turn > survivalStartTurn で許可される
    src.commands[0] = {
      kind: coms.coms.sendSMonster.id,
      target: dstId,
      x: 5,
      y: 5,
      arg: 12,
    };

    turnMain(hako, { random: safeRandom });

    expect(
      collectPublicEvents(hako).some(
        (e) => e.kind === "qhako.event" && e.eventKey === "invalidSMonster",
      ),
    ).toBe(false);
    expect(
      hako.delayedCommands.some(
        (dc) => dc.kind === coms.coms.sendSMonster.id && dc.arg === 12,
      ),
    ).toBe(true);

    // 対照: survival オーバーライドが無いワールドでは arg=12 が invalidSMonster で拒否される
    const hakoNormal = new Hakojima();
    hakoNormal.islandTurn = 60;
    const nSrcId = await mustCreateIsland(hakoNormal, "NormSrc");
    const nDstId = await mustCreateIsland(hakoNormal, "NormDst");
    const nSrc = mustGetIsland(hakoNormal, nSrcId);
    const nDst = mustGetIsland(hakoNormal, nDstId);
    for (const isl of [nSrc, nDst]) {
      isl.lands = makeEmptyLands();
      isl.lands[0][0] = { kind: LandKind.Town, value: 100 };
      isl.money = 90000;
      isl.food = 50000;
      isl.weapon = 500;
      isl.turnsu = 100;
      isl.evil = 100;
    }
    nSrc.commands[0] = {
      kind: coms.coms.sendSMonster.id,
      target: nDstId,
      x: 5,
      y: 5,
      arg: 12,
    };
    turnMain(hakoNormal, { random: safeRandom });
    expect(
      collectPublicEvents(hakoNormal).some(
        (e) => e.kind === "qhako.event" && e.eventKey === "invalidSMonster",
      ),
    ).toBe(true);
    expect(hakoNormal.delayedCommands.length).toBe(0);
  });

  it("M39: respects world-level war override in refugee achive helpers and evaluatePreHexQhakoEvents", async () => {
    applyRuleset("qhako", { gameMode: "normal" });
    const hakoWar = new Hakojima();
    hakoWar.community.settingsOverrides = {
      ...(hakoWar.community.settingsOverrides ?? {}),
      gameModeFlags: { war: true, survival: false, tournament: 0 },
    };
    const warIslId = await mustCreateIsland(hakoWar, "WarRefugee");
    const warIsl = mustGetIsland(hakoWar, warIslId);

    // 戦争モードオーバーライド時は setIslandRefugeeAchive / consumeIslandRefugeeAchive とも 0 扱い
    setIslandRefugeeAchive(warIsl, 120, hakoWar);
    expect(consumeIslandRefugeeAchive(warIsl, hakoWar)).toBe(0);

    // 直接 island.achive が設定されていても evaluatePreHexQhakoEvents 経由で war オーバーライドにより 0 になる
    (warIsl as typeof warIsl & { achive?: number }).achive = 80;
    const warCtx = makeSimpleCtx(hakoWar, safeRandom, false);
    const { rpx, rpy } = randomPointArray();
    const warPreHex = evaluatePreHexQhakoEvents(warCtx, warIsl, rpx, rpy);
    expect(warPreHex.achive).toBe(0);

    // 対照: 通常ワールドでは achive が保持・消費される
    const hakoNormal = new Hakojima();
    const normIslId = await mustCreateIsland(hakoNormal, "NormRefugee");
    const normIsl = mustGetIsland(hakoNormal, normIslId);
    setIslandRefugeeAchive(normIsl, 120, hakoNormal);
    const normCtx = makeSimpleCtx(hakoNormal, safeRandom, false);
    const normPreHex = evaluatePreHexQhakoEvents(normCtx, normIsl, rpx, rpy);
    expect(normPreHex.achive).toBe(120);
  });
});
