import {
  type FormEvent,
  Fragment,
  useCallback,
  useEffect,
  useState,
} from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { lands as Lands } from "../../core/lands";
import { hasMonsterPrize, parsePrize } from "../../core/prize";
import { parseWeather } from "../../core/weather";
import type { LocaleBundle } from "../../i18n";
import { LogList, renderHistoryEntry } from "../components/LogList";
import { useI18n } from "../i18n/I18nContext";
import {
  apiClient,
  formatIslandScale,
  type HistoryEntryDto,
  type LogEntryDto,
  type SummaryResponse,
  saveCachedSettings,
  setOwnerIslandId,
} from "../lib/api";
import {
  COMMENT_LABEL_OPTIONS,
  COMMENT_LABEL_SPARE,
} from "../lib/commentLabels";
import {
  type GameModeSettings,
  getTournamentSetting,
  isWarSettings,
} from "../lib/gameModeFlags";
import {
  type BuildIslandListOptions,
  buildIslandSelectOptions,
  CAMP_MARKS,
  type IslandListEntry,
  type IslandSelectOption,
  isBattleFieldIsland,
} from "../lib/islandList";
import {
  readTransparentOwnShips,
  writeTransparentOwnShips,
} from "../lib/myshipPrefs";
import {
  readSkin,
  SKIN_CHANGE_EVENT,
  SKIN_KEYS,
  type SkinKey,
  writeSkin,
} from "../lib/skinPrefs";
import { WEATHER_ICON_URLS } from "../lib/weatherIcons";

/** Perl hako-top.cgi:399-404, 553: 怪獣がいる島だけ、島名の直後に「(怪獣N)」を付ける */
export function formatMonsterFound(
  ruleset: string | undefined,
  monsterCount: number | undefined,
  isJa: boolean,
): string {
  if (ruleset !== "qhako" || !monsterCount || monsterCount <= 0) return "";
  return isJa ? `(怪獣${monsterCount})` : ` (Monsters: ${monsterCount})`;
}

/**
 * Perl hako-top.cgi:374, 550 準拠:
 * 順位セルの括弧内には累計順位ポイント (rankPoint) ではなく前ターン順位 (prevRank / zyuni) を表示する (M34)。
 */
export function resolveHomeRankSubText(
  ruleset: string | undefined,
  island: { prevRank?: number; rankPoint?: number },
): string | null {
  if (ruleset === "qhako" && island.prevRank !== undefined) {
    return `(${island.prevRank})`;
  }
  return null;
}

/**
 * Perl hako-make.cgi:210-216 (newIslandMain -> cookieOutput) 準拠:
 * 新規島作成成功時に islandid / owner_island_id / password を即時更新し、
 * 旧島滅亡・放棄後の再参入時でも checkID 重複管理ガードに阻まれないようにする (M36)。
 */
export function persistCreatedIslandSession(
  islandId: number,
  password: string,
): void {
  localStorage.setItem("islandid", String(islandId));
  setOwnerIslandId(islandId);
  localStorage.setItem("password", password);
}

/**
 * Perl hako-top.cgi:70-80 準拠の次回更新時刻・残り秒数の計算と経過時補正。
 */
export function computeNextUpdateTime(
  islandLastTimeMs: number,
  unitSec: number,
  nowMs: number = Date.now(),
): { nextTimeMs: number; remainingSec: number } {
  const unitMs = unitSec * 1000;
  let nextTimeMs = islandLastTimeMs + unitMs;
  let remainingMs = nextTimeMs - nowMs;
  if (remainingMs < 0) {
    nextTimeMs += unitMs;
    if (-remainingMs < unitMs) {
      remainingMs += unitMs;
    } else {
      remainingMs = 0;
    }
  }
  return {
    nextTimeMs,
    remainingSec: Math.max(0, Math.floor(remainingMs / 1000)),
  };
}

function formatRemainingSeconds(
  remainingSec: number,
  locale: LocaleBundle,
): string {
  let remaining = Math.max(0, Math.floor(remainingSec));
  const days = Math.floor(remaining / 86400);
  remaining -= days * 86400;
  const hours = Math.floor(remaining / 3600);
  remaining -= hours * 3600;
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining - minutes * 60;
  return locale.format.remainingTime(days, hours, minutes, seconds);
}

export const CAMP_NAMES_JA = ["無所属", "同盟軍", "連合軍", "帝国軍"] as const;
export const CAMP_NAMES_EN = [
  "Independent",
  "Alliance",
  "Coalition",
  "Empire",
] as const;
export { CAMP_MARKS };

export interface CommentLabelBadge {
  key: string;
  text: string;
  image: string | null;
}

/**
 * Perl init-game.cgi:301-302 / hako-top.cgi:500-512 準拠のコメントラベル解決ヘルパー。
 * インデックス0は二値トグルで常時表示し (ON: 拒否/label00_2.gif, OFF: 許可/label00_1.gif)、
 * インデックス1..4は設定時のみ対応アイコン (label01.gif..label04.gif) を返す。
 */
export function resolveCommentLabelBadges(
  commentLabels: readonly string[] | undefined,
  isJa: boolean,
): CommentLabelBadge[] {
  const rawSet = new Set(commentLabels ?? []);
  const consumed = new Set<string>();
  const badges: CommentLabelBadge[] = [];

  const opt0 = COMMENT_LABEL_OPTIONS[0];
  const label0On =
    rawSet.has(opt0.ja) || rawSet.has(opt0.en) || rawSet.has(opt0.key);
  consumed.add(opt0.ja);
  consumed.add(opt0.en);
  consumed.add(opt0.key);
  consumed.add(opt0.offJa);
  consumed.add(opt0.offEn);
  badges.push({
    key: opt0.key,
    text: label0On
      ? isJa
        ? opt0.ja
        : opt0.en
      : isJa
        ? opt0.offJa
        : opt0.offEn,
    image: label0On ? opt0.image : opt0.offImage,
  });

  const optionalDefs = [...COMMENT_LABEL_OPTIONS.slice(1), COMMENT_LABEL_SPARE];
  for (const def of optionalDefs) {
    consumed.add(def.ja);
    consumed.add(def.en);
    consumed.add(def.key);
    if (rawSet.has(def.ja) || rawSet.has(def.en) || rawSet.has(def.key)) {
      badges.push({
        key: def.key,
        text: isJa ? def.ja : def.en,
        image: def.image,
      });
    }
  }

  // 既定5枠以外のカスタムラベルはテキストバッジとして後方互換維持
  for (const raw of commentLabels ?? []) {
    if (!raw || consumed.has(raw)) continue;
    badges.push({
      key: `custom-${raw}`,
      text: raw,
      image: null,
    });
  }

  return badges;
}

export function getCampDisplay(
  ally: number,
  isJa: boolean,
): { mark: string; name: string } {
  const mark = CAMP_MARKS[ally] ?? "";
  const name =
    (isJa ? CAMP_NAMES_JA[ally] : CAMP_NAMES_EN[ally]) ??
    (isJa ? `陣営 #${ally}` : `Camp #${ally}`);
  return { mark, name };
}

export function getProtectionMark(
  island: { evil?: number; turnsu?: number },
  settings: { unProtectionTurns: number } & GameModeSettings,
): "○" | "△" | "×" {
  const evil = island.evil ?? 0;
  const turnsu = island.turnsu ?? 0;
  const unProt = settings.unProtectionTurns;
  const isWar = isWarSettings(settings);
  if (turnsu + evil < unProt || evil === 0) {
    return "×";
  }
  if (evil < unProt && !isWar) {
    return "△";
  }
  return "○";
}

export function formatCampAlistTsv(
  ally: number,
  islands: SummaryResponse["islands"],
  locale: LocaleBundle,
): string {
  const isJa = locale.code === "ja";
  const header = isJa
    ? "島名\t人口\t資金\t食料\t兵器"
    : "Island\tPop\tMoney\tFood\tWeapon";
  const secretText = isJa ? "機密" : "Classified";
  const rows = islands
    .filter((i) => !i.isBattleField && (i.ally ?? 0) === ally)
    .map((i) => {
      const name = locale.format.islandName(i.name);
      const pop = locale.format.popWithUnit(i.pop);
      const money = locale.format.publicMoney(i.money) ?? secretText;
      const food = locale.format.food(i.food);
      const weapon = isJa ? `${i.weapon ?? 0}万トン` : String(i.weapon ?? 0);
      return `${name}\t${pop}\t${money}\t${food}\t${weapon}`;
    });
  return [header, ...rows].join("\n");
}

const HOME_MONTH_NAMES_JA = [
  "",
  "睦月",
  "如月",
  "弥生",
  "卯月",
  "皐月",
  "水無月",
  "文月",
  "葉月",
  "長月",
  "神無月",
  "霜月",
  "師走",
] as const;

const HOME_MONTH_NAMES_EN = [
  "",
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function formatHomeMonthName(turn: number, isJa: boolean): string {
  const idx = (Math.max(0, turn) % 12) + 1;
  return isJa ? HOME_MONTH_NAMES_JA[idx] : HOME_MONTH_NAMES_EN[idx];
}

export function shouldShowDisasterHalfLife(
  turn: number,
  disHangen: number | undefined,
): boolean {
  return disHangen === 2 && Math.floor(turn / 100) % 2 === 0;
}

export function getCampPopTrend(
  prevPop: number | undefined,
  curPop: number,
  turn: number,
  turnPrizeInterval = 20,
): "" | "↑" | "↓" | "→" {
  if (turnPrizeInterval > 0 && turn % turnPrizeInterval === 0) return "";
  if (prevPop === undefined) return "→";
  if (prevPop > curPop + 100) return "↓";
  if (prevPop < curPop - 100) return "↑";
  return "→";
}

export function buildUpdateScheduleTimes(
  lastTimeMs: number,
  flexHours: number[],
  turnIndex: number,
): Array<{ label: string; isNext: boolean }> {
  if (flexHours.length === 0) return [];
  const ct = flexHours.length;
  const rt = ((turnIndex % ct) + ct) % ct;
  const items: Array<{ label: string; isNext: boolean }> = [];
  let accHours = 0;
  const afterNext: Array<{ label: string; isNext: boolean }> = [];
  for (let i = rt; i < ct; i++) {
    accHours += flexHours[i % ct];
    const dt = new Date(lastTimeMs + accHours * 3600 * 1000);
    afterNext.push({
      label: `${dt.getHours()}時${String(dt.getMinutes()).padStart(2, "0")}分`,
      isNext: i === rt,
    });
  }
  for (let i = 0; i < rt; i++) {
    accHours += flexHours[i % ct];
    const dt = new Date(lastTimeMs + accHours * 3600 * 1000);
    items.push({
      label: `${dt.getHours()}時${String(dt.getMinutes()).padStart(2, "0")}分`,
      isNext: false,
    });
  }
  return [...items, ...afterNext];
}

export type HomeViewMode = "simple" | "detail" | "settings";
export const OWNER_NEW_WINDOW_NAME = "newWindow";

/**
 * Perl hako-top.cgi の mode 切替 (?list=0 / ?settei=0) に相当する
 * URL クエリ (?mode=detail / ?mode=settings) から表示モードを解決する。
 */
export function resolveHomeViewMode(
  modeParam: string | null | undefined,
): HomeViewMode {
  if (modeParam === "detail") return "detail";
  if (modeParam === "settings") return "settings";
  return "simple";
}

export function buildOwnerNavigationTarget(params: {
  loginMode: "develop" | "sight";
  selectedIslandId: string;
  viewerIslandId: string;
}): {
  url: string;
  storedIslandId: string;
} {
  if (params.loginMode === "sight") {
    return {
      url: `/island/${params.selectedIslandId}?authVisit=1`,
      storedIslandId: params.viewerIslandId || params.selectedIslandId,
    };
  }
  return {
    url: "/login",
    storedIslandId: params.selectedIslandId,
  };
}

export type HomeTableColumnKey =
  | "opponent"
  | "ocean"
  | "weather"
  | "pop"
  | "area"
  | "money"
  | "food"
  | "warExp"
  | "protection"
  | "monsters"
  | "farm"
  | "factory"
  | "comm"
  | "mountain"
  | "vprizes"
  | "presents"
  | "owner"
  | "wlPoints"
  | "possess";

/**
 * Perl hako-top.cgi:472-483 準拠のプレゼント12種アイコン定義 (present[0..11])
 */
export const PRESENT_ICON_FILES = [
  "land30.gif",
  "land27.gif",
  "land32.gif",
  "land29.gif",
  "land28.gif",
  "land31.gif",
  "land33.gif",
  "land39.gif",
  "land38.gif",
  "land40.gif",
  "monumentM.gif",
  "monumentP.gif",
] as const;

/**
 * Perl init-game.cgi:585 @HprizeV (1..14) 準拠の部門賞名定義
 */
export const VPRIZE_NAMES_JA = [
  "農業王",
  "工業王",
  "商業王",
  "水産王",
  "森林王",
  "ミサイル王",
  "ハリボテ王",
  "怪獣王",
  "石油王",
  "災害王",
  "船舶王",
  "記念碑王",
  "宇宙王",
  "園芸王",
] as const;

export const VPRIZE_NAMES_EN = [
  "Agriculture King",
  "Industry King",
  "Commerce King",
  "Fishery King",
  "Forest King",
  "Missile King",
  "Decoy King",
  "Monster King",
  "Oil King",
  "Disaster King",
  "Ship King",
  "Monument King",
  "Space King",
  "Gardening King",
] as const;

export interface PresentIconItem {
  index: number;
  icon: string;
  count: number;
  alt: string;
  title: string;
}

export function getPresentIconItems(
  presents: readonly number[] | undefined,
  presentNames?: readonly string[],
): PresentIconItem[] {
  if (!presents) return [];
  const items: PresentIconItem[] = [];
  for (let i = 0; i < PRESENT_ICON_FILES.length; i++) {
    const count = presents[i] ?? 0;
    if (count > 0) {
      const name = presentNames?.[i];
      const label = name ? `${name} ×${count}` : String(count);
      items.push({
        index: i,
        icon: PRESENT_ICON_FILES[i],
        count,
        alt: label,
        title: label,
      });
    }
  }
  return items;
}

export interface VprizeIconItem {
  index: number;
  icon: string;
  count: number;
  name: string;
  title: string;
}

export function getVprizeIconItems(
  vprizes: readonly number[] | undefined,
  isJa: boolean,
): VprizeIconItem[] {
  if (!vprizes) return [];
  const names = isJa ? VPRIZE_NAMES_JA : VPRIZE_NAMES_EN;
  const items: VprizeIconItem[] = [];
  for (let i = 0; i < names.length; i++) {
    const count = vprizes[i] ?? 0;
    if (count > 0) {
      const name = names[i];
      items.push({
        index: i,
        icon: `Vprize${i + 1}.gif`,
        count,
        name,
        title: count > 1 ? `${name} ×${count}` : name,
      });
    }
  }
  return items;
}

/**
 * Perl hako-top.cgi:294-341 準拠の簡易/詳細一覧の列構成を返す（順位・島名の2列を除く）。
 */
export function getHomeTableColumns(opts: {
  isQhako: boolean;
  isDetail: boolean;
  showMoneyCol: boolean;
  isWar: boolean;
  isTournament: boolean;
}): HomeTableColumnKey[] {
  const cols: HomeTableColumnKey[] = [];
  if (opts.isQhako) {
    if (opts.isTournament) cols.push("opponent");
    cols.push("ocean", "weather", "pop", "area");
    if (opts.showMoneyCol) cols.push("money");
    cols.push("food");
    if (opts.isWar) cols.push("warExp");
    cols.push("protection", "monsters");
    if (opts.isDetail) {
      cols.push(
        "farm",
        "factory",
        "comm",
        "mountain",
        "vprizes",
        "presents",
        "owner",
        "wlPoints",
        "possess",
      );
    }
    return cols;
  }
  cols.push("pop", "area");
  if (opts.showMoneyCol) cols.push("money");
  cols.push("food", "farm", "factory", "mountain");
  if (opts.isDetail) {
    cols.push(
      "comm",
      "ocean",
      "protection",
      "vprizes",
      "presents",
      "owner",
      "weather",
      "monsters",
      "warExp",
      "wlPoints",
      "possess",
      "opponent",
    );
  }
  return cols;
}

export function getTournamentOpponentLabel(
  island: { tournamentBye?: boolean; tournamentOpponentName?: string },
  tournamentPhase: string | undefined,
  isJa: boolean,
): string {
  if (tournamentPhase === "finished") {
    return isJa ? "- 終了 -" : "- Finished -";
  }
  if (island.tournamentBye) {
    return isJa ? "- 不戦勝 -" : "- Bye -";
  }
  if (island.tournamentOpponentName) {
    return island.tournamentOpponentName;
  }
  return isJa ? "- 未定 -" : "- TBD -";
}

export function isMonsterTournamentGameMode(
  gameMode?: string,
  tournamentMode?: number,
): boolean {
  return getTournamentSetting({ gameMode, tournamentMode }) === 2;
}

export function getTournamentMonsterSelectOptions(
  monsterNames?: readonly string[],
  localeMonsters?: Record<number, string>,
): Array<{ id: number; name: string }> {
  const maxId =
    monsterNames && monsterNames.length > 1
      ? Math.min(35, monsterNames.length - 1)
      : 35;
  const options: Array<{ id: number; name: string }> = [];
  for (let i = 1; i <= maxId; i++) {
    const name = localeMonsters?.[i] ?? monsterNames?.[i] ?? `#${i}`;
    options.push({ id: i, name });
  }
  return options;
}

export function buildNewIslandPayload(params: {
  name: string;
  ownerName: string;
  password: string;
  password2: string;
  isMonsterTournament: boolean;
  tournamentMonsterId: string | number;
}) {
  const parsedMonsterId = Number.parseInt(
    String(params.tournamentMonsterId),
    10,
  );
  return {
    name: params.name,
    ownerName: params.ownerName.trim() || undefined,
    password: params.password,
    password2: params.password2,
    ...(params.isMonsterTournament
      ? {
          tournamentMonsterId:
            Number.isInteger(parsedMonsterId) &&
            parsedMonsterId >= 1 &&
            parsedMonsterId <= 35
              ? parsedMonsterId
              : 1,
        }
      : {}),
  };
}

const DEFAULT_TOURNAMENT_QUALIFYING_MAX = 16;
const DEFAULT_TOURNAMENT_QUALIFYING_TURN = 48;
const DEFAULT_TOURNAMENT_DEVELOP_TURNS = 8;
const DEFAULT_TOURNAMENT_FIGHT_TURNS = 6;
const DEFAULT_TOURNAMENT_FINAL_TURNS = 12;

export interface TournamentBannerInput {
  phase?: string;
  round?: number;
  switchTurn?: number;
  islandTurn: number;
  normalIslandCount: number;
  qualifyingMax?: number;
  isJa: boolean;
}

export interface TournamentBannerInfo {
  phase: string;
  phaseLabel: string;
  phaseColorClass: string;
  detailText: string;
  fullText: string;
  fightLogLabel: string;
  fightLogPath: string;
  switchTurn?: number;
  sinkCount: number;
  attackStartTurn?: number;
}

/**
 * Perl hako-top.cgi:40-47 準拠:
 * トーナメント中は予選 (qualifying) 以外の本戦・終了フェーズで新規島作成をブロックする。
 */
export function isTournamentCreateBlocked(
  isTournament: boolean,
  phase: string | undefined,
): boolean {
  if (!isTournament || !phase || phase === "idle") {
    return false;
  }
  return phase !== "qualifying";
}

function resolveTournamentSwitchTurn(
  phase: string,
  round: number,
  explicitSwitchTurn?: number,
): number | undefined {
  if (
    typeof explicitSwitchTurn === "number" &&
    Number.isFinite(explicitSwitchTurn) &&
    explicitSwitchTurn > 0
  ) {
    return explicitSwitchTurn;
  }
  const safeRound = Math.max(1, round);
  if (phase === "qualifying") {
    return DEFAULT_TOURNAMENT_QUALIFYING_TURN;
  }
  const developEnd =
    DEFAULT_TOURNAMENT_QUALIFYING_TURN +
    safeRound * DEFAULT_TOURNAMENT_DEVELOP_TURNS +
    Math.max(0, safeRound - 1) * DEFAULT_TOURNAMENT_FIGHT_TURNS;
  if (phase === "develop") {
    return developEnd;
  }
  if (phase === "final") {
    return developEnd + DEFAULT_TOURNAMENT_FINAL_TURNS;
  }
  if (phase === "battle" || phase === "repechage") {
    return developEnd + DEFAULT_TOURNAMENT_FIGHT_TURNS;
  }
  return undefined;
}

/**
 * Perl hako-top.cgi:154-179 準拠のトーナメントバナー情報を生成する。
 */
export function buildTournamentBanner(
  input: TournamentBannerInput,
): TournamentBannerInfo | null {
  const { phase, islandTurn, normalIslandCount, isJa } = input;
  if (!phase || phase === "idle") {
    return null;
  }
  const round = input.round ?? 0;
  const fightLogLabel = isJa ? "対戦の記録" : "Fight Log";
  const fightLogPath = "/ranking";

  if (phase === "qualifying") {
    const switchTurn =
      resolveTournamentSwitchTurn(phase, round, input.switchTurn) ??
      DEFAULT_TOURNAMENT_QUALIFYING_TURN;
    const qualifyingMax =
      input.qualifyingMax ?? DEFAULT_TOURNAMENT_QUALIFYING_MAX;
    const sinkCount = Math.max(0, normalIslandCount - qualifyingMax);
    const phaseLabel = isJa ? "予選期間中" : "Qualifying Phase";
    const detailText = isJa
      ? `[${islandTurn}／${switchTurn}ターン] (${normalIslandCount}島／${qualifyingMax}島) 予選終了後、${sinkCount > 0 ? `${sinkCount}島沈没し` : ""}開発期間に移行します。`
      : `[T${islandTurn}/${switchTurn}] (${normalIslandCount}/${qualifyingMax}) After qualifying, ${sinkCount > 0 ? `${sinkCount} island(s) will sink and ` : ""}moving to Develop Phase.`;
    return {
      phase,
      phaseLabel,
      phaseColorClass: "text-blue-700",
      detailText,
      fullText: `${phaseLabel} ${detailText}`,
      fightLogLabel,
      fightLogPath,
      switchTurn,
      sinkCount,
    };
  }

  if (phase === "develop") {
    const switchTurn =
      resolveTournamentSwitchTurn(phase, round, input.switchTurn) ??
      DEFAULT_TOURNAMENT_QUALIFYING_TURN + DEFAULT_TOURNAMENT_DEVELOP_TURNS;
    const attackStartTurn = switchTurn + 1;
    const phaseLabel = isJa ? "開発期間中" : "Develop Phase";
    const detailText = isJa
      ? `[${islandTurn}／${switchTurn}ターン] (${attackStartTurn}ターンから攻撃開始)`
      : `[T${islandTurn}/${switchTurn}] (Attacks begin at T${attackStartTurn})`;
    return {
      phase,
      phaseLabel,
      phaseColorClass: "text-blue-700",
      detailText,
      fullText: `${phaseLabel} ${detailText}`,
      fightLogLabel,
      fightLogPath,
      switchTurn,
      sinkCount: 0,
      attackStartTurn,
    };
  }

  if (phase === "battle" || phase === "final" || phase === "repechage") {
    const switchTurn =
      resolveTournamentSwitchTurn(phase, round, input.switchTurn) ??
      DEFAULT_TOURNAMENT_QUALIFYING_TURN +
        DEFAULT_TOURNAMENT_DEVELOP_TURNS +
        DEFAULT_TOURNAMENT_FIGHT_TURNS;
    const phaseLabel = isJa
      ? phase === "final"
        ? "戦闘期間中（決勝）"
        : phase === "repechage"
          ? "戦闘期間中（敗者復活）"
          : "戦闘期間中"
      : phase === "final"
        ? "Battle Phase (Final)"
        : phase === "repechage"
          ? "Battle Phase (Repechage)"
          : "Battle Phase";
    const detailText = isJa
      ? `[${islandTurn}／${switchTurn}ターン]`
      : `[T${islandTurn}/${switchTurn}]`;
    return {
      phase,
      phaseLabel,
      phaseColorClass: "text-red-700",
      detailText,
      fullText: `${phaseLabel} ${detailText}`,
      fightLogLabel,
      fightLogPath,
      switchTurn,
      sinkCount: 0,
    };
  }

  if (phase === "finished") {
    const phaseLabel = isJa
      ? "トーナメントは終了しました。"
      : "The tournament has ended.";
    return {
      phase,
      phaseLabel,
      phaseColorClass: "",
      detailText: "",
      fullText: phaseLabel,
      fightLogLabel,
      fightLogPath,
      sinkCount: 0,
    };
  }

  return null;
}

export function buildOwnerProfileLink(
  islandId: number,
  ownerName?: string | null,
): { to: string; label: string } | null {
  const trimmed = ownerName?.trim();
  if (!trimmed) return null;
  return {
    to: `/profiles?island=${encodeURIComponent(String(islandId))}`,
    label: trimmed,
  };
}

/**
 * Perl hako-top.cgi:578 / hako-turn.cgi:9928 準拠の自島未占有マス数フォールバック。
 * possess 未設定時は盤面全体マス数 (islandSize * islandSize) を返す。
 */
/**
 * Perl hako-top.cgi:218-225 / hako-io.cgi:65-95 準拠のログインフォーム用島選択リスト。
 * Battle Field 島 (id > 90 または isBattleField) を除外し、通常島のみを返す。
 */
export function buildLoginIslandSelectOptions<T extends IslandListEntry>(
  islands: readonly T[],
  options: BuildIslandListOptions = {},
): Array<IslandSelectOption<T>> {
  return buildIslandSelectOptions(islands, options).filter(
    (opt) => !opt.isBattleField,
  );
}

export function resolveIslandPossessCount(
  possess: number | undefined,
  islandSize: number,
): number {
  return possess ?? islandSize * islandSize;
}

/**
 * Perl hako-top.cgi:439 準拠の prize11.gif 表示判定。
 * bit 10 (1024) ではなく bit 11 (2048) のみに限定する。
 */
export function hasPrize11Flag(flags: number): boolean {
  return (flags & 2048) !== 0;
}

export function formatTournamentOpponentLabel(params: {
  phase?: string;
  opponentId?: number | null;
  opponentStatus?: "finished" | "bye" | "tbd" | "matched";
  opponentName?: string;
  tournamentBye?: boolean;
  locale: Pick<LocaleBundle, "code" | "format">;
}): string {
  const isJa = params.locale.code === "ja";
  if (params.opponentStatus === "finished" || params.phase === "finished") {
    return isJa ? "- 終了 -" : "- Finished -";
  }
  if (
    params.opponentStatus === "bye" ||
    params.opponentId === -1 ||
    params.tournamentBye
  ) {
    return isJa ? "- 不戦勝 -" : "- Bye -";
  }
  const trimmedName = params.opponentName?.trim();
  if (trimmedName) {
    return params.locale.format.islandName(trimmedName);
  }
  return isJa ? "- 未定 -" : "- TBD -";
}

export function HomePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { locale, resolveApiError } = useI18n();
  const homeMode = resolveHomeViewMode(searchParams.get("mode"));
  const [transparentOwnShips, setTransparentOwnShips] = useState<boolean>(() =>
    readTransparentOwnShips(),
  );
  const [shipPrefSaved, setShipPrefSaved] = useState(false);
  const [selectedSkin, setSelectedSkin] = useState<SkinKey>(() => readSkin());
  const [skinSaved, setSkinSaved] = useState(false);
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [logs, setLogs] = useState<LogEntryDto[]>([]);
  const [history, setHistory] = useState<HistoryEntryDto[]>([]);
  const [nextTimeMs, setNextTimeMs] = useState<number | null>(null);
  const [remainingText, setRemainingText] = useState("");
  const [selectedIslandId, setSelectedIslandId] = useState<string>(
    () => localStorage.getItem("islandid") ?? "",
  );
  const [viewerIslandId, setViewerIslandId] = useState<string>(
    () => localStorage.getItem("islandid") ?? "",
  );
  const [loginMode, setLoginMode] = useState<"develop" | "sight">("develop");
  const [loginPassword, setLoginPassword] = useState<string>(
    () => localStorage.getItem("password") ?? "",
  );
  const [newName, setNewName] = useState("");
  const [newOwnerName, setNewOwnerName] = useState("");
  const [newTournamentMonsterId, setNewTournamentMonsterId] = useState("1");
  const [newPassword, setNewPassword] = useState("");
  const [newPassword2, setNewPassword2] = useState("");
  const [submittingNew, setSubmittingNew] = useState(false);

  const [changeIslandId, setChangeIslandId] = useState<string>(
    () => localStorage.getItem("islandid") ?? "",
  );
  const [changeName, setChangeName] = useState("");
  const [changeOwnerName, setChangeOwnerName] = useState("");
  const [changeOldPassword, setChangeOldPassword] = useState("");
  const [changePassword, setChangePassword] = useState("");
  const [changePassword2, setChangePassword2] = useState("");
  const [changeMessage, setChangeMessage] = useState<string | null>(null);
  const [changeError, setChangeError] = useState(false);
  const [submittingChange, setSubmittingChange] = useState(false);

  const [oceanCoords, setOceanCoords] = useState<Map<number, string>>(
    () => new Map(),
  );
  const [alistAlly, setAlistAlly] = useState<number | null>(null);
  const [alistCopied, setAlistCopied] = useState(false);
  const [advancingTurn, setAdvancingTurn] = useState(false);
  const [maintenanceLocked, setMaintenanceLocked] = useState(false);
  const [campPrevPopMap, setCampPrevPopMap] = useState<Map<number, number>>(
    () => new Map(),
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const [islandsRes, logsRes, historyRes, oceanRes, campsRes] =
        await Promise.all([
          apiClient.api.islands.$get(),
          apiClient.api.logs.$get(),
          apiClient.api.history.$get(),
          apiClient.api.ocean.$get().catch(() => null),
          fetch("/api/camp").catch(() => null),
        ]);
      if ((islandsRes.status as number) === 503) {
        setMaintenanceLocked(true);
        setErrorMsg(null);
        return;
      }
      if (!islandsRes.ok) {
        setMaintenanceLocked(false);
        setErrorMsg(locale.ui.home.fetchError);
        return;
      }
      setMaintenanceLocked(false);
      const islandsData = await islandsRes.json();
      const logsData = logsRes.ok ? await logsRes.json() : [];
      const historyData = historyRes.ok ? await historyRes.json() : [];

      if (campsRes?.ok) {
        try {
          const campsJson = (await campsRes.json()) as {
            shareHistory?: Array<{
              turn: number;
              pops?: Record<string, number>;
              camps?: Array<{ ally: number; totalPop: number }>;
            }>;
            history?: Array<{
              turn: number;
              pops?: Record<string, number>;
              camps?: Array<{ ally: number; totalPop: number }>;
            }>;
          };
          const hist = campsJson.shareHistory ?? campsJson.history ?? [];
          const prevEntry = hist.length >= 2 ? hist[hist.length - 2] : hist[0];
          const prevMap = new Map<number, number>();
          if (prevEntry?.camps) {
            for (const c of prevEntry.camps) {
              prevMap.set(c.ally, c.totalPop);
            }
          } else if (prevEntry?.pops) {
            for (const [k, v] of Object.entries(prevEntry.pops)) {
              prevMap.set(Number(k), v);
            }
          }
          setCampPrevPopMap(prevMap);
        } catch {
          // ignore camp history parse error
        }
      }

      if (oceanRes?.ok) {
        const oceanJson = (await oceanRes.json()) as {
          oceanMap?: {
            size: number;
            grid: Array<Array<{ kind: number; value: number }>>;
          };
        };
        const coords = new Map<number, string>();
        if (oceanJson.oceanMap) {
          const { size, grid } = oceanJson.oceanMap;
          for (let ox = 0; ox < size; ox++) {
            for (let oy = 0; oy < size; oy++) {
              const cell = grid[ox]?.[oy];
              if (cell && cell.kind === Lands.OceanPlayer && cell.value > 0) {
                coords.set(cell.value, `(${ox},${oy})`);
              }
            }
          }
        }
        setOceanCoords(coords);
      }

      setSummary(islandsData);
      setLogs(logsData);
      setHistory(historyData);
      saveCachedSettings(islandsData.settings);

      const selectableIslands = islandsData.islands.filter(
        (item) => !isBattleFieldIsland(item),
      );
      setSelectedIslandId((prev) => {
        if (
          prev &&
          selectableIslands.some((item) => String(item.id) === prev)
        ) {
          return prev;
        }
        return "";
      });
      setViewerIslandId((prev) => {
        if (
          prev &&
          selectableIslands.some((item) => String(item.id) === prev)
        ) {
          return prev;
        }
        return selectableIslands[0] ? String(selectableIslands[0].id) : "";
      });
      setChangeIslandId((prev) => {
        if (
          prev &&
          selectableIslands.some((item) => String(item.id) === prev)
        ) {
          return prev;
        }
        return selectableIslands[0] ? String(selectableIslands[0].id) : "";
      });
    } catch {
      setErrorMsg(locale.ui.home.fetchError);
    }
  }, [locale.ui.home.fetchError]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  useEffect(() => {
    const handleSkinChange = (e: Event) => {
      const next = (e as CustomEvent<SkinKey>).detail;
      if (next && SKIN_KEYS.includes(next)) {
        setSelectedSkin(next);
      }
    };
    window.addEventListener(SKIN_CHANGE_EVENT, handleSkinChange);
    return () =>
      window.removeEventListener(SKIN_CHANGE_EVENT, handleSkinChange);
  }, []);

  useEffect(() => {
    if (!summary) return;
    const unitSec = summary.effectiveUnitTime ?? summary.settings.unitTime;
    const update = () => {
      const { nextTimeMs: computedNextMs, remainingSec } =
        computeNextUpdateTime(summary.islandLastTime, unitSec);
      setNextTimeMs(computedNextMs);
      setRemainingText(formatRemainingSeconds(remainingSec, locale));
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [summary, locale]);

  function handleOwnerSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedIslandId) return;
    const target = buildOwnerNavigationTarget({
      loginMode,
      selectedIslandId,
      viewerIslandId,
    });
    localStorage.setItem("islandid", target.storedIslandId);
    localStorage.setItem("password", loginPassword);
    if (loginMode === "sight") {
      navigate(target.url);
      return;
    }
    navigate(target.url, {
      state: {
        id: selectedIslandId,
        password: loginPassword,
      },
    });
  }

  function handleOwnerOpenNewWindow() {
    if (!selectedIslandId) return;
    const target = buildOwnerNavigationTarget({
      loginMode,
      selectedIslandId,
      viewerIslandId,
    });
    localStorage.setItem("islandid", target.storedIslandId);
    localStorage.setItem("password", loginPassword);
    window.open(target.url, OWNER_NEW_WINDOW_NAME);
  }

  function handleTransparentShipSubmit(e: FormEvent) {
    e.preventDefault();
    writeTransparentOwnShips(transparentOwnShips);
    setShipPrefSaved(true);
  }

  function handleSkinSubmit(e: FormEvent) {
    e.preventDefault();
    writeSkin(selectedSkin);
    setSkinSaved(true);
  }

  async function handleNewIslandSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmittingNew(true);
    try {
      const res = await apiClient.api.island.new.$post({
        json: buildNewIslandPayload({
          name: newName,
          ownerName: newOwnerName,
          password: newPassword,
          password2: newPassword2,
          isMonsterTournament: isMonsterTournamentGameMode(
            summary?.settings.gameMode,
            summary?.settings.tournamentMode,
          ),
          tournamentMonsterId: newTournamentMonsterId,
        }),
      });
      const data = (await res.json()) as
        | { id: number }
        | { errCode?: string; err?: string };
      if ("id" in data) {
        persistCreatedIslandSession(data.id, newPassword);
        navigate("/island/new", {
          state: {
            id: data.id,
            name: newName,
            password: newPassword,
          },
        });
      } else {
        navigate("/island/new", {
          state: {
            errCode: data.errCode,
            err: resolveApiError(data, locale.ui.home.newIslandFailed),
          },
        });
      }
    } finally {
      setSubmittingNew(false);
    }
  }

  async function handleChangeInfoSubmit(e: FormEvent) {
    e.preventDefault();
    if (!changeIslandId) return;
    setSubmittingChange(true);
    setChangeMessage(null);
    setChangeError(false);
    try {
      const res = await apiClient.api.island[":id"].change.$post({
        param: { id: changeIslandId },
        json: {
          name: changeName,
          ownerName: changeOwnerName.trim() || undefined,
          oldPassword: changeOldPassword,
          password: changePassword,
          password2: changePassword2,
        },
      });
      const body = (await res.json()) as {
        ok?: boolean;
        errCode?: string;
        err?: string;
      };
      if (res.ok) {
        setChangeName("");
        setChangeOwnerName("");
        setChangeOldPassword("");
        setChangePassword("");
        setChangePassword2("");
        setChangeMessage(locale.ui.home.changeSuccess);
        await fetchData();
      } else {
        setChangeError(true);
        setChangeMessage(resolveApiError(body, locale.ui.home.changeFailed));
      }
    } finally {
      setSubmittingChange(false);
    }
  }

  async function handleAdvanceTurn() {
    setAdvancingTurn(true);
    try {
      await apiClient.api.debug.$get();
      await fetchData();
    } finally {
      setAdvancingTurn(false);
    }
  }

  if (maintenanceLocked) {
    const isJaMaint = locale.code === "ja";
    return (
      <div className="home center my-8 space-y-3">
        <div className="big font-bold">
          {isJaMaint
            ? "只今メンテナンス中です。"
            : "The server is currently under maintenance."}
        </div>
        <div>
          {isJaMaint
            ? "暫くお待ち下さい。"
            : "Please wait a moment and try again."}
        </div>
        <div className="space-x-3 text-sm">
          <button
            type="button"
            className="classic-btn"
            onClick={() => void fetchData()}
          >
            {isJaMaint ? "再読み込み" : "Reload"}
          </button>
          <Link to="/maintenance">
            {isJaMaint ? "管理人室へ" : "Maintenance Console"}
          </Link>
        </div>
      </div>
    );
  }

  if (!summary) {
    return <div>{errorMsg ?? locale.ui.loading}</div>;
  }

  const isJa = locale.code === "ja";
  const unitSec = summary.effectiveUnitTime ?? summary.settings.unitTime;
  const resolvedNextTimeMs =
    nextTimeMs ??
    computeNextUpdateTime(summary.islandLastTime, unitSec).nextTimeMs;
  const nextTime = new Date(resolvedNextTimeMs);
  const showMoneyCol = summary.settings.hideMoneyMode !== 0;
  const normalIslands = summary.islands.filter(
    (i) => !i.isBattleField && i.id <= 90,
  );
  const bfIslands = summary.islands.filter(
    (i) => Boolean(i.isBattleField) || i.id > 90,
  );
  const isDetail = homeMode === "detail";
  const isQhako = summary.settings.ruleset === "qhako";
  const isWar = isWarSettings(summary.settings);
  const isMonsterTournament = isMonsterTournamentGameMode(
    summary.settings.gameMode,
    summary.settings.tournamentMode,
  );
  const tournamentMonsterOptions = isMonsterTournament
    ? getTournamentMonsterSelectOptions(
        summary.settings.monsterName,
        locale.monsters,
      )
    : [];
  const isTournamentMode = getTournamentSetting(summary.settings) > 0;
  const tableColumns = getHomeTableColumns({
    isQhako,
    isDetail,
    showMoneyCol,
    isWar,
    isTournament: isTournamentMode,
  });
  const detailColCount = tableColumns.length;

  const settingsExt = summary.settings;
  const isTournament = isTournamentMode;
  const allyEnabled = (settingsExt.allyFlg ?? 0) > 0 && !isTournament;
  const loginIslandSelectOptions = buildLoginIslandSelectOptions(
    summary.islands,
    {
      showAllyMarks: allyEnabled,
      formatName: locale.format.islandName,
    },
  );
  const allyDispEnabled = allyEnabled && (settingsExt.allyDisp ?? 0) > 0;
  const showDisasterHalfLife = shouldShowDisasterHalfLife(
    summary.islandTurn,
    settingsExt.disHangen,
  );
  const adminOnlyCreate = Boolean(
    summary.adminOnlyCreate ||
      settingsExt.adminOnlyCreate ||
      (settingsExt.adminMode ?? 0) > 0,
  );
  const tournamentCreateBlocked = isTournamentCreateBlocked(
    isTournament,
    summary.tournament?.phase,
  );
  const tournamentBanner = buildTournamentBanner({
    phase: summary.tournament?.phase,
    round: summary.tournament?.round,
    switchTurn: summary.tournament?.switchTurn,
    islandTurn: summary.islandTurn,
    // Perl hako-top.cgi:161-166: 予選の島数には Battle Field も含める
    normalIslandCount:
      summary.settings.ruleset === "qhako"
        ? summary.islands.length
        : normalIslands.length,
    isJa,
  });

  // Recompute/filter camp summary excluding Battle Field islands
  const filteredCampSummary = allyEnabled
    ? summary.campSummary.filter((c) => c.islandCount > 0)
    : [];

  const flexSchedule = (() => {
    if (summary.gameEnded) return [];
    const flexHours =
      settingsExt.flexTime && settingsExt.flexTime.length > 0
        ? settingsExt.flexTime
        : settingsExt.flexTimeSet || isTournament
          ? [Math.max(1, Math.round(unitSec / 3600))]
          : [];
    if (!settingsExt.flexTimeSet && !isTournament) return [];
    const turnIndex = isTournament
      ? (summary.tournament?.turnCount ?? 0)
      : summary.islandTurn;
    return buildUpdateScheduleTimes(
      summary.islandLastTime,
      flexHours,
      turnIndex,
    );
  })();

  function renderIslandRows(list: NonNullable<typeof summary>["islands"]) {
    return list.map((island) => {
      const scale = formatIslandScale(island, locale);
      const parsedPrize = parsePrize(island.prize);
      const monsterIcons: number[] = [];
      let monsterTitle = "";
      summary?.settings.monsterName.forEach((mName, mIdx) => {
        if (hasMonsterPrize(parsedPrize, mIdx)) {
          const localizedName = locale.monsters[mIdx] ?? mName;
          monsterTitle += `[${localizedName}] `;
          monsterIcons.push(mIdx);
        }
      });
      const maxMonster =
        monsterIcons.length > 0 ? monsterIcons[monsterIcons.length - 1] : -1;
      const sourceComment = isDetail
        ? (island.fullComment ?? island.comment)
        : island.comment;
      const commentText =
        !sourceComment || sourceComment === "(未登録)"
          ? locale.ui.home.commentUnregistered
          : sourceComment;
      const turnPrizeCount = parsedPrize.turns.length;
      const vprizeItems = isDetail
        ? getVprizeIconItems(island.vprizes, isJa)
        : [];
      const presentItems = isDetail
        ? getPresentIconItems(island.presents, locale.ui.loginPage.presentNames)
        : [];
      const islandExt = island as typeof island & {
        turnsu?: number;
        prevRank?: number;
        winP?: number;
        loseP?: number;
        possess?: number;
      };
      const protMark = summary
        ? getProtectionMark(islandExt, summary.settings)
        : "○";
      const campMark =
        allyEnabled && (island.ally ?? 0) > 0
          ? (CAMP_MARKS[island.ally ?? 0] ?? "")
          : "";
      const weatherInfo = parseWeather(island.weather ?? 14);
      const weatherText =
        locale.ui.header.weatherNames[weatherInfo.today] ?? "";
      const ownerLink = buildOwnerProfileLink(island.id, island.ownerName);

      const monsterFound = formatMonsterFound(
        summary?.settings.ruleset,
        island.monsterCount,
        isJa,
      );
      const rankSubText = resolveHomeRankSubText(
        summary?.settings.ruleset,
        islandExt,
      );

      return (
        <Fragment key={`island-${island.id}`}>
          <tr>
            <td className="rank center" rowSpan={2}>
              {island.rank}
              {rankSubText && (
                <span className="text-xs font-normal">{rankSubText}</span>
              )}
            </td>
            <td rowSpan={2}>
              {campMark && <b className="mr-1">{campMark}</b>}
              <Link
                to={`/island/${island.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className={island.absent > 0 ? "name-absent" : "name"}
              >
                {locale.format.islandName(island.name)}
                {island.absent > 0 && `(${island.absent})`}
              </Link>
              {monsterFound && <b>{monsterFound}</b>}
              {island.predelete && (
                <span className="ml-1 text-xs font-bold text-[#cc0000]">
                  {isJa ? "【管理人あずかり】" : "[Admin Custody]"}
                </span>
              )}
              {island.tournamentBye && (
                <span className="ml-1 text-xs font-bold text-[#006699]">
                  {isJa ? "【不戦勝】" : "[Bye]"}
                </span>
              )}
              {(isQhako || (island.commentLabels?.length ?? 0) > 0) &&
                resolveCommentLabelBadges(island.commentLabels, isJa).map(
                  (badge) =>
                    badge.image ? (
                      <img
                        key={`lbl-${island.id}-${badge.key}`}
                        src={badge.image}
                        alt={badge.text}
                        title={badge.text}
                        height={16}
                        className="ml-1 inline-block align-middle h-4 w-auto max-w-none"
                      />
                    ) : (
                      <span
                        key={`lbl-${island.id}-${badge.key}`}
                        className="ml-1 text-xs px-1 border border-[var(--border-color)]"
                      >
                        {badge.text}
                      </span>
                    ),
                )}
              <br />
              {/* ターン杯集約表示（段階アイコン） */}
              {turnPrizeCount > 0 && (
                <span
                  title={parsedPrize.turns
                    .map((t) => locale.format.turnPrize(t))
                    .join(", ")}
                  className="inline-flex items-center mr-1 text-xs"
                >
                  <img
                    src={
                      turnPrizeCount >= 5
                        ? "/img/prize00.gif"
                        : turnPrizeCount >= 3
                          ? "/img/prize.gif"
                          : "/img/prize0.gif"
                    }
                    alt="Turn Prize"
                    width={16}
                    height={16}
                    className="prize-icon"
                  />
                  {turnPrizeCount > 1 && (
                    <span className="sr-only">×{turnPrizeCount}</span>
                  )}
                </span>
              )}
              {/* 賞アイコンの表示 (prize1..10 + prize11) */}
              {Array.from({ length: 10 }, (_, idx) => idx + 1).map((p) => {
                const bit = 1 << (p - 1);
                if (!(parsedPrize.flags & bit)) return null;
                const label =
                  locale.prizes[p] ??
                  summary?.settings.prize[p] ??
                  (p === 10 ? (isJa ? "宇宙賞" : "Space Prize") : "");
                return (
                  <img
                    key={`flag-prize-${island.id}-${p}`}
                    src={`/img/prize${p}.gif`}
                    alt={label}
                    title={label}
                    width={16}
                    height={16}
                    className="prize-icon"
                  />
                );
              })}
              {hasPrize11Flag(parsedPrize.flags) && (
                <img
                  key={`flag-prize-${island.id}-11`}
                  src="/img/prize11.gif"
                  alt={
                    locale.prizes[11] ??
                    summary?.settings.prize[11] ??
                    (isJa ? "究想いのら賞" : "K-Inora Prize")
                  }
                  title={
                    locale.prizes[11] ??
                    summary?.settings.prize[11] ??
                    (isJa ? "究想いのら賞" : "K-Inora Prize")
                  }
                  width={16}
                  height={16}
                  className="prize-icon"
                />
              )}
              {/* 倒した怪獣リスト */}
              {maxMonster !== -1 && (
                <img
                  src={`/img/${summary?.settings.monsterImage[maxMonster]}`}
                  alt={monsterTitle.trim()}
                  title={monsterTitle.trim()}
                  width={16}
                  height={16}
                  className="prize-icon"
                />
              )}
            </td>
            {tableColumns.map((colKey) => {
              switch (colKey) {
                case "opponent":
                  return (
                    <td key={colKey}>
                      {isTournamentMode
                        ? formatTournamentOpponentLabel({
                            phase: summary?.tournament?.phase,
                            opponentId: island.tournamentOpponentId,
                            opponentStatus: island.tournamentOpponentStatus,
                            opponentName: island.tournamentOpponentName,
                            tournamentBye: island.tournamentBye,
                            locale,
                          })
                        : "-"}
                    </td>
                  );
                case "ocean":
                  return (
                    <td key={colKey} className="center">
                      {oceanCoords.get(island.id) ?? "-"}
                    </td>
                  );
                case "weather":
                  return (
                    <td key={colKey} className="center">
                      <span className="inline-flex items-center gap-1">
                        <img
                          src={
                            WEATHER_ICON_URLS[weatherInfo.today] ??
                            WEATHER_ICON_URLS[1]
                          }
                          alt={weatherText}
                          width={16}
                          height={16}
                          className="w-4 h-4 inline-block"
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                          }}
                        />
                        <span>{weatherText || "-"}</span>
                      </span>
                    </td>
                  );
                case "pop":
                  return (
                    <td key={colKey}>
                      {locale.format.popWithUnit(island.pop)}
                      {isDetail && (island.spacePop ?? 0) > 0 && (
                        <div className="text-[11px] opacity-80">
                          ({locale.format.popWithUnit(island.spacePop ?? 0)})
                        </div>
                      )}
                    </td>
                  );
                case "area":
                  return (
                    <td key={colKey}>{locale.format.area(island.area)}</td>
                  );
                case "money":
                  return (
                    <td key={colKey}>
                      {locale.format.publicMoney(island.money) ?? ""}
                    </td>
                  );
                case "food":
                  return (
                    <td key={colKey}>{locale.format.food(island.food)}</td>
                  );
                case "warExp":
                  return (
                    <td key={colKey} className="center">
                      {island.warExp ?? 0}
                    </td>
                  );
                case "protection":
                  return (
                    <td key={colKey} className="center">
                      {protMark}
                    </td>
                  );
                case "monsters":
                  return (
                    <td key={colKey} className="center">
                      {island.monsterCount ?? 0}
                    </td>
                  );
                case "farm":
                  return <td key={colKey}>{scale.farm}</td>;
                case "factory":
                  return <td key={colKey}>{scale.factory}</td>;
                case "comm":
                  return (
                    <td key={colKey}>
                      {locale.format.scale(island.tower ?? 0)}
                    </td>
                  );
                case "mountain":
                  return <td key={colKey}>{scale.mountain}</td>;
                case "vprizes":
                  return (
                    <td key={colKey} className="center">
                      {vprizeItems.length > 0
                        ? vprizeItems.map((vp) => (
                            <span
                              key={`vp-${island.id}-${vp.index}`}
                              className="inline-flex items-center mr-0.5 text-xs"
                              title={vp.title}
                            >
                              <img
                                src={`/img/${vp.icon}`}
                                alt={vp.name}
                                title={vp.title}
                                width={16}
                                height={16}
                                className="prize-icon"
                                onError={(e) => {
                                  e.currentTarget.style.display = "none";
                                }}
                              />
                              {vp.count > 1 && <span>×{vp.count}</span>}
                            </span>
                          ))
                        : "　"}
                    </td>
                  );
                case "presents":
                  return (
                    <td key={colKey} className="center">
                      {presentItems.length > 0
                        ? presentItems.map((item) => (
                            <img
                              key={`pre-${island.id}-${item.index}`}
                              src={`/img/${item.icon}`}
                              alt={item.alt}
                              title={item.title}
                              width={16}
                              height={16}
                              className="prize-icon mr-0.5"
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                            />
                          ))
                        : "　"}
                    </td>
                  );
                case "owner":
                  return (
                    <td key={colKey}>
                      {ownerLink ? (
                        <Link
                          to={ownerLink.to}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline"
                        >
                          {ownerLink.label}
                        </Link>
                      ) : (
                        "-"
                      )}
                    </td>
                  );
                case "wlPoints":
                  return (
                    <td key={colKey} className="center">
                      {`${islandExt.winP ?? 0}/${islandExt.loseP ?? 0}`}
                    </td>
                  );
                case "possess":
                  return (
                    <td key={colKey} className="center">
                      {resolveIslandPossessCount(
                        islandExt.possess,
                        summary?.settings.islandSize ?? 12,
                      )}
                    </td>
                  );
                default:
                  return null;
              }
            })}
          </tr>
          <tr>
            <td
              className="center text-xs"
              title={isJa ? "経過ターン数" : "Island Turns"}
            >
              {islandExt.turnsu ?? 0}
            </td>
            <td
              colSpan={Math.max(1, detailColCount - 1)}
              className="comment-cell"
            >
              {ownerLink ? (
                <>
                  <Link
                    to={ownerLink.to}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="comment-label underline"
                  >
                    {ownerLink.label}
                  </Link>
                  {" : "}
                </>
              ) : (
                <span className="comment-label">
                  {locale.ui.home.commentLabel}
                </span>
              )}
              {commentText}
            </td>
          </tr>
        </Fragment>
      );
    });
  }

  const isIslandFull = normalIslands.length >= summary.settings.maxIsland;

  if (homeMode === "settings") {
    return (
      <div className="home">
        {errorMsg && <p className="err">{errorMsg}</p>}

        <div className="flex flex-wrap items-baseline gap-4 my-2">
          <h1 className="m-0">{locale.ui.home.modeSettings}</h1>
          <Link to="/">
            {isJa ? "通常の一覧画面に戻る" : "Back to Island List"}
          </Link>
        </div>

        <hr />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-10 items-start">
          <section id="changeInfo">
            <h1>{locale.ui.home.changeHeading}</h1>
            <p>
              {locale.ui.home.changeCostNotice(
                locale.format.money(summary.settings.costChangeName),
              )}
            </p>
            {changeMessage && (
              <p className={changeError ? "err" : ""}>{changeMessage}</p>
            )}
            <form onSubmit={handleChangeInfoSubmit}>
              <div>{locale.ui.home.changeIslandPrompt}</div>
              <select
                name="islandid"
                value={changeIslandId}
                onChange={(e) => setChangeIslandId(e.target.value)}
                disabled={loginIslandSelectOptions.length === 0}
              >
                {loginIslandSelectOptions.length === 0 ? (
                  <option value="">{locale.ui.home.noIslandsOption}</option>
                ) : (
                  loginIslandSelectOptions.map((opt) => (
                    <option key={opt.id} value={String(opt.id)}>
                      {opt.label}
                    </option>
                  ))
                )}
              </select>
              <div>{locale.ui.home.changeNamePrompt}</div>
              <input
                type="text"
                name="islandname"
                value={changeName}
                onChange={(e) => setChangeName(e.target.value)}
              />
              {locale.ui.home.changeNameSuffix}
              <div>
                {isJa
                  ? "どんなオーナー名に変えますか？(変更する場合のみ)"
                  : "New Owner Name (optional)"}
              </div>
              <input
                type="text"
                name="ownername"
                maxLength={40}
                value={changeOwnerName}
                onChange={(e) => setChangeOwnerName(e.target.value)}
              />
              <div>{locale.ui.home.changeOldPasswordPrompt}</div>
              <input
                type="password"
                name="oldpass"
                value={changeOldPassword}
                onChange={(e) => setChangeOldPassword(e.target.value)}
              />
              <div>{locale.ui.home.changeNewPasswordPrompt}</div>
              <input
                type="password"
                name="password"
                value={changePassword}
                onChange={(e) => setChangePassword(e.target.value)}
              />
              <div>{locale.ui.home.changeNewPasswordConfirmPrompt}</div>
              <input
                type="password"
                name="password2"
                value={changePassword2}
                onChange={(e) => setChangePassword2(e.target.value)}
              />
              <br />
              <input
                type="submit"
                value={
                  submittingChange
                    ? locale.ui.home.changeSubmitting
                    : locale.ui.home.changeSubmit
                }
                name="ChangeInfoButton"
                disabled={!changeIslandId || submittingChange}
              />
            </form>
          </section>

          <section id="newIsland">
            <h1>{locale.ui.home.newIslandHeading}</h1>
            {adminOnlyCreate ? (
              <p>
                {isJa
                  ? "当箱庭では不適当な島名などの事前チェックを行っています。参加希望の方は、管理人まで島名とパスワードをご連絡ください。"
                  : "New island creation is currently restricted to the administrator."}
              </p>
            ) : tournamentCreateBlocked ? (
              <p>
                {summary.tournament?.phase === "finished"
                  ? isJa
                    ? "トーナメント終了のため、新規参入は停止中です。"
                    : "New island registration is closed because the tournament has ended."
                  : isJa
                    ? "トーナメント本戦期間中のため、新規参入は停止中です。"
                    : "New island registration is closed during tournament main phases."}
              </p>
            ) : !isIslandFull ? (
              <form onSubmit={handleNewIslandSubmit}>
                <div>{locale.ui.home.newIslandNamePrompt}</div>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
                {locale.ui.home.newIslandSuffix}
                <div>
                  {isJa ? "オーナー名(省略可)" : "Owner Name (optional)"}
                </div>
                <input
                  type="text"
                  maxLength={40}
                  value={newOwnerName}
                  onChange={(e) => setNewOwnerName(e.target.value)}
                />
                {isMonsterTournament && (
                  <>
                    <div>{locale.ui.home.newIslandTournamentMonsterPrompt}</div>
                    <select
                      name="TOURNAMENTMONS"
                      value={newTournamentMonsterId}
                      onChange={(e) =>
                        setNewTournamentMonsterId(e.target.value)
                      }
                    >
                      {tournamentMonsterOptions.map((opt) => (
                        <option key={opt.id} value={String(opt.id)}>
                          {opt.name}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                <div>{locale.ui.home.newIslandPasswordPrompt}</div>
                <input
                  type="password"
                  name="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
                <div>{locale.ui.home.newIslandPasswordConfirmPrompt}</div>
                <input
                  type="password"
                  name="password2"
                  value={newPassword2}
                  onChange={(e) => setNewPassword2(e.target.value)}
                />
                <br />
                <input
                  type="submit"
                  value={locale.ui.home.newIslandSubmit}
                  disabled={submittingNew}
                />
              </form>
            ) : (
              <p>{locale.ui.home.newIslandFull}</p>
            )}
          </section>
        </div>

        <hr />

        <section id="myShipImgMode">
          <form onSubmit={handleTransparentShipSubmit}>
            <h1>
              {isJa
                ? "自島の船の画像の周囲を透過させて区別しやすくするかどうかの設定"
                : "Own Ship Transparency Setting"}
            </h1>
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <label>
                <input
                  type="radio"
                  name="RMYSHIP"
                  value="0"
                  checked={transparentOwnShips}
                  onChange={() => {
                    setTransparentOwnShips(true);
                    setShipPrefSaved(false);
                  }}
                />{" "}
                {isJa ? "透過させる" : "Transparent"}
              </label>
              <label>
                <input
                  type="radio"
                  name="RMYSHIP"
                  value="1"
                  checked={!transparentOwnShips}
                  onChange={() => {
                    setTransparentOwnShips(false);
                    setShipPrefSaved(false);
                  }}
                />{" "}
                {isJa ? "透過させない" : "Opaque"}
              </label>
              <input
                type="submit"
                value={isJa ? "変更する" : "Save"}
                name="MyShipImgMode"
              />
              {shipPrefSaved && (
                <span className="text-xs">
                  {isJa ? "設定を保存しました" : "Saved"}
                </span>
              )}
            </div>
          </form>
        </section>

        <hr />

        <section id="hakoSkin">
          <h1>{isJa ? "スタイルシートの設定" : "Stylesheet Setting"}</h1>
          <div className="mb-1 text-sm">
            {isJa ? "現在の設定" : "Current"} <b>[</b>{" "}
            {locale.ui.layout.skins[selectedSkin]} <b>]</b>
          </div>
          <form
            onSubmit={handleSkinSubmit}
            className="flex flex-wrap items-center gap-2"
          >
            <select
              name="SKIN"
              value={selectedSkin}
              onChange={(e) => {
                setSelectedSkin(e.target.value as SkinKey);
                setSkinSaved(false);
              }}
            >
              {SKIN_KEYS.map((key) => (
                <option key={key} value={key}>
                  {locale.ui.layout.skins[key]}
                </option>
              ))}
            </select>
            <input type="submit" value={isJa ? "設定" : "Apply"} />
            {skinSaved && (
              <span className="text-xs">
                {isJa ? "設定を保存しました" : "Saved"}
              </span>
            )}
          </form>
        </section>
      </div>
    );
  }

  return (
    <div className="home">
      {errorMsg && <p className="err">{errorMsg}</p>}

      {summary.gameEnded && (
        <div className="p-2 mb-2 border-2 border-[var(--border-color)] font-bold">
          {locale.ui.home.gameEndedBanner(summary.gameWinnerName ?? "")}
        </div>
      )}

      {summary.settings.debug > 0 && (
        <div className="mb-2">
          <button
            type="button"
            className="classic-btn"
            onClick={handleAdvanceTurn}
            disabled={advancingTurn}
          >
            {advancingTurn
              ? locale.ui.home.advancingTurn
              : locale.ui.home.advanceTurn}
          </button>
        </div>
      )}

      <div id="Turn">
        <h1>
          {locale.format.turn(summary.islandTurn)}
          {summary.settings.lastTurn > 0 &&
            summary.islandTurn < summary.settings.lastTurn && (
              <span>／{summary.settings.lastTurn}</span>
            )}
          {summary.settings.ruleset === "qhako" && (
            <span className="ml-2 text-sm font-normal">
              ({formatHomeMonthName(summary.islandTurn, isJa)})
            </span>
          )}
        </h1>
      </div>

      {tournamentBanner && (
        <div
          id="fightmode"
          className="p-2 mb-2 border border-[var(--border-color)] text-sm font-bold"
        >
          <span className={tournamentBanner.phaseColorClass}>
            {tournamentBanner.phaseLabel}
          </span>
          {tournamentBanner.detailText && (
            <span> {tournamentBanner.detailText}</span>
          )}{" "}
          [
          <Link
            to={tournamentBanner.fightLogPath}
            target="_blank"
            rel="noopener noreferrer"
          >
            {tournamentBanner.fightLogLabel}
          </Link>
          ]
        </div>
      )}

      <div id="nexttime" className="nexttime">
        <span>
          {locale.ui.home.nextUpdatePrefix}
          {summary.gameEnded
            ? isJa
              ? "更新無し"
              : "No further updates"
            : nextTime.toLocaleString(locale.dateLocale)}
        </span>{" "}
        {!summary.gameEnded && <span id="remainingtime">{remainingText}</span>}
        {flexSchedule.length > 0 && (
          <div className="text-xs mt-1">
            {isJa
              ? `更新頻度 ${flexSchedule.length}回／日( `
              : `Update Schedule (${flexSchedule.length}/day): `}
            {flexSchedule.map((slot, idx) => (
              <span key={`sched-${idx}`} className="mr-2">
                {slot.isNext ? <b>{slot.label}</b> : slot.label}
              </span>
            ))}
            {isJa ? ")" : ""}
          </div>
        )}
      </div>

      <hr />

      <div className="flex flex-wrap gap-10 items-start">
        <section id="myIsland">
          <h1>{locale.ui.home.loginHeading}</h1>
          <form onSubmit={handleOwnerSubmit}>
            <div>{locale.ui.home.loginIslandPrompt}</div>
            <select
              value={selectedIslandId}
              onChange={(e) => setSelectedIslandId(e.target.value)}
              disabled={loginIslandSelectOptions.length === 0}
            >
              {loginIslandSelectOptions.length === 0 ? (
                <option value="">{locale.ui.home.noIslandsOption}</option>
              ) : (
                <>
                  <option value="">
                    {isJa ? "-島を選択して下さい-" : "-Select Island-"}
                  </option>
                  {loginIslandSelectOptions.map((opt) => (
                    <option key={opt.id} value={String(opt.id)}>
                      {opt.label}
                    </option>
                  ))}
                </>
              )}
            </select>
            <div>
              {isJa
                ? "あなたの島の名前は？"
                : "Your Island (for Sightseeing Mode)"}
            </div>
            <select
              name="PISLANDID"
              value={viewerIslandId}
              onChange={(e) => setViewerIslandId(e.target.value)}
              disabled={loginIslandSelectOptions.length === 0}
            >
              {loginIslandSelectOptions.length === 0 ? (
                <option value="">{locale.ui.home.noIslandsOption}</option>
              ) : (
                loginIslandSelectOptions.map((opt) => (
                  <option key={`viewer-${opt.id}`} value={String(opt.id)}>
                    {opt.label}
                  </option>
                ))
              )}
            </select>
            <div>{locale.ui.home.loginPasswordPrompt}</div>
            <input
              type="password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
            />
            <div className="my-1 space-x-3 text-sm">
              <label>
                <input
                  type="radio"
                  name="DEVELOPEMODE"
                  value="DEVELOPE"
                  checked={loginMode === "develop"}
                  onChange={() => setLoginMode("develop")}
                />{" "}
                {isJa ? "開発モード" : "Develop Mode"}
              </label>
              <label>
                <input
                  type="radio"
                  name="DEVELOPEMODE"
                  value="SIGHT"
                  checked={loginMode === "sight"}
                  onChange={() => setLoginMode("sight")}
                />{" "}
                {isJa ? "観光モード" : "Sightseeing Mode"}
              </label>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <input
                type="submit"
                value={locale.ui.home.loginSubmit}
                disabled={!selectedIslandId}
              />
              <button
                type="button"
                className="classic-btn"
                onClick={handleOwnerOpenNewWindow}
                disabled={!selectedIslandId}
              >
                {locale.ui.home.loginSubmitNewWindow}
              </button>
            </div>
          </form>
        </section>

        <section id="topInfoLinks" className="space-y-2.5 text-sm">
          <h1>
            {isJa ? "設定変更や各種情報を表示" : "Settings & Information"}
          </h1>
          <div>
            [<Link to="/?mode=settings">{locale.ui.home.modeSettings}</Link>
            {isIslandFull && (isJa ? "（満杯）" : " (Full)")}]
          </div>
          <div>
            [
            <Link to="/history" target="_blank" rel="noopener noreferrer">
              {isJa ? "過去の出来事のログ" : "Event Logs"}
            </Link>
            {" ／ "}
            <Link to="/history" target="_blank" rel="noopener noreferrer">
              {isJa ? "過去の天気" : "Weather History"}
            </Link>
            {" ／ "}
            <Link to="/history" target="_blank" rel="noopener noreferrer">
              {isJa ? "統計" : "Statistics"}
            </Link>
            ]
          </div>
          <div>
            [
            <Link to="/profiles" target="_blank" rel="noopener noreferrer">
              {isJa ? "プロファイル(島主の情報)" : "Profiles (Owners)"}
            </Link>
            {" ／ "}
            <Link to="/exchange" target="_blank" rel="noopener noreferrer">
              {isJa ? "資源取引所" : "Resource Exchange"}
            </Link>
            ]
          </div>
          <div>
            [
            <Link to="/ranking" target="_blank" rel="noopener noreferrer">
              {isJa ? "倒した怪獣数などのランキング" : "Monster Kill Rankings"}
            </Link>
            {" ／ "}
            <Link to="/ranking" target="_blank" rel="noopener noreferrer">
              {isJa ? "歴代最多人口のランキング表示" : "All-Time Pop Rankings"}
            </Link>
            ]
          </div>
          <div>
            [
            <Link to="/rules" target="_blank" rel="noopener noreferrer">
              {isJa ? "設定一覧" : "Game Rules & Settings"}
            </Link>
            ]
          </div>
        </section>
      </div>

      <hr />

      {summary.settings.ruleset === "qhako" &&
        allyEnabled &&
        filteredCampSummary.length > 0 && (
          <div id="campInfo" className="mb-3">
            <h1>{isJa ? "各陣営の状況" : "Camp Summary"}</h1>
            <table className="text-xs">
              <thead>
                <tr>
                  <th>{isJa ? "順位" : "Rank"}</th>
                  <th>{isJa ? "グループ" : "Camp"}</th>
                  <th>{isJa ? "島数" : "Islands"}</th>
                  <th>{isJa ? "総人口" : "Total Pop"}</th>
                  <th>{isJa ? "占有率" : "Share"}</th>
                  <th>{isJa ? "総領土" : "Total Area"}</th>
                  <th>{isJa ? "総経済力" : "Economy"}</th>
                  <th>{isJa ? "総軍事力" : "Military"}</th>
                  <th>{isJa ? "一覧" : "List"}</th>
                </tr>
              </thead>
              <tbody>
                {filteredCampSummary.map((c, idx) => {
                  const camp = getCampDisplay(c.ally, isJa);
                  const cExt = c as typeof c & { prevTotalPop?: number };
                  const prevPop =
                    cExt.prevTotalPop ?? campPrevPopMap.get(c.ally);
                  const trend = getCampPopTrend(
                    prevPop,
                    c.totalPop,
                    summary.islandTurn,
                    (
                      settingsExt as typeof settingsExt & {
                        turnPrizeVarious?: number;
                      }
                    ).turnPrizeVarious ?? 20,
                  );
                  return (
                    <tr key={`camp-sum-${c.ally}`}>
                      <td className="center">{idx + 1}</td>
                      <td>
                        {camp.mark && <b className="mr-1">{camp.mark}</b>}
                        {camp.name}
                      </td>
                      <td className="center">{c.islandCount}</td>
                      <td>
                        {locale.format.popWithUnit(c.totalPop)}{" "}
                        {trend && <b>{trend}</b>}
                      </td>
                      <td className="center">{c.sharePercent}%</td>
                      <td>{locale.format.area(c.totalArea)}</td>
                      <td>{locale.format.money(c.totalMoney)}</td>
                      <td className="center">{c.totalMilitary}P</td>
                      <td className="center">
                        <button
                          type="button"
                          className="classic-btn text-xs"
                          onClick={() => {
                            setAlistAlly((prev) =>
                              prev === c.ally ? null : c.ally,
                            );
                            setAlistCopied(false);
                          }}
                        >
                          alist
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="mt-1 text-xs space-x-2">
              <span>
                [
                <Link to="/history" target="_blank" rel="noopener noreferrer">
                  {isJa ? "過去のデータ" : "Past Data"}
                </Link>
                ]
              </span>
              {allyDispEnabled && (
                <span>
                  [<Link to="/camp">{isJa ? "陣営作戦本部" : "Camp HQ"}</Link>]
                </span>
              )}
            </div>
            {alistAlly !== null && (
              <div className="mt-2 p-2 border border-[var(--border-color)] bg-[var(--panel-bg)] text-xs">
                <div className="flex items-center justify-between mb-1">
                  <strong>
                    {(() => {
                      const camp = getCampDisplay(
                        alistAlly,
                        locale.code === "ja",
                      );
                      return `${camp.mark ? `${camp.mark} ` : ""}${camp.name} ${locale.code === "ja" ? "所属一覧 (TSV)" : "Members (TSV)"}`;
                    })()}
                  </strong>
                  <div className="space-x-1">
                    <button
                      type="button"
                      className="classic-btn"
                      onClick={() => {
                        const tsv = formatCampAlistTsv(
                          alistAlly,
                          summary.islands,
                          locale,
                        );
                        void navigator.clipboard
                          ?.writeText(tsv)
                          .then(() => setAlistCopied(true))
                          .catch(() => {});
                      }}
                    >
                      {alistCopied
                        ? locale.code === "ja"
                          ? "コピー済み"
                          : "Copied"
                        : locale.code === "ja"
                          ? "クリップボードにコピー"
                          : "Copy TSV"}
                    </button>
                    <button
                      type="button"
                      className="classic-btn"
                      onClick={() => setAlistAlly(null)}
                    >
                      ×
                    </button>
                  </div>
                </div>
                <textarea
                  readOnly
                  rows={5}
                  className="w-full font-mono text-xs"
                  value={formatCampAlistTsv(alistAlly, summary.islands, locale)}
                />
              </div>
            )}
            <hr />
          </div>
        )}

      <div id="islandView">
        <h1>
          {locale.ui.home.islandsHeading}
          {summary.settings.ruleset === "qhako" && showDisasterHalfLife && (
            <span className="ml-3 text-base font-normal">
              {isJa ? "災害率半減中" : "(Disaster Half-Life)"}
            </span>
          )}
        </h1>
        <p className="mb-1">
          {locale.ui.home.islandsHintBefore}
          <b>{locale.ui.home.islandsHintBold}</b>
          {locale.ui.home.islandsHintAfter} [
          <Link to={isDetail ? "/" : "/?mode=detail"}>
            {isDetail ? locale.ui.home.modeSimple : locale.ui.home.modeDetail}
          </Link>
          ]{" "}
          {summary.settings.ruleset === "qhako" && (
            <>
              [
              <Link to="/monsters">
                {isJa
                  ? "怪獣バトル　所持怪獣一覧"
                  : "Monster Battle - Owned Monsters"}
              </Link>
              ]
            </>
          )}
        </p>
        {summary.settings.ruleset === "qhako" && (
          <div className="mb-1 space-x-2">
            <span>
              [
              <Link to="/ocean">
                {isJa ? "諸島周辺の海域" : "Surrounding Ocean"}
              </Link>
              ]
            </span>
            <span>
              [<Link to="/space">{isJa ? "宇宙へ" : "To Space"}</Link>
              {summary.solarWind.active && (
                <span>
                  (<b>{isJa ? "太陽風発生中" : "Solar Wind Active"}</b>)
                </span>
              )}
              ]
            </span>
          </div>
        )}
        <table>
          <thead>
            <tr>
              <th>{locale.ui.home.colRank}</th>
              <th>{locale.ui.home.colIsland}</th>
              {tableColumns.map((colKey) => {
                switch (colKey) {
                  case "opponent":
                    return <th key={colKey}>{locale.ui.home.colOpponent}</th>;
                  case "ocean":
                    return (
                      <th key={colKey}>
                        {locale.code === "ja" ? "海域" : "Ocean"}
                      </th>
                    );
                  case "weather":
                    return <th key={colKey}>{locale.ui.home.colWeather}</th>;
                  case "pop":
                    return <th key={colKey}>{locale.ui.home.colPop}</th>;
                  case "area":
                    return <th key={colKey}>{locale.ui.home.colArea}</th>;
                  case "money":
                    return <th key={colKey}>{locale.ui.home.colMoney}</th>;
                  case "food":
                    return <th key={colKey}>{locale.ui.home.colFood}</th>;
                  case "warExp":
                    return <th key={colKey}>{locale.ui.home.colWarExp}</th>;
                  case "protection":
                    return <th key={colKey}>{locale.ui.home.colProtection}</th>;
                  case "monsters":
                    return <th key={colKey}>{locale.ui.home.colMonsters}</th>;
                  case "farm":
                    return <th key={colKey}>{locale.ui.home.colFarm}</th>;
                  case "factory":
                    return <th key={colKey}>{locale.ui.home.colFactory}</th>;
                  case "comm":
                    return (
                      <th key={colKey}>
                        {locale.code === "ja" ? "商業" : "Comm"}
                      </th>
                    );
                  case "mountain":
                    return <th key={colKey}>{locale.ui.home.colMountain}</th>;
                  case "vprizes":
                    return (
                      <th key={colKey}>{isJa ? "部門賞" : "Dept. Prizes"}</th>
                    );
                  case "presents":
                    return (
                      <th key={colKey}>{isJa ? "プレゼント" : "Presents"}</th>
                    );
                  case "owner":
                    return <th key={colKey}>{locale.ui.home.colOwner}</th>;
                  case "wlPoints":
                    return (
                      <th key={colKey}>
                        {locale.code === "ja" ? "勝P/負P" : "W/L P"}
                      </th>
                    );
                  case "possess":
                    return (
                      <th key={colKey}>
                        {locale.code === "ja" ? "占有数" : "Occ"}
                      </th>
                    );
                  default:
                    return null;
                }
              })}
            </tr>
          </thead>
          <tbody>{renderIslandRows(normalIslands)}</tbody>
        </table>

        {bfIslands.length > 0 && (
          <div id="islandViewBf" className="mt-3">
            <h2>{isJa ? "Battle Fieldの状況" : locale.ui.home.bfHeading}</h2>
            <table>
              <thead>
                <tr>
                  <th>{locale.ui.home.colRank}</th>
                  <th>ID</th>
                  <th>{locale.ui.home.colIsland}</th>
                  <th>{isJa ? "座標" : "Coords"}</th>
                  <th>{isJa ? "コメント" : "Comment"}</th>
                </tr>
              </thead>
              <tbody>
                {bfIslands.map((bf) => {
                  const bfOwnerLink = buildOwnerProfileLink(
                    bf.id,
                    bf.ownerName,
                  );
                  return (
                    <tr key={`bf-${bf.id}`}>
                      <td className="rank center">★</td>
                      <td className="center">{bf.id}</td>
                      <td>
                        <Link
                          to={`/island/${bf.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="name"
                        >
                          {locale.format.islandName(bf.name)}
                        </Link>
                      </td>
                      <td className="center">
                        {oceanCoords.get(bf.id) ?? "-"}
                      </td>
                      <td>
                        {bfOwnerLink && (
                          <>
                            <Link
                              to={bfOwnerLink.to}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="underline"
                            >
                              {bfOwnerLink.label}
                            </Link>
                            {" : "}
                          </>
                        )}
                        {bf.comment || locale.ui.home.commentUnregistered}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <hr />

      <div id="RecentlyLog">
        <h1>{locale.ui.home.recentLogsHeading}</h1>
        <div className="mb-2 text-sm">
          [
          <Link to="/history" target="_blank" rel="noopener noreferrer">
            {isJa
              ? `過去${summary.settings.topLogTurn}ターン分のログを表示`
              : `View Past ${summary.settings.topLogTurn} Turns Logs`}
          </Link>
          ]
        </div>
        <LogList logs={logs} />
      </div>

      <hr />

      <h1>{locale.ui.home.historyHeading}</h1>
      <div>
        {history.length === 0 ? (
          <div>{locale.ui.noRecords}</div>
        ) : (
          history
            .slice()
            .reverse()
            .map((item, idx) => (
              <div key={`his-${item.turn}-${idx}`}>
                <span className="number">
                  {locale.ui.logList.turnPrefix(item.turn)}
                </span>
                {locale.ui.logList.separator}
                {renderHistoryEntry(item.log, locale)}
              </div>
            ))
        )}
      </div>
    </div>
  );
}
