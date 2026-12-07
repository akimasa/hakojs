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

    const cityMeta = getSpaceCellMeta(
      { kind: Lands.SpaceCity, value: 50, nation: 1 },
      ja,
      islandNames,
    );
    expect(cityMeta.alt).toContain("(50)");
    expect(cityMeta.alt).toContain("(テスト島)");
  });
});
