import { afterEach, describe, expect, it } from "vitest";
import sampleSettings from "../../../settings.sample.json";
import settings, {
  applyRuleset,
  applySettingsOverrides,
  buildDefaultSettings,
  QHAKO_CONFIG_DEFAULTS,
  resetSettingsToDefaults,
  type Settings,
} from "../../../src/core/settings";
import { ja } from "../../../src/i18n/locales/ja";
import {
  buildPlayerRuleRows,
  type RulesPayload,
} from "../../../src/web/pages/RulesPage";

afterEach(() => {
  resetSettingsToDefaults();
});

describe("[I2] qhako の既定値 (Perl hako-init.cgi / init-game.cgi)", () => {
  it("一部の項目だけの設定でも、sample にある項目が未定義にならない", () => {
    const built = buildDefaultSettings({
      ruleset: "qhako",
      masterPassword: "x",
    }) as unknown as Record<string, unknown>;
    // land* は src で使われていない旧項目。パスワードは既定値を持たない
    const missing = Object.keys(sampleSettings).filter(
      (key) => !key.startsWith("land") && built[key] === undefined,
    );
    expect(missing).toEqual(["specialPassword"]);
    expect(built.disFallBorder).toBe(90);
    expect(built.eatenFood).toBe(0.2);
    expect(built.unitTime).toBe(21600);
    expect(built.debug).toBe(0);
    // I1 は現状維持: プリセットは 2.6
    expect(built.disMonster).toBe(2.6);
  });

  it("書かれている値は上書きせず、classic は変えない", () => {
    expect(
      buildDefaultSettings({ ruleset: "qhako", unitTime: 60, treeValue: 0 }),
    ).toMatchObject({ unitTime: 60, treeValue: 0 });
    const classic = buildDefaultSettings({ ruleset: "classic" });
    expect(classic.unitTime).toBeUndefined();
    expect(classic.eatenFood).toBeUndefined();
  });

  it("ルールセットを qhako に切り替えても、設定済みの値を残して未定義だけを補う", () => {
    applyRuleset("classic");
    const partial = settings as Partial<Settings>;
    settings.unitTime = 1234;
    delete partial.eatenFood;
    applySettingsOverrides({ ruleset: "qhako" });
    expect(settings.unitTime).toBe(1234);
    expect(settings.eatenFood).toBe(QHAKO_CONFIG_DEFAULTS.eatenFood);
    // 既定値の配列は共有しない
    delete partial.flexTime;
    applyRuleset("qhako");
    expect(settings.flexTime).toEqual([]);
    expect(settings.flexTime).not.toBe(QHAKO_CONFIG_DEFAULTS.flexTime);
  });
});

describe("[I13] flexTime のルール画面表示 (Perl hako-top.cgi:49-52)", () => {
  function flexRow(flexTime: Settings["flexTime"]): string | number {
    const rows = buildPlayerRuleRows(
      { flexTime, disasters: {} } as unknown as RulesPayload,
      true,
      ja.ui.rulesPage.labels,
    );
    return Object.fromEntries(rows)[ja.ui.rulesPage.labels.flexTime];
  }

  it("数値の並びを時間単位でターン順に出す", () => {
    expect(flexRow([6, 0, 4.5])).toBe("6h, 0h, 4.5h");
    expect(flexRow([])).toBe("OFF");
  });

  it("時間帯付きの指定は、実際に使われる間隔だけを出す", () => {
    expect(
      flexRow([
        { startHour: 0, endHour: 12, unitTime: 7200 },
        { startHour: 12, endHour: 24, unitTime: 14400 },
      ]),
    ).toBe("2h, 4h");
  });
});
