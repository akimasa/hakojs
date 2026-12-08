import type { CommandDef } from "../../core/coms";
import { lands as Lands } from "../../core/lands";
import type { LocaleBundle } from "../../i18n";
import type { CommandDefMap, CommandItem, LandCell } from "./api";

export type CommandCategory =
  | "all"
  | "develop"
  | "build"
  | "missile"
  | "attack"
  | "manage"
  | "monster"
  | "space"
  | "ocean"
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

// Perl hako-js.cgi:74-108 / init-game.cgi:782-840 準拠の開発・建設ポップアップ分類
export const POPUP_QHAKO_DEVELOP_IDS = [
  1, 2, 3, 6, 4, 7, 8, 5, 11, 9, 12, 13, 14, 40, 80, 81, 10,
] as const;

export const POPUP_QHAKO_BUILD_IDS = [
  49, 15, 16, 17, 18, 38, 48, 21, 29, 30, 22, 25, 28, 23, 24, 27, 36, 37, 47,
  85,
] as const;

// Perl hako-js.cgi:88: 海底農場 ($HcomSFarm = 30) の直後に区切り線 (<hr>)
export const POPUP_BUILD_DIVIDER_AFTER_ID = 30;

// Perl hako-map.cgi:38-42 ($Hbuycommand): 資源購入コマンド (鉱石/石油/兵器購入)
export const BUY_COMMAND_IDS = new Set<number>([107, 108, 109]);

export function isBuyCommand(cmdId: number): boolean {
  return BUY_COMMAND_IDS.has(cmdId);
}

export const POPUP_QHAKO_MISSILE_IDS = [
  31, 32, 33, 34, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59,
] as const;

export const POPUP_QHAKO_ATTACK_IDS = [35, 65, 66, 67, 68, 69, 70, 71] as const;

export const POPUP_SPACE_IDS = [
  120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131, 132, 133, 134,
  135, 136, 137, 138, 139, 143,
] as const;

export const POPUP_OCEAN_IDS = [140, 141, 142] as const;

export const MISSILE_COMMAND_IDS = new Set<number>([
  31, 32, 33, 34, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 127, 137, 138, 139,
  140, 141, 142,
]);

export function isMissileCommand(cmdId: number): boolean {
  return MISSILE_COMMAND_IDS.has(cmdId);
}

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
  P: 20, // プレゼント建設
  Y: 57, // 怪獣誘導弾発射
};

const COMMAND_ID_TO_SHORTCUT_KEY: Record<number, string> = Object.fromEntries(
  Object.entries(SHORTCUT_KEY_TO_COMMAND_ID).map(([key, id]) => [id, key]),
);

export function getShortcutKeyForCommand(cmdId: number): string | undefined {
  return COMMAND_ID_TO_SHORTCUT_KEY[cmdId];
}

const QHAKO_ONLY_SHORTCUT_IDS = new Set([20, 57]);

export function resolveShortcutCommandId(
  key: string,
  shiftKey: boolean,
  ruleset: string | undefined,
  commandsMap: CommandDefMap | null | undefined,
): number | null {
  if (shiftKey || !commandsMap) return null;
  const mappedId = SHORTCUT_KEY_TO_COMMAND_ID[key.toUpperCase()];
  if (mappedId === undefined) return null;
  if (ruleset === "classic" && QHAKO_ONLY_SHORTCUT_IDS.has(mappedId)) {
    return null;
  }
  const available = Object.values(commandsMap).some(
    (def) => def.id === mappedId,
  );
  return available ? mappedId : null;
}

export function getCommandCategory(
  cmdId: number,
): Exclude<CommandCategory, "all"> {
  if (cmdId >= 1 && cmdId <= 10) return "develop";
  if (
    (cmdId >= 11 && cmdId <= 30) ||
    (cmdId >= 36 && cmdId <= 40) ||
    (cmdId >= 47 && cmdId <= 49) ||
    cmdId === 80 ||
    cmdId === 85 ||
    cmdId === 86
  ) {
    return "build";
  }
  if ((cmdId >= 31 && cmdId <= 34) || (cmdId >= 50 && cmdId <= 59)) {
    return "missile";
  }
  if (
    cmdId === 35 ||
    (cmdId >= 65 && cmdId <= 71) ||
    (cmdId >= 81 && cmdId <= 83)
  ) {
    return "attack";
  }
  if (cmdId >= 61 && cmdId <= 64) return "auto";
  if (cmdId >= 110 && cmdId <= 117) return "monster";
  if ((cmdId >= 120 && cmdId <= 139) || cmdId === 143) return "space";
  if (cmdId >= 140 && cmdId <= 142) return "ocean";
  return "manage";
}

export const AUTO_CUT_COMMAND_ID = 64;

// Perl hako-js.cgi:1368-1380 準拠: 自動入力コマンド選択肢から autoCut ($HcomAutoSellTree) を除外
export function getAutoCommandOptions(
  commandsMap: CommandDefMap,
): CommandDef[] {
  return [
    commandsMap.autoPrepare,
    commandsMap.autoPrepare2,
    commandsMap.autoDelete,
  ];
}

export function filterCommandsByCategory(
  commands: CommandDef[],
  category: CommandCategory,
  options?: { disableBuyCommand?: boolean; excludeAutoCut?: boolean },
): CommandDef[] {
  const base = commands.filter((cmd) => {
    if (options?.disableBuyCommand && BUY_COMMAND_IDS.has(cmd.id)) return false;
    if (options?.excludeAutoCut && cmd.id === AUTO_CUT_COMMAND_ID) return false;
    return true;
  });
  if (category === "all") return base;
  return base.filter((cmd) => getCommandCategory(cmd.id) === category);
}

export function getCommandUsageHint(cmdId: number, isJa: boolean): string {
  if (isMissileCommand(cmdId)) {
    return isJa
      ? "目標の島と座標(x,y)を指定。数量=発射数(0で無制限)。"
      : "Set target island & (x,y). Qty = shots (0 = unlimited).";
  }
  if (cmdId === 20 || cmdId === 98) {
    return isJa
      ? "数量=プレゼント種別(0..11)。プレゼントポップアップから選ぶと簡単です。"
      : "Qty = present type (0..11). Use the Presents popup toggle for quick selection.";
  }
  if (cmdId === 36) {
    return isJa
      ? "座標1に転移装置を作成。目標の島・座標2で転移先を指定。"
      : "Build warp gate at Coord 1; set target island / Coord 2 for destination.";
  }
  if (cmdId === 80) {
    return isJa
      ? "海マスを指定して造船。数量で艦種を選択します。"
      : "Select a sea tile to build a ship. Qty selects the ship class.";
  }
  if (cmdId === 81) {
    return isJa
      ? "座標1の艦船へ指令変更。数量で指令種別(0:特殊〜4:攻撃)を指定。"
      : "Change ship orders at Coord 1. Qty selects order (0:Special..4:Attack).";
  }
  if (cmdId === 85) {
    return isJa
      ? "平地に地下入口(土管)を建設します。"
      : "Build an underground tunnel entrance on plains.";
  }
  if (cmdId === 86) {
    return isJa
      ? "座標1=土管位置、座標2=地下マス(0..2,0..2)、数量=施設種別(0..4)。"
      : "Coord 1 = tunnel, Coord 2 = underground cell (0..2), Qty = facility (0..4).";
  }
  if (cmdId === 70 || cmdId === 71) {
    return isJa
      ? "目標島の座標1の怪獣を数量(1..6方向)へ操作します。"
      : "Direct monster at Coord 1 on target island using Qty (1..6 direction).";
  }
  if (cmdId === 65) {
    return isJa
      ? "目標の島へコロニー落し。数量1,2でSSS防衛発動。"
      : "Colony drop on target island. Qty 1/2 activates SSS shield.";
  }
  if (cmdId >= 101 && cmdId <= 106) {
    return isJa
      ? "数量=取引量(1単位)。援助系は目標の島を指定します。"
      : "Qty = resource units (x1). Aid commands require a target island.";
  }
  if (cmdId >= 107 && cmdId <= 109) {
    return isJa
      ? "数量=購入数(0で1個)。鉱石2億 / 石油5億 / 兵器24億。"
      : "Qty = purchase units (0 = 1). Ore 2 / Oil 5 / Weapons 24 per unit.";
  }
  if (cmdId === 144) {
    return isJa
      ? "目標の島を指定して降伏します（賠償金を支払い占有を解除）。"
      : "Select a target island to surrender (pays reparations and clears occupation).";
  }
  if ((cmdId >= 120 && cmdId <= 139) || cmdId === 143) {
    return isJa
      ? "宇宙マップ(16×16)の座標を指定。目標捕捉の「宇宙」タブからも入力可能です。"
      : "Target coordinates on the 16x16 Space map (also available via Target Map > Space).";
  }
  if (cmdId >= 110 && cmdId <= 117) {
    return isJa
      ? "育成怪獣コマンド。遠征/譲渡系は目標の島を指定します。"
      : "Pet monster action. Expedition and gift actions use target island.";
  }
  if (cmdId === 12 || cmdId === 13 || cmdId === 14) {
    return isJa
      ? "座標(x,y)に建設・拡張。数量=連続実行回数(0で1回)。"
      : "Build/upgrade at (x,y). Qty = repeat count (0 = once).";
  }
  if (cmdId === 4) {
    return isJa
      ? "座標(x,y)を掘削。海で実行すると数量×コストの予算で油田調査。"
      : "Excavate at (x,y). On sea, Qty sets oil-drilling budget.";
  }
  return isJa
    ? "座標(x,y)を指定して実行します。"
    : "Specify coordinates (x,y) and insert into your plan queue.";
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
  const targetCmd = commands[idx];
  const maxArg =
    targetCmd && (targetCmd.kind === 20 || targetCmd.kind === 98) ? 11 : 950;
  const clampedArg = Math.max(0, Math.min(Math.floor(arg), maxArg));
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
      const cell = lands[px]?.[py];
      if (!cell) continue;
      // Perl hako-map.cgi:395-401: 迷彩いのら (monsterSpec[0] == 26) は荒地 (lv=0) に擬態するため自動整地対象に含める
      const isMeisaiInora =
        cell.kind === Lands.Monster && Math.floor(cell.value / 100) === 26;
      const effectiveKind = isMeisaiInora ? Lands.Waste : cell.kind;
      const effectiveValue = isMeisaiInora ? 0 : cell.value;
      // 温泉 (Waste, value >= 10) を保護し、荒地/着弾点 (value <= 1) のみ対象とする
      if (effectiveKind === Lands.Waste && effectiveValue <= 1) {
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

export function applyAutoCutCommand(
  commands: CommandItem[],
  index: number,
  lands: LandCell[][],
  islandSize: number,
  selltreeKind: number,
  random: () => number = Math.random,
  maxTreeUnits?: number,
): CommandEditResult {
  if (commands.length === 0) return { commands: [], nextIndex: 0 };
  const idx = clampSlotIndex(index, commands.length);

  // Perl hako-map.cgi:377-378, 403-405:
  // $Arg = $HcommandArg; $Arg = 1 if ($Arg == 0);
  // ($landKind == $HlandForest) && ($lv <= $Arg) — 数量はマス数ではなく木の本数(百本単位)の上限
  const treeLimit =
    maxTreeUnits === undefined
      ? Number.POSITIVE_INFINITY
      : maxTreeUnits <= 0
        ? 1
        : maxTreeUnits;

  const forestPoints: Array<{ x: number; y: number }> = [];
  for (let px = 0; px < islandSize; px++) {
    for (let py = 0; py < islandSize; py++) {
      const cell = lands[px]?.[py];
      if (cell && cell.kind === Lands.Forest && cell.value <= treeLimit) {
        forestPoints.push({ x: px, y: py });
      }
    }
  }

  for (let i = forestPoints.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const tmp = forestPoints[i];
    forestPoints[i] = forestPoints[j];
    forestPoints[j] = tmp;
  }

  const generated: CommandItem[] = forestPoints.map((pt) => ({
    kind: selltreeKind,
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
  selfIslandId?: number,
): string {
  if (!commands || !commandsMap) return "";
  const defs = Object.values(commandsMap);
  const parts: string[] = [];

  commands.forEach((cmd, idx) => {
    if (cmd.x !== x || cmd.y !== y) return;
    if (cmd.kind === commandsMap.prepare2.id && cmd.arg === 22) return;
    if (
      cmd.kind === 81 &&
      selfIslandId !== undefined &&
      cmd.target > 0 &&
      cmd.target !== selfIslandId
    ) {
      return;
    }
    const isSelfMapCommand =
      (cmd.kind >= 1 && cmd.kind <= 30) ||
      (cmd.kind >= 36 && cmd.kind <= 40) ||
      (cmd.kind >= 47 && cmd.kind <= 49) ||
      cmd.kind === 80 ||
      cmd.kind === 81 ||
      cmd.kind === 83 ||
      cmd.kind === 85 ||
      cmd.kind === 86;
    if (!isSelfMapCommand) return;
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
    } else if (cmd.kind === 20) {
      const presentIdx = Math.max(
        0,
        Math.min(locale.ui.loginPage.presentNames.length - 1, cmd.arg),
      );
      const pName = locale.ui.loginPage.presentNames[presentIdx];
      if (pName) detail = `(${pName})`;
    } else if (cmd.kind === 80) {
      detail = `(${cmd.arg})`;
    } else if (cmd.kind === 86) {
      const fName = locale.ui.loginPage.ugFacilityNames[cmd.arg];
      if (fName) detail = `(${fName})`;
    }
    parts.push(`[${idx + 1}]${cmdName}${detail}`);
  });

  return parts.join(" ");
}
