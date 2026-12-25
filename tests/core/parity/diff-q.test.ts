import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import { encodeShipValue } from "../../../src/core/hex";
import type { Island } from "../../../src/core/Island";
import { lands as LandKind } from "../../../src/core/lands";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { processQhakoRedTide } from "../../../src/core/turn/disasters";
import { getQhakoEconomyMeta } from "../../../src/core/turn/economy";
import { turnMain } from "../../../src/core/turn/engine";
import {
  executeMissileCommand,
  getAegisPool,
} from "../../../src/core/turn/missile";
import {
  executeSpaceCommand,
  type SpaceSubmapState,
} from "../../../src/core/turn/submaps";
import { collectTurnStart } from "../../../src/core/turn/turnStart";
import { advanceWeather, parseWeather } from "../../../src/core/weather";
import { NodeSqliteDriver } from "../../../src/server/db/node-driver";
import { GameRepository } from "../../../src/server/db/repository";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

const C = coms.coms;

afterEach(() => {
  resetSettingsToDefaults();
});

function orderedGrid(): { rpx: number[]; rpy: number[] } {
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
): { ctx: TurnContext; eventKeys: string[] } {
  const eventKeys: string[] = [];
  const islandMemo: TurnContext["islandMemo"] = {};
  for (const isl of hako.islands) {
    islandMemo[isl.id] = createIslandMemo();
    islandMemo[isl.id].start = collectTurnStart(isl);
  }
  const ctx: TurnContext = {
    hako,
    turn: 10,
    logData: hako.logData,
    islandMemo,
    oceanMap: hako.oceanMap,
    spaceMap: hako.spaceMap,
    getAllIslands: () => hako.islands,
    getIsland: (id) => hako.islands.find((i) => i.id === id),
    random,
    logEvent: (event) => {
      if ("eventKey" in event && event.eventKey) eventKeys.push(event.eventKey);
    },
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: () => {},
  };
  return { ctx, eventKeys };
}

async function setup(
  names: string[],
): Promise<{ hako: Hakojima; islands: Island[] }> {
  applyRuleset("qhako", {
    unProtectionTurns: 0,
    giveupTurn: 999,
    attackRestrictTurn: 0,
    disMonster: 0,
  });
  const hako = new Hakojima();
  const islands: Island[] = [];
  for (const name of names) {
    const isl = mustGetIsland(hako, await mustCreateIsland(hako, name));
    isl.lands = makeEmptyLands();
    isl.lands[0][0] = { kind: LandKind.Town, value: 100 };
    isl.commands = [];
    isl.money = 9000;
    isl.food = 9000;
    isl.weapon = 200;
    isl.turnsu = 1000;
    isl.evil = 100;
    isl.weather = 1111;
    isl.prize = "512,0,"; // 宇宙賞
    islands.push(isl);
  }
  return { hako, islands };
}

function fire(
  ctx: TurnContext,
  from: Island,
  target: Island,
  x: number,
  y: number,
  arg = 1,
  kind: number = C.missilePP.id,
): void {
  const { rpx, rpy } = orderedGrid();
  executeMissileCommand(ctx, from, kind, target.id, x, y, arg, 0, rpx, rpy);
}

/** 誤差0・天候と確率の判定は外れる乱数 (偶数の n は 1、7 と 19 は中心) */
const center = (n: number): number => (n === 7 || n === 19 ? 0 : n - 1);

describe("[C4] 前のターン末に数えた値を次のターンの収入に使う", () => {
  it("ターンの間に地形が変わっても、農場・採掘場・養殖場・ミサイル保有数は変わらない", async () => {
    const { hako, islands } = await setup(["Saved"]);
    const [isl] = islands;
    isl.lands[1][1] = { kind: LandKind.Farm, value: 20 };
    isl.lands[1][2] = { kind: LandKind.Mountain, value: 10 };
    isl.lands[1][3] = { kind: LandKind.Sea, value: 30 };
    isl.lands[1][4] = { kind: LandKind.Base, value: 0 };
    const random = (n: number) => n - 1;
    turnMain(hako, { random });
    const fish = isl.lands[1][3].value;
    expect(fish).toBeGreaterThanOrEqual(10);
    expect(isl.turnEnd).toEqual({ missileK: 1, yousyoku: fish });

    for (let y = 1; y <= 4; y++) {
      isl.lands[1][y] = { kind: LandKind.Plains, value: 0 };
    }
    isl.farm = 20;
    isl.mountain = 10;
    turnMain(hako, { random });
    expect(getQhakoEconomyMeta(isl)?.missileK).toBe(1);
    expect(isl.turnEnd).toEqual({ missileK: 0, yousyoku: 0 });
    expect([isl.farm, isl.mountain]).toEqual([0, 0]);

    // 途中でできた分も、次のターンの収入には入らない
    isl.lands[1][1] = { kind: LandKind.Farm, value: 50 };
    isl.lands[1][4] = { kind: LandKind.Base, value: 0 };
    isl.food = 1000;
    turnMain(hako, { random });
    expect(getQhakoEconomyMeta(isl)?.missileK).toBe(0);
    expect(isl.food).toBeLessThan(1000);
    expect(isl.farm).toBe(50);
  });

  it("保存した値が無いデータは地形から数え、保存した値は読み直しても残る", async () => {
    const { hako, islands } = await setup(["Reload"]);
    const [isl] = islands;
    isl.lands[1][3] = { kind: LandKind.Sea, value: 30 };
    isl.lands[1][4] = { kind: LandKind.Base, value: 0 };
    const reload = () => {
      const db = new DatabaseSync(":memory:");
      const repo = new GameRepository(new NodeSqliteDriver(db));
      repo.initSchema();
      repo.saveAll(hako);
      const restored = new Hakojima();
      repo.loadInto(restored);
      db.close();
      return mustGetIsland(restored, isl.id);
    };
    const legacy = reload();
    expect(legacy.turnEnd).toBeUndefined();
    expect(collectTurnStart(legacy)).toMatchObject({
      missileK: 1,
      yousyoku: 30,
    });

    isl.turnEnd = { missileK: 31, yousyoku: 400 };
    expect(collectTurnStart(reload())).toMatchObject({
      missileK: 31,
      yousyoku: 400,
    });
  });

  it("核ミサイルと赤潮は前のターン末の値で判定する", async () => {
    const { hako, islands } = await setup(["Attacker", "Target"]);
    const [a, b] = islands;
    a.lands[2][2] = { kind: LandKind.Base, value: 0 };
    a.money = 9999;
    b.turnEnd = { missileK: 30, yousyoku: 0 };
    b.lands[5][5] = { kind: LandKind.Sea, value: 30 };
    b.lands[5][6] = { kind: LandKind.Factory, value: 30 };
    const { ctx, eventKeys } = makeCtx(hako, () => 0);
    const { rpx, rpy } = orderedGrid();
    processQhakoRedTide(ctx, b, rpx, rpy);
    expect(b.lands[5][5].value).toBe(30);

    fire(ctx, a, b, 9, 9, 1, C.missileNCM.id);
    expect(eventKeys).not.toContain("antiNukeBlock");
    fire(ctx, b, a, 9, 9, 1, C.missileNCM.id);
    expect(eventKeys).toContain("antiNukeBlock");
  });
});

describe("[C4] ターンの途中で変わった地形を判定に入れない", () => {
  it("イージス艦の迎撃回数はターン開始時に数える", async () => {
    const { hako, islands } = await setup(["Aegis"]);
    const [isl] = islands;
    isl.lands[5][5] = {
      kind: LandKind.AegisShip,
      value: encodeShipValue(0, 3, isl.id),
    };
    // 先に置いた自爆の命令で沈んでも、開始時の1隻分が残る
    isl.commands = [
      { kind: C.missilePP.id, target: isl.id, x: 5, y: 5, arg: 1 },
    ];
    isl.lands[2][2] = { kind: LandKind.Base, value: 0 };
    turnMain(hako, { random: center });
    expect(isl.lands[5][5].kind).toBe(LandKind.Sea);
    expect(getAegisPool(isl, hako.islandTurn)).toBe(5);
  });

  it("着弾点の近くに建てたばかりの病院は、町の被害を減らさない", async () => {
    const { hako, islands } = await setup(["Attacker", "Hospital"]);
    const [a, b] = islands;
    a.lands[2][2] = { kind: LandKind.Base, value: 0 };
    b.lands[5][5] = { kind: LandKind.Town, value: 150 };
    b.hospital = 0;
    const { ctx } = makeCtx(hako, center);
    b.lands[5][6] = { kind: LandKind.Hospital, value: 0 };
    fire(ctx, a, b, 5, 5);
    expect(b.lands[5][5].value).toBe(50);
    b.lands[5][5].value = 150;
    b.hospital = 1;
    fire(ctx, a, b, 5, 5);
    expect(b.lands[5][5].value).toBe(70);
  });

  it("トランプは開始時の札と、ミサイルでめくった・壊した札の記録で揃える", async () => {
    const { hako, islands } = await setup(["Player", "Cards"]);
    const [a, b] = islands;
    a.lands[2][2] = { kind: LandKind.Base, value: 200 };
    b.lands[5][5] = { kind: LandKind.Trump, value: 3 };
    b.lands[5][7] = { kind: LandKind.Trump, value: 0 };
    b.lands[8][7] = { kind: LandKind.Trump, value: 0 };
    b.lands[8][9] = { kind: LandKind.Trump, value: 0 };
    let card = 3;
    const { ctx } = makeCtx(hako, (n) => (n === 14 ? card - 1 : center(n)));

    // 3 の札が別の理由で無くなっていても、開始時の記録と揃う
    b.lands[5][5] = { kind: LandKind.Sea, value: 0 };
    fire(ctx, a, b, 5, 7);
    expect(b.lands[5][7].kind).toBe(LandKind.Waste);

    // めくった札をミサイルで壊すと、その番号の記録が消える
    card = 4;
    fire(ctx, a, b, 8, 7);
    expect(b.lands[8][7]).toMatchObject({ kind: LandKind.Trump, value: 4 });
    fire(ctx, a, b, 8, 7);
    expect(b.lands[8][7].kind).toBe(LandKind.Waste);
    fire(ctx, a, b, 8, 9);
    expect(b.lands[8][9]).toMatchObject({ kind: LandKind.Trump, value: 4 });
  });

  it("保水力は開始時の森の割合とてるてるいのらで決める", async () => {
    const { islands } = await setup(["Weather"]);
    const [isl] = islands;
    const next = (start: { forestRate: number; tenki: number }) => {
      isl.weather = 1025; // 今日2・明日0 (快晴)・保水力5
      advanceWeather(isl, (n) => n - 1, start);
      return parseWeather(isl.weather).whp;
    };
    // 快晴は保水力から wp を引く。森が無いと wp=5、10%以上で wp=2 か 1
    expect(next({ forestRate: 0, tenki: 0 })).toBe(0);
    expect(next({ forestRate: 12, tenki: 0 })).toBe(3);
    expect(next({ forestRate: 12, tenki: -1 })).toBe(2);
  });

  it("宇宙工場は開始時に持っていたかで判定する", async () => {
    const { hako, islands } = await setup(["Space"]);
    const [isl] = islands;
    const { ctx } = makeCtx(hako, center);
    const grid = hako.spaceMap.grid;
    const build = (x: number): number | null => {
      grid[x][3] = { kind: LandKind.SpaceUnit, value: 10, nation: isl.id };
      const command = { kind: C.spaceBase.id, target: 0, x, y: 3, arg: 1 };
      return executeSpaceCommand(ctx, isl, command, C.spaceBase.cost);
    };
    const ext = isl as Island & { spaceHasFactory?: number };
    (hako.spaceMap as SpaceSubmapState).solarWindActive = false;
    grid[1][1] = { kind: LandKind.SpaceFactory, value: 30, nation: isl.id };
    ext.spaceHasFactory = 0; // このターンに建てた
    expect(build(2)).toBe(0);
    grid[1][1] = { kind: LandKind.Sea, value: 0 };
    ext.spaceHasFactory = 1; // このターンに失った
    expect(build(3)).toBe(1);
  });
});
