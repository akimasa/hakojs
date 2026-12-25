import { afterEach, beforeEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import * as Island from "../../../src/core/Island";
import { createNewIsland } from "../../../src/core/islandActions";
import { getCamouflagedIsland } from "../../../src/core/queries";
import {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { executeUndergroundCommand } from "../../../src/core/turn/underground";

const Lands = Island.lands;

describe("qhako 差分 X: 画面の文言と案内", () => {
  beforeEach(() => {
    applyRuleset("qhako");
  });

  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("[Y12] 最初に作った地下が「地下4」になり、空いた枠は番号の大きいものから使う", async () => {
    const hako = new Hakojima();
    const created = await createNewIsland(hako, {
      name: "UgNo",
      password: "pw",
      password2: "pw",
    });
    if (!("id" in created)) throw new Error(JSON.stringify(created));
    const island = hako.islands.find((i) => i.id === created.id);
    if (!island) throw new Error("no island");
    const ctx: TurnContext = {
      hako,
      turn: hako.islandTurn,
      warMode: false,
      logData: hako.logData,
      islandMemo: { [island.id]: createIslandMemo() },
      oceanMap: hako.oceanMap,
      spaceMap: hako.spaceMap,
      getAllIslands: () => hako.islands,
      getIsland: (id) => hako.islands.find((i) => i.id === id),
      random: () => 0,
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    const dig = (x: number) => {
      island.lands[x][3] = { kind: Lands.Plains, value: 0 };
      return executeUndergroundCommand(
        ctx,
        island,
        { kind: coms.coms.dokan.id, target: island.id, x, y: 3, arg: 0 },
        0,
      );
    };
    const shown = () =>
      (getCamouflagedIsland(hako, island.id)?.underground ?? []).map(
        (s) => s.no,
      );
    const slotAt = (x: number) =>
      island.underground.findIndex((s) => s.x === x);

    for (const x of [2, 3, 4]) expect(dig(x)).toBe(1);
    expect(shown()).toEqual([2, 3, 4]);
    expect([slotAt(2), slotAt(3), slotAt(4)]).toEqual([0, 1, 2]);

    // 「地下4」と「地下3」の出口を失うと、次は「地下4」に入る
    island.lands[2][3] = { kind: Lands.Waste, value: 0 };
    island.lands[3][3] = { kind: Lands.Waste, value: 0 };
    expect(shown()).toEqual([2]);
    expect(dig(6)).toBe(1);
    expect(slotAt(6)).toBe(0);
    expect(shown()).toEqual([2, 4]);
  });
});
