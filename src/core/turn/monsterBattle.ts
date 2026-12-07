import coms from "../coms";
import type Hakojima from "../Hakojima";
import type * as Island from "../Island";
import settings from "../settings";
import type { TurnContext } from "./context";

export function executePetMonsterCommand(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
  cost: number,
): number | null {
  const Commands = coms.coms;
  const { kind, target, arg } = command;
  if (kind < 110 || kind > 117) {
    return null;
  }

  if (kind === Commands.monsEgg.id) {
    if (island.petMonster) return 0;
    island.money -= cost;
    island.petMonster = {
      name: `${island.name}怪獣`,
      imageUrl: "",
      kind: arg % 36,
      hp: 20,
      maxHp: 20,
      atk: 8,
      def: 6,
      spd: 6,
      exp: 0,
      stage: 0,
      special: arg % 11,
      away: false,
      wins: 0,
    };
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.monsterBattle",
        island: island.name,
        eventKey: "hatched",
        monsterName: island.petMonster.name,
      },
      island.id,
    );
    return 1;
  }

  const tryEvolvePet = () => {
    const pet = island.petMonster;
    if (!pet || pet.stage >= 3) return;
    const expThresholds = [30, 80, 150];
    const feedThresholds = [20, 50, 90];
    const needExp = expThresholds[pet.stage] ?? 999;
    const needFeed = feedThresholds[pet.stage] ?? 999;
    if (pet.exp < needExp && island.monsterFeed < needFeed) return;

    if (pet.stage >= 1 && ctx.random(5) === 0) {
      pet.exp = Math.max(0, pet.exp - 10);
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "monsEvoFail",
          island: island.name,
          amount: pet.stage,
        },
        island.id,
      );
      return;
    }
    pet.stage++;
    pet.maxHp = Math.min(60, pet.maxHp + 10);
    pet.hp = pet.maxHp;
    pet.atk = Math.min(40, pet.atk + 3);
    pet.def = Math.min(40, pet.def + 2);
    pet.spd = Math.min(40, pet.spd + 2);
    if (pet.special === 0) {
      pet.special = (ctx.random(10) + 1) % 11;
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.event",
        eventKey: "monsEvo",
        island: island.name,
        amount: pet.stage,
      },
      island.id,
    );
  };

  if (kind === Commands.monsTrain.id) {
    if (!island.petMonster || island.petMonster.away) return 0;
    island.money -= cost;
    island.petMonster.exp += 10;
    island.petMonster.atk = Math.min(40, island.petMonster.atk + 1);
    island.petMonster.def = Math.min(40, island.petMonster.def + 1);
    island.petMonster.spd = Math.min(40, island.petMonster.spd + 1);
    tryEvolvePet();
    return 1;
  }

  if (kind === Commands.monsFeed.id) {
    if (!island.petMonster) return 0;
    island.money -= cost;
    // 野生怪獣討伐で得た餌(esa)があれば消費して追加ボーナス
    const hasWildEsa = island.esa > 0;
    if (hasWildEsa) {
      island.esa = 0;
      island.petMonster.exp += 5;
    }
    island.monsterFeed += 10;
    island.petMonster.hp = Math.min(
      island.petMonster.maxHp,
      island.petMonster.hp + (hasWildEsa ? 20 : 10),
    );
    tryEvolvePet();
    return 0;
  }

  if (kind === Commands.monsEnsei.id) {
    if (!island.petMonster) return 0;
    island.money -= cost;
    island.petMonster.away = true;
    const tIsland = target !== island.id ? ctx.getIsland(target) : undefined;
    if (tIsland?.petMonster && !tIsland.petMonster.away) {
      island.petMonster.targetId = tIsland.id;
    } else {
      island.petMonster.targetId = undefined;
    }
    return 0;
  }

  if (kind === Commands.monsTettai.id) {
    if (!island.petMonster?.away) return 0;
    island.petMonster.away = false;
    island.petMonster.targetId = undefined;
    return 0;
  }

  if (kind === Commands.monsEsaAid.id) {
    const tIsland = ctx.getIsland(target);
    const send = Math.min(island.monsterFeed, Math.max(1, arg) * 5);
    if (!tIsland || (send <= 0 && island.esa <= 0)) return 0;
    island.monsterFeed -= send;
    tIsland.monsterFeed += send;
    if (island.esa > 0 && tIsland.esa === 0) {
      tIsland.esa = island.esa;
      island.esa = 0;
    }
    return 0;
  }

  if (kind === Commands.monsAid.id) {
    const tIsland = ctx.getIsland(target);
    if (
      !tIsland ||
      !island.petMonster ||
      island.petMonster.away ||
      island.petMonster.targetId ||
      tIsland.petMonster
    ) {
      return 0;
    }
    tIsland.petMonster = island.petMonster;
    island.petMonster = null;
    return 0;
  }

  if (kind === Commands.monsSell.id) {
    if (!island.petMonster) return 0;
    // Perl $HcomMonsSell 準拠: (勝利数 + 1) * 1000
    const price = (island.petMonster.wins + 1) * 1000;
    island.money = Math.min(settings.maxMoney, island.money + price);
    island.petMonster = null;
    return 0;
  }

  return 0;
}

export function processPetMonsterBattles(
  ctx: TurnContext,
  hako: Hakojima,
  random: (n: number) => number,
): void {
  const paired = new Set<number>();
  const matchPairs: Array<[Island.Island, Island.Island]> = [];

  // 1. 相手指定遠征 (targetId) の1対1対戦を優先マッチング
  for (const islA of hako.islands) {
    const mA = islA.petMonster;
    if (!mA?.away || mA.hp <= 0 || !mA.targetId || paired.has(islA.id)) {
      continue;
    }
    const islB = hako.islands.find(
      (i) =>
        i.id === mA.targetId &&
        !paired.has(i.id) &&
        Boolean(i.petMonster) &&
        (i.petMonster?.hp ?? 0) > 0,
    );
    if (islB) {
      paired.add(islA.id);
      paired.add(islB.id);
      matchPairs.push([islA, islB]);
    }
  }

  // 2. 残りの遠征中怪獣同士を自動マッチング
  const freeFighters = hako.islands.filter(
    (i) =>
      !paired.has(i.id) &&
      Boolean(i.petMonster?.away) &&
      (i.petMonster?.hp ?? 0) > 0,
  );
  for (let i = 0; i + 1 < freeFighters.length; i += 2) {
    matchPairs.push([freeFighters[i], freeFighters[i + 1]]);
  }

  for (const [islA, islB] of matchPairs) {
    const mA = islA.petMonster;
    const mB = islB.petMonster;
    if (!mA || !mB) continue;

    const computeAttack = (
      atkMon: Island.PetMonster,
      defMon: Island.PetMonster,
    ): { dmg: number; heal: number; selfDestruct: boolean } => {
      let dmg = Math.max(
        1,
        atkMon.atk - Math.floor(defMon.def / 2) + random(4),
      );
      let heal = 0;
      let selfDestruct = false;

      // 攻撃側特殊技 (0..10)
      switch (atkMon.special) {
        case 1: // 連続攻撃
          if (random(10) < 3) dmg = Math.floor(dmg * 1.5);
          break;
        case 2: // 痛恨の一撃
          if (random(4) === 0) dmg += 8;
          break;
        case 5: // 吸血回復
          heal = Math.max(1, Math.floor(dmg / 2));
          break;
        case 6: // 猛毒攻撃
          dmg += 4;
          break;
        case 7: // 闘志高揚
          atkMon.atk = Math.min(30, atkMon.atk + 1);
          break;
        case 8: // 自爆 (Perl原本: HP<=10で自爆、50%で100ダメージ、外れると自滅)
          if (atkMon.hp <= 10 || random(5) === 0) {
            selfDestruct = true;
            dmg = random(2) === 0 ? 100 : 0;
          }
          break;
        case 10: // 逆転の一撃
          if (atkMon.hp * 2 <= atkMon.maxHp) dmg *= 2;
          break;
        default:
          break;
      }

      // 防御側特殊技 (3: 鉄壁防御, 4: 先制回避)
      if (defMon.special === 3 && random(10) < 4) {
        dmg = Math.floor(dmg / 2);
      } else if (
        defMon.special === 4 &&
        defMon.spd >= atkMon.spd &&
        random(10) < 3
      ) {
        dmg = 0;
      }
      return { dmg, heal, selfDestruct };
    };

    const resA = computeAttack(mA, mB);
    const resB = computeAttack(mB, mA);

    if (resA.selfDestruct) mA.hp = 0;
    if (resB.selfDestruct) mB.hp = 0;

    mB.hp = Math.max(0, mB.hp - resA.dmg);
    mA.hp = Math.max(0, mA.hp - resB.dmg);

    if (mA.hp > 0) {
      if (resA.heal > 0) mA.hp = Math.min(mA.maxHp, mA.hp + resA.heal);
      if (mA.special === 9) mA.hp = Math.min(mA.maxHp, mA.hp + 3);
    }
    if (mB.hp > 0) {
      if (resB.heal > 0) mB.hp = Math.min(mB.maxHp, mB.hp + resB.heal);
      if (mB.special === 9) mB.hp = Math.min(mB.maxHp, mB.hp + 3);
    }

    if (mB.hp === 0 && mA.hp > 0) {
      mA.wins++;
      mA.exp += 20;
      mB.away = false;
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.monsterBattle",
          island: islA.name,
          target: islB.name,
          eventKey: "win",
          monsterName: mA.name,
        },
        islA.id,
        islB.id,
      );
    } else if (mA.hp === 0 && mB.hp > 0) {
      mB.wins++;
      mB.exp += 20;
      mA.away = false;
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.monsterBattle",
          island: islB.name,
          target: islA.name,
          eventKey: "win",
          monsterName: mB.name,
        },
        islB.id,
        islA.id,
      );
    } else if (mA.hp === 0 && mB.hp === 0) {
      mA.away = false;
      mB.away = false;
    }
  }

  // 100ターン毎の怪獣杯
  if (ctx.turn % 100 === 0) {
    let champion: Island.Island | null = null;
    let bestScore = -1;
    for (const isl of hako.islands) {
      if (!isl.petMonster) continue;
      const score = isl.petMonster.wins * 100 + isl.petMonster.exp;
      if (score > bestScore) {
        bestScore = score;
        champion = isl;
      }
    }
    if (champion?.petMonster) {
      champion.money = Math.min(settings.maxMoney, champion.money + 5000);
      champion.rankPoint += 30;
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.monsterBattle",
          island: champion.name,
          eventKey: "cupChampion",
          monsterName: champion.petMonster.name,
        },
        champion.id,
      );
    }
  }
}
