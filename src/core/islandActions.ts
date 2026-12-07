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
  ownerName?: string;
}

export type BattleFieldPreset = 1 | 2 | 3 | 4;

export interface CreateBattleFieldOptions {
  /** 1: 中心島, 2: 全面海, 3: 平地だらけ, 4: 都市Lv200だらけ */
  preset?: BattleFieldPreset;
  password?: string;
  password2?: string;
  ownerName?: string;
  random?: (i: number) => number;
  skipDiscoverHistory?: boolean;
}

export interface ChangeIslandArg {
  id: number;
  name: string;
  oldPassword: string;
  password: string;
  password2: string;
  ownerName?: string;
}

export type BbsPostType = "public" | "secret" | "ally_secret" | "anon";

export interface PostBbsArg {
  mode: "tourist" | "owner" | "foreigner";
  postType?: BbsPostType;
  name: string;
  message: string;
  password?: string;
  foreignerId?: number;
}

export interface DeleteBbsArg {
  index: number;
  password: string;
  foreignerId?: number;
}

export interface ParsedBbsEntry {
  raw: string;
  postType: BbsPostType;
  isOwner: boolean;
  speakerName: string;
  speakerIslandId: number;
  turn: number;
  author: string;
  message: string;
  masked: boolean;
}

export interface BbsViewerContext {
  isOwner?: boolean;
  isAdmin?: boolean;
  viewerIslandId?: number;
  viewerAlly?: number;
}

const SECRET_CODE_TO_TYPE: Record<number, BbsPostType> = {
  0: "public",
  1: "secret",
  2: "ally_secret",
  3: "anon",
};

const TYPE_TO_SECRET_CODE: Record<BbsPostType, number> = {
  public: 0,
  secret: 1,
  ally_secret: 2,
  anon: 3,
};

export function parseBbsEntry(raw: string): ParsedBbsEntry | null {
  if (!raw || raw === "0>>") return null;

  // 新形式: secretCode<speaker<ownerFlag>turn：author>message
  const qMatch = raw.match(/^([0-9]+)<([^<]*)<([0-9]+)>([^>]*)>(.*)$/s);
  if (qMatch) {
    const secretCode = Number.parseInt(qMatch[1], 10);
    const speakerRaw = qMatch[2];
    const ownerFlag = Number.parseInt(qMatch[3], 10);
    const header = qMatch[4];
    const message = qMatch[5];
    if (!header && !message) return null;

    let speakerName = speakerRaw;
    let speakerIslandId = 0;
    const commaIdx = speakerRaw.lastIndexOf(",");
    if (commaIdx > 0) {
      const maybeId = Number.parseInt(speakerRaw.slice(commaIdx + 1), 10);
      if (!Number.isNaN(maybeId) && maybeId > 0) {
        speakerName = speakerRaw.slice(0, commaIdx);
        speakerIslandId = maybeId;
      }
    }

    const turnMatch = header.match(/^([0-9]+)：(.*)$/s);
    const turn = turnMatch ? Number.parseInt(turnMatch[1], 10) : 0;
    const author = turnMatch ? turnMatch[2] : header;
    const postType = SECRET_CODE_TO_TYPE[secretCode] ?? "public";
    const masked = header === "-" && message === "- 極秘 -";
    return {
      raw,
      postType,
      isOwner: ownerFlag === 1,
      speakerName,
      speakerIslandId,
      turn,
      author,
      message,
      masked,
    };
  }

  // 旧形式: prefix>turn：author>message
  const cMatch = raw.match(/^([0-9]+)>([^>]*)>(.*)$/s);
  if (!cMatch) return null;
  const prefix = Number.parseInt(cMatch[1], 10);
  const header = cMatch[2];
  const message = cMatch[3];
  if (!header && !message) return null;
  const turnMatch = header.match(/^([0-9]+)：(.*)$/s);
  const turn = turnMatch ? Number.parseInt(turnMatch[1], 10) : 0;
  const author = turnMatch ? turnMatch[2] : header;
  return {
    raw,
    postType: prefix === 2 ? "secret" : "public",
    isOwner: prefix === 1,
    speakerName: "",
    speakerIslandId: 0,
    turn,
    author,
    message,
    masked: false,
  };
}

export function canViewBbsEntry(
  entry: ParsedBbsEntry,
  targetAlly: number,
  viewer?: BbsViewerContext,
): boolean {
  if (entry.postType === "public" || entry.postType === "anon") {
    return true;
  }
  if (viewer?.isOwner || viewer?.isAdmin) {
    return true;
  }
  if (
    viewer?.viewerIslandId &&
    entry.speakerIslandId > 0 &&
    viewer.viewerIslandId === entry.speakerIslandId
  ) {
    return true;
  }
  // Perl hako-map.cgi:3015: $Hallybbs が有効かつ無所属以外の同陣営認証観光なら極秘通信を閲覧可能
  if (
    settings.allyBbs &&
    targetAlly > 0 &&
    viewer?.viewerAlly === targetAlly &&
    (entry.postType === "secret" || entry.postType === "ally_secret")
  ) {
    return true;
  }
  return false;
}

export function maskBbsForViewer(
  bbs: string[],
  targetIsland: Island.Island,
  viewer?: BbsViewerContext,
): string[] {
  return bbs.map((line) => {
    const parsed = parseBbsEntry(line);
    if (!parsed) return line;
    if (canViewBbsEntry(parsed, targetIsland.ally, viewer)) {
      return line;
    }
    const code = TYPE_TO_SECRET_CODE[parsed.postType];
    return `${code}<<0>->- 極秘 -`;
  });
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

function countNonBattleFieldIslands(hako: Hakojima): number {
  return hako.islands.filter((isl) => !isl.isBattleField && isl.id <= 90)
    .length;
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

function makeBattleFieldLand(
  preset: BattleFieldPreset,
  random: (i: number) => number,
): Island.Land[][] {
  if (preset === 1) {
    return makeNewLand(random);
  }
  const size = settings.islandSize;
  const lands: Island.Land[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => ({
      kind: Island.lands.Sea,
      value: 0,
    })),
  );
  if (preset === 2) {
    // 2: 全面海 (Perl hako-make.cgi:291-293)
    return lands;
  }

  // 3: 平地だらけ / 4: 都市Lv200だらけ (Perl hako-make.cgi:294-352)
  const center = Math.floor(size / 2) - 1;
  const fillKind = preset === 4 ? Island.lands.Town : Island.lands.Plains;
  const fillValue = preset === 4 ? 200 : 0;
  for (let y = 1; y < size - 1; y++) {
    const st = Math.max(1, Math.abs(y - center) - 1);
    const en = Math.min(size - 1, size - Math.abs(y - center) + 1);
    for (let x = st; x < en; x++) {
      lands[x][y] = { kind: fillKind, value: fillValue };
    }
  }
  for (let count = 0; count < 5; count++) {
    const rx = Math.max(0, Math.min(size - 1, random(6) + center - 1));
    const ry = Math.max(0, Math.min(size - 1, random(6) + center - 1));
    if (random(2)) {
      lands[rx][ry] = { kind: Island.lands.Forest, value: 5 };
    } else {
      lands[rx][ry] = { kind: Island.lands.Sea, value: 1 };
    }
  }
  return lands;
}

// 島の新規作成
export async function createNewIsland(
  hako: Hakojima,
  arg: NewIslandArg,
  random: (i: number) => number = defaultRandom,
): Promise<CreateIslandResult> {
  // 島がいっぱいでないかチェック (Battle Field は除外: Perl hako-make.cgi:16)
  if (countNonBattleFieldIslands(hako) >= settings.maxIsland) {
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
  if (countNonBattleFieldIslands(hako) >= settings.maxIsland) {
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

  // ID 再利用時は旧プロフィールを削除 (Perl hako-make.cgi:99)
  if (isQhakoRuleset() && hako.community?.profiles) {
    delete hako.community.profiles[allocatedId];
  }

  // 新しい島を作成し、地形と各種の値を設定
  const island = new Island.Island();
  island.lands = makeNewLand(random);
  island.name = arg.name;
  if (arg.ownerName !== undefined) {
    island.ownerName = arg.ownerName.trim().slice(0, 40);
  }
  island.id = allocatedId;
  island.score = 0;
  const initialSpacePrize =
    isQhakoRuleset() &&
    (settings as { spacePrize?: number | boolean }).spacePrize
      ? 512
      : 0;
  island.prize = `${initialSpacePrize},0,`;
  island.absent = settings.giveupTurn - 3;
  island.comment = "";
  island.password = encodedPassword;
  island.startTurn = hako.islandTurn;
  island.turnsu = 0;
  if (isQhakoRuleset()) {
    // Perl hako-make.cgi:130-152, 253-257
    island.money = Math.min(
      settings.maxMoney,
      settings.initialMoney + hako.islandTurn * 3,
    );
    island.food = settings.initialFood;
    island.ore = 30;
    island.oil = 30;
    island.weapon = 10;
    island.orderFlags = 128;
    island.evil =
      settings.gameMode === "tournament" ||
      settings.gameMode === "tournament_monster"
        ? 200
        : 1;
  } else {
    island.money = settings.initialMoney;
    island.food = settings.initialFood;
    island.evil = 0;
  }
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
  optionsOrRandom:
    | CreateBattleFieldOptions
    | ((i: number) => number) = defaultRandom,
): CreateIslandResult {
  const options: CreateBattleFieldOptions =
    typeof optionsOrRandom === "function"
      ? { random: optionsOrRandom }
      : optionsOrRandom;
  const random = options.random ?? defaultRandom;
  const preset: BattleFieldPreset = options.preset ?? 1;

  // Perl hako-make.cgi:newIslandMain($HbfieldMode) 準拠: 島名・重複・禁止文字・確認パスワードチェック
  if (!name) {
    return { ok: false, ...actionErr("ISLAND_NAME_REQUIRED") };
  }
  if (isForbiddenIslandName(name)) {
    return { ok: false, ...actionErr("ISLAND_NAME_INVALID") };
  }
  if (hako.islands.some((item) => item.name === name)) {
    return { ok: false, ...actionErr("ISLAND_NAME_TAKEN") };
  }
  if (
    options.password2 !== undefined &&
    (options.password ?? "") !== options.password2
  ) {
    return { ok: false, ...actionErr("PASSWORD_MISMATCH") };
  }

  const allocatedId = allocateIslandId(hako, true);
  if (allocatedId === null) {
    return { ok: false, ...actionErr("ISLAND_FULL") };
  }
  if (isQhakoRuleset() && hako.community?.profiles) {
    delete hako.community.profiles[allocatedId];
  }

  const island = new Island.Island();
  island.lands = makeBattleFieldLand(preset, random);
  island.name = name;
  if (options.ownerName !== undefined) {
    island.ownerName = options.ownerName.trim().slice(0, 40);
  }
  island.id = allocatedId;
  island.score = 0;
  const initialSpacePrize =
    isQhakoRuleset() &&
    (settings as { spacePrize?: number | boolean }).spacePrize
      ? 512
      : 0;
  island.prize = `${initialSpacePrize},0,`;
  island.absent = 0;
  island.comment = "(Battle Field)";
  island.password = options.password ?? "";
  island.startTurn = hako.islandTurn;
  island.evil = 200;
  island.isBattleField = true;
  if (isQhakoRuleset()) {
    island.money = Math.min(
      settings.maxMoney,
      settings.initialMoney + hako.islandTurn * 3,
    );
    island.food = settings.initialFood;
    island.ore = 30;
    island.oil = 30;
    island.weapon = 10;
    island.orderFlags = 128;
    applyWarModeToNewIsland(island);
  } else {
    island.money = settings.initialMoney;
    island.food = settings.initialFood;
  }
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
  if (isQhakoRuleset()) {
    syncOceanMap(hako);
  }
  if (!options.skipDiscoverHistory) {
    pushHistoryEvent(hako, {
      v: 1,
      kind: "history.discover",
      island: name,
    });
  }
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

  // オーナー名変更の場合
  if (arg.ownerName !== undefined && arg.ownerName.trim() !== "") {
    island.ownerName = arg.ownerName.trim().slice(0, 40);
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
  const postType: BbsPostType = arg.postType ?? "public";
  const rawName = postType === "anon" && !arg.name.trim() ? "匿名" : arg.name;
  // 名前かメッセージがない場合
  if (!rawName.trim() || !arg.message.trim()) {
    return actionErr("BBS_EMPTY");
  }

  // 匿名発言が禁止されている場合は拒否 ($HlbbsAuth && !$HlbbsAnon)
  if (postType === "anon" && settings.lbbsAuth && !settings.lbbsAnon) {
    return actionErr("PASSWORD_INVALID");
  }

  let ownerFlag = 0;
  let speaker = "";
  const inputPass = arg.password ?? "";
  const isMaster =
    inputPass !== "" && (await lib.verifyMasterPassword(inputPass));
  const isGuest =
    inputPass !== "" &&
    Boolean(settings.guestPassword) &&
    inputPass === settings.guestPassword;

  if (arg.mode === "owner") {
    if (isMaster) {
      ownerFlag = 1;
      speaker = "管理人";
    } else {
      try {
        await authIsland(hako, id, inputPass);
        ownerFlag = 1;
      } catch {
        return actionErr("PASSWORD_INVALID");
      }
    }
  } else if (arg.mode === "foreigner") {
    if (postType === "anon") {
      speaker = "匿名";
    } else if (isMaster) {
      speaker = "管理人";
    } else if (isGuest) {
      speaker = "GUEST";
    } else if (arg.foreignerId !== undefined && arg.foreignerId > 0) {
      const fIsland = getIsland(hako, arg.foreignerId);
      if (!fIsland) {
        return actionErr("ISLAND_NOT_FOUND");
      }
      try {
        await authIsland(hako, arg.foreignerId, inputPass);
      } catch {
        return actionErr("PASSWORD_INVALID");
      }
      const safeForeignName = fIsland.name.replace(/[<>]/g, "");
      speaker = `${safeForeignName},${fIsland.id}`;
    } else {
      return actionErr("PASSWORD_INVALID");
    }
  } else {
    // tourist モード: $HlbbsAuth 有効時は認証（管理人/GUEST/他島認証）または許可された匿名発言を必須化
    if (postType === "anon") {
      speaker = "匿名";
    } else if (isMaster) {
      speaker = "管理人";
    } else if (isGuest) {
      speaker = "GUEST";
    } else if (
      arg.foreignerId !== undefined &&
      arg.foreignerId > 0 &&
      inputPass
    ) {
      const fIsland = getIsland(hako, arg.foreignerId);
      if (!fIsland) {
        return actionErr("ISLAND_NOT_FOUND");
      }
      try {
        await authIsland(hako, arg.foreignerId, inputPass);
      } catch {
        return actionErr("PASSWORD_INVALID");
      }
      const safeForeignName = fIsland.name.replace(/[<>]/g, "");
      speaker = `${safeForeignName},${fIsland.id}`;
    } else if (settings.lbbsAuth) {
      return actionErr("PASSWORD_INVALID");
    }
  }

  const secretCode = TYPE_TO_SECRET_CODE[postType];
  const safeName = rawName.replace(/[<>]/g, "＞");
  const safeSpeaker = speaker.replace(/[<>]/g, "");
  const entry =
    secretCode === 0 && safeSpeaker === ""
      ? `${ownerFlag}>${hako.islandTurn}：${safeName}>${arg.message}`
      : `${secretCode}<${safeSpeaker}<${ownerFlag}>${hako.islandTurn}：${safeName}>${arg.message}`;

  island.bbs.unshift(entry);
  while (island.bbs.length < settings.lbbsMax) {
    island.bbs.push("0>>");
  }
  island.bbs = island.bbs.slice(0, settings.lbbsMax);
  return { ok: true, bbs: island.bbs };
}

// ローカル掲示板の削除（島主・管理人・他島オーナー本人削除に対応）
export async function deleteIslandBbs(
  hako: Hakojima,
  id: number,
  arg: DeleteBbsArg,
): Promise<{ ok: true; bbs: string[] } | ActionError> {
  const island = getIsland(hako, id);
  if (!island) {
    return actionErr("ISLAND_NOT_FOUND");
  }

  let authorized = false;
  if (await lib.verifyMasterPassword(arg.password)) {
    authorized = true;
  } else {
    try {
      await authIsland(hako, id, arg.password);
      authorized = true;
    } catch {
      if (arg.foreignerId !== undefined && arg.foreignerId > 0) {
        try {
          await authIsland(hako, arg.foreignerId, arg.password);
          const targetLine = island.bbs[arg.index];
          const parsed = targetLine ? parseBbsEntry(targetLine) : null;
          if (parsed && parsed.speakerIslandId === arg.foreignerId) {
            authorized = true;
          }
        } catch {
          authorized = false;
        }
      }
    }
  }

  if (!authorized) {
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
