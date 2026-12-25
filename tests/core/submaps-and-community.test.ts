import { afterEach, describe, expect, it } from "vitest";
import {
  applyAdminPunish,
  bidExchangeOffer,
  createExchangeOffer,
  EXCHANGE_PENALTY_SELLER_ID,
  settleExchangeOffer,
} from "../../src/core/community";
import coms from "../../src/core/coms";
import {
  getEffectiveUnitTime,
  getWeaponCostMultiplier,
  isAntiNukeDisabled,
  isGameEnded,
} from "../../src/core/gameMode";
import Hakojima from "../../src/core/Hakojima";
import { encodeMonsterValue } from "../../src/core/hex";
import { lands as LandKind } from "../../src/core/lands";
import { formatPrize } from "../../src/core/prize";
import { getCamouflagedIsland, getIsland } from "../../src/core/queries";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../src/core/settings";
import { checkAndAdvanceTurn, turnMain } from "../../src/core/turn/engine";
import { mustCreateIsland } from "../helpers/core";

describe("Phase 4: underground (4a), ocean map (4b), space & satellites (4c), and pet monster battles (4d)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("4a: builds pipe and underground facilities, computes underground economy, hides entrance, and collapses on starvation", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "UgIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    isl.money = 50000;
    isl.food = 5000;
    isl.absent = 0;
    isl.lands[4][4] = { kind: LandKind.Plains, value: 0 };

    // 土管(85)建設 -> 地下施設(86: 地下合成石油工場)建設
    isl.commands[0] = {
      kind: coms.coms.dokan.id,
      target: id,
      x: 4,
      y: 4,
      arg: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.ugBuild.id,
      target: id,
      x: 4,
      y: 4,
      arg: 4, // 地下合成石油工場 (kind 8)
      tx: 0,
      ty: 1, // Perl 3x3 レイアウトの建設可能マス (Road=3)
    };
    isl.commands[2] = {
      kind: coms.coms.ugBuild.id,
      target: id,
      x: 4,
      y: 4,
      arg: 0,
      tx: 1,
      ty: 1, // 梯子(2)マスには建設不可
    };
    turnMain(hako, { random: safeRandom });
    turnMain(hako, { random: safeRandom });
    turnMain(hako, { random: safeRandom });

    expect(isl.lands[4][4].kind).toBe(LandKind.Dokan);
    expect(isl.underground).toHaveLength(1);
    expect(isl.underground[0]?.grid[1][0].kind).toBe(1); // 出口(土管)
    expect(isl.underground[0]?.grid[1][1].kind).toBe(2); // 梯子(上書き不可)
    expect(isl.underground[0]?.grid[0][0].kind).toBe(0); // 地下空間
    expect(isl.underground[0]?.grid[0][1].kind).toBe(8); // 地下合成石油工場
    expect(isl.oil).toBeGreaterThan(0);

    // 観光者ビューでは入口座標が (-1, -1) に隠蔽される
    const camo = getCamouflagedIsland(hako, id);
    expect(camo?.underground?.[0]?.x).toBe(-1);
    expect(camo?.underground?.[0]?.y).toBe(-1);

    // Perl hako-turn.cgi:9839-9862 準拠: 食料不足で崩壊するのは地下都市(kind=4)のみで、地下合成石油工場(kind=8)は維持される
    isl.underground[0].grid[0][2] = { kind: 4, value: 5 };
    isl.food = -100;
    turnMain(hako, { random: safeRandom });
    expect(isl.underground[0]?.grid[0][1].kind).toBe(8);
    expect(isl.underground[0]?.grid[0][2].kind).toBe(3);
  });

  it("4b & 4c: syncs ocean map, fires ocean missile, launches space facilities & satellites", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SpaceOcean");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    isl.money = 80000;
    isl.food = 10000;
    isl.absent = 0;

    // createNewIsland 時点で oceanMap に配置されている
    const hasPlayerInOcean = hako.oceanMap.grid.some((col) =>
      col.some((c) => c.kind === LandKind.OceanPlayer && c.value === id),
    );
    expect(hasPlayerInOcean).toBe(true);

    // 海域怪獣を配置して海域ミサイル(141)で撃破 (Perl準拠: encodeMonsterValue + err=7 中心着弾 + ダメージ1)
    hako.oceanMap.grid[0][0] = {
      kind: LandKind.OceanMonster,
      value: encodeMonsterValue(9, 1),
    };
    isl.commands[0] = {
      kind: coms.coms.oceanMissilePP.id,
      target: id,
      x: 0,
      y: 0,
      arg: 1,
    };
    turnMain(hako, {
      random: (n) => (n === 7 ? 0 : safeRandom(n)),
    });
    expect(hako.oceanMap.grid[0][0].kind).toBe(LandKind.Sea);

    // 宇宙都市(121) & 気象衛星(128)打上げ (Perl準拠: 宇宙賞・完成ユニット・宇宙工場前提)
    isl.prize = formatPrize({
      turns: [],
      flags: 1 << 9,
      monsters: 0,
      monstersMask: 0n,
    });
    hako.spaceMap.grid[3][3] = {
      kind: LandKind.SpaceUnit,
      value: 10,
      nation: id,
    };
    hako.spaceMap.grid[3][4] = {
      kind: LandKind.SpaceUnit,
      value: 10,
      nation: id,
    };
    hako.spaceMap.grid[3][5] = {
      kind: LandKind.SpaceFactory,
      value: 10,
      nation: id,
    };
    isl.commands[0] = {
      kind: coms.coms.spaceCity.id,
      target: id,
      x: 3,
      y: 3,
      arg: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.satWeather.id,
      target: id,
      x: 3,
      y: 4,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    turnMain(hako, { random: safeRandom });
    expect(hako.spaceMap.grid[3][3].kind).toBe(LandKind.SpaceCity);
    expect(hako.spaceMap.grid[3][4].kind).toBe(LandKind.SpaceSatellite);
    expect(isl.satellites[0]).toBe(1);
  });

  it("4d: hatches, trains, battles pet monsters, and awards 100-turn Monster Cup", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "PetA");
    const idB = await mustCreateIsland(hako, "PetB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    islA.money = 50000;
    islB.money = 50000;
    islA.absent = 0;
    islB.absent = 0;

    // 卵購入 (110)
    islA.commands[0] = {
      kind: coms.coms.monsEgg.id,
      target: idA,
      x: 0,
      y: 0,
      arg: 1,
    };
    islB.commands[0] = {
      kind: coms.coms.monsEgg.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 2,
    };
    turnMain(hako, { random: safeRandom });
    expect(islA.petMonster).not.toBeNull();
    expect(islB.petMonster).not.toBeNull();

    // 訓練(111) + 遠征(113) で対戦 + 100T怪獣杯
    if (islA.petMonster && islB.petMonster) {
      islA.petMonster.atk = 25;
      islA.petMonster.spd = 10;
      islB.petMonster.spd = 1;
      (islA.petMonster as { winh?: number }).winh = 2;
      // 防衛側の勝ち星は島の処理順によらず今期に入る (Perl hako-turn.cgi:310-316, 6527-6563)
      islA.petMonster.targetId = idB;
      islB.petMonster.hp = 5;
      islB.petMonster.away = true;
      islB.petMonster.targetId = idA;
    }
    hako.islandTurn = 99;
    turnMain(hako, { random: safeRandom });
    expect(islA.petMonster?.wins).toBeGreaterThanOrEqual(1);
    expect(islA.presents[10]).toBeGreaterThanOrEqual(1);
  });
});

describe("Phase 5: exchange, default sanction, camp, rankings, and admin punish", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("handles 2-stage exchange bidding, settlement, default sanction, and admin punish", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "Seller");
    const idB = await mustCreateIsland(hako, "Buyer");
    const seller = getIsland(hako, idA);
    const buyer = getIsland(hako, idB);
    expect(seller && buyer).toBeTruthy();
    if (!seller || !buyer) return;

    seller.ore = 100;
    buyer.ore = 0;
    buyer.money = 1000;

    // 出品 -> 自由競り上げ(Perl準拠・回数制限なし) -> 精算
    const offer = createExchangeOffer(hako, idA, "ore", 40, "money", 100, 10);
    expect(bidExchangeOffer(hako, offer.id, idB, 100).ok).toBe(true);
    expect(bidExchangeOffer(hako, offer.id, idB, 120).ok).toBe(true);
    expect(bidExchangeOffer(hako, offer.id, idB, 120).ok).toBe(false);
    expect(bidExchangeOffer(hako, offer.id, idB, 150).ok).toBe(true);

    const settled = settleExchangeOffer(hako, offer.id);
    expect(settled.ok).toBe(true);
    expect(seller.ore).toBe(60);
    expect(buyer.ore).toBe(40);
    expect(buyer.money).toBe(850);

    // 不履行時の取引委員会制裁 (Perl exchange.cgi:616-666: -99999予約追加のみ、資金半減・disasterCount++は行わない)
    const offer2 = createExchangeOffer(hako, idA, "oil", 500, "money", 100, 10);
    bidExchangeOffer(hako, offer2.id, idB, 100);
    const sellerMoneyBefore = seller.money;
    const sellerDisBefore = seller.disasterCount;
    const defaulted = settleExchangeOffer(hako, offer2.id);
    expect(defaulted).toEqual({ ok: false, reason: "SELLER_DEFAULTED" });
    expect(seller.money).toBe(sellerMoneyBefore);
    expect(seller.disasterCount).toBe(sellerDisBefore);
    expect(
      hako.community.offers.some(
        (o) =>
          o.sellerId === EXCHANGE_PENALTY_SELLER_ID && o.bidderId === seller.id,
      ),
    ).toBe(true);

    // 管理人制裁 Perl統一体系 (例: 8=噴火)
    buyer.lands[5][5] = { kind: LandKind.Plains, value: 0 };
    applyAdminPunish(hako, buyer, 8, 5, 5);
    expect(buyer.disasterCount).toBeGreaterThan(0);
    expect(buyer.lands[5][5].kind).toBe(LandKind.Mountain);
  });

  it("handles lastTurn, flexTime, repeatTurn, war mode, survival, and tournament modes", async () => {
    applyRuleset("qhako", {
      gameMode: "war",
      flexTime: [{ startHour: 0, endHour: 24, unitTime: 60 }],
      lastTurn: 5,
      repeatTurn: 2,
    });
    expect(getEffectiveUnitTime()).toBe(60);
    expect(getWeaponCostMultiplier()).toBe(0.1);
    expect(isAntiNukeDisabled()).toBe(true);

    const warHako = new Hakojima();
    const warId = await mustCreateIsland(warHako, "WarIsl");
    const warIsl = getIsland(warHako, warId);
    expect(warIsl?.money).toBe(
      (settings.initialMoney + warHako.islandTurn * 3) * 2,
    );
    expect(warIsl?.food).toBe(settings.initialFood);

    // repeatTurn=2 & lastTurn=5
    warHako.islandLastTime = 0;
    expect(checkAndAdvanceTurn(warHako, 120_000, { random: () => 999 })).toBe(
      true,
    );
    expect(warHako.islandTurn).toBe(3);
    warHako.islandTurn = 5;
    expect(isGameEnded(warHako)).toBe(true);
    expect(checkAndAdvanceTurn(warHako, 240_000, { random: () => 999 })).toBe(
      false,
    );

    // 簡易サバイバル: 最下位沈没。残り1島になっても優勝・賞金は無く続く (Perl hako-turn.cgi:462-474)
    resetSettingsToDefaults();
    applyRuleset("qhako", {
      gameMode: "survival",
      survivalInterval: 2,
      survivalStartTurn: 0,
      survivalPrize: 20000,
    });
    const survHako = new Hakojima();
    const s1 = await mustCreateIsland(survHako, "Surv1");
    const s2 = await mustCreateIsland(survHako, "Surv2");
    const i1 = getIsland(survHako, s1);
    const i2 = getIsland(survHako, s2);
    if (!i1 || !i2) return;
    i1.lands[3][3] = { kind: LandKind.Megacity, value: 2000 };
    i1.food = 50000;
    i2.food = 50000;
    survHako.islandTurn = 1; // 次のターンで Turn=2 になり沈没判定
    turnMain(survHako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(survHako.islands).toHaveLength(1);
    expect(survHako.islands[0].name).toBe("Surv1");
    expect(isGameEnded(survHako)).toBe(false);

    // 簡易トーナメント: フェーズ進行
    resetSettingsToDefaults();
    applyRuleset("qhako", { gameMode: "tournament_monster" });
    const tHako = new Hakojima();
    await mustCreateIsland(tHako, "TourA");
    await mustCreateIsland(tHako, "TourB");
    tHako.islandTurn = 47; // T48でqualifying -> develop (Perl yosenTurn=48)
    turnMain(tHako, { random: () => 999 });
    expect(tHako.community.tournament.phase).toBe("develop");
    tHako.islandTurn = 55; // T56でdevelop -> final & pairs生成 (48+8)
    turnMain(tHako, { random: () => 999 });
    expect(tHako.community.tournament.phase).toBe("final");
    expect(tHako.community.tournament.pairs).toHaveLength(1);
  });

  it("uses custom settings.yosenTurn for tournament qualifying end and develop/battle schedule (Perl hako-init.cgi:133)", async () => {
    resetSettingsToDefaults();
    applyRuleset("qhako", { gameMode: "tournament", yosenTurn: 10 });
    const tHako = new Hakojima();
    await mustCreateIsland(tHako, "CustomTourA");
    await mustCreateIsland(tHako, "CustomTourB");
    for (const isl of tHako.islands) {
      isl.absent = 0;
    }
    const safeRand = (n: number) => (n > 0 ? n - 1 : 0);

    // T9 (islandTurn=8 -> turnMain で T9): まだ qualifying のまま
    tHako.islandTurn = 8;
    turnMain(tHako, { random: safeRand });
    expect(tHako.community.tournament.phase).toBe("qualifying");

    // T10 (islandTurn=9 -> turnMain で T10): yosenTurn=10 に達し qualifying -> develop へ切替
    turnMain(tHako, { random: safeRand });
    expect(tHako.community.tournament.phase).toBe("develop");

    // T17 (10 + 8 - 1): まだ develop のまま
    tHako.islandTurn = 16;
    turnMain(tHako, { random: safeRand });
    expect(tHako.community.tournament.phase).toBe("develop");

    // T18 (10 + 8): develop -> final & pairs 生成
    turnMain(tHako, { random: safeRand });
    expect(tHako.community.tournament.phase).toBe("final");
    expect(tHako.community.tournament.pairs).toHaveLength(1);
  });
});
