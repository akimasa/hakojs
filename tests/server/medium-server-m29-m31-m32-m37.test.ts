import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Hakojima from "../../src/core/Hakojima";
import { encodeShipValue } from "../../src/core/hex";
import { lands as LandKind } from "../../src/core/Island";
import { createNewIsland } from "../../src/core/islandActions";
import { getIsland } from "../../src/core/queries";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../src/core/settings";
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

describe("Medium server parity fixes (M29, M31, M32, M37)", () => {
  const repos: GameRepository[] = [];

  function setupServer() {
    const repo = openNodeRepository(":memory:");
    repos.push(repo);
    const hako = new Hakojima();
    repo.saveAll(hako);
    const app = createApp(hako, repo);
    return { app, hako, repo };
  }

  beforeEach(() => {
    resetSettingsToDefaults();
    applyRuleset("qhako");
  });

  afterEach(() => {
    resetSettingsToDefaults();
    for (const r of repos.splice(0)) {
      r.close();
    }
  });

  it("M29: falls back to unauthenticated visit (200, authVerified=false) when viewer island is missing or password mismatches", async () => {
    const { app, hako, repo } = setupServer();
    const idA = await mustCreateIsland(hako, "ViewerIsl", "viewer-pw");
    const idB = await mustCreateIsland(hako, "TargetIsl", "target-pw");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA).toBeDefined();
    expect(islB).toBeDefined();
    if (!islA || !islB) return;

    islA.ally = 1;
    islB.ally = 1;
    islB.lands[0][0] = {
      kind: LandKind.GhostShip,
      value: encodeShipValue(1, 3, idA),
      kind2: LandKind.Oil,
      value2: 0,
    };
    islB.bbs = [`2<ViewerIsl,${idA}<0>1：Viewer>Camp secret`];
    repo.saveAll(hako);

    // 正常認証観光: 自船透過・同陣営極秘BBSが閲覧できる
    const okRes = await app.request(`/api/island/${idB}/visit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ viewerIslandId: idA, password: "viewer-pw" }),
    });
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as {
      authVerified: boolean;
      island: {
        lands: Array<Array<{ kind: number; kind2?: number }>>;
        bbs: string[];
      };
    };
    expect(okJson.authVerified).toBe(true);
    expect(okJson.island.lands[0][0].kind).toBe(LandKind.GhostShip);
    expect(okJson.island.bbs[0]).toContain("Camp secret");

    // パスワード不一致: 403 ではなく 200 通常観光へフォールバック
    const wrongPwRes = await app.request(`/api/island/${idB}/visit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ viewerIslandId: idA, password: "wrong-pw" }),
    });
    expect(wrongPwRes.status).toBe(200);
    const wrongPwJson = (await wrongPwRes.json()) as {
      authVerified: boolean;
      island: {
        lands: Array<Array<{ kind: number }>>;
        bbs: string[];
      };
    };
    expect(wrongPwJson.authVerified).toBe(false);
    expect(wrongPwJson.island.lands[0][0].kind).toBe(LandKind.Sea);
    expect(wrongPwJson.island.bbs[0]).toContain("- 極秘 -");

    // 閲覧者島が消滅済み: 403 ではなく 200 通常観光へフォールバック
    const vanishedRes = await app.request(`/api/island/${idB}/visit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ viewerIslandId: 9999, password: "viewer-pw" }),
    });
    expect(vanishedRes.status).toBe(200);
    const vanishedJson = (await vanishedRes.json()) as {
      authVerified: boolean;
      island: {
        lands: Array<Array<{ kind: number }>>;
        bbs: string[];
      };
    };
    expect(vanishedJson.authVerified).toBe(false);
    expect(vanishedJson.island.lands[0][0].kind).toBe(LandKind.Sea);
    expect(vanishedJson.island.bbs[0]).toContain("- 極秘 -");
  });

  it("M31 (server): masks speaker info in submap BBS, /api/lbbs, and owner login when settings.lbbsSpeaker === 0 for non-admins", async () => {
    settings.lbbsSpeaker = 0;
    const { app, hako, repo } = setupServer();
    const idA = await mustCreateIsland(hako, "SpeakerA", "pwA");
    const islA = getIsland(hako, idA);
    expect(islA).toBeDefined();
    if (!islA) return;

    islA.bbs = [`0<SpeakerA,${idA}<0>5：Alice>Island hello`];
    hako.oceanMap.bbs = [`0<SpeakerA,${idA}<0>5：Sailor>Ocean hello`];
    hako.spaceMap.bbs = [`0<SpeakerA,${idA}<0>5：Astro>Space hello`];
    repo.saveAll(hako);

    // GET /api/ocean & /api/space: 一般閲覧者には発言者フィールドが空にマスク
    const oceanRes = await app.request("/api/ocean");
    expect(oceanRes.status).toBe(200);
    const oceanJson = (await oceanRes.json()) as {
      oceanMap: { bbs: string[] };
    };
    expect(oceanJson.oceanMap.bbs[0]).toBe("0<<0>5：Sailor>Ocean hello");

    const spaceRes = await app.request("/api/space");
    expect(spaceRes.status).toBe(200);
    const spaceJson = (await spaceRes.json()) as {
      spaceMap: { bbs: string[] };
    };
    expect(spaceJson.spaceMap.bbs[0]).toBe("0<<0>5：Astro>Space hello");

    // POST /api/lbbs: 一般閲覧者は raw / speakerName / speakerIslandId すべてマスク
    const lbbsRes = await app.request("/api/lbbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(lbbsRes.status).toBe(200);
    const lbbsJson = (await lbbsRes.json()) as {
      entries: Array<{
        source: string;
        raw: string;
        speakerName?: string;
        speakerIslandId?: number;
      }>;
    };
    expect(lbbsJson.entries).toHaveLength(3);
    for (const entry of lbbsJson.entries) {
      expect(entry.raw).not.toContain("SpeakerA");
      expect(entry.speakerName || "").toBe("");
      expect(entry.speakerIslandId || 0).toBe(0);
    }

    // POST /api/lbbs (管理人認証): 発言者情報を保持
    const adminLbbsRes = await app.request("/api/lbbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ masterPassword: settings.masterPassword }),
    });
    expect(adminLbbsRes.status).toBe(200);
    const adminLbbsJson = (await adminLbbsRes.json()) as {
      entries: Array<{
        source: string;
        raw: string;
        speakerName?: string;
        speakerIslandId?: number;
      }>;
    };
    expect(adminLbbsJson.entries).toHaveLength(3);
    for (const entry of adminLbbsJson.entries) {
      expect(entry.raw).toContain(`SpeakerA,${idA}`);
      expect(entry.speakerName).toBe("SpeakerA");
      expect(entry.speakerIslandId).toBe(idA);
    }

    // POST /api/island/:id/login (通常島主 vs マスター):
    // 非管理人の島主閲覧時はマスク、マスターログイン時は保持
    const ownerLoginRes = await app.request(`/api/island/${idA}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "pwA" }),
    });
    expect(ownerLoginRes.status).toBe(200);
    const ownerLoginJson = (await ownerLoginRes.json()) as {
      island: { bbs: string[] };
    };
    expect(ownerLoginJson.island.bbs[0]).toBe("0<<0>5：Alice>Island hello");

    const masterLoginRes = await app.request(`/api/island/${idA}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(masterLoginRes.status).toBe(200);
    const masterLoginJson = (await masterLoginRes.json()) as {
      island: { bbs: string[] };
    };
    expect(masterLoginJson.island.bbs[0]).toBe(
      `0<SpeakerA,${idA}<0>5：Alice>Island hello`,
    );
  });

  it("M32: returns tournamentSchedule and tournamentAlist to unauthenticated players during tournament mode, while gating non-tournament preview to admin", async () => {
    const { app, hako } = setupServer();
    await mustCreateIsland(hako, "T1", "pw1");
    await mustCreateIsland(hako, "T2", "pw2");

    // 非トーナメント時: 未認証で includeTournamentSchedule=1 でも空
    settings.gameMode = "normal";
    const normalUnauth = await app.request(
      "/api/rules?includeTournamentSchedule=1",
    );
    expect(normalUnauth.status).toBe(200);
    const normalUnauthJson = (await normalUnauth.json()) as {
      tournamentSchedule: unknown[];
      tournamentAlist: string;
      adminSettings?: unknown;
    };
    expect(normalUnauthJson.tournamentSchedule).toEqual([]);
    expect(normalUnauthJson.tournamentAlist).toBe("");
    expect(normalUnauthJson.adminSettings).toBeUndefined();

    // 非トーナメント時: 管理人認証 + includeTournamentSchedule=1 ならプレビュー返却
    const normalAdmin = await app.request(
      "/api/rules?includeTournamentSchedule=1",
      { headers: { "x-admin-password": settings.masterPassword } },
    );
    expect(normalAdmin.status).toBe(200);
    const normalAdminJson = (await normalAdmin.json()) as {
      tournamentSchedule: unknown[];
      tournamentAlist: string;
      adminSettings?: unknown;
    };
    expect(normalAdminJson.tournamentSchedule.length).toBeGreaterThan(0);
    expect(normalAdminJson.tournamentAlist).toContain("ターン\t島数");
    expect(normalAdminJson.adminSettings).toBeDefined();

    // トーナメント開催中: 未認証一般参加者にも早見表を返却（adminSettings は非返却）
    settings.gameMode = "tournament";
    const tmUnauth = await app.request("/api/rules");
    expect(tmUnauth.status).toBe(200);
    const tmUnauthJson = (await tmUnauth.json()) as {
      tournamentSchedule: unknown[];
      tournamentAlist: string;
      adminSettings?: unknown;
    };
    expect(tmUnauthJson.tournamentSchedule.length).toBeGreaterThan(0);
    expect(tmUnauthJson.tournamentAlist).toContain("ターン\t島数");
    expect(tmUnauthJson.adminSettings).toBeUndefined();
  });

  it("M37: prioritizes x-owner-island-id over x-default-island-id in recordAccessStat (axeslog)", async () => {
    settings.topAxes = 1;
    const { app, hako } = setupServer();
    const idA = await mustCreateIsland(hako, "OwnerA", "pwA");
    const idB = await mustCreateIsland(hako, "TargetB", "pwB");

    // 島Aオーナーがトップから島Bへログイン試行 (x-owner-island-id: A, x-default-island-id: B)
    const crossRes = await app.request(`/api/island/${idB}/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-owner-island-id": String(idA),
        "x-default-island-id": String(idB),
      },
      body: JSON.stringify({ password: "pwB" }),
    });
    // 既定 checkID=1 により 403 拒否されるが、axeslog には A=>B の遷移証跡が記録される
    expect(crossRes.status).toBe(403);
    expect(hako.community.accessStats.byIsland?.[`${idA}=>${idB}`]).toBe(1);
    expect(hako.community.accessStats.byIsland?.[String(idB)]).toBeUndefined();

    // x-default-island-id が無く x-owner-island-id のみ設定されている場合も none にならず記録される
    const ownerOnlyRes = await app.request(`/api/island/${idA}/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-owner-island-id": String(idA),
      },
      body: JSON.stringify({ password: "pwA" }),
    });
    expect(ownerOnlyRes.status).toBe(200);
    expect(hako.community.accessStats.byIsland?.[String(idA)]).toBe(1);
    expect(hako.community.accessStats.byIsland?.none).toBeUndefined();
  });
});
