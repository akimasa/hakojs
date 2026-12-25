import { afterEach, beforeEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import { estimateIsland, stepHex } from "../../../src/core/hex";
import type * as Island from "../../../src/core/Island";
import { lands as LandKind } from "../../../src/core/lands";
import {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  randomPointArray,
  type TurnContext,
} from "../../../src/core/turn/context";
import { turnMain } from "../../../src/core/turn/engine";
import { processEachHex } from "../../../src/core/turn/growth";
import { maintainMegaAndHugeFacilities } from "../../../src/core/turn/merge";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

// 災害・天候などの確率イベントが起きにくい乱数
const highRandom = (n: number) => Math.max(0, n - 1);

async function setup(): Promise<{ hako: Hakojima; isl: Island.Island }> {
  const hako = new Hakojima();
  hako.islandTurn = 10;
  const isl = mustGetIsland(hako, await mustCreateIsland(hako, "GrowIsle"));
  isl.lands = makeEmptyLands();
  isl.money = 1000;
  isl.food = 1000;
  isl.evil = 10;
  isl.weather = 2224; // 曇り
  return { hako, isl };
}

/** 左上から行ごとに成長処理を1回通す */
function grow(
  hako: Hakojima,
  isl: Island.Island,
  random: (n: number) => number = highRandom,
  propaganda = 0,
): void {
  const { rpx, rpy } = randomPointArray();
  const order = rpx
    .map((x, i) => ({ x, y: rpy[i] }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const memo = createIslandMemo();
  memo.propaganda = propaganda;
  const ctx: TurnContext = {
    turn: hako.islandTurn,
    logData: hako.logData,
    islandMemo: { [isl.id]: memo },
    getIsland: () => isl,
    random,
    logEvent: () => {},
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: () => {},
  };
  processEachHex(
    ctx,
    isl,
    order.map((p) => p.x),
    order.map((p) => p.y),
  );
}

beforeEach(() => {
  applyRuleset("qhako");
});

afterEach(() => {
  resetSettingsToDefaults();
});

describe("[G1] 海底都市は町と同じ成長処理を通る (Perl hako-turn.cgi:4893-5043)", () => {
  const city = (value2: number): Island.Land => ({
    kind: LandKind.Sea,
    value: 0,
    kind2: LandKind.Town,
    value2,
  });

  it("維持費として資金1と規模×0.2の食料を払い、周囲の森の補正を受けて育つ", async () => {
    const { hako, isl } = await setup();
    isl.lands[5][5] = city(50);
    isl.lands[6][5] = { kind: LandKind.Forest, value: 10 };
    grow(hako, isl);
    expect(isl.money).toBe(999);
    expect(isl.food).toBe(990);
    expect(isl.lands[5][5]).toEqual(city(62)); // 50 + 12
  });

  it("規模100以上も条件が良ければ育ち、上限は200", async () => {
    const { hako, isl } = await setup();
    isl.lands[5][5] = city(100);
    isl.lands[9][9] = city(199);
    grow(hako, isl, highRandom, 1);
    expect(isl.lands[5][5].value2).toBe(104);
    expect(isl.lands[9][9].value2).toBe(200);
  });

  it("食料不足で35未満になると、占有を残して海に戻る", async () => {
    const { hako, isl } = await setup();
    isl.food = -1;
    isl.lands[5][5] = { ...city(35), nation: 7 };
    grow(hako, isl);
    expect(isl.lands[5][5]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      nation: 7,
    });
  });

  it("以前の処理で35未満になって保存された海底都市も、減る条件でなければ育つ", async () => {
    const { hako, isl } = await setup();
    isl.lands[5][5] = city(20);
    grow(hako, isl);
    expect(isl.lands[5][5]).toEqual(city(30));
  });
});

describe("[G2] 規模130以上のスラム街はターンの始めと終わりにだけ町へ変わる (Perl hako-turn.cgi:4902-5038, 9487-9494, 9796-9799)", () => {
  it("成長の途中で130以上になっても、その場ではスラム街のまま", async () => {
    const { hako, isl } = await setup();
    isl.lands[5][5] = { kind: LandKind.Slum, value: 129 };
    isl.lands[9][9] = { kind: LandKind.Slum, value: 150 };
    grow(hako, isl, highRandom, 1);
    expect(isl.lands[5][5]).toEqual({ kind: LandKind.Slum, value: 130 });
    expect(isl.lands[9][9]).toEqual({ kind: LandKind.Slum, value: 150 });
  });

  it("再集計だけでは変わらず、ターン処理の集計で町に変わる", async () => {
    const { hako, isl } = await setup();
    isl.lands[5][5] = { kind: LandKind.Slum, value: 150 };
    estimateIsland(isl);
    expect(isl.lands[5][5].kind).toBe(LandKind.Slum);
    expect(isl.pop).toBe(150);
    turnMain(hako, { random: highRandom });
    expect(isl.lands[5][5].kind).toBe(LandKind.Town);
  });

  it("成長で130に達したスラム街は、同じターンの終わりに町へ変わる", async () => {
    const { hako, isl } = await setup();
    isl.lands[5][5] = { kind: LandKind.Slum, value: 129 };
    isl.commands[0] = {
      kind: coms.coms.propaganda.id,
      target: isl.id,
      x: 0,
      y: 0,
      arg: 0,
    };
    turnMain(hako, { random: highRandom });
    expect(isl.lands[5][5]).toMatchObject({ kind: LandKind.Town, value: 130 });
  });
});

describe("[G3] 元に戻った巨大農場は、そのターンの合体の起点にならない (Perl hako-turn.cgi:4982-5007, 5473-5481)", () => {
  it("隣に合体できる農場があっても農場のまま残る", async () => {
    const { hako, isl } = await setup();
    isl.food = -1;
    isl.lands[3][4] = { kind: LandKind.Farm, value: 50 };
    isl.lands[4][4] = { kind: LandKind.MegaFarm, value: 1 };
    grow(hako, isl, (n) => (n === 30 ? 0 : highRandom(n))); // 30: 合体の抽選
    expect(isl.lands[4][4]).toEqual({ kind: LandKind.Farm, value: 50 });
    expect(isl.lands[3][4]).toEqual({ kind: LandKind.Farm, value: 50 });
  });
});

describe("[G4] 公害の連鎖が止まれば合体の確率も戻る (Perl hako-turn.cgi:4906-4908, 5500-5503)", () => {
  it("連鎖が止まった後のマスは通常の確率 (1/30) で合体する", async () => {
    const { hako, isl } = await setup();
    isl.pop = 3000;
    (isl as Island.Island & { Pollution?: number }).Pollution = 1;
    isl.lands[0][0] = { kind: LandKind.Town, value: 50 };
    isl.lands[4][4] = { kind: LandKind.Farm, value: 50 };
    isl.lands[5][4] = { kind: LandKind.Farm, value: 50 };
    grow(hako, isl, (n) => (n === 30 ? 0 : highRandom(n)));
    expect(isl.lands[0][0].kind).toBe(LandKind.Osen);
    expect(isl.lands[4][4].kind).toBe(LandKind.MegaFarm);
  });
});

describe("[G6] 超巨大都市へ発展した碑も、そのターンの収入と怪獣化の抽選を続ける (Perl hako-turn.cgi:5161-5210)", () => {
  async function setupCenter() {
    const { hako, isl } = await setup();
    isl.pop = 12000;
    isl.tower = 500;
    isl.lands[6][6] = { kind: LandKind.Monument, value: 9 };
    for (let dir = 1; dir < 7; dir++) {
      const { sx, sy } = stepHex(6, 6, dir);
      isl.lands[sx][sy] = { kind: LandKind.Megacity, value: dir };
    }
    return { hako, isl };
  }

  it("純金の碑なら300億円が入る", async () => {
    const { hako, isl } = await setupCenter();
    grow(hako, isl, (n) => (n === 4 ? 0 : highRandom(n)));
    expect(isl.lands[6][6]).toEqual({ kind: LandKind.Hugecity, value: 9 });
    expect(isl.money).toBe(1300);
  });

  it("1/10000 の抽選に当たると中心がゴールドゴーストになる", async () => {
    const { hako, isl } = await setupCenter();
    grow(hako, isl, (n) => (n === 4 || n === 10000 ? 0 : highRandom(n)));
    expect(isl.lands[6][6].kind).toBe(LandKind.Monster);
    expect(isl.money).toBe(1000);
  });
});

describe("[G7] 超巨大都市が崩れる範囲と農場の集計 (Perl hako-turn.cgi:9599-9601, 9718-9789)", () => {
  it("行ごとに調べるので、中心より上の行と左の区画は次のターンまで残る", async () => {
    const { isl } = await setup();
    isl.lands[8][8] = { kind: LandKind.Hugecity, value: 1 };
    for (let dir = 1; dir < 7; dir++) {
      const { sx, sy } = stepHex(8, 8, dir);
      isl.lands[sx][sy] = { kind: LandKind.Hugecity, value: 50 };
    }
    isl.lands[7][8] = { kind: LandKind.Waste, value: 0 };
    maintainMegaAndHugeFacilities(isl);
    const kindAt = (dir: number) => {
      const { sx, sy } = stepHex(8, 8, dir);
      return isl.lands[sx][sy].kind;
    };
    expect(isl.lands[8][8].kind).toBe(LandKind.Monument);
    expect([1, 6].map(kindAt)).toEqual([LandKind.Hugecity, LandKind.Hugecity]);
    expect([2, 3, 4].map(kindAt)).toEqual([
      LandKind.Town,
      LandKind.Town,
      LandKind.Town,
    ]);
  });

  it("崩れた農場は風車が近くにあっても50で数え、次のターン末まで続く", async () => {
    const { hako, isl } = await setup();
    isl.lands[5][5] = { kind: LandKind.Hugecity, value: 80 };
    isl.lands[6][5] = { kind: LandKind.Windmill, value: 0 };
    maintainMegaAndHugeFacilities(isl);
    estimateIsland(isl);
    expect(isl.lands[5][5]).toEqual({ kind: LandKind.Farm, value: 50 });
    expect(isl.farm).toBe(50);

    // 保存して読み込み直しても変わらない
    const repo = openNodeRepository(":memory:");
    repo.saveAll(hako);
    const reloaded = new Hakojima();
    repo.loadInto(reloaded);
    expect(mustGetIsland(reloaded, isl.id).farm).toBe(50);

    maintainMegaAndHugeFacilities(isl);
    estimateIsland(isl);
    expect(isl.farm).toBe(100);
  });
});

describe("[G9] 向きや区画の値が範囲外の巨大施設は通常の施設に戻る (Perl hako-turn.cgi:9668-9717, 9775-9778, 9804-9821)", () => {
  it.each([0, 7, 200])("値が %i の巨大施設", async (value) => {
    const { isl } = await setup();
    isl.lands[2][2] = { kind: LandKind.Megacity, value };
    isl.lands[5][5] = { kind: LandKind.MegaFact, value };
    isl.lands[8][8] = { kind: LandKind.MegaFarm, value };
    isl.lands[10][10] = { kind: LandKind.Megatower, value };
    maintainMegaAndHugeFacilities(isl);
    expect(isl.lands[2][2]).toEqual({ kind: LandKind.Town, value: 190 });
    expect(isl.lands[5][5]).toEqual({ kind: LandKind.Factory, value: 90 });
    expect(isl.lands[8][8]).toEqual({ kind: LandKind.Farm, value: 50 });
    expect(isl.lands[10][10]).toEqual({ kind: LandKind.Tower, value: 190 });
  });

  it("値が100〜200の超巨大都市は、中心が無ければ農場に戻る", async () => {
    const { isl } = await setup();
    isl.lands[2][2] = { kind: LandKind.Hugecity, value: 100 };
    isl.lands[8][8] = { kind: LandKind.Hugecity, value: 200 };
    maintainMegaAndHugeFacilities(isl);
    expect(isl.lands[2][2]).toEqual({ kind: LandKind.Farm, value: 50 });
    expect(isl.lands[8][8]).toEqual({ kind: LandKind.Farm, value: 50 });
  });
});

describe("[G10] 工作員の地震は、同じターンの制裁「火災」を上書きする (Perl hako-turn.cgi:4581-4583, 5677-5679)", () => {
  async function runPunishTurn(withSpy: boolean): Promise<Island.Island> {
    const { hako, isl } = await setup();
    const spyId = await mustCreateIsland(hako, "SpyIsle");
    isl.lands[1][1] = { kind: LandKind.Town, value: 100 };
    hako.community.punishQueue = [
      { turn: hako.islandTurn, islandId: isl.id, kind: 11, x: 1, y: 1 },
    ];
    if (withSpy) {
      hako.delayedCommands = [
        {
          executeTurn: hako.islandTurn + 1,
          islandId: spyId,
          kind: coms.coms.spyAgent.id,
          target: isl.id,
          x: 10,
          y: 10,
          arg: 0,
        },
      ];
    }
    turnMain(hako, { random: highRandom });
    return isl;
  }

  it("地震が重なると、制裁の火災は起きない", async () => {
    expect((await runPunishTurn(false)).lands[1][1].kind).toBe(LandKind.Waste);
    expect((await runPunishTurn(true)).lands[1][1].kind).toBe(LandKind.Town);
  });
});
