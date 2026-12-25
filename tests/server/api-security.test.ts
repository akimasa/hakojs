import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  bidExchangeOffer,
  createExchangeOffer,
  EXCHANGE_PENALTY_SELLER_ID,
  MONSTER_RANKING_POINTS,
  postCampBbs,
  processExchangeTurn,
  recordCampShareHistory,
  recordMonsterKill,
  recordPrizeMoney,
  recordShipSink,
  recordWorldStatsHistory,
  SHIP_RANKING_POINTS,
  sanitizePetImageUrl,
  settleExchangeOffer,
} from "../../src/core/community";
import coms from "../../src/core/coms";
import Hakojima from "../../src/core/Hakojima";
import { encodeMonsterValue } from "../../src/core/hex";
import { lands as LandKind } from "../../src/core/Island";
import { createNewIsland } from "../../src/core/islandActions";
import {
  getCamouflagedIsland,
  getIsland,
  getIslandsCamouflagedSummary,
} from "../../src/core/queries";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../src/core/settings";
import { syncOceanMap } from "../../src/core/turn/submaps";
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

describe("Agent-08 qhako parity: security, permissions, exchange, camp, maintenance, rankings, stats, profiles, lbbs, analyzer, queries", () => {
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

  it("1-1. blocks unauthenticated BBS secret leak via unverified foreignerId", async () => {
    const { app, hako, repo } = setupServer();
    const idA = await mustCreateIsland(hako, "Alpha", "pwA");
    const idB = await mustCreateIsland(hako, "Beta", "pwB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) return;
    islA.ally = 1;
    islB.ally = 1;
    repo.saveAll(hako);

    // Beta posts a secret message on Alpha's BBS
    const postSecret = await app.request(`/api/island/${idA}/bbs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "foreigner",
        postType: "secret",
        name: "BetaOwner",
        message: "SUPER_SECRET_ALPHA_BETA",
        foreignerId: idB,
        password: "pwB",
      }),
    });
    expect(postSecret.status).toBe(200);

    // Attacker posts as tourist while spoofing foreignerId: idB WITHOUT password
    settings.lbbsAuth = 0;
    settings.lbbsAnon = 1;
    const spoofPost = await app.request(`/api/island/${idA}/bbs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "tourist",
        postType: "public",
        name: "Attacker",
        message: "Hello",
        foreignerId: idB,
      }),
    });
    expect(spoofPost.status).toBe(200);
    const spoofJson = (await spoofPost.json()) as { bbs: string[] };
    expect(spoofJson.bbs.join("\n")).not.toContain("SUPER_SECRET_ALPHA_BETA");
    expect(spoofJson.bbs.join("\n")).toContain("- 極秘 -");
  });

  it("1-2 & 1-3. enforces camp HQ access control (ally<=0 & BF excluded, rich commands) and restricts camp switching", async () => {
    const { app, hako } = setupServer();
    const idUnaff = await mustCreateIsland(hako, "Unaff", "pwU");
    const idA = await mustCreateIsland(hako, "AllyA", "pwA", "OwnerA");
    const idB = await mustCreateIsland(hako, "AllyB", "pwB", "OwnerB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) return;

    settings.allyFlg = 1;
    islA.ally = 2;
    islB.ally = 2;
    islA.lands[2][2] = { kind: LandKind.Base, value: 120 };
    islA.commands[0] = {
      kind: coms.coms.missileNM.id,
      target: idB,
      x: 3,
      y: 4,
      arg: 5,
      tx: 6,
      ty: 7,
    };

    // Unaffiliated viewer gets empty allies list
    const unaffHq = await app.request("/api/camp/hq", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ islandId: idUnaff, password: "pwU" }),
    });
    expect(unaffHq.status).toBe(200);
    const unaffJson = (await unaffHq.json()) as {
      ally: number;
      allies: unknown[];
      bbs: unknown[];
    };
    expect(unaffJson.ally).toBe(0);
    expect(unaffJson.allies).toEqual([]);
    expect(unaffJson.bbs).toEqual([]);

    // Add a Battle Field with same ally=2 -> must be excluded from HQ
    const bfRes = await app.request("/api/maintenance/bf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        name: "BF-One",
        preset: 2,
        bfPassword: "bfpw1",
      }),
    });
    expect(bfRes.status).toBe(200);
    const { id: bfId } = (await bfRes.json()) as { id: number };
    const bf = getIsland(hako, bfId);
    if (bf) bf.ally = 2;

    // AllyA HQ sees AllyA and AllyB (not BF), with rich command metadata and missileK
    const hqRes = await app.request("/api/camp/hq", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ islandId: idA, password: "pwA" }),
    });
    expect(hqRes.status).toBe(200);
    const hqJson = (await hqRes.json()) as {
      ally: number;
      allies: Array<{
        id: number;
        ownerName: string;
        missileK: number;
        commands: Array<{
          target: number;
          targetName: string;
          arg: number;
          tx: number;
          ty: number;
        }>;
      }>;
    };
    expect(hqJson.allies.map((a) => a.id)).toEqual([idA, idB]);
    const allyA = hqJson.allies.find((a) => a.id === idA);
    expect(allyA?.ownerName).toBe("OwnerA");
    expect(allyA?.missileK).toBeGreaterThanOrEqual(4);
    expect(allyA?.commands[0]).toMatchObject({
      target: idB,
      targetName: "AllyB",
      arg: 5,
      tx: 6,
      ty: 7,
    });

    // Already affiliated AllyA cannot freely switch to camp 3 with own password
    const switchFail = await app.request("/api/camp/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ islandId: idA, password: "pwA", ally: 3 }),
    });
    expect(switchFail.status).toBe(403);

    // Master password CAN switch AllyA to camp 3
    const switchAdmin = await app.request("/api/camp/join", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        islandId: idA,
        password: settings.masterPassword,
        ally: 3,
      }),
    });
    expect(switchAdmin.status).toBe(200);
    expect(getIsland(hako, idA)?.ally).toBe(3);
  });

  it("1-4. prevents secret log leak where targetId === islandId", async () => {
    const { app, hako } = setupServer();
    const idA = await mustCreateIsland(hako, "TargetA", "pwA");
    const idB = await mustCreateIsland(hako, "AttackerB", "pwB");

    hako.logData.replaceLogs([
      {
        log: "B secret spy on A",
        turn: hako.islandTurn,
        id: idB,
        targetId: idA,
        secret: true,
      },
      {
        log: "A own secret",
        turn: hako.islandTurn,
        id: idA,
        targetId: 0,
        secret: true,
      },
      {
        log: "B public attack on A",
        turn: hako.islandTurn,
        id: idB,
        targetId: idA,
        secret: false,
      },
    ]);

    const res = await app.request("/api/history/logs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ islandId: idA, password: "pwA" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { logs: Array<{ log: string }> };
    const texts = body.logs.map((l) => l.log);
    expect(texts).toContain("A own secret");
    expect(texts).toContain("B public attack on A");
    expect(texts).not.toContain("B secret spy on A");
  });

  it("1-4b. paginates /api/history/logs from newest to oldest while keeping ascending slice order", async () => {
    const { app, hako } = setupServer();
    hako.logData.replaceLogs(
      Array.from({ length: 5 }, (_, i) => ({
        log: `event-${i + 1}`,
        turn: i + 1,
        id: 1,
        targetId: 0,
        secret: false,
      })),
    );

    const p1Res = await app.request("/api/history/logs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ page: 1, pageSize: 2 }),
    });
    expect(p1Res.status).toBe(200);
    const p1 = (await p1Res.json()) as {
      logs: Array<{ log: string }>;
      total: number;
      page: number;
      pageSize: number;
      totalPages: number;
    };
    expect(p1.total).toBe(5);
    expect(p1.page).toBe(1);
    expect(p1.pageSize).toBe(2);
    expect(p1.totalPages).toBe(3);
    expect(p1.logs.map((l) => l.log)).toEqual(["event-4", "event-5"]);

    const p2Res = await app.request("/api/history/logs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ page: 2, pageSize: 2 }),
    });
    const p2 = (await p2Res.json()) as typeof p1;
    expect(p2.page).toBe(2);
    expect(p2.logs.map((l) => l.log)).toEqual(["event-2", "event-3"]);

    const p3Res = await app.request("/api/history/logs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ page: 99, pageSize: 2 }),
    });
    const p3 = (await p3Res.json()) as typeof p1;
    expect(p3.page).toBe(3);
    expect(p3.logs.map((l) => l.log)).toEqual(["event-1"]);
  });

  it("1-5. restricts /api/exchange/settle to master admin only (forbids mid-auction player settlement)", async () => {
    const { app, hako } = setupServer();
    const idSeller = await mustCreateIsland(hako, "Seller", "pwS");
    const idBidder = await mustCreateIsland(hako, "Bidder", "pwB");
    const idOther = await mustCreateIsland(hako, "Intruder", "pwI");

    const seller = getIsland(hako, idSeller);
    const bidder = getIsland(hako, idBidder);
    if (!seller || !bidder) return;
    seller.ore = 200;
    bidder.money = 1000;

    const offer = createExchangeOffer(hako, idSeller, "ore", 50, "money", 100);
    bidExchangeOffer(hako, offer.id, idBidder, 120);

    // Third-party, seller, and bidder are all forbidden from mid-auction manual settlement
    const thirdPartyRes = await app.request("/api/exchange/settle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        offerId: offer.id,
        islandId: idOther,
        password: "pwI",
      }),
    });
    expect(thirdPartyRes.status).toBe(403);

    const sellerRes = await app.request("/api/exchange/settle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        offerId: offer.id,
        islandId: idSeller,
        password: "pwS",
      }),
    });
    expect(sellerRes.status).toBe(403);

    const bidderRes = await app.request("/api/exchange/settle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        offerId: offer.id,
        islandId: idBidder,
        password: "pwB",
      }),
    });
    expect(bidderRes.status).toBe(403);
    expect(hako.community.offers).toHaveLength(1);

    // Master admin CAN settle
    const masterRes = await app.request("/api/exchange/settle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        offerId: offer.id,
        islandId: idSeller,
        password: settings.masterPassword,
      }),
    });
    expect(masterRes.status).toBe(200);
    expect(hako.community.offers).toHaveLength(0);
  });

  it("1-6. fixes adminOnlyCreate for master/special password, maintenance status flags, and maintenanceLock master bypass", async () => {
    const { app, hako } = setupServer();

    // Enable both maintenanceLock and adminOnlyCreate
    const lockRes = await app.request("/api/maintenance/lock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        maintenanceLock: true,
        adminOnlyCreate: true,
      }),
    });
    expect(lockRes.status).toBe(200);

    // /api/maintenance/status returns both flags
    const statusRes = await app.request("/api/maintenance/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(statusRes.status).toBe(200);
    const statusJson = (await statusRes.json()) as {
      maintenanceLock: boolean;
      adminOnlyCreate: boolean;
    };
    expect(statusJson.maintenanceLock).toBe(true);
    expect(statusJson.adminOnlyCreate).toBe(true);

    // Regular request blocked during maintenanceLock, but X-Master-Password bypasses
    const blocked = await app.request("/api/islands");
    expect(blocked.status).toBe(503);

    const bypassed = await app.request("/api/islands", {
      headers: { "X-Master-Password": settings.masterPassword },
    });
    expect(bypassed.status).toBe(200);

    // body.password matching masterPassword also bypasses maintenanceLock
    const bodyBypassed = await app.request("/api/island/new", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "LockMasterIsl",
        password: settings.masterPassword,
        password2: settings.masterPassword,
      }),
    });
    expect(bodyBypassed.status).toBe(200);

    const bodyWrongPw = await app.request("/api/island/new", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "LockWrongIsl",
        password: "wrong-password",
        password2: "wrong-password",
      }),
    });
    expect(bodyWrongPw.status).toBe(503);

    // During maintenanceLock, master bypass must NOT trigger automatic maybeAdvanceTurn
    const turnBeforeLockAccess = hako.islandTurn;
    hako.islandLastTime = Date.now() - settings.unitTime * 1000 * 5;
    const lockAccessRes = await app.request("/api/islands", {
      headers: { "X-Master-Password": settings.masterPassword },
    });
    expect(lockAccessRes.status).toBe(200);
    expect(hako.islandTurn).toBe(turnBeforeLockAccess);

    // Turn off maintenanceLock, keep adminOnlyCreate=true
    await app.request("/api/maintenance/lock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        maintenanceLock: false,
        adminOnlyCreate: true,
      }),
    });

    // Normal user blocked from creating island
    const userCreate = await app.request("/api/island/new", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "BlockedIsl",
        password: "userpw",
        password2: "userpw",
      }),
    });
    expect(userCreate.status).toBe(403);

    // Admin with masterPassword CAN create island
    const adminCreate = await app.request("/api/island/new", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "AdminCreatedIsl",
        password: "userpw",
        password2: "userpw",
        masterPassword: settings.masterPassword,
      }),
    });
    expect(adminCreate.status).toBe(200);
  });

  it("2. records camp share history as population % and keeps 50 campBbs entries per ally", async () => {
    const { hako } = setupServer();
    const idA = await mustCreateIsland(hako, "Camp1", "pw1");
    const idB = await mustCreateIsland(hako, "Camp2", "pw2");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) return;
    islA.ally = 1;
    islB.ally = 2;
    islA.pop = 3000;
    islB.pop = 1000;
    islA.area = 50;
    islB.area = 100;

    recordCampShareHistory(hako);
    const last = hako.community.campShareHistory.at(-1);
    expect(last?.shares[1]).toBe(75);
    expect(last?.shares[2]).toBe(25);

    // Camp 1 posts 55 times, Camp 2 posts 10 times -> Camp 1 keeps 50, Camp 2 keeps all 10
    for (let i = 0; i < 55; i++) {
      postCampBbs(hako, 1, "A", `msg-${i}`);
    }
    for (let i = 0; i < 10; i++) {
      postCampBbs(hako, 2, "B", `bmsg-${i}`);
    }
    expect(hako.community.campBbs.filter((b) => b.ally === 1)).toHaveLength(50);
    expect(hako.community.campBbs.filter((b) => b.ally === 2)).toHaveLength(10);
  });

  it("3. implements exchange auto-settle on next turn, unlimited competing bids, bidder abandonment reset, both-defaulted sanction, and NPC guilds", async () => {
    const { hako } = setupServer();
    const idA = await mustCreateIsland(hako, "ExA", "pwA");
    const idB = await mustCreateIsland(hako, "ExB", "pwB");
    const idC = await mustCreateIsland(hako, "ExC", "pwC");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    const islC = getIsland(hako, idC);
    if (!islA || !islB || !islC) return;

    islA.ore = 200;
    islB.money = 1000;
    islC.money = 1000;

    // Unlimited competing bids across B and C
    const offer = createExchangeOffer(hako, idA, "ore", 50, "money", 100);
    expect(offer.expireTurn).toBe(hako.islandTurn + 12);
    expect(bidExchangeOffer(hako, offer.id, idB, 100).ok).toBe(true);
    expect(bidExchangeOffer(hako, offer.id, idC, 120).ok).toBe(true);
    expect(bidExchangeOffer(hako, offer.id, idB, 140).ok).toBe(true);
    expect(bidExchangeOffer(hako, offer.id, idC, 160).ok).toBe(true);
    expect(offer.bidStage).toBe(4);

    // Next turn auto-settles even before expireTurn
    hako.islandTurn++;
    processExchangeTurn(hako, () => 99); // suppress NPC spawn for deterministic check
    expect(islA.ore).toBe(150);
    expect(islC.ore).toBe(80);
    expect(islC.money).toBe(840);
    expect(hako.community.offers).toHaveLength(0);

    // Bidder abandonment resets bid instead of deleting player offer
    const offerAbandon = createExchangeOffer(hako, idA, "ore", 10, "money", 50);
    bidExchangeOffer(hako, offerAbandon.id, idB, 50);
    hako.islands = hako.islands.filter((i) => i.id !== idB);
    const abandonRes = settleExchangeOffer(hako, offerAbandon.id);
    expect(abandonRes).toEqual({ ok: false, reason: "BIDDER_ABANDONED" });
    expect(hako.community.offers).toHaveLength(1);
    expect(offerAbandon.bidderId).toBe(0);

    // Both-defaulted queues -99999 penalty records for BOTH seller and buyer without halving money or incrementing disasterCount (Perl exchange.cgi:616-666)
    islA.oil = 0;
    islC.money = 10;
    const offerBoth = createExchangeOffer(hako, idA, "oil", 100, "money", 500);
    bidExchangeOffer(hako, offerBoth.id, idC, 500);
    const aMoneyBefore = islA.money;
    const cMoneyBefore = islC.money;
    const aDisBefore = islA.disasterCount;
    const cDisBefore = islC.disasterCount;
    const bothRes = settleExchangeOffer(hako, offerBoth.id);
    expect(bothRes).toEqual({ ok: false, reason: "BOTH_DEFAULTED" });
    expect(islA.money).toBe(aMoneyBefore);
    expect(islC.money).toBe(cMoneyBefore);
    expect(islA.disasterCount).toBe(aDisBefore);
    expect(islC.disasterCount).toBe(cDisBefore);
    const queuedPenalties = hako.community.offers.filter(
      (o) => o.sellerId === EXCHANGE_PENALTY_SELLER_ID,
    );
    expect(queuedPenalties.map((o) => o.bidderId).sort()).toEqual(
      [idA, idC].sort(),
    );

    // NPC guilds spawn independently (random=0 < all thresholds -> all 4 spawn) with 1-turn expiry
    hako.community.offers = [];
    processExchangeTurn(hako, () => 0);
    expect(hako.community.offers).toHaveLength(4);
    expect(
      hako.community.offers.every((o) => o.expireTurn === hako.islandTurn + 1),
    ).toBe(true);
    // Next turn without bids expires all 4 NPC offers
    hako.islandTurn++;
    processExchangeTurn(hako, () => 99);
    expect(hako.community.offers).toHaveLength(0);
  });

  it("4. persists maintenance settings, syncs ocean/history on force-delete, validates edit-land, and creates BF presets", async () => {
    const { app, hako, repo } = setupServer();
    const idA = await mustCreateIsland(hako, "EditTarget", "pwA");
    syncOceanMap(hako);
    repo.saveAll(hako);

    // Settings persistence
    const setRes = await app.request("/api/maintenance/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        unitTime: 1234,
        lastTurn: 777,
      }),
    });
    expect(setRes.status).toBe(200);

    // Simulate reload into fresh Hakojima + createApp
    resetSettingsToDefaults();
    const reloaded = new Hakojima();
    repo.loadInto(reloaded);
    createApp(reloaded, repo);
    expect(settings.unitTime).toBe(1234);
    expect(settings.lastTurn).toBe(777);

    // edit-land rejects invalid kind
    const badLand = await app.request("/api/maintenance/edit-land", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        x: 3,
        y: 3,
        kind: 999,
        value: 0,
      }),
    });
    expect(badLand.status).toBe(400);

    // edit-land clears kind2/value2, and keeps pop until the next turn (Perl hako-make.cgi:1148-1189)
    const islA = getIsland(hako, idA);
    if (!islA) return;
    islA.lands[3][3] = {
      kind: LandKind.Pirate,
      value: 10,
      kind2: LandKind.Oil,
      value2: 5,
    };
    const popBefore = islA.pop;
    const goodLand = await app.request("/api/maintenance/edit-land", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        islandId: idA,
        x: 3,
        y: 3,
        kind: LandKind.Town,
        value: 200,
      }),
    });
    expect(goodLand.status).toBe(200);
    expect(islA.lands[3][3].kind2).toBeUndefined();
    expect(islA.lands[3][3].value2).toBeUndefined();
    expect(islA.pop).toBe(popBefore);

    // BF creation with preset 4 (town lv200), bfPassword, ownerName, ocean sync, discovery log
    const bfRes = await app.request("/api/maintenance/bf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.masterPassword,
        name: "BF-Town",
        preset: 4,
        bfPassword: "bfpw",
        ownerName: "ArenaMaster",
      }),
    });
    expect(bfRes.status).toBe(200);
    const { id: bfId } = (await bfRes.json()) as { id: number };
    const bf = getIsland(hako, bfId);
    expect(bf?.ownerName).toBe("ArenaMaster");
    expect(bf?.pop).toBeGreaterThan(1000);
    expect(bf?.password.length).toBeGreaterThan(0);
    const bfOnOcean = hako.oceanMap.grid.some((col) =>
      col.some((c) => c.kind === LandKind.OceanPlayer && c.value === bfId),
    );
    expect(bfOnOcean).toBe(true);

    // force-delete removes island from oceanMap and pushes history log
    const histBefore = hako.history.length;
    const delRes = await app.request("/api/maintenance/force-delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.specialPassword,
        islandId: idA,
      }),
    });
    expect(delRes.status).toBe(200);
    expect(getIsland(hako, idA)).toBeUndefined();
    const stillOnOcean = hako.oceanMap.grid.some((col) =>
      col.some((c) => c.kind === LandKind.OceanPlayer && c.value === idA),
    );
    expect(stillOnOcean).toBe(false);
    expect(hako.history.length).toBe(histBefore + 1);
  });

  it("5. verifies space topIds, rankings, worldStatsHistory, profiles, lbbs masking/turn, analyzer, and queries", async () => {
    const { app, hako } = setupServer();
    const idA = await mustCreateIsland(hako, "HighPopLowSpace", "pwA");
    const idB = await mustCreateIsland(hako, "LowPopHighSpace", "pwB");
    const idDead = await mustCreateIsland(hako, "Abandoned", "pwD");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) return;

    islA.pop = 50000;
    islB.pop = 100;
    islA.vprizes = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    islA.rankPoint = 999;
    islB.vprizes = [2, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    islB.rankPoint = 10;

    // Give B high space asset score
    hako.spaceMap.grid[2][2] = {
      kind: LandKind.SpaceBase,
      value: 10,
      nation: idB,
    };
    hako.spaceMap.grid[2][3] = {
      kind: LandKind.SpaceCity,
      value: 100,
      nation: idB,
    };
    hako.spaceMap.grid[3][3] = {
      kind: LandKind.SpaceUnit,
      value: 10,
      nation: idA,
    };

    islB.spa = 270; // ターンを進めないので、宇宙資産点を直接入れる
    islA.spa = 20;

    const spaceRes = await app.request("/api/space");
    const spaceJson = (await spaceRes.json()) as { topIds: number[] };
    expect(spaceJson.topIds[0]).toBe(idB);
    expect(spaceJson.topIds[1]).toBe(idA);

    // Rankings: weighted monsters, ships, prize money, abandoned excluded, vprizes sorted by total
    hako.islandTurn = 2; // 島の開始ターン以前の記録は順位に入らない (Perl ranking.cgi:241)
    recordMonsterKill(hako, idA, idA, 31); // own kill kind 31 -> 40pt
    recordMonsterKill(hako, idB, idA, 31); // ext kill kind 31 -> 20pt
    recordShipSink(hako, idA, 0, false); // ship kill pirate -> 6pt
    recordShipSink(hako, idB, 0, true); // missile kill pirate -> 3pt
    recordShipSink(hako, idDead, 6, false); // abandoned island -> must be excluded
    recordPrizeMoney(hako, idA, "monster", 500);
    recordPrizeMoney(hako, idA, "trump", 300);
    recordPrizeMoney(hako, idDead, "treasure", 9999);
    hako.islands = hako.islands.filter((i) => i.id !== idDead);

    const rankRes = await app.request("/api/ranking");
    const rankJson = (await rankRes.json()) as {
      monsterKills: Array<{
        id: number;
        points: number;
        own: number[];
        ext: number[];
      }>;
      vprizes: Array<{ id: number; total: number }>;
      shipSinks: Record<number, number>;
      shipSinkRanking: Array<{ id: number; points: number }>;
      prizeMoney: Record<number, number>;
      prizeMoneyRanking: Array<{
        id: number;
        total: number;
        breakdown: Record<string, number>;
      }>;
    };
    expect(rankJson.monsterKills[0]?.id).toBe(idA);
    expect(rankJson.monsterKills[0]?.points).toBe(MONSTER_RANKING_POINTS[31]);
    expect(rankJson.monsterKills[1]?.points).toBe(
      MONSTER_RANKING_POINTS[31] * 0.5,
    );
    expect(rankJson.vprizes[0]?.id).toBe(idB); // sorted by total (5 > 1), not rankPoint!
    expect(rankJson.shipSinks[idDead]).toBeUndefined();
    expect(rankJson.shipSinkRanking[0]?.points).toBe(SHIP_RANKING_POINTS[0]);
    expect(rankJson.shipSinkRanking[1]?.points).toBe(
      SHIP_RANKING_POINTS[0] * 0.5,
    );
    expect(rankJson.prizeMoney[idDead]).toBeUndefined();
    expect(rankJson.prizeMoneyRanking[0]?.total).toBe(800);
    expect(rankJson.prizeMoneyRanking[0]?.breakdown.monster).toBe(500);
    expect(rankJson.prizeMoneyRanking[0]?.breakdown.trump).toBe(300);

    // worldStatsHistory in /api/stats
    hako.islandTurn = 20;
    recordWorldStatsHistory(hako);
    recordCampShareHistory(hako);
    hako.islandTurn = 25;
    const statsRes = await app.request("/api/stats");
    const statsJson = (await statsRes.json()) as {
      worldStatsHistory: Array<{ turn: number; totalPop: number }>;
    };
    expect(statsJson.worldStatsHistory.some((s) => s.turn === 20)).toBe(true);
    // Perl history.cgi:420-431: 20ターンごとの記録だけで、今の値の行は付かない
    expect(statsJson.worldStatsHistory.some((s) => s.turn === 25)).toBe(false);

    // Profiles: lastModify descending sort & owner fetch of hidden profile
    await app.request(`/api/profiles/${idA}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: "pwA",
        bio: "first",
        myhomeImage: "",
        customBg: "",
        customCss: "",
        hideProfile: false,
      }),
    });
    hako.community.profiles[idA].lastModify = 1000;
    await app.request(`/api/profiles/${idB}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: "pwB",
        bio: "hidden-bio",
        myhomeImage: "",
        customBg: "",
        customCss: "",
        hideProfile: true,
      }),
    });
    const ownHidden = await app.request(`/api/profiles/${idB}/get`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "pwB" }),
    });
    expect(ownHidden.status).toBe(200);
    const ownHiddenJson = (await ownHidden.json()) as {
      profile: { bio: string; hideProfile: boolean };
    };
    expect(ownHiddenJson.profile.bio).toBe("hidden-bio");
    expect(ownHiddenJson.profile.hideProfile).toBe(true);

    // Cross-BBS: unauthorized secret post is retained masked as "- 極秘 -", ocean/space turn parsed accurately
    hako.islandTurn = 50;
    islA.bbs.unshift("1<Beta,2<0>50：Beta>TOP_SECRET_CROSS");
    hako.oceanMap.bbs.unshift("0>5：OldSailor>Old ocean post");
    hako.spaceMap.bbs.unshift("0>48：NewAstro>Recent space post");
    const lbbsRes = await app.request("/api/lbbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(lbbsRes.status).toBe(200);
    const lbbsJson = (await lbbsRes.json()) as {
      entries: Array<{
        source: string;
        turn: number;
        isRecent: boolean;
        secret: boolean;
        masked?: boolean;
        raw: string;
      }>;
    };
    const secretEntry = lbbsJson.entries.find(
      (e) => e.source === islA.name && e.secret,
    );
    expect(secretEntry).toBeDefined();
    expect(secretEntry?.masked).toBe(true);
    expect(secretEntry?.raw).toContain("- 極秘 -");
    expect(secretEntry?.raw).not.toContain("TOP_SECRET_CROSS");
    const oceanEntry = lbbsJson.entries.find((e) => e.source === "Ocean");
    expect(oceanEntry?.turn).toBe(5);
    expect(oceanEntry?.isRecent).toBe(false);
    const spaceEntry = lbbsJson.entries.find((e) => e.source === "Space");
    expect(spaceEntry?.turn).toBe(48);
    expect(spaceEntry?.isRecent).toBe(true);

    // Analyzer: records byDate/byIp/byUa/byReferer/byIsland & returns 403 on wrong password
    await app.request(`/api/island/${idA}/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "203.0.113.10",
        "user-agent": "TestBrowser/1.0",
        referer: "https://example.com/top",
      },
      body: JSON.stringify({ password: "pwA" }),
    });
    const badAnalyzer = await app.request("/api/analyzer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "wrong-password" }),
    });
    expect(badAnalyzer.status).toBe(403);
    const okAnalyzer = await app.request("/api/analyzer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(okAnalyzer.status).toBe(200);
    const analyzerJson = (await okAnalyzer.json()) as {
      byDate: Record<string, number>;
      byIp: Record<string, number>;
      byUa: Record<string, number>;
      byReferer: Record<string, number>;
      byIsland: Record<string, number>;
      refererHide: boolean;
      recent: Array<{ referer?: string }>;
    };
    expect(Object.keys(analyzerJson.byDate).length).toBeGreaterThan(0);
    expect(analyzerJson.byIp["203.0.113.10"]).toBeGreaterThanOrEqual(1);
    expect(analyzerJson.byUa["TestBrowser/1.0"]).toBeGreaterThanOrEqual(1);
    // 既定 ($HtopAxes=1, $referer_hide=1) ではリファラは非記録・非表示
    expect(analyzerJson.refererHide).toBe(true);
    expect(analyzerJson.byReferer).toEqual({});
    expect(analyzerJson.recent.every((r) => r.referer === undefined)).toBe(
      true,
    );
    expect(analyzerJson.byIsland[String(idA)]).toBeGreaterThanOrEqual(1);

    // $HtopAxes=2 & $referer_hide=0 に切替するとトップ系アクセスでリファラが記録・表示される
    settings.topAxes = 2;
    settings.refererHide = false;
    await app.request("/api/islands", {
      headers: {
        "x-forwarded-for": "203.0.113.10",
        "user-agent": "TestBrowser/1.0",
        referer: "https://example.com/top",
      },
    });
    const okAnalyzerRef = await app.request("/api/analyzer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: settings.masterPassword }),
    });
    expect(okAnalyzerRef.status).toBe(200);
    const analyzerRefJson = (await okAnalyzerRef.json()) as {
      byReferer: Record<string, number>;
      refererHide: boolean;
      recent: Array<{ referer?: string }>;
    };
    expect(analyzerRefJson.refererHide).toBe(false);
    expect(
      analyzerRefJson.byReferer["https://example.com/top"],
    ).toBeGreaterThanOrEqual(1);
    expect(
      analyzerRefJson.recent.some(
        (r) => r.referer === "https://example.com/top",
      ),
    ).toBe(true);
    settings.topAxes = 1;
    settings.refererHide = true;

    // Queries: weather fog does NOT fog entire island (only local fog monster does)
    islA.weather = 1134; // WEATHER_FOG
    islA.lands[5][5] = { kind: LandKind.Town, value: 100 };
    islA.lands[10][10] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(22, 5), // fog monster if special===8, else check non-fogged tile
    };
    const cam = getCamouflagedIsland(hako, idA);
    expect(cam?.lands[5][5].kind).toBe(LandKind.Town);
    expect(cam?.lands[5][5].fog).toBeUndefined();

    // Summary includes oceanX/oceanY/tower/winP/loseP/possess/spacePop/prevRank/turnsu
    syncOceanMap(hako);
    const summaries = getIslandsCamouflagedSummary(hako);
    const sumA = summaries.find((s) => s.id === idA);
    expect(sumA).toBeDefined();
    expect(typeof sumA?.oceanX).toBe("number");
    expect(sumA?.oceanX).toBeGreaterThanOrEqual(0);
    expect(typeof sumA?.oceanY).toBe("number");
    expect(typeof sumA?.tower).toBe("number");
    expect(typeof sumA?.winP).toBe("number");
    expect(typeof sumA?.loseP).toBe("number");
    expect(typeof sumA?.possess).toBe("number");
    expect(typeof sumA?.spacePop).toBe("number");
    expect(typeof sumA?.prevRank).toBe("number");
    expect(typeof sumA?.turnsu).toBe("number");
  });

  it("sanitizes petMonster imageUrl on POST /api/island/:id/monster/profile", async () => {
    const { app, hako } = setupServer();
    const id = await mustCreateIsland(hako, "PetSec", "pwPet");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;
    isl.petMonster = {
      name: "Pochi",
      imageUrl: "",
      kind: 1,
      hp: 10,
      maxHp: 10,
      atk: 3,
      def: 3,
      spd: 3,
      exp: 0,
      stage: 0,
      special: 0,
      away: false,
      targetId: 0,
      wins: 0,
    };

    // javascript: スキームは空文字として保存される
    const badJs = await app.request(`/api/island/${id}/monster/profile`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: "pwPet",
        name: "Pochi",
        imageUrl: "javascript:alert(1)",
      }),
    });
    expect(badJs.status).toBe(200);
    // Perl hako-map.cgi:3371 は値を検証せず保存し、表示時に http:// だけを使う
    expect(isl.petMonster?.imageUrl).toBe("javascript:alert(1)");
    expect(sanitizePetImageUrl(isl.petMonster?.imageUrl)).toBe("");

    // data: スキームも保存されるが、画像には使われない
    const badData = await app.request(`/api/island/${id}/monster/profile`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: "pwPet",
        name: "Pochi",
        imageUrl: "data:image/svg+xml,<svg onload=alert(1)>",
      }),
    });
    expect(badData.status).toBe(200);
    expect(sanitizePetImageUrl(isl.petMonster?.imageUrl)).toBe("");

    // URL は制御文字除去のうえ保存され、Perl L1428 準拠で 80 カラム上限が適用される
    const okRes = await app.request(`/api/island/${id}/monster/profile`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: "pwPet",
        name: "Pochi2\t\n",
        imageUrl: "  https://example.com/pet.png\r\n\u0007 ",
      }),
    });
    expect(okRes.status).toBe(200);
    expect(isl.petMonster?.name).toBe("Pochi2");
    expect(isl.petMonster?.imageUrl).toBe("https://example.com/pet.png");

    const longRes = await app.request(`/api/island/${id}/monster/profile`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: "pwPet",
        name: "あ".repeat(20), // 全角20文字=40カラム -> 32カラム(16文字)へ切り揃え
        imageUrl: `https://example.com/${"x".repeat(250)}`,
      }),
    });
    expect(longRes.status).toBe(200);
    expect(isl.petMonster?.name).toBe("あ".repeat(16));
    expect(isl.petMonster?.imageUrl).toHaveLength(80);
  });

  it("strips control chars (\x00-\x1f) and applies cutColumnEuc limits across POST endpoints and top summary comment (Perl hako-main.cgi:1354, 1370-1454, hako-top.cgi:496)", async () => {
    const { hako, app } = setupServer();
    settings.allyFlg = 1;
    settings.useLbbs = 1;

    // 1. 島作成: 制御文字除去 + 島名32カラム / オーナー名32カラム
    const createRes = await app.request("/api/island/new", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: `島名\t\r\n${"あ".repeat(20)}`,
        password: "pw1",
        password2: "pw1",
        ownerName: `主\u0000\n${"い".repeat(20)}`,
      }),
    });
    expect(createRes.status).toBe(200);
    const { id } = (await createRes.json()) as { id: number };
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;
    // "島名"(4) + "あ"*14(28) = 32 カラム
    expect(isl.name).toBe(`島名${"あ".repeat(14)}`);
    // "主"(2) + "い"*15(30) = 32 カラム
    expect(isl.ownerName).toBe(`主${"い".repeat(15)}`);

    // 2. 島情報変更: 制御文字除去 + 32カラム
    isl.money = 10000;
    const changeRes = await app.request(`/api/island/${id}/change`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: `新\n${"う".repeat(20)}`,
        oldPassword: "pw1",
        password: "",
        password2: "",
        ownerName: `改\t${"え".repeat(20)}`,
      }),
    });
    expect(changeRes.status).toBe(200);
    expect(isl.name).toBe(`新${"う".repeat(15)}`);
    expect(isl.ownerName).toBe(`改${"え".repeat(15)}`);

    // 3. コメント更新: 制御文字除去 + 120カラム保存、トップ一覧(GET /api/islands)では 70カラム切り揃え
    const longComment = `冒頭\r\n\t${"漢".repeat(70)}`; // 4 + 140 = 144 cols -> 保存は 4 + 116(58文字) = 120 cols
    const commentRes = await app.request(`/api/island/${id}/comment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "pw1", comment: longComment }),
    });
    expect(commentRes.status).toBe(200);
    expect(isl.comment).toBe(`冒頭${"漢".repeat(58)}`);

    const summaryRes = await app.request("/api/islands");
    expect(summaryRes.status).toBe(200);
    const summary = (await summaryRes.json()) as {
      islands: Array<{ id: number; comment: string; fullComment?: string }>;
    };
    const row = summary.islands.find((i) => i.id === id);
    // トップ表示は 70 カラム: "冒頭"(4) + "漢"*33(66) = 70 cols
    expect(row?.comment).toBe(`冒頭${"漢".repeat(33)}`);
    expect(row?.fullComment).toBe(`冒頭${"漢".repeat(58)}`);

    // 4. 島ローカル掲示板: 制御文字除去 + 本文100カラム
    const bbsRes = await app.request(`/api/island/${id}/bbs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "owner",
        name: "名\t前\n",
        message: `本文\r\n${"字".repeat(60)}`, // 4 + 120 -> 4 + 96(48文字) = 100 cols
        password: "pw1",
      }),
    });
    expect(bbsRes.status).toBe(200);
    expect(isl.bbs[0]).toContain("名前");
    expect(isl.bbs[0]).toContain(`本文${"字".repeat(48)}`);
    expect(
      [...isl.bbs[0]].every((ch) => (ch.codePointAt(0) ?? 0) >= 0x20),
    ).toBe(true);

    // 5. 陣営BBS: 制御文字除去 + 本文100カラム
    isl.ally = 1;
    const campRes = await app.request("/api/camp/bbs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        islandId: id,
        password: "pw1",
        author: "隊\t長\n",
        message: `作\r\n戦${"案".repeat(60)}`, // 4 + 120 -> 4 + 96(48文字) = 100 cols
      }),
    });
    expect(campRes.status).toBe(200);
    const campEntry = hako.community.campBbs.find((e) => e.ally === 1);
    expect(campEntry?.author).toBe("隊長");
    expect(campEntry?.message).toBe(`作戦${"案".repeat(48)}`);

    // 6. プロフィール更新 & 島設定更新: 制御文字除去
    const profRes = await app.request(`/api/profiles/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: "pw1",
        bio: "自己\r\n紹介\tテスト",
        myhomeImage: "",
        customBg: "",
        customCss: "",
        hideProfile: false,
        address: "東京\t都\n",
        job: "開\r発",
      }),
    });
    expect(profRes.status).toBe(200);
    const prof = hako.community.profiles[id] as {
      bio: string;
      address?: string;
      job?: string;
    };
    expect(prof.bio).toBe("自己\n紹介テスト");
    expect(prof.address).toBe("東京都");
    expect(prof.job).toBe("開発");

    const setRes = await app.request(`/api/island/${id}/settings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: "pw1",
        ownerName: `設定\n${"主".repeat(20)}`,
        commentLabels: ["平\t和", "同\n盟"],
      }),
    });
    expect(setRes.status).toBe(200);
    expect(isl.ownerName).toBe(`設定${"主".repeat(14)}`);
    expect(isl.commentLabels).toEqual(["平和", "同盟"]);
  });

  it("supports $HtopAxes modes (0/1/2), defaultID=>currentID transitions, and $referer_hide toggle", async () => {
    const { app, hako } = setupServer();
    const idA = await mustCreateIsland(hako, "AxesA", "pwA");
    const idB = await mustCreateIsland(hako, "AxesB", "pwB");

    // topAxes=1 (Perl準拠): 通常閲覧系 (GET /api/islands, GET /api/island/:id, GET /api/exchange) は記録せず、
    // 開発ログイン (POST /api/island/:id/login) と資源取引操作 (POST /api/exchange/*) のみ記録する
    settings.topAxes = 1;
    settings.refererHide = true;
    const beforeNonTarget = hako.community.accessStats.total;
    await app.request("/api/islands");
    await app.request(`/api/island/${idB}`);
    await app.request("/api/exchange");
    expect(hako.community.accessStats.total).toBe(beforeNonTarget);

    // 開発ログイン: 遷移記録 (defaultID=>currentID) を行い、リファラは記録しない
    await app.request(`/api/island/${idB}/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-default-island-id": String(idA),
        referer: "https://hidden.example.com/",
      },
      body: JSON.stringify({ password: "pwB" }),
    });
    expect(hako.community.accessStats.total).toBe(beforeNonTarget + 1);
    expect(hako.community.accessStats.recent[0]?.islandId).toBe(
      `${idA}=>${idB}`,
    );
    expect(hako.community.accessStats.byIsland?.[`${idA}=>${idB}`]).toBe(1);
    expect(hako.community.accessStats.recent[0]?.referer).toBeUndefined();

    // 資源取引操作 (POST /api/exchange/offer) は記録される
    await app.request("/api/exchange/offer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        islandId: idA,
        password: "pwA",
        sellResource: "food",
        sellAmount: 100,
        wantResource: "money",
        wantAmount: 100,
      }),
    });
    expect(hako.community.accessStats.total).toBe(beforeNonTarget + 2);
    expect(hako.community.accessStats.recent[0]?.path).toBe(
      "/api/exchange/offer",
    );

    // topAxes=0: 記録しない
    const beforeZero = hako.community.accessStats.total;
    settings.topAxes = 0;
    await app.request("/api/islands");
    expect(hako.community.accessStats.total).toBe(beforeZero);

    // topAxes=2: トップ系のみ記録（/api/island/:id はスキップ、/api/islands は記録）
    settings.topAxes = 2;
    await app.request(`/api/island/${idA}`);
    expect(hako.community.accessStats.total).toBe(beforeZero);
    await app.request("/api/islands", {
      headers: { referer: "https://top-ref.example.com/" },
    });
    expect(hako.community.accessStats.total).toBe(beforeZero + 1);
    expect(hako.community.accessStats.recent[0]?.referer).toBe(
      "https://top-ref.example.com/",
    );
  });
});
