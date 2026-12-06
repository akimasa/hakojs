import {
  encodeHistoryEvent,
  getLocale,
  type HistoryEvent,
  type PublicMoney,
} from "../i18n";
import { getEffectiveUnitTime, isGameEnded } from "./gameMode";
import type Hakojima from "./Hakojima";
import { camouflageLands } from "./hex";
import * as Island from "./Island";
import * as lib from "./lib";
import settings, { isQhakoRuleset } from "./settings";
import { parseWeather, WEATHER_FOG } from "./weather";

export function getIsland(
  hako: Hakojima,
  id: number,
): Island.Island | undefined {
  return hako.islands.find((ele) => ele.id === id);
}

export function getIslandRank(hako: Hakojima, id: number): number {
  const idx = hako.islands.findIndex((ele) => ele.id === id);
  return idx >= 0 ? idx + 1 : 0;
}

export function getIslandNames(
  hako: Hakojima,
): Array<{ id: number; name: string }> {
  return hako.islands.map((island) => ({ id: island.id, name: island.name }));
}

// 1000億単位丸めルーチン（hideMoneyMode: 0=非表示, 1=厳密値, 2=100の位で四捨五入）
export function toPublicMoney(money: number): PublicMoney | null {
  if (settings.hideMoneyMode === 0) {
    return null;
  }
  if (settings.hideMoneyMode === 1) {
    return { kind: "exact", value: money };
  }
  if (money < 500) {
    return { kind: "below", value: 500 };
  }
  const rounded = Math.trunc((money + 500) / 1000);
  return { kind: "approx", value: rounded * 1000 };
}

export function formatPublicMoney(
  money: number,
  localeCode?: string,
): string | null {
  return getLocale(localeCode).format.publicMoney(toPublicMoney(money));
}

export function getCamouflagedIsland(
  hako: Hakojima,
  id: number,
  options?: { viewerIslandId?: number },
): Island.CamouflagedIsland | undefined {
  const idx = hako.islands.findIndex((ele) => ele.id === id);
  if (idx < 0) {
    return undefined;
  }
  const island = hako.islands[idx];
  const fog =
    isQhakoRuleset() && parseWeather(island.weather).today === WEATHER_FOG;
  return {
    rank: idx + 1,
    name: island.name,
    id: island.id,
    prize: island.prize,
    absent: island.absent,
    comment: island.comment,
    money: toPublicMoney(island.money),
    pop: island.pop,
    food: island.food,
    area: island.area,
    farm: island.farm,
    factory: island.factory,
    mountain: island.mountain,
    score: island.score,
    lands: camouflageLands(island.lands, {
      viewerIslandId: options?.viewerIslandId,
      fog,
    }),
    bbs: island.bbs,
    ore: island.ore,
    oil: island.oil,
    weapon: island.weapon,
    weather: island.weather,
    weatherHistory: island.weatherHistory,
    vprizes: island.vprizes,
    rankPoint: island.rankPoint,
    sfarm: island.sfarm,
    tower: island.tower,
    seisei: island.seisei,
    bank: island.bank,
    port: island.port,
    forest: island.forest,
    fireStation: island.fireStation,
    police: island.police,
    hospital: island.hospital,
    windmill: island.windmill,
    school: island.school,
    isBattleField: island.isBattleField,
    underground: island.underground.map((slot) => ({
      x: -1,
      y: -1,
      grid: slot.grid,
    })),
    satellites: island.satellites,
    petMonster: island.petMonster,
  };
}

export function getIslandsCamouflagedSummary(
  hako: Hakojima,
): Island.IslandSummary[] {
  const tournament = hako.community.tournament;
  return hako.islands.map((island, idx) => {
    let monsterCount = 0;
    let warExp = 0;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        const cell = island.lands[x]?.[y];
        if (!cell) continue;
        if (
          cell.kind === Island.lands.Monster ||
          cell.kind === Island.lands.KInora
        ) {
          monsterCount++;
        } else if (
          cell.kind === Island.lands.Base ||
          cell.kind === Island.lands.Sbase
        ) {
          warExp += cell.value;
        }
      }
    }
    const pair = tournament.pairs.find(
      (p) => p.islandAId === island.id || p.islandBId === island.id,
    );
    const opponentId = pair
      ? pair.islandAId === island.id
        ? pair.islandBId
        : pair.islandAId
      : undefined;
    const opponent =
      opponentId !== undefined ? getIsland(hako, opponentId) : undefined;

    return {
      rank: idx + 1,
      name: island.name,
      id: island.id,
      prize: island.prize,
      absent: island.absent,
      comment: island.comment,
      money: toPublicMoney(island.money),
      food: island.food,
      pop: island.pop,
      area: island.area,
      farm: island.farm,
      factory: island.factory,
      mountain: island.mountain,
      ore: island.ore,
      oil: island.oil,
      weapon: island.weapon,
      weather: island.weather,
      weatherHistory: island.weatherHistory,
      vprizes: island.vprizes,
      rankPoint: island.rankPoint,
      sfarm: island.sfarm,
      tower: island.tower,
      seisei: island.seisei,
      bank: island.bank,
      port: island.port,
      forest: island.forest,
      fireStation: island.fireStation,
      police: island.police,
      hospital: island.hospital,
      windmill: island.windmill,
      school: island.school,
      isBattleField: island.isBattleField,
      ownerName: island.ownerName,
      commentLabels: island.commentLabels,
      evil: island.evil,
      predelete: island.predelete,
      ally: island.ally,
      orderFlags: island.orderFlags,
      presents: island.presents,
      monsterCount,
      warExp,
      tournamentOpponentName: opponent?.name ?? "",
    };
  });
}

export function getSummary(hako: Hakojima) {
  return {
    nextId: hako.nextId,
    islandLastTime: hako.islandLastTime,
    islandTurn: hako.islandTurn,
    effectiveUnitTime: getEffectiveUnitTime(),
    gameEnded: isGameEnded(hako),
    gameWinnerName: hako.community.gameWinnerName,
    tournament: hako.community.tournament,
    islands: getIslandsCamouflagedSummary(hako),
    settings: {
      ruleset: settings.ruleset,
      gameMode: settings.gameMode,
      lastTurn: settings.lastTurn,
      repeatTurn: settings.repeatTurn,
      survivalInterval: settings.survivalInterval,
      survivalPrize: settings.survivalPrize,
      unProtectionTurns: settings.unProtectionTurns,
      unitArea: settings.unitArea,
      unitFood: settings.unitFood,
      unitMoney: settings.unitMoney,
      unitPop: settings.unitPop,
      unitTime: settings.unitTime,
      unitTree: settings.unitTree,
      costChangeName: settings.costChangeName,
      baseLevelUp: settings.baseLevelUp,
      sBaseLevelUp: settings.sBaseLevelUp,
      maxIsland: settings.maxIsland,
      hideMoneyMode: settings.hideMoneyMode,
      useLbbs: settings.useLbbs,
      lbbsMax: settings.lbbsMax,
      monsterImage: settings.monsterImage,
      monsterImage2: settings.monsterImage2,
      monsterName: settings.monsterName,
      monsterSpecial: settings.monsterSpecial,
      monumentImage: settings.monumentImage,
      monumentName: settings.monumentName,
      prize: settings.prize,
      islandSize: settings.islandSize,
      commandMax: settings.commandMax,
      debug: settings.debug,
    },
  };
}

export function authIsland(
  hako: Hakojima,
  id: number,
  input: string,
): Promise<void> {
  const island = getIsland(hako, id);
  if (island === undefined) {
    return Promise.reject(new Error("Island not found"));
  }
  return lib.checkPassword(island.password, input);
}

// 記録ログの追加と保持行数調整
export function pushHistory(hako: Hakojima, log: string): void {
  hako.history.push({ turn: hako.islandTurn, log });
  if (hako.history.length > settings.historyMax) {
    hako.history = hako.history.slice(
      hako.history.length - settings.historyMax,
    );
  }
}

export function pushHistoryEvent(hako: Hakojima, event: HistoryEvent): void {
  pushHistory(hako, encodeHistoryEvent(event));
}
