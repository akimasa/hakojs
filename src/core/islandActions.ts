import { type ErrorCode, formatError } from "../i18n";
import coms from "./coms";
import { applyWarModeToNewIsland } from "./gameMode";
import type Hakojima from "./Hakojima";
import { estimateIsland, makeNewLand } from "./hex";
import * as Island from "./Island";
import * as lib from "./lib";
import { authIsland, getIsland, pushHistoryEvent } from "./queries";
import settings, { isQhakoRuleset } from "./settings";
import { syncOceanMap } from "./turn/submaps";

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

const FORBIDDEN_NAME_REGEX_CLASSIC = /[,?()<>$]|^無人$/;
const FORBIDDEN_NAME_REGEX_QHAKO = /[,?()<>$\\]|^無人$|^匿名$/;

function isForbiddenIslandName(name: string): boolean {
  return isQhakoRuleset()
    ? FORBIDDEN_NAME_REGEX_QHAKO.test(name)
    : FORBIDDEN_NAME_REGEX_CLASSIC.test(name);
}

export function allocateIslandId(
  hako: Hakojima,
  isBattleField = false,
): number | null {
  if (!isQhakoRuleset()) {
    return hako.nextId++;
  }
  const usedIds = new Set<number>();
  for (const island of hako.islands) {
    usedIds.add(island.id);
  }
  for (const entry of hako.logData.getLog()) {
    if (entry.id > 0) usedIds.add(entry.id);
    if (entry.targetId > 0) usedIds.add(entry.targetId);
  }
  const startId = isBattleField ? 91 : 1;
  const endId = isBattleField ? 99 : 90;
  for (let id = startId; id <= endId; id++) {
    if (!usedIds.has(id)) {
      return id;
    }
  }
  return null;
}

function defaultRandom(i: number): number {
  return Math.floor(Math.random() * i);
}

// 島の新規作成
export async function createNewIsland(
  hako: Hakojima,
  arg: NewIslandArg,
  random: (i: number) => number = defaultRandom,
): Promise<CreateIslandResult> {
  // 島がいっぱいでないかチェック
  if (hako.islands.length >= settings.maxIsland) {
    return { ok: false, ...actionErr("ISLAND_FULL") };
  }
  // 名前があるかチェック
  if (arg.name === "" || arg.name === undefined) {
    return { ok: false, ...actionErr("ISLAND_NAME_REQUIRED") };
  }
  // 名前が正当かチェック
  if (isForbiddenIslandName(arg.name)) {
    return { ok: false, ...actionErr("ISLAND_NAME_INVALID") };
  }
  // 名前の重複チェック
  for (const i of hako.islands) {
    if (i.name === arg.name) {
      return { ok: false, ...actionErr("ISLAND_NAME_TAKEN") };
    }
  }
  // passwordの存在判定
  if (arg.password === "" || arg.password === undefined) {
    return { ok: false, ...actionErr("PASSWORD_REQUIRED") };
  }
  // 確認用パスワード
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

  const allocatedId = allocateIslandId(hako);
  if (allocatedId === null) {
    return { ok: false, ...actionErr("ISLAND_FULL") };
  }

  // 新しい島を作成し、地形と各種の値を設定
  const island = new Island.Island();
  island.lands = makeNewLand(random);
  island.name = arg.name;
  island.id = allocatedId;
  island.score = 0;
  island.prize = "0,0,";
  island.absent = settings.giveupTurn - 3;
  island.comment = "";
  island.password = encodedPassword;
  island.money = settings.initialMoney;
  island.food = settings.initialFood;
  island.startTurn = hako.islandTurn;
  island.turnsu = 0;
  island.evil = isQhakoRuleset() ? 1 : 0;
  applyWarModeToNewIsland(island);
  // 初期掲示板を作成
  island.bbs = Array.from({ length: settings.lbbsMax }, () => "0>>");
  // 初期コマンドを生成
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
  // 人口その他算出
  estimateIsland(island);
  if (isQhakoRuleset()) {
    syncOceanMap(hako);
  }
  // 発見ログ
  pushHistoryEvent(hako, {
    v: 1,
    kind: "history.discover",
    island: arg.name,
  });
  return { ok: true, id: island.id };
}

// Battle Field (ID 91..99) 作成
export function createBattleField(
  hako: Hakojima,
  name: string,
  random: (i: number) => number = defaultRandom,
): CreateIslandResult {
  const allocatedId = allocateIslandId(hako, true);
  if (allocatedId === null) {
    return { ok: false, ...actionErr("ISLAND_FULL") };
  }
  const island = new Island.Island();
  island.lands = makeNewLand(random);
  island.name = name;
  island.id = allocatedId;
  island.score = 0;
  island.prize = "0,0,";
  island.absent = 0;
  island.comment = "(Battle Field)";
  island.password = "";
  island.money = settings.initialMoney;
  island.food = settings.initialFood;
  island.startTurn = hako.islandTurn;
  island.evil = 200;
  island.isBattleField = true;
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
  return { ok: true, id: island.id };
}

// コメント更新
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
  // パスワードチェック
  try {
    await authIsland(hako, id, password);
  } catch {
    return actionErr("PASSWORD_INVALID");
  }
  // メッセージを更新
  island.comment = comment.slice(0, 80);
  return { ok: true };
}

// 情報変更（島名・パスワード）
export async function changeIslandInfo(
  hako: Hakojima,
  arg: ChangeIslandArg,
): Promise<{ ok: true } | ActionError> {
  const island = getIsland(hako, arg.id);
  if (!island) {
    return actionErr("ISLAND_NOT_FOUND");
  }

  // パスワードチェック
  const isSpecial = await lib.verifySpecialPassword(arg.oldPassword);
  if (isSpecial) {
    // 特殊パスワード
    island.money = settings.maxMoney;
    island.food = settings.maxFood;
  } else {
    try {
      await authIsland(hako, arg.id, arg.oldPassword);
    } catch {
      return actionErr("PASSWORD_INVALID");
    }
  }

  // 確認用パスワード
  if (arg.password !== arg.password2) {
    return actionErr("PASSWORD_MISMATCH");
  }

  let changed = false;
  if (arg.name !== "") {
    // 名前変更の場合
    // 名前が正当かチェック
    if (isForbiddenIslandName(arg.name)) {
      return actionErr("ISLAND_NAME_INVALID");
    }
    // 名前の重複チェック
    if (hako.islands.some((item) => item.name === arg.name)) {
      return actionErr("ISLAND_NAME_TAKEN");
    }
    // 金が足りない
    if (island.money < settings.costChangeName) {
      return actionErr("INSUFFICIENT_MONEY");
    }
    // 代金
    if (!isSpecial) {
      island.money -= settings.costChangeName;
    }
    // 名前を変更
    pushHistoryEvent(hako, {
      v: 1,
      kind: "history.rename",
      oldName: island.name,
      newName: arg.name,
    });
    island.name = arg.name;
    changed = true;
  }

  // password変更の場合
  if (arg.password !== "") {
    // パスワードを変更
    island.password = await lib.encodepass(arg.password);
    changed = true;
  }

  if (!changed && !isSpecial) {
    // どちらも変更されていない
    return actionErr("CHANGE_EMPTY");
  }

  return { ok: true };
}

// ローカル掲示板への記帳
export async function postIslandBbs(
  hako: Hakojima,
  id: number,
  arg: PostBbsArg,
): Promise<{ ok: true; bbs: string[] } | ActionError> {
  const island = getIsland(hako, id);
  if (!island) {
    return actionErr("ISLAND_NOT_FOUND");
  }
  // 名前かメッセージがない場合
  if (!arg.name.trim() || !arg.message.trim()) {
    return actionErr("BBS_EMPTY");
  }
  // 観光者モードじゃない時はパスワードチェック
  if (arg.mode === "owner") {
    try {
      await authIsland(hako, id, arg.password ?? "");
    } catch {
      return actionErr("PASSWORD_INVALID");
    }
  }

  // 記帳モード：メッセージを一つ後ろにずらして書き込み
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

// ローカル掲示板の削除
export async function deleteIslandBbs(
  hako: Hakojima,
  id: number,
  arg: DeleteBbsArg,
): Promise<{ ok: true; bbs: string[] } | ActionError> {
  const island = getIsland(hako, id);
  if (!island) {
    return actionErr("ISLAND_NOT_FOUND");
  }
  // パスワードチェック
  try {
    await authIsland(hako, id, arg.password);
  } catch {
    return actionErr("PASSWORD_INVALID");
  }

  // 削除モード：メッセージを一つ前にずらす
  if (arg.index >= 0 && arg.index < island.bbs.length) {
    island.bbs.splice(arg.index, 1);
  }
  while (island.bbs.length < settings.lbbsMax) {
    island.bbs.push("0>>");
  }
  island.bbs = island.bbs.slice(0, settings.lbbsMax);
  return { ok: true, bbs: island.bbs };
}
