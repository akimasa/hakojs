import coms from "../coms";
import { getTournamentMode, isIslandFrozenForTurn } from "../gameMode";
import type Hakojima from "../Hakojima";
import { replaceLandPreservingNation } from "../hex";
import * as Island from "../Island";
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
// Perl hako-turn.cgi:117 怪獣杯は最低でも3勝以上 ($MonsBattleTurn = 2 -> winh > 2)
export const MONSTER_CUP_MIN_WINS = 3;
// Perl hako-turn.cgi:313 怪獣記念碑プレゼントスロット
export const MONSTER_CUP_PRESENT_SLOT = 10;
// Perl hako-turn.cgi:314 怪獣杯の発見の記録 (logPrize) 用 prizeKind
export const MONSTER_CUP_PRIZE_KIND = 12;
// Perl hako-turn.cgi:4257 怪獣エッグ購入時のデフォルト名
export const DEFAULT_PET_MONSTER_NAME = "いのら(名前未設定)";

export type PetMonsterExt = Island.PetMonster & {
  skl?: number;
  winh?: number;
  loses?: number;
};

/**
 * Perl hako-top.cgi:638-645 TOURNAMENTMONS 準拠: 守護怪獣選択肢一覧を返す
 */
export function getTournamentGuardianMonsterOptions(): Array<{
  id: number;
  name: string;
}> {
  const options: Array<{ id: number; name: string }> = [];
  for (let i = 1; i < settings.monsterName.length; i++) {
    options.push({
      id: i,
      name: settings.monsterName[i] ?? `怪獣${i}`,
    });
  }
  return options;
}

/**
 * Perl hako-make.cgi:154-158 準拠: 怪獣トーナメント ($Htournament == 2) 初期育成怪獣を生成
 * (@tmonster = ($nextid,$HcurrentName,0,1,$HtournamentmonsId,24,24,8,0,0,4,0,0,0))
 */
export function createTournamentInitialPetMonster(
  islandName: string,
  monsterKind = 1,
): PetMonsterExt {
  const maxKind = Math.max(1, settings.monsterName.length - 1);
  const validKind =
    Number.isInteger(monsterKind) && monsterKind >= 1 && monsterKind <= maxKind
      ? monsterKind
      : 1;
  return {
    name: islandName,
    imageUrl: "",
    kind: validKind,
    hp: 24,
    maxHp: 24,
    atk: 8,
    def: 0,
    spd: 0,
    skl: 4,
    exp: 0,
    stage: MONSTER_BATTLE_CLS[validKind] ?? 0,
    special: MONSTER_BATTLE_SP[validKind] ?? 0,
    away: false,
    wins: 0,
    winh: 0,
    loses: 0,
  };
}

/**
 * 怪獣トーナメント (gameMode === "tournament_monster") 開始時に島の初期育成怪獣と初期餌(esa=1)を設定する
 */
export function applyTournamentInitialPetMonster(
  island: Island.Island,
  monsterKind = 1,
  hako?: Hakojima,
): boolean {
  if (getTournamentMode(hako) !== 2) {
    return false;
  }
  island.petMonster = createTournamentInitialPetMonster(
    island.name,
    monsterKind,
  );
  island.esa = 1;
  return true;
}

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

/**
 * Perl hako-turn.cgi:4195-4209, 6527-6541 準拠:
 * 対戦相手島が消滅（バトル前チェック時は怪獣喪失含む）している場合、自島へ自動帰還しHP全回復する
 */
function returnPetIfOpponentMissing(
  ctx: TurnContext,
  pet: PetMonsterExt | null,
  missingIslandOnly = false,
): boolean {
  if (!pet) return false;
  if (pet.targetId !== undefined && pet.targetId > 0) {
    const opp = ctx.getIsland(pet.targetId);
    const shouldReturn = missingIslandOnly ? !opp : !opp?.petMonster;
    if (shouldReturn) {
      pet.away = false;
      pet.targetId = undefined;
      pet.hp = pet.maxHp;
      return true;
    }
  }
  return false;
}

/**
 * Perl hako-turn.cgi:10037-10079 refugees 準拠: 怪獣トーナメント勝利時の難民500人ボーナスを振り分け
 */
function applyTournamentRefugees(
  boatCount: number,
  targetIsland: Island.Island,
  random: (n: number) => number,
): number {
  const size = settings.islandSize;
  const coords: Array<[number, number]> = [];
  for (let x = 0; x < size; x++) {
    for (let y = 0; y < size; y++) {
      coords.push([x, y]);
    }
  }
  for (let i = coords.length - 1; i > 0; i--) {
    const j = random(i + 1);
    const tmp = coords[i];
    coords[i] = coords[j];
    coords[j] = tmp;
  }

  let boat = boatCount;
  let achive = 0;
  const lands = targetIsland.lands;

  for (const [bx, by] of coords) {
    if (boat <= 0) break;
    const cell = lands[bx][by];
    if (cell.kind === Island.lands.Town || cell.kind === Island.lands.Slum) {
      let lv = cell.value;
      if (boat > 50) {
        lv += 50;
        boat -= 50;
        achive += 50;
      } else {
        lv += boat;
        achive += boat;
        boat = 0;
      }
      if (lv > 200) {
        boat += lv - 200;
        achive -= lv - 200;
        lv = 200;
      }
      cell.value = lv;
    } else if (cell.kind === Island.lands.Plains) {
      if (boat > 10) {
        lands[bx][by] = replaceLandPreservingNation(
          lands[bx][by],
          Island.lands.Town,
          5,
        );
        boat -= 10;
        achive += 5;
      } else if (boat > 5) {
        lands[bx][by] = replaceLandPreservingNation(
          lands[bx][by],
          Island.lands.Town,
          boat - 5,
        );
        achive += boat - 5;
        boat = 0;
      } else {
        lands[bx][by] = replaceLandPreservingNation(
          lands[bx][by],
          Island.lands.Town,
          0,
        );
      }
    }
  }

  return achive;
}

export function executePetMonsterCommand(
  ctx: TurnContext,
  island: Island.Island,
  command: Island.Command,
  cost: number,
): number | null {
  const Commands = coms.coms;
  const { kind, target } = command;
  if (kind < 110 || kind > 117) {
    return null;
  }

  const pet = island.petMonster as PetMonsterExt | null;
  // Perl hako-turn.cgi:4195-4209, 4477-4478:
  // 相手島が存在しない場合のみ一時的に自動帰還させ、途中キャンセル(return 0)時は書き戻さない
  const origPetState = pet
    ? { away: pet.away, targetId: pet.targetId, hp: pet.hp }
    : null;
  const autoReturned = returnPetIfOpponentMissing(ctx, pet, true);
  const abortReturn0 = (): number => {
    if (autoReturned && pet && origPetState) {
      pet.away = origPetState.away;
      pet.targetId = origPetState.targetId;
      pet.hp = origPetState.hp;
    }
    return 0;
  };

  // 115: 怪獣餌譲渡（Perl hako-turn.cgi:4240-4249: 1スロット esa 譲渡、非消費）
  if (kind === Commands.monsEsaAid.id) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland) {
      return abortReturn0();
    }
    if (island.esa === 0 || tIsland.esa !== 0) {
      // Perl hako-turn.cgi:4242-4246 (logMonsCancel)
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.monsterBattle",
          island: island.name,
          eventKey: "cancelEsaAid",
          monsterName: pet?.name ?? "",
          comId: kind,
        },
        island.id,
      );
      return abortReturn0();
    }
    const esaKind = island.esa;
    tIsland.esa = esaKind;
    island.esa = 0;
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.monsterBattle",
        island: island.name,
        target: tIsland.name,
        eventKey: "esaAid",
        monsterName: settings.monsterName[esaKind] ?? `#${esaKind}`,
      },
      island.id,
      tIsland.id,
    );
    return 0;
  }

  // 110: 怪獣エッグ購入（Perl hako-turn.cgi:4251-4288, 4485-4487: ターン消費 return 1）
  if (kind === Commands.monsEgg.id) {
    if (pet) {
      // 怪獣所持中: 戦闘中なら中止ログ+return 0、非戦闘中なら何もせず return 1 (Perl L4280-4284, L4485-4487)
      if (pet.away || (pet.targetId ?? 0) !== 0) {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.monsterBattle",
            island: island.name,
            eventKey: "cancelInBattle",
            monsterName: pet.name,
            comId: kind,
          },
          island.id,
        );
        return abortReturn0();
      }
      return 1;
    }
    island.money -= cost;
    const initHp = 18 + ctx.random(8);
    const newPet: PetMonsterExt = {
      name: DEFAULT_PET_MONSTER_NAME,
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
    island.petMonster = newPet;
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.monsterBattle",
        island: island.name,
        eventKey: "hatched",
        monsterName: newPet.name,
      },
      island.id,
    );
    return 1;
  }

  if (!pet) {
    // Perl hako-turn.cgi:4272: 怪獣がいないため中止
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.monsterBattle",
        island: island.name,
        eventKey: "cancelNoMonster",
        monsterName: "",
        comId: kind,
      },
      island.id,
    );
    return abortReturn0();
  }

  // 114: 怪獣撤退（Perl hako-turn.cgi:4211-4215, 4374-4397: 防衛側からも撤退可能、非消費）
  if (kind === Commands.monsTettai.id) {
    const inBattle = pet.away || (pet.targetId ?? 0) !== 0;
    if (!inBattle) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.monsterBattle",
          island: island.name,
          eventKey: "cancelNotInBattle",
          monsterName: pet.name,
          comId: kind,
        },
        island.id,
      );
      return abortReturn0();
    }
    const tIsland = pet.targetId ? ctx.getIsland(pet.targetId) : undefined;
    const tPet = tIsland?.petMonster as PetMonsterExt | null | undefined;
    // Perl hako-turn.cgi:4383-4390: 2件とも撤退した側の島番号で記録し、相手の島の近況には出さない
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.monsterBattle",
        island: island.name,
        target: tIsland?.name,
        eventKey: "flee",
        monsterName: pet.name,
      },
      island.id,
    );
    if (tIsland && tPet) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.monsterBattle",
          island: tIsland.name,
          target: island.name,
          eventKey: "win",
          monsterName: tPet.name,
        },
        island.id,
      );
    }
    pet.away = false;
    pet.targetId = undefined;
    pet.hp = pet.maxHp;
    pet.loses = (pet.loses ?? 0) + 1;
    if (tPet) {
      tPet.hp = tPet.maxHp;
      tPet.away = false;
      tPet.targetId = undefined;
      tPet.wins++;
      tPet.winh = (tPet.winh ?? 0) + 1;
    }
    return 0;
  }

  // Perl hako-turn.cgi:4278-4285: 撤退以外のコマンドは遠征中・戦闘中（防衛中含む）なら中止
  if (pet.away || (pet.targetId ?? 0) !== 0) {
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.monsterBattle",
        island: island.name,
        eventKey: "cancelInBattle",
        monsterName: pet.name,
        comId: kind,
      },
      island.id,
    );
    return abortReturn0();
  }

  // 111: 怪獣模擬訓練（Perl hako-turn.cgi:4453-4473, 4485-4487: 餌必須・上限チェックなし・ターン消費 return 1）
  if (kind === Commands.monsTrain.id) {
    if (island.esa <= 0) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.monsterBattle",
          island: island.name,
          eventKey: "cancelNoEsa",
          monsterName: pet.name,
          comId: kind,
        },
        island.id,
      );
      return abortReturn0();
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.monsterBattle",
        island: island.name,
        eventKey: "exer",
        monsterName: pet.name,
        comId: kind,
      },
      island.id,
    );
    island.money -= cost;
    island.esa = 0;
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
    return 1;
  }

  // 112: 怪獣に餌を食べさせる（ターン消費: 野生怪獣討伐の餌 esa で MonSeaCls 進化）
  if (kind === Commands.monsFeed.id) {
    const esaKind = island.esa;
    if (esaKind <= 0) {
      // 餌が無いので中止（Perl hako-turn.cgi:4290-4293）
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.monsterBattle",
          island: island.name,
          eventKey: "cancelNoEsa",
          monsterName: pet.name,
          comId: kind,
        },
        island.id,
      );
      return abortReturn0();
    }
    island.money -= cost;
    const prevKind = pet.kind;
    if (esaKind === 1) {
      pet.kind = 1;
      pet.special = MONSTER_BATTLE_SP[1];
      pet.stage = 0;
      if (!pet.name.trim()) {
        pet.name = DEFAULT_PET_MONSTER_NAME;
      }
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "monsEvo",
          island: island.name,
          amount: pet.kind,
          prevMonsterKind: prevKind,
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
            prevMonsterKind: prevKind,
          },
          island.id,
        );
      }
    }
    island.esa = 0;
    return 1;
  }

  // 113: 怪獣遠征（Perl hako-turn.cgi:4352-4373: 非消費・相手側にも targetId を設定）
  if (kind === Commands.monsEnsei.id) {
    if (target === island.id) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.monsterBattle",
          island: island.name,
          eventKey: "cancelSelfTarget",
          monsterName: pet.name,
          comId: kind,
        },
        island.id,
      );
      return abortReturn0();
    }
    const tIsland = ctx.getIsland(target);
    if (!tIsland?.petMonster || tIsland.petMonster.away) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.monsterBattle",
          island: island.name,
          eventKey: "cancelTargetNoMonster",
          monsterName: pet.name,
          comId: kind,
        },
        island.id,
      );
      return abortReturn0();
    }
    if ((tIsland.petMonster.targetId ?? 0) !== 0) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.monsterBattle",
          island: island.name,
          eventKey: "cancelTargetInBattle",
          monsterName: pet.name,
          comId: kind,
        },
        island.id,
      );
      return abortReturn0();
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.monsterBattle",
        island: island.name,
        target: tIsland.name,
        eventKey: "ensei",
        monsterName: pet.name,
        comId: kind,
      },
      island.id,
      tIsland.id,
    );
    island.money -= cost;
    pet.away = true;
    pet.targetId = tIsland.id;
    tIsland.petMonster.targetId = island.id;
    return 0;
  }

  // 116: 怪獣譲渡（Perl hako-turn.cgi:4398-4434: 非消費）
  if (kind === Commands.monsAid.id) {
    const tIsland = ctx.getIsland(target);
    if (!tIsland) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.monsterBattle",
          island: island.name,
          eventKey: "cancelNoTarget",
          monsterName: pet.name,
          comId: kind,
        },
        island.id,
      );
      return abortReturn0();
    }
    if (tIsland.petMonster) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.monsterBattle",
          island: island.name,
          eventKey: "cancelTargetHasMonster",
          monsterName: pet.name,
          comId: kind,
        },
        island.id,
      );
      return abortReturn0();
    }
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.monsterBattle",
        island: island.name,
        target: tIsland.name,
        eventKey: "aid",
        monsterName: pet.name,
        comId: kind,
      },
      island.id,
      tIsland.id,
    );
    tIsland.petMonster = pet;
    island.petMonster = null;
    return 0;
  }

  // 117: 怪獣売却（Perl hako-turn.cgi:4435-4453: 非消費・遠征/戦闘中は上で弾かれる）
  if (kind === Commands.monsSell.id) {
    ctx.logEvent(
      {
        v: 1,
        kind: "qhako.monsterBattle",
        island: island.name,
        eventKey: "sell",
        monsterName: pet.name,
        comId: kind,
      },
      island.id,
    );
    const price = (pet.wins + 1) * 1000;
    island.money += price;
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

/**
 * Perl hako-turn.cgi:310-316 準拠:
 * 死滅判定・部門賞後のタイミングで怪獣杯を授与し、怪獣記念碑付与＋logPrize(歴史ログ込み)＋獲得イベントログを出力する。
 */
export function awardMonsterCup(
  ctx: TurnContext,
  hako: Hakojima,
  championId: number | null,
): void {
  if (championId === null || championId <= 0) {
    return;
  }
  const champion = hako.islands.find((isl) => isl.id === championId);
  if (!champion?.petMonster) {
    return;
  }
  champion.presents[MONSTER_CUP_PRESENT_SLOT] =
    (champion.presents[MONSTER_CUP_PRESENT_SLOT] ?? 0) + 1;
  ctx.logPrize(champion.id, champion.name, MONSTER_CUP_PRIZE_KIND);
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

export function processPetMonsterBattles(
  ctx: TurnContext,
  hako: Hakojima,
  random: (n: number) => number,
  order?: number[],
  options?: { deferCupAward?: boolean },
): number | null {
  const battles = createPetMonsterBattles(ctx, hako, random, order);
  const islands = order
    ? order
        .map((idx) => hako.islands[idx])
        .filter((isl): isl is Island.Island => Boolean(isl))
    : hako.islands;
  for (const isl of islands) {
    battles.processIsland(isl);
  }
  const championId = battles.getChampionId();
  if (!options?.deferCupAward) {
    awardMonsterCup(ctx, hako, championId);
  }
  return championId;
}

/**
 * 怪獣バトルを島ごとに呼べる形で返す。Perl の doIslandProcess と同じく、
 * 1島の中で「餌 → 帰還 → バトル → 杯の判定」の順に進める (hako-turn.cgi:6495-6885)。
 * 怪獣杯の候補は島をまたいで持ち越し、授与 (awardMonsterCup) は全島の後に呼び出し元が行う。
 */
export function createPetMonsterBattles(
  ctx: TurnContext,
  hako: Hakojima,
  random: (n: number) => number,
  order?: number[],
): {
  processIsland: (island: Island.Island) => void;
  getChampionId: () => number | null;
} {
  // Perl hako-turn.cgi:122-125, 5777: 凍結島 (predelete/不戦勝) と Battle Field は
  // doIslandProcess がスキップされるためペット怪獣バトル・怪獣杯集計・winh リセット対象外
  const orderedIslands: Island.Island[] = order
    ? order
        .map((idx) => hako.islands[idx])
        .filter((isl): isl is Island.Island => Boolean(isl))
    : hako.islands;
  const activeIslands = orderedIslands.filter(
    (isl) =>
      !isIslandFrozenForTurn(hako, isl) && !isl.isBattleField && isl.id <= 90,
  );

  // 防衛側の島ID -> 遠征側の島 (targetId未指定の互換ケースだけ先に決める)
  const attackerOf = new Map<number, Island.Island>();
  // 遠征中怪獣同士の自動マッチング（targetId未指定の互換ケース）
  const freeFighters = activeIslands.filter(
    (i) =>
      Boolean(i.petMonster?.away) &&
      // 遠征先があるのに対戦できない怪獣は、遠征先の凍結が解けるまで待つ (Perl hako-turn.cgi:6527-6541)
      !i.petMonster?.targetId &&
      (i.petMonster?.hp ?? 0) > 0,
  );
  for (let i = 0; i + 1 < freeFighters.length; i += 2) {
    attackerOf.set(freeFighters[i + 1].id, freeFighters[i]);
  }

  // Perl hako-turn.cgi:116-118, 310-316, 6876-6882:
  // ターン杯対象ターン (turnPrizeUnit毎) は、島ごとに「バトル→杯の判定→winh を 0 に戻す」の順で処理する。
  // 防衛側より先に処理された遠征側の勝ち星は、0 に戻した後に付くため来期に入る。
  // 候補は order 順かつ凍結/BF 除外で 3勝以上(winh > 2)のトップ
  let championId: number | null = null;
  let bestWinh = MONSTER_CUP_MIN_WINS - 1; // 2 (3勝以上で更新)
  const isCupTurn = ctx.turn % (settings.turnPrizeUnit || 100) === 0;
  const judgeMonsterCup = (isl: Island.Island): void => {
    const pet = isl.petMonster as PetMonsterExt | null;
    if (!isCupTurn || !pet) return;
    const winh = pet.winh ?? 0;
    if (winh > bestWinh) {
      bestWinh = winh;
      championId = isl.id;
    }
    pet.winh = 0;
  };

  // Perl hako-turn.cgi:6527-6563: 戦闘は防衛側の島の処理で行うため、遠征側の島が凍結中でも戦う
  const findAttacker = (islB: Island.Island): Island.Island | undefined => {
    const mB = islB.petMonster;
    if (mB?.targetId && !mB.away && mB.hp > 0) {
      const islA = hako.islands.find(
        (i) =>
          i.id === mB.targetId &&
          Boolean(i.petMonster?.away) &&
          i.petMonster?.targetId === islB.id &&
          (i.petMonster?.hp ?? 0) > 0,
      );
      if (islA) return islA;
    }
    return attackerOf.get(islB.id);
  };

  const processIsland = (islB: Island.Island): void => {
    if (!activeIslands.includes(islB)) return;

    // Perl hako-turn.cgi:6520-6525: 怪獣餌取得フラグが立っている場合は餌スロット更新＋ログ出力 (logMonsESA)
    const memo = ctx.islandMemo[islB.id];
    if (memo?.esaAcquired && memo.esaAcquired > 0) {
      const esaKind = memo.esaAcquired;
      islB.esa = esaKind;
      memo.esaAcquired = 0;
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.monsterBattle",
          island: islB.name,
          eventKey: "esaGet",
          monsterName: settings.monsterName[esaKind] ?? `#${esaKind}`,
        },
        islB.id,
      );
    }

    // Perl hako-turn.cgi:6527-6541: 対戦相手消滅時は戦闘前に自動帰還
    returnPetIfOpponentMissing(ctx, islB.petMonster as PetMonsterExt | null);

    const islA = findAttacker(islB);
    const mA = islA?.petMonster as PetMonsterExt | null | undefined;
    const mB = islB.petMonster as PetMonsterExt | null;
    if (!islA || !mA || !mB) {
      judgeMonsterCup(islB);
      return;
    }

    // アシュラ(kind=19)変身: random(25)
    const mIdA = mA.kind === 19 ? random(25) : mA.kind;
    const mIdB = mB.kind === 19 ? random(25) : mB.kind;

    const sklA = mA.skl ?? 0;
    const sklB = mB.skl ?? 0;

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

    // 先制判定 (AGI): Perl hako-turn.cgi:6628-6640: 同速なら両者不動 (logMonsNOATTACK)
    const order: Array<"A" | "B"> = [];
    if (speedA === speedB) {
      ctx.logEvent(
        {
          v: 1,
          kind: "qhako.monsterBattle",
          island: islA.name,
          target: islB.name,
          eventKey: "noAttack",
          monsterName: mA.name,
          targetMonsterName: mB.name,
        },
        islA.id,
        islB.id,
      );
    } else if (speedA > speedB) {
      order.push("A", "B");
    } else {
      order.push("B", "A");
    }

    let battleEnd: 0 | 1 | 2 = 0; // 1 = A win, 2 = B win

    for (const actor of order) {
      const atkIsl = actor === "A" ? islA : islB;
      const defIsl = actor === "A" ? islB : islA;
      const atkMon = actor === "A" ? mA : mB;
      const defMon = actor === "A" ? mB : mA;
      const atkSp = actor === "A" ? spA : spB;
      const defSp = actor === "A" ? spB : spA;
      const atkSpSkl = actor === "A" ? spsklA : spsklB;
      const defSpSkl = actor === "A" ? spsklB : spsklA;
      const mei = actor === "A" ? meiA : meiB;
      const kai = actor === "A" ? kaiB : kaiA;
      let dmg = actor === "A" ? baseDmgA : baseDmgB;

      const logAttackEvent = (eventKey: string, amount?: number) => {
        ctx.logEvent(
          {
            v: 1,
            kind: "qhako.monsterBattle",
            island: atkIsl.name,
            target: defIsl.name,
            eventKey,
            monsterName: atkMon.name,
            targetMonsterName: defMon.name,
            amount,
          },
          atkIsl.id,
          defIsl.id,
        );
      };

      // 硬化中は攻撃不可（1: 偶数ターン硬化, 2: 奇数ターン硬化）
      if (
        (atkSp === 1 && ctx.turn % 2 === 0) ||
        (atkSp === 2 && ctx.turn % 2 === 1)
      ) {
        continue;
      }

      // 命中判定 (SKL vs AGI)
      if (mei <= kai) {
        logAttackEvent("miss");
        continue;
      }

      // 防御側の特殊回避・防御・硬化
      if (defSp === 5 && defSpSkl >= 2) {
        logAttackEvent("evade");
        continue;
      }
      if (defSp === 6 && defSpSkl >= 1) {
        logAttackEvent("guard");
        continue;
      }
      if (
        ((defSp === 1 && ctx.turn % 2 === 0) ||
          (defSp === 2 && ctx.turn % 2 === 1)) &&
        atkSp !== 1 &&
        atkSp !== 2
      ) {
        logAttackEvent("hardenBlock");
        continue;
      }

      // 攻撃側の特殊技
      if (atkSp === 8 && atkMon.hp <= 10) {
        // 自爆: 50%で100ダメージ、外れると自滅
        if (random(2) === 0) {
          dmg = 100;
          defMon.hp -= dmg;
          logAttackEvent("selfDestructHit", dmg);
        } else {
          logAttackEvent("selfDestructMiss");
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.monsterBattle",
              island: atkIsl.name,
              target: defIsl.name,
              eventKey: "selfDestructFail",
              monsterName: atkMon.name,
            },
            atkIsl.id,
            defIsl.id,
          );
          atkMon.hp = 0;
          battleEnd = actor === "A" ? 2 : 1;
          break;
        }
      } else if (atkSp === 7 && atkSpSkl >= 2) {
        // 必殺の一撃 (2倍)
        dmg *= 2;
        defMon.hp -= dmg;
        logAttackEvent("critical", dmg);
      } else if (atkSp === 9 && atkSpSkl >= 3) {
        // 必殺の隕石落し (3倍)
        dmg *= 3;
        defMon.hp -= dmg;
        logAttackEvent("meteorStrike", dmg);
      } else {
        defMon.hp -= dmg;
        logAttackEvent("attack", dmg);
      }

      if (defMon.hp < 1) {
        defMon.hp = 0;
        battleEnd = actor === "A" ? 1 : 2;
        break;
      }
    }

    if (battleEnd > 0) {
      const aWon = battleEnd === 1;
      const winnerIsl = aWon ? islA : islB;
      if (aWon) {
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
        // 敗者のジバクレイ転生 (sp === 3, 1/3)
        if (spB === 3 && random(3) === 0) {
          mB.kind = 15;
          mB.special = MONSTER_BATTLE_SP[15];
          mB.stage = MONSTER_BATTLE_CLS[15];
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.monsterBattle",
              island: islB.name,
              target: islA.name,
              eventKey: "reincarnate",
              monsterName: mB.name,
            },
            islB.id,
            islA.id,
          );
        }
        mA.wins++;
        mA.winh = (mA.winh ?? 0) + 1;
        mA.exp += 20;
        mB.loses = (mB.loses ?? 0) + 1;
      } else {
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
        if (spA === 3 && random(3) === 0) {
          mA.kind = 15;
          mA.special = MONSTER_BATTLE_SP[15];
          mA.stage = MONSTER_BATTLE_CLS[15];
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.monsterBattle",
              island: islA.name,
              target: islB.name,
              eventKey: "reincarnate",
              monsterName: mA.name,
            },
            islA.id,
            islB.id,
          );
        }
        mB.wins++;
        mB.winh = (mB.winh ?? 0) + 1;
        mB.exp += 20;
        mA.loses = (mA.loses ?? 0) + 1;
      }

      // Perl hako-turn.cgi:6797-6802, 6814-6819: 怪獣トーナメント勝利時の難民500人ボーナス
      if (getTournamentMode(hako) === 2) {
        const achive = applyTournamentRefugees(500, winnerIsl, random);
        if (achive > 0) {
          ctx.logEvent(
            {
              v: 1,
              kind: "missile.refugees",
              island: winnerIsl.name,
              amount: achive,
            },
            winnerIsl.id,
          );
        }
      }

      // 勝者・敗者ともに MonsterSei 成長 & 帰還HP全回復
      growAfterBattle(mA, mIdA, aWon, random);
      growAfterBattle(mB, mIdB, !aWon, random);
    } else {
      // 戦闘継続中: 特殊能力 11 (回復 +5, Perl hako-turn.cgi:6529-6545, 6852-6871, 8109-8114)
      // 防衛側 ($id == $MBid -> islB) の $sp == 11 を先に判定し、elsif ($tsp == 11) で遠征側 (islA) を判定する
      // Perl logMonsRrcovery (L8110): if($P > 0) のときのみ回復ログ出力
      if (spB === 11) {
        const healed = Math.min(5, Math.max(0, mB.maxHp - mB.hp));
        mB.hp = Math.min(mB.maxHp, mB.hp + 5);
        if (healed > 0) {
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.monsterBattle",
              island: islB.name,
              target: islA.name,
              eventKey: "recover",
              monsterName: mB.name,
              amount: healed,
            },
            islB.id,
            islA.id,
          );
        }
      } else if (spA === 11) {
        const healed = Math.min(5, Math.max(0, mA.maxHp - mA.hp));
        mA.hp = Math.min(mA.maxHp, mA.hp + 5);
        if (healed > 0) {
          ctx.logEvent(
            {
              v: 1,
              kind: "qhako.monsterBattle",
              island: islA.name,
              target: islB.name,
              eventKey: "recover",
              monsterName: mA.name,
              amount: healed,
            },
            islA.id,
            islB.id,
          );
        }
      }
    }
    judgeMonsterCup(islB);
  };

  return { processIsland, getChampionId: () => championId };
}
