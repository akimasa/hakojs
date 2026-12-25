import { afterEach, describe, expect, it } from "vitest";
import {
  EXCHANGE_PENALTY_SELLER_ID,
  processExchangePenalties,
} from "../../../src/core/community";
import Hakojima from "../../../src/core/Hakojima";
import {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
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
