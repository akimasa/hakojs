import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Hakojima from "../../../src/core/Hakojima";
import { lands as LandKind } from "../../../src/core/Island";
import { createNewIsland } from "../../../src/core/islandActions";
import {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { loadSnapshot, serializeSnapshot } from "../../../src/core/snapshot";
import { generateRegeneratedOceanMap } from "../../../src/core/turn/submaps";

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
