import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import Hakojima from "../../../src/core/Hakojima";
import { lands as LandKind } from "../../../src/core/Island";
import { createBattleField } from "../../../src/core/islandActions";
import {
  getCamouflagedIsland,
  getIslandsCamouflagedSummary,
  getSummary,
} from "../../../src/core/queries";
import {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { ja } from "../../../src/i18n/locales/ja";
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import { IslandHeader } from "../../../src/web/components/IslandHeader";
import { I18nProvider } from "../../../src/web/i18n/I18nContext";
import {
  getVprizeIconItems,
  resolveHomeRankSubText,
} from "../../../src/web/pages/HomePage";
import {
  buildPlayerRuleRows,
  type RulesPayload,
} from "../../../src/web/pages/RulesPage";
import { mustCreateIsland, mustGetIsland } from "../../helpers/core";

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

describe("[Q6] 順位の横の順位点", () => {
  it("一覧と島画面で、順位ではなく順位点を括弧に入れる", async () => {
    applyRuleset("qhako");
    const { hako } = setupServer();
    await mustCreateIsland(hako, "Top", "pw");
    hako.islands[0].zyuni = 1;
    hako.islands[0].rankPoint = 73;
    hako.islands[0].turnsu = 5;
    const [summary] = getIslandsCamouflagedSummary(hako);
    expect(resolveHomeRankSubText("qhako", summary)).toBe("(73)");

    const island = getCamouflagedIsland(hako, hako.islands[0].id);
    if (!island) throw new Error("no island");
    const html = renderToStaticMarkup(
      createElement(
        I18nProvider,
        null,
        createElement(IslandHeader, {
          island,
          settings: getSummary(hako).settings,
        }),
      ),
    );
    expect(html).toContain("<td>1(73)</td>");
  });
});

describe("[Q7] 部門賞の欄", () => {
  it("通算の受賞ではなく、今の期間の賞だけを出す", async () => {
    applyRuleset("qhako");
    const { hako } = setupServer();
    await mustCreateIsland(hako, "Vp", "pw");
    const island = hako.islands[0];
    island.vprizes[0] = 5; // 以前の期間の農業王
    island.status = 1 << 12; // 今の期間は宇宙王
    const namesOf = () =>
      getVprizeIconItems(
        getIslandsCamouflagedSummary(hako)[0].status,
        true,
      ).map((item) => item.name);
    expect(namesOf()).toEqual(["宇宙王"]);
    island.status = 0;
    expect(namesOf()).toEqual([]);
  });
});

describe("[Q8] 一覧の怪獣の数", () => {
  it("究想いのらのマスを数えない", async () => {
    applyRuleset("qhako");
    const { hako } = setupServer();
    await mustCreateIsland(hako, "Mons", "pw");
    const { lands } = hako.islands[0];
    for (let y = 0; y < 7; y++) {
      lands[0][y] = { kind: LandKind.KInora, value: 0 };
    }
    expect(getIslandsCamouflagedSummary(hako)[0].monsterCount).toBe(0);
    lands[1][0] = { kind: LandKind.Monster, value: 101 };
    expect(getIslandsCamouflagedSummary(hako)[0].monsterCount).toBe(1);
  });
});

describe("[Q9] 勝P・負P", () => {
  it("0 のときに、今占有しているマス数で埋めない", async () => {
    applyRuleset("qhako");
    const { hako } = setupServer();
    const idA = await mustCreateIsland(hako, "WinA", "pw");
    const idB = await mustCreateIsland(hako, "LoseB", "pw");
    mustGetIsland(hako, idB).lands[0][0].nation = idA;
    const rowOf = (id: number) =>
      getIslandsCamouflagedSummary(hako).find((s) => s.id === id);
    expect(rowOf(idA)).toMatchObject({ winP: 0, loseP: 0 });
    expect(rowOf(idB)).toMatchObject({ winP: 0, loseP: 0 });
    mustGetIsland(hako, idA).winP = 7;
    mustGetIsland(hako, idB).loseP = 4;
    expect(rowOf(idA)?.winP).toBe(7);
    expect(rowOf(idB)?.loseP).toBe(4);
  });
});
