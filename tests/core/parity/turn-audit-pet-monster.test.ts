import { afterEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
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
import { turnMain } from "../../../src/core/turn/engine";
import {
  awardMonsterCup,
  executePetMonsterCommand,
  processPetMonsterBattles,
} from "../../../src/core/turn/monsterBattle";
import { en, formatHistoryText, formatLogText, ja } from "../../../src/i18n";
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

  it("[C01-02] 怪獣杯は死滅判定・部門賞後に授与され、island.prize＋歴史ログ(logPrize)が出力される", async () => {
    applyRuleset("qhako", { turnPrizeUnit: 100 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "CupWinner");
    const islA = mustGetIsland(hako, idA);
    islA.petMonster = makePet("ChampPet", { winh: 4 });
    islA.weather = 1111;
    hako.islandTurn = 99; // turnMain で 100 になる

    turnMain(hako, { random: (n) => Math.max(0, n - 1) });

    expect(islA.presents[10]).toBe(1);
    // logPrize により island.prize（公開ログ）と history.prize（歴史ログ）の両方が出力される
    const logsJa = hako.logData.getLog().map((l) => formatLogText(l.log, ja));
    expect(
      logsJa.some((t) => t.includes("CupWinner島が怪獣杯を受賞しました。")),
    ).toBe(true);
    const histJa = hako.history.map((h) => formatHistoryText(h.log, ja));
    expect(
      histJa.some((t) => t.includes("CupWinner島") && t.includes("怪獣杯")),
    ).toBe(true);

    // 死滅島除外後に授与されるため、すでに削除された島IDには授与されない
    const ctx = makeTurnCtx(hako);
    awardMonsterCup(ctx, hako, 99999);
    expect(islA.presents[10]).toBe(1);
  });

  it("[C09-05] HcomMonsEsaAid 中止時に logMonsCancel (cancelEsaAid) ログが出力される", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "Sender");
    const idB = await mustCreateIsland(hako, "Receiver");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    islA.esa = 0; // 餌なし
    islB.esa = 0;
    const ctx = makeTurnCtx(hako);
    const consumed = executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsEsaAid.id, target: idB, x: 0, y: 0, arg: 0 },
      0,
    );
    expect(consumed).toBe(0);
    const logsJa = hako.logData.getLog().map((l) => formatLogText(l.log, ja));
    expect(
      logsJa.some((t) => t.includes("餌が無いまたは、ターゲットに餌がある")),
    ).toBe(true);
    const logsEn = hako.logData.getLog().map((l) => formatLogText(l.log, en));
    expect(
      logsEn.some((t) =>
        t.includes("you have no feed or the target already has feed"),
      ),
    ).toBe(true);
  });

  it("[C09-06] 怪獣所持中の HcomMonsEgg は非戦闘時 return 1（コスト非消費）、戦闘中 cancelInBattle ログ＋return 0 になる", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "Owner");
    const idB = await mustCreateIsland(hako, "Opp");
    const islA = mustGetIsland(hako, idA);
    const pet = makePet("OwnedPet", { away: false, targetId: 0 });
    islA.petMonster = pet;
    islA.money = 5000;

    const ctx = makeTurnCtx(hako);
    // 非戦闘時: return 1、コスト非消費
    const resIdle = executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsEgg.id, target: idA, x: 0, y: 0, arg: 0 },
      500,
    );
    expect(resIdle).toBe(1);
    expect(islA.money).toBe(5000);

    // 戦闘中: cancelInBattle ログ出力 + return 0
    pet.away = true;
    pet.targetId = idB;
    const resBattle = executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsEgg.id, target: idA, x: 0, y: 0, arg: 0 },
      500,
    );
    expect(resBattle).toBe(0);
    expect(
      hako.logData.getLog().some((l) => l.log.includes('"cancelInBattle"')),
    ).toBe(true);
  });

  it("[C09-07] ペット怪獣コマンド冒頭の自動帰還は相手島不在時のみ発動し、コマンド途中中止(return 0)時は永続化されない", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "Home");
    const idB = await mustCreateIsland(hako, "NoPetOpp");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    // 1. 相手島が存在するが怪獣不在の場合: 自動帰還せず戦闘中扱いのまま
    islB.petMonster = null;
    const pet = makePet("AwayPet", {
      away: true,
      targetId: idB,
      hp: 10,
      maxHp: 30,
    });
    islA.petMonster = pet;
    const ctx = makeTurnCtx(hako);
    const res1 = executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsTrain.id, target: idA, x: 0, y: 0, arg: 0 },
      100,
    );
    expect(res1).toBe(0);
    expect(pet.away).toBe(true);
    expect(pet.targetId).toBe(idB);
    expect(pet.hp).toBe(10);

    // 2. 相手島が消滅しているがコマンドが途中中止 (餌なし) になる場合: 自動帰還は永続化されない
    pet.away = true;
    pet.targetId = 99999; // 存在しない島ID
    pet.hp = 10;
    islA.esa = 0;
    const res2 = executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsTrain.id, target: idA, x: 0, y: 0, arg: 0 },
      100,
    );
    expect(res2).toBe(0);
    expect(pet.away).toBe(true);
    expect(pet.targetId).toBe(99999);
    expect(pet.hp).toBe(10);

    // 3. 相手島が消滅していてコマンドが正常完了 (餌あり訓練) する場合: 自動帰還・HP全回復が永続化される
    islA.esa = 1;
    const res3 = executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsTrain.id, target: idA, x: 0, y: 0, arg: 0 },
      100,
    );
    expect(res3).toBe(1);
    expect(pet.away).toBe(false);
    expect(pet.targetId).toBeUndefined();
    expect(pet.hp).toBe(30);
  });
});
