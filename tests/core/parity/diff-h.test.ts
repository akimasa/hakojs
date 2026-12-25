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
