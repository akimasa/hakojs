import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import coms from "../../src/core/coms";
import Hakojima from "../../src/core/Hakojima";
import * as Island from "../../src/core/Island";
import { lands as Lands } from "../../src/core/lands";
import { getSummary } from "../../src/core/queries";
import { en } from "../../src/i18n/locales/en";
import { ja } from "../../src/i18n/locales/ja";
import { CommandListPanel } from "../../src/web/components/CommandListPanel";
import {
  formatSolarWindIndicator,
  IslandHeader,
} from "../../src/web/components/IslandHeader";
import {
  isSpeakerIslandAlive,
  LocalBbs,
  resolveBbsSecretLabelKind,
} from "../../src/web/components/LocalBbs";
import {
  computeNationOccupancy,
  computeTerrainCounts,
  createMapTerrainLabelResolver,
  MapStatsTable,
} from "../../src/web/components/MapStatsTable";
import { I18nProvider } from "../../src/web/i18n/I18nContext";
import type { CommandDefMap, SummarySettings } from "../../src/web/lib/api";
import { getOceanCellMeta } from "../../src/web/lib/submapMeta";
import {
  buildLoginIslandSelectOptions,
  buildNewIslandPayload,
  buildOwnerNavigationTarget,
  buildOwnerProfileLink,
  buildTournamentBanner,
  buildUpdateScheduleTimes,
  computeNextUpdateTime,
  formatCampAlistTsv,
  formatHomeMonthName,
  formatTournamentOpponentLabel,
  getCampPopTrend,
  getHomeTableColumns,
  getPresentIconItems,
  getTournamentMonsterSelectOptions,
  getTournamentOpponentLabel,
  getVprizeIconItems,
  hasPrize11Flag,
  isMonsterTournamentGameMode,
  isTournamentCreateBlocked,
  OWNER_NEW_WINDOW_NAME,
  PRESENT_ICON_FILES,
  persistCreatedIslandSession,
  resolveCommentLabelBadges,
  resolveHomeRankSubText,
  resolveHomeViewMode,
  resolveIslandPossessCount,
  shouldShowDisasterHalfLife,
} from "../../src/web/pages/HomePage";
import {
  buildIslandWelcomeTitleParts,
  getPetGrowthLabel,
  sanitizePetImageUrl,
} from "../../src/web/pages/IslandPage";
import {
  filterUpdatedExchangeOffers,
  formatMonthName,
} from "../../src/web/pages/LoginPage";
import { parseProfileTargetIslandId } from "../../src/web/pages/ProfilesPage";

const memoryStorage = new Map<string, string>();
if (typeof globalThis.localStorage === "undefined") {
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      getItem: (k: string) => memoryStorage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memoryStorage.set(k, v);
      },
      removeItem: (k: string) => {
        memoryStorage.delete(k);
      },
      clear: () => {
        memoryStorage.clear();
      },
    },
    configurable: true,
  });
}

const baseSettings: SummarySettings = {
  ruleset: "qhako",
  gameMode: "normal",
  lastTurn: 0,
  repeatTurn: 0,
  survivalInterval: 6,
  survivalPrize: 0,
  unProtectionTurns: 30,
  unitArea: "00万坪",
  unitFood: "00トン",
  unitMoney: "億円",
  unitPop: "00人",
  unitTime: 3600,
  unitTree: "00本",
  costChangeName: 0,
  baseLevelUp: [20, 60, 120, 200, 250],
  sBaseLevelUp: [50, 200, 250],
  maxIsland: 20,
  hideMoneyMode: 1,
  useLbbs: 1,
  lbbsMax: 10,
  lbbsAuth: 1,
  lbbsAnon: 0,
  lbbsSpeaker: 1,
  allyFlg: 0,
  allyBbs: 0,
  allyDisp: 0,
  topLogTurn: 12,
  disHangen: 0,
  flexTimeSet: 0,
  flexTime: [],
  turnPrizeUnit: 100,
  turnPrizeInterval: 100,
  adminOnlyCreate: false,
  adminMode: 0,
  monsterImage: Array.from({ length: 36 }, (_, i) => `monster${i}.gif`),
  monsterImage2: Array.from({ length: 36 }, (_, i) => `monster${i}b.gif`),
  monsterName: Array.from({ length: 36 }, (_, i) => `怪獣${i}`),
  monsterSpecial: Array.from({ length: 36 }, () => 0),
  monumentImage: ["monument0.gif", "monument1.gif"],
  monumentName: ["モノリス", "平和記念"],
  prize: ["ターン杯", "繁栄賞"],
  islandSize: 16,
  commandMax: 30,
  debug: 0,
  disableBuyCommand: false,
};

function renderWithProviders(node: React.ReactElement): string {
  return renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(I18nProvider, null, node)),
  );
}

describe("qhako parity agent 09 - Group 1 (Dev/Visit/Command/Modal/LocalBbs)", () => {
  it("renders $HcomShipM (ID 82) with target island and direction in CommandListPanel", () => {
    const html = renderWithProviders(
      createElement(CommandListPanel, {
        commands: [{ kind: 82, x: 0, y: 0, arg: 3, target: 2 }],
        commandsMap: coms.coms as unknown as CommandDefMap,
        slotNumber: 1,
        commandsDirty: false,
        getIslandDisplayName: (id: number) =>
          id === 2 ? "テスト島" : "無人島",
        onSelectSlot: () => {},
        onOpenQuantityPopup: () => {},
        onMoveCommand: () => {},
        onDeleteCommandAt: () => {},
        onExecuteAutoCommand: () => {},
      }),
    );
    expect(html).toContain("テスト島");
    expect(html).toContain("(右下)");
  });

  it("renders S怪獣派遣(69) with clamped monster name even for arg=0 and hides coords on manipulateMonster(70/71)", () => {
    const html = renderWithProviders(
      createElement(CommandListPanel, {
        commands: [
          { kind: 69, x: 0, y: 0, arg: 0, target: 2 },
          { kind: 69, x: 0, y: 0, arg: 99, target: 2 },
          { kind: 70, x: 3, y: 4, arg: 2, target: 2 },
          { kind: 71, x: 5, y: 6, arg: 5, target: 2 },
        ],
        commandsMap: coms.coms as unknown as CommandDefMap,
        slotNumber: 1,
        commandsDirty: false,
        getIslandDisplayName: (id: number) =>
          id === 2 ? "＋ テスト島" : "無人島",
        onSelectSlot: () => {},
        onOpenQuantityPopup: () => {},
        onMoveCommand: () => {},
        onDeleteCommandAt: () => {},
        onExecuteAutoCommand: () => {},
      }),
    );
    // Perl hako-map.cgi:2335-2338 S怪獣派遣(69): 怪獣の名前だけを出し、上限超過(99)は最後の怪獣名にする
    expect(html).toContain("(メカいのら)");
    expect(html).toContain(`(${ja.monsters[35]})`);
    // 陣営マーク付きターゲット島名が表示される
    expect(html).toContain("＋ テスト島");
    // 怪獣操作(70/71): ターゲット島名と方向のみ表示し、不要座標 (3,4)/(5,6) を出力しない
    expect(html).toContain("(右)");
    expect(html).toContain("(左)");
    expect(html).not.toContain("(3,4)");
    expect(html).not.toContain("(3, 4)");
    expect(html).not.toContain("(5,6)");
    expect(html).not.toContain("(5, 6)");
  });

  it("renders satControl (ID 134) without bogus satellite launch names and shows numeric arg when > 0", () => {
    const htmlArg0 = renderWithProviders(
      createElement(CommandListPanel, {
        commands: [
          { kind: 134, x: 4, y: 5, arg: 0, target: 0 },
          { kind: 128, x: 2, y: 3, arg: 0, target: 0 },
        ],
        commandsMap: coms.coms as unknown as CommandDefMap,
        slotNumber: 1,
        commandsDirty: false,
        getIslandDisplayName: () => "無人島",
        onSelectSlot: () => {},
        onOpenQuantityPopup: () => {},
        onMoveCommand: () => {},
        onDeleteCommandAt: () => {},
        onExecuteAutoCommand: () => {},
      }),
    );
    expect(htmlArg0).toContain("衛星操作");
    expect(htmlArg0).not.toContain("(気象衛星)");
    expect(htmlArg0).toContain("気象衛星打上");

    const htmlArg3 = renderWithProviders(
      createElement(CommandListPanel, {
        commands: [{ kind: 134, x: 4, y: 5, arg: 3, target: 0 }],
        commandsMap: coms.coms as unknown as CommandDefMap,
        slotNumber: 1,
        commandsDirty: false,
        getIslandDisplayName: () => "無人島",
        onSelectSlot: () => {},
        onOpenQuantityPopup: () => {},
        onMoveCommand: () => {},
        onDeleteCommandAt: () => {},
        onExecuteAutoCommand: () => {},
      }),
    );
    expect(htmlArg3).toContain("衛星操作");
    expect(htmlArg3).toContain("(3)");
    expect(htmlArg3).not.toContain("(軍事衛星)");
  });

  it("appends (Battle Field) to IslandPage welcome heading for Battle Field islands (Perl hako-map.cgi:193-196)", () => {
    const renderText = (
      parts: ReturnType<typeof ja.ui.islandPage.welcomeTitle>,
    ) => parts.map((p) => (typeof p === "string" ? p : p.text)).join("");

    const normalParts = buildIslandWelcomeTitleParts(
      ja.ui.islandPage.welcomeTitle(ja.format.islandName("通常島")),
      { id: 1, isBattleField: false },
    );
    expect(renderText(normalParts)).toBe("「通常島島」へようこそ！！");
    expect(renderText(normalParts)).not.toContain("(Battle Field)");

    const bfByIdParts = buildIslandWelcomeTitleParts(
      ja.ui.islandPage.welcomeTitle(ja.format.islandName("BF1")),
      { id: 91 },
    );
    expect(renderText(bfByIdParts)).toBe(
      "「BF1島」へようこそ！！(Battle Field)",
    );

    const bfByFlagParts = buildIslandWelcomeTitleParts(
      en.ui.islandPage.welcomeTitle(en.format.islandName("BF2")),
      { id: 5, isBattleField: true },
    );
    expect(renderText(bfByFlagParts)).toContain("(Battle Field)");
  });

  it("clamps present(20) and presentAid(98) arg >= 11 to 災害の碑 in CommandListPanel", () => {
    const html = renderWithProviders(
      createElement(CommandListPanel, {
        commands: [
          { kind: 20, x: 1, y: 2, arg: 10, target: 0 },
          { kind: 20, x: 1, y: 2, arg: 11, target: 0 },
          { kind: 20, x: 1, y: 2, arg: 12, target: 0 },
          { kind: 98, x: 0, y: 0, arg: 99, target: 2 },
          { kind: 20, x: 1, y: 2, arg: -1, target: 0 },
        ],
        commandsMap: coms.coms as unknown as CommandDefMap,
        slotNumber: 1,
        commandsDirty: false,
        getIslandDisplayName: (id: number) =>
          id === 2 ? "テスト島" : "無人島",
        onSelectSlot: () => {},
        onOpenQuantityPopup: () => {},
        onMoveCommand: () => {},
        onDeleteCommandAt: () => {},
        onExecuteAutoCommand: () => {},
      }),
    );
    expect(html).toContain("(怪獣記念碑)");
    expect(html).toContain("(災害の碑)");
    expect(html).toContain("(公園)");
    const disasterMatches = html.match(/\(災害の碑\)/g) ?? [];
    expect(disasterMatches).toHaveLength(3);
  });

  it("displays (0) for shipbuild (ID 80) when arg === 0 in CommandListPanel", () => {
    const html = renderWithProviders(
      createElement(CommandListPanel, {
        commands: [
          { kind: 80, x: 4, y: 5, arg: 0, target: 0 },
          { kind: 80, x: 4, y: 5, arg: 3, target: 0 },
        ],
        commandsMap: coms.coms as unknown as CommandDefMap,
        slotNumber: 1,
        commandsDirty: false,
        getIslandDisplayName: () => "無人島",
        onSelectSlot: () => {},
        onOpenQuantityPopup: () => {},
        onMoveCommand: () => {},
        onDeleteCommandAt: () => {},
        onExecuteAutoCommand: () => {},
      }),
    );
    expect(html).toContain("造船");
    expect(html).toContain("(0)");
    expect(html).toContain("(3)");
  });

  it("renders Battle Field simplified header and notice in IslandHeader", () => {
    const html = renderWithProviders(
      createElement(IslandHeader, {
        island: {
          id: 91,
          name: "BF1",
          isBattleField: true,
          pop: 0,
          money: 0,
          food: 0,
          area: 0,
          farm: 0,
          factory: 0,
          mountain: 0,
          weather: 1235,
        },
        settings: baseSettings,
      }),
    );
    expect(html).toContain("Battle Field");
    expect(html).toContain("湿度");
    expect(html).toContain("91");
  });

  it("shows ally mark in IslandHeader only when allyFlg > 0", () => {
    const island = {
      id: 1,
      name: "自島",
      ally: 1,
      pop: 100,
      money: 1000,
      food: 1000,
      area: 50,
      farm: 10,
      factory: 10,
      mountain: 5,
    };
    const disabledHtml = renderWithProviders(
      createElement(IslandHeader, {
        island,
        settings: {
          ...baseSettings,
          allyFlg: 0,
        } as SummarySettings,
      }),
    );
    expect(disabledHtml).not.toContain("同盟軍");

    const enabledHtml = renderWithProviders(
      createElement(IslandHeader, {
        island,
        settings: {
          ...baseSettings,
          allyFlg: 1,
        } as SummarySettings,
      }),
    );
    expect(enabledHtml).toContain("＋");
    expect(enabledHtml).toContain("同盟軍");
  });

  it("reflects lbbsAuth and lbbsAnon settings in LocalBbs", () => {
    const noAuthHtml = renderWithProviders(
      createElement(LocalBbs, {
        islandId: 1,
        islandName: "テスト",
        bbs: [],
        settings: {
          ...baseSettings,
          lbbsAuth: 0,
          lbbsAnon: 0,
        },
        mode: "tourist",
        onUpdateBbs: () => {},
      }),
    );
    expect(noAuthHtml).not.toContain("自島:");
    expect(noAuthHtml).not.toContain("観光客");

    const authNoAnonHtml = renderWithProviders(
      createElement(LocalBbs, {
        islandId: 1,
        islandName: "テスト",
        bbs: [],
        settings: {
          ...baseSettings,
          lbbsAuth: 1,
          lbbsAnon: 0,
        },
        mode: "tourist",
        onUpdateBbs: () => {},
      }),
    );
    expect(authNoAnonHtml).toContain("自島:");
    expect(authNoAnonHtml).not.toContain("観光客");

    const authWithAnonHtml = renderWithProviders(
      createElement(LocalBbs, {
        islandId: 1,
        islandName: "テスト",
        bbs: [],
        settings: {
          ...baseSettings,
          lbbsAuth: 1,
          lbbsAnon: 1,
        },
        mode: "tourist",
        onUpdateBbs: () => {},
      }),
    );
    expect(authWithAnonHtml).toContain("観光客");
  });

  it("M36: persistCreatedIslandSession overwrites islandid, owner_island_id, and password for newly created island", () => {
    memoryStorage.set("islandid", "1");
    memoryStorage.set("owner_island_id", "1");
    memoryStorage.set("password", "old-pw");

    persistCreatedIslandSession(2, "new-pw");

    expect(memoryStorage.get("islandid")).toBe("2");
    expect(memoryStorage.get("owner_island_id")).toBe("2");
    expect(memoryStorage.get("password")).toBe("new-pw");
  });

  it("M34: resolveHomeRankSubText renders prevRank rather than rankPoint in qhako ruleset", () => {
    expect(
      resolveHomeRankSubText("qhako", { prevRank: 4, rankPoint: 999 }),
    ).toBe("(4)");
    expect(resolveHomeRankSubText("qhako", { rankPoint: 999 })).toBeNull();
    expect(
      resolveHomeRankSubText("classic", { prevRank: 4, rankPoint: 999 }),
    ).toBeNull();
  });

  it("computes pet growth stage labels and filters infoExchange2 by rtime <= cmdtime", () => {
    expect(getPetGrowthLabel({ atk: 2, def: 2, spd: 2, stage: 0 }, true)).toBe(
      "幼年",
    );
    expect(getPetGrowthLabel({ atk: 5, def: 5, spd: 5, stage: 1 }, true)).toBe(
      "壮年",
    );
    expect(
      getPetGrowthLabel({ atk: 10, def: 10, spd: 10, stage: 2 }, true),
    ).toBe("老年");

    const offers = [
      {
        id: 1,
        sellerId: 1,
        sellResource: "food",
        sellAmount: 100,
        wantResource: "money",
        wantAmount: 500,
        bidderId: 0,
        bidAmount: 0,
        rtime: 1000,
      },
      {
        id: 2,
        sellerId: 2,
        sellResource: "ore",
        sellAmount: 20,
        wantResource: "money",
        wantAmount: 200,
        bidderId: 3,
        bidAmount: 200,
        rtime: 2000,
      },
      {
        id: 3,
        sellerId: -99999,
        sellResource: "oil",
        sellAmount: 10,
        wantResource: "money",
        wantAmount: 100,
        bidderId: 0,
        bidAmount: 0,
        rtime: 3000,
      },
    ];
    const filtered = filterUpdatedExchangeOffers(offers, 1500);
    expect(filtered.map((o) => o.id)).toEqual([2]);
  });

  it("formats Japanese traditional month names for development header", () => {
    expect(formatMonthName(0, true)).toBe("睦月");
    expect(formatMonthName(11, true)).toBe("師走");
    expect(formatMonthName(12, true)).toBe("睦月");
  });
});

describe("qhako parity agent 09 - Group 2 (HomePage)", () => {
  it("formats Japanese traditional month names and disaster half-life condition", () => {
    expect(formatHomeMonthName(0, true)).toBe("睦月");
    expect(formatHomeMonthName(5, true)).toBe("水無月");
    expect(formatHomeMonthName(11, true)).toBe("師走");
    expect(formatHomeMonthName(0, false)).toBe("Jan");

    // disHangen === 2 only, even 100-turn blocks (0..99, 200..299)
    expect(shouldShowDisasterHalfLife(50, 0)).toBe(false);
    expect(shouldShowDisasterHalfLife(50, 1)).toBe(false);
    expect(shouldShowDisasterHalfLife(50, 2)).toBe(true);
    expect(shouldShowDisasterHalfLife(150, 2)).toBe(false);
    expect(shouldShowDisasterHalfLife(250, 2)).toBe(true);
  });

  it("computes camp population trend arrows (↑/↓/→) with 20T hiding and builds alist TSV with 万トン weapon unit", () => {
    expect(getCampPopTrend(1000, 1200, 19)).toBe("↑");
    expect(getCampPopTrend(1200, 1000, 19)).toBe("↓");
    expect(getCampPopTrend(1000, 1050, 19)).toBe("→");
    // Perl $HturnPrizeVarious = 20: 20T周期では非表示
    expect(getCampPopTrend(1000, 1200, 20)).toBe("");
    expect(getCampPopTrend(1000, 1200, 40)).toBe("");

    // alist TSV の兵器単位が 万トン であること (Perl hako-top.cgi:900)
    const tsv = formatCampAlistTsv(
      1,
      [
        {
          id: 1,
          name: "兵器テスト",
          ally: 1,
          pop: 500,
          money: { kind: "exact", value: 1000 },
          food: 2000,
          weapon: 350,
          isBattleField: false,
        } as unknown as Parameters<typeof formatCampAlistTsv>[1][number],
      ],
      ja,
    );
    expect(tsv).toContain("350万トン");
    expect(tsv).not.toContain("350発");
  });

  it("builds flexTime / TOURNAMENTTIME update schedule with next update highlighted", () => {
    const baseMs = Date.UTC(2026, 11, 7, 0, 0, 0);
    const schedule = buildUpdateScheduleTimes(baseMs, [6, 6, 6, 6], 1);
    expect(schedule).toHaveLength(4);
    expect(schedule.filter((s) => s.isNext)).toHaveLength(1);

    // トーナメント戦闘フェーズ @HtmTime3 = [8, 0, 8, 0, 8, 0] + turnCount=2
    const tmSchedule = buildUpdateScheduleTimes(baseMs, [8, 0, 8, 0, 8, 0], 2);
    expect(tmSchedule).toHaveLength(6);
    expect(tmSchedule.filter((s) => s.isNext)).toHaveLength(1);
  });

  it("renders missileK/missileA as classified in IslandHeader for tourist when hideMoneyMode !== 1, and exact values for owner or hideMoneyMode === 1 (Perl hako-map.cgi:753-770)", () => {
    const touristHtml = renderWithProviders(
      createElement(IslandHeader, {
        island: {
          id: 1,
          name: "SecretIsl",
          pop: 100,
          money: { kind: "approx", value: 1000 },
          food: 500,
          area: 20,
          farm: 10,
          factory: 5,
          mountain: 3,
          weather: 1114,
          missileK: undefined,
          missileA: undefined,
        },
        settings: { ...baseSettings, hideMoneyMode: 2 },
      }),
    );
    expect(touristHtml).toContain("機密");
    expect(touristHtml).not.toContain("軍事力</td>");

    const ownerHtml = renderWithProviders(
      createElement(IslandHeader, {
        island: {
          id: 1,
          name: "SecretIsl",
          pop: 100,
          money: 5000,
          food: 500,
          area: 20,
          farm: 10,
          factory: 5,
          mountain: 3,
          weather: 1114,
          missileK: 12,
          missileA: 7,
        },
        settings: { ...baseSettings, hideMoneyMode: 2 },
      }),
    );
    expect(ownerHtml).toContain("<td>12</td>");
    expect(ownerHtml).toContain("<td>7</td>");

    const publicMode1Html = renderWithProviders(
      createElement(IslandHeader, {
        island: {
          id: 1,
          name: "SecretIsl",
          pop: 100,
          money: { kind: "exact", value: 5000 },
          food: 500,
          area: 20,
          farm: 10,
          factory: 5,
          mountain: 3,
          weather: 1114,
          missileK: 12,
          missileA: 7,
        },
        settings: { ...baseSettings, hideMoneyMode: 1 },
      }),
    );
    expect(publicMode1Html).toContain("<td>12</td>");
    expect(publicMode1Html).toContain("<td>7</td>");
  });

  it("matches Perl hako-map.cgi islandInfo 7-category layout, units (万バレル/万トン), separate factory/port, and yousyoku calculations", () => {
    const html = renderWithProviders(
      createElement(IslandHeader, {
        island: {
          id: 1,
          name: "PerlParity",
          rank: 2,
          zyuni: 15,
          turnsu: 10,
          pop: 120,
          money: 5000,
          food: 800,
          area: 30,
          farm: 10,
          yousyoku: 50,
          factory: 8,
          port: 4,
          mountain: 6,
          tower: 3,
          ore: 12,
          oil: 25,
          weapon: 7,
          weather: 1235,
          missileK: 9,
          missileA: 3,
          allex: 42,
          spacePop: 0,
        },
        settings: baseSettings,
      }),
    );
    // 7カテゴリ見出し
    for (const heading of [
      "成績",
      "天候",
      "資産",
      "一次産業",
      "二次産業",
      "三次産業",
      "軍事力",
    ]) {
      expect(html).toContain(`<th colSpan="2">${heading}</th>`);
    }
    // 工場(8000人)と港(4000人)が合算されず別表示
    expect(html).toContain('<th class="sub-label">工場</th><td>8000人</td>');
    expect(html).toContain('<th class="sub-label">港</th><td>4000人</td>');
    // 養殖場規模(5000匹)・食料最大生産(10*10+50=150 -> 15000トン)・総職数(int((8+4+6+3+10+50/10)*10)=360 -> 36000人)
    expect(html).toContain(
      '<th class="sub-label">養殖場規模</th><td>5000匹</td>',
    );
    expect(html).toContain(
      '<th class="sub-label">食料最大生産</th><td>15000トン</td>',
    );
    expect(html).toContain('<th class="sub-label">総職数</th><td>36000人</td>');
    // 単位: 原油=万バレル, 兵器量=万トン
    expect(html).toContain(
      '<th class="sub-label">原油</th><td>25万バレル</td>',
    );
    expect(html).toContain('<th class="sub-label">兵器量</th><td>7万トン</td>');
    // 宇宙民が0のときは全角スペース
    expect(html).toContain('<th class="sub-label">宇宙民</th><td>\u3000</td>');
  });
});

describe("qhako parity: pet monster growth stage (skl) and imageUrl sanitization", () => {
  it("computes pet growth stage strictly from atk + def + spd + skl (< 12 / < 25 / >= 25) even when stage is 0", () => {
    expect(
      getPetGrowthLabel({ atk: 2, def: 3, spd: 3, skl: 3, stage: 0 }, true),
    ).toBe("幼年");
    expect(
      getPetGrowthLabel({ atk: 2, def: 3, spd: 3, skl: 3, stage: 0 }, false),
    ).toBe("Young");
    // 合計 12 (stage=0 のままでも壮年)
    expect(
      getPetGrowthLabel({ atk: 3, def: 3, spd: 3, skl: 3, stage: 0 }, true),
    ).toBe("壮年");
    expect(
      getPetGrowthLabel({ atk: 6, def: 6, spd: 6, skl: 6, stage: 0 }, false),
    ).toBe("Adult");
    // 合計 25 (stage=0 のままでも老年)
    expect(
      getPetGrowthLabel({ atk: 6, def: 6, spd: 6, skl: 7, stage: 0 }, true),
    ).toBe("老年");
    expect(
      getPetGrowthLabel({ atk: 6, def: 6, spd: 6, skl: 7, stage: 0 }, false),
    ).toBe("Elder");
  });

  it("sanitizes pet imageUrl by enforcing the http:// scheme, stripping control chars, and capping length", () => {
    expect(sanitizePetImageUrl("http://example.com/monster.png")).toBe(
      "http://example.com/monster.png",
    );
    expect(sanitizePetImageUrl("  http://example.com/m.png\r\n\u0000  ")).toBe(
      "http://example.com/m.png",
    );
    // Perl hako-map.cgi:3213 (substr eq 'http://'): https:// と大文字は使わない
    expect(sanitizePetImageUrl("https://example.com/monster.png")).toBe("");
    expect(sanitizePetImageUrl("HTTP://example.com/m.gif?v=1")).toBe("");
    // 危険なスキームや相対パスは空文字にサニタイズ
    expect(sanitizePetImageUrl("javascript:alert(1)")).toBe("");
    expect(sanitizePetImageUrl("java\u0000script:alert(1)")).toBe("");
    expect(
      sanitizePetImageUrl("data:image/svg+xml,<svg onload=alert(1)>"),
    ).toBe("");
    expect(sanitizePetImageUrl("/img/monster0.gif")).toBe("");
    expect(sanitizePetImageUrl("http://")).toBe("");
    // 長さ制限 (200文字)
    const longUrl = `http://example.com/${"a".repeat(250)}`;
    expect(sanitizePetImageUrl(longUrl)).toHaveLength(200);
  });
});

describe("qhako 5.54 parity (IslandHeader new-island rank/admin military, Ocean sea nation tooltip, MapStatsTable fog & occupancy)", () => {
  it("renders '-' for new island (turnsu=0, pop=10), shows rank(zyuni/prevRank) instead of rankPoint, and reveals server missileK/missileA for admin tourist", () => {
    const newIslHtml = renderWithProviders(
      createElement(IslandHeader, {
        island: {
          id: 5,
          name: "NewIsl",
          rank: 5,
          zyuni: 0,
          rankPoint: 99,
          turnsu: 0,
          pop: 10,
          money: null,
          food: 100,
          area: 10,
          farm: 0,
          factory: 0,
          mountain: 0,
          weather: 1114,
        },
        settings: { ...baseSettings, hideMoneyMode: 0 },
      }),
    );
    expect(newIslHtml).toContain("<td>-(0)</td>");
    expect(newIslHtml).not.toContain("<td>-(99)</td>");

    const adminVisitHtml = renderWithProviders(
      createElement(IslandHeader, {
        island: {
          id: 2,
          name: "TargetIsl",
          rank: 3,
          zyuni: 7,
          rankPoint: 120,
          turnsu: 25,
          pop: 3000,
          money: { kind: "exact", value: 5000 },
          food: 2000,
          area: 50,
          farm: 20,
          factory: 10,
          mountain: 5,
          weather: 1114,
          missileK: 7,
          missileA: 4,
          militaryPower: 99,
        },
        settings: { ...baseSettings, hideMoneyMode: 0 },
      }),
    );
    expect(adminVisitHtml).toContain("<td>3(7)</td>");
    expect(adminVisitHtml).not.toContain("<td>3(120)</td>");
    expect(adminVisitHtml).toContain("<td>7</td>");
    expect(adminVisitHtml).toContain("<td>4</td>");

    const prevRankFallbackHtml = renderWithProviders(
      createElement(IslandHeader, {
        island: {
          id: 3,
          name: "PrevRankIsl",
          rank: 2,
          prevRank: 5,
          rankPoint: 999,
          turnsu: 12,
          pop: 1500,
          money: null,
          food: 500,
          area: 30,
          farm: 10,
          factory: 5,
          mountain: 2,
          weather: 1114,
        },
        settings: { ...baseSettings, hideMoneyMode: 0 },
      }),
    );
    expect(prevRankFallbackHtml).toContain("<td>2(5)</td>");
    expect(prevRankFallbackHtml).not.toContain("<td>2(999)</td>");
  });

  it("computes fallback missileK in IslandHeader using war-mode baseLevelUp/sBaseLevelUp", () => {
    const warSettings = {
      ...baseSettings,
      gameMode: "war" as const,
      baseLevelUp: [10, 30, 50, 70, 100, 150, 200, 250],
      sBaseLevelUp: [20, 60, 120, 200, 250],
    };
    const html = renderWithProviders(
      createElement(IslandHeader, {
        island: {
          id: 1,
          name: "WarIsl",
          rank: 1,
          rankPoint: 10,
          turnsu: 5,
          pop: 500,
          money: 1000,
          food: 500,
          area: 20,
          farm: 5,
          factory: 5,
          mountain: 2,
          weather: 1114,
          lands: [
            [
              { kind: Lands.Base, value: 250 },
              { kind: Lands.Sbase, value: 250 },
            ],
          ],
        },
        settings: warSettings,
      }),
    );
    // 戦争モード: Base(250)=Lv9 + Sbase(250)=Lv6 => 15
    expect(html).toContain("<td>15</td>");
  });

  it("shows solar wind indicator in owner IslandHeader when solarWindActive is true (Perl hako-map.cgi:2076)", () => {
    expect(formatSolarWindIndicator(true, true)).toBe("(太陽風発生中)");
    expect(formatSolarWindIndicator(true, false)).toBe("(Solar Wind Active)");
    expect(formatSolarWindIndicator(false, true)).toBeNull();

    const baseIsland = {
      id: 1,
      name: "太陽風テスト島",
      pop: 500,
      money: 1000,
      food: 500,
      area: 20,
      farm: 5,
      factory: 5,
      mountain: 2,
      weather: 1114,
    };
    const activeHtml = renderWithProviders(
      createElement(IslandHeader, {
        island: { ...baseIsland, solarWindActive: true },
        settings: baseSettings,
      }),
    );
    expect(activeHtml).toContain("太陽風発生中");

    const inactiveHtml = renderWithProviders(
      createElement(IslandHeader, {
        island: { ...baseIsland, solarWindActive: false },
        settings: baseSettings,
      }),
    );
    expect(inactiveHtml).not.toContain("太陽風発生中");

    const touristHtml = renderWithProviders(
      createElement(IslandHeader, {
        island: { ...baseIsland, money: null, solarWindActive: true },
        settings: baseSettings,
      }),
    );
    expect(touristHtml).not.toContain("太陽風発生中");
  });

  it("shows 海(島名) / 海(所属不明) for ocean Sea cells with nation > 0", () => {
    const nameMap = new Map<number, string>([[2, "テスト"]]);
    expect(
      getOceanCellMeta({ kind: Lands.Sea, value: 0, nation: 0 }, nameMap, ja)
        .alt,
    ).toBe("海");
    expect(
      getOceanCellMeta({ kind: Lands.Sea, value: 0, nation: 2 }, nameMap, ja)
        .alt,
    ).toBe("海(テスト島)");
    expect(
      getOceanCellMeta({ kind: Lands.Sea, value: 0, nation: 99 }, nameMap, ja)
        .alt,
    ).toBe("海(所属不明)");
  });

  it("counts fog tiles as 濃霧 (not 平地) and renders Perl tempMapTotal island occupancy table", () => {
    const grid = [
      [
        { kind: Lands.Plains, value: 0, fog: true, nation: 0 },
        { kind: Lands.Plains, value: 0, fog: true, nation: 0 },
      ],
      [
        { kind: Lands.Plains, value: 0, nation: 2 },
        { kind: Lands.Town, value: 50, nation: 99 },
      ],
    ];
    const nameMap = new Map<number, string>([[2, "青空"]]);

    const terrains = computeTerrainCounts(grid, (cell) =>
      cell.fog ? "濃霧" : ja.lands.name(cell.kind, cell.value),
    );
    expect(terrains.find((t) => t.label === "濃霧")?.count).toBe(2);
    expect(terrains.find((t) => t.label === "平地")?.count).toBe(1);

    const occupancy = computeNationOccupancy(grid, nameMap, {
      isJa: true,
      formatIslandName: ja.format.islandName,
    });
    expect(occupancy).toEqual([
      { nationId: 0, label: "自島", count: 2, percent: 50 },
      { nationId: 2, label: "青空島", count: 1, percent: 25 },
      { nationId: 99, label: "不明", count: 1, percent: 25 },
    ]);

    const html = renderWithProviders(
      createElement(MapStatsTable, {
        grid,
        islandNameMap: nameMap,
        resolveTerrainLabel: (cell) =>
          cell.fog ? "濃霧" : ja.lands.name(cell.kind, cell.value),
      }),
    );
    expect(html).toContain("濃霧");
    expect(html).toContain("島占有数表");
    expect(html).toContain("自島");
    expect(html).toContain("青空島");
    expect(html).toContain("不明");
    expect(html).toContain("50%");
    expect(html).toContain("25%");
  });
});

describe("qhako parity: HomePage simple/detail columns alignment (hako-top.cgi)", () => {
  it("shows ocean/weather/protection/monsters/warExp/opponent in qhako simple mode and moves farm/factory/comm/mountain to detail mode", () => {
    const simpleNormal = getHomeTableColumns({
      isQhako: true,
      isDetail: false,
      showMoneyCol: true,
      isWar: false,
      isTournament: false,
    });
    expect(simpleNormal).toEqual([
      "ocean",
      "weather",
      "pop",
      "area",
      "money",
      "food",
      "protection",
      "monsters",
    ]);
    expect(simpleNormal).not.toContain("farm");
    expect(simpleNormal).not.toContain("factory");
    expect(simpleNormal).not.toContain("comm");
    expect(simpleNormal).not.toContain("mountain");

    const simpleWarTourney = getHomeTableColumns({
      isQhako: true,
      isDetail: false,
      showMoneyCol: false,
      isWar: true,
      isTournament: true,
    });
    expect(simpleWarTourney).toContain("opponent");
    expect(simpleWarTourney).toContain("warExp");
    expect(simpleWarTourney).not.toContain("money");

    const detailCols = getHomeTableColumns({
      isQhako: true,
      isDetail: true,
      showMoneyCol: true,
      isWar: false,
      isTournament: false,
    });
    expect(simpleNormal).not.toContain("vprizes");
    expect(simpleNormal).not.toContain("presents");
    expect(detailCols).toContain("farm");
    expect(detailCols).toContain("factory");
    expect(detailCols).toContain("comm");
    expect(detailCols).toContain("mountain");
    expect(detailCols).toContain("vprizes");
    expect(detailCols).toContain("presents");
    expect(detailCols).toContain("owner");
    expect(detailCols).toContain("wlPoints");
    expect(detailCols).toContain("possess");
    // Perl hako-top.cgi:329-337 順序: mountain -> vprizes -> presents
    expect(detailCols.indexOf("vprizes")).toBe(
      detailCols.indexOf("mountain") + 1,
    );
    expect(detailCols.indexOf("presents")).toBe(
      detailCols.indexOf("vprizes") + 1,
    );
  });

  it("maps all 12 present slots to Perl hako-top.cgi:472-483 individual icons with count tooltips", () => {
    expect(PRESENT_ICON_FILES).toEqual([
      "land30.gif",
      "land27.gif",
      "land32.gif",
      "land29.gif",
      "land28.gif",
      "land31.gif",
      "land33.gif",
      "land39.gif",
      "land38.gif",
      "land40.gif",
      "monumentM.gif",
      "monumentP.gif",
    ]);

    const allPresents = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const items = getPresentIconItems(
      allPresents,
      ja.ui.loginPage.presentNames,
    );
    expect(items).toHaveLength(12);
    expect(items.map((item) => item.icon)).toEqual([...PRESENT_ICON_FILES]);
    expect(items[0]).toEqual({
      index: 0,
      icon: "land30.gif",
      count: 1,
      alt: "公園 ×1",
      title: "公園 ×1",
    });
    expect(items[10]).toEqual({
      index: 10,
      icon: "monumentM.gif",
      count: 11,
      alt: "怪獣記念碑 ×11",
      title: "怪獣記念碑 ×11",
    });
    expect(items[11]).toEqual({
      index: 11,
      icon: "monumentP.gif",
      count: 12,
      alt: "災害の碑 ×12",
      title: "災害の碑 ×12",
    });

    // 所持数0のスロットは除外され、名称省略時は所持数のみになる
    const sparse = getPresentIconItems([0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2]);
    expect(sparse).toEqual([
      { index: 1, icon: "land27.gif", count: 3, alt: "3", title: "3" },
      { index: 11, icon: "monumentP.gif", count: 2, alt: "2", title: "2" },
    ]);
    expect(getPresentIconItems(undefined)).toEqual([]);
  });

  it("maps department prizes (Vprize1..14.gif) with localized names and counts", () => {
    const vprizes = Array(14).fill(0);
    vprizes[0] = 1;
    vprizes[13] = 3;
    const jaItems = getVprizeIconItems(vprizes, true);
    expect(jaItems).toEqual([
      {
        index: 0,
        icon: "Vprize1.gif",
        count: 1,
        name: "農業王",
        title: "農業王",
      },
      {
        index: 13,
        icon: "Vprize14.gif",
        count: 3,
        name: "園芸王",
        title: "園芸王 ×3",
      },
    ]);
    const enItems = getVprizeIconItems(vprizes, false);
    expect(enItems[0].name).toBe("Agriculture King");
    expect(enItems[1].title).toBe("Gardening King ×3");
  });
});

describe("qhako parity: HomePage TOURNAMENTMONS guardian monster select (hako-top.cgi:638-645, 683)", () => {
  it("enables guardian monster selection only in tournament_monster mode", () => {
    expect(isMonsterTournamentGameMode("tournament_monster")).toBe(true);
    expect(isMonsterTournamentGameMode("tournament")).toBe(false);
    expect(isMonsterTournamentGameMode("normal")).toBe(false);
    expect(isMonsterTournamentGameMode("war")).toBe(false);
    expect(isMonsterTournamentGameMode(undefined)).toBe(false);
  });

  it("builds monster select options for IDs 1..35 excluding ID 0 with localized labels", () => {
    const monsterNames = Array.from({ length: 36 }, (_, i) => `怪獣${i}`);
    const jaOpts = getTournamentMonsterSelectOptions(monsterNames, ja.monsters);
    expect(jaOpts).toHaveLength(35);
    expect(jaOpts[0]).toEqual({ id: 1, name: "いのら" });
    expect(jaOpts[34]).toEqual({ id: 35, name: "宇宙怪獣(青)" });
    expect(jaOpts.some((o) => o.id === 0)).toBe(false);

    const enOpts = getTournamentMonsterSelectOptions(monsterNames, en.monsters);
    expect(enOpts).toHaveLength(35);
    expect(enOpts[0]).toEqual({ id: 1, name: "Inora" });
    expect(enOpts[34]).toEqual({ id: 35, name: "Space Monster (Blue)" });

    expect(ja.ui.home.newIslandTournamentMonsterPrompt).toBe(
      "守護怪獣(怪獣バトル)は？",
    );
    expect(en.ui.home.newIslandTournamentMonsterPrompt).toBe(
      "Guardian Monster (Monster Battle)",
    );
  });

  it("attaches tournamentMonsterId to POST /api/island/new payload only in tournament_monster mode", () => {
    const payloadMons = buildNewIslandPayload({
      name: "MonsterIsle",
      ownerName: " Owner ",
      password: "pw",
      password2: "pw",
      isMonsterTournament: true,
      tournamentMonsterId: "17",
    });
    expect(payloadMons).toEqual({
      name: "MonsterIsle",
      ownerName: "Owner",
      password: "pw",
      password2: "pw",
      tournamentMonsterId: 17,
    });

    const payloadFallback = buildNewIslandPayload({
      name: "MonsterIsle",
      ownerName: "",
      password: "pw",
      password2: "pw",
      isMonsterTournament: true,
      tournamentMonsterId: "999",
    });
    expect(payloadFallback.tournamentMonsterId).toBe(1);

    const payloadNormal = buildNewIslandPayload({
      name: "NormalIsle",
      ownerName: "",
      password: "pw",
      password2: "pw",
      isMonsterTournament: false,
      tournamentMonsterId: "17",
    });
    expect(payloadNormal).toEqual({
      name: "NormalIsle",
      ownerName: undefined,
      password: "pw",
      password2: "pw",
    });
    expect("tournamentMonsterId" in payloadNormal).toBe(false);
  });
});

describe("LocalBbs parity w5_01: vanished speaker link & ally secret label", () => {
  it("renders speaker link only when speakerIslandId exists in current islands", () => {
    const aliveSet = new Set([1, 2]);
    expect(isSpeakerIslandAlive(2, aliveSet)).toBe(true);
    expect(isSpeakerIslandAlive(99, aliveSet)).toBe(false);
    expect(isSpeakerIslandAlive(0, aliveSet)).toBe(false);

    const bbs = [
      // 保存される発言者名に「島」は付かず、表示のときに付ける (Perl hako-map.cgi:572)
      "0<生存,2<0>10：発言者A>こんにちは",
      "0<消滅,99<0>9：発言者B>さようなら",
    ];
    const islandNames = [
      { id: 1, name: "自島" },
      { id: 2, name: "生存島" },
    ];

    const touristHtml = renderWithProviders(
      createElement(LocalBbs, {
        islandId: 1,
        islandName: "自島",
        bbs,
        settings: baseSettings,
        mode: "tourist",
        islandNames,
        onUpdateBbs: () => {},
      }),
    );
    expect(touristHtml).toContain('href="/island/2"');
    expect(touristHtml).toContain(">生存島</a>");
    expect(touristHtml).not.toContain('href="/island/99"');
    expect(touristHtml).toContain("(消滅島)");

    const ownerHtml = renderWithProviders(
      createElement(LocalBbs, {
        islandId: 1,
        islandName: "自島",
        bbs,
        settings: baseSettings,
        mode: "owner",
        islandNames,
        onUpdateBbs: () => {},
      }),
    );
    expect(ownerHtml).toContain('href="/island/2"');
    expect(ownerHtml).not.toContain('href="/island/99"');
    expect(ownerHtml).toContain("(消滅島)");

    // M31: settings.lbbsSpeaker === 0 のときは観光者・島主ともに発言者名とリンクを非表示
    const hiddenSpeakerSettings: SummarySettings = {
      ...baseSettings,
      lbbsSpeaker: 0,
    };
    const hiddenTouristHtml = renderWithProviders(
      createElement(LocalBbs, {
        islandId: 1,
        islandName: "自島",
        bbs,
        settings: hiddenSpeakerSettings,
        mode: "tourist",
        islandNames,
        onUpdateBbs: () => {},
      }),
    );
    expect(hiddenTouristHtml).not.toContain('href="/island/2"');
    expect(hiddenTouristHtml).not.toContain(">生存島</a>");
    expect(hiddenTouristHtml).not.toContain("(生存島)");
    expect(hiddenTouristHtml).not.toContain("(消滅島)");
    expect(hiddenTouristHtml).toContain("こんにちは");

    const hiddenOwnerHtml = renderWithProviders(
      createElement(LocalBbs, {
        islandId: 1,
        islandName: "自島",
        bbs,
        settings: hiddenSpeakerSettings,
        mode: "owner",
        islandNames,
        onUpdateBbs: () => {},
      }),
    );
    expect(hiddenOwnerHtml).not.toContain('href="/island/2"');
    expect(hiddenOwnerHtml).not.toContain(">生存島</a>");
    expect(hiddenOwnerHtml).not.toContain("(生存島)");
    expect(hiddenOwnerHtml).not.toContain("(消滅島)");
  });

  it("displays (陣) label when an ally member views a secret post via allyBbs", () => {
    const secretEntry = {
      postType: "secret" as const,
      masked: false,
      speakerIslandId: 2,
    };
    // 同陣営の第三者 (ownerでも投稿者本人でもない) -> ally_secret ((陣))
    expect(
      resolveBbsSecretLabelKind(secretEntry, {
        mode: "tourist",
        islandId: 1,
        viewerIslandId: 3,
        allyBbs: 1,
      }),
    ).toBe("ally_secret");
    // オーナー (owner モード / 自島認証観光) -> secret ((秘))
    expect(
      resolveBbsSecretLabelKind(secretEntry, {
        mode: "owner",
        islandId: 1,
        allyBbs: 1,
      }),
    ).toBe("secret");
    expect(
      resolveBbsSecretLabelKind(secretEntry, {
        mode: "tourist",
        islandId: 1,
        viewerIslandId: 1,
        allyBbs: 1,
      }),
    ).toBe("secret");
    // 投稿者本人 -> secret ((秘))
    expect(
      resolveBbsSecretLabelKind(secretEntry, {
        mode: "tourist",
        islandId: 1,
        viewerIslandId: 2,
        allyBbs: 1,
      }),
    ).toBe("secret");
    // allyBbs=0 明示時は secret のまま
    expect(
      resolveBbsSecretLabelKind(secretEntry, {
        mode: "tourist",
        islandId: 1,
        viewerIslandId: 3,
        allyBbs: 0,
      }),
    ).toBe("secret");
    // allyBbs 未指定 (undefined) でも安全側 (secret) へ倒れる
    expect(
      resolveBbsSecretLabelKind(secretEntry, {
        mode: "tourist",
        islandId: 1,
        viewerIslandId: 3,
      }),
    ).toBe("secret");

    const bbs = ["1<投稿島,2<0>12：投稿者>同盟連絡です"];
    const islandNames = [
      { id: 1, name: "自島" },
      { id: 2, name: "投稿島" },
      { id: 3, name: "同盟島" },
    ];
    const allySettings: SummarySettings = {
      ...baseSettings,
      allyBbs: 1,
    };

    // allyBbs=0 の環境では (陣) ではなく (秘) を表示
    const disabledAllyBbsHtml = renderWithProviders(
      createElement(LocalBbs, {
        islandId: 1,
        islandName: "自島",
        bbs,
        settings: baseSettings,
        mode: "tourist",
        viewerIslandId: 3,
        islandNames,
        onUpdateBbs: () => {},
      }),
    );
    expect(disabledAllyBbsHtml).toContain("(秘)");
    expect(disabledAllyBbsHtml).not.toContain("(陣)");

    // 同陣営閲覧者 (id=3) -> (陣)
    const allyViewerHtml = renderWithProviders(
      createElement(LocalBbs, {
        islandId: 1,
        islandName: "自島",
        bbs,
        settings: allySettings,
        mode: "tourist",
        viewerIslandId: 3,
        islandNames,
        onUpdateBbs: () => {},
      }),
    );
    expect(allyViewerHtml).toContain("(陣)");
    expect(allyViewerHtml).not.toContain("(秘)");

    // 投稿者本人 (id=2) -> (秘)
    const authorViewerHtml = renderWithProviders(
      createElement(LocalBbs, {
        islandId: 1,
        islandName: "自島",
        bbs,
        settings: allySettings,
        mode: "tourist",
        viewerIslandId: 2,
        islandNames,
        onUpdateBbs: () => {},
      }),
    );
    expect(authorViewerHtml).toContain("(秘)");
    expect(authorViewerHtml).not.toContain("(陣)");

    // オーナー -> (秘)
    const ownerHtml = renderWithProviders(
      createElement(LocalBbs, {
        islandId: 1,
        islandName: "自島",
        bbs,
        settings: allySettings,
        mode: "owner",
        islandNames,
        onUpdateBbs: () => {},
      }),
    );
    expect(ownerHtml).toContain("(秘)");
    expect(ownerHtml).not.toContain("(陣)");
  });
});

describe("qhako parity: tempMapTotal debug-gated terrain summary (hako-map.cgi)", () => {
  const buildRichGrid = () => {
    const kinds = [
      Lands.Sea,
      Lands.Waste,
      Lands.Plains,
      Lands.Town,
      Lands.Forest,
      Lands.Farm,
      Lands.Factory,
      Lands.Base,
      Lands.Defence,
      Lands.Mountain,
      Lands.Monster,
      Lands.Sbase,
      Lands.Oil,
      Lands.Monument,
      Lands.Haribote,
    ];
    return [
      kinds.map((kind, idx) => ({
        kind,
        value: kind === Lands.Town ? 50 : 0,
        nation: idx === 0 ? 2 : 0,
      })),
    ];
  };

  it("hides terrain summary when debug=0 while keeping island occupancy table", () => {
    const grid = buildRichGrid();
    const nameMap = new Map<number, string>([[2, "青空"]]);
    const resolver = createMapTerrainLabelResolver(0, true, (k, v) =>
      ja.lands.name(k, v),
    );
    expect(resolver).toBeUndefined();

    const html = renderWithProviders(
      createElement(MapStatsTable, {
        grid,
        islandNameMap: nameMap,
        resolveTerrainLabel: resolver,
      }),
    );
    expect(html).not.toContain("地名の集計表");
    expect(html).not.toContain("記念碑");
    expect(html).toContain("島占有数表");
    expect(html).toContain("自島");
    expect(html).toContain("青空島");
  });

  it("shows all terrain types without 12-item truncation when debug>0", () => {
    const grid = buildRichGrid();
    const nameMap = new Map<number, string>([[2, "青空"]]);
    const resolver = createMapTerrainLabelResolver(1, true, (k, v) =>
      ja.lands.name(k, v),
    );
    if (!resolver) {
      throw new Error("expected terrain label resolver when debug > 0");
    }

    const terrains = computeTerrainCounts(grid, resolver);
    expect(terrains).toHaveLength(15);

    const html = renderWithProviders(
      createElement(MapStatsTable, {
        grid,
        islandNameMap: nameMap,
        resolveTerrainLabel: resolver,
      }),
    );
    expect(html).toContain("地名の集計表");
    expect(html).toContain("島占有数表");
    for (const row of terrains) {
      expect(html).toContain(row.label);
    }
  });
});

describe("HomePage tournament banner & create block (hako-top.cgi / w6_01)", () => {
  it("builds tournament banner across all phases per Perl hako-top.cgi:154-179", () => {
    expect(
      buildTournamentBanner({
        phase: "idle",
        islandTurn: 1,
        normalIslandCount: 5,
        isJa: true,
      }),
    ).toBeNull();

    // qualifying: 現在島数 > 通過枠 -> 沈没予定数あり
    const qualOver = buildTournamentBanner({
      phase: "qualifying",
      round: 0,
      switchTurn: 48,
      islandTurn: 12,
      normalIslandCount: 20,
      isJa: true,
    });
    expect(qualOver).not.toBeNull();
    expect(qualOver?.fullText).toBe(
      "予選期間中 [12／48ターン] (20島／16島) 予選終了後、4島沈没し開発期間に移行します。",
    );
    expect(qualOver?.sinkCount).toBe(4);
    expect(qualOver?.fightLogLabel).toBe("対戦の記録");
    expect(qualOver?.fightLogPath).toBe("/ranking");

    // qualifying: 現在島数 <= 通過枠 -> 沈没文言省略
    const qualUnder = buildTournamentBanner({
      phase: "qualifying",
      round: 0,
      switchTurn: 48,
      islandTurn: 12,
      normalIslandCount: 12,
      isJa: true,
    });
    expect(qualUnder?.fullText).toBe(
      "予選期間中 [12／48ターン] (12島／16島) 予選終了後、開発期間に移行します。",
    );
    expect(qualUnder?.sinkCount).toBe(0);

    // develop: 切替ターン+1から攻撃開始
    const devBanner = buildTournamentBanner({
      phase: "develop",
      round: 1,
      islandTurn: 50,
      normalIslandCount: 16,
      isJa: true,
    });
    expect(devBanner?.switchTurn).toBe(56);
    expect(devBanner?.attackStartTurn).toBe(57);
    expect(devBanner?.fullText).toBe(
      "開発期間中 [50／56ターン] (57ターンから攻撃開始)",
    );
    expect(devBanner?.fightLogLabel).toBe("対戦の記録");

    // battle / final / repechage
    const battleBanner = buildTournamentBanner({
      phase: "battle",
      round: 1,
      islandTurn: 58,
      normalIslandCount: 16,
      isJa: true,
    });
    expect(battleBanner?.switchTurn).toBe(62);
    expect(battleBanner?.fullText).toBe("戦闘期間中 [58／62ターン]");
    expect(battleBanner?.fightLogLabel).toBe("対戦の記録");

    const finalBanner = buildTournamentBanner({
      phase: "final",
      round: 4,
      switchTurn: 110,
      islandTurn: 100,
      normalIslandCount: 2,
      isJa: true,
    });
    expect(finalBanner?.fullText).toBe("戦闘期間中（決勝） [100／110ターン]");
    expect(finalBanner?.fightLogLabel).toBe("対戦の記録");

    const repechageBanner = buildTournamentBanner({
      phase: "repechage",
      round: 2,
      switchTurn: 80,
      islandTurn: 75,
      normalIslandCount: 4,
      isJa: true,
    });
    expect(repechageBanner?.fullText).toBe(
      "戦闘期間中（敗者復活） [75／80ターン]",
    );
    expect(repechageBanner?.fightLogLabel).toBe("対戦の記録");

    // finished
    const finishedBanner = buildTournamentBanner({
      phase: "finished",
      round: 4,
      islandTurn: 110,
      normalIslandCount: 1,
      isJa: true,
    });
    expect(finishedBanner?.fullText).toBe("トーナメントは終了しました。");
    expect(finishedBanner?.fightLogLabel).toBe("対戦の記録");
    expect(finishedBanner?.fightLogPath).toBe("/ranking");

    // English locale check
    const finishedEn = buildTournamentBanner({
      phase: "finished",
      islandTurn: 110,
      normalIslandCount: 1,
      isJa: false,
    });
    expect(finishedEn?.fullText).toBe("The tournament has ended.");
    expect(finishedEn?.fightLogLabel).toBe("Fight Log");
  });

  it("blocks new island creation in develop/battle/final/repechage/finished phases only during tournament", () => {
    const blockedPhases = [
      "develop",
      "battle",
      "final",
      "repechage",
      "finished",
    ];
    for (const phase of blockedPhases) {
      expect(isTournamentCreateBlocked(true, phase)).toBe(true);
      expect(isTournamentCreateBlocked(false, phase)).toBe(false);
    }

    expect(isTournamentCreateBlocked(true, "qualifying")).toBe(false);
    expect(isTournamentCreateBlocked(true, "idle")).toBe(false);
    expect(isTournamentCreateBlocked(true, undefined)).toBe(false);
  });
});

describe("qhako parity: HomePage nextTime overdue recalculation (hako-top.cgi:70-80)", () => {
  const lastTimeMs = Date.UTC(2026, 11, 8, 12, 0, 0);
  const unitSec = 3600;
  const unitMs = unitSec * 1000;

  it("returns scheduled nextTime and remaining seconds before due time", () => {
    const nowMs = lastTimeMs + 1000 * 1000; // 1000s elapsed, 2600s remaining
    expect(computeNextUpdateTime(lastTimeMs, unitSec, nowMs)).toEqual({
      nextTimeMs: lastTimeMs + unitMs,
      remainingSec: 2600,
    });
    // ちょうど予定時刻 ($sec == 0) は加算補正しない
    expect(
      computeNextUpdateTime(lastTimeMs, unitSec, lastTimeMs + unitMs),
    ).toEqual({
      nextTimeMs: lastTimeMs + unitMs,
      remainingSec: 0,
    });
  });

  it("adds unitTime to both nextTime and remainingSec when overdue by less than 1 unit", () => {
    const nowMs = lastTimeMs + unitMs + 1000 * 1000; // 1000s overdue (< 3600s)
    expect(computeNextUpdateTime(lastTimeMs, unitSec, nowMs)).toEqual({
      nextTimeMs: lastTimeMs + unitMs * 2,
      remainingSec: 2600,
    });
  });

  it("adds unitTime to nextTime and clamps remainingSec to 0 when overdue by 1 unit or more", () => {
    // ちょうど1単位超過 (-$sec == $HunitTime)
    expect(
      computeNextUpdateTime(lastTimeMs, unitSec, lastTimeMs + unitMs * 2),
    ).toEqual({
      nextTimeMs: lastTimeMs + unitMs * 2,
      remainingSec: 0,
    });
    // 1単位超の大幅超過
    expect(
      computeNextUpdateTime(
        lastTimeMs,
        unitSec,
        lastTimeMs + unitMs * 3 + 500 * 1000,
      ),
    ).toEqual({
      nextTimeMs: lastTimeMs + unitMs * 2,
      remainingSec: 0,
    });
  });
});

describe("qhako parity: HomePage owner name profile links (hako-top.cgi:542-547, 600-604)", () => {
  it("builds /profiles?island=<id> link when ownerName is present for normal and Battle Field islands", () => {
    expect(buildOwnerProfileLink(5, "太郎")).toEqual({
      to: "/profiles?island=5",
      label: "太郎",
    });
    expect(buildOwnerProfileLink(91, "  BF管理人  ")).toEqual({
      to: "/profiles?island=91",
      label: "BF管理人",
    });
  });

  it("returns null when ownerName is empty, whitespace-only, or undefined", () => {
    expect(buildOwnerProfileLink(5, "")).toBeNull();
    expect(buildOwnerProfileLink(5, "   ")).toBeNull();
    expect(buildOwnerProfileLink(5, undefined)).toBeNull();
    expect(buildOwnerProfileLink(5, null)).toBeNull();
  });

  it("parses target island ID from ?island= and Perl-compatible ?profile= query params", () => {
    expect(parseProfileTargetIslandId(new URLSearchParams("island=12"))).toBe(
      12,
    );
    expect(parseProfileTargetIslandId(new URLSearchParams("profile=91"))).toBe(
      91,
    );
    expect(
      parseProfileTargetIslandId(new URLSearchParams("island=5&profile=9")),
    ).toBe(5);
    expect(parseProfileTargetIslandId(new URLSearchParams(""))).toBeNull();
    expect(
      parseProfileTargetIslandId(new URLSearchParams("island=abc")),
    ).toBeNull();
    expect(
      parseProfileTargetIslandId(new URLSearchParams("island=0")),
    ).toBeNull();
    expect(
      parseProfileTargetIslandId(new URLSearchParams("island=-3")),
    ).toBeNull();
  });
});

describe("qhako parity: tournament opponent column status labels (hako-top.cgi:521-531)", () => {
  it("formats finished, bye, tbd, and matched states in Japanese and English", () => {
    expect(
      formatTournamentOpponentLabel({
        phase: "finished",
        opponentStatus: "finished",
        opponentId: null,
        opponentName: "",
        locale: ja,
      }),
    ).toBe("- 終了 -");
    expect(
      formatTournamentOpponentLabel({
        phase: "finished",
        opponentStatus: "finished",
        opponentId: null,
        opponentName: "",
        locale: en,
      }),
    ).toBe("- Finished -");

    expect(
      formatTournamentOpponentLabel({
        phase: "battle",
        opponentStatus: "bye",
        opponentId: -1,
        opponentName: "",
        locale: ja,
      }),
    ).toBe("- 不戦勝 -");
    expect(
      formatTournamentOpponentLabel({
        phase: "battle",
        opponentStatus: "bye",
        opponentId: -1,
        opponentName: "",
        locale: en,
      }),
    ).toBe("- Bye -");

    expect(
      formatTournamentOpponentLabel({
        phase: "qualifying",
        opponentStatus: "tbd",
        opponentId: null,
        opponentName: "",
        locale: ja,
      }),
    ).toBe("- 未定 -");
    expect(
      formatTournamentOpponentLabel({
        phase: "qualifying",
        opponentStatus: "tbd",
        opponentId: null,
        opponentName: "",
        locale: en,
      }),
    ).toBe("- TBD -");

    expect(
      formatTournamentOpponentLabel({
        phase: "battle",
        opponentStatus: "matched",
        opponentId: 2,
        opponentName: "ライバル",
        locale: ja,
      }),
    ).toBe("ライバル島");
    expect(
      formatTournamentOpponentLabel({
        phase: "battle",
        opponentStatus: "matched",
        opponentId: 2,
        opponentName: "Rival",
        locale: en,
      }),
    ).toBe("Rival Island");
  });

  it("returns tournamentOpponentStatus/Id/Name from getSummary for matched, bye, tbd, and finished phases", () => {
    const hako = new Hakojima();
    const makeIsland = (id: number, name: string) => {
      const isl = new Island.Island();
      isl.id = id;
      isl.name = name;
      return isl;
    };
    hako.islands = [
      makeIsland(1, "アルファ"),
      makeIsland(2, "ベータ"),
      makeIsland(3, "ガンマ"),
      makeIsland(4, "デルタ"),
    ];

    hako.community.tournament.phase = "battle";
    hako.community.tournament.round = 1;
    hako.community.tournament.pairs = [
      { islandAId: 1, islandBId: 2 },
      { islandAId: 3, islandBId: -1 },
    ];

    const battleSummary = getSummary(hako);
    const byId = new Map(battleSummary.islands.map((i) => [i.id, i]));

    // 決定済み
    expect(byId.get(1)?.tournamentOpponentStatus).toBe("matched");
    expect(byId.get(1)?.tournamentOpponentId).toBe(2);
    expect(byId.get(1)?.tournamentOpponentName).toBe("ベータ");
    expect(
      formatTournamentOpponentLabel({
        phase: battleSummary.tournament.phase,
        opponentId: byId.get(1)?.tournamentOpponentId,
        opponentStatus: byId.get(1)?.tournamentOpponentStatus,
        opponentName: byId.get(1)?.tournamentOpponentName,
        locale: ja,
      }),
    ).toBe("ベータ島");

    // 不戦勝 (fight_id === -1)
    expect(byId.get(3)?.tournamentOpponentStatus).toBe("bye");
    expect(byId.get(3)?.tournamentOpponentId).toBe(-1);
    expect(byId.get(3)?.tournamentOpponentName).toBe("");
    expect(
      formatTournamentOpponentLabel({
        phase: battleSummary.tournament.phase,
        opponentId: byId.get(3)?.tournamentOpponentId,
        opponentStatus: byId.get(3)?.tournamentOpponentStatus,
        opponentName: byId.get(3)?.tournamentOpponentName,
        locale: ja,
      }),
    ).toBe("- 不戦勝 -");

    // 未定 (ペア未割当)
    expect(byId.get(4)?.tournamentOpponentStatus).toBe("tbd");
    expect(byId.get(4)?.tournamentOpponentId).toBeNull();
    expect(byId.get(4)?.tournamentOpponentName).toBe("");
    expect(
      formatTournamentOpponentLabel({
        phase: battleSummary.tournament.phase,
        opponentId: byId.get(4)?.tournamentOpponentId,
        opponentStatus: byId.get(4)?.tournamentOpponentStatus,
        opponentName: byId.get(4)?.tournamentOpponentName,
        locale: ja,
      }),
    ).toBe("- 未定 -");

    // 終了 (phase === "finished") はペアが残っていても最優先で "- 終了 -"
    hako.community.tournament.phase = "finished";
    const finishedSummary = getSummary(hako);
    for (const item of finishedSummary.islands) {
      expect(item.tournamentOpponentStatus).toBe("finished");
      expect(item.tournamentOpponentId).toBeNull();
      expect(item.tournamentOpponentName).toBe("");
      expect(
        formatTournamentOpponentLabel({
          phase: finishedSummary.tournament.phase,
          opponentId: item.tournamentOpponentId,
          opponentStatus: item.tournamentOpponentStatus,
          opponentName: item.tournamentOpponentName,
          locale: ja,
        }),
      ).toBe("- 終了 -");
    }
  });
});

describe("qhako parity: HomePage comment label binary toggle and icons (init-game.cgi:301-302, hako-top.cgi:500-512)", () => {
  it("resolves label0 OFF to allow-missile text and label00_1.gif, and label0 ON to decline-missile text and label00_2.gif", () => {
    const offJa = resolveCommentLabelBadges([], true);
    expect(offJa).toEqual([
      {
        key: "COMMENT_LABEL0",
        text: "怪獣出現時にミサイル援護を許可する",
        image: "/img/label00_1.gif",
      },
    ]);

    const offEn = resolveCommentLabelBadges(undefined, false);
    expect(offEn).toEqual([
      {
        key: "COMMENT_LABEL0",
        text: "Allow missile support during monster appearance",
        image: "/img/label00_1.gif",
      },
    ]);

    const onJa = resolveCommentLabelBadges(
      ["怪獣出現時にミサイル援護を拒否する"],
      true,
    );
    expect(onJa).toEqual([
      {
        key: "COMMENT_LABEL0",
        text: "怪獣出現時にミサイル援護を拒否する",
        image: "/img/label00_2.gif",
      },
    ]);

    const onEn = resolveCommentLabelBadges(
      ["Decline missile support during monster appearance"],
      false,
    );
    expect(onEn).toEqual([
      {
        key: "COMMENT_LABEL0",
        text: "Decline missile support during monster appearance",
        image: "/img/label00_2.gif",
      },
    ]);
  });

  it("maps optional comment labels label01..label04 to their icons and preserves unknown custom labels", () => {
    const badges = resolveCommentLabelBadges(
      [
        "怪獣バトルでの遠征受入を拒否",
        "資金援助できます",
        "資金を援助して欲しい",
        "予備1",
        "独自タグ",
      ],
      true,
    );
    expect(badges).toEqual([
      {
        key: "COMMENT_LABEL0",
        text: "怪獣出現時にミサイル援護を許可する",
        image: "/img/label00_1.gif",
      },
      {
        key: "COMMENT_LABEL1",
        text: "怪獣バトルでの遠征受入を拒否",
        image: "/img/label01.gif",
      },
      {
        key: "COMMENT_LABEL2",
        text: "資金援助できます",
        image: "/img/label02.gif",
      },
      {
        key: "COMMENT_LABEL3",
        text: "資金を援助して欲しい",
        image: "/img/label03.gif",
      },
      {
        key: "COMMENT_LABEL4",
        text: "予備1",
        image: "/img/label04.gif",
      },
      {
        key: "custom-独自タグ",
        text: "独自タグ",
        image: null,
      },
    ]);
  });
});

describe("qhako parity: HomePage tournament bye vs predelete display (w6_03)", () => {
  it("formats tournament opponent column distinctly for bye, paired opponent, TBD, and finished", () => {
    expect(
      getTournamentOpponentLabel(
        { tournamentBye: true, tournamentOpponentName: "" },
        "battle",
        true,
      ),
    ).toBe("- 不戦勝 -");
    expect(
      getTournamentOpponentLabel(
        { tournamentBye: true, tournamentOpponentName: "" },
        "battle",
        false,
      ),
    ).toBe("- Bye -");
    // predelete のみの島（tournamentBye: false）は不戦勝扱いにならず未定または対戦相手名を表示
    expect(
      getTournamentOpponentLabel(
        { tournamentBye: false, tournamentOpponentName: "" },
        "develop",
        true,
      ),
    ).toBe("- 未定 -");
    expect(
      getTournamentOpponentLabel(
        { tournamentBye: false, tournamentOpponentName: "ライバル島" },
        "battle",
        true,
      ),
    ).toBe("ライバル島");
    expect(
      getTournamentOpponentLabel(
        { tournamentBye: true, tournamentOpponentName: "" },
        "finished",
        true,
      ),
    ).toBe("- 終了 -");
  });
});

describe("qhako parity: HomePage possess fallback and prize11 bit 2048 (hako-top.cgi:439, 578)", () => {
  it("falls back possess to islandSize * islandSize when undefined, and preserves explicit 0 or positive values", () => {
    expect(resolveIslandPossessCount(undefined, 12)).toBe(144);
    expect(resolveIslandPossessCount(undefined, 15)).toBe(225);
    expect(resolveIslandPossessCount(0, 12)).toBe(0);
    expect(resolveIslandPossessCount(98, 12)).toBe(98);
  });

  it("displays prize11.gif exclusively for bit 2048 and ignores bit 1024", () => {
    expect(hasPrize11Flag(2048)).toBe(true);
    expect(hasPrize11Flag(2048 | 1 | 512)).toBe(true);
    expect(hasPrize11Flag(1024)).toBe(false);
    expect(hasPrize11Flag(1023)).toBe(false);
    expect(hasPrize11Flag(0)).toBe(false);
  });
});

describe("qhako parity: HomePage login island options BF exclusion (hako-top.cgi:218-225)", () => {
  it("excludes Battle Field islands (id > 90 or isBattleField) from login island select options while preserving camp marks", () => {
    const islands = [
      { id: 1, name: "α", ally: 1, isBattleField: false },
      { id: 91, name: "BF戦場", ally: 2, isBattleField: true },
      { id: 2, name: "β", ally: 0, isBattleField: false },
      { id: 92, name: "荒野", ally: 3 },
      { id: 3, name: "γ", ally: 0, isBattleField: true },
    ];

    const opts = buildLoginIslandSelectOptions(islands, {
      showAllyMarks: true,
      formatName: ja.format.islandName,
    });

    expect(opts.map((o) => o.id)).toEqual([1, 2]);
    expect(opts.map((o) => o.label)).toEqual(["＋ α島", "β島"]);
    expect(opts.every((o) => !o.isBattleField)).toBe(true);
  });

  it("returns an empty list when only Battle Field islands exist", () => {
    const bfOnly = [
      { id: 91, name: "BF1", isBattleField: true },
      { id: 92, name: "BF2" },
    ];
    expect(buildLoginIslandSelectOptions(bfOnly)).toEqual([]);
  });
});

describe("qhako parity: HomePage view mode routing and new window target (hako-top.cgi)", () => {
  it("resolves URL mode query into simple / detail / settings", () => {
    expect(resolveHomeViewMode(null)).toBe("simple");
    expect(resolveHomeViewMode("")).toBe("simple");
    expect(resolveHomeViewMode("unknown")).toBe("simple");
    expect(resolveHomeViewMode("detail")).toBe("detail");
    expect(resolveHomeViewMode("settings")).toBe("settings");
  });

  it("builds owner navigation targets for develop and sight modes and reuses named newWindow target", () => {
    expect(OWNER_NEW_WINDOW_NAME).toBe("newWindow");
    expect(
      buildOwnerNavigationTarget({
        loginMode: "develop",
        selectedIslandId: "5",
        viewerIslandId: "2",
      }),
    ).toEqual({
      url: "/login",
      storedIslandId: "5",
    });
    expect(
      buildOwnerNavigationTarget({
        loginMode: "sight",
        selectedIslandId: "5",
        viewerIslandId: "2",
      }),
    ).toEqual({
      url: "/island/5?authVisit=1",
      storedIslandId: "2",
    });
    expect(
      buildOwnerNavigationTarget({
        loginMode: "sight",
        selectedIslandId: "5",
        viewerIslandId: "",
      }),
    ).toEqual({
      url: "/island/5?authVisit=1",
      storedIslandId: "5",
    });
  });
});
