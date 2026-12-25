import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { normalizeCommandArgs } from "../../../src/core/commandArgs";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import { createNewIsland } from "../../../src/core/islandActions";
import { getIsland } from "../../../src/core/queries";
import {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import type { GameRepository } from "../../../src/server/db/repository";
import { shouldStoreCoord2 } from "../../../src/web/lib/commandEditor";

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
});
