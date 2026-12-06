import type { Island } from "./Island";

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

export function parseWeather(code: number): ParsedWeather {
  let lv = code;
  if (!Number.isFinite(lv) || lv < 0 || lv > 5559) {
    lv = 1114;
  }
  const dayAfter = Math.min(5, Math.max(0, Math.floor(lv / 1000)));
  const rem1 = lv - dayAfter * 1000;
  const tomorrow = Math.min(5, Math.max(0, Math.floor(rem1 / 100)));
  const rem2 = rem1 - tomorrow * 100;
  const today = Math.min(5, Math.max(0, Math.floor(rem2 / 10)));
  const whp = Math.min(9, Math.max(0, rem2 - today * 10));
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

export function getSeasonMonth(turn: number): number {
  if (turn <= 0) return 1;
  return ((turn - 1) % 12) + 1;
}

export function isWinterMonth(turn: number): boolean {
  const month = getSeasonMonth(turn);
  return month === 12 || month <= 3;
}

export function advanceWeather(
  island: Island,
  random: (n: number) => number,
): void {
  const parsed = parseWeather(island.weather);
  const nextToday = parsed.tomorrow;
  const nextTomorrow = parsed.dayAfter;
  const nextDayAfter = Math.min(5, Math.max(0, random(6)));

  let whp = parsed.whp;
  if (nextToday === WEATHER_CLEAR) {
    whp = Math.max(0, whp - 2);
  } else if (nextToday === WEATHER_SUNNY) {
    whp = Math.max(0, whp - 1);
  } else if (nextToday === WEATHER_RAIN) {
    whp = Math.min(9, whp + 1);
  } else if (nextToday === WEATHER_HEAVY_RAIN) {
    whp = Math.min(9, whp + 2);
  }

  island.weather = encodeWeather(nextDayAfter, nextTomorrow, nextToday, whp);
  island.weatherHistory.push(nextToday);
  if (island.weatherHistory.length > 10) {
    island.weatherHistory = island.weatherHistory.slice(
      island.weatherHistory.length - 10,
    );
  }
}

export type IslandOpinionKey =
  | "lowForest"
  | "highSea"
  | "commerceOver"
  | "commerceUnder"
  | "lowFood"
  | "lowSafety"
  | "pollutionWarn";

export function evaluateIslandOpinions(island: Island): IslandOpinionKey[] {
  const opinions: IslandOpinionKey[] = [];
  const area = Math.max(1, island.area);
  if (island.forest * 10 < area) {
    opinions.push("lowForest");
  }
  if (area < 30) {
    opinions.push("highSea");
  }
  if (island.tower > island.pop / 2 && island.tower > 10) {
    opinions.push("commerceOver");
  } else if (island.pop >= 500 && island.tower === 0) {
    opinions.push("commerceUnder");
  }
  if (island.food < island.pop * 2) {
    opinions.push("lowFood");
  }
  if (
    island.pop >= 800 &&
    (island.fireStation === 0 || island.police === 0 || island.hospital === 0)
  ) {
    opinions.push("lowSafety");
  }
  if (island.factory > island.forest * 20 && island.factory > 50) {
    opinions.push("pollutionWarn");
  }
  return opinions;
}
