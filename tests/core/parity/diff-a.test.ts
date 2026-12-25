import { afterEach, beforeEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import type { Island } from "../../../src/core/Island";
import { lands as LandKind } from "../../../src/core/Island";
import {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { executeCommand } from "../../../src/core/turn/commands";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import {
  clearKInoraMultiHex,
  spawnKInoraMultiHex,
} from "../../../src/core/turn/qhakoMonsters";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

let hako: Hakojima;
let isl: Island;
let enemy: Island;

beforeEach(async () => {
  applyRuleset("qhako");
  hako = new Hakojima();
  isl = mustGetIsland(hako, await mustCreateIsland(hako, "A"));
  enemy = mustGetIsland(hako, await mustCreateIsland(hako, "B"));
  for (const i of [isl, enemy]) {
    i.lands = makeEmptyLands();
    i.money = 60000;
    i.food = 9000;
    i.turnsu = 500;
    i.evil = 100;
    i.weather = 1111;
  }
});

afterEach(() => {
  resetSettingsToDefaults();
});

function makeCtx(random: (n: number) => number = () => 0): TurnContext {
  const islandMemo: Record<number, ReturnType<typeof createIslandMemo>> = {};
  for (const i of hako.islands) {
    islandMemo[i.id] = createIslandMemo();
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
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: () => {},
  };
}

function run(kind: number, x: number, y: number, arg = 0): void {
  isl.commands[0] = { kind, target: isl.id, x, y, arg };
  executeCommand(makeCtx(), isl, [], []);
}

describe("[C1] マスを置き換えても占有 (nation) が残る", () => {
  it.each([
    ["整地", "prepare", LandKind.Waste, 0, 0, LandKind.Plains],
    ["掘削", "destroy", LandKind.Plains, 0, 0, LandKind.Sea],
    ["伐採", "selltree", LandKind.Forest, 5, 0, LandKind.Plains],
    ["農場", "farm", LandKind.Plains, 0, 0, LandKind.Farm],
    ["記念碑の新設", "monument", LandKind.Plains, 0, 0, LandKind.Monument],
    ["記念碑の発射", "monument", LandKind.Monument, 0, 0, LandKind.Waste],
    ["ロケット台", "monument", LandKind.Base, 5, 0, LandKind.Monument],
    ["ロケット打ち上げ", "monument", LandKind.Monument, 12, 0, 41],
    ["海底都市", "scity", LandKind.Sea, 0, 0, LandKind.Sea],
    ["海底農場", "sfarm", LandKind.Sea, 0, 0, LandKind.Sea],
    ["海底基地", "sbase", LandKind.Sea, 0, 0, LandKind.Sbase],
    ["土管", "dokan", LandKind.Plains, 0, 0, LandKind.Dokan],
    ["造船", "shipBuild", LandKind.Sea, 1, 0, LandKind.FishSShip],
  ] as const)("%s", (label, com, kind, value, arg, after) => {
    isl.lands[5][5] = { kind, value, nation: enemy.id };
    isl.lands[5][6] = { kind: LandKind.Port, value: 40 };
    run(coms.coms[com].id, 5, 5, arg);
    if (label === "ロケット打ち上げ") {
      expect(isl.lands[5][5]).toMatchObject({
        kind: LandKind.Monument,
        value: 11,
      });
    } else {
      expect(isl.lands[5][5].kind).toBe(after);
    }
    expect(isl.lands[5][5].nation).toBe(enemy.id);
  });

  it("究想いのらの出現と消滅", () => {
    isl.lands[5][5] = { kind: LandKind.Plains, value: 0, nation: enemy.id };
    spawnKInoraMultiHex(isl, 5, 5, 50, 40);
    expect(isl.lands[5][5]).toMatchObject({
      kind: LandKind.KInora,
      nation: enemy.id,
    });
    clearKInoraMultiHex(isl, 5, 5);
    expect(isl.lands[5][5]).toMatchObject({
      kind: LandKind.Waste,
      nation: enemy.id,
    });
  });
});
