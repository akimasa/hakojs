import { afterEach, beforeEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import { stepHex } from "../../../src/core/hex";
import { type Command, lands as LandKind } from "../../../src/core/Island";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { executeSingleCommand } from "../../../src/core/turn/commands";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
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
});
