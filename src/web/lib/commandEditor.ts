import type { CommandDef } from "../../core/coms";
import { lands as Lands } from "../../core/lands";
import type { LocaleBundle } from "../../i18n";
import type { CommandDefMap, CommandItem, LandCell } from "./api";

export type CommandCategory =
  | "all"
  | "develop"
  | "build"
  | "attack"
  | "manage"
  | "auto";

export interface CommandEditResult {
  commands: CommandItem[];
  nextIndex: number;
}

export const QUANTITY_OPTIONS: readonly number[] = [
  ...Array.from({ length: 50 }, (_, i) => i),
  ...Array.from({ length: 19 }, (_, i) => (i + 1) * 50),
];

export const POPUP_DEVELOP_IDS = [1, 2, 3, 4, 5] as const;
export const POPUP_BUILD_IDS = [11, 12, 13, 14, 15, 16, 17, 18, 19] as const;
export const POPUP_ATTACK_IDS = [31, 32, 33, 34, 35] as const;

export const SHORTCUT_KEY_TO_COMMAND_ID: Readonly<Record<string, number>> = {
  Z: 2, // 地ならし
  E: 1, // 整地
  U: 3, // 埋め立て
  K: 4, // 掘削
  S: 11, // 植林
  N: 12, // 農場整備
  F: 13, // 工場建設
  B: 15, // ミサイル基地建設
  D: 16, // 防衛施設建設
  M: 32, // PPミサイル発射
  A: 45, // 誘致活動
  P: 43, // 資金援助
  Y: 1, // 整地/予備
};

const COMMAND_ID_TO_SHORTCUT_KEY: Record<number, string> = Object.fromEntries(
  Object.entries(SHORTCUT_KEY_TO_COMMAND_ID).map(([key, id]) => [id, key]),
);

export function getShortcutKeyForCommand(cmdId: number): string | undefined {
  return COMMAND_ID_TO_SHORTCUT_KEY[cmdId];
}

export function getCommandCategory(
  cmdId: number,
): Exclude<CommandCategory, "all"> {
  if (cmdId >= 1 && cmdId <= 10) return "develop";
  if (
    (cmdId >= 11 && cmdId <= 30) ||
    (cmdId >= 36 && cmdId <= 40) ||
    (cmdId >= 47 && cmdId <= 49) ||
    cmdId === 80
  )
    return "build";
  if (
    (cmdId >= 31 && cmdId <= 35) ||
    (cmdId >= 50 && cmdId <= 59) ||
    (cmdId >= 65 && cmdId <= 71)
  )
    return "attack";
  if (cmdId >= 61 && cmdId <= 63) return "auto";
  return "manage";
}

export function filterCommandsByCategory(
  commands: CommandDef[],
  category: CommandCategory,
): CommandDef[] {
  if (category === "all") return commands;
  return commands.filter((cmd) => getCommandCategory(cmd.id) === category);
}

function clampSlotIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return Math.max(0, Math.min(index, length - 1));
}

export function makeEmptyCommand(donothingId: number): CommandItem {
  return {
    kind: donothingId,
    target: 0,
    x: 0,
    y: 0,
    arg: 0,
  };
}

export function insertCommand(
  commands: CommandItem[],
  index: number,
  nextCmd: CommandItem,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);
  const head = commands.slice(0, idx);
  const tail = commands.slice(idx, commands.length - 1);
  return {
    commands: [...head, nextCmd, ...tail],
    nextIndex: Math.min(idx + 1, commands.length - 1),
  };
}

export function overwriteCommand(
  commands: CommandItem[],
  index: number,
  nextCmd: CommandItem,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);
  const updated = commands.map((cmd, i) => (i === idx ? nextCmd : cmd));
  return {
    commands: updated,
    nextIndex: Math.min(idx + 1, commands.length - 1),
  };
}

export function deleteCommand(
  commands: CommandItem[],
  index: number,
  donothingId: number,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);
  const head = commands.slice(0, idx);
  const tail = commands.slice(idx + 1);
  return {
    commands: [...head, ...tail, makeEmptyCommand(donothingId)],
    nextIndex: idx,
  };
}

export function moveCommandUp(
  commands: CommandItem[],
  index: number,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);
  if (idx <= 0) {
    return { commands, nextIndex: idx };
  }
  const updated = [...commands];
  const prev = updated[idx - 1];
  updated[idx - 1] = updated[idx];
  updated[idx] = prev;
  return {
    commands: updated,
    nextIndex: idx - 1,
  };
}

export function moveCommandDown(
  commands: CommandItem[],
  index: number,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);
  if (idx >= commands.length - 1) {
    return { commands, nextIndex: idx };
  }
  const updated = [...commands];
  const next = updated[idx + 1];
  updated[idx + 1] = updated[idx];
  updated[idx] = next;
  return {
    commands: updated,
    nextIndex: idx + 1,
  };
}

export function moveCommandTo(
  commands: CommandItem[],
  fromIndex: number,
  targetInsertIndex: number,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const from = clampSlotIndex(fromIndex, commands.length);
  const boundedTarget = Math.max(
    0,
    Math.min(targetInsertIndex, commands.length),
  );

  if (boundedTarget === from || boundedTarget === from + 1) {
    return { commands, nextIndex: from };
  }

  const updated = [...commands];
  const [moved] = updated.splice(from, 1);
  const insertAt = boundedTarget > from ? boundedTarget - 1 : boundedTarget;
  updated.splice(insertAt, 0, moved);
  return {
    commands: updated,
    nextIndex: insertAt,
  };
}

export function updateCommandArg(
  commands: CommandItem[],
  index: number,
  arg: number,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);
  const clampedArg = Math.max(0, Math.min(Math.floor(arg), 99));
  const updated = commands.map((cmd, i) =>
    i === idx ? { ...cmd, arg: clampedArg } : cmd,
  );
  return {
    commands: updated,
    nextIndex: idx,
  };
}

export function applyAutoWasteCommand(
  commands: CommandItem[],
  index: number,
  lands: LandCell[][],
  islandSize: number,
  targetKind: number,
  random: () => number = Math.random,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);

  const wastePoints: Array<{ x: number; y: number }> = [];
  for (let px = 0; px < islandSize; px++) {
    for (let py = 0; py < islandSize; py++) {
      if (lands[px]?.[py]?.kind === Lands.Waste) {
        wastePoints.push({ x: px, y: py });
      }
    }
  }

  for (let i = wastePoints.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = wastePoints[i];
    wastePoints[i] = wastePoints[j];
    wastePoints[j] = tmp;
  }

  const generated: CommandItem[] = wastePoints.map((pt) => ({
    kind: targetKind,
    target: 0,
    x: pt.x,
    y: pt.y,
    arg: 0,
  }));

  const head = commands.slice(0, idx);
  const tail = commands.slice(idx);
  const updated = [...head, ...generated, ...tail].slice(0, commands.length);

  return {
    commands: updated,
    nextIndex: idx,
  };
}

export function applyAutoDeleteCommand(
  commands: CommandItem[],
  index: number,
  donothingId: number,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);
  const head = commands.slice(0, idx);
  const clearedCount = commands.length - idx;
  const fillers: CommandItem[] = Array.from({ length: clearedCount }, () =>
    makeEmptyCommand(donothingId),
  );
  return {
    commands: [...head, ...fillers],
    nextIndex: idx,
  };
}

export function formatCellCommands(
  commands: CommandItem[] | undefined,
  commandsMap: CommandDefMap | null | undefined,
  x: number,
  y: number,
  locale: LocaleBundle,
): string {
  if (!commands || !commandsMap) return "";
  const defs = Object.values(commandsMap);
  const parts: string[] = [];

  commands.forEach((cmd, idx) => {
    if (cmd.x !== x || cmd.y !== y || cmd.kind >= 50) return;
    if (cmd.kind >= 31 && cmd.kind <= 35) return;
    if (cmd.kind >= 41 && cmd.kind <= 46) return;
    const def = defs.find((item) => item.id === cmd.kind);
    if (!def) return;
    const cmdName = locale.commands[def.id] ?? def.name;
    let detail = "";
    if (cmd.kind === commandsMap.destroy.id && cmd.arg > 0) {
      detail = `(${locale.format.budget(cmd.arg * def.cost)})`;
    } else if (
      (cmd.kind === commandsMap.farm.id ||
        cmd.kind === commandsMap.factory.id ||
        cmd.kind === commandsMap.mountain.id) &&
      cmd.arg > 0
    ) {
      detail = `(${locale.format.repeatCount(cmd.arg)})`;
    }
    parts.push(`[${idx + 1}]${cmdName}${detail}`);
  });

  return parts.join(" ");
}
