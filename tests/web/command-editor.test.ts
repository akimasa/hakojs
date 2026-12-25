import { describe, expect, it } from "vitest";
import coms from "../../src/core/coms";
import { lands as Lands } from "../../src/core/lands";
import { ja } from "../../src/i18n";
import {
  formatPopupCommandsText,
  formatPopupTitle,
} from "../../src/web/components/CommandPopupMenu";
import type { CommandItem, LandCell } from "../../src/web/lib/api";
import {
  applyAutoCutCommand,
  applyAutoDeleteCommand,
  applyAutoWasteCommand,
  COMMAND_USAGE_HINTS,
  deleteCommand,
  filterCommandsByCategory,
  formatCellCommands,
  getAutoCommandOptions,
  getCommandCategory,
  getCommandUsageHint,
  getShortcutKeyForCommand,
  insertCommand,
  isMissileCommand,
  makeEmptyCommand,
  moveCommandDown,
  moveCommandTo,
  moveCommandUp,
  overwriteCommand,
  POPUP_QHAKO_ATTACK_IDS,
  POPUP_QHAKO_BUILD_IDS,
  POPUP_QHAKO_DEVELOP_IDS,
  POPUP_QHAKO_MISSILE_IDS,
  QUANTITY_OPTIONS,
  resolveShortcutCommandId,
  SHORTCUT_KEY_TO_COMMAND_ID,
  updateCommandArg,
} from "../../src/web/lib/commandEditor";

function makeCmd(kind: number, x = 0, y = 0, arg = 0, target = 0): CommandItem {
  return { kind, x, y, arg, target };
}

function makeSlots(items: CommandItem[], size = 5): CommandItem[] {
  const result = [...items];
  while (result.length < size) {
    result.push(makeEmptyCommand(coms.coms.donothing.id));
  }
  return result.slice(0, size);
}

describe("commandEditor", () => {
  it("classifies and filters commands across qhako 8 categories + auto", () => {
    const all = Object.values(coms.coms);
    expect(getCommandCategory(coms.coms.prepare.id)).toBe("develop");
    // Perl init-game.cgi:780-790: 植林(11)は「開発,0,17」
    expect(getCommandCategory(coms.coms.plant.id)).toBe("develop");
    expect(getCommandCategory(coms.coms.dokan.id)).toBe("build");
    expect(getCommandCategory(coms.coms.missilePP.id)).toBe("missile");
    expect(getCommandCategory(coms.coms.missileNCM.id)).toBe("missile");
    expect(getCommandCategory(coms.coms.sendmonster.id)).toBe("attack");
    expect(getCommandCategory(coms.coms.colonyDrop.id)).toBe("attack");
    expect(getCommandCategory(coms.coms.donothing.id)).toBe("manage");
    expect(getCommandCategory(coms.coms.monsEgg.id)).toBe("monster");
    expect(getCommandCategory(coms.coms.spaceLaunch.id)).toBe("space");
    expect(getCommandCategory(coms.coms.oceanMissileNM.id)).toBe("ocean");
    expect(getCommandCategory(coms.coms.autoPrepare.id)).toBe("auto");
    expect(getCommandCategory(coms.coms.autoCut.id)).toBe("auto");

    expect(filterCommandsByCategory(all, "all")).toHaveLength(all.length);
    expect(filterCommandsByCategory(all, "develop").map((c) => c.id)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 20, 21,
    ]);
    expect(filterCommandsByCategory(all, "missile").map((c) => c.id)).toEqual([
      31, 32, 33, 34, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59,
    ]);
    expect(filterCommandsByCategory(all, "auto").map((c) => c.id)).toEqual([
      61, 62, 63, 64,
    ]);
    expect(isMissileCommand(coms.coms.missileNCM.id)).toBe(true);
    expect(isMissileCommand(coms.coms.oceanMissilePP.id)).toBe(true);
    expect(isMissileCommand(coms.coms.sendmonster.id)).toBe(false);
    expect(getShortcutKeyForCommand(coms.coms.prepare2.id)).toBe("Z");
    expect(getShortcutKeyForCommand(coms.coms.giveup.id)).toBeUndefined();
  });

  it("includes qhako commands in popup lists", () => {
    expect(POPUP_QHAKO_DEVELOP_IDS).toContain(coms.coms.reclaim2.id);
    expect(POPUP_QHAKO_BUILD_IDS).toContain(coms.coms.shipBuild.id);
    expect(POPUP_QHAKO_DEVELOP_IDS).toContain(coms.coms.bank.id);
    expect(POPUP_QHAKO_BUILD_IDS).toContain(coms.coms.dokan.id);
    expect(POPUP_QHAKO_MISSILE_IDS).toContain(coms.coms.missileSPP.id);
    expect(POPUP_QHAKO_ATTACK_IDS).toContain(coms.coms.colonyDrop.id);
  });

  it("inserts and overwrites commands while advancing nextIndex", () => {
    const base = makeSlots([
      makeCmd(1, 1, 1),
      makeCmd(2, 2, 2),
      makeCmd(3, 3, 3),
    ]);
    const inserted = insertCommand(base, 1, makeCmd(11, 4, 5));
    expect(inserted.commands.map((c) => c.kind)).toEqual([1, 11, 2, 3, 41]);
    expect(inserted.nextIndex).toBe(2);

    const overwritten = overwriteCommand(
      inserted.commands,
      4,
      makeCmd(12, 6, 7),
    );
    expect(overwritten.commands.map((c) => c.kind)).toEqual([1, 11, 2, 3, 12]);
    expect(overwritten.nextIndex).toBe(4);
  });

  it("deletes command and appends donothing filler", () => {
    const base = makeSlots([
      makeCmd(1, 1, 1),
      makeCmd(2, 2, 2),
      makeCmd(3, 3, 3),
    ]);
    const deleted = deleteCommand(base, 1, coms.coms.donothing.id);
    expect(deleted.commands.map((c) => c.kind)).toEqual([1, 3, 41, 41, 41]);
    expect(deleted.nextIndex).toBe(1);
  });

  it("moves commands up and down within bounds", () => {
    const base = makeSlots([
      makeCmd(1, 1, 1),
      makeCmd(2, 2, 2),
      makeCmd(3, 3, 3),
    ]);

    const upAtTop = moveCommandUp(base, 0);
    expect(upAtTop.commands).toBe(base);
    expect(upAtTop.nextIndex).toBe(0);

    const movedUp = moveCommandUp(base, 2);
    expect(movedUp.commands.map((c) => c.kind)).toEqual([1, 3, 2, 41, 41]);
    expect(movedUp.nextIndex).toBe(1);

    const downAtBottom = moveCommandDown(base, 4);
    expect(downAtBottom.commands).toBe(base);
    expect(downAtBottom.nextIndex).toBe(4);

    const movedDown = moveCommandDown(base, 0);
    expect(movedDown.commands.map((c) => c.kind)).toEqual([2, 1, 3, 41, 41]);
    expect(movedDown.nextIndex).toBe(1);
  });

  it("moves command to arbitrary insertion boundary including no-op boundaries", () => {
    const base = makeSlots([makeCmd(1), makeCmd(2), makeCmd(3), makeCmd(4)], 4);

    expect(moveCommandTo(base, 1, 1).commands).toBe(base);
    expect(moveCommandTo(base, 1, 2).commands).toBe(base);

    const toEnd = moveCommandTo(base, 0, 4);
    expect(toEnd.commands.map((c) => c.kind)).toEqual([2, 3, 4, 1]);
    expect(toEnd.nextIndex).toBe(3);

    const toEarlier = moveCommandTo(base, 3, 1);
    expect(toEarlier.commands.map((c) => c.kind)).toEqual([1, 4, 2, 3]);
    expect(toEarlier.nextIndex).toBe(1);

    const toLater = moveCommandTo(base, 0, 3);
    expect(toLater.commands.map((c) => c.kind)).toEqual([2, 3, 1, 4]);
    expect(toLater.nextIndex).toBe(2);
  });

  it("updates command arg with 0..950 clamping", () => {
    const base = makeSlots([makeCmd(12, 1, 1, 0)]);
    expect(updateCommandArg(base, 0, 15).commands[0].arg).toBe(15);
    expect(updateCommandArg(base, 0, 500).commands[0].arg).toBe(500);
    expect(updateCommandArg(base, 0, 1200).commands[0].arg).toBe(950);
    expect(updateCommandArg(base, 0, -5).commands[0].arg).toBe(0);
  });

  it("expands auto waste, auto cut, and auto delete commands", () => {
    const size = 3;
    const grid: LandCell[][] = Array.from({ length: size }, () =>
      Array.from({ length: size }, () => ({ kind: Lands.Plains, value: 0 })),
    );
    grid[0][1] = { kind: Lands.Waste, value: 0 };
    grid[2][2] = { kind: Lands.Waste, value: 1 };
    grid[1][0] = { kind: Lands.Forest, value: 100 };

    const base = makeSlots([makeCmd(11, 0, 0)], 4);
    const expanded = applyAutoWasteCommand(
      base,
      1,
      grid,
      size,
      coms.coms.prepare2.id,
      () => 0.5,
    );
    expect(expanded.commands[0].kind).toBe(11);
    expect(expanded.commands[1].kind).toBe(coms.coms.prepare2.id);
    expect(expanded.commands[2].kind).toBe(coms.coms.prepare2.id);
    expect(expanded.commands[3].kind).toBe(coms.coms.donothing.id);

    const autoCut = applyAutoCutCommand(
      base,
      1,
      grid,
      size,
      coms.coms.selltree.id,
      () => 0.5,
    );
    expect(autoCut.commands[1].kind).toBe(coms.coms.selltree.id);
    expect(autoCut.commands[1].x).toBe(1);
    expect(autoCut.commands[1].y).toBe(0);

    const cleared = applyAutoDeleteCommand(
      expanded.commands,
      1,
      coms.coms.donothing.id,
    );
    expect(cleared.commands.map((c) => c.kind)).toEqual([11, 41, 41, 41]);
  });

  it("formats cell commands with budget and repeat count details", () => {
    const slots = makeSlots([
      makeCmd(coms.coms.destroy.id, 3, 4, 2),
      makeCmd(coms.coms.farm.id, 3, 4, 5),
      makeCmd(coms.coms.missileNM.id, 3, 4, 1, 2),
    ]);
    const formatted = formatCellCommands(slots, coms.coms, 3, 4, ja);
    expect(formatted).toContain("[1]掘削(予算400億円)");
    expect(formatted).toContain("[2]農場整備(5回)");
    expect(formatted).not.toContain("ミサイル");
  });

  it("provides 0..49 and 50-step up to 950 quantity options and formats qhako build commands", () => {
    expect(QUANTITY_OPTIONS[0]).toBe(0);
    expect(QUANTITY_OPTIONS[49]).toBe(49);
    expect(QUANTITY_OPTIONS[50]).toBe(50);
    expect(QUANTITY_OPTIONS[QUANTITY_OPTIONS.length - 1]).toBe(950);
    expect(QUANTITY_OPTIONS).toHaveLength(69);

    const slots = makeSlots([
      makeCmd(coms.coms.bank.id, 5, 6, 0),
      makeCmd(coms.coms.dokan.id, 5, 6, 0),
    ]);
    const formatted = formatCellCommands(slots, coms.coms, 5, 6, ja);
    expect(formatted).toContain("[1]銀行投資");
    expect(formatted).toContain("[2]土管(地下)建設");
  });

  it("targets only lv <= 1 forests when applyAutoCutCommand receives arg 0 (w4_05)", () => {
    const size = 3;
    const grid: LandCell[][] = Array.from({ length: size }, () =>
      Array.from({ length: size }, () => ({ kind: Lands.Plains, value: 0 })),
    );
    grid[0][0] = { kind: Lands.Forest, value: 0 };
    grid[0][1] = { kind: Lands.Forest, value: 1 };
    grid[1][0] = { kind: Lands.Forest, value: 2 };
    grid[1][1] = { kind: Lands.Forest, value: 5 };

    const base = makeSlots([], 6);
    const cut0 = applyAutoCutCommand(
      base,
      0,
      grid,
      size,
      coms.coms.selltree.id,
      () => 0.5,
      0,
    );
    const targeted0 = cut0.commands.filter(
      (c) => c.kind === coms.coms.selltree.id,
    );
    expect(targeted0).toHaveLength(2);
    expect(targeted0).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ x: 0, y: 0 }),
        expect.objectContaining({ x: 0, y: 1 }),
      ]),
    );
    expect(targeted0.some((c) => c.x === 1 && c.y === 0)).toBe(false);
    expect(targeted0.some((c) => c.x === 1 && c.y === 1)).toBe(false);

    const cut2 = applyAutoCutCommand(
      base,
      0,
      grid,
      size,
      coms.coms.selltree.id,
      () => 0.5,
      2,
    );
    const targeted2 = cut2.commands.filter(
      (c) => c.kind === coms.coms.selltree.id,
    );
    expect(targeted2).toHaveLength(3);
    expect(targeted2.some((c) => c.x === 1 && c.y === 1)).toBe(false);
  });

  it("includes Phase 6 P and Y shortcut key mappings", () => {
    expect(SHORTCUT_KEY_TO_COMMAND_ID.P).toBe(20);
    expect(SHORTCUT_KEY_TO_COMMAND_ID.Y).toBe(57);
  });
});

describe("qhako spacePioneer(143) & surrender(144) categorization", () => {
  it("classifies spacePioneer(143) as space and surrender(144) as manage with hints", () => {
    expect(getCommandCategory(143)).toBe("space");
    expect(getCommandCategory(144)).toBe("manage");
    expect(getCommandUsageHint(143, true)).toContain("宇宙マップ");
    expect(getCommandUsageHint(144, true)).toContain("降伏");
  });

  it("uses 1-unit hint for resource sell/aid (101..106), excludes foreign shipOrder(81) in formatCellCommands, and guards Shift/classic shortcuts", () => {
    for (const id of [101, 102, 103, 104, 105, 106]) {
      expect(getCommandUsageHint(id, true)).toContain("1単位");
      expect(getCommandUsageHint(id, false)).toContain("x1");
    }

    // shipOrder(81): 他島宛て (target=2 !== selfIslandId=1) は自島マッププレビューに表示しない
    const slots = makeSlots([makeCmd(81, 3, 4, 4, 2), makeCmd(81, 3, 4, 2, 1)]);
    const formatted = formatCellCommands(slots, coms.coms, 3, 4, ja, 1);
    expect(formatted).not.toContain("[1]");
    expect(formatted).toContain("[2]");

    // Shift ガードおよび classic ルールセットでの P(20) / Y(57) ガード
    expect(resolveShortcutCommandId("z", true, "qhako", coms.coms)).toBeNull();
    expect(
      resolveShortcutCommandId("p", false, "classic", coms.coms),
    ).toBeNull();
    expect(
      resolveShortcutCommandId("y", false, "classic", coms.coms),
    ).toBeNull();
    expect(resolveShortcutCommandId("z", false, "classic", coms.coms)).toBe(2);
    expect(resolveShortcutCommandId("p", false, "qhako", coms.coms)).toBe(20);
    expect(resolveShortcutCommandId("y", false, "qhako", coms.coms)).toBe(57);
  });
});

describe("present command arg clamping (hako-js.cgi L561-593)", () => {
  it("clamps present(20) and presentAid(98) arg >= 11 to 11 in updateCommandArg and formatCellCommands", () => {
    const slots = makeSlots([
      makeCmd(20, 2, 3, 10),
      makeCmd(20, 2, 3, 11),
      makeCmd(20, 2, 3, 12),
      makeCmd(98, 0, 0, 99, 2),
    ]);

    expect(updateCommandArg(slots, 0, 10).commands[0].arg).toBe(10);
    expect(updateCommandArg(slots, 0, 11).commands[0].arg).toBe(11);
    expect(updateCommandArg(slots, 0, 12).commands[0].arg).toBe(11);
    expect(updateCommandArg(slots, 3, 50).commands[3].arg).toBe(11);
    expect(updateCommandArg(slots, 3, -3).commands[3].arg).toBe(0);

    const formatted = formatCellCommands(slots, coms.coms, 2, 3, ja);
    expect(formatted).toContain("[1]プレゼント建設(怪獣記念碑)");
    expect(formatted).toContain("[2]プレゼント建設(災害の碑)");
    expect(formatted).toContain("[3]プレゼント建設(災害の碑)");
  });
});

describe("shipbuild (80) arg=0 formatting (hako-js.cgi L637-639)", () => {
  it("includes (0) in formatCellCommands when shipbuild has arg === 0", () => {
    const slots = makeSlots([makeCmd(80, 4, 5, 0), makeCmd(80, 4, 5, 2)]);
    const formatted = formatCellCommands(slots, coms.coms, 4, 5, ja);
    expect(formatted).toContain("[1]造船(0)");
    expect(formatted).toContain("[2]造船(2)");
  });
});

describe("auto command UI options (Perl hako-js.cgi:1369)", () => {
  it("excludes autoCut ($HcomAutoSellTree) from getAutoCommandOptions and UI category filter", () => {
    const autoOptions = getAutoCommandOptions(coms.coms);
    expect(autoOptions.map((c) => c.id)).toEqual([
      coms.coms.autoPrepare.id,
      coms.coms.autoPrepare2.id,
      coms.coms.autoDelete.id,
    ]);
    expect(autoOptions.some((c) => c.id === coms.coms.autoCut.id)).toBe(false);

    const all = Object.values(coms.coms);
    const filteredAuto = filterCommandsByCategory(all, "auto", {
      excludeAutoCut: true,
    });
    expect(filteredAuto.map((c) => c.id)).toEqual([
      coms.coms.autoPrepare.id,
      coms.coms.autoPrepare2.id,
      coms.coms.autoDelete.id,
    ]);
    expect(filteredAuto.some((c) => c.id === coms.coms.autoCut.id)).toBe(false);
  });
});

describe("CommandPopupMenu header formatting", () => {
  it("formats coordinate with terrain label like map status", () => {
    expect(
      formatPopupTitle({ x: 3, y: 5 }, undefined, "都市(5000人)", "開発"),
    ).toBe("(3, 5) 都市(5000人)");
    expect(
      formatPopupTitle(
        { x: 2, y: 4 },
        { tx: 1, ty: 2 },
        "地下都市(12000人)",
        "地下建設",
      ),
    ).toBe("(2, 4) → (1, 2) 地下都市(12000人)");
    expect(formatPopupTitle({ x: 3, y: 5 }, undefined, "", "開発")).toBe(
      "(3, 5)",
    );
    expect(formatPopupTitle(undefined, undefined, "平地", "開発")).toBe("開発");
  });

  it("displays short commands as-is and truncates overly long command lists cleanly", () => {
    expect(formatPopupCommandsText(undefined)).toBeNull();
    expect(formatPopupCommandsText("   ")).toBeNull();
    expect(formatPopupCommandsText("[1]整地 [2]農場整備(5回)")).toBe(
      "[1]整地 [2]農場整備(5回)",
    );

    const longCommands =
      "[1]整地 [2]農場整備(5回) [3]工場建設 [4]ミサイル基地建設 [5]防衛施設建設 [6]植林";
    const truncated = formatPopupCommandsText(longCommands, 44);
    expect(truncated).toBe(
      "[1]整地 [2]農場整備(5回) [3]工場建設 [4]ミサイル基地建設…",
    );
    expect(truncated?.length).toBeLessThanOrEqual(44);

    const singleLongToken = `[1]${"あ".repeat(60)}`;
    const truncatedSingle = formatPopupCommandsText(singleLongToken, 20);
    expect(truncatedSingle).toHaveLength(20);
    expect(truncatedSingle?.endsWith("…")).toBe(true);
  });
});

describe("Perl $HcomMsg command usage hints coverage", () => {
  it("provides dedicated ja/en explanations for every command in coms.ts", () => {
    for (const def of Object.values(coms.coms)) {
      const entry = COMMAND_USAGE_HINTS[def.id];
      expect(entry, `missing hint for #${def.id} (${def.name})`).toBeDefined();
      expect(entry.ja.trim().length).toBeGreaterThan(0);
      expect(entry.en.trim().length).toBeGreaterThan(0);
      expect(getCommandUsageHint(def.id, true)).toBe(entry.ja);
      expect(getCommandUsageHint(def.id, false)).toBe(entry.en);
    }

    expect(getCommandUsageHint(coms.coms.prepare.id, true)).toBe(
      "荒地、建物系を平地にします。(海底系は海)",
    );
    expect(getCommandUsageHint(coms.coms.prepare2.id, true)).toBe(
      "ターン消費なしの整地、たくさんやるほど地震の確率が上昇",
    );
    expect(getCommandUsageHint(coms.coms.dbase.id, true)).toContain(
      "周囲２マスのミサイルを防ぐ",
    );
    expect(getCommandUsageHint(coms.coms.missileSPP.id, true)).toBe(
      "誤差１、中心２倍",
    );
    expect(getCommandUsageHint(coms.coms.autoPrepare.id, true)).toBe(
      "今ある荒地にすべて整地をセット",
    );
  });
});
