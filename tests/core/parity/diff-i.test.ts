import { afterEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import { encodeShipValue } from "../../../src/core/hex";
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
import { turnMain } from "../../../src/core/turn/engine";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

afterEach(() => {
  resetSettingsToDefaults();
});

// 災害・天候などの確率イベントが起きにくい乱数
const highRandom = (n: number) => Math.max(0, n - 1);

/** 次のターンが部門賞ターンになる世界に、町だけの島を並べる。 */
async function setupPrizeTurn(
  names: string[],
): Promise<{ hako: Hakojima; islands: Island[] }> {
  applyRuleset("qhako", { giveupTurn: 999 });
  const hako = new Hakojima();
  const islands: Island[] = [];
  for (const name of names) {
    const isl = mustGetIsland(hako, await mustCreateIsland(hako, name));
    isl.lands = makeEmptyLands();
    isl.lands[5][5] = { kind: LandKind.Town, value: 100 };
    isl.food = 50000;
    isl.money = 10000;
    islands.push(isl);
  }
  hako.islandTurn = settings.turnPrizeVarious - 1;
  return { hako, islands };
}

function place(isl: Island, cells: Land[], row = 1): void {
  cells.forEach((cell, i) => {
    isl.lands[1 + i][row] = cell;
  });
}

describe("[R1] 部門賞の採点基準 (Perl hako-turn.cgi:212-307, 9633-9693)", () => {
  const cell = (kind: LandKind, value = 0): Land => ({ kind, value });

  it("ミサイル王は基地の個数でなく発射可能数で決まり、SS防衛施設と土管も数える", async () => {
    const { hako, islands } = await setupPrizeTurn(["Count", "Level"]);
    const [count, level] = islands;
    place(
      count,
      [1, 2, 3].map(() => cell(LandKind.Base, 0)),
    ); // 1発 x 3
    // Lv2 + SS防衛 + 土管 (前のターンに数えた地下基地1つ) = 4発
    place(level, [
      cell(LandKind.Base, settings.baseLevelUp[0]),
      cell(LandKind.Defence, 3),
      cell(LandKind.Dokan, 1),
    ]);
    turnMain(hako, { random: highRandom });
    expect(level.vprizes[5]).toBe(1);
    expect(count.vprizes[5]).toBe(0);
  });

  it("石油王は油田の数だけで決まる", async () => {
    const { hako, islands } = await setupPrizeTurn(["Stock", "Field"]);
    const [stock, field] = islands;
    stock.oil = 5000;
    place(stock, [cell(LandKind.Oil, 10), cell(LandKind.Oil, 10)]); // 海底農場
    place(field, [cell(LandKind.Oil, 0)]);
    turnMain(hako, { random: highRandom });
    expect(field.vprizes[8]).toBe(1);
    expect(stock.vprizes[8]).toBe(0);
  });

  it("水産王に漁船、園芸王に公園を数えない", async () => {
    const { hako, islands } = await setupPrizeTurn(["Extra", "Plain"]);
    const [extra, plain] = islands;
    place(extra, [
      cell(LandKind.Sea, 12),
      cell(LandKind.FishSShip, encodeShipValue(0, 3, extra.id)),
      cell(LandKind.Flower, 1),
      cell(LandKind.Park, 0),
      cell(LandKind.Park, 0),
    ]);
    place(plain, [
      cell(LandKind.Sea, 15),
      cell(LandKind.Flower, 1),
      cell(LandKind.Flower, 1),
    ]);
    turnMain(hako, { random: highRandom });
    expect(plain.vprizes[3]).toBe(1);
    expect(plain.vprizes[13]).toBe(1);
  });

  it("船舶王は放棄した島にいる船を数え、Battle Field と凍結島にいる船を数えない", async () => {
    const { hako, islands } = await setupPrizeTurn([
      "Away",
      "Home",
      "Quit",
      "Frozen",
    ]);
    const [away, home, quit, frozen] = islands;
    createBattleField(hako, "BF");
    const bf = hako.islands.find((i) => i.isBattleField);
    if (!bf) throw new Error("missing BF");
    bf.lands = makeEmptyLands();
    frozen.predelete = true;
    const ship = (owner: Island) =>
      cell(LandKind.FishSShip, encodeShipValue(0, 3, owner.id));
    place(quit, [ship(away), ship(away)], 8);
    place(home, [ship(home)], 8);
    place(bf, [ship(home), ship(home)], 8);
    place(frozen, [ship(home), ship(home)], 8);
    quit.commands[0] = {
      kind: coms.coms.giveup.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    turnMain(hako, { random: highRandom });
    expect(hako.islands).not.toContain(quit);
    expect(away.vprizes[10]).toBe(1);
    expect(home.vprizes[10]).toBe(0);
  });
});
