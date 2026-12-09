import { countAround, getEstimatedUgOilInFactory, inBounds } from "../hex";
import * as Island from "../Island";
import settings from "../settings";
import { parseWeather } from "../weather";
import type { IslandMemo, TurnContext } from "./context";

export const ORDER_FLAG_STOP_ORE = 1;
export const ORDER_FLAG_STOP_OIL = 2;
export const ORDER_FLAG_STOP_WEAPON = 4;
export const ORDER_FLAGS_PERSIST_MASK = 0xff8; // 下位3ビット(一時フラグ)を除き bit 3..11 のみ永続化
// Perl qhako 5.54 (hako-map.cgi customMain / hako-turn.cgi) 準拠ビット定義
export const ORDER_FLAG_HIDE_EXCHANGE = 8; // bit 3: 更新された取引情報を表示しない
export const ORDER_FLAG_AUTO_MONSTER_MISSILE = 16; // bit 4: 自動怪獣誘導弾発射
export const ORDER_FLAG_MINE_MONEY = 32; // bit 5: 採掘場は資金を生産する (OFF: 鉱石)
export const ORDER_FLAG_BBS_FIRST = 64; // bit 6: 開発画面で観光者通信→近況の順にする
export const ORDER_FLAG_FACTORY_MONEY = 128; // bit 7: 工場は資金を生産する (OFF: 兵器)
export const ORDER_FLAG_KEEP_WEATHER_ABORT = 512; // bit 9: 天候不順中止命令を残す (最大10回)
export const ORDER_FLAG_FIRE_AUTO_RECOVER = 1024; // bit 10: 消防署火災自動復旧
export const ORDER_FLAG_OIL_MONEY = 2048; // bit 11: 油田は資金を生産する (OFF: 原油)

export interface QhakoEconomyMeta {
  slumPop: number;
  goldenAge: boolean;
  fujiEventBonus: number;
  trumpFlags: boolean[];
  towerD: number;
  hasTreasureShip: boolean;
  ugOilProcessedInEconomy: boolean;
  missileK: number;
  displus: number;
  harvestEvent?: "greatHarvest" | "goodHarvest" | "badHarvest";
}

export interface QhakoIncomeOptions {
  rankIndex?: number;
  turn?: number;
  memo?: IslandMemo;
  logEvent?: TurnContext["logEvent"];
}

const economyMetaStore = new WeakMap<Island.Island, QhakoEconomyMeta>();

export function getQhakoEconomyMeta(
  island: Island.Island,
): QhakoEconomyMeta | undefined {
  return economyMetaStore.get(island);
}

function countActiveUndergroundResources(island: Island.Island): {
  ugOilFactory: number;
  ugBases: number;
} {
  let ugOilFactory = 0;
  let ugBases = 0;
  for (const slot of island.underground) {
    if (
      !inBounds(slot.x, slot.y) ||
      island.lands[slot.x]?.[slot.y]?.kind !== Island.lands.Dokan
    ) {
      continue;
    }
    for (const row of slot.grid) {
      for (const cell of row) {
        if (cell.kind === 8) {
          ugOilFactory += cell.value;
        } else if (cell.kind === 7) {
          ugBases++;
        }
      }
    }
  }
  return { ugOilFactory, ugBases };
}

function countBonusFacilities(
  island: Island.Island,
  randomFn: (n: number) => number,
): {
  slumPop: number;
  bigcityCount: number;
  commerceBonus: number;
  windmillFarmBonus: number;
  fujiEventBonus: number;
  trumpFlags: boolean[];
  hasTreasureShip: boolean;
  surfaceMissileK: number;
  yousyoku: number;
} {
  let slumPop = 0;
  let bigcityCount = 0;
  let commerceBonus = 0;
  let windmillFarmBonus = 0;
  let fujiEventBonus = 0;
  const trumpFlags = Array<boolean>(16).fill(false);
  let hasTreasureShip = false;
  let surfaceMissileK = 0;
  let yousyoku = 0;

  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      const cell = island.lands[x]?.[y];
      if (!cell) continue;
      if (cell.kind === Island.lands.Slum) {
        // Perl hako-turn.cgi:9487-9494: スラム規模130以上は通常都市へ自動復帰
        if (cell.value >= 130) {
          cell.kind = Island.lands.Town;
        } else {
          slumPop += cell.value;
        }
      } else if (cell.kind === Island.lands.Bigcity) {
        bigcityCount++;
      } else if (cell.kind === Island.lands.Farm) {
        // 風車が周囲2hexにあれば農場生産力2倍
        if (countAround(island.lands, x, y, Island.lands.Windmill, 19) > 0) {
          windmillFarmBonus += Math.max(10, cell.value);
        }
      } else if (
        cell.kind === Island.lands.Base ||
        cell.kind === Island.lands.Sbase ||
        (cell.kind === Island.lands.Defence && cell.value === 3)
      ) {
        surfaceMissileK++;
      } else if (cell.kind === Island.lands.Casino) {
        // カジノ: Perl hako-turn.cgi:5334 準拠 random(150) - 50 (-50〜+99億)
        commerceBonus += randomFn(150) - 50;
      } else if (
        cell.kind === Island.lands.Expo ||
        cell.kind === Island.lands.Stadium ||
        cell.kind === Island.lands.Dome ||
        cell.kind === Island.lands.Amusement ||
        cell.kind === Island.lands.Airport ||
        cell.kind === Island.lands.Zoo
      ) {
        // Perl hako-turn.cgi:5328-5331: 博覧会・スタジアム・ドーム・遊園地・空港・動物園は一律+40億
        commerceBonus += 40;
      } else if (cell.kind === Island.lands.Fuji) {
        // Perl (hako-turn.cgi:9532-9534): 富士山1マスごとに event += 2（3マス構造で最大+6、固定収入なし）
        fujiEventBonus += 2;
      } else if (cell.kind === Island.lands.Trump) {
        // Perl (hako-turn.cgi:9535-9538): トランプ番号ごとのフラグ配列を集計（固定収入なし）
        if (cell.value >= 1 && cell.value <= 14) {
          trumpFlags[cell.value] = true;
        }
      } else if (cell.kind === Island.lands.TreasureS) {
        hasTreasureShip = true;
      } else if (cell.kind === Island.lands.Sea && cell.value >= 10) {
        // Perl estimateE (hako-turn.cgi:9646-9648): 養殖場 ($yousyoku)
        yousyoku += cell.value;
      }
    }
  }
  return {
    slumPop,
    bigcityCount,
    commerceBonus,
    windmillFarmBonus,
    fujiEventBonus,
    trumpFlags,
    hasTreasureShip,
    surfaceMissileK,
    yousyoku,
  };
}

/**
 * qhako 5資源経済チェーン (Perl hako-turn.cgi:615-726 準拠):
 * スラム人口除外、人口10万未満商業ビル無効、港による工場底上げ、
 * 労働優先度（食料 → 鉱石 → 合成石油 → 兵器[鉱石・原油消費] → 資金）、
 * evil 毎ターン増減・黄金期、上限超過時の自動換金レートおよび負資金 0 クランプ。
 */
export function applyQhakoIncome(
  island: Island.Island,
  randomFn: (n: number) => number = (n) => Math.floor(Math.random() * n),
  options?: QhakoIncomeOptions,
): QhakoEconomyMeta {
  const {
    slumPop,
    bigcityCount,
    commerceBonus,
    windmillFarmBonus,
    fujiEventBonus,
    trumpFlags,
    hasTreasureShip,
    surfaceMissileK,
    yousyoku,
  } = countBonusFacilities(island, randomFn);

  const { ugOilFactory, ugBases } = countActiveUndergroundResources(island);
  const missileK = surfaceMissileK + ugBases;

  // Perl (hako-turn.cgi:646-657): evil の毎ターン増減と黄金期判定
  if (missileK === 0) {
    island.evil = Math.max(0, island.evil - 2);
  } else if (island.evil < 10) {
    island.evil = 10;
  }
  let goldenAge = false;
  if (island.evil > 10000) {
    island.evil -= 1000;
    goldenAge = true;
  } else if (island.evil > 300) {
    island.evil = 300;
  }

  // Perl (hako-turn.cgi:659-660): 保護国かつ順位点40以上は地震確率+0.5% (prepare2++)
  if (island.evil === 0 && island.rankPoint >= 40 && options?.memo) {
    options.memo.prepare2++;
  }

  // Perl (hako-turn.cgi:662-672): 上位5島資金ボーナス(100T超)・上位10島順位点・ターン杯リセット
  const rankIndex = options?.rankIndex;
  const turn = options?.turn ?? 0;
  if (rankIndex !== undefined && rankIndex >= 0) {
    if (rankIndex < 5 && turn > 100) {
      island.money += 100 - rankIndex * 20;
    }
    if (rankIndex < 10) {
      island.rankPoint += 10 - rankIndex;
    }
  }
  if (turn > 0 && turn % settings.turnPrizeUnit === 0) {
    island.rankPoint = 0;
  }

  // スラム人口を労働力から除外 (Perl L625)
  let remainingPop = Math.max(0, island.pop - slumPop);

  // Perl estimateS (hako-turn.cgi:9550-9556, 9573, 9585):
  // 収入フェーズの通常工場枠に地下合成石油工場 ($HugOil) は含めない。
  // estimateIsland() (estimateE 相当) が island.factory へ合算済みの場合のみ差し引く。
  const baseFactory = Math.max(
    0,
    island.factory - getEstimatedUgOilInFactory(island),
  );

  // 商業過剰フラグ towerD (Perl hako-turn.cgi:9564-9568 estimateS 準拠)
  // 条件判定は (baseFactory + port + oilfactory) * 2 < tower、算出式は baseFactory + port を差し引く
  let towerD = 0;
  if (
    (baseFactory + island.port + ugOilFactory) * 2 < island.tower &&
    island.pop >= 2000
  ) {
    towerD = 1001 + island.tower - baseFactory - island.port;
  } else if (island.tower === 0 && island.pop >= 2000) {
    towerD = 1000;
  }

  // Perl hako-turn.cgi:627-637: 天候 whp は大豊作・豊作の発動条件のみ（生産倍率補正なし）
  const weather = parseWeather(island.weather);

  // Perl (hako-turn.cgi:627-637): 大豊作(1%, x4) / 豊作(5%, x2) / 凶作(4%, x0) + whp条件 (1 < whp < 8)
  const agRoll = randomFn(1000);
  let harvestMult = 1;
  let harvestEvent: QhakoEconomyMeta["harvestEvent"];
  const vgHarvest = settings.disVGHarvest;
  const gHarvest = settings.disGHarvest;
  const bHarvest = settings.disBHarvest;
  if (agRoll < vgHarvest && weather.whp > 1 && weather.whp < 8) {
    harvestMult = 4;
    harvestEvent = "greatHarvest";
  } else if (
    agRoll < vgHarvest + gHarvest &&
    weather.whp > 1 &&
    weather.whp < 8
  ) {
    harvestMult = 2;
    harvestEvent = "goodHarvest";
  } else if (agRoll < vgHarvest + gHarvest + bHarvest) {
    harvestMult = 0;
    harvestEvent = "badHarvest";
  }
  if (harvestEvent && options?.logEvent) {
    options.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: harvestEvent,
        island: island.name,
      },
      island.id,
    );
  }

  // 人口10万(1000)未満は商業ビル無効 (Perl L675)
  let tower = remainingPop < 1000 ? 0 : island.tower;
  // 港による工場底上げ（最大2倍まで、地下合成石油工場は含めない）(Perl L677-682)
  let factory = baseFactory + Math.min(baseFactory, island.port);
  let mountain = island.mountain;

  // 採掘場・工場の資金振替 (Perl L683-692)
  const mineProducesMoney = (island.orderFlags & ORDER_FLAG_MINE_MONEY) !== 0;
  const factoryProducesMoney =
    (island.orderFlags & ORDER_FLAG_FACTORY_MONEY) !== 0;
  if (mineProducesMoney) {
    tower += mountain;
    mountain = 0;
  }
  if (factoryProducesMoney) {
    tower += factory;
    factory = 0;
  }

  let ugOilProcessedInEconomy = false;

  // 1. 食料生産（農場・巨大農場・海底農場は10倍、養殖場 yousyoku は1倍: Perl hako-turn.cgi:618）
  void windmillFarmBonus;
  const farmCap = island.farm * 10 + island.sfarm + yousyoku;
  if (remainingPop > farmCap) {
    island.food += Math.trunc(farmCap * harvestMult);
    remainingPop -= farmCap;

    // 2. 鉱石生産（採掘場: mountain*10 労働消費で +mountain、不足時は int(pop/10)）
    if ((island.orderFlags & ORDER_FLAG_STOP_ORE) === 0) {
      if (mountain > 0) {
        if (remainingPop > mountain * 10) {
          island.ore += mountain;
          remainingPop -= mountain * 10;
        } else {
          island.ore += Math.floor(remainingPop / 10);
          remainingPop = 0;
        }
      }
    }

    // 3. 合成石油（Perl L700-705: 地下合成石油が労働30*oilfactory＋鉱石消費で原油生産）
    const oilFactory = Math.floor(ugOilFactory / 3);
    if ((island.orderFlags & ORDER_FLAG_STOP_OIL) === 0) {
      if (
        oilFactory > 0 &&
        remainingPop > oilFactory * 30 &&
        island.ore > oilFactory
      ) {
        island.ore -= oilFactory;
        island.oil += oilFactory;
        remainingPop -= oilFactory * 30;
        ugOilProcessedInEconomy = true;
      }
    }

    // 4. 兵器・資金生産（Perl hako-turn.cgi:706-717）
    // remainingPop > factory * 10: 兵器生産(鉱石・原油消費) + 資金 += min(int((pop - produced) / 10), tower)
    // else (remainingPop <= factory * 10): 兵器生産なし + 資金 += int(pop / 10)（tower 上限なし）
    let workIncome = 0;
    if (remainingPop > factory * 10) {
      let produced = 0;
      if ((island.orderFlags & ORDER_FLAG_STOP_WEAPON) === 0 && factory > 0) {
        produced = Math.min(factory, island.ore, island.oil);
        if (produced > 0) {
          island.ore -= produced;
          island.oil -= produced;
          island.weapon += produced;
        }
      }
      workIncome = Math.min(Math.floor((remainingPop - produced) / 10), tower);
    } else {
      workIncome = Math.floor(remainingPop / 10);
    }

    // 5. 資金生産（残余労働 + 対象施設収入; 港の直接資金収入なし、負資金クランプはターン末尾 capAndConvertResources で実施）
    island.money += workIncome + commerceBonus;
  } else {
    // 農業だけで手一杯の場合（全員野良仕事）
    island.food += Math.trunc(remainingPop * harvestMult);
    remainingPop = 0;
    island.money += commerceBonus;
  }

  // 食料消費（Perl hako-turn.cgi:725 + 5337: $HbigcityFood==0 のとき大都市1マスあたり400追加消費、Hugecity追加消費なし）
  const bigcityExtra = settings.bigcityFood ? 0 : bigcityCount * 400;
  island.food = Math.trunc(
    island.food - island.pop * settings.eatenFood - bigcityExtra,
  );

  // Perl hako-turn.cgi:4877, 4883: 宝船 displus=70、黄金期 displus=150
  const displus = goldenAge ? 150 : hasTreasureShip ? 70 : 0;
  const meta: QhakoEconomyMeta = {
    slumPop,
    goldenAge,
    fujiEventBonus,
    trumpFlags,
    towerD,
    hasTreasureShip,
    ugOilProcessedInEconomy,
    missileK,
    displus,
    harvestEvent,
  };
  economyMetaStore.set(island, meta);
  return meta;
}

/**
 * Perl (hako-turn.cgi:6915-6941) 準拠:
 * 上限超過時の換金レート: 鉱石×1、原油×2、兵器×6、食料/10。負資金 0 クランプ。
 */
export function capAndConvertResources(island: Island.Island): void {
  if (island.ore > settings.maxOre) {
    island.money += island.ore - settings.maxOre;
    island.ore = settings.maxOre;
  }
  if (island.oil > settings.maxOil) {
    island.money += (island.oil - settings.maxOil) * 2;
    island.oil = settings.maxOil;
  }
  if (island.weapon > settings.maxWeapon) {
    island.money += (island.weapon - settings.maxWeapon) * 6;
    island.weapon = settings.maxWeapon;
  }
  if (island.food > settings.maxFood) {
    island.money += Math.trunc((island.food - settings.maxFood) / 10);
    island.food = settings.maxFood;
  }
  if (island.money > settings.maxMoney) {
    island.money = settings.maxMoney;
  } else if (island.money < 0) {
    island.money = 0;
  }
}
