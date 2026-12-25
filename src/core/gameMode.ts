import type {
  GameModeFlags,
  TournamentMatchRecord,
  TournamentPhase,
} from "./community";
import { cleanupExchangeForRemovedIslands } from "./community";
import coms from "./coms";
import type Hakojima from "./Hakojima";
import { replaceLandPreservingNation } from "./hex";
import * as Island from "./Island";
import { pushHistoryEvent } from "./queries";
import settings, { type GameMode, isQhakoRuleset } from "./settings";
import { oceanMente } from "./turn/submaps";

// 簡易トーナメント Perl qhako 5.54 デフォルト定数 (hako-init.cgi:131-148)
export const TOURNAMENT_QUALIFYING_MAX = 16;
export const TOURNAMENT_QUALIFYING_TURN = 48;
export const TOURNAMENT_DEVELOP_TURNS = 8;
export const TOURNAMENT_FIGHT_TURNS = 6;
export const TOURNAMENT_FINAL_TURNS = 12;

// Perl hako-init.cgi:134, 137, 140, 144-145 フェーズ別更新間隔（時間単位）＆移行待機時間（秒）
export const TOURNAMENT_TIME_QUALIFYING: readonly number[] = [
  4, 0, 4, 0, 4, 0, 4, 0, 4, 0, 4, 0,
];
export const TOURNAMENT_TIME_DEVELOP: readonly number[] = [
  4, 0, 4, 0, 4, 0, 4, 0, 4, 0, 4, 0,
];
export const TOURNAMENT_TIME_FIGHT: readonly number[] = [8, 0, 8, 0, 8, 0];
export const TOURNAMENT_INTER_TIME = 3600 * 20;
export const TOURNAMENT_INTER_TIME_2 = 3600 * 2;

// Perl hako-turn.cgi:822-827 怪獣トーナメント禁止コマンド6種
const TOURNAMENT_MONSTER_FORBIDDEN_COMMANDS: ReadonlySet<number> = new Set([
  coms.coms.monsEgg.id,
  coms.coms.monsEnsei.id,
  coms.coms.monsTettai.id,
  coms.coms.monsEsaAid.id,
  coms.coms.monsAid.id,
  coms.coms.monsSell.id,
]);

interface ExtendedSettingsWithFlags {
  gameModeFlags?: GameModeFlags;
  warFlg?: number | boolean;
  survFlg?: number | boolean;
  tournamentMode?: 0 | 1 | 2;
  consolationMatch?: number | boolean;
}

/**
 * 戦争/サバイバル/トーナメントの独立フラグを解決する（単一 gameMode enum と後方互換）。
 * Perl hako-init.cgi:125-167 準拠。
 */
export function getGameModeFlags(hako?: Hakojima): {
  war: boolean;
  survival: boolean;
  tournament: 0 | 1 | 2;
} {
  const overrides = hako?.community?.settingsOverrides?.gameModeFlags;
  const ext = settings as unknown as ExtendedSettingsWithFlags;
  const settingsFlags = ext.gameModeFlags;

  const war =
    Boolean(overrides?.war ?? settingsFlags?.war ?? ext.warFlg) ||
    settings.gameMode === "war";
  const survival =
    Boolean(overrides?.survival ?? settingsFlags?.survival ?? ext.survFlg) ||
    settings.gameMode === "survival";

  let tournament: 0 | 1 | 2 = 0;
  const rawTournament =
    overrides?.tournament ?? settingsFlags?.tournament ?? ext.tournamentMode;
  if (rawTournament === 2 || rawTournament === 1 || rawTournament === 0) {
    tournament = rawTournament;
  } else if (settings.gameMode === "tournament_monster") {
    tournament = 2;
  } else if (settings.gameMode === "tournament") {
    tournament = 1;
  }

  return { war, survival, tournament };
}

/**
 * 独立ゲームモードフラグを設定する（undefined で解除）。
 */
export function setGameModeFlags(flags: GameModeFlags | undefined): void {
  const ext = settings as unknown as ExtendedSettingsWithFlags;
  if (flags === undefined) {
    delete ext.gameModeFlags;
  } else {
    ext.gameModeFlags = { ...flags };
  }
}

/** 単一の gameMode が表す独立フラグ */
export function toGameModeFlags(mode: GameMode): Required<GameModeFlags> {
  return {
    war: mode === "war",
    survival: mode === "survival",
    tournament:
      mode === "tournament_monster" ? 2 : mode === "tournament" ? 1 : 0,
  };
}

/** 独立フラグを代表する gameMode。必ず有効なモードを返す (組み合わせはフラグ側で判定する) */
export function toRepresentativeGameMode(
  flags: Required<GameModeFlags>,
): GameMode {
  if (flags.tournament === 2) return "tournament_monster";
  if (flags.tournament === 1) return "tournament";
  if (flags.war) return "war";
  return flags.survival ? "survival" : "normal";
}

export function isWarMode(hako?: Hakojima): boolean {
  return getGameModeFlags(hako).war;
}

export function isSurvivalMode(hako?: Hakojima): boolean {
  return getGameModeFlags(hako).survival;
}

export function getTournamentMode(hako?: Hakojima): 0 | 1 | 2 {
  return getGameModeFlags(hako).tournament;
}

export function isTournamentMode(hako?: Hakojima): boolean {
  return getTournamentMode(hako) > 0;
}

export type ProtectionMark = "○" | "△" | "×";

/**
 * Perl hako-top.cgi:391-397: 国連保護の印。好戦度の実数は公開せず、この印だけを返す。
 */
export function getProtectionMark(
  island: { evil?: number; turnsu?: number },
  opts: { unProtectionTurns: number; gameMode?: string; warFlg?: number },
): ProtectionMark {
  const evil = island.evil ?? 0;
  const turnsu = island.turnsu ?? 0;
  const unProt = opts.unProtectionTurns;
  if (turnsu + evil < unProt || evil === 0) {
    return "×";
  }
  const isWar =
    opts.warFlg !== undefined ? opts.warFlg > 0 : opts.gameMode === "war";
  if (evil < unProt && !isWar) {
    return "△";
  }
  return "○";
}

/**
 * Perl hako-init.cgi:124: トーナメント時は $Hallyflg を強制無効化する。
 */
export function isAllyFeatureEnabled(hako?: Hakojima): boolean {
  if (isTournamentMode(hako)) {
    return false;
  }
  return settings.allyFlg !== 0;
}

/**
 * Perl hako-init.cgi:124: トーナメント時は陣営作戦本部参照も強制無効化する。
 */
export function isAllyDispEnabled(hako?: Hakojima): boolean {
  if (!isAllyFeatureEnabled(hako)) {
    return false;
  }
  return settings.allyDisp !== 0;
}

/**
 * Perl hako-init.cgi:124: トーナメント時は $Hpossess を 0 に強制無効化する。
 */
export function getEffectivePossessThreshold(hako?: Hakojima): number {
  if (isTournamentMode(hako)) {
    return 0;
  }
  return Math.max(0, settings.possessThreshold);
}

export function isPossessVictoryEnabled(hako?: Hakojima): boolean {
  return getEffectivePossessThreshold(hako) > 0;
}

/**
 * トーナメントフェーズ別の更新間隔（秒）を返す (Perl hako-top.cgi:31-49)。
 */
export function getTournamentPhaseUnitTime(
  phase: TournamentPhase,
  turnCount = 0,
): number {
  const count = Math.max(0, Math.trunc(turnCount));
  let table: readonly number[] | null = null;
  if (phase === "idle" || phase === "qualifying") {
    table = TOURNAMENT_TIME_QUALIFYING;
  } else if (phase === "develop") {
    table = TOURNAMENT_TIME_DEVELOP;
  } else if (phase === "battle" || phase === "final" || phase === "repechage") {
    table = TOURNAMENT_TIME_FIGHT;
  }
  if (!table || table.length === 0) {
    return settings.unitTime;
  }
  return 3600 * table[count % table.length];
}

/**
 * トーナメント開発・戦闘・終了フェーズでは新規参入を停止する (Perl hako-top.cgi:37-44)。
 */
export function isTournamentEntryClosed(hako: Hakojima): boolean {
  if (!isTournamentMode(hako)) {
    return false;
  }
  const phase = hako.community.tournament.phase;
  return phase !== "idle" && phase !== "qualifying";
}

/**
 * トーナメント開発・戦闘中の $HmaxIsland = 0 を反映した実効島数上限。
 */
export function getEffectiveMaxIsland(hako: Hakojima): number {
  if (isTournamentEntryClosed(hako)) {
    return 0;
  }
  return settings.maxIsland;
}

/**
 * flexTime（ターン剰余方式 Perl hako-top.cgi:31-52）を考慮した有効なターン更新間隔（秒）を返す。
 * トーナメント時は @HtmTime1..3、通常時は @HflexTime（数値配列は時間単位×3600、旧スロット配列は unitTime 秒）をターン剰余で参照。
 */
export function getEffectiveUnitTime(
  turnOrNowMs?: number,
  hako?: Hakojima,
): number {
  const tournament =
    hako && isTournamentMode(hako) ? hako.community.tournament : undefined;
  // Perl hako-main.cgi:515-526: 決着後 (FightMode 9) は通常の @HflexTime を期間内のターン数で参照する
  if (tournament && tournament.phase !== "finished") {
    return getTournamentPhaseUnitTime(
      tournament.phase,
      tournament.turnCount ?? 0,
    );
  }
  const flex = settings.flexTime as unknown;
  if (!Array.isArray(flex) || flex.length === 0) {
    return settings.unitTime;
  }
  const turn =
    hako !== undefined
      ? Math.max(0, Math.trunc(tournament?.turnCount ?? hako.islandTurn))
      : typeof turnOrNowMs === "number" &&
          Number.isFinite(turnOrNowMs) &&
          turnOrNowMs >= 0
        ? Math.trunc(turnOrNowMs)
        : 0;
  const entry = flex[turn % flex.length];
  if (typeof entry === "number" && Number.isFinite(entry)) {
    return Math.max(0, 3600 * entry);
  }
  if (
    entry &&
    typeof entry === "object" &&
    "unitTime" in entry &&
    typeof (entry as { unitTime: unknown }).unitTime === "number"
  ) {
    return Math.max(0, (entry as { unitTime: number }).unitTime);
  }
  return settings.unitTime;
}

/**
 * ターンの進行を止めるか。Perl hako-main.cgi:535-536 は $HlastTurn だけを見るので、
 * トーナメントの決着後も進み、lastTurn を増やすか 0 にすれば再開する。
 */
export function isTurnStopped(hako: Hakojima): boolean {
  if (!isQhakoRuleset()) {
    return isGameEnded(hako);
  }
  return settings.lastTurn > 0 && hako.islandTurn >= settings.lastTurn;
}

/**
 * 画面に「終了」と出す条件（lastTurn・サバイバル/トーナメント決着）に達しているか。
 * qhako ではターンが進むかどうかとは別 (isTurnStopped)。
 */
export function isGameEnded(hako: Hakojima): boolean {
  if (!isQhakoRuleset() && hako.community.gameEnded) {
    return true;
  }
  if (
    isTournamentMode(hako) &&
    hako.community.tournament.phase === "finished"
  ) {
    return true;
  }
  if (settings.lastTurn > 0 && hako.islandTurn >= settings.lastTurn) {
    return true;
  }
  return false;
}

/**
 * 戦争モード用の兵器消費倍率。
 */
export function getWeaponCostMultiplier(hako?: Hakojima): number {
  return isWarMode(hako) ? 0.1 : 1;
}

/**
 * 戦争モードでは反核運動を無効化する。
 */
export function isAntiNukeDisabled(hako?: Hakojima): boolean {
  return isWarMode(hako);
}

/**
 * 新規島作成時に戦争モード（Perl hako-make.cgi:253-257 準拠: 資金のみ2倍、orderFlags=0）を適用する。
 */
export function applyWarModeToNewIsland(
  island: Island.Island,
  hako?: Hakojima,
): void {
  if (!isWarMode(hako)) {
    return;
  }
  island.money = Math.min(settings.maxMoney, island.money * 2);
  island.orderFlags = 0;
}

/**
 * トーナメント中の対戦相手IDを返す（不戦勝時は -1、未決定時は undefined）。
 */
export function getTournamentOpponentId(
  hako: Hakojima,
  islandId: number,
): number | undefined {
  const pair = hako.community.tournament.pairs.find(
    (p) =>
      p.winnerId === undefined &&
      (p.islandAId === islandId || p.islandBId === islandId),
  );
  if (!pair) return undefined;
  return pair.islandAId === islandId ? pair.islandBId : pair.islandAId;
}

/**
 * 指定島がトーナメントで不戦勝（fight_id === -1）状態かどうかを返す。
 * 管理人あずかり (island.predelete) とは独立した判定。
 */
export function isTournamentBye(hako: Hakojima, islandId: number): boolean {
  if (!isTournamentMode(hako)) {
    return false;
  }
  if (hako.community.tournament.phase === "finished") {
    return false;
  }
  return getTournamentOpponentId(hako, islandId) === -1;
}

/**
 * ターン処理（収入・コマンド・成長・島全体処理等）をスキップすべき凍結状態かどうか。
 * Perl hako-main.cgi:546-551 準拠: 管理人あずかり (predelete) またはトーナメント不戦勝 (fight_id === -1)。
 */
export function isIslandFrozenForTurn(
  hako: Hakojima,
  island: Island.Island,
): boolean {
  return island.predelete || isTournamentBye(hako, island.id);
}

/**
 * Perl hako-turn.cgi:10819 準拠:
 * 途上国・国連保護判定（evil === 0 は unProtectionTurns === 0 でも独立して有効）。
 */
export function isUnderUnProtection(island: Island.Island): boolean {
  return (
    (settings.unProtectionTurns > 0 &&
      island.turnsu + island.evil < settings.unProtectionTurns) ||
    island.evil === 0
  );
}

/**
 * Perl hako-turn.cgi:779-788: トーナメント中のコマンド目標島を強制置換する。
 * 対戦相手不在時は自島、対戦相手存在時は自島以外へのターゲットを対戦相手に強制置換。
 */
export function resolveTournamentCommandTarget(
  hako: Hakojima,
  island: Island.Island,
  rawTarget: number,
): number {
  if (!isTournamentMode(hako)) {
    return rawTarget;
  }
  const oppId = getTournamentOpponentId(hako, island.id);
  const opponentExists =
    oppId !== undefined &&
    oppId > 0 &&
    hako.islands.some((isl) => isl.id === oppId);
  if (!opponentExists) {
    return island.id;
  }
  if (rawTarget !== island.id) {
    return oppId;
  }
  return island.id;
}

/**
 * Perl hako-turn.cgi:822-831: 怪獣トーナメント時の禁止コマンド判定。
 */
export function isTournamentCommandForbidden(
  commandKind: number,
  hako?: Hakojima,
): boolean {
  if (getTournamentMode(hako) !== 2) {
    return false;
  }
  return TOURNAMENT_MONSTER_FORBIDDEN_COMMANDS.has(commandKind);
}

/**
 * Perl hako-turn.cgi:802-819: 怪獣トーナメント戦闘期間中の自動遠征。
 */
export function applyTournamentMonsterAutoExpedition(
  hako: Hakojima,
  island: Island.Island,
): boolean {
  if (getTournamentMode(hako) !== 2) {
    return false;
  }
  const phase = hako.community.tournament.phase;
  if (phase !== "battle" && phase !== "final") {
    return false;
  }
  const oppId = getTournamentOpponentId(hako, island.id);
  if (!oppId || oppId <= 0) {
    return false;
  }
  const opponent = hako.islands.find((isl) => isl.id === oppId);
  if (!opponent || !island.petMonster || !opponent.petMonster) {
    return false;
  }
  // 相手怪獣が自島滞在(away=false)または対戦相手未設定(targetId=0)なら自動遠征
  if (
    !opponent.petMonster.away ||
    !opponent.petMonster.targetId ||
    opponent.petMonster.targetId === 0
  ) {
    if (island.petMonster.away && island.petMonster.targetId === opponent.id) {
      return false;
    }
    island.petMonster.away = true;
    island.petMonster.targetId = opponent.id;
    opponent.petMonster.targetId = island.id;
    hako.logData.pushEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "tournament_monster_auto_expedition",
        island: `${island.name}→${opponent.name}`,
      },
      hako.islandTurn,
      island.id,
      opponent.id,
    );
    return true;
  }
  return false;
}

/**
 * Perl hako-turn.cgi:5441-5454: 非戦闘期間の転移装置(Warp)をお花(Flower)へ変換する。
 */
export function convertTournamentWarpsToFlowers(
  hako: Hakojima,
  random: (n: number) => number = (n) => Math.floor(Math.random() * n),
): number {
  if (!isTournamentMode(hako)) {
    return 0;
  }
  const phase = hako.community.tournament.phase;
  if (phase === "battle" || phase === "final") {
    return 0;
  }
  let converted = 0;
  const size = settings.islandSize;
  for (const island of hako.islands) {
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        const cell = island.lands[x]?.[y];
        if (cell && cell.kind === Island.lands.Warp) {
          island.lands[x][y] = replaceLandPreservingNation(
            cell,
            Island.lands.Flower,
            (Math.abs(Math.trunc(random(13))) % 13) + 1,
          );
          converted++;
          hako.logData.pushEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "tournament_warp_to_flower",
              island: island.name,
              point: [x, y],
            },
            hako.islandTurn,
            island.id,
          );
        }
      }
    }
  }
  return converted;
}

function getNextRoundLabel(
  round: number,
  remainingBeforeMatch: number,
): string {
  if (remainingBeforeMatch <= 2) {
    return "優勝！！";
  }
  if (remainingBeforeMatch <= 4) {
    return "決勝戦進出！";
  }
  if (remainingBeforeMatch <= 8) {
    return "準決勝進出！";
  }
  return `${round + 1}回戦進出！`;
}

function getTournamentNextStage(
  remainingBeforeMatch: number,
): "final" | "semifinal" | "round" {
  if (remainingBeforeMatch <= 4) {
    return "final";
  }
  if (remainingBeforeMatch <= 8) {
    return "semifinal";
  }
  return "round";
}

function pushTournamentLog(logs: string[], entry: string): void {
  logs.unshift(entry);
  if (logs.length > 50) {
    logs.length = 50;
  }
}

function prependMatchRecords(
  records: TournamentMatchRecord[],
  roundRecords: TournamentMatchRecord[],
): void {
  if (roundRecords.length === 0) return;
  records.unshift(...roundRecords);
  if (records.length > 50) {
    records.length = 50;
  }
}

function clearIslandFromOcean(hako: Hakojima, islandId: number): void {
  oceanMente(hako, islandId);
}

function getDevelopEndTurn(round: number): number {
  const yosenTurn = settings.yosenTurn ?? TOURNAMENT_QUALIFYING_TURN;
  return (
    yosenTurn +
    round * TOURNAMENT_DEVELOP_TURNS +
    Math.max(0, round - 1) * TOURNAMENT_FIGHT_TURNS
  );
}

function getBattleEndTurn(round: number, phase: TournamentPhase): number {
  const developEnd = getDevelopEndTurn(round);
  return (
    developEnd +
    (phase === "final" ? TOURNAMENT_FINAL_TURNS : TOURNAMENT_FIGHT_TURNS)
  );
}

function getActiveTournamentSurvivors(hako: Hakojima): Island.Island[] {
  const tournament = hako.community.tournament;
  // Perl hako-turn.cgi:340-477 ($remainNumber): Battle Field も1島と数える。
  // 敗退した Battle Field の番号は作り直しで再び使われるので、敗退の記録とは照合しない
  const countBattleField = isQhakoRuleset();
  return hako.islands
    .filter((isl) =>
      isl.isBattleField
        ? countBattleField
        : !tournament.eliminatedIds.includes(isl.id),
    )
    .sort((a, b) => b.pop - a.pop);
}

/**
 * 決着ターンに対戦を処理する順番 (Perl hako-turn.cgi:364-399)。
 * Perl は直前の順位順に島を調べ、勝った島のところで対戦を処理する。人口が同じなら直前の順位が上の島が勝つ。
 */
function getMatchesInFightOrder(hako: Hakojima) {
  const matches = hako.community.tournament.pairs.map((pair) => {
    let a = hako.islands.find((i) => i.id === pair.islandAId);
    let b =
      pair.islandBId > 0
        ? hako.islands.find((i) => i.id === pair.islandBId)
        : undefined;
    if (
      isQhakoRuleset() &&
      a &&
      b &&
      hako.islands.indexOf(b) < hako.islands.indexOf(a)
    ) {
      [a, b] = [b, a];
    }
    return { pair, a, b };
  });
  if (!isQhakoRuleset()) return matches;
  const winnerRank = ({ a, b }: (typeof matches)[number]): number => {
    const winner = a && b ? (a.pop >= b.pop ? a : b) : (a ?? b);
    return winner ? hako.islands.indexOf(winner) : hako.islands.length;
  };
  return matches.sort((m, n) => winnerRank(m) - winnerRank(n));
}

/**
 * 人口ソート前に実行するゲームモード処理: トーナメント戦闘決着・敗退沈没 (Perl hako-turn.cgi:320-421)。
 * 戦闘フェーズを処理した場合は true を返す（後段の PostSort での二重加算を防止）。
 */
export function processGameModePreSort(
  hako: Hakojima,
  _random: (n: number) => number,
): boolean {
  if (!isTournamentMode(hako)) {
    return false;
  }
  const tournament = hako.community.tournament;
  if (tournament.phase === "finished") {
    return false;
  }
  if (tournament.phase !== "battle" && tournament.phase !== "final") {
    return false;
  }

  tournament.turnCount = (tournament.turnCount ?? 0) + 1;
  const getActiveSurvivors = () => getActiveTournamentSurvivors(hako);

  if (tournament.phase === "battle" || tournament.phase === "final") {
    const battleEnd = getBattleEndTurn(
      Math.max(1, tournament.round),
      tournament.phase,
    );
    if (hako.islandTurn < battleEnd) {
      return true;
    }

    const activeBeforeMatch = getActiveSurvivors();
    const remainingBeforeMatch = activeBeforeMatch.length;
    const isFinalMatch =
      tournament.phase === "final" || remainingBeforeMatch <= 2;
    const matchRound = isFinalMatch ? 99 : Math.max(1, tournament.round);
    const roundLabel = getNextRoundLabel(
      tournament.round,
      remainingBeforeMatch,
    );
    const nextStage = getTournamentNextStage(remainingBeforeMatch);
    const nextRound = Math.max(1, tournament.round) + 1;
    let winCount = 0;
    let finalWinReason: "win" | "bye" = "win";
    const roundLosers: Island.Island[] = [];
    const roundRecords: TournamentMatchRecord[] = [];
    if (!tournament.matchRecords) tournament.matchRecords = [];

    for (const { pair, a, b } of getMatchesInFightOrder(hako)) {
      if (pair.winnerId !== undefined) continue;

      // 不戦勝 (islandBId === -1): pair.winnerId 確定で不戦勝解除（管理人あずかり predelete は変更しない）
      if (pair.islandBId === -1 && a) {
        pair.winnerId = a.id;
        winCount++;
        if (isFinalMatch) {
          finalWinReason = "bye";
        }
        pushTournamentLog(
          tournament.logs,
          `T${hako.islandTurn} [${tournament.phase}] ${a.name} 不戦勝 -> ${roundLabel}`,
        );
        roundRecords.push({
          turn: hako.islandTurn,
          phase: tournament.phase,
          round: matchRound,
          winnerId: a.id,
          winnerName: a.name,
          loserId: -1,
          loserName: "不戦勝",
          outcome: "bye",
          winnerPop: a.pop,
          loserPop: 0,
        });
        if (!isFinalMatch) {
          hako.logData.pushEvent(
            {
              v: 1,
              kind: "qhako.event",
              eventKey: "tournament_advance",
              island: a.name,
              winReason: "bye",
              tournamentStage: nextStage,
              nextRound,
            },
            hako.islandTurn,
            a.id,
          );
        }
        continue;
      }

      // 相手沈没による勝利 (Perl hako-turn.cgi:391-395)
      if (!a || !b) {
        const survivor = a ?? b;
        if (survivor) {
          pair.winnerId = survivor.id;
          winCount++;
          pushTournamentLog(
            tournament.logs,
            `T${hako.islandTurn} [${tournament.phase}] ${survivor.name} 勝利(相手沈没) -> ${roundLabel}`,
          );
          roundRecords.push({
            turn: hako.islandTurn,
            phase: tournament.phase,
            round: matchRound,
            winnerId: survivor.id,
            winnerName: survivor.name,
            loserId: -2,
            loserName: "沈没",
            outcome: "opponent_sunk",
            winnerPop: survivor.pop,
            loserPop: 0,
          });
          if (!isFinalMatch) {
            hako.logData.pushEvent(
              {
                v: 1,
                kind: "qhako.event",
                eventKey: "tournament_advance",
                island: survivor.name,
                winReason: "win",
                tournamentStage: nextStage,
                nextRound,
              },
              hako.islandTurn,
              survivor.id,
            );
          }
        }
        continue;
      }

      // 実人口比較による勝敗判定 (Perl hako-turn.cgi:371)
      const winner = a.pop >= b.pop ? a : b;
      const loser = a.pop >= b.pop ? b : a;
      pair.winnerId = winner.id;
      winCount++;
      roundLosers.push(loser);

      pushTournamentLog(
        tournament.logs,
        `T${hako.islandTurn} [${tournament.phase}] ${winner.name}(${winner.pop}) vs ${loser.name}(${loser.pop}) -> ${winner.name} ${roundLabel}`,
      );
      // 決勝では通常進出ログを二重出力せず、優勝ログのみ出力する (Perl hako-turn.cgi:11095-11102)
      if (!isFinalMatch) {
        hako.logData.pushEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "tournament_advance",
            island: winner.name,
            winReason: "win",
            tournamentStage: nextStage,
            nextRound,
          },
          hako.islandTurn,
          winner.id,
        );
      }
      // Perl hako-turn.cgi:384: 決勝の敗者と、このあと復活する島にも出す
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "tournament_lose",
          island: loser.name,
        },
        hako.islandTurn,
        loser.id,
      );

      roundRecords.push({
        turn: hako.islandTurn,
        phase: tournament.phase,
        round: matchRound,
        winnerId: winner.id,
        winnerName: winner.name,
        loserId: loser.id,
        loserName: loser.name,
        outcome: "win",
        winnerPop: winner.pop,
        loserPop: loser.pop,
      });
    }

    // 敗者復活: 決勝以外で勝者数が奇数のとき、敗者の中で最大人口の島を復活
    // (Perl hako-turn.cgi:401-418)
    const ext = settings as unknown as ExtendedSettingsWithFlags;
    const consolationEnabled =
      ext.consolationMatch === undefined ? true : Boolean(ext.consolationMatch);
    let consolationIsland: Island.Island | undefined;
    if (
      !isFinalMatch &&
      consolationEnabled &&
      winCount % 2 === 1 &&
      roundLosers.length > 0
    ) {
      // Perl hako-turn.cgi:379-382: $consolationPop <= $tPop により同点時は後勝ち
      let consolationPop = 0;
      for (const loser of roundLosers) {
        if (consolationPop <= loser.pop) {
          consolationPop = loser.pop;
          consolationIsland = loser;
        }
      }
      if (consolationIsland) {
        pushTournamentLog(
          tournament.logs,
          `T${hako.islandTurn} [${tournament.phase}] ${consolationIsland.name} 敗者復活！`,
        );
        roundRecords.push({
          turn: hako.islandTurn,
          phase: tournament.phase,
          round: matchRound,
          winnerId: consolationIsland.id,
          winnerName: consolationIsland.name,
          loserId: 0,
          loserName: "",
          outcome: "consolation",
          winnerPop: consolationIsland.pop,
        });
        hako.logData.pushEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "tournament_consolation",
            island: consolationIsland.name,
          },
          hako.islandTurn,
          consolationIsland.id,
        );
      }
    }
    // Perl hako-turn.cgi:11025-11062: 当ラウンド内は対戦順→末尾に敗者復活とし、既存記録の先頭へ一括挿入
    prependMatchRecords(tournament.matchRecords, roundRecords);

    // 敗退した島の除去 (Perl hako-turn.cgi:401-418: 決勝終了時以外はリスト削除・歴史記録)
    const removedLoserIds = new Set<number>();
    for (const loser of roundLosers) {
      if (consolationIsland && loser.id === consolationIsland.id) {
        continue;
      }
      if (!tournament.eliminatedIds.includes(loser.id)) {
        tournament.eliminatedIds.push(loser.id);
      }
      if (!isFinalMatch) {
        loser.pop = 0;
        removedLoserIds.add(loser.id);
        pushHistoryEvent(hako, {
          v: 1,
          kind: "history.tournamentLose",
          island: loser.name,
        });
        clearIslandFromOcean(hako, loser.id);
      }
    }
    if (removedLoserIds.size > 0) {
      hako.islands = hako.islands.filter((isl) => !removedLoserIds.has(isl.id));
      cleanupExchangeForRemovedIslands(hako, removedLoserIds);
    }

    const remaining = getActiveSurvivors();
    if (isFinalMatch || remaining.length <= 1) {
      tournament.phase = "finished";
      // Perl hako-turn.cgi:354-360: 決着時は期間内のターン数を戻さない
      if (!isQhakoRuleset()) tournament.turnCount = 0;
      const champ = remaining[0] ?? activeBeforeMatch[0];
      if (champ) {
        hako.community.gameEnded = true;
        hako.community.gameWinnerId = champ.id;
        hako.community.gameWinnerName = champ.name;
        hako.logData.pushEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "tournament_win",
            island: champ.name,
            winReason: finalWinReason,
          },
          hako.islandTurn,
          champ.id,
        );
        pushHistoryEvent(hako, {
          v: 1,
          kind: "history.tournamentWin",
          island: champ.name,
        });
      }
    } else {
      tournament.phase = "develop";
      tournament.round++;
      tournament.turnCount = 0;
      tournament.pairs = [];
    }
  }
  return true;
}

function processTournamentPostSort(
  hako: Hakojima,
  _random: (n: number) => number,
): void {
  const tournament = hako.community.tournament;
  if (tournament.phase === "finished") {
    // Perl hako-turn.cgi:322
    tournament.turnCount = (tournament.turnCount ?? 0) + 1;
    return;
  }
  if (tournament.phase === "idle") {
    tournament.phase = "qualifying";
    tournament.round = 0;
    tournament.turnCount = 0;
  }
  tournament.turnCount = (tournament.turnCount ?? 0) + 1;

  const getActiveSurvivors = () => getActiveTournamentSurvivors(hako);

  if (tournament.phase === "qualifying") {
    const yosenTurn = settings.yosenTurn ?? TOURNAMENT_QUALIFYING_TURN;
    if (hako.islandTurn < yosenTurn) {
      return;
    }
    const ranked = getActiveSurvivors();
    if (!tournament.matchRecords) tournament.matchRecords = [];
    // 上位16島を通過させ、残りを予選落ちとしてリストから削除 (Perl hako-turn.cgi:441-448, 11075-11078)
    const removedIds = new Set<number>();
    const qualifyingRecords: TournamentMatchRecord[] = [];
    for (let i = TOURNAMENT_QUALIFYING_MAX; i < ranked.length; i++) {
      const loser = ranked[i];
      if (!tournament.eliminatedIds.includes(loser.id)) {
        tournament.eliminatedIds.push(loser.id);
      }
      removedIds.add(loser.id);
      pushTournamentLog(
        tournament.logs,
        `T${hako.islandTurn} [qualifying] ${loser.name} 予選落ち (人口:${loser.pop})`,
      );
      qualifyingRecords.push({
        turn: hako.islandTurn,
        phase: "qualifying",
        round: 0,
        winnerId: 0,
        winnerName: "",
        loserId: loser.id,
        loserName: loser.name,
        outcome: "lose_out",
        loserPop: loser.pop,
      });
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "tournament_lose_out",
          island: loser.name,
        },
        hako.islandTurn,
        loser.id,
      );
      pushHistoryEvent(hako, {
        v: 1,
        kind: "history.tournamentLoseOut",
        island: loser.name,
      });
      clearIslandFromOcean(hako, loser.id);
    }
    prependMatchRecords(tournament.matchRecords, qualifyingRecords);
    if (removedIds.size > 0) {
      hako.islands = hako.islands.filter((isl) => !removedIds.has(isl.id));
      cleanupExchangeForRemovedIslands(hako, removedIds);
    }
    tournament.phase = "develop";
    tournament.round = 1;
    tournament.turnCount = 0;
    tournament.pairs = [];
    return;
  }

  if (tournament.phase === "develop") {
    const developEnd = getDevelopEndTurn(Math.max(1, tournament.round));
    if (hako.islandTurn < developEnd) {
      return;
    }
    const survivors = getActiveSurvivors();
    // Perl hako-turn.cgi:332-347, 450-461: 1島以下でも決勝期間へ進む (残った島は不戦勝で凍結)
    if (survivors.length <= 1 && !isQhakoRuleset()) {
      const champ = survivors[0] ?? hako.islands[0];
      tournament.phase = "finished";
      tournament.turnCount = 0;
      if (champ) {
        hako.community.gameEnded = true;
        hako.community.gameWinnerId = champ.id;
        hako.community.gameWinnerName = champ.name;
        hako.logData.pushEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "tournament_win",
            island: champ.name,
            winReason: "win",
          },
          hako.islandTurn,
          champ.id,
        );
        pushHistoryEvent(hako, {
          v: 1,
          kind: "history.tournamentWin",
          island: champ.name,
        });
      }
      return;
    }

    // 1位 vs 最下位ペアリング、奇数時は中央島が不戦勝（islandBId=-1、predelete は変更しない）
    // (Perl hako-turn.cgi:450-461)
    tournament.pairs = [];
    let l = 0;
    let r = survivors.length - 1;
    for (; l <= r; l++, r--) {
      if (l === r) {
        const byeIsland = survivors[r];
        tournament.pairs.push({
          islandAId: byeIsland.id,
          islandBId: -1,
        });
      } else {
        tournament.pairs.push({
          islandAId: survivors[l].id,
          islandBId: survivors[r].id,
        });
      }
    }

    const nextIsFinal = survivors.length <= 2;
    tournament.phase = nextIsFinal ? "final" : "battle";
    tournament.turnCount = 0;
    // Perl hako-turn.cgi:340-342: 決勝戦以外は開発→戦闘間に $HinterTime を空ける
    if (!nextIsFinal && hako.islandLastTime > 0) {
      hako.islandLastTime += TOURNAMENT_INTER_TIME * 1000;
    }
    return;
  }
}

/**
 * 人口ソート・ターン杯後に実行するゲームモード処理:
 * トーナメント予選落ち削除・対戦決定 / サバイバル最下位削除 / 終了ターン上限 (Perl hako-turn.cgi:439-477)。
 */
export function processGameModePostSort(
  hako: Hakojima,
  random: (n: number) => number,
  tournamentHandledInPreSort = false,
): void {
  if (isTournamentMode(hako)) {
    if (!tournamentHandledInPreSort) {
      processTournamentPostSort(hako, random);
    }
  } else if (isSurvivalMode(hako)) {
    // Perl hako-turn.cgi:462-474: Battle Field とあずかり島も1島と数え、末尾なら削る
    const candidates = isQhakoRuleset()
      ? hako.islands
      : hako.islands.filter((isl) => !isl.isBattleField && !isl.predelete);
    const startTurn = Math.max(0, settings.survivalStartTurn ?? 100);
    const interval = Math.max(1, settings.survivalInterval || 6);
    const shouldEliminate =
      startTurn > 0
        ? hako.islandTurn > startTurn &&
          (hako.islandTurn - startTurn) % interval === 0
        : hako.islandTurn % interval === 0;
    if (candidates.length >= 2 && shouldEliminate) {
      const lowest = candidates[candidates.length - 1];
      hako.islands = hako.islands.filter((isl) => isl.id !== lowest.id);
      cleanupExchangeForRemovedIslands(hako, [lowest.id]);
      clearIslandFromOcean(hako, lowest.id);
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "survival_sink",
          island: lowest.name,
        },
        hako.islandTurn,
        lowest.id,
      );
      // Perl hako-turn.cgi:8240-8244 (logDead2): 特別ルール沈没を発見の記録へ追記
      pushHistoryEvent(hako, {
        v: 1,
        kind: "history.dead2",
        island: lowest.name,
      });
      const remaining = hako.islands.filter(
        (isl) => !isl.isBattleField && !isl.predelete,
      );
      // Perl hako-turn.cgi:462-474: 最後の1島になっても優勝や賞金は無く、ゲームは続く
      if (!isQhakoRuleset() && remaining.length === 1) {
        const winner = remaining[0];
        const prize = settings.survivalPrize ?? 0;
        if (prize > 0) {
          winner.money = Math.min(settings.maxMoney, winner.money + prize);
        }
        hako.community.gameEnded = true;
        hako.community.gameWinnerId = winner.id;
        hako.community.gameWinnerName = winner.name;
        hako.logData.pushEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "survival_win",
            island: winner.name,
            amount: prize,
          },
          hako.islandTurn,
          winner.id,
        );
      }
    }
  }

  // Perl は終了ターンで進行を止めるだけで、優勝を決めない (hako-main.cgi:535-536)
  if (
    !isQhakoRuleset() &&
    !hako.community.gameEnded &&
    settings.lastTurn > 0 &&
    hako.islandTurn >= settings.lastTurn
  ) {
    const winner = hako.islands[0];
    hako.community.gameEnded = true;
    hako.community.gameWinnerId = winner ? winner.id : null;
    hako.community.gameWinnerName = winner ? winner.name : "";
    if (winner) {
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "game_end",
          island: winner.name,
        },
        hako.islandTurn,
        winner.id,
      );
    }
  }
}

/**
 * ターン終了時のゲームモード処理一括実行（単体呼び出し互換ラッパー）。
 */
export function processGameModeTurnEnd(
  hako: Hakojima,
  random: (n: number) => number,
): void {
  const handledPreSort = processGameModePreSort(hako, random);
  processGameModePostSort(hako, random, handledPreSort);
}
