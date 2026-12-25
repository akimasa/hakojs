import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import * as Island from "../../../src/core/Island";
import { createNewIsland } from "../../../src/core/islandActions";
import { getCamouflagedIsland } from "../../../src/core/queries";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { executeUndergroundCommand } from "../../../src/core/turn/underground";
import { en } from "../../../src/i18n/locales/en";
import { ja } from "../../../src/i18n/locales/ja";
import { LoadStatus } from "../../../src/web/components/LoadStatus";
import { I18nProvider } from "../../../src/web/i18n/I18nContext";
import {
  type LoadError,
  readLoadError,
  type SummarySettings,
} from "../../../src/web/lib/api";
import { getLandMeta } from "../../../src/web/lib/landMeta";
import {
  getOceanCellMeta,
  getSpaceCellMeta,
} from "../../../src/web/lib/submapMeta";
import { persistChangedPassword } from "../../../src/web/pages/HomePage";

const Lands = Island.lands;

describe("qhako 差分 X: 画面の文言と案内", () => {
  beforeEach(() => {
    applyRuleset("qhako");
  });

  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("[Y12] 最初に作った地下が「地下4」になり、空いた枠は番号の大きいものから使う", async () => {
    const hako = new Hakojima();
    const created = await createNewIsland(hako, {
      name: "UgNo",
      password: "pw",
      password2: "pw",
    });
    if (!("id" in created)) throw new Error(JSON.stringify(created));
    const island = hako.islands.find((i) => i.id === created.id);
    if (!island) throw new Error("no island");
    const ctx: TurnContext = {
      hako,
      turn: hako.islandTurn,
      warMode: false,
      logData: hako.logData,
      islandMemo: { [island.id]: createIslandMemo() },
      oceanMap: hako.oceanMap,
      spaceMap: hako.spaceMap,
      getAllIslands: () => hako.islands,
      getIsland: (id) => hako.islands.find((i) => i.id === id),
      random: () => 0,
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    const dig = (x: number) => {
      island.lands[x][3] = { kind: Lands.Plains, value: 0 };
      return executeUndergroundCommand(
        ctx,
        island,
        { kind: coms.coms.dokan.id, target: island.id, x, y: 3, arg: 0 },
        0,
      );
    };
    const shown = () =>
      (getCamouflagedIsland(hako, island.id)?.underground ?? []).map(
        (s) => s.no,
      );
    const slotAt = (x: number) =>
      island.underground.findIndex((s) => s.x === x);

    for (const x of [2, 3, 4]) expect(dig(x)).toBe(1);
    expect(shown()).toEqual([2, 3, 4]);
    expect([slotAt(2), slotAt(3), slotAt(4)]).toEqual([0, 1, 2]);

    // 「地下4」と「地下3」の出口を失うと、次は「地下4」に入る
    island.lands[2][3] = { kind: Lands.Waste, value: 0 };
    island.lands[3][3] = { kind: Lands.Waste, value: 0 };
    expect(shown()).toEqual([2]);
    expect(dig(6)).toBe(1);
    expect(slotAt(6)).toBe(0);
    expect(shown()).toEqual([2, 4]);
  });

  const landText = (
    kind: number,
    value: number,
    options?: Parameters<typeof getLandMeta>[4],
  ) =>
    getLandMeta(
      { kind, value },
      settings as unknown as SummarySettings,
      ja,
      1,
      options,
    );

  it("[Y7] マスの説明文を Perl に合わせる", () => {
    expect(landText(Lands.Sea, 1).alt).toBe("海(浅瀬)");
    expect(landText(Lands.Megatower, 7).image).toBe("/img/land46.gif");
    const islandNameMap = new Map([[1, "甲"]]);
    expect(landText(Lands.Warp, 1, { islandNameMap }).alt).toBe(
      "転移装置 (甲島)",
    );
    expect(landText(Lands.Warp, 9, { islandNameMap }).alt).toBe(
      "転移装置 (島)",
    );
    // 観光画面の案内だけ文言が違う
    expect(landText(Lands.Oil, 40).alt).toBe("海底都市(4000人)");
    expect(landText(Lands.Oil, 40, { tourist: true }).alt).toBe(
      "海底都市(4000人規模)",
    );
    expect(landText(Lands.Tower, 5).alt).toBe("商業ビル(5000人規模)");
    expect(landText(Lands.Tower, 5, { tourist: true }).alt).toBe(
      "商業(5000人規模)",
    );
  });

  it("[Y8] 観光画面と海域の地図だけ、Perl が説明を出す怪獣に特徴を付ける", () => {
    const alt = (kind: number, value: number, tourist: boolean) =>
      landText(kind, value, { tourist }).alt;
    expect(alt(Lands.Monster, 3, true)).toMatch(/\(体力3\) - 人造怪獣$/);
    expect(alt(Lands.Monster, 203, true)).toMatch(/ - 奇数ターン硬化$/);
    expect(alt(Lands.Monster, 403, true)).toMatch(/ - 足が速い（最大2歩）$/);
    expect(alt(Lands.Monster, 503, true)).toMatch(/ - 足がとても速い$/);
    expect(alt(Lands.Monster, 603, true)).toMatch(/ - 偶数ターン硬化$/);
    // ハリボテは本物と同じ文言にし、見分けられないようにする
    expect(alt(Lands.Haribote, 203, true)).toBe(alt(Lands.Monster, 203, true));
    // Perl に説明が無い怪獣は、特殊能力があっても出さない。迷彩いのらは荒地のまま
    expect(alt(Lands.Monster, 1103, true)).toMatch(/\(体力3\)$/);
    expect(alt(Lands.Monster, 2603, true)).toBe("荒地");
    // 開発画面には出さない
    expect(alt(Lands.Monster, 203, false)).toMatch(/\(体力3\)$/);

    const whale = { kind: Lands.OceanMonster, value: 605 };
    expect(getOceanCellMeta(whale, new Map(), ja, 1, true).alt).toMatch(
      / - 偶数ターン硬化$/,
    );
    expect(getOceanCellMeta(whale, new Map(), ja, 1).alt).toMatch(/\(体力5\)$/);
  });

  it("[Y11] 宇宙・海域のマスの文言を Perl に合わせる", () => {
    const names = new Map([[1, "甲"]]);
    const ocean = (value: number) =>
      getOceanCellMeta({ kind: Lands.OceanPlayer, value }, names, ja).alt;
    expect(ocean(1)).toBe("甲島");
    expect(ocean(9)).toBe("所属不明島");
    const space = (kind: number, value: number, nation: number, dis = 0) =>
      getSpaceCellMeta({ kind, value, nation, dis }, ja, names).alt;
    expect(space(Lands.SpaceCity, 5, 1)).toBe("宇宙村(500人)(甲島)");
    expect(space(Lands.SpaceFarm, 2, 9)).toBe(
      "宇宙農場(2000人規模)(所属不明島)",
    );
    expect(space(Lands.SpaceBase, 60, 1, 50)).toBe(
      "宇宙ミサイル基地 (レベル 3/経験値 60)(甲島)(不満)",
    );
  });

  it("[Y14] 固有設定の説明に、命令が実行されない・切れる場合の注意を入れる", () => {
    const text = ja.ui.loginPage.orderFlagHelp
      .flatMap((h) => h.lines)
      .join("\n");
    expect(text).toContain("本来の1番目の命令は実行されません");
    expect(text).toContain("ただし10回まで");
    expect(text).toContain("自動放棄");
    expect(text).toContain("命令が満杯だと、後ろの命令が切れます");
    expect(en.ui.loginPage.orderFlagHelp.map((h) => h.lines.length)).toEqual(
      ja.ui.loginPage.orderFlagHelp.map((h) => h.lines.length),
    );
  });

  it("[Y15] 情報変更で変えたパスワードを覚え、変えていなければ前の値を残す", () => {
    const store = new Map([["password", "old"]]);
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    });
    try {
      expect(persistChangedPassword("")).toBe(false);
      expect(store.get("password")).toBe("old");
      expect(persistChangedPassword("new")).toBe(true);
      expect(store.get("password")).toBe("new");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("[Y18] 取得に失敗したら「読み込み中」の代わりに理由を出す", async () => {
    const render = (error: LoadError | null) =>
      renderToStaticMarkup(
        createElement(I18nProvider, null, createElement(LoadStatus, { error })),
      );
    const fail = (status: number, body: string) =>
      readLoadError(new Response(body, { status }));
    expect(render(null)).toContain(ja.ui.loading);
    // 通信の失敗、JSON でない応答
    expect(render({})).toContain(ja.ui.home.fetchError);
    expect(render(await fail(500, "oops"))).toContain(ja.ui.home.fetchError);
    expect(render(await fail(403, '{"errCode":"FORBIDDEN"}'))).toContain(
      ja.errors.FORBIDDEN,
    );
    // メンテナンス中の応答は FORBIDDEN と 503
    expect(render(await fail(503, '{"errCode":"FORBIDDEN"}'))).toContain(
      "メンテナンス中",
    );
  });
});
