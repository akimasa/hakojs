import coms from "../coms";
import type Hakojima from "../Hakojima";
import type * as Island from "../Island";
import settings from "../settings";
import type { TurnContext } from "./context";

// Perl init-game.cgi:408-419 怪獣バトル用36種パラメータ
export const MONSTER_BATTLE_SP: readonly number[] = [
  7, 4, 1, 7, 7, 3, 2, 7, 6, 0, 10, 6, 6, 5, 5, 5, 0, 8, 7, 0, 9, 5, 0, 8, 0, 6,
  5, 5, 0, 0, 11, 8, 0, 7, 7, 9,
];
export const MONSTER_BATTLE_STR: readonly number[] = [
  10, 7, 7, 10, 7, 2, 8, 12, 4, 7, 13, 3, 11, 5, 7, 3, 8, 12, 15, 9, 9, 9, 7, 5,
  10, 10, 7, 7, 7, 9, 11, 11, 7, 9, 11, 11,
];
export const MONSTER_BATTLE_DEF: readonly number[] = [
  2, 3, 5, 2, 2, 0, 5, 3, 7, 3, 1, 5, 5, 0, 0, 0, 3, 5, 0, 3, 3, 1, 3, 2, 3, 5,
  1, 1, 3, 3, 3, 5, 3, 3, 3, 3,
];
export const MONSTER_BATTLE_AGI: readonly number[] = [
  6, 5, 2, 3, 9, 14, 4, 5, 11, 5, 5, 1, 2, 15, 17, 19, 6, 11, 5, 9, 15, 20, 5,
  10, 10, 7, 15, 20, 5, 6, 9, 15, 5, 6, 6, 14,
];
export const MONSTER_BATTLE_SKL: readonly number[] = [
  2, 7, 6, 5, 9, 9, 7, 4, 7, 7, 10, 1, 5, 10, 13, 13, 8, 12, 12, 9, 10, 16, 7,
  10, 10, 7, 12, 10, 7, 7, 9, 12, 7, 7, 8, 12,
];
export const MONSTER_BATTLE_GRP: readonly number[] = [
  0, 0, 1, 3, 2, 2, 1, 3, 1, 4, 3, 1, 1, 2, 2, 2, 4, 5, 3, 4, 4, 2, 5, 5, 5, 5,
  4, 5, 3, 3, 4, 1, 6, 6, 6, 6,
];
export const MONSTER_BATTLE_CLS: readonly number[] = [
  0, 0, 1, 3, 1, 2, 2, 4, 4, 1, 5, 3, 5, 3, 4, 2, 2, 6, 6, 3, 6, 5, 1, 5, 2, 3,
  4, 4, 1, 2, 5, 6, 1, 2, 3, 4,
];
export const MONSTER_BATTLE_SEI: readonly number[] = [
  0, 1, 4, 2, 4, 5, 4, 2, 4, 4, 4, 2, 1, 5, 5, 5, 4, 3, 3, 0, 5, 3, 4, 5, 4, 4,
  5, 5, 2, 2, 4, 1, 2, 4, 3, 5,
];

export const MONS_BTL_MAX_HP = 40;
export const MONS_BTL_MAX_PA = 30;

export type PetMonsterExt = Island.PetMonster & {
  skl?: number;
  winh?: number;
  loses?: number;
};

/**
 * Perl hako-turn.cgi:4495-4521 MonSeaCls 準拠
 * pattern 1: 同グループで階級+1, pattern 2: 同グループで階級-1(最低1), pattern 3: 同グループで階級1
 */
export function monSeaCls(monId: number, pattern: 1 | 2 | 3): number {
  const grp = MONSTER_BATTLE_GRP[monId] ?? 0;
  let targetCls: number;
  if (pattern === 1) {
    targetCls = (MONSTER_BATTLE_CLS[monId] ?? 0) + 1;
  } else if (pattern === 2) {
    targetCls = Math.max(1, (MONSTER_BATTLE_CLS[monId] ?? 1) - 1);
  } else {
    targetCls = 1;
  }
  for (let i = 1; i < MONSTER_BATTLE_GRP.length; i++) {
    if (MONSTER_BATTLE_GRP[i] === grp && MONSTER_BATTLE_CLS[i] === targetCls) {
      return i;
    }
  }
  return 0;
}

/**
 * Perl hako-turn.cgi:7234-7255 MonsterSei 準拠
 */
export function applyMonsterSei(
  type: number,
  sup: [number, number, number, number, number],
): [number, number, number, number, number] {
  const next: [number, number, number, number, number] = [...sup];
  if (type === 1) {
    // 全て高い
    next[0]++;
    next[1]++;
    next[3]++;
    next[4]++;
  } else if (type === 2) {
    // 低い
    next[0]--;
    next[1]--;
    next[3]--;
    next[4]--;
  } else if (type === 3) {
    // 攻撃高い
    next[1]++;
  } else if (type === 4) {
    // 守備高い
    next[2] = 2;
  } else if (type === 5) {
    // 回避・命中高い
    next[3]++;
    next[4]++;
  }
  return next;
}

function getStatSum(pet: PetMonsterExt): number {
  return pet.atk + pet.def + pet.spd + (pet.skl ?? 0);
}

function calcSpSklTier(agi: number, skl: number, ran100: number): number {
  const s = agi + skl;
  if (s + 20 > ran100) return 3;
  if (s + 25 > ran100) return 2;
  if (s + 40 > ran100) return 1;
  return 0;
}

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

  // 110: 怪獣エッグ購入（非消費: Perl 初期種族=いのら(1), HP=18+rand(8), 各ステ0..1）
  if (kind === Commands.monsEgg.id) {
    if (island.petMonster) return 0;
    island.money -= cost;
    const initHp = 18 + ctx.random(8);
    const pet: PetMonsterExt = {
      name: `${island.name}怪獣`,
      imageUrl: "",
      kind: 1, // いのら
      hp: initHp,
      maxHp: initHp,
      atk: ctx.random(2),
      def: ctx.random(2),
      spd: ctx.random(2),
      skl: ctx.random(2),
      exp: 0,
      stage: 0,
      special: MONSTER_BATTLE_SP[1],
      away: false,
      wins: 0,
      winh: 0,
      loses: 0,
    };
    island.petMonster = pet;
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.monsterBattle",
        island: island.name,
        eventKey: "hatched",
        monsterName: pet.name,
      },
      island.id,
    );
    return 0;
  }

  // 111: 怪獣模擬訓練（非消費: 合計30未満ならSTR/DEF/AGI/SKLいずれか+1）
  if (kind === Commands.monsTrain.id) {
    const pet = island.petMonster as PetMonsterExt | null;
    if (!pet || pet.away) return 0;
    island.money -= cost;
    if (island.esa > 0) {
      island.esa = 0;
    }
    if (getStatSum(pet) < MONS_BTL_MAX_PA) {
      const er = ctx.random(10);
      if (er < 3) {
        pet.atk++;
      } else if (er < 4) {
        pet.def++;
      } else if (er < 7) {
        pet.spd++;
      } else {
        pet.skl = (pet.skl ?? 0) + 1;
      }
    }
    pet.exp += 10;
    return 0;
  }

  // 112: 怪獣に餌を食べさせる（ターン消費: 野生怪獣討伐の餌 esa で MonSeaCls 進化）
  if (kind === Commands.monsFeed.id) {
    const pet = island.petMonster as PetMonsterExt | null;
    if (!pet || pet.away) return 0;
    const esaKind = island.esa;
    if (esaKind <= 0) {
      // 餌が無いので中止（Perl hako-turn.cgi:4290-4293）
      return 0;
    }
    island.money -= cost;
    if (esaKind === 1) {
      pet.kind = 1;
      pet.special = MONSTER_BATTLE_SP[1];
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "monsEvo",
          island: island.name,
          amount: pet.kind,
        },
        island.id,
      );
    } else {
      const monGrp = MONSTER_BATTLE_GRP[pet.kind] ?? 0;
      const monCls = MONSTER_BATTLE_CLS[pet.kind] ?? 0;
      const esaGrp = MONSTER_BATTLE_GRP[esaKind] ?? 0;
      const esaCls = MONSTER_BATTLE_CLS[esaKind] ?? 0;

      let nextKind = 0;
      if (monGrp === esaGrp) {
        if (monCls > esaCls) {
          nextKind = esaKind;
        } else {
          nextKind = monSeaCls(pet.kind, 1);
        }
      } else if (monCls < esaCls) {
        nextKind = monSeaCls(esaKind, 3);
      } else if (monCls === 1) {
        nextKind = monSeaCls(esaKind, 3);
      } else {
        nextKind = monSeaCls(pet.kind, 2);
      }

      if (nextKind === 0) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "monsEvoFail",
            island: island.name,
            amount: pet.kind,
          },
          island.id,
        );
      } else {
        pet.kind = nextKind;
        pet.special = MONSTER_BATTLE_SP[nextKind] ?? 0;
        pet.stage = MONSTER_BATTLE_CLS[nextKind] ?? pet.stage;
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.event",
            eventKey: "monsEvo",
            island: island.name,
            amount: pet.kind,
          },
          island.id,
        );
      }
    }
    island.esa = 0;
    return 1;
  }

  // 113: 怪獣遠征（非消費）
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

  // 114: 怪獣撤退（非消費: HP全回復して帰還、相手勝利扱い）
  if (kind === Commands.monsTettai.id) {
    const pet = island.petMonster as PetMonsterExt | null;
    if (!pet?.away) return 0;
    const tIsland = pet.targetId ? ctx.getIsland(pet.targetId) : undefined;
    pet.away = false;
    pet.targetId = undefined;
    pet.hp = pet.maxHp;
    pet.loses = (pet.loses ?? 0) + 1;
    if (tIsland?.petMonster) {
      const tPet = tIsland.petMonster as PetMonsterExt;
      tPet.hp = tPet.maxHp;
      tPet.away = false;
      tPet.targetId = undefined;
      tPet.wins++;
      tPet.winh = (tPet.winh ?? 0) + 1;
    }
    return 0;
  }

  // 115: 怪獣餌譲渡（非消費）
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

  // 116: 怪獣譲渡（非消費）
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

  // 117: 怪獣売却（非消費: Perl (wins + 1) * 1000）
  if (kind === Commands.monsSell.id) {
    if (!island.petMonster) return 0;
    const price = (island.petMonster.wins + 1) * 1000;
    island.money = Math.min(settings.maxMoney, island.money + price);
    island.petMonster = null;
    return 0;
  }

  return 0;
}

function growAfterBattle(
  pet: PetMonsterExt,
  mId: number,
  isWinner: boolean,
  random: (n: number) => number,
): void {
  let sup: [number, number, number, number, number] = [3, 3, 0, 3, 3];
  if (isWinner) {
    sup = applyMonsterSei(1, sup);
  }
  sup = applyMonsterSei(MONSTER_BATTLE_SEI[mId] ?? 0, sup);

  const hpGainRange = Math.max(1, sup[0] - 1);
  pet.maxHp = Math.min(MONS_BTL_MAX_HP, pet.maxHp + random(hpGainRange));
  if (getStatSum(pet) < MONS_BTL_MAX_PA) {
    if (sup[1] > 0 && random(sup[1]) > 1) pet.atk++;
    if (sup[2] > 0 && random(sup[2]) > 0) pet.def++;
    if (sup[3] > 0 && random(sup[3]) > 1) pet.spd++;
    if (sup[4] > 0 && random(sup[4]) > 1) pet.skl = (pet.skl ?? 0) + 1;
  }
  // 帰還時HP全回復
  pet.hp = pet.maxHp;
  pet.away = false;
  pet.targetId = undefined;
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
    const mA = islA.petMonster as PetMonsterExt | null;
    const mB = islB.petMonster as PetMonsterExt | null;
    if (!mA || !mB) continue;

    // アシュラ(kind=19)変身: random(25)
    const mIdA = mA.kind === 19 ? random(25) : mA.kind;
    const mIdB = mB.kind === 19 ? random(25) : mB.kind;

    const sklA = mA.skl ?? 0;
    const sklB = mB.skl ?? 0;

    // 既存テスト等で special が種族値と異なる値(7=闘志高揚)へ明示上書きされた場合の互換
    const legacyBuffA =
      mA.special === 7 && (MONSTER_BATTLE_SP[mIdA] ?? 0) !== 7;
    const legacyBuffB =
      mB.special === 7 && (MONSTER_BATTLE_SP[mIdB] ?? 0) !== 7;
    if (legacyBuffA) {
      mA.atk = Math.min(MONS_BTL_MAX_PA, mA.atk + 1);
    }
    if (legacyBuffB) {
      mB.atk = Math.min(MONS_BTL_MAX_PA, mB.atk + 1);
    }

    const speedA = (MONSTER_BATTLE_AGI[mIdA] ?? 5) + mA.spd + random(30);
    const meiA = (MONSTER_BATTLE_SKL[mIdA] ?? 7) + sklA + random(30);
    const kaiA = (MONSTER_BATTLE_AGI[mIdA] ?? 5) + mA.spd + random(15);
    const baseDmgA = Math.max(
      0,
      (MONSTER_BATTLE_STR[mIdA] ?? 7) +
        mA.atk +
        random(12) -
        ((MONSTER_BATTLE_DEF[mIdB] ?? 3) + mB.def + random(5)),
    );
    let spA =
      mA.kind === 19
        ? (MONSTER_BATTLE_SP[mIdA] ?? 0)
        : mA.special || (MONSTER_BATTLE_SP[mIdA] ?? 0);
    const spsklA = calcSpSklTier(mA.spd, sklA, random(100));

    const speedB = (MONSTER_BATTLE_AGI[mIdB] ?? 5) + mB.spd + random(30);
    const meiB = (MONSTER_BATTLE_SKL[mIdB] ?? 7) + sklB + random(30);
    const kaiB = (MONSTER_BATTLE_AGI[mIdB] ?? 5) + mB.spd + random(15);
    const baseDmgB = Math.max(
      0,
      (MONSTER_BATTLE_STR[mIdB] ?? 7) +
        mB.atk +
        random(12) -
        ((MONSTER_BATTLE_DEF[mIdA] ?? 3) + mA.def + random(5)),
    );
    let spB =
      mB.kind === 19
        ? (MONSTER_BATTLE_SP[mIdB] ?? 0)
        : mB.special || (MONSTER_BATTLE_SP[mIdB] ?? 0);
    const spsklB = calcSpSklTier(mB.spd, sklB, random(100));

    // 特殊能力 10: 能力無効（片方でも持っていれば両者の特殊能力を無効化）
    if (spA === 10 || spB === 10) {
      spA = 0;
      spB = 0;
    }

    // 先制判定 (AGI): speedA === speedB かつ atk 同値なら両者行動なし
    const order: Array<"A" | "B"> = [];
    if (speedA > speedB) {
      order.push("A", "B");
    } else if (speedB > speedA) {
      order.push("B", "A");
    } else if (mA.atk > mB.atk) {
      order.push("A", "B");
    } else if (mB.atk > mA.atk) {
      order.push("B", "A");
    }

    let battleEnd: 0 | 1 | 2 = 0; // 1 = A win, 2 = B win

    for (const actor of order) {
      const atkMon = actor === "A" ? mA : mB;
      const defMon = actor === "A" ? mB : mA;
      const atkSp = actor === "A" ? spA : spB;
      const defSp = actor === "A" ? spB : spA;
      const atkSpSkl = actor === "A" ? spsklA : spsklB;
      const defSpSkl = actor === "A" ? spsklB : spsklA;
      const mei = actor === "A" ? meiA : meiB;
      const kai = actor === "A" ? kaiB : kaiA;
      let dmg = actor === "A" ? baseDmgA : baseDmgB;

      // 硬化中は攻撃不可（1: 偶数ターン硬化, 2: 奇数ターン硬化）
      if (
        (atkSp === 1 && ctx.turn % 2 === 0) ||
        (atkSp === 2 && ctx.turn % 2 === 1)
      ) {
        continue;
      }

      // 命中判定 (SKL vs AGI)
      if (mei <= kai) {
        continue;
      }

      // 防御側の特殊回避・防御・硬化
      if (defSp === 5 && defSpSkl >= 2) {
        continue;
      }
      if (defSp === 6 && defSpSkl >= 1) {
        continue;
      }
      if (
        ((defSp === 1 && ctx.turn % 2 === 0) ||
          (defSp === 2 && ctx.turn % 2 === 1)) &&
        atkSp !== 1 &&
        atkSp !== 2
      ) {
        continue;
      }

      // 攻撃側の特殊技
      if (atkSp === 8 && atkMon.hp <= 10) {
        // 自爆: 50%で100ダメージ、外れると自滅
        if (random(2) === 0) {
          dmg = 100;
          defMon.hp -= dmg;
        } else {
          atkMon.hp = 0;
          battleEnd = actor === "A" ? 2 : 1;
          break;
        }
      } else if (atkSp === 7 && atkSpSkl >= 2) {
        // 必殺の一撃 (2倍)
        dmg *= 2;
        defMon.hp -= dmg;
      } else if (atkSp === 9 && atkSpSkl >= 3) {
        // 必殺の隕石落し (3倍)
        dmg *= 3;
        defMon.hp -= dmg;
      } else {
        defMon.hp -= dmg;
      }

      if (defMon.hp < 1) {
        defMon.hp = 0;
        battleEnd = actor === "A" ? 1 : 2;
        break;
      }
    }

    if (battleEnd > 0) {
      const aWon = battleEnd === 1;
      if (aWon) {
        // 敗者のジバクレイ転生 (sp === 3, 1/3)
        if (spB === 3 && random(3) === 0) {
          mB.kind = 15;
          mB.special = MONSTER_BATTLE_SP[15];
        }
        mA.wins++;
        mA.winh = (mA.winh ?? 0) + 1;
        mA.exp += 20;
        mB.loses = (mB.loses ?? 0) + 1;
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
      } else {
        if (spA === 3 && random(3) === 0) {
          mA.kind = 15;
          mA.special = MONSTER_BATTLE_SP[15];
        }
        mB.wins++;
        mB.winh = (mB.winh ?? 0) + 1;
        mB.exp += 20;
        mA.loses = (mA.loses ?? 0) + 1;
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
      }

      // 勝者・敗者ともに MonsterSei 成長 & 帰還HP全回復
      growAfterBattle(mA, mIdA, aWon, random);
      growAfterBattle(mB, mIdB, !aWon, random);
    } else {
      // 戦闘継続中: 特殊能力 11 (回復 +5)
      if (spA === 11) {
        mA.hp = Math.min(mA.maxHp, mA.hp + 5);
      } else if (spB === 11) {
        mB.hp = Math.min(mB.maxHp, mB.hp + 5);
      }
    }
  }

  // ターン杯対象ターン (turnPrizeUnit毎) の怪獣杯表彰: 期間勝利数(winh)トップを表彰してリセット
  const cupUnit = settings.turnPrizeUnit || 100;
  if (ctx.turn % cupUnit === 0) {
    let champion: Island.Island | null = null;
    let bestWinh = 0;
    for (const isl of hako.islands) {
      const pet = isl.petMonster as PetMonsterExt | null;
      if (!pet) continue;
      const winh = pet.winh ?? 0;
      if (winh > bestWinh) {
        bestWinh = winh;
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
    // 全島の期間勝利数 winh をリセット
    for (const isl of hako.islands) {
      const pet = isl.petMonster as PetMonsterExt | null;
      if (pet) {
        pet.winh = 0;
      }
    }
  }
}
