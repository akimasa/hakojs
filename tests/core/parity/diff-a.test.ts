import { afterEach, beforeEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import {
  computeIslandMetrics,
  countYousyoku,
  encodeMonsterValue,
  encodeShipValue,
  estimateIsland,
  wideDamage,
} from "../../../src/core/hex";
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
import { applyQhakoIncome } from "../../../src/core/turn/economy";
import { turnMain } from "../../../src/core/turn/engine";
import { calcMissileCapacity } from "../../../src/core/turn/missile";
import {
  clearKInoraMultiHex,
  computeMissileK,
  processQhakoMonsters,
  spawnKInoraMultiHex,
} from "../../../src/core/turn/qhakoMonsters";
import { processQhakoShips } from "../../../src/core/turn/qhakoShips";
import { openNodeRepository } from "../../../src/server/db/node-driver";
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

function ship(kind2: LandKind, value2: number, owner = isl.id) {
  return {
    kind: LandKind.FishSShip,
    value: encodeShipValue(2, 1, owner),
    kind2,
    value2,
  };
}

function allPoints(): [number[], number[]] {
  const r = [...Array(settings.islandSize).keys()];
  return [r.flatMap((x) => r.map(() => x)), r.flatMap(() => r)];
}

function blast(island: Island, x: number, y: number): void {
  wideDamage({
    id: island.id,
    name: island.name,
    lands: island.lands,
    x,
    y,
    logEvent: () => {},
  });
}

function reload(): Hakojima {
  const repo = openNodeRepository(":memory:");
  repo.saveAll(hako);
  const loaded = new Hakojima();
  repo.loadInto(loaded);
  repo.close();
  return loaded;
}

describe("[C2] 沈んだ船の下の地形がターン末に戻る", () => {
  it.each([
    ["浅瀬", LandKind.Sea, 1, { kind: LandKind.Sea, value: 1 }],
    ["養殖場", LandKind.Sea, 20, { kind: LandKind.Sea, value: 20 }],
    ["油田", LandKind.Oil, 0, { kind: LandKind.Oil, value: 0 }],
    ["海底基地", LandKind.Sbase, 40, { kind: LandKind.Sbase, value: 40 }],
    ["海底都市", LandKind.Town, 60, { kind2: LandKind.Town, value2: 60 }],
    ["海底農場", LandKind.Farm, 15, { kind2: LandKind.Farm, value2: 15 }],
  ])("%s", (_label, kind2, value2, after) => {
    isl.lands[5][5] = ship(kind2, value2);
    blast(isl, 5, 5);
    expect(isl.lands[5][5]).toMatchObject({ kind: LandKind.Sea, value: 0 });
    estimateIsland(isl);
    expect(isl.lands[5][5]).toMatchObject(after);
  });

  it("船の跡が荒地になったときと、離れた怪獣が踏んでいた船の下は戻らない", () => {
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(9, 5),
      kind2: LandKind.Oil,
      value2: 0,
    };
    processQhakoMonsters(makeCtx(), hako, isl, ...allPoints(), {
      skipOverloadSpawn: true,
    });
    expect(isl.lands[5][5].kind).toBe(LandKind.Sea);
    estimateIsland(isl);
    expect(isl.lands.flat().some((c) => c.kind === LandKind.Oil)).toBe(false);
  });

  it("究想いのらが船の上に現れて去った後に戻る", () => {
    isl.lands[5][5] = ship(LandKind.Oil, 0);
    spawnKInoraMultiHex(isl, 5, 5, 50, 40);
    estimateIsland(isl);
    expect(isl.lands[5][5].kind).toBe(LandKind.KInora);
    isl.lands[5][5].value = 0;
    clearKInoraMultiHex(isl, 5, 5);
    estimateIsland(isl);
    expect(isl.lands[5][5]).toMatchObject({ kind: LandKind.Oil, value: 0 });
  });

  it("戻る前の海には海底基地を建てられる", () => {
    isl.lands[5][5] = ship(LandKind.Oil, 0);
    blast(isl, 5, 5);
    run(coms.coms.sbase.id, 5, 5);
    expect(isl.lands[5][5].kind).toBe(LandKind.Sbase);
  });

  it("同じターンに別の船が入ると元の地形は失われる", () => {
    isl.lands[5][5] = ship(LandKind.Oil, 0);
    blast(isl, 5, 5);
    // 周囲の海をふさぎ、(5,5) だけへ動けるようにする
    isl.lands = isl.lands.map((col, x) =>
      col.map((c, y) =>
        x === 5 && y === 5 ? c : { kind: LandKind.Mountain, value: 0 },
      ),
    );
    isl.lands[4][5] = {
      ...ship(LandKind.Sea, 0),
      value: encodeShipValue(1, 1, isl.id),
    };
    processQhakoShips(
      makeCtx((n) => (n === 6 ? 1 : 0)),
      isl,
      ...allPoints(),
    );
    expect(isl.lands[5][5]).toMatchObject({
      kind: LandKind.FishSShip,
      kind2: LandKind.Sea,
      value2: 0,
    });
  });

  it("凍結島は読み込みでもターン処理でも戻らない", () => {
    isl.lands[1][1] = { kind: LandKind.Town, value: 100 };
    isl.lands[5][5] = ship(LandKind.Oil, 0);
    blast(isl, 5, 5);
    isl.predelete = true;
    const loaded = reload();
    const li = mustGetIsland(loaded, isl.id);
    expect(li.lands[5][5]).toMatchObject({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Oil,
    });
    turnMain(loaded, { random: (n) => Math.max(0, n - 1) });
    expect(mustGetIsland(loaded, isl.id).lands[5][5].kind).toBe(LandKind.Sea);
  });
});

describe("[G11] 戻った地形は次のターン末まで集計に入らない", () => {
  function sinkAll(): void {
    isl.lands[1][1] = { kind: LandKind.Town, value: 100 };
    const under = [
      [LandKind.Farm, 20],
      [LandKind.Sea, 30],
      [LandKind.Sbase, 0],
      [LandKind.Town, 50],
    ] as const;
    under.forEach(([k, v], i) => {
      isl.lands[5 + i][5] = ship(k, v);
    });
    for (let i = 0; i < 4; i++) blast(isl, 5 + i, 5);
    estimateIsland(isl);
  }

  it("戻したターンの集計", () => {
    sinkAll();
    expect(isl.lands[7][5].kind).toBe(LandKind.Sbase);
    expect([isl.pop, isl.farm, countYousyoku(isl)]).toEqual([100, 0, 0]);
    expect([computeMissileK(isl), calcMissileCapacity(isl)]).toEqual([0, 0]);
    expect(computeIslandMetrics(isl).seaRate).toBe(0);
  });

  it("次のターンは人口だけ入り、農場・養殖場・ミサイルは収入に入らない", () => {
    sinkAll();
    estimateIsland(isl, { restoreSeaBacking: false });
    expect([isl.pop, isl.farm, countYousyoku(isl)]).toEqual([150, 0, 0]);
    const evil = isl.evil;
    applyQhakoIncome(isl, () => 999);
    expect(isl.evil).toBe(evil - 2); // MissileK == 0 (Perl 646)
    estimateIsland(isl);
    expect([isl.pop, isl.farm, countYousyoku(isl)]).toEqual([150, 20, 30]);
    expect(computeMissileK(isl)).toBe(1);
  });

  it("保存と読み込みを挟んでも変わらない", () => {
    sinkAll();
    const loaded = reload();
    const li = mustGetIsland(loaded, isl.id);
    expect([li.pop, li.farm, countYousyoku(li)]).toEqual([100, 0, 0]);
  });
});
