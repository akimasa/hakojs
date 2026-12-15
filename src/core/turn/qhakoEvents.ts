import { recordVprize } from "../community";
import { isSurvivalMode, isWarMode } from "../gameMode";
import type Hakojima from "../Hakojima";
import {
  chkAround,
  computeIslandMetrics,
  countAround,
  countAroundEX,
  countYousyoku,
  encodeMonsterValue,
  encodeShipValue,
  getSeaCheckType,
  HEX_RANGE_1,
  HEX_RANGE_2,
  isUnderseaCityOrFarm,
  resolveUnderseaLogLand,
  seaAround,
  shipSpec,
} from "../hex";
import * as Island from "../Island";
import { parsePrize } from "../prize";
import settings, { isDisasterHalvingTurn } from "../settings";
import {
  consumeWeatherTurnFlags,
  evaluateIslandOpinions,
  isWinterMonth,
  parseWeather,
} from "../weather";
import {
  markGrowthMonsterSpawned,
  markGrowthShipSpawned,
  type TurnContext,
} from "./context";
import { evaluateIslandProsperityAndDisasterPrizes } from "./disasters";
import { capAndConvertResources, getQhakoEconomyMeta } from "./economy";
import { isSss1ActiveTurn, isSss2ActiveTurn } from "./missile";
import { getShipMeta } from "./qhakoShips";
import { isSolarWindActive } from "./submaps";

const WEATHER_NAMES = ["快晴", "晴れ", "曇り", "濃霧", "雨", "大雨"] as const;

// 難民受け入れ数 achive の一時保持 (Perl hako-turn.cgi:3173, 4708-4709)
const refugeeAchiveStore = new WeakMap<Island.Island, number>();

export function setIslandRefugeeAchive(
  island: Island.Island,
  achive: number,
  hako?: Hakojima,
): void {
  const effective = isWarMode(hako) || achive <= 0 ? 0 : achive;
  if (effective <= 0) {
    refugeeAchiveStore.delete(island);
  } else {
    refugeeAchiveStore.set(island, effective);
  }
  (island as Island.Island & { achive?: number }).achive = effective;
}

export function consumeIslandRefugeeAchive(
  island: Island.Island,
  hako?: Hakojima,
): number {
  const stored = refugeeAchiveStore.get(island);
  refugeeAchiveStore.delete(island);
  const prop = (island as Island.Island & { achive?: number }).achive;
  if (prop !== undefined && prop > 0) {
    (island as Island.Island & { achive?: number }).achive = 0;
  }
  if (isWarMode(hako)) {
    return 0;
  }
  return Math.max(0, stored ?? prop ?? 0);
}

interface TurnStartBalance {
  oldMoney: number;
  oldFood: number;
  hadSpacePrize: boolean;
}

export interface PreHexQhakoEventState {
  crime: boolean;
  pollution: boolean;
  event: boolean;
  achive: number;
  unemployment: number;
  crimeDenom: number;
  handledInGrowth?: boolean;
  rainForestGrowthLogged?: boolean;
  hadOnsen?: boolean;
}

const preHexEventStateStore = new WeakMap<
  Island.Island,
  PreHexQhakoEventState
>();

export function getPreHexQhakoEventState(
  island: Island.Island,
): PreHexQhakoEventState | undefined {
  return preHexEventStateStore.get(island);
}

function consumePreHexQhakoEventState(
  island: Island.Island,
): PreHexQhakoEventState | undefined {
  const state = preHexEventStateStore.get(island);
  preHexEventStateStore.delete(island);
  return state;
}

const turnStartBalanceStore = new WeakMap<Island.Island, TurnStartBalance>();
const processedWeatherTodayStore = new WeakMap<Island.Island, number>();

export function recordTurnStartBalance(
  island: Island.Island,
  oldMoney: number,
  oldFood: number,
  hadSpacePrize: boolean,
): void {
  turnStartBalanceStore.set(island, { oldMoney, oldFood, hadSpacePrize });
}

function consumeTurnStartBalance(
  island: Island.Island,
): TurnStartBalance | undefined {
  const rec = turnStartBalanceStore.get(island);
  turnStartBalanceStore.delete(island);
  return rec;
}

function logQhakoEvent(
  ctx: TurnContext,
  island: Island.Island,
  eventKey: string,
  amount?: number,
  point?: [number, number] | "hidden",
): void {
  ctx.logEvent(
    {
      v: 1,
      kind: "qhako.event",
      eventKey,
      island: island.name,
      amount,
      point,
    },
    island.id,
  );
}

/**
 * Perl hako-turn.cgi:4708-4711, 4779-4829 準拠:
 * ヘックス成長ループの直前に犯罪多発 (Crime) および良性ランダムイベント (event) を判定し、
 * 直後の人口タネ値 (pop1/pop2/pop3) 補正および合体・スラム化処理へ引き継ぐ。
 */
export function evaluatePreHexQhakoEvents(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
): PreHexQhakoEventState {
  const lands = island.lands;
  const totalPoints = settings.islandSize * settings.islandSize;

  let slumPop = 0;
  let fujiCount = 0;
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      const cell = lands[x][y];
      if (cell.kind === Island.lands.Slum) {
        slumPop += cell.value;
      } else if (cell.kind === Island.lands.Fuji) {
        fujiCount++;
      }
    }
  }

  // Perl hako-turn.cgi:4708-4711: (farm + factory + port + mountain + tower) * 13 + achive * 30
  const jobs =
    (island.farm +
      island.factory +
      island.mountain +
      island.tower +
      island.port) *
    13;
  const achive = consumeIslandRefugeeAchive(island, ctx.hako);
  const unemployment = Math.max(0, island.pop - jobs + achive * 30);
  const crimeDenom = island.food < 0 ? 20000 : 100000;
  const disCrime = settings.disCrime ?? 10;

  // 公害発生判定 (Perl hako-turn.cgi:4770-4778: 巨大合体の r+=1000 にも参照される)
  const extIsland = island as Island.Island & {
    Crime?: number;
    Pollution?: number;
  };
  const disHalfPre = isDisasterHalvingTurn(ctx.turn) ? 0.5 : 1;
  const polRatePre = Math.min(
    settings.maxdisPollution,
    settings.disPollution * island.pop * 0.001 * disHalfPre,
  );
  let pollution = extIsland.Pollution === 1;
  if (
    !pollution &&
    island.pop >= 3000 &&
    ctx.islandMemo[island.id]?.propaganda !== 1 &&
    ctx.random(1000) < polRatePre
  ) {
    pollution = true;
    extIsland.Pollution = 1;
    logQhakoEvent(ctx, island, "pollution");
  }

  // 犯罪多発判定 (Perl hako-turn.cgi:4602, 4779-4783)
  let crime = extIsland.Crime === 1;
  if (
    !crime &&
    island.police === 0 &&
    ctx.random(crimeDenom) <
      disCrime * (island.pop + slumPop * 4 + unemployment) * 0.1
  ) {
    crime = true;
    extIsland.Crime = 1;
    island.disasterCount++;
    logQhakoEvent(ctx, island, "crime");
  }

  // 良性ランダムイベント判定 (Perl hako-turn.cgi:4784-4829: 5%確率+富士山*2%)
  let event = false;
  if (ctx.random(100) < 5 + fujiCount * 2) {
    event = true;
    const eve = ctx.random(100);
    const placeScenicOnSea = (shipKind: Island.lands) => {
      for (let i = 0; i < totalPoints; i++) {
        const px = rpx[i];
        const py = rpy[i];
        if (
          lands[px][py].kind === Island.lands.Sea &&
          lands[px][py].value === 0
        ) {
          // Perl hako-turn.cgi:6292-6309, init-game.cgi:603: 10000 + @HshipHP * 1000 (order=1, 翼竜4/流氷1/夫婦岩2)
          const hp = getShipMeta(shipKind)?.hp ?? 3;
          lands[px][py] = {
            kind: shipKind,
            value: encodeShipValue(1, hp, 0),
            kind2: Island.lands.Sea,
            value2: 0,
          };
          break;
        }
      }
    };

    if (eve < 10) {
      placeScenicOnSea(Island.lands.WingDragon);
      logQhakoEvent(ctx, island, "giftFound", 10);
    } else if (eve < 30) {
      placeScenicOnSea(Island.lands.IceFloe);
      logQhakoEvent(ctx, island, "giftFound", 11);
    } else if (eve < 50) {
      placeScenicOnSea(Island.lands.CoupleRock);
      logQhakoEvent(ctx, island, "giftFound", 12);
    } else if (eve < 52) {
      logQhakoEvent(ctx, island, "giftFound", 13);
    } else {
      let slot = 0;
      if (eve < 63) slot = 0;
      else if (eve < 69) slot = 1;
      else if (eve < 72) slot = 2;
      else if (eve < 76) slot = 3;
      else if (eve < 80) slot = 4;
      else if (eve < 89) slot = 5;
      else if (eve < 94) slot = 6;
      else if (eve < 96) slot = 7;
      else slot = 8;
      island.presents[slot] = (island.presents[slot] ?? 0) + 1;
      logQhakoEvent(ctx, island, "giftFound", slot);
    }
  }

  const state: PreHexQhakoEventState = {
    crime,
    pollution,
    event,
    achive,
    unemployment,
    crimeDenom,
    handledInGrowth: false,
    hadOnsen: false,
  };
  preHexEventStateStore.set(island, state);
  return state;
}

function setLandKindValuePreservingNation(
  lands: Island.Land[][],
  x: number,
  y: number,
  kind: Island.lands,
  value: number,
): void {
  const prev = lands[x][y];
  const next: Island.Land = { kind, value };
  if (prev?.nation !== undefined) {
    next.nation = prev.nation;
  }
  lands[x][y] = next;
}

/**
 * Perl hako-turn.cgi:5244-5256 準拠: 単ヘクス銀行の公的資金注入・倒産判定・収入加算。
 */
export function processHexBank(
  ctx: TurnContext,
  island: Island.Island,
  px: number,
  py: number,
): void {
  const lands = island.lands;
  const cell = lands[px][py];
  if (cell.kind !== Island.lands.Bank) return;
  if (cell.value >= 30 && ctx.random(1000) === 0) {
    // 規模30以上は公的資金注入により規模半減で倒産回避（このターンは銀行収入なし）
    // Perl hako-turn.cgi:5246-5249: 公開ログは座標秘匿 (?, ?)、機密ログのみ実座標 (x, y)
    cell.value = Math.trunc(cell.value / 2);
    logQhakoEvent(ctx, island, "bankBailout", cell.value, "hidden");
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "bankBailout",
        island: island.name,
        amount: cell.value,
        point: [px, py],
      },
      island.id,
      0,
      "secret",
    );
  } else if (cell.value < 30 && ctx.random(1000) === 0) {
    // 規模30未満は倒産して荒地化（このターンは銀行収入なし）
    setLandKindValuePreservingNation(lands, px, py, Island.lands.Waste, 0);
    island.disasterCount++;
    logQhakoEvent(ctx, island, "bankruptcy", 0, [px, py]);
  } else {
    // 公的資金投入・倒産に該当しない場合のみ銀行収入 lv * (random(3) + 1) を加算
    island.money += cell.value * (ctx.random(3) + 1);
  }
}

/**
 * Perl hako-turn.cgi:5563-5601 準拠: 単ヘクス汚染拡散および精製場 1% 汚染。
 */
export function processHexPollutionSpreadAndSeisei(
  ctx: TurnContext,
  island: Island.Island,
  px: number,
  py: number,
): void {
  const lands = island.lands;
  const cell = lands[px][py];
  if (
    (cell.kind === Island.lands.Waste ||
      cell.kind === Island.lands.Plains ||
      cell.kind === Island.lands.Farm ||
      cell.kind === Island.lands.Osen) &&
    ctx.random(5) === 0 &&
    chkAround(lands, px, py, Island.lands.Osen, HEX_RANGE_1)
  ) {
    if (cell.kind === Island.lands.Osen) {
      if (cell.value < 10) {
        cell.value++;
      }
    } else {
      if (
        cell.kind === Island.lands.Farm ||
        (cell.kind === Island.lands.Waste && cell.value >= 10)
      ) {
        logQhakoEvent(ctx, island, "pollution", undefined, [px, py]);
      }
      setLandKindValuePreservingNation(lands, px, py, Island.lands.Osen, 1);
    }
    return;
  }
  const latest = lands[px][py];
  if (
    getSeaCheckType(latest.kind) === 0 &&
    latest.kind !== Island.lands.Mountain &&
    latest.kind !== Island.lands.Monument &&
    latest.kind !== Island.lands.Osen &&
    latest.kind !== Island.lands.Myhome &&
    latest.kind !== Island.lands.Fuji &&
    latest.kind !== Island.lands.KInora &&
    latest.kind !== Island.lands.Monster &&
    ctx.random(100) === 0 &&
    chkAround(lands, px, py, Island.lands.Seisei, HEX_RANGE_1)
  ) {
    setLandKindValuePreservingNation(
      lands,
      px,
      py,
      Island.lands.Osen,
      ctx.random(3) + 1,
    );
    island.disasterCount++;
    logQhakoEvent(ctx, island, "pollution", undefined, [px, py]);
  }
}

/**
 * Perl hako-turn.cgi:5603-5610 準拠: 雨天時の平地森増殖。
 */
export function processHexRainForestGrowth(
  ctx: TurnContext,
  island: Island.Island,
  px: number,
  py: number,
): void {
  const lands = island.lands;
  const cell = lands[px][py];
  if (
    cell.kind === Island.lands.Plains &&
    ctx.random(2) === 0 &&
    chkAround(lands, px, py, Island.lands.Forest, HEX_RANGE_1)
  ) {
    setLandKindValuePreservingNation(lands, px, py, Island.lands.Forest, 1);
  }
}

/**
 * Perl hako-turn.cgi:5612-5625 準拠: 単ヘクス温泉による周囲2hex地盤沈下判定。
 */
export function processHexOnsenSubsidence(
  ctx: TurnContext,
  island: Island.Island,
  px: number,
  py: number,
): void {
  const lands = island.lands;
  const cell = lands[px][py];
  if (
    getSeaCheckType(cell.kind) === 0 &&
    cell.kind !== Island.lands.Mountain &&
    cell.kind !== Island.lands.Monument &&
    cell.kind !== Island.lands.Myhome &&
    cell.kind !== Island.lands.Fuji &&
    cell.kind !== Island.lands.KInora &&
    cell.kind !== Island.lands.Monster
  ) {
    const nearbyOnsen = countAroundEX(
      lands,
      px,
      py,
      Island.lands.Waste,
      10,
      HEX_RANGE_2,
    );
    if (
      nearbyOnsen > 0 &&
      ctx.random(10000) < nearbyOnsen * settings.disTinka
    ) {
      setLandKindValuePreservingNation(lands, px, py, Island.lands.Sea, 1);
      island.disasterCount++;
      logQhakoEvent(ctx, island, "onsenEvent", 0, [px, py]);
    }
  }
}

/**
 * Perl hako-turn.cgi:5636-5663 準拠: 単ヘクス海底過剰シーいのら・埋立いのら・海風船自然出現。
 */
export function processHexSeaInoraAndBalloon(
  ctx: TurnContext,
  island: Island.Island,
  px: number,
  py: number,
  kaiteiRate: number,
  markSpawnInGrowth = false,
): void {
  const lands = island.lands;
  const cell = lands[px][py];
  const isUnderseaFacility = isUnderseaCityOrFarm(cell);
  if (
    kaiteiRate > settings.disKLimit &&
    (cell.kind === Island.lands.Oil ||
      cell.kind === Island.lands.Sbase ||
      cell.kind === Island.lands.SMonument ||
      isUnderseaFacility)
  ) {
    const ks = Math.min(30, kaiteiRate - settings.disKLimit);
    if (ctx.random(1000) < ks) {
      const logLand = isUnderseaFacility
        ? resolveUnderseaLogLand(cell)
        : { landKind: cell.kind, landValue: cell.value };
      setLandKindValuePreservingNation(
        lands,
        px,
        py,
        Island.lands.Monster,
        encodeMonsterValue(9, 5),
      );
      if (markSpawnInGrowth) {
        markGrowthMonsterSpawned(ctx, island.id, px, py);
      }
      ctx.logEvent(
        {
          v: 1,
          kind: "disaster.monsterAppear",
          island: island.name,
          point: [px, py],
          landKind: logLand.landKind,
          landValue: logLand.landValue,
          monsterKind: 9,
        },
        island.id,
      );
    }
  }
  const latest = lands[px][py];
  const latestUndersea = isUnderseaCityOrFarm(latest);
  if (
    latest.kind === Island.lands.Sea &&
    latest.value <= 1 &&
    !latestUndersea &&
    island.pop >= settings.disMonsBorder1
  ) {
    if (settings.disMonsterU <= 0) return;
    const r = ctx.random(settings.disMonsterU);
    if (r === 0 && !(isSurvivalMode(ctx.hako) && settings.disMonster === 0)) {
      const bhp = settings.monsterBHP[16] ?? 3;
      const dhp = settings.monsterDHP[16] ?? 2;
      setLandKindValuePreservingNation(
        lands,
        px,
        py,
        Island.lands.Monster,
        encodeMonsterValue(16, bhp + (dhp > 0 ? ctx.random(dhp) : 0)),
      );
      if (markSpawnInGrowth) {
        markGrowthMonsterSpawned(ctx, island.id, px, py);
      }
      ctx.logEvent(
        {
          v: 1,
          kind: "disaster.monsterAppear",
          island: island.name,
          point: [px, py],
          landKind: latest.kind,
          landValue: latest.value,
          monsterKind: 16,
        },
        island.id,
      );
    } else if (r > 0 && r < 5) {
      lands[px][py] = {
        kind: Island.lands.BalloonS,
        value: encodeShipValue(1, ctx.random(6) + 1, 0),
        kind2: latest.kind,
        value2: latest.value,
        ...(latest.nation !== undefined ? { nation: latest.nation } : {}),
      };
      if (markSpawnInGrowth) {
        markGrowthShipSpawned(ctx, island.id, px, py);
      }
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.shipEvent",
          island: island.name,
          eventKey: "appear",
          shipKind: Island.lands.BalloonS,
          point: [px, py],
        },
        island.id,
      );
    }
  }
}

/**
 * qhako 拡張災害・農業/環境イベント・防災軽減・機密収支/意見ログ。
 */
export function processQhakoDisastersAndEvents(
  ctx: TurnContext,
  island: Island.Island,
  rpx: number[],
  rpy: number[],
  options?: { deferFinalize?: boolean },
): void {
  const lands = island.lands;
  const totalPoints = settings.islandSize * settings.islandSize;
  const memo = ctx.islandMemo[island.id];
  const weather = parseWeather(island.weather);
  const winter = isWinterMonth(ctx.turn);
  const wFlags = consumeWeatherTurnFlags(island);
  processedWeatherTodayStore.set(island, wFlags?.prevToday ?? weather.today);

  const preHexState = consumePreHexQhakoEventState(island);
  const handledInGrowth = Boolean(preHexState?.handledInGrowth);

  // 0. 雨による森潤いログ・平地森増殖 (Perl hako-turn.cgi:4624-4627, 5603-5610)
  // ※既存森の雨天+5成長は growth.ts 側で単独実行するため重複加算しない
  if (wFlags?.rainForestGrowth) {
    if (!preHexState?.rainForestGrowthLogged) {
      logQhakoEvent(ctx, island, "rainForestGrowth");
    }
    if (!handledInGrowth) {
      for (let i = 0; i < totalPoints; i++) {
        processHexRainForestGrowth(ctx, island, rpx[i], rpy[i]);
      }
    }
  }

  // 2. 気象災害（Perl hako-turn.cgi:4756-4767: whp>9 洪水確定 / whp<0 日照り確定）
  // 洪水時の食料10%減は advanceWeather で即座に適用済み（二重適用防止）
  if (wFlags?.floodTriggered) {
    const loss = wFlags.floodFoodLoss ?? 0;
    island.disasterCount++;
    logQhakoEvent(ctx, island, "flood", loss);
  } else if (wFlags?.droughtTriggered) {
    island.disasterCount++;
    logQhakoEvent(ctx, island, "drought", 0);
  }

  // 災害半減期 ($Hdishangen) の係数 (Perl hako-turn.cgi:45-62)
  const disHalf = isDisasterHalvingTurn(ctx.turn) ? 0.5 : 1;

  // 3. 公害（Perl hako-turn.cgi:4770-4778, 4906-4917: growth.ts 経由時は単一ループ内で処理済み）
  const polRate = Math.min(
    settings.maxdisPollution,
    settings.disPollution * island.pop * 0.001 * disHalf,
  );
  const pollutionTriggered = handledInGrowth
    ? false
    : preHexState
      ? preHexState.pollution
      : island.pop >= 3000 &&
        memo.propaganda !== 1 &&
        ctx.random(1000) < polRate;
  if (pollutionTriggered) {
    if (!preHexState) {
      logQhakoEvent(ctx, island, "pollution");
    }
    if (island.hospital === 0) {
      let active = true;
      for (let i = 0; i < totalPoints && active; i++) {
        const px = rpx[i];
        const py = rpy[i];
        if (lands[px][py].kind === Island.lands.Town) {
          const hasForest = chkAround(
            lands,
            px,
            py,
            Island.lands.Forest,
            HEX_RANGE_1,
          );
          lands[px][py] = {
            kind: Island.lands.Osen,
            value: hasForest ? 1 : ctx.random(3) + 1,
          };
          island.disasterCount++;
          logQhakoEvent(ctx, island, "pollution", undefined, [px, py]);
          // 31% (random(100) <= 30) で次の町へ連鎖
          if (ctx.random(100) > 30) {
            active = false;
          }
        }
      }
    }
  }

  // 汚染拡散 (Perl hako-turn.cgi:5563-5582) & 精製場1%汚染 (5584-5601)
  // ※growth.ts 経由時は単一ループ内で処理済み
  if (!handledInGrowth) {
    for (let i = 0; i < totalPoints; i++) {
      processHexPollutionSpreadAndSeisei(ctx, island, rpx[i], rpy[i]);
    }
  }

  const ecoMeta = getQhakoEconomyMeta(island);

  // 4. スラム化・スラム復帰（Perl hako-turn.cgi:4897-4905: growth.ts 経由時は単一ループ内で処理済み）
  if (!handledInGrowth) {
    const jobs =
      (island.farm +
        island.factory +
        island.mountain +
        island.tower +
        island.port) *
      13;
    const achive = preHexState
      ? preHexState.achive
      : consumeIslandRefugeeAchive(island, ctx.hako);
    const unemployment = Math.max(0, island.pop - jobs + achive * 30);
    const crimeDenom = island.food < 0 ? 20000 : 100000;
    const towerD = ecoMeta?.towerD ?? 0;

    for (let i = 0; i < totalPoints; i++) {
      const px = rpx[i];
      const py = rpy[i];
      const cell = lands[px][py];
      const slumThreshold = unemployment + towerD;
      if (
        cell.kind === Island.lands.Town &&
        cell.value < 130 &&
        slumThreshold > 0 &&
        ctx.random(1000) < (slumThreshold * 1000) / crimeDenom
      ) {
        ctx.logEvent(
          {
            v: 1,
            kind: "growth.slum",
            island: island.name,
            point: [px, py],
            landKind: cell.kind,
            landValue: cell.value,
          },
          island.id,
        );
        lands[px][py] = { kind: Island.lands.Slum, value: cell.value };
        island.disasterCount++;
      } else if (cell.kind === Island.lands.Slum && cell.value >= 130) {
        // Perl hako-turn.cgi:9487-9494: スラム規模130以上は通常都市へ自動復帰
        lands[px][py] = { kind: Island.lands.Town, value: cell.value };
      } else if (
        cell.kind === Island.lands.Slum &&
        unemployment === 0 &&
        ctx.random(3) === 0
      ) {
        lands[px][py] = { kind: Island.lands.Town, value: cell.value };
      }
    }
  }

  // 5. 銀行倒産・公的資金注入・銀行収入（Perl hako-turn.cgi:5244-5256: growth.ts 経由時は単一ループ内で処理済み）
  if (!handledInGrowth) {
    for (let i = 0; i < totalPoints; i++) {
      processHexBank(ctx, island, rpx[i], rpy[i]);
    }
  }

  // 6. 港閉鎖（Perl hako-turn.cgi:5236-5243: growth.ts 経由時は単一ループ内で処理済み）
  if (!handledInGrowth) {
    for (let i = 0; i < totalPoints; i++) {
      const px = rpx[i];
      const py = rpy[i];
      if (
        lands[px][py].kind === Island.lands.Port &&
        seaAround(lands, px, py, HEX_RANGE_1) === 0 &&
        ctx.random(3) === 0
      ) {
        lands[px][py] = { kind: Island.lands.Waste, value: 0 };
        island.disasterCount++;
        logQhakoEvent(ctx, island, "portClosed", undefined, [px, py]);
      }
    }
  }

  // 7. 温泉 (Waste lv>=10: 収入・湧出変動および隣接山再噴火は growth.ts/disasters.ts で処理。周囲2hex地盤沈下は継続実行)
  // Perl hako-turn.cgi:5298-5318, 5612-5634
  let hasOnsen = Boolean(preHexState?.hadOnsen);
  if (handledInGrowth) {
    if (!hasOnsen) {
      for (let i = 0; i < totalPoints; i++) {
        const cell = lands[rpx[i]][rpy[i]];
        if (cell.kind === Island.lands.Waste && cell.value >= 10) {
          hasOnsen = true;
          break;
        }
      }
    }
  } else {
    for (let i = 0; i < totalPoints; i++) {
      const px = rpx[i];
      const py = rpy[i];
      const cell = lands[px][py];
      if (cell.kind === Island.lands.Waste && cell.value >= 10) {
        hasOnsen = true;
        const lv = cell.value;
        const income = lv * (ctx.random(23) + 1);
        island.money += income;
        ctx.addPrizeMoney?.(island.id, income, "onsen");
        ctx.logEvent(
          {
            v: 1,
            kind: "growth.oilIncome",
            island: island.name,
            point: [px, py],
            landKind: cell.kind,
            landValue: lv,
            amount: income,
          },
          island.id,
        );
        if (ctx.random(10) < 6) {
          const nextVal = lv - ctx.random(21);
          if (nextVal < 10) {
            ctx.logEvent(
              {
                v: 1,
                kind: "growth.oilDry",
                island: island.name,
                point: [px, py],
                landKind: cell.kind,
                landValue: lv,
              },
              island.id,
            );
            lands[px][py] = { kind: Island.lands.Waste, value: 1 };
          } else {
            cell.value = nextVal;
          }
        } else {
          cell.value = Math.min(200, lv + ctx.random(21));
        }
      }
    }
  }
  if (!handledInGrowth && hasOnsen) {
    for (let i = 0; i < totalPoints; i++) {
      processHexOnsenSubsidence(ctx, island, rpx[i], rpy[i]);
    }
  }

  // 8. 赤潮（Perl hako-turn.cgi:5760-5813, 6235-6256: SSS発動中・Battle Field・冬季停止・衛星半減・複数マス判定）
  const isBfIsland = Boolean(island.isBattleField) || island.id > 90;
  const sssActive =
    isSss1ActiveTurn(island, ctx.turn) || isSss2ActiveTurn(island, ctx.turn);
  let yousyoku = 0;
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      const c = lands[x][y];
      if (c.kind === Island.lands.Sea && c.value >= 10) {
        yousyoku += c.value;
      }
    }
  }
  const baseAkasio = settings.disAkasio * disHalf;
  const disAkasio = winter
    ? 0
    : (island.satellites[0] ?? 0) > 0
      ? Math.trunc(baseAkasio / 2)
      : baseAkasio;
  if (
    !sssActive &&
    !isBfIsland &&
    disAkasio > 0 &&
    yousyoku > 0 &&
    ctx.random(1000) < disAkasio + Math.trunc(yousyoku / 200)
  ) {
    island.disasterCount++;
    logQhakoEvent(ctx, island, "redTideStart");
    for (let i = 0; i < totalPoints; i++) {
      const px = rpx[i];
      const py = rpy[i];
      if (
        lands[px][py].kind === Island.lands.Sea &&
        lands[px][py].value >= 10
      ) {
        const p =
          (countAround(lands, px, py, Island.lands.Factory, HEX_RANGE_2) +
            countAround(lands, px, py, Island.lands.Town, HEX_RANGE_2)) *
            10 +
          Math.trunc(yousyoku / 300);
        if (ctx.random(100) < p) {
          lands[px][py] = { kind: Island.lands.Sea, value: 1 };
          logQhakoEvent(ctx, island, "redTide", undefined, [px, py]);
        }
      }
    }
  }

  // 9. 海底過剰シーいのら・埋立いのら・海風船自然出現 (Perl hako-turn.cgi:5636-5663: growth.ts 経由時は単一ループ内で処理済み)
  if (!handledInGrowth) {
    const metrics = computeIslandMetrics(island);
    const kaiteiRate = metrics.seaRate;
    for (let i = 0; i < totalPoints; i++) {
      processHexSeaInoraAndBalloon(ctx, island, rpx[i], rpy[i], kaiteiRate);
    }
  }

  if (!options?.deferFinalize) {
    finalizeQhakoIslandTurn(ctx, island, { includePrizes: false });
  }
}

/**
 * Perl hako-turn.cgi:6902-7043 (doIslandProcess2) 相当:
 * qhako災害・ペット怪獣戦・資源取引精算後の最終確定値で、
 * 収支差分算出 -> 災害王スコア加算 -> 宇宙賞ログ -> あふれ換金/上限クランプ ->
 * 島民意見・収支機密ログ -> (includePrizes時) 繁栄賞・災難賞・反核運動鎮静化 を実行する。
 */
export function finalizeQhakoIslandTurn(
  ctx: TurnContext,
  island: Island.Island,
  options?: { includePrizes?: boolean },
): void {
  const lands = island.lands;
  const memo = ctx.islandMemo[island.id];
  const ecoMeta = getQhakoEconomyMeta(island);
  const processedToday =
    processedWeatherTodayStore.get(island) ??
    parseWeather(island.weather).today;
  processedWeatherTodayStore.delete(island);

  // 11. 毎ターン収支差分・天気・割合・島民意見を機密ログ (secret) で出力 (Perl hako-turn.cgi:6910-6988, 7037)
  const turnStart = consumeTurnStartBalance(island);
  const popDelta = island.pop - (memo?.oldPop ?? island.pop);
  const moneyDelta = turnStart ? island.money - turnStart.oldMoney : 0;
  const foodDelta = turnStart ? island.food - turnStart.oldFood : 0;

  // Perl hako-turn.cgi:6967-6968: 人口減少分を災害王スコア (island.score) へ累計
  if (popDelta < 0) {
    island.score = Math.max(0, island.score) + -popDelta;
  }

  // Perl hako-turn.cgi:7037: 宇宙賞 (prize[10], bit 9=512) 獲得時の歴史・賞ログ出力
  const hasSpacePrizeNow = (parsePrize(island.prize).flags & 512) !== 0;
  if (turnStart && !turnStart.hadSpacePrize && hasSpacePrizeNow) {
    ctx.logPrize(island.id, island.name, 10);
  }

  // Perl hako-turn.cgi:6914-6941: $po/$mo/$fo 算出後にあふれ換金・上限クランプを実行
  capAndConvertResources(island);

  // 最新地形の海底系割合・森割合・海底人口過剰 (kaiteipop) を算出 (Perl hako-turn.cgi:9865)
  const metrics = computeIslandMetrics(island);
  const kaiteiRate = metrics.seaRate;
  let popSea = 0;
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      const c = lands[x][y];
      if (c.kind === Island.lands.Sea && c.kind2 === Island.lands.Town) {
        popSea += c.value2 ?? 0;
      } else if (c.kind === Island.lands.Oil && c.value >= 35) {
        popSea += c.value;
      }
    }
  }
  const kaiteiPop = popSea > island.pop - popSea;
  const forestRate = island.area === 0 ? 0 : metrics.forestRate;

  const wName = WEATHER_NAMES[processedToday] ?? "晴れ";
  const opinions = evaluateIslandOpinions(island, {
    forestRate,
    seaRate: kaiteiRate,
    towerD: ecoMeta?.towerD,
    kaiteiPop,
    random: ctx.random,
  });
  const opinionTextMap: Record<string, string> = {
    lowForest: "自然保護団体が森林保護を求めています。",
    lowForestProtest: "自然保護団体が植林しろと抗議デモを行っています。",
    highSea: "海底系の建造物が多すぎます。シーいのらが出るかもしれません。",
    areaOver: "陸地面積が限界値を超えています。",
    commerceOver: "商業地が多すぎます。",
    commerceUnder: "住民が商業ビルを要望してます。",
    seaPopOver:
      "海底人口過剰です。森かミサイル基地に怪獣がでるかも知れません。",
  };
  for (const opinionKey of opinions) {
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.opinion",
        island: island.name,
        opinionKey,
      },
      island.id,
      0,
      "secret",
    );
  }
  const opinionSuffix = opinions.map((k) => opinionTextMap[k] ?? "").join("");
  const formatDelta = (delta: number, unit: string): string =>
    delta === 0 ? "増減無し" : `${delta > 0 ? "+" : ""}${delta}${unit}`;
  const popStr = formatDelta(popDelta, settings.unitPop);
  const moneyStr = formatDelta(moneyDelta, settings.unitMoney);
  const foodStr = formatDelta(foodDelta, settings.unitFood);
  const summaryMsg = `人口${popStr}、資金${moneyStr}、食糧${foodStr}、処理した天気は${wName}。${opinionSuffix}(海底系${kaiteiRate}%森${forestRate}%)`;
  ctx.logData.pushSecret(summaryMsg, ctx.turn, island.id, 0);

  if (options?.includePrizes) {
    evaluateIslandProsperityAndDisasterPrizes(ctx, island);
  }
}

/**
 * 20ターン毎の部門賞14種（Vprize1..14）および最多災害島への災害の碑授与。
 * Perl hako-turn.cgi:186-295, 6990-6994, 9024-9130, 9944-9949 準拠。
 */
export function evaluateDepartmentPrizes(
  ctx: TurnContext,
  hako: Hakojima,
): void {
  if (
    hako.islands.length === 0 ||
    settings.turnPrizeVarious <= 0 ||
    ctx.turn % settings.turnPrizeVarious !== 0
  ) {
    return;
  }

  const countIslandCells = (
    isl: Island.Island,
    pred: (cell: Island.Land) => boolean,
  ): number => {
    let total = 0;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        const cell = isl.lands[x]?.[y];
        if (cell && pred(cell)) total++;
      }
    }
    return total;
  };

  // 自島所有稼働船数を全島横断で集計 (Perl estimateS/ship)
  const ownedShipCounts = new Map<number, number>();
  for (const isl of hako.islands) {
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        const cell = isl.lands[x]?.[y];
        if (cell && cell.kind >= 101 && cell.kind <= 116) {
          const ownerId = shipSpec(cell.value).ownerId;
          if (ownerId > 0) {
            ownedShipCounts.set(
              ownerId,
              (ownedShipCounts.get(ownerId) ?? 0) + 1,
            );
          }
        }
      }
    }
  }

  // 宇宙王重み付きスコア spa (Perl spaceEstimate:9024-9068: 太陽風中は宇宙衛星を除外)
  const solarWind = isSolarWindActive(hako.spaceMap);
  const computeSpaceScore = (islId: number): number => {
    let spa = 0;
    for (let sx = 0; sx < hako.spaceMap.size; sx++) {
      for (let sy = 0; sy < hako.spaceMap.size; sy++) {
        const sc = hako.spaceMap.grid[sx]?.[sy];
        if (!sc || sc.nation !== islId) continue;
        if (sc.kind === Island.lands.SpaceCity) {
          spa += sc.value + 20;
        } else if (sc.kind === Island.lands.SpaceUnit) {
          spa += 20;
        } else if (sc.kind === Island.lands.SpaceFarm) {
          spa += sc.value * 5;
        } else if (sc.kind === Island.lands.SpaceFactory) {
          spa += sc.value * 5;
        } else if (sc.kind === Island.lands.SpaceSatellite && !solarWind) {
          const satEn = sc.value >= 1000 ? sc.value % 1000 : (sc.value2 ?? 100);
          spa += satEn * 2;
        } else if (sc.kind === Island.lands.SpaceBase) {
          spa += 150;
        } else if (sc.kind === Island.lands.SpaceDefence) {
          spa += 120;
        }
      }
    }
    return spa;
  };

  const hasPopLossScore = hako.islands.some((i) => i.score > 0);

  // Perl 原本 @HprizeV (1..14) 準拠:
  // 農業王・工業王・商業王・水産王・森林王・ミサイル王・ハリボテ王・怪獣王・石油王・災害王・船舶王・記念碑王・宇宙王・園芸王
  const metrics: Array<(isl: Island.Island) => number> = [
    (i) => i.farm + i.sfarm, // 0: 農業王 (Vprize1)
    (i) => i.factory + i.port + i.mountain, // 1: 工業王 (Vprize2: factory+port+mountain)
    (i) => i.tower, // 2: 商業王 (Vprize3)
    (i) =>
      countYousyoku(i) +
      countIslandCells(
        i,
        (c) =>
          c.kind === Island.lands.FishSShip ||
          c.kind === Island.lands.FishMShip ||
          c.kind === Island.lands.FishLShip,
      ) *
        10, // 3: 水産王 (Vprize4)
    (i) => {
      // 4: 森林王 (Vprize5: 木数合計 forestV)
      let trees = 0;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          const c = i.lands[x]?.[y];
          if (c && c.kind === Island.lands.Forest) {
            trees += c.value;
          }
        }
      }
      return trees;
    },
    (i) =>
      countIslandCells(
        i,
        (c) => c.kind === Island.lands.Base || c.kind === Island.lands.Sbase,
      ) +
      i.underground.reduce(
        (acc, slot) =>
          acc + slot.grid.flat().filter((cell) => cell.kind === 7).length,
        0,
      ), // 5: ミサイル王 (Vprize6)
    (i) => countIslandCells(i, (c) => c.kind === Island.lands.Haribote), // 6: ハリボテ王 (Vprize7)
    (i) => countIslandCells(i, (c) => c.kind === Island.lands.Monster), // 7: 怪獣王 (Vprize8: 現存怪獣数)
    (i) =>
      i.oil +
      i.seisei +
      countIslandCells(i, (c) => c.kind === Island.lands.Oil) * 10, // 8: 石油王 (Vprize9)
    (i) => (hasPopLossScore ? Math.max(0, i.score) : i.disasterCount), // 9: 災害王 (Vprize10: 累計人口減少 score2)
    (i) => ownedShipCounts.get(i.id) ?? 0, // 10: 船舶王 (Vprize11: 自島所有稼働船数)
    (i) =>
      countIslandCells(
        i,
        (c) =>
          c.kind === Island.lands.Monument || c.kind === Island.lands.SMonument,
      ), // 11: 記念碑王 (Vprize12)
    (i) => computeSpaceScore(i.id), // 12: 宇宙王 (Vprize13: 重み付きスコア spa)
    (i) =>
      countIslandCells(
        i,
        (c) => c.kind === Island.lands.Flower || c.kind === Island.lands.Park,
      ), // 13: 園芸王 (Vprize14)
  ];

  const survival = isSurvivalMode(hako);
  metrics.forEach((metricFn, prizeIdx) => {
    let bestIsland = hako.islands[0];
    let bestValue = metricFn(bestIsland);
    for (let i = 1; i < hako.islands.length; i++) {
      const candidate = hako.islands[i];
      const val = metricFn(candidate);
      if (val > bestValue) {
        bestValue = val;
        bestIsland = candidate;
      }
    }
    if (bestValue > 0) {
      bestIsland.vprizes[prizeIdx] = (bestIsland.vprizes[prizeIdx] ?? 0) + 1;
      recordVprize(hako, bestIsland.id, prizeIdx, ctx.turn);
      // Perl $HturnPrizePoint = 50
      bestIsland.rankPoint += 50;
      if (survival && prizeIdx !== 12) {
        // Perl hako-turn.cgi:192-307: サバイバルモード時は宇宙王(prizeIdx=12, spaceEstimate L9115-9120)を除く13部門賞で +2000億
        bestIsland.money = Math.min(settings.maxMoney, bestIsland.money + 2000);
      }
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.vprize",
          island: bestIsland.name,
          prizeIndex: prizeIdx,
          turn: ctx.turn,
        },
        bestIsland.id,
      );

      // Perl hako-turn.cgi:275-279: 災害王かつ累計人口減少30万人超 (score2 > 3000) のみ「災害の碑」(present[11]) を贈呈
      if (prizeIdx === 9 && bestValue > 3000) {
        bestIsland.presents[11] = (bestIsland.presents[11] ?? 0) + 1;
        logQhakoEvent(ctx, bestIsland, "disasterMonument", bestValue);
      }
    }
  });

  // Perl hako-turn.cgi:6990-6994: 20T毎に災害王スコアを初期化
  for (const isl of hako.islands) {
    isl.score = 0;
    isl.disasterCount = 0;
  }
}
