import { describe, expect, it } from "vitest";
import coms from "../../core/coms";
import { lands as Lands } from "../../core/lands";
import { ja } from "../../i18n";
import type { CommandItem, LandCell } from "./api";
import {
  applyAutoDeleteCommand,
  applyAutoWasteCommand,
  deleteCommand,
  filterCommandsByCategory,
  formatCellCommands,
  getCommandCategory,
  getShortcutKeyForCommand,
  insertCommand,
  makeEmptyCommand,
  moveCommandDown,
  moveCommandTo,
  moveCommandUp,
  overwriteCommand,
  QUANTITY_OPTIONS,
  SHORTCUT_KEY_TO_COMMAND_ID,
  updateCommandArg,
} from "./commandEditor";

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
  it("classifies and filters commands by category", () => {
    const all = Object.values(coms.coms);
    expect(getCommandCategory(coms.coms.prepare.id)).toBe("develop");
    expect(getCommandCategory(coms.coms.plant.id)).toBe("build");
    expect(getCommandCategory(coms.coms.missilePP.id)).toBe("attack");
    expect(getCommandCategory(coms.coms.donothing.id)).toBe("manage");
    expect(getCommandCategory(coms.coms.autoPrepare.id)).toBe("auto");

    expect(filterCommandsByCategory(all, "all")).toHaveLength(all.length);
    expect(filterCommandsByCategory(all, "develop").map((c) => c.id)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
    expect(filterCommandsByCategory(all, "attack").map((c) => c.id)).toEqual([
      31, 32, 33, 34, 35, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 65, 66, 67,
      68, 69, 70, 71,
    ]);
    expect(filterCommandsByCategory(all, "auto").map((c) => c.id)).toEqual([
      61, 62, 63,
    ]);
    expect(getShortcutKeyForCommand(coms.coms.prepare2.id)).toBe("Z");
    expect(getShortcutKeyForCommand(coms.coms.giveup.id)).toBeUndefined();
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

    // Same position boundaries: no-op
    expect(moveCommandTo(base, 1, 1).commands).toBe(base);
    expect(moveCommandTo(base, 1, 2).commands).toBe(base);

    // Move top down to end (insertIndex === length)
    const toEnd = moveCommandTo(base, 0, 4);
    expect(toEnd.commands.map((c) => c.kind)).toEqual([2, 3, 4, 1]);
    expect(toEnd.nextIndex).toBe(3);

    // Move index 3 up before index 1
    const toEarlier = moveCommandTo(base, 3, 1);
    expect(toEarlier.commands.map((c) => c.kind)).toEqual([1, 4, 2, 3]);
    expect(toEarlier.nextIndex).toBe(1);

    // Move index 0 down before index 3
    const toLater = moveCommandTo(base, 0, 3);
    expect(toLater.commands.map((c) => c.kind)).toEqual([2, 3, 1, 4]);
    expect(toLater.nextIndex).toBe(2);
  });

  it("updates command arg with 0..99 clamping", () => {
    const base = makeSlots([makeCmd(12, 1, 1, 0)]);
    expect(updateCommandArg(base, 0, 15).commands[0].arg).toBe(15);
    expect(updateCommandArg(base, 0, 150).commands[0].arg).toBe(99);
    expect(updateCommandArg(base, 0, -5).commands[0].arg).toBe(0);
  });

  it("expands auto waste commands and auto delete", () => {
    const size = 3;
    const grid: LandCell[][] = Array.from({ length: size }, () =>
      Array.from({ length: size }, () => ({ kind: Lands.Plains, value: 0 })),
    );
    grid[0][1] = { kind: Lands.Waste, value: 0 };
    grid[2][2] = { kind: Lands.Waste, value: 1 };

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
      makeCmd(coms.coms.missileNM.id, 3, 4, 1, 2), // >= 20 ignored on own map
    ]);
    const formatted = formatCellCommands(slots, coms.coms, 3, 4, ja);
    expect(formatted).toContain("[1]掘削(予算400億円)");
    expect(formatted).toContain("[2]農場整備(5回)");
    expect(formatted).not.toContain("ミサイル");
  });

  it("provides 0..49 and 50-step up to 950 quantity options and formats <50 build commands", () => {
    expect(QUANTITY_OPTIONS[0]).toBe(0);
    expect(QUANTITY_OPTIONS[49]).toBe(49);
    expect(QUANTITY_OPTIONS[50]).toBe(50);
    expect(QUANTITY_OPTIONS[QUANTITY_OPTIONS.length - 1]).toBe(950);
    expect(QUANTITY_OPTIONS).toHaveLength(69);

    const slots = makeSlots([makeCmd(coms.coms.bank.id, 5, 6, 0)]);
    const formatted = formatCellCommands(slots, coms.coms, 5, 6, ja);
    expect(formatted).toContain("[1]銀行建設");
  });

  it("includes Phase 6 P and Y shortcut key mappings", () => {
    expect(SHORTCUT_KEY_TO_COMMAND_ID.P).toBe(43);
    expect(SHORTCUT_KEY_TO_COMMAND_ID.Y).toBe(1);
  });
});
