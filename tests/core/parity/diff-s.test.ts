import { afterEach, describe, expect, it, vi } from "vitest";
import Hakojima from "../../../src/core/Hakojima";
import { lands as Lands } from "../../../src/core/lands";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { turnMain } from "../../../src/core/turn/engine";
import { checkEditLandValue } from "../../../src/server/api";
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import {
  apiClient,
  ensureSettings,
  getMaintenanceHeaders,
  maintenanceFetch,
  setMaintenancePassword,
} from "../../../src/web/lib/api";
import { LAND_KIND_OPTIONS } from "../../../src/web/lib/landKindOptions";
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
        password: settings.masterPassword,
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
        password: settings.masterPassword,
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
        password: settings.masterPassword,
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

describe("[Z17] 地形変更は、名前と偽装の無い地図から選ぶ (Perl hako-make.cgi:1204-1280)", () => {
  it("地図は管理用のパスワードで認証したときだけ、偽装なしで返す", async () => {
    const { app, hako, post } = setupServer();
    const id = await mustCreateIsland(hako, "Mapped", "pw");
    const island = mustGetIsland(hako, id);
    island.lands[5][6] = { kind: Lands.Base, value: 77 };

    for (const password of ["", "wrong", "pw", settings.specialPassword]) {
      const res = await post("/api/maintenance/land-map", {
        password,
        islandId: id,
      });
      expect(res.status).toBe(403);
      expect(await res.json()).not.toHaveProperty("lands");
    }
    expect((await app.request("/api/maintenance/land-map")).status).toBe(404);

    const res = await post("/api/maintenance/land-map", {
      password: settings.masterPassword,
      islandId: id,
    });
    expect(res.status).toBe(200);
    const { lands } = (await res.json()) as { lands: unknown[][] };
    expect(lands[5][6]).toMatchObject({ kind: Lands.Base, value: 77 });
  });

  it("選択肢は、API が受け付ける地形と過不足なく一致する", () => {
    const accepted = Array.from({ length: 300 }, (_, kind) => kind).filter(
      (kind) => [0, 1, 10, 30].some((value) => checkEditLandValue(kind, value)),
    );
    const kinds = LAND_KIND_OPTIONS.map((opt) => Number(opt.kind));
    expect([...kinds].sort((a, b) => a - b)).toEqual(accepted);
  });
});

describe("[H2][Z27] メンテナンス中に使える範囲 (Perl hako-main.cgi:143-148, hako-top.cgi:20-24)", () => {
  async function setupLocked() {
    const ctx = setupServer();
    const id = await mustCreateIsland(ctx.hako, "Locked", "pw");
    ctx.hako.community.maintenanceLock = true;
    // 更新時刻を過ぎていてもターンは進まない
    ctx.hako.islandLastTime = Date.now() - settings.unitTime * 1000 * 5;
    return { ...ctx, id, turn: ctx.hako.islandTurn };
  }

  it("一般の人は、順位表・歴史・掲示板一覧・怪獣一覧・プロフィール・アクセス解析だけを読める", async () => {
    const { app, hako, post, id, turn } = await setupLocked();
    for (const path of [
      "/api/view-info",
      "/api/islands/names",
      "/api/ranking",
      "/api/stats",
      "/api/monsters",
      "/api/profiles",
      "/api/analyzer",
    ]) {
      const res = await app.request(path);
      expect([path, res.status]).toEqual([path, 200]);
      expect(res.headers.get("X-Maintenance")).toBe("1");
    }
    expect((await post("/api/history/logs", {})).status).toBe(200);
    expect((await post("/api/lbbs", {})).status).toBe(200);
    expect(
      (await post(`/api/profiles/${id}/get`, { password: "pw" })).status,
    ).toBe(200);

    for (const path of [
      "/api/islands",
      `/api/island/${id}`,
      "/api/commands",
      "/api/logs",
      "/api/ocean",
      "/api/space",
      "/api/exchange",
      "/api/camp",
      "/api/rules",
      "/api/debug",
    ]) {
      const res = await app.request(path);
      expect([path, res.status]).toEqual([path, 503]);
      expect(((await res.json()) as { errCode: string }).errCode).toBe(
        "MAINTENANCE",
      );
    }
    expect(hako.islandTurn).toBe(turn);
  });

  it("一般の人の書き込みは通らない", async () => {
    const { post, id } = await setupLocked();
    for (const [path, body] of [
      [`/api/island/${id}/login`, { password: "pw" }],
      [`/api/island/${id}/comment`, { password: "pw", comment: "x" }],
      [`/api/island/${id}/command/update`, { password: "pw", commands: [] }],
      [`/api/island/${id}/bbs`, { name: "a", message: "b", mode: "tourist" }],
      [`/api/profiles/${id}`, { password: "pw", bio: "x" }],
      ["/api/lbbs/post", { name: "a", message: "b" }],
      ["/api/ocean/bbs", { name: "a", message: "b" }],
      ["/api/island/new", { name: "N", password: "a", password2: "a" }],
    ] as const) {
      const res = await post(path, body);
      expect([path, res.status]).toEqual([path, 503]);
    }
  });

  it("管理人はマスターパスワードのヘッダで観光・開発も使え、ターンは進まない", async () => {
    const { app, hako, post, id, turn } = await setupLocked();
    const headers = { "x-master-password": settings.masterPassword };
    for (const path of ["/api/islands", `/api/island/${id}`, "/api/commands"]) {
      const res = await app.request(path, { headers });
      expect([path, res.status]).toEqual([path, 200]);
      // トップページは、これを見て管理人にもメンテナンス中と出す
      expect(res.headers.get("X-Maintenance")).toBe("1");
    }
    expect(
      (await post(`/api/island/${id}/login`, { password: "pw" }, headers))
        .status,
    ).toBe(200);
    expect(hako.islandTurn).toBe(turn);

    hako.community.maintenanceLock = false;
    hako.islandLastTime = Date.now();
    expect(
      (await app.request("/api/islands")).headers.get("X-Maintenance"),
    ).toBeNull();
  });

  it("classic では、これまでどおり一般の画面をすべて止める", async () => {
    applyRuleset("classic");
    const { app, hako } = setupServer();
    hako.community.maintenanceLock = true;
    expect((await app.request("/api/ranking")).status).toBe(503);
    expect((await app.request("/api/islands/names")).status).toBe(503);
  });

  it("画面は、管理人の認証をこのタブにだけ覚え、設定の取得は 503 の本文を使わない", async () => {
    const { app } = await setupLocked();
    const storage = () => {
      const map = new Map<string, string>();
      return {
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => void map.set(k, v),
        removeItem: (k: string) => void map.delete(k),
      };
    };
    vi.stubGlobal("localStorage", storage());
    vi.stubGlobal("sessionStorage", storage());
    vi.stubGlobal("fetch", (input: string, init?: RequestInit) =>
      app.request(input, init),
    );
    try {
      expect((await ensureSettings()).islandSize).toBe(settings.islandSize);
      expect((await maintenanceFetch("/api/rules")).status).toBe(503);
      setMaintenancePassword(settings.masterPassword);
      expect((await maintenanceFetch("/api/rules")).status).toBe(200);
      expect((await apiClient.api.islands.$get()).status).toBe(200);
      setMaintenancePassword("日本語");
      expect(getMaintenanceHeaders()).toEqual({});
      setMaintenancePassword(null);
      expect(getMaintenanceHeaders()).toEqual({});
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
