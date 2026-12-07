import { countAround } from "../hex";
import * as Island from "../Island";
import settings from "../settings";
import {
  parseWeather,
  WEATHER_CLEAR,
  WEATHER_FOG,
  WEATHER_HEAVY_RAIN,
  WEATHER_SUNNY,
} from "../weather";

export const ORDER_FLAG_STOP_ORE = 1;
export const ORDER_FLAG_STOP_OIL = 2;
export const ORDER_FLAG_STOP_WEAPON = 4;
export const ORDER_FLAG_BANK_INTEREST = 8;

function countBonusFacilities(
  island: Island.Island,
  randomFn: (n: number) => number,
): {
  bigcityPop: number;
  hugecityCount: number;
  commerceBonus: number;
  windmillFarmBonus: number;
  bankDepositInterest: number;
  seiseiBonusMoney: number;
  seiseiBonusOre: number;
} {
  let bigcityPop = 0;
  let hugecityCount = 0;
  let commerceBonus = 0;
  let windmillFarmBonus = 0;
  let bankDepositInterest = 0;
  let seiseiBonusMoney = 0;
  let seiseiBonusOre = 0;

  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      const cell = island.lands[x]?.[y];
      if (!cell) continue;
      if (cell.kind === Island.lands.Bigcity) {
        bigcityPop += cell.value;
      } else if (cell.kind === Island.lands.Hugecity) {
        hugecityCount++;
      } else if (cell.kind === Island.lands.Farm) {
        // 風車が周囲2hexにあれば農場生産力2倍
        if (countAround(island.lands, x, y, Island.lands.Windmill, 19) > 0) {
          windmillFarmBonus += Math.max(10, cell.value);
        }
      } else if (cell.kind === Island.lands.Bank) {
        // 銀行マス個別預金額(value)に応じた利息計算＆複利成長
        const deposit = Math.max(0, cell.value);
        if (deposit > 0) {
          bankDepositInterest += Math.min(500, deposit * 5);
          if (cell.value < 200) {
            cell.value = Math.min(200, cell.value + 1);
          }
        } else {
          bankDepositInterest += Math.min(500, Math.floor(island.money * 0.01));
        }
      } else if (cell.kind === Island.lands.Seisei) {
        // 精製場レベル別(石炭<50 / 銅<100 / 金>=100)の資源・資金ボーナス
        if (cell.value >= 100) {
          seiseiBonusMoney += 40;
          seiseiBonusOre += 3;
        } else if (cell.value >= 50) {
          seiseiBonusMoney += 20;
          seiseiBonusOre += 2;
        } else {
          seiseiBonusOre += 1;
        }
      } else if (cell.kind === Island.lands.Casino) {
        // カジノ: Perl原本準拠のランダム収支 (+100〜-50億)
        commerceBonus += randomFn(151) - 50;
      } else if (
        cell.kind === Island.lands.Airport ||
        cell.kind === Island.lands.Expo
      ) {
        // 空港・博覧会: 固定収入40億
        commerceBonus += 40;
      } else if (cell.kind === Island.lands.Tcity) {
        commerceBonus += 25;
      } else if (cell.kind === Island.lands.Fuji) {
        commerceBonus += 30;
      } else if (cell.kind === Island.lands.Flower) {
        // 花12種(0..11)＋サボテン(12)の個体別ボーナス
        commerceBonus += cell.value === 12 ? 12 : 4 + (cell.value % 6);
      } else if (cell.kind === Island.lands.Trump) {
        // トランプ: ジョーカー(14)は特大ランダム収支、1..13は数字に応じた収入
        commerceBonus +=
          cell.value === 14
            ? randomFn(81) - 20
            : Math.min(26, Math.max(2, cell.value * 2));
      } else if (
        cell.kind === Island.lands.Stadium ||
        cell.kind === Island.lands.Amusement ||
        cell.kind === Island.lands.Dome ||
        cell.kind === Island.lands.Zoo
      ) {
        commerceBonus += 15;
      }
    }
  }
  return {
    bigcityPop,
    hugecityCount,
    commerceBonus,
    windmillFarmBonus,
    bankDepositInterest,
    seiseiBonusMoney,
    seiseiBonusOre,
  };
}

/**
 * qhako 5資源経済チェーン:
 * 労働優先度（食料 → 鉱石 → 石油 → 兵器 → 資金）および天候補正・上限自動換金。
 */
export function applyQhakoIncome(
  island: Island.Island,
  randomFn: (n: number) => number = (n) => Math.floor(Math.random() * n),
): void {
  let remainingPop = Math.max(0, island.pop);
  const {
    bigcityPop,
    hugecityCount,
    commerceBonus,
    windmillFarmBonus,
    bankDepositInterest,
    seiseiBonusMoney,
    seiseiBonusOre,
  } = countBonusFacilities(island, randomFn);

  // 天候による生産補正（快晴/晴れ +10%、豪雨/濃霧 -10%）
  const weather = parseWeather(island.weather);
  const weatherFactor =
    weather.today === WEATHER_CLEAR || weather.today === WEATHER_SUNNY
      ? 1.1
      : weather.today === WEATHER_HEAVY_RAIN || weather.today === WEATHER_FOG
        ? 0.9
        : 1.0;

  // 1. 食料生産（農場 + 海底農場 + 風車周囲2hex農場2倍ボーナス）
  const farmCap = (island.farm + island.sfarm + windmillFarmBonus) * 10;
  const farmLabor = Math.min(remainingPop, farmCap);
  island.food += Math.trunc(farmLabor * weatherFactor);
  remainingPop -= farmLabor;

  // 2. 鉱石生産（採掘場＋精製場レベル別ボーナス、停止フラグで無効化可）
  if ((island.orderFlags & ORDER_FLAG_STOP_ORE) === 0) {
    if (island.mountain > 0) {
      const oreWorkers = Math.min(remainingPop, island.mountain * 2);
      island.ore += Math.floor(oreWorkers / 10);
      remainingPop -= oreWorkers;
    }
    island.ore += seiseiBonusOre;
  }

  // 3. 石油生産（精製場、停止フラグで無効化可）
  if ((island.orderFlags & ORDER_FLAG_STOP_OIL) === 0 && island.seisei > 0) {
    const oilWorkers = Math.min(remainingPop, island.seisei * 2);
    island.oil += Math.floor(oilWorkers / 10);
    remainingPop -= oilWorkers;
  }

  // 4. 兵器生産（工場・巨大工場、停止フラグで無効化可）
  if (
    (island.orderFlags & ORDER_FLAG_STOP_WEAPON) === 0 &&
    island.factory > 0
  ) {
    const weaponWorkers = Math.min(remainingPop, island.factory);
    island.weapon += Math.floor(weaponWorkers / 20);
    remainingPop -= weaponWorkers;
  }

  // 5. 資金生産（残余労働 + 商業施設 + 銀行個別利息 + 精製場金/銅 + 港 + プレゼント施設）
  const industrialCap = island.factory + island.tower + island.port * 20;
  const workIncome = Math.trunc(
    Math.min(Math.floor(remainingPop / 10), industrialCap) * weatherFactor,
  );
  const bankInterest = Math.min(2000, bankDepositInterest);
  island.money = Math.max(
    0,
    island.money +
      workIncome +
      bankInterest +
      seiseiBonusMoney +
      island.port * 10 +
      commerceBonus,
  );

  // 食料消費（大都市は通常人口の3倍消費＝追加で2倍分、超巨大都市も追加消費）
  const extraFood = bigcityPop * settings.eatenFood * 2 + hugecityCount * 40;
  island.food = Math.trunc(
    island.food - island.pop * settings.eatenFood - extraFood,
  );

  // 資源上限超過分の自動換金とクランプ
  capAndConvertResources(island);
}

export function capAndConvertResources(island: Island.Island): void {
  if (island.food > settings.maxFood) {
    island.money += Math.trunc((island.food - settings.maxFood) / 10);
    island.food = settings.maxFood;
  }
  if (island.ore > settings.maxOre) {
    island.money += Math.trunc((island.ore - settings.maxOre) / 5);
    island.ore = settings.maxOre;
  }
  if (island.oil > settings.maxOil) {
    island.money += Math.trunc((island.oil - settings.maxOil) / 5);
    island.oil = settings.maxOil;
  }
  if (island.weapon > settings.maxWeapon) {
    island.money += Math.trunc((island.weapon - settings.maxWeapon) / 2);
    island.weapon = settings.maxWeapon;
  }
  if (island.money > settings.maxMoney) {
    island.money = settings.maxMoney;
  }
}
