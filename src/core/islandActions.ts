import { type ErrorCode, formatError } from "../i18n";
import { cleanupExchangeForRemovedIslands } from "./community";
import coms from "./coms";
import {
  applyWarModeToNewIsland,
  getEffectiveMaxIsland,
  getTournamentMode,
  isTournamentEntryClosed,
  isTournamentMode,
} from "./gameMode";
import type Hakojima from "./Hakojima";
import { estimateIsland, makeNewLand } from "./hex";
import * as Island from "./Island";
import * as lib from "./lib";
import { authIsland, getIsland, pushHistoryEvent } from "./queries";
import settings, { isQhakoRuleset } from "./settings";
import { applyTournamentInitialPetMonster } from "./turn/monsterBattle";
import { placeIslandOnOceanMap, syncOceanMap } from "./turn/submaps";

export interface NewIslandArg {
  name: string;
  password: string;
  password2: string;
  ownerName?: string;
  tournamentMonsterId?: number;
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
  clientIp?: string;
  clientHost?: string;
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
    const author = lib.unescapeBbsName(turnMatch ? turnMatch[2] : header);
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
  const author = lib.unescapeBbsName(turnMatch ? turnMatch[2] : header);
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
  hako?: Hakojima,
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
  // Perl hako-map.cgi:3015, hako-init.cgi:124:
  // $Hallybbs が有効（トーナメント時は無効化）かつ無所属以外の同陣営認証観光なら極秘通信を閲覧可能
  if (
    settings.allyBbs &&
    !isTournamentMode(hako) &&
    targetAlly > 0 &&
    viewer?.viewerAlly === targetAlly &&
    (entry.postType === "secret" || entry.postType === "ally_secret")
  ) {
    return true;
  }
  return false;
}

// Perl hako-map.cgi:578-581: 匿名投稿の発信元ホスト/IP は管理人閲覧時のみ表示し、一般閲覧者には秘匿
export function maskAnonSpeakerLine(
  line: string,
  parsed: ParsedBbsEntry,
  isAdmin?: boolean,
): string {
  if (parsed.postType !== "anon" || isAdmin) {
    return line;
  }
  const qMatch = line.match(/^([0-9]+)<([^<]*)<([0-9]+)>([^>]*)>(.*)$/s);
  if (!qMatch) {
    return line;
  }
  return `${qMatch[1]}<匿名<${qMatch[3]}>${qMatch[4]}>${qMatch[5]}`;
}

// Perl hako-map.cgi:2998-3030 ($HlbbsSpeaker) + 578-581 (匿名ホスト秘匿):
// settings.lbbsSpeaker === 0 のときは一般閲覧者向けに発言者情報（島名・ID・匿名ラベル等）を空にする
export function maskBbsSpeakerLine(
  line: string,
  parsed: ParsedBbsEntry,
  isAdmin?: boolean,
): string {
  if (settings.lbbsSpeaker === 0 && !isAdmin) {
    const qMatch = line.match(/^([0-9]+)<([^<]*)<([0-9]+)>([^>]*)>(.*)$/s);
    if (qMatch) {
      return `${qMatch[1]}<<${qMatch[3]}>${qMatch[4]}>${qMatch[5]}`;
    }
  }
  return maskAnonSpeakerLine(line, parsed, isAdmin);
}

export function maskBbsForViewer(
  bbs: string[],
  targetIsland: Island.Island,
  viewer?: BbsViewerContext,
  hako?: Hakojima,
): string[] {
  return bbs.map((line) => {
    const parsed = parseBbsEntry(line);
    if (!parsed) return line;
    if (canViewBbsEntry(parsed, targetIsland.ally, viewer, hako)) {
      return maskBbsSpeakerLine(line, parsed, viewer?.isAdmin);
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
  // 島がいっぱいでないかチェック (Battle Field は除外: Perl hako-make.cgi:16, トーナメント非予選は $HmaxIsland = 0: Perl hako-top.cgi:37-44)
  if (
    isTournamentEntryClosed(hako) ||
    countNonBattleFieldIslands(hako) >= getEffectiveMaxIsland(hako)
  ) {
    return { ok: false, ...actionErr("ISLAND_FULL") };
  }
  const cleanName = lib.cutColumnEuc(
    lib.sanitizeControlText(arg.name ?? ""),
    32,
  );
  // 名前があるかチェック
  if (cleanName === "") {
    return { ok: false, ...actionErr("ISLAND_NAME_REQUIRED") };
  }
  // 名前が正当かチェック
  if (isForbiddenIslandName(cleanName)) {
    return { ok: false, ...actionErr("ISLAND_NAME_INVALID") };
  }
  // 名前の重複チェック
  for (const i of hako.islands) {
    if (i.name === cleanName) {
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
  if (
    isTournamentEntryClosed(hako) ||
    countNonBattleFieldIslands(hako) >= getEffectiveMaxIsland(hako)
  ) {
    return { ok: false, ...actionErr("ISLAND_FULL") };
  }
  for (const i of hako.islands) {
    if (i.name === cleanName) {
      return { ok: false, ...actionErr("ISLAND_NAME_TAKEN") };
    }
  }

  const allocatedId = allocateIslandId(hako);
  if (allocatedId === null) {
    return { ok: false, ...actionErr("ISLAND_FULL") };
  }

  // ID 再利用時は旧プロフィール・旧ランキング記録を削除 (Perl hako-make.cgi:99, ranking.cgi:215,241,289,323,359)
  if (isQhakoRuleset() && hako.community?.profiles) {
    delete hako.community.profiles[allocatedId];
  }
  if (hako.community?.rankings) {
    const rankings = hako.community.rankings;
    delete rankings.monsterKills[allocatedId];
    if (rankings.monsterKillDetails) {
      delete rankings.monsterKillDetails[allocatedId];
    }
    delete rankings.prizeMoney[allocatedId];
    if (rankings.prizeMoneyDetails) {
      delete rankings.prizeMoneyDetails[allocatedId];
    }
    delete rankings.shipSinks[allocatedId];
    if (rankings.shipSinkDetails) {
      delete rankings.shipSinkDetails[allocatedId];
    }
    if (rankings.monsterKillEvents) {
      rankings.monsterKillEvents = rankings.monsterKillEvents.filter(
        (ev) => ev.killerId !== allocatedId,
      );
    }
    if (rankings.vprizeEvents) {
      rankings.vprizeEvents = rankings.vprizeEvents.filter(
        (ev) => ev.islandId !== allocatedId,
      );
    }
    if (rankings.prizeMoneyEvents) {
      rankings.prizeMoneyEvents = rankings.prizeMoneyEvents.filter(
        (ev) => ev.islandId !== allocatedId,
      );
    }
    if (rankings.shipSinkEvents) {
      rankings.shipSinkEvents = rankings.shipSinkEvents.filter(
        (ev) => ev.attackerId !== allocatedId,
      );
    }
  }

  // 新しい島を作成し、地形と各種の値を設定
  const island = new Island.Island();
  island.lands = makeNewLand(random);
  island.name = cleanName;
  if (arg.ownerName !== undefined) {
    island.ownerName = lib.cutColumnEuc(
      lib.sanitizeControlText(arg.ownerName).trim(),
      32,
    );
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
    island.evil = isTournamentMode(hako) ? 200 : 1;
  } else {
    island.money = settings.initialMoney;
    island.food = settings.initialFood;
    island.evil = 0;
  }
  applyWarModeToNewIsland(island, hako);
  if (getTournamentMode(hako) === 2) {
    applyTournamentInitialPetMonster(island, arg.tournamentMonsterId, hako);
  }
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

  if (isQhakoRuleset()) {
    const placed = placeIslandOnOceanMap(hako, island, random);
    if (!placed) {
      return { ok: false, ...actionErr("ISLAND_FULL") };
    }
  }
  hako.islands.push(island);
  // 人口その他算出
  estimateIsland(island);
  // 発見ログ
  pushHistoryEvent(hako, {
    v: 1,
    kind: "history.discover",
    island: cleanName,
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
  if (options.password !== undefined && options.password === "") {
    return { ok: false, ...actionErr("PASSWORD_REQUIRED") };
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
    island.ownerName = lib.cutColumnEuc(
      lib.sanitizeControlText(options.ownerName).trim(),
      32,
    );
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
    applyWarModeToNewIsland(island, hako);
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
  if (isQhakoRuleset()) {
    const placed = placeIslandOnOceanMap(hako, island, random);
    if (!placed) {
      return { ok: false, ...actionErr("ISLAND_FULL") };
    }
  }
  hako.islands.push(island);
  estimateIsland(island);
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
  // メッセージを更新 (Perl hako-main.cgi:1354, 1403: 制御文字除去 + 120カラム切り揃え)
  island.comment = lib.cutColumnEuc(lib.sanitizeControlText(comment), 120);
  return { ok: true };
}

// 情報変更（島名・パスワード・特殊パスワード満タン化＆「無人」強制削除）
export async function changeIslandInfo(
  hako: Hakojima,
  arg: ChangeIslandArg,
): Promise<{ ok: true; deleted?: boolean } | ActionError> {
  const island = getIsland(hako, arg.id);
  if (!island) {
    return actionErr("ISLAND_NOT_FOUND");
  }

  // パスワードチェック（満タン化はバリデーション完了後にのみ適用し、エラー時のメモリ改変を防ぐ）
  const isSpecial = await lib.verifySpecialPassword(arg.oldPassword);
  if (!isSpecial) {
    try {
      await authIsland(hako, arg.id, arg.oldPassword);
    } catch {
      return actionErr("PASSWORD_INVALID");
    }
  }

  const cleanName = lib.cutColumnEuc(
    lib.sanitizeControlText(arg.name).trim(),
    32,
  );

  // Perl hako-make.cgi:526-531, 620-649: 特殊パスワード＋島名「無人」で島強制削除
  if (isSpecial && cleanName === "無人") {
    const targetName = island.name;
    hako.islands = hako.islands.filter((item) => item.id !== arg.id);
    delete hako.community.profiles[arg.id];
    cleanupExchangeForRemovedIslands(hako, [arg.id]);
    syncOceanMap(hako);
    pushHistoryEvent(hako, {
      v: 1,
      kind: "history.delete",
      island: targetName,
    });
    return { ok: true, deleted: true };
  }

  // 確認用パスワード
  if (arg.password !== arg.password2) {
    return actionErr("PASSWORD_MISMATCH");
  }

  if (cleanName !== "") {
    // 名前が正当かチェック
    if (isForbiddenIslandName(cleanName)) {
      return actionErr("ISLAND_NAME_INVALID");
    }
    // 名前の重複チェック
    if (hako.islands.some((item) => item.name === cleanName)) {
      return actionErr("ISLAND_NAME_TAKEN");
    }
    // 金が足りない（特殊パスワード時は満タン化されるため不要）
    if (!isSpecial && island.money < settings.costChangeName) {
      return actionErr("INSUFFICIENT_MONEY");
    }
  }

  const cleanOwner =
    arg.ownerName !== undefined
      ? lib.cutColumnEuc(lib.sanitizeControlText(arg.ownerName).trim(), 32)
      : "";

  const hasChanges =
    cleanName !== "" || cleanOwner !== "" || arg.password !== "";
  if (!hasChanges && !isSpecial) {
    // どちらも変更されていない
    return actionErr("CHANGE_EMPTY");
  }

  // 全バリデーション通過後に状態を更新
  if (isSpecial) {
    island.money = settings.maxMoney;
    island.food = settings.maxFood;
  }

  if (cleanName !== "") {
    if (!isSpecial) {
      island.money -= settings.costChangeName;
    }
    pushHistoryEvent(hako, {
      v: 1,
      kind: "history.rename",
      oldName: island.name,
      newName: cleanName,
    });
    island.name = cleanName;
  }

  if (cleanOwner !== "") {
    island.ownerName = cleanOwner;
  }

  if (arg.password !== "") {
    island.password = await lib.encodepass(arg.password);
  }

  return { ok: true };
}

/**
 * Perl hako-io.cgi:135-150 (`checkPasslocalbbs`) 準拠の4段階認証。
 * 3: マスターPW (管理人), 2: ゲストPW (GUEST), 1: 島PW (島名), 0: 不一致
 */
export async function checkPassLocalBbs(
  hako: Hakojima,
  islandId: number | undefined,
  inputPassword: string,
): Promise<0 | 1 | 2 | 3> {
  if (!inputPassword) {
    return 0;
  }
  if (await lib.verifyMasterPassword(inputPassword)) {
    return 3;
  }
  if (await lib.verifyGuestPassword(inputPassword)) {
    return 2;
  }
  if (islandId !== undefined && islandId > 0) {
    try {
      await authIsland(hako, islandId, inputPassword);
      return 1;
    } catch {
      return 0;
    }
  }
  return 0;
}

/**
 * Perl hako-io.cgi:167-183 (`get_host`) 準拠のローカル掲示板向けクライアントIP/ホスト整形。
 */
export function resolveBbsClientAddr(
  clientIp?: string,
  clientHost?: string,
): { host: string; addrSuffix: string } {
  const sanitize = (v?: string): string =>
    (v ?? "")
      .replace(/[<>,"\r\n]/g, "")
      .trim()
      .slice(0, 128);
  const cleanIp = sanitize(clientIp);
  const cleanHost = sanitize(clientHost);
  const host = cleanHost || cleanIp;
  const addr = cleanIp || cleanHost;
  const addrSuffix = settings.lipdisp && addr ? `(${addr})` : "";
  return { host, addrSuffix };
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
  const sanitizedInputName = lib.sanitizeControlText(arg.name);
  const rawName =
    postType === "anon" && !sanitizedInputName.trim()
      ? "匿名"
      : sanitizedInputName;
  const cleanMessage = lib.cutColumnEuc(
    lib.sanitizeControlText(arg.message),
    100,
  );
  // 名前かメッセージがない場合
  if (!rawName.trim() || !cleanMessage.trim()) {
    return actionErr("BBS_EMPTY");
  }

  // 匿名発言が禁止されている場合は lbbsAuth に関係なく拒否 (!$HlbbsAnon)
  if (postType === "anon" && !settings.lbbsAnon) {
    return actionErr("PASSWORD_INVALID");
  }

  let ownerFlag = 0;
  let speaker = "";
  const inputPass = arg.password ?? "";
  const { host: clientHostMeta, addrSuffix } = resolveBbsClientAddr(
    arg.clientIp,
    arg.clientHost,
  );
  const passCheck = await checkPassLocalBbs(
    hako,
    arg.mode === "owner" ? id : arg.foreignerId,
    inputPass,
  );

  if (arg.mode === "owner") {
    // 島主の記帳は checkPassword で調べ、ゲスト用パスワードを見ない (Perl hako-map.cgi:592)。
    // ゲスト用と同じ文字列を島のパスワードにしていても、島主として記帳できる。
    const isOwnerPassword =
      passCheck === 1 ||
      (passCheck === 2 &&
        (await authIsland(hako, id, inputPass).then(
          () => true,
          () => false,
        )));
    // Perl hako-map.cgi:585-594: 島主モードは管理人パスワードでも発言者名を付けない
    if (passCheck === 3 || isOwnerPassword) {
      ownerFlag = 1;
      speaker = addrSuffix;
    } else {
      return actionErr("PASSWORD_INVALID");
    }
  } else if (arg.mode === "foreigner") {
    if (postType === "anon") {
      // Perl hako-map.cgi:578-581: 匿名投稿時は $Hlipdisp に関係なく発信元ホスト/IP を常時保存
      speaker = clientHostMeta ? `匿名(${clientHostMeta})` : "匿名";
    } else if (passCheck === 3) {
      speaker = `管理人${addrSuffix}`;
    } else if (passCheck === 2) {
      speaker = `GUEST${addrSuffix}`;
    } else if (arg.foreignerId !== undefined && arg.foreignerId > 0) {
      const fIsland = getIsland(hako, arg.foreignerId);
      if (!fIsland) {
        return actionErr("ISLAND_NOT_FOUND");
      }
      if (passCheck !== 1) {
        return actionErr("PASSWORD_INVALID");
      }
      const safeForeignName = fIsland.name.replace(/[<>]/g, "");
      speaker = `${safeForeignName}${addrSuffix},${fIsland.id}`;
    } else {
      return actionErr("PASSWORD_INVALID");
    }
  } else {
    // tourist モード: $HlbbsAuth 有効時は認証（管理人/GUEST/他島認証）または許可された匿名発言を必須化
    if (postType === "anon") {
      // Perl hako-map.cgi:578-581: 匿名投稿時は $Hlipdisp に関係なく発信元ホスト/IP を常時保存
      speaker = clientHostMeta ? `匿名(${clientHostMeta})` : "匿名";
    } else if (passCheck === 3) {
      speaker = `管理人${addrSuffix}`;
    } else if (passCheck === 2) {
      speaker = `GUEST${addrSuffix}`;
    } else if (
      arg.foreignerId !== undefined &&
      arg.foreignerId > 0 &&
      inputPass
    ) {
      const fIsland = getIsland(hako, arg.foreignerId);
      if (!fIsland) {
        return actionErr("ISLAND_NOT_FOUND");
      }
      if (passCheck !== 1) {
        return actionErr("PASSWORD_INVALID");
      }
      const safeForeignName = fIsland.name.replace(/[<>]/g, "");
      speaker = `${safeForeignName}${addrSuffix},${fIsland.id}`;
    } else if (settings.lbbsAuth) {
      return actionErr("PASSWORD_INVALID");
    } else {
      speaker = addrSuffix;
    }
  }

  const secretCode = TYPE_TO_SECRET_CODE[postType];
  const safeName = lib.escapeBbsName(
    isQhakoRuleset() ? rawName : rawName.replace(/[<>]/g, "＞"),
  );
  const safeSpeaker = speaker.replace(/[<>]/g, "");
  const entry =
    secretCode === 0 && safeSpeaker === ""
      ? `${ownerFlag}>${hako.islandTurn}：${safeName}>${cleanMessage}`
      : `${secretCode}<${safeSpeaker}<${ownerFlag}>${hako.islandTurn}：${safeName}>${cleanMessage}`;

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
