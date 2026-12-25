import { afterEach, describe, expect, it } from "vitest";
import {
  EXCHANGE_PENALTY_SELLER_ID,
  processExchangePenalties,
} from "../../../src/core/community";
import Hakojima from "../../../src/core/Hakojima";
import {
  encodeMonsterValue,
  encodeShipValue,
  HEX_RANGE_2,
  monsterSpec,
  restoreSeaBackingTerrain,
  stepHex,
} from "../../../src/core/hex";
import type { Island, Land } from "../../../src/core/Island";
import { lands } from "../../../src/core/lands";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  type IslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { turnMain } from "../../../src/core/turn/engine";
import { getAegisPool } from "../../../src/core/turn/missile";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

afterEach(() => {
  resetSettingsToDefaults();
});

const CELL = [5, 5] as const;

const reserve = (
  hako: Hakojima,
  island: Island,
  amount = 1,
  attack: 0 | 1 = 0,
): void => {
  hako.community.settingsOverrides = {
    ...hako.community.settingsOverrides,
    exchangePenaltySwitch: true,
    exchangePenaltyAttack: attack,
  };
  hako.community.offers.push({
    id: hako.community.nextOfferId++,
    sellerId: EXCHANGE_PENALTY_SELLER_ID,
    sellResource: "food",
    sellAmount: 0,
    wantResource: "money",
    wantAmount: 0,
    expireTurn: 0,
    bidStage: 0,
    bidderId: island.id,
    bidAmount: amount,
    rtime: 0,
  });
};

const setup = async (cell: Land) => {
  applyRuleset("qhako");
  const hako = new Hakojima();
  hako.islandTurn = 40;
  const isl = mustGetIsland(hako, await mustCreateIsland(hako, "Sanctioned"));
  isl.lands = makeEmptyLands();
  isl.lands[CELL[0]][CELL[1]] = cell;
  isl.pop = 1000;
  isl.money = 1000;
  isl.food = 1000;
  isl.evil = 100;
  isl.weather = 1114;
  return { hako, isl };
};

// 5発のうち1発だけ CELL に当て、残りは範囲の外周 (海) へ外す。special は random(n) の n ごとの値
const oneShot = (special: Record<number, number> = {}) => {
  let shots = 0;
  return (n: number): number => {
    if (n === settings.islandSize - 2) return CELL[0] - 1;
    if (n === HEX_RANGE_2) return shots++ === 0 ? 0 : 7;
    return special[n] ?? n - 1;
  };
};

const makeCtx = (
  hako: Hakojima,
  random: (n: number) => number,
): { ctx: TurnContext; memo: Record<number, IslandMemo> } => {
  const memo: Record<number, IslandMemo> = {};
  for (const i of hako.islands) memo[i.id] = createIslandMemo();
  const ctx: TurnContext = {
    hako,
    turn: hako.islandTurn,
    logData: hako.logData,
    islandMemo: memo,
    getIsland: (id) => hako.islands.find((i) => i.id === id),
    random,
    logEvent: (event, id, targetId = 0, mode = "public") =>
      hako.logData.pushEvent(event, hako.islandTurn, id, targetId, mode),
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: () => {},
  };
  return { ctx, memo };
};

const hit = async (cell: Land, special?: Record<number, number>) => {
  const { hako, isl } = await setup(cell);
  const random = oneShot(special);
  const { ctx, memo } = makeCtx(hako, random);
  reserve(hako, isl);
  expect(processExchangePenalties(hako, random, ctx)).toBe(1);
  return {
    hako,
    isl,
    memo: memo[isl.id],
    cell: isl.lands[CELL[0]][CELL[1]],
  };
};

const hasLog = (hako: Hakojima, text: string): boolean =>
  hako.logData.getLog().some((l) => l.log.includes(text));

describe("[M11] 取引の制裁ミサイルは集計の前に撃つので防がれない (Perl hako-turn.cgi:41, 2433, 2444, 2462, 2816)", () => {
  it("防衛施設に直接当たると1発で荒地になる", async () => {
    for (const value of [0, 2, 3, 11, 21]) {
      const { cell } = await hit({ kind: lands.Defence, value });
      expect(cell).toEqual({ kind: lands.Waste, value: 1 });
    }
  });

  it("イージス艦の迎撃回数と資金、防衛衛星を使わない", async () => {
    const { hako, isl } = await setup({ kind: lands.Plains, value: 0 });
    isl.lands[0][0] = {
      kind: lands.AegisShip,
      value: encodeShipValue(0, 3, isl.id),
    };
    isl.lands[CELL[0] + 1][CELL[1]] = { kind: lands.Defence, value: 0 };
    isl.satellites[4] = 1;
    reserve(hako, isl);
    // random(3) と random(2) が 0 なら、通常のミサイルは迎撃される
    processExchangePenalties(hako, oneShot({ 3: 0, 2: 0 }));
    expect(isl.lands[CELL[0]][CELL[1]].kind).toBe(lands.Waste);
    expect(isl.money).toBe(1000);
    expect(getAegisPool(isl, hako.islandTurn)).toBe(5);
  });

  it("病院があっても町の被害は減らない", async () => {
    const { hako, isl } = await setup({ kind: lands.Town, value: 150 });
    isl.hospital = 1;
    reserve(hako, isl);
    processExchangePenalties(hako, oneShot());
    expect(isl.lands[CELL[0]][CELL[1]].value).toBe(50);
  });
});

describe("[M12] 取引の制裁ミサイルの中止と天候 (Perl hako-turn.cgi:779-788, 886-891, 2200, 2425-2430)", () => {
  const fire = async (
    prepare: (hako: Hakojima, isl: Island) => void,
    special?: Record<number, number>,
  ) => {
    const { hako, isl } = await setup({ kind: lands.Plains, value: 0 });
    prepare(hako, isl);
    reserve(hako, isl);
    expect(processExchangePenalties(hako, oneShot(special))).toBe(1);
    return { hako, kind: isl.lands[CELL[0]][CELL[1]].kind };
  };

  it("国連保護中の島には撃たない", async () => {
    const zero = await fire((_, isl) => {
      isl.evil = 0;
      isl.turnsu = 100;
    });
    expect(zero.kind).toBe(lands.Plains);
    expect(hasLog(zero.hako, "unProtected")).toBe(true);
    const young = await fire((_, isl) => {
      isl.evil = 10;
      isl.turnsu = 39;
    });
    expect(young.kind).toBe(lands.Plains);
  });

  it("ゲーム開始から10ターン目までは撃たない", async () => {
    const at10 = await fire((hako) => {
      hako.islandTurn = 10;
    });
    expect(at10.kind).toBe(lands.Plains);
    expect(hasLog(at10.hako, "attackRestricted")).toBe(true);
    const at11 = await fire((hako) => {
      hako.islandTurn = 11;
    });
    expect(at11.kind).toBe(lands.Waste);
  });

  it("簡易トーナメント中は撃たない", async () => {
    const { hako, kind } = await fire((hako) => {
      hako.community.settingsOverrides = { gameModeFlags: { tournament: 1 } };
    });
    expect(kind).toBe(lands.Plains);
    expect(hasLog(hako, "command.cancel.noTargetPeople")).toBe(true);
  });

  it("対象の島の天気が曇り以下なら 1/6 で外れる", async () => {
    const cloudy = (_: Hakojima, isl: Island) => {
      isl.weather = 1124;
    };
    expect((await fire(cloudy, { 6: 0 })).kind).toBe(lands.Plains);
    expect((await fire(cloudy, { 6: 1 })).kind).toBe(lands.Waste);
    expect((await fire(() => {}, { 6: 0 })).kind).toBe(lands.Waste);
  });
});

describe("[M13] 取引の制裁ミサイルの着弾は通常のミサイルと同じ (Perl hako-turn.cgi:2552-3142)", () => {
  it("マイホームと富士山は1発で荒地になる", async () => {
    for (const cell of [
      { kind: lands.Myhome, value: 18 },
      { kind: lands.Fuji, value: 0 },
    ]) {
      expect((await hit(cell)).cell).toEqual({ kind: lands.Waste, value: 1 });
    }
  });

  it("海底都市と海底農場が壊れる", async () => {
    for (const cell of [
      { kind: lands.Sea, value: 0, kind2: lands.Town, value2: 50 },
      { kind: lands.Sea, value: 0, kind2: lands.Farm, value2: 20 },
    ]) {
      expect((await hit(cell)).cell).toEqual({ kind: lands.Sea, value: 0 });
    }
  });

  it("転移装置に当たると転移先の島の1マスが深い海になる", async () => {
    const { hako, isl } = await setup({ kind: lands.Plains, value: 0 });
    const dest = mustGetIsland(hako, await mustCreateIsland(hako, "Dest"));
    dest.lands = makeEmptyLands();
    dest.evil = 100;
    dest.lands[3][3] = { kind: lands.WarpR, value: 1 };
    const out = stepHex(3, 3, 1);
    dest.lands[out.sx][out.sy] = { kind: lands.Plains, value: 0 };
    isl.lands[CELL[0]][CELL[1]] = { kind: lands.Warp, value: dest.id };
    reserve(hako, isl);
    processExchangePenalties(hako, oneShot());
    expect(dest.lands[out.sx][out.sy]).toEqual({ kind: lands.Sea, value: 0 });
    expect(isl.lands[CELL[0]][CELL[1]].kind).toBe(lands.Warp);
  });

  it("反撃いのらは 1/2 で効かず、いのらゴーストは 1/5 でジバクレイになる", async () => {
    const counter = { kind: lands.Monster, value: encodeMonsterValue(18, 3) };
    expect(
      monsterSpec((await hit({ ...counter }, { 2: 0 })).cell.value).hp,
    ).toBe(3);
    expect(
      monsterSpec((await hit({ ...counter }, { 2: 1 })).cell.value).hp,
    ).toBe(2);
    const ghost = { kind: lands.Monster, value: encodeMonsterValue(5, 1) };
    const mutated = await hit({ ...ghost }, { 5: 0 });
    expect(monsterSpec(mutated.cell.value).kind).toBe(15);
    expect((await hit({ ...ghost }, { 5: 1 })).cell.kind).toBe(lands.Waste);
  });

  it("倒した怪獣は対象の島の餌になり、賞金は途中で切り詰めない [C3]", async () => {
    const { hako, isl } = await setup({
      kind: lands.Monster,
      value: encodeMonsterValue(1, 1),
    });
    isl.money = settings.maxMoney;
    const random = oneShot();
    const { ctx, memo } = makeCtx(hako, random);
    reserve(hako, isl);
    processExchangePenalties(hako, random, ctx);
    expect(isl.lands[CELL[0]][CELL[1]].kind).toBe(lands.Waste);
    expect(isl.money).toBe(settings.maxMoney + settings.monsterValue[1]);
    expect(memo[isl.id].esaAcquired).toBe(1);
  });

  it("宝船は対象の島に5000億円、海風船はさまざまな出来事を起こす", async () => {
    const treasure = await hit({
      kind: lands.TreasureS,
      value: encodeShipValue(0, 1, 0),
    });
    expect(treasure.cell.kind).toBe(lands.Sea);
    expect(treasure.isl.money).toBe(6000);

    const balloon = { kind: lands.BalloonS, value: encodeShipValue(0, 1, 0) };
    expect((await hit({ ...balloon }, { 100: 20 })).isl.food).toBe(11000);
    expect((await hit({ ...balloon }, { 100: 60 })).memo.bigmissile).toBe(1);
    expect((await hit({ ...balloon }, { 100: 30 })).cell.kind).toBe(
      lands.Flower,
    );
  });

  it("海賊船は 1/5 で幽霊船を呼んで沈み、無所属なら残る", async () => {
    const pirate = { kind: lands.Pirate, value: encodeShipValue(2, 1, 0) };
    const sunk = await hit({ ...pirate }, { 5: 0 });
    expect(sunk.cell.kind).toBe(lands.Sea);
    expect((sunk.isl as Island & { ghost?: number }).ghost).toBe(sunk.isl.id);
    expect((await hit({ ...pirate }, { 5: 1 })).cell.kind).toBe(lands.Pirate);
  });

  it("トランプは同じターンの制裁でめくった番号とだけ揃う", async () => {
    const flip = async (sameNumberFlippedBySanction: boolean) => {
      const { hako, isl } = await setup({ kind: lands.Trump, value: 0 });
      isl.lands[1][1] = {
        kind: lands.Trump,
        value: sameNumberFlippedBySanction ? 0 : 3,
      };
      const targets = sameNumberFlippedBySanction ? [0, CELL[0] - 1] : [4];
      let shots = 0;
      reserve(hako, isl, targets.length);
      processExchangePenalties(hako, (n) => {
        // 番号を引くのは最初の1発の直後。座標と同じ random(14) なので発数で見分ける
        if (n === 14 && shots % 5 === 1) return 2;
        if (n === settings.islandSize - 2) {
          return targets[Math.floor(shots / 5)];
        }
        // 1回 (5発) につき最初の1発だけ狙ったマスに当てる
        if (n === HEX_RANGE_2) return shots++ % 5 === 0 ? 0 : 7;
        return n - 1;
      });
      return isl.lands[CELL[0]][CELL[1]];
    };
    expect(await flip(false)).toEqual({ kind: lands.Trump, value: 3 });
    expect(await flip(true)).toEqual({ kind: lands.Waste, value: 1 });
  });

  it("着弾と発射数のログを通常のミサイルと同じ形で出し、1件の発数は変えない", async () => {
    const { hako, isl } = await setup({ kind: lands.Plains, value: 0 });
    reserve(hako, isl, 20);
    processExchangePenalties(hako, () => 0);
    const logs = hako.logData.getLog();
    const summaries = logs.filter((l) => l.log.includes("missileSummary"));
    expect(summaries).toHaveLength(16);
    expect(summaries[0].targetId).toBe(isl.id);
    expect(summaries[0].log).toContain('"fired":5');
    expect(summaries[0].log).toContain("箱庭資源取引委員会の");
  });

  it("turnMain から撃っても同じターンの処理が続く", async () => {
    const { hako, isl } = await setup({ kind: lands.Plains, value: 0 });
    for (const col of isl.lands) {
      for (const cell of col) cell.kind = lands.Town;
      for (const cell of col) cell.value = 100;
    }
    reserve(hako, isl, 2);
    turnMain(hako);
    expect(hasLog(hako, "missileSummary")).toBe(true);
    expect(hako.islands.some((i) => i.id === 255)).toBe(false);
  });
});

describe("[C1][C2] 制裁で地形が変わっても占有と船の下の地形が残る", () => {
  it("着弾で占有を変えない", async () => {
    const plains = await hit({ kind: lands.Plains, value: 0, nation: 7 });
    expect(plains.cell).toEqual({ kind: lands.Waste, value: 1, nation: 7 });
    const none = await hit({ kind: lands.Plains, value: 0 });
    expect(none.cell.nation).toBeUndefined();
    const ship = await hit({
      kind: lands.TreasureS,
      value: encodeShipValue(0, 1, 0),
      nation: 7,
    });
    expect(ship.cell.nation).toBe(7);
  });

  it("沈めた船の下の地形がターン末に戻る", async () => {
    const { isl } = await hit({
      kind: lands.TreasureS,
      value: encodeShipValue(0, 1, 0),
      kind2: lands.Oil,
      value2: 0,
    });
    expect(isl.lands[CELL[0]][CELL[1]].kind).toBe(lands.Sea);
    restoreSeaBackingTerrain(isl);
    expect(isl.lands[CELL[0]][CELL[1]].kind).toBe(lands.Oil);
  });

  it("人造怪獣の出現で占有を消さない", async () => {
    const { hako, isl } = await setup({
      kind: lands.Plains,
      value: 0,
      nation: 7,
    });
    reserve(hako, isl, 1, 1);
    processExchangePenalties(hako, () => 0);
    expect(isl.lands[CELL[0]][CELL[1]]).toMatchObject({
      kind: lands.Monster,
      nation: 7,
    });
  });
});
