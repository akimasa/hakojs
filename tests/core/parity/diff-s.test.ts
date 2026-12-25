import { afterEach, describe, expect, it } from "vitest";
import Hakojima from "../../../src/core/Hakojima";
import { lands as Lands } from "../../../src/core/lands";
import settings, { resetSettingsToDefaults } from "../../../src/core/settings";
import { turnMain } from "../../../src/core/turn/engine";
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import { mustCreateIsland, mustGetIsland } from "../../helpers/core";

afterEach(() => {
  resetSettingsToDefaults();
});

function setupServer() {
  const repo = openNodeRepository(":memory:");
  const hako = new Hakojima();
  const app = createApp(hako, repo);
  const post = (path: string, body: unknown, headers = {}) =>
    app.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  return { app, hako, repo, post };
}

describe("[Z1][Z2][Z16] 制裁は予約だけで、一覧と取り消しを確かめられる (Perl hako-make.cgi:960-1144)", () => {
  it("その場では実行せず、次のターンに番号どおりの制裁が起きる", async () => {
    const { hako, post } = setupServer();
    const id = await mustCreateIsland(hako, "Punished", "pw");
    const island = mustGetIsland(hako, id);
    island.lands[3][4] = { kind: Lands.Plains, value: 0 };
    const punish = (body: object) =>
      post("/api/maintenance/punish", {
        password: settings.specialPassword,
        islandId: id,
        x: 3,
        y: 4,
        ...body,
      });
    const queue = async () => {
      const res = await post("/api/maintenance/status", {
        password: settings.masterPassword,
      });
      return ((await res.json()) as { punishQueue: unknown[] }).punishQueue;
    };

    expect((await punish({ kind: 8, queued: false })).status).toBe(400);
    expect(await queue()).toEqual([]);

    expect((await punish({ kind: 8 })).status).toBe(200);
    expect(island.lands[3][4].kind).toBe(Lands.Plains);
    expect(await queue()).toEqual([
      expect.objectContaining({ islandId: id, kind: 8, x: 3, y: 4 }),
    ]);

    expect((await punish({ kind: 0 })).status).toBe(200);
    expect(await queue()).toEqual([]);

    await punish({ kind: 8 });
    turnMain(hako);
    expect(
      hako.logData.getLog().some((l) => l.log.includes("disaster.eruption")),
    ).toBe(true);
    expect(await queue()).toEqual([]);
  });

  it("予約の一覧は、マスターパスワードなしでは返さない", async () => {
    const { post } = setupServer();
    const res = await post("/api/maintenance/status", { password: "wrong" });
    expect(res.status).toBe(403);
    expect(await res.text()).not.toContain("punishQueue");
  });
});

describe("[Z3] プレゼントは資金と食料だけ (Perl hako-make.cgi:861-920)", () => {
  it("記念品は付かず、資金・食料とも0ならエラーになる", async () => {
    const { hako, post } = setupServer();
    const id = await mustCreateIsland(hako, "Gift", "pw");
    const island = mustGetIsland(hako, id);
    island.money = 100;
    const before = [...island.presents];
    const send = (body: object) =>
      post("/api/maintenance/present", {
        password: settings.specialPassword,
        islandId: id,
        ...body,
      });

    expect((await send({ money: 50, slot: 0, count: 1 })).status).toBe(200);
    expect(island.money).toBe(150);
    expect(island.presents).toEqual(before);

    expect((await send({ slot: 0, count: 1 })).status).toBe(400);
    expect((await send({ money: 0, food: 0, log: "に" })).status).toBe(400);
    expect(island.presents).toEqual(before);
  });
});

describe("[Z20] Battle Field のパスワードは必須で、確認入力と一致させる (Perl hako-make.cgi:50-65)", () => {
  it("空欄と不一致は、理由の分かるエラーになる", async () => {
    const { hako, post } = setupServer();
    const create = async (bfPassword: string, bfPassword2: string) => {
      const res = await post("/api/maintenance/bf", {
        password: settings.specialPassword,
        name: "BF1",
        preset: 1,
        bfPassword,
        bfPassword2,
      });
      return ((await res.json()) as { errCode?: string }).errCode;
    };
    expect(await create("", "")).toBe("PASSWORD_REQUIRED");
    expect(await create("a", "b")).toBe("PASSWORD_MISMATCH");
    expect(hako.islands).toHaveLength(0);
    expect(await create("a", "a")).toBeUndefined();
    expect(hako.islands).toHaveLength(1);
  });
});
