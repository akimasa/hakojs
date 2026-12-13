import { afterEach, beforeEach, describe, expect, it } from "vitest";
import coms from "../../src/core/coms";
import Hakojima from "../../src/core/Hakojima";
import { encodeShipValue } from "../../src/core/hex";
import { lands as LandKind } from "../../src/core/Island";
import { createNewIsland } from "../../src/core/islandActions";
import * as lib from "../../src/core/lib";
import { getCamouflagedIsland, getIsland } from "../../src/core/queries";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../src/core/settings";
import { loadSnapshot, serializeSnapshot } from "../../src/core/snapshot";
import { turnMain } from "../../src/core/turn/engine";
import { formatHistoryText, formatLogText, getLocale } from "../../src/i18n";
import { createApp } from "../../src/server/app";
import { openNodeRepository } from "../../src/server/db/node-driver";
import type { GameRepository } from "../../src/server/db/repository";

async function mustCreateIsland(
  hako: Hakojima,
  name: string,
  password = "pw",
): Promise<number> {
  const res = await createNewIsland(hako, {
    name,
    password,
    password2: password,
  });
  if (!res.ok) {
    throw new Error(`Expected createNewIsland(${name}) to succeed: ${res.err}`);
  }
  return res.id;
}

describe("Hono API routes", () => {
  const repos: GameRepository[] = [];
  const origDebug = settings.debug;
  const origMasterPassword = settings.masterPassword;

  function setupServer() {
    const repo = openNodeRepository(":memory:");
    repos.push(repo);
    const hako = new Hakojima();
    repo.saveAll(hako);
    const app = createApp(hako, repo);
    return { app, hako, repo };
  }

  beforeEach(() => {
    applyRuleset("classic");
  });

  afterEach(() => {
    resetSettingsToDefaults();
    settings.debug = origDebug;
    settings.masterPassword = origMasterPassword;
    while (repos.length > 0) {
      repos.pop()?.close();
    }
  });

  it("handles full island lifecycle: create, summary, tourism, login, command update, and debug turn", async () => {
    const { app, repo } = setupServer();

    const initRes = await app.request("/api/islands");
    expect(initRes.status).toBe(200);
    const initBody = await initRes.json();
    expect(initBody.islands).toEqual([]);

    const badCreateRes = await app.request("/api/island/new", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Test", password: "pw1", password2: "pw2" }),
    });
    expect(badCreateRes.status).toBe(400);
    const badCreateBody = (await badCreateRes.json()) as {
      errCode?: string;
      err?: string;
    };
    expect(badCreateBody.errCode).toBe("PASSWORD_MISMATCH");

    const createRes = await app.request("/api/island/new", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "TestIsland",
        password: "mypassword",
        password2: "mypassword",
      }),
    });
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as { id: number };
    expect(created.id).toBe(1);

    const viewRes = await app.request(`/api/island/${created.id}`);
    expect(viewRes.status).toBe(200);
    const viewBody = await viewRes.json();
    expect(viewBody.island.name).toBe("TestIsland");
    expect(viewBody.island.password).toBeUndefined();
    expect(viewBody.island.rank).toBe(1);
    expect(viewBody.island.money).toEqual({ kind: "below", value: 500 });

    const notFoundRes = await app.request("/api/island/999");
    expect(notFoundRes.status).toBe(404);
    expect(await notFoundRes.json()).toMatchObject({
      errCode: "ISLAND_NOT_FOUND",
    });

    const badLoginRes = await app.request(`/api/island/${created.id}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "wrong" }),
    });
    expect(badLoginRes.status).toBe(403);
    expect(await badLoginRes.json()).toMatchObject({ errCode: "FORBIDDEN" });

    const loginRes = await app.request(`/api/island/${created.id}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "mypassword" }),
    });
    expect(loginRes.status).toBe(200);
    const loginBody = await loginRes.json();
    expect(loginBody.island.commands.length).toBeGreaterThan(0);
    expect(typeof loginBody.island.money).toBe("number");
    expect(loginBody.island.rank).toBe(1);

    // Reject auto / invalid command kinds
    const invalidCmdRes = await app.request(
      `/api/island/${created.id}/command/update`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password: "mypassword",
          commands: [{ kind: 61, target: 0, x: 0, y: 0, arg: 0 }],
        }),
      },
    );
    expect(invalidCmdRes.status).toBe(400);
    expect(await invalidCmdRes.json()).toMatchObject({
      errCode: "INVALID_COMMAND",
    });

    // Update commands -> 200 and persisted in SQLite
    const nextCommands = [...loginBody.island.commands];
    nextCommands[0] = {
      kind: coms.coms.prepare.id,
      target: created.id,
      x: 5,
      y: 5,
      arg: 1,
    };
    const updateRes = await app.request(
      `/api/island/${created.id}/command/update`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password: "mypassword",
          commands: nextCommands,
        }),
      },
    );
    expect(updateRes.status).toBe(200);

    const restored = new Hakojima();
    repo.loadInto(restored);
    expect(getIsland(restored, created.id)?.commands[0]).toEqual(
      nextCommands[0],
    );

    settings.debug = 1;
    const debugRes = await app.request("/api/debug");
    expect(debugRes.status).toBe(200);

    settings.debug = 0;
    const debugOffRes = await app.request("/api/debug");
    expect(debugOffRes.status).toBe(403);
    expect(await debugOffRes.json()).toMatchObject({
      errCode: "DEBUG_DISABLED",
    });

    const afterTurn = new Hakojima();
    repo.loadInto(afterTurn);
    expect(afterTurn.islandTurn).toBe(2);
  });

  it("filters secret logs from public endpoints and exposes them only to authenticated owner", async () => {
    const { app, hako } = setupServer();
    const id = await mustCreateIsland(hako, "SecretIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;
    isl.lands[5][5] = { kind: 2, value: 0 };
    isl.commands[0] = {
      kind: coms.coms.haribote.id,
      target: id,
      x: 5,
      y: 5,
      arg: 0,
    };
    turnMain(hako);

    const jaLocale = getLocale("ja");
    const enLocale = getLocale("en");

    const logsRes = await app.request("/api/logs");
    const pubLogs = (await logsRes.json()) as Array<{
      secret: boolean;
      log: string;
    }>;
    expect(pubLogs.every((l) => !l.secret)).toBe(true);
    expect(
      pubLogs.some((l) =>
        formatLogText(l.log, jaLocale).includes("ハリボテ設置"),
      ),
    ).toBe(false);

    const tourRes = await app.request(`/api/island/${id}`);
    const tourBody = (await tourRes.json()) as {
      logs: Array<{ secret: boolean; log: string }>;
    };
    expect(tourBody.logs.every((l) => !l.secret)).toBe(true);

    const ownerRes = await app.request(`/api/island/${id}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "pw" }),
    });
    const ownerBody = (await ownerRes.json()) as {
      logs: Array<{ secret: boolean; log: string }>;
    };
    expect(
      ownerBody.logs.some(
        (l) =>
          l.secret &&
          formatLogText(l.log, jaLocale).includes("ハリボテ設置") &&
          formatLogText(l.log, enLocale).includes("Build Decoy"),
      ),
    ).toBe(true);
  });

  it("supports comment, change info, BBS, history, auto-turn, and maintenance routes", async () => {
    const { app, hako } = setupServer();
    const id = await mustCreateIsland(hako, "OwnerIsl", "pw1");

    // History check
    const histRes = await app.request("/api/history");
    expect(histRes.status).toBe(200);
    const histBody = (await histRes.json()) as Array<{
      turn: number;
      log: string;
    }>;
    expect(
      histBody.some((h) =>
        formatHistoryText(h.log, getLocale("ja")).includes("OwnerIsl島"),
      ),
    ).toBe(true);

    // Comment update
    const commentRes = await app.request(`/api/island/${id}/comment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "pw1", comment: "ようこそ" }),
    });
    expect(commentRes.status).toBe(200);

    // Change info using specialPassword
    const changeRes = await app.request(`/api/island/${id}/change`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "RenamedIsl",
        oldPassword: settings.specialPassword,
        password: "pw2",
        password2: "pw2",
      }),
    });
    expect(changeRes.status).toBe(200);
    expect(getIsland(hako, id)?.name).toBe("RenamedIsl");

    // BBS post & delete
    const bbsRes = await app.request(`/api/island/${id}/bbs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "tourist",
        name: "Visitor",
        message: "Hi!",
      }),
    });
    expect(bbsRes.status).toBe(200);
    const delBbsRes = await app.request(`/api/island/${id}/bbs/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ index: 0, password: "pw2" }),
    });
    expect(delBbsRes.status).toBe(200);

    // Maintenance auth check
    const badMente = await app.request("/api/maintenance/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "wrong" }),
    });
    expect(badMente.status).toBe(403);
    expect(await badMente.json()).toMatchObject({
      errCode: "MASTER_PASSWORD_INVALID",
    });

    // Maintenance backup + time backdate -> auto-turn on /api/islands
    const bkRes = await app.request("/api/maintenance/backup/create", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(bkRes.status).toBe(200);

    const oldTime = Date.now() - settings.unitTime * 1000 - 1000;
    const timeRes = await app.request("/api/maintenance/time", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandLastTime: oldTime,
      }),
    });
    expect(timeRes.status).toBe(200);

    const summaryRes = await app.request("/api/islands");
    const summaryBody = (await summaryRes.json()) as { islandTurn: number };
    expect(summaryBody.islandTurn).toBe(2);

    // Restore backup -> back to turn 1
    const restoreRes = await app.request("/api/maintenance/backup/restore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword, slot: 0 }),
    });
    expect(restoreRes.status).toBe(200);
    expect(hako.islandTurn).toBe(1);

    // Reset
    const resetRes = await app.request("/api/maintenance/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(resetRes.status).toBe(200);
    expect(hako.islands).toHaveLength(0);
  });

  it("serializes concurrent /api/island/new requests with the same name so only one succeeds", async () => {
    const { app, hako, repo } = setupServer();

    const responses = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        app.request("/api/island/new", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "RaceIsland",
            password: `pw-${idx}`,
            password2: `pw-${idx}`,
          }),
        }),
      ),
    );

    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(statuses.filter((s) => s === 400)).toHaveLength(4);

    const bodies = await Promise.all(
      responses.map(
        (r) => r.json() as Promise<{ id?: number; errCode?: string }>,
      ),
    );
    expect(
      bodies.filter((b) => b.errCode === "ISLAND_NAME_TAKEN"),
    ).toHaveLength(4);
    expect(hako.islands).toHaveLength(1);

    const restored = new Hakojima();
    repo.loadInto(restored);
    expect(restored.islands).toHaveLength(1);
    expect(restored.islands[0]?.name).toBe("RaceIsland");
  });

  it("serializes concurrent distinct island creations and command/debug writes without conflicts", async () => {
    const { app, hako, repo } = setupServer();
    settings.debug = 1;

    const createResponses = await Promise.all([
      app.request("/api/island/new", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "One", password: "pw", password2: "pw" }),
      }),
      app.request("/api/island/new", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Two", password: "pw", password2: "pw" }),
      }),
      app.request("/api/island/new", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Three",
          password: "pw",
          password2: "pw",
        }),
      }),
    ]);

    expect(createResponses.every((r) => r.status === 200)).toBe(true);
    const createdBodies = await Promise.all(
      createResponses.map((r) => r.json() as Promise<{ id: number }>),
    );
    expect(createdBodies.map((b) => b.id).sort((a, b) => a - b)).toEqual([
      1, 2, 3,
    ]);

    const [cmdRes, debugRes] = await Promise.all([
      app.request("/api/island/1/command/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password: "pw",
          commands: [
            { kind: coms.coms.prepare.id, target: 1, x: 1, y: 1, arg: 1 },
          ],
        }),
      }),
      app.request("/api/debug"),
    ]);

    expect(cmdRes.status).toBe(200);
    expect(debugRes.status).toBe(200);
    expect(hako.islandTurn).toBe(2);

    const restored = new Hakojima();
    repo.loadInto(restored);
    expect(restored.islands).toHaveLength(3);
    expect(restored.islandTurn).toBe(2);
  });

  it("authenticates maintenance endpoints when masterPassword is pbkdf2-hashed", async () => {
    const { app } = setupServer();
    settings.masterPassword = await lib.encodeSecretPassword("secret-master");

    const failRes = await app.request("/api/maintenance/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "wrong" }),
    });
    expect(failRes.status).toBe(403);

    const okRes = await app.request("/api/maintenance/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "secret-master" }),
    });
    expect(okRes.status).toBe(200);
  });

  it("accepts 16x16 coordinates, 30 command slots, and tx/ty in qhako ruleset", async () => {
    applyRuleset("qhako");
    const { app, hako, repo } = setupServer();
    const id = await mustCreateIsland(hako, "QhakoApi", "pw");
    repo.saveAll(hako);

    const commands = Array.from({ length: 30 }, (_, idx) =>
      idx === 0
        ? {
            kind: coms.coms.prepare.id,
            target: id,
            x: 15,
            y: 15,
            arg: 0,
            tx: 14,
            ty: 13,
          }
        : {
            kind: coms.coms.donothing.id,
            target: 0,
            x: 0,
            y: 0,
            arg: 0,
          },
    );

    const res = await app.request(`/api/island/${id}/command/update`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "pw", commands }),
    });
    expect(res.status).toBe(200);

    const restored = new Hakojima();
    repo.loadInto(restored);
    const isl = getIsland(restored, id);
    expect(isl?.commands).toHaveLength(30);
    expect(isl?.commands[0]).toMatchObject({
      x: 15,
      y: 15,
      tx: 14,
      ty: 13,
    });
  });

  it("supports authenticated visit endpoint (/api/island/:id/visit) revealing own ships", async () => {
    applyRuleset("qhako");
    const { app, hako, repo } = setupServer();
    const idA = await mustCreateIsland(hako, "Viewer", "viewer-pw");
    const idB = await mustCreateIsland(hako, "Target", "target-pw");
    const targetIsl = getIsland(hako, idB);
    expect(targetIsl).toBeDefined();
    if (!targetIsl) return;

    targetIsl.lands[0][0] = {
      kind: LandKind.GhostShip,
      value: encodeShipValue(1, 3, idA),
      kind2: LandKind.Oil,
      value2: 0,
    };
    repo.saveAll(hako);

    const pubRes = await app.request(`/api/island/${idB}`);
    expect(pubRes.status).toBe(200);
    const pubJson = (await pubRes.json()) as {
      island: { lands: Array<Array<{ kind: number }>> };
    };
    expect(pubJson.island.lands[0][0].kind).toBe(LandKind.Sea);

    const authRes = await app.request(`/api/island/${idB}/visit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ viewerIslandId: idA, password: "viewer-pw" }),
    });
    expect(authRes.status).toBe(200);
    const authJson = (await authRes.json()) as {
      island: { lands: Array<Array<{ kind: number; kind2?: number }>> };
    };
    expect(authJson.island.lands[0][0].kind).toBe(LandKind.GhostShip);
    expect(authJson.island.lands[0][0].kind2).toBe(LandKind.Oil);
  });

  it("serves /api/ocean, /api/space, and /api/monsters endpoints", async () => {
    applyRuleset("qhako");
    const { app, hako, repo } = setupServer();
    const id = await mustCreateIsland(hako, "MultiLayer", "pw");
    const isl = getIsland(hako, id);
    if (!isl) return;
    isl.petMonster = {
      name: "PetOne",
      imageUrl: "",
      kind: 1,
      hp: 20,
      maxHp: 20,
      atk: 8,
      def: 6,
      spd: 6,
      exp: 0,
      stage: 0,
      special: 0,
      away: false,
      wins: 0,
    };
    repo.saveAll(hako);

    const oceanRes = await app.request("/api/ocean");
    expect(oceanRes.status).toBe(200);
    const oceanJson = (await oceanRes.json()) as {
      oceanMap: { size: number };
    };
    expect(oceanJson.oceanMap.size).toBe(12);

    const spaceRes = await app.request("/api/space");
    expect(spaceRes.status).toBe(200);
    const spaceJson = (await spaceRes.json()) as {
      spaceMap: { size: number };
    };
    expect(spaceJson.spaceMap.size).toBe(16);

    const monsRes = await app.request("/api/monsters");
    expect(monsRes.status).toBe(200);
    const monsJson = (await monsRes.json()) as {
      monsters: Array<{ monster: { name: string } }>;
    };
    expect(monsJson.monsters).toHaveLength(1);
    expect(monsJson.monsters[0]?.monster.name).toBe("PetOne");
  });

  it("supports Phase 5 community endpoints: exchange, camp HQ, profiles, lbbs, maintenance lock/freeze/edit, and analyzer", async () => {
    applyRuleset("qhako");
    const { app, hako, repo } = setupServer();
    const idA = await mustCreateIsland(hako, "CampA1", "pwA");
    const idB = await mustCreateIsland(hako, "CampA2", "pwB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) return;

    settings.allyFlg = 1;
    islA.ally = 1;
    islB.ally = 1;
    islA.ore = 100;
    repo.saveAll(hako);

    // 陣営作戦本部：同陣営の資源・先頭15コマンド閲覧
    const hqRes = await app.request("/api/camp/hq", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ islandId: idA, password: "pwA" }),
    });
    expect(hqRes.status).toBe(200);
    const hqJson = (await hqRes.json()) as {
      ally: number;
      allies: Array<{ id: number; commands: unknown[] }>;
    };
    expect(hqJson.ally).toBe(1);
    expect(hqJson.allies).toHaveLength(2);
    expect(hqJson.allies[0]?.commands).toHaveLength(15);

    // 取引所出品 API
    const offerRes = await app.request("/api/exchange/offer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        islandId: idA,
        password: "pwA",
        sellResource: "ore",
        sellAmount: 20,
        wantResource: "money",
        wantAmount: 50,
      }),
    });
    expect(offerRes.status).toBe(200);

    // プロフィール更新（hideProfile=true の島は一覧に出ない）
    const profRes = await app.request(`/api/profiles/${idB}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: "pwB",
        bio: "hidden",
        myhomeImage: "",
        customBg: "",
        customCss: "",
        hideProfile: true,
      }),
    });
    expect(profRes.status).toBe(200);
    const profListRes = await app.request("/api/profiles");
    const profListJson = (await profListListJson(profListRes)) as {
      profiles: Array<{ islandId: number }>;
    };
    expect(profListJson.profiles.some((p) => p.islandId === idB)).toBe(false);

    // メンテナンスロック: 一般エンドポイントは 503、メンテナンスは 200
    const lockRes = await app.request("/api/maintenance/lock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        maintenanceLock: true,
      }),
    });
    expect(lockRes.status).toBe(200);

    const lockedSummary = await app.request("/api/islands");
    expect(lockedSummary.status).toBe(503);

    const analyzerBlockedRes = await app.request("/api/analyzer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "wrong-password" }),
    });
    expect(analyzerBlockedRes.status).toBe(503);

    const analyzerRes = await app.request("/api/analyzer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(analyzerRes.status).toBe(200); // body.password がマスターパスワードならメンテナンスロック中でもバイパス

    // ロック解除 -> アクセス解析 200
    await app.request("/api/maintenance/lock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        maintenanceLock: false,
      }),
    });
    const analyzerOk = await app.request("/api/analyzer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(analyzerOk.status).toBe(200);
    const statsJson = (await analyzerOk.json()) as { total: number };
    expect(statsJson.total).toBeGreaterThan(0);

    // 管理人あずかり (freeze) & 地形編集
    const freezeRes = await app.request("/api/maintenance/freeze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
      }),
    });
    expect(freezeRes.status).toBe(200);
    expect(getIsland(hako, idA)?.predelete).toBe(true);
  });

  it("serves /api/rules and updates island settings via /api/island/:id/settings", async () => {
    applyRuleset("qhako");
    const { app, hako } = setupServer();
    const id = await mustCreateIsland(hako, "SettingsIsl", "pw-set");

    const rulesRes = await app.request("/api/rules");
    expect(rulesRes.status).toBe(200);
    const rulesJson = (await rulesRes.json()) as {
      ruleset: string;
      gameMode: string;
      disasters: Record<string, number>;
    };
    expect(rulesJson.ruleset).toBe("qhako");
    expect(rulesJson.gameMode).toBe("normal");
    expect(rulesJson.disasters).toBeDefined();

    const setRes = await app.request(`/api/island/${id}/settings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: "pw-set",
        // bit 0..2 (5) は一時フラグのためマスクされ、永続ビット (24 = 0x18) のみ反映される (M10)
        orderFlags: 24 | 5,
        ownerName: "Tester",
        commentLabels: ["VIP", "Test"],
      }),
    });
    expect(setRes.status).toBe(200);
    const setJson = (await setRes.json()) as {
      ok: boolean;
      orderFlags: number;
    };
    expect(setJson.orderFlags).toBe(24);
    const isl = getIsland(hako, id);
    expect(isl?.orderFlags).toBe(24);
    expect(isl?.ownerName).toBe("Tester");
    expect(isl?.commentLabels).toEqual(["VIP", "Test"]);
  });

  it("supports advanced BBS (public/secret/ally_secret/anon, foreigner auth & self-delete, GUEST/admin), detailed profile sanitization, ownerName, and top/island metrics", async () => {
    applyRuleset("qhako");
    const { app, hako } = setupServer();

    // Create islands with ownerName
    const createA = await app.request("/api/island/new", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Alpha",
        password: "pw-a",
        password2: "pw-a",
        ownerName: "OwnerA",
      }),
    });
    expect(createA.status).toBe(200);
    const { id: idA } = (await createA.json()) as { id: number };
    const idB = await mustCreateIsland(hako, "Beta", "pw-b");
    const idC = await mustCreateIsland(hako, "Gamma", "pw-c");

    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    const islC = getIsland(hako, idC);
    expect(islA?.ownerName).toBe("OwnerA");
    if (islA && islB && islC) {
      islA.ally = 1;
      islB.ally = 1;
      islC.ally = 2;
      islA.weather = 1134; // today = 3 (WEATHER_FOG)
    }

    // Foreigner secret post by Beta on Alpha's BBS
    const postSecret = await app.request(`/api/island/${idA}/bbs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "foreigner",
        postType: "secret",
        name: "BetaOwner",
        message: "Top Secret Plan",
        foreignerId: idB,
        password: "pw-b",
      }),
    });
    expect(postSecret.status).toBe(200);

    // Foreigner ally_secret post by Beta on Alpha's BBS
    const postAlly = await app.request(`/api/island/${idA}/bbs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "foreigner",
        postType: "ally_secret",
        name: "BetaOwner",
        message: "Camp Only Msg",
        foreignerId: idB,
        password: "pw-b",
      }),
    });
    expect(postAlly.status).toBe(200);

    // GUEST post & Anon post
    const postGuest = await app.request(`/api/island/${idA}/bbs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "foreigner",
        postType: "public",
        name: "Visitor",
        message: "Hello Guest",
        password: settings.guestPassword ?? "guest",
      }),
    });
    expect(postGuest.status).toBe(200);

    settings.lbbsAnon = 1;
    const postAnon = await app.request(`/api/island/${idA}/bbs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "tourist",
        postType: "anon",
        name: "",
        message: "Secretive Anon",
      }),
    });
    expect(postAnon.status).toBe(200);

    // Unauthenticated tourist cannot see secret or ally_secret content
    const publicView = await app.request(`/api/island/${idA}`);
    const publicJson = (await publicView.json()) as {
      island: { bbs: string[]; fogActive?: boolean; militaryPower?: number };
    };
    expect(typeof publicJson.island.fogActive).toBe("boolean");
    expect(publicJson.island.militaryPower).toBeUndefined();
    expect(publicJson.island.bbs.join("\n")).not.toContain("Top Secret Plan");
    expect(publicJson.island.bbs.join("\n")).not.toContain("Camp Only Msg");
    expect(publicJson.island.bbs.join("\n")).toContain("Hello Guest");

    // Gamma (different ally) cannot see Beta's secret or ally_secret, and cannot delete Beta's post
    const delFail = await app.request(`/api/island/${idA}/bbs/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ index: 2, password: "pw-c", foreignerId: idC }),
    });
    expect(delFail.status).toBe(403);

    // Beta (author) CAN delete own post (index 2 = ally_secret)
    const delOwn = await app.request(`/api/island/${idA}/bbs/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ index: 2, password: "pw-b", foreignerId: idB }),
    });
    expect(delOwn.status).toBe(200);

    // Profile with CSS sanitization & detailed fields
    const profRes = await app.request(`/api/profiles/${idA}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: "pw-a",
        bio: "Hello",
        myhomeImage: "/img/land37.gif",
        customBg: "",
        customCss:
          "body { color: navy; } <script>alert(1)</script> @import url(x);",
        hideProfile: false,
        age: "28",
        sex: "other",
        webTitle: "My Site",
        webAddress: "https://example.com",
        bestWebsites: ["https://example.org", "javascript:alert(1)"],
      }),
    });
    expect(profRes.status).toBe(200);
    const profJson = (await profRes.json()) as {
      profile: { customCss: string; bestWebsites: string[] };
    };
    expect(profJson.profile.customCss).toContain("color: navy");
    expect(profJson.profile.customCss).not.toContain("<script");
    expect(profJson.profile.customCss).not.toContain("@import");
    expect(profJson.profile.bestWebsites).toEqual(["https://example.org"]);

    // Top summary includes seasonMonth, solarWind, disasterHalfLife, campSummary
    const sumRes = await app.request("/api/islands");
    const sumJson = (await sumRes.json()) as {
      seasonMonth: number;
      solarWind: { active: boolean; nextTurn: number };
      disasterHalfLife: boolean;
      campSummary: Array<{ ally: number; islandCount: number }>;
    };
    expect(sumJson.seasonMonth).toBeGreaterThanOrEqual(1);
    expect(sumJson.solarWind).toBeDefined();
    expect(typeof sumJson.disasterHalfLife).toBe("boolean");
    expect(sumJson.campSummary.length).toBeGreaterThanOrEqual(2);
  });

  it("serves /api/tournament/fights and /api/tournament/fight-map/:id for FightView", async () => {
    const { app, hako } = setupServer();
    hako.community.tournament.matchRecords = [
      {
        turn: 20,
        phase: "final",
        round: 99,
        winnerId: 1,
        winnerName: "Alpha",
        loserId: 3,
        loserName: "Gamma",
      },
      {
        turn: 10,
        phase: "battle",
        winnerId: 1,
        winnerName: "Alpha",
        loserId: 2,
        loserName: "Beta",
      },
    ];
    hako.community.tournament.loserMaps = {
      2: {
        islandName: "Beta",
        turn: 10,
        phase: "battle",
        lands: [[{ kind: 0, value: 0 }]],
      },
    };
    const fightsRes = await app.request("/api/tournament/fights");
    expect(fightsRes.status).toBe(200);
    const fightsBody = (await fightsRes.json()) as {
      matchRecords: Array<{ loserId: number; round?: number }>;
      loserMapIds: number[];
    };
    expect(fightsBody.matchRecords).toHaveLength(2);
    expect(fightsBody.matchRecords[0]?.round).toBe(99);
    expect(fightsBody.matchRecords[1]?.round).toBe(1);
    expect(fightsBody.loserMapIds).toContain(2);

    const mapRes = await app.request("/api/tournament/fight-map/2");
    expect(mapRes.status).toBe(200);
    const mapBody = (await mapRes.json()) as { islandName: string };
    expect(mapBody.islandName).toBe("Beta");

    const missingRes = await app.request("/api/tournament/fight-map/999");
    expect(missingRes.status).toBe(404);
  });

  it("updates dynamic game settings via POST /api/maintenance/settings", async () => {
    const { app, hako } = setupServer();
    const prevUnitTime = settings.unitTime;
    const prevLastTurn = settings.lastTurn;
    const prevGameMode = settings.gameMode;
    const prevMaxIsland = settings.maxIsland;
    try {
      const res = await app.request("/api/maintenance/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password: settings.masterPassword,
          unitTime: 1800,
          lastTurn: 500,
          maxIsland: 12,
          gameMode: "war",
        }),
      });
      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        ok: boolean;
        gameSettings: {
          unitTime: number;
          lastTurn: number;
          maxIsland: number;
          gameMode: string;
        };
      };
      expect(body.ok).toBe(true);
      expect(body.gameSettings.unitTime).toBe(1800);
      expect(body.gameSettings.lastTurn).toBe(500);
      expect(body.gameSettings.maxIsland).toBe(12);
      expect(body.gameSettings.gameMode).toBe("war");
      expect(settings.maxIsland).toBe(12);
      expect(hako.community.settingsOverrides?.maxIsland).toBe(12);
    } finally {
      settings.unitTime = prevUnitTime;
      settings.lastTurn = prevLastTurn;
      settings.gameMode = prevGameMode;
      settings.maxIsland = prevMaxIsland;
    }
  });

  it("allows island owner to join/leave camp via POST /api/camp/join and rejects same-resource exchange", async () => {
    const { app } = setupServer();
    const createRes = await app.request("/api/island/new", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "CampJoinIsl",
        password: "pass",
        password2: "pass",
      }),
    });
    const created = (await createRes.json()) as { id: number };
    const joinRes = await app.request("/api/camp/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        islandId: created.id,
        password: "pass",
        ally: 3,
      }),
    });
    expect(joinRes.status).toBe(200);
    const joinBody = (await joinRes.json()) as { ok: boolean; ally: number };
    expect(joinBody.ok).toBe(true);
    expect(joinBody.ally).toBe(3);

    const badExRes = await app.request("/api/exchange/offer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        islandId: created.id,
        password: "pass",
        sellResource: "money",
        sellAmount: 100,
        wantResource: "money",
        wantAmount: 100,
      }),
    });
    expect(badExRes.status).toBe(400);
  });

  it("accepts tournamentMonsterId on POST /api/island/new in tournament_monster mode and validates range", async () => {
    const prevMode = settings.gameMode;
    const prevRuleset = settings.ruleset;
    try {
      applyRuleset("qhako");
      settings.gameMode = "tournament_monster";
      const { app, hako } = setupServer();

      const createRes = await app.request("/api/island/new", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "TourMonsAPI",
          password: "pass",
          password2: "pass",
          tournamentMonsterId: 15,
        }),
      });
      expect(createRes.status).toBe(200);
      const created = (await createRes.json()) as { id: number };
      const island = hako.islands.find((i) => i.id === created.id);
      expect(island?.esa).toBe(1);
      expect(island?.petMonster?.kind).toBe(15);
      expect(island?.petMonster?.hp).toBe(24);
      expect(island?.petMonster?.atk).toBe(8);

      const defaultRes = await app.request("/api/island/new", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "TourMonsDefault",
          password: "pass",
          password2: "pass",
        }),
      });
      expect(defaultRes.status).toBe(200);
      const createdDef = (await defaultRes.json()) as { id: number };
      const islandDef = hako.islands.find((i) => i.id === createdDef.id);
      expect(islandDef?.esa).toBe(1);
      expect(islandDef?.petMonster?.kind).toBe(1);

      const invalidLow = await app.request("/api/island/new", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "TourMonsBadLow",
          password: "pass",
          password2: "pass",
          tournamentMonsterId: 0,
        }),
      });
      expect(invalidLow.status).toBe(400);

      const invalidHigh = await app.request("/api/island/new", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "TourMonsBadHigh",
          password: "pass",
          password2: "pass",
          tournamentMonsterId: 36,
        }),
      });
      expect(invalidHigh.status).toBe(400);
    } finally {
      applyRuleset(prevRuleset);
      settings.gameMode = prevMode;
    }
  });

  it("rejects POST /api/island/new during tournament non-qualifying phases with 400 ISLAND_FULL", async () => {
    const { app, hako } = setupServer();
    const prevGameMode = settings.gameMode;
    try {
      settings.gameMode = "tournament";
      hako.community.tournament.phase = "qualifying";
      const okRes = await app.request("/api/island/new", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "TourneyQual",
          password: "pass",
          password2: "pass",
        }),
      });
      expect(okRes.status).toBe(200);

      for (const phase of ["develop", "battle", "finished"] as const) {
        hako.community.tournament.phase = phase;
        const blockedRes = await app.request("/api/island/new", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: `TourneyBlocked_${phase}`,
            password: "pass",
            password2: "pass",
          }),
        });
        expect(blockedRes.status).toBe(400);
        const body = (await blockedRes.json()) as {
          errCode?: string;
          err?: string;
        };
        expect(body.errCode).toBe("ISLAND_FULL");
      }
    } finally {
      settings.gameMode = prevGameMode;
    }
  });

  it("rejects hakojsExt commands (48, 49, 121, 133, 134, 144) and classic-mode qhakoOnly commands on POST /api/island/:id/command/update", async () => {
    const prevRuleset = settings.ruleset;
    try {
      // qhako モード: 独自拡張6種は拒否され、標準 qhakoOnly コマンドは許可される
      applyRuleset("qhako");
      const qhakoSrv = setupServer();
      const qId = await mustCreateIsland(qhakoSrv.hako, "ExtRejectQhako", "pw");
      qhakoSrv.repo.saveAll(qhakoSrv.hako);

      for (const extKind of [48, 49, 121, 133, 134, 144]) {
        expect(coms.isExecutableCommand(extKind)).toBe(false);
        const res = await qhakoSrv.app.request(
          `/api/island/${qId}/command/update`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              password: "pw",
              commands: [{ kind: extKind, target: qId, x: 0, y: 0, arg: 0 }],
            }),
          },
        );
        expect(res.status).toBe(400);
        const body = (await res.json()) as { errCode?: string };
        expect(body.errCode).toBe("INVALID_COMMAND");
      }

      const qhakoOk = await qhakoSrv.app.request(
        `/api/island/${qId}/command/update`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            password: "pw",
            commands: [
              { kind: coms.coms.scity.id, target: qId, x: 0, y: 0, arg: 0 },
            ],
          }),
        },
      );
      expect(qhakoOk.status).toBe(200);

      // classic モード: qhakoOnly コマンドも拒否され、classic 標準コマンドは許可される
      applyRuleset("classic");
      const classicSrv = setupServer();
      const cId = await mustCreateIsland(
        classicSrv.hako,
        "ExtRejectClassic",
        "pw",
      );
      classicSrv.repo.saveAll(classicSrv.hako);

      for (const qhakoKind of [
        coms.coms.scity.id,
        coms.coms.bank.id,
        coms.coms.reclaim2.id,
      ]) {
        expect(coms.isExecutableCommand(qhakoKind)).toBe(false);
        const res = await classicSrv.app.request(
          `/api/island/${cId}/command/update`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              password: "pw",
              commands: [{ kind: qhakoKind, target: cId, x: 0, y: 0, arg: 0 }],
            }),
          },
        );
        expect(res.status).toBe(400);
        const body = (await res.json()) as { errCode?: string };
        expect(body.errCode).toBe("INVALID_COMMAND");
      }

      const classicOk = await classicSrv.app.request(
        `/api/island/${cId}/command/update`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            password: "pw",
            commands: [
              { kind: coms.coms.prepare.id, target: cId, x: 0, y: 0, arg: 0 },
            ],
          }),
        },
      );
      expect(classicOk.status).toBe(200);
    } finally {
      applyRuleset(prevRuleset);
    }
  });

  it("records, persists, restores, and returns cmdTurn/cmdIp/cmdId/cmdtime on command update", async () => {
    const { app, hako, repo } = setupServer();
    hako.islandTurn = 42;
    const id = await mustCreateIsland(hako, "CmdMetaIsland", "secret");
    repo.saveAll(hako);

    const beforeSec = Math.floor(Date.now() / 1000);
    const updateRes = await app.request(`/api/island/${id}/command/update`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "203.0.113.7, 10.0.0.1",
        "x-owner-island-id": String(id),
      },
      body: JSON.stringify({
        password: "secret",
        commands: [
          {
            kind: coms.coms.prepare.id,
            target: id,
            x: 3,
            y: 4,
            arg: 1,
          },
        ],
      }),
    });
    const afterSec = Math.floor(Date.now() / 1000);
    expect(updateRes.status).toBe(200);
    const updateBody = (await updateRes.json()) as {
      ok: boolean;
      cmdTurn: number;
      cmdIp: string;
      cmdId: number;
      cmdtime: number;
    };
    expect(updateBody.ok).toBe(true);
    expect(updateBody.cmdTurn).toBe(42);
    expect(updateBody.cmdIp).toBe("203.0.113.7");
    expect(updateBody.cmdId).toBe(id);
    expect(updateBody.cmdtime).toBeGreaterThanOrEqual(beforeSec);
    expect(updateBody.cmdtime).toBeLessThanOrEqual(afterSec);

    // Owner API returns cmdTurn/cmdIp/cmdId/cmdtime
    const ownerRes = await app.request(`/api/island/${id}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "secret" }),
    });
    expect(ownerRes.status).toBe(200);
    const ownerBody = (await ownerRes.json()) as {
      island: {
        cmdTurn: number;
        cmdIp: string;
        cmdId: number;
        cmdtime: number;
      };
    };
    expect(ownerBody.island.cmdTurn).toBe(42);
    expect(ownerBody.island.cmdIp).toBe("203.0.113.7");
    expect(ownerBody.island.cmdId).toBe(id);
    expect(ownerBody.island.cmdtime).toBe(updateBody.cmdtime);

    // Camouflaged query exposes cmd metadata only to privileged viewers
    const ownerView = getCamouflagedIsland(hako, id, { viewerIslandId: id });
    expect(ownerView?.cmdTurn).toBe(42);
    expect(ownerView?.cmdIp).toBe("203.0.113.7");
    expect(ownerView?.cmdId).toBe(id);
    expect(ownerView?.cmdtime).toBe(updateBody.cmdtime);

    const touristView = getCamouflagedIsland(hako, id);
    expect(touristView?.cmdTurn).toBeUndefined();
    expect(touristView?.cmdIp).toBeUndefined();
    expect(touristView?.cmdId).toBeUndefined();
    expect(touristView?.cmdtime).toBeUndefined();

    // DB persistence check
    const restoredFromDb = new Hakojima();
    repo.loadInto(restoredFromDb);
    const dbIsland = getIsland(restoredFromDb, id);
    expect(dbIsland?.cmdTurn).toBe(42);
    expect(dbIsland?.cmdIp).toBe("203.0.113.7");
    expect(dbIsland?.cmdId).toBe(id);
    expect(dbIsland?.cmdtime).toBe(updateBody.cmdtime);

    // Snapshot round-trip check
    const snapJson = serializeSnapshot(hako);
    const restoredFromSnap = new Hakojima();
    loadSnapshot(restoredFromSnap, snapJson);
    const snapIsland = getIsland(restoredFromSnap, id);
    expect(snapIsland?.cmdTurn).toBe(42);
    expect(snapIsland?.cmdIp).toBe("203.0.113.7");
    expect(snapIsland?.cmdId).toBe(id);
    expect(snapIsland?.cmdtime).toBe(updateBody.cmdtime);
  });

  it("excludes resource buy commands from /api/commands when disableBuyCommand is enabled (Perl hako-map.cgi:38-42)", async () => {
    const { app } = setupServer();
    applyRuleset("qhako");

    settings.disableBuyCommand = false;
    const enabledRes = await app.request("/api/commands");
    expect(enabledRes.status).toBe(200);
    const enabledBody = (await enabledRes.json()) as Record<
      string,
      { id: number }
    >;
    expect(enabledBody.buyOre?.id).toBe(coms.coms.buyOre.id);
    expect(enabledBody.buyOil?.id).toBe(coms.coms.buyOil.id);
    expect(enabledBody.buyWeapon?.id).toBe(coms.coms.buyWeapon.id);

    settings.disableBuyCommand = true;
    const disabledRes = await app.request("/api/commands");
    expect(disabledRes.status).toBe(200);
    const disabledBody = (await disabledRes.json()) as Record<
      string,
      { id: number }
    >;
    expect(disabledBody.buyOre).toBeUndefined();
    expect(disabledBody.buyOil).toBeUndefined();
    expect(disabledBody.buyWeapon).toBeUndefined();
    expect(disabledBody.prepare?.id).toBe(coms.coms.prepare.id);
    expect(disabledBody.sellOre?.id).toBe(coms.coms.sellOre.id);
  });

  it("enforces BF (id > 90 or isBattleField) check on freeze while allowing unfreeze (Perl hako-make.cgi:1390)", async () => {
    const { app, hako } = setupServer();
    const normalId = await mustCreateIsland(hako, "NormalFreeze", "pw-norm");
    const bfFlagId = await mustCreateIsland(hako, "BfFlag", "pw-bfflag");
    const bfIdOnlyRaw = await mustCreateIsland(hako, "BfId91", "pw-bf91");

    const bfFlagIsl = getIsland(hako, bfFlagId);
    const bfIdIsl = getIsland(hako, bfIdOnlyRaw);
    if (!bfFlagIsl || !bfIdIsl) throw new Error("island not found");
    bfFlagIsl.isBattleField = true;
    bfIdIsl.id = 91;
    const bf91Id = 91;

    // 1) 通常島: 凍結 -> 解除がどちらも 200 で成功する
    const freezeNormal = await app.request("/api/maintenance/freeze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: normalId,
      }),
    });
    expect(freezeNormal.status).toBe(200);
    expect(await freezeNormal.json()).toEqual({ ok: true, predelete: true });
    expect(getIsland(hako, normalId)?.predelete).toBe(true);

    const unfreezeNormal = await app.request("/api/maintenance/freeze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: normalId,
      }),
    });
    expect(unfreezeNormal.status).toBe(200);
    expect(await unfreezeNormal.json()).toEqual({ ok: true, predelete: false });
    expect(getIsland(hako, normalId)?.predelete).toBe(false);

    // 2) 未凍結の BF 島 (isBattleField=true / id > 90) は凍結不可 (400 FORBIDDEN)
    for (const targetId of [bfFlagId, bf91Id]) {
      const freezeBf = await app.request("/api/maintenance/freeze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password: settings.masterPassword,
          islandId: targetId,
        }),
      });
      expect(freezeBf.status).toBe(400);
      const errBody = (await freezeBf.json()) as { errCode?: string };
      expect(errBody.errCode).toBe("FORBIDDEN");
      expect(getIsland(hako, targetId)?.predelete).toBe(false);
    }

    // 3) 既に凍結中 (predelete=true) の BF 島は解除が許可される (Perl hako-make.cgi:1390: ($HcurrentID > 90) && (!$flag))
    bfFlagIsl.predelete = true;
    bfIdIsl.predelete = true;
    for (const targetId of [bfFlagId, bf91Id]) {
      const unfreezeBf = await app.request("/api/maintenance/freeze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password: settings.masterPassword,
          islandId: targetId,
        }),
      });
      expect(unfreezeBf.status).toBe(200);
      expect(await unfreezeBf.json()).toEqual({ ok: true, predelete: false });
      expect(getIsland(hako, targetId)?.predelete).toBe(false);
    }
  });
});

async function profListListJson(res: Response): Promise<unknown> {
  return res.json();
}
