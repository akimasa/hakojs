import { describe, expect, it } from "vitest";
import { ja } from "../../src/i18n";
import {
  buildIslandSelectOptions,
  CAMP_MARKS,
  formatIslandOptionLabel,
  isAllyMarkEnabled,
  isBattleFieldIsland,
} from "../../src/web/lib/islandList";

describe("islandList helper (Perl hako-io.cgi getIslandList parity / w1_07)", () => {
  const sampleIslands = [
    { id: 1, name: "アルファ", ally: 1, isBattleField: false },
    { id: 91, name: "激戦区", ally: 2, isBattleField: true },
    { id: 2, name: "ベータ", ally: 0, isBattleField: false },
    { id: 92, name: "荒野", ally: 0 },
    { id: 3, name: "ガンマ", ally: 3, isBattleField: false },
  ];

  it("identifies Battle Field islands by id > 90 or isBattleField flag", () => {
    expect(isBattleFieldIsland({ id: 1, isBattleField: false })).toBe(false);
    expect(isBattleFieldIsland({ id: 90, isBattleField: false })).toBe(false);
    expect(isBattleFieldIsland({ id: 91, isBattleField: false })).toBe(true);
    expect(isBattleFieldIsland({ id: 92 })).toBe(true);
    expect(isBattleFieldIsland({ id: 5, isBattleField: true })).toBe(true);
  });

  it("separates Battle Field islands to the end while preserving relative order", () => {
    const options = buildIslandSelectOptions(sampleIslands, {
      showAllyMarks: false,
      formatName: ja.format.islandName,
    });

    expect(options.map((o) => o.id)).toEqual([1, 2, 3, 91, 92]);
    expect(options.map((o) => o.isBattleField)).toEqual([
      false,
      false,
      false,
      true,
      true,
    ]);
    expect(options.map((o) => o.label)).toEqual([
      "アルファ島",
      "ベータ島",
      "ガンマ島",
      "(BF)激戦区島",
      "(BF)荒野島",
    ]);
  });

  it("prepends camp marks for aligned normal islands when allyFlg > 0, and never for BF islands", () => {
    const options = buildIslandSelectOptions(sampleIslands, {
      settings: { allyFlg: 1, gameMode: "normal" },
      formatName: ja.format.islandName,
    });

    expect(options.map((o) => o.id)).toEqual([1, 2, 3, 91, 92]);
    expect(options.map((o) => o.label)).toEqual([
      `${CAMP_MARKS[1]} アルファ島`,
      "ベータ島",
      `${CAMP_MARKS[3]} ガンマ島`,
      "(BF)激戦区島",
      "(BF)荒野島",
    ]);
  });

  it("disables camp marks in tournament modes even when allyFlg > 0", () => {
    expect(isAllyMarkEnabled({ allyFlg: 1, gameMode: "normal" })).toBe(true);
    expect(isAllyMarkEnabled({ allyFlg: 0, gameMode: "normal" })).toBe(false);
    expect(isAllyMarkEnabled({ allyFlg: 1, gameMode: "tournament" })).toBe(
      false,
    );
    expect(
      isAllyMarkEnabled({ allyFlg: 1, gameMode: "tournament_monster" }),
    ).toBe(false);

    const options = buildIslandSelectOptions(sampleIslands, {
      settings: { allyFlg: 1, gameMode: "tournament" },
      formatName: ja.format.islandName,
    });
    expect(options[0].label).toBe("アルファ島");
    expect(options[3].label).toBe("(BF)激戦区島");
  });

  it("supports allyMap fallback and custom suffix formatting", () => {
    const allyMap = new Map<number, number>([
      [1, 2],
      [91, 1],
    ]);
    const list = [
      { id: 91, name: "戦場" },
      { id: 1, name: "本島" },
    ];
    const options = buildIslandSelectOptions(list, {
      showAllyMarks: true,
      allyMap,
      formatName: ja.format.islandName,
      suffix: (isl) => ` (#${isl.id})`,
    });

    expect(options.map((o) => o.id)).toEqual([1, 91]);
    expect(options.map((o) => o.label)).toEqual([
      `${CAMP_MARKS[2]} 本島島 (#1)`,
      "(BF)戦場島 (#91)",
    ]);
    expect(
      formatIslandOptionLabel(
        { id: 2, name: "無所属" },
        { showAllyMarks: true, allyMap },
      ),
    ).toBe("無所属");
  });
});
