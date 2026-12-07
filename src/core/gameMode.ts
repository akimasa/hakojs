import type { TournamentPhase } from "./community";
import type Hakojima from "./Hakojima";
import type * as Island from "./Island";
import settings from "./settings";

// 簡易トーナメント Perl qhako 5.54 デフォルト定数 (hako-init.cgi:131-148)
export const TOURNAMENT_QUALIFYING_MAX = 16;
export const TOURNAMENT_QUALIFYING_TURN = 48;
export const TOURNAMENT_DEVELOP_TURNS = 8;
export const TOURNAMENT_FIGHT_TURNS = 6;
export const TOURNAMENT_FINAL_TURNS = 12;

/**
 * flexTime を考慮した有効なターン更新間隔（秒）を返す。
 */
export function getEffectiveUnitTime(nowMs = Date.now()): number {
  const flex = settings.flexTime;
  if (!Array.isArray(flex) || flex.length === 0) {
    return settings.unitTime;
  }
  const hour = new Date(nowMs).getHours();
  for (const slot of flex) {
    if (slot.startHour <= slot.endHour) {
      if (hour >= slot.startHour && hour < slot.endHour) {
        return slot.unitTime;
      }
    } else {
      // 日跨ぎ（例: 22..6）
      if (hour >= slot.startHour || hour < slot.endHour) {
        return slot.unitTime;
      }
    }
  }
  return settings.unitTime;
}

/**
 * ゲームが終了条件（手動終了・lastTurn・サバイバル/トーナメント決着）に達しているか。
 */
export function isGameEnded(hako: Hakojima): boolean {
  if (hako.community.gameEnded) {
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
export function getWeaponCostMultiplier(): number {
  return settings.gameMode === "war" ? 0.1 : 1;
}

/**
 * 戦争モードでは反核運動を無効化する。
 */
export function isAntiNukeDisabled(): boolean {
  return settings.gameMode === "war";
}

/**
 * 新規島作成時に戦争モード（Perl hako-make.cgi:253-257 準拠: 資金のみ2倍、orderFlags=0）を適用する。
 */
export function applyWarModeToNewIsland(island: Island.Island): void {
  if (settings.gameMode !== "war") {
    return;
  }
  island.money = Math.min(settings.maxMoney, island.money * 2);
  island.orderFlags = 0;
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

function pushTournamentLog(logs: string[], entry: string): void {
  logs.unshift(entry);
  if (logs.length > 50) {
    logs.length = 50;
  }
}

function getDevelopEndTurn(round: number): number {
  return (
    TOURNAMENT_QUALIFYING_TURN +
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

function processTournamentTurn(hako: Hakojima): void {
  const tournament = hako.community.tournament;
  if (tournament.phase === "finished") {
    return;
  }
  if (tournament.phase === "idle") {
    tournament.phase = "qualifying";
    tournament.round = 0;
  }

  const getActiveSurvivors = (): Island.Island[] =>
    hako.islands
      .filter(
        (isl) =>
          !isl.isBattleField && !tournament.eliminatedIds.includes(isl.id),
      )
      .sort((a, b) => b.pop - a.pop);

  if (tournament.phase === "qualifying") {
    if (hako.islandTurn < TOURNAMENT_QUALIFYING_TURN) {
      return;
    }
    const ranked = getActiveSurvivors();
    // 上位16島を通過させ、残りを予選落ちとする (Perl hako-turn.cgi:441-448)
    for (let i = TOURNAMENT_QUALIFYING_MAX; i < ranked.length; i++) {
      const loser = ranked[i];
      tournament.eliminatedIds.push(loser.id);
      pushTournamentLog(
        tournament.logs,
        `T${hako.islandTurn} [qualifying] ${loser.name} 予選落ち (人口:${loser.pop})`,
      );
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
    }
    tournament.phase = "develop";
    tournament.round = 1;
    tournament.pairs = [];
    return;
  }

  if (tournament.phase === "develop") {
    const developEnd = getDevelopEndTurn(Math.max(1, tournament.round));
    if (hako.islandTurn < developEnd) {
      return;
    }
    const survivors = getActiveSurvivors();
    if (survivors.length <= 1) {
      const champ = survivors[0] ?? hako.islands[0];
      tournament.phase = "finished";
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
          },
          hako.islandTurn,
          champ.id,
        );
      }
      return;
    }

    // 1位 vs 最下位ペアリング、奇数時は中央島が不戦勝（predelete=true で凍結）
    // (Perl hako-turn.cgi:450-461)
    tournament.pairs = [];
    let l = 0;
    let r = survivors.length - 1;
    for (; l <= r; l++, r--) {
      if (l === r) {
        const byeIsland = survivors[r];
        byeIsland.predelete = true;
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

    tournament.phase = survivors.length <= 2 ? "final" : "battle";
    return;
  }

  if (tournament.phase === "battle" || tournament.phase === "final") {
    const battleEnd = getBattleEndTurn(
      Math.max(1, tournament.round),
      tournament.phase,
    );
    if (hako.islandTurn < battleEnd) {
      return;
    }

    const activeBeforeMatch = getActiveSurvivors();
    const remainingBeforeMatch = activeBeforeMatch.length;
    const roundLabel = getNextRoundLabel(
      tournament.round,
      remainingBeforeMatch,
    );
    let winCount = 0;
    const roundLosers: Island.Island[] = [];

    for (const pair of tournament.pairs) {
      if (pair.winnerId !== undefined) continue;
      const a = hako.islands.find((i) => i.id === pair.islandAId);
      const b =
        pair.islandBId > 0
          ? hako.islands.find((i) => i.id === pair.islandBId)
          : undefined;

      // 不戦勝 (islandBId === -1)
      if (pair.islandBId === -1 && a) {
        a.predelete = false;
        pair.winnerId = a.id;
        winCount++;
        pushTournamentLog(
          tournament.logs,
          `T${hako.islandTurn} [${tournament.phase}] ${a.name} 不戦勝 -> ${roundLabel}`,
        );
        hako.logData.pushEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "tournament_advance",
            island: a.name,
          },
          hako.islandTurn,
          a.id,
        );
        continue;
      }

      if (!a || !b) {
        const survivor = a ?? b;
        if (survivor) {
          survivor.predelete = false;
          pair.winnerId = survivor.id;
          winCount++;
          pushTournamentLog(
            tournament.logs,
            `T${hako.islandTurn} [${tournament.phase}] ${survivor.name} 勝利(相手沈没) -> ${roundLabel}`,
          );
        }
        continue;
      }

      // 実人口比較による勝敗判定 (Perl hako-turn.cgi:371)
      const winner = a.pop >= b.pop ? a : b;
      const loser = a.pop >= b.pop ? b : a;
      pair.winnerId = winner.id;
      winCount++;
      winner.rankPoint += 20;
      roundLosers.push(loser);

      pushTournamentLog(
        tournament.logs,
        `T${hako.islandTurn} [${tournament.phase}] ${winner.name}(${winner.pop}) vs ${loser.name}(${loser.pop}) -> ${winner.name} ${roundLabel}`,
      );
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "tournament_advance",
          island: winner.name,
        },
        hako.islandTurn,
        winner.id,
      );

      if (!tournament.matchRecords) tournament.matchRecords = [];
      tournament.matchRecords.unshift({
        turn: hako.islandTurn,
        phase: tournament.phase,
        winnerId: winner.id,
        winnerName: winner.name,
        loserId: loser.id,
        loserName: loser.name,
      });
      if (tournament.matchRecords.length > 50) {
        tournament.matchRecords.length = 50;
      }
      if (!tournament.loserMaps) tournament.loserMaps = {};
      tournament.loserMaps[loser.id] = {
        islandName: loser.name,
        turn: hako.islandTurn,
        phase: tournament.phase,
        lands: loser.lands.map((col) => col.map((cell) => ({ ...cell }))),
      };
    }

    // 敗者復活: 決勝以外で勝者数が奇数のとき、敗者の中で最大人口の島を復活
    // (Perl hako-turn.cgi:401-418)
    let consolationIsland: Island.Island | undefined;
    if (
      tournament.phase !== "final" &&
      winCount % 2 === 1 &&
      roundLosers.length > 0
    ) {
      consolationIsland = [...roundLosers].sort((x, y) => y.pop - x.pop)[0];
      if (consolationIsland) {
        pushTournamentLog(
          tournament.logs,
          `T${hako.islandTurn} [${tournament.phase}] ${consolationIsland.name} 敗者復活！`,
        );
      }
    }

    for (const loser of roundLosers) {
      if (consolationIsland && loser.id === consolationIsland.id) {
        continue;
      }
      if (!tournament.eliminatedIds.includes(loser.id)) {
        tournament.eliminatedIds.push(loser.id);
      }
    }

    const remaining = getActiveSurvivors();
    if (tournament.phase === "final" || remaining.length <= 1) {
      tournament.phase = "finished";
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
          },
          hako.islandTurn,
          champ.id,
        );
      }
    } else {
      tournament.phase = "develop";
      tournament.round++;
      tournament.pairs = [];
    }
  }
}

/**
 * ターン終了時のゲームモード処理（終了ターン上限 / サバイバル / トーナメント）。
 */
export function processGameModeTurnEnd(
  hako: Hakojima,
  _random: (n: number) => number,
): void {
  if (settings.gameMode === "survival") {
    const candidates = hako.islands.filter(
      (isl) => !isl.isBattleField && !isl.predelete,
    );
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
      const remaining = hako.islands.filter(
        (isl) => !isl.isBattleField && !isl.predelete,
      );
      if (remaining.length === 1) {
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
  } else if (
    settings.gameMode === "tournament" ||
    settings.gameMode === "tournament_monster"
  ) {
    processTournamentTurn(hako);
  }

  if (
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
