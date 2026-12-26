import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import {
  encodeMonsterValue,
  encodeShipValue,
  stepHex,
} from "../../../src/core/hex";
import {
  type Island,
  type Land,
  lands as LandKind,
} from "../../../src/core/Island";
import { createBattleField } from "../../../src/core/islandActions";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { turnMain } from "../../../src/core/turn/engine";
import { processEachHex } from "../../../src/core/turn/growth";
import { processHexSeaInoraAndBalloon } from "../../../src/core/turn/qhakoEvents";
import { restoreUnderTerrain } from "../../../src/core/turn/qhakoShips";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

const last = (n: number): number => (n > 0 ? n - 1 : 0);

/** 島とマスの順番を、並んでいる通り (y ごとに x の昇順) に固定する。 */
function fixOrder(): void {
  vi.spyOn(Math, "random").mockReturnValue(0.999999);
}

async function setup(...names: string[]): Promise<{
  hako: Hakojima;
  islands: Island[];
}> {
  const hako = new Hakojima();
  const islands: Island[] = [];
  for (const name of names) {
    const island = mustGetIsland(hako, await mustCreateIsland(hako, name));
    island.lands = makeEmptyLands();
    // 人口0で死滅しないようにする
    island.lands[0][0] = { kind: LandKind.Town, value: 100 };
    island.turnsu = 1000;
    island.evil = 100;
    island.money = 5000;
    island.food = 5000;
    island.weather = 2224;
    island.commands = [];
    islands.push(island);
  }
  hako.islandTurn = 110;
  fixOrder();
  return { hako, islands };
}

function countLogs(hako: Hakojima, text: string): number {
  return hako.logData
    .getLog()
    .filter((l) => l.turn === hako.islandTurn && l.log.includes(text)).length;
}

/** (8, 8) から見て、fixOrder の順で後 (または前) に来る隣のマスの向き。 */
function neighbor(later: boolean): { dir: number; x: number; y: number } {
  for (let dir = 1; dir <= 6; dir++) {
    const { sx, sy } = stepHex(8, 8, dir);
    if (sy !== 8 && sy > 8 === later) return { dir, x: sx, y: sy };
  }
  throw new Error("隣のマスが無い");
}

beforeEach(() => {
  applyRuleset("qhako", { unProtectionTurns: 0, attackRestrictTurn: 0 });
});

afterEach(() => {
  vi.restoreAllMocks();
  resetSettingsToDefaults();
});

describe("[C5] 成長・船・怪獣を同じ1周の中でマスに来た順に処理する", () => {
  it.each([
    [true, 0],
    [false, 1],
  ])(
    "怪獣に覆われた温泉は、順番が後 (%s) なら収入が無い",
    async (later, incomes) => {
      const { hako, islands } = await setup("Onsen");
      const [island] = islands;
      const { dir, x, y } = neighbor(later);
      island.lands[8][8] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(1, 3),
      };
      island.lands[x][y] = { kind: LandKind.Waste, value: 50 };
      turnMain(hako, { random: (n) => (n === 6 ? dir - 1 : last(n)) });
      expect(countLogs(hako, "growth.oilIncome")).toBe(incomes);
      expect(island.lands[x][y].kind).toBe(LandKind.Monster);
    },
  );

  it("怪獣が去った後のマスに、同じターンの汚染が広がる", async () => {
    const { hako, islands } = await setup("Osen");
    const [island] = islands;
    const to = neighbor(false);
    const osen = neighbor(true);
    island.lands[8][8] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    island.lands[to.x][to.y] = { kind: LandKind.Plains, value: 0 };
    island.lands[osen.x][osen.y] = { kind: LandKind.Osen, value: 5 };
    turnMain(hako, {
      random: (n) => (n === 6 ? to.dir - 1 : n === 5 ? 0 : last(n)),
    });
    expect(island.lands[to.x][to.y].kind).toBe(LandKind.Monster);
    expect(island.lands[8][8].kind).toBe(LandKind.Osen);
  });

  it("船が去った後の海に、同じターンに海風船が出る", async () => {
    const { hako, islands } = await setup("Balloon");
    const [island] = islands;
    for (let x = 0; x < 10; x++) {
      island.lands[x][0] = { kind: LandKind.Bigcity, value: 0 };
    }
    island.food = 90000;
    const to = neighbor(true);
    island.lands[8][8] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(1, 1, island.id),
      kind2: LandKind.Sea,
      value2: 0,
    };
    turnMain(hako, {
      random: (n) => {
        if (n === 6) return to.dir - 1;
        if (
          n === settings.disMonsterU &&
          island.lands[8][8].kind === LandKind.Sea
        ) {
          return 1;
        }
        return last(n);
      },
    });
    expect(island.lands[to.x][to.y].kind).toBe(LandKind.FishSShip);
    expect(island.lands[8][8].kind).toBe(LandKind.BalloonS);
  });

  it.each([
    [LandKind.Oil, 0, { kind: LandKind.Oil, value: 0 }],
    [
      LandKind.Oil,
      50,
      { kind: LandKind.Sea, value: 0, kind2: LandKind.Town, value2: 50 },
    ],
  ])(
    "沈んだ船の下の施設 (%i, %i) は、同じターンに海風船や埋め立ていのらが出ても残る (Perl 5650-5662)",
    async (kind2, value2, restored) => {
      const { hako, islands } = await setup("Under");
      const [island] = islands;
      island.pop = settings.disMonsBorder1;
      const ctx = {
        turn: hako.islandTurn,
        hako,
        islandMemo: { [island.id]: createIslandMemo() },
        random: () => 1,
        logEvent: () => {},
      } as unknown as TurnContext;
      const sunk: Land = { kind: LandKind.Sea, value: 0, kind2, value2 };

      island.lands[5][5] = { ...sunk };
      processHexSeaInoraAndBalloon(ctx, island, 5, 5, 0);
      expect(island.lands[5][5].kind).toBe(LandKind.BalloonS);
      restoreUnderTerrain(island.lands, 5, 5);
      expect(island.lands[5][5]).toEqual(restored);

      island.lands[5][5] = { ...sunk };
      ctx.random = () => 0;
      processHexSeaInoraAndBalloon(ctx, island, 5, 5, 0);
      expect(island.lands[5][5]).toMatchObject({
        kind: LandKind.Monster,
        kind2,
        value2,
      });
    },
  );

  it("維持費不足で壊れたマスにも、同じターンの汚染が広がる", async () => {
    const { hako, islands } = await setup("NoMoney");
    const [island] = islands;
    const osen = neighbor(true);
    const size = settings.islandSize;
    const rpx = Array.from({ length: size * size }, (_, i) => i % size);
    const rpy = rpx.map((_, i) => Math.floor(i / size));
    const ctx: TurnContext = {
      hako,
      turn: hako.islandTurn,
      logData: hako.logData,
      islandMemo: { [island.id]: createIslandMemo() },
      getIsland: () => island,
      random: (n) => (n === 5 ? 0 : last(n)),
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    for (const kind of [
      LandKind.Fire,
      LandKind.Windmill,
      LandKind.Police,
      LandKind.Hospital,
    ]) {
      island.money = 0;
      island.lands[8][8] = { kind, value: 0 };
      island.lands[osen.x][osen.y] = { kind: LandKind.Osen, value: 5 };
      processEachHex(ctx, island, rpx, rpy);
      expect(island.lands[8][8].kind).toBe(LandKind.Osen);
    }
  });

  it("海底探査船が呼び出したシーいのらは次のターンから動き、国連の成敗も次のターン", async () => {
    const { hako, islands } = await setup("Probe");
    const [island] = islands;
    island.evil = 0;
    const to = neighbor(true);
    island.lands[8][8] = {
      kind: LandKind.ProbeShip,
      value: encodeShipValue(0, 1, island.id),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const random = (n: number) =>
      n === 6 ? to.dir - 1 : n === 100 ? 81 : last(n);
    turnMain(hako, { random });
    expect(island.lands[8][8]).toMatchObject({
      kind: LandKind.Monster,
      value: encodeMonsterValue(9, 5),
    });
    turnMain(hako, { random });
    expect(island.lands[8][8].kind).toBe(LandKind.Waste);
  });

  it("海底探査船が噴火を起こすと、後のマスの火災の制裁は消える", async () => {
    const results: number[] = [];
    for (const probe of [83, 50]) {
      const { hako, islands } = await setup("Punish");
      const [island] = islands;
      const to = neighbor(true);
      island.lands[8][8] = {
        kind: LandKind.ProbeShip,
        value: encodeShipValue(0, 1, island.id),
        kind2: LandKind.Sea,
        value2: 0,
      };
      island.lands[12][12] = { kind: LandKind.Town, value: 100 };
      hako.community.punishQueue = [
        { turn: 110, islandId: island.id, kind: 11, x: 12, y: 12 },
      ];
      turnMain(hako, {
        random: (n) => (n === 6 ? to.dir - 1 : n === 100 ? probe : last(n)),
      });
      results.push(island.lands[12][12].kind);
      vi.restoreAllMocks();
    }
    expect(results).toEqual([LandKind.Town, LandKind.Waste]);
  });

  it("油田が船に覆われても、油田の収入は全油田分が1回だけ入る (G5 は変えない)", async () => {
    for (const others of [0, 1]) {
      const { hako, islands } = await setup("Oil");
      const [island] = islands;
      const to = neighbor(true);
      island.lands[8][8] = {
        kind: LandKind.FishSShip,
        value: encodeShipValue(1, 1, island.id),
        kind2: LandKind.Sea,
        value2: 0,
      };
      island.lands[to.x][to.y] = { kind: LandKind.Oil, value: 0 };
      if (others) island.lands[3][3] = { kind: LandKind.Oil, value: 0 };
      turnMain(hako, { random: (n) => (n === 6 ? to.dir - 1 : last(n)) });
      expect(island.lands[to.x][to.y].kind).toBe(LandKind.FishSShip);
      expect(countLogs(hako, "growth.oilIncome")).toBe(1);
      expect(
        countLogs(hako, `"amount":${settings.oilMoney * (1 + others)}`),
      ).toBe(1);
      vi.restoreAllMocks();
    }
  });
});

describe("[C5] 災害から死滅判定までを島ごとに続ける", () => {
  it.each([
    ["先", true, 200],
    ["後", false, 100],
  ])(
    "転移してきた隕石の被害は、受けた島の処理が%sなら%sで次のターンの数字に出る",
    async (_label, victimFirst, pop) => {
      const { hako, islands } = await setup("Victim", "Sender");
      const [victim, sender] = islands;
      if (!victimFirst) hako.islands.reverse();
      const end = settings.islandSize - 1;
      victim.lands[end][end] = { kind: LandKind.Town, value: 100 };
      for (let x = 0; x <= end; x++) {
        for (let y = 0; y <= end; y++) {
          if (x + y > 0) {
            sender.lands[x][y] = { kind: LandKind.Warp, value: victim.id };
          }
        }
      }
      hako.community.punishQueue = [
        { turn: 110, islandId: sender.id, kind: 7, x: 0, y: 0 },
      ];
      turnMain(hako, { random: last });
      expect(victim.lands[end][end]).toMatchObject({
        kind: LandKind.Sea,
        value: 0,
      });
      expect(victim.pop).toBe(pop);
      // 次のターンには必ず反映する
      turnMain(hako, { random: last });
      expect(victim.pop).toBe(100);
    },
  );

  it.each([
    ["後", true],
    ["先", false],
  ])(
    "降伏の報酬は、勝った島の処理が%sならその島の同じターンの集計に入る (%s)",
    async (_label, loserFirst) => {
      settings.possessThreshold = 50;
      const { hako, islands } = await setup("Loser", "Winner");
      const [loser, winner] = islands;
      if (!loserFirst) hako.islands.reverse();
      for (const column of loser.lands) {
        for (const cell of column as Land[]) cell.nation = winner.id;
      }
      hako.islandTurn = settings.turnPrizeVarious - 1;
      turnMain(hako, { random: last });
      expect(loser.evil).toBe(0);
      expect(winner.winP).toBeGreaterThan(0);
      const total = hako.community.worldStatsHistory?.at(-1)?.totalMoney ?? 0;
      if (loserFirst) expect(total).toBeGreaterThan(90000);
      else expect(total).toBeLessThan(50000);
    },
  );
});

describe("[C5] 乱数を固定して続けて進めても値が壊れない", () => {
  // mulberry32
  const seeded = (seed: number) => {
    let a = seed;
    return (): number => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  const seeds = Array.from(
    { length: Number(process.env.C5_SEEDS ?? 2) },
    (_, i) => i + 1,
  );

  it.each(seeds)("seed %i", { timeout: 60000 }, async (seed) => {
    const rand = seeded(seed);
    vi.spyOn(Math, "random").mockImplementation(rand);
    settings.possessThreshold = seed % 2 === 0 ? 60 : 0;
    const random = (n: number) => Math.floor(rand() * n);
    const hako = new Hakojima();
    for (const name of ["SimA", "SimB", "SimC", "SimD", "SimE"]) {
      await mustCreateIsland(hako, name);
    }
    expect(createBattleField(hako, "SimBF").ok).toBe(true);
    hako.islandTurn = 280;
    const ids = hako.islands.map((i) => i.id);
    const kinds = Object.values(LandKind).filter(
      (k): k is LandKind => typeof k === "number" && k <= 47,
    );

    for (let t = 0; t < 40; t++) {
      for (const island of hako.islands) {
        if (island.id > 90) continue;
        if (t % 10 === 0) {
          island.turnsu = Math.max(island.turnsu, 500);
          island.evil = 100;
          island.money = random(3) === 0 ? 0 : 9000;
          island.food = 9000;
          for (let i = 0; i < 60; i++) {
            const x = random(settings.islandSize);
            const y = random(settings.islandSize);
            const nation = random(4) === 0 ? ids[random(5)] : 0;
            const r = random(10);
            if (r < 2) {
              island.lands[x][y] = {
                kind: LandKind.Monster,
                value: encodeMonsterValue(random(32), 1 + random(9)),
                nation,
              };
            } else if (r < 5) {
              island.lands[x][y] = {
                kind: [101, 102, 103, 104, 107, 108, 109, 110, 111, 112][
                  random(10)
                ],
                value: encodeShipValue(random(5), 1, ids[random(5)]),
                kind2: random(3) === 0 ? LandKind.Oil : LandKind.Sea,
                value2: 0,
                nation,
              };
            } else {
              const kind = kinds[random(kinds.length)];
              const value =
                kind === LandKind.Warp ? ids[random(5)] : random(100);
              island.lands[x][y] = { kind, value, nation };
            }
          }
        }
        island.commands.unshift({
          kind: coms.coms.missileNM.id,
          target: ids[random(ids.length)],
          x: random(settings.islandSize),
          y: random(settings.islandSize),
          arg: 3,
        });
      }

      turnMain(hako, { random });

      for (const island of hako.islands) {
        const bf = island.id > 90;
        for (const key of [
          "money",
          "food",
          "oil",
          "ore",
          "weapon",
          "area",
          "farm",
          "factory",
          "tower",
          "mountain",
          "port",
          "winP",
          "loseP",
        ] as const) {
          const value = island[key];
          expect(Number.isFinite(value), `${key}=${value}`).toBe(true);
          expect(value, key).toBeGreaterThanOrEqual(0);
        }
        expect(island.pop).toSatisfy((v: number) =>
          bf ? v === -island.id : v > 0,
        );
        for (const cell of island.lands.flat()) {
          for (const v of [
            cell.kind,
            cell.value,
            cell.kind2 ?? 0,
            cell.value2 ?? 0,
            cell.nation ?? 0,
          ]) {
            if (!Number.isInteger(v) || v < 0) {
              throw new Error(`壊れたマス: ${JSON.stringify(cell)}`);
            }
          }
        }
      }
    }
  });
});
