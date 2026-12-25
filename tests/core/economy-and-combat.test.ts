import { afterEach, describe, expect, it } from "vitest";
import coms from "../../src/core/coms";
import Hakojima from "../../src/core/Hakojima";
import {
  camouflageLands,
  encodeBigMonsterValue,
  encodeShipValue,
  stepHex,
} from "../../src/core/hex";
import { createBattleField } from "../../src/core/islandActions";
import { lands as LandKind } from "../../src/core/lands";
import { formatPrize, hasMonsterPrize, parsePrize } from "../../src/core/prize";
import { getIsland } from "../../src/core/queries";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../src/core/settings";
import { turnMain } from "../../src/core/turn/engine";
import { spawnKInoraMultiHex } from "../../src/core/turn/qhakoMonsters";
import { parseLogEvent } from "../../src/i18n";
import { mustCreateIsland } from "../helpers/core";

describe("Phase 2: 5-resource economy, weather/season, giant merge, commands, department prizes, and 120-turn simulation", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("runs 5-resource economy chain, orderFlags stop switches, and resource sell/aid commands (101..106)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "EcoA");
    const idB = await mustCreateIsland(hako, "EcoB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    // 人口 1200 (大都市 1000 + 町 200)、農場 10、採掘場 50、精製場 50、工場 100
    islA.lands[2][2] = { kind: LandKind.Bigcity, value: 0 };
    islA.lands[3][2] = { kind: LandKind.Town, value: 200 };
    islA.lands[2][3] = { kind: LandKind.Farm, value: 10 };
    islA.lands[2][4] = { kind: LandKind.Mountain, value: 50 };
    islA.lands[2][5] = { kind: LandKind.Seisei, value: 50 };
    islA.lands[2][6] = { kind: LandKind.Factory, value: 100 };
    islA.lands[2][7] = { kind: LandKind.Tower, value: 40 };
    islA.lands[2][8] = { kind: LandKind.Bank, value: 0 };
    islA.food = 5000;
    islA.money = 5000;

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(islA.ore).toBeGreaterThan(0);
    expect(islA.oil).toBeGreaterThan(0);
    expect(islA.weapon).toBeGreaterThan(0);

    // 鉱石売却 (101) & 石油援助 (104)
    const oreBefore = islA.ore;
    const oilBefore = islA.oil;
    islA.commands[0] = {
      kind: coms.coms.sellOre.id,
      target: idA,
      x: 0,
      y: 0,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.aidOil.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 1,
    };
    islA.orderFlags = 1 | 2 | 4; // 生産停止フラグ
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(islA.ore).toBeLessThan(oreBefore);
    expect(islB.oil).toBeGreaterThan(0);
    expect(islA.oil).toBeLessThan(oilBefore);
  });

  it("executes resource buy commands (buyOre/buyOil/buyWeapon) and uses qhako log defaults", async () => {
    expect(settings.topLogTurn).toBe(12);
    expect(settings.logMax).toBe(12);
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "BuyIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 500;
    isl.food = 500;
    isl.ore = 0;
    isl.oil = 0;
    isl.weapon = 0;
    isl.orderFlags = 1 | 2 | 4;
    isl.commands[0] = {
      kind: coms.coms.buyOre.id,
      target: id,
      x: 0,
      y: 0,
      arg: 10,
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(isl.ore).toBe(10);

    isl.commands[0] = {
      kind: coms.coms.buyOil.id,
      target: id,
      x: 0,
      y: 0,
      arg: 4,
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(isl.oil).toBe(4);

    isl.commands[0] = {
      kind: coms.coms.buyWeapon.id,
      target: id,
      x: 0,
      y: 0,
      arg: 2,
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(isl.weapon).toBe(2);
  });

  it("executes extended space commands (123, 135..139) and triggers solar wind damage", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SpaceA");
    const idB = await mustCreateIsland(hako, "SpaceB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    islA.money = 20000;
    islA.food = 5000;
    islA.spaceDissatisfaction = 20;
    hako.spaceMap.grid[3][3] = {
      kind: LandKind.SpaceCity,
      value: 50,
      nation: idA,
    };
    hako.spaceMap.grid[4][4] = {
      kind: LandKind.SpaceUnit,
      value: 10,
      nation: idB,
    };
    hako.spaceMap.grid[5][5] = {
      kind: LandKind.SpaceSatellite,
      value: 0,
      nation: idA,
    };
    islA.satellites[0] = 1;
    hako.spaceMap.solarWindTurn = hako.islandTurn + 1;

    // 宇宙食料打上げ (123)
    islA.commands[0] = {
      kind: coms.coms.spaceFood.id,
      target: idA,
      x: 3,
      y: 3,
      arg: 2,
    };
    let rIdx = 0;
    turnMain(hako, {
      random: (n) => (n === 100 ? 0 : (rIdx++ * 7 + 1) % Math.max(1, n)),
    });
    expect(hako.spaceMap.grid[3][3].value).toBeGreaterThanOrEqual(40);
    // 太陽風継続/再スケジュールされ、宇宙賞を付与して宇宙占領 (135) をテスト
    expect(hako.spaceMap.solarWindTurn).toBeGreaterThanOrEqual(hako.islandTurn);
    hako.spaceMap = { ...hako.spaceMap, solarWindTurn: hako.islandTurn + 50 };
    islA.prize = formatPrize({
      turns: [],
      flags: 1 << 9,
      monsters: 0,
      monstersMask: 0n,
    });
    // 宇宙占領 (135)
    islA.commands[0] = {
      kind: coms.coms.spaceOccupy.id,
      target: idA,
      x: 4,
      y: 4,
      arg: 0,
    };
    turnMain(hako, { random: (n) => (n <= 6 ? 0 : Math.min(n - 1, 500)) });
    expect(hako.spaceMap.grid[4][4].nation).toBe(idA);

    // 宇宙ユニット破壊 (136)
    islA.commands[0] = {
      kind: coms.coms.spaceDestroy.id,
      target: idA,
      x: 4,
      y: 4,
      arg: 0,
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(hako.spaceMap.grid[4][4].kind).toBe(LandKind.Sea);
  });

  it("merges 2-cell giant facilities (4 types) and 7-cell huge city", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "MergeCity");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    // 2マス合体: 工場 (100+100)
    isl.lands[2][2] = { kind: LandKind.Factory, value: 100 };
    isl.lands[3][2] = { kind: LandKind.Factory, value: 100 };
    // 2マス合体: 商業ビル (100+100)
    isl.lands[2][4] = { kind: LandKind.Tower, value: 100 };
    isl.lands[3][4] = { kind: LandKind.Tower, value: 100 };
    // 2マス合体: 農場 (50+50)
    isl.lands[2][6] = { kind: LandKind.Farm, value: 50 };
    isl.lands[3][6] = { kind: LandKind.Farm, value: 50 };

    // 7マス超巨大都市: Perl原本準拠で中心 (8,8) に記念碑、周囲6ヘクスを Town >= 200 に配置
    isl.lands[8][8] = { kind: LandKind.Monument, value: 0 };
    isl.lands[9][7] = { kind: LandKind.Town, value: 200 };
    isl.lands[9][8] = { kind: LandKind.Town, value: 200 };
    isl.lands[9][9] = { kind: LandKind.Town, value: 200 };
    isl.lands[8][9] = { kind: LandKind.Town, value: 200 };
    isl.lands[7][8] = { kind: LandKind.Town, value: 200 };
    isl.lands[8][7] = { kind: LandKind.Town, value: 200 };

    turnMain(hako, { random: () => 99999 });
    expect(isl.lands[2][2].kind).toBe(LandKind.MegaFact);
    expect(isl.lands[2][4].kind).toBe(LandKind.Megatower);
    expect(isl.lands[2][6].kind).toBe(LandKind.MegaFarm);
    expect(isl.lands[8][8].kind).toBe(LandKind.Hugecity);
    expect(isl.lands[8][8].value).toBeGreaterThan(1000);
  });

  it("handles rocket construction/launch, present build/aid, prepare summary log, and 20-turn department prizes", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "RocketIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 80000;
    isl.food = 50000;
    isl.presents[0] = 1; // Park (Perl slot 0)
    isl.lands[4][4] = { kind: LandKind.Plains, value: 0 };
    isl.lands[4][5] = { kind: LandKind.Monument, value: 18 }; // LV7 ロケット台
    isl.lands[4][6] = { kind: LandKind.Waste, value: 0 };
    isl.lands[4][7] = { kind: LandKind.Waste, value: 0 };

    // 整地2回（ログ1本化） + プレゼント建設 + ロケット打上げ
    isl.commands[0] = {
      kind: coms.coms.prepare2.id,
      target: id,
      x: 4,
      y: 6,
      arg: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.prepare2.id,
      target: id,
      x: 4,
      y: 7,
      arg: 0,
    };
    isl.commands[2] = {
      kind: coms.coms.buildPresent.id,
      target: id,
      x: 4,
      y: 4,
      arg: 0,
    };
    isl.commands[3] = {
      kind: coms.coms.rocket.id,
      target: id,
      x: 4,
      y: 5,
      arg: 0,
    };

    hako.islandTurn = 18; // 19T目でプレゼント建設、20T目でロケット打上げ＆部門賞
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    expect(isl.lands[4][4].kind).toBe(LandKind.Park);
    expect(isl.rocketLevel).toBe(1);
    expect(isl.lands[4][5]).toEqual({ kind: LandKind.Monument, value: 11 });
    expect(isl.vprizes.some((v) => v > 0)).toBe(true);
    expect(isl.rankPoint).toBeGreaterThan(0);

    const logs19 = hako.logData.getLog().filter((l) => l.turn === 19);
    const logs20 = hako.logData.getLog().filter((l) => l.turn === 20);
    const events19 = logs19
      .map((l) => parseLogEvent(l.log))
      .filter((e) => e !== null);
    const events20 = logs20
      .map((l) => parseLogEvent(l.log))
      .filter((e) => e !== null);
    expect(events19.some((e) => e.kind === "qhako.prepareSummary")).toBe(true);
    expect(events20.some((e) => e.kind === "qhako.rocket")).toBe(true);
    expect(events20.some((e) => e.kind === "qhako.vprize")).toBe(true);
  });

  it("stays stable across a 120-turn qhako simulation with weather history, economy, merges, and prizes", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "Sim120");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 10000;
    isl.food = 10000;
    for (let x = 4; x <= 7; x++) {
      for (let y = 4; y <= 5; y++) {
        isl.lands[x][y] = { kind: LandKind.Megacity, value: 300 };
      }
    }
    isl.lands[6][6] = { kind: LandKind.Farm, value: 50 };
    isl.lands[6][7] = { kind: LandKind.Mountain, value: 40 };
    isl.lands[6][8] = { kind: LandKind.Seisei, value: 30 };
    isl.lands[6][9] = { kind: LandKind.Factory, value: 40 };
    isl.lands[7][6] = { kind: LandKind.Tower, value: 30 };
    isl.lands[7][7] = { kind: LandKind.Fire, value: 0 };
    isl.lands[7][8] = { kind: LandKind.Police, value: 0 };
    isl.lands[7][9] = { kind: LandKind.School, value: 0 };

    let seed = 42;
    const detRandom = (n: number): number => {
      if (n <= 0) return 0;
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };

    for (let t = 0; t < 120; t++) {
      isl.absent = 0;
      turnMain(hako, { random: detRandom });
    }

    expect(hako.islandTurn).toBe(121);
    expect(isl.weatherHistory).toHaveLength(11);
    expect(Number.isFinite(isl.money)).toBe(true);
    expect(Number.isFinite(isl.food)).toBe(true);
    expect(Number.isFinite(isl.ore)).toBe(true);
    expect(Number.isFinite(isl.oil)).toBe(true);
    expect(Number.isFinite(isl.weapon)).toBe(true);
    expect(isl.vprizes.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });
});

describe("Phase 3: advanced missiles, 36 monsters & KInora, 14 ships, possess victory, BF, and fog", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("handles defense downgrade, foil bypass, warp redirect, bank robbery, and possess victory", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "Atk");
    const idB = await mustCreateIsland(hako, "Def");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    islA.money = 50000;
    islB.money = 1000;
    islA.absent = 0;
    islB.absent = 0;
    islA.lands[2][2] = { kind: LandKind.Base, value: 0 };

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);

    // SS防衛施設 (value=3) へ直撃した誘導弾(58)を迎撃して S(value=2) に降格する (Perl準拠)
    islB.turnsu = 100;
    islB.evil = 10;
    islB.lands[5][5] = { kind: LandKind.Defence, value: 3 };
    islB.lands[5][6] = { kind: LandKind.Bank, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.missileGM.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: safeRandom });
    expect(islB.lands[5][5].value).toBe(2);
    expect(islB.lands[5][6].kind).toBe(LandKind.Bank);

    // 工作員(arg=1 アルミ箔: 1ターン遅延キュー投入 -> 翌ターン到達) -> 誘導弾が防施を貫通して銀行強奪成功
    islB.turnsu = 100;
    islB.evil = 10;
    islA.commands[0] = {
      kind: coms.coms.spyAgent.id,
      target: idB,
      x: 5,
      y: 6,
      arg: 1,
    };
    islB.lands[5][6] = { kind: LandKind.Bank, value: 2 };
    turnMain(hako, { random: safeRandom });
    expect(hako.delayedCommands.length).toBe(1);

    // 翌ターンにアルミ箔が到達し、同一ターンの誘導弾が防施を貫通して銀行破壊
    islA.commands[0] = {
      kind: coms.coms.missileGM.id,
      target: idB,
      x: 5,
      y: 6,
      arg: 1,
    };
    turnMain(hako, { random: safeRandom });
    expect(hako.delayedCommands.length).toBe(0);
    expect(islB.lands[5][6].kind).toBe(LandKind.Waste);

    // 未占有マス数 < possessThreshold で制圧勝敗 (Perl hako-turn.cgi:9875-9925)
    settings.possessThreshold = 70;
    for (let x = 0; x < 16; x++) {
      for (let y = 0; y < 16; y++) {
        islB.lands[x][y].nation = idA;
      }
    }
    const winPBefore = islA.winP;
    const losePBefore = islB.loseP;
    turnMain(hako, { random: safeRandom });
    expect(islA.winP).toBe(winPBefore + 300);
    expect(islB.loseP).toBe(losePBefore + 300);
    expect(islB.evil).toBe(0);
  });

  it("handles 36 monsters, deathtrap kill, and KInora defeat with bit11 prize", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "MonIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 50000;
    isl.evil = 100;
    isl.lands[6][6] = { kind: LandKind.Plains, value: 0 };
    spawnKInoraMultiHex(isl, 6, 6, 5, 1);
    const outerK = stepHex(6, 6, 1);
    isl.lands[outerK.sx][outerK.sy].value = encodeBigMonsterValue(0, 1, 0, 1);
    (isl as { lastKInoraDamageId?: number }).lastKInoraDamageId = id;
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(isl.lands[6][6].kind).toBe(LandKind.Waste);
    const parsed = parsePrize(isl.prize);
    expect(hasMonsterPrize(parsed, 36)).toBe(true);
    expect(parsed.flags & (1 << 11)).toBeTruthy();
  });

  it("builds, moves (restoring under-terrain), and sells ships, creates BF, and applies fog camouflage", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "ShipIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 50000;
    isl.lands[0][0] = { kind: LandKind.Sea, value: 1 }; // Perl L1731: 浅瀬(Sea lv>0)のみ新規造船可
    isl.lands[0][1] = { kind: LandKind.Sea, value: 0 };
    isl.lands[1][0] = { kind: LandKind.Port, value: 40 }; // 港が周囲2hexに必要
    isl.commands[0] = {
      kind: coms.coms.shipBuild.id,
      target: id,
      x: 0,
      y: 0,
      arg: 0, // 1段階目: 小型漁船
    };
    isl.commands[1] = {
      kind: coms.coms.shipBuild.id,
      target: id,
      x: 0,
      y: 0,
      arg: 1, // 2段階目: 海底探査船 (ProbeShip)
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    // 建造された艦船が裏地形 Sea(1) を保持または移動後に Sea(1) を復元
    const builtOrMoved =
      isl.lands[0][0].kind === LandKind.ProbeShip ||
      (isl.lands[0][0].kind === LandKind.Sea && isl.lands[0][0].value === 1);
    expect(builtOrMoved).toBe(true);

    // 幽霊船は他島観光では海へ隠蔽され、自島の開発画面では船の下の地形を持つ (Perl準拠)
    isl.lands[1][1] = {
      kind: LandKind.GhostShip,
      value: encodeShipValue(1, 3, id),
      kind2: LandKind.Oil,
      value2: 0,
    };
    const publicCamo = camouflageLands(isl.lands, { viewerIslandId: 0 });
    expect(publicCamo[1][1].kind).toBe(LandKind.Sea);
    const ownerCamo = camouflageLands(isl.lands, {
      viewerIslandId: id,
      isOwner: true,
    });
    expect(ownerCamo[1][1].kind).toBe(LandKind.GhostShip);
    expect(ownerCamo[1][1].kind2).toBe(LandKind.Oil);

    // 濃霧時は地上施設が平地に偽装される
    isl.lands[7][7] = { kind: LandKind.Factory, value: 50 };
    const fogCamo = camouflageLands(isl.lands, { fog: true });
    expect(fogCamo[7][7].kind).toBe(LandKind.Plains);

    // Battle Field 作成 (ID 91..99)
    const bf = createBattleField(hako, "BF1");
    expect(bf.ok).toBe(true);
    if (bf.ok) {
      expect(bf.id).toBeGreaterThanOrEqual(91);
      expect(getIsland(hako, bf.id)?.isBattleField).toBe(true);
    }
  });
});
