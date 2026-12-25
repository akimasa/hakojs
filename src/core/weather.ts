import type { Island } from "./Island";
import { lands } from "./lands";
import settings, { isQhakoRuleset } from "./settings";

// 天候種別: 0=快晴, 1=晴れ, 2=曇り, 3=濃霧, 4=雨, 5=大雨
export const WEATHER_CLEAR = 0;
export const WEATHER_SUNNY = 1;
export const WEATHER_CLOUDY = 2;
export const WEATHER_FOG = 3;
export const WEATHER_RAIN = 4;
export const WEATHER_HEAVY_RAIN = 5;

export interface ParsedWeather {
  today: number;
  tomorrow: number;
  dayAfter: number;
  whp: number;
}

export interface WeatherTurnFlags {
  prevToday: number;
  prevWhp: number;
  floodTriggered: boolean;
  floodFoodLoss?: number;
  droughtTriggered: boolean;
  rainForestGrowth: boolean;
  teruteruReserve: 0 | 1 | 2;
}

const weatherTurnFlagsMap = new WeakMap<Island, WeatherTurnFlags>();

export function getWeatherTurnFlags(
  island: Island,
): WeatherTurnFlags | undefined {
  return weatherTurnFlagsMap.get(island);
}

export function setWeatherTurnFlags(
  island: Island,
  flags: WeatherTurnFlags,
): void {
  weatherTurnFlagsMap.set(island, flags);
}

export function consumeWeatherTurnFlags(
  island: Island,
): WeatherTurnFlags | undefined {
  const flags = weatherTurnFlagsMap.get(island);
  weatherTurnFlagsMap.delete(island);
  return flags;
}

export function parseWeather(code: number): ParsedWeather {
  let lv = code;
  if (!Number.isFinite(lv) || lv < 0 || lv > 5559) {
    lv = 1114;
  }
  const rawDayAfter = Math.floor(lv / 1000);
  const rem1 = lv - rawDayAfter * 1000;
  const rawTomorrow = Math.floor(rem1 / 100);
  const rem2 = rem1 - rawTomorrow * 100;
  const rawToday = Math.floor(rem2 / 10);
  const rawWhp = rem2 - rawToday * 10;

  // Perl hako-main.cgi:2226-2238: 各桁が 6 以上の不正値は 1 (晴れ) へクランプ
  const dayAfter =
    rawDayAfter >= 6 || rawDayAfter < 0 ? WEATHER_SUNNY : rawDayAfter;
  const tomorrow =
    rawTomorrow >= 6 || rawTomorrow < 0 ? WEATHER_SUNNY : rawTomorrow;
  const today = rawToday >= 6 || rawToday < 0 ? WEATHER_SUNNY : rawToday;
  const whp = Math.min(9, Math.max(0, rawWhp));
  return { today, tomorrow, dayAfter, whp };
}

export function encodeWeather(
  dayAfter: number,
  tomorrow: number,
  today: number,
  whp: number,
): number {
  const d2 = Math.min(5, Math.max(0, Math.trunc(dayAfter)));
  const d1 = Math.min(5, Math.max(0, Math.trunc(tomorrow)));
  const d0 = Math.min(5, Math.max(0, Math.trunc(today)));
  const w = Math.min(9, Math.max(0, Math.trunc(whp)));
  return d2 * 1000 + d1 * 100 + d0 * 10 + w;
}

// Perl hako-turn.cgi:35: $Hmonth = ($HislandTurn % 12) + 1;
export function getSeasonMonth(turn: number): number {
  if (turn < 0) return 1;
  return (turn % 12) + 1;
}

// Perl hako-turn.cgi:45: 冬季 (month < 4 || month > 11)
export function isWinterMonth(turn: number): boolean {
  const month = getSeasonMonth(turn);
  return month < 4 || month > 11;
}

function computeForestRateAndTenki(island: Island): {
  forestRate: number;
  tenki: number;
} {
  const size = settings.islandSize;
  const stride = isQhakoRuleset() ? 100 : 10;
  let forestTiles = 0;
  let tenki = 0;

  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      const cell = island.lands[x]?.[y];
      if (!cell) continue;
      if (
        cell.kind === lands.Forest ||
        cell.kind === lands.Monument ||
        cell.kind === lands.SMonument ||
        cell.kind === lands.Flower ||
        cell.kind === lands.Park
      ) {
        forestTiles++;
      } else if (cell.kind === lands.Monster) {
        const mKind = Math.floor(cell.value / stride);
        if (mKind === 28) {
          // てるてるいのら: 晴れ方向
          tenki--;
        } else if (mKind === 29) {
          // 逆さてるてる: 雨方向
          tenki++;
        }
      }
    }
  }

  const area = island.area;
  const forestRate = area <= 0 ? 7 : Math.trunc((forestTiles * 100) / area);
  return { forestRate, tenki };
}

export function advanceWeather(
  island: Island,
  random: (n: number) => number,
  /** ターン開始時の集計 (Perl の $island->{'forest'}, {'tenki'})。省略時は今の地形から数える */
  start?: { forestRate: number; tenki: number },
): void {
  const parsed = parseWeather(island.weather);
  const prevToday = parsed.today;
  const prevWhp = parsed.whp;

  // Perl hako-turn.cgi:4624: 雨・濃霧で保水力 < 8 なら 1/4 で森が潤う
  const rainForestGrowth =
    island.id <= 90 &&
    (prevToday === WEATHER_FOG || prevToday === WEATHER_RAIN) &&
    prevWhp < 8 &&
    random(4) === 0;

  // Perl hako-turn.cgi:4639-4641: 天候予報の確率遷移 (90% / 70%)
  const nextToday =
    random(10) > 0 ? parsed.tomorrow : Math.min(5, Math.max(0, random(6)));
  const nextTomorrow =
    random(10) >= 3 ? parsed.dayAfter : Math.min(5, Math.max(0, random(6)));
  const nextDayAfter =
    random(12) === 0 ? WEATHER_SUNNY : Math.min(5, Math.max(0, random(6)));

  // Perl hako-turn.cgi:4643-4645: Battle Field ($id > 90) は保水力・洪水・日照り計算を通らず random(10) で天候更新
  if (island.isBattleField || island.id > 90) {
    const bfWhp = Math.min(9, Math.max(0, random(10)));
    setWeatherTurnFlags(island, {
      prevToday,
      prevWhp,
      floodTriggered: false,
      floodFoodLoss: 0,
      droughtTriggered: false,
      rainForestGrowth: false,
      teruteruReserve: 0,
    });
    island.weather = encodeWeather(
      nextDayAfter,
      nextTomorrow,
      nextToday,
      bfWhp,
    );
    // Perl hako-turn.cgi:4628-4637: 遷移前（当ターン適用されていた天候）を先頭に記録し最大11件保持
    island.weatherHistory.unshift(prevToday);
    if (island.weatherHistory.length > 11) {
      island.weatherHistory = island.weatherHistory.slice(0, 11);
    }
    return;
  }

  // Perl hako-turn.cgi:4714-4755: 森割合 + 気象衛星(eis0) + てるてる補正で保水力 whp 算出
  const { forestRate, tenki } = start ?? computeForestRateAndTenki(island);
  let fp = forestRate;
  if ((island.satellites[0] ?? 0) > 0) {
    fp += 5;
  }

  let wp = 2;
  if (fp >= 10) {
    if (random(2) === 0) {
      wp = 1;
    }
  } else if (fp === 4) {
    wp = 3;
  } else if (fp < 2) {
    wp = 5;
  } else if (fp < 4) {
    wp = 4;
  }

  let whp = prevWhp + tenki;
  if (nextToday === WEATHER_HEAVY_RAIN) {
    if (whp < 4) whp++;
    whp += wp;
  } else if (nextToday === WEATHER_RAIN) {
    if (whp < 4) whp++;
    whp += Math.trunc(wp / 2);
  } else if (nextToday === WEATHER_CLEAR) {
    if (whp > 5) whp--;
    whp -= wp;
  } else if (nextToday === WEATHER_SUNNY) {
    if (whp > 6) whp--;
    whp -= Math.trunc(wp / 2);
  } else {
    if (whp > 6) {
      whp--;
    } else if (whp < 3) {
      whp++;
    }
  }

  // 森が20%以上だと特別に湿度を安定化
  if (fp >= 20) {
    if (whp > 6) {
      whp--;
    } else if (whp < 3) {
      whp++;
    }
  }

  // Perl hako-turn.cgi:4756-4767: 洪水(whp > 9) / 日照り(whp < 0) 確定判定
  let floodTriggered = false;
  let floodFoodLoss = 0;
  let droughtTriggered = false;
  let teruteruReserve: 0 | 1 | 2 = 0;

  if (whp > 9) {
    floodTriggered = true;
    // Perl hako-turn.cgi:4758: 洪水確定時に即座に食料10%減を適用（直後の食糧不足判定に反映）
    floodFoodLoss = Math.trunc(island.food * 0.1);
    island.food -= floodFoodLoss;
    whp = 8;
    if (island.pop >= settings.disMonsBorder1 && random(12) === 0) {
      teruteruReserve = 1; // てるてるいのら予約
    }
  } else if (whp < 0) {
    droughtTriggered = true;
    whp = 1;
    if (island.pop >= settings.disMonsBorder1 && random(12) === 0) {
      teruteruReserve = 2; // 逆さてるてる予約
    }
  }

  setWeatherTurnFlags(island, {
    prevToday,
    prevWhp,
    floodTriggered,
    floodFoodLoss,
    droughtTriggered,
    rainForestGrowth,
    teruteruReserve,
  });

  island.weather = encodeWeather(nextDayAfter, nextTomorrow, nextToday, whp);
  // Perl hako-turn.cgi:4628-4637: 遷移前（当ターン適用されていた天候）を先頭に記録し最大11件保持
  island.weatherHistory.unshift(prevToday);
  if (island.weatherHistory.length > 11) {
    island.weatherHistory = island.weatherHistory.slice(0, 11);
  }
}

export type IslandOpinionKey =
  | "lowForest"
  | "lowForestProtest"
  | "highSea"
  | "areaOver"
  | "commerceOver"
  | "commerceUnder"
  | "seaPopOver"
  | "lowFood"
  | "lowSafety"
  | "pollutionWarn";

export interface EvaluateIslandOpinionsOptions {
  forestRate?: number;
  seaRate?: number;
  towerD?: number;
  kaiteiPop?: boolean;
  random?: (n: number) => number;
}

/**
 * Perl hako-turn.cgi:6943-6959 準拠の島民意見・助言メッセージ 2枠判定 ($iken, $iken2)。
 * - 枠1 ($iken): 森<5% (1/5), 森<4% (1/3), 海底系 > HdisKLimit(50)
 * - 枠2 ($iken2): area > HdisFallBorder, towerD > 1000, towerD > 0, kaiteipop==1 && area>0
 */
export function evaluateIslandOpinions(
  island: Island,
  options?: EvaluateIslandOpinionsOptions,
): IslandOpinionKey[] {
  const opinions: IslandOpinionKey[] = [];
  const rand =
    options?.random ?? ((n: number) => Math.floor(Math.random() * n));
  const forestRate =
    options?.forestRate ??
    (island.area > 0 ? Math.trunc((island.forest * 100) / island.area) : 0);
  const seaRate = options?.seaRate ?? 0;
  const towerD =
    options?.towerD ??
    ((island.factory + island.port) * 2 < island.tower && island.pop >= 2000
      ? 1001 + island.tower - island.factory - island.port
      : island.tower === 0 && island.pop >= 2000
        ? 1000
        : 0);
  const kaiteiPop = options?.kaiteiPop ?? false;

  // 枠1 ($iken)
  if (forestRate < 5 && rand(5) === 0) {
    opinions.push("lowForest");
  } else if (forestRate < 4 && rand(3) === 0) {
    opinions.push("lowForestProtest");
  } else if (seaRate > settings.disKLimit) {
    opinions.push("highSea");
  }

  // 枠2 ($iken2)
  if (island.area > settings.disFallBorder) {
    opinions.push("areaOver");
  } else if (towerD > 1000) {
    opinions.push("commerceOver");
  } else if (towerD > 0) {
    opinions.push("commerceUnder");
  } else if (kaiteiPop && island.area > 0) {
    opinions.push("seaPopOver");
  }

  return opinions;
}
