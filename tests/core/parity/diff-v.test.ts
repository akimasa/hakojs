import { afterEach, describe, expect, it } from "vitest";
import {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { ja } from "../../../src/i18n/locales/ja";
import {
  buildPlayerRuleRows,
  type RulesPayload,
} from "../../../src/web/pages/RulesPage";

afterEach(() => {
  resetSettingsToDefaults();
});

describe("[H8] 負けになる自島占有数の単位", () => {
  const rowOf = (possessThreshold: number) => {
    const rows = buildPlayerRuleRows(
      { ruleset: "qhako", possessThreshold } as RulesPayload,
      true,
      ja.ui.rulesPage.labels,
    );
    expect(rows.some(([label]) => String(label).includes("%"))).toBe(false);
    return rows.find(([label]) => label === "負けになる自島占有数")?.[1];
  };

  it("割合ではなくマス数で出す", () => {
    applyRuleset("qhako");
    expect(rowOf(120)).toBe("120マス未満");
    expect(rowOf(0)).toBe("0 (負けになりません)");
  });
});
