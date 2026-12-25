import { afterEach, describe, expect, it } from "vitest";
import {
  EXCHANGE_PENALTY_SELLER_ID,
  processExchangePenalties,
} from "../../../src/core/community";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { turnMain } from "../../../src/core/turn/engine";
import { mustCreateIsland, mustGetIsland } from "../../helpers/core";

afterEach(() => {
  resetSettingsToDefaults();
});

describe("[E4] 制裁を「行わない」間は予約を残す (Perl exchange.cgi:391-392, 454-462)", () => {
  it("「行う」に戻した次のターンに実行する", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const isl = mustGetIsland(hako, await mustCreateIsland(hako, "Penal"));
    hako.community.offers.push({
      id: 1,
      sellerId: EXCHANGE_PENALTY_SELLER_ID,
      sellResource: "food",
      sellAmount: 0,
      wantResource: "money",
      wantAmount: 0,
      expireTurn: 0,
      bidStage: 0,
      bidderId: isl.id,
      bidAmount: 3,
      rtime: 0,
    });
    const reserved = () =>
      hako.community.offers.filter(
        (o) => o.sellerId === EXCHANGE_PENALTY_SELLER_ID,
      ).length;

    hako.community.settingsOverrides = {
      exchangePenaltySwitch: false,
      exchangePenaltyAttack: 1,
    };
    expect(processExchangePenalties(hako, () => 0)).toBe(0);
    expect(reserved()).toBe(1);

    hako.community.settingsOverrides.exchangePenaltySwitch = true;
    expect(processExchangePenalties(hako, () => 0)).toBe(1);
    expect(reserved()).toBe(0);
  });
});

describe("[E2] 資源の援助を自島に向けると売却になる (Perl hako-turn.cgi:3363-3416)", () => {
  const cases = [
    { name: "aidOre", resource: "ore", rate: 1 },
    { name: "aidOil", resource: "oil", rate: 2 },
    { name: "aidWeapon", resource: "weapon", rate: 6 },
  ] as const;

  // aim: 自島、または存在しない島を目標にする
  const run = async (
    name: (typeof cases)[number]["name"],
    resource: (typeof cases)[number]["resource"],
    aim: "self" | "nobody",
  ) => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    hako.islandTurn = 10;
    const isl = mustGetIsland(hako, await mustCreateIsland(hako, "SelfAid"));
    isl.money = 5000;
    isl[resource] = 100;
    isl.commands[0] = {
      kind: coms.coms[name].id,
      target: aim === "self" ? isl.id : 80,
      x: 0,
      y: 0,
      arg: 40,
    };
    turnMain(hako, { random: (n) => Math.max(0, n - 1) });
    return { hako, isl };
  };

  it.each(cases)(
    "$name は単価 $rate で売れる",
    async ({ name, resource, rate }) => {
      const sold = await run(name, resource, "self");
      const kept = await run(name, resource, "nobody");
      expect(kept.isl[resource] - sold.isl[resource]).toBe(40);
      expect(sold.isl.money - kept.isl.money).toBe(40 * rate);
      expect(
        sold.hako.logData
          .getLog()
          .some(
            (l) =>
              l.log.includes("qhako.resourceTrade") && l.log.includes('"sell"'),
          ),
      ).toBe(true);
    },
  );
});
