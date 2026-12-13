import { afterEach, describe, expect, it } from "vitest";
import coms from "../../src/core/coms";
import Hakojima from "../../src/core/Hakojima";
import {
  AX,
  AY,
  encodeMonsterValue,
  HEX_RANGE_4,
  makeNewLand,
  monsterSpec,
  seaAround,
} from "../../src/core/hex";
import {
  allocateIslandId,
  changeIslandInfo,
  createNewIsland,
} from "../../src/core/islandActions";
import { lands as LandKind } from "../../src/core/lands";
import * as lib from "../../src/core/lib";
import {
  addMonsterPrize,
  formatPrize,
  hasMonsterPrize,
  parsePrize,
} from "../../src/core/prize";
import { getIsland, getSummary } from "../../src/core/queries";
import settings, {
  applyRuleset,
  applySettingsOverrides,
  buildDefaultSettings,
  defaultSettings,
  getRuleset,
  isQhakoRuleset,
  isValidRuleset,
  resetSettingsToDefaults,
} from "../../src/core/settings";
import { loadSnapshot, serializeSnapshot } from "../../src/core/snapshot";
import { applyQhakoIncome } from "../../src/core/turn/economy";
import { turnMain } from "../../src/core/turn/engine";
import { encodeWeather, evaluateIslandOpinions } from "../../src/core/weather";
import { mustCreateIsland } from "../helpers/core";

describe("Phase 0: settings, ruleset presets, and secret password hashing", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("uses secure defaults for debug, monumentImage, and ruleset", () => {
    expect(settings.debug).toBe(0);
    expect(settings.ruleset).toBe("qhako");
    expect(settings.islandSize).toBe(16);
    expect(settings.commandMax).toBe(30);
    expect(settings.monumentImage.length).toBe(19);
    expect(settings.monumentImage.slice(0, 10)).toEqual([
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monumentP.gif",
      "monumentG.gif",
    ]);
    expect(isValidRuleset("classic")).toBe(true);
    expect(isValidRuleset("qhako")).toBe(true);
    expect(isValidRuleset("other")).toBe(false);
  });

  it("aligns qhako monumentImage[0..9] and [0..18] with Perl 5.54 @HmonumentImage", () => {
    const expectedQhakoMonuments = [
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monument0.gif",
      "monumentP.gif",
      "monumentG.gif",
      "monumentM.gif",
      "monument3.gif",
      "monument4.gif",
      "monument4.gif",
      "monument4.gif",
      "monument4.gif",
      "monument4.gif",
      "monument4.gif",
      "monument4.gif",
    ];
    expect(defaultSettings.monumentImage.slice(0, 10)).toEqual(
      expectedQhakoMonuments.slice(0, 10),
    );
    expect(settings.monumentImage).toEqual(expectedQhakoMonuments);
    // 0..7 はすべて monument0.gif 基準
    for (let i = 0; i <= 7; i++) {
      expect(settings.monumentImage[i]).toBe("monument0.gif");
    }
    expect(settings.monumentImage[8]).toBe("monumentP.gif");
    expect(settings.monumentImage[9]).toBe("monumentG.gif");
  });

  it("switches ruleset presets cleanly and resets to defaults", () => {
    expect(getRuleset()).toBe("qhako");
    expect(isQhakoRuleset()).toBe(true);
    expect(settings.islandSize).toBe(16);
    expect(settings.commandMax).toBe(30);

    applyRuleset("classic");
    expect(getRuleset()).toBe("classic");
    expect(isQhakoRuleset()).toBe(false);
    expect(settings.islandSize).toBe(12);
    expect(settings.commandMax).toBe(20);
    expect(settings.monumentImage).toEqual([
      "monument0.gif",
      "monument1.gif",
      "monument2.gif",
    ]);

    applySettingsOverrides({ ruleset: "qhako", debug: 1 });
    expect(getRuleset()).toBe("qhako");
    expect(settings.debug).toBe(1);
    expect(settings.islandSize).toBe(16);

    resetSettingsToDefaults();
    expect(getRuleset()).toBe("qhako");
    expect(settings.debug).toBe(0);
  });

  it("exposes Perl 5.54 defaults for lbbsSpeaker and qhako disaster rates and supports overrides", async () => {
    // Perl init-game.cgi:99, 270-322 準拠デフォルト値
    expect(defaultSettings.lbbsSpeaker).toBe(1);
    expect(defaultSettings.disAkasio).toBe(30);
    expect(defaultSettings.disVGHarvest).toBe(10);
    expect(defaultSettings.disGHarvest).toBe(50);
    expect(defaultSettings.disBHarvest).toBe(40);
    expect(defaultSettings.disAEruption).toBe(4);
    expect(defaultSettings.disPirate).toBe(20);
    expect(defaultSettings.disTreasureS).toBe(1);
    expect(defaultSettings.disTinka).toBe(9);
    expect(defaultSettings.disKLimit).toBe(50);
    expect(defaultSettings.disPollution).toBe(1);
    expect(defaultSettings.maxdisPollution).toBe(24);
    expect(defaultSettings.disCrime).toBe(10);
    expect(defaultSettings.disSHugeMeteo).toBe(25);
    expect(defaultSettings.disMonsterU).toBe(20000);
    expect(defaultSettings.disSpaceMonster1).toBe(30000);
    expect(defaultSettings.disSpaceMonster2).toBe(10000);
    expect(defaultSettings.disSeaMonster).toBe(8000);

    // オーバーライドとリセット検証
    applySettingsOverrides({
      lbbsSpeaker: 0,
      disAkasio: 0,
      disVGHarvest: 500,
      disGHarvest: 0,
      disBHarvest: 0,
      disAEruption: 0,
      disPirate: 50,
      disTreasureS: 5,
      disTinka: 0,
      disKLimit: 20,
      disPollution: 3,
      maxdisPollution: 40,
      disCrime: 0,
      disSHugeMeteo: 100,
      disMonsterU: 5000,
      disSpaceMonster1: 15000,
      disSpaceMonster2: 5000,
      disSeaMonster: 2000,
    });
    expect(settings.lbbsSpeaker).toBe(0);
    expect(settings.disAkasio).toBe(0);
    expect(settings.disVGHarvest).toBe(500);
    expect(settings.disPirate).toBe(50);
    expect(settings.disTreasureS).toBe(5);
    expect(settings.disKLimit).toBe(20);
    expect(settings.disPollution).toBe(3);
    expect(settings.maxdisPollution).toBe(40);
    expect(settings.disSHugeMeteo).toBe(100);
    expect(settings.disMonsterU).toBe(5000);
    expect(settings.disSpaceMonster1).toBe(15000);
    expect(settings.disSpaceMonster2).toBe(5000);
    expect(settings.disSeaMonster).toBe(2000);

    // オーバーライドされた設定が実処理に反映されることを検証
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "OverrideTest", "pw");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;
    isl.weather = encodeWeather(1, 1, 1, 4); // whp = 4 (1 < whp < 8)
    // agRoll = 200 は既定(disVGHarvest=10)なら通常だが、500オーバーライド時は大豊作になる
    const eco = applyQhakoIncome(isl, () => 200);
    expect(eco.harvestEvent).toBe("greatHarvest");

    // disKLimit=20 オーバーライド時は seaRate=25 で highSea 意見が発生
    const opinions = evaluateIslandOpinions(isl, {
      forestRate: 50,
      seaRate: 25,
      random: () => 1,
    });
    expect(opinions).toContain("highSea");

    // summary.settings にも lbbsSpeaker が反映される
    expect(getSummary(hako).settings.lbbsSpeaker).toBe(0);

    resetSettingsToDefaults();
    expect(settings.lbbsSpeaker).toBe(1);
    expect(settings.disVGHarvest).toBe(10);
    expect(settings.disKLimit).toBe(50);
    expect(settings.disSeaMonster).toBe(8000);
  });

  it("verifies masterPassword and specialPassword in both plaintext and pbkdf2: hash formats", async () => {
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SecretCheck", "owner-pw");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    const hashedMaster = await lib.encodeSecretPassword("hashed-master");
    const hashedSpecial = await lib.encodeSecretPassword("hashed-special");
    expect(hashedMaster.startsWith("pbkdf2:")).toBe(true);
    expect(hashedSpecial.startsWith("pbkdf2:")).toBe(true);

    applySettingsOverrides({
      masterPassword: hashedMaster,
      specialPassword: hashedSpecial,
    });

    await expect(lib.verifyMasterPassword("hashed-master")).resolves.toBe(true);
    await expect(lib.verifyMasterPassword("wrong")).resolves.toBe(false);
    await expect(lib.verifySpecialPassword("hashed-special")).resolves.toBe(
      true,
    );
    await expect(lib.verifySpecialPassword("wrong")).resolves.toBe(false);

    await expect(
      lib.checkPassword(isl.password, "hashed-master"),
    ).resolves.toBeUndefined();

    const changeRes = await changeIslandInfo(hako, {
      id,
      name: "",
      oldPassword: "hashed-special",
      password: "",
      password2: "",
    });
    expect(changeRes).toEqual({ ok: true });
    expect(isl.money).toBe(settings.maxMoney);
    expect(isl.food).toBe(settings.maxFood);
  });

  it("includes lbbsAuth and lbbsAnon in getSummary settings for both classic and qhako rulesets", () => {
    const hako = new Hakojima();

    applyRuleset("qhako");
    const qhakoSummary = getSummary(hako);
    expect(qhakoSummary.settings.lbbsAuth).toBe(1);
    expect(qhakoSummary.settings.lbbsAnon).toBe(0);

    applyRuleset("classic");
    const classicSummary = getSummary(hako);
    expect(classicSummary.settings.lbbsAuth).toBe(0);
    expect(classicSummary.settings.lbbsAnon).toBe(1);

    applySettingsOverrides({ lbbsAuth: 1, lbbsAnon: 1 });
    const customSummary = getSummary(hako);
    expect(customSummary.settings.lbbsAuth).toBe(1);
    expect(customSummary.settings.lbbsAnon).toBe(1);
  });

  it("lets settings.json values override ruleset presets and preserves them when env RULESET matches", () => {
    const merged = buildDefaultSettings({
      ruleset: "qhako",
      maxIsland: 10,
      unitTime: 10800,
    });
    expect(merged.ruleset).toBe("qhako");
    expect(merged.maxIsland).toBe(10);
    expect(merged.unitTime).toBe(10800);
    expect(merged.islandSize).toBe(16);

    applyRuleset("qhako", { maxIsland: 10 });
    expect(settings.maxIsland).toBe(10);
    applySettingsOverrides({ ruleset: "qhako", debug: 1 });
    expect(settings.maxIsland).toBe(10);
    expect(settings.debug).toBe(1);
    applySettingsOverrides({ ruleset: "classic" });
    expect(settings.maxIsland).toBe(30);
  });
});

describe("Phase 1: 5-layer cells, 4-hex geometry, big prizes, ID reuse, delayed queue, and qhako rules", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("round-trips 5-layer cells and delayed commands in snapshot.ts", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SnapQhako");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.lands[2][3] = {
      kind: LandKind.Town,
      value: 50,
      kind2: LandKind.Plains,
      value2: 7,
      nation: 3,
    };
    isl.ownerName = "OwnerA";
    isl.ally = 2;
    isl.orderFlags = 16;
    isl.commentLabels = ["lbl1"];
    hako.delayedCommands.push({
      executeTurn: 5,
      islandId: id,
      kind: coms.coms.prepare.id,
      target: id,
      x: 4,
      y: 4,
      arg: 0,
      tx: 9,
      ty: 10,
    });

    const json = serializeSnapshot(hako);
    const restored = new Hakojima();
    loadSnapshot(restored, json);
    const restoredIsl = getIsland(restored, id);
    expect(restoredIsl?.lands[2]?.[3]).toEqual({
      kind: LandKind.Town,
      value: 50,
      kind2: LandKind.Plains,
      value2: 7,
      nation: 3,
    });
    expect(restoredIsl?.ownerName).toBe("OwnerA");
    expect(restoredIsl?.ally).toBe(2);
    expect(restoredIsl?.orderFlags).toBe(16);
    expect(restoredIsl?.commentLabels).toEqual(["lbl1"]);
    expect(restored.delayedCommands).toHaveLength(1);
    expect(restored.delayedCommands[0]?.tx).toBe(9);
    expect(restored.delayedCommands[0]?.ty).toBe(10);
  });

  it("supports 4-hex (61 cells) table, seaAround breakwater exclusion, and 16x16 initial island", async () => {
    expect(AX).toHaveLength(HEX_RANGE_4);
    expect(AY).toHaveLength(HEX_RANGE_4);

    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "Hex16");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    expect(isl.lands).toHaveLength(16);
    expect(isl.lands[0]).toHaveLength(16);
    expect(isl.area).toBeGreaterThanOrEqual(25);
    expect(isl.area).toBeLessThanOrEqual(44);

    const grid = Array.from({ length: 16 }, () =>
      Array.from({ length: 16 }, () => ({ kind: LandKind.Sea, value: 0 })),
    );
    grid[8][7] = { kind: 49 as LandKind, value: 0 }; // 防波堤
    expect(seaAround(grid, 8, 8, 7, false)).toBe(7);
    expect(seaAround(grid, 8, 8, 7, true)).toBe(6);
  });

  it("encodes qhako monsters as kind*100+hp and handles >32-bit monster prize flags", () => {
    applyRuleset("qhako");
    const encoded = encodeMonsterValue(35, 12);
    expect(encoded).toBe(3512);
    expect(monsterSpec(encoded)).toMatchObject({ kind: 35, hp: 12 });

    let parsed = parsePrize("0,0,");
    parsed = addMonsterPrize(parsed, 36);
    expect(hasMonsterPrize(parsed, 36)).toBe(true);
    expect(hasMonsterPrize(parsed, 35)).toBe(false);

    const serialized = formatPrize(parsed);
    const reparsed = parsePrize(serialized);
    expect(hasMonsterPrize(reparsed, 36)).toBe(true);
  });

  it("reuses island IDs 1..90, avoids log-referenced IDs, reserves 91..99 for BF, and enforces qhako forbidden names", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();

    await expect(
      createNewIsland(hako, { name: "匿名", password: "pw", password2: "pw" }),
    ).resolves.toMatchObject({ ok: false, errCode: "ISLAND_NAME_INVALID" });
    await expect(
      createNewIsland(hako, {
        name: "bad\\name",
        password: "pw",
        password2: "pw",
      }),
    ).resolves.toMatchObject({ ok: false, errCode: "ISLAND_NAME_INVALID" });

    const id1 = await mustCreateIsland(hako, "Isl1");
    const id2 = await mustCreateIsland(hako, "Isl2");
    expect(id1).toBe(1);
    expect(id2).toBe(2);
    expect(allocateIslandId(hako, true)).toBe(91);

    // ID 1 を削除してもログに ID 1 が残っていればスキップして 3 になる
    hako.islands = hako.islands.filter((i) => i.id !== 1);
    hako.logData.pushEvent(
      { v: 1, kind: "island.dead", island: "Isl1" },
      1,
      1,
      0,
      "public",
    );
    expect(allocateIslandId(hako, false)).toBe(3);

    // ログが消えれば ID 1 が再利用される
    hako.logData.replaceLogs([]);
    expect(allocateIslandId(hako, false)).toBe(1);
  });

  it("applies qhako command rules: free selltree/haribote, farm+5/mountain+10, Afmissile, attack restriction, aid min pop, and delayed execution", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "QhakoA");
    const idB = await mustCreateIsland(hako, "QhakoB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    islA.money = 50000;
    islA.food = 50000;
    islA.lands[2][2] = { kind: LandKind.Forest, value: 10 };
    islA.lands[2][3] = { kind: LandKind.Farm, value: 10 };
    islA.lands[2][4] = { kind: LandKind.Mountain, value: 10 };
    islA.lands[2][5] = { kind: LandKind.Plains, value: 0 };
    islA.lands[2][6] = { kind: LandKind.Base, value: 0 };

    // 1ターンで 伐採(無消費) -> 農場+5(消費1) が実行される
    islA.commands[0] = {
      kind: coms.coms.selltree.id,
      target: idA,
      x: 2,
      y: 2,
      arg: 0,
    };
    islA.commands[1] = {
      kind: coms.coms.farm.id,
      target: idA,
      x: 2,
      y: 3,
      arg: 1,
    };
    turnMain(hako, { random: () => 999 });
    expect(islA.lands[2][2].kind).toBe(LandKind.Plains);
    expect(islA.lands[2][3].value).toBe(15);

    // 採掘場 +10
    islA.commands[0] = {
      kind: coms.coms.mountain.id,
      target: idA,
      x: 2,
      y: 4,
      arg: 1,
    };
    turnMain(hako, { random: () => 999 });
    expect(islA.lands[2][4].value).toBe(20);

    // 発見後10T以内の他島攻撃は制限される & 人口1000未満の援助は制限される
    islA.pop = 500;
    islA.commands[0] = {
      kind: coms.coms.missileNM.id,
      target: idB,
      x: 7,
      y: 7,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.money.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 1,
    };
    // 自島へのミサイル発射 + 内政(ハリボテ/整地)同時実行 (Afmissile)
    islA.commands[2] = {
      kind: coms.coms.missilePP.id,
      target: idA,
      x: 2,
      y: 5,
      arg: 1,
    };
    islA.commands[3] = {
      kind: coms.coms.prepare.id,
      target: idA,
      x: 2,
      y: 5,
      arg: 0,
    };

    const moneyBeforeAid = islB.money;
    turnMain(hako, { random: () => 999 });
    // 援助は制限されて実行されない（islB の資金繰り +10 のみ）
    expect(islB.money).toBe(moneyBeforeAid + 10);
    // ミサイル後に同ターンの整地が実行されている
    expect(islA.lands[2][5].kind).toBe(LandKind.Plains);

    // 遅延キューの実行テスト
    const execTurn = hako.islandTurn + 1;
    islA.lands[3][3] = { kind: LandKind.Waste, value: 0 };
    hako.delayedCommands.push({
      executeTurn: execTurn,
      islandId: idA,
      kind: coms.coms.prepare.id,
      target: idA,
      x: 3,
      y: 3,
      arg: 0,
    });
    turnMain(hako, { random: () => 999 });
    expect(islA.lands[3][3].kind).toBe(LandKind.Plains);
    expect(hako.delayedCommands).toHaveLength(0);
  });

  it("allows settings.initialBase = 0 in qhako makeNewLand without clamping to 1 (M03)", () => {
    const createSeededRandom = (seed: number) => {
      let s = seed >>> 0;
      return (max: number) => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return max > 0 ? (s >>> 16) % max : 0;
      };
    };
    const countBases = (lands: ReturnType<typeof makeNewLand>) => {
      let count = 0;
      for (const row of lands) {
        for (const cell of row) {
          if (cell.kind === LandKind.Base) count++;
        }
      }
      return count;
    };

    applyRuleset("qhako", { initialBase: 0 });
    const landsNoBase = makeNewLand(createSeededRandom(12345));
    expect(countBases(landsNoBase)).toBe(0);

    applyRuleset("qhako", { initialBase: 3 });
    const landsThreeBases = makeNewLand(createSeededRandom(12345));
    expect(countBases(landsThreeBases)).toBe(3);
  });
});
