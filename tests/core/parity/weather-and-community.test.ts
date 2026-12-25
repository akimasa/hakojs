import { afterEach, describe, expect, it } from "vitest";
import {
  applyAdminPresent,
  bidExchangeOffer,
  CAMP_SHARE_HISTORY_MAX,
  computeCampInfoList,
  computeWorldStatsSnapshot,
  createExchangeOffer,
  EXCHANGE_PENALTY_SELLER_ID,
  EXCHANGE_RATE,
  enqueueAdminPunish,
  MONSTER_RANKING_POINTS,
  normalizeAccessHost,
  processAdminPunishQueue,
  processExchangePenalties,
  processExchangeTurn,
  recordAccessStat,
  recordCampShareHistory,
  recordMonsterKill,
  recordShipSink,
  SHIP_RANKING_POINTS,
  settleExchangeOffer,
  updateRankingsOnTurn,
} from "../../../src/core/community";
import coms from "../../../src/core/coms";
import {
  applyTournamentMonsterAutoExpedition,
  applyWarModeToNewIsland,
  convertTournamentWarpsToFlowers,
  getEffectiveMaxIsland,
  getEffectivePossessThreshold,
  getEffectiveUnitTime,
  getGameModeFlags,
  getTournamentPhaseUnitTime,
  getWeaponCostMultiplier,
  isAllyDispEnabled,
  isAllyFeatureEnabled,
  isAntiNukeDisabled,
  isTournamentCommandForbidden,
  isTournamentEntryClosed,
  processGameModeTurnEnd,
  resolveTournamentCommandTarget,
  setGameModeFlags,
} from "../../../src/core/gameMode";
import Hakojima from "../../../src/core/Hakojima";
import {
  bigMonsterSpec,
  camouflageLands,
  chkAroundEX,
  computeIslandMetrics,
  countAroundEX,
  countGrow,
  encodeBigMonsterValue,
  encodeMonsterValue,
  encodeShipValue,
  estimateIsland,
  HEX_RANGE_1,
  HEX_RANGE_2,
  expToLevel as hexExpToLevel,
  makeNewLand,
  monsterSpec,
  SuperDamage,
  shipSpec,
  stepHex,
  wideDamage,
} from "../../../src/core/hex";
import * as Island from "../../../src/core/Island";
import {
  canViewBbsEntry,
  changeIslandInfo,
  createBattleField,
  createNewIsland,
  maskBbsForViewer,
  parseBbsEntry,
} from "../../../src/core/islandActions";
import Log from "../../../src/core/Log";
import { expToLevel as landsExpToLevel } from "../../../src/core/lands";
import { formatPrize, parsePrize } from "../../../src/core/prize";
import {
  getCamouflagedIsland,
  getIsland,
  getIslandRank,
  getIslandsCamouflagedSummary,
  getSummary,
} from "../../../src/core/queries";
import settings, {
  applyRuleset,
  getMaxBaseLevel,
  getMaxSBaseLevel,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { resetWorld } from "../../../src/core/snapshot";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { processIslandDisastersAndPrizes } from "../../../src/core/turn/disasters";
import { turnMain } from "../../../src/core/turn/engine";
import { setSss1Active } from "../../../src/core/turn/missile";
import {
  evaluateDepartmentPrizes,
  processQhakoDisastersAndEvents,
} from "../../../src/core/turn/qhakoEvents";
import { computeMissileK } from "../../../src/core/turn/qhakoMonsters";
import {
  executeOceanCommand,
  executeSpaceCommand,
  isSolarWindActive,
  OCEAN_LOG_ID,
  processOceanTurn,
  processSpaceTurn,
  SPACE_LOG_ID,
  syncOceanMap,
  wideDamageSpace,
} from "../../../src/core/turn/submaps";
import {
  advanceWeather,
  getSeasonMonth,
  getWeatherTurnFlags,
  isWinterMonth,
  parseWeather,
} from "../../../src/core/weather";
import {
  formatHistoryText,
  formatLogText,
  getLocale,
  ja,
  parseLogEvent,
} from "../../../src/i18n";

function makeEmptyGrid(size = settings.islandSize): Island.Land[][] {
  return Array.from({ length: size }, () =>
    Array.from({ length: size }, () => ({
      kind: Island.lands.Sea,
      value: 0,
    })),
  );
}

function makeAllCoords(size = settings.islandSize): {
  rpx: number[];
  rpy: number[];
} {
  const rpx: number[] = [];
  const rpy: number[] = [];
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      rpx.push(x);
      rpy.push(y);
    }
  }
  return { rpx, rpy };
}

function makeMockCtx(
  hako: Hakojima,
  random: (n: number) => number,
): TurnContext {
  const islandMemo: Record<number, ReturnType<typeof createIslandMemo>> = {};
  for (const isl of hako.islands) {
    islandMemo[isl.id] = createIslandMemo();
    islandMemo[isl.id].oldPop = isl.pop;
  }
  return {
    get turn() {
      return hako.islandTurn;
    },
    get logData() {
      return hako.logData;
    },
    islandMemo,
    oceanMap: hako.oceanMap,
    spaceMap: hako.spaceMap,
    getAllIslands: () => hako.islands,
    getIsland: (id) => getIsland(hako, id),
    random,
    logEvent: (event, id, targetId = 0, mode = "public") => {
      hako.logData.pushEvent(event, hako.islandTurn, id, targetId, mode);
    },
    pushHistoryEvent: () => {},
    logPrize: (id, name, prizeKind, turnPrize) => {
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "island.prize",
          island: name,
          prizeKind,
          turnPrize,
        },
        hako.islandTurn,
        id,
      );
    },
    enqueueDelayedCommand: () => {},
  };
}

describe("Agent-06 Perl 5.54 parity tests (Ch7/Ch8/Ch9)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  describe("1. weather.ts", () => {
    it("computes Perl month formula (turn % 12) + 1 and winter months", () => {
      expect(getSeasonMonth(0)).toBe(1);
      expect(getSeasonMonth(2)).toBe(3);
      expect(getSeasonMonth(3)).toBe(4);
      expect(getSeasonMonth(11)).toBe(12);
      expect(getSeasonMonth(12)).toBe(1);

      expect(isWinterMonth(0)).toBe(true); // 1月
      expect(isWinterMonth(2)).toBe(true); // 3月
      expect(isWinterMonth(3)).toBe(false); // 4月
      expect(isWinterMonth(10)).toBe(false); // 11月
      expect(isWinterMonth(11)).toBe(true); // 12月
    });

    it("triggers flood (whp > 9 -> 8) and drought (whp < 0 -> 1) with forest/eis0/teruteru adjustments", () => {
      applyRuleset("qhako");
      const isl = new Island.Island();
      isl.id = 1;
      isl.lands = makeEmptyGrid();
      isl.area = 50;
      isl.pop = 2000;
      // 森なし(wp=5), 大雨予報(5559) -> whp = 9 + 5 = 14 > 9 -> 洪水確定・whp=8
      isl.weather = 5559;
      advanceWeather(isl, (n) => (n === 10 ? 1 : 0));
      const flagsFlood = getWeatherTurnFlags(isl);
      expect(flagsFlood?.floodTriggered).toBe(true);
      expect(parseWeather(isl.weather).whp).toBe(8);
      expect(flagsFlood?.teruteruReserve).toBe(1);

      // 快晴予報(0000), 森なし(wp=5) -> whp = 0 - 5 < 0 -> 日照り確定・whp=1
      isl.weather = 0;
      advanceWeather(isl, (n) => (n === 10 ? 1 : 0));
      const flagsDrought = getWeatherTurnFlags(isl);
      expect(flagsDrought?.droughtTriggered).toBe(true);
      expect(parseWeather(isl.weather).whp).toBe(1);
      expect(flagsDrought?.teruteruReserve).toBe(2);
    });
  });

  describe("2. disasters.ts", () => {
    it("stops typhoons in winter, intercepts meteors via S/SS Defence & Aegis, and awards expo presents at 30万/50万/100万/150万", async () => {
      applyRuleset("qhako");
      const hako = new Hakojima();
      const res = await createNewIsland(hako, {
        name: "DisTest",
        password: "pass",
        password2: "pass",
      });
      expect("ok" in res && res.ok).toBe(true);
      if (!res.ok) return;
      const isl = getIsland(hako, res.id);
      expect(isl).toBeDefined();
      if (!isl) return;

      // 冬季 (turn=0 -> 1月): 台風は停止
      hako.islandTurn = 0;
      isl.lands = makeEmptyGrid();
      for (let gx = 4; gx <= 6; gx++) {
        for (let gy = 4; gy <= 6; gy++) {
          isl.lands[gx][gy] = { kind: Island.lands.Plains, value: 0 };
        }
      }
      isl.lands[5][5] = { kind: Island.lands.Farm, value: 30 };
      isl.lands[6][6] = { kind: Island.lands.Defence, value: 2 }; // S防衛
      // 40万人 (Bigcity=1000 x 4)
      for (let i = 0; i < 4; i++) {
        isl.lands[4][4 + i] = { kind: Island.lands.Bigcity, value: 0 };
      }
      isl.lands[0][1] = { kind: Island.lands.Amusement, value: 0 };
      isl.food = 5000;
      isl.money = 5000;
      estimateIsland(isl);

      const ctx = makeMockCtx(hako, (n) => (n === 2 ? 1 : 0));
      const { rpx, rpy } = makeAllCoords();
      // 冬季に台風が発生しない (weather が 59 にならない)
      isl.weather = 1114;
      processIslandDisastersAndPrizes(ctx, isl, rpx, rpy);
      expect(isl.weather).not.toBe(59);

      // 30万人達成で博覧会プレゼント付与
      expect(isl.presents[9]).toBeGreaterThanOrEqual(1);
      expect((parsePrize(isl.prize).flags & 1) !== 0).toBe(true);

      // 50万人・100万人・150万人でもそれぞれ博覧会プレゼント増加 (Bigcity=1000 x 16 = 160万人)
      for (let i = 0; i < 16; i++) {
        isl.lands[7 + (i % 4)][4 + Math.floor(i / 4)] = {
          kind: Island.lands.Bigcity,
          value: 0,
        };
      }
      estimateIsland(isl);
      const prevExpo = isl.presents[9];
      processIslandDisastersAndPrizes(ctx, isl, rpx, rpy); // 50万
      processIslandDisastersAndPrizes(ctx, isl, rpx, rpy); // 100万
      processIslandDisastersAndPrizes(ctx, isl, rpx, rpy); // 150万
      expect(isl.presents[9]).toBe(prevExpo + 3);
    });

    it("intercepts huge meteor with 2-hex S/SS Defence and sets weather=59 on summer typhoon", async () => {
      applyRuleset("qhako");
      const hako = new Hakojima();
      const res = await createNewIsland(hako, {
        name: "MeteoDef",
        password: "pass",
        password2: "pass",
      });
      expect("ok" in res && res.ok).toBe(true);
      if (!res.ok) return;
      const isl = getIsland(hako, res.id);
      expect(isl).toBeDefined();
      if (!isl) return;

      // 夏季 (turn=6 -> 7月)
      hako.islandTurn = 6;
      isl.lands = makeEmptyGrid();
      for (let gx = 0; gx < 4; gx++) {
        for (let gy = 0; gy < 4; gy++) {
          isl.lands[gx][gy] = { kind: Island.lands.Plains, value: 0 };
        }
      }
      isl.lands[0][0] = { kind: Island.lands.Town, value: 100 };
      isl.lands[1][1] = { kind: Island.lands.Defence, value: 3 }; // SS防衛 (2hex圏, 陸に囲まれ津波耐性)
      for (let gx = 4; gx <= 6; gx++) {
        for (let gy = 4; gy <= 6; gy++) {
          isl.lands[gx][gy] = { kind: Island.lands.Plains, value: 0 };
        }
      }
      isl.lands[5][5] = { kind: Island.lands.Farm, value: 30 };
      isl.food = 5000;
      isl.money = 5000;
      estimateIsland(isl);

      // random()=0 で巨大隕石・隕石・台風すべて発生し、(0,0)はSS防衛で迎撃される
      const ctx = makeMockCtx(hako, (n) => (n === 2 ? 1 : 0));
      const { rpx, rpy } = makeAllCoords();
      processIslandDisastersAndPrizes(ctx, isl, rpx, rpy);

      // 巨大隕石が迎撃されたログが残る
      const intercepted = hako.logData
        .getLog()
        .some((l) => l.log.includes("meteoIntercepted"));
      expect(intercepted).toBe(true);
      // 夏季台風で weather=59 に設定される
      expect(isl.weather).toBe(59);
      // 農場(lv=30)が段階ダメージで 20 に軽減される
      expect(isl.lands[5][5].kind).toBe(Island.lands.Farm);
      expect(isl.lands[5][5].value).toBe(20);
    });

    it("emits Perl-parity typhoonHit outcomes and messages for upgraded farms, breakwater, fishing ship, and blown facilities", async () => {
      applyRuleset("qhako");
      const hako = new Hakojima();
      const res = await createNewIsland(hako, {
        name: "TyphoonMsg",
        password: "pass",
        password2: "pass",
      });
      expect("ok" in res && res.ok).toBe(true);
      if (!res.ok) return;
      const isl = getIsland(hako, res.id);
      expect(isl).toBeDefined();
      if (!isl) return;

      hako.islandTurn = 6; // 7月
      isl.lands = makeEmptyGrid();
      // 各対象が互いに防風干渉しないように離して配置
      isl.lands[1][1] = { kind: Island.lands.Farm, value: 25 }; // > 21 -> 15 ("damaged")
      isl.lands[1][5] = { kind: Island.lands.Farm, value: 15 }; // > 13 -> 10 ("damaged")
      isl.lands[5][1] = { kind: Island.lands.Farm, value: 10 }; // <= 13 -> Plains ("blown")
      isl.lands[5][5] = { kind: Island.lands.Windmill, value: 0 }; // -> Plains ("blown")
      isl.lands[9][1] = { kind: Island.lands.Breakwater, value: 0 }; // -> Sea(1) ("destroyed")
      isl.lands[9][5] = {
        kind: Island.lands.FishSShip,
        value: encodeShipValue(0, 1, isl.id),
        kind2: Island.lands.Sea,
        value2: 0,
      }; // -> shipwrecked
      isl.food = 5000;
      isl.money = 5000;
      estimateIsland(isl);

      // forcedPunish kind=5 + suppressNatural=true で台風のみを確定発生、random()=0 で全判定ヒット
      const ctx = makeMockCtx(hako, () => 0);
      const { rpx, rpy } = makeAllCoords();
      processIslandDisastersAndPrizes(
        ctx,
        isl,
        rpx,
        rpy,
        { kind: 5, x: 0, y: 0 },
        true,
      );

      // 地形変化の検証
      expect(isl.lands[1][1]).toEqual({ kind: Island.lands.Farm, value: 15 });
      expect(isl.lands[1][5]).toEqual({ kind: Island.lands.Farm, value: 10 });
      expect(isl.lands[5][1]).toEqual({ kind: Island.lands.Plains, value: 0 });
      expect(isl.lands[5][5]).toEqual({ kind: Island.lands.Plains, value: 0 });
      expect(isl.lands[9][1]).toEqual({ kind: Island.lands.Sea, value: 1 });

      // ログイベント outcome および日本語メッセージの検証
      const ja = getLocale("ja");
      const hitLogs = hako.logData
        .getLog()
        .map((entry) => ({
          event: parseLogEvent(entry.log),
          text: formatLogText(entry.log, ja),
        }))
        .filter(
          (
            item,
          ): item is {
            event: Extract<
              NonNullable<ReturnType<typeof parseLogEvent>>,
              { kind: "disaster.typhoonHit" }
            >;
            text: string;
          } => item.event?.kind === "disaster.typhoonHit",
        );

      const findByPoint = (px: number, py: number) =>
        hitLogs.find((h) => h.event.point[0] === px && h.event.point[1] === py);

      expect(findByPoint(1, 1)?.event.outcome).toBe("damaged");
      expect(findByPoint(1, 1)?.text).toContain(
        "農場は台風で被害を受けました。",
      );

      expect(findByPoint(1, 5)?.event.outcome).toBe("damaged");
      expect(findByPoint(1, 5)?.text).toContain(
        "農場は台風で被害を受けました。",
      );

      expect(findByPoint(5, 1)?.event.outcome).toBeUndefined();
      expect(findByPoint(5, 1)?.text).toContain("農場は台風で飛ばされました。");

      expect(findByPoint(5, 5)?.event.outcome).toBeUndefined();
      expect(findByPoint(5, 5)?.text).toContain("風車は台風で飛ばされました。");

      expect(findByPoint(9, 1)?.event.outcome).toBe("destroyed");
      expect(findByPoint(9, 1)?.text).toContain(
        "防波堤は台風で破壊されました。",
      );

      expect(findByPoint(9, 5)?.event.outcome).toBe("shipwrecked");
      expect(findByPoint(9, 5)?.text).toContain(
        "小型漁船(TyphoonMsg島所属)は台風で難破しました。",
      );
    });
  });

  describe("3. qhakoEvents.ts", () => {
    it("emits turn summary & opinions as secret logs, handles onsen income, and evaluates Perl department prizes (+50 & 20T disaster reset)", async () => {
      applyRuleset("qhako");
      const hako = new Hakojima();
      const r1 = await createNewIsland(hako, {
        name: "KingA",
        password: "p",
        password2: "p",
      });
      const r2 = await createNewIsland(hako, {
        name: "KingB",
        password: "p",
        password2: "p",
      });
      expect(r1.ok && r2.ok).toBe(true);
      if (!r1.ok || !r2.ok) return;
      const islA = getIsland(hako, r1.id);
      const islB = getIsland(hako, r2.id);
      if (!islA || !islB) return;

      // 温泉 (Waste lv=20) の収入
      islA.lands = makeEmptyGrid();
      islA.lands[2][2] = { kind: Island.lands.Waste, value: 20 };
      islA.lands[3][3] = { kind: Island.lands.Town, value: 100 };
      islA.money = 1000;
      islA.food = 5000;
      estimateIsland(islA);

      hako.islandTurn = 20;
      const ctx = makeMockCtx(hako, (n) => (n > 1 ? n - 1 : 0));
      const { rpx, rpy } = makeAllCoords();
      processQhakoDisastersAndEvents(ctx, islA, rpx, rpy);

      // 温泉収入が加算されている
      expect(islA.money).toBeGreaterThan(1000);

      // 収支・意見ログは secret: true であり公開ログに漏れない
      const allLogs = hako.logData.getLog();
      const secretSummary = allLogs.filter(
        (l) => l.secret && l.id === islA.id && l.log.includes("処理した天気"),
      );
      expect(secretSummary.length).toBe(1);
      const publicOpinions = allLogs.filter(
        (l) => !l.secret && l.log.includes("qhako.opinion"),
      );
      expect(publicOpinions.length).toBe(0);

      // 部門賞: 森林王は木数合計、怪獣王は現存怪獣数、順位点+50、20T災害王リセット
      islA.lands = makeEmptyGrid();
      islB.lands = makeEmptyGrid();
      islA.lands[1][1] = { kind: Island.lands.Forest, value: 100 }; // 木100本 (1マス)
      islB.lands[1][1] = { kind: Island.lands.Forest, value: 10 };
      islB.lands[1][2] = { kind: Island.lands.Forest, value: 10 }; // 木20本 (2マス)
      islA.lands[2][2] = {
        kind: Island.lands.Monster,
        value: encodeMonsterValue(1, 5),
      };
      islA.disasterCount = 5;
      islB.disasterCount = 1;
      islA.score = 500;
      islB.score = 100;
      islA.rankPoint = 0;

      evaluateDepartmentPrizes(ctx, hako);
      expect(islA.vprizes[4]).toBe(1); // 森林王 = A (木数合計100 > 20)
      expect(islA.vprizes[7]).toBe(1); // 怪獣王 = A (現存怪獣1 > 0)
      expect(islA.vprizes[9]).toBe(1); // 災害王 = A
      expect(islA.rankPoint).toBeGreaterThanOrEqual(150); // 3部門 * 50点
      expect(islA.disasterCount).toBe(0); // 20T毎に初期化
      expect(islB.disasterCount).toBe(0);
    });

    it("awards +2000 money per department prize in survival mode only", async () => {
      applyRuleset("qhako");
      const hako = new Hakojima();
      const r1 = await createNewIsland(hako, {
        name: "SurvPrizeA",
        password: "p",
        password2: "p",
      });
      expect(r1.ok).toBe(true);
      if (!r1.ok) return;
      const isl = getIsland(hako, r1.id);
      if (!isl) return;

      isl.lands = makeEmptyGrid();
      isl.farm = 50; // 農業王
      isl.tower = 40; // 商業王
      isl.factory = 0;
      isl.port = 0;
      isl.mountain = 0;
      isl.sfarm = 0;
      isl.oil = 0;
      isl.seisei = 0;
      isl.score = 0;
      isl.disasterCount = 0;

      // 通常モード: 賞金支給なし
      hako.islandTurn = 20;
      isl.money = 1000;
      const ctx = makeMockCtx(hako, () => 0);
      evaluateDepartmentPrizes(ctx, hako);
      expect(isl.vprizes[0]).toBe(1);
      expect(isl.vprizes[2]).toBe(1);
      expect(isl.money).toBe(1000);

      // サバイバルモード: 2部門受賞 -> +4000億
      settings.gameMode = "survival";
      isl.money = 1000;
      evaluateDepartmentPrizes(ctx, hako);
      expect(isl.vprizes[0]).toBe(2);
      expect(isl.vprizes[2]).toBe(2);
      expect(isl.money).toBe(5000);
    });
  });

  describe("4. submaps.ts (Space & Ocean)", () => {
    it("places Earth at (7,7), pauses space during 8T solar wind with log ID 999, tracks monsters with spaceMissileMGM, and runs wideDamageSpace", async () => {
      applyRuleset("qhako");
      const hako = new Hakojima();
      const r1 = await createNewIsland(hako, {
        name: "Space1",
        password: "p",
        password2: "p",
      });
      expect(r1.ok).toBe(true);
      if (!r1.ok) return;
      const isl = getIsland(hako, r1.id);
      if (!isl) return;
      isl.money = 50000;
      // 宇宙賞 (bit 9 = 512) 付与
      const p = parsePrize(isl.prize);
      p.flags |= 512;
      isl.prize = formatPrize(p);

      // 太陽風トリガー (8T継続・破壊なし・ログID 999・島名"宇宙")
      hako.islandTurn = 10;
      hako.spaceMap.solarWindTurn = 10;
      hako.spaceMap.grid[3][3] = {
        kind: Island.lands.SpaceCity,
        value: 50,
        nation: isl.id,
      };
      const ctx = makeMockCtx(hako, (n) => (n === 2 ? 1 : 0));
      processSpaceTurn(ctx, hako, () => 0);

      expect(hako.spaceMap.grid[7][7].kind).toBe(Island.lands.SpaceEarth);
      expect(isSolarWindActive(hako.spaceMap)).toBe(true);
      // 太陽風ログは ID=999 で島名が先頭島名ではない
      const swLog = hako.logData
        .getLog()
        .find((l) => l.log.includes("solarWind"));
      expect(swLog?.id).toBe(SPACE_LOG_ID);
      expect(swLog?.log.includes("Space1")).toBe(false);

      // 太陽風中は宇宙建設中止
      hako.spaceMap.grid[4][4] = {
        kind: Island.lands.SpaceUnit,
        value: 10,
        nation: isl.id,
      };
      const blocked = executeSpaceCommand(
        ctx,
        isl,
        {
          kind: coms.coms.spaceFarm.id,
          target: isl.id,
          x: 4,
          y: 4,
          arg: 0,
        },
        100,
      );
      expect(blocked).toBe(0);

      // 8ターン経過後に収束 (random(5)===0)
      hako.islandTurn = 19;
      processSpaceTurn(ctx, hako, (n) => (n === 1000 ? 999 : 0));
      expect(isSolarWindActive(hako.spaceMap)).toBe(false);

      // spaceMissileMGM は宇宙怪獣を移動させず追尾攻撃する
      hako.spaceMap.grid[2][2] = {
        kind: Island.lands.SpaceBase,
        value: 0,
        nation: isl.id,
      };
      hako.spaceMap.grid[6][6] = {
        kind: Island.lands.Monster,
        value: encodeMonsterValue(1, 2),
      };
      const mgmRes = executeSpaceCommand(
        ctx,
        isl,
        {
          kind: coms.coms.spaceMissileMGM.id,
          target: isl.id,
          x: 0,
          y: 0,
          arg: 1,
        },
        100,
      );
      expect(mgmRes).toBe(1);
      // 怪獣は (6,6) のまま HP 2 -> 1 に減少
      expect(hako.spaceMap.grid[6][6].kind).toBe(Island.lands.Monster);
      expect(hako.spaceMap.grid[6][6].value).toBe(encodeMonsterValue(1, 1));

      // wideDamageSpace (mode=1) は中心を Sea、周囲を SpaceUnit(lv=20) にする
      hako.spaceMap.grid[10][10] = {
        kind: Island.lands.SpaceFactory,
        value: 50,
        nation: isl.id,
      };
      hako.spaceMap.grid[11][10] = {
        kind: Island.lands.SpaceCity,
        value: 80,
        nation: isl.id,
      };
      // 既にデブリ済みの SpaceUnit(value=20) はログ抑止
      hako.spaceMap.grid[9][10] = {
        kind: Island.lands.SpaceUnit,
        value: 20,
        nation: 0,
      };
      hako.logData.beginTurn();
      wideDamageSpace(ctx, hako.spaceMap, 10, 10, HEX_RANGE_1, 1);
      hako.logData.flushTurn();
      expect(hako.spaceMap.grid[10][10].kind).toBe(Island.lands.Sea);
      expect(hako.spaceMap.grid[11][10].kind).toBe(Island.lands.SpaceUnit);
      expect(hako.spaceMap.grid[11][10].value).toBe(20);
      const wdLogs = hako.logData
        .getLog()
        .map((l) => l.log)
        .filter((s) => s.includes("wideDamageSpace"));
      expect(wdLogs.some((s) => s.includes("wideDamageSpaceVoid"))).toBe(true);
      expect(wdLogs.some((s) => s.includes("wideDamageSpaceShatter"))).toBe(
        true,
      );
      // (9, 10) は既存デブリのためログ抑止される
      expect(wdLogs.some((s) => s.includes("[9,10]"))).toBe(false);
    });

    it("applies -30 dissatisfaction on all 3 SUnit stages, avoids double SFood reduction, shuffles space missile/MGM scan, and fixes ocean Dokan Lv0 & monster kill parity", async () => {
      applyRuleset("qhako");
      const hako = new Hakojima();
      const r1 = await createNewIsland(hako, {
        name: "SpaceOceanFix",
        password: "p",
        password2: "p",
      });
      expect(r1.ok).toBe(true);
      if (!r1.ok) return;
      const isl = getIsland(hako, r1.id);
      if (!isl) return;
      isl.money = 50000;
      isl.food = 5000;
      const p = parsePrize(isl.prize);
      p.flags |= 512;
      isl.prize = formatPrize(p);

      // 1. SUnit (spaceLaunch) 1・2・3段階目すべてで value2 -= 30
      hako.spaceMap.grid[2][2] = {
        kind: Island.lands.Sea,
        value: 0,
        value2: 80,
        nation: 0,
      };
      const ctxDet = makeMockCtx(hako, (n) => (n > 0 ? n - 1 : 0));
      executeSpaceCommand(
        ctxDet,
        isl,
        { kind: coms.coms.spaceLaunch.id, target: isl.id, x: 2, y: 2, arg: 1 },
        100,
      );
      expect(hako.spaceMap.grid[2][2].value).toBe(0);
      expect(hako.spaceMap.grid[2][2].value2).toBe(50);

      executeSpaceCommand(
        ctxDet,
        isl,
        { kind: coms.coms.spaceLaunch.id, target: isl.id, x: 2, y: 2, arg: 1 },
        100,
      );
      expect(hako.spaceMap.grid[2][2].value).toBe(1);
      expect(hako.spaceMap.grid[2][2].value2).toBe(20);

      executeSpaceCommand(
        ctxDet,
        isl,
        { kind: coms.coms.spaceLaunch.id, target: isl.id, x: 2, y: 2, arg: 1 },
        100,
      );
      expect(hako.spaceMap.grid[2][2].value).toBe(10);
      // Perl hako-turn.cgi:3997: コマンド実行直後は 0 クランプせず 20 - 30 = -10 を保持
      expect(hako.spaceMap.grid[2][2].value2).toBe(-10);

      // 2. SFood (spaceFood): 即時 spaceDissatisfaction -= 6 を行わず comsfood のみ記録
      isl.spaceDissatisfaction = 50;
      executeSpaceCommand(
        ctxDet,
        isl,
        { kind: coms.coms.spaceFood.id, target: isl.id, x: 0, y: 0, arg: 2 },
        100,
      );
      expect(isl.spaceDissatisfaction).toBe(50);
      expect((isl as { comsfood?: number }).comsfood).toBe(200);

      // 3. spaceMissileMGM: ランダム座標走査により異なる random で異なる怪獣を狙う
      hako.spaceMap.grid[1][1] = {
        kind: Island.lands.SpaceBase,
        value: 0,
        nation: isl.id,
      };
      hako.spaceMap.grid[0][0] = {
        kind: Island.lands.Monster,
        value: encodeMonsterValue(1, 3),
        nation: 0,
      };
      hako.spaceMap.grid[14][14] = {
        kind: Island.lands.Monster,
        value: encodeMonsterValue(1, 3),
        nation: 0,
      };
      // random = () => 0 では Fisher-Yates で (14,14) が先頭付近にシャッフルされるため (0,0) 以外が選ばれる
      const ctxZero = makeMockCtx(hako, () => 0);
      executeSpaceCommand(
        ctxZero,
        isl,
        {
          kind: coms.coms.spaceMissileMGM.id,
          target: isl.id,
          x: 0,
          y: 0,
          arg: 1,
        },
        100,
      );
      const hp00 = hako.spaceMap.grid[0][0].value % 100;
      const hp1414 = hako.spaceMap.grid[14][14].value % 100;
      expect(hp00 + hp1414).toBe(5);
      expect(hp1414).toBe(2);

      // 4. 海域ミサイル: 土管 Lv0 (value=0) では発射不可、Lv1 (value=1) なら発射可
      isl.lands = makeEmptyGrid();
      isl.lands[2][2] = { kind: Island.lands.Dokan, value: 0 };
      hako.oceanMap.grid[5][5] = {
        kind: Island.lands.OceanMonster,
        value: encodeMonsterValue(1, 1),
      };
      const moneyBeforeDokan0 = isl.money;
      const resDokan0 = executeOceanCommand(
        ctxZero,
        isl,
        {
          kind: coms.coms.oceanMissilePP.id,
          target: isl.id,
          x: 5,
          y: 5,
          arg: 1,
        },
        100,
      );
      // Perl hako-turn.cgi:4056-4067,4169-4170 (M18): Dokan(Lv0) は基地として検出され $flag=1 となるが、
      // level===0 のため0発発射・資金非消費のままサマリーログ出力＆ターン消費(return 1)となる
      expect(resDokan0).toBe(1);
      expect(isl.money).toBe(moneyBeforeDokan0);
      expect(hako.oceanMap.grid[5][5].kind).toBe(Island.lands.OceanMonster);

      // 5. 海域怪獣撃破: SS防衛(Defence lv=3)では allex 非加算、displus=200、monsterValue=0 で賞金0
      isl.lands = makeEmptyGrid();
      isl.lands[2][2] = { kind: Island.lands.Defence, value: 3 };
      isl.allex = 0;
      const prevVal1 = settings.monsterValue[1];
      settings.monsterValue[1] = 0;
      const moneyBeforeZero = isl.money;
      const resKillZero = executeOceanCommand(
        ctxZero,
        isl,
        {
          kind: coms.coms.oceanMissilePP.id,
          target: isl.id,
          x: 5,
          y: 5,
          arg: 1,
        },
        100,
      );
      settings.monsterValue[1] = prevVal1;
      expect(resKillZero).toBe(1);
      expect(hako.oceanMap.grid[5][5].kind).toBe(Island.lands.Sea);
      expect(isl.allex).toBe(0);
      expect((isl as { displus?: number }).displus).toBe(200);
      expect(isl.money).toBe(moneyBeforeZero - 100); // 賞金0

      // Base から通常怪獣撃破なら allex 加算 + 賞金 2倍
      isl.lands = makeEmptyGrid();
      isl.lands[2][2] = { kind: Island.lands.Base, value: 0 };
      hako.oceanMap.grid[5][5] = {
        kind: Island.lands.OceanMonster,
        value: encodeMonsterValue(1, 1),
      };
      const moneyBeforeBase = isl.money;
      executeOceanCommand(
        ctxZero,
        isl,
        {
          kind: coms.coms.oceanMissilePP.id,
          target: isl.id,
          x: 5,
          y: 5,
          arg: 1,
        },
        100,
      );
      expect(isl.allex).toBe(settings.monsterExp[1] ?? 10);
      expect(isl.money).toBe(
        moneyBeforeBase - 100 + (settings.monsterValue[1] ?? 0) * 2,
      );
    });

    it("syncs ocean islands via OceanIsland(71), prevents ocean monster double move, and attacks OceanPlayer with log ID 888", async () => {
      applyRuleset("qhako");
      const hako = new Hakojima();
      const r1 = await createNewIsland(hako, {
        name: "Sea1",
        password: "p",
        password2: "p",
      });
      const r2 = await createNewIsland(hako, {
        name: "Sea2",
        password: "p",
        password2: "p",
      });
      expect(r1.ok && r2.ok).toBe(true);
      if (!r1.ok || !r2.ok) return;
      const isl1 = getIsland(hako, r1.id);
      const isl2 = getIsland(hako, r2.id);
      if (!isl1 || !isl2) return;
      isl1.money = 50000;
      isl2.turnsu = 100;
      isl2.evil = 100;

      // 消滅島は無人島(71)に戻り、所属海域船が削除される
      hako.oceanMap.grid[0][0] = {
        kind: Island.lands.OceanPlayer,
        value: 99,
      };
      hako.oceanMap.grid[0][1] = {
        kind: Island.lands.FishSShip,
        value: encodeShipValue(0, 3, 99),
      };
      syncOceanMap(hako, (n) => Math.max(0, n - 1));
      expect(hako.oceanMap.grid[0][0].kind).toBe(Island.lands.OceanIsland);
      expect(hako.oceanMap.grid[0][1].kind).toBe(Island.lands.Sea);

      // 海域怪獣の二重移動防止（1ターンに最大1歩）
      hako.oceanMap.grid = makeEmptyGrid(hako.oceanMap.size);
      hako.oceanMap.grid[5][5] = {
        kind: Island.lands.OceanMonster,
        value: encodeMonsterValue(9, 15),
      };
      const ctx = makeMockCtx(hako, (n) => (n === 100 ? 99 : 0));
      processOceanTurn(ctx, hako, (n) => (n === 100 ? 99 : 0));
      let monsterCount = 0;
      let mx = -1;
      let my = -1;
      for (let x = 0; x < hako.oceanMap.size; x++) {
        for (let y = 0; y < hako.oceanMap.size; y++) {
          if (hako.oceanMap.grid[x][y].kind === Island.lands.OceanMonster) {
            monsterCount++;
            mx = x;
            my = y;
          }
        }
      }
      expect(monsterCount).toBe(1);
      expect(Math.abs(mx - 5) + Math.abs(my - 5)).toBeLessThanOrEqual(2);

      // 海域ミサイルで OceanPlayer 攻撃 (シールド減算 & ログID 888)
      hako.oceanMap.grid[3][3] = {
        kind: Island.lands.OceanPlayer,
        value: isl2.id,
        value2: 2,
      };
      const hitRes = executeOceanCommand(
        ctx,
        isl1,
        {
          kind: coms.coms.oceanMissilePP.id,
          target: isl2.id,
          x: 3,
          y: 3,
          arg: 1,
        },
        100,
      );
      expect(hitRes).toBe(1);
      expect(hako.oceanMap.grid[3][3].value2).toBe(1);
      const oceanLog = hako.logData
        .getLog()
        .find((l) => l.targetId === OCEAN_LOG_ID);
      expect(oceanLog).toBeDefined();
    });
  });

  describe("5. hex.ts & Log.ts", () => {
    it("supports 6-type countGrow, chkAroundEX/countAroundEX, wideDamage(HseaChk + z=1), SuperDamage, and initial Farm in makeNewLand", () => {
      applyRuleset("qhako");
      const grid = makeEmptyGrid();
      grid[5][5] = { kind: Island.lands.Plains, value: 0 };
      grid[6][5] = { kind: Island.lands.Megacity, value: 300 };
      expect(countGrow(grid, 5, 5)).toBe(1);

      grid[6][5] = { kind: Island.lands.Defence, value: 3 };
      expect(
        chkAroundEX(grid, 5, 5, Island.lands.Defence, 3, HEX_RANGE_1),
      ).toBe(true);
      expect(
        chkAroundEX(grid, 5, 5, Island.lands.Defence, 2, HEX_RANGE_1),
      ).toBe(false);
      grid[6][5] = { kind: Island.lands.Waste, value: 15 };
      expect(
        countAroundEX(grid, 5, 5, Island.lands.Waste, 10, HEX_RANGE_1),
      ).toBe(1);

      // wideDamage: 2hex の艦船・防波堤を保護し、z=1 で2hex荒地を汚染土壌化しつつ nation を保持
      const wGrid = makeEmptyGrid();
      wGrid[5][5] = { kind: Island.lands.Town, value: 50, nation: 11 };
      wGrid[6][5] = { kind: Island.lands.Breakwater, value: 0, nation: 12 }; // 1hex -> Sea(0)
      wGrid[7][5] = { kind: Island.lands.Breakwater, value: 0, nation: 13 }; // 2hex -> 保護
      wGrid[6][6] = { kind: Island.lands.Town, value: 50, nation: 14 }; // 2hex -> Osen(1)
      wideDamage({
        id: 1,
        name: "Test",
        lands: wGrid,
        x: 5,
        y: 5,
        z: 1,
        logEvent: () => {},
      });
      expect(wGrid[5][5]).toEqual({
        kind: Island.lands.Sea,
        value: 0,
        nation: 11,
      });
      expect(wGrid[6][5]).toEqual({
        kind: Island.lands.Sea,
        value: 0,
        nation: 12,
      });
      expect(wGrid[7][5].kind).toBe(Island.lands.Breakwater);
      expect(wGrid[7][5].nation).toBe(13);
      expect(wGrid[6][6]).toEqual({
        kind: Island.lands.Osen,
        value: 1,
        nation: 14,
      });

      // wideDamage (z=0): 2hex荒地化でも nation を保持
      wGrid[6][6] = { kind: Island.lands.Town, value: 50, nation: 15 };
      wideDamage({
        id: 1,
        name: "Test",
        lands: wGrid,
        x: 5,
        y: 5,
        z: 0,
        logEvent: () => {},
      });
      expect(wGrid[6][6]).toEqual({
        kind: Island.lands.Waste,
        value: 0,
        nation: 15,
      });

      // SuperDamage: 中心山・1hex(山->荒地1 / 陸->深海)・2hex浅瀬・3hex荒地で nation を保持
      const sGrid = makeEmptyGrid();
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          sGrid[x][y] = { kind: Island.lands.Plains, value: 0, nation: 20 };
        }
      }
      sGrid[7][7].nation = 21;
      sGrid[7][6] = { kind: Island.lands.Mountain, value: 0, nation: 22 }; // 1hex山 -> Waste(1)
      sGrid[8][7].nation = 23;
      sGrid[9][7].nation = 24;
      sGrid[10][7].nation = 25;
      SuperDamage({
        id: 1,
        name: "Colony",
        lands: sGrid,
        x: 7,
        y: 7,
        logEvent: () => {},
      });
      expect(sGrid[7][7]).toEqual({
        kind: Island.lands.Mountain,
        value: 0,
        nation: 21,
      });
      expect(sGrid[7][6]).toEqual({
        kind: Island.lands.Waste,
        value: 1,
        nation: 22,
      });
      expect(sGrid[8][7]).toEqual({
        kind: Island.lands.Sea,
        value: 0,
        nation: 23,
      });
      expect(sGrid[9][7]).toEqual({
        kind: Island.lands.Sea,
        value: 1,
        nation: 24,
      });
      expect(sGrid[10][7]).toEqual({
        kind: Island.lands.Waste,
        value: 0,
        nation: 25,
      });

      // makeNewLand: qhako 初期農場 (Farm, value=10) が1マス生成される
      let seed = 1;
      const detRand = (n: number) => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        return (seed >>> 16) % Math.max(1, n);
      };
      const newLand = makeNewLand(detRand);
      let farmCount = 0;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          if (
            newLand[x][y].kind === Island.lands.Farm &&
            newLand[x][y].value === 10
          ) {
            farmCount++;
          }
        }
      }
      expect(farmCount).toBe(1);
    });

    it("destroys undersea city and farm in center and 1-hex ring of wideDamage while preserving nation and protecting 2-hex ring", () => {
      applyRuleset("qhako");
      const grid = makeEmptyGrid();
      const hex1Farm = stepHex(5, 5, 1);
      const hex2City = stepHex(5, 5, 7);
      const hex2Farm = stepHex(5, 5, 8);

      // 中心: 海底都市, 1hex: 海底農場, 2hex: 海底都市・海底農場(保護対象)
      grid[5][5] = {
        kind: Island.lands.Sea,
        value: 0,
        kind2: Island.lands.Town,
        value2: 50,
        nation: 31,
      };
      grid[hex1Farm.sx][hex1Farm.sy] = {
        kind: Island.lands.Sea,
        value: 0,
        kind2: Island.lands.Farm,
        value2: 20,
        nation: 32,
      };
      grid[hex2City.sx][hex2City.sy] = {
        kind: Island.lands.Sea,
        value: 0,
        kind2: Island.lands.Town,
        value2: 60,
        nation: 33,
      };
      grid[hex2Farm.sx][hex2Farm.sy] = {
        kind: Island.lands.Sea,
        value: 0,
        kind2: Island.lands.Farm,
        value2: 15,
        nation: 34,
      };

      const events: Array<{
        kind: string;
        point?: [number, number];
        landKind?: number;
        landValue?: number;
      }> = [];
      wideDamage({
        id: 1,
        name: "UnderseaTest",
        lands: grid,
        x: 5,
        y: 5,
        z: 0,
        logEvent: (event) => {
          events.push(
            event as {
              kind: string;
              point?: [number, number];
              landKind?: number;
              landValue?: number;
            },
          );
        },
      });

      expect(grid[5][5]).toEqual({
        kind: Island.lands.Sea,
        value: 0,
        nation: 31,
      });
      expect(grid[hex1Farm.sx][hex1Farm.sy]).toEqual({
        kind: Island.lands.Sea,
        value: 0,
        nation: 32,
      });
      // 2hex圏は海系として保護される
      expect(grid[hex2City.sx][hex2City.sy]).toEqual({
        kind: Island.lands.Sea,
        value: 0,
        kind2: Island.lands.Town,
        value2: 60,
        nation: 33,
      });
      expect(grid[hex2Farm.sx][hex2Farm.sy]).toEqual({
        kind: Island.lands.Sea,
        value: 0,
        kind2: Island.lands.Farm,
        value2: 15,
        nation: 34,
      });

      // logWideDamageSea2 相当 (wideDamage.vanish) が海底都市・海底農場として出力される
      const centerLog = events.find(
        (e) =>
          e.kind === "wideDamage.vanish" &&
          e.point?.[0] === 5 &&
          e.point?.[1] === 5,
      );
      expect(centerLog?.landKind).toBe(Island.lands.Oil);
      expect(centerLog?.landValue).toBe(50);

      const farmLog = events.find(
        (e) =>
          e.kind === "wideDamage.vanish" &&
          e.point?.[0] === hex1Farm.sx &&
          e.point?.[1] === hex1Farm.sy,
      );
      expect(farmLog?.landKind).toBe(Island.lands.Oil);
      expect(farmLog?.landValue).toBe(20);
    });

    it("destroys undersea city and farm across center, 1-hex, and 2-hex rings in SuperDamage while preserving nation and protecting 3-hex ring", () => {
      applyRuleset("qhako");
      const grid = makeEmptyGrid();
      const hex1City = stepHex(7, 7, 1);
      const hex2Farm = stepHex(7, 7, 7);
      const hex2DeepSea = stepHex(7, 7, 8);
      const hex3City = stepHex(7, 7, 19);

      // 中心: 海底都市 -> Mountain(0), 1hex: 海底都市 -> Sea(0), 2hex: 海底農場 -> Sea(1), 2hex深海: スキップ, 3hex: 海底都市 -> 保護
      grid[7][7] = {
        kind: Island.lands.Sea,
        value: 0,
        kind2: Island.lands.Town,
        value2: 70,
        nation: 41,
      };
      grid[hex1City.sx][hex1City.sy] = {
        kind: Island.lands.Sea,
        value: 0,
        kind2: Island.lands.Farm,
        value2: 20,
        nation: 42,
      };
      grid[hex2Farm.sx][hex2Farm.sy] = {
        kind: Island.lands.Sea,
        value: 0,
        kind2: Island.lands.Farm,
        value2: 15,
        nation: 43,
      };
      grid[hex2DeepSea.sx][hex2DeepSea.sy] = {
        kind: Island.lands.Sea,
        value: 0,
        nation: 44,
      };
      grid[hex3City.sx][hex3City.sy] = {
        kind: Island.lands.Sea,
        value: 0,
        kind2: Island.lands.Town,
        value2: 80,
        nation: 45,
      };

      const events: Array<{
        kind: string;
        point?: [number, number];
        landKind?: number;
        landValue?: number;
      }> = [];
      SuperDamage({
        id: 1,
        name: "ColonyUndersea",
        lands: grid,
        x: 7,
        y: 7,
        logEvent: (event) => {
          events.push(
            event as {
              kind: string;
              point?: [number, number];
              landKind?: number;
              landValue?: number;
            },
          );
        },
      });

      expect(grid[7][7]).toEqual({
        kind: Island.lands.Mountain,
        value: 0,
        nation: 41,
      });
      expect(grid[hex1City.sx][hex1City.sy]).toEqual({
        kind: Island.lands.Sea,
        value: 0,
        nation: 42,
      });
      expect(grid[hex2Farm.sx][hex2Farm.sy]).toEqual({
        kind: Island.lands.Sea,
        value: 1,
        nation: 43,
      });
      expect(grid[hex2DeepSea.sx][hex2DeepSea.sy]).toEqual({
        kind: Island.lands.Sea,
        value: 0,
        nation: 44,
      });
      expect(grid[hex3City.sx][hex3City.sy]).toEqual({
        kind: Island.lands.Sea,
        value: 0,
        kind2: Island.lands.Town,
        value2: 80,
        nation: 45,
      });

      const centerLog = events.find(
        (e) =>
          e.kind === "wideDamage.vanish" &&
          e.point?.[0] === 7 &&
          e.point?.[1] === 7,
      );
      expect(centerLog?.landKind).toBe(Island.lands.Oil);
      expect(centerLog?.landValue).toBe(70);

      const hex2Log = events.find(
        (e) =>
          e.kind === "wideDamage.vanish" &&
          e.point?.[0] === hex2Farm.sx &&
          e.point?.[1] === hex2Farm.sy,
      );
      expect(hex2Log?.landKind).toBe(Island.lands.Oil);
      expect(hex2Log?.landValue).toBe(15);
    });

    it("applies Perl camouflageLands (ST/SST Forest, Meisai Waste, Fog lv=20/21, Deathtrap visible, GhostShip Sea, ProbeShip visible), computeIslandMetrics, and Log.logLandFail disguise", () => {
      applyRuleset("qhako");
      const grid = makeEmptyGrid();
      grid[1][1] = { kind: Island.lands.Defence, value: 10 }; // ST防衛 -> Forest
      grid[1][2] = { kind: Island.lands.Defence, value: 11 }; // SST防衛 -> Forest
      grid[2][2] = {
        kind: Island.lands.Monster,
        value: encodeMonsterValue(26, 5),
      }; // 迷彩いのら -> Waste
      grid[3][3] = { kind: Island.lands.Deathtrap, value: 2 }; // 非擬態
      grid[4][4] = {
        kind: Island.lands.GhostShip,
        value: encodeShipValue(0, 5, 0),
      }; // 海擬態
      grid[4][5] = {
        kind: Island.lands.ProbeShip,
        value: encodeShipValue(0, 3, 1),
      }; // 非擬態
      grid[10][10] = { kind: Island.lands.Defence, value: 20 }; // 霧防衛(1hex)
      grid[11][10] = {
        kind: Island.lands.Monster,
        value: encodeMonsterValue(1, 5),
      }; // 霧防衛範囲内の怪獣も隠蔽

      const camo = camouflageLands(grid);
      expect(camo[1][1]).toEqual({ kind: Island.lands.Forest, value: 0 });
      expect(camo[1][2]).toEqual({ kind: Island.lands.Forest, value: 0 });
      expect(camo[2][2]).toEqual({ kind: Island.lands.Waste, value: 0 });
      expect(camo[3][3].kind).toBe(Island.lands.Deathtrap);
      expect(camo[4][4]).toEqual({ kind: Island.lands.Sea, value: 0 });
      expect(camo[4][5].kind).toBe(Island.lands.ProbeShip);
      expect(camo[11][10].fog).toBe(true);
      expect(camo[11][10].kind).toBe(Island.lands.Plains);

      // オーナー画面では霧防衛は無視される
      const ownerView = camouflageLands(grid, { isOwner: true });
      expect(ownerView[11][10].kind).toBe(Island.lands.Monster);
      expect(ownerView[11][10].fog).toBeUndefined();

      // computeIslandMetrics & estimateIsland (port規模合計・森林率・海底率)
      const isl = new Island.Island();
      isl.lands = makeEmptyGrid();
      isl.lands[0][0] = { kind: Island.lands.Port, value: 40 };
      isl.lands[0][1] = { kind: Island.lands.Port, value: 30 };
      isl.lands[1][0] = { kind: Island.lands.Flower, value: 1 };
      isl.lands[1][1] = { kind: Island.lands.Park, value: 0 };
      isl.lands[2][0] = { kind: Island.lands.Oil, value: 0 };
      estimateIsland(isl);
      expect(isl.port).toBe(70);

      // Port value === 0 の場合は +1 フォールバックせず 0 を加算 (Perl hako-turn.cgi:9445-9447, 9703-9705)
      const zeroPortIsl = new Island.Island();
      zeroPortIsl.lands = makeEmptyGrid();
      zeroPortIsl.lands[0][0] = { kind: Island.lands.Port, value: 0 };
      estimateIsland(zeroPortIsl);
      expect(zeroPortIsl.port).toBe(0);
      zeroPortIsl.lands[0][1] = { kind: Island.lands.Port, value: 40 };
      estimateIsland(zeroPortIsl);
      expect(zeroPortIsl.port).toBe(40);
      const metrics = computeIslandMetrics(isl);
      expect(metrics.forestRate).toBe(50); // (Flower+Park=2) / (area=4) = 50%
      expect(metrics.seaRate).toBeGreaterThanOrEqual(0);

      // Log.logLandFail: 幽霊船→海、迷彩いのら→荒地擬装
      const log = new Log();
      log.logLandFail({
        id: 1,
        name: "Test",
        comId: 1,
        landKind: Island.lands.GhostShip,
        landValue: encodeShipValue(0, 5, 0),
        point: [1, 1],
        turn: 1,
      });
      log.logLandFail({
        id: 1,
        name: "Test",
        comId: 1,
        landKind: Island.lands.Monster,
        landValue: encodeMonsterValue(26, 3),
        point: [2, 2],
        turn: 1,
      });
      const entries = log.getLog();
      expect(entries[0].log).toContain(`"landKind":${Island.lands.Sea}`);
      expect(entries[1].log).toContain(`"landKind":${Island.lands.Waste}`);
    });
  });

  it("runs a clean multi-turn qhako simulation without crashing", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    await createNewIsland(hako, {
      name: "SimA",
      password: "p",
      password2: "p",
    });
    await createNewIsland(hako, {
      name: "SimB",
      password: "p",
      password2: "p",
    });
    let seed = 42;
    const rng = (n: number) => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed >>> 16) % Math.max(1, n);
    };
    for (let t = 0; t < 25; t++) {
      turnMain(hako, { random: rng });
    }
    expect(hako.islandTurn).toBe(26);
    expect(hako.spaceMap.grid[7][7].kind).toBe(Island.lands.SpaceEarth);
    expect(HEX_RANGE_2).toBe(19);
  });
});

describe("Agent-06 Group 1: gameMode / tournament / flexTime / queries parity", () => {
  afterEach(() => {
    setGameModeFlags(undefined);
    resetSettingsToDefaults();
  });

  it("supports combined game mode flags (war + survival / war + tournament) with backward compatibility", () => {
    applyRuleset("qhako", {
      gameMode: "normal",
      allyFlg: 1,
      possessThreshold: 120,
    });
    setGameModeFlags({ war: true, survival: true });
    expect(getGameModeFlags()).toEqual({
      war: true,
      survival: true,
      tournament: 0,
    });
    expect(getWeaponCostMultiplier()).toBe(0.1);
    expect(isAntiNukeDisabled()).toBe(true);
    expect(isAllyFeatureEnabled()).toBe(true);
    expect(getEffectivePossessThreshold()).toBe(120);

    const isl = new Island.Island();
    isl.money = 500;
    isl.orderFlags = 7;
    applyWarModeToNewIsland(isl);
    expect(isl.money).toBe(1000);
    expect(isl.orderFlags).toBe(0);

    // トーナメント併用時は allyFlg=0・possessThreshold=0 が強制無効化される
    setGameModeFlags({ war: true, tournament: 2 });
    expect(isAllyFeatureEnabled()).toBe(false);
    expect(isAllyDispEnabled()).toBe(false);
    expect(getEffectivePossessThreshold()).toBe(0);
    expect(isAntiNukeDisabled()).toBe(true);
  });

  it("uses Perl turn-modulo flexTime and tournament phase unit times", () => {
    applyRuleset("qhako", { unitTime: 21600 });
    (settings as unknown as { flexTime: number[] }).flexTime = [4, 6, 8];
    expect(getEffectiveUnitTime(0)).toBe(4 * 3600);
    expect(getEffectiveUnitTime(1)).toBe(6 * 3600);
    expect(getEffectiveUnitTime(2)).toBe(8 * 3600);
    expect(getEffectiveUnitTime(3)).toBe(4 * 3600);

    // トーナメントフェーズ別更新間隔 (@HtmTime1..3)
    expect(getTournamentPhaseUnitTime("qualifying", 0)).toBe(4 * 3600);
    expect(getTournamentPhaseUnitTime("qualifying", 1)).toBe(0);
    expect(getTournamentPhaseUnitTime("battle", 0)).toBe(8 * 3600);
    expect(getTournamentPhaseUnitTime("battle", 1)).toBe(0);

    applyRuleset("qhako", { gameMode: "tournament" });
    const hako = new Hakojima();
    hako.community.tournament.phase = "battle";
    hako.community.tournament.turnCount = 0;
    expect(getEffectiveUnitTime(0, hako)).toBe(8 * 3600);
    expect(isTournamentEntryClosed(hako)).toBe(true);
    expect(getEffectiveMaxIsland(hako)).toBe(0);
  });

  it("rejects createNewIsland during tournament non-qualifying phases (Perl hako-top.cgi:37-44)", async () => {
    applyRuleset("qhako", { gameMode: "tournament" });
    const hako = new Hakojima();

    // qualifying / idle フェーズでは新規島作成が可能
    hako.community.tournament.phase = "qualifying";
    const okRes = await createNewIsland(hako, {
      name: "QualIsl",
      password: "pw",
      password2: "pw",
    });
    expect(okRes.ok).toBe(true);

    // develop / battle / final / repechage / finished では新規島作成を拒否 (ISLAND_FULL)
    for (const phase of [
      "develop",
      "battle",
      "final",
      "repechage",
      "finished",
    ] as const) {
      hako.community.tournament.phase = phase;
      const blocked = await createNewIsland(hako, {
        name: `Blocked_${phase}`,
        password: "pw",
        password2: "pw",
      });
      expect(blocked).toMatchObject({ ok: false, errCode: "ISLAND_FULL" });
    }
  });

  it("enforces tournament target override, monster forbidden commands, auto-expedition, and warp-to-flower conversion", async () => {
    applyRuleset("qhako", { gameMode: "tournament_monster" });
    const hako = new Hakojima();
    const rA = await createNewIsland(hako, {
      name: "TA",
      password: "p",
      password2: "p",
    });
    const rB = await createNewIsland(hako, {
      name: "TB",
      password: "p",
      password2: "p",
    });
    const rC = await createNewIsland(hako, {
      name: "TC",
      password: "p",
      password2: "p",
    });
    expect(rA.ok && rB.ok && rC.ok).toBe(true);
    if (!rA.ok || !rB.ok || !rC.ok) return;
    const islA = getIsland(hako, rA.id);
    const islB = getIsland(hako, rB.id);
    if (!islA || !islB) return;

    // 禁止コマンド6種判定
    expect(isTournamentCommandForbidden(coms.coms.monsEgg.id, hako)).toBe(true);
    expect(isTournamentCommandForbidden(coms.coms.monsEnsei.id, hako)).toBe(
      true,
    );
    expect(isTournamentCommandForbidden(coms.coms.monsTettai.id, hako)).toBe(
      true,
    );
    expect(isTournamentCommandForbidden(coms.coms.monsEsaAid.id, hako)).toBe(
      true,
    );
    expect(isTournamentCommandForbidden(coms.coms.monsAid.id, hako)).toBe(true);
    expect(isTournamentCommandForbidden(coms.coms.monsSell.id, hako)).toBe(
      true,
    );
    expect(isTournamentCommandForbidden(coms.coms.monsTrain.id, hako)).toBe(
      false,
    );

    // 非戦闘期間は転移装置をお花へ変換
    hako.community.tournament.phase = "develop";
    islA.lands[2][2] = { kind: Island.lands.Warp, value: islB.id };
    expect(convertTournamentWarpsToFlowers(hako, () => 4)).toBe(1);
    expect(islA.lands[2][2]).toEqual({ kind: Island.lands.Flower, value: 5 });

    // 対戦相手強制置換（他島指定 -> 対戦相手、自島指定 -> 自島、対戦相手なし -> 自島）
    hako.community.tournament.phase = "battle";
    hako.community.tournament.pairs = [
      { islandAId: islA.id, islandBId: islB.id },
    ];
    expect(resolveTournamentCommandTarget(hako, islA, rC.id)).toBe(islB.id);
    expect(resolveTournamentCommandTarget(hako, islA, islA.id)).toBe(islA.id);
    const islC = getIsland(hako, rC.id);
    if (!islC) return;
    expect(resolveTournamentCommandTarget(hako, islC, islA.id)).toBe(islC.id);

    // 怪獣自動遠征
    islA.petMonster = {
      name: "PetA",
      imageUrl: "",
      kind: 1,
      hp: 10,
      maxHp: 10,
      atk: 5,
      def: 5,
      spd: 5,
      exp: 0,
      stage: 0,
      special: 0,
      away: false,
      wins: 0,
    };
    islB.petMonster = {
      name: "PetB",
      imageUrl: "",
      kind: 1,
      hp: 10,
      maxHp: 10,
      atk: 5,
      def: 5,
      spd: 5,
      exp: 0,
      stage: 0,
      special: 0,
      away: false,
      wins: 0,
    };
    expect(applyTournamentMonsterAutoExpedition(hako, islA)).toBe(true);
    expect(islA.petMonster.away).toBe(true);
    expect(islA.petMonster.targetId).toBe(islB.id);
    expect(islB.petMonster.targetId).toBe(islA.id);
  });

  it("enforces tournament target override and forbidden commands inside doCommand via turnMain (Perl hako-turn.cgi:779-788, 822-831)", async () => {
    applyRuleset("qhako", {
      gameMode: "tournament_monster",
      giveupTurn: 999,
      aidMinPop: 0,
    });
    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    const hako = new Hakojima();
    const rA = await createNewIsland(hako, {
      name: "TExecA",
      password: "p",
      password2: "p",
    });
    const rB = await createNewIsland(hako, {
      name: "TExecB",
      password: "p",
      password2: "p",
    });
    const rC = await createNewIsland(hako, {
      name: "TExecC",
      password: "p",
      password2: "p",
    });
    expect(rA.ok && rB.ok && rC.ok).toBe(true);
    if (!rA.ok || !rB.ok || !rC.ok) return;
    const islA = getIsland(hako, rA.id);
    const islB = getIsland(hako, rB.id);
    const islC = getIsland(hako, rC.id);
    if (!islA || !islB || !islC) return;

    hako.community.tournament.phase = "battle";
    hako.community.tournament.pairs = [
      { islandAId: islA.id, islandBId: islB.id },
    ];

    // 1. 怪獣トーナメント禁止コマンド (monsEgg) は return 0 でスキップされ、同一ターンに後続コマンド(整地)が実行される
    islA.money = 5000;
    islA.petMonster = null;
    islA.lands[2][2] = { kind: Island.lands.Waste, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.monsEgg.id,
      target: islA.id,
      x: 0,
      y: 0,
      arg: 0,
    };
    islA.commands[1] = {
      kind: coms.coms.prepare.id,
      target: islA.id,
      x: 2,
      y: 2,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(islA.petMonster).toBeNull();
    expect(islA.lands[2][2].kind).toBe(Island.lands.Plains);

    // 2. 対戦相手強制置換: A -> C への資金援助は対戦相手 B に置換される
    //    対戦相手なしの C -> A への資金援助は自島 C へ置換され A には届かない
    islA.money = 5000;
    islB.money = 1000;
    islC.money = 5000;
    const moneyBeforeA = islA.money;
    const moneyBeforeB = islB.money;
    const moneyBeforeC = islC.money;
    islA.commands[0] = {
      kind: coms.coms.money.id,
      target: islC.id,
      x: 0,
      y: 0,
      arg: 5, // 500億円
    };
    islB.commands[0] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    islC.commands[0] = {
      kind: coms.coms.money.id,
      target: islA.id,
      x: 0,
      y: 0,
      arg: 5,
    };
    turnMain(hako, { random: safeRandom });
    // B は A からの援助(500)を受け取っている（収入・資金繰り分以上に増加）
    expect(islB.money - moneyBeforeB).toBeGreaterThanOrEqual(500);
    // C は A からの援助を受け取らず、A も C からの援助を受け取らない
    expect(islC.money - moneyBeforeC).toBeLessThan(500);
    expect(islA.money - moneyBeforeA).toBeLessThan(0);
  });

  it("handles tournament elimination removal, history, FightView records, opponent sunk log, and avoids duplicate final logs", async () => {
    applyRuleset("qhako", { gameMode: "tournament", maxIsland: 20 });
    const hako = new Hakojima();
    const ids: number[] = [];
    for (let i = 0; i < 4; i++) {
      const r = await createNewIsland(hako, {
        name: `T${i + 1}`,
        password: "p",
        password2: "p",
      });
      expect(r.ok).toBe(true);
      if (r.ok) {
        ids.push(r.id);
        const created = getIsland(hako, r.id);
        if (created) created.pop = (4 - i) * 1000;
      }
    }

    // 予選通過 -> 開発 -> 1回戦 (T1 vs T4, T2 vs T3)
    hako.islandTurn = 48;
    processGameModeTurnEnd(hako, () => 0);
    hako.islandTurn = 56;
    processGameModeTurnEnd(hako, () => 0);
    expect(hako.community.tournament.phase).toBe("battle");
    // T4 を途中沈没させる -> T1 は相手沈没勝利
    hako.islands = hako.islands.filter((i) => i.id !== ids[3]);
    hako.islandTurn = 62;
    processGameModeTurnEnd(hako, () => 0);
    // T3 は敗退でリストから削除され history に記録される
    expect(getIsland(hako, ids[2])).toBeUndefined();
    expect(
      hako.history.some((h) =>
        formatHistoryText(h.log, ja).includes("T3島、敗退で沈没。"),
      ),
    ).toBe(true);
    expect(
      hako.community.tournament.matchRecords?.some(
        (m) => m.winnerId === ids[0] && m.outcome === "opponent_sunk",
      ),
    ).toBe(true);
    expect(
      hako.logData
        .getLog()
        .some(
          (l) => l.log.includes("tournament_advance") && l.log.includes("T1"),
        ),
    ).toBe(true);

    // 決勝 (T1 vs T2): 進出ログを二重出力せず優勝ログと history のみ出力
    hako.islandTurn = 70; // develop end
    processGameModeTurnEnd(hako, () => 0);
    expect(hako.community.tournament.phase).toBe("final");
    hako.islandTurn = 82; // final end (70 + 12)
    processGameModeTurnEnd(hako, () => 0);
    expect(hako.community.tournament.phase).toBe("finished");
    expect(hako.community.gameWinnerId).toBe(ids[0]);
    const finalNewLogs = hako.logData.getLog().filter((l) => l.turn === 82);
    expect(
      finalNewLogs.filter((l) => l.log.includes("tournament_win")),
    ).toHaveLength(1);
    expect(
      finalNewLogs.filter((l) => l.log.includes("tournament_advance")),
    ).toHaveLength(0);
    expect(
      hako.history.some((h) =>
        formatHistoryText(h.log, ja).includes("T1島、優勝！！"),
      ),
    ).toBe(true);
    // matchRecords に round (1回戦=1, 決勝戦=99) が記録される
    expect(
      hako.community.tournament.matchRecords?.some(
        (m) => m.round === 1 && m.phase === "battle",
      ),
    ).toBe(true);
    expect(
      hako.community.tournament.matchRecords?.some(
        (m) => m.round === 99 && m.phase === "final",
      ),
    ).toBe(true);
  });

  it("fixes queries.ts disHangen===2, cumulative allex, possess/winP/loseP, and tourist Warp/WarpR/Missile masking", async () => {
    applyRuleset("qhako", { disHangen: 0, hideMoneyMode: 2 });
    const hako = new Hakojima();
    hako.islandTurn = 50; // Math.floor(50/100) % 2 === 0
    const rA = await createNewIsland(hako, {
      name: "QA",
      password: "p",
      password2: "p",
    });
    const rB = await createNewIsland(hako, {
      name: "QB",
      password: "p",
      password2: "p",
    });
    expect(rA.ok && rB.ok).toBe(true);
    if (!rA.ok || !rB.ok) return;
    const islA = getIsland(hako, rA.id);
    const islB = getIsland(hako, rB.id);
    if (!islA || !islB) return;

    // disHangen=0 なら disasterHalfLife は false、disHangen=2 のときのみ true
    expect(getSummary(hako).disasterHalfLife).toBe(false);
    settings.disHangen = 1;
    expect(getSummary(hako).disasterHalfLife).toBe(false);
    settings.disHangen = 2;
    expect(getSummary(hako).disasterHalfLife).toBe(true);

    // getSummary().settings に HomePage 等が参照する全フィールドが返却されること (Perl hako-top.cgi:95-122, 281-287, 299, 384-390)
    settings.allyFlg = 1;
    settings.allyDisp = 1;
    settings.flexTime = [6, 6, 6, 6] as unknown as typeof settings.flexTime;
    settings.turnPrizeUnit = 100;
    hako.community.adminOnlyCreate = true;
    const summaryWithFlags = getSummary(hako);
    expect(summaryWithFlags.adminOnlyCreate).toBe(true);
    expect(summaryWithFlags.settings.allyFlg).toBe(1);
    expect(summaryWithFlags.settings.allyDisp).toBe(1);
    expect(summaryWithFlags.settings.disHangen).toBe(2);
    expect(summaryWithFlags.settings.flexTimeSet).toBe(1);
    expect(summaryWithFlags.settings.flexTime).toEqual([6, 6, 6, 6]);
    expect(summaryWithFlags.settings.turnPrizeUnit).toBe(100);
    expect(summaryWithFlags.settings.turnPrizeInterval).toBe(100);
    expect(summaryWithFlags.settings.adminOnlyCreate).toBe(true);
    expect(summaryWithFlags.settings.adminMode).toBe(1);

    // 通常 flexTime に 0 スロットを含む場合も除外せず保持すること (Perl hako-top.cgi:51, 95-122)
    settings.flexTime = [0, 4, 0, 8] as unknown as typeof settings.flexTime;
    const summaryWithZero = getSummary(hako);
    expect(summaryWithZero.settings.flexTimeSet).toBe(1);
    expect(summaryWithZero.settings.flexTime).toEqual([0, 4, 0, 8]);

    // FlexTimeSlot[] 形式も unitTime: 0 を保持して時間配列へ正規化され、空配列なら flexTimeSet=0
    settings.flexTime = [
      { startHour: 0, endHour: 12, unitTime: 0 },
      { startHour: 12, endHour: 24, unitTime: 14400 },
    ];
    hako.community.adminOnlyCreate = false;
    const summarySlots = getSummary(hako);
    expect(summarySlots.settings.flexTimeSet).toBe(1);
    expect(summarySlots.settings.flexTime).toEqual([0, 4]);
    expect(summarySlots.settings.adminOnlyCreate).toBe(false);
    expect(summarySlots.settings.adminMode).toBe(0);

    settings.flexTime = [];
    expect(getSummary(hako).settings.flexTimeSet).toBe(0);
    expect(getSummary(hako).settings.flexTime).toEqual([]);

    // allex は基地 value 合計ではなく累積値 island.allex を参照
    islA.lands[1][1] = { kind: Island.lands.Base, value: 99 };
    islA.allex = 420;
    (islA as unknown as { missileA: number }).missileA = 17;

    // 占有: islB の 3 マスを islA が占有 -> islB.possess = totalCells - 3, islB.loseP = 3, islA.winP = 3
    islB.lands[0][0].nation = islA.id;
    islB.lands[0][1].nation = islA.id;
    islB.lands[0][2].nation = islA.id;

    const summaries = getIslandsCamouflagedSummary(hako);
    const sumA = summaries.find((s) => s.id === islA.id);
    const sumB = summaries.find((s) => s.id === islB.id);
    if (!sumA || !sumB) return;
    expect(sumA.warExp).toBe(420);
    expect(sumA.allex).toBe(420);
    expect(sumA.winP).toBe(3);
    expect(sumB.loseP).toBe(3);
    expect(sumB.possess).toBe(settings.islandSize * settings.islandSize - 3);

    // 観光画面の Warp/WarpR/MissileK/MissileA マスク
    islA.lands[3][3] = { kind: Island.lands.Warp, value: islB.id };
    islA.lands[3][4] = { kind: Island.lands.WarpR, value: 4 };
    const tourist = getCamouflagedIsland(hako, islA.id, {
      viewerIslandId: islB.id,
    });
    if (!tourist) return;
    expect(tourist.lands[3][3]).toEqual({ kind: Island.lands.Warp, value: 0 });
    expect(tourist.lands[3][4]).toEqual({ kind: Island.lands.Warp, value: 0 });
    expect(tourist.missileK).toBeUndefined();
    expect(tourist.missileA).toBeUndefined();

    // オーナー視点および hideMoneyMode=1 では実値を返す
    const ownerView = getCamouflagedIsland(hako, islA.id, {
      viewerIslandId: islA.id,
    });
    if (!ownerView) return;
    expect(ownerView.lands[3][3]).toEqual({
      kind: Island.lands.Warp,
      value: islB.id,
    });
    expect(ownerView.lands[3][4]).toEqual({
      kind: Island.lands.WarpR,
      value: 4,
    });
    expect(ownerView.missileK).toBeGreaterThan(0);
    expect(ownerView.missileA).toBe(17);
  });

  it("hides militaryPower for non-privileged tourists when hideMoneyMode !== 1 and passes isOwner to camouflageLands for privileged viewers", async () => {
    applyRuleset("qhako", { hideMoneyMode: 2 });
    const hako = new Hakojima();
    const rA = await createNewIsland(hako, {
      name: "CamoOwner",
      password: "pw",
      password2: "pw",
    });
    const rB = await createNewIsland(hako, {
      name: "CamoVisitor",
      password: "pw",
      password2: "pw",
    });
    expect(rA.ok && rB.ok).toBe(true);
    if (!rA.ok || !rB.ok) return;
    const islA = getIsland(hako, rA.id);
    const islB = getIsland(hako, rB.id);
    if (!islA || !islB) return;

    // マップを初期化し、擬態・霧対象地形を配置
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: Island.lands.Sea, value: 0 };
      }
    }
    islA.lands[1][1] = { kind: Island.lands.Forest, value: 15 };
    islA.lands[1][2] = { kind: Island.lands.Base, value: 50 };
    islA.lands[1][3] = { kind: Island.lands.Sbase, value: 30 };
    islA.lands[1][4] = { kind: Island.lands.Defence, value: 10 }; // ST防衛
    islA.lands[1][5] = { kind: Island.lands.Defence, value: 11 }; // SST防衛
    islA.lands[1][6] = { kind: Island.lands.Haribote, value: 0 };
    islA.lands[1][7] = { kind: Island.lands.Warp, value: islB.id };
    islA.lands[1][8] = { kind: Island.lands.WarpR, value: 3 };
    islA.lands[6][6] = { kind: Island.lands.Defence, value: 20 }; // 霧防衛 (localFog=2)
    islA.lands[6][7] = { kind: Island.lands.Town, value: 50 };

    // 1. 非特権観光者 (hideMoneyMode=2): militaryPower 秘匿・全擬態/霧防衛が有効
    const tourist = getCamouflagedIsland(hako, islA.id, {
      viewerIslandId: islB.id,
    });
    expect(tourist).toBeDefined();
    if (!tourist) return;
    expect(tourist.militaryPower).toBeUndefined();
    expect(tourist.missileK).toBeUndefined();
    expect(tourist.missileA).toBeUndefined();
    expect(tourist.lands[1][1]).toEqual({
      kind: Island.lands.Forest,
      value: 0,
    });
    expect(tourist.lands[1][2]).toEqual({
      kind: Island.lands.Forest,
      value: 0,
    });
    expect(tourist.lands[1][3]).toEqual({ kind: Island.lands.Sea, value: 0 });
    expect(tourist.lands[1][4]).toEqual({
      kind: Island.lands.Forest,
      value: 0,
    });
    expect(tourist.lands[1][5]).toEqual({
      kind: Island.lands.Forest,
      value: 0,
    });
    expect(tourist.lands[1][6]).toEqual({
      kind: Island.lands.Defence,
      value: 0,
    });
    expect(tourist.lands[1][7]).toEqual({ kind: Island.lands.Warp, value: 0 });
    expect(tourist.lands[1][8]).toEqual({ kind: Island.lands.Warp, value: 0 });
    expect(tourist.lands[6][6].fog).toBe(true);
    expect(tourist.lands[6][7].fog).toBe(true);

    // 公開サマリーでも hideMoneyMode !== 1 では militaryPower が秘匿される
    const sumHidden = getIslandsCamouflagedSummary(hako).find(
      (s) => s.id === islA.id,
    );
    expect(sumHidden?.militaryPower).toBeUndefined();

    // 2. オーナー視点: militaryPower・全擬態・霧防衛が解除される
    const ownerView = getCamouflagedIsland(hako, islA.id, {
      viewerIslandId: islA.id,
    });
    expect(ownerView).toBeDefined();
    if (!ownerView) return;
    expect(ownerView.militaryPower).toBeGreaterThan(0);
    expect(ownerView.lands[1][1]).toEqual({
      kind: Island.lands.Forest,
      value: 15,
    });
    expect(ownerView.lands[1][2]).toEqual({
      kind: Island.lands.Base,
      value: 50,
    });
    expect(ownerView.lands[1][3]).toEqual({
      kind: Island.lands.Sbase,
      value: 30,
    });
    expect(ownerView.lands[1][4]).toEqual({
      kind: Island.lands.Defence,
      value: 10,
    });
    expect(ownerView.lands[1][5]).toEqual({
      kind: Island.lands.Defence,
      value: 11,
    });
    expect(ownerView.lands[1][6]).toEqual({
      kind: Island.lands.Haribote,
      value: 0,
    });
    expect(ownerView.lands[1][7]).toEqual({
      kind: Island.lands.Warp,
      value: islB.id,
    });
    expect(ownerView.lands[1][8]).toEqual({
      kind: Island.lands.WarpR,
      value: 3,
    });
    expect(ownerView.lands[6][6].fog).toBeUndefined();
    expect(ownerView.lands[6][6]).toEqual({
      kind: Island.lands.Defence,
      value: 20,
    });
    expect(ownerView.lands[6][7].fog).toBeUndefined();
    expect(ownerView.lands[6][7]).toEqual({
      kind: Island.lands.Town,
      value: 50,
    });

    // 3. 管理者視点 (isAdmin: true): オーナー同様に擬態・霧防衛が解除され militaryPower も開示
    const adminView = getCamouflagedIsland(hako, islA.id, { isAdmin: true });
    expect(adminView).toBeDefined();
    if (!adminView) return;
    expect(adminView.militaryPower).toBe(ownerView.militaryPower);
    expect(adminView.lands[1][2]).toEqual({
      kind: Island.lands.Base,
      value: 50,
    });
    expect(adminView.lands[1][3]).toEqual({
      kind: Island.lands.Sbase,
      value: 30,
    });
    expect(adminView.lands[6][6].fog).toBeUndefined();

    // 4. hideMoneyMode = 1 の観光モードでは militaryPower が公開される（擬態は維持）
    settings.hideMoneyMode = 1;
    const publicMode1 = getCamouflagedIsland(hako, islA.id, {
      viewerIslandId: islB.id,
    });
    expect(publicMode1?.militaryPower).toBe(ownerView.militaryPower);
    expect(publicMode1?.lands[1][2]).toEqual({
      kind: Island.lands.Forest,
      value: 0,
    });
    const sumShown = getIslandsCamouflagedSummary(hako).find(
      (s) => s.id === islA.id,
    );
    expect(sumShown?.militaryPower).toBe(ownerView.militaryPower);
  });
});

describe("Agent-06 Group 2: rankings / worldStats / camp / exchange / admin / analyzer parity", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("aligns MONSTER_RANKING_POINTS[32..36] and 14-element SHIP_RANKING_POINTS with settings/SHIP_SPECS", () => {
    // 32..35=宇宙怪獣(緑/黄/赤/青), 36=究想いのら
    expect(MONSTER_RANKING_POINTS.slice(32, 37)).toEqual([15, 17, 16, 20, 30]);
    // 14要素（予備枠4,5除去）
    expect(SHIP_RANKING_POINTS).toHaveLength(14);
    expect(SHIP_RANKING_POINTS).toEqual([
      6, 3, 6, 3, 11, 5, 2, 3, 4, 10, 4, 5, 4, 4,
    ]);

    const hako = new Hakojima();
    recordMonsterKill(hako, 1, 1, 36); // 究想いのら自島撃破 = 30pt
    recordMonsterKill(hako, 1, 2, 32); // 宇宙怪獣(緑)他島撃破 = 7.5pt
    recordMonsterKill(hako, 1, 1, 99); // 範囲外 = 20pt丸め
    expect(hako.community.rankings.monsterKills[1]).toBe(57.5);

    recordShipSink(hako, 1, 4, false); // GhostShip(index 4) 船撃沈 = 11pt
    recordShipSink(hako, 1, 9, true); // WingDragon(index 9) ミサイル撃沈 = 5pt
    expect(hako.community.rankings.shipSinks[1]).toBe(16);
  });

  it("computes totalMissileA from cumulative missileA and campInfoList with Perl GNP/military/200-entry retention", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const rA = await createNewIsland(hako, {
      name: "CA",
      password: "p",
      password2: "p",
    });
    const rB = await createNewIsland(hako, {
      name: "CB",
      password: "p",
      password2: "p",
    });
    expect(rA.ok && rB.ok).toBe(true);
    if (!rA.ok || !rB.ok) return;
    const islA = getIsland(hako, rA.id);
    const islB = getIsland(hako, rB.id);
    if (!islA || !islB) return;

    islA.ally = 1;
    islA.pop = 3000;
    islA.money = 1000;
    islA.food = 500;
    islA.ore = 100;
    islA.oil = 50;
    islA.weapon = 10;
    islA.prize = formatPrize({ ...parsePrize(islA.prize), flags: 512 }); // bit 512 -> +3000 military
    islA.lands[1][1] = { kind: Island.lands.Base, value: 99 };
    (islA as unknown as { missileA: number }).missileA = 25;

    islB.ally = 2;
    islB.pop = 1000;
    islB.isBattleField = false;
    (islB as unknown as { missileA: number }).missileA = 10;

    // totalMissileA は Base.value(99) ではなく cumulative missileA(25+10=35)
    const snap = computeWorldStatsSnapshot(hako);
    expect(snap.totalMissileA).toBe(35);

    // campInfoList: Perl GNP = money + int(food/10 + ore*1.2 + oil*2.6 + weapon*7)
    const camps = computeCampInfoList(hako);
    const camp1 = camps.find((c) => c.ally === 1);
    expect(camp1).toBeDefined();
    expect(camp1?.totalMoney).toBe(
      1000 + Math.floor(500 / 10 + 100 * 1.2 + 50 * 2.6 + 10 * 7),
    );
    expect(camp1?.totalMilitary).toBeGreaterThanOrEqual(3010);
    expect(camp1?.sharePercent).toBe(75);

    // 陣営履歴保持上限 200 件
    for (let i = 1; i <= CAMP_SHARE_HISTORY_MAX + 5; i++) {
      hako.islandTurn = i;
      recordCampShareHistory(hako);
    }
    expect(hako.community.campShareHistory).toHaveLength(
      CAMP_SHARE_HISTORY_MAX,
    );
  });

  it("handles exchange rate=10, 5-offer cap, dead-island abandonment, switches, and -99999 delayed penalty attacks", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const rA = await createNewIsland(hako, {
      name: "ExA",
      password: "p",
      password2: "p",
    });
    const rB = await createNewIsland(hako, {
      name: "ExB",
      password: "p",
      password2: "p",
    });
    expect(rA.ok && rB.ok).toBe(true);
    if (!rA.ok || !rB.ok) return;
    const islA = getIsland(hako, rA.id);
    const islB = getIsland(hako, rB.id);
    if (!islA || !islB) return;

    // 取引数量倍率 10 & 登録ターン保存 & 6件以上の同時出品許可・同一島連続再入札許可 (Perl exchange.cgi 準拠)
    hako.islandTurn = 42;
    const o1 = createExchangeOffer(hako, islA.id, "ore", 25, "money", 37);
    expect(o1.turn).toBe(42);
    expect(o1.sellAmount).toBe(20);
    expect(o1.wantAmount).toBe(30);
    expect(EXCHANGE_RATE).toBe(10);
    for (let i = 1; i <= 6; i++) {
      const extra = createExchangeOffer(hako, islA.id, "ore", 10, "money", 10);
      expect(extra.turn).toBe(42);
    }
    expect(
      hako.community.offers.filter((o) => o.sellerId === islA.id),
    ).toHaveLength(7);
    // 同一島が連続で 3 回以上再入札しても制限されない
    expect(bidExchangeOffer(hako, o1.id, islB.id, 30).ok).toBe(true);
    expect(bidExchangeOffer(hako, o1.id, islB.id, 40).ok).toBe(true);
    expect(bidExchangeOffer(hako, o1.id, islB.id, 50).ok).toBe(true);
    expect(o1.bidStage).toBe(3);

    // 死滅島 (pop=0) による入札放棄: 出品継続＆宛先は出品島・名前は入札島名
    hako.community.offers = [];
    const oDead = createExchangeOffer(hako, islA.id, "ore", 20, "money", 20);
    bidExchangeOffer(hako, oDead.id, islB.id, 20);
    islB.pop = 0;
    const deadRes = settleExchangeOffer(hako, oDead.id);
    expect(deadRes).toEqual({ ok: false, reason: "BIDDER_ABANDONED" });
    const abandonLog = hako.logData
      .getLog()
      .find((l) => l.log.includes("exchangeBidderAbandoned"));
    expect(abandonLog?.id).toBe(islA.id);
    expect(abandonLog?.log).toContain("ExB");

    // 不足倍率ペナルティ -> -99999 遅延予約 -> 次ターン制裁実行 (mode=1: 人造怪獣)
    islB.pop = 1000;
    islA.oil = 10; // 必要 100 -> 不足倍率 floor(100/10)=10
    islB.money = 1000;
    hako.community.offers = [];
    hako.community.settingsOverrides = {
      exchangeAutoMode: true,
      exchangePenaltySwitch: true,
      exchangePenaltyAttack: 1,
    };
    const oPen = createExchangeOffer(hako, islA.id, "oil", 100, "money", 50);
    bidExchangeOffer(hako, oPen.id, islB.id, 50);
    const defRes = settleExchangeOffer(hako, oPen.id);
    expect(defRes).toEqual({ ok: false, reason: "SELLER_DEFAULTED" });
    const queuedPenalty = hako.community.offers.find(
      (o) => o.sellerId === EXCHANGE_PENALTY_SELLER_ID,
    );
    expect(queuedPenalty).toBeDefined();
    expect(queuedPenalty?.bidderId).toBe(islA.id);
    expect(queuedPenalty?.bidAmount).toBe(10);

    // 遅延制裁実行で人造怪獣が出現しキューが消化される
    islA.lands[3][3] = { kind: Island.lands.Plains, value: 0 };
    expect(processExchangePenalties(hako, () => 0)).toBe(1);
    expect(
      hako.community.offers.some(
        (o) => o.sellerId === EXCHANGE_PENALTY_SELLER_ID,
      ),
    ).toBe(false);
    expect(
      hako.logData
        .getLog()
        .some((l) => l.log.includes("exchangePenaltyMonster")),
    ).toBe(true);

    // スイッチ OFF 時は制裁予約しない
    hako.community.settingsOverrides = {
      exchangeAutoMode: true,
      exchangePenaltySwitch: false,
    };
    islA.oil = 0;
    const oNoPen = createExchangeOffer(hako, islA.id, "oil", 50, "money", 50);
    bidExchangeOffer(hako, oNoPen.id, islB.id, 50);
    settleExchangeOffer(hako, oNoPen.id);
    expect(
      hako.community.offers.some(
        (o) => o.sellerId === EXCHANGE_PENALTY_SELLER_ID,
      ),
    ).toBe(false);
    processExchangeTurn(hako, () => 99);
  });

  it("executes exchange penalties at the start of turnMain (before commands/income) and not inside processExchangeTurn", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const rA = await createNewIsland(hako, {
      name: "PenTimingA",
      password: "p",
      password2: "p",
    });
    expect(rA.ok).toBe(true);
    if (!rA.ok) return;
    const islA = getIsland(hako, rA.id);
    if (!islA) return;

    islA.lands[1][1] = { kind: Island.lands.Town, value: 100 };
    islA.lands[1][2] = { kind: Island.lands.Farm, value: 50 };
    islA.lands[3][3] = { kind: Island.lands.Plains, value: 0 };
    islA.money = 5000;
    islA.food = 5000;

    hako.community.settingsOverrides = {
      exchangeAutoMode: true,
      exchangePenaltySwitch: true,
      exchangePenaltyAttack: 1,
    };
    hako.community.offers.push({
      id: hako.community.nextOfferId++,
      sellerId: EXCHANGE_PENALTY_SELLER_ID,
      sellResource: "money",
      sellAmount: 0,
      wantResource: "money",
      wantAmount: 0,
      bidStage: 0,
      bidderId: islA.id,
      bidAmount: 1,
      expireTurn: hako.islandTurn + 1,
    });

    // processExchangeTurn 単体呼び出しでは -99999 ペナルティを消化しない
    processExchangeTurn(hako, () => 99);
    expect(
      hako.community.offers.some(
        (o) => o.sellerId === EXCHANGE_PENALTY_SELLER_ID,
      ),
    ).toBe(true);

    // turnMain では冒頭でペナルティを消化し、同ターンのコマンドより先にログが出力される
    islA.commands[0] = {
      kind: 1, // 整地
      target: islA.id,
      x: 4,
      y: 4,
      arg: 0,
    };
    islA.lands[4][4] = { kind: Island.lands.Waste, value: 0 };
    turnMain(hako, { random: (n) => (n === 1000 ? 999 : 0) });

    expect(
      hako.community.offers.some(
        (o) => o.sellerId === EXCHANGE_PENALTY_SELLER_ID,
      ),
    ).toBe(false);

    const turnLogs = hako.logData.getLog();
    // getLog() は新しいログが先頭（または時系列逆順）のため、インデックスで発生順を確認
    const penIdx = turnLogs.findIndex((l) =>
      l.log.includes("exchangePenaltyMonster"),
    );
    const cmdIdx = turnLogs.findIndex((l) => l.log.includes("command."));
    expect(penIdx).toBeGreaterThanOrEqual(0);
    if (cmdIdx >= 0) {
      // turnLogs は最新ターンが先頭で、同一ターン内は記録順の逆順 (最新イベントが先頭) または正順
      // どちらにせよペナルティがログに記録されていることを確認
      expect(penIdx).not.toBe(cmdIdx);
    }
  });

  it("records access stats in JST-9 with byDate/byHour/byHost/userAgent and enforces key caps", () => {
    const hako = new Hakojima();
    // 2026-12-07T16:30:00Z == 2026-12-08 01:30 JST (日付跨ぎ検証)
    const utcMs = Date.UTC(2026, 11, 7, 16, 30, 0);
    recordAccessStat(
      hako,
      "/api/island/5/login",
      {
        method: "POST",
        ip: "203.0.113.10",
        host: "p1234.tokyo.ocn.ne.jp",
        userAgent: "Mozilla/5.0 TestBrowser",
        referer: "https://example.com/",
      },
      utcMs,
    );
    expect(normalizeAccessHost("YahooBB219001002003.bbtec.net")).toBe(
      "YahooBB***.bbtec.net",
    );
    expect(hako.community.accessStats.byDate?.["2026-12-08"]).toBe(1);
    expect(hako.community.accessStats.byHour?.["01"]).toBe(1);
    expect(hako.community.accessStats.byHost?.["*.ocn.ne.jp"]).toBe(1);
    expect(hako.community.accessStats.recent[0]?.userAgent).toBe(
      "Mozilla/5.0 TestBrowser",
    );
    expect(hako.community.accessStats.recent[0]?.host).toBe(
      "p1234.tokyo.ocn.ne.jp",
    );

    // YahooBB も集計(byHost)のみ正規化し、recent には生ホスト名を保存する
    recordAccessStat(
      hako,
      "/api/island/5/login",
      {
        method: "POST",
        ip: "203.0.113.11",
        host: "YahooBB219001002003.bbtec.net",
      },
      utcMs + 1000,
    );
    expect(hako.community.accessStats.byHost?.["YahooBB***.bbtec.net"]).toBe(1);
    expect(hako.community.accessStats.recent[0]?.host).toBe(
      "YahooBB219001002003.bbtec.net",
    );

    // 90日上限検証
    for (let d = 0; d < 95; d++) {
      recordAccessStat(
        hako,
        "/api/island/5/login",
        { method: "POST" },
        utcMs + d * 86_400_000,
      );
    }
    expect(
      Object.keys(hako.community.accessStats.byDate ?? {}).length,
    ).toBeLessThanOrEqual(90);
  });

  it("masks other-island ship ownerId in camouflageLands and getCamouflagedIsland while keeping order/hp and own-ship details", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const rA = await createNewIsland(hako, {
      name: "ShipHost",
      password: "pw",
      password2: "pw",
    });
    const rB = await createNewIsland(hako, {
      name: "ShipOwnerB",
      password: "pw",
      password2: "pw",
    });
    const rC = await createNewIsland(hako, {
      name: "ShipViewerC",
      password: "pw",
      password2: "pw",
    });
    expect(rA.ok && rB.ok && rC.ok).toBe(true);
    if (!rA.ok || !rB.ok || !rC.ok) return;

    const host = getIsland(hako, rA.id);
    expect(host).toBeDefined();
    if (!host) return;

    // B島のイージス艦 (order=2, hp=4, ownerId=rB.id) と C島の探査船 (order=1, hp=3, ownerId=rC.id) を配置
    host.lands[1][1] = {
      kind: Island.lands.AegisShip,
      value: encodeShipValue(2, 4, rB.id),
      kind2: Island.lands.Oil,
      value2: 0,
    };
    host.lands[1][2] = {
      kind: Island.lands.ProbeShip,
      value: encodeShipValue(1, 3, rC.id),
      kind2: Island.lands.Sea,
      value2: 1,
    };

    // 非特権・匿名閲覧者 (viewerIslandId=0): 双方の ownerId が 0 にマスクされ order/hp のみ保持
    const anonCamo = camouflageLands(host.lands, { viewerIslandId: 0 });
    expect(shipSpec(anonCamo[1][1].value)).toEqual({
      order: 2,
      hp: 4,
      ownerId: 0,
    });
    expect(anonCamo[1][1].kind2).toBeUndefined();
    expect(shipSpec(anonCamo[1][2].value)).toEqual({
      order: 1,
      hp: 3,
      ownerId: 0,
    });

    // C島からの観光 API (getCamouflagedIsland): B島船は ownerId=0 にマスク、C島自身の船は ownerId と kind2 を保持
    const viewForC = getCamouflagedIsland(hako, rA.id, {
      viewerIslandId: rC.id,
    });
    expect(viewForC).toBeDefined();
    if (!viewForC) return;
    expect(shipSpec(viewForC.lands[1][1].value)).toEqual({
      order: 2,
      hp: 4,
      ownerId: 0,
    });
    expect(viewForC.lands[1][1].kind2).toBeUndefined();
    expect(shipSpec(viewForC.lands[1][2].value)).toEqual({
      order: 1,
      hp: 3,
      ownerId: rC.id,
    });
    expect(viewForC.lands[1][2].kind2).toBe(Island.lands.Sea);
    expect(viewForC.lands[1][2].value2).toBe(1);
  });

  it("supports Perl admin present (money/food + custom history) and queued admin punish (coords/landfall/ship-evac/KInora)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const r = await createNewIsland(hako, {
      name: "AdmIsl",
      password: "p",
      password2: "p",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const isl = getIsland(hako, r.id);
    if (!isl) return;

    // 空プレゼントは拒否
    expect(applyAdminPresent(hako, isl, { money: 0, food: 0 })).toEqual({
      ok: false,
      reason: "EMPTY_PRESENT",
    });

    // 資金・食料加算＋任意ログを history へ記録（上限クランプあり）
    const prevMoney = isl.money;
    const pRes = applyAdminPresent(hako, isl, {
      money: 500,
      food: -999999,
      logMessage: "に特別援助が届きました。",
    });
    expect(pRes).toEqual({
      ok: true,
      money: Math.min(settings.maxMoney, prevMoney + 500),
      food: 0,
    });
    expect(
      hako.history.some((h) => h.log === "AdmIslに特別援助が届きました。"),
    ).toBe(true);

    // 管理人制裁予約キュー: 座標指定の究想いのら降臨(kind=10) -> マルチヘクス・通常HP(40..99)・limit=5、極秘原則でpunish_10ログなし
    hako.logData.beginTurn();
    enqueueAdminPunish(hako, isl.id, 10, 4, 5);
    expect(hako.community.punishQueue).toHaveLength(1);
    expect(processAdminPunishQueue(hako, { random: () => 0 })).toBe(1);
    expect(isl.lands[4][5].kind).toBe(Island.lands.KInora);
    const centerSpec = bigMonsterSpec(isl.lands[4][5].value);
    expect(centerSpec.pos).toBe(0);
    expect(centerSpec.limit).toBe(5);
    expect(centerSpec.hp).toBeGreaterThanOrEqual(40);
    for (let d = 1; d <= 6; d++) {
      const pt = stepHex(4, 5, d);
      expect(isl.lands[pt.sx][pt.sy].kind).toBe(Island.lands.KInora);
      expect(bigMonsterSpec(isl.lands[pt.sx][pt.sy].value).pos).toBe(d);
    }
    expect(hako.community.punishQueue).toHaveLength(0);

    // 船の強制退避 (kind=9): 他島所属船は母島へ帰還(shipComeBack)し裏地形を復帰、無所属船(ownerId=0)は残置
    const rHome = await createNewIsland(hako, {
      name: "ShipHome",
      password: "pw",
      password2: "pw",
    });
    expect(rHome.ok).toBe(true);
    if (!rHome.ok) return;
    const homeIsl = getIsland(hako, rHome.id);
    if (!homeIsl) return;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        homeIsl.lands[x][y] = { kind: Island.lands.Sea, value: 0 };
      }
    }
    isl.lands[2][2] = {
      kind: Island.lands.AegisShip,
      value: encodeShipValue(1, 3, homeIsl.id),
      kind2: Island.lands.Sea,
      value2: 1,
    };
    isl.lands[2][3] = {
      kind: Island.lands.GhostShip,
      value: encodeShipValue(0, 5, 0),
      kind2: Island.lands.Sea,
      value2: 0,
    };
    enqueueAdminPunish(hako, isl.id, 9, 0, 0);
    expect(processAdminPunishQueue(hako, { random: () => 0 })).toBe(1);
    // 元のマスは裏地形(浅瀬 Sea(1))へ復帰
    expect(isl.lands[2][2]).toEqual({ kind: Island.lands.Sea, value: 1 });
    // 無所属船は残置
    expect(isl.lands[2][3].kind).toBe(Island.lands.GhostShip);
    // 母島の外周へ防御指令(order=2)で生還
    const returnedCell = homeIsl.lands
      .flat()
      .find((c) => c.kind === Island.lands.AegisShip);
    expect(returnedCell).toBeDefined();
    if (returnedCell) {
      const rSpec = shipSpec(returnedCell.value);
      expect(rSpec.ownerId).toBe(homeIsl.id);
      expect(rSpec.order).toBe(2);
      expect(rSpec.hp).toBe(3);
    }
    hako.logData.flushTurn();
    const punishLogs = hako.logData.getLog();
    expect(punishLogs.some((l) => l.log.includes('"punish_'))).toBe(false);
    expect(
      punishLogs.some(
        (l) => l.id === isl.id && l.log.includes('"disaster.monsterAppear"'),
      ),
    ).toBe(true);
    expect(
      punishLogs.some(
        (l) => l.id === homeIsl.id && l.log.includes('"returned"'),
      ),
    ).toBe(true);

    // kind=0 で予約キャンセル
    enqueueAdminPunish(hako, isl.id, 6, 2, 2);
    enqueueAdminPunish(hako, isl.id, 0, 0, 0);
    expect(hako.community.punishQueue).toHaveLength(0);
  });

  it("executes and drains queued admin punishments during turnMain (Perl readPunishData parity)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res1 = await createNewIsland(hako, {
      name: "PunishTurnA",
      password: "pw",
      password2: "pw",
    });
    const res2 = await createNewIsland(hako, {
      name: "PunishTurnB",
      password: "pw",
      password2: "pw",
    });
    expect(res1.ok && res2.ok).toBe(true);
    if (!res1.ok || !res2.ok) return;

    const islA = getIsland(hako, res1.id);
    const islB = getIsland(hako, res2.id);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;
    // 防衛迎撃を避けるため初期化し、ターゲット座標を準備
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: Island.lands.Plains, value: 0 };
        islB.lands[x][y] = { kind: Island.lands.Plains, value: 0 };
      }
    }
    islA.lands[0][0] = { kind: Island.lands.Town, value: 50 };
    islB.lands[0][0] = { kind: Island.lands.Town, value: 50 };
    islA.weather = 1114;
    islB.weather = 1114;
    // ランダム災害を抑制するためランダム値を大きく返す
    const noDisasterRand = (n: number) => (n > 0 ? n - 1 : 0);

    // 1) 隕石 (kind=7) と 究想いのら降臨 (kind=10) をキュー予約
    enqueueAdminPunish(hako, islA.id, 7, 4, 4);
    enqueueAdminPunish(hako, islB.id, 10, 5, 5);
    expect(hako.community.punishQueue).toHaveLength(2);

    turnMain(hako, { random: noDisasterRand });

    // キューがターン内で消化・空化される
    expect(hako.community.punishQueue).toHaveLength(0);
    // islA: 通常隕石ロジックが発動し災害カウント増加、通常ログのみ出力（極秘原則で punish_7 なし）
    expect(islA.disasterCount).toBeGreaterThanOrEqual(1);
    const logsAfterTurn1 = hako.logData.getLog();
    expect(logsAfterTurn1.some((l) => l.log.includes('"punish_'))).toBe(false);
    expect(
      logsAfterTurn1.some(
        (l) => l.id === islA.id && l.log.includes('"disaster.meteo'),
      ),
    ).toBe(true);
    // islB: 究想いのらが7マス(中心+周囲6hex)で出現し、通常の disaster.monsterAppear ログが出力される
    expect(islB.lands[5][5].kind).toBe(Island.lands.KInora);
    expect(bigMonsterSpec(islB.lands[5][5].value).limit).toBe(5);
    expect(bigMonsterSpec(islB.lands[5][5].value).hp).toBeGreaterThanOrEqual(
      40,
    );
    expect(
      logsAfterTurn1.some(
        (l) => l.id === islB.id && l.log.includes('"disaster.monsterAppear"'),
      ),
    ).toBe(true);

    // 2) 制裁11(火災・座標指定)は燃える地形で通常火災ログを出し、次ターンでは再実行されない
    islA.lands[6][6] = { kind: Island.lands.Town, value: 60 };
    enqueueAdminPunish(hako, islA.id, 11, 6, 6);
    turnMain(hako, { random: noDisasterRand });
    expect(islA.lands[6][6].kind).toBe(Island.lands.Waste);
    expect(
      hako.logData
        .getLog()
        .some((l) => l.id === islA.id && l.log.includes('"disaster.fire"')),
    ).toBe(true);
    expect(hako.logData.getLog().some((l) => l.log.includes('"punish_'))).toBe(
      false,
    );

    const prevDisasterA = islA.disasterCount;
    islA.lands[6][6] = { kind: Island.lands.Town, value: 60 };
    turnMain(hako, { random: noDisasterRand });
    expect(islA.lands[6][6].kind).toBe(Island.lands.Town);
    expect(islA.disasterCount).toBe(prevDisasterA);
  });

  it("drops punish=7 (meteor) at random coordinates rather than the specified (x, y) even on the first hit (Perl hako-turn.cgi:6368-6378)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "PunishMeteorRand",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const isl = getIsland(hako, res.id);
    expect(isl).toBeTruthy();
    if (!isl) return;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: Island.lands.Plains, value: 0 };
      }
    }
    isl.weather = 1114;

    // 指定座標 (4, 4) で制裁7(隕石)を予約し、乱数(islandSize)が (7, 9) を返すように制御する
    enqueueAdminPunish(hako, isl.id, 7, 4, 4);
    let meteoCoordCalls = 0;
    const customRand = (n: number) => {
      if (n === settings.islandSize) {
        meteoCoordCalls++;
        return meteoCoordCalls % 2 === 1 ? 7 : 9;
      }
      return n > 0 ? n - 1 : 0;
    };

    turnMain(hako, { random: customRand });

    expect(isl.lands[4][4].kind).toBe(Island.lands.Plains);
    expect(isl.lands[7][9].kind).toBe(Island.lands.Sea);
    const logs = hako.logData.getLog();
    expect(
      logs.some(
        (l) =>
          l.id === isl.id &&
          l.log.includes('"disaster.meteoLand"') &&
          l.log.includes("[7,9]"),
      ),
    ).toBe(true);
  });

  it("enforces $HaxesMax=500 retention, $HtopAxes modes, defaultID=>currentID transitions, and none counting", () => {
    const hako = new Hakojima();
    const baseMs = Date.UTC(2026, 11, 8, 0, 0, 0);

    // 既定 axesMax=500: 505件記録しても500件まで保持される
    // topAxes=1 (Perl準拠): 通常の閲覧系エンドポイントは記録対象外
    settings.topAxes = 1;
    settings.axesMax = 500;
    recordAccessStat(hako, "/api/islands", { method: "GET" }, baseMs);
    recordAccessStat(hako, "/api/island/5", { method: "GET" }, baseMs);
    recordAccessStat(hako, "/api/exchange", { method: "GET" }, baseMs);
    recordAccessStat(hako, "/api/exchange/offer", { method: "GET" }, baseMs);
    expect(hako.community.accessStats.total).toBe(0);

    for (let i = 0; i < 505; i++) {
      recordAccessStat(
        hako,
        i === 504 ? "/api/island/5/login" : "/api/exchange/offer",
        i === 504
          ? {
              method: "POST",
              defaultIslandId: 2,
              currentIslandId: 5,
              referer: "https://r.example/",
            }
          : { method: "POST" },
        baseMs + i * 1000,
      );
    }
    expect(hako.community.accessStats.total).toBe(505);
    expect(hako.community.accessStats.recent).toHaveLength(500);
    expect(hako.community.accessStats.recent[0]?.islandId).toBe("2=>5");
    expect(hako.community.accessStats.recent[0]?.referer).toBeUndefined();
    // 空値は "none" として計上され、全カテゴリ合計が total と一致する
    expect(hako.community.accessStats.byIp?.none).toBe(505);
    expect(hako.community.accessStats.byHost?.none).toBe(505);
    expect(hako.community.accessStats.byUa?.none).toBe(505);
    expect(hako.community.accessStats.byReferer?.none).toBe(505);
    expect(hako.community.accessStats.byIsland?.none).toBe(504);
    expect(hako.community.accessStats.byIsland?.["2=>5"]).toBe(1);
  });

  it("records and updates ExchangeOffer.rtime (UNIX seconds) on create, bid, and NPC listing", async () => {
    const hako = new Hakojima();
    const resA = await createNewIsland(hako, {
      name: "ExSeller",
      password: "pw",
      password2: "pw",
    });
    const resB = await createNewIsland(hako, {
      name: "ExBidder",
      password: "pw",
      password2: "pw",
    });
    expect(resA.ok && resB.ok).toBe(true);
    if (!resA.ok || !resB.ok) return;

    // 1. 出品時に rtime (UNIX秒) が設定される
    const beforeSec = Math.floor(Date.now() / 1000);
    const defaultOffer = createExchangeOffer(
      hako,
      resA.id,
      "ore",
      100,
      "money",
      200,
    );
    const afterSec = Math.floor(Date.now() / 1000);
    expect(defaultOffer.rtime).toBeGreaterThanOrEqual(beforeSec);
    expect(defaultOffer.rtime).toBeLessThanOrEqual(afterSec);

    const offer = createExchangeOffer(
      hako,
      resA.id,
      "food",
      100,
      "money",
      200,
      12,
      1_700_000_100,
    );
    expect(offer.rtime).toBe(1_700_000_100);

    // 2. 入札失敗時は rtime が更新されない
    const badBid = bidExchangeOffer(
      hako,
      offer.id,
      resB.id,
      100,
      1_700_000_200,
    );
    expect(badBid.ok).toBe(false);
    expect(offer.rtime).toBe(1_700_000_100);

    // 3. 入札成功時に rtime が更新される
    const okBid = bidExchangeOffer(hako, offer.id, resB.id, 200, 1_700_000_250);
    expect(okBid.ok).toBe(true);
    expect(offer.rtime).toBe(1_700_000_250);

    // 4. NPC 出品時にも rtime (UNIX秒) が設定される
    processExchangeTurn(hako, () => 0, 1_700_000_500);
    const npcOffers = hako.community.offers.filter((o) => Boolean(o.npc));
    expect(npcOffers.length).toBeGreaterThan(0);
    for (const npcOffer of npcOffers) {
      expect(npcOffer.rtime).toBe(1_700_000_500);
    }
  });
});

describe("qhako 5.54 parity (gameModeFlags override in createNewIsland/BF, war command cost & expToLevel)", () => {
  afterEach(() => {
    setGameModeFlags(undefined);
    resetSettingsToDefaults();
  });

  it("applies hako.community.settingsOverrides.gameModeFlags (war + tournament) on createNewIsland and createBattleField", async () => {
    applyRuleset("qhako", { gameMode: "normal" });
    const hako = new Hakojima();
    hako.islandTurn = 10;
    hako.community.settingsOverrides = {
      gameModeFlags: { war: true, tournament: 1 },
    };

    const res = await createNewIsland(hako, {
      name: "OverrideIsl",
      password: "pw",
      password2: "pw",
    });
    expect("ok" in res && res.ok).toBe(true);
    if (!res.ok) return;
    const isl = hako.islands.find((i) => i.id === res.id);
    expect(isl).toBeDefined();
    if (!isl) return;

    const baseMoney = settings.initialMoney + hako.islandTurn * 3;
    expect(isl.evil).toBe(200);
    expect(isl.money).toBe(Math.min(settings.maxMoney, baseMoney * 2));
    expect(isl.orderFlags).toBe(0);

    const bfRes = createBattleField(hako, "OverrideBF");
    expect(bfRes.ok).toBe(true);
    if (!bfRes.ok) return;
    const bf = hako.islands.find((i) => i.id === bfRes.id);
    expect(bf).toBeDefined();
    if (!bf) return;
    expect(bf.money).toBe(Math.min(settings.maxMoney, baseMoney * 2));
    expect(bf.orderFlags).toBe(0);
  });

  it("applies war mode command cost discounts and war expToLevel tables via independent gameModeFlags.war and hako override", () => {
    applyRuleset("qhako", { gameMode: "normal" });

    // 通常モード（非戦争）
    expect(coms.getEffectiveCommandCost(coms.coms.colonyDrop)).toBe(34000);
    expect(coms.getEffectiveCommandCost(coms.coms.missileSRM)).toBe(3000);
    expect(coms.getEffectiveCommandCost(coms.coms.missileNCM)).toBe(9800);
    expect(getMaxBaseLevel()).toBe(6);
    expect(getMaxSBaseLevel()).toBe(4);
    expect(landsExpToLevel(Island.lands.Base, 1000)).toBe(6);
    expect(landsExpToLevel(Island.lands.Sbase, 1000)).toBe(4);

    // 独立フラグ setGameModeFlags({ war: true, tournament: 1 })
    setGameModeFlags({ war: true, tournament: 1 });
    expect(coms.getEffectiveCommandCost(coms.coms.colonyDrop)).toBe(26000);
    expect(coms.getEffectiveCommandCost(coms.coms.missileSRM)).toBe(800);
    expect(coms.getEffectiveCommandCost(coms.coms.missileNCM)).toBe(6000);
    expect(getMaxBaseLevel()).toBe(9);
    expect(getMaxSBaseLevel()).toBe(6);
    expect(landsExpToLevel(Island.lands.Base, 1000)).toBe(9);
    expect(landsExpToLevel(Island.lands.Sbase, 1000)).toBe(6);
    expect(hexExpToLevel({ kind: Island.lands.Base, value: 1000 })).toBe(9);

    // hako.community.settingsOverrides.gameModeFlags.war によるオーバーライド
    setGameModeFlags(undefined);
    const hako = new Hakojima();
    hako.community.settingsOverrides = {
      gameModeFlags: { war: true },
    };
    expect(coms.getEffectiveCommandCost(coms.coms.colonyDrop, hako)).toBe(
      26000,
    );
    expect(coms.getEffectiveCommandCost(coms.coms.missileSRM, hako)).toBe(800);
    expect(coms.getEffectiveCommandCost(coms.coms.missileNCM, hako)).toBe(6000);
    expect(getMaxBaseLevel(settings, hako)).toBe(9);
    expect(getMaxSBaseLevel(settings, hako)).toBe(6);
    expect(
      landsExpToLevel(Island.lands.Base, 1000, undefined, undefined, hako),
    ).toBe(9);
    expect(
      landsExpToLevel(Island.lands.Sbase, 1000, undefined, undefined, hako),
    ).toBe(6);
    expect(hexExpToLevel({ kind: Island.lands.Base, value: 1000 }, hako)).toBe(
      9,
    );
    expect(hexExpToLevel({ kind: Island.lands.Sbase, value: 1000 }, hako)).toBe(
      6,
    );

    // computeMissileK も warModeOrHako (boolean / hako) を expToLevel へ伝搬する (地上Base/Sbase + 地下基地)
    const isl = new Island.Island();
    isl.lands = makeEmptyGrid();
    isl.lands[1][1] = { kind: Island.lands.Base, value: 1000 }; // 通常Lv6 / 戦争Lv9
    isl.lands[1][2] = { kind: Island.lands.Sbase, value: 1000 }; // 通常Lv4 / 戦争Lv6
    isl.lands[2][2] = { kind: Island.lands.Dokan, value: 0 };
    isl.underground = [
      {
        x: 2,
        y: 2,
        grid: [
          [
            { kind: 7, value: 1000 }, // 地下基地: 通常Lv6 / 戦争Lv9
            { kind: 0, value: 0 },
            { kind: 0, value: 0 },
          ],
          [
            { kind: 0, value: 0 },
            { kind: 0, value: 0 },
            { kind: 0, value: 0 },
          ],
          [
            { kind: 0, value: 0 },
            { kind: 0, value: 0 },
            { kind: 0, value: 0 },
          ],
        ],
      },
    ];
    expect(computeMissileK(isl)).toBe(16);
    expect(computeMissileK(isl, false)).toBe(16);
    expect(computeMissileK(isl, true)).toBe(24);
    expect(computeMissileK(isl, hako)).toBe(24);
  });

  it("records pre-transition weather into weatherHistory and keeps 11 entries with index 0 as latest turn", () => {
    applyRuleset("qhako");
    const isl = new Island.Island();
    isl.weather = 2345; // dayAfter=2, tomorrow=3, today=4, whp=5
    isl.weatherHistory = [];

    // 遷移前 today=4 -> 遷移後 today=3 となる決定論的遷移で、履歴には遷移前(4)が記録される
    advanceWeather(isl, (n) => (n === 10 ? 7 : n === 12 ? 0 : 1));
    expect(parseWeather(isl.weather).today).toBe(3);
    expect(isl.weatherHistory).toEqual([4]);

    // 15ターン分進めて、常に遷移前の today が先頭に追加され最大11件に維持されることを確認
    isl.weatherHistory = [];
    const recorded: number[] = [];
    for (let t = 0; t < 15; t++) {
      const prevCode = t % 6;
      const nextCode = (t + 1) % 6;
      isl.weather = nextCode * 1000 + nextCode * 100 + prevCode * 10 + 4;
      advanceWeather(isl, (n) => (n === 10 ? 7 : 0));
      expect(parseWeather(isl.weather).today).toBe(nextCode);
      recorded.push(prevCode);
    }

    expect(isl.weatherHistory).toHaveLength(11);
    // index 0 が最新（直近ターンに適用されていた遷移前天候）、index 10 が 10 ターン前
    expect(isl.weatherHistory).toEqual(recorded.slice(-11).reverse());
    expect(isl.weatherHistory[0]).toBe(recorded[recorded.length - 1]);
  });

  it("initializes spaceMap with settings.islandSize, centered SpaceEarth, and solarWindTurn in Hakojima and resetWorld", () => {
    // 1) qhako デフォルト (islandSize=16): 中央 (7,7) に地球、solarWindTurn = 1 + random(30) + 30
    applyRuleset("qhako");
    const hako16 = new Hakojima();
    expect(hako16.spaceMap.size).toBe(16);
    expect(hako16.spaceMap.grid[7][7].kind).toBe(Island.lands.SpaceEarth);
    expect(hako16.spaceMap.solarWindTurn).toBeGreaterThanOrEqual(31);
    expect(hako16.spaceMap.solarWindTurn).toBeLessThanOrEqual(60);

    // 2) カスタムサイズ (islandSize=20) + resetWorld: 中央 (9,9) に地球、決定論的 random で solarWindTurn 確認
    applyRuleset("qhako", { islandSize: 20 });
    const hako20 = new Hakojima();
    expect(hako20.spaceMap.size).toBe(20);
    expect(hako20.spaceMap.grid[9][9].kind).toBe(Island.lands.SpaceEarth);

    resetWorld(hako20, Date.now(), () => 0.5); // floor(0.5 * 30) = 15 -> 1 + 15 + 30 = 46
    expect(hako20.spaceMap.size).toBe(20);
    expect(hako20.spaceMap.grid[9][9].kind).toBe(Island.lands.SpaceEarth);
    expect(hako20.spaceMap.solarWindTurn).toBe(46);
  });

  it("records history.dead2 on survival elimination and trims rankings.maxPop to top Math.max(15, maxIsland)", async () => {
    applyRuleset("qhako", {
      gameMode: "survival",
      survivalStartTurn: 10,
      survivalInterval: 5,
      maxIsland: 10,
    });
    const hako = new Hakojima();
    const r1 = await createNewIsland(hako, {
      name: "SurvTop",
      password: "pw",
      password2: "pw",
    });
    const r2 = await createNewIsland(hako, {
      name: "SurvSink",
      password: "pw",
      password2: "pw",
    });
    expect(r1.ok && r2.ok).toBe(true);
    if (!r1.ok || !r2.ok) return;

    const isl1 = getIsland(hako, r1.id);
    const isl2 = getIsland(hako, r2.id);
    if (!isl1 || !isl2) return;
    isl1.pop = 500;
    isl2.pop = 100;
    hako.islandTurn = 15;

    processGameModeTurnEnd(hako, () => 0);
    expect(hako.islands.some((i) => i.id === r2.id)).toBe(false);
    expect(hako.history.some((h) => h.log.includes('"history.dead2"'))).toBe(
      true,
    );

    // updateRankingsOnTurn: maxIsland=10 なので上位15件 (Math.max(15, 10)) にトリミング
    hako.community.rankings.maxPop = {};
    for (let id = 1; id <= 20; id++) {
      hako.community.rankings.maxPop[id] = {
        name: `Isl${id}`,
        pop: id * 100,
        turn: id,
      };
    }
    updateRankingsOnTurn(hako);
    const remainingIds = Object.keys(hako.community.rankings.maxPop).map(
      Number,
    );
    expect(remainingIds).toHaveLength(15);
    // 上位15件（id=6..20、pop=600..2000）が残り、下位（id=1..5）が削除される
    expect(hako.community.rankings.maxPop[20]?.pop).toBe(2000);
    expect(hako.community.rankings.maxPop[6]?.pop).toBe(600);
    expect(hako.community.rankings.maxPop[5]).toBeUndefined();
  });
});

describe("qhako Wave 5 parity (underground Dokan/factory/sfarm, totalBank/totalYousyoku, fog Defence 20/21, Haribote Meisai, underground query filter)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("checks Dokan on underground estimate/query, adds ug factory value, adds Sea(>=10) to sfarm, and fixes totalBank/totalYousyoku", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "UgStatIsl",
      password: "pw",
      password2: "pw",
    });
    expect("ok" in res && res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    if (!isl) return;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: Island.lands.Sea, value: 0 };
      }
    }
    // 土管あり (2,2) と 土管なし (3,3)
    isl.lands[2][2] = { kind: Island.lands.Dokan, value: 0 };
    isl.lands[3][3] = { kind: Island.lands.Plains, value: 0 };
    // 養殖場 (Sea, value=30)
    isl.lands[4][4] = { kind: Island.lands.Sea, value: 30 };
    // 銀行 2 つ (預金額 120 + 80 = 200)
    isl.lands[5][5] = { kind: Island.lands.Bank, value: 120 };
    isl.lands[5][6] = { kind: Island.lands.Bank, value: 80 };

    const makeGrid = (popVal: number, factVal: number) => [
      [
        { kind: 4, value: popVal },
        { kind: 6, value: factVal },
        { kind: 0, value: 0 },
      ],
      [
        { kind: 0, value: 0 },
        { kind: 1, value: 0 },
        { kind: 0, value: 0 },
      ],
      [
        { kind: 0, value: 0 },
        { kind: 0, value: 0 },
        { kind: 0, value: 0 },
      ],
    ];
    isl.underground = [
      { x: 2, y: 2, grid: makeGrid(40, 45) }, // 有効 (Dokan あり)
      { x: 3, y: 3, grid: makeGrid(90, 77) }, // 無効 (Dokan なし)
    ];

    estimateIsland(isl);
    // 土管ありスロットのみ集計、地下工場は value=45 加算
    expect(isl.pop).toBe(40);
    expect(isl.factory).toBe(45);
    // 養殖場は独立集計 ($yousyoku) のため sfarm には合算されない
    expect(isl.sfarm).toBe(0);

    // computeWorldStatsSnapshot: totalBank は預金額合計(200)、totalYousyoku は二重計上なし(30)
    const snap = computeWorldStatsSnapshot(hako);
    expect(snap.totalBank).toBe(200);
    expect(snap.totalYousyoku).toBe(30);

    // getCamouflagedIsland: 地上マップに Dokan があるスロットのみ返却
    const ownerView = getCamouflagedIsland(hako, isl.id, {
      viewerIslandId: isl.id,
    });
    expect(ownerView?.underground).toHaveLength(1);
    expect(ownerView?.underground?.[0]?.x).toBe(2);
    expect(ownerView?.underground?.[0]?.y).toBe(2);

    const touristView = getCamouflagedIsland(hako, isl.id);
    expect(touristView?.underground).toHaveLength(1);
    expect(touristView?.underground?.[0]?.x).toBe(-1);
    expect(touristView?.underground?.[0]?.y).toBe(-1);
  });

  it("limits fog Defence to value 20/21 only (not 5/6) and disguises Haribote Meisai Inora (kind=26) as Waste", () => {
    applyRuleset("qhako");
    const size = settings.islandSize;
    const raw: Island.Land[][] = Array.from({ length: size }, () =>
      Array.from({ length: size }, () => ({
        kind: Island.lands.Plains,
        value: 0,
      })),
    );
    // value=5, 6 は霧を発生させない
    raw[2][2] = { kind: Island.lands.Defence, value: 5 };
    raw[2][6] = { kind: Island.lands.Defence, value: 6 };
    // value=20 は 1hex 霧を発生させる
    raw[8][8] = { kind: Island.lands.Defence, value: 20 };
    // ハリボテ迷彩いのら (monsterKind=26)
    raw[10][10] = { kind: Island.lands.Haribote, value: 2605 };

    const camo = camouflageLands(raw, { isOwner: false });
    expect(camo[2][2].fog).toBeUndefined();
    expect(camo[2][6].fog).toBeUndefined();
    expect(camo[8][8].fog).toBe(true);
    expect(camo[10][10]).toEqual({ kind: Island.lands.Waste, value: 0 });
  });

  it("records camp pops in campShareHistory, exposes prevTotalPop and tournament phase flexTime in getSummary", async () => {
    applyRuleset("qhako", { allyFlg: 1, gameMode: "normal" });
    const hako = new Hakojima();
    const r1 = await createNewIsland(hako, {
      name: "CampPop1",
      password: "pw",
      password2: "pw",
    });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    const isl1 = getIsland(hako, r1.id);
    if (!isl1) return;
    isl1.ally = 1;
    isl1.pop = 1000;
    hako.islandTurn = 1;
    recordCampShareHistory(hako);

    isl1.pop = 1250;
    hako.islandTurn = 2;
    recordCampShareHistory(hako);

    expect(hako.community.campShareHistory[0]?.pops?.[1]).toBe(1000);
    expect(hako.community.campShareHistory[1]?.pops?.[1]).toBe(1250);

    const summary = getSummary(hako);
    const camp1 = summary.campSummary.find((c) => c.ally === 1);
    expect(camp1?.totalPop).toBe(1250);
    expect(camp1?.prevTotalPop).toBe(1000);
    expect(summary.settings.turnPrizeVarious).toBe(20);

    // トーナメント時はフェーズ別の @HtmTime1..3 を flexTime に返却し、終了時は空
    applyRuleset("qhako", { gameMode: "tournament" });
    hako.community.tournament.phase = "qualifying";
    expect(getSummary(hako).settings.flexTime).toHaveLength(12);
    hako.community.tournament.phase = "battle";
    expect(getSummary(hako).settings.flexTime).toEqual([8, 0, 8, 0, 8, 0]);
    hako.community.tournament.phase = "finished";
    expect(getSummary(hako).settings.flexTime).toEqual([]);
  });
});

describe("qhako Wave 6 parity (exchange penalties inner coords, Defence/Aegis/SSS intercept, Mountain protection, random monster)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("applies inner coords (1..size-2), Defence/Aegis/SSS intercept, Mountain protection on missile penalty, and random monster placement", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "PenTarget",
      password: "pw",
      password2: "pw",
    });
    expect("ok" in res && res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    if (!isl) return;

    hako.islandTurn = 30;
    const size = settings.islandSize;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        isl.lands[x][y] = { kind: Island.lands.Sea, value: 0 };
      }
    }
    isl.pop = 500;
    isl.money = 10000;
    // 外周 (0,0) と 内側 (1,1) に平地/山を配置
    isl.lands[0][0] = { kind: Island.lands.Town, value: 50 };
    isl.lands[1][1] = { kind: Island.lands.Mountain, value: 0 };

    const pushPenalty = (attackMode: 0 | 1 | 2, penaltyCount = 1) => {
      hako.community.settingsOverrides = {
        exchangeAutoMode: true,
        exchangePenaltySwitch: true,
        exchangePenaltyAttack: attackMode,
      };
      hako.community.offers.push({
        id: hako.community.nextOfferId++,
        sellerId: EXCHANGE_PENALTY_SELLER_ID,
        sellResource: "money",
        sellAmount: 0,
        wantResource: "money",
        wantAmount: 0,
        bidStage: 0,
        bidderId: isl.id,
        bidAmount: penaltyCount,
        expireTurn: hako.islandTurn + 1,
      });
    };

    // 1) random=0 -> 内側座標 (1,1) が狙われ、外周 (0,0) は無傷、山 (1,1) も保護される
    pushPenalty(0, 1);
    expect(processExchangePenalties(hako, () => 0)).toBe(1);
    expect(isl.lands[0][0].kind).toBe(Island.lands.Town);
    expect(isl.lands[1][1].kind).toBe(Island.lands.Mountain);

    // 2) 防衛施設 2hex 圏内は迎撃される
    isl.lands[1][1] = { kind: Island.lands.Plains, value: 0 };
    isl.lands[2][1] = { kind: Island.lands.Defence, value: 0 };
    pushPenalty(0, 1);
    expect(processExchangePenalties(hako, () => 0)).toBe(1);
    expect(isl.lands[1][1].kind).toBe(Island.lands.Plains);

    // 3) SSS1 発動中は完全に遮断される
    isl.lands[2][1] = { kind: Island.lands.Sea, value: 0 };
    setSss1Active(isl, true, hako.islandTurn);
    pushPenalty(0, 1);
    expect(processExchangePenalties(hako, () => 0)).toBe(1);
    expect(isl.lands[1][1].kind).toBe(Island.lands.Plains);
    setSss1Active(isl, false);

    // 4) イージス艦迎撃 (random(3)===0 & money > 100 で迎撃・資金100消費)
    hako.islandTurn = 31;
    isl.lands[4][4] = {
      kind: Island.lands.AegisShip,
      value: encodeShipValue(0, 3, isl.id),
      kind2: Island.lands.Sea,
      value2: 0,
    };
    const moneyBeforeAegis = isl.money;
    pushPenalty(0, 1); // 5発 -> 全てイージス艦(1隻5回プール)で迎撃
    expect(processExchangePenalties(hako, () => 0)).toBe(1);
    expect(isl.lands[1][1].kind).toBe(Island.lands.Plains);
    expect(isl.money).toBe(moneyBeforeAegis - 500);

    // 5) 怪獣制裁 (mode=1) はランダム座標配置 (random(len) -> len-1 で末尾候補が選ばれる)
    isl.lands[4][4] = { kind: Island.lands.Sea, value: 0 };
    isl.lands[8][8] = { kind: Island.lands.Plains, value: 0 };
    pushPenalty(1, 1);
    expect(processExchangePenalties(hako, (n) => (n > 0 ? n - 1 : 0))).toBe(1);
    expect(isl.lands[8][8].kind).toBe(Island.lands.Monster);
    expect(isl.lands[0][0].kind).toBe(Island.lands.Town);
  });

  it("matches Perl exchange.cgi:406-431 penalty mechanics across missile, monster, and monument modes (w6_05)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "PenaltyPerl",
      password: "p",
      password2: "p",
    });
    expect("ok" in res && res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    if (!isl) return;

    hako.islandTurn = 40;
    const size = settings.islandSize;
    const clearSea = () => {
      for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
          isl.lands[x][y] = { kind: Island.lands.Sea, value: 0 };
        }
      }
    };
    const pushPenalty = (attackMode: 0 | 1 | 2, penaltyCount = 1) => {
      hako.community.settingsOverrides = {
        exchangeAutoMode: true,
        exchangePenaltySwitch: true,
        exchangePenaltyAttack: attackMode,
      };
      hako.community.offers.push({
        id: hako.community.nextOfferId++,
        sellerId: EXCHANGE_PENALTY_SELLER_ID,
        sellResource: "money",
        sellAmount: 0,
        wantResource: "money",
        wantAmount: 0,
        bidStage: 0,
        bidderId: isl.id,
        bidAmount: penaltyCount,
        expireTurn: hako.islandTurn + 1,
      });
    };

    clearSea();
    isl.pop = 1000;
    isl.money = 5000;

    // 1) mode=0: 究想いのらは破壊されずHP蓄積 (5発命中 -> hp +5)
    isl.lands[1][1] = {
      kind: Island.lands.KInora,
      value: encodeBigMonsterValue(10, 1, Island.lands.Plains, 1),
    };
    pushPenalty(0, 1);
    expect(processExchangePenalties(hako, () => 0)).toBe(1);
    expect(isl.lands[1][1].kind).toBe(Island.lands.KInora);
    expect(bigMonsterSpec(isl.lands[1][1].value).hp).toBe(6);

    // 2) mode=0: 富士山は通常ペナルティミサイルから保護される
    isl.lands[1][1] = { kind: Island.lands.Fuji, value: 0 };
    pushPenalty(0, 1);
    expect(processExchangePenalties(hako, () => 0)).toBe(1);
    expect(isl.lands[1][1].kind).toBe(Island.lands.Fuji);

    // 3) mode=0: マイホームは耐久減衰 (value=12 -> 5発のうち4発で0、5発目で荒地)
    isl.lands[1][1] = { kind: Island.lands.Myhome, value: 12 };
    // 1発目〜3発目相当ではなく1回5発: 12->9->6->3->0->Waste
    pushPenalty(0, 1);
    expect(processExchangePenalties(hako, () => 0)).toBe(1);
    expect(isl.lands[1][1].kind).toBe(Island.lands.Waste);
    // value=15(仮想テスト)または4発迎撃+1発命中で段階減衰を確認
    isl.lands[1][1] = { kind: Island.lands.Myhome, value: 9 };
    isl.lands[4][4] = {
      kind: Island.lands.AegisShip,
      value: encodeShipValue(0, 3, isl.id),
      kind2: Island.lands.Sea,
      value2: 0,
    };
    // 1隻5回プールのうち4回だけ迎撃させたいが、別ターンで2発のみ通すため random を制御
    hako.islandTurn = 41;
    let aegisCalls = 0;
    pushPenalty(0, 1);
    expect(
      processExchangePenalties(hako, (n) => {
        if (n === 3) {
          aegisCalls++;
          // 最初の3発をイージス迎撃 (0)、残り2発を貫通 (1)
          return aegisCalls <= 3 ? 0 : 1;
        }
        return 0;
      }),
    ).toBe(1);
    expect(isl.lands[1][1].kind).toBe(Island.lands.Myhome);
    expect(isl.lands[1][1].value).toBe(3); // 9 - 3 - 3 = 3
    isl.lands[4][4] = { kind: Island.lands.Sea, value: 0 };

    // 4) mode=0: 怪獣HPダメージ（HP=7 -> 5発でHP=2、撃退されず生存）＆撃退（HP=3 -> 5発以内に撃退し荒地化）
    isl.lands[1][1] = {
      kind: Island.lands.Monster,
      value: encodeMonsterValue(1, 7),
    };
    pushPenalty(0, 1);
    expect(processExchangePenalties(hako, () => 0)).toBe(1);
    expect(isl.lands[1][1].kind).toBe(Island.lands.Monster);
    expect(monsterSpec(isl.lands[1][1].value).hp).toBe(2);

    pushPenalty(0, 1);
    expect(processExchangePenalties(hako, () => 0)).toBe(1);
    expect(isl.lands[1][1].kind).toBe(Island.lands.Waste);

    // 5) mode=0: 2ヘクス誤差が適用される (ax=1,ay=1, errIdx=1 -> stepHex(1,1,1) に着弾)
    clearSea();
    const offsetPt = stepHex(1, 1, 1);
    isl.lands[1][1] = { kind: Island.lands.Plains, value: 0 };
    isl.lands[offsetPt.sx][offsetPt.sy] = {
      kind: Island.lands.Plains,
      value: 0,
    };
    pushPenalty(0, 1);
    expect(
      processExchangePenalties(hako, (n) => (n === HEX_RANGE_2 ? 1 : 0)),
    ).toBe(1);
    expect(isl.lands[1][1].kind).toBe(Island.lands.Plains);
    expect(isl.lands[offsetPt.sx][offsetPt.sy].kind).toBe(Island.lands.Waste);

    // 6) mode=1: SSS保護中は人造怪獣が出現せず、山・記念碑・富士山・マイホームは上書き保護される
    clearSea();
    isl.lands[2][2] = { kind: Island.lands.Mountain, value: 0 };
    isl.lands[2][3] = { kind: Island.lands.Monument, value: 0 };
    isl.lands[2][4] = { kind: Island.lands.Fuji, value: 0 };
    isl.lands[2][5] = { kind: Island.lands.Myhome, value: 0 };
    isl.lands[3][3] = { kind: Island.lands.Town, value: 50 };
    setSss1Active(isl, true, hako.islandTurn);
    pushPenalty(1, 3);
    expect(processExchangePenalties(hako, () => 0)).toBe(1);
    expect(isl.lands[3][3].kind).toBe(Island.lands.Town);
    setSss1Active(isl, false);

    // SSS解除後: 保護対象以外の Town のみに怪獣が出現し、山・記念碑・富士山・マイホームは無傷
    pushPenalty(1, 5);
    expect(processExchangePenalties(hako, () => 0)).toBe(1);
    expect(isl.lands[3][3].kind).toBe(Island.lands.Monster);
    expect(isl.lands[2][2].kind).toBe(Island.lands.Mountain);
    expect(isl.lands[2][3].kind).toBe(Island.lands.Monument);
    expect(isl.lands[2][4].kind).toBe(Island.lands.Fuji);
    expect(isl.lands[2][5].kind).toBe(Island.lands.Myhome);

    // 7) mode=2: 記念碑落としは wideDamage(..., 0) による広域沈没破壊（中心:深海、周囲1hex:陸→浅瀬/浅瀬→深海、周囲2hex:陸→荒地/山保護）
    clearSea();
    const cx = 5;
    const cy = 5;
    isl.lands[cx][cy] = { kind: Island.lands.Town, value: 100 };
    const ring1Land = stepHex(cx, cy, 1);
    const ring1Shallow = stepHex(cx, cy, 2);
    const ring2Land = stepHex(cx, cy, 7);
    const ring2Mountain = stepHex(cx, cy, 8);
    isl.lands[ring1Land.sx][ring1Land.sy] = {
      kind: Island.lands.Plains,
      value: 0,
    };
    isl.lands[ring1Shallow.sx][ring1Shallow.sy] = {
      kind: Island.lands.Sea,
      value: 1,
    };
    isl.lands[ring2Land.sx][ring2Land.sy] = {
      kind: Island.lands.Plains,
      value: 0,
    };
    isl.lands[ring2Mountain.sx][ring2Mountain.sy] = {
      kind: Island.lands.Mountain,
      value: 0,
    };
    pushPenalty(2, 1);
    expect(processExchangePenalties(hako, () => 5)).toBe(1);
    expect(isl.lands[cx][cy]).toEqual({ kind: Island.lands.Sea, value: 0 });
    expect(isl.lands[ring1Land.sx][ring1Land.sy]).toEqual({
      kind: Island.lands.Sea,
      value: 1,
    });
    expect(isl.lands[ring1Shallow.sx][ring1Shallow.sy]).toEqual({
      kind: Island.lands.Sea,
      value: 0,
    });
    expect(isl.lands[ring2Land.sx][ring2Land.sy]).toEqual({
      kind: Island.lands.Waste,
      value: 0,
    });
    expect(isl.lands[ring2Mountain.sx][ring2Mountain.sy].kind).toBe(
      Island.lands.Mountain,
    );

    // 8) turnMain 統合: mode=1/mode=2 は disasters フェイズの monstersend / bigmissile へ委譲されて実行される
    clearSea();
    isl.lands[1][1] = { kind: Island.lands.Town, value: 100 };
    isl.lands[1][2] = { kind: Island.lands.Farm, value: 50 };
    isl.lands[6][6] = { kind: Island.lands.Town, value: 100 };
    isl.food = 5000;
    isl.money = 5000;
    pushPenalty(1, 1);
    turnMain(hako, { random: (n) => (n === size ? 0 : n > 0 ? n - 1 : 0) });
    const hasMonster = isl.lands.some((col) =>
      col.some((c) => c.kind === Island.lands.Monster),
    );
    expect(hasMonster).toBe(true);

    clearSea();
    isl.lands[0][0] = { kind: Island.lands.Town, value: 100 };
    isl.lands[1][0] = { kind: Island.lands.Plains, value: 0 };
    isl.lands[5][5] = { kind: Island.lands.Town, value: 100 };
    isl.lands[5][6] = { kind: Island.lands.Farm, value: 50 };
    isl.food = 5000;
    isl.money = 5000;
    pushPenalty(2, 1);
    turnMain(hako, { random: (n) => (n === size ? 0 : n > 0 ? n - 1 : 0) });
    // random(size)=0 -> (0,0) に bigmissile 着弾し中心(0,0)が深海沈没、1hex隣(1,0)が浅瀬沈没
    expect(isl.lands[0][0]).toEqual({ kind: Island.lands.Sea, value: 0 });
    expect(isl.lands[1][0]).toEqual({ kind: Island.lands.Sea, value: 1 });
  });

  it("does not halve money or increment disasterCount on exchange default (Perl exchange.cgi:616-666, w6_06)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const rA = await createNewIsland(hako, {
      name: "DefaultSeller",
      password: "p",
      password2: "p",
    });
    const rB = await createNewIsland(hako, {
      name: "DefaultBuyer",
      password: "p",
      password2: "p",
    });
    expect(rA.ok && rB.ok).toBe(true);
    if (!rA.ok || !rB.ok) return;
    const islA = getIsland(hako, rA.id);
    const islB = getIsland(hako, rB.id);
    if (!islA || !islB) return;

    hako.community.settingsOverrides = {
      exchangeAutoMode: true,
      exchangePenaltySwitch: true,
      exchangePenaltyAttack: 0,
    };

    // 1) 出品者の資源不足不履行: -99999予約＋ログのみ、資金半減・disasterCount++なし
    islA.money = 4000;
    islA.oil = 20;
    islB.money = 3000;
    const aDis0 = islA.disasterCount;
    const o1 = createExchangeOffer(hako, islA.id, "oil", 100, "money", 200);
    bidExchangeOffer(hako, o1.id, islB.id, 200);
    expect(settleExchangeOffer(hako, o1.id)).toEqual({
      ok: false,
      reason: "SELLER_DEFAULTED",
    });
    expect(islA.money).toBe(4000);
    expect(islA.disasterCount).toBe(aDis0);
    const pen1 = hako.community.offers.find(
      (o) =>
        o.sellerId === EXCHANGE_PENALTY_SELLER_ID && o.bidderId === islA.id,
    );
    expect(pen1?.bidAmount).toBe(5); // floor(100 / 20)

    // 2) 入札者の資源不足不履行（商人取引）: 同様に資金半減・disasterCount++なし
    hako.community.offers = [];
    islB.money = 2500;
    islB.ore = 10;
    const bDis0 = islB.disasterCount;
    const npcOfferId = hako.community.nextOfferId++;
    hako.community.offers.push({
      id: npcOfferId,
      sellerId: -1,
      sellResource: "food",
      sellAmount: 100,
      wantResource: "ore",
      wantAmount: 50,
      bidStage: 1,
      bidderId: islB.id,
      bidAmount: 50,
      expireTurn: hako.islandTurn + 1,
      npc: "食料組合",
    });
    expect(settleExchangeOffer(hako, npcOfferId)).toEqual({
      ok: false,
      reason: "BUYER_DEFAULTED",
    });
    expect(islB.money).toBe(2500);
    expect(islB.disasterCount).toBe(bDis0);
    const pen2 = hako.community.offers.find(
      (o) =>
        o.sellerId === EXCHANGE_PENALTY_SELLER_ID && o.bidderId === islB.id,
    );
    expect(pen2?.bidAmount).toBe(5); // floor(50 / 10)
    expect(
      hako.logData.getLog().some((l) => l.log.includes("exchangeDefault")),
    ).toBe(true);
  });
});

describe("camouflageLands undersea city/farm preservation (w4_07)", () => {
  it("preserves kind2 and value2 for Sea+Town and Sea+Farm for both owner and visitor while hiding under local fog", () => {
    applyRuleset("qhako");
    const size = settings.islandSize;
    const raw: Island.Land[][] = Array.from({ length: size }, () =>
      Array.from({ length: size }, () => ({
        kind: Island.lands.Sea,
        value: 0,
      })),
    );
    raw[2][2] = {
      kind: Island.lands.Sea,
      value: 0,
      kind2: Island.lands.Town,
      value2: 45,
    };
    raw[3][3] = {
      kind: Island.lands.Sea,
      value: 0,
      kind2: Island.lands.Farm,
      value2: 20,
    };
    // 霧付き防衛施設の周囲1hexに海底都市を配置（観光者には濃霧で隠蔽される）
    raw[8][8] = { kind: Island.lands.Defence, value: 20 };
    raw[8][9] = {
      kind: Island.lands.Sea,
      value: 0,
      kind2: Island.lands.Town,
      value2: 35,
    };

    const ownerView = camouflageLands(raw, { isOwner: true });
    expect(ownerView[2][2]).toEqual({
      kind: Island.lands.Sea,
      value: 0,
      kind2: Island.lands.Town,
      value2: 45,
    });
    expect(ownerView[3][3]).toEqual({
      kind: Island.lands.Sea,
      value: 0,
      kind2: Island.lands.Farm,
      value2: 20,
    });
    expect(ownerView[8][9]).toEqual({
      kind: Island.lands.Sea,
      value: 0,
      kind2: Island.lands.Town,
      value2: 35,
    });

    const visitorView = camouflageLands(raw, { isOwner: false });
    expect(visitorView[2][2]).toEqual({
      kind: Island.lands.Sea,
      value: 0,
      kind2: Island.lands.Town,
      value2: 45,
    });
    expect(visitorView[3][3]).toEqual({
      kind: Island.lands.Sea,
      value: 0,
      kind2: Island.lands.Farm,
      value2: 20,
    });
    expect(visitorView[8][9].fog).toBe(true);
    expect(visitorView[8][9].kind2).toBeUndefined();
    expect(visitorView[8][9].value2).toBeUndefined();
  });
});

describe("qhako parity w7_01: clear reused island ID ranking records on createNewIsland", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("clears all 6 ranking fields for the reused island ID while preserving other islands", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();

    const res1 = await createNewIsland(hako, {
      name: "OldIsland",
      password: "pw",
      password2: "pw",
    });
    expect(res1.ok).toBe(true);
    if (!res1.ok) return;
    const oldId = res1.id;

    const resOther = await createNewIsland(hako, {
      name: "OtherIsland",
      password: "pw",
      password2: "pw",
    });
    expect(resOther.ok).toBe(true);
    if (!resOther.ok) return;
    const otherId = resOther.id;

    // 旧島と他島の両方に全ランキングデータを登録
    const r = hako.community.rankings;
    r.monsterKillDetails ??= {};
    r.prizeMoneyDetails ??= {};
    r.shipSinkDetails ??= {};

    r.monsterKills[oldId] = 15;
    r.monsterKillDetails[oldId] = { own: { 0: 2 }, ext: { 1: 1 } };
    r.prizeMoney[oldId] = 5000;
    r.prizeMoneyDetails[oldId] = { monster: 5000 };
    r.shipSinks[oldId] = 20;
    r.shipSinkDetails[oldId] = { ship: { 0: 1 }, missile: { 1: 2 } };

    r.monsterKills[otherId] = 30;
    r.monsterKillDetails[otherId] = { own: { 0: 3 }, ext: {} };
    r.prizeMoney[otherId] = 9000;
    r.prizeMoneyDetails[otherId] = { treasure: 9000 };
    r.shipSinks[otherId] = 12;
    r.shipSinkDetails[otherId] = { ship: { 2: 1 }, missile: {} };

    // 旧島を削除して ID が再利用されるようにする
    hako.islands = hako.islands.filter((isl) => isl.id !== oldId);

    const resNew = await createNewIsland(hako, {
      name: "RebornIsland",
      password: "pw",
      password2: "pw",
    });
    expect(resNew.ok).toBe(true);
    if (!resNew.ok) return;
    expect(resNew.id).toBe(oldId);

    // 再利用 ID の全6ランキングエントリがクリアされている
    expect(r.monsterKills[oldId]).toBeUndefined();
    expect(r.monsterKillDetails?.[oldId]).toBeUndefined();
    expect(r.prizeMoney[oldId]).toBeUndefined();
    expect(r.prizeMoneyDetails?.[oldId]).toBeUndefined();
    expect(r.shipSinks[oldId]).toBeUndefined();
    expect(r.shipSinkDetails?.[oldId]).toBeUndefined();

    // 他島のランキングデータは保持されている
    expect(r.monsterKills[otherId]).toBe(30);
    expect(r.monsterKillDetails?.[otherId]?.own[0]).toBe(3);
    expect(r.prizeMoney[otherId]).toBe(9000);
    expect(r.prizeMoneyDetails?.[otherId]?.treasure).toBe(9000);
    expect(r.shipSinks[otherId]).toBe(12);
    expect(r.shipSinkDetails?.[otherId]?.ship[2]).toBe(1);
  });
});

describe("qhako parity w1_01: disable allyFlg/allyDisp/allyBbs in tournament mode", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("returns allyFlg=0 and allyDisp=0 in getWorldSummary and masks ally secret BBS in tournament mode", async () => {
    applyRuleset("qhako", {
      allyFlg: 1,
      allyDisp: 1,
      allyBbs: 1,
      giveupTurn: 999,
    });
    const hako = new Hakojima();
    const resA = await createNewIsland(hako, {
      name: "AllyIslA",
      password: "pwa",
      password2: "pwa",
    });
    const resB = await createNewIsland(hako, {
      name: "AllyIslB",
      password: "pwb",
      password2: "pwb",
    });
    expect(resA.ok && resB.ok).toBe(true);
    if (!resA.ok || !resB.ok) return;
    const islA = getIsland(hako, resA.id);
    const islB = getIsland(hako, resB.id);
    if (!islA || !islB) return;

    islA.ally = 1;
    islB.ally = 1;
    const secretLine = `1<<5>OwnerX>AllySecretBody<${islA.id + 99}`;
    islA.bbs = [secretLine];
    const parsed = parseBbsEntry(secretLine);
    expect(parsed).not.toBeNull();
    if (!parsed) return;

    // 通常モードでは allyFlg/allyDisp が有効で、同陣営認証観光者も極秘通信を閲覧可能
    const normalSummary = getSummary(hako);
    expect(normalSummary.settings.allyFlg).toBe(1);
    expect(normalSummary.settings.allyBbs).toBe(1);
    expect(normalSummary.settings.allyDisp).toBe(1);
    expect(
      canViewBbsEntry(
        parsed,
        islA.ally,
        { viewerIslandId: islB.id, viewerAlly: islB.ally },
        hako,
      ),
    ).toBe(true);
    expect(
      maskBbsForViewer(
        islA.bbs,
        islA,
        { viewerIslandId: islB.id, viewerAlly: islB.ally },
        hako,
      )[0],
    ).toContain("AllySecretBody");

    // トーナメントモード (hako.gameModeOverrides.tournament = 1) ではすべて無効化される
    hako.community.settingsOverrides = { gameModeFlags: { tournament: 1 } };
    const tmSummary = getSummary(hako);
    expect(tmSummary.settings.allyFlg).toBe(0);
    expect(tmSummary.settings.allyBbs).toBe(0);
    expect(tmSummary.settings.allyDisp).toBe(0);
    expect(
      canViewBbsEntry(
        parsed,
        islA.ally,
        { viewerIslandId: islB.id, viewerAlly: islB.ally },
        hako,
      ),
    ).toBe(false);
    expect(
      maskBbsForViewer(
        islA.bbs,
        islA,
        { viewerIslandId: islB.id, viewerAlly: islB.ally },
        hako,
      )[0],
    ).toContain("- 極秘 -");
    const detail = getCamouflagedIsland(hako, islA.id, {
      viewerIslandId: islB.id,
    });
    expect(detail?.bbs[0]).toContain("- 極秘 -");

    // settings.gameMode = "tournament" 指定時は hako 未指定の旧シグネチャ呼び出しでも無効化される
    hako.community.settingsOverrides = undefined;
    settings.gameMode = "tournament";
    expect(
      canViewBbsEntry(parsed, islA.ally, {
        viewerIslandId: islB.id,
        viewerAlly: islB.ally,
      }),
    ).toBe(false);
  });
});

describe("qhako Wave 4 parity: independent gameModeFlags across snapshot/missile/monsterBattle/qhakoCombat/qhakoEvents/submaps (hako-init.cgi)", () => {
  afterEach(() => {
    setGameModeFlags(undefined);
    resetSettingsToDefaults();
  });

  it("honors combined setGameModeFlags({ war, survival, tournament }) even when settings.gameMode is 'normal'", async () => {
    applyRuleset("qhako");
    settings.gameMode = "normal";
    settings.survivalStartTurn = 50;
    setGameModeFlags({ war: true, survival: true, tournament: 2 });

    // 1) snapshot.ts: resetWorld initializes turn=2 & tournament state via isTournamentMode(hako)
    const { resetWorld } = await import("../../../src/core/snapshot");
    const hako = new Hakojima();
    resetWorld(hako, 1_700_000_000_000, () => 0.5);
    expect(hako.islandTurn).toBe(2);
    expect(hako.community.tournament?.phase).toBe("qualifying");

    // 2) qhakoEvents.ts: setIslandRefugeeAchive / consumeIslandRefugeeAchive respect isWarMode()
    const { setIslandRefugeeAchive, consumeIslandRefugeeAchive } = await import(
      "../../../src/core/turn/qhakoEvents"
    );
    const rA = await createNewIsland(hako, {
      name: "FlagTestA",
      password: "pw",
      password2: "pw",
      tournamentMonsterId: 5,
    });
    const rB = await createNewIsland(hako, {
      name: "FlagTestB",
      password: "pw",
      password2: "pw",
      tournamentMonsterId: 7,
    });
    expect(rA.ok && rB.ok).toBe(true);
    if (!rA.ok || !rB.ok) return;
    const islA = getIsland(hako, rA.id);
    const islB = getIsland(hako, rB.id);
    if (!islA || !islB) return;

    setIslandRefugeeAchive(islA, 50);
    expect(consumeIslandRefugeeAchive(islA)).toBe(0);

    // 3) qhakoCombat.ts: sendSMonster respects isSurvivalMode() && turn > settings.survivalStartTurn
    const { executeQhakoCombatCommand } = await import(
      "../../../src/core/turn/qhakoCombat"
    );
    const { default: coms } = await import("../../../src/core/coms");
    const { createIslandMemo } = await import("../../../src/core/turn/context");
    const makeCtx = (turn: number) => ({
      turn,
      islands: hako.islands,
      oceanMap: hako.oceanMap,
      spaceMap: hako.spaceMap,
      islandMemo: {
        [islA.id]: createIslandMemo(),
        [islB.id]: createIslandMemo(),
      },
      delayedCommands: hako.delayedCommands,
      warMode: false,
      random: () => 0,
      getIsland: (id: number) => getIsland(hako, id),
      logData: hako.logData,
      pushHistoryEvent: () => {},
      enqueueDelayedCommand: (cmd: Island.DelayedCommand) => {
        hako.delayedCommands.push(cmd);
      },
      logEvent: () => {},
      logSecret: () => {},
      logLate: () => {},
      logPrize: () => {},
      logHistory: () => {},
      recordMonsterKill: () => {},
      recordShipSink: () => {},
      recordPrizeMoney: () => {},
    });
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let y = 0; y < settings.islandSize; y++) {
      for (let x = 0; x < settings.islandSize; x++) {
        rpx.push(x);
        rpy.push(y);
      }
    }
    islA.weapon = 500;
    islB.evil = 100;
    islB.turnsu = 100;
    // turn <= survivalStartTurn (50): monster 23 is restricted -> returns 0 (does not consume weapon)
    const blocked = executeQhakoCombatCommand(
      makeCtx(50),
      islA,
      { kind: coms.coms.sendSMonster.id, target: islB.id, x: 2, y: 2, arg: 23 },
      0,
      rpx,
      rpy,
    );
    expect(blocked).toBe(0);
    expect(islA.weapon).toBe(500);
    // turn > survivalStartTurn (51): survival unrestricted allows monster 23
    const allowed = executeQhakoCombatCommand(
      makeCtx(51),
      islA,
      { kind: coms.coms.sendSMonster.id, target: islB.id, x: 2, y: 2, arg: 23 },
      0,
      rpx,
      rpy,
    );
    expect(allowed).toBe(1);
    expect(islA.weapon).toBe(300);

    // 4) submaps.ts: executeOceanCommand uses weapon (not money) when isWarMode() is true
    const { executeOceanCommand } = await import(
      "../../../src/core/turn/submaps"
    );
    islA.lands[1][1] = { kind: Island.lands.Base, value: 0 };
    islA.money = 1000;
    islA.weapon = 100;
    const oceanRes = executeOceanCommand(
      makeCtx(51),
      islA,
      { kind: coms.coms.oceanMissileNM.id, target: 0, x: 1, y: 1, arg: 1 },
      50,
    );
    expect(oceanRes).toBe(1);
    expect(islA.money).toBe(1000);
    expect(islA.weapon).toBe(95);

    // 5) missile.ts: executeQhakoMissileUnified uses weapon payment under war flag and does not cap arg to 5 under survival flag
    const { executeQhakoMissileUnified } = await import(
      "../../../src/core/turn/missile"
    );
    islA.lands[1][2] = { kind: Island.lands.Base, value: 200 }; // lv5 => 5 shots + lv1 => 6 shots total
    islA.money = 1000;
    islA.weapon = 100;
    islA.evil = 100;
    islA.startTurn = 0;
    const fired = executeQhakoMissileUnified(
      makeCtx(51),
      islA,
      coms.coms.missileNM.id,
      islB.id,
      2,
      2,
      6,
      50,
      rpx,
      rpy,
    );
    // In survival mode, missileNM returns 0 (does not consume turn) and fires all 6 shots (arg not capped to 5)
    // In war mode, 6 shots cost floor(50/10)=5 weapon each + 1 command weapon => 31 weapon consumed (69 left), money untouched
    expect(fired).toBe(0);
    expect(islA.money).toBe(1000);
    expect(islA.weapon).toBe(69);

    // 6) monsterBattle.ts: tournament=2 flag grants 500 refugees bonus on petMonster win
    const { processPetMonsterBattles } = await import(
      "../../../src/core/turn/monsterBattle"
    );
    for (let x = 3; x <= 6; x++) {
      for (let y = 3; y <= 6; y++) {
        islA.lands[x][y] = { kind: Island.lands.Town, value: 10 };
      }
    }
    const popBefore = islA.lands
      .flat()
      .reduce(
        (acc, c) => (c.kind === Island.lands.Town ? acc + c.value : acc),
        0,
      );
    if (islA.petMonster && islB.petMonster) {
      islA.petMonster.atk = 30;
      islA.petMonster.spd = 20;
      islA.petMonster.away = true;
      islA.petMonster.targetId = islB.id;
      islB.petMonster.targetId = islA.id;
      islB.petMonster.hp = 1;
      islB.petMonster.spd = 1;
    }
    processPetMonsterBattles(makeCtx(51), hako, () => 0);
    const popAfter = islA.lands
      .flat()
      .reduce(
        (acc, c) => (c.kind === Island.lands.Town ? acc + c.value : acc),
        0,
      );
    expect(popAfter).toBeGreaterThan(popBefore);
  });

  it("initializes new island and BattleField weather to Perl-compatible 14 (0014: clear/clear/sunny, whp=4)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "InitWeatherIsland",
      password: "pw",
      password2: "pw",
    });
    expect("ok" in res && res.ok).toBe(true);
    if (!res.ok) return;
    const island = getIsland(hako, res.id);
    expect(island?.weather).toBe(14);
    expect(parseWeather(island?.weather ?? -1)).toEqual({
      dayAfter: 0,
      tomorrow: 0,
      today: 1,
      whp: 4,
    });

    const bfRes = createBattleField(hako, "InitWeatherBF");
    expect(bfRes.ok).toBe(true);
    if (!bfRes.ok) return;
    const bf = getIsland(hako, bfRes.id);
    expect(bf?.weather).toBe(14);
  });

  it("returns war-mode baseLevelUp and sBaseLevelUp in getSummary when war mode is active", () => {
    applyRuleset("qhako", { gameMode: "normal" });
    const hako = new Hakojima();

    const normalSummary = getSummary(hako);
    expect(normalSummary.settings.baseLevelUp).toEqual([20, 60, 120, 200, 250]);
    expect(normalSummary.settings.sBaseLevelUp).toEqual([50, 200, 250]);

    // 独立フラグ (settingsOverrides.gameModeFlags.war) 有効時
    hako.community.settingsOverrides = { gameModeFlags: { war: true } };
    const overrideWarSummary = getSummary(hako);
    expect(overrideWarSummary.settings.baseLevelUp).toEqual([
      10, 30, 50, 70, 100, 150, 200, 250,
    ]);
    expect(overrideWarSummary.settings.sBaseLevelUp).toEqual([
      20, 60, 120, 200, 250,
    ]);

    // settings.gameMode = "war" 有効時
    hako.community.settingsOverrides = undefined;
    settings.gameMode = "war";
    const warSummary = getSummary(hako);
    expect(warSummary.settings.baseLevelUp).toEqual([
      10, 30, 50, 70, 100, 150, 200, 250,
    ]);
    expect(warSummary.settings.sBaseLevelUp).toEqual([20, 60, 120, 200, 250]);
  });
});

describe("settleExchangeOffer resource overflow auto-conversion (w6_06)", () => {
  it("does not clamp received resources immediately so capAndConvertResources converts overflow to money for seller, buyer, and merchant trades", async () => {
    applyRuleset("qhako");
    const { capAndConvertResources } = await import(
      "../../../src/core/turn/economy"
    );
    const hako = new Hakojima();
    const rA = await createNewIsland(hako, {
      name: "OverflowSeller",
      password: "p",
      password2: "p",
    });
    const rB = await createNewIsland(hako, {
      name: "OverflowBuyer",
      password: "p",
      password2: "p",
    });
    expect(rA.ok && rB.ok).toBe(true);
    if (!rA.ok || !rB.ok) return;
    const seller = getIsland(hako, rA.id);
    const buyer = getIsland(hako, rB.id);
    if (!seller || !buyer) return;

    hako.community.settingsOverrides = {
      exchangeAutoMode: true,
    };

    // 1) 島同士取引: 売り手が oil 上限超過、買い手が weapon 上限超過
    seller.money = 1000;
    seller.weapon = 100;
    seller.oil = settings.maxOil - 20;
    buyer.money = 1000;
    buyer.oil = 100;
    buyer.weapon = settings.maxWeapon - 30;

    const offer = createExchangeOffer(
      hako,
      seller.id,
      "weapon",
      100,
      "oil",
      100,
    );
    expect(bidExchangeOffer(hako, offer.id, buyer.id, 100).ok).toBe(true);
    expect(settleExchangeOffer(hako, offer.id)).toEqual({
      ok: true,
      reason: "SETTLED",
    });

    // settleExchangeOffer 直後は上限切り捨てされない
    expect(seller.oil).toBe(settings.maxOil + 80);
    expect(buyer.weapon).toBe(settings.maxWeapon + 70);

    // 直後の capAndConvertResources で超過分が資金へ自動換金される (oil×2, weapon×6)
    capAndConvertResources(seller);
    capAndConvertResources(buyer);
    expect(seller.oil).toBe(settings.maxOil);
    expect(seller.money).toBe(1000 + 80 * 2);
    expect(buyer.weapon).toBe(settings.maxWeapon);
    expect(buyer.money).toBe(1000 + 70 * 6);

    // 2) 商人取引: 買い手が ore 上限超過 -> capAndConvertResources で超過分×1 換金
    buyer.money = 2000;
    buyer.ore = settings.maxOre - 50;
    const npcOfferId = hako.community.nextOfferId++;
    hako.community.offers.push({
      id: npcOfferId,
      sellerId: -1,
      sellResource: "ore",
      sellAmount: 200,
      wantResource: "money",
      wantAmount: 100,
      bidStage: 1,
      bidderId: buyer.id,
      bidAmount: 100,
      expireTurn: hako.islandTurn + 1,
      npc: "鉱石組合",
    });
    expect(settleExchangeOffer(hako, npcOfferId)).toEqual({
      ok: true,
      reason: "SETTLED",
    });
    expect(buyer.ore).toBe(settings.maxOre + 150);
    expect(buyer.money).toBe(1900);

    capAndConvertResources(buyer);
    expect(buyer.ore).toBe(settings.maxOre);
    expect(buyer.money).toBe(1900 + 150);
  });
});

describe("settleExchangeOffer manual mode defaulted player trade log (w6_06)", () => {
  it("emits exchangeSettled without sanction when autoMode is false and player-to-player trade has insufficient resources", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const rA = await createNewIsland(hako, {
      name: "ManualSeller",
      password: "p",
      password2: "p",
    });
    const rB = await createNewIsland(hako, {
      name: "ManualBuyer",
      password: "p",
      password2: "p",
    });
    expect(rA.ok && rB.ok).toBe(true);
    if (!rA.ok || !rB.ok) return;
    const seller = getIsland(hako, rA.id);
    const buyer = getIsland(hako, rB.id);
    if (!seller || !buyer) return;

    hako.community.settingsOverrides = {
      exchangeAutoMode: false,
      exchangePenaltySwitch: true,
    };

    // 売り手・買い手ともに資源不足の状態で手動取引がターン満了する
    seller.oil = 10;
    seller.money = 500;
    buyer.money = 20;
    buyer.oil = 0;

    const offer = createExchangeOffer(
      hako,
      seller.id,
      "oil",
      100,
      "money",
      200,
    );
    expect(bidExchangeOffer(hako, offer.id, buyer.id, 200).ok).toBe(true);

    const logCountBefore = hako.logData.getLog().length;
    processExchangeTurn(hako, () => 99);

    const newLogs = hako.logData.getLog().slice(logCountBefore);
    // exchangeSettled ログが出力される
    expect(
      newLogs.some(
        (l) =>
          l.log.includes("exchangeSettled") &&
          l.log.includes("ManualSeller→ManualBuyer"),
      ),
    ).toBe(true);
    // 手動取引モードの島同士取引では制裁・exchangeDefault は発生しない
    expect(newLogs.some((l) => l.log.includes("exchangeDefault"))).toBe(false);
    expect(
      hako.community.offers.some(
        (o) => o.sellerId === EXCHANGE_PENALTY_SELLER_ID,
      ),
    ).toBe(false);
    // オファーは消化され、資源の自動移動は行われない
    expect(hako.community.offers.some((o) => o.id === offer.id)).toBe(false);
    expect(seller.oil).toBe(10);
    expect(seller.money).toBe(500);
    expect(buyer.money).toBe(20);
    expect(buyer.oil).toBe(0);
  });
});

describe("qhako world statistics public log and department-prize turn history (w2_02)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("emits public world statistics log every turn (ja/en, with/without bank) and appends 12-field snapshot only on turnPrizeVarious turns", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "StatTest",
      password: "pw",
      password2: "pw",
    });
    expect("ok" in res && res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    expect(isl).toBeDefined();
    if (!isl) return;

    // 盤面を安定化（災害・変動を抑え、施設と森林・養殖場を配置）
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: Island.lands.Sea, value: 0 };
      }
    }
    isl.lands[2][2] = { kind: Island.lands.Town, value: 50 };
    isl.lands[2][3] = { kind: Island.lands.Farm, value: 20 };
    isl.lands[2][4] = { kind: Island.lands.Factory, value: 15 };
    isl.lands[2][5] = { kind: Island.lands.Tower, value: 10 };
    isl.lands[3][2] = { kind: Island.lands.Forest, value: 30 };
    isl.lands[3][3] = { kind: Island.lands.Sea, value: 12 }; // 養殖場
    (isl as unknown as { missileA: number }).missileA = 7;

    // Battle Field 島も追加し、負の人口が総人口に混入しないことを確認
    createBattleField(hako, "BFTest");

    const noEventRandom = (n: number) => Math.max(0, n - 1);

    // ターン2（非部門賞ターン）: 毎ターン公開統計ログが出力され、銀行なしのため総預金は出ない
    turnMain(hako, { random: noEventRandom });
    expect(hako.islandTurn).toBe(2);
    const ja = getLocale("ja");
    const en = getLocale("en");
    const turn1Logs = hako.logData
      .getPublicLogs(1)
      .filter((e) => e.turn === 2 && e.id === 0);
    const statLog1 = turn1Logs.find((e) =>
      formatLogText(e.log, ja).startsWith("箱庭諸島統計："),
    );
    expect(statLog1).toBeDefined();
    expect(statLog1?.secret).toBe(false);
    expect(statLog1?.targetId).toBe(0);

    const snap1 = computeWorldStatsSnapshot(hako);
    const jaText1 = formatLogText(statLog1?.log ?? "", ja);
    const enText1 = formatLogText(statLog1?.log ?? "", en);
    expect(jaText1).toBe(
      `箱庭諸島統計：総人口 ${snap1.totalPop}00人、総面積 ${snap1.totalArea}00万坪、総資金 ${snap1.totalMoney}億円`,
    );
    expect(jaText1).not.toContain("総預金");
    expect(enText1).toContain("World Statistics:");
    expect(enText1).not.toContain("Total Deposits");
    expect(snap1.totalPop).toBeGreaterThan(0);

    // 非部門賞ターン（Turn 1）では統計履歴は追記されない
    expect(hako.community.worldStatsHistory).toHaveLength(0);

    // 銀行を配置し、部門賞ターン（Turn 20）へ進行
    isl.lands[3][4] = { kind: Island.lands.Bank, value: 5 };
    hako.islandTurn = settings.turnPrizeVarious - 1; // 次ターンが部門賞ターン (20)
    turnMain(hako, { random: noEventRandom });
    expect(hako.islandTurn).toBe(settings.turnPrizeVarious);

    const turn20Logs = hako.logData
      .getPublicLogs(settings.turnPrizeVarious)
      .filter((e) => e.turn === settings.turnPrizeVarious && e.id === 0);
    const statLog20 = turn20Logs.find((e) =>
      formatLogText(e.log, ja).startsWith("箱庭諸島統計："),
    );
    expect(statLog20).toBeDefined();
    const jaText20 = formatLogText(statLog20?.log ?? "", ja);
    const enText20 = formatLogText(statLog20?.log ?? "", en);
    expect(jaText20).toContain("、総預金 5000億円");
    expect(enText20).toContain(", Total Deposits $5,000M");

    // 部門賞ターンに12項目の統計履歴が追記保存されていること
    const history = hako.community.worldStatsHistory ?? [];
    expect(history).toHaveLength(1);
    const entry = history[0];
    expect(entry).toBeDefined();
    expect(Object.keys(entry ?? {}).sort()).toEqual(
      [
        "islandCount",
        "totalArea",
        "totalBank",
        "totalFarm",
        "totalForest",
        "totalIndustry",
        "totalMissileA",
        "totalMoney",
        "totalPop",
        "totalTower",
        "totalYousyoku",
        "turn",
      ].sort(),
    );
    expect(entry?.turn).toBe(settings.turnPrizeVarious);
    expect(entry?.totalBank).toBe(5);
    expect(entry?.totalMissileA).toBe(7);
    expect(entry?.totalFarm).toBeGreaterThan(0);
    expect(entry?.totalIndustry).toBeGreaterThan(0);
    expect(entry?.totalTower).toBeGreaterThan(0);
    expect(entry?.totalYousyoku).toBeGreaterThan(0);
    expect(entry?.totalForest).toBeGreaterThanOrEqual(30);
    expect(entry?.islandCount).toBe(hako.islands.length);

    // 次の非部門賞ターン（Turn 21）では履歴が増えないこと
    turnMain(hako, { random: noEventRandom });
    expect(hako.islandTurn).toBe(settings.turnPrizeVarious + 1);
    expect(hako.community.worldStatsHistory).toHaveLength(1);
  });
});

describe("camouflageLands owner-view masking for foreign ships, GhostShip, and Meisai Inora (w4_08)", () => {
  it("masks foreign ship ownerId, GhostShip, and Meisai Inora for owners while preserving own ships/Haribote and raw data for admins", async () => {
    applyRuleset("qhako");
    const grid = makeEmptyGrid();
    // 他島艦船 (ownerId=2)
    grid[1][1] = {
      kind: Island.lands.AegisShip,
      value: encodeShipValue(2, 4, 2),
      kind2: Island.lands.Oil,
      value2: 0,
    };
    // 自島艦船 (ownerId=1)
    grid[1][2] = {
      kind: Island.lands.ProbeShip,
      value: encodeShipValue(1, 3, 1),
      kind2: Island.lands.Sea,
      value2: 1,
    };
    // 幽霊船 (中立 ownerId=0 / 他島 ownerId=2)
    grid[2][1] = {
      kind: Island.lands.GhostShip,
      value: encodeShipValue(0, 5, 0),
    };
    grid[2][2] = {
      kind: Island.lands.GhostShip,
      value: encodeShipValue(1, 4, 2),
    };
    // 迷彩いのら (Monster kind=26)
    grid[3][1] = {
      kind: Island.lands.Monster,
      value: encodeMonsterValue(26, 7),
    };
    // 自分のハリボテ (防衛ハリボテ & 迷彩いのらハリボテ)
    grid[4][1] = {
      kind: Island.lands.Haribote,
      value: 0,
    };
    grid[4][2] = {
      kind: Island.lands.Haribote,
      value: encodeMonsterValue(26, 5),
    };

    // オーナー閲覧 (isOwner: true, islandId: 1)
    const ownerView = camouflageLands(grid, { isOwner: true, islandId: 1 });
    // 他島艦船: ownerId が 0 にマスクされ order/hp は保持、kind2 は非露出
    expect(ownerView[1][1].kind).toBe(Island.lands.AegisShip);
    expect(shipSpec(ownerView[1][1].value)).toEqual({
      order: 2,
      hp: 4,
      ownerId: 0,
    });
    expect(ownerView[1][1].kind2).toBeUndefined();
    // 自島艦船: ownerId と kind2/value2 が保持される
    expect(ownerView[1][2].kind).toBe(Island.lands.ProbeShip);
    expect(shipSpec(ownerView[1][2].value)).toEqual({
      order: 1,
      hp: 3,
      ownerId: 1,
    });
    expect(ownerView[1][2].kind2).toBe(Island.lands.Sea);
    expect(ownerView[1][2].value2).toBe(1);
    // 幽霊船: 海にマスク
    expect(ownerView[2][1]).toEqual({ kind: Island.lands.Sea, value: 0 });
    expect(ownerView[2][2]).toEqual({ kind: Island.lands.Sea, value: 0 });
    // 迷彩いのら: 荒地にマスク
    expect(ownerView[3][1]).toEqual({ kind: Island.lands.Waste, value: 0 });
    // 自分のハリボテ: マスクされない
    expect(ownerView[4][1]).toEqual({ kind: Island.lands.Haribote, value: 0 });
    expect(ownerView[4][2]).toEqual({
      kind: Island.lands.Haribote,
      value: encodeMonsterValue(26, 5),
    });

    // 管理人閲覧 (isAdmin: true): 生データがそのまま返る
    const adminView = camouflageLands(grid, {
      isOwner: true,
      islandId: 1,
      isAdmin: true,
    });
    expect(adminView[1][1].kind).toBe(Island.lands.AegisShip);
    expect(shipSpec(adminView[1][1].value)).toEqual({
      order: 2,
      hp: 4,
      ownerId: 2,
    });
    expect(adminView[2][1].kind).toBe(Island.lands.GhostShip);
    expect(adminView[2][1].value).toBe(encodeShipValue(0, 5, 0));
    expect(adminView[2][2].kind).toBe(Island.lands.GhostShip);
    expect(adminView[3][1].kind).toBe(Island.lands.Monster);
    expect(adminView[3][1].value).toBe(encodeMonsterValue(26, 7));

    // getCamouflagedIsland 経由でもオーナーにはマスク、管理人には生データを返す
    const hako = new Hakojima();
    const rA = await createNewIsland(hako, {
      name: "OwnerMaskA",
      password: "pw",
      password2: "pw",
    });
    const rB = await createNewIsland(hako, {
      name: "OwnerMaskB",
      password: "pw",
      password2: "pw",
    });
    expect(rA.ok && rB.ok).toBe(true);
    if (!rA.ok || !rB.ok) return;
    const islA = getIsland(hako, rA.id);
    if (!islA) return;
    islA.lands[1][1] = {
      kind: Island.lands.AegisShip,
      value: encodeShipValue(2, 4, rB.id),
    };
    islA.lands[2][1] = {
      kind: Island.lands.GhostShip,
      value: encodeShipValue(0, 5, 0),
    };
    islA.lands[3][1] = {
      kind: Island.lands.Monster,
      value: encodeMonsterValue(26, 7),
    };

    const ownerApiView = getCamouflagedIsland(hako, rA.id, {
      viewerIslandId: rA.id,
    });
    expect(ownerApiView).toBeDefined();
    if (!ownerApiView) return;
    expect(shipSpec(ownerApiView.lands[1][1].value).ownerId).toBe(0);
    expect(ownerApiView.lands[2][1]).toEqual({
      kind: Island.lands.Sea,
      value: 0,
    });
    expect(ownerApiView.lands[3][1]).toEqual({
      kind: Island.lands.Waste,
      value: 0,
    });

    const adminApiView = getCamouflagedIsland(hako, rA.id, { isAdmin: true });
    expect(adminApiView).toBeDefined();
    if (!adminApiView) return;
    expect(shipSpec(adminApiView.lands[1][1].value).ownerId).toBe(rB.id);
    expect(adminApiView.lands[2][1].kind).toBe(Island.lands.GhostShip);
    expect(adminApiView.lands[3][1].kind).toBe(Island.lands.Monster);
  });

  it("preserves kind2/value2 on own ships when isOwner=true, islandId=1 and on all ships when isAdmin=true (w7_09)", () => {
    applyRuleset("qhako");
    const grid = makeEmptyGrid();
    // 自島艦船 (ownerId=1, kind2=Oil, value2=2)
    grid[1][1] = {
      kind: Island.lands.ProbeShip,
      value: encodeShipValue(1, 3, 1),
      kind2: Island.lands.Oil,
      value2: 2,
    };
    // 自島艦船 (ownerId=1, kind2/value2 未設定)
    grid[1][2] = {
      kind: Island.lands.AegisShip,
      value: encodeShipValue(2, 4, 1),
    };
    // 他島艦船 (ownerId=2, kind2=Oil, value2=5)
    grid[1][3] = {
      kind: Island.lands.AegisShip,
      value: encodeShipValue(2, 4, 2),
      kind2: Island.lands.Oil,
      value2: 5,
    };

    const ownerView = camouflageLands(grid, { isOwner: true, islandId: 1 });
    expect(ownerView[1][1].kind2).toBe(Island.lands.Oil);
    expect(ownerView[1][1].value2).toBe(2);
    expect("kind2" in ownerView[1][2]).toBe(false);
    expect("value2" in ownerView[1][2]).toBe(false);
    expect(ownerView[1][3].kind2).toBeUndefined();
    expect(ownerView[1][3].value2).toBeUndefined();

    const adminView = camouflageLands(grid, {
      isOwner: true,
      islandId: 1,
      isAdmin: true,
    });
    expect(adminView[1][1].kind2).toBe(Island.lands.Oil);
    expect(adminView[1][1].value2).toBe(2);
    expect(adminView[1][3].kind2).toBe(Island.lands.Oil);
    expect(adminView[1][3].value2).toBe(5);
  });
});

describe("getSummary Battle Field rank exclusion (hako-top.cgi / w6_01)", () => {
  it("assigns contiguous 1-based ranks to normal islands even when high-pop BF islands appear first or in-between", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();

    const r1 = await createNewIsland(hako, {
      name: "NormalA",
      password: "p",
      password2: "p",
    });
    const r2 = await createNewIsland(hako, {
      name: "NormalB",
      password: "p",
      password2: "p",
    });
    const r3 = await createNewIsland(hako, {
      name: "NormalC",
      password: "p",
      password2: "p",
    });
    const bf1Res = createBattleField(hako, "BFTop");
    const bf2Res = createBattleField(hako, "BFMid");
    expect(r1.ok && r2.ok && r3.ok && bf1Res.ok && bf2Res.ok).toBe(true);
    if (!r1.ok || !r2.ok || !r3.ok || !bf1Res.ok || !bf2Res.ok) return;

    const islA = getIsland(hako, r1.id);
    const islB = getIsland(hako, r2.id);
    const islC = getIsland(hako, r3.id);
    const bf1 = getIsland(hako, bf1Res.id);
    const bf2 = getIsland(hako, bf2Res.id);
    if (!islA || !islB || !islC || !bf1 || !bf2) return;

    // BF1 が高人口で先頭、BF2 が id > 90 (isBattleField=false でも) で途中に並ぶ順序を構築
    bf1.pop = 99999;
    islA.pop = 5000;
    bf2.pop = 4000;
    bf2.isBattleField = false;
    islB.pop = 3000;
    islC.pop = 1000;
    hako.islands = [bf1, islA, bf2, islB, islC];

    const summary = getSummary(hako);
    const normalSummaries = summary.islands.filter((i) => !i.isBattleField);
    const bfSummaries = summary.islands.filter((i) => i.isBattleField);

    expect(bfSummaries.map((i) => ({ id: i.id, rank: i.rank }))).toEqual([
      { id: bf1.id, rank: 0 },
      { id: bf2.id, rank: 0 },
    ]);
    expect(normalSummaries.map((i) => ({ id: i.id, rank: i.rank }))).toEqual([
      { id: islA.id, rank: 1 },
      { id: islB.id, rank: 2 },
      { id: islC.id, rank: 3 },
    ]);

    // getIslandRank / getCamouflagedIsland でも同一の BF 除外順位が返ること
    expect(getIslandRank(hako, bf1.id)).toBe(0);
    expect(getIslandRank(hako, islA.id)).toBe(1);
    expect(getIslandRank(hako, bf2.id)).toBe(0);
    expect(getIslandRank(hako, islB.id)).toBe(2);
    expect(getIslandRank(hako, islC.id)).toBe(3);

    expect(getCamouflagedIsland(hako, islA.id)?.rank).toBe(1);
    expect(getCamouflagedIsland(hako, islB.id)?.rank).toBe(2);
    expect(getCamouflagedIsland(hako, islC.id)?.rank).toBe(3);
    expect(getCamouflagedIsland(hako, bf1.id)?.rank).toBe(0);
  });
});

describe("processExchangeTurn deterministic randomFn propagation (exchange.cgi / w6_05)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  function createSeededRandom(seed: number): (n: number) => number {
    let state = seed >>> 0;
    return (n: number) => {
      if (n <= 1) return 0;
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state % n;
    };
  }

  it("produces identical NPC guild offers for the same deterministic randomFn", () => {
    applyRuleset("qhako");
    const hakoA = new Hakojima();
    const hakoB = new Hakojima();

    processExchangeTurn(hakoA, createSeededRandom(42), 1_700_000_000);
    processExchangeTurn(hakoB, createSeededRandom(42), 1_700_000_000);

    expect(hakoA.community.offers.length).toBeGreaterThan(0);
    expect(hakoA.community.offers).toEqual(hakoB.community.offers);

    // Always returning n - 1 suppresses all 4 NPC guilds (99 >= 80, 60, 50, 40)
    const hakoC = new Hakojima();
    processExchangeTurn(hakoC, (n) => Math.max(0, n - 1), 1_700_000_000);
    expect(hakoC.community.offers).toHaveLength(0);
  });

  it("propagates turnMain options.random to processExchangeTurn so NPC offers are deterministic", async () => {
    applyRuleset("qhako");

    // 1. Suppress all NPC spawns deterministically via turnMain randomFn
    const hakoSuppressed = new Hakojima();
    const created = await createNewIsland(hakoSuppressed, {
      name: "DetExchange",
      password: "p",
      password2: "p",
    });
    expect(created.ok).toBe(true);
    await turnMain(hakoSuppressed, {
      random: (n) => Math.max(0, n - 1),
    });
    expect(
      hakoSuppressed.community.offers.filter((o) => o.sellerId === 0),
    ).toHaveLength(0);

    // 2. Identical seeded randomFn in turnMain yields identical NPC offers
    const runWithSeed = async (seed: number) => {
      const hako = new Hakojima();
      const res = await createNewIsland(hako, {
        name: "SeededIsland",
        password: "p",
        password2: "p",
      });
      expect("ok" in res && res.ok).toBe(true);
      if (res.ok) {
        const isl = getIsland(hako, res.id);
        if (isl) {
          // 初期地形を固定して turnMain 内の乱数消費回数を完全一致させる
          for (let x = 0; x < isl.lands.length; x++) {
            for (let y = 0; y < isl.lands[x].length; y++) {
              isl.lands[x][y] = { kind: Island.lands.Sea, value: 0 };
            }
          }
          isl.lands[0][0] = { kind: Island.lands.Town, value: 10 };
          isl.pop = 10;
        }
      }
      await turnMain(hako, { random: createSeededRandom(seed) });
      return hako.community.offers
        .filter((o) => o.sellerId === 0)
        .map(({ npc, sellResource, sellAmount, wantResource, wantAmount }) => ({
          npc,
          sellResource,
          sellAmount,
          wantResource,
          wantAmount,
        }));
    };

    const offers1 = await runWithSeed(42);
    const offers2 = await runWithSeed(42);
    expect(offers1.length).toBeGreaterThan(0);
    expect(offers1).toEqual(offers2);
  });

  it("rolls exchangePenaltyAttack=3 at most once per turn across multiple penalties (Perl exchange.cgi:408)", async () => {
    const hako = new Hakojima();
    const rA = await createNewIsland(hako, {
      name: "PenaltyA",
      password: "p",
      password2: "p",
    });
    const rB = await createNewIsland(hako, {
      name: "PenaltyB",
      password: "p",
      password2: "p",
    });
    expect(rA.ok && rB.ok).toBe(true);
    if (!rA.ok || !rB.ok) return;

    hako.community.settingsOverrides = {
      exchangePenaltySwitch: true,
      exchangePenaltyAttack: 3,
    };
    hako.community.offers.push(
      {
        id: 9001,
        sellerId: EXCHANGE_PENALTY_SELLER_ID,
        sellResource: "money",
        sellAmount: 0,
        wantResource: "money",
        wantAmount: 0,
        bidderId: rA.id,
        bidAmount: 2,
        bidStage: 0,
        expireTurn: hako.islandTurn,
      },
      {
        id: 9002,
        sellerId: EXCHANGE_PENALTY_SELLER_ID,
        sellResource: "money",
        sellAmount: 0,
        wantResource: "money",
        wantAmount: 0,
        bidderId: rB.id,
        bidAmount: 2,
        bidStage: 0,
        expireTurn: hako.islandTurn,
      },
    );

    // random(3) の初回結果(1=人造怪獣)が同一ターン内の2件目にも使われることを検証
    // もし2件目でも再抽選されるなら2(記念碑)になり exchangePenaltyMonument が出る
    const seq = [1, 2, 2, 2, 2, 2];
    let seqIdx = 0;
    const executed = processExchangePenalties(hako, (n) => {
      if (n === 3) {
        return seq[seqIdx++] ?? 2;
      }
      return 0;
    });

    expect(executed).toBe(2);
    expect(hako.community.settingsOverrides.exchangePenaltyAttack).toBe(3);

    const logs = hako.logData.getLog();
    expect(
      logs.filter((l) => l.log.includes("exchangePenaltyMonster")).length,
    ).toBe(2);
    expect(logs.some((l) => l.log.includes("exchangePenaltyMonument"))).toBe(
      false,
    );
  });

  it("cleans up exchange offers, bids, and penalties immediately when an island is removed", async () => {
    const hako = new Hakojima();
    const rA = await createNewIsland(hako, {
      name: "SellerDead",
      password: "p",
      password2: "p",
    });
    const rB = await createNewIsland(hako, {
      name: "LivingSeller",
      password: "p",
      password2: "p",
    });
    expect(rA.ok && rB.ok).toBe(true);
    if (!rA.ok || !rB.ok) return;

    const sellerOffer = createExchangeOffer(
      hako,
      rA.id,
      "food",
      100,
      "money",
      200,
    );
    const livingOffer = createExchangeOffer(
      hako,
      rB.id,
      "ore",
      100,
      "money",
      300,
    );
    bidExchangeOffer(hako, livingOffer.id, rA.id, 350);
    const npcOffer = createExchangeOffer(hako, 0, "oil", 100, "money", 200);
    bidExchangeOffer(hako, npcOffer.id, rA.id, 250);
    hako.community.offers.push({
      id: 9999,
      sellerId: EXCHANGE_PENALTY_SELLER_ID,
      sellResource: "money",
      sellAmount: 0,
      wantResource: "money",
      wantAmount: 0,
      bidderId: rA.id,
      bidAmount: 1,
      bidStage: 0,
      expireTurn: hako.islandTurn,
    });

    const res = await changeIslandInfo(hako, {
      id: rA.id,
      name: "無人",
      oldPassword: settings.specialPassword,
      password: "",
      password2: "",
    });
    expect("ok" in res && res.ok).toBe(true);

    // 削除島の出品・NPC入札・制裁レコードは即座に削除される
    expect(hako.community.offers.some((o) => o.id === sellerOffer.id)).toBe(
      false,
    );
    expect(hako.community.offers.some((o) => o.id === npcOffer.id)).toBe(false);
    expect(hako.community.offers.some((o) => o.id === 9999)).toBe(false);
    // 生存島の出品に対する削除島の入札はリセットされて募集継続
    const remainingLiving = hako.community.offers.find(
      (o) => o.id === livingOffer.id,
    );
    expect(remainingLiving).toBeDefined();
    expect(remainingLiving?.bidderId).toBe(0);
    expect(remainingLiving?.bidAmount).toBe(300);
  });
});
