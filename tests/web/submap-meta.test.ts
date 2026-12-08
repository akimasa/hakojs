import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { lands as Lands } from "../../src/core/lands";
import { getLocale } from "../../src/i18n";
import {
  getOceanCellMeta,
  getSpaceCellMeta,
} from "../../src/web/lib/submapMeta";

const staticDir = path.resolve(import.meta.dirname, "../../static");

describe("submapMeta", () => {
  const ja = getLocale("ja");
  const en = getLocale("en");
  const islandNames = new Map<number, string>([
    [1, "テスト島"],
    [2, "Sample Island"],
  ]);

  it("resolves ocean cell images and verifies files exist", () => {
    const cases = [
      { cell: { kind: Lands.Sea, value: 0 }, expectedImage: "/img/land0.gif" },
      {
        cell: { kind: Lands.OceanIsland, value: 0 },
        expectedImage: "/img/ocean_10.gif",
      },
      {
        cell: { kind: Lands.OceanPlayer, value: 1 },
        expectedImage: "/img/ocean_20.gif",
      },
      {
        cell: { kind: Lands.OceanMonster, value: 15 },
        expectedImage: "/img/monster10.gif",
      },
      {
        cell: { kind: Lands.OceanMonster, value: 915 },
        expectedImage: "/img/monster10.gif",
      },
      {
        cell: { kind: Lands.OceanMonster, value: 2112 },
        expectedImage: "/img/monster22.gif",
      },
      {
        cell: { kind: Lands.OceanMonster, value: 605 },
        expectedImage: "/img/monster6.gif",
      },
      {
        cell: { kind: Lands.Monster, value: 0 },
        expectedImage: "/img/monster0.gif",
      },
    ];

    for (const c of cases) {
      const meta = getOceanCellMeta(c.cell, islandNames, ja);
      expect(meta.image).toBe(c.expectedImage);
      const filePath = path.join(staticDir, meta.image.slice(1));
      expect(existsSync(filePath), `Missing ${filePath}`).toBe(true);
    }

    const playerMeta = getOceanCellMeta(
      { kind: Lands.OceanPlayer, value: 1 },
      islandNames,
      ja,
    );
    expect(playerMeta.alt).toBe("テスト島");
    expect(playerMeta.symbol).toBe("テス");
  });

  it("resolves space cell images and verifies files exist", () => {
    const cases = [
      { cell: { kind: Lands.Sea, value: 0 }, expectedImage: "/img/cosmo1.gif" },
      {
        cell: { kind: Lands.SpaceEarth, value: 0 },
        expectedImage: "/img/cosmo2.gif",
      },
      {
        cell: { kind: Lands.SpaceUnit, value: 0, nation: 1 },
        expectedImage: "/img/cosmo3.gif",
      },
      {
        cell: { kind: Lands.SpaceUnit, value: 1, nation: 1 },
        expectedImage: "/img/cosmo4.gif",
      },
      {
        cell: { kind: Lands.SpaceUnit, value: 10, nation: 1 },
        expectedImage: "/img/cosmo5.gif",
      },
      {
        cell: { kind: Lands.SpaceUnit, value: 20, nation: 1 },
        expectedImage: "/img/cosmo6.gif",
      },
      {
        cell: { kind: Lands.SpaceCity, value: 10, nation: 1 },
        expectedImage: "/img/cosmo7.gif",
      },
      {
        cell: { kind: Lands.SpaceCity, value: 50, nation: 1 },
        expectedImage: "/img/cosmo8.gif",
      },
      {
        cell: { kind: Lands.SpaceCity, value: 120, nation: 1 },
        expectedImage: "/img/cosmo9.gif",
      },
      {
        cell: { kind: Lands.SpaceFarm, value: 20, nation: 1 },
        expectedImage: "/img/cosmo10.gif",
      },
      {
        cell: { kind: Lands.SpaceFactory, value: 30, nation: 1 },
        expectedImage: "/img/cosmo11.gif",
      },
      {
        cell: { kind: Lands.SpaceBase, value: 0, nation: 1 },
        expectedImage: "/img/cosmo12.gif",
      },
      {
        cell: { kind: Lands.SpaceDefence, value: 0, nation: 1 },
        expectedImage: "/img/cosmo14.gif",
      },
      {
        cell: { kind: Lands.SpaceSatellite, value: 0, nation: 1 },
        expectedImage: "/img/cosmo20.gif",
      },
      {
        cell: { kind: Lands.SpaceSatellite, value: 1, nation: 1 },
        expectedImage: "/img/cosmo21.gif",
      },
      {
        cell: { kind: Lands.SpaceSatellite, value: 2, nation: 1 },
        expectedImage: "/img/cosmo22.gif",
      },
      {
        cell: { kind: Lands.SpaceSatellite, value: 3, nation: 1 },
        expectedImage: "/img/cosmo23.gif",
      },
      {
        cell: { kind: Lands.SpaceSatellite, value: 4, nation: 1 },
        expectedImage: "/img/cosmo24.gif",
      },
      {
        cell: { kind: Lands.SpaceSatellite, value: 3050, nation: 2 },
        expectedImage: "/img/cosmo23.gif",
      },
      {
        cell: { kind: Lands.Monster, value: 0 },
        expectedImage: "/img/cmonster1.gif",
      },
      {
        cell: { kind: Lands.Monster, value: 100 },
        expectedImage: "/img/cmonster2.gif",
      },
      {
        cell: { kind: Lands.Monster, value: 200 },
        expectedImage: "/img/cmonster3.gif",
      },
      {
        cell: { kind: Lands.Monster, value: 300 },
        expectedImage: "/img/cmonster4.gif",
      },
    ];

    for (const c of cases) {
      const meta = getSpaceCellMeta(c.cell, ja, islandNames);
      expect(meta.image).toBe(c.expectedImage);
      const filePath = path.join(staticDir, meta.image.slice(1));
      expect(existsSync(filePath), `Missing ${filePath}`).toBe(true);
    }

    const voidEn = getSpaceCellMeta({ kind: Lands.Sea, value: 0 }, en);
    expect(voidEn.alt).toBe("Void");

    const villageMeta = getSpaceCellMeta(
      { kind: Lands.SpaceCity, value: 10, nation: 1 },
      ja,
      islandNames,
    );
    expect(villageMeta.alt).toContain("宇宙村 (10百人)");

    const cityMeta = getSpaceCellMeta(
      { kind: Lands.SpaceCity, value: 50, nation: 1 },
      ja,
      islandNames,
    );
    expect(cityMeta.alt).toContain("宇宙町 (50百人)");
    expect(cityMeta.alt).toContain("(テスト島)");

    const bigCityMeta = getSpaceCellMeta(
      { kind: Lands.SpaceCity, value: 120, nation: 1 },
      ja,
      islandNames,
    );
    expect(bigCityMeta.alt).toContain("宇宙都市 (120百人)");

    const cityMetaEn = getSpaceCellMeta(
      { kind: Lands.SpaceCity, value: 50, nation: 1 },
      en,
      islandNames,
    );
    expect(cityMetaEn.alt).toContain("Space Town (5000)");
  });

  it("decodes OceanMonster kind, HP, species image, and hardened image by turn", () => {
    // シーいのら (kind=9, HP=15)
    const seaInora = getOceanCellMeta(
      { kind: Lands.OceanMonster, value: 915 },
      islandNames,
      ja,
      1,
    );
    expect(seaInora.image).toBe("/img/monster10.gif");
    expect(seaInora.alt).toBe("怪獣シーいのら(体力15)");
    expect(seaInora.symbol).toBe("K(15)");

    // シーゴースト (kind=21, HP=12)
    const seaGhost = getOceanCellMeta(
      { kind: Lands.OceanMonster, value: 2112 },
      islandNames,
      ja,
      1,
    );
    expect(seaGhost.image).toBe("/img/monster22.gif");
    expect(seaGhost.alt).toBe("怪獣シーゴースト(体力12)");
    expect(seaGhost.symbol).toBe("K(12)");

    // クジラ (kind=6, special=4: 偶数ターン硬化 -> monster4.gif)
    const whaleNormal = getOceanCellMeta(
      { kind: Lands.OceanMonster, value: 605 },
      islandNames,
      ja,
      1,
    );
    expect(whaleNormal.image).toBe("/img/monster6.gif");
    expect(whaleNormal.alt).toBe("怪獣クジラ(体力5)");
    expect(whaleNormal.symbol).toBe("K(5)");

    const whaleHardened = getOceanCellMeta(
      { kind: Lands.OceanMonster, value: 605 },
      islandNames,
      ja,
      2,
    );
    expect(whaleHardened.image).toBe("/img/monster4.gif");
    expect(whaleHardened.alt).toBe("怪獣クジラ(体力5)");

    // サンジラ (kind=2, special=3: 奇数ターン硬化 -> monster4.gif)
    const sanjiraHardened = getOceanCellMeta(
      { kind: Lands.OceanMonster, value: 207 },
      islandNames,
      ja,
      1,
    );
    expect(sanjiraHardened.image).toBe("/img/monster4.gif");
    expect(sanjiraHardened.alt).toBe("怪獣サンジラ(体力7)");

    const sanjiraNormal = getOceanCellMeta(
      { kind: Lands.OceanMonster, value: 207 },
      islandNames,
      ja,
      2,
    );
    expect(sanjiraNormal.image).toBe("/img/monster5.gif");

    // レガシー未エンコード値 (< 100) はシーいのら (kind=9) としてデコード
    const legacy = getOceanCellMeta(
      { kind: Lands.OceanMonster, value: 15 },
      islandNames,
      en,
    );
    expect(legacy.image).toBe("/img/monster10.gif");
    expect(legacy.symbol).toBe("K(15)");
    expect(legacy.alt).toContain("15");
  });

  it("computes SpaceBase level using passed baseLevelUp option (war mode Lv9 vs normal Lv6)", () => {
    const warBaseLevelUp = [10, 30, 50, 70, 100, 150, 200, 250];
    const normalMax = getSpaceCellMeta(
      { kind: Lands.SpaceBase, value: 250, nation: 1 },
      ja,
      islandNames,
    );
    expect(normalMax.alt).toContain("Lv6/経験値 250");

    const warMax = getSpaceCellMeta(
      { kind: Lands.SpaceBase, value: 250, nation: 1 },
      ja,
      islandNames,
      { baseLevelUp: warBaseLevelUp },
    );
    expect(warMax.alt).toContain("Lv9/経験値 250");

    const warLv2 = getSpaceCellMeta(
      { kind: Lands.SpaceBase, value: 10, nation: 1 },
      ja,
      islandNames,
      { baseLevelUp: warBaseLevelUp },
    );
    expect(warLv2.alt).toContain("Lv2/経験値 10");
  });

  it("displays space dissatisfaction labels from value2 for all non-satellite space facilities", () => {
    const facilities: Array<{ kind: number; value: number }> = [
      { kind: Lands.SpaceUnit, value: 10 },
      { kind: Lands.SpaceCity, value: 50 },
      { kind: Lands.SpaceFarm, value: 20 },
      { kind: Lands.SpaceFactory, value: 20 },
      { kind: Lands.SpaceBase, value: 60 },
      { kind: Lands.SpaceDefence, value: 0 },
    ];

    for (const fac of facilities) {
      const calm = getSpaceCellMeta(
        { ...fac, nation: 1, value2: 30 },
        ja,
        islandNames,
      );
      expect(calm.alt).not.toContain("不満");

      const mild = getSpaceCellMeta(
        { ...fac, nation: 1, value2: 31 },
        ja,
        islandNames,
      );
      expect(mild.alt).toContain("(やや不満)");

      const unrest = getSpaceCellMeta(
        { ...fac, nation: 1, value2: 46 },
        ja,
        islandNames,
      );
      expect(unrest.alt).toContain("(不満)");
      expect(unrest.alt).not.toContain("(やや不満)");
      expect(unrest.alt).not.toContain("(不満頂点)");

      const critical = getSpaceCellMeta(
        { ...fac, nation: 1, value2: 101 },
        ja,
        islandNames,
      );
      expect(critical.alt).toContain("(不満頂点)");

      const criticalEn = getSpaceCellMeta(
        { ...fac, nation: 1, value2: 101 },
        en,
        islandNames,
      );
      expect(criticalEn.alt).toContain("(Critical Unrest)");
    }

    // 宇宙衛星は value2 が燃料のため、value2=100 でも不満度ラベルは付かず dis のみ参照する
    const satFuelOnly = getSpaceCellMeta(
      { kind: Lands.SpaceSatellite, value: 2100, nation: 1, value2: 100 },
      ja,
      islandNames,
    );
    expect(satFuelOnly.alt).not.toContain("不満");

    const satWithDis = getSpaceCellMeta(
      {
        kind: Lands.SpaceSatellite,
        value: 2100,
        nation: 1,
        value2: 100,
        dis: 101,
      },
      ja,
      islandNames,
    );
    expect(satWithDis.alt).toContain("(不満頂点)");
  });

  it("displays SpaceSatellite energy (EN) from value2 including satIdx === 0 and preserves Perl >=1000 compatibility", () => {
    // 気象衛星 (satIdx === 0) で value2=85 が正しく表示される
    const weatherJa = getSpaceCellMeta(
      { kind: Lands.SpaceSatellite, value: 0, value2: 85 },
      ja,
      islandNames,
    );
    expect(weatherJa.image).toBe("/img/cosmo20.gif");
    expect(weatherJa.alt).toBe("気象衛星 (85EN)");

    const weatherEn = getSpaceCellMeta(
      { kind: Lands.SpaceSatellite, value: 0, value2: 85 },
      en,
      islandNames,
    );
    expect(weatherEn.alt).toBe("Weather Satellite (85EN)");

    // 他種別衛星・所有者・不満度との組み合わせ、EN=0 の境界値
    const milWithOwnerAndDis = getSpaceCellMeta(
      { kind: Lands.SpaceSatellite, value: 3, value2: 100, nation: 1, dis: 50 },
      ja,
      islandNames,
    );
    expect(milWithOwnerAndDis.image).toBe("/img/cosmo23.gif");
    expect(milWithOwnerAndDis.alt).toBe("軍事衛星 (100EN) (テスト島)(不満)");

    const zeroEn = getSpaceCellMeta(
      { kind: Lands.SpaceSatellite, value: 1, value2: 0 },
      ja,
      islandNames,
    );
    expect(zeroEn.image).toBe("/img/cosmo21.gif");
    expect(zeroEn.alt).toBe("観測衛星 (0EN)");

    // Perl 形式 (value >= 1000, value2 なし) の互換維持
    const perlCompat = getSpaceCellMeta(
      { kind: Lands.SpaceSatellite, value: 2060, nation: 2 },
      ja,
      islandNames,
    );
    expect(perlCompat.image).toBe("/img/cosmo22.gif");
    expect(perlCompat.alt).toBe("迎撃衛星 (60EN) (Sample Island)");
  });

  it("includes Perl-compatible descriptions in tooltips for space monsters kind 32..35 (Perl hako-map.cgi:2008-2011)", () => {
    const cases: Array<{
      kindId: number;
      hp: number;
      expectedImage: string;
      jaName: string;
      jaDesc: string;
      enName: string;
      enDesc: string;
    }> = [
      {
        kindId: 32,
        hp: 15,
        expectedImage: "/img/cmonster1.gif",
        jaName: "宇宙怪獣(緑)",
        jaDesc: "ごく一般的な宇宙怪獣",
        enName: "Space Monster (Green)",
        enDesc: "Typical space monster",
      },
      {
        kindId: 33,
        hp: 20,
        expectedImage: "/img/cmonster2.gif",
        jaName: "宇宙怪獣(黄)",
        jaDesc: "動きが素早くそこそこ耐久力がある宇宙怪獣",
        enName: "Space Monster (Yellow)",
        enDesc: "Fast-moving space monster with moderate durability",
      },
      {
        kindId: 34,
        hp: 12,
        expectedImage: "/img/cmonster3.gif",
        jaName: "宇宙怪獣(赤)",
        jaDesc: "動きがとても素早い宇宙怪獣",
        enName: "Space Monster (Red)",
        enDesc: "Very fast-moving space monster",
      },
      {
        kindId: 35,
        hp: 30,
        expectedImage: "/img/cmonster4.gif",
        jaName: "宇宙怪獣(青)",
        jaDesc: "耐久力が高い宇宙怪獣",
        enName: "Space Monster (Blue)",
        enDesc: "High-durability space monster",
      },
    ];

    for (const c of cases) {
      const value = c.kindId * 100 + c.hp;
      const jaMeta = getSpaceCellMeta({ kind: Lands.Monster, value }, ja);
      expect(jaMeta.image).toBe(c.expectedImage);
      expect(jaMeta.alt).toBe(`${c.jaName} (体力${c.hp}) - ${c.jaDesc}`);

      const enMeta = getSpaceCellMeta({ kind: Lands.Monster, value }, en);
      expect(enMeta.image).toBe(c.expectedImage);
      expect(enMeta.alt).toBe(`${c.enName} (HP:${c.hp}) - ${c.enDesc}`);
    }
  });
});
