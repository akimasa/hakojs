import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Hakojima from "../../src/core/Hakojima";
import { createNewIsland } from "../../src/core/islandActions";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../src/core/settings";
import { createApp } from "../../src/server/app";
import { openNodeRepository } from "../../src/server/db/node-driver";
import type { GameRepository } from "../../src/server/db/repository";
import {
  apiClient,
  apiFetch,
  createApiClient,
  DEFAULT_ISLAND_ID_HEADER,
  DEFAULT_ISLAND_ID_STORAGE_KEY,
  getDefaultIslandHeaders,
  getDefaultIslandId,
  getOwnerIslandId,
  OWNER_ISLAND_ID_HEADER,
  OWNER_ISLAND_ID_STORAGE_KEY,
  setOwnerIslandId,
} from "../../src/web/lib/api";
import { persistCreatedIslandSession } from "../../src/web/pages/HomePage";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe("Web API client default island header (Perl hako-io.cgi:209-215 axeslog)", () => {
  const repos: GameRepository[] = [];

  beforeEach(() => {
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetSettingsToDefaults();
    while (repos.length > 0) {
      repos.pop()?.close();
    }
  });

  it("extracts valid positive integer islandid from localStorage and ignores unset/invalid values", () => {
    expect(getDefaultIslandId()).toBeUndefined();
    expect(getDefaultIslandHeaders()).toEqual({});

    localStorage.setItem(DEFAULT_ISLAND_ID_STORAGE_KEY, "7");
    expect(getDefaultIslandId()).toBe("7");
    expect(getDefaultIslandHeaders()).toEqual({
      [DEFAULT_ISLAND_ID_HEADER]: "7",
    });

    localStorage.setItem(DEFAULT_ISLAND_ID_STORAGE_KEY, " 42 ");
    expect(getDefaultIslandId()).toBe("42");

    for (const invalid of ["", "   ", "0", "-5", "abc", "12abc"]) {
      localStorage.setItem(DEFAULT_ISLAND_ID_STORAGE_KEY, invalid);
      expect(getDefaultIslandId()).toBeUndefined();
      expect(getDefaultIslandHeaders()).toEqual({});
    }
  });

  it("returns empty headers safely when localStorage is unavailable", () => {
    vi.stubGlobal("localStorage", undefined);
    expect(getDefaultIslandId()).toBeUndefined();
    expect(getDefaultIslandHeaders()).toEqual({});
  });

  it("attaches x-default-island-id dynamically on apiClient requests only when islandid is set", async () => {
    const capturedHeaders: Headers[] = [];
    const mockFetch = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedHeaders.push(new Headers(init?.headers));
        return new Response(JSON.stringify({ islands: [], settings: {} }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    );
    vi.stubGlobal("fetch", mockFetch);

    // 未設定時はヘッダを付与しない
    await apiClient.api.islands.$get();
    expect(capturedHeaders[0]?.has(DEFAULT_ISLAND_ID_HEADER)).toBe(false);

    // 自島ID設定時は x-default-island-id を自動付与
    localStorage.setItem(DEFAULT_ISLAND_ID_STORAGE_KEY, "3");
    await apiClient.api.island[":id"].$get({ param: { id: "5" } });
    expect(capturedHeaders[1]?.get(DEFAULT_ISLAND_ID_HEADER)).toBe("3");

    // 削除後は再び付与されない
    localStorage.removeItem(DEFAULT_ISLAND_ID_STORAGE_KEY);
    await apiClient.api.island[":id"].$get({ param: { id: "5" } });
    expect(capturedHeaders[2]?.has(DEFAULT_ISLAND_ID_HEADER)).toBe(false);
  });

  it("attaches x-default-island-id on apiFetch without overriding an explicit header", async () => {
    const capturedHeaders: Headers[] = [];
    const mockFetch = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedHeaders.push(new Headers(init?.headers));
        return new Response("ok", { status: 200 });
      },
    );
    vi.stubGlobal("fetch", mockFetch);

    // 未設定時
    await apiFetch("/api/camp");
    expect(capturedHeaders[0]?.has(DEFAULT_ISLAND_ID_HEADER)).toBe(false);

    // 設定時
    localStorage.setItem(DEFAULT_ISLAND_ID_STORAGE_KEY, "9");
    await apiFetch("/api/camp");
    expect(capturedHeaders[1]?.get(DEFAULT_ISLAND_ID_HEADER)).toBe("9");

    // 明示指定時は上書きしない
    await apiFetch("/api/camp", {
      headers: { [DEFAULT_ISLAND_ID_HEADER]: "2" },
    });
    expect(capturedHeaders[2]?.get(DEFAULT_ISLAND_ID_HEADER)).toBe("2");
  });

  it("records defaultID=>currentID transition in server axeslog when viewing another island with topAxes=1", async () => {
    applyRuleset("qhako");
    settings.topAxes = 1;

    const repo = openNodeRepository(":memory:");
    repos.push(repo);
    const hako = new Hakojima();
    const islA = await createNewIsland(hako, {
      name: "Alpha",
      password: "pwA",
      password2: "pwA",
      ownerName: "",
    });
    const islB = await createNewIsland(hako, {
      name: "Beta",
      password: "pwB",
      password2: "pwB",
      ownerName: "",
    });
    expect(islA.ok && islB.ok).toBe(true);
    if (!islA.ok || !islB.ok) return;
    repo.saveAll(hako);

    const app = createApp(hako, repo);
    const client = createApiClient("http://localhost", {
      fetch: (input: RequestInfo | URL, init?: RequestInit) =>
        app.fetch(new Request(input, init)),
    });

    localStorage.setItem(DEFAULT_ISLAND_ID_STORAGE_KEY, String(islA.id));

    // 他島開発ログイン -> "$defaultID=>$HcurrentID" (Perl $HtopAxes == 1 は owner 遷移で記録)
    const resOther = await client.api.island[":id"].login.$post({
      param: { id: String(islB.id) },
      json: { password: "pwB" },
    });
    expect(resOther.status).toBe(200);
    expect(hako.community.accessStats.recent[0]?.islandId).toBe(
      `${islA.id}=>${islB.id}`,
    );

    // 自島開発ログイン -> "$defaultID"
    const resOwn = await client.api.island[":id"].login.$post({
      param: { id: String(islA.id) },
      json: { password: "pwA" },
    });
    expect(resOwn.status).toBe(200);
    expect(hako.community.accessStats.recent[0]?.islandId).toBe(islA.id);
  });

  it("stores owner_island_id in localStorage, sends x-owner-island-id, and enforces server checkID without cookies (M04)", async () => {
    applyRuleset("qhako");
    const repo = openNodeRepository(":memory:");
    repos.push(repo);
    const hako = new Hakojima();
    const islA = await createNewIsland(hako, {
      name: "OwnA",
      password: "pwA",
      password2: "pwA",
      ownerName: "",
    });
    const islB = await createNewIsland(hako, {
      name: "OwnB",
      password: "pwB",
      password2: "pwB",
      ownerName: "",
    });
    expect(islA.ok && islB.ok).toBe(true);
    if (!islA.ok || !islB.ok) return;
    repo.saveAll(hako);

    const app = createApp(hako, repo);
    const client = createApiClient("http://localhost", {
      fetch: (input: RequestInfo | URL, init?: RequestInit) =>
        app.fetch(new Request(input, init)),
    });

    expect(getOwnerIslandId()).toBeUndefined();
    const loginA = await client.api.island[":id"].login.$post({
      param: { id: String(islA.id) },
      json: { password: "pwA" },
    });
    expect(loginA.status).toBe(200);
    expect(loginA.headers.get("set-cookie")).toBeNull();

    // ログイン成功後に localStorage へ owner_island_id を保存
    setOwnerIslandId(islA.id);
    expect(localStorage.getItem(OWNER_ISLAND_ID_STORAGE_KEY)).toBe(
      String(islA.id),
    );
    expect(getOwnerIslandId()).toBe(String(islA.id));
    expect(getDefaultIslandHeaders()).toEqual({
      [OWNER_ISLAND_ID_HEADER]: String(islA.id),
    });

    // 別島を選択して islandid が上書きされても owner_island_id により重複ログインが 403 拒否され、
    // かつ axeslog には x-owner-island-id 優先で "A=>B" が記録される (M04 + M37)
    localStorage.setItem(DEFAULT_ISLAND_ID_STORAGE_KEY, String(islB.id));
    const blockedB = await client.api.island[":id"].login.$post({
      param: { id: String(islB.id) },
      json: { password: "pwB" },
    });
    expect(blockedB.status).toBe(403);
    expect(
      hako.community.accessStats.byIsland?.[`${islA.id}=>${islB.id}`],
    ).toBe(1);

    // 自島への再ログインは許可される
    const allowedA = await client.api.island[":id"].login.$post({
      param: { id: String(islA.id) },
      json: { password: "pwA" },
    });
    expect(allowedA.status).toBe(200);

    // M36: 新規島を作成して persistCreatedIslandSession を呼ぶと owner_island_id も新島IDへ更新され、
    // 旧島ID残存による 403 に阻まれず新島へログインできる
    const islC = await createNewIsland(hako, {
      name: "ReEntryC",
      password: "pwC",
      password2: "pwC",
      ownerName: "",
    });
    expect(islC.ok).toBe(true);
    if (!islC.ok) return;
    repo.saveAll(hako);

    persistCreatedIslandSession(islC.id, "pwC");
    expect(getOwnerIslandId()).toBe(String(islC.id));
    const loginNewC = await client.api.island[":id"].login.$post({
      param: { id: String(islC.id) },
      json: { password: "pwC" },
    });
    expect(loginNewC.status).toBe(200);
  });
});
