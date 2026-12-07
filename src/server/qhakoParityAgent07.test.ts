import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  bidExchangeOffer,
  createExchangeOffer,
  recordMonsterKill,
  recordPrizeMoney,
  recordShipSink,
} from "../core/community";
import Hakojima from "../core/Hakojima";
import { createBattleField, createNewIsland } from "../core/islandActions";
import { getIsland } from "../core/queries";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../core/settings";
import { createApp } from "./app";
import { openNodeRepository } from "./db/node-driver";
import type { GameRepository } from "./db/repository";

async function mustCreateIsland(
  hako: Hakojima,
  name: string,
  password = "pw",
  ownerName = "",
): Promise<number> {
  const res = await createNewIsland(hako, {
    name,
    password,
    password2: password,
    ownerName,
  });
  if (!res.ok) {
    throw new Error(`Expected createNewIsland(${name}) to succeed: ${res.err}`);
  }
  return res.id;
}

describe("Agent-07 qhako parity: Commit 1 (ranking, stats, camp, exchange, profiles, lbbs, monsters, analyzer)", () => {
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
    applyRuleset("qhako");
  });

  afterEach(() => {
    resetSettingsToDefaults();
    while (repos.length > 0) {
      repos.pop()?.close();
    }
  });

  it("1. /api/ranking aligns prizeMoneyDetails/shipSinkDetails/breakdown, separates count & points, filters startTurn, preserves array-order tie-break, and rounds out-of-range monster index to 20pt", async () => {
    const { app, hako } = setupServer();
    const idA = await mustCreateIsland(hako, "Alpha", "pwA");
    const idB = await mustCreateIsland(hako, "Beta", "pwB");
    hako.islandTurn = 20;
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) return;

    // Equal vprizes total -> tie-break must preserve array order (Alpha before Beta) even if Beta has higher rankPoint
    islA.vprizes = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    islA.rankPoint = 10;
    islB.vprizes = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    islB.rankPoint = 999;

    // Out-of-range monster index 99 -> rounded to 20pt
    recordMonsterKill(hako, idA, idA, 1); // 3pt
    if (!hako.community.rankings.monsterKillDetails) {
      hako.community.rankings.monsterKillDetails = {};
    }
    hako.community.rankings.monsterKillDetails[idA].own[99] = 1; // +20pt => 23pt total, count=2

    // Ship sink: 1 pirate by ship (6pt) + 1 ghost ship by missile (5.5pt) => count=2, points=11.5
    recordShipSink(hako, idA, 0, false);
    recordShipSink(hako, idA, 6, true);
    recordPrizeMoney(hako, idA, "monster", 400);

    // maxPop before and after startTurn
    hako.community.rankings.maxPop[idA] = { name: "Alpha", pop: 5000, turn: 5 };
    hako.community.rankings.maxPop[idB] = { name: "Beta", pop: 3000, turn: 15 };

    const res = await app.request("/api/ranking?startTurn=10");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      startTurn: number;
      monsterKills: Array<{
        id: number;
        count: number;
        points: number;
        breakdown: Record<string, number>;
      }>;
      vprizes: Array<{ id: number; total: number }>;
      shipSinks: Record<number, number>;
      shipSinkDetails: Array<{
        id: number;
        count: number;
        points: number;
        breakdown: Record<string, number>;
      }>;
      prizeMoneyDetails: Array<{
        id: number;
        total: number;
        breakdown: Record<string, number>;
      }>;
      maxPop: Array<{ id: number; turn: number }>;
    };

    expect(body.startTurn).toBe(10);
    expect(body.monsterKills[0]?.id).toBe(idA);
    expect(body.monsterKills[0]?.count).toBe(2);
    expect(body.monsterKills[0]?.points).toBe(23);
    expect(Object.keys(body.monsterKills[0]?.breakdown ?? {}).length).toBe(2);

    // Tie-break by array order
    expect(body.vprizes[0]?.id).toBe(idA);
    expect(body.vprizes[1]?.id).toBe(idB);

    // Ship count vs points separation
    expect(body.shipSinks[idA]).toBe(2);
    expect(body.shipSinkDetails[0]?.count).toBe(2);
    expect(body.shipSinkDetails[0]?.points).toBe(11.5);
    expect(body.shipSinkDetails[0]?.breakdown.海賊船).toBe(1);
    expect(body.shipSinkDetails[0]?.breakdown.幽霊船).toBe(1);

    // prizeMoneyDetails matches prizeMoneyRanking
    expect(body.prizeMoneyDetails[0]?.total).toBe(400);
    expect(body.prizeMoneyDetails[0]?.breakdown.monster).toBe(400);

    // maxPop before startTurn=10 excluded
    expect(body.maxPop.some((m) => m.id === idA)).toBe(false);
    expect(body.maxPop.some((m) => m.id === idB)).toBe(true);
  });

  it("2. /api/stats returns both worldStatsHistory and HistoryPage-compatible worldHistory", async () => {
    const { app, hako } = setupServer();
    const idA = await mustCreateIsland(hako, "StatIsl", "pw");
    const islA = getIsland(hako, idA);
    if (islA) islA.pop = 1234;

    const res = await app.request("/api/stats");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      worldStatsHistory: Array<{ turn: number; totalPop: number }>;
      worldHistory: Array<{ turn: number; pop: number; totalPop: number }>;
    };
    expect(body.worldStatsHistory.length).toBeGreaterThanOrEqual(1);
    expect(body.worldHistory.length).toBe(body.worldStatsHistory.length);
    expect(body.worldHistory[0]?.pop).toBe(body.worldStatsHistory[0]?.totalPop);
  });

  it("3. camp API enforces allyFlg/allyDisp/tournament, excludes BF islands, unifies computeMissileK with underground bases, and allows possessThreshold > 100", async () => {
    const { app, hako } = setupServer();
    const idA = await mustCreateIsland(hako, "CampIsl", "pwA");
    const islA = getIsland(hako, idA);
    if (!islA) return;
    islA.ally = 1;
    // Add underground missile base (kind=7, value=60 => level 3)
    islA.underground.push({
      x: 2,
      y: 2,
      grid: [
        [
          { kind: 7, value: 60 },
          { kind: 0, value: 0 },
          { kind: 0, value: 0 },
        ],
        [
          { kind: 0, value: 0 },
          { kind: 1, value: 0 },
          { kind: 0, value: 0 },
        ],
        [
          { kind: 0, value: 0 },
          { kind: 0, value: 0 },
          { kind: 0, value: 0 },
        ],
      ],
    });
    const bfRes = createBattleField(hako, "ArenaBF");
    expect(bfRes.ok).toBe(true);
    if (bfRes.ok) {
      const bf = getIsland(hako, bfRes.id);
      if (bf) bf.ally = 1;
    }

    // allyFlg = 0 -> GET /api/camp disabled
    settings.allyFlg = 0;
    const disabledCamp = await app.request("/api/camp");
    expect(disabledCamp.status).toBe(200);
    const disabledJson = (await disabledCamp.json()) as {
      enabled: boolean;
      camps: unknown[];
    };
    expect(disabledJson.enabled).toBe(false);
    expect(disabledJson.camps).toEqual([]);

    // allyFlg = 1 -> BF excluded from GET /api/camp
    settings.allyFlg = 1;
    const enabledCamp = await app.request("/api/camp");
    const enabledJson = (await enabledCamp.json()) as {
      enabled: boolean;
      camps: Array<{ ally: number; islands: Array<{ id: number }> }>;
    };
    expect(enabledJson.enabled).toBe(true);
    expect(enabledJson.camps[0]?.islands.map((i) => i.id)).toEqual([idA]);

    // allyDisp = 0 -> POST /api/camp/hq forbidden
    settings.allyDisp = 0;
    const hqBlocked = await app.request("/api/camp/hq", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ islandId: idA, password: "pwA" }),
    });
    expect(hqBlocked.status).toBe(403);

    // allyDisp = 1 -> HQ includes underground base missileK and missileA
    settings.allyDisp = 1;
    const hqOk = await app.request("/api/camp/hq", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ islandId: idA, password: "pwA" }),
    });
    expect(hqOk.status).toBe(200);
    const hqJson = (await hqOk.json()) as {
      allies: Array<{ missileA: number; missileK: number }>;
    };
    expect(hqJson.allies[0]?.missileK).toBeGreaterThanOrEqual(3);
    expect(hqJson.allies[0]?.missileA).toBe(hqJson.allies[0]?.missileK);

    // Tournament mode disables camp APIs
    settings.gameMode = "tournament";
    const tournJoin = await app.request("/api/camp/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ islandId: idA, password: "pwA", ally: 2 }),
    });
    expect(tournJoin.status).toBe(403);
    settings.gameMode = "normal";

    // possessThreshold > 100 (e.g., 256 hexes) allowed
    const setRes = await app.request("/api/maintenance/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        possessThreshold: 256,
      }),
    });
    expect(setRes.status).toBe(200);
    expect(settings.possessThreshold).toBe(256);
  });

  it("4. exchange API enforces multiple-of-10 validation and tournament settle control", async () => {
    const { app, hako } = setupServer();
    const idA = await mustCreateIsland(hako, "ExSeller", "pwA");
    const idB = await mustCreateIsland(hako, "ExBuyer", "pwB");

    const badOffer = await app.request("/api/exchange/offer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        islandId: idA,
        password: "pwA",
        sellResource: "ore",
        sellAmount: 15,
        wantResource: "money",
        wantAmount: 100,
      }),
    });
    expect(badOffer.status).toBe(400);

    const goodOffer = await app.request("/api/exchange/offer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        islandId: idA,
        password: "pwA",
        sellResource: "ore",
        sellAmount: 20,
        wantResource: "money",
        wantAmount: 100,
      }),
    });
    expect(goodOffer.status).toBe(200);
    const { offer } = (await goodOffer.json()) as { offer: { id: number } };

    const badBid = await app.request("/api/exchange/bid", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        offerId: offer.id,
        islandId: idB,
        password: "pwB",
        bidAmount: 105,
      }),
    });
    expect(badBid.status).toBe(400);

    // Tournament mode blocks non-master manual settle
    const offer2 = createExchangeOffer(hako, idA, "ore", 20, "money", 100);
    bidExchangeOffer(hako, offer2.id, idB, 100);
    settings.gameMode = "tournament";
    const tournSettle = await app.request("/api/exchange/settle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        offerId: offer2.id,
        islandId: idA,
        password: "pwA",
      }),
    });
    expect(tournSettle.status).toBe(403);
  });

  it("5. profiles API excludes unregistered islands, serves GET /api/profiles/:id, supports ICQ & external .css URL, defaults useBgImage to true, and truncates bio to 250 EUC columns", async () => {
    const { app, hako } = setupServer();
    const idUnreg = await mustCreateIsland(hako, "Unregistered", "pwU");
    const idReg = await mustCreateIsland(hako, "Registered", "pwR");

    // Unregistered island excluded from GET /api/profiles
    const initList = await app.request("/api/profiles");
    const initJson = (await initList.json()) as {
      profiles: Array<{ islandId: number }>;
    };
    expect(initJson.profiles.some((p) => p.islandId === idUnreg)).toBe(false);

    // Save profile with ICQ, external .css URL, and >250 EUC columns bio
    const longBio = "あ".repeat(150); // 300 EUC columns -> truncated to 125 chars (250 cols)
    const updateRes = await app.request(`/api/profiles/${idReg}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: "pwR",
        bio: longBio,
        myhomeImage: "https://example.com/home.png",
        customBg: "",
        customCss: "https://example.com/theme.css",
        hideProfile: false,
        icq: "12345678",
      }),
    });
    expect(updateRes.status).toBe(200);
    const updated = (await updateRes.json()) as {
      profile: {
        bio: string;
        icq: string;
        customCss: string;
        useBgImage: boolean;
      };
    };
    expect(updated.profile.bio.length).toBe(125);
    expect(updated.profile.icq).toBe("12345678");
    expect(updated.profile.customCss).toBe("https://example.com/theme.css");
    expect(updated.profile.useBgImage).toBe(true);

    // GET /api/profiles/:id returns individual profile
    const singleRes = await app.request(`/api/profiles/${idReg}`);
    expect(singleRes.status).toBe(200);
    const singleJson = (await singleRes.json()) as {
      profile: { islandId: number; icq: string; useBgImage: boolean };
    };
    expect(singleJson.profile.islandId).toBe(idReg);
    expect(singleJson.profile.icq).toBe("12345678");
    expect(singleJson.profile.useBgImage).toBe(true);
  });

  it("6. cross-BBS API supports direct posting, returns orderMarks/comment/0-entry islands, and skips empty lines on submap BBS", async () => {
    const { app, hako, repo } = setupServer();
    const idA = await mustCreateIsland(hako, "ZeroBbsIsl", "pwA");
    const islA = getIsland(hako, idA);
    if (!islA) return;
    repo.saveAll(hako);
    islA.comment = "平和な島";
    islA.orderFlags = (1 << 4) | (1 << 7); // bits 4 & 7 set
    hako.oceanMap.bbs = ["0>>", "", "0>10：Sailor>Valid ocean post"];
    hako.spaceMap.bbs = ["0>>", "0>12：Astro>Valid space post"];

    const res = await app.request("/api/lbbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      entries: Array<{ source: string; turn: number }>;
      islands: Array<{
        id: number;
        comment: string;
        orderMarks: string;
        entryCount: number;
      }>;
    };
    // Empty lines skipped on ocean & space
    expect(body.entries.filter((e) => e.source === "Ocean")).toHaveLength(1);
    expect(body.entries.filter((e) => e.source === "Space")).toHaveLength(1);
    // 0-entry island included with comment & orderMarks
    const metaA = body.islands.find((i) => i.id === idA);
    expect(metaA?.comment).toBe("平和な島");
    expect(metaA?.entryCount).toBe(0);
    expect(metaA?.orderMarks).toBe("■□■□□□□□□");

    // Direct post via /api/lbbs/post
    settings.lbbsAuth = 0;
    const postRes = await app.request("/api/lbbs/post", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetIslandId: idA,
        name: "Guest",
        message: "Direct hello",
      }),
    });
    expect(postRes.status).toBe(200);
    expect(islA.bbs[0]).toContain("Direct hello");
  });

  it("7. /api/monsters returns loses, esa/feedName, growthStage, stay island, and opponent monster name", async () => {
    const { app, hako } = setupServer();
    const idA = await mustCreateIsland(hako, "HomeIsl", "pwA");
    const idB = await mustCreateIsland(hako, "TargetIsl", "pwB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) return;

    islA.esa = 1; // いのら
    islA.petMonster = {
      name: "Pochi",
      imageUrl: "",
      kind: 3,
      hp: 10,
      maxHp: 12,
      atk: 5,
      def: 4,
      spd: 4,
      exp: 2, // total = 15 => 壮年 (stage 1)
      stage: 1,
      special: 0,
      away: true,
      targetId: idB,
      wins: 3,
    };
    (islA.petMonster as unknown as { loses: number }).loses = 2;
    islB.petMonster = {
      name: "RivalMon",
      imageUrl: "",
      kind: 4,
      hp: 10,
      maxHp: 10,
      atk: 2,
      def: 2,
      spd: 2,
      exp: 1,
      stage: 0,
      special: 0,
      away: false,
      wins: 0,
    };

    const res = await app.request("/api/monsters");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      monsters: Array<{
        islandId: number;
        loses: number;
        esa: number;
        feedName: string;
        growthStage: number;
        growthStageLabel: string;
        stayIslandId: number;
        stayIslandName: string;
        opponentName: string;
        statusText: string;
        monster: { loses: number; losses: number; feedName: string };
      }>;
    };
    const rowA = body.monsters.find((m) => m.islandId === idA);
    expect(rowA?.loses).toBe(2);
    expect(rowA?.monster.losses).toBe(2);
    expect(rowA?.esa).toBe(1);
    expect(rowA?.feedName).toBe("いのら");
    expect(rowA?.growthStage).toBe(1);
    expect(rowA?.growthStageLabel).toBe("壮年");
    expect(rowA?.stayIslandId).toBe(idB);
    expect(rowA?.stayIslandName).toBe("TargetIsl");
    expect(rowA?.opponentName).toBe("RivalMon");
    expect(rowA?.statusText).toContain("TargetIsl島でRivalMonと戦闘中");
  });

  it("8. /api/analyzer supports unauthenticated public view, returns byDate/byDay/byHost/ua, and persists accessStats", async () => {
    const { app, repo } = setupServer();
    await app.request("/api/islands", {
      headers: {
        host: "sub.example.ne.jp",
        "x-forwarded-for": "198.51.100.7",
        "user-agent": "ParityAgent/1.0",
        referer: "https://ref.example.com/",
      },
    });

    // Unauthenticated GET /api/analyzer returns public stats only
    const pubRes = await app.request("/api/analyzer");
    expect(pubRes.status).toBe(200);
    const pubJson = (await pubRes.json()) as {
      authenticated: boolean;
      byDate: Record<string, number>;
      byDay: Record<string, number>;
      byHost: Record<string, number>;
      byIp: Record<string, number>;
      recent: unknown[];
    };
    expect(pubJson.authenticated).toBe(false);
    expect(Object.keys(pubJson.byDate).length).toBeGreaterThan(0);
    expect(pubJson.byDay).toEqual(pubJson.byDate);
    expect(pubJson.byHost["*.example.ne.jp"]).toBeGreaterThanOrEqual(1);
    expect(pubJson.byIp).toEqual({});
    expect(pubJson.recent).toEqual([]);

    // Authenticated POST /api/analyzer returns full stats with ua & host
    const authRes = await app.request("/api/analyzer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(authRes.status).toBe(200);
    const authJson = (await authRes.json()) as {
      authenticated: boolean;
      recent: Array<{ ua?: string; userAgent?: string; host?: string }>;
    };
    expect(authJson.authenticated).toBe(true);
    expect(authJson.recent.some((r) => r.ua === "ParityAgent/1.0")).toBe(true);
    expect(authJson.recent.some((r) => r.host === "*.example.ne.jp")).toBe(
      true,
    );

    // Persisted in SQLite repository
    const reloaded = new Hakojima();
    repo.loadInto(reloaded);
    expect(reloaded.community.accessStats.total).toBeGreaterThanOrEqual(1);
  });
});
