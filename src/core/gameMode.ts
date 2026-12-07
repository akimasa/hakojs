import type { TournamentPhase } from "./community";
import type Hakojima from "./Hakojima";
import * as Island from "./Island";
import settings from "./settings";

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
 * 新規島作成時に戦争モード（資金食料2倍・基地Lv9/海底基地Lv6相当）を適用する。
 */
export function applyWarModeToNewIsland(island: Island.Island): void {
  if (settings.gameMode !== "war") {
    return;
  }
  island.money = Math.min(settings.maxMoney, island.money * 2);
  island.food = Math.min(settings.maxFood, island.food * 2);
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      const cell = island.lands[x][y];
      if (cell.kind === Island.lands.Base || cell.kind === Island.lands.Sbase) {
        cell.value = settings.maxExpPoint;
      }
    }
  }
}

function calcTournamentPower(
  island: Island.Island,
  withMonster: boolean,
): number {
  let monsterBonus = 0;
  if (withMonster) {
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        const k = island.lands[x][y].kind;
        if (k === Island.lands.Monster || k === Island.lands.KInora) {
          monsterBonus += 500;
        }
      }
    }
    if (island.petMonster && !island.petMonster.away) {
      monsterBonus += island.petMonster.hp * 10 + island.petMonster.wins * 100;
    }
  }
  return (
    island.pop +
    island.weapon * 2 +
    island.area * 5 +
    island.rankPoint * 10 +
    monsterBonus
  );
}

const TOURNAMENT_ORDER: TournamentPhase[] = [
  "qualifying",
  "develop",
  "battle",
  "repechage",
  "final",
  "finished",
];

function processTournamentTurn(
  hako: Hakojima,
  random: (n: number) => number,
): void {
  const withMonster = settings.gameMode === "tournament_monster";
  const tournament = hako.community.tournament;
  if (tournament.phase === "finished") {
    return;
  }
  if (tournament.phase === "idle") {
    tournament.phase = "qualifying";
    tournament.round = 1;
  }

  const active = hako.islands.filter(
    (isl) =>
      !isl.isBattleField &&
      !isl.predelete &&
      !tournament.eliminatedIds.includes(isl.id),
  );

  // ペア未編成なら編成
  if (tournament.pairs.length === 0 && active.length >= 2) {
    for (let i = 0; i + 1 < active.length; i += 2) {
      tournament.pairs.push({
        islandAId: active[i].id,
        islandBId: active[i + 1].id,
      });
    }
  }

  // 5ターンごとにフェーズ進行・対戦処理
  if (hako.islandTurn % 5 !== 0) {
    return;
  }

  if (
    tournament.phase === "battle" ||
    tournament.phase === "repechage" ||
    tournament.phase === "final"
  ) {
    for (const pair of tournament.pairs) {
      if (pair.winnerId !== undefined) continue;
      const a = hako.islands.find((i) => i.id === pair.islandAId);
      const b = hako.islands.find((i) => i.id === pair.islandBId);
      if (!a || !b) {
        pair.winnerId = a?.id ?? b?.id;
        continue;
      }
      const scoreA = calcTournamentPower(a, withMonster) + random(200);
      const scoreB = calcTournamentPower(b, withMonster) + random(200);
      const winner = scoreA >= scoreB ? a : b;
      const loser = scoreA >= scoreB ? b : a;
      pair.winnerId = winner.id;
      winner.rankPoint += 20;
      if (tournament.phase !== "repechage") {
        tournament.eliminatedIds.push(loser.id);
      }
      const entry = `T${hako.islandTurn} [${tournament.phase}] ${winner.name} vs ${loser.name} -> ${winner.name}`;
      tournament.logs.unshift(entry);
      if (tournament.logs.length > 50) {
        tournament.logs.length = 50;
      }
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
  }

  const idx = TOURNAMENT_ORDER.indexOf(tournament.phase);
  const nextPhase =
    idx >= 0 && idx + 1 < TOURNAMENT_ORDER.length
      ? TOURNAMENT_ORDER[idx + 1]
      : "finished";
  tournament.phase = nextPhase;
  tournament.round++;

  if (nextPhase === "finished") {
    const survivors = hako.islands.filter(
      (isl) => !isl.isBattleField && !tournament.eliminatedIds.includes(isl.id),
    );
    const champ = survivors[0] ?? hako.islands[0];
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
  } else if (nextPhase === "battle" || nextPhase === "final") {
    const survivors = hako.islands.filter(
      (isl) =>
        !isl.isBattleField &&
        !isl.predelete &&
        !tournament.eliminatedIds.includes(isl.id),
    );
    tournament.pairs = [];
    for (let i = 0; i + 1 < survivors.length; i += 2) {
      tournament.pairs.push({
        islandAId: survivors[i].id,
        islandBId: survivors[i + 1].id,
      });
    }
  }
}

/**
 * ターン終了時のゲームモード処理（終了ターン上限 / サバイバル / トーナメント）。
 */
export function processGameModeTurnEnd(
  hako: Hakojima,
  random: (n: number) => number,
): void {
  if (settings.gameMode === "survival") {
    const candidates = hako.islands.filter(
      (isl) => !isl.isBattleField && !isl.predelete,
    );
    const interval = Math.max(1, settings.survivalInterval || 10);
    if (candidates.length >= 2 && hako.islandTurn % interval === 0) {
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
        winner.money = Math.min(
          settings.maxMoney,
          winner.money + (settings.survivalPrize || 20000),
        );
        hako.community.gameEnded = true;
        hako.community.gameWinnerId = winner.id;
        hako.community.gameWinnerName = winner.name;
        hako.logData.pushEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "survival_win",
            island: winner.name,
            amount: settings.survivalPrize || 20000,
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
    processTournamentTurn(hako, random);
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
