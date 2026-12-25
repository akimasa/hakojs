import { afterEach, describe, expect, it } from "vitest";
import sampleSettings from "../../../settings.sample.json";
import {
  getGameModeFlags,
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
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import {
  getProtectionMark,
  isMonsterTournamentGameMode,
} from "../../../src/web/pages/HomePage";
import {
  buildPlayerRuleRows,
  type RulesPayload,
} from "../../../src/web/pages/RulesPage";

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
