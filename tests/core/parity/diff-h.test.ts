import { afterEach, beforeEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import { expToLevel } from "../../../src/core/hex";
import { type Land, lands as LandKind } from "../../../src/core/Island";
import { createNewIsland } from "../../../src/core/islandActions";
import {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { loadSnapshot, serializeSnapshot } from "../../../src/core/snapshot";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import {
  executeSpaceCommand,
  generateRegeneratedOceanMap,
  type SpaceSubmapState,
  spaceEstimate,
  spaceHex,
} from "../../../src/core/turn/submaps";

async function createIsland(hako: Hakojima, name: string) {
  const res = await createNewIsland(hako, {
    name,
    password: "pass",
    password2: "pass",
  });
  if (!res.ok) throw new Error(`createNewIsland failed: ${res.err}`);
  const island = hako.islands.find((i) => i.id === res.id);
  if (!island) throw new Error("missing island");
  return island;
}

function makeCtx(
  hako: Hakojima,
  random: (n: number) => number = last,
): TurnContext {
  const islandMemo: TurnContext["islandMemo"] = {};
  for (const isl of hako.islands) {
    islandMemo[isl.id] = createIslandMemo();
    islandMemo[isl.id].oldPop = isl.pop;
  }
  return {
    turn: hako.islandTurn,
    logData: hako.logData,
    islandMemo,
    oceanMap: hako.oceanMap,
    spaceMap: hako.spaceMap,
    getAllIslands: () => hako.islands,
    getIsland: (id) => hako.islands.find((i) => i.id === id),
    random,
    logEvent: (event, id, targetId = 0, mode = "public") =>
      hako.logData.pushEvent(event, hako.islandTurn, id, targetId, mode),
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: () => {},
  };
}

/** 常に最大値。座標のシャッフルは並びを変えず、宇宙ミサイルは外れない。 */
const last = (n: number) => (n > 0 ? n - 1 : 0);

function setSpace(hako: Hakojima, x: number, y: number, cell: Land): void {
  hako.spaceMap.grid[x][y] = cell;
}

beforeEach(() => {
  applyRuleset("qhako", { giveupTurn: 999, attackRestrictTurn: 0 });
});

afterEach(() => {
  resetSettingsToDefaults();
});

describe("[U1] 海域のプレイヤー島に耐久を付けない (Perl hako-make.cgi:192-194)", () => {
  const playerShields = (grid: { kind: number; value2?: number }[][]) =>
    grid
      .flat()
      .filter((c) => c.kind === LandKind.OceanPlayer)
      .map((c) => c.value2 ?? 0);

  it("新しい島と海域の再生成で耐久を入れない", async () => {
    const hako = new Hakojima();
    await createIsland(hako, "U1New");
    expect(playerShields(hako.oceanMap.grid)).toEqual([0]);
    expect(
      playerShields(generateRegeneratedOceanMap(hako, () => 0).grid),
    ).toEqual([0]);
  });

  it("旧版で保存した耐久は読み込み時に取り除き、ほかの地形の value2 は残す", async () => {
    const hako = new Hakojima();
    const isl = await createIsland(hako, "U1Old");
    const { oceanX = 0, oceanY = 0 } = isl;
    hako.oceanMap.grid[oceanX][oceanY].value2 = 5;
    const shipX = oceanX === 0 ? 1 : 0;
    hako.oceanMap.grid[shipX][0] = {
      kind: LandKind.FishSShip,
      value: 0,
      value2: 7,
    };
    const loaded = new Hakojima();
    loadSnapshot(loaded, serializeSnapshot(hako));
    expect(loaded.oceanMap.grid[oceanX][oceanY].value2).toBe(0);
    expect(loaded.oceanMap.grid[shipX][0].value2).toBe(7);
  });
});

describe("[U4] 宇宙ミサイルは1基ごとに今の地形を見る (Perl hako-turn.cgi:3605-3618)", () => {
  async function fireAtOwnBase(secondBaseExp: number) {
    const hako = new Hakojima();
    const isl = await createIsland(hako, "U4");
    isl.money = 9999;
    isl.prize = "512,0,";
    setSpace(hako, 2, 2, {
      kind: LandKind.SpaceBase,
      value: 0,
      nation: isl.id,
    });
    setSpace(hako, 2, 3, {
      kind: LandKind.SpaceBase,
      value: secondBaseExp,
      nation: isl.id,
    });
    const res = executeSpaceCommand(
      makeCtx(hako),
      isl,
      { kind: coms.coms.spaceMissileGM.id, target: 0, x: 2, y: 3, arg: 10 },
      100,
    );
    expect(res).toBe(1);
    return { shots: (9999 - isl.money) / 100, cell: hako.spaceMap.grid[2][3] };
  }

  it("発射中に失った基地からは撃たない", async () => {
    const { shots, cell } = await fireAtOwnBase(0);
    expect(cell.kind).toBe(LandKind.SpaceUnit);
    expect(shots).toBe(1);
  });

  it("被弾でレベルが下がった基地は、下がったレベルの数だけ撃つ", async () => {
    let exp = 0;
    while (expToLevel({ kind: LandKind.SpaceBase, value: exp }) < 3) exp++;
    const { shots, cell } = await fireAtOwnBase(exp + 5);
    expect(cell.kind).toBe(LandKind.SpaceBase);
    // 1基目が1発、レベル3から2に下がった2基目が2発
    expect(shots).toBe(3);
  });
});

describe("[U6] 宇宙入植の人口上限は成長処理で丸める (Perl hako-turn.cgi:3890, 9187-9188)", () => {
  it("入植の直後は200を超え、同じターンのミサイルはその人口から引き、成長処理で200になる", async () => {
    const hako = new Hakojima();
    const isl = await createIsland(hako, "U6");
    isl.money = 9999;
    isl.prize = "512,0,";
    for (const [x, y] of [
      [2, 3],
      [2, 5],
    ]) {
      setSpace(hako, x, y, {
        kind: LandKind.SpaceCity,
        value: 190,
        nation: isl.id,
      });
    }
    setSpace(hako, 2, 8, {
      kind: LandKind.SpaceBase,
      value: 0,
      nation: isl.id,
    });
    const ctx = makeCtx(hako);
    const run = (kind: number, y: number) =>
      executeSpaceCommand(ctx, isl, { kind, target: 0, x: 2, y, arg: 1 }, 100);
    expect(run(coms.coms.spacePioneer.id, 3)).toBe(1);
    expect(run(coms.coms.spacePioneer.id, 5)).toBe(1);
    expect(hako.spaceMap.grid[2][3].value).toBe(220);
    expect(run(coms.coms.spaceMissileGM.id, 3)).toBe(1);
    expect(hako.spaceMap.grid[2][3].value).toBe(220 - 49);

    spaceHex(ctx, hako, last);
    expect(hako.spaceMap.grid[2][5].value).toBe(200);
  });
});

describe("[U8][M4] 衛星の維持費切れと迎撃の燃料 (Perl hako-turn.cgi:9198-9225)", () => {
  async function setup(name: string) {
    const hako = new Hakojima();
    const isl = await createIsland(hako, name);
    isl.money = 5000;
    hako.spaceMap.solarWindTurn = 100;
    const satellite = (x: number, y: number, type: number, fuel: number) =>
      setSpace(hako, x, y, {
        kind: LandKind.SpaceSatellite,
        value: type,
        value2: fuel,
        nation: isl.id,
      });
    return { hako, isl, satellite, grid: hako.spaceMap.grid };
  }

  it("[M4] 迎撃回数+1 の燃料を最初に処理した1基だけが払い、ほかは1だけ減る", async () => {
    const { hako, isl, satellite, grid } = await setup("M4");
    satellite(2, 2, 4, 20);
    satellite(2, 3, 4, 20);
    const ctx = makeCtx(hako);
    ctx.islandMemo[isl.id].defenseSatelliteHits = 5;
    spaceHex(ctx, hako, last);
    expect([grid[2][2].value2, grid[2][3].value2]).toEqual([14, 19]);
    expect(isl.money).toBe(5000 - 500);
  });

  it("[M4] 燃料を使い切ったターンは落ちず、維持費も払う", async () => {
    const { hako, isl, satellite, grid } = await setup("M4b");
    satellite(2, 2, 4, 3);
    const ctx = makeCtx(hako);
    ctx.islandMemo[isl.id].defenseSatelliteHits = 5;
    spaceHex(ctx, hako, last);
    expect(grid[2][2]).toMatchObject({
      kind: LandKind.SpaceSatellite,
      value: 4,
      value2: 0,
    });
    expect(isl.money).toBe(5000 - 250);
  });

  it("[U8] 維持費を払えないと気象衛星になり、次のターンの終わりまでその効果が付く", async () => {
    const { hako, isl, satellite, grid } = await setup("U8");
    isl.money = 100;
    satellite(2, 2, 3, 50);
    const ctx = makeCtx(hako);
    spaceEstimate(ctx, hako, 0, last);
    spaceHex(ctx, hako, last);
    expect(isl.money).toBe(0);
    expect(grid[2][2]).toMatchObject({
      kind: LandKind.SpaceSatellite,
      value: 0,
      value2: 0,
    });
    // このターンの効果は、元の種類のまま
    expect(isl.satellites).toEqual([0, 0, 0, 1, 0]);
    spaceEstimate(ctx, hako, 1, last);

    hako.islandTurn++;
    const next = makeCtx(hako);
    spaceEstimate(next, hako, 0, last);
    expect(isl.satellites).toEqual([1, 0, 0, 0, 0]);
    spaceHex(next, hako, last);
    expect(grid[2][2].kind).toBe(LandKind.Sea);
    // 落ちたターンの天候・災害の処理まで効果が残り、ターン末の集計で消える
    expect(isl.satellites).toEqual([1, 0, 0, 0, 0]);
    spaceEstimate(next, hako, 1, last);
    expect(isl.satellites).toEqual([0, 0, 0, 0, 0]);
  });

  it("[U8] 種類が変わったターンに独立しても、別の気象衛星の効果を消さない", async () => {
    const { hako, isl, satellite, grid } = await setup("U8b");
    isl.money = 0;
    satellite(2, 2, 3, 50);
    grid[2][2].dis = 120;
    satellite(8, 8, 0, 50);
    const ctx = makeCtx(hako);
    spaceEstimate(ctx, hako, 0, last);
    spaceHex(ctx, hako, (n) => (n === 100 ? 0 : last(n)));
    expect(grid[2][2].nation).toBe(0);
    expect(isl.satellites[0]).toBe(1);
  });
});

describe("[U10] 都市に出た宇宙怪獣は、動くまで所有者と不満度を残す (Perl hako-turn.cgi:9167-9304)", () => {
  async function spawn(dis: number, rebel: boolean) {
    const hako = new Hakojima();
    const isl = await createIsland(hako, "U10");
    isl.money = 9999;
    isl.prize = "512,0,";
    setSpace(hako, 2, 2, {
      kind: LandKind.SpaceCity,
      value: 100,
      value2: dis,
      nation: isl.id,
    });
    (hako.spaceMap as SpaceSubmapState).area = 50;
    const ctx = makeCtx(hako);
    // 出現の抽選だけを当て、独立の抽選 (100) は rebel で決める
    spaceHex(ctx, hako, (n) =>
      n >= 10000 ? 1 : n === 100 && rebel ? 0 : last(n),
    );
    expect(hako.spaceMap.grid[2][2].kind).toBe(LandKind.Monster);
    return { hako, isl, ctx, grid: hako.spaceMap.grid };
  }

  it("所有者と不満度を残し、次に動いたときに消す", async () => {
    const { hako, isl, ctx, grid } = await spawn(50, false);
    expect(grid[2][2]).toMatchObject({ value2: 50, nation: isl.id });
    spaceHex(ctx, hako, last);
    expect(grid[2][2].kind).toBe(LandKind.Sea);
    const moved = grid.flat().filter((c) => c.kind === LandKind.Monster);
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatchObject({ value2: 0, nation: 0 });
  });

  it("出たターンにも独立の抽選をする", async () => {
    const { grid } = await spawn(50, true);
    expect(grid[2][2]).toMatchObject({ value2: 25, nation: 0 });
  });

  it("別の島の宇宙防衛施設は、所有者の残った怪獣へのミサイルを迎撃しない", async () => {
    const { hako, isl, ctx, grid } = await spawn(0, false);
    grid[2][2].value = Math.floor(grid[2][2].value / 100) * 100 + 5;
    setSpace(hako, 2, 3, {
      kind: LandKind.SpaceDefence,
      value: 0,
      nation: isl.id + 1,
    });
    setSpace(hako, 9, 9, {
      kind: LandKind.SpaceBase,
      value: 0,
      nation: isl.id,
    });
    const hpAfterShot = () => {
      executeSpaceCommand(
        ctx,
        isl,
        { kind: coms.coms.spaceMissileGM.id, target: 0, x: 2, y: 2, arg: 1 },
        100,
      );
      return grid[2][2].value % 100;
    };
    expect(hpAfterShot()).toBe(4);
    // 所有者が消えた怪獣なら迎撃される。同じターンは一度着弾したマスを迎撃しない (Perl hako-turn.cgi:3677-3701) ので記録を消す
    ctx.islandMemo[isl.id].spaceDefencePassed?.clear();
    grid[2][2].nation = 0;
    expect(hpAfterShot()).toBe(4);
  });
});
