import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  bidExchangeOffer,
  createExchangeOffer,
  EXCHANGE_PENALTY_SELLER_ID,
  recordMonsterKill,
  recordPrizeMoney,
  recordShipSink,
  recordVprize,
  recordWorldStatsHistory,
  updateRankingsOnTurn,
} from "../../src/core/community";
import Hakojima from "../../src/core/Hakojima";
import { lands as LandKind } from "../../src/core/Island";
import {
  checkPassLocalBbs,
  createBattleField,
  createNewIsland,
} from "../../src/core/islandActions";
import { encodeSecretPassword } from "../../src/core/lib";
import { getIsland } from "../../src/core/queries";
import settings, {
  applyRuleset,
  buildDefaultSettings,
  resetSettingsToDefaults,
} from "../../src/core/settings";
import { formatHistoryText, getLocale } from "../../src/i18n";
import { createApp } from "../../src/server/app";
import { openNodeRepository } from "../../src/server/db/node-driver";
import type { GameRepository } from "../../src/server/db/repository";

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

    // Ship sink: 1 pirate by ship (6pt) + 1 small fishing boat by missile (2 * 0.5 = 1pt) => count=2, points=7
    recordShipSink(hako, idA, 0, false);
    recordShipSink(hako, idA, 6, true);
    recordPrizeMoney(hako, idA, "monster", 400);

    // maxPop before and after startTurn
    hako.community.rankings.maxPop[idA] = { name: "Alpha", pop: 5000, turn: 5 };
    hako.community.rankings.maxPop[idB] = { name: "Beta", pop: 3000, turn: 15 };

    const res = await app.request("/api/ranking?startTurn=10");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      turn: number;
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

    expect(body.turn).toBe(20);
    expect(body.startTurn).toBe(10);
    expect(body.monsterKills[0]?.id).toBe(idA);
    // 0pt活動中島(idB)も各ランキングから除外されず返却される
    expect(body.monsterKills.some((r) => r.id === idB && r.points === 0)).toBe(
      true,
    );
    expect(body.monsterKills[0]?.count).toBe(2);
    expect(body.monsterKills[0]?.points).toBe(23);
    expect(Object.keys(body.monsterKills[0]?.breakdown ?? {}).length).toBe(2);

    // Tie-break by array order
    expect(body.vprizes[0]?.id).toBe(idA);
    expect(body.vprizes[1]?.id).toBe(idB);

    // Ship count vs points separation
    expect(body.shipSinks[idA]).toBe(2);
    expect(body.shipSinkDetails[0]?.count).toBe(2);
    expect(body.shipSinkDetails[0]?.points).toBe(7);
    expect(body.shipSinkDetails[0]?.breakdown.海賊船).toBe(1);
    expect(body.shipSinkDetails[0]?.breakdown.小型漁船).toBe(1);

    expect(
      body.shipSinkDetails.some((r) => r.id === idB && r.points === 0),
    ).toBe(true);

    // prizeMoneyDetails matches prizeMoneyRanking (0円活動中島も返却)
    expect(body.prizeMoneyDetails[0]?.total).toBe(400);
    expect(body.prizeMoneyDetails[0]?.breakdown.monster).toBe(400);
    expect(
      body.prizeMoneyDetails.some((r) => r.id === idB && r.total === 0),
    ).toBe(true);

    // maxPop before startTurn=10 excluded
    expect(body.maxPop.some((m) => m.id === idA)).toBe(false);
    expect(body.maxPop.some((m) => m.id === idB)).toBe(true);
  });

  it("2. /api/stats returns worldStatsHistory/worldHistory and hides private resources (ore/oil/weapon/exact money)", async () => {
    const { app, hako } = setupServer();
    const idA = await mustCreateIsland(hako, "StatIsl", "pw");
    const islA = getIsland(hako, idA);
    if (islA) {
      islA.pop = 1234;
      islA.money = 12345;
      islA.ore = 777;
      islA.oil = 888;
      islA.weapon = 999;
    }
    hako.islandTurn = 20;
    recordWorldStatsHistory(hako);

    settings.hideMoneyMode = 2;
    const res = await app.request("/api/stats");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      islands: Array<Record<string, unknown>>;
      worldStatsHistory: Array<{ turn: number; totalPop: number }>;
      worldHistory: Array<{ turn: number; pop: number; totalPop: number }>;
    };
    expect(body.worldStatsHistory.length).toBeGreaterThanOrEqual(1);
    expect(body.worldHistory.length).toBe(body.worldStatsHistory.length);
    expect(body.worldHistory[0]?.pop).toBe(body.worldStatsHistory[0]?.totalPop);

    const row = body.islands.find((i) => i.id === idA);
    expect(row).toBeDefined();
    expect(row?.ore).toBeUndefined();
    expect(row?.oil).toBeUndefined();
    expect(row?.weapon).toBeUndefined();
    expect(row?.money).toEqual({ kind: "approx", value: 12000 });

    settings.hideMoneyMode = 0;
    const hiddenRes = await app.request("/api/stats");
    const hiddenBody = (await hiddenRes.json()) as {
      islands: Array<Record<string, unknown>>;
    };
    expect(hiddenBody.islands.find((i) => i.id === idA)?.money).toBeNull();
  });

  it("2b. GET /api/exchange excludes -99999 penalty records and reflects exchangeAutoMode override", async () => {
    const { app, hako } = setupServer();
    const idA = await mustCreateIsland(hako, "ExIsl", "pw");
    const islA = getIsland(hako, idA);
    if (islA) {
      islA.ore = 500;
    }
    const normalOffer = createExchangeOffer(hako, idA, "ore", 50, "money", 100);
    hako.community.offers.push({
      id: 999999,
      sellerId: EXCHANGE_PENALTY_SELLER_ID,
      sellResource: "money",
      sellAmount: 100,
      wantResource: "food",
      wantAmount: 100,
      bidderId: idA,
      bidAmount: 1,
      bidStage: 0,
      expireTurn: hako.islandTurn + 1,
    });

    hako.community.settingsOverrides = {
      ...hako.community.settingsOverrides,
      exchangeAutoMode: false,
    };
    const resOff = await app.request("/api/exchange");
    expect(resOff.status).toBe(200);
    const bodyOff = (await resOff.json()) as {
      offers: Array<{ id: number; sellerId: number }>;
      autoMode: boolean;
    };
    expect(bodyOff.autoMode).toBe(false);
    expect(bodyOff.offers.map((o) => o.id)).toEqual([normalOffer.id]);
    expect(
      bodyOff.offers.some((o) => o.sellerId === EXCHANGE_PENALTY_SELLER_ID),
    ).toBe(false);

    hako.community.settingsOverrides = {
      ...hako.community.settingsOverrides,
      exchangeAutoMode: true,
    };
    const resOn = await app.request("/api/exchange");
    const bodyOn = (await resOn.json()) as { autoMode: boolean };
    expect(bodyOn.autoMode).toBe(true);
  });

  it("2c. GET /api/space scores SpaceSatellite by fuel (value2 ?? 100) * 2 rather than satellite kind (value) in classic", async () => {
    // qhako はターンで集計した点 (spa) を使う (tests/core/parity/diff-v.test.ts の Q10)
    settings.ruleset = "classic";
    const { app, hako } = setupServer();
    const idA = await mustCreateIsland(hako, "SatIslA", "pw");
    const idB = await mustCreateIsland(hako, "SatIslB", "pw");
    hako.spaceMap.grid[2][2] = {
      kind: LandKind.SpaceSatellite,
      value: 4, // 衛星種別
      value2: 80, // 燃料80 -> 160点
      nation: idA,
    };
    hako.spaceMap.grid[3][3] = {
      kind: LandKind.SpaceSatellite,
      value: 0, // 衛星種別0
      nation: idB, // value2 未指定 -> 100 * 2 = 200点
    };
    const res = await app.request("/api/space");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      islands: Array<{ id: number; spaceScore: number }>;
      topIds: number[];
    };
    expect(body.islands.find((i) => i.id === idA)?.spaceScore).toBe(160);
    expect(body.islands.find((i) => i.id === idB)?.spaceScore).toBe(200);
    expect(body.topIds[0]).toBe(idB);
  });

  it("3. camp API enforces allyFlg/allyDisp/tournament, excludes BF islands, unifies computeMissileK with underground bases, and allows possessThreshold > 100", async () => {
    const { app, hako } = setupServer();
    const idA = await mustCreateIsland(hako, "CampIsl", "pwA");
    const islA = getIsland(hako, idA);
    if (!islA) return;
    islA.ally = 1;
    // Clear surface lands to make computeMissileK deterministic
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    // Surface Dokan at (2,2) + SS Defence (Defence value=3 -> +1)
    islA.lands[2][2] = { kind: LandKind.Dokan, value: 0 };
    islA.lands[4][4] = { kind: LandKind.Defence, value: 3 };
    // Add underground missile base under Dokan (kind=7, value=60 => level 3)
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
    // Orphan underground base without surface Dokan at (3,3) must be excluded
    islA.underground.push({
      x: 3,
      y: 3,
      grid: [
        [
          { kind: 7, value: 60 },
          { kind: 0, value: 0 },
          { kind: 0, value: 0 },
        ],
        [
          { kind: 0, value: 0 },
          { kind: 0, value: 0 },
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

    // allyFlg = 0 -> GET /api/camp disabled & POST /api/camp/hq forbidden (403)
    settings.allyFlg = 0;
    settings.allyDisp = 1;
    const disabledCamp = await app.request("/api/camp");
    expect(disabledCamp.status).toBe(200);
    const disabledJson = (await disabledCamp.json()) as {
      enabled: boolean;
      camps: unknown[];
    };
    expect(disabledJson.enabled).toBe(false);
    expect(disabledJson.camps).toEqual([]);
    const hqBlockedByAllyFlg = await app.request("/api/camp/hq", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ islandId: idA, password: "pwA" }),
    });
    expect(hqBlockedByAllyFlg.status).toBe(403);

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

    // allyDisp = 1 -> HQ returns missileK (SS Defence +1 + Dokan underground +3 = 4, orphan excluded) without duplicate missileA
    settings.allyDisp = 1;
    const hqOk = await app.request("/api/camp/hq", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ islandId: idA, password: "pwA" }),
    });
    expect(hqOk.status).toBe(200);
    const hqJson = (await hqOk.json()) as {
      allies: Array<{ missileA?: number; missileK: number }>;
    };
    expect(hqJson.allies[0]?.missileK).toBe(4);
    expect(hqJson.allies[0]?.missileA).toBeUndefined();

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
    hako.islandLastTime = Date.now();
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

    // 数量上限 99990 バリデーション (Perl exchange.cgi:284-331 / hako-main.cgi:1659-1675: 0..9999口 × 10)
    const maxOfferRes = await app.request("/api/exchange/offer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        islandId: idA,
        password: "pwA",
        sellResource: "ore",
        sellAmount: 99990,
        wantResource: "money",
        wantAmount: 99990,
      }),
    });
    expect(maxOfferRes.status).toBe(200);
    const { offer: maxOffer } = (await maxOfferRes.json()) as {
      offer: { id: number };
    };

    const overSellOffer = await app.request("/api/exchange/offer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        islandId: idA,
        password: "pwA",
        sellResource: "ore",
        sellAmount: 99991,
        wantResource: "money",
        wantAmount: 100,
      }),
    });
    expect(overSellOffer.status).toBe(400);

    const overWantOffer = await app.request("/api/exchange/offer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        islandId: idA,
        password: "pwA",
        sellResource: "ore",
        sellAmount: 100,
        wantResource: "money",
        wantAmount: 99991,
      }),
    });
    expect(overWantOffer.status).toBe(400);

    const maxBidRes = await app.request("/api/exchange/bid", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        offerId: maxOffer.id,
        islandId: idB,
        password: "pwB",
        bidAmount: 99990,
      }),
    });
    expect(maxBidRes.status).toBe(200);

    const overBidRes = await app.request("/api/exchange/bid", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        offerId: offer.id,
        islandId: idB,
        password: "pwB",
        bidAmount: 99991,
      }),
    });
    expect(overBidRes.status).toBe(400);

    // core 関数直接呼び出しでも 99990 超を拒否する
    expect(() =>
      createExchangeOffer(hako, idA, "ore", 99991, "money", 100),
    ).toThrow("AMOUNT_EXCEEDS_MAX");
    expect(bidExchangeOffer(hako, offer.id, idB, 99991)).toEqual({
      ok: false,
      reason: "AMOUNT_EXCEEDS_MAX",
    });
  });

  it("5. profiles API excludes unregistered (lastModify=0) and hideProfile islands, validates numeric age, serves GET /api/profiles/:id, supports ICQ & external .css URL, defaults useBgImage to true, and truncates bio to 250 EUC columns", async () => {
    const { app, hako } = setupServer();
    const idUnreg = await mustCreateIsland(hako, "Unregistered", "pwU");
    const idReg = await mustCreateIsland(hako, "Registered", "pwR");
    const idHidden = await mustCreateIsland(hako, "HiddenIsl", "pwH");

    // 未登録島 (lastModify=0) は GET /api/profiles 一覧に含まれない (Perl profile.cgi:579-584)
    const initList = await app.request("/api/profiles");
    const initJson = (await initList.json()) as {
      profiles: Array<{
        islandId: number;
        lastModify: number;
        useBgImage: boolean;
      }>;
    };
    expect(initJson.profiles.some((p) => p.islandId === idUnreg)).toBe(false);
    expect(initJson.profiles.some((p) => p.islandId === idReg)).toBe(false);
    expect(initJson.profiles.length).toBe(0);

    // lastModify === 0 のプロフィールレコードが存在する場合も一覧から除外される
    hako.community.profiles[idUnreg] = {
      islandId: idUnreg,
      bio: "",
      myhomeImage: "",
      customBg: "",
      customCss: "",
      hideProfile: false,
      lastModify: 0,
    };
    const zeroModifyList = await app.request("/api/profiles");
    const zeroModifyJson = (await zeroModifyList.json()) as {
      profiles: Array<{ islandId: number }>;
    };
    expect(zeroModifyJson.profiles.some((p) => p.islandId === idUnreg)).toBe(
      false,
    );

    // 非半角数字の age は 400 で拒否される
    const badAgeRes = await app.request(`/api/profiles/${idReg}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: "pwR",
        bio: "test",
        myhomeImage: "",
        customBg: "",
        customCss: "",
        hideProfile: false,
        age: "25歳",
      }),
    });
    expect(badAgeRes.status).toBe(400);

    // hideProfile: true の島は一覧から除外される
    const hideRes = await app.request(`/api/profiles/${idHidden}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: "pwH",
        bio: "secret",
        myhomeImage: "",
        customBg: "",
        customCss: "",
        hideProfile: true,
        age: "",
      }),
    });
    expect(hideRes.status).toBe(200);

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
        age: "28",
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

    // 1度登録・更新した公開島のみ一覧に含まれ、未登録島 (lastModify=0) と hideProfile 島は除外される
    const afterList = await app.request("/api/profiles");
    const afterJson = (await afterList.json()) as {
      profiles: Array<{ islandId: number; lastModify: number; age: string }>;
    };
    expect(afterJson.profiles.some((p) => p.islandId === idHidden)).toBe(false);
    expect(afterJson.profiles.some((p) => p.islandId === idUnreg)).toBe(false);
    expect(afterJson.profiles).toHaveLength(1);
    expect(afterJson.profiles[0]?.islandId).toBe(idReg);
    expect(afterJson.profiles[0]?.lastModify).toBeGreaterThan(0);
    expect(afterJson.profiles[0]?.age).toBe("28");

    // GET /api/island/:id の profile.useBgImage もデフォルト true
    const islView = await app.request(`/api/island/${idReg}`);
    const islJson = (await islView.json()) as {
      island: { profile?: { useBgImage?: boolean } | null };
    };
    expect(islJson.island.profile?.useBgImage).toBe(true);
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
    islB.esa = 0;
    islB.monsterFeed = 5; // esa===0 時に怪獣種別として誤変換されないこと
    islB.petMonster = {
      name: "RivalMon",
      imageUrl: "",
      kind: 4,
      hp: 10,
      maxHp: 10,
      atk: 2,
      def: 2,
      spd: 2,
      exp: 50, // skl 未設定時に exp が命中・成長段階へ誤流用されないこと
      stage: 0,
      special: 0,
      away: false,
      targetId: idA, // 防衛戦闘中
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

    const rowB = body.monsters.find((m) => m.islandId === idB) as
      | (typeof body.monsters)[number]
      | undefined;
    expect(rowB?.esa).toBe(0);
    expect(rowB?.feedName).toBe("無");
    expect(rowB?.growthStage).toBe(0);
    expect(rowB?.growthStageLabel).toBe("幼年");
    expect((rowB?.monster as { skl?: number })?.skl).toBe(0);
    expect(rowB?.stayIslandId).toBe(idB);
    expect(rowB?.stayIslandName).toBe("TargetIsl");
    expect(rowB?.opponentName).toBe("Pochi");
    expect(rowB?.statusText).toBe("TargetIsl島でPochiと戦闘中");
    expect(rowA?.statusText).toContain("TargetIsl島でRivalMonと戦闘中");
  });

  it("8. /api/analyzer supports unauthenticated public view, hides byHost publicly, returns full stats when authenticated, and persists accessStats", async () => {
    const { app, repo } = setupServer();
    await app.request("/api/island/1/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        host: "server.hako.example",
        "x-forwarded-host": "proxy.hako.example",
        "x-remote-host": "sub.example.ne.jp",
        "x-forwarded-for": "198.51.100.7",
        "user-agent": "ParityAgent/1.0",
        referer: "https://ref.example.com/",
      },
      body: JSON.stringify({ password: "pw" }),
    });

    // Unauthenticated GET /api/analyzer returns public stats only (byDate/byHour/byUa)
    const pubRes = await app.request("/api/analyzer");
    expect(pubRes.status).toBe(200);
    const pubJson = (await pubRes.json()) as {
      authenticated: boolean;
      refererHide: boolean;
      byDate: Record<string, number>;
      byDay: Record<string, number>;
      byHour: Record<string, number>;
      byHost: Record<string, number>;
      byUa: Record<string, number>;
      byIp: Record<string, number>;
      byIsland: Record<string, number>;
      byReferer: Record<string, number>;
      recent: unknown[];
    };
    expect(pubJson.authenticated).toBe(false);
    expect(pubJson.refererHide).toBe(true);
    expect(Object.keys(pubJson.byDate).length).toBeGreaterThan(0);
    expect(pubJson.byDay).toEqual(pubJson.byDate);
    expect(Object.keys(pubJson.byHour).length).toBeGreaterThan(0);
    expect(
      Object.values(pubJson.byHour).reduce((a, b) => a + b, 0),
    ).toBeGreaterThanOrEqual(1);
    expect(pubJson.byHost).toEqual({});
    expect(pubJson.byUa["ParityAgent/1.0"]).toBeGreaterThanOrEqual(1);
    expect(pubJson.byIp).toEqual({});
    expect(pubJson.byIsland).toEqual({});
    expect(pubJson.byReferer).toEqual({});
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
      byHost: Record<string, number>;
      recent: Array<{ ua?: string; userAgent?: string; host?: string }>;
    };
    expect(authJson.authenticated).toBe(true);
    expect(authJson.byHost["*.example.ne.jp"]).toBeGreaterThanOrEqual(1);
    expect(authJson.byHost["server.hako.example"]).toBeUndefined();
    expect(authJson.byHost["proxy.hako.example"]).toBeUndefined();
    expect(authJson.recent.some((r) => r.ua === "ParityAgent/1.0")).toBe(true);
    expect(authJson.recent.some((r) => r.host === "sub.example.ne.jp")).toBe(
      true,
    );

    // Persisted in SQLite repository
    const reloaded = new Hakojima();
    repo.loadInto(reloaded);
    expect(reloaded.community.accessStats.total).toBeGreaterThanOrEqual(1);
  });

  it("8b. GET /api/analyzer exposes byDate/byHour/byUa and hides byHost/byIp/byIsland/byReferer/recent even when refererHide=false", async () => {
    const prevTopAxes = settings.topAxes;
    const prevRefererHide = settings.refererHide;
    settings.topAxes = 2;
    settings.refererHide = false;
    try {
      const { app } = setupServer();
      await app.request("/api/islands", {
        headers: {
          "x-remote-host": "host1.tokyo.ocn.ne.jp",
          "x-forwarded-for": "203.0.113.55",
          "user-agent": "PublicViewAgent/2.0",
          referer: "https://ref.example.org/entry",
          "x-default-island-id": "1",
        },
      });

      const pubRes = await app.request("/api/analyzer");
      expect(pubRes.status).toBe(200);
      const pubJson = (await pubRes.json()) as {
        authenticated: boolean;
        refererHide: boolean;
        byDate: Record<string, number>;
        byHour: Record<string, number>;
        byHost: Record<string, number>;
        byUa: Record<string, number>;
        byIp: Record<string, number>;
        byIsland: Record<string, number>;
        byReferer: Record<string, number>;
        recent: unknown[];
      };
      expect(pubJson.authenticated).toBe(false);
      expect(pubJson.refererHide).toBe(true);
      expect(Object.keys(pubJson.byDate).length).toBeGreaterThan(0);
      expect(Object.keys(pubJson.byHour).length).toBeGreaterThan(0);
      expect(pubJson.byHost).toEqual({});
      expect(pubJson.byUa["PublicViewAgent/2.0"]).toBeGreaterThanOrEqual(1);
      expect(pubJson.byIp).toEqual({});
      expect(pubJson.byIsland).toEqual({});
      expect(pubJson.byReferer).toEqual({});
      expect(pubJson.recent).toEqual([]);

      // Invalid password on POST /api/analyzer still returns 403
      const badRes = await app.request("/api/analyzer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "invalid-master-password" }),
      });
      expect(badRes.status).toBe(403);

      // Valid master password reveals sensitive categories
      const authRes = await app.request("/api/analyzer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: settings.masterPassword }),
      });
      expect(authRes.status).toBe(200);
      const authJson = (await authRes.json()) as {
        authenticated: boolean;
        refererHide: boolean;
        byHour: Record<string, number>;
        byHost: Record<string, number>;
        byIp: Record<string, number>;
        byIsland: Record<string, number>;
        byReferer: Record<string, number>;
        recent: unknown[];
      };
      expect(authJson.authenticated).toBe(true);
      expect(authJson.refererHide).toBe(false);
      expect(Object.keys(authJson.byHour).length).toBeGreaterThan(0);
      expect(authJson.byHost["*.ocn.ne.jp"]).toBeGreaterThanOrEqual(1);
      expect(authJson.byIp["203.0.113.55"]).toBeGreaterThanOrEqual(1);
      expect(authJson.byIsland["1"]).toBeGreaterThanOrEqual(1);
      expect(
        authJson.byReferer["https://ref.example.org/entry"],
      ).toBeGreaterThanOrEqual(1);
      expect(authJson.recent.length).toBeGreaterThanOrEqual(1);
    } finally {
      settings.topAxes = prevTopAxes;
      settings.refererHide = prevRefererHide;
    }
  });

  it("9. access log records client remote host or falls back to client IP, ignoring HTTP Host/X-Forwarded-Host", async () => {
    const { app } = setupServer();

    // Case 1: Only HTTP Host / X-Forwarded-Host and client IP -> falls back to client IP
    await app.request("/api/island/1/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        host: "server.hako.example",
        "x-forwarded-host": "cdn.hako.example",
        "x-forwarded-for": "203.0.113.42, 10.0.0.1",
      },
      body: JSON.stringify({ password: "pw" }),
    });

    // Case 2: Only HTTP Host / X-Forwarded-Host without any client IP/host -> no host recorded
    await app.request("/api/island/1/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        host: "only-server.hako.example",
        "x-forwarded-host": "only-proxy.hako.example",
      },
      body: JSON.stringify({ password: "pw" }),
    });

    const authRes = await app.request("/api/analyzer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(authRes.status).toBe(200);
    const authJson = (await authRes.json()) as {
      byHost: Record<string, number>;
      recent: Array<{ ip?: string; host?: string }>;
    };

    expect(authJson.byHost["203.0.113.42"]).toBe(1);
    expect(authJson.byHost["server.hako.example"]).toBeUndefined();
    expect(authJson.byHost["cdn.hako.example"]).toBeUndefined();
    expect(authJson.byHost["only-server.hako.example"]).toBeUndefined();
    expect(authJson.byHost["only-proxy.hako.example"]).toBeUndefined();
    expect(
      authJson.recent.some(
        (r) => r.ip === "203.0.113.42" && r.host === "203.0.113.42",
      ),
    ).toBe(true);
  });
});

describe("Agent-07 qhako parity: Commit 2 (owner fog, submap BBS, maintenance, rules, security checks)", () => {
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

  it("1. toOwnerIsland applies camouflageLands when localFog === 1 (fog monster)", async () => {
    const { app, hako } = setupServer();
    const id = await mustCreateIsland(hako, "FogOwner", "pw");
    const isl = getIsland(hako, id);
    if (!isl) return;
    // Place fog monster (kind=18 反撃いのら, special=8) at (5,5) and a Base at (12,12)
    isl.lands[5][5] = { kind: LandKind.Monster, value: 18 * 100 + 5 };
    isl.lands[12][12] = { kind: LandKind.Base, value: 50 };

    const res = await app.request(`/api/island/${id}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "pw" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      island: {
        fogActive: boolean;
        lands: Array<Array<{ kind: number; value: number; fog?: boolean }>>;
      };
    };
    expect(body.island.fogActive).toBe(true);
    expect(body.island.lands[6][5]?.fog).toBe(true);
    expect(body.island.lands[6][5]?.kind).toBe(LandKind.Plains);
    // Distant owner base remains visible (not camouflaged to Forest)
    expect(body.island.lands[12][12]?.kind).toBe(LandKind.Base);
    expect(body.island.lands[12][12]?.value).toBe(50);
  });

  it("2. ocean & space BBS support auth, postType (public/secret/anon), speaker info, self/admin delete, and recent logs", async () => {
    const { app, hako, repo } = setupServer();
    const idA = await mustCreateIsland(hako, "SailorA", "pwA");
    const idB = await mustCreateIsland(hako, "SailorB", "pwB");
    repo.saveAll(hako);

    // Push submap logs
    hako.logData.pushEvent(
      {
        v: 1,
        kind: "qhako.oceanEvent",
        eventKey: "oceanMove",
        island: "SailorA",
      },
      hako.islandTurn,
      idA,
      888,
    );
    hako.logData.pushEvent(
      {
        v: 1,
        kind: "qhako.spaceEvent",
        eventKey: "spaceBuild",
        island: "SailorA",
      },
      hako.islandTurn,
      idA,
      999,
    );

    // Unauthenticated secret post rejected
    const unauthSecret = await app.request("/api/ocean/bbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Anon",
        message: "Secret attempt",
        postType: "secret",
      }),
    });
    expect(unauthSecret.status).toBe(403);

    // Authenticated foreigner secret post succeeds with speaker info
    const authSecret = await app.request("/api/ocean/bbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "CapA",
        message: "Ocean secret msg",
        mode: "foreigner",
        postType: "secret",
        foreignerId: idA,
        password: "pwA",
      }),
    });
    expect(authSecret.status).toBe(200);
    const authJson = (await authSecret.json()) as { bbs: string[] };
    expect(authJson.bbs[0]).toContain("SailorA,");
    expect(authJson.bbs[0]).toContain("Ocean secret msg");

    // Public GET /api/ocean masks secret post and includes recent ocean logs
    const getOcean = await app.request("/api/ocean");
    expect(getOcean.status).toBe(200);
    const oceanJson = (await getOcean.json()) as {
      oceanMap: { bbs: string[] };
      logs: Array<{ log: string }>;
    };
    expect(oceanJson.oceanMap.bbs[0]).toContain("- 極秘 -");
    expect(oceanJson.oceanMap.bbs[0]).not.toContain("Ocean secret msg");
    expect(oceanJson.logs.length).toBeGreaterThanOrEqual(1);

    // Another foreigner cannot delete SailorA's post
    const badDel = await app.request("/api/ocean/bbs/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ index: 0, foreignerId: idB, password: "pwB" }),
    });
    expect(badDel.status).toBe(403);

    // SailorA can delete own post
    const okDel = await app.request("/api/ocean/bbs/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ index: 0, foreignerId: idA, password: "pwA" }),
    });
    expect(okDel.status).toBe(200);
    expect(hako.oceanMap.bbs[0]).not.toContain("Ocean secret msg");

    // Space BBS anon disabled when lbbsAnon === 0, allowed when lbbsAnon === 1
    settings.lbbsAnon = 0;
    const anonBlocked = await app.request("/api/space/bbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Anon", message: "Hi", postType: "anon" }),
    });
    expect(anonBlocked.status).toBe(400);

    settings.lbbsAnon = 1;
    const anonOk = await app.request("/api/space/bbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Anon",
        message: "Space hi",
        postType: "anon",
      }),
    });
    expect(anonOk.status).toBe(200);
    const getSpace = await app.request("/api/space");
    const spaceJson = (await getSpace.json()) as {
      logs: Array<{ log: string }>;
    };
    expect(spaceJson.logs.length).toBeGreaterThanOrEqual(1);
  });

  it("3. maintenance APIs support Perl present/punish queue, specialPassword+無人 force-delete, landCheck, ICSPACE & caps, and BF validation without duplicate discover log", async () => {
    const { app, hako, repo } = setupServer();
    const idA = await mustCreateIsland(hako, "AdminTarget", "pwA");
    const islA = getIsland(hako, idA);
    if (!islA) return;
    repo.saveAll(hako);

    // Present with money/food/log using masterPassword
    const presRes = await app.request("/api/maintenance/present", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        money: 500,
        food: 300,
        log: "に記念の贈り物がありました。",
      }),
    });
    expect(presRes.status).toBe(200);
    expect(
      hako.history.some((h) => h.log.includes("AdminTarget島に記念の贈り物")),
    ).toBe(true);

    // Punish queue with coordinates & cancellation (kind=0)
    const qRes = await app.request("/api/maintenance/punish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        kind: 10, // 究想いのら降臨
        x: 4,
        y: 6,
        queued: true,
      }),
    });
    expect(qRes.status).toBe(200);
    const qJson = (await qRes.json()) as {
      queued: boolean;
      queue: Array<{ islandId: number; kind: number; x: number; y: number }>;
    };
    expect(qJson.queued).toBe(true);
    expect(qJson.queue).toEqual([
      expect.objectContaining({ islandId: idA, kind: 10, x: 4, y: 6 }),
    ]);

    const cancelRes = await app.request("/api/maintenance/punish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        kind: 0,
        queued: true,
      }),
    });
    expect(cancelRes.status).toBe(200);
    const cancelJson = (await cancelRes.json()) as { queue: unknown[] };
    expect(cancelJson.queue).toHaveLength(0);

    // landCheck rejects invalid land values (Plains with value=1, Osen with value=10)
    const badPlains = await app.request("/api/maintenance/edit-land", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        x: 2,
        y: 2,
        kind: LandKind.Plains,
        value: 1,
      }),
    });
    expect(badPlains.status).toBe(400);

    const badOsen = await app.request("/api/maintenance/edit-land", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        x: 2,
        y: 2,
        kind: LandKind.Osen,
        value: 10,
      }),
    });
    expect(badOsen.status).toBe(400);

    // edit-island caps resources & sets ICSPACE (bit 512) with masterPassword
    const editIsl = await app.request("/api/maintenance/edit-island", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        money: 99999999,
        food: -50,
        icSpace: true,
      }),
    });
    expect(editIsl.status).toBe(200);
    expect(islA.money).toBe(settings.maxMoney);
    expect(islA.food).toBe(0);
    const prizeFlags = Number.parseInt(islA.prize.split(",")[0] ?? "0", 10);
    expect((prizeFlags & 512) !== 0).toBe(true);

    // BF validation: duplicate name, forbidden name, password mismatch, and single discover log
    const bfDup = await app.request("/api/maintenance/bf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        name: "AdminTarget",
      }),
    });
    expect(bfDup.status).toBe(400);

    const bfForbidden = await app.request("/api/maintenance/bf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        name: "無人",
      }),
    });
    expect(bfForbidden.status).toBe(400);

    const bfPassMismatch = await app.request("/api/maintenance/bf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        name: "ValidBF",
        bfPassword: "p1",
        bfPassword2: "p2",
      }),
    });
    expect(bfPassMismatch.status).toBe(400);

    const histBeforeBf = hako.history.length;
    const bfOk = await app.request("/api/maintenance/bf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        name: "ValidBF",
        bfPassword: "p1",
        bfPassword2: "p1",
      }),
    });
    expect(bfOk.status).toBe(200);
    // Exactly 1 discover log (no duplicate)
    expect(hako.history.length).toBe(histBeforeBf + 1);

    // Special password + "無人" force-deletes via /api/island/:id/change with dedicated force-delete log
    const delChange = await app.request(`/api/island/${idA}/change`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "無人",
        oldPassword: settings.specialPassword,
        password: "",
        password2: "",
      }),
    });
    expect(delChange.status).toBe(200);
    expect(getIsland(hako, idA)).toBeUndefined();
    expect(
      hako.history.some((h) =>
        formatHistoryText(h.log, getLocale("ja")).includes("突然天罰が降り"),
      ),
    ).toBe(true);
  });

  it("4. /api/rules returns tournament ALIST schedule, monster borders/levels, 36-species wild monster catalog, and qhako disaster rates", async () => {
    const { app, hako } = setupServer();
    await mustCreateIsland(hako, "T1", "pw");
    await mustCreateIsland(hako, "T2", "pw");
    settings.gameMode = "tournament";
    settings.disHangen = 1;

    const res = await app.request("/api/rules");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      disasters: Record<string, number>;
      monsterBorders: number[];
      monsterLevels: Array<{
        level: number;
        border: number;
        monsterIds: number[];
        monsterNames: string[];
      }>;
      monsterCatalog: Array<{
        id: number;
        name: string;
        minHp: number;
        maxHp: number;
        specialLabel: string;
      }>;
      tournamentSchedule: Array<{ turn: number; phase: string }>;
      tournamentAlist: string;
    };

    expect(body.disasters.akasio).toBe(30);
    expect(body.disasters.tinka).toBe(9);
    expect(body.disasters.maxPollution).toBe(24);
    expect(body.disasters.crime).toBe(10);
    expect(body.disasters.spaceHugeMeteo).toBe(25);
    expect((body as { adminSettings?: unknown }).adminSettings).toBeUndefined();

    // 不正パスワードでは adminSettings は返却しないが、トーナメント開催中の早見表は一般参加者向けに返却する (Perl hako-make.cgi:1720-1799, M32)
    const badAuthRes = await app.request("/api/rules", {
      headers: { "x-admin-password": "wrong-password" },
    });
    expect(badAuthRes.status).toBe(200);
    const badBody = (await badAuthRes.json()) as {
      adminSettings?: unknown;
      tournamentSchedule: unknown[];
      tournamentAlist: string;
    };
    expect(badBody.adminSettings).toBeUndefined();
    expect(badBody.tournamentSchedule.length).toBeGreaterThan(0);
    expect(badBody.tournamentAlist).toContain(
      "ターン\t島数\t進行状態\t更新時間",
    );

    // 管理人パスワード認証時は運用設定 (debug, logMax, topLogTurn, backupTurn, backupTimes, historyMax, weatherMax, lipdisp, lbbsAuth, lbbsAnon, lbbsSpeaker) およびトーナメント早見表を返却
    const authRes = await app.request("/api/rules", {
      headers: { "x-admin-password": settings.masterPassword },
    });
    expect(authRes.status).toBe(200);
    const authBody = (await authRes.json()) as {
      adminSettings?: {
        debug: number;
        logMax: number;
        topLogTurn: number;
        backupTurn: number;
        backupTimes: number;
        historyMax: number;
        weatherMax: number;
        lipdisp: number;
        lbbsAuth: number;
        lbbsAnon: number;
        lbbsSpeaker: number;
      };
      tournamentSchedule: Array<{ turn: number; phase: string; time: string }>;
      tournamentAlist: string;
    };
    expect(authBody.adminSettings).toEqual({
      debug: settings.debug,
      logMax: settings.logMax,
      topLogTurn: settings.topLogTurn,
      backupTurn: settings.backupTurn,
      backupTimes: settings.backupTimes,
      historyMax: settings.historyMax,
      weatherMax: settings.weatherMax,
      lipdisp: settings.lipdisp,
      lbbsAuth: settings.lbbsAuth,
      lbbsAnon: settings.lbbsAnon,
      lbbsSpeaker: settings.lbbsSpeaker,
    });
    expect(authBody.adminSettings?.weatherMax).toBe(400);
    expect(body.monsterBorders).toHaveLength(5);
    expect(body.monsterLevels).toHaveLength(5);
    expect(body.monsterCatalog).toHaveLength(36);
    expect(body.monsterCatalog[0]?.name).toBe("メカいのら");
    expect(body.monsterCatalog[35]?.name).toBe("宇宙怪獣(青)");
    expect((body as { disHangen?: number }).disHangen).toBe(1);
    expect(body.disasters.hangen).toBe(1);
    expect((body as { bigcityFood?: number }).bigcityFood).toBe(
      settings.bigcityFood ?? 0,
    );
    expect((body as { spaceEfficiency?: number }).spaceEfficiency).toBe(5);
    expect((body as { spaceIncome?: number }).spaceIncome).toBe(5);
    expect((body as { winMoney?: number }).winMoney).toBe(99999);
    expect((body as { winFood?: number }).winFood).toBe(99999);
    expect((body as { winWeapon?: number }).winWeapon).toBe(9999);
    expect((body as { tournamentMode?: number }).tournamentMode).toBe(1);
    // M32: トーナメント開催中は一般参加者にも更新時間早見表を返却
    expect(body.tournamentSchedule.length).toBeGreaterThan(0);
    expect(body.tournamentAlist).toContain("ターン\t島数\t進行状態\t更新時間");
    expect(authBody.tournamentSchedule.length).toBeGreaterThan(0);
    expect(authBody.tournamentAlist).toContain(
      "ターン\t島数\t進行状態\t更新時間",
    );

    // M02: トーナメント時は possessThreshold / allyBbs を 0 化し、
    // 独立フラグ gameModeFlags.tournament = 2 を tournamentMode: 2 として返却する
    settings.possessThreshold = 50;
    settings.allyFlg = 1;
    settings.allyBbs = 1;
    settings.allyDisp = 1;
    settings.gameMode = "normal";
    hako.community.settingsOverrides = {
      gameModeFlags: { tournament: 2 },
    };
    const tm2Res = await app.request("/api/rules");
    expect(tm2Res.status).toBe(200);
    const tm2Body = (await tm2Res.json()) as {
      possessThreshold: number;
      allyFlg: number;
      allyBbs: number;
      allyDisp: number;
      tournamentMode: number;
    };
    expect(tm2Body.possessThreshold).toBe(0);
    expect(tm2Body.allyFlg).toBe(0);
    expect(tm2Body.allyBbs).toBe(0);
    expect(tm2Body.allyDisp).toBe(0);
    expect(tm2Body.tournamentMode).toBe(2);

    // 通常モードへ戻すと設定値がそのまま返り、非トーナメント時の未認証 includeTournamentSchedule=1 は空になる (M32)
    hako.community.settingsOverrides = undefined;
    const normalRulesRes = await app.request(
      "/api/rules?includeTournamentSchedule=1",
    );
    expect(normalRulesRes.status).toBe(200);
    const normalRulesBody = (await normalRulesRes.json()) as {
      possessThreshold: number;
      allyFlg: number;
      allyBbs: number;
      allyDisp: number;
      tournamentMode: number;
      tournamentSchedule: unknown[];
      tournamentAlist: string;
    };
    expect(normalRulesBody.possessThreshold).toBe(50);
    expect(normalRulesBody.allyFlg).toBe(1);
    expect(normalRulesBody.allyBbs).toBe(1);
    expect(normalRulesBody.allyDisp).toBe(1);
    expect(normalRulesBody.tournamentMode).toBe(0);
    expect(normalRulesBody.tournamentSchedule).toEqual([]);
    expect(normalRulesBody.tournamentAlist).toBe("");
  });

  it("5. enforces Hlinkcheck, checkID, and checkImg security guards when enabled", async () => {
    const { app, hako } = setupServer();
    const idA = await mustCreateIsland(hako, "SecA", "pwA");
    const idB = await mustCreateIsland(hako, "SecB", "pwB");

    const extCommunity = hako.community as Hakojima["community"] & {
      securityChecks?: {
        checkID?: boolean;
        checkImg?: boolean;
        linkCheck?: boolean;
        allowedReferers?: string[];
        freePassIds?: number[];
      };
    };

    // Hlinkcheck
    extCommunity.securityChecks = {
      linkCheck: true,
      allowedReferers: ["https://allowed.example.com/"],
    };
    const badRef = await app.request("/api/islands", {
      headers: { referer: "https://evil.example.com/" },
    });
    expect(badRef.status).toBe(403);
    const goodRef = await app.request("/api/islands", {
      headers: { referer: "https://allowed.example.com/top" },
    });
    expect(goodRef.status).toBe(200);

    // Hlinkcheck with empty allowedReferers: allows self-origin only, rejects missing/external referer
    extCommunity.securityChecks = {
      linkCheck: true,
      allowedReferers: [],
    };
    const emptyAllowedNoRef = await app.request("/api/islands");
    expect(emptyAllowedNoRef.status).toBe(403);
    const emptyAllowedExtRef = await app.request("/api/islands", {
      headers: { referer: "https://evil.example.com/" },
    });
    expect(emptyAllowedExtRef.status).toBe(403);
    const emptyAllowedSelfRef = await app.request("/api/islands", {
      headers: { referer: "http://localhost/top" },
    });
    expect(emptyAllowedSelfRef.status).toBe(200);

    // Exempt paths (visit / owner login / ocean / space) bypass Hlinkcheck even without referer
    expect((await app.request(`/api/island/${idA}`)).status).toBe(200);
    expect((await app.request("/api/ocean")).status).toBe(200);
    expect((await app.request("/api/space")).status).toBe(200);
    const exemptLogin = await app.request(`/api/island/${idA}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "pwA" }),
    });
    expect(exemptLogin.status).toBe(200);

    // checkID & checkImg on owner login (via x-owner-island-id header from localStorage)
    extCommunity.securityChecks = {
      checkID: true,
      checkImg: true,
    };
    const wrongOwnerId = await app.request(`/api/island/${idA}/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-owner-island-id": String(idB),
        "x-local-image-dir": "file:///C:/hako/img",
      },
      body: JSON.stringify({ password: "pwA" }),
    });
    expect(wrongOwnerId.status).toBe(403);

    const missingImgDir = await app.request(`/api/island/${idA}/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-owner-island-id": String(idA),
      },
      body: JSON.stringify({ password: "pwA" }),
    });
    expect(missingImgDir.status).toBe(403);

    const validLogin = await app.request(`/api/island/${idA}/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-owner-island-id": String(idA),
        "x-local-image-dir": "file:///C:/hako/img",
      },
      body: JSON.stringify({ password: "pwA" }),
    });
    expect(validLogin.status).toBe(200);

    // freePassIds: Perl hako-main.cgi:178-186 ($free == 2 のみ免除)
    // 単一島 [idA] の自島ログイン ($defaultID == $HcurrentID == idA) は $free == 1 のため checkImg 免除されない
    extCommunity.securityChecks = {
      checkID: true,
      checkImg: true,
      freePassIds: [idA],
    };
    const singleFreePassSelfLogin = await app.request(
      `/api/island/${idA}/login`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-owner-island-id": String(idA),
        },
        body: JSON.stringify({ password: "pwA" }),
      },
    );
    expect(singleFreePassSelfLogin.status).toBe(403);

    // 2島 [idA, idB] が @freepass に含まれ、異なる2島間 ($defaultID=idB, $HcurrentID=idA) の切替のみ $free == 2 で免除
    extCommunity.securityChecks = {
      checkID: true,
      checkImg: true,
      freePassIds: [idA, idB],
    };
    const pairFreePassSwitchLogin = await app.request(
      `/api/island/${idA}/login`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-owner-island-id": String(idB),
        },
        body: JSON.stringify({ password: "pwA" }),
      },
    );
    expect(pairFreePassSwitchLogin.status).toBe(200);

    // 2島 [idA, idB] 指定でも自島ログイン ($defaultID == $HcurrentID == idB) は $free == 1 のため checkImg 適用
    const pairFreePassSelfMissingImg = await app.request(
      `/api/island/${idB}/login`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-owner-island-id": String(idB),
        },
        body: JSON.stringify({ password: "pwB" }),
      },
    );
    expect(pairFreePassSelfMissingImg.status).toBe(403);
  });

  it("5b. enforces default checkID via x-owner-island-id without cookies (M04), pbkdf2/bbsPass guestPassword (M05), and middleware ordering before axeslog (M07)", async () => {
    const { app, hako, repo } = setupServer();
    const idA = await mustCreateIsland(hako, "DefaultSecA", "pwA");
    const idB = await mustCreateIsland(hako, "DefaultSecB", "pwB");
    repo.saveAll(hako);

    // M04: qhako では securityChecks 未設定でも checkID が既定有効、Cookie は発行・参照しない
    const loginA = await app.request(`/api/island/${idA}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "pwA" }),
    });
    expect(loginA.status).toBe(200);
    expect(loginA.headers.get("set-cookie")).toBeNull();

    // x-owner-island-id ヘッダで別島ログインすると既定の checkID で 403 拒否
    const blockedByHeader = await app.request(`/api/island/${idB}/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-owner-island-id": String(idA),
      },
      body: JSON.stringify({ password: "pwB" }),
    });
    expect(blockedByHeader.status).toBe(403);

    // 自島へのログインは x-owner-island-id が一致するため許可
    const allowedSameIsland = await app.request(`/api/island/${idA}/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-owner-island-id": String(idA),
      },
      body: JSON.stringify({ password: "pwA" }),
    });
    expect(allowedSameIsland.status).toBe(200);

    // マスターパスワードなら別島 x-owner-island-id があってもバイパス可能
    const masterBypass = await app.request(`/api/island/${idB}/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-owner-island-id": String(idA),
      },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(masterBypass.status).toBe(200);

    // M05: qhako 既定 guestPassword は "bbsPass"、buildDefaultSettings は明示指定を優先、pbkdf2 ハッシュ検証対応
    expect(settings.guestPassword).toBe("bbsPass");
    expect(
      buildDefaultSettings({
        ruleset: "qhako",
        guestPassword: "custom-guest-pw",
      }).guestPassword,
    ).toBe("custom-guest-pw");
    expect(await checkPassLocalBbs(hako, idA, "bbsPass")).toBe(2);

    const hashedGuest = await encodeSecretPassword("secret-guest-pw");
    settings.guestPassword = hashedGuest;
    expect(await checkPassLocalBbs(hako, idA, "secret-guest-pw")).toBe(2);
    expect(await checkPassLocalBbs(hako, idA, "wrong-guest-pw")).toBe(0);
    expect(await checkPassLocalBbs(hako, idA, hashedGuest)).toBe(0);

    const guestBbsRes = await app.request(`/api/island/${idA}/bbs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "foreigner",
        postType: "public",
        name: "HashedGuest",
        message: "Hello with pbkdf2",
        password: "secret-guest-pw",
      }),
    });
    expect(guestBbsRes.status).toBe(200);

    // M07: linkCheck (403) / maintenanceLock (503) で拒否されたリクエストは accessStats に記録されない
    const extCommunity = hako.community as Hakojima["community"] & {
      securityChecks?: {
        linkCheck?: boolean;
        allowedReferers?: string[];
      };
    };
    settings.topAxes = 2;
    extCommunity.securityChecks = {
      linkCheck: true,
      allowedReferers: ["https://allowed.example.com/"],
    };
    const totalBeforeLinkReject = hako.community.accessStats.total;
    const linkRejectRes = await app.request("/api/islands", {
      headers: { referer: "https://evil.example.com/" },
    });
    expect(linkRejectRes.status).toBe(403);
    expect(hako.community.accessStats.total).toBe(totalBeforeLinkReject);

    const linkAllowRes = await app.request("/api/islands", {
      headers: { referer: "https://allowed.example.com/top" },
    });
    expect(linkAllowRes.status).toBe(200);
    expect(hako.community.accessStats.total).toBe(totalBeforeLinkReject + 1);

    extCommunity.securityChecks = undefined;
    settings.topAxes = 1;
    hako.community.maintenanceLock = true;
    const totalBeforeMaintReject = hako.community.accessStats.total;
    const maintRejectRes = await app.request(`/api/island/${idA}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "pwA" }),
    });
    expect(maintRejectRes.status).toBe(503);
    expect(hako.community.accessStats.total).toBe(totalBeforeMaintReject);

    // マスターバイパス時は通過してアクセスログに記録される
    const maintMasterRes = await app.request(`/api/island/${idA}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(maintMasterRes.status).toBe(200);
    expect(hako.community.accessStats.total).toBe(totalBeforeMaintReject + 1);
  });

  it("7. /api/lbbs/post for ocean/space enforces auth, lbbsAuth/lbbsAnon, sanitization, and masks secret posts; submap delete supports foreignerId and legacy islandId", async () => {
    const { app, hako } = setupServer();
    const idA = await mustCreateIsland(hako, "SpaceA", "pwA");
    const idB = await mustCreateIsland(hako, "SpaceB", "pwB");

    // 1) With lbbsAuth=1, unauthenticated public post to /api/lbbs/post (ocean/space) is rejected
    settings.lbbsAuth = 1;
    const unauthOcean = await app.request("/api/lbbs/post", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetType: "ocean",
        name: "Guest",
        message: "Should fail",
      }),
    });
    expect(unauthOcean.status).toBe(403);

    // 2) Unauthenticated secret post to space via targetIslandId=999 is rejected
    const unauthSecretSpace = await app.request("/api/lbbs/post", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetIslandId: 999,
        name: "Spy",
        message: "Secret attempt",
        postType: "secret",
      }),
    });
    expect(unauthSecretSpace.status).toBe(403);

    // 3) Anon post respects lbbsAnon setting
    settings.lbbsAnon = 0;
    const blockedAnon = await app.request("/api/lbbs/post", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetType: "space",
        name: "Anon",
        message: "Blocked anon",
        postType: "anon",
      }),
    });
    expect(blockedAnon.status).toBe(400);

    // 4) Authenticated foreigner secret post via /api/lbbs/post succeeds with sanitization
    const secretPost = await app.request("/api/lbbs/post", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetType: "space",
        mode: "foreigner",
        postType: "secret",
        foreignerId: idA,
        password: "pwA",
        name: "CapA\u0000\n",
        message: "TopSecret>Payload\r\n",
      }),
    });
    expect(secretPost.status).toBe(200);
    const secretJson = (await secretPost.json()) as { bbs: string[] };
    expect(secretJson.bbs[0]).toContain("SpaceA,");
    expect(secretJson.bbs[0]).toContain("TopSecret>Payload");
    expect(secretJson.bbs[0]).not.toContain("\u0000");

    // 5) With lbbsAuth=0, unauthenticated public post via /api/lbbs/post masks existing secret posts (no leak!)
    settings.lbbsAuth = 0;
    const touristPost = await app.request("/api/lbbs/post", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetIslandId: 999,
        name: "Visitor",
        message: "Hello space",
      }),
    });
    expect(touristPost.status).toBe(200);
    const touristJson = (await touristPost.json()) as { bbs: string[] };
    expect(touristJson.bbs[0]).toContain("Hello space");
    expect(touristJson.bbs[1]).toContain("- 極秘 -");
    expect(touristJson.bbs[1]).not.toContain("TopSecret");

    // 6) Other foreigner cannot delete SpaceA's post, while SpaceA can delete via foreignerId (and legacy islandId)
    const badSpaceDel = await app.request("/api/space/bbs/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ index: 1, foreignerId: idB, password: "pwB" }),
    });
    expect(badSpaceDel.status).toBe(403);

    const okSpaceDel = await app.request("/api/space/bbs/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ index: 1, foreignerId: idA, password: "pwA" }),
    });
    expect(okSpaceDel.status).toBe(200);
    expect(hako.spaceMap.bbs.some((l) => l.includes("TopSecret"))).toBe(false);

    // Legacy islandId field on /api/ocean/bbs/delete also works for backward compatibility
    const oceanPost = await app.request("/api/ocean/bbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "CapA",
        message: "Ocean legacy del test",
        mode: "foreigner",
        foreignerId: idA,
        password: "pwA",
      }),
    });
    expect(oceanPost.status).toBe(200);
    const legacyOceanDel = await app.request("/api/ocean/bbs/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ index: 0, islandId: idA, password: "pwA" }),
    });
    expect(legacyOceanDel.status).toBe(200);
    expect(
      hako.oceanMap.bbs.some((l) => l.includes("Ocean legacy del test")),
    ).toBe(false);
  });

  it("6. builds tournament schedule with current phase/turnCount, interTime/interTime2, consolationMatch, and hako-scoped isTournamentMode", async () => {
    const { app, hako } = setupServer();
    const baseMs = Date.parse("2030-01-01T00:00:00+09:00");
    hako.islandLastTime = baseMs;
    hako.islandTurn = 55; // 開発最終ターン (48 + 8 = 56 の直前)
    hako.community.settingsOverrides = {
      ...(hako.community.settingsOverrides ?? {}),
      gameModeFlags: { tournament: 1 },
    };
    for (let i = 1; i <= 10; i++) {
      await mustCreateIsland(hako, `TournIsl${i}`, `pw${i}`);
    }
    hako.community.tournament.phase = "develop";
    hako.community.tournament.turnCount = 1; // tmTime2[1] = 0h

    // M32: トーナメント開催中 (hako.community.settingsOverrides.gameModeFlags.tournament) は未認証の一般参加者にも早見表を返却する (Perl hako-make.cgi:1720-1799 準拠)
    const unauthRes = await app.request("/api/rules");
    expect(unauthRes.status).toBe(200);
    const unauthBody = (await unauthRes.json()) as {
      adminSettings?: unknown;
      tournamentSchedule: unknown[];
      tournamentAlist: string;
    };
    expect(unauthBody.adminSettings).toBeUndefined();
    expect(unauthBody.tournamentSchedule.length).toBeGreaterThan(0);
    expect(unauthBody.tournamentAlist).toContain(
      "ターン\t島数\t進行状態\t更新時間",
    );

    // settings.gameMode が normal のままでも hako.community.settingsOverrides.gameModeFlags.tournament で判定されること
    const res = await app.request("/api/rules", {
      headers: { "x-admin-password": settings.masterPassword },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      allyFlg: number;
      allyDisp: number;
      tournamentSchedule: Array<{
        turn: number;
        islandCount: number;
        phase: string;
        time: string;
      }>;
    };
    expect(body.allyFlg).toBe(0);
    expect(body.allyDisp).toBe(0);
    expect(body.tournamentSchedule.length).toBeGreaterThan(0);

    // Turn 55 (開発, turnCount=1 -> +0h): 1月 1日 0時 0分
    expect(body.tournamentSchedule[0]).toEqual({
      turn: 55,
      islandCount: 10,
      phase: "開発",
      time: "1月 1日 0時 0分",
    });
    // Turn 56 (開発→戦闘, 決勝以外 -> +interTime(20h) + tmTime3[0](8h) = +28h): 1月 2日 4時 0分
    expect(body.tournamentSchedule[1]).toEqual({
      turn: 56,
      islandCount: 10,
      phase: "戦闘♪",
      time: "1月 2日 4時 0分",
    });
    // Turn 62 (戦闘→開発 -> +interTime2(2h) + tmTime2[0](4h) = +6h, 10->5->敗者復活で6島): 1月 3日 2時 0分
    const round2Start = body.tournamentSchedule.find((r) => r.turn === 62);
    expect(round2Start).toEqual({
      turn: 62,
      islandCount: 6,
      phase: "開発",
      time: "1月 3日 2時 0分",
    });

    // 敗者復活無効時は 10 -> 5 島のまま
    const extSettings = settings as unknown as { consolationMatch?: boolean };
    const prevConsolation = extSettings.consolationMatch;
    try {
      extSettings.consolationMatch = false;
      const resNoConsolation = await app.request("/api/rules", {
        headers: { "x-admin-password": settings.masterPassword },
      });
      const bodyNoConsolation = (await resNoConsolation.json()) as {
        tournamentSchedule: Array<{
          turn: number;
          islandCount: number;
          phase: string;
          time: string;
        }>;
      };
      expect(
        bodyNoConsolation.tournamentSchedule.find((r) => r.turn === 62)
          ?.islandCount,
      ).toBe(5);
    } finally {
      extSettings.consolationMatch = prevConsolation;
    }

    // 既に戦闘中 (phase="battle", turnCount=1) から開始時は interTime を重複加算せず tmTime3[1]=0h で開始
    hako.islandTurn = 57;
    hako.islandLastTime = baseMs + 45 * 1000;
    hako.community.tournament.phase = "battle";
    hako.community.tournament.turnCount = 1;
    const resInBattle = await app.request("/api/rules", {
      headers: { "x-admin-password": settings.masterPassword },
    });
    const bodyInBattle = (await resInBattle.json()) as {
      tournamentSchedule: Array<{
        turn: number;
        islandCount: number;
        phase: string;
        time: string;
      }>;
    };
    expect(bodyInBattle.tournamentSchedule[0]).toEqual({
      turn: 57,
      islandCount: 10,
      phase: "戦闘♪",
      time: "1月 1日 0時 0分",
    });

    // 決勝 (2島) では開発→戦闘切替時に interTime(20h) を加算せず tmTime3[0](8h) のみ
    hako.islands = hako.islands.slice(0, 2);
    hako.islandTurn = 55;
    hako.islandLastTime = baseMs;
    hako.community.tournament.phase = "develop";
    hako.community.tournament.turnCount = 1;
    const resFinal = await app.request("/api/rules", {
      headers: { "x-admin-password": settings.masterPassword },
    });
    const bodyFinal = (await resFinal.json()) as {
      tournamentSchedule: Array<{
        turn: number;
        islandCount: number;
        phase: string;
        time: string;
      }>;
    };
    expect(bodyFinal.tournamentSchedule[1]).toEqual({
      turn: 56,
      islandCount: 2,
      phase: "戦闘♪",
      time: "1月 1日 8時 0分",
    });
  });

  it("10. submap & island BBS APIs enforce 4-tier checkPasslocalbbs (master/guest/island/reject) and lipdisp IP/host recording", async () => {
    const { app, hako, repo } = setupServer();
    const idA = await mustCreateIsland(hako, "BbsA", "pwA");
    repo.saveAll(hako);
    settings.lbbsAuth = 1;
    settings.lbbsAnon = 1;
    settings.guestPassword = "guest-pw";
    settings.lipdisp = 1;

    // 1) 海域BBS: GUESTパスワード認証 (level 2) + IP付記
    const guestOcean = await app.request("/api/ocean/bbs", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "198.51.100.20",
      },
      body: JSON.stringify({
        name: "SeaGuest",
        message: "Hello from guest",
        password: "guest-pw",
      }),
    });
    expect(guestOcean.status).toBe(200);
    const guestOceanJson = (await guestOcean.json()) as { bbs: string[] };
    expect(guestOceanJson.bbs[0]).toContain("0<GUEST(198.51.100.20)<0>");

    // 2) 宇宙BBS: マスターPW認証 (level 3) + IP付記
    const masterSpace = await app.request("/api/space/bbs", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "cf-connecting-ip": "198.51.100.21",
      },
      body: JSON.stringify({
        name: "Admin",
        message: "Admin notice",
        password: settings.masterPassword,
      }),
    });
    expect(masterSpace.status).toBe(200);
    const masterSpaceJson = (await masterSpace.json()) as { bbs: string[] };
    expect(masterSpaceJson.bbs[0]).toContain("0<管理人(198.51.100.21)<0>");

    // 3) 海域BBS: 匿名投稿時にクライアントホスト名を常時保存しつつ、一般閲覧者へは秘匿 (w4_06)
    const anonOcean = await app.request("/api/ocean/bbs", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "198.51.100.22",
        "x-remote-host": "ocean-anon.example.net",
      },
      body: JSON.stringify({
        name: "",
        message: "Anon sea message",
        postType: "anon",
      }),
    });
    expect(anonOcean.status).toBe(200);
    const anonOceanJson = (await anonOcean.json()) as { bbs: string[] };
    expect(hako.oceanMap.bbs[0]).toContain("3<匿名(ocean-anon.example.net)<0>");
    expect(anonOceanJson.bbs[0]).toContain("3<匿名<0>");
    expect(anonOceanJson.bbs[0]).not.toContain("ocean-anon.example.net");

    // GET /api/ocean でも lipdisp=1 に関わらず一般閲覧者には秘匿
    const getOceanRes = await app.request("/api/ocean");
    expect(getOceanRes.status).toBe(200);
    const getOceanJson = (await getOceanRes.json()) as {
      oceanMap: { bbs: string[] };
    };
    expect(getOceanJson.oceanMap.bbs[0]).toContain("3<匿名<0>");
    expect(getOceanJson.oceanMap.bbs[0]).not.toContain(
      "ocean-anon.example.net",
    );

    // 4) 島BBS (/api/island/:id/bbs): lipdisp=1 で他島オーナー投稿に IP 付記かつ ID 保持
    const islandBbs = await app.request(`/api/island/${idA}/bbs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-real-ip": "198.51.100.23",
      },
      body: JSON.stringify({
        mode: "foreigner",
        foreignerId: idA,
        password: "pwA",
        name: "CapA",
        message: "Island msg",
      }),
    });
    expect(islandBbs.status).toBe(200);
    const islandBbsJson = (await islandBbs.json()) as { bbs: string[] };
    expect(islandBbsJson.bbs[0]).toContain(`0<BbsA(198.51.100.23),${idA}<0>`);

    // 5) lipdisp=0 に戻すと非匿名投稿には IP は付記されない
    settings.lipdisp = 0;
    const noIpOcean = await app.request("/api/ocean/bbs", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "198.51.100.24",
      },
      body: JSON.stringify({
        name: "SeaGuest2",
        message: "No ip",
        password: "guest-pw",
      }),
    });
    expect(noIpOcean.status).toBe(200);
    const noIpJson = (await noIpOcean.json()) as { bbs: string[] };
    expect(noIpJson.bbs[0]).toContain("0<GUEST<0>");
    expect(noIpJson.bbs[0]).not.toContain("198.51.100.24");

    // 6) lipdisp=0 でも通常島の匿名投稿は発信元ホスト/IP を保存し、管理人閲覧時のみ表示 (w4_06)
    const anonIslandRes = await app.request(`/api/island/${idA}/bbs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "198.51.100.25",
        "x-remote-host": "island-anon.example.net",
      },
      body: JSON.stringify({
        mode: "tourist",
        postType: "anon",
        name: "",
        message: "Island anon lip0",
      }),
    });
    expect(anonIslandRes.status).toBe(200);
    const anonIslandJson = (await anonIslandRes.json()) as { bbs: string[] };
    expect(anonIslandJson.bbs[0]).toContain("3<匿名<0>");
    expect(anonIslandJson.bbs[0]).not.toContain("island-anon.example.net");

    // 一般閲覧 (/api/island/:id) や島主ログインでは秘匿
    const publicViewRes = await app.request(`/api/island/${idA}`);
    expect(publicViewRes.status).toBe(200);
    const publicViewJson = (await publicViewRes.json()) as {
      island: { bbs: string[] };
    };
    expect(publicViewJson.island.bbs[0]).toContain("3<匿名<0>");
    expect(publicViewJson.island.bbs[0]).not.toContain(
      "island-anon.example.net",
    );

    // 管理人閲覧 (POST /api/island/:id/login with masterPassword) では発信元が表示される
    const adminLoginRes = await app.request(`/api/island/${idA}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(adminLoginRes.status).toBe(200);
    const adminLoginJson = (await adminLoginRes.json()) as {
      island: { bbs: string[] };
    };
    expect(adminLoginJson.island.bbs[0]).toContain(
      "3<匿名(island-anon.example.net)<0>",
    );

    // /api/lbbs でも一般閲覧者は秘匿、管理人は表示
    const publicListRes = await app.request("/api/lbbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(publicListRes.status).toBe(200);
    const publicListJson = (await publicListRes.json()) as {
      entries: Array<{ speakerName?: string; raw: string; source: string }>;
    };
    const pubIslandAnon = publicListJson.entries.find((e) =>
      e.raw.includes("Island anon lip0"),
    );
    expect(pubIslandAnon?.speakerName).toBe("匿名");
    expect(pubIslandAnon?.raw).not.toContain("island-anon.example.net");

    const adminListRes = await app.request("/api/lbbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ masterPassword: settings.masterPassword }),
    });
    expect(adminListRes.status).toBe(200);
    const adminListJson = (await adminListRes.json()) as {
      entries: Array<{ speakerName?: string; raw: string; source: string }>;
    };
    const admIslandAnon = adminListJson.entries.find((e) =>
      e.raw.includes("Island anon lip0"),
    );
    expect(admIslandAnon?.speakerName).toBe("匿名(island-anon.example.net)");
    expect(admIslandAnon?.raw).toContain("3<匿名(island-anon.example.net)<0>");
  });

  it("8. saves commentLabels alongside comment via /api/island/:id/comment and exposes island.esa on /api/island/:id", async () => {
    const { app, hako } = setupServer();
    const idA = await mustCreateIsland(hako, "LabelIsl", "pwA");
    const islA = hako.islands.find((i) => i.id === idA);
    if (!islA) throw new Error("missing island");
    islA.esa = 3;

    const commentRes = await app.request(`/api/island/${idA}/comment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: "pwA",
        comment: "よろしく",
        commentLabels: ["資金援助できます", "怪獣バトルでの遠征受入を拒否"],
      }),
    });
    expect(commentRes.status).toBe(200);
    const commentBody = (await commentRes.json()) as {
      ok: boolean;
      comment: string;
      commentLabels: string[];
    };
    expect(commentBody.ok).toBe(true);
    expect(commentBody.comment).toBe("よろしく");
    expect(commentBody.commentLabels).toEqual([
      "資金援助できます",
      "怪獣バトルでの遠征受入を拒否",
    ]);

    const viewRes = await app.request(`/api/island/${idA}`);
    expect(viewRes.status).toBe(200);
    const viewBody = (await viewRes.json()) as {
      island: { esa?: number };
    };
    expect(viewBody.island.esa).toBe(3);
  });

  it("enforces masterPassword-only auth on present/punish/edit-land, defaults punish to queue, always logs present history, and prevents specialPassword mutation on change error", async () => {
    const { app, hako, repo } = setupServer();
    const idA = await mustCreateIsland(hako, "SpecAuthA", "pwA");
    const islA = getIsland(hako, idA);
    if (!islA) return;
    islA.money = 100;
    islA.food = 200;
    repo.saveAll(hako);

    // 1) specialPassword is rejected (403: Perl hako-io.cgi:100-133 の crypt salt 差) on present, punish, and edit-land
    for (const [path, payload] of [
      [
        "/api/maintenance/present",
        { password: settings.specialPassword, islandId: idA, money: 100 },
      ],
      [
        "/api/maintenance/punish",
        { password: settings.specialPassword, islandId: idA, kind: 10 },
      ],
      [
        "/api/maintenance/edit-land",
        {
          password: settings.specialPassword,
          islandId: idA,
          x: 2,
          y: 2,
          kind: LandKind.Plains,
          value: 0,
        },
      ],
    ] as const) {
      const res = await app.request(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      expect(res.status).toBe(403);
    }

    // 2) /maintenance/punish defaults to queue even when queued/x/y are omitted
    const defaultQueueRes = await app.request("/api/maintenance/punish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        kind: 5,
      }),
    });
    expect(defaultQueueRes.status).toBe(200);
    const defaultQueueJson = (await defaultQueueRes.json()) as {
      queued: boolean;
      queue: Array<{ islandId: number; kind: number; x: number; y: number }>;
    };
    expect(defaultQueueJson.queued).toBe(true);
    expect(defaultQueueJson.queue).toEqual([
      expect.objectContaining({ islandId: idA, kind: 5, x: 0, y: 0 }),
    ]);

    // 3) /maintenance/present does not record history when log is omitted or empty (Perl hako-make.cgi:2121-2124)
    const histBefore = hako.history.length;
    const resGiftNoLog = await app.request("/api/maintenance/present", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        money: 100,
      }),
    });
    expect(resGiftNoLog.status).toBe(200);
    expect(hako.history.length).toBe(histBefore);

    const slotOnlyGift = await app.request("/api/maintenance/present", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        slot: 2,
        count: 1,
      }),
    });
    expect(slotOnlyGift.status).toBe(200);
    expect(hako.history.length).toBe(histBefore);

    // 4) specialPassword + password mismatch on /island/:id/change does NOT max out money/food
    const moneyBefore = islA.money;
    const foodBefore = islA.food;
    const badChange = await app.request(`/api/island/${idA}/change`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "",
        oldPassword: settings.specialPassword,
        password: "new1",
        password2: "new2",
      }),
    });
    expect(badChange.status).toBe(400);
    expect(islA.money).toBe(moneyBefore);
    expect(islA.food).toBe(foodBefore);
  });

  it("maps index 36 to 究想いのら (not 32), excludes ST-missile prize-only kills when monsterKillDetails tracking exists, masks secrets for a wrong masterPassword on /api/lbbs, and hides masked secret metadata", async () => {
    const { hako, app } = setupServer();
    hako.islandTurn = 50;
    const idA = await mustCreateIsland(hako, "RankA", "pwA");
    const idB = await mustCreateIsland(hako, "RankB", "pwB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    // 1. ランキング: index 36 = 究想いのら, index 32 = 宇宙怪獣(緑)
    hako.islandTurn = 51; // 島の開始ターン以前の記録は順位に入らない (Perl ranking.cgi:241)
    recordMonsterKill(hako, idA, idA, 36);
    recordMonsterKill(hako, idA, idA, 32);
    // islB は ST ミサイルで討伐賞ビットだけ付いた状態 (monsterKillDetails 未記録) -> ランキングには計上されない
    islB.prize = "0,1,";

    const rankRes = await app.request("/api/ranking");
    expect(rankRes.status).toBe(200);
    const rankBody = (await rankRes.json()) as {
      monsterKills: Array<{
        id: number;
        count: number;
        points: number;
        breakdown: Record<string, number>;
      }>;
    };
    const rowA = rankBody.monsterKills.find((r) => r.id === idA);
    const rowB = rankBody.monsterKills.find((r) => r.id === idB);
    expect(rowA?.breakdown.究想いのら).toBe(1);
    expect(rowA?.breakdown["宇宙怪獣(緑)"]).toBe(1);
    expect(rowB?.count).toBe(0);
    expect(rowB?.points).toBe(0);

    // 2. /api/lbbs: masterPassword が違っても断らず、極秘を伏せた一覧を返す (Perl lbbslist.cgi:390-393)
    const badMasterRes = await app.request("/api/lbbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ masterPassword: "wrong-master-password" }),
    });
    expect(badMasterRes.status).toBe(200);

    // 3. /api/lbbs: 未認証ユーザーに対するマスク済み極秘投稿は turn / postType(secret vs ally_secret) を露出しない。直近30ターンの記帳かどうかだけは伝える (Perl lbbslist.cgi:432-437, 459)
    islA.ally = 1;
    islA.bbs = [
      "2<RankA,1<1>49：A主>陣営極秘本文",
      "1<RankA,1<1>48：A主>個人極秘本文",
    ];
    hako.spaceMap.bbs = ["2<RankA,1<0>49：A主>宇宙陣営極秘"];
    hako.oceanMap.bbs = ["1<RankA,1<0>47：A主>海域個人極秘"];

    const unauthLbbs = await app.request("/api/lbbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(unauthLbbs.status).toBe(200);
    const lbbsBody = (await unauthLbbs.json()) as {
      entries: Array<{
        source: string;
        turn: number;
        isRecent: boolean;
        secret: boolean;
        masked?: boolean;
        postType?: string;
        raw: string;
      }>;
    };
    expect(lbbsBody.entries.length).toBe(4);
    for (const entry of lbbsBody.entries) {
      expect(entry.masked).toBe(true);
      expect(entry.secret).toBe(true);
      expect(entry.turn).toBe(0);
      expect(entry.isRecent).toBe(true);
      expect(entry.postType).toBeUndefined();
      expect(entry.raw).toBe("1<<0>->- 極秘 -");
    }
  });
});

describe("qhako 5.54 parity (Wave 6: BF masterPassword-only auth, required hashed bfPassword, single-pass preset)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("enforces masterPassword-only auth, requires bfPassword, hashes it, and applies preset directly", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const repo = openNodeRepository(":memory:");
    repo.saveAll(hako);
    const app = createApp(hako, repo);
    settings.masterPassword = "master-only-pass";
    settings.specialPassword = "special-only-pass";

    // specialPassword では 403 拒否 (Perl hako-make.cgi:804: 通るのはマスターだけ)
    const specialDenied = await app.request("/api/maintenance/bf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.specialPassword,
        name: "SpecialDeniedBF",
        bfPassword: "bfpw",
      }),
    });
    expect(specialDenied.status).toBe(403);

    // bfPassword 未指定は 400 PASSWORD_REQUIRED
    const noPass = await app.request("/api/maintenance/bf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        name: "NoPassBF",
      }),
    });
    expect(noPass.status).toBe(400);

    // masterPassword + bfPassword + preset=2 (全て海) で初回から海地形が生成され、パスワードはハッシュ化保存される
    const okRes = await app.request("/api/maintenance/bf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        name: "SeaPresetBF",
        preset: 2,
        bfPassword: "secret-bf-pw",
        bfPassword2: "secret-bf-pw",
      }),
    });
    expect(okRes.status).toBe(200);
    const { id } = (await okRes.json()) as { id: number };
    const bf = getIsland(hako, id);
    expect(bf).toBeDefined();
    expect(bf?.password).not.toBe("secret-bf-pw");
    expect((bf?.password ?? "").length).toBeGreaterThan(20);
    expect(bf?.area).toBe(0);
    expect(bf?.oceanX).toBeTypeOf("number");
    expect(bf?.oceanY).toBeTypeOf("number");
    repo.close();
  });

  it("immediately cleans up exchange offers and bids on /api/maintenance/force-delete", async () => {
    const hako = new Hakojima();
    const repo = openNodeRepository(":memory:");
    repo.saveAll(hako);
    const app = createApp(hako, repo);

    const b1 = await mustCreateIsland(hako, "ForceDelSeller", "pw");
    const b2 = await mustCreateIsland(hako, "RemainingSeller", "pw");
    repo.saveAll(hako);

    await app.request("/api/exchange/offer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        islandId: b1,
        password: "pw",
        sellResource: "food",
        sellAmount: 100,
        wantResource: "money",
        wantAmount: 200,
      }),
    });
    const offer2Res = await app.request("/api/exchange/offer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        islandId: b2,
        password: "pw",
        sellResource: "ore",
        sellAmount: 100,
        wantResource: "money",
        wantAmount: 300,
      }),
    });
    const offer2Body = (await offer2Res.json()) as { offer: { id: number } };

    await app.request("/api/exchange/bid", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        islandId: b1,
        password: "pw",
        offerId: offer2Body.offer.id,
        bidAmount: 350,
      }),
    });

    const delRes = await app.request("/api/maintenance/force-delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        islandId: b1,
        password: settings.specialPassword,
      }),
    });
    expect(delRes.status).toBe(200);

    const exRes = await app.request("/api/exchange");
    const exBody = (await exRes.json()) as {
      offers: Array<{ id: number; sellerId: number; bidderId: number }>;
    };
    expect(exBody.offers.some((o) => o.sellerId === b1)).toBe(false);
    const livingOffer = exBody.offers.find((o) => o.id === offer2Body.offer.id);
    expect(livingOffer).toBeDefined();
    expect(livingOffer?.bidderId).toBe(0);

    repo.close();
  });
});

describe("qhako 5.54 parity (MaintenancePage /api/maintenance/present schema & resource-only gifts)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("accepts money/food-only gifts (including negative values) with custom log without slot/count on /api/maintenance/present", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const repo = openNodeRepository(":memory:");
    repo.saveAll(hako);
    const app = createApp(hako, repo);
    const idA = await mustCreateIsland(hako, "GiftTarget", "pwA");
    const islA = getIsland(hako, idA);
    if (!islA) throw new Error("island missing");
    islA.money = 1000;
    islA.food = 300;
    const presentsBefore = [...islA.presents];

    // 資金(+500)・食料(-500 -> 0にクランプ)・任意ログのみ贈呈（slot/count なし）
    const res = await app.request("/api/maintenance/present", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        money: 500,
        food: -500,
        log: "に特別な贈り物と調整が行われました。",
      }),
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      money: number;
      food: number;
      presents: number[];
    };
    expect(json.ok).toBe(true);
    expect(json.money).toBe(1500);
    expect(json.food).toBe(0);
    expect(json.presents).toEqual(presentsBefore);
    expect(hako.history.at(-1)?.log).toBe(
      "GiftTarget島に特別な贈り物と調整が行われました。",
    );

    // count: 0 を含めるとスキーマ検証で 400 になることを確認
    const badRes = await app.request("/api/maintenance/present", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        slot: 0,
        count: 0,
        money: 100,
      }),
    });
    expect(badRes.status).toBe(400);
    repo.close();
  });

  it("uses settings.yosenTurn when building tournament schedule in /api/rules", async () => {
    applyRuleset("qhako", { gameMode: "tournament", yosenTurn: 12 });
    const hako = new Hakojima();
    hako.islandTurn = 1;
    await mustCreateIsland(hako, "YosenA", "pw1");
    await mustCreateIsland(hako, "YosenB", "pw2");
    const repo = openNodeRepository(":memory:");
    repo.saveAll(hako);
    const app = createApp(hako, repo);

    const res = await app.request("/api/rules?includeTournamentSchedule=1", {
      headers: { "x-admin-password": settings.masterPassword },
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      tournamentSchedule?: Array<{ turn: number; phase: string }>;
    };
    const rows = json.tournamentSchedule ?? [];
    expect(rows.length).toBeGreaterThan(0);
    // yosenTurn=12 の場合、turn=11 は予選、turn=12 から開発期間に切り替わる
    const row11 = rows.find((r) => r.turn === 11);
    const row12 = rows.find((r) => r.turn === 12);
    expect(row11?.phase).toContain("予選");
    expect(row12?.phase).toContain("開発");
    repo.close();
  });

  it("preserves vanished island maxPop record in /api/ranking after island ID reuse (Perl hako-make.cgi rekidaiPopMain)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    hako.islandTurn = 1;
    const repo = openNodeRepository(":memory:");

    // 1. 島1 (OldLegend) がターン5に高人口 8000 を記録
    const id1 = await mustCreateIsland(hako, "OldLegend", "pw");
    expect(id1).toBe(1);
    const oldIsl = getIsland(hako, id1);
    if (!oldIsl) throw new Error("old island not found");
    hako.islandTurn = 5;
    oldIsl.pop = 8000;
    updateRankingsOnTurn(hako);

    // 2. 島1が消滅し、ターン20に同じID 1で新規島 (NewBorn) が作成される
    hako.islands = hako.islands.filter((i) => i.id !== id1);
    hako.islandTurn = 20;
    const reusedId = await mustCreateIsland(hako, "NewBorn", "pw");
    expect(reusedId).toBe(id1);
    const newIsl = getIsland(hako, reusedId);
    if (!newIsl) throw new Error("new island not found");
    newIsl.pop = 500;
    updateRankingsOnTurn(hako);

    // 3. 永続化→再読込しても旧島記録・新島記録の両方が残ることを検証
    repo.saveAll(hako);
    const reloaded = new Hakojima();
    expect(repo.loadInto(reloaded)).toBe(true);
    const app = createApp(reloaded, repo);

    const res = await app.request("/api/ranking");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      maxPop: Array<{
        id: number;
        name: string;
        pop: number;
        turn: number;
        alive?: boolean;
      }>;
    };

    const oldRec = body.maxPop.find((r) => r.name === "OldLegend");
    const newRec = body.maxPop.find((r) => r.name === "NewBorn");
    expect(oldRec).toEqual({
      id: id1,
      name: "OldLegend",
      pop: 8000,
      turn: 5,
      alive: false,
    });
    expect(newRec).toEqual({
      id: id1,
      name: "NewBorn",
      pop: 500,
      turn: 20,
      alive: true,
    });
    // 人口降順で旧島記録が上位に残る
    expect(body.maxPop[0]?.name).toBe("OldLegend");
    repo.close();
  });

  it("uses Perl unified IDs (0..11) and coordinates (x, y) for immediate /api/maintenance/punish (queued: false)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const repo = openNodeRepository(":memory:");
    repo.saveAll(hako);
    const app = createApp(hako, repo);
    const idA = await mustCreateIsland(hako, "ImmediatePunish", "pwA");
    const islA = getIsland(hako, idA);
    if (!islA) throw new Error("island missing");

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    islA.money = 2000;
    islA.food = 1600;
    islA.lands[3][4] = { kind: LandKind.Town, value: 80 };
    islA.lands[7][8] = { kind: LandKind.Plains, value: 0 };
    repo.saveAll(hako);

    // 1) kind = 0 (なし): 何もしないこと
    const logsBefore0 = hako.logData.getLog().length;
    const res0 = await app.request("/api/maintenance/punish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        kind: 0,
        x: 3,
        y: 4,
        queued: false,
      }),
    });
    expect(res0.status).toBe(200);
    expect(islA.money).toBe(2000);
    expect(islA.food).toBe(1600);
    expect(islA.disasterCount).toBe(0);
    expect(islA.lands[3][4].kind).toBe(LandKind.Town);
    expect(hako.logData.getLog().length).toBe(logsBefore0);

    // 2) kind = 1 (地震): 食料半減ではなく指定座標での地震が発生すること
    const res1 = await app.request("/api/maintenance/punish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        kind: 1,
        x: 3,
        y: 4,
        queued: false,
      }),
    });
    expect(res1.status).toBe(200);
    expect(islA.food).toBe(1600);
    expect(islA.disasterCount).toBe(1);
    const quakeLogs = hako.logData.getLog();
    expect(
      quakeLogs.some(
        (l) =>
          l.log.includes('"disaster.earthquakeStart"') &&
          l.log.includes("[3,4]"),
      ),
    ).toBe(true);
    expect(quakeLogs.some((l) => l.log.includes('"punish_'))).toBe(false);

    // 3) kind = 8 (噴火): 指定座標 (7, 8) が山になること
    const res8 = await app.request("/api/maintenance/punish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        kind: 8,
        x: 7,
        y: 8,
        queued: false,
      }),
    });
    expect(res8.status).toBe(200);
    expect(islA.lands[7][8].kind).toBe(LandKind.Mountain);
    expect(islA.disasterCount).toBe(2);

    repo.close();
  });

  it("does not append history when /api/maintenance/present log is empty or omitted, and appends when provided (Perl hako-make.cgi:2121-2124)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const repo = openNodeRepository(":memory:");
    repo.saveAll(hako);
    const app = createApp(hako, repo);
    const idA = await mustCreateIsland(hako, "SilentGift", "pwA");
    const islA = getIsland(hako, idA);
    if (!islA) throw new Error("island missing");

    const histBefore = hako.history.length;

    // 1) log: "" (空文字) -> 履歴は増えない
    const resEmpty = await app.request("/api/maintenance/present", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        money: 200,
        log: "",
      }),
    });
    expect(resEmpty.status).toBe(200);
    expect(hako.history.length).toBe(histBefore);

    // 2) log 未指定 -> 履歴は増えない
    const resOmitted = await app.request("/api/maintenance/present", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        food: 100,
      }),
    });
    expect(resOmitted.status).toBe(200);
    expect(hako.history.length).toBe(histBefore);

    // 3) メッセージ指定あり -> `${isl.name}島${customLog}` が履歴へ追加される
    const resWithLog = await app.request("/api/maintenance/present", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        money: 300,
        log: "に運営から感謝の贈り物がありました。",
      }),
    });
    expect(resWithLog.status).toBe(200);
    expect(hako.history.length).toBe(histBefore + 1);
    expect(hako.history.at(-1)?.log).toBe(
      "SilentGift島に運営から感謝の贈り物がありました。",
    );

    repo.close();
  });

  it("returns empty tournament schedule when 0 or 1 non-BF islands exist and outputs full 16-island tournament through final without 200-step truncation", async () => {
    // 0島時は空配列・空文字
    applyRuleset("qhako", { gameMode: "tournament", yosenTurn: 48 });
    const hakoEmpty = new Hakojima();
    hakoEmpty.islandTurn = 1;
    hakoEmpty.islandLastTime = Date.now();
    const repoEmpty = openNodeRepository(":memory:");
    repoEmpty.saveAll(hakoEmpty);
    const appEmpty = createApp(hakoEmpty, repoEmpty);

    const res0 = await appEmpty.request(
      "/api/rules?includeTournamentSchedule=1",
      { headers: { "x-admin-password": settings.masterPassword } },
    );
    expect(res0.status).toBe(200);
    const body0 = (await res0.json()) as {
      tournamentSchedule: Array<{
        turn: number;
        islandCount: number;
        phase: string;
        time: string;
      }>;
      tournamentAlist: string;
    };
    expect(body0.tournamentSchedule).toEqual([]);
    expect(body0.tournamentAlist).toBe("");

    // 1島のみ（非BF島が1島）時も空配列・空文字
    await mustCreateIsland(hakoEmpty, "SoloIsl", "pw1");
    const res1 = await appEmpty.request(
      "/api/rules?includeTournamentSchedule=1",
      { headers: { "x-admin-password": settings.masterPassword } },
    );
    expect(res1.status).toBe(200);
    const body1 = (await res1.json()) as {
      tournamentSchedule: Array<{
        turn: number;
        islandCount: number;
        phase: string;
        time: string;
      }>;
      tournamentAlist: string;
    };
    expect(body1.tournamentSchedule).toEqual([]);
    expect(body1.tournamentAlist).toBe("");
    repoEmpty.close();

    // 16島のフル規模トーナメント（yosenTurn=200 で 200 ステップを超える構成）でも決勝戦最終ターンまで打ち切られず出力される
    applyRuleset("qhako", { gameMode: "tournament", yosenTurn: 200 });
    const hakoFull = new Hakojima();
    hakoFull.islandTurn = 1;
    hakoFull.islandLastTime = Date.now();
    for (let i = 1; i <= 16; i++) {
      await mustCreateIsland(hakoFull, `FullTourn${i}`, `pw${i}`);
    }
    const repoFull = openNodeRepository(":memory:");
    repoFull.saveAll(hakoFull);
    const appFull = createApp(hakoFull, repoFull);

    const resFull = await appFull.request(
      "/api/rules?includeTournamentSchedule=1",
      { headers: { "x-admin-password": settings.masterPassword } },
    );
    expect(resFull.status).toBe(200);
    const bodyFull = (await resFull.json()) as {
      tournamentSchedule: Array<{
        turn: number;
        islandCount: number;
        phase: string;
        time: string;
      }>;
      tournamentAlist: string;
    };
    // 予選 1..199 (199) + 16島(14) + 8島(14) + 4島(14) + 決勝2島(8+12=20) = 261行
    expect(bodyFull.tournamentSchedule.length).toBeGreaterThan(200);
    expect(bodyFull.tournamentSchedule.length).toBe(261);
    const lastRow =
      bodyFull.tournamentSchedule[bodyFull.tournamentSchedule.length - 1];
    expect(lastRow?.turn).toBe(261);
    expect(lastRow?.islandCount).toBe(2);
    expect(lastRow?.phase).toBe("戦闘♪");
    expect(bodyFull.tournamentAlist.split("\n").length).toBe(262); // header + 261 rows
    repoFull.close();
  });

  it("preserves normalized newlines in profile bio while stripping NUL and other control chars (Perl profile.cgi:219-221, 464-476)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    hako.islandTurn = 1;
    hako.islandLastTime = Date.now();
    const id = await mustCreateIsland(hako, "BioMulti", "pwBio");
    const repo = openNodeRepository(":memory:");
    repo.saveAll(hako);
    const app = createApp(hako, repo);

    const rawBio =
      "1行目\r\n2行目\r3行目\n制御\u0000文字\u0007と\tタブ\u001bESC\u007fDEL";
    const updateRes = await app.request(`/api/profiles/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: "pwBio",
        bio: rawBio,
        myhomeImage: "",
        customBg: "",
        customCss: "",
        hideProfile: false,
      }),
    });
    expect(updateRes.status).toBe(200);
    const updated = (await updateRes.json()) as { profile: { bio: string } };
    expect(updated.profile.bio).toBe(
      "1行目\n2行目\n3行目\n制御文字とタブESCDEL",
    );

    const getRes = await app.request(`/api/profiles/${id}`);
    expect(getRes.status).toBe(200);
    const fetched = (await getRes.json()) as { profile: { bio: string } };
    expect(fetched.profile.bio).toBe(
      "1行目\n2行目\n3行目\n制御文字とタブESCDEL",
    );
    repo.close();
  });

  it("filters monsterKills, vprizes, prizeMoney, and shipSinks by startTurn query and excludes pre-startTurn events on ID reuse", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    hako.islandTurn = 1;
    const repo = openNodeRepository(":memory:");
    const idA = await mustCreateIsland(hako, "PeriodA", "pwA");
    const idB = await mustCreateIsland(hako, "PeriodB", "pwB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    // ターン 10 に発生したイベント
    hako.islandTurn = 10;
    recordMonsterKill(hako, idA, idA, 0); // いのら (5pt)
    islA.vprizes[0] = (islA.vprizes[0] ?? 0) + 1;
    recordVprize(hako, idA, 0, 10);
    recordPrizeMoney(hako, idA, "monster", 1000);
    recordShipSink(hako, idA, 0, false); // 海賊船 (6pt)

    // ターン 60 に発生したイベント
    hako.islandTurn = 60;
    recordMonsterKill(hako, idA, idA, 1); // レッドいのら (3pt)
    recordMonsterKill(hako, idB, idA, 0); // 他島いのら (2.5pt)
    islA.vprizes[2] = (islA.vprizes[2] ?? 0) + 1;
    recordVprize(hako, idA, 2, 60);
    recordPrizeMoney(hako, idA, "treasure", 2500);
    recordShipSink(hako, idA, 4, true); // 幽霊船ミサイル撃沈 (5.5pt)

    repo.saveAll(hako);
    const app = createApp(hako, repo);

    // startTurn=50 -> ターン 60 分のみ集計
    const res50 = await app.request("/api/ranking?startTurn=50");
    expect(res50.status).toBe(200);
    const body50 = (await res50.json()) as {
      startTurn: number;
      monsterKills: Array<{ id: number; count: number; points: number }>;
      vprizes: Array<{ id: number; total: number; vprizes: number[] }>;
      prizeMoney: Record<number, number>;
      prizeMoneyRanking: Array<{
        id: number;
        total: number;
        breakdown: Record<string, number>;
      }>;
      shipSinks: Record<number, number>;
      shipSinkRanking: Array<{ id: number; count: number; points: number }>;
    };

    expect(body50.startTurn).toBe(50);
    const mkA50 = body50.monsterKills.find((r) => r.id === idA);
    const mkB50 = body50.monsterKills.find((r) => r.id === idB);
    expect(mkA50?.count).toBe(1);
    expect(mkA50?.points).toBe(3);
    expect(mkB50?.count).toBe(1);
    expect(mkB50?.points).toBe(2.5);

    const vpA50 = body50.vprizes.find((r) => r.id === idA);
    expect(vpA50?.total).toBe(1);
    expect(vpA50?.vprizes[0]).toBe(0);
    expect(vpA50?.vprizes[2]).toBe(1);

    const pmA50 = body50.prizeMoneyRanking.find((r) => r.id === idA);
    expect(pmA50?.total).toBe(2500);
    expect(pmA50?.breakdown.monster).toBe(0);
    expect(pmA50?.breakdown.treasure).toBe(2500);
    expect(body50.prizeMoney[idA]).toBe(2500);

    const ssA50 = body50.shipSinkRanking.find((r) => r.id === idA);
    expect(ssA50?.count).toBe(1);
    expect(ssA50?.points).toBe(5.5);
    expect(body50.shipSinks[idA]).toBe(1);

    // startTurn=1 -> 全期間（ターン 10 + ターン 60）を集計
    const res1 = await app.request("/api/ranking?startTurn=1");
    expect(res1.status).toBe(200);
    const body1 = (await res1.json()) as typeof body50;
    const mkA1 = body1.monsterKills.find((r) => r.id === idA);
    expect(mkA1?.count).toBe(2);
    expect(mkA1?.points).toBe(8);
    expect(body1.vprizes.find((r) => r.id === idA)?.total).toBe(2);
    expect(body1.prizeMoney[idA]).toBe(3500);
    expect(body1.shipSinkRanking.find((r) => r.id === idA)?.points).toBe(11.5);

    // ID再利用相当: islA.startTurn=30 の場合、startTurn=5 でもターン 10 の旧島イベントは除外される
    islA.startTurn = 30;
    const resReuse = await app.request("/api/ranking?startTurn=5");
    expect(resReuse.status).toBe(200);
    const bodyReuse = (await resReuse.json()) as typeof body50;
    expect(bodyReuse.monsterKills.find((r) => r.id === idA)?.points).toBe(3);
    expect(bodyReuse.vprizes.find((r) => r.id === idA)?.total).toBe(1);
    expect(bodyReuse.prizeMoney[idA]).toBe(2500);
    expect(bodyReuse.shipSinkRanking.find((r) => r.id === idA)?.points).toBe(
      5.5,
    );

    repo.close();
  });

  it("/api/lbbs returns entries in Island -> Space -> Ocean order (Perl lbbslist.cgi parity)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const repo = openNodeRepository(":memory:");
    const app = createApp(hako, repo);
    const idA = await mustCreateIsland(hako, "OrderIsl", "pwA");
    const islA = getIsland(hako, idA);
    if (!islA) return;
    islA.bbs[0] = "0>10：Guest>Island post";
    hako.oceanMap.bbs = ["0>11：Sailor>Ocean post"];
    hako.spaceMap.bbs = ["0>12：Astro>Space post"];
    repo.saveAll(hako);

    const res = await app.request("/api/lbbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      entries: Array<{ source: string }>;
      submaps: Array<{ source: string; id: number }>;
    };
    expect(body.entries.map((e) => e.source)).toEqual([
      "OrderIsl",
      "Space",
      "Ocean",
    ]);
    expect(body.submaps.map((s) => s.source)).toEqual(["Space", "Ocean"]);

    repo.close();
  });

  it("H12 & M35: /api/ranking shipSinkRanking breakdown maps all 14 ship indices without 2-slot offset using Perl @HshipName labels", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const repo = openNodeRepository(":memory:");
    const app = createApp(hako, repo);
    const idA = await mustCreateIsland(hako, "ShipRankIsl", "pwA");
    hako.islandTurn = 10;

    const expectedLabels = [
      "海賊船",
      "海獣掃討艇",
      "イージス艦",
      "海底探査船",
      "幽霊船",
      "宝船",
      "小型漁船",
      "中型漁船",
      "大型漁船",
      "翼竜",
      "流氷",
      "夫婦岩",
      "豪華客船",
      "海風船",
    ];
    for (let s = 0; s < expectedLabels.length; s++) {
      recordShipSink(hako, idA, s, false);
    }

    const res = await app.request("/api/ranking");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      shipSinkRanking: Array<{
        id: number;
        count: number;
        breakdown: Record<string, number>;
      }>;
    };
    const row = body.shipSinkRanking.find((r) => r.id === idA);
    expect(row?.count).toBe(14);
    expect(Object.keys(row?.breakdown ?? {})).toEqual(expectedLabels);
    for (const label of expectedLabels) {
      expect(row?.breakdown[label]).toBe(1);
    }

    repo.close();
  });

  it("M30: GET /api/island/:id (hideMoneyMode=1) and POST /api/island/:id/login count SS Defence (value===3) in missileK", async () => {
    applyRuleset("qhako", { hideMoneyMode: 1 });
    const hako = new Hakojima();
    const repo = openNodeRepository(":memory:");
    const app = createApp(hako, repo);
    const idA = await mustCreateIsland(hako, "SsDefIsl", "pwA");
    const islA = getIsland(hako, idA);
    if (!islA) return;

    // 初期基地をクリアして Lv1 Base (1発) + SS防衛施設2基 (各1発) = 計3発 に設定
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        if (
          islA.lands[x][y].kind === LandKind.Base ||
          islA.lands[x][y].kind === LandKind.Sbase ||
          islA.lands[x][y].kind === LandKind.Defence
        ) {
          islA.lands[x][y] = { kind: LandKind.Plains, value: 0 };
        }
      }
    }
    islA.lands[3][3] = { kind: LandKind.Base, value: 0 }; // 1
    islA.lands[4][4] = { kind: LandKind.Defence, value: 3 }; // +1 (SS防衛施設)
    islA.lands[5][5] = { kind: LandKind.Defence, value: 3 }; // +1 (SS防衛施設)
    islA.lands[6][6] = { kind: LandKind.Defence, value: 2 }; // S防衛施設は発射数対象外
    repo.saveAll(hako);

    const sightRes = await app.request(`/api/island/${idA}`);
    expect(sightRes.status).toBe(200);
    const sightBody = (await sightRes.json()) as {
      island: { missileK?: number };
    };
    expect(sightBody.island.missileK).toBe(3);

    const ownerRes = await app.request(`/api/island/${idA}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "pwA" }),
    });
    expect(ownerRes.status).toBe(200);
    const ownerBody = (await ownerRes.json()) as {
      island: { missileK?: number };
    };
    expect(ownerBody.island.missileK).toBe(3);

    repo.close();
  });
});
