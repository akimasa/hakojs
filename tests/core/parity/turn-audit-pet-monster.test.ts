import { afterEach, describe, expect, it } from "vitest";
import Hakojima from "../../../src/core/Hakojima";
import type { PetMonster } from "../../../src/core/Island";
import {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { processPetMonsterBattles } from "../../../src/core/turn/monsterBattle";
import { mustCreateIsland, mustGetIsland } from "../../helpers/core";

type PetExt = PetMonster & { winh?: number; skl?: number; loses?: number };

afterEach(() => {
  resetSettingsToDefaults();
});

function makePet(name: string, overrides: Partial<PetExt> = {}): PetExt {
  return {
    name,
    imageUrl: "",
    kind: 1,
    hp: 30,
    maxHp: 30,
    atk: 10,
    def: 5,
    spd: 5,
    skl: 5,
    exp: 0,
    stage: 0,
    special: 0,
    away: false,
    wins: 0,
    winh: 0,
    ...overrides,
  };
}

function makeTurnCtx(
  hako: Hakojima,
  random: (n: number) => number = () => 0,
): TurnContext {
  const islandMemo: Record<number, ReturnType<typeof createIslandMemo>> = {};
  for (const isl of hako.islands) {
    islandMemo[isl.id] = createIslandMemo();
  }
  return {
    hako,
    turn: hako.islandTurn,
    logData: hako.logData,
    islandMemo,
    getAllIslands: () => hako.islands,
    getIsland: (id) => hako.islands.find((i) => i.id === id),
    random,
    logEvent: (event, id, targetId = 0, mode = "public") => {
      hako.logData.pushEvent(event, hako.islandTurn, id, targetId, mode);
    },
    pushHistoryEvent: (event) => {
      hako.history.push({ turn: hako.islandTurn, log: JSON.stringify(event) });
    },
    logPrize: (id, name, prizeKind, turnPrize) => {
      hako.logData.pushEvent(
        {
          v: 1,
          kind: "island.prize",
          island: name,
          prizeKind,
          ...(turnPrize !== undefined ? { turnPrize } : {}),
        },
        hako.islandTurn,
        id,
      );
      hako.history.push({
        turn: hako.islandTurn,
        log: JSON.stringify({
          v: 1,
          kind: "history.prize",
          island: name,
          prizeKind,
          ...(turnPrize !== undefined ? { turnPrize } : {}),
        }),
      });
    },
    enqueueDelayedCommand: () => {},
  };
}

describe("hako_turn_audit 塊B: ペット怪獣バトル・怪獣杯・ペットコマンド差分回帰テスト", () => {
  it("[C14-02] 凍結島(predelete)はペット怪獣バトル・怪獣杯集計・winhリセットから除外され、同点怪獣杯は order 順で決まる", async () => {
    applyRuleset("qhako", { turnPrizeUnit: 100 });
    const hako = new Hakojima();
    const idFrozen = await mustCreateIsland(hako, "Frozen");
    const idA = await mustCreateIsland(hako, "Alpha");
    const idB = await mustCreateIsland(hako, "Beta");

    const islFrozen = mustGetIsland(hako, idFrozen);
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    islFrozen.predelete = true;
    const petFrozen = makePet("FrozenPet", {
      winh: 10,
      away: true,
      targetId: idA,
    });
    const petA = makePet("AlphaPet", { winh: 5 });
    const petB = makePet("BetaPet", { winh: 5 });
    islFrozen.petMonster = petFrozen;
    islA.petMonster = petA;
    islB.petMonster = petB;

    hako.islandTurn = 100;
    const ctx = makeTurnCtx(hako);
    // order を Beta(2) -> Alpha(1) -> Frozen(0) に指定
    processPetMonsterBattles(ctx, hako, () => 0, [2, 1, 0]);

    // 凍結島は戦闘も怪獣杯も winh リセットもスキップされる
    expect(petFrozen.winh).toBe(10);
    expect(islFrozen.presents[10]).toBe(0);
    // 同点(5勝)の Beta / Alpha のうち order 先頭の Beta が怪獣杯を受賞
    expect(islB.presents[10]).toBe(1);
    expect(islA.presents[10]).toBe(0);
    expect(petA.winh).toBe(0);
    expect(petB.winh).toBe(0);
  });
});
