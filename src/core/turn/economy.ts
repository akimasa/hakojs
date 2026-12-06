import { countAround } from "../hex";
import * as Island from "../Island";
import settings from "../settings";

export const ORDER_FLAG_STOP_ORE = 1;
export const ORDER_FLAG_STOP_OIL = 2;
export const ORDER_FLAG_STOP_WEAPON = 4;
export const ORDER_FLAG_BANK_INTEREST = 8;

function countBonusFacilities(island: Island.Island): {
  bigcityCount: number;
  hugecityCount: number;
  commerceBonus: number;
  windmillFarmBonus: number;
} {
  let bigcityCount = 0;
  let hugecityCount = 0;
  let commerceBonus = 0;
  let windmillFarmBonus = 0;
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      const cell = island.lands[x]?.[y];
      if (!cell) continue;
      if (cell.kind === Island.lands.Bigcity) {
        bigcityCount++;
      } else if (cell.kind === Island.lands.Hugecity) {
        hugecityCount++;
      } else if (cell.kind === Island.lands.Farm) {
        // 風車が周囲2hexにあれば農場生産力2倍
        if (countAround(island.lands, x, y, Island.lands.Windmill, 19) > 0) {
          windmillFarmBonus += Math.max(10, cell.value);
        }
      } else if (cell.kind === Island.lands.Tcity) {
        commerceBonus += 25;
      } else if (cell.kind === Island.lands.Fuji) {
        commerceBonus += 30;
      } else if (cell.kind === Island.lands.Flower) {
        commerceBonus += 5;
      } else if (cell.kind === Island.lands.Trump) {
        commerceBonus += Math.min(20, cell.value);
      } else if (
        cell.kind === Island.lands.Stadium ||
        cell.kind === Island.lands.Amusement ||
        cell.kind === Island.lands.Casino ||
        cell.kind === Island.lands.Dome ||
        cell.kind === Island.lands.Airport ||
        cell.kind === Island.lands.Zoo ||
        cell.kind === Island.lands.Expo
      ) {
        commerceBonus += 15;
      }
    }
  }
  return { bigcityCount, hugecityCount, commerceBonus, windmillFarmBonus };
}

/**
 * qhako 5資源経済チェーン:
 * 労働優先度（食料 → 鉱石 → 石油 → 兵器 → 資金）および上限自動換金。
 */
export function applyQhakoIncome(island: Island.Island): void {
  let remainingPop = Math.max(0, island.pop);
  const { bigcityCount, hugecityCount, commerceBonus, windmillFarmBonus } =
    countBonusFacilities(island);

  // 1. 食料生産（農場 + 海底農場 + 風車周囲2hex農場2倍ボーナス）
  const farmCap = (island.farm + island.sfarm + windmillFarmBonus) * 10;
  const farmLabor = Math.min(remainingPop, farmCap);
  island.food += farmLabor;
  remainingPop -= farmLabor;

  // 2. 鉱石生産（採掘場、停止フラグで無効化可）
  if ((island.orderFlags & ORDER_FLAG_STOP_ORE) === 0 && island.mountain > 0) {
    const oreWorkers = Math.min(remainingPop, island.mountain * 2);
    island.ore += Math.floor(oreWorkers / 10);
    remainingPop -= oreWorkers;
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

  // 5. 資金生産（残余労働 + 商業施設 + 銀行利息 + 港 + プレゼント施設）
  const industrialCap = island.factory + island.tower + island.port * 20;
  const workIncome = Math.min(Math.floor(remainingPop / 10), industrialCap);
  const bankInterest =
    island.bank > 0
      ? Math.min(2000, Math.floor(island.money * 0.01 * island.bank))
      : 0;
  island.money += workIncome + bankInterest + island.port * 10 + commerceBonus;

  // 食料消費（大都市・超巨大都市は追加消費）
  const extraFood = (bigcityCount + hugecityCount * 2) * 20;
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
