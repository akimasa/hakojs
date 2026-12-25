import {
  encodeHistoryEvent,
  getLocale,
  type HistoryEvent,
  type PublicMoney,
} from "../i18n";
import {
  computeCampInfoList,
  sanitizeCustomCss,
  sanitizeSafeUrl,
} from "./community";
import {
  getEffectiveMaxIsland,
  getEffectiveUnitTime,
  getProtectionMark,
  getTournamentMode,
  isAllyDispEnabled,
  isAllyFeatureEnabled,
  isGameEnded,
  isTournamentBye,
  isTournamentMode,
  isWarMode,
  type ProtectionMark,
  TOURNAMENT_TIME_DEVELOP,
  TOURNAMENT_TIME_FIGHT,
  TOURNAMENT_TIME_QUALIFYING,
} from "./gameMode";
import type Hakojima from "./Hakojima";
import { camouflageLands, computeIslandMetrics, countYousyoku } from "./hex";
import * as Island from "./Island";
import { maskBbsForViewer } from "./islandActions";
import * as lib from "./lib";
import settings, {
  getEffectiveBaseLevelUp,
  getEffectiveSBaseLevelUp,
  isQhakoRuleset,
} from "./settings";
import { computeMissileK } from "./turn/qhakoMonsters";
import { getSeasonMonth, parseWeather, WEATHER_FOG } from "./weather";

export interface ExtendedIslandSummary extends Island.IslandSummary {
  oceanX: number;
  oceanY: number;
  tower: number;
  winP: number;
  loseP: number;
  possess: number;
  spacePop: number;
  prevRank: number;
  turnsu: number;
  allex: number;
  fullComment?: string;
  protectionMark: ProtectionMark;
}

export interface ExtendedCamouflagedIsland extends Island.CamouflagedIsland {
  allex: number;
  turnsu: number;
  zyuni: number;
  yousyoku: number;
  missileK?: number;
  missileA?: number;
  cmdTurn?: number;
  cmdIp?: string;
  cmdId?: number;
  cmdtime?: number;
}

export function getIsland(
  hako: Hakojima,
  id: number,
): Island.Island | undefined {
  return hako.islands.find((ele) => ele.id === id);
}

export function isBattleFieldIsland(island: {
  id: number;
  isBattleField?: boolean;
}): boolean {
  return Boolean(island.isBattleField) || island.id > 90;
}

export function getIslandRank(hako: Hakojima, id: number): number {
  let bfCount = 0;
  for (let idx = 0; idx < hako.islands.length; idx++) {
    const isl = hako.islands[idx];
    if (isBattleFieldIsland(isl)) {
      bfCount++;
      if (isl.id === id) return 0;
    } else if (isl.id === id) {
      return idx + 1 - bfCount;
    }
  }
  return 0;
}

export function getIslandNames(
  hako: Hakojima,
): Array<{ id: number; name: string; ally: number; isBattleField: boolean }> {
  return hako.islands.map((island) => ({
    id: island.id,
    name: island.name,
    ally: island.ally ?? 0,
    isBattleField: island.isBattleField || island.id > 90,
  }));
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

export function getPublicProfile(hako: Hakojima, islandId: number) {
  const p = hako.community.profiles[islandId];
  if (!p) return null;
  return {
    bio: p.bio,
    myhomeImage: sanitizeSafeUrl(p.myhomeImage),
    customBg: sanitizeSafeUrl(p.customBg),
    customCss: sanitizeCustomCss(p.customCss),
    useBgImage: p.useBgImage ?? true,
    hideProfile: p.hideProfile,
    lastModify: p.lastModify ?? 0,
  };
}

export function getSolarWindForecast(
  turn: number,
  scheduledTurn?: number,
): {
  active: boolean;
  nextTurn: number;
} {
  if (scheduledTurn !== undefined && scheduledTurn > 0) {
    return {
      active: turn >= scheduledTurn,
      nextTurn: scheduledTurn,
    };
  }
  const cycle = 40;
  const pos = turn % cycle;
  const active = turn > 0 && pos >= 38;
  const nextTurn = active ? turn : turn + (38 - pos);
  return { active, nextTurn };
}

/** Perl monsterlist.cgi:417-469: 特殊技と期間勝利数 (怪獣杯の途中経過) は誰にも出さない */
export function toPublicPetMonster(
  pet: Island.PetMonster,
): Island.PublicPetMonster {
  const {
    special: _special,
    winh: _winh,
    ...rest
  } = pet as Island.PetMonster & { winh?: number };
  return rest;
}

export function getCamouflagedIsland(
  hako: Hakojima,
  id: number,
  options?: { viewerIslandId?: number; isAdmin?: boolean },
): ExtendedCamouflagedIsland | undefined {
  const idx = hako.islands.findIndex((ele) => ele.id === id);
  if (idx < 0) {
    return undefined;
  }
  const island = hako.islands[idx];
  // Perl hako-map.cgi:178-212: 認証観光は自島でも観光者と同じ表示 (islandMap(0, $HprintID))
  const isOwner = !isQhakoRuleset() && options?.viewerIslandId === island.id;
  const isPrivilegedViewer = isOwner || Boolean(options?.isAdmin);

  // 天候濃霧による島全体 fog=true は撤廃し、局所濃霧（霧怪獣・霧防衛）のみをマップに適用
  const weatherFog =
    isQhakoRuleset() && parseWeather(island.weather).today === WEATHER_FOG;
  const viewerIsland =
    options?.viewerIslandId !== undefined
      ? getIsland(hako, options.viewerIslandId)
      : undefined;
  const maskedBbs = maskBbsForViewer(
    island.bbs,
    island,
    {
      isOwner,
      isAdmin: options?.isAdmin,
      viewerIslandId: options?.viewerIslandId,
      viewerAlly: viewerIsland?.ally,
    },
    hako,
  );
  const metrics = computeIslandMetrics(island, hako.spaceMap);
  const camouflagedLands = camouflageLands(island.lands, {
    viewerIslandId: options?.viewerIslandId,
    islandId: island.id,
    fog: false,
    isOwner: isPrivilegedViewer,
    isAdmin: Boolean(options?.isAdmin),
  });

  // Perl hako-map.cgi:1225-1258: 観光者には Warp/WarpR の移動先ID・方向をマスク
  if (!isPrivilegedViewer) {
    for (let x = 0; x < camouflagedLands.length; x++) {
      const col = camouflagedLands[x];
      if (!col) continue;
      for (let y = 0; y < col.length; y++) {
        const cell = col[y];
        if (
          cell &&
          (cell.kind === Island.lands.Warp || cell.kind === Island.lands.WarpR)
        ) {
          cell.kind = Island.lands.Warp;
          cell.value = 0;
        }
      }
    }
  }

  const hasFogTile = camouflagedLands.some((col) =>
    col.some((cell) => cell.fog),
  );

  // Perl hako-map.cgi:729-770: MissileK / MissileA は owner・admin・hideMoneyMode===1 のみ実値表示、観光時は機密(null)
  const canSeeSecretMilitary =
    isPrivilegedViewer || settings.hideMoneyMode === 1;
  const rawMissileK = computeMissileK(island, hako);
  const rawMissileA = typeof island.missileA === "number" ? island.missileA : 0;

  return {
    rank: getIslandRank(hako, island.id),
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
    lands: camouflagedLands,
    bbs: maskedBbs,
    ownerName: island.ownerName,
    ally: island.ally,
    // 偽装した地形の数などが分かる値は、画面に出さないので観光者には返さない
    ...(isPrivilegedViewer
      ? {
          evil: island.evil,
          shipCount: metrics.shipCount,
          forestRate: metrics.forestRate,
          seaRate: metrics.seaRate,
          bank: island.bank,
          forest: island.forest,
        }
      : {}),
    fogActive: weatherFog || hasFogTile,
    militaryPower: canSeeSecretMilitary ? metrics.militaryPower : undefined,
    spacePop: metrics.spacePop,
    profile: getPublicProfile(hako, island.id),
    ore: island.ore,
    oil: island.oil,
    weapon: island.weapon,
    weather: island.weather,
    weatherHistory: island.weatherHistory,
    vprizes: island.vprizes,
    rankPoint: island.rankPoint,
    sfarm: island.sfarm,
    yousyoku: countYousyoku(island),
    tower: island.tower,
    seisei: island.seisei,
    port: island.port,
    fireStation: island.fireStation,
    police: island.police,
    hospital: island.hospital,
    windmill: island.windmill,
    school: island.school,
    isBattleField: isBattleFieldIsland(island),
    // Perl hako-map.cgi:2746-2751: 地上マップに土管(Dokan)が存在するスロットのみ返却
    underground: island.underground
      .map((slot, no) => ({ ...slot, no }))
      .filter(
        (slot) =>
          slot.x >= 0 &&
          slot.y >= 0 &&
          island.lands[slot.x]?.[slot.y]?.kind === Island.lands.Dokan,
      )
      .map((slot) => ({
        x: isPrivilegedViewer ? slot.x : -1,
        y: isPrivilegedViewer ? slot.y : -1,
        grid: slot.grid,
        no: slot.no,
      })),
    satellites: island.satellites,
    petMonster: island.petMonster && toPublicPetMonster(island.petMonster),
    esa: island.esa,
    warExp: island.allex,
    allex: island.allex,
    turnsu: island.turnsu,
    zyuni: island.zyuni,
    missileK: canSeeSecretMilitary ? rawMissileK : undefined,
    missileA: canSeeSecretMilitary ? rawMissileA : undefined,
    cmdTurn: isPrivilegedViewer ? island.cmdTurn : undefined,
    cmdIp: isPrivilegedViewer ? island.cmdIp : undefined,
    cmdId: isPrivilegedViewer ? island.cmdId : undefined,
    cmdtime: isPrivilegedViewer ? island.cmdtime : undefined,
  };
}

export function getIslandsCamouflagedSummary(
  hako: Hakojima,
): ExtendedIslandSummary[] {
  const tournament = hako.community.tournament;
  const oceanCoords = new Map<number, { x: number; y: number }>();
  if (hako.oceanMap?.grid) {
    for (let x = 0; x < hako.oceanMap.size; x++) {
      for (let y = 0; y < hako.oceanMap.size; y++) {
        const cell = hako.oceanMap.grid[x]?.[y];
        if (cell && cell.kind === Island.lands.OceanPlayer && cell.value > 0) {
          oceanCoords.set(cell.value, { x, y });
        }
      }
    }
  }

  // 全島の nation 占有マスを集計（winP/loseP 未設定時のライブフォールバック用）
  const liveWinMap = new Map<number, number>();
  for (const isl of hako.islands) {
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        const cell = isl.lands[x]?.[y];
        if (
          cell?.nation !== undefined &&
          cell.nation > 0 &&
          cell.nation !== isl.id
        ) {
          liveWinMap.set(cell.nation, (liveWinMap.get(cell.nation) ?? 0) + 1);
        }
      }
    }
  }

  // Perl hako-top.cgi:348-364: Battle Field (id > 90) を除いた通常島へ 1 始まり連番を割り当てる
  let bfCount = 0;
  return hako.islands.map((island, idx) => {
    const isBf = isBattleFieldIsland(island);
    if (isBf) {
      bfCount++;
    }
    const rank = isBf ? 0 : idx + 1 - bfCount;
    let monsterCount = 0;
    let selfPossessedCells = 0;
    let occupiedByOthers = 0;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        const cell = island.lands[x]?.[y];
        if (!cell) continue;
        // Perl hako-turn.cgi:9793-9795, 9942 (monsfound): 究想いのらは数えない
        if (cell.kind === Island.lands.Monster) {
          monsterCount++;
        }
        if (
          cell.nation !== undefined &&
          cell.nation > 0 &&
          cell.nation !== island.id
        ) {
          occupiedByOthers++;
        } else {
          // Perl hako-turn.cgi:9610, 9928: $LandCount{0} は自島未占有(自占有)マス数
          selfPossessedCells++;
        }
      }
    }
    const pair = tournament.pairs.find(
      (p) =>
        p.winnerId === undefined &&
        (p.islandAId === island.id || p.islandBId === island.id),
    );
    const opponentId = pair
      ? pair.islandAId === island.id
        ? pair.islandBId
        : pair.islandAId
      : undefined;
    const opponent =
      opponentId !== undefined && opponentId > 0
        ? getIsland(hako, opponentId)
        : undefined;
    // Perl hako-top.cgi:521-531: phase=finished -> 終了, fight_id=-1 -> 不戦勝, 相手未定 -> 未定, 決定 -> 相手島名
    let tournamentOpponentStatus: Island.TournamentOpponentStatus;
    let tournamentOpponentId: number | null;
    let tournamentOpponentName: string;
    if (tournament.phase === "finished") {
      tournamentOpponentStatus = "finished";
      tournamentOpponentId = null;
      tournamentOpponentName = "";
    } else if (opponentId === -1) {
      tournamentOpponentStatus = "bye";
      tournamentOpponentId = -1;
      tournamentOpponentName = "";
    } else if (opponent) {
      tournamentOpponentStatus = "matched";
      tournamentOpponentId = opponent.id;
      tournamentOpponentName = opponent.name;
    } else {
      tournamentOpponentStatus = "tbd";
      tournamentOpponentId = null;
      tournamentOpponentName = "";
    }
    const metrics = computeIslandMetrics(island, hako.spaceMap);
    const oceanPos = oceanCoords.get(island.id);
    // Perl hako-top.cgi:516: 獲得経験値は基地現在値合計ではなく累積値 $island->{'allex'}
    const warExp = island.allex;

    return {
      rank,
      prevRank: island.zyuni > 0 ? island.zyuni : rank,
      turnsu: island.turnsu,
      oceanX: oceanPos ? oceanPos.x : -1,
      oceanY: oceanPos ? oceanPos.y : -1,
      winP: island.winP > 0 ? island.winP : (liveWinMap.get(island.id) ?? 0),
      loseP: island.loseP > 0 ? island.loseP : occupiedByOthers,
      possess: island.possess > 0 ? island.possess : selfPossessedCells,
      name: island.name,
      id: island.id,
      prize: island.prize,
      absent: island.absent,
      // Perl hako-top.cgi:496: トップ一覧表示時は 70 カラムへ切り揃え（詳細表示用に fullComment も保持）
      comment: lib.cutColumnEuc(island.comment, 70),
      fullComment: island.comment,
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
      status: island.status,
      rankPoint: island.rankPoint,
      sfarm: island.sfarm,
      tower: island.tower,
      seisei: island.seisei,
      port: island.port,
      fireStation: island.fireStation,
      police: island.police,
      hospital: island.hospital,
      windmill: island.windmill,
      school: island.school,
      isBattleField: isBf,
      ownerName: island.ownerName,
      commentLabels: island.commentLabels,
      protectionMark: getProtectionMark(island, {
        unProtectionTurns: settings.unProtectionTurns,
        gameMode: settings.gameMode,
        ...getSummaryModeFlags(hako),
      }),
      predelete: island.predelete,
      tournamentBye: isTournamentBye(hako, island.id),
      ally: island.ally,
      orderFlags: island.orderFlags,
      presents: island.presents,
      monsterCount,
      warExp,
      allex: island.allex,
      tournamentOpponentId,
      tournamentOpponentStatus,
      tournamentOpponentName,
      militaryPower:
        settings.hideMoneyMode === 1 ? metrics.militaryPower : undefined,
      spacePop: metrics.spacePop,
    };
  });
}

/** 画面が組み合わせを判定するための独立フラグ (古い保存済み設定には無いので任意) */
function getSummaryModeFlags(hako: Hakojima): {
  warFlg?: number;
  tournamentMode?: number;
} {
  return {
    warFlg: isWarMode(hako) ? 1 : 0,
    tournamentMode: getTournamentMode(hako),
  };
}

export function getSummary(hako: Hakojima) {
  const islands = getIslandsCamouflagedSummary(hako);
  // Perl hako-top.cgi:799-855: 陣営機能が無効のときは陣営表 (全島の合計) を出さない
  const rawCampSummary = isAllyFeatureEnabled(hako)
    ? computeCampInfoList(hako)
    : [];
  const campHist = hako.community.campShareHistory;
  const prevCampEntry =
    campHist.length >= 2
      ? campHist[campHist.length - 2]
      : campHist.length === 1 && campHist[0].turn < hako.islandTurn
        ? campHist[0]
        : undefined;
  const campSummary = rawCampSummary.map((c) => ({
    ...c,
    prevTotalPop: prevCampEntry?.pops?.[c.ally],
  }));

  // Perl hako-top.cgi:31-52, 95-122:
  // トーナメント時はフェーズ別の @HtmTime1..3、通常時は @HflexTime を使用
  const gameEnded = isGameEnded(hako);
  let flexTime: number[];
  if (isTournamentMode(hako)) {
    const phase = hako.community.tournament.phase;
    if (gameEnded || phase === "finished") {
      flexTime = [];
    } else if (phase === "develop") {
      flexTime = [...TOURNAMENT_TIME_DEVELOP];
    } else if (
      phase === "battle" ||
      phase === "final" ||
      phase === "repechage"
    ) {
      flexTime = [...TOURNAMENT_TIME_FIGHT];
    } else {
      flexTime = [...TOURNAMENT_TIME_QUALIFYING];
    }
  } else {
    const rawFlex = settings.flexTime as unknown;
    flexTime = Array.isArray(rawFlex)
      ? rawFlex
          .map((entry) => {
            if (
              typeof entry === "number" &&
              Number.isFinite(entry) &&
              entry >= 0
            ) {
              return entry;
            }
            if (
              entry &&
              typeof entry === "object" &&
              "unitTime" in entry &&
              typeof (entry as { unitTime: unknown }).unitTime === "number" &&
              Number.isFinite((entry as { unitTime: number }).unitTime) &&
              (entry as { unitTime: number }).unitTime >= 0
            ) {
              return (entry as { unitTime: number }).unitTime / 3600;
            }
            return null;
          })
          .filter((h): h is number => h !== null)
      : [];
  }
  const flexTimeSet = flexTime.length > 0 ? 1 : 0;
  const adminOnlyCreate = Boolean(hako.community.adminOnlyCreate);

  return {
    nextId: hako.nextId,
    islandLastTime: hako.islandLastTime,
    islandTurn: hako.islandTurn,
    seasonMonth: getSeasonMonth(hako.islandTurn),
    solarWind: getSolarWindForecast(
      hako.islandTurn,
      hako.spaceMap.solarWindTurn,
    ),
    // Perl hako-top.cgi:281-287: $Hdishangen == 2 のときのみ 100T 周期で半減中表示
    disasterHalfLife:
      settings.disHangen === 2 && Math.floor(hako.islandTurn / 100) % 2 === 0,
    adminOnlyCreate,
    campSummary,
    effectiveUnitTime: getEffectiveUnitTime(hako.islandTurn, hako),
    gameEnded,
    gameWinnerName: hako.community.gameWinnerName,
    tournament: hako.community.tournament,
    islands,
    settings: {
      ruleset: settings.ruleset,
      gameMode: settings.gameMode,
      ...getSummaryModeFlags(hako),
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
      baseLevelUp: getEffectiveBaseLevelUp(settings, hako),
      sBaseLevelUp: getEffectiveSBaseLevelUp(settings, hako),
      maxIsland: getEffectiveMaxIsland(hako),
      hideMoneyMode: settings.hideMoneyMode,
      useLbbs: settings.useLbbs,
      lbbsMax: settings.lbbsMax,
      lbbsAuth: settings.lbbsAuth,
      lbbsAnon: settings.lbbsAnon,
      lbbsSpeaker: settings.lbbsSpeaker,
      allyFlg: isAllyFeatureEnabled(hako) ? 1 : 0,
      allyBbs: isTournamentMode(hako) ? 0 : settings.allyBbs,
      allyDisp: isAllyDispEnabled(hako) ? 1 : 0,
      disHangen: settings.disHangen,
      flexTimeSet,
      flexTime,
      topLogTurn: settings.topLogTurn,
      turnPrizeUnit: settings.turnPrizeUnit,
      turnPrizeInterval: settings.turnPrizeUnit,
      ...(settings.ruleset === "qhako"
        ? { turnPrizeVarious: settings.turnPrizeVarious }
        : {}),
      adminOnlyCreate,
      adminMode: adminOnlyCreate ? 1 : 0,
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
      disableBuyCommand: Boolean(settings.disableBuyCommand),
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
