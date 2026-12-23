import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import {
  recordAccessStat,
  SHIP_RANKING_POINTS,
} from "../../src/core/community";
import { Hakojima } from "../../src/core/Hakojima";
import { lands as Lands } from "../../src/core/lands";
import { getLocale } from "../../src/i18n";
import { en } from "../../src/i18n/locales/en";
import { ja } from "../../src/i18n/locales/ja";
import {
  resolveSubmapBbsVisibility,
  SubmapBbsSection,
} from "../../src/web/components/SubmapBbsSection";
import {
  getSpaceCellBorderClass,
  getSpaceCellBorderKind,
} from "../../src/web/components/SubmapGrid";
import {
  resolveTargetMapPick,
  resolveTargetMapRecentLogs,
} from "../../src/web/components/TargetMapModal";
import { I18nProvider } from "../../src/web/i18n/I18nContext";
import {
  buildDerivedAnalyzerStats,
  isSafeHttpUrl,
  normalizeAnalyzerHost,
} from "../../src/web/pages/AnalyzerPage";
import {
  formatCampMissileText,
  resolveCampTargetDisplay,
} from "../../src/web/pages/CampPage";
import {
  buildCampArchiveTurns,
  buildRecentLogTurns,
  buildWeatherHistoryTurns,
  CampShareHistorySection,
  DelayedCommandsSection,
  filterCampSharesByArchive,
  formatWorldStatCell,
  normalizeWorldStatsHistory,
  sortDelayedCommands,
  WORLD_CHART_METRICS,
} from "../../src/web/pages/HistoryPage";
import {
  resolvePetFeedLabel,
  resolvePetMonsterImageUrl,
} from "../../src/web/pages/IslandPage";
import {
  filterLbbsEntries,
  formatOrderFlags,
  isRecentLbbsTurn,
  isSecretLbbsEntry,
  LbbsListPage,
  parseDirectPostTarget,
  shouldShowBoardForSourceFilter,
  sortLbbsEntriesSpaceFirst,
} from "../../src/web/pages/LbbsListPage";
import {
  COMMENT_LABEL_OPTIONS,
  extractLatestBbsTurn,
  LightweightOwnerSummary,
  MONSTER_IMAGE_URL_MAX_LENGTH,
  MonsterSetupForm,
} from "../../src/web/pages/LoginPage";
import {
  buildAdminPresentPayload,
  formatJstDateTime,
  jstPartsToMs,
  msToJstParts,
  PitrRecoverySection,
  validatePitrTargetMs,
} from "../../src/web/pages/MaintenancePage";
import {
  PET_SPECIAL_NAMES_JA,
  resolveGrowthStageLabel,
  resolveMonsterSpecies,
  resolveMonsterStatusAndOpponent,
  resolvePetLosses,
  resolvePetSpecialName,
} from "../../src/web/pages/MonstersPage";
import { ProfilesPage } from "../../src/web/pages/ProfilesPage";
import {
  classifyFightLog,
  FightViewMatchGroups,
  formatFightRoundLabel,
  formatMonsterKillBreakdown,
  formatShipSinkBreakdown,
  groupMatchRecordsByRound,
  normalizePrizeMoneyRows,
  normalizeShipSinkRows,
  type RankingData,
  RankingTurnFooter,
  resolveFightRound,
  SHIP_NAMES_EN,
  SHIP_NAMES_JA,
  sortMonsterKillRows,
  sortVprizeRows,
  type TournamentMatchRecord,
} from "../../src/web/pages/RankingPage";
import {
  AdminSettingsSection,
  buildPlayerRuleRows,
  formatDisasterRate,
  MonsterCatalogSection,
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
      // Perl ranking.cgi:540-578: 0円でも活動中の島は除外せず表示
      expect(prizes).toHaveLength(2);
      expect(prizes[0]?.total).toBe(5000);
      expect(prizes[1]?.id).toBe(2);
      expect(prizes[1]?.total).toBe(0);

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
      // index 32..35 = 宇宙怪獣、index 36 = 究想いのら (Perl ranking.cgi 準拠)
      const own37 = Array(37).fill(0);
      own37[32] = 1;
      own37[36] = 2;
      expect(
        formatMonsterKillBreakdown(
          { id: 1, name: "A", count: 3, own: own37, ext: Array(37).fill(0) },
          [],
        ),
      ).toBe("宇宙怪獣(緑):1, 究想いのら:2");
      expect(formatShipSinkBreakdown(ships[0], true)).toBe("海賊船:1(1)");
    });

    it("aligns 14-element SHIP_NAMES_JA/EN with SHIP_RANKING_POINTS without 2-slot offset (Perl ranking.cgi:643-674)", () => {
      expect(SHIP_NAMES_JA).toHaveLength(SHIP_RANKING_POINTS.length);
      expect(SHIP_NAMES_EN).toHaveLength(SHIP_RANKING_POINTS.length);
      expect(SHIP_NAMES_JA).toHaveLength(14);
      expect(SHIP_NAMES_JA[4]).toBe("幽霊船");
      expect(SHIP_NAMES_JA[5]).toBe("宝船");
      expect(SHIP_NAMES_JA[9]).toBe("翼竜");
      expect(SHIP_NAMES_JA[11]).toBe("夫婦岩");
      expect(SHIP_NAMES_JA[13]).toBe("海風船");
      expect(SHIP_NAMES_EN[4]).toBe("Ghost");
      expect(SHIP_NAMES_EN[5]).toBe("Treasure");
      expect(SHIP_NAMES_EN[9]).toBe("Wing Dragon");
      expect(SHIP_NAMES_EN[11]).toBe("Couple Rock");
      expect(SHIP_NAMES_EN[13]).toBe("Balloon");

      const byShip = Array(SHIP_RANKING_POINTS.length).fill(0);
      const byMissile = Array(SHIP_RANKING_POINTS.length).fill(0);
      byShip[4] = 2; // 幽霊船
      byMissile[5] = 1; // 宝船 (ミサイル撃沈)
      byShip[13] = 3; // 海風船
      const row = { id: 1, name: "A", count: 6, byShip, byMissile };

      expect(formatShipSinkBreakdown(row, true)).toBe(
        "幽霊船:2, 宝船:0(1), 海風船:3",
      );
      expect(formatShipSinkBreakdown(row, false)).toBe(
        "Ghost:2, Treasure:0(1), Balloon:3",
      );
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

    it("includes 0pt active islands, preserves Perl array-order tie-breaks, and renders turn footer", () => {
      // 同点時は count / rankPoint / resolvedCount ではなく配列順を維持 (Perl ranking.cgi:261, 331, 376)
      const mkSorted = sortMonsterKillRows([
        { id: 1, name: "First", count: 1, points: 10 },
        { id: 2, name: "Second", count: 5, points: 10 },
        { id: 3, name: "Zero", count: 0, points: 0 },
      ]);
      expect(mkSorted.map((r) => r.id)).toEqual([1, 2, 3]);

      const vpSorted = sortVprizeRows([
        { id: 10, name: "First", total: 2, rankPoint: 50 },
        { id: 20, name: "Second", total: 2, rankPoint: 999 },
        { id: 30, name: "Zero", total: 0, rankPoint: 100 },
      ]);
      expect(vpSorted.map((r) => r.id)).toEqual([10, 20, 30]);

      const shipRows = normalizeShipSinkRows({
        monsterKills: [],
        vprizes: [],
        maxPop: [],
        shipSinkRanking: [
          { id: 1, name: "First", points: 6, count: 1 },
          { id: 2, name: "Second", points: 6, count: 3 },
          { id: 3, name: "Zero", points: 0, count: 0 },
        ],
      });
      expect(shipRows.map((r) => r.id)).toEqual([1, 2, 3]);

      const footerJa = renderToStaticMarkup(
        createElement(RankingTurnFooter, {
          turn: 120,
          startTurn: 10,
          isJa: true,
        }),
      );
      expect(footerJa).toContain("120ターン時点(10ターンからデータを取得)");

      const footerEn = renderToStaticMarkup(
        createElement(RankingTurnFooter, {
          turn: 120,
          startTurn: 10,
          isJa: false,
        }),
      );
      expect(footerEn).toContain("As of Turn 120 (data from Turn 10)");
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

    it("formats world stats with Perl units and Math.floor per-island averages (blank when islandCount < 1)", () => {
      expect(formatWorldStatCell(105, 2, false, "百人")).toBe("105百人");
      expect(formatWorldStatCell(105, 2, true, "百人")).toBe("52百人");
      expect(formatWorldStatCell(105, 0, true, "百人")).toBe("");
      expect(formatWorldStatCell(300, 3, true, "千規模")).toBe("100千規模");
    });

    it("renders camp share bars with in-bar mark/name/percentage text and up to 5 past archive toggles", () => {
      expect(buildCampArchiveTurns(125, 20)).toEqual([100, 80, 60, 40, 20]);
      expect(buildCampArchiveTurns(55, 20)).toEqual([20]);

      const shares: Array<{ turn: number; shares: Record<number, number> }> = [
        { turn: 85, shares: { 1: 60, 2: 40 } },
        { turn: 105, shares: { 0: 25, 1: 50, 2: 25 } },
        { turn: 122, shares: { 1: 75, 2: 25 } },
      ];
      expect(
        filterCampSharesByArchive(shares, 0, 125, 20).map((s) => s.turn),
      ).toEqual([122]);
      expect(
        filterCampSharesByArchive(shares, 100, 125, 20).map((s) => s.turn),
      ).toEqual([105]);
      expect(
        filterCampSharesByArchive(shares, 80, 125, 20).map((s) => s.turn),
      ).toEqual([85]);

      const html = renderToStaticMarkup(
        createElement(CampShareHistorySection, {
          campShares: shares,
          currentTurn: 125,
          selectedArchive: 100,
          onSelectArchive: () => {},
          isJa: true,
        }),
      );
      expect(html).toContain("無所属 (25.00%)");
      expect(html).toContain("＋同盟軍 (50.00%)");
      expect(html).toContain("Й連合軍 (25.00%)");
      expect(html).toContain("[最新]");
      expect(html).toContain("[100]");
      expect(html).toContain("[20]");
    });

    it("builds quick turn buttons from settings.topLogTurn (default 4, capped at turn >= 1)", () => {
      expect(buildRecentLogTurns(50)).toEqual([50, 49, 48, 47]);
      expect(buildRecentLogTurns(50, 12)).toEqual([
        50, 49, 48, 47, 46, 45, 44, 43, 42, 41, 40, 39,
      ]);
      expect(buildRecentLogTurns(5, 12)).toEqual([5, 4, 3, 2, 1]);
      expect(buildRecentLogTurns(0, 12)).toEqual([]);
      expect(buildRecentLogTurns(10, 0)).toEqual([]);
    });

    it("uses half-open [start, start + step) boundaries for camp archives and links step to settings.turnPrizeVarious", () => {
      const boundaryShares: Array<{
        turn: number;
        shares: Record<number, number>;
      }> = [
        { turn: 79, shares: { 1: 100 } },
        { turn: 80, shares: { 1: 100 } },
        { turn: 99, shares: { 1: 100 } },
        { turn: 100, shares: { 1: 100 } },
        { turn: 119, shares: { 1: 100 } },
        { turn: 120, shares: { 1: 100 } },
      ];
      // [80, 100) includes 80, excludes 79 and 100
      expect(
        filterCampSharesByArchive(boundaryShares, 80, 120, 20).map(
          (s) => s.turn,
        ),
      ).toEqual([80, 99]);
      // [100, 120) includes 100, excludes 99 and 120
      expect(
        filterCampSharesByArchive(boundaryShares, 100, 120, 20).map(
          (s) => s.turn,
        ),
      ).toEqual([100, 119]);
      // Latest [120, +inf) includes 120 and excludes 119
      expect(
        filterCampSharesByArchive(boundaryShares, 0, 120, 20).map(
          (s) => s.turn,
        ),
      ).toEqual([120]);
      // Latest does not leak < latestStart turns when latest window is empty
      expect(
        filterCampSharesByArchive(
          boundaryShares.filter((s) => s.turn < 120),
          0,
          120,
          20,
        ),
      ).toEqual([]);

      // CampShareHistorySection respects turnPrizeVarious (e.g. 10)
      const step10Shares = [
        { turn: 39, shares: { 1: 100 } },
        { turn: 40, shares: { 1: 100 } },
        { turn: 49, shares: { 1: 100 } },
        { turn: 50, shares: { 1: 100 } },
      ];
      const html = renderToStaticMarkup(
        createElement(CampShareHistorySection, {
          campShares: step10Shares,
          currentTurn: 55,
          selectedArchive: 40,
          onSelectArchive: () => {},
          isJa: true,
          turnPrizeVarious: 10,
        }),
      );
      expect(html).toContain("[40]");
      expect(html).toContain("[30]");
      expect(html).toContain("[20]");
      expect(html).toContain("[10]");
      expect(html).toContain("T40");
      expect(html).toContain("T49");
      expect(html).not.toContain("T39");
      expect(html).not.toContain("T50");
    });

    it("renders Perl-compliant empty message and descending order for delayed commands (tempCommandLate)", () => {
      const jaLocale = getLocale("ja");
      const enLocale = getLocale("en");
      expect(jaLocale.ui.historyPage.delayedCommandsEmpty).toBe(
        "現在、ターン差命令はありません。",
      );

      const emptyJaHtml = renderToStaticMarkup(
        createElement(DelayedCommandsSection, {
          turn: 50,
          commands: [],
          commandLabels: jaLocale.commands,
          resolveIslandName: (_id, fallback) => fallback ?? "",
          emptyMessage: jaLocale.ui.historyPage.delayedCommandsEmpty,
          isJa: true,
        }),
      );
      expect(emptyJaHtml).toContain("ターン差命令一覧 (Turn 50)");
      expect(emptyJaHtml).toContain("現在、ターン差命令はありません。");
      expect(emptyJaHtml).not.toContain("<table");

      const emptyEnHtml = renderToStaticMarkup(
        createElement(DelayedCommandsSection, {
          turn: 50,
          commands: [],
          commandLabels: enLocale.commands,
          resolveIslandName: (_id, fallback) => fallback ?? "",
          emptyMessage: enLocale.ui.historyPage.delayedCommandsEmpty,
          isJa: false,
        }),
      );
      expect(emptyEnHtml).toContain(
        enLocale.ui.historyPage.delayedCommandsEmpty,
      );

      const sorted = sortDelayedCommands([
        {
          executeTurn: 52,
          turn2: 49,
          islandId: 1,
          kind: 1,
          target: 2,
          x: 1,
          y: 1,
        },
        {
          executeTurn: 55,
          turn2: 50,
          islandId: 2,
          kind: 1,
          target: 1,
          x: 2,
          y: 2,
        },
        {
          executeTurn: 55,
          turn2: 51,
          islandId: 3,
          kind: 1,
          target: 1,
          x: 3,
          y: 3,
        },
        {
          executeTurn: 55,
          turn2: 51,
          islandId: 4,
          kind: 1,
          target: 1,
          x: 4,
          y: 4,
        },
      ]);
      expect(sorted.map((c) => c.islandId)).toEqual([4, 3, 2, 1]);

      const listHtml = renderToStaticMarkup(
        createElement(DelayedCommandsSection, {
          turn: 50,
          commands: [
            {
              executeTurn: 52,
              turn2: 49,
              islandId: 1,
              islandName: "Alpha",
              kind: 1,
              target: 2,
              targetName: "Beta",
              x: 1,
              y: 1,
            },
            {
              executeTurn: 55,
              turn2: 51,
              islandId: 3,
              islandName: "Gamma",
              kind: 1,
              target: 1,
              targetName: "Alpha",
              x: 3,
              y: 3,
            },
          ],
          commandLabels: jaLocale.commands,
          resolveIslandName: (_id, fallback) => fallback ?? "",
          emptyMessage: jaLocale.ui.historyPage.delayedCommandsEmpty,
          isJa: true,
        }),
      );
      const pos55 = listHtml.indexOf("T55");
      const pos52 = listHtml.indexOf("T52");
      expect(pos55).toBeGreaterThan(-1);
      expect(pos52).toBeGreaterThan(-1);
      expect(pos55).toBeLessThan(pos52);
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

    it("resolves living target islands with link and eliminated/absent targets as plain '-------' (Perl hako-camp.cgi:188-194)", () => {
      const islands = [
        { id: 1, name: "自島" },
        { id: 2, name: "相手" },
      ];
      const fmt = (name: string) => `${name}島`;

      // 生存島（targetName あり）
      expect(resolveCampTargetDisplay(2, "相手", islands, fmt)).toEqual({
        exists: true,
        label: "相手島",
      });

      // 生存島（targetName 未設定時は islands から解決）
      expect(resolveCampTargetDisplay(2, undefined, islands, fmt)).toEqual({
        exists: true,
        label: "相手島",
      });

      // 消滅島（/api/camp/hq が targetName: "" を返す場合、islands が古くてもリンクなし "-------"）
      expect(resolveCampTargetDisplay(2, "", islands, fmt)).toEqual({
        exists: false,
        label: "-------",
      });

      // 消滅島（targetName 未設定かつ islands に存在しない場合もリンクなし "-------"）
      expect(resolveCampTargetDisplay(99, undefined, islands, fmt)).toEqual({
        exists: false,
        label: "-------",
      });

      // target <= 0
      expect(resolveCampTargetDisplay(0, "", islands, fmt)).toEqual({
        exists: false,
        label: "-------",
      });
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

    it("resolves recent logs for TargetMapModal across island, space, ocean, and underground tabs (Perl hako-js.cgi:1797 / hako-map.cgi:3095)", () => {
      const pubLog = {
        id: 1,
        targetId: 1,
        turn: 10,
        secret: false,
        log: "public log",
      };
      const secLog = {
        id: 2,
        targetId: 1,
        turn: 10,
        secret: true,
        log: "secret log",
      };
      const remoteLog = {
        id: 3,
        targetId: 2,
        turn: 10,
        secret: false,
        log: "remote log",
      };
      const spaceLog = {
        id: 4,
        targetId: 999,
        turn: 10,
        secret: false,
        log: "space log",
      };
      const oceanLog = {
        id: 5,
        targetId: 888,
        turn: 10,
        secret: false,
        log: "ocean log",
      };

      expect(
        resolveTargetMapRecentLogs({
          tab: "island",
          isOwnIsland: false,
          ownLogs: [pubLog, secLog],
          remoteLogs: [remoteLog, secLog],
        }),
      ).toEqual([remoteLog]);

      expect(
        resolveTargetMapRecentLogs({
          tab: "island",
          isOwnIsland: true,
          ownLogs: [pubLog, secLog],
          remoteLogs: [remoteLog],
        }),
      ).toEqual([pubLog]);

      expect(
        resolveTargetMapRecentLogs({
          tab: "space",
          isOwnIsland: false,
          spaceLogs: [spaceLog],
        }),
      ).toEqual([spaceLog]);

      expect(
        resolveTargetMapRecentLogs({
          tab: "ocean",
          isOwnIsland: false,
          oceanLogs: [oceanLog],
        }),
      ).toEqual([oceanLog]);

      expect(
        resolveTargetMapRecentLogs({
          tab: "underground",
          isOwnIsland: false,
          remoteLogs: [remoteLog],
        }),
      ).toBeNull();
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
    it("M33: omits unsupported cssUrl/customCss/customBg/useBgImage/myhomeImage inputs while keeping photo URL input", () => {
      const origLs = (globalThis as { localStorage?: Storage }).localStorage;
      const store = new Map<string, string>();
      (globalThis as { localStorage?: Partial<Storage> }).localStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
        clear: () => {
          store.clear();
        },
        key: () => null,
        length: 0,
      };
      try {
        const html = renderToStaticMarkup(
          createElement(
            I18nProvider,
            null,
            createElement(MemoryRouter, null, createElement(ProfilesPage)),
          ),
        );
        expect(html).toContain("プロフィール写真");
        expect(html).not.toContain("外部 CSS URL");
        expect(html).not.toContain("島独自 CSS");
        expect(html).not.toContain("マイホーム画像");
        expect(html).not.toContain("背景画像 URL");
        expect(html).not.toContain("背景ON");
      } finally {
        (globalThis as { localStorage?: Storage }).localStorage = origLs;
      }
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

    it("filters entries by Space/Ocean/Island source and public/secret visibility", () => {
      const sample = [
        {
          source: "Alpha",
          sourceIslandId: 1,
          secret: false,
          postType: "public" as const,
        },
        {
          source: "Alpha",
          sourceIslandId: 1,
          secret: true,
          postType: "secret" as const,
        },
        {
          source: "Alpha",
          sourceIslandId: 1,
          secret: true,
          postType: "ally_secret" as const,
        },
        { source: "Space", secret: false, postType: "public" as const },
        { source: "Space", secret: true, masked: true },
        { source: "Ocean", secret: false, postType: "anon" as const },
        { source: "Ocean", secret: true, postType: "secret" as const },
      ];

      expect(isSecretLbbsEntry(sample[0])).toBe(false);
      expect(isSecretLbbsEntry(sample[1])).toBe(true);
      expect(isSecretLbbsEntry(sample[2])).toBe(true);
      expect(isSecretLbbsEntry(sample[4])).toBe(true);
      expect(isSecretLbbsEntry(sample[5])).toBe(false);

      expect(filterLbbsEntries(sample, "all", "all")).toHaveLength(7);
      expect(filterLbbsEntries(sample, "space", "all")).toHaveLength(2);
      expect(filterLbbsEntries(sample, "space", "public")).toHaveLength(1);
      expect(filterLbbsEntries(sample, "space", "secret")).toHaveLength(1);
      expect(filterLbbsEntries(sample, "ocean", "public")).toHaveLength(1);
      expect(filterLbbsEntries(sample, "ocean", "secret")).toHaveLength(1);
      expect(filterLbbsEntries(sample, "island", "public")).toHaveLength(1);
      expect(filterLbbsEntries(sample, "island", "secret")).toHaveLength(2);

      expect(shouldShowBoardForSourceFilter("space", "all")).toBe(true);
      expect(shouldShowBoardForSourceFilter("space", "space")).toBe(true);
      expect(shouldShowBoardForSourceFilter("ocean", "space")).toBe(false);
      expect(shouldShowBoardForSourceFilter("island", "ocean")).toBe(false);

      expect(parseDirectPostTarget("space")).toEqual({ kind: "space" });
      expect(parseDirectPostTarget("ocean")).toEqual({ kind: "ocean" });
      expect(parseDirectPostTarget("12")).toEqual({ kind: "island", id: 12 });
      expect(parseDirectPostTarget("invalid")).toBeNull();
    });

    it("renders Space/Ocean board selector and Public/Secret visibility selector in LbbsListPage", () => {
      const origLs = (globalThis as { localStorage?: Storage }).localStorage;
      (globalThis as { localStorage?: Partial<Storage> }).localStorage = {
        getItem: (key: string) => (key === "islandid" ? "1" : null),
        setItem: () => {},
      };
      try {
        const html = renderToStaticMarkup(
          createElement(
            MemoryRouter,
            null,
            createElement(I18nProvider, null, createElement(LbbsListPage)),
          ),
        );
        expect(html).toContain('aria-label="表示対象："');
        expect(html).toContain('value="space"');
        expect(html).toContain('value="ocean"');
        expect(html).toContain('aria-label="公開区分："');
        expect(html).toContain('value="public"');
        expect(html).toContain('value="secret"');
        expect(html).toContain('aria-label="投稿種別"');
      } finally {
        (globalThis as { localStorage?: Storage }).localStorage = origLs;
      }
    });
  });

  describe("MonstersPage", () => {
    it("distinguishes stayIslandName from opponentName in both away and defending battles", () => {
      const islandNameMap = new Map<number, string>([
        [1, "HomeIsl"],
        [2, "TargetIsl"],
      ]);
      const petByIslandId = new Map();
      const formatIslandName = (name: string) => `${name}島`;

      // 遠征戦闘中: 滞在先は TargetIsl島、対戦相手は TargetIsl島 (RivalMon)
      const awayRes = resolveMonsterStatusAndOpponent(
        {
          islandId: 1,
          islandName: "HomeIsl",
          monster: {
            name: "Pochi",
            imageUrl: "",
            kind: 3,
            hp: 10,
            maxHp: 12,
            atk: 2,
            def: 2,
            spd: 2,
            exp: 0,
            stage: 0,
            special: 0,
            away: true,
            targetId: 2,
            opponentId: 2,
            opponentIslandName: "TargetIsl",
            opponentName: "RivalMon",
            stayIslandName: "TargetIsl",
            wins: 0,
          },
        },
        { islandNameMap, petByIslandId, formatIslandName, isJa: true },
      );
      expect(awayRes.statusText).toBe("TargetIsl島で RivalMon と戦闘中");
      expect(awayRes.opponentText).toBe("TargetIsl島 (RivalMon)");

      // 防衛戦闘中: 滞在先は TargetIsl島、対戦相手は HomeIsl島 (Pochi)
      const defRes = resolveMonsterStatusAndOpponent(
        {
          islandId: 2,
          islandName: "TargetIsl",
          monster: {
            name: "RivalMon",
            imageUrl: "",
            kind: 4,
            hp: 10,
            maxHp: 10,
            atk: 2,
            def: 2,
            spd: 2,
            exp: 0,
            stage: 0,
            special: 0,
            away: false,
            targetId: 1,
            opponentId: 1,
            opponentIslandName: "HomeIsl",
            opponentName: "Pochi",
            stayIslandName: "TargetIsl",
            wins: 0,
          },
        },
        { islandNameMap, petByIslandId, formatIslandName, isJa: true },
      );
      expect(defRes.statusText).toBe("TargetIsl島で Pochi と戦闘中");
      expect(defRes.opponentText).toBe("HomeIsl島 (Pochi)");
    });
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

    it("returns empty string for kind === 0 and resolves species name for kind > 0", () => {
      const names: Record<number, string> = {
        0: "メカいのら",
        1: "いのら",
        2: "サンジラ",
      };
      expect(resolveMonsterSpecies(0, names)).toBe("");
      expect(resolveMonsterSpecies(1, names)).toBe("いのら");
      expect(resolveMonsterSpecies(2, names)).toBe("サンジラ");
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

    it("uses per-category recorded sum as denominator, maps empty keys to none without adding dropped keys, and does not truncate at Top 10", () => {
      const byHost: Record<string, number> = { "": 5 };
      for (let i = 1; i <= 12; i++) {
        byHost[`host${i}.example.net`] = i;
      }
      // 記録合計 5 + (1+2+...+12) = 83、total = 100 (残り17件は上限ドロップ想定) -> none に17は誤加算されない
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

      // Top 10 で打ち切られず全13件 (12ホスト + 明示的空キーnone) が降順で返る
      expect(derived.topHosts.rows).toHaveLength(13);
      expect(derived.topHosts.total).toBe(83);
      expect(derived.topHosts.rows[0]).toEqual(["host12.example.net", 12]);
      expect(derived.topHosts.rows.find(([k]) => k === "none")).toEqual([
        "none",
        5,
      ]);
      expect(derived.topPaths).toHaveLength(12);
      expect(derived.recentTotal).toBe(12);
      expect(derived.dailyTotal).toBe(12);
      expect(derived.hourTotal).toBe(12);
    });

    it("uses recent.length as topPaths denominator when total > 500 and never misattributes >200-key drops to none", () => {
      const hako = new Hakojima();
      const baseMs = Date.UTC(2026, 11, 8, 1, 0, 0);
      // 550件記録: 最初の5件は未記録ホスト("none")、残り545件は220種類のユニークホスト (>200キー上限)
      for (let i = 0; i < 550; i++) {
        const host = i < 5 ? undefined : `h${(i - 5) % 220}.example.net`;
        recordAccessStat(
          hako,
          `/api/island/${(i % 5) + 1}/login`,
          {
            method: "POST",
            host,
            ip: `198.51.100.${(i % 250) + 1}`,
            userAgent: `Agent/${i % 10}`,
          },
          baseMs + i * 1000,
        );
      }

      const stats = hako.community.accessStats;
      expect(stats.total).toBe(550);
      expect(stats.recent).toHaveLength(500);
      expect(Object.keys(stats.byHost ?? {}).length).toBe(200);

      const derived = buildDerivedAnalyzerStats(stats);

      // topPaths の分母は stats.total (550) ではなく recent.length (500) であり割合合計が 100% になる
      expect(derived.recentTotal).toBe(500);
      const pathSum = derived.topPaths.reduce((acc, [, cnt]) => acc + cnt, 0);
      expect(pathSum).toBe(derived.recentTotal);

      // 200キー上限でドロップされたホスト件数は "none" に誤加算されず、実際の未記録5件のみ
      const hostNone = derived.topHosts.rows.find(([k]) => k === "none");
      expect(hostNone).toEqual(["none", 5]);
      const hostSum = derived.topHosts.rows.reduce(
        (acc, [, cnt]) => acc + cnt,
        0,
      );
      expect(hostSum).toBeLessThan(stats.total);
      expect(derived.topHosts.total).toBe(hostSum);

      // 未記録IPが0件の状態で200キー上限を超過しても "none" エントリは生成されない
      expect(derived.topIps.rows.find(([k]) => k === "none")).toBeUndefined();
      const ipSum = derived.topIps.rows.reduce((acc, [, cnt]) => acc + cnt, 0);
      expect(ipSum).toBeLessThan(stats.total);
      expect(derived.topIps.total).toBe(ipSum);
    });

    it("derives public categories (byDate/byHour/byUa) from unauthenticated response without sensitive rows", () => {
      const derived = buildDerivedAnalyzerStats({
        total: 3,
        byCategory: { login: 3 },
        byDate: { "2026-12-08": 3 },
        byHour: { "09": 1, "14": 2 },
        byHost: {},
        byUa: { "PublicAgent/1.0": 3 },
        byIp: {},
        byIsland: {},
        byReferer: {},
        recent: [],
        authenticated: false,
        refererHide: true,
      });

      expect(derived.dailyEntries).toEqual([["2026-12-08", 3]]);
      expect(derived.byHour[9]).toBe(1);
      expect(derived.byHour[14]).toBe(2);
      expect(derived.topHosts.rows).toEqual([]);
      expect(derived.topUas.rows).toEqual([["PublicAgent/1.0", 3]]);
      expect(derived.topIps.rows).toEqual([]);
      expect(derived.topIslands.rows).toEqual([]);
      expect(derived.topReferers.rows).toEqual([]);
      expect(derived.topPaths).toEqual([]);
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

    it("builds /maintenance/present payload with log key and omits slot/count when count <= 0", () => {
      // 資金・食料のみ贈呈（マイナス含む）＋任意ログ: slot/count を含めず log キーで送る
      const resourceOnly = buildAdminPresentPayload({
        password: "spw",
        islandId: 3,
        slot: "2",
        count: "0",
        money: "500",
        food: "-200",
        log: " に援助が届きました。 ",
      });
      expect(resourceOnly).toEqual({
        password: "spw",
        islandId: 3,
        money: 500,
        food: -200,
        log: "に援助が届きました。",
      });
      expect("slot" in resourceOnly).toBe(false);
      expect("count" in resourceOnly).toBe(false);
      expect("logMessage" in resourceOnly).toBe(false);

      // 記念品のみ贈呈（count > 0、資金/食料=0、ログ空欄）
      const slotOnly = buildAdminPresentPayload({
        password: "spw",
        islandId: 4,
        slot: "5",
        count: "2",
        money: "0",
        food: "0",
        log: "   ",
      });
      expect(slotOnly).toEqual({
        password: "spw",
        islandId: 4,
        slot: 5,
        count: 2,
      });

      // 記念品＋資金＋任意ログ同時贈呈
      const combined = buildAdminPresentPayload({
        password: "spw",
        islandId: 7,
        slot: "1",
        count: "3",
        money: "1000",
        food: "0",
        log: "へ記念品と資金を贈呈。",
      });
      expect(combined).toEqual({
        password: "spw",
        islandId: 7,
        slot: 1,
        count: 3,
        money: 1000,
        log: "へ記念品と資金を贈呈。",
      });
    });

    it("validates PITR target timestamps within the 30-day window and formats JST date/time", () => {
      const now = Date.UTC(2026, 11, 9, 12, 0, 0); // 2026-12-09 21:00:00 JST
      const thirtyDays = 30 * 24 * 60 * 60 * 1000;
      expect(validatePitrTargetMs(now - 60_000, now, 30)).toBe("ok");
      expect(validatePitrTargetMs(now - thirtyDays, now, 30)).toBe("ok");
      expect(validatePitrTargetMs(null, now, 30)).toBe("invalid");
      expect(validatePitrTargetMs(now + 1000, now, 30)).toBe("future");
      expect(validatePitrTargetMs(now - thirtyDays - 1, now, 30)).toBe(
        "out_of_range",
      );
      expect(formatJstDateTime(now, true)).toBe(
        "2026年12月09日 21:00:00 (JST)",
      );
      expect(formatJstDateTime(now, false)).toBe("2026-12-09 21:00:00 (JST)");
    });

    it("renders PitrRecoverySection across available, local-unavailable, unsupported, confirm, and undo states", () => {
      const noop = () => {};
      const baseProps = {
        isJa: true,
        busy: false,
        dtYear: "2026",
        dtMonth: "12",
        dtDay: "9",
        dtHour: "20",
        dtMinute: "0",
        dtSecond: "0",
        onChangeYear: noop,
        onChangeMonth: noop,
        onChangeDay: noop,
        onChangeHour: noop,
        onChangeMinute: noop,
        onChangeSecond: noop,
        bookmarkInput: "bm-target",
        onChangeBookmarkInput: noop,
        resolvedBookmark: {
          bookmark: "bm-resolved",
          timestamp: Date.UTC(2026, 11, 9, 11, 0, 0),
        },
        pendingConfirm: {
          mode: "timestamp" as const,
          timestamp: Date.UTC(2026, 11, 9, 11, 0, 0),
          label: "復元対象日時：2026年12月09日 20:00:00 (JST)",
        },
        lastRestore: {
          restoredBookmark: "bm-resolved",
          undoBookmark: "bm-undo-prev",
        },
        onApplyPreset: noop,
        onRefreshCurrentBookmark: noop,
        onCopyBookmark: noop,
        onResolveBookmark: noop,
        onRequestRestoreByTime: noop,
        onRequestRestoreByBookmark: noop,
        onRequestUndoRestore: noop,
        onConfirmRestore: noop,
        onCancelConfirm: noop,
      };

      const availableHtml = renderToStaticMarkup(
        createElement(
          I18nProvider,
          null,
          createElement(PitrRecoverySection, {
            ...baseProps,
            pitr: {
              supported: true,
              available: true,
              maxRetentionDays: 30,
              currentBookmark: "bm-now-123",
            },
          }),
        ),
      );
      expect(availableHtml).toContain("Point-in-Time Recovery");
      expect(availableHtml).toContain("最大 30 日前まで復元可能");
      expect(availableHtml).toContain("bm-now-123");
      expect(availableHtml).toContain("bm-resolved");
      expect(availableHtml).toContain("bm-undo-prev");
      expect(availableHtml).toContain("復元を実行する");

      const localHtml = renderToStaticMarkup(
        createElement(
          I18nProvider,
          null,
          createElement(PitrRecoverySection, {
            ...baseProps,
            resolvedBookmark: null,
            pendingConfirm: null,
            lastRestore: null,
            pitr: {
              supported: true,
              available: false,
              maxRetentionDays: 30,
              currentBookmark: null,
              unavailableReason: "Not supported locally",
            },
          }),
        ),
      );
      expect(localHtml).toContain("wrangler dev");
      expect(localHtml).toContain("Not supported locally");

      const nodeHtml = renderToStaticMarkup(
        createElement(
          I18nProvider,
          null,
          createElement(PitrRecoverySection, {
            ...baseProps,
            isJa: false,
            resolvedBookmark: null,
            pendingConfirm: null,
            lastRestore: null,
            pitr: {
              supported: false,
              available: false,
              maxRetentionDays: 30,
              currentBookmark: null,
            },
          }),
        ),
      );
      expect(nodeHtml).toContain("Cloudflare Workers");
      expect(nodeHtml).toContain("disabled");
      expect(en.ui.maintenancePage.pitrStatusUnsupported).toContain(
        "exclusive to Cloudflare Workers",
      );
      expect(ja.ui.maintenancePage.autoBackupDisabledNote).toContain(
        "自動バックアップは無効",
      );
    });
  });

  describe("RulesPage", () => {
    it("formats disaster probabilities per Perl hako-make.cgi scales (per-1000, per-10000, 0.0001%, denominator) and non-percentage settings", () => {
      expect(formatDisasterRate("earthquake", 5, true)).toBe("0.5% (5/1000)");
      expect(formatDisasterRate("maxPollution", 24, true)).toBe(
        "2.4% (24/1000)",
      );
      expect(formatDisasterRate("tinka", 9, true)).toBe("0.09% (9/10000)");
      expect(formatDisasterRate("monster", 15, true)).toBe("0.15% (15/10000)");
      expect(formatDisasterRate("pollution", 1, true)).toBe("0.01% (1/10000)");
      expect(formatDisasterRate("crime", 10, true)).toBe("0.10% (10/10000)");
      expect(formatDisasterRate("spaceHugeMeteo", 25, true)).toBe(
        "0.0025% × 開発面積",
      );
      expect(formatDisasterRate("monsterU", 20000, true)).toBe(
        "20000 (1/20000)",
      );
      expect(formatDisasterRate("spaceMonster1", 30000, true)).toBe(
        "30000 / 開発面積",
      );
      expect(formatDisasterRate("spaceMonster2", 10000, true)).toBe(
        "10000 / 開発面積",
      );
      expect(formatDisasterRate("seaMonster", 8000, true)).toBe(
        "8000 (1/8000)",
      );
      expect(formatDisasterRate("fallBorder", 6, true)).toBe("6 マス");
      expect(formatDisasterRate("hangen", 2, true)).toContain("有効");
      expect(formatDisasterRate("hangen", 1, true)).toContain("有効");
      expect(formatDisasterRate("hangen", 1, true)).toContain("TOP非表示");
      expect(formatDisasterRate("hangen", 1, false)).toContain("Enabled");
      expect(formatDisasterRate("hangen", 0, true)).toContain("無効");
    });

    it("renders AdminSettingsSection and 5-tier MonsterCatalogSection from /api/rules payload", () => {
      const adminHtml = renderToStaticMarkup(
        createElement(AdminSettingsSection, {
          isJa: true,
          adminSettings: {
            debug: 1,
            logMax: 12,
            topLogTurn: 8,
            backupTurn: 4,
            backupTimes: 6,
            historyMax: 150,
            weatherMax: 400,
            lipdisp: 0,
            lbbsAuth: 1,
            lbbsAnon: 0,
            lbbsSpeaker: 1,
          },
        }),
      );
      expect(adminHtml).toContain("ON (1)");
      expect(adminHtml).toContain("OFF (0)");
      expect(adminHtml).toContain("12");
      expect(adminHtml).toContain("150");
      expect(adminHtml).toContain("400");

      const monHtml = renderToStaticMarkup(
        createElement(MonsterCatalogSection, {
          isJa: true,
          formatMoney: (v) => `${v}億円`,
          monsterLevels: [
            {
              level: 1,
              border: 1000,
              monsterIds: [1],
              monsterNames: ["いのら"],
            },
            {
              level: 2,
              border: 2500,
              monsterIds: [3],
              monsterNames: ["レッドいのら"],
            },
            {
              level: 3,
              border: 4000,
              monsterIds: [5],
              monsterNames: ["いのらゴン"],
            },
            {
              level: 4,
              border: 6000,
              monsterIds: [8],
              monsterNames: ["キングいのら"],
            },
            {
              level: 5,
              border: 8000,
              monsterIds: [19],
              monsterNames: ["アシュラ"],
            },
          ],
          monsterCatalog: [
            {
              id: 1,
              name: "いのら",
              image: "monster1.gif",
              minHp: 1,
              maxHp: 2,
              exp: 5,
              value: 400,
              special: 0,
              specialLabel: "特になし",
            },
            {
              id: 19,
              name: "アシュラ",
              image: "monster19.gif",
              minHp: 6,
              maxHp: 6,
              exp: 50,
              value: 2000,
              special: 8,
              specialLabel: "周囲１へクスに霧を出す",
            },
          ],
        }),
      );
      expect(monHtml).toContain("Lv1");
      expect(monHtml).toContain("Lv5");
      expect(monHtml).toContain("8000百人");
      expect(monHtml).toContain("1〜2");
      expect(monHtml).toContain("周囲１へクスに霧を出す");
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
              time: "2030年 1月 1日 0時 0分 0秒",
            },
            {
              turn: 56,
              islandCount: 10,
              phase: "戦闘♪",
              time: "2030年 1月 2日 4時 0分 0秒",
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
      expect(html).toContain("2030年 1月 1日 0時 0分 0秒");
      expect(html).toContain("戦闘♪");
      expect(html).toContain("2030年 1月 2日 4時 0分 0秒");
      expect(html).not.toContain("undefined");

      const alistHtml = renderToStaticMarkup(
        createElement(TournamentScheduleTable, {
          isJa: true,
          schedule: [
            {
              turn: 55,
              islandCount: 10,
              phase: "開発",
              time: "1月 1日 0時 0分",
            },
          ],
          alistText:
            "ターン\t島数\t進行状態\t更新時間\n55\t10\t開発\t1月 1日 0時 0分",
        }),
      );
      expect(alistHtml).toContain('name="ALIST"');
      expect(alistHtml).toContain("クリップボードにコピー");
      expect(alistHtml).toContain("55	10	開発	1月 1日 0時 0分");

      const alistEnHtml = renderToStaticMarkup(
        createElement(TournamentScheduleTable, {
          isJa: false,
          schedule: [
            {
              turn: 55,
              islandCount: 10,
              phase: "開発",
              time: "1月 1日 0時 0分",
            },
          ],
          alistText:
            "ターン\t島数\t進行状態\t更新時間\n55\t10\t開発\t1月 1日 0時 0分",
        }),
      );
      expect(alistEnHtml).toContain("Copy to Clipboard");

      const fallbackHtml = renderToStaticMarkup(
        createElement(TournamentScheduleTable, {
          isJa: true,
          schedule: [],
        }),
      );
      expect(fallbackHtml).toContain("予選期間");
      expect(fallbackHtml).not.toContain('name="ALIST"');
      expect(fallbackHtml).not.toContain("undefined");
    });

    it("includes bigcityFood, spaceEfficiency/spaceIncome, possess rewards, and all Perl player rules in buildPlayerRuleRows", () => {
      const payload = {
        ruleset: "qhako",
        gameMode: "tournament",
        unitTime: 21600,
        effectiveUnitTime: 3600,
        flexTime: [{ startHour: 0, endHour: 6, unitTime: 3600 }],
        lastTurn: 300,
        repeatTurn: 1,
        maxIsland: 30,
        islandSize: 20,
        commandMax: 20,
        initialMoney: 1000,
        initialFood: 100,
        maxMoney: 999999,
        maxFood: 999999,
        maxOre: 99999,
        maxOil: 99999,
        maxWeapon: 99999,
        unProtectionTurns: 20,
        possessThreshold: 30,
        survivalInterval: 10,
        survivalPrize: 50000,
        aidMinPop: 0,
        attackRestrictTurn: 5,
        turnPrizeUnit: 10,
        eatenFood: 0.2,
        treeValue: 5,
        oilMoney: 500,
        oilRatio: 50,
        allyFlg: 1,
        allyBbs: 1,
        allyDisp: 1,
        giveupTurn: 50,
        costChangeName: 500,
        dBaseAuto: 1,
        maxExpPoint: 250,
        colonyDelayTurns: 2,
        sSendMonsterDelayTurns: 1,
        sendMonsterDelayTurns: 1,
        warFlg: 0,
        survFlg: 0,
        tournamentMode: 1,
        bigcityFood: 0,
        bigCityMFlg: 1,
        disableBuyCommand: false,
        spaceEfficiency: 5,
        spaceIncome: 5,
        winMoney: 99999,
        winFood: 99999,
        winWeapon: 9999,
        disasters: { earthquake: 5 },
      };

      const jaRows = buildPlayerRuleRows(payload, true, ja.ui.rulesPage.labels);
      const jaMap = Object.fromEntries(jaRows);
      expect(jaMap[ja.ui.rulesPage.labels.bigcityFood]).toBe(
        ja.ui.rulesPage.labels.bigcityFoodTriple,
      );
      expect(jaMap[ja.ui.rulesPage.labels.spaceEfficiency]).toBe("5倍");
      expect(jaMap[ja.ui.rulesPage.labels.spaceIncome]).toBe("5億");
      expect(jaMap[ja.ui.rulesPage.labels.winMoney]).toBe(99999);
      expect(jaMap[ja.ui.rulesPage.labels.winFood]).toBe(99999);
      expect(jaMap[ja.ui.rulesPage.labels.winWeapon]).toBe(9999);
      expect(jaMap[ja.ui.rulesPage.labels.giveupTurn]).toBe(50);
      expect(jaMap[ja.ui.rulesPage.labels.costChangeName]).toBe(500);
      expect(jaMap[ja.ui.rulesPage.labels.dBaseAuto]).toBe("する");
      expect(jaMap[ja.ui.rulesPage.labels.maxExpPoint]).toBe(250);
      expect(jaMap[ja.ui.rulesPage.labels.colonyDelayTurns]).toBe(2);
      expect(jaMap[ja.ui.rulesPage.labels.tournamentMode]).toBe("ON");
      expect(jaMap.aidMinPop).toBe(ja.ui.rulesPage.labels.aidMinPopUnlimited);

      const jaNormalBigcity = buildPlayerRuleRows(
        { ...payload, bigcityFood: 1 },
        true,
        ja.ui.rulesPage.labels,
      );
      expect(
        Object.fromEntries(jaNormalBigcity)[ja.ui.rulesPage.labels.bigcityFood],
      ).toBe(ja.ui.rulesPage.labels.bigcityFoodNormal);

      const enRows = buildPlayerRuleRows(
        payload,
        false,
        en.ui.rulesPage.labels,
      );
      const enMap = Object.fromEntries(enRows);
      expect(enMap[en.ui.rulesPage.labels.spaceEfficiency]).toBe("5x");
      expect(enMap[en.ui.rulesPage.labels.spaceIncome]).toBe(5);
      expect(enMap[en.ui.rulesPage.labels.winMoney]).toBe(99999);
      expect(enMap[en.ui.rulesPage.labels.dBaseAuto]).toBe("Yes");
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

  describe("SubmapBbsSection (Ocean/Space BBS settings parity w4_10)", () => {
    const baseProps = {
      bbs: ["0<テスト島,1<0>10：テスト>こんにちは"],
      islands: [{ id: 1, name: "テスト島" }],
      bbsName: "",
      bbsMessage: "",
      bbsPostType: "public" as const,
      bbsIslandId: "",
      bbsPassword: "",
      deleteIdx: 0,
      bbsStatus: null,
      onChangeName: () => {},
      onChangeMessage: () => {},
      onChangePostType: () => {},
      onChangeIslandId: () => {},
      onChangePassword: () => {},
      onChangeDeleteIdx: () => {},
      onSubmit: () => {},
      onDelete: () => {},
    };

    function renderSubmapBbs(
      variant: "ocean" | "space",
      settings: {
        useLbbs: number;
        lbbsAuth: number;
        lbbsAnon: number;
        lbbsSpeaker?: number;
      },
    ): string {
      return renderToStaticMarkup(
        createElement(
          MemoryRouter,
          null,
          createElement(
            I18nProvider,
            null,
            createElement(SubmapBbsSection, {
              ...baseProps,
              variant,
              settings,
            }),
          ),
        ),
      );
    }

    it("resolves visibility flags accurately from useLbbs / lbbsAuth / lbbsAnon / lbbsSpeaker", () => {
      expect(
        resolveSubmapBbsVisibility({ useLbbs: 0, lbbsAuth: 1, lbbsAnon: 1 }),
      ).toEqual({
        showBbsSection: false,
        showAuthFields: false,
        showAnonOption: false,
        showPostTypeSelect: false,
        showDeleteControls: false,
        showSpeaker: false,
      });

      expect(
        resolveSubmapBbsVisibility({ useLbbs: 1, lbbsAuth: 0, lbbsAnon: 1 }),
      ).toEqual({
        showBbsSection: true,
        showAuthFields: false,
        showAnonOption: false,
        showPostTypeSelect: false,
        showDeleteControls: false,
        showSpeaker: true,
      });

      expect(
        resolveSubmapBbsVisibility({
          useLbbs: 1,
          lbbsAuth: 1,
          lbbsAnon: 0,
          lbbsSpeaker: 0,
        }),
      ).toEqual({
        showBbsSection: true,
        showAuthFields: true,
        showAnonOption: false,
        showPostTypeSelect: true,
        showDeleteControls: true,
        showSpeaker: false,
      });

      expect(
        resolveSubmapBbsVisibility({
          useLbbs: 1,
          lbbsAuth: 1,
          lbbsAnon: 1,
          lbbsSpeaker: 1,
        }),
      ).toEqual({
        showBbsSection: true,
        showAuthFields: true,
        showAnonOption: true,
        showPostTypeSelect: true,
        showDeleteControls: true,
        showSpeaker: true,
      });
    });

    it("toggles Ocean/Space BBS section, auth fields, and anon option according to settings", () => {
      for (const variant of ["ocean", "space"] as const) {
        const heading = variant === "ocean" ? "海域掲示板" : "宇宙掲示板";

        // useLbbs === 0 -> 掲示板セクション全体を非表示
        const hiddenHtml = renderSubmapBbs(variant, {
          useLbbs: 0,
          lbbsAuth: 1,
          lbbsAnon: 1,
        });
        expect(hiddenHtml).toBe("");

        // lbbsAuth === 0 -> パスワード・発言島・種別・削除欄を非表示にした簡易フォーム
        const simpleHtml = renderSubmapBbs(variant, {
          useLbbs: 1,
          lbbsAuth: 0,
          lbbsAnon: 1,
        });
        expect(simpleHtml).toContain(heading);
        expect(simpleHtml).not.toContain('type="password"');
        expect(simpleHtml).not.toContain('aria-label="発言島"');
        expect(simpleHtml).not.toContain('value="anon"');
        expect(simpleHtml).not.toContain('aria-label="削除行番号"');

        // lbbsAuth === 1, lbbsAnon === 0 -> 認証欄表示・匿名オプション非表示
        const authNoAnonHtml = renderSubmapBbs(variant, {
          useLbbs: 1,
          lbbsAuth: 1,
          lbbsAnon: 0,
        });
        expect(authNoAnonHtml).toContain(heading);
        expect(authNoAnonHtml).toContain('type="password"');
        expect(authNoAnonHtml).toContain('aria-label="発言島"');
        expect(authNoAnonHtml).toContain('value="public"');
        expect(authNoAnonHtml).not.toContain('value="anon"');
        expect(authNoAnonHtml).toContain('aria-label="削除行番号"');

        // lbbsAuth === 1, lbbsAnon === 1 -> 認証欄・匿名オプション両方表示
        const authWithAnonHtml = renderSubmapBbs(variant, {
          useLbbs: 1,
          lbbsAuth: 1,
          lbbsAnon: 1,
          lbbsSpeaker: 1,
        });
        expect(authWithAnonHtml).toContain('type="password"');
        expect(authWithAnonHtml).toContain('aria-label="発言島"');
        expect(authWithAnonHtml).toContain('value="anon"');

        // M31: lbbsSpeaker === 0 のときは発言者名・リンクを非表示、lbbsSpeaker === 1 で表示
        const renderWithSpeaker = (lbbsSpeaker: number) =>
          renderToStaticMarkup(
            createElement(
              I18nProvider,
              null,
              createElement(
                MemoryRouter,
                null,
                createElement(SubmapBbsSection, {
                  variant,
                  bbs: ["0<発言島A,1<0>5：Tester>Hello submap"],
                  islands: [{ id: 1, name: "発言島A" }],
                  settings: {
                    useLbbs: 1,
                    lbbsAuth: 1,
                    lbbsAnon: 0,
                    lbbsSpeaker,
                  },
                  bbsName: "",
                  bbsMessage: "",
                  bbsPostType: "public",
                  bbsIslandId: "",
                  bbsPassword: "",
                  deleteIdx: 0,
                  bbsStatus: null,
                  onChangeName: () => {},
                  onChangeMessage: () => {},
                  onChangePostType: () => {},
                  onChangeIslandId: () => {},
                  onChangePassword: () => {},
                  onChangeDeleteIdx: () => {},
                  onSubmit: () => {},
                  onDelete: () => {},
                }),
              ),
            ),
          );
        const speakerShownHtml = renderWithSpeaker(1);
        expect(speakerShownHtml).toContain('href="/island/1"');
        expect(speakerShownHtml).toContain("発言島A");

        const speakerHiddenHtml = renderWithSpeaker(0);
        expect(speakerHiddenHtml).not.toContain('href="/island/1"');
        expect(speakerHiddenHtml).not.toContain(">発言島A</a>");
        expect(speakerHiddenHtml).not.toContain("(発言島A)");
        expect(speakerHiddenHtml).toContain("Hello submap");
      }
    });
  });

  describe("MonsterSetupForm (Perl hako-map.cgi:3342 / hako-main.cgi:1428)", () => {
    it("sets maxLength=80 on pet monster image URL input", () => {
      expect(MONSTER_IMAGE_URL_MAX_LENGTH).toBe(80);
      const html = renderToStaticMarkup(
        createElement(MonsterSetupForm, {
          nameLabel: "改名する名前",
          imageLabel: "画像URL",
          submitLabel: "実行",
          petName: "Pochi",
          petImage: "https://example.com/monster.gif",
          onPetNameChange: () => {},
          onPetImageChange: () => {},
          onSubmit: () => {},
        }),
      );
      expect(html).toContain('maxLength="32"');
      expect(html).toContain('maxLength="80"');
      expect(html).not.toContain('maxLength="200"');
    });
  });

  describe("FightViewMain round grouping (Perl hako-map.cgi:3386-3409)", () => {
    it("groups multi-round matchRecords by round and renders round headers", () => {
      const records: TournamentMatchRecord[] = [
        {
          turn: 82,
          phase: "final",
          round: 99,
          winnerId: 1,
          winnerName: "Alpha",
          loserId: 2,
          loserName: "Beta",
          outcome: "win",
        },
        {
          turn: 62,
          phase: "battle",
          round: 1,
          winnerId: 1,
          winnerName: "Alpha",
          loserId: 4,
          loserName: "Delta",
          outcome: "win",
        },
        {
          turn: 62,
          phase: "battle",
          round: 1,
          winnerId: 2,
          winnerName: "Beta",
          loserId: 3,
          loserName: "Gamma",
          outcome: "win",
        },
        {
          turn: 48,
          phase: "qualifying",
          round: 0,
          winnerId: 0,
          winnerName: "",
          loserId: 5,
          loserName: "Epsilon",
          outcome: "lose_out",
        },
      ];

      expect(resolveFightRound({ ...records[0], round: undefined })).toBe(99);
      expect(resolveFightRound({ ...records[3], round: undefined })).toBe(0);
      expect(formatFightRoundLabel(0, true)).toBe("予選落ち");
      expect(formatFightRoundLabel(1, true)).toBe("1回戦");
      expect(formatFightRoundLabel(99, true)).toBe("決勝戦");
      expect(formatFightRoundLabel(0, false)).toBe("Qualifying Out");
      expect(formatFightRoundLabel(2, false)).toBe("Round 2");
      expect(formatFightRoundLabel(99, false)).toBe("Final");

      const groups = groupMatchRecordsByRound(records);
      expect(groups.map((g) => g.round)).toEqual([99, 1, 0]);
      expect(groups[0]?.records).toHaveLength(1);
      expect(groups[1]?.records).toHaveLength(2);
      expect(groups[2]?.records).toHaveLength(1);

      const htmlJa = renderToStaticMarkup(
        createElement(FightViewMatchGroups, {
          matchRecords: records,
          loserMapIds: [2, 3],
          isJa: true,
          formatIslandName: (name) => `${name}島`,
          onSelectLoserMap: () => {},
        }),
      );
      expect(htmlJa).toContain("決勝戦");
      expect(htmlJa).toContain("1回戦");
      expect(htmlJa).toContain("予選落ち");
      expect(htmlJa.indexOf("決勝戦")).toBeLessThan(htmlJa.indexOf("1回戦"));
      expect(htmlJa.indexOf("1回戦")).toBeLessThan(htmlJa.indexOf("予選落ち"));
      expect(htmlJa).toContain("Alpha島");
      expect(htmlJa).toContain("Epsilon島");

      const htmlEn = renderToStaticMarkup(
        createElement(FightViewMatchGroups, {
          matchRecords: records,
          loserMapIds: [],
          isJa: false,
          formatIslandName: (name) => name,
          onSelectLoserMap: () => {},
        }),
      );
      expect(htmlEn).toContain("Final");
      expect(htmlEn).toContain("Round 1");
      expect(htmlEn).toContain("Qualifying Out");
    });

    it("[C23-03] does not append 島 suffix to 不戦勝/沈没 and renders winner/loser population columns", () => {
      const records: TournamentMatchRecord[] = [
        {
          turn: 60,
          phase: "battle",
          round: 1,
          winnerId: 1,
          winnerName: "Alpha",
          loserId: 2,
          loserName: "Beta",
          winnerPop: 1200,
          loserPop: 850,
          outcome: "win",
        },
        {
          turn: 60,
          phase: "battle",
          round: 1,
          winnerId: 3,
          winnerName: "Gamma",
          loserId: -1,
          loserName: "不戦勝",
          winnerPop: 900,
          loserPop: 0,
          outcome: "bye",
        },
        {
          turn: 60,
          phase: "battle",
          round: 1,
          winnerId: 4,
          winnerName: "Delta",
          loserId: -2,
          loserName: "沈没",
          winnerPop: 700,
          loserPop: 0,
          outcome: "opponent_sunk",
        },
      ];

      const htmlJa = renderToStaticMarkup(
        createElement(FightViewMatchGroups, {
          matchRecords: records,
          loserMapIds: [2],
          isJa: true,
          formatIslandName: (name) => `${name}島`,
          onSelectLoserMap: () => {},
        }),
      );
      expect(htmlJa).toContain("勝者人口");
      expect(htmlJa).toContain("敗者人口");
      expect(htmlJa).toContain("120000人");
      expect(htmlJa).toContain("85000人");
      expect(htmlJa).toContain("90000人");
      expect(htmlJa).toContain("－");
      expect(htmlJa).not.toContain("不戦勝島");
      expect(htmlJa).not.toContain("沈没島");
    });
  });
});
