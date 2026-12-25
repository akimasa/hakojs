import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import sampleSettings from "../../../settings.sample.json";
import {
  bidExchangeOffer,
  createExchangeOffer,
  EXCHANGE_PENALTY_SELLER_ID,
  getExchangeSettings,
  processExchangeTurn,
} from "../../../src/core/community";
import {
  getGameModeFlags,
  getProtectionMark,
  toGameModeFlags,
  toRepresentativeGameMode,
} from "../../../src/core/gameMode";
import Hakojima from "../../../src/core/Hakojima";
import { getSummary } from "../../../src/core/queries";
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
  type ApiRoutesOptions,
  createApiRoutes,
} from "../../../src/server/api";
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import {
  SiteFooterView,
  type SiteInfo,
} from "../../../src/web/components/SiteFooter";
import {
  type CpuTime,
  getCpuTime,
  recordCpuTime,
  resetCpuTime,
} from "../../../src/web/lib/cpuTime";
import { isMonsterTournamentGameMode } from "../../../src/web/pages/HomePage";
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

type App = ReturnType<typeof createApp>;

async function postSettings(app: App, body: Record<string, unknown>) {
  const res = await app.request("/api/maintenance/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: settings.masterPassword, ...body }),
  });
  return { status: res.status, body: await res.json() };
}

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

describe("[I11] 戦争・サバイバル・トーナメントの組み合わせ (Perl hako-init.cgi)", () => {
  it("設定ファイルに Perl と同じ独立した3設定を書ける", () => {
    applySettingsOverrides({ warFlg: 1, survFlg: 1, tournamentMode: 2 });
    const hako = new Hakojima();
    expect(getGameModeFlags(hako)).toEqual({
      war: true,
      survival: true,
      tournament: 2,
    });
    // 画面は gameMode ではなく独立フラグで判定する
    const summary = getSummary(hako).settings;
    expect(summary).toMatchObject({
      gameMode: "normal",
      warFlg: 1,
      tournamentMode: 2,
    });
    expect(
      isMonsterTournamentGameMode(summary.gameMode, summary.tournamentMode),
    ).toBe(true);
    const island = { evil: 1, turnsu: 1000 };
    expect(getProtectionMark(island, summary)).toBe("○");
    expect(getProtectionMark(island, { ...summary, warFlg: 0 })).toBe("△");
  });

  it("管理画面から組み合わせを指定でき、再起動後も残る", async () => {
    const { app, hako, repo } = setupServer();
    const flags = { war: true, survival: true, tournament: 0 };
    const { status, body } = await postSettings(app, { gameModeFlags: flags });
    expect(status).toBe(200);
    expect(body).toMatchObject({
      gameSettings: { gameMode: "war", gameModeFlags: flags },
    });

    resetSettingsToDefaults();
    expect(getGameModeFlags()).toEqual(toGameModeFlags("normal"));
    repo.saveAll(hako);
    const reloaded = new Hakojima();
    repo.loadInto(reloaded);
    createApp(reloaded, repo);
    expect(getGameModeFlags(reloaded)).toEqual(flags);
  });

  it("後から gameMode だけを指定すると、前の組み合わせを解除する", async () => {
    const { app, hako } = setupServer();
    await postSettings(app, {
      gameModeFlags: { war: true, survival: true, tournament: 0 },
    });
    await postSettings(app, { gameMode: "normal" });
    expect(getGameModeFlags(hako)).toEqual(toGameModeFlags("normal"));
    // 設定ファイル側のフラグも、管理画面の指定が優先される
    applySettingsOverrides({ tournamentMode: 1 });
    await postSettings(app, { gameMode: "survival" });
    expect(getGameModeFlags(hako)).toEqual(toGameModeFlags("survival"));
  });

  it("代表の gameMode は、有効なモードから選ぶ", () => {
    for (const mode of [
      "normal",
      "war",
      "survival",
      "tournament",
      "tournament_monster",
    ] as const) {
      expect(toRepresentativeGameMode(toGameModeFlags(mode))).toBe(mode);
    }
    expect(
      toRepresentativeGameMode({ war: true, survival: true, tournament: 1 }),
    ).toBe("tournament");
  });
});

describe("[I16] 資源取引所の設定 (Perl exchange.cgi:24-60)", () => {
  const noMerchant = () => 99;

  it("既定値は Perl と同じで、設定ファイル、管理画面の順に上書きされる", () => {
    const hako = new Hakojima();
    expect(getExchangeSettings(hako)).toEqual({
      delTurns: 12,
      rates: [10, 10, 10, 10, 10],
      merchantPercents: [80, 60, 50, 40],
      autoMode: true,
      penaltySwitch: true,
      penaltyAttack: 3,
    });
    applySettingsOverrides({
      exchangeDelTurns: 5,
      exchangeAutoMode: 0,
      exchangePenaltyAttack: 0,
    });
    hako.community.settingsOverrides = { exchangePenaltyAttack: 2 };
    expect(getExchangeSettings(hako)).toMatchObject({
      delTurns: 5,
      autoMode: false,
      penaltyAttack: 2,
    });
  });

  it("期限の変更は、出ている募集にも効く", async () => {
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "Seller");
    const offer = createExchangeOffer(hako, id, "ore", 100, "money", 100);
    const has = () => hako.community.offers.some((o) => o.id === offer.id);
    hako.community.settingsOverrides = { exchangeDelTurns: 3 };
    hako.islandTurn += 2;
    processExchangeTurn(hako, noMerchant);
    expect(has()).toBe(true);
    hako.islandTurn += 1;
    processExchangeTurn(hako, noMerchant);
    expect(has()).toBe(false);
  });

  it("品目ごとの倍率が、数量の刻み・上限・競り上げ幅・商人の数量に効く", () => {
    const hako = new Hakojima();
    applySettingsOverrides({ exchangeRates: [100, 1, 10, 10, 10] });
    const offer = createExchangeOffer(hako, 1, "food", 37, "money", 250);
    expect(offer).toMatchObject({ sellAmount: 37, wantAmount: 200 });
    expect(() =>
      createExchangeOffer(hako, 1, "food", 10000, "money", 100),
    ).toThrow("AMOUNT_EXCEEDS_MAX");
    expect(bidExchangeOffer(hako, offer.id, 2, 200).ok).toBe(true);
    expect(bidExchangeOffer(hako, offer.id, 3, 290)).toEqual({
      ok: false,
      reason: "BID_TOO_LOW",
    });
    expect(bidExchangeOffer(hako, offer.id, 3, 300).ok).toBe(true);

    hako.community.offers = [];
    processExchangeTurn(hako, () => 0);
    // 農業組合: 食料 3*10 単位、資金 int(3*20/10)=6 単位
    expect(hako.community.offers[0]).toMatchObject({
      npc: "農業組合",
      sellAmount: 30,
      wantAmount: 600,
    });
  });

  it("商人の出現率を変えられる", () => {
    const hako = new Hakojima();
    applySettingsOverrides({ exchangeMerchantPercents: [0, 100, 0, 0] });
    processExchangeTurn(hako, () => 0);
    expect(hako.community.offers.map((o) => o.npc)).toEqual(["鉱石組合"]);
  });

  it("管理画面から変えた値が、取引の処理と取引所の API に反映される", async () => {
    const { app, hako } = setupServer();
    const seller = await mustCreateIsland(hako, "Seller");
    const buyer = await mustCreateIsland(hako, "Buyer");
    const { status, body } = await postSettings(app, {
      exchange: {
        delTurns: 6,
        rates: [10, 10, 5, 10, 10],
        autoMode: false,
        penaltySwitch: false,
      },
    });
    expect(status).toBe(200);
    expect(body).toMatchObject({
      gameSettings: {
        exchange: {
          delTurns: 6,
          rates: [10, 10, 5, 10, 10],
          merchantPercents: [80, 60, 50, 40],
          autoMode: false,
          penaltySwitch: false,
          penaltyAttack: 3,
        },
      },
    });
    const post = (sellAmount: number) =>
      app.request("/api/exchange/offer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          islandId: seller,
          password: "pw",
          sellResource: "ore",
          sellAmount,
          wantResource: "money",
          wantAmount: 10,
        }),
      });
    expect((await post(13)).status).toBe(400);
    expect((await post(15)).status).toBe(200);
    const listed = (await (await app.request("/api/exchange")).json()) as {
      offers: Array<{ id: number; turn: number; expireTurn: number }>;
      rates: number[];
    };
    expect(listed.rates).toEqual([10, 10, 5, 10, 10]);
    expect(listed.offers[0].expireTurn).toBe(listed.offers[0].turn + 6);

    // 手動取引では、成立しても資源を動かさず、制裁も予約しない
    const ore = mustGetIsland(hako, seller).ore;
    expect(bidExchangeOffer(hako, listed.offers[0].id, buyer, 10).ok).toBe(
      true,
    );
    processExchangeTurn(hako, noMerchant);
    expect(mustGetIsland(hako, seller).ore).toBe(ore);
    expect(
      hako.community.offers.filter(
        (o) => o.sellerId === EXCHANGE_PENALTY_SELLER_ID,
      ),
    ).toEqual([]);
  });

  it("範囲外の設定は受け付けない", async () => {
    const { app, hako } = setupServer();
    for (const exchange of [
      { delTurns: 0 },
      { rates: [10, 10, 10, 10] },
      { merchantPercents: [101, 0, 0, 0] },
      { penaltyAttack: 4 },
    ]) {
      expect((await postSettings(app, { exchange })).status).toBe(400);
    }
    expect(getExchangeSettings(hako).delTurns).toBe(12);
  });
});

describe("[I15] ページ下部の管理者名・連絡先と CPU 時間 (Perl hako-main.cgi:2520-2551)", () => {
  const render = (info: SiteInfo | null, cpu: CpuTime | null) =>
    renderToStaticMarkup(
      createElement(SiteFooterView, { info, cpu, adminLabel: "管理者：" }),
    );

  it("未設定なら何も出さず、設定した項目だけを出す", () => {
    expect(render(null, null)).toBe("");
    expect(render({ adminName: "", adminEmail: "" }, null)).toBe("");
    expect(
      render({ adminName: "管理人", adminEmail: "admin@example.com" }, null),
    ).toContain(
      '管理者：管理人(<a href="mailto:admin@example.com">admin@example.com</a>)',
    );
    expect(render({ adminName: "管理人", adminEmail: "" }, null)).toContain(
      "管理者：管理人</div>",
    );
    expect(
      render({ adminName: "", adminEmail: "" }, { user: 0.25, system: 0.5 }),
    ).toContain("CPU(0.750) : user(0.250) system(0.500)");
  });

  it("連絡先は既定で空で、メンテナンス中も返し、アクセス記録を増やさない", async () => {
    const { app, hako } = setupServer();
    const get = async () => {
      const res = await app.request("/api/site-info");
      expect(res.status).toBe(200);
      return res.json();
    };
    expect(await get()).toEqual({
      adminName: "",
      adminEmail: "",
      ruleset: "qhako",
    });
    applySettingsOverrides({
      adminName: "管理人",
      adminEmail: " admin@example.com ",
    });
    hako.community.maintenanceLock = true;
    expect(await get()).toEqual({
      adminName: "管理人",
      adminEmail: "admin@example.com",
      ruleset: "qhako",
    });
    expect(hako.community.accessStats.total).toBe(0);
  });

  it("CPU 時間は、設定が有効で計測できるときだけ返す", async () => {
    let calls = 0;
    const cpuUsage = () => ({ user: calls * 250_000, system: calls++ * 1000 });
    const header = async (options: ApiRoutesOptions) => {
      const repo = openNodeRepository(":memory:");
      const api = createApiRoutes(new Hakojima(), repo, options);
      return (await api.request("/api/islands")).headers.get("X-Cpu-Time");
    };
    expect(await header({ cpuUsage })).toBe("0.250;0.001");
    expect(await header({})).toBeNull(); // Cloudflare Workers
    settings.performance = 0;
    expect(await header({ cpuUsage })).toBeNull();
    applyRuleset("classic", { performance: 1 });
    expect(await header({ cpuUsage })).toBeNull();
  });

  it("画面ごとに、受け取った CPU 時間を合計する", () => {
    resetCpuTime();
    recordCpuTime(null);
    expect(getCpuTime()).toBeNull();
    recordCpuTime("0.250;0.001");
    recordCpuTime("0.250;0.002");
    expect(getCpuTime()?.user).toBeCloseTo(0.5);
    expect(getCpuTime()?.system).toBeCloseTo(0.003);
    resetCpuTime();
    expect(getCpuTime()).toBeNull();
  });
});
