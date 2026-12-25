import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeCommandArgs } from "../../../src/core/commandArgs";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import * as Island from "../../../src/core/Island";
import { createNewIsland } from "../../../src/core/islandActions";
import { getCamouflagedIsland, getIsland } from "../../../src/core/queries";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import type { GameRepository } from "../../../src/server/db/repository";
import { CommandListPanel } from "../../../src/web/components/CommandListPanel";
import {
  fetchTargetMapIsland,
  fetchTargetSubmap,
} from "../../../src/web/components/TargetMapModal";
import { I18nProvider } from "../../../src/web/i18n/I18nContext";
import type {
  CommandDefMap,
  CommandItem,
  OwnerLoginResponse,
} from "../../../src/web/lib/api";
import {
  applyAutoWasteCommand,
  getCommandCategory,
  POPUP_QHAKO_BUILD_IDS,
  POPUP_QHAKO_DEVELOP_IDS,
  shouldStoreCoord2,
} from "../../../src/web/lib/commandEditor";
import {
  formatPlanIslandName,
  resolveInitialTargetId,
} from "../../../src/web/lib/islandList";
import { MONSTER_SPECIAL_DESC_JA } from "../../../src/web/lib/monsterSpecial";
import { SHIP_ROWS } from "../../../src/web/pages/HelpPage";
import { formatMonsterFound } from "../../../src/web/pages/HomePage";

const C = coms.coms;

describe("qhako 差分 N: 開発画面と表示", () => {
  const repos: GameRepository[] = [];

  beforeEach(() => {
    applyRuleset("qhako");
  });

  afterEach(() => {
    resetSettingsToDefaults();
    while (repos.length > 0) repos.pop()?.close();
  });

  async function setup() {
    const repo = openNodeRepository(":memory:");
    repos.push(repo);
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "N",
      password: "pw",
      password2: "pw",
    });
    if (!res.ok) throw new Error("島を作れない");
    const island = getIsland(hako, res.id);
    if (!island) throw new Error("島が無い");
    repo.saveAll(hako);
    const app = createApp(hako, repo);
    const post = (path: string, body: object) =>
      app.request(`/api/island/${island.id}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "pw", ...body }),
      });
    return { app, hako, island, post, repo };
  }

  it("[A3] 座標2はチェックに関係なく全命令に付き、サーバーにも残る", async () => {
    expect(shouldStoreCoord2("qhako")).toBe(true);
    expect(shouldStoreCoord2("classic")).toBe(false);
    expect(shouldStoreCoord2("classic", 1, 2)).toBe(true);

    const { island, post, repo } = await setup();
    const res = await post("command/update", {
      commands: [C.monument.id, C.smonument.id].map((kind) => ({
        kind,
        target: island.id,
        x: 1,
        y: 2,
        arg: 0,
        tx: 7,
        ty: 8,
      })),
    });
    expect(res.status).toBe(200);
    const restored = new Hakojima();
    repo.loadInto(restored);
    const saved = getIsland(restored, island.id)?.commands ?? [];
    expect(saved[0]).toMatchObject({ kind: C.monument.id, tx: 7, ty: 8 });
    expect(saved[1]).toMatchObject({ kind: C.smonument.id, tx: 7, ty: 8 });
  });

  it("[A4] 転移先装置の数量7以上は6(左上)に直して保存する", async () => {
    const cmd = (kind: number, arg: number) => ({
      kind,
      target: 0,
      x: 0,
      y: 0,
      arg,
    });
    const commands = [
      cmd(C.warp.id, 0),
      cmd(C.warp.id, 5),
      cmd(C.warp.id, 7),
      cmd(C.warp.id, 950),
      cmd(C.farm.id, 20),
    ];
    expect(normalizeCommandArgs(commands).map((c) => c.arg)).toEqual([
      0, 5, 6, 6, 20,
    ]);

    const { island, post } = await setup();
    const res = await post("command/update", { commands });
    expect(res.status).toBe(200);
    expect(island.commands.slice(0, 5).map((c) => c.arg)).toEqual([
      0, 5, 6, 6, 20,
    ]);
  });

  it("[A8] 霧で隠れた荒地と迷彩いのらも自動整地の対象に入る", async () => {
    const { island, post } = await setup();
    const L = Island.lands;
    for (const col of island.lands) {
      for (let y = 0; y < col.length; y++)
        col[y] = { kind: L.Plains, value: 0 };
    }
    const fogKind = settings.monsterSpecial.indexOf(8);
    island.lands[5][6] = { kind: L.Monster, value: fogKind * 100 + 5 };
    island.lands[4][6] = { kind: L.Waste, value: 1 };
    island.lands[6][6] = { kind: L.Monster, value: 2603 };
    // 霧の中でも温泉は対象外、霧の外の荒地は地図から拾う
    island.lands[5][5] = { kind: L.Waste, value: 10 };
    island.lands[0][0] = { kind: L.Waste, value: 0 };

    const res = await post("login", {});
    const data = (await res.json()).island as OwnerLoginResponse["island"];
    expect(data.lands[4][6]).toMatchObject({ kind: L.Plains, fog: true });
    expect(data.foggedWaste).toEqual([
      { x: 4, y: 6 },
      { x: 6, y: 6 },
    ]);
    const result = applyAutoWasteCommand(
      data.commands,
      0,
      data.lands,
      settings.islandSize,
      C.prepare.id,
      () => 0,
      { foggedWaste: data.foggedWaste },
    );
    const points = result.commands
      .filter((c) => c.kind === C.prepare.id)
      .map((c) => `${c.x},${c.y}`);
    expect(points.sort()).toEqual(["0,0", "4,6", "6,6"]);
  });

  it("[A9] 最後の計画番号で自動整地をしても計画は変わらない", () => {
    const lands = [[{ kind: Island.lands.Waste, value: 0 }]];
    const commands = [1, 2, 3].map((x) => ({
      kind: C.farm.id,
      target: 0,
      x,
      y: 0,
      arg: 0,
    }));
    const run = (index: number, ruleset: string) =>
      applyAutoWasteCommand(commands, index, lands, 1, C.prepare2.id, () => 0, {
        ruleset,
      }).commands.map((c) => c.kind);
    const { id: farm } = C.farm;
    const { id: prepare2 } = C.prepare2;
    expect(run(2, "qhako")).toEqual([farm, farm, farm]);
    expect(run(1, "qhako")).toEqual([farm, prepare2, farm]);
    expect(run(2, "classic")).toEqual([farm, farm, prepare2]);
  });

  it("[I8] 命令の分類は Perl の番号の範囲と同じ", () => {
    const develop = [C.plant, C.farm, C.factory, C.mountain, C.bank];
    for (const { id } of [...develop, C.buildPresent]) {
      expect(getCommandCategory(id)).toBe("develop");
      expect(getCommandCategory(id, "classic")).toBe("build");
    }
    expect(getCommandCategory(C.emigration.id)).toBe("manage");
    expect(getCommandCategory(C.shipSell.id)).toBe("manage");
    expect(getCommandCategory(C.shipBuild.id)).toBe("build");
    for (const { id } of [...develop, C.emigration]) {
      expect(POPUP_QHAKO_DEVELOP_IDS).toContain(id);
      expect(POPUP_QHAKO_BUILD_IDS).not.toContain(id);
    }
    expect(POPUP_QHAKO_BUILD_IDS).toContain(C.shipBuild.id);
    expect(POPUP_QHAKO_DEVELOP_IDS).not.toContain(C.shipBuild.id);
  });

  it("[I9] ヘルプの船の耐久・画像と怪獣の特殊能力が実際の処理と同じ", () => {
    const rows = new Map(
      SHIP_ROWS.map((r) => [
        r.nameJa,
        [r.icon, r.statJa.split(" / ")[0], r.statEn.split(" / ")[0]],
      ]),
    );
    // Perl init-game.cgi:603 (@HshipHP), 631-634 (@HshipImage)
    const expected: Array<[string, string, string]> = [
      ["海賊船", "ship01", "3"],
      ["海獣掃討艇", "ship02", "2"],
      ["イージス艦", "ship03", "4"],
      ["海底探査船", "ship04", "2"],
      ["幽霊船", "land0", "1"],
      ["宝船", "ship08", "1"],
      ["翼竜", "ship12", "4"],
      ["豪華客船", "ship15", "2"],
    ];
    for (const [name, image, hp] of expected) {
      expect(rows.get(name)).toEqual([
        `/img/${image}.gif`,
        `HP${hp}`,
        `HP ${hp}`,
      ]);
    }
    expect(MONSTER_SPECIAL_DESC_JA[5]).toContain("25%");
    expect(MONSTER_SPECIAL_DESC_JA[6]).toContain("命令の処理より先に移動");
    expect(MONSTER_SPECIAL_DESC_JA[7]).toContain("命令の処理より先に移動");
    expect(MONSTER_SPECIAL_DESC_JA[9]).toContain("全回復");
  });

  it("[L7] 宇宙ページの島別データに独立と関係の無い「不満度」を出さない", async () => {
    const { app, island } = await setup();
    island.spaceDissatisfaction = 12;
    const body = await (await app.request("/api/space")).json();
    expect(body.islands).toHaveLength(1);
    expect(body.islands[0]).not.toHaveProperty("spaceDissatisfaction");
  });

  it("[L12] 怪獣がいる島だけ島名の横に「(怪獣N)」を付ける", () => {
    expect(formatMonsterFound("qhako", 3, true)).toBe("(怪獣3)");
    expect(formatMonsterFound("qhako", 0, true)).toBe("");
    expect(formatMonsterFound("qhako", undefined, true)).toBe("");
    expect(formatMonsterFound("classic", 3, true)).toBe("");
  });

  it("[A12] 出口を失った地下を開発画面に出さず、番号は詰めない", async () => {
    const { island, post } = await setup();
    const grid = () =>
      [0, 1, 2].map(() => [0, 1, 2].map(() => ({ kind: 0, value: 0 })));
    island.underground = [
      { x: -1, y: -1, grid: grid() },
      { x: 3, y: 4, grid: grid() },
      { x: 5, y: 5, grid: grid() },
    ];
    island.lands[3][4] = { kind: Island.lands.Dokan, value: 0 };
    island.lands[5][5] = { kind: Island.lands.Waste, value: 0 };
    const res = await post("login", {});
    const data = (await res.json()).island as OwnerLoginResponse["island"];
    expect(data.underground.map((s) => [s.no, s.x, s.y])).toEqual([[3, 3, 4]]);
    expect(island.underground).toHaveLength(3);
  });

  it("[A18] トーナメントでは対戦相手が最初の目標になる", () => {
    const islands = [{ id: 1 }, { id: 2 }];
    expect(resolveInitialTargetId(1, 2, islands, true)).toBe(2);
    expect(resolveInitialTargetId(1, 2, islands, false)).toBe(1);
    expect(resolveInitialTargetId(1, null, islands, true)).toBe(1);
    expect(resolveInitialTargetId(1, 9, islands, true)).toBe(1);
  });

  it("[A21] 計画一覧の表示文を Perl に合わせる", () => {
    const cmd = (kind: number, arg: number) => ({
      kind,
      target: 2,
      x: 3,
      y: 4,
      arg,
    });
    const render = (command: CommandItem) =>
      renderToStaticMarkup(
        createElement(
          I18nProvider,
          null,
          createElement(CommandListPanel, {
            ownIslandId: 1,
            commands: [command],
            commandsMap: C as unknown as CommandDefMap,
            slotNumber: 1,
            commandsDirty: false,
            getIslandDisplayName: (id: number) => (id === 1 ? "自島" : "敵島"),
            onSelectSlot: () => {},
            onOpenQuantityPopup: () => {},
            onMoveCommand: () => {},
            onDeleteCommandAt: () => {},
            onExecuteAutoCommand: () => {},
          }),
        ),
      )
        .replace(/^.*01: (.*?)<\/button>.*$/s, "$1")
        .replace(/<[^>]*>/g, "");
    expect(render(cmd(C.sellOre.id, 0))).toBe("自島へ鉱石売却 (1)");
    expect(render(cmd(C.aidOre.id, 5))).toBe("敵島へ鉱石援助 (5)");
    expect(render(cmd(C.spyAgent.id, 3))).toBe("敵島(3, 4)へ工作員派遣");
    expect(render(cmd(C.sendSMonster.id, 0))).toBe(
      "敵島へS怪獣派遣 (メカいのら)",
    );
    expect(
      formatPlanIslandName(
        { id: 91, name: "BF" },
        { formatName: (name) => `${name}島` },
      ),
    ).toBe("BF島");
  });

  it("[A36] 自島の目標の地図も、開くたびにサーバーから取り直す", async () => {
    const { app, hako, island } = await setup();
    vi.stubGlobal(
      "fetch",
      (input: RequestInfo | URL, init?: RequestInit) =>
        app.request(String(input), init) as Promise<Response>,
    );
    try {
      island.lands[2][3] = { kind: Island.lands.Base, value: 0 };
      hako.islandTurn = 50;
      const own = await fetchTargetMapIsland(island.id, "pw");
      expect(own.own?.turn).toBe(50);
      expect(own.own?.island.lands[2][3].kind).toBe(Island.lands.Base);
      const failed = await fetchTargetMapIsland(island.id, "違う");
      expect(failed.error?.errCode).toBe("FORBIDDEN");
      const remote = await fetchTargetMapIsland(island.id, null);
      expect(remote.remote?.island.lands[2][3].kind).toBe(Island.lands.Forest);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("[A37] 目標の地図: 他の島の地下にも番号を付け、宇宙・海域は失敗を知らせる", async () => {
    const { hako, island } = await setup();
    const grid = [0, 1, 2].map(() =>
      [0, 1, 2].map(() => ({ kind: 0, value: 0 })),
    );
    island.underground = [
      { x: -1, y: -1, grid },
      { x: 3, y: 4, grid },
    ];
    island.lands[3][4] = { kind: Island.lands.Dokan, value: 0 };
    const visible = getCamouflagedIsland(hako, island.id)?.underground ?? [];
    expect(visible.map((s) => [s.no, s.x, s.y])).toEqual([[3, -1, -1]]);

    const respond = vi.fn<() => Promise<Response>>();
    vi.stubGlobal("fetch", respond);
    try {
      respond.mockResolvedValueOnce(
        new Response(JSON.stringify({ errCode: "MAINTENANCE" }), {
          status: 503,
        }),
      );
      expect((await fetchTargetSubmap("space")).error?.errCode).toBe(
        "MAINTENANCE",
      );
      respond.mockRejectedValueOnce(new Error("offline"));
      expect((await fetchTargetSubmap("ocean")).error).toEqual({});
      respond.mockResolvedValueOnce(new Response("{}", { status: 200 }));
      expect((await fetchTargetSubmap("ocean")).data).toEqual({});
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
