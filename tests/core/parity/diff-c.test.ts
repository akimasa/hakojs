import { afterEach, beforeEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import { stepHex } from "../../../src/core/hex";
import { type Command, lands as LandKind } from "../../../src/core/Island";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  executeCommand,
  executeSingleCommand,
} from "../../../src/core/turn/commands";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import {
  ORDER_FLAG_FIRE_AUTO_RECOVER,
  ORDER_FLAG_KEEP_WEATHER_ABORT,
} from "../../../src/core/turn/economy";
import { turnMain } from "../../../src/core/turn/engine";
import { processEachHex } from "../../../src/core/turn/growth";
import { setSss2ActiveTurn } from "../../../src/core/turn/missile";
import { slideBackWeatherAborted } from "../../../src/core/turn/qhakoCommands";
import { cleanupOrphanedUndergroundSlots } from "../../../src/core/turn/underground";
import type { LogEvent } from "../../../src/i18n";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

function makeCtx(
  hako: Hakojima,
  random: (n: number) => number = (n) => (n > 0 ? n - 1 : 0),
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
    logEvent: (event) => {
      events.push(event);
    },
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: () => {},
  };
  return { ctx, events };
}

async function setupIsland(name: string) {
  const hako = new Hakojima();
  const id = await mustCreateIsland(hako, name);
  const isl = mustGetIsland(hako, id);
  isl.lands = makeEmptyLands();
  isl.money = 50000;
  isl.food = 50000;
  return { hako, id, isl };
}

describe("qhako Perl diff parity: group C (C6, K1, K3, K4, K8)", () => {
  beforeEach(() => {
    applyRuleset("qhako", { giveupTurn: 999 });
  });
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("[C6] treats row -1 as odd when stepping hexes (Perl -1 % 2 == 1)", () => {
    // Perl hako-turn.cgi:7413: $sx-- if(!($sy % 2) && ($y % 2));
    // 奇数行の中心から見た位置関係は、行を 2 ずらしても変わらない
    for (let i = 0; i < 61; i++) {
      const above = stepHex(5, -1, i);
      const inside = stepHex(5, 5, i);
      expect(above.sx).toBe(inside.sx);
      expect(above.sy).toBe(inside.sy - 6);
    }
  });

  it("[C6] damages the Perl cells when an undersea monument lands above the top edge", async () => {
    const { hako, id, isl } = await setupIsland("TopEdge");
    isl.lands = isl.lands.map((col) =>
      col.map(() => ({ kind: LandKind.Plains, value: 0 })),
    );
    isl.lands[9][9] = { kind: LandKind.SMonument, value: 0 };
    isl.turnsu = 10000;
    isl.evil = 100;
    // random(19)=6 -> (ax, ay)=(0, -1): 目標 (5, 0) -> 着弾 (5, -1)
    const { ctx } = makeCtx(hako, () => 6);
    const command: Command = {
      kind: coms.coms.smonument.id,
      target: id,
      x: 9,
      y: 9,
      tx: 5,
      ty: 0,
      arg: 0,
    };
    expect(executeSingleCommand(ctx, isl, command, [], [])).toBe(1);
    // y=0 で1ヘックス以内は i=3 (ax=1) と i=4 (ax=0) が 1 列左へ寄った x=5, 4
    const shallow = isl.lands
      .map((col, x) => (col[0].kind === LandKind.Sea ? x : -1))
      .filter((x) => x >= 0);
    expect(shallow).toEqual([4, 5]);
    // 2ヘックスは荒地
    expect(isl.lands[3][0].kind).toBe(LandKind.Waste);
    expect(isl.lands[6][0].kind).toBe(LandKind.Waste);
    expect(isl.lands[7][0].kind).toBe(LandKind.Plains);
  });

  it("[K1] silently refuses to rebuild a Dokan destroyed in the same turn, then allows it next turn without stale facilities", async () => {
    const { hako, id, isl } = await setupIsland("DokanRebuild");
    isl.lands[4][4] = { kind: LandKind.Plains, value: 0 };
    isl.lands[6][6] = { kind: LandKind.Town, value: 100 };
    const dokan: Command = {
      kind: coms.coms.dokan.id,
      target: id,
      x: 4,
      y: 4,
      arg: 0,
    };
    const { ctx } = makeCtx(hako);
    expect(executeSingleCommand(ctx, isl, dokan, [], [])).toBe(1);
    isl.underground[0].grid[0][1] = { kind: 5, value: 10 };
    // 壊れた古い枠がほかにもあり、再利用の候補が複数ある状態
    isl.underground.push({
      x: -1,
      y: -1,
      grid: structuredClone(isl.underground[0].grid),
    });

    // 同じターンに壊れた: 出口座標が残っているので、費用もログも無く中止
    isl.lands[4][4] = { kind: LandKind.Plains, value: 0 };
    const money = isl.money;
    const { ctx: ctx2, events } = makeCtx(hako);
    expect(executeSingleCommand(ctx2, isl, dokan, [], [])).toBe(0);
    expect(isl.lands[4][4].kind).toBe(LandKind.Plains);
    expect(isl.money).toBe(money);
    expect(events).toEqual([]);

    // ターン終了時に座標が消え、次のターンは建つ。同じ座標の枠は1つだけで、古い施設は残らない
    cleanupOrphanedUndergroundSlots(isl);
    expect(executeSingleCommand(ctx2, isl, dokan, [], [])).toBe(1);
    const slots = isl.underground.filter((s) => s.x === 4 && s.y === 4);
    expect(slots).toHaveLength(1);
    expect(slots[0].grid[0][1]).toEqual({ kind: 3, value: 0 });
  });

  it("[K1] judges the one-Myhome limit by the turn-start state", async () => {
    const { hako, id, isl } = await setupIsland("MyhomeRebuild");
    isl.lands[4][4] = { kind: LandKind.Myhome, value: 0 };
    isl.lands[5][5] = { kind: LandKind.Plains, value: 0 };
    isl.lands[6][6] = { kind: LandKind.Town, value: 100 };
    const prepare2: Command = {
      kind: coms.coms.prepare2.id,
      target: id,
      x: 4,
      y: 4,
      arg: 0,
    };
    const myhome: Command = {
      kind: coms.coms.myhome.id,
      target: id,
      x: 5,
      y: 5,
      arg: 0,
    };
    // 1ターン目: 壊した直後の建て直しは中止
    isl.commands = [prepare2, { ...myhome }];
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(isl.lands[4][4].kind).not.toBe(LandKind.Myhome);
    expect(isl.lands[5][5].kind).not.toBe(LandKind.Myhome);

    // 2ターン目: ターン開始時に無いので建つ
    isl.lands[5][5] = { kind: LandKind.Plains, value: 0 };
    isl.commands = [{ ...myhome }];
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(isl.lands[5][5].kind).toBe(LandKind.Myhome);
  });

  it("[K3] blocks own resource sales while own SSS2 is active and consumes the turn", async () => {
    const { hako, isl } = await setupIsland("Sss2Sell");
    isl.ore = 10;
    isl.oil = 10;
    isl.weapon = 10;
    const sells = [
      coms.coms.sellOre.id,
      coms.coms.sellOil.id,
      coms.coms.sellWeapon.id,
    ];
    const { ctx, events } = makeCtx(hako);
    setSss2ActiveTurn(isl, ctx.turn);
    for (const kind of sells) {
      const command: Command = { kind, target: 0, x: 0, y: 0, arg: 5 };
      expect(executeSingleCommand(ctx, isl, command, [], [])).toBe(1);
    }
    expect([isl.ore, isl.oil, isl.weapon, isl.money]).toEqual([
      10, 10, 10, 50000,
    ]);
    expect(
      events.map((e) => (e.kind === "qhako.event" ? e.eventKey : e.kind)),
    ).toEqual(["sss2Blocked", "sss2Blocked", "sss2Blocked"]);

    // 発動していないターンは売却できる
    setSss2ActiveTurn(isl, ctx.turn - 1);
    const sellOre: Command = { kind: sells[0], target: 0, x: 0, y: 0, arg: 5 };
    expect(executeSingleCommand(ctx, isl, sellOre, [], [])).toBe(0);
    expect(isl.ore).toBe(5);
    expect(isl.money).toBe(50005);
  });

  it("[K4] rebuilds a burnt Fire station even if the cell was already leveled, without destroying it again", async () => {
    const { hako, id, isl } = await setupIsland("FireRecover");
    isl.orderFlags = ORDER_FLAG_FIRE_AUTO_RECOVER;
    isl.lands[5][5] = { kind: LandKind.Fire, value: 0 };
    const { ctx } = makeCtx(hako, (n) =>
      n === 500 || n === 1000 ? 0 : n > 0 ? n - 1 : 0,
    );
    const size = settings.islandSize;
    const cells = Array.from({ length: size * size }, (_, i) => i);
    processEachHex(
      ctx,
      isl,
      cells.map((i) => i % size),
      cells.map((i) => Math.floor(i / size)),
    );
    expect(isl.lands[5][5].kind).toBe(LandKind.Waste);
    expect(isl.commands.slice(0, 2)).toEqual([
      { kind: coms.coms.prepare2.id, target: id, x: 5, y: 5, arg: 0 },
      { kind: coms.coms.fireStation.id, target: id, x: 5, y: 5, arg: 0 },
    ]);

    // 先に全荒地の地ならしなどで平地になっていても、消防署が建って終わる
    isl.lands[5][5] = { kind: LandKind.Plains, value: 0 };
    const { ctx: ctx2 } = makeCtx(hako);
    expect(executeCommand(ctx2, isl, [], [])).toBe(0);
    expect(executeCommand(ctx2, isl, [], [])).toBe(1);
    expect(isl.lands[5][5].kind).toBe(LandKind.Fire);
    expect(isl.commands.some((c) => c.kind === coms.coms.prepare2.id)).toBe(
      false,
    );
  });

  it("[K8] returns the remaining space build count behind weather-aborted commands", async () => {
    const { hako, id, isl } = await setupIsland("SpaceRepeat");
    isl.orderFlags = ORDER_FLAG_KEEP_WEATHER_ABORT;
    isl.prize = "512,0,";
    isl.commands = [
      { kind: coms.coms.spaceLaunch.id, target: id, x: 3, y: 3, arg: 3 },
      { kind: coms.coms.donothing.id, target: 0, x: 0, y: 0, arg: 0 },
    ];
    const { ctx } = makeCtx(hako);
    // 天候不順で中止された命令が、先頭に戻されている状態
    const aborted: Command = {
      kind: coms.coms.rocket.id,
      target: id,
      x: 1,
      y: 1,
      arg: 0,
    };
    expect(slideBackWeatherAborted(ctx, isl, aborted)).toBe(true);
    expect(executeCommand(ctx, isl, [], [])).toBe(1);
    expect(isl.commands[0]?.kind).toBe(coms.coms.rocket.id);
    expect(isl.commands[1]).toMatchObject({
      kind: coms.coms.spaceLaunch.id,
      arg: 2,
    });
  });
});
