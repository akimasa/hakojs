import { afterEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import type { Island } from "../../../src/core/Island";
import { lands as LandKind } from "../../../src/core/Island";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { executeCommand } from "../../../src/core/turn/commands";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { processIslandDisastersAndPrizes } from "../../../src/core/turn/disasters";
import { en, formatLogText, ja, type LogEvent } from "../../../src/i18n";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

const C = coms.coms;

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
    getIsland: (id: number) => hako.islands.find((i) => i.id === id),
    random: () => 0,
    logEvent: (event, id, targetId = 0, mode = "public") => {
      events.push(event);
      hako.logData.pushEvent(event, hako.islandTurn, id, targetId, mode);
    },
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: () => {},
  };
  return { ctx, events };
}

async function setup(names: string[]): Promise<{
  hako: Hakojima;
  islands: Island[];
}> {
  applyRuleset("qhako", { unProtectionTurns: 100, attackRestrictTurn: 0 });
  const hako = new Hakojima();
  const islands: Island[] = [];
  for (const name of names) {
    const isl = mustGetIsland(hako, await mustCreateIsland(hako, name));
    isl.lands = makeEmptyLands();
    isl.money = 9000;
    isl.weapon = 1000;
    isl.turnsu = 1000;
    isl.evil = 100;
    islands.push(isl);
  }
  return { hako, islands };
}

function queue(island: Island, kinds: number[], target: number): void {
  kinds.forEach((kind, i) => {
    island.commands[i] = { kind, target, x: 5, y: 5, arg: 1 };
  });
}

describe("qhako parity: ミサイル差分 (グループD)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("[M1] 発射レベル0の土管だけの島は0発発射として発射済みになる (Perl 2287-2299, 3198-3211)", async () => {
    const { hako, islands } = await setup(["ZeroAtk", "ZeroDef"]);
    const [atk, def] = islands;
    atk.lands[1][1] = { kind: LandKind.Dokan, value: 0 };
    const { rpx, rpy } = makeOrderedGrid();
    const { ctx, events } = makeCtx(hako);
    queue(atk, [C.missileLD.id, C.missileLD.id], def.id);

    expect(executeCommand(ctx, atk, rpx, rpy)).toBe(0);
    expect(ctx.islandMemo[atk.id].afMissile).toBe(2);
    expect(atk.missileA).toBe(0);
    expect(atk.money).toBe(9000);
    expect(events.some((e) => e.kind === "missile.noBase")).toBe(false);

    // 2件目は撃てずに残り、evil と兵器の消費は1回分だけ
    expect(executeCommand(ctx, atk, rpx, rpy)).toBe(1);
    expect(atk.commands[0].kind).toBe(C.missileLD.id);
    expect(atk.evil).toBe(130);
    expect(atk.weapon).toBe(990);
  });

  it("[M1] レベル0の土管だけのとき、ステルス弾はターンが終わり、核は中止になる (Perl 3201-3207)", async () => {
    const { hako, islands } = await setup(["ZeroStNcm"]);
    const [isl] = islands;
    isl.lands[1][1] = { kind: LandKind.Dokan, value: 0 };
    const { rpx, rpy } = makeOrderedGrid();

    const st = makeCtx(hako);
    queue(isl, [C.missileST.id], isl.id);
    expect(executeCommand(st.ctx, isl, rpx, rpy)).toBe(1);
    expect(st.events.some((e) => e.kind === "missile.noBase")).toBe(false);

    const ncm = makeCtx(hako);
    isl.money = 90000;
    queue(isl, [C.missileNCM.id], isl.id);
    expect(executeCommand(ncm.ctx, isl, rpx, rpy)).toBe(0);
    expect(ncm.ctx.islandMemo[isl.id].afMissile).toBe(0);
    expect(
      ncm.events.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "nukeNoBase",
      ),
    ).toBe(true);
  });

  it("[M1] 自動怪獣誘導弾もレベル0の土管で発射済みになり、設備が無ければならない (Perl 844-850)", async () => {
    const { hako, islands } = await setup(["ZeroMgm"]);
    const [isl] = islands;
    isl.orderFlags |= 16;
    const { rpx, rpy } = makeOrderedGrid();

    const none = makeCtx(hako);
    none.ctx.islandMemo[isl.id].monsmgmflg = true;
    expect(executeCommand(none.ctx, isl, rpx, rpy)).toBe(0);
    expect(none.ctx.islandMemo[isl.id].afMissile).toBe(0);
    expect(none.events.some((e) => e.kind === "missile.noBase")).toBe(true);

    isl.lands[1][1] = { kind: LandKind.Dokan, value: 0 };
    const zero = makeCtx(hako);
    zero.ctx.islandMemo[isl.id].monsmgmflg = true;
    expect(executeCommand(zero.ctx, isl, rpx, rpy)).toBe(0);
    expect(zero.ctx.islandMemo[isl.id].afMissile).toBe(2);
  });

  it("[M5] 戦争モードで残り兵器が1発分に満たないと0発発射で発射済みになる (Perl 2259-2271)", async () => {
    const { hako, islands } = await setup(["WarAtk", "WarDef"]);
    const [atk, def] = islands;
    atk.lands[1][1] = { kind: LandKind.Base, value: 0 };
    const { rpx, rpy } = makeOrderedGrid();

    const pp = makeCtx(hako, true);
    atk.weapon = 2; // 命令分の1を引いた残り1 < 単価/10
    queue(atk, [C.missilePP.id], def.id);
    expect(executeCommand(pp.ctx, atk, rpx, rpy)).toBe(0);
    expect(pp.ctx.islandMemo[atk.id].afMissile).toBe(2);
    expect(atk.missileA).toBe(0);
    expect(atk.weapon).toBe(1);
    expect(pp.events.some((e) => e.kind === "missile.noBase")).toBe(false);

    const st = makeCtx(hako, true);
    atk.weapon = 2;
    queue(atk, [C.missileST.id], def.id);
    expect(executeCommand(st.ctx, atk, rpx, rpy)).toBe(1);

    // 命令ごとの兵器そのものが足りないときは中止のまま
    const none = makeCtx(hako, true);
    atk.weapon = 0;
    queue(atk, [C.missilePP.id], def.id);
    expect(executeCommand(none.ctx, atk, rpx, rpy)).toBe(0);
    expect(none.ctx.islandMemo[atk.id].afMissile).toBe(0);
  });

  it("[M7] 発射中の基地自身に当たっても経験値が残る (Perl 2798-2805, 2843-2849)", async () => {
    const { hako, islands } = await setup(["SelfHit"]);
    const [isl] = islands;
    const { rpx, rpy } = makeOrderedGrid();
    for (const [kind, before, after] of [
      [C.missilePP.id, 60, 12],
      [C.missileGM.id, 120, 22],
      [C.missilePP.id, 250, 202],
    ]) {
      isl.lands[5][5] = { kind: LandKind.Base, value: before };
      const prevAllex = isl.allex;
      const { ctx } = makeCtx(hako);
      queue(isl, [kind], isl.id);
      executeCommand(ctx, isl, rpx, rpy);
      expect(isl.lands[5][5]).toMatchObject({
        kind: LandKind.Base,
        value: after,
      });
      expect(isl.allex - prevAllex).toBe(2);
    }
  });

  it("[M9] 転移したミサイルが国連保護で届かないとき、吸い込まれたログだけを出す (Perl 2554, 10819)", async () => {
    const { hako, islands } = await setup(["WarpAtk", "WarpMid", "WarpDst"]);
    const [atk, mid, dst] = islands;
    atk.lands[1][1] = { kind: LandKind.Base, value: 0 };
    mid.lands[5][5] = { kind: LandKind.Warp, value: dst.id };
    dst.evil = 0;
    const { rpx, rpy } = makeOrderedGrid();
    const { ctx, events } = makeCtx(hako);
    queue(atk, [C.missilePP.id], mid.id);
    executeCommand(ctx, atk, rpx, rpy);

    const keys = events.flatMap((e) =>
      e.kind === "qhako.event" ? [e.eventKey] : [],
    );
    expect(keys).toEqual(["warpMissile"]);
    const log = JSON.stringify(
      events.find((e) => e.kind === "qhako.event" && e.eventKey === keys[0]),
    );
    expect(formatLogText(log, ja)).toBe(
      "--- (5, 5)の転移装置に着弾。時空の狭間に吸い込まれました！！",
    );
    expect(formatLogText(log, en)).toContain("sucked into the rift");
  });

  it("[M9] 転移装置に落ちた隕石は、届かないときも吸い込まれたログを出す (Perl 6415-6421)", async () => {
    const { hako, islands } = await setup(["MeteoSrc", "MeteoDst"]);
    const [src, dst] = islands;
    src.lands[5][5] = { kind: LandKind.Warp, value: dst.id };
    const { rpx, rpy } = makeOrderedGrid();
    const run = (): LogEvent[] => {
      const { ctx, events } = makeCtx(hako);
      ctx.random = (n) => (n === settings.islandSize ? 5 : Math.max(0, n - 1));
      const punish = { kind: 7, x: 0, y: 0 };
      processIslandDisastersAndPrizes(ctx, src, rpx, rpy, punish, true, true);
      return events;
    };
    const keysOf = (events: LogEvent[]): string[] =>
      events.flatMap((e) => (e.kind === "qhako.event" ? [e.eventKey] : []));

    dst.evil = 0;
    const blocked = run();
    expect(keysOf(blocked)).toEqual(["warpMeteorEnter"]);
    const log = JSON.stringify(blocked[0]);
    expect(formatLogText(log, ja)).toBe(
      "隕石がMeteoSrc島(5, 5)の転移装置へ落下、時空の狭間に吸い込まれました！！",
    );
    expect(formatLogText(log, en)).toContain("sucked into the rift");
    expect(src.lands[5][5].kind).toBe(LandKind.Warp);

    dst.evil = 100;
    expect(keysOf(run())).toEqual(["warpMeteorEnter", "warpMeteor"]);
  });
});
