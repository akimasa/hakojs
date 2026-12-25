import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { recordAccessStat } from "../../../src/core/community";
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
import { loadSnapshot, serializeSnapshot } from "../../../src/core/snapshot";
import type { TurnContext } from "../../../src/core/turn/context";
import { spaceEstimate } from "../../../src/core/turn/submaps";
import { ja } from "../../../src/i18n/locales/ja";
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import { IslandHeader } from "../../../src/web/components/IslandHeader";
import { I18nProvider } from "../../../src/web/i18n/I18nContext";
import {
  type AnalyzerStats,
  buildDerivedAnalyzerStats,
} from "../../../src/web/pages/AnalyzerPage";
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

describe("[Q10] 宇宙資産の点数", () => {
  async function scoresAfterTurn(solarWind: boolean) {
    applyRuleset("qhako");
    const { hako, app } = setupServer();
    const base = await mustCreateIsland(hako, "Base", "pw");
    const sat = await mustCreateIsland(hako, "Sat", "pw");
    const tied = await mustCreateIsland(hako, "Tied", "pw");
    for (const col of hako.spaceMap.grid) {
      for (let y = 0; y < col.length; y++) {
        col[y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    const { grid } = hako.spaceMap;
    grid[0][0] = { kind: LandKind.SpaceBase, value: 0, nation: base };
    grid[1][0] = { kind: LandKind.SpaceBase, value: 0, nation: tied };
    grid[2][0] = {
      kind: LandKind.SpaceSatellite,
      value: 1,
      value2: 100,
      nation: sat,
    };
    hako.islandTurn = 200;
    hako.spaceMap.solarWindTurn = solarWind ? 200 : 230;
    const ctx: TurnContext = {
      hako,
      turn: 200,
      logData: hako.logData,
      islandMemo: {},
      getIsland: (id) => hako.islands.find((i) => i.id === id),
      random: (n) => n - 1,
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    spaceEstimate(ctx, hako, 0, ctx.random);
    spaceEstimate(ctx, hako, 1, ctx.random);
    // ターン末の並べ替えの後も、同点の順は集計したときのまま
    hako.islands.reverse();
    // 次のターンまでの間に宇宙が変わっても、点数は変わらない
    grid[3][0] = { kind: LandKind.SpaceBase, value: 0, nation: sat };

    const res = await app.request("/api/space");
    const body = (await res.json()) as {
      islands: Array<{ id: number; name: string; spaceScore?: number }>;
      topIds: number[];
    };
    return body.topIds.map((id) => {
      const island = body.islands.find((i) => i.id === id);
      return [island?.name, island?.spaceScore];
    });
  }

  it("ターンの開始時と終了時の点の合計を出す", async () => {
    expect(await scoresAfterTurn(false)).toEqual([
      ["Sat", 400],
      ["Base", 300],
      ["Tied", 300],
    ]);
  });

  it("太陽風の間は衛星の点を入れない", async () => {
    expect(await scoresAfterTurn(true)).toEqual([
      ["Base", 300],
      ["Tied", 300],
    ]);
  });
});

describe("[Q13] アクセス解析のブラウザ名", () => {
  it("Chrome と Edge を分けて数える", () => {
    applyRuleset("qhako", { topAxes: 2 });
    const { hako } = setupServer();
    const chrome =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    const edge = `${chrome} Edg/131.0.0.0`;
    recordAccessStat(hako, "/api/islands", { userAgent: chrome });
    recordAccessStat(hako, "/api/islands", { userAgent: edge });
    recordAccessStat(hako, "/api/islands", { userAgent: "x".repeat(5000) });
    expect(hako.community.accessStats.byUa).toEqual({
      [chrome]: 1,
      [edge]: 1,
      ["x".repeat(256)]: 1,
    });
  });
});

describe("[Q14] constructor などの名前で送られたアクセス", () => {
  const names = ["constructor", "__proto__", "toString"];

  it("ブラウザ名・ホスト名とも、普通の名前と同じに数える", () => {
    applyRuleset("qhako", { topAxes: 2 });
    const { hako, repo } = setupServer();
    for (const name of [...names, ...names]) {
      recordAccessStat(hako, "/api/islands", { userAgent: name, host: name });
    }
    repo.saveAll(hako);
    const loaded = new Hakojima();
    repo.loadInto(loaded);
    for (const world of [hako, loaded]) {
      const { byUa, byHost } = world.community.accessStats;
      const expected = names.map((name) => [name, 2]);
      expect(Object.entries(byUa ?? {})).toEqual(expected);
      expect(Object.entries(byHost ?? {})).toEqual(expected);
    }
  });

  it("以前の版が壊した保存済みの集計から立ち直る", () => {
    applyRuleset("qhako", { topAxes: 2 });
    const { hako, repo } = setupServer();
    recordAccessStat(hako, "/api/islands", { userAgent: "A", host: "h" });
    const broken = "function Object() { [native code] }1" as unknown as number;
    const { accessStats } = hako.community;
    accessStats.byUa = { A: 3, constructor: broken } as Record<string, number>;
    accessStats.byHost = { h: 1, constructor: broken } as Record<
      string,
      number
    >;
    repo.saveAll(hako);

    const loaded = new Hakojima();
    repo.loadInto(loaded);
    const restored = new Hakojima();
    loadSnapshot(restored, serializeSnapshot(hako));
    expect(restored.community.accessStats.byUa).toEqual({ A: 3 });
    recordAccessStat(loaded, "/api/islands", {
      userAgent: "constructor",
      host: "h",
    });
    const stats = buildDerivedAnalyzerStats(
      loaded.community.accessStats as AnalyzerStats,
    );
    expect(stats.topUas).toEqual({
      rows: [
        ["A", 3],
        ["constructor", 1],
      ],
      total: 4,
    });
    expect(stats.topHosts).toEqual({ rows: [["h", 2]], total: 2 });
  });
});
