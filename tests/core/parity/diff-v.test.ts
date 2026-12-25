import { afterEach, describe, expect, it } from "vitest";
import Hakojima from "../../../src/core/Hakojima";
import { createBattleField } from "../../../src/core/islandActions";
import {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { ja } from "../../../src/i18n/locales/ja";
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import {
  buildPlayerRuleRows,
  type RulesPayload,
} from "../../../src/web/pages/RulesPage";
import { mustCreateIsland } from "../../helpers/core";

afterEach(() => {
  resetSettingsToDefaults();
});

function setupServer() {
  const repo = openNodeRepository(":memory:");
  const hako = new Hakojima();
  return { hako, repo, app: createApp(hako, repo) };
}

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

describe("[H9] トーナメントの更新時間早見表", () => {
  it("Battle Field も島数に入れ、時刻に年と秒を付けない", async () => {
    applyRuleset("qhako", { gameMode: "tournament" });
    const { hako, app } = setupServer();
    for (let i = 1; i <= 3; i++) {
      await mustCreateIsland(hako, `T${i}`, "pw");
    }
    expect(createBattleField(hako, "BF1").ok).toBe(true);
    hako.islandTurn = 1;
    hako.islandLastTime = Date.now();
    const res = await app.request("/api/rules");
    const { tournamentSchedule: rows } = (await res.json()) as {
      tournamentSchedule: Array<{ islandCount: number; time: string }>;
    };
    expect(rows[0].islandCount).toBe(4);
    for (const { time } of rows) {
      expect(time).toMatch(/^\d+月 \d+日 \d+時 \d+分$/);
    }
  });
});
