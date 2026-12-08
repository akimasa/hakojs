import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { lands as Lands } from "../../src/core/lands";
import {
  getSpaceCellBorderClass,
  getSpaceCellBorderKind,
} from "../../src/web/components/SubmapGrid";
import { resolveTargetMapPick } from "../../src/web/components/TargetMapModal";
import {
  buildDerivedAnalyzerStats,
  isSafeHttpUrl,
  normalizeAnalyzerHost,
} from "../../src/web/pages/AnalyzerPage";
import { formatCampMissileText } from "../../src/web/pages/CampPage";
import {
  buildWeatherHistoryTurns,
  normalizeWorldStatsHistory,
  WORLD_CHART_METRICS,
} from "../../src/web/pages/HistoryPage";
import {
  resolvePetFeedLabel,
  resolvePetMonsterImageUrl,
} from "../../src/web/pages/IslandPage";
import {
  formatOrderFlags,
  isRecentLbbsTurn,
  sortLbbsEntriesSpaceFirst,
} from "../../src/web/pages/LbbsListPage";
import {
  COMMENT_LABEL_OPTIONS,
  extractLatestBbsTurn,
  LightweightOwnerSummary,
} from "../../src/web/pages/LoginPage";
import {
  jstPartsToMs,
  msToJstParts,
} from "../../src/web/pages/MaintenancePage";
import {
  PET_SPECIAL_NAMES_JA,
  resolveGrowthStageLabel,
  resolvePetLosses,
  resolvePetSpecialName,
} from "../../src/web/pages/MonstersPage";
import {
  DEFAULT_USE_BG_IMAGE,
  isExternalCssUrl,
} from "../../src/web/pages/ProfilesPage";
import {
  classifyFightLog,
  formatMonsterKillBreakdown,
  formatShipSinkBreakdown,
  normalizePrizeMoneyRows,
  normalizeShipSinkRows,
  type RankingData,
} from "../../src/web/pages/RankingPage";
import {
  formatDisasterRate,
  TournamentScheduleTable,
} from "../../src/web/pages/RulesPage";
import { buildSpaceTop5 } from "../../src/web/pages/SpacePage";

describe("Agent 10 qhako 5.54 parity fixes", () => {
  describe("RankingPage", () => {
    it("reads prizeMoneyRanking / shipSinkRanking and avoids showing points as ship count", () => {
      const data: RankingData = {
        monsterKills: [
          {
            id: 1,
            name: "Alpha",
            count: 3,
            points: 12.5,
            own: [0, 2],
            ext: [0, 1],
          },
        ],
        vprizes: [],
        maxPop: [],
        prizeMoneyRanking: [
          {
            id: 1,
            name: "Alpha",
            total: 5000,
            breakdown: { monster: 3000, treasure: 2000 },
          },
          { id: 2, name: "Zero", total: 0, breakdown: {} },
        ],
        shipSinkRanking: [
          {
            id: 1,
            name: "Alpha",
            points: 9,
            byShip: [1, 0],
            byMissile: [1, 0],
          },
        ],
      };

      const prizes = normalizePrizeMoneyRows(data);
      expect(prizes).toHaveLength(1);
      expect(prizes[0]?.total).toBe(5000);

      const ships = normalizeShipSinkRows(data);
      expect(ships).toHaveLength(1);
      expect(ships[0]?.points).toBe(9);
      expect(ships[0]?.resolvedCount).toBe(2);

      // Fallback with only shipSinks (points map) must NOT copy points into resolvedCount
      const fallbackShips = normalizeShipSinkRows({
        monsterKills: [],
        vprizes: [],
        maxPop: [],
        shipSinks: { 1: 42 },
      });
      expect(fallbackShips[0]?.points).toBe(42);
      expect(fallbackShips[0]?.resolvedCount).toBeNull();

      expect(
        formatMonsterKillBreakdown(data.monsterKills[0], [
          "メカいのら",
          "いのら",
        ]),
      ).toBe("いのら:2(1)");
      expect(formatShipSinkBreakdown(ships[0], true)).toBe("海賊船:1(1)");
    });

    it("classifies tournament fight logs for qualifying_out, bye, consolation, and sink", () => {
      expect(classifyFightLog("T100 [qualifying] Foo 予選落ち").tag).toBe(
        "qualifying_out",
      );
      expect(classifyFightLog("T150 [battle] Bar 不戦勝 -> 2回戦").tag).toBe(
        "bye",
      );
      expect(classifyFightLog("T150 [battle] Baz 敗者復活！").tag).toBe(
        "consolation",
      );
      expect(
        classifyFightLog("T150 [battle] Qux 勝利(相手沈没) -> 決勝").tag,
      ).toBe("sink");
    });
  });

  describe("HistoryPage", () => {
    it("reads worldStatsHistory with all 10 chart metrics", () => {
      expect(WORLD_CHART_METRICS).toHaveLength(10);
      const normalized = normalizeWorldStatsHistory({
        turn: 12,
        islands: [],
        worldStatsHistory: [
          {
            turn: 11,
            islandCount: 3,
            totalPop: 3000,
            totalMoney: 12000,
            totalArea: 150,
            totalBank: 40,
            totalMissileA: 25,
            totalFarm: 300,
            totalTower: 120,
            totalIndustry: 200,
            totalYousyoku: 80,
            totalForest: 500,
          },
        ],
      });
      expect(normalized).toHaveLength(1);
      expect(normalized[0]?.totalPop).toBe(3000);
      expect(normalized[0]?.totalMissileA).toBe(25);
      expect(normalized[0]?.totalForest).toBe(500);
    });

    it("handles PublicMoney | null in fallback island aggregation", () => {
      const normalized = normalizeWorldStatsHistory({
        turn: 5,
        islands: [
          {
            id: 1,
            name: "A",
            weather: 1111,
            pop: 100,
            area: 20,
            money: { kind: "approx", value: 3000 },
            food: 500,
          },
          {
            id: 2,
            name: "B",
            weather: 1111,
            pop: 200,
            area: 30,
            money: null,
            food: 600,
          },
        ],
      });
      expect(normalized).toHaveLength(1);
      expect(normalized[0]?.totalPop).toBe(300);
      expect(normalized[0]?.totalMoney).toBe(3000);
    });

    it("aligns weather history header turns without 1-turn offset and caps at 11", () => {
      expect(buildWeatherHistoryTurns(15, 12)).toEqual([
        15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5,
      ]);
      expect(buildWeatherHistoryTurns(3, 11)).toEqual([3, 2, 1]);
    });
  });

  describe("CampPage", () => {
    it("displays missileK without bogus 0 / prefix when missileA is absent", () => {
      expect(formatCampMissileText({ missileK: 7 })).toBe("7");
      expect(formatCampMissileText({ missileA: 15, missileK: 7 })).toBe(
        "15 / 7",
      );
      expect(formatCampMissileText({})).toBe("-");
    });
  });

  describe("SubmapGrid & TargetMapModal (Wave 5 parity)", () => {
    it("classifies space cell borders into 4 kinds (own, highlighted, neutral, void)", () => {
      const opts = { ownIslandId: 1, highlightedIslandId: 2 };
      expect(
        getSpaceCellBorderKind(
          { kind: Lands.SpaceCity, value: 10, nation: 1 },
          opts,
        ),
      ).toBe("own");
      expect(
        getSpaceCellBorderKind(
          { kind: Lands.SpaceCity, value: 10, nation: 2 },
          opts,
        ),
      ).toBe("highlighted");
      expect(
        getSpaceCellBorderKind(
          { kind: Lands.SpaceUnit, value: 10, nation: 0 },
          opts,
        ),
      ).toBe("neutral");
      expect(
        getSpaceCellBorderKind({ kind: Lands.Sea, value: 0, nation: 0 }, opts),
      ).toBe("void");
      expect(
        getSpaceCellBorderKind(
          { kind: Lands.SpaceEarth, value: 0, nation: 0 },
          opts,
        ),
      ).toBe("void");

      expect(getSpaceCellBorderClass("own", true)).toContain("#3399ff");
      expect(getSpaceCellBorderClass("highlighted", true)).toContain("#ff5555");
      expect(getSpaceCellBorderClass("neutral", true)).toContain("#999999");
      expect(getSpaceCellBorderClass("void", true)).toBe("");
    });

    it("routes clicked target map coordinates to coord1 (xy1) and/or coord2 (xy2)", () => {
      const cur = { x: 1, y: 2, tx: 3, ty: 4 };
      // xy1 のみ
      expect(
        resolveTargetMapPick(7, 8, cur, {
          xy1: true,
          xy2: false,
          isQhako: true,
        }),
      ).toEqual({ x: 7, y: 8, tx: 3, ty: 4 });
      // xy2 のみ
      expect(
        resolveTargetMapPick(7, 8, cur, {
          xy1: false,
          xy2: true,
          isQhako: true,
        }),
      ).toEqual({ x: 1, y: 2, tx: 7, ty: 8 });
      // xy1 & xy2 両方ON
      expect(
        resolveTargetMapPick(7, 8, cur, {
          xy1: true,
          xy2: true,
          isQhako: true,
        }),
      ).toEqual({ x: 7, y: 8, tx: 7, ty: 8 });
      // 両方OFF (qhako)
      expect(
        resolveTargetMapPick(7, 8, cur, {
          xy1: false,
          xy2: false,
          isQhako: true,
        }),
      ).toEqual({ x: 1, y: 2, tx: 3, ty: 4 });
      // classic モードでは常に座標1へ反映し座標2は変更しない
      expect(
        resolveTargetMapPick(7, 8, cur, {
          xy1: false,
          xy2: true,
          isQhako: false,
        }),
      ).toEqual({ x: 7, y: 8, tx: 3, ty: 4 });
    });
  });

  describe("SpacePage", () => {
    it("builds top 5 space assets slots sorted by spaceScore", () => {
      const top5 = buildSpaceTop5(
        [
          {
            id: 1,
            name: "A",
            satellites: [],
            spaceDissatisfaction: 0,
            spaceScore: 10,
          },
          {
            id: 2,
            name: "B",
            satellites: [],
            spaceDissatisfaction: 0,
            spaceScore: 50,
          },
          {
            id: 3,
            name: "C",
            satellites: [],
            spaceDissatisfaction: 0,
            spaceScore: 30,
          },
        ],
        [2, 3, 1],
        new Map(),
      );
      expect(top5).toHaveLength(5);
      expect(top5[0]?.id).toBe(2);
      expect(top5[1]?.id).toBe(3);
      expect(top5[2]?.id).toBe(1);
      expect(top5[3]).toBeNull();
      expect(top5[4]).toBeNull();
    });
  });

  describe("ProfilesPage", () => {
    it("defaults useBgImage to false and validates external .css URLs", () => {
      expect(DEFAULT_USE_BG_IMAGE).toBe(false);
      expect(isExternalCssUrl("https://example.com/theme.css")).toBe(true);
      expect(isExternalCssUrl("http://example.com/a.css?v=2")).toBe(true);
      expect(isExternalCssUrl("javascript:alert(1).css")).toBe(false);
      expect(isExternalCssUrl("https://example.com/page.html")).toBe(false);
    });
  });

  describe("LbbsListPage", () => {
    it("formats order bit flags, clamps recent turn threshold, and orders Space before Ocean", () => {
      // Bit 4 (16) and bit 10 (1024) set -> first and last positions in [4,5,7,11,3,8,6,9,10]
      expect(formatOrderFlags((1 << 4) | (1 << 10))).toBe("■□□□□□□□■");
      expect(isRecentLbbsTurn(1, 10)).toBe(true);
      expect(isRecentLbbsTurn(0, 10)).toBe(false);
      expect(isRecentLbbsTurn(20, 50)).toBe(true);
      expect(isRecentLbbsTurn(19, 50)).toBe(false);

      const ordered = sortLbbsEntriesSpaceFirst([
        { source: "Ocean" },
        { source: "Alpha", sourceIslandId: 1 },
        { source: "Space" },
      ]);
      expect(ordered.map((e) => e.source)).toEqual(["Alpha", "Space", "Ocean"]);
    });
  });

  describe("MonstersPage", () => {
    it("maps all 12 special skills (0..11), growth stages, and loses/losses/lose", () => {
      expect(PET_SPECIAL_NAMES_JA).toHaveLength(12);
      expect(resolvePetSpecialName(11, true)).toBe("自動回復");
      expect(resolvePetSpecialName(10, true)).toBe("能力無効");
      expect(resolvePetSpecialName(9, true)).toBe("必殺の隕石落し");

      expect(
        resolveGrowthStageLabel({ atk: 2, def: 2, spd: 2, skl: 2 }, true),
      ).toBe("幼年");
      expect(
        resolveGrowthStageLabel({ atk: 5, def: 5, spd: 5, skl: 5 }, true),
      ).toBe("壮年");
      expect(
        resolveGrowthStageLabel({ atk: 8, def: 8, spd: 8, skl: 5 }, true),
      ).toBe("老年");

      expect(
        resolvePetLosses({
          name: "P",
          kind: 1,
          hp: 10,
          maxHp: 10,
          atk: 1,
          def: 1,
          spd: 1,
          exp: 0,
          stage: 0,
          special: 0,
          wins: 0,
          away: false,
          imageUrl: "",
          loses: 4,
        }),
      ).toBe(4);
    });
  });

  describe("AnalyzerPage", () => {
    it("reads byDate, userAgent, host normalization, and validates Referrer-Sweeper URLs", () => {
      const derived = buildDerivedAnalyzerStats({
        total: 2,
        byCategory: { api: 2 },
        byDate: { "2026-12-07": 2 },
        recent: [
          {
            path: "/api/islands",
            category: "api",
            at: Date.UTC(2026, 11, 7, 1, 0, 0), // 10:00 JST
            userAgent: "TestAgent/1.0",
            host: "p1234.tokyo.ocn.ne.jp",
            referer: "https://example.org/ref",
          },
        ],
      });

      expect(derived.dailyEntries[0]).toEqual(["2026-12-07", 2]);
      expect(derived.topUas.rows[0]).toEqual(["TestAgent/1.0", 1]);
      expect(derived.topHosts.rows[0]).toEqual(["*.ocn.ne.jp", 1]);
      expect(derived.byHour[10]).toBe(1);
      expect(normalizeAnalyzerHost("YahooBB123456.bbtec.net")).toBe(
        "YahooBB***.bbtec.net",
      );
      expect(isSafeHttpUrl("https://example.com/a")).toBe(true);
      expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    });

    it("uses total requests as denominator, counts empty values as none, and does not truncate at Top 10", () => {
      const byHost: Record<string, number> = {};
      for (let i = 1; i <= 12; i++) {
        byHost[`host${i}.example.net`] = i;
      }
      // 合計 1+2+...+12 = 78、全アクセス 100 -> 残り 22 が none として補完される
      const derived = buildDerivedAnalyzerStats({
        total: 100,
        byCategory: { api: 100 },
        byHost,
        recent: Array.from({ length: 12 }, (_, idx) => ({
          path: `/api/p${idx}`,
          category: "api",
          at: Date.UTC(2026, 11, 7, 1, 0, 0),
        })),
      });

      // Top 10 で打ち切られず全13件 (12ホスト + none) が降順で返る
      expect(derived.topHosts.rows).toHaveLength(13);
      expect(derived.topHosts.total).toBe(100);
      expect(derived.topHosts.rows[0]).toEqual(["none", 22]);
      expect(derived.topHosts.rows[1]).toEqual(["host12.example.net", 12]);
      expect(derived.topPaths).toHaveLength(12);
      expect(derived.recentTotal).toBe(100);
      expect(derived.dailyTotal).toBe(100);
      expect(derived.hourTotal).toBe(100);
    });
  });

  describe("MaintenancePage", () => {
    it("converts JST dates strictly and rejects rollover dates like Feb 31", () => {
      const ms = jstPartsToMs(2026, 12, 7, 21, 30, 0);
      expect(ms).not.toBeNull();
      expect(msToJstParts(ms as number)).toEqual({
        year: 2026,
        month: 12,
        day: 7,
        hour: 21,
        minute: 30,
        second: 0,
      });
      // Rollover dates must be rejected
      expect(jstPartsToMs(2026, 2, 31, 0, 0, 0)).toBeNull();
      expect(jstPartsToMs(2026, 2, 29, 0, 0, 0)).toBeNull();
      expect(jstPartsToMs(2026, 4, 31, 12, 0, 0)).toBeNull();
      // Leap year Feb 29 is valid
      expect(jstPartsToMs(2024, 2, 29, 12, 0, 0)).not.toBeNull();
    });
  });

  describe("RulesPage", () => {
    it("formats disaster probabilities in % and preserves non-percentage settings", () => {
      expect(formatDisasterRate("earthquake", 5, true)).toBe("0.5% (5/1000)");
      expect(formatDisasterRate("fallBorder", 6, true)).toBe("6 マス");
      expect(formatDisasterRate("hangen", 2, true)).toContain("有効");
    });

    it("renders /api/rules tournamentSchedule rows with turn, islandCount, phase, and time without undefined", () => {
      const html = renderToStaticMarkup(
        createElement(TournamentScheduleTable, {
          isJa: true,
          schedule: [
            {
              turn: 55,
              islandCount: 10,
              phase: "開発",
              time: "1月 1日 0時 0分",
            },
            {
              turn: 56,
              islandCount: 10,
              phase: "戦闘♪",
              time: "1月 2日 4時 0分",
            },
          ],
        }),
      );
      expect(html).toContain("ターン");
      expect(html).toContain("島数");
      expect(html).toContain("進行状態");
      expect(html).toContain("更新時間");
      expect(html).toContain("55");
      expect(html).toContain("10");
      expect(html).toContain("開発");
      expect(html).toContain("1月 1日 0時 0分");
      expect(html).toContain("戦闘♪");
      expect(html).toContain("1月 2日 4時 0分");
      expect(html).not.toContain("undefined");

      const fallbackHtml = renderToStaticMarkup(
        createElement(TournamentScheduleTable, {
          isJa: true,
          schedule: [],
        }),
      );
      expect(fallbackHtml).toContain("予選期間");
      expect(fallbackHtml).not.toContain("undefined");
    });
  });

  describe("Pet monster fallback image, feed (island.esa), lightweight view, and COMMENT_LABEL0..3", () => {
    it("falls back to base monster image (and hardened image2 on hardened turn) when custom imageUrl is empty", () => {
      const mockSettings = {
        monsterImage: ["monster0.gif", "monster1.gif", "monster2.gif"],
        monsterImage2: ["", "", "monster2_hard.gif"],
        monsterSpecial: [0, 0, 3], // kind=2: 奇数ターン硬化
      };
      // カスタムURLがある場合はそれを優先
      expect(
        resolvePetMonsterImageUrl(
          { imageUrl: "https://example.com/pet.png", kind: 2, special: 3 },
          5,
          mockSettings,
        ),
      ).toBe("https://example.com/pet.png");
      // カスタムURL未設定・偶数ターン -> 通常画像
      expect(
        resolvePetMonsterImageUrl(
          { imageUrl: "", kind: 2, special: 3 },
          4,
          mockSettings,
        ),
      ).toBe("/img/monster2.gif");
      // カスタムURL未設定・奇数ターン（硬化）-> 硬化画像
      expect(
        resolvePetMonsterImageUrl(
          { imageUrl: "", kind: 2, special: 3 },
          5,
          mockSettings,
        ),
      ).toBe("/img/monster2_hard.gif");
    });

    it("resolves pet monster feed label from island.esa (0 -> 無/None, >0 -> monster name)", () => {
      const names = ["メカいのら", "いのら", "サンジラ"];
      expect(resolvePetFeedLabel({}, 0, names, true)).toBe("無");
      expect(resolvePetFeedLabel({}, 0, names, false)).toBe("None");
      expect(resolvePetFeedLabel({}, 2, names, true)).toBe("サンジラ");
    });

    it("renders LightweightOwnerSummary (order & 256 / tempCLbbs) and defines 4 fixed COMMENT_LABEL options", () => {
      expect(COMMENT_LABEL_OPTIONS).toHaveLength(4);
      expect(COMMENT_LABEL_OPTIONS.map((o) => o.key)).toEqual([
        "COMMENT_LABEL0",
        "COMMENT_LABEL1",
        "COMMENT_LABEL2",
        "COMMENT_LABEL3",
      ]);

      expect(extractLatestBbsTurn(["0<Guest<0>42>こんにちは"])).toBe(42);
      const htmlNormal = renderToStaticMarkup(
        createElement(LightweightOwnerSummary, {
          comment: "平和主義です",
          bbs: ["0<Guest<0>42>こんにちは"],
          petMonster: { name: "ポチいのら" },
          isInMonsterBattle: false,
          isJa: true,
          onExpand: () => {},
        }),
      );
      expect(htmlNormal).toContain(
        "コメント・観光者通信・近況・怪獣バトル・地下表示",
      );
      expect(htmlNormal).toContain("平和主義です");
      expect(htmlNormal).toContain("42 ターン目");
      expect(htmlNormal).toContain("飼育怪獣：ポチいのら");

      const htmlBattle = renderToStaticMarkup(
        createElement(LightweightOwnerSummary, {
          comment: "",
          bbs: [],
          petMonster: { name: "ポチいのら" },
          isInMonsterBattle: true,
          isJa: true,
          onExpand: () => {},
        }),
      );
      expect(htmlBattle).toContain("怪獣バトル対戦中！！");
    });
  });
});
