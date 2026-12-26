import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import { lands as L } from "../../../src/core/lands";
import {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { turnMain } from "../../../src/core/turn/engine";
import {
  executeSpaceCommand,
  OCEAN_LOG_ID,
  SPACE_LOG_ID,
} from "../../../src/core/turn/submaps";
import { ja } from "../../../src/i18n/locales/ja";
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import type { GameRepository } from "../../../src/server/db/repository";
import {
  computeTerrainCounts,
  createMapTerrainLabelResolver,
  resolveMapDebugMode,
} from "../../../src/web/components/MapStatsTable";
import { OwnerLinks } from "../../../src/web/components/OwnerLinks";
import { SiteFooterView } from "../../../src/web/components/SiteFooter";
import { formatCampResources } from "../../../src/web/pages/CampPage";
import {
  showsIslandStatistics,
  sortDelayedCommands,
} from "../../../src/web/pages/HistoryPage";
import { mustCreateIsland, mustGetIsland } from "../../helpers/core";

const C = coms.coms;

describe("qhako 差分 W: 近況・一覧・リンク", () => {
  const repos: GameRepository[] = [];

  beforeEach(() => {
    applyRuleset("qhako");
  });

  afterEach(() => {
    resetSettingsToDefaults();
    while (repos.length > 0) repos.pop()?.close();
  });

  function setupApp(hako: Hakojima) {
    const repo = openNodeRepository(":memory:");
    repos.push(repo);
    repo.saveAll(hako);
    return createApp(hako, repo);
  }

  it("[Y1][L19] 宇宙・海域の近況に、その番号が付いた公開ログだけを出す", async () => {
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "宇宙海域");
    hako.logData.replaceLogs([]);
    const turn = hako.islandTurn;
    const spaceEvent = (eventKey: string) =>
      ({
        v: 1,
        kind: "qhako.spaceEvent",
        island: "宇宙海域",
        eventKey,
        point: [1, 2],
      }) as Parameters<typeof hako.logData.pushEvent>[0];
    // 島の番号だけが付いたログは、種類や島名に関係なく出さない
    hako.logData.pushEvent(
      {
        v: 1,
        kind: "qhako.shipEvent",
        island: "宇宙海域",
        eventKey: "returned",
        shipKind: 101,
        point: [1, 1],
      },
      turn,
      id,
    );
    hako.logData.pushEvent(spaceEvent("noSpacePrize"), turn, id);
    // 宇宙・海域の番号が付いたログ (id1 でも id2 でもよい)
    hako.logData.pushEvent(spaceEvent("solarWindEnd"), turn, SPACE_LOG_ID);
    hako.logData.pushEvent(spaceEvent("rebellion"), turn, id, SPACE_LOG_ID);
    hako.logData.pushEvent(
      {
        v: 1,
        kind: "qhako.oceanEvent",
        island: "宇宙海域",
        eventKey: "monsterHit",
        point: [3, 3],
      },
      turn,
      id,
      OCEAN_LOG_ID,
    );
    // 機密ログは番号が合っても出さない
    hako.logData.pushEvent(
      spaceEvent("solarWind"),
      turn,
      SPACE_LOG_ID,
      0,
      "secret",
    );
    const app = setupApp(hako);
    const keys = async (path: string) => {
      const body = (await (await app.request(path)).json()) as {
        logs: Array<{ log: string }>;
      };
      return body.logs.map((l) => JSON.parse(l.log).eventKey);
    };
    expect(await keys("/api/space")).toEqual(["solarWindEnd", "rebellion"]);
    expect(await keys("/api/ocean")).toEqual(["monsterHit"]);
  });

  it("[Y1] 技術不足・宇宙風・基地が無いことによる中止に、宇宙の番号を付けない", async () => {
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "W");
    const island = mustGetIsland(hako, id);
    island.money = 1000000;
    const logged: Array<[string, number, number]> = [];
    const ctx: TurnContext = {
      turn: hako.islandTurn,
      hako,
      spaceMap: hako.spaceMap,
      logData: hako.logData,
      islandMemo: { [id]: createIslandMemo() },
      getAllIslands: () => hako.islands,
      getIsland: (n) => hako.islands.find((i) => i.id === n),
      random: () => 0,
      logEvent: (event, logId, targetId = 0) => {
        logged.push([
          "eventKey" in event ? String(event.eventKey) : event.kind,
          logId,
          targetId,
        ]);
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    const run = () =>
      executeSpaceCommand(
        ctx,
        island,
        { kind: C.spaceMissile.id, target: id, x: 1, y: 1, arg: 1 },
        100,
      );
    island.prize = "0,0,";
    expect(run()).toBe(0);
    island.prize = "512,0,";
    const space = hako.spaceMap as typeof hako.spaceMap & {
      solarWindActive?: boolean;
      solarWindTurn?: number;
    };
    space.solarWindActive = true;
    space.solarWindTurn = undefined;
    expect(run()).toBe(0);
    space.solarWindActive = false;
    expect(run()).toBe(0);
    expect(logged).toEqual([
      ["noSpacePrize", id, 0],
      ["solarWindAbort", id, 0],
      ["missile.noBase", id, 0],
    ]);
  });

  it("[Q32] SSS2 の予約は計画の目標を残し、目標の島が消えても自島で発動する", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "A");
    const targetId = await mustCreateIsland(hako, "B");
    const island = mustGetIsland(hako, id);
    island.money = 1000000;
    island.food = 100000;
    island.commands[0] = {
      kind: C.colonyDrop.id,
      target: targetId,
      x: 1,
      y: 1,
      arg: 2,
    };
    turnMain(hako);
    for (const dc of hako.delayedCommands) dc.id = 7;
    const app = setupApp(hako);
    const body = await (await app.request("/api/stats")).json();
    expect(body.delayedCommands).toHaveLength(1);
    expect(body.delayedCommands[0]).toMatchObject({
      islandId: id,
      target: targetId,
      targetName: "B",
      arg: 2,
    });
    expect(body.delayedCommands[0]).not.toHaveProperty("id");

    hako.islands = hako.islands.filter((i) => i.id !== targetId);
    turnMain(hako);
    expect(hako.delayedCommands).toHaveLength(0);
    expect(
      hako.logData
        .getIslandLogs(id, false, hako.islandTurn)
        .some((l) => JSON.parse(l.log).eventKey === "sss2"),
    ).toBe(true);
  });

  it("[Q32] 一覧は登録の新しい順で、発動ターンでは並べ替えず、保存しても変わらない", () => {
    const hako = new Hakojima();
    const cmd = (islandId: number, executeTurn: number) => ({
      executeTurn,
      turn2: 5,
      islandId,
      kind: C.spyAgent.id,
      target: 1,
      x: 0,
      y: 0,
      arg: 0,
    });
    hako.delayedCommands = [cmd(1, 9), cmd(2, 6), cmd(3, 8)];
    const repo = openNodeRepository(":memory:");
    repos.push(repo);
    repo.saveAll(hako);
    const loaded = new Hakojima();
    repo.loadInto(loaded);
    expect(
      sortDelayedCommands(loaded.delayedCommands).map((c) => c.islandId),
    ).toEqual([3, 2, 1]);
  });

  it("[Q23] 履歴画面の「統計一覧」は qhako では出さない", () => {
    expect(showsIslandStatistics({ ruleset: "qhako" })).toBe(false);
    expect(showsIslandStatistics({ ruleset: "classic" })).toBe(true);
    expect(showsIslandStatistics(null)).toBe(false);
  });

  it("[Q34] 作戦本部の資源に単位を付ける", () => {
    expect(
      formatCampResources(
        { money: 1234, food: 1234, ore: 5, oil: 6, weapon: 7 },
        ja.format,
      ).map(([, text]) => text),
    ).toEqual(["1234億円", "123400トン", "5トン", "6万バレル", "7万トン"]);
  });

  it("[Y4] 開発画面の上に海域・宇宙と、陣営機能が有効なら陣営画面へのリンクを出す", () => {
    const hrefs = (s: {
      ruleset: string;
      allyFlg?: number;
      allyDisp?: number;
    }) => {
      const html = renderToStaticMarkup(
        createElement(
          MemoryRouter,
          null,
          createElement(OwnerLinks, { islandId: 3, settings: s, isJa: true }),
        ),
      );
      return [...html.matchAll(/href="([^"]+)"[^>]*>([^<]+)</g)].map((m) => [
        m[1],
        m[2],
      ]);
    };
    const base = [
      ["/ocean", "海域へ"],
      ["/space", "宇宙へ"],
    ];
    expect(hrefs({ ruleset: "qhako", allyFlg: 0, allyDisp: 1 })).toEqual(base);
    expect(hrefs({ ruleset: "qhako", allyFlg: 1, allyDisp: 0 })).toEqual(base);
    expect(hrefs({ ruleset: "qhako", allyFlg: 1, allyDisp: 1 })).toEqual([
      ...base,
      ["/camp?hq=3", "陣営画面へ"],
    ]);
    expect(hrefs({ ruleset: "classic" })).toEqual([]);
  });

  it("[Y5] ページ下部に hakojs と参考元の版・参考元・画像の配布元を出す", async () => {
    const render = (ruleset: string) =>
      renderToStaticMarkup(
        createElement(SiteFooterView, {
          info: { adminName: "", adminEmail: "", ruleset },
          cpu: null,
          adminLabel: "管理者：",
        }),
      );
    const html = render("qhako");
    expect(html).toContain(
      "hakojs（参考：究想の箱庭「みんなで歩む箱庭進化論」version5.54e）",
    );
    expect(html).toContain("参考元：究想の箱庭開発");
    expect(html).not.toContain("改造元：");
    expect([...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "http://www8.plala.or.jp/nayupon/",
      "http://t.pos.to/hako/",
      "http://www.propel.ne.jp/~yysky/",
      "http://www5b.biglobe.ne.jp/~k-e-i/i.html",
      "http://www.qoonet.com/hakoniwa.html",
      "http://color.2.pro.tok2.com/",
    ]);
    expect(html).not.toContain("管理者：");
    expect(render("classic")).toBe("");
    const app = setupApp(new Hakojima());
    const info = await (await app.request("/api/site-info")).json();
    expect(info.ruleset).toBe("qhako");
  });

  it("[Y6] 地名の集計表を、Perl の案内表示と同じ名前で数える", () => {
    const resolver = createMapTerrainLabelResolver(1, true, (k, v) =>
      ja.lands.name(k, v),
    );
    if (!resolver) throw new Error("集計表が出ない");
    const cells: Array<
      [{ kind: number; value: number; kind2?: number; fog?: boolean }, string]
    > = [
      [{ kind: L.Sea, value: 0, kind2: L.Town }, "海底都市"],
      [{ kind: L.Sea, value: 0, kind2: L.Farm }, "海底農場"],
      [{ kind: L.Sea, value: 0 }, "海"],
      [{ kind: L.Tower, value: 30 }, "商業"],
      [{ kind: L.WarpR, value: 1 }, "転移先装置 (右上)"],
      [{ kind: L.WarpR, value: 0 }, "転移先装置"],
      [{ kind: L.Myhome, value: 5 }, "マイホーム(２階建)"],
      [{ kind: L.Myhome, value: 6 }, "マイホーム(池付)"],
      [{ kind: L.Myhome, value: 11 }, "マイホーム(豪邸)"],
      [{ kind: L.Flower, value: 1 }, "花"],
      [{ kind: L.Flower, value: 13 }, "サボテン"],
      [{ kind: L.KInora, value: 0 }, "怪獣究想いのら"],
      [{ kind: L.GhostShip, value: 0 }, "海"],
      [{ kind: L.Monster, value: 2603 }, "荒地"],
      [{ kind: L.Megacity, value: 1 }, "巨大都市−南西"],
      [{ kind: L.Tower, value: 30, fog: true }, "濃霧"],
    ];
    for (const [cell, label] of cells) expect(resolver(cell)).toBe(label);
    // 海に見せている幽霊船は、海と同じ行に入る
    expect(
      computeTerrainCounts(
        [
          [
            { kind: L.Sea, value: 0 },
            { kind: L.GhostShip, value: 0 },
          ],
        ],
        resolver,
      ),
    ).toEqual([{ label: "海", count: 2, percent: 100 }]);
  });

  it("[Y6] 島の画面は URL の debug=番号 で集計表を出せる", () => {
    const qhako = { ruleset: "qhako", debug: 0 };
    expect(resolveMapDebugMode("1", qhako)).toBe(1);
    expect(resolveMapDebugMode(null, qhako)).toBe(0);
    expect(resolveMapDebugMode("", { ...qhako, debug: 1 })).toBe(1);
    expect(resolveMapDebugMode("1", { ruleset: "classic", debug: 0 })).toBe(0);
  });
});
