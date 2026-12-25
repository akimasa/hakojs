import { describe, expect, it } from "vitest";
import coms from "../../src/core/coms";
import { getProtectionMark } from "../../src/core/gameMode";
import { encodeBigMonsterValue, encodeShipValue } from "../../src/core/hex";
import { lands as Lands } from "../../src/core/lands";
import { getLocale } from "../../src/i18n";
import type {
  LandCell,
  SummaryResponse,
  SummarySettings,
} from "../../src/web/lib/api";
import {
  applyAutoCutCommand,
  applyAutoWasteCommand,
  makeEmptyCommand,
  POPUP_QHAKO_BUILD_IDS,
  POPUP_QHAKO_DEVELOP_IDS,
  SHORTCUT_KEY_TO_COMMAND_ID,
} from "../../src/web/lib/commandEditor";
import {
  getLandMeta,
  getUndergroundCellLabel,
  getUndergroundImage,
} from "../../src/web/lib/landMeta";
import { getSpaceCellMeta } from "../../src/web/lib/submapMeta";
import {
  CAMP_MARKS,
  formatCampAlistTsv,
  getCampDisplay,
} from "../../src/web/pages/HomePage";

const ja = getLocale("ja");
const en = getLocale("en");

const mockSettings: SummarySettings = {
  ruleset: "qhako",
  gameMode: "normal",
  lastTurn: 0,
  repeatTurn: 0,
  survivalInterval: 6,
  survivalPrize: 0,
  unProtectionTurns: 30,
  unitArea: "00万坪",
  unitFood: "00トン",
  unitMoney: "億円",
  unitPop: "00人",
  unitTime: 3600,
  unitTree: "00本",
  costChangeName: 0,
  baseLevelUp: [20, 60, 120, 200, 250],
  sBaseLevelUp: [50, 200, 250],
  maxIsland: 20,
  hideMoneyMode: 1,
  useLbbs: 1,
  lbbsMax: 10,
  lbbsAuth: 1,
  lbbsAnon: 0,
  lbbsSpeaker: 1,
  allyFlg: 0,
  allyBbs: 0,
  allyDisp: 0,
  topLogTurn: 12,
  disHangen: 0,
  flexTimeSet: 0,
  flexTime: [],
  turnPrizeUnit: 100,
  turnPrizeInterval: 100,
  adminOnlyCreate: false,
  adminMode: 0,
  monsterImage: Array.from({ length: 36 }, (_, i) => `monster${i}.gif`),
  monsterImage2: Array.from({ length: 36 }, (_, i) => `monster${i}b.gif`),
  monsterName: Array.from({ length: 36 }, (_, i) => `怪獣${i}`),
  monsterSpecial: Array.from({ length: 36 }, () => 0),
  monumentImage: ["monument0.gif", "monument1.gif"],
  monumentName: ["モノリス", "平和記念"],
  prize: ["ターン杯", "繁栄賞"],
  islandSize: 16,
  commandMax: 30,
  debug: 0,
  disableBuyCommand: false,
};

describe("agent-09 qhako frontend parity", () => {
  it("maps defence facility values without off-by-one shift", () => {
    expect(
      getLandMeta({ kind: Lands.Defence, value: 0 }, mockSettings, ja).alt,
    ).toBe("防衛施設");
    expect(
      getLandMeta({ kind: Lands.Defence, value: 2 }, mockSettings, ja).alt,
    ).toBe("S防衛施設");
    expect(
      getLandMeta({ kind: Lands.Defence, value: 3 }, mockSettings, ja).alt,
    ).toBe("SS防衛施設");
    expect(
      getLandMeta({ kind: Lands.Defence, value: 10 }, mockSettings, ja).alt,
    ).toBe("ST防衛施設");
    expect(
      getLandMeta({ kind: Lands.Defence, value: 11 }, mockSettings, ja).alt,
    ).toBe("SST防衛施設");
    expect(
      getLandMeta({ kind: Lands.Defence, value: 20 }, mockSettings, ja).alt,
    ).toBe("霧付き防衛施設");
    expect(
      getLandMeta({ kind: Lands.Defence, value: 21 }, mockSettings, ja).alt,
    ).toBe("S霧付き防衛施設");
  });

  it("maps Lands.Oil 5 sub-facilities to exact Perl images and names", () => {
    const def = getLandMeta({ kind: Lands.Oil, value: 5 }, mockSettings, ja);
    expect(def.image).toBe("/img/land25.gif");
    expect(def.alt).toBe("海底防衛施設");

    const trap = getLandMeta({ kind: Lands.Oil, value: 6 }, mockSettings, ja);
    expect(trap.image).toBe("/img/land49.gif");
    expect(trap.alt).toBe("海底デストラップ");

    const fire = getLandMeta({ kind: Lands.Oil, value: 7 }, mockSettings, ja);
    expect(fire.image).toBe("/img/land35.gif");
    expect(fire.alt).toBe("海底消防署");

    const farm = getLandMeta({ kind: Lands.Oil, value: 15 }, mockSettings, ja);
    expect(farm.image).toBe("/img/land20.gif");
    expect(farm.alt).toBe("海底農場(15000人規模)");

    const city = getLandMeta({ kind: Lands.Oil, value: 50 }, mockSettings, ja);
    expect(city.image).toBe("/img/land19.gif");
    expect(city.alt).toBe("海底都市(5000人)");
  });

  it("resolves qhako facility tooltips and images accurately", () => {
    expect(
      getLandMeta({ kind: Lands.Sea, value: 12 }, mockSettings, ja).alt,
    ).toBe("養殖場(1200匹)");
    expect(
      getLandMeta({ kind: Lands.Waste, value: 15 }, mockSettings, ja).alt,
    ).toBe("温泉(毎秒15リットル)");
    expect(
      getLandMeta({ kind: Lands.Slum, value: 45 }, mockSettings, ja).alt,
    ).toBe("スラム街(4500人)");
    expect(
      getLandMeta({ kind: Lands.Tower, value: 20 }, mockSettings, ja).alt,
    ).toBe("商業ビル(20000人規模)");
    expect(
      getLandMeta({ kind: Lands.Port, value: 30 }, mockSettings, ja).alt,
    ).toBe("港(30000人規模)");
    expect(
      getLandMeta({ kind: Lands.Tcity, value: 20 }, mockSettings, ja).alt,
    ).toBe("商業都市(30000人 20000人規模)");

    expect(
      getLandMeta({ kind: Lands.Seisei, value: 10 }, mockSettings, ja).alt,
    ).toBe("銅精製場");
    expect(
      getLandMeta({ kind: Lands.Seisei, value: 30 }, mockSettings, ja).alt,
    ).toBe("金精製場");
    expect(
      getLandMeta({ kind: Lands.Seisei, value: 0 }, mockSettings, ja).alt,
    ).toBe("石炭精製場");

    expect(
      getLandMeta({ kind: Lands.Bank, value: 5 }, mockSettings, ja).alt,
    ).toBe("銀行(投資額5000億円)");

    const normalFire = getLandMeta(
      { kind: Lands.Fire, value: 0 },
      mockSettings,
      ja,
    );
    expect(normalFire.image).toBe("/img/land34.gif");
    expect(normalFire.alt).toBe("消防署");
    const sFire = getLandMeta(
      { kind: Lands.Fire, value: 10 },
      mockSettings,
      ja,
    );
    expect(sFire.image).toBe("/img/land37.gif");
    expect(sFire.alt).toBe("S消防署");

    expect(
      getLandMeta({ kind: Lands.Breakwater, value: 1 }, mockSettings, ja).image,
    ).toBe("/img/land59.gif");
    expect(
      getLandMeta({ kind: Lands.Breakwater, value: 0 }, mockSettings, ja).image,
    ).toBe("/img/land59_2.gif");

    expect(
      getLandMeta({ kind: Lands.Myhome, value: 1 }, mockSettings, ja).alt,
    ).toBe("マイホーム(２階建)");
    expect(
      getLandMeta({ kind: Lands.Myhome, value: 8 }, mockSettings, ja).alt,
    ).toBe("マイホーム(池付)");
    expect(
      getLandMeta({ kind: Lands.Myhome, value: 12 }, mockSettings, ja).alt,
    ).toBe("マイホーム(豪邸)");

    const names = new Map([[7, "目標"]]);
    expect(
      getLandMeta({ kind: Lands.Warp, value: 7 }, mockSettings, ja, undefined, {
        islandNameMap: names,
      }).alt,
    ).toBe("転移装置 (目標島)");
    expect(
      getLandMeta({ kind: Lands.WarpR, value: 2 }, mockSettings, ja).alt,
    ).toBe("転移先装置 (右)");

    const kinoraVal = encodeBigMonsterValue(12, 45, 2, 0);
    const kinora = getLandMeta(
      { kind: Lands.KInora, value: kinoraVal },
      mockSettings,
      ja,
    );
    expect(kinora.image).toBe("/img/kinora20.gif");
    expect(kinora.alt).toBe("怪獣究想いのら(体力45)(残12)");

    expect(
      getLandMeta({ kind: Lands.Hugecity, value: 40 }, mockSettings, ja),
    ).toMatchObject({ image: "/img/land60.gif", alt: "超巨大都市(中心)" });
    expect(
      getLandMeta({ kind: Lands.Hugecity, value: 55 }, mockSettings, ja),
    ).toMatchObject({ image: "/img/land61.gif", alt: "超巨大都市(都市)" });
    expect(
      getLandMeta({ kind: Lands.Hugecity, value: 65 }, mockSettings, ja),
    ).toMatchObject({ image: "/img/land62.gif", alt: "超巨大都市(工場)" });
    expect(
      getLandMeta({ kind: Lands.Hugecity, value: 75 }, mockSettings, ja),
    ).toMatchObject({ image: "/img/land63.gif", alt: "超巨大都市(商業)" });
    expect(
      getLandMeta({ kind: Lands.Hugecity, value: 85 }, mockSettings, ja),
    ).toMatchObject({ image: "/img/land64.gif", alt: "超巨大都市(農場)" });

    expect(
      getLandMeta({ kind: Lands.Trump, value: 0 }, mockSettings, ja).alt,
    ).toBe("トランプ裏");
    expect(
      getLandMeta({ kind: Lands.Trump, value: 14 }, mockSettings, ja).alt,
    ).toBe("トランプジョーカー");
    expect(
      getLandMeta({ kind: Lands.Flower, value: 13 }, mockSettings, ja).alt,
    ).toBe("サボテン");
  });

  it("hides foreign ship owner ID and shows order, while showing own ship owner & mship", () => {
    const val = encodeShipValue(4, 3, 42); // order=4(攻撃), hp=3, ownerId=42
    const names = new Map([[42, "自島"]]);

    const foreignMeta = getLandMeta(
      { kind: Lands.AegisShip, value: val },
      mockSettings,
      ja,
      undefined,
      { viewerIslandId: 1, islandNameMap: names },
    );
    expect(foreignMeta.isOwnShip).toBe(false);
    expect(foreignMeta.image).toBe("/img/ship03.gif");
    expect(foreignMeta.alt).not.toContain("42");
    expect(foreignMeta.alt).not.toContain("自島");
    expect(foreignMeta.alt).toContain("H3");
    expect(foreignMeta.alt).toContain("攻撃");

    const ownMeta = getLandMeta(
      { kind: Lands.AegisShip, value: val },
      mockSettings,
      ja,
      undefined,
      { viewerIslandId: 42, islandNameMap: names },
    );
    expect(ownMeta.isOwnShip).toBe(true);
    expect(ownMeta.image).toBe("/img/mship03.gif");
    expect(ownMeta.alt).toContain("自島島");
    expect(ownMeta.alt).toContain("H3");
    expect(ownMeta.alt).toContain("攻撃");
  });

  it("maps underground images and labels accurately", () => {
    expect(getUndergroundImage(0)).toBe("/img/ug.gif");
    expect(getUndergroundImage(1)).toBe("/img/ug_dokan.gif");
    expect(getUndergroundImage(2)).toBe("/img/ug_hasigo.gif");
    expect(getUndergroundImage(3)).toBe("/img/ug_road.gif");
    expect(getUndergroundImage(4)).toBe("/img/ug_tosi.gif");
    expect(getUndergroundCellLabel(4, 120, true, "00人")).toBe(
      "地下都市(12000人)",
    );
  });

  it("produces detailed space cell tooltips including satellites, base lv, unrest, and monster HP", () => {
    const names = new Map([[1, "テスト島"]]);
    expect(
      getSpaceCellMeta(
        { kind: Lands.SpaceUnit, value: 20, nation: 1 },
        ja,
        names,
      ).alt,
    ).toContain("宇宙破壊ユニット");
    expect(
      getSpaceCellMeta(
        { kind: Lands.SpaceCity, value: 15, nation: 1 },
        ja,
        names,
      ).alt,
    ).toContain("宇宙村");
    expect(
      getSpaceCellMeta(
        { kind: Lands.SpaceCity, value: 50, nation: 1, dis: 50 },
        ja,
        names,
      ).alt,
    ).toContain("(不満)");
    expect(
      getSpaceCellMeta(
        { kind: Lands.SpaceSatellite, value: 3075, nation: 1 },
        ja,
        names,
      ).alt,
    ).toContain("軍事衛星(75EN)");
    expect(
      getSpaceCellMeta(
        { kind: Lands.SpaceBase, value: 120, nation: 1 },
        ja,
        names,
      ).alt,
    ).toContain("レベル 4/経験値 120");
    expect(
      getSpaceCellMeta({ kind: Lands.Monster, value: 215 }, en).alt,
    ).toContain("HP:15");
  });

  it("protects hot springs in applyAutoWasteCommand and limits applyAutoCutCommand by maxCount", () => {
    const size = 3;
    const grid: LandCell[][] = Array.from({ length: size }, () =>
      Array.from({ length: size }, () => ({ kind: Lands.Plains, value: 0 })),
    );
    grid[0][0] = { kind: Lands.Waste, value: 0 };
    grid[0][1] = { kind: Lands.Waste, value: 1 };
    grid[0][2] = { kind: Lands.Waste, value: 12 }; // 温泉
    grid[1][0] = { kind: Lands.Forest, value: 100 };
    grid[1][1] = { kind: Lands.Forest, value: 100 };
    grid[1][2] = { kind: Lands.Forest, value: 150 };

    const base = Array.from({ length: 5 }, () =>
      makeEmptyCommand(coms.coms.donothing.id),
    );
    const wasteRes = applyAutoWasteCommand(
      base,
      0,
      grid,
      size,
      coms.coms.prepare.id,
      () => 0.5,
    );
    const wasteCmds = wasteRes.commands.filter(
      (c) => c.kind === coms.coms.prepare.id,
    );
    expect(wasteCmds).toHaveLength(2);
    expect(wasteCmds.some((c) => c.x === 0 && c.y === 2)).toBe(false);

    const cutRes = applyAutoCutCommand(
      base,
      0,
      grid,
      size,
      coms.coms.selltree.id,
      () => 0.5,
      100,
    );
    const cutCmds = cutRes.commands.filter(
      (c) => c.kind === coms.coms.selltree.id,
    );
    expect(cutCmds).toHaveLength(2);
  });

  it("fixes P/Y shortcuts and popup menu IDs (adds shipOrder 81, removes police 26)", () => {
    expect(SHORTCUT_KEY_TO_COMMAND_ID.P).toBe(coms.coms.buildPresent.id);
    expect(SHORTCUT_KEY_TO_COMMAND_ID.Y).toBe(coms.coms.missileMGM.id);
    expect(POPUP_QHAKO_DEVELOP_IDS).toContain(coms.coms.shipOrder.id);
    expect(POPUP_QHAKO_BUILD_IDS).not.toContain(coms.coms.police.id);
  });

  it("computes protection marks and camp display/alist TSV accurately", () => {
    expect(
      getProtectionMark(
        { evil: 0, turnsu: 50 },
        { unProtectionTurns: 30, gameMode: "normal" },
      ),
    ).toBe("×");
    expect(
      getProtectionMark(
        { evil: 10, turnsu: 10 },
        { unProtectionTurns: 30, gameMode: "normal" },
      ),
    ).toBe("×");
    expect(
      getProtectionMark(
        { evil: 10, turnsu: 25 },
        { unProtectionTurns: 30, gameMode: "normal" },
      ),
    ).toBe("△");
    expect(
      getProtectionMark(
        { evil: 10, turnsu: 25 },
        { unProtectionTurns: 30, gameMode: "war" },
      ),
    ).toBe("○");
    expect(
      getProtectionMark(
        { evil: 35, turnsu: 5 },
        { unProtectionTurns: 30, gameMode: "normal" },
      ),
    ).toBe("○");

    expect(getCampDisplay(1, true)).toEqual({
      mark: CAMP_MARKS[1],
      name: "同盟軍",
    });
    expect(getCampDisplay(2, true)).toEqual({
      mark: CAMP_MARKS[2],
      name: "連合軍",
    });
    expect(getCampDisplay(3, true)).toEqual({
      mark: CAMP_MARKS[3],
      name: "帝国軍",
    });

    const mockIslands = [
      {
        id: 1,
        name: "テスト",
        pop: 500,
        money: { kind: "exact" as const, value: 1200 },
        food: 300,
        weapon: 15,
        ally: 1,
        isBattleField: false,
      },
      {
        id: 91,
        name: "BF1",
        pop: 100,
        money: null,
        food: 100,
        weapon: 0,
        ally: 1,
        isBattleField: true,
      },
    ] as unknown as SummaryResponse["islands"];
    const tsv = formatCampAlistTsv(1, mockIslands, ja);
    expect(tsv).toContain("島名\t人口\t資金\t食料\t兵器");
    expect(tsv).toContain("テスト島\t50000人\t1200億円\t30000トン\t15万トン");
    expect(tsv).not.toContain("BF1");
  });
});

describe("Owner Haribote vs Meisai Inora (monsterKind=26) tooltip", () => {
  it("distinguishes owner Haribote (value=0 and kind=26) from Defence, Wasteland, and Monster kind=26", () => {
    const hariboteDefenceJa = getLandMeta(
      { kind: Lands.Haribote, value: 0 },
      mockSettings,
      ja,
    );
    const defenceJa = getLandMeta(
      { kind: Lands.Defence, value: 0 },
      mockSettings,
      ja,
    );
    expect(hariboteDefenceJa.alt).toBe("ハリボテ");
    expect(hariboteDefenceJa.alt).not.toBe(defenceJa.alt);

    const hariboteMeisaiJa = getLandMeta(
      { kind: Lands.Haribote, value: 2605 },
      mockSettings,
      ja,
    );
    expect(hariboteMeisaiJa.alt).toBe("怪獣迷彩いのら(体力5)");
    expect(hariboteMeisaiJa.alt).not.toBe("荒地");
    expect(hariboteMeisaiJa.symbol).toBe(ja.lands.symbol(Lands.Haribote, 2605));

    const hariboteMeisaiEn = getLandMeta(
      { kind: Lands.Haribote, value: 2605 },
      mockSettings,
      en,
    );
    expect(hariboteMeisaiEn.alt).toBe("Monster Camo Inora (HP 5)");
    expect(hariboteMeisaiEn.alt).not.toBe("Wasteland");

    const monsterMeisaiJa = getLandMeta(
      { kind: Lands.Monster, value: 2605 },
      mockSettings,
      ja,
    );
    expect(monsterMeisaiJa.alt).toBe("荒地");
    expect(monsterMeisaiJa.symbol).toBe(ja.lands.symbol(Lands.Waste, 0));
  });
});

describe("Undersea city and farm rendering (Sea + kind2=Town/Farm)", () => {
  it("renders Sea + kind2=Town as undersea city consistently with Oil lv>=35", () => {
    const seaCityJa = getLandMeta(
      { kind: Lands.Sea, value: 0, kind2: Lands.Town, value2: 50 },
      mockSettings,
      ja,
    );
    const oilCityJa = getLandMeta(
      { kind: Lands.Oil, value: 50 },
      mockSettings,
      ja,
    );
    expect(seaCityJa.image).toBe("/img/land19.gif");
    expect(seaCityJa.alt).toBe("海底都市(5000人)");
    expect(seaCityJa.image).toBe(oilCityJa.image);
    expect(seaCityJa.alt).toBe(oilCityJa.alt);
    expect(seaCityJa.tileClass).toBe(oilCityJa.tileClass);

    const seaCityEn = getLandMeta(
      { kind: Lands.Sea, value: 0, kind2: Lands.Town, value2: 35 },
      mockSettings,
      en,
    );
    const oilCityEn = getLandMeta(
      { kind: Lands.Oil, value: 35 },
      mockSettings,
      en,
    );
    expect(seaCityEn.image).toBe("/img/land19.gif");
    expect(seaCityEn.alt).toBe("Undersea City (3500)");
    expect(seaCityEn.alt).toBe(oilCityEn.alt);
  });

  it("renders Sea + kind2=Farm as undersea farm consistently with Oil lv>=10", () => {
    const seaFarmJa = getLandMeta(
      { kind: Lands.Sea, value: 0, kind2: Lands.Farm, value2: 15 },
      mockSettings,
      ja,
    );
    const oilFarmJa = getLandMeta(
      { kind: Lands.Oil, value: 15 },
      mockSettings,
      ja,
    );
    expect(seaFarmJa.image).toBe("/img/land20.gif");
    expect(seaFarmJa.alt).toBe("海底農場(15000人規模)");
    expect(seaFarmJa.image).toBe(oilFarmJa.image);
    expect(seaFarmJa.alt).toBe(oilFarmJa.alt);
    expect(seaFarmJa.tileClass).toBe(oilFarmJa.tileClass);

    const seaFarmEn = getLandMeta(
      { kind: Lands.Sea, value: 0, kind2: Lands.Farm, value2: 20 },
      mockSettings,
      en,
    );
    const oilFarmEn = getLandMeta(
      { kind: Lands.Oil, value: 20 },
      mockSettings,
      en,
    );
    expect(seaFarmEn.image).toBe("/img/land20.gif");
    expect(seaFarmEn.alt).toBe("Undersea Farm (20000)");
    expect(seaFarmEn.alt).toBe(oilFarmEn.alt);
  });

  it("uses war-mode baseLevelUp and sBaseLevelUp in getLandMeta for Base (Lv9) and Sbase (Lv6)", () => {
    const warSettings: SummarySettings = {
      ...mockSettings,
      gameMode: "war",
      baseLevelUp: [10, 30, 50, 70, 100, 150, 200, 250],
      sBaseLevelUp: [20, 60, 120, 200, 250],
    };

    // 通常モードでは exp=250 -> ミサイル基地 Lv6 / 海底基地 Lv4
    expect(
      getLandMeta({ kind: Lands.Base, value: 250 }, mockSettings, ja).alt,
    ).toContain("レベル 6");
    expect(
      getLandMeta({ kind: Lands.Sbase, value: 250 }, mockSettings, ja).alt,
    ).toContain("レベル 4");

    // 戦争モードテーブルでは exp=250 -> ミサイル基地 Lv9 / 海底基地 Lv6、exp=10/20 -> Lv2
    expect(
      getLandMeta({ kind: Lands.Base, value: 250 }, warSettings, ja).alt,
    ).toContain("レベル 9");
    expect(
      getLandMeta({ kind: Lands.Base, value: 10 }, warSettings, ja).alt,
    ).toContain("レベル 2");
    expect(
      getLandMeta({ kind: Lands.Sbase, value: 250 }, warSettings, ja).alt,
    ).toContain("レベル 6");
    expect(
      getLandMeta({ kind: Lands.Sbase, value: 20 }, warSettings, ja).alt,
    ).toContain("レベル 2");

    // gameMode が "normal" でもサマリから戦争用テーブルが渡されていれば反映される
    const overrideWarTableSettings: SummarySettings = {
      ...mockSettings,
      gameMode: "normal",
      baseLevelUp: [10, 30, 50, 70, 100, 150, 200, 250],
      sBaseLevelUp: [20, 60, 120, 200, 250],
    };
    expect(
      getLandMeta(
        { kind: Lands.Base, value: 250 },
        overrideWarTableSettings,
        ja,
      ).alt,
    ).toContain("レベル 9");
    expect(
      getLandMeta(
        { kind: Lands.Sbase, value: 250 },
        overrideWarTableSettings,
        ja,
      ).alt,
    ).toContain("レベル 6");
  });
});
