import { type ErrorCode, formatError } from "../i18n";
import coms from "./coms";
import type Hakojima from "./Hakojima";
import { estimateIsland, makeNewLand } from "./hex";
import * as Island from "./Island";
import * as lib from "./lib";
import { authIsland, getIsland, pushHistoryEvent } from "./queries";
import settings from "./settings";

export interface NewIslandArg {
  name: string;
  password: string;
  password2: string;
}

export interface ChangeIslandArg {
  id: number;
  name: string;
  oldPassword: string;
  password: string;
  password2: string;
}

export interface PostBbsArg {
  mode: "tourist" | "owner";
  name: string;
  message: string;
  password?: string;
}

export interface DeleteBbsArg {
  index: number;
  password: string;
}

export type CreateIslandResult =
  | { ok: true; id: number }
  | { ok: false; errCode: ErrorCode; err: string };

export type ActionError = { errCode: ErrorCode; err: string };

function actionErr(errCode: ErrorCode): ActionError {
  return { errCode, err: formatError(errCode) };
}

const FORBIDDEN_NAME_REGEX = /[,?()<>$]|^無人$/;

function defaultRandom(i: number): number {
  return Math.floor(Math.random() * i);
}

export async function createNewIsland(
  hako: Hakojima,
  arg: NewIslandArg,
  random: (i: number) => number = defaultRandom,
): Promise<CreateIslandResult> {
  if (hako.islands.length >= settings.maxIsland) {
    return { ok: false, ...actionErr("ISLAND_FULL") };
  }
  if (arg.name === "" || arg.name === undefined) {
    return { ok: false, ...actionErr("ISLAND_NAME_REQUIRED") };
  }
  if (FORBIDDEN_NAME_REGEX.test(arg.name)) {
    return { ok: false, ...actionErr("ISLAND_NAME_INVALID") };
  }
  for (const i of hako.islands) {
    if (i.name === arg.name) {
      return { ok: false, ...actionErr("ISLAND_NAME_TAKEN") };
    }
  }
  if (arg.password === "" || arg.password === undefined) {
    return { ok: false, ...actionErr("PASSWORD_REQUIRED") };
  }
  if (arg.password !== arg.password2) {
    return { ok: false, ...actionErr("PASSWORD_MISMATCH") };
  }

  const encodedPassword = await lib.encodepass(arg.password);
  if (hako.islands.length >= settings.maxIsland) {
    return { ok: false, ...actionErr("ISLAND_FULL") };
  }
  for (const i of hako.islands) {
    if (i.name === arg.name) {
      return { ok: false, ...actionErr("ISLAND_NAME_TAKEN") };
    }
  }

  const island = new Island.Island();
  island.lands = makeNewLand(random);
  island.name = arg.name;
  island.id = hako.nextId++;
  island.score = 0;
  island.prize = "0,0,";
  island.absent = settings.giveupTurn - 3;
  island.comment = "";
  island.password = encodedPassword;
  island.money = settings.initialMoney;
  island.food = settings.initialFood;
  island.bbs = Array.from({ length: settings.lbbsMax }, () => "0>>");
  for (let i = 0; i < settings.commandMax; i++) {
    island.commands[i] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
  }

  hako.islands.push(island);
  estimateIsland(island);
  pushHistoryEvent(hako, {
    v: 1,
    kind: "history.discover",
    island: arg.name,
  });
  return { ok: true, id: island.id };
}

export async function updateIslandComment(
  hako: Hakojima,
  id: number,
  password: string,
  comment: string,
): Promise<{ ok: true } | ActionError> {
  const island = getIsland(hako, id);
  if (!island) {
    return actionErr("ISLAND_NOT_FOUND");
  }
  try {
    await authIsland(hako, id, password);
  } catch {
    return actionErr("PASSWORD_INVALID");
  }
  island.comment = comment.slice(0, 80);
  return { ok: true };
}

export async function changeIslandInfo(
  hako: Hakojima,
  arg: ChangeIslandArg,
): Promise<{ ok: true } | ActionError> {
  const island = getIsland(hako, arg.id);
  if (!island) {
    return actionErr("ISLAND_NOT_FOUND");
  }

  const isSpecial = arg.oldPassword === settings.specialPassword;
  if (isSpecial) {
    island.money = 9999;
    island.food = 9999;
  } else {
    try {
      await authIsland(hako, arg.id, arg.oldPassword);
    } catch {
      return actionErr("PASSWORD_INVALID");
    }
  }

  if (arg.password !== arg.password2) {
    return actionErr("PASSWORD_MISMATCH");
  }

  let changed = false;
  if (arg.name !== "") {
    if (FORBIDDEN_NAME_REGEX.test(arg.name)) {
      return actionErr("ISLAND_NAME_INVALID");
    }
    if (hako.islands.some((item) => item.name === arg.name)) {
      return actionErr("ISLAND_NAME_TAKEN");
    }
    if (island.money < settings.costChangeName) {
      return actionErr("INSUFFICIENT_MONEY");
    }
    if (!isSpecial) {
      island.money -= settings.costChangeName;
    }
    pushHistoryEvent(hako, {
      v: 1,
      kind: "history.rename",
      oldName: island.name,
      newName: arg.name,
    });
    island.name = arg.name;
    changed = true;
  }

  if (arg.password !== "") {
    island.password = await lib.encodepass(arg.password);
    changed = true;
  }

  if (!changed && !isSpecial) {
    return actionErr("CHANGE_EMPTY");
  }

  return { ok: true };
}

export async function postIslandBbs(
  hako: Hakojima,
  id: number,
  arg: PostBbsArg,
): Promise<{ ok: true; bbs: string[] } | ActionError> {
  const island = getIsland(hako, id);
  if (!island) {
    return actionErr("ISLAND_NOT_FOUND");
  }
  if (!arg.name.trim() || !arg.message.trim()) {
    return actionErr("BBS_EMPTY");
  }
  if (arg.mode === "owner") {
    try {
      await authIsland(hako, id, arg.password ?? "");
    } catch {
      return actionErr("PASSWORD_INVALID");
    }
  }

  const prefix = arg.mode === "owner" ? "1" : "0";
  const safeName = arg.name.replace(/>/g, "＞");
  island.bbs.unshift(
    `${prefix}>${hako.islandTurn}：${safeName}>${arg.message}`,
  );
  while (island.bbs.length < settings.lbbsMax) {
    island.bbs.push("0>>");
  }
  island.bbs = island.bbs.slice(0, settings.lbbsMax);
  return { ok: true, bbs: island.bbs };
}

export async function deleteIslandBbs(
  hako: Hakojima,
  id: number,
  arg: DeleteBbsArg,
): Promise<{ ok: true; bbs: string[] } | ActionError> {
  const island = getIsland(hako, id);
  if (!island) {
    return actionErr("ISLAND_NOT_FOUND");
  }
  try {
    await authIsland(hako, id, arg.password);
  } catch {
    return actionErr("PASSWORD_INVALID");
  }

  if (arg.index >= 0 && arg.index < island.bbs.length) {
    island.bbs.splice(arg.index, 1);
  }
  while (island.bbs.length < settings.lbbsMax) {
    island.bbs.push("0>>");
  }
  island.bbs = island.bbs.slice(0, settings.lbbsMax);
  return { ok: true, bbs: island.bbs };
}
