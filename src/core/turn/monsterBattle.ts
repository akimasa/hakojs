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

  if (kind === Commands.monsTrain.id) {
    if (!island.petMonster || island.petMonster.away) return 0;
    island.money -= cost;
    island.petMonster.exp += 10;
    island.petMonster.atk = Math.min(30, island.petMonster.atk + 1);
    island.petMonster.def = Math.min(30, island.petMonster.def + 1);
    island.petMonster.spd = Math.min(30, island.petMonster.spd + 1);
    if (island.petMonster.exp >= 50 && island.petMonster.stage < 2) {
      island.petMonster.stage++;
      island.petMonster.maxHp = Math.min(40, island.petMonster.maxHp + 10);
      island.petMonster.hp = island.petMonster.maxHp;
    }
    return 1;
  }

  if (kind === Commands.monsFeed.id) {
    if (!island.petMonster) return 0;
    island.money -= cost;
    island.monsterFeed += 10;
    island.petMonster.hp = Math.min(
      island.petMonster.maxHp,
      island.petMonster.hp + 10,
    );
    return 0;
  }

  if (kind === Commands.monsEnsei.id) {
    if (!island.petMonster) return 0;
    island.money -= cost;
    island.petMonster.away = true;
    return 0;
  }

  if (kind === Commands.monsTettai.id) {
    if (!island.petMonster) return 0;
    island.petMonster.away = false;
    return 0;
  }

  if (kind === Commands.monsEsaAid.id) {
    const tIsland = ctx.getIsland(target);
    const send = Math.min(island.monsterFeed, Math.max(1, arg) * 5);
    if (!tIsland || send <= 0) return 0;
    island.monsterFeed -= send;
    tIsland.monsterFeed += send;
    return 0;
  }

  if (kind === Commands.monsAid.id) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland || !island.petMonster || tIsland.petMonster) return 0;
    tIsland.petMonster = island.petMonster;
    island.petMonster = null;
    return 0;
  }

  if (kind === Commands.monsSell.id) {
    if (!island.petMonster) return 0;
    const price = 500 + island.petMonster.exp * 20;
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
  const fighters = hako.islands.filter(
    (i) => Boolean(i.petMonster?.away) && (i.petMonster?.hp ?? 0) > 0,
  );

  // 遠征中の育成怪獣同士の自動対戦
  for (let i = 0; i + 1 < fighters.length; i += 2) {
    const islA = fighters[i];
    const islB = fighters[i + 1];
    const mA = islA.petMonster;
    const mB = islB.petMonster;
    if (!mA || !mB) continue;

    let dmgToB = Math.max(1, mA.atk - Math.floor(mB.def / 2) + random(4));
    let dmgToA = Math.max(1, mB.atk - Math.floor(mA.def / 2) + random(4));

    // 特殊技 8 = 自爆
    if (mA.special === 8 && random(5) === 0) {
      dmgToB += 15;
      mA.hp = 0;
    }
    if (mB.special === 8 && random(5) === 0) {
      dmgToA += 15;
      mB.hp = 0;
    }

    mB.hp = Math.max(0, mB.hp - dmgToB);
    mA.hp = Math.max(0, mA.hp - dmgToA);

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
