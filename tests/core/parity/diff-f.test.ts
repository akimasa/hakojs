import { afterEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import { encodeMonsterValue } from "../../../src/core/hex";
import type { Island, PetMonster } from "../../../src/core/Island";
import { lands as LandKind } from "../../../src/core/lands";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { executeMissileCommand } from "../../../src/core/turn/missile";
import {
  executePetMonsterCommand,
  processPetMonsterBattles,
} from "../../../src/core/turn/monsterBattle";
import {
  executeOceanCommand,
  executeSpaceCommand,
} from "../../../src/core/turn/submaps";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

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
    loses: 0,
    ...overrides,
  };
}

function makeCtx(
  hako: Hakojima,
  turn: number,
): { ctx: TurnContext; eventKeys: string[] } {
  const eventKeys: string[] = [];
  const islandMemo: Record<number, ReturnType<typeof createIslandMemo>> = {};
  for (const isl of hako.islands) {
    islandMemo[isl.id] = createIslandMemo();
  }
  const ctx: TurnContext = {
    hako,
    turn,
    logData: hako.logData,
    islandMemo,
    oceanMap: hako.oceanMap,
    spaceMap: hako.spaceMap,
    getAllIslands: () => hako.islands,
    getIsland: (id) => hako.islands.find((i) => i.id === id),
    random: (n) => (n === 2 ? 1 : 0),
    logEvent: (event) => {
      if ("eventKey" in event && event.eventKey) eventKeys.push(event.eventKey);
    },
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: () => {},
  };
  return { ctx, eventKeys };
}

async function setup(names: string[]): Promise<{
  hako: Hakojima;
  islands: Island[];
}> {
  applyRuleset("qhako", {
    unProtectionTurns: 0,
    giveupTurn: 999,
    attackRestrictTurn: 0,
    turnPrizeUnit: 100,
  });
  const hako = new Hakojima();
  const islands: Island[] = [];
  for (const name of names) {
    const isl = mustGetIsland(hako, await mustCreateIsland(hako, name));
    isl.money = 9000;
    isl.weapon = 100;
    isl.turnsu = 100;
    isl.evil = 100;
    isl.weather = 1111;
    isl.prize = "512,0,"; // 宇宙賞
    islands.push(isl);
  }
  return { hako, islands };
}

describe("[B1] 倒した怪獣の餌はターン後半にストックへ入る (Perl hako-turn.cgi:2730-2731, 6520-6525)", () => {
  async function shoot(monsterKind: number) {
    const { hako, islands } = await setup(["Shooter", "Target"]);
    const [shooter, target] = islands;
    shooter.lands = makeEmptyLands();
    target.lands = makeEmptyLands();
    shooter.lands[1][1] = { kind: LandKind.Base, value: 0 };
    target.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(monsterKind, 1),
    };
    shooter.esa = 6;
    target.esa = 7;
    const { ctx, eventKeys } = makeCtx(hako, 11);
    const range = Array.from({ length: settings.islandSize ** 2 }, (_, i) => i);
    executeMissileCommand(
      ctx,
      shooter,
      coms.coms.missilePP.id,
      target.id,
      5,
      5,
      1,
      0,
      range.map((i) => Math.floor(i / settings.islandSize)),
      range.map((i) => i % settings.islandSize),
    );
    expect(target.lands[5][5].kind).not.toBe(LandKind.Monster);
    return { hako, shooter, target, ctx, eventKeys };
  }

  it("地上: 撃破の直後は前の餌のままで、ターン後半に両方の島へ新しい餌が入る", async () => {
    const { hako, shooter, target, ctx, eventKeys } = await shoot(1);
    expect(shooter.esa).toBe(6);
    expect(target.esa).toBe(7);

    // 同じターンに前の餌を使っても、後半に入るのは新しい餌の1つだけ
    shooter.petMonster = makePet("Pet");
    executePetMonsterCommand(
      ctx,
      shooter,
      {
        kind: coms.coms.monsTrain.id,
        target: shooter.id,
        x: 0,
        y: 0,
        arg: 0,
      },
      0,
    );
    expect(shooter.esa).toBe(0);

    processPetMonsterBattles(ctx, hako, () => 0);
    expect(shooter.esa).toBe(1);
    expect(target.esa).toBe(1);
    expect(eventKeys.filter((k) => k === "esaGet")).toHaveLength(2);
  });

  it("地上: メカいのら(種類0)を倒しても、持っていた餌は両方の島で消えない", async () => {
    const { hako, shooter, target, ctx, eventKeys } = await shoot(0);
    processPetMonsterBattles(ctx, hako, () => 0);
    expect(shooter.esa).toBe(6);
    expect(target.esa).toBe(7);
    expect(eventKeys).not.toContain("esaGet");
  });

  it("地上: 凍結中の着弾側の島には餌が入らない", async () => {
    const { hako, shooter, target, ctx } = await shoot(1);
    target.predelete = true;
    processPetMonsterBattles(ctx, hako, () => 0);
    expect(shooter.esa).toBe(1);
    expect(target.esa).toBe(7);
  });

  it("餌を取ったばかりの島へ、同じターンに餌を譲渡できる", async () => {
    const { hako, shooter, target, ctx } = await shoot(1);
    target.esa = 0;
    executePetMonsterCommand(
      ctx,
      shooter,
      { kind: coms.coms.monsEsaAid.id, target: target.id, x: 0, y: 0, arg: 0 },
      0,
    );
    expect(shooter.esa).toBe(0);
    expect(target.esa).toBe(6);
    processPetMonsterBattles(ctx, hako, () => 0);
    expect(shooter.esa).toBe(1);
    expect(target.esa).toBe(1);
  });

  it.each(["ocean", "space"] as const)(
    "%s: 撃破の直後は前の餌のままで、ターン後半に新しい餌が入る",
    async (where) => {
      const { hako, islands } = await setup(["Hunter"]);
      const [isl] = islands;
      isl.esa = 6;
      const { ctx } = makeCtx(hako, 11);
      if (where === "ocean") {
        isl.lands = makeEmptyLands();
        isl.lands[1][1] = { kind: LandKind.Base, value: 0 };
        hako.oceanMap.grid[4][4] = {
          kind: LandKind.OceanMonster,
          value: encodeMonsterValue(1, 1),
        };
        executeOceanCommand(
          ctx,
          isl,
          {
            kind: coms.coms.oceanMissilePP.id,
            target: isl.id,
            x: 4,
            y: 4,
            arg: 1,
          },
          0,
        );
        expect(hako.oceanMap.grid[4][4].kind).toBe(LandKind.Sea);
      } else {
        hako.spaceMap.grid[1][1] = {
          kind: LandKind.SpaceBase,
          value: 0,
          value2: 100,
          nation: isl.id,
        };
        hako.spaceMap.grid[5][5] = {
          kind: LandKind.Monster,
          value: encodeMonsterValue(1, 1),
          value2: 0,
          nation: 0,
        };
        executeSpaceCommand(
          ctx,
          isl,
          {
            kind: coms.coms.spaceMissilePP.id,
            target: isl.id,
            x: 5,
            y: 5,
            arg: 1,
          },
          0,
        );
        expect(hako.spaceMap.grid[5][5].kind).toBe(LandKind.Sea);
      }
      expect(isl.esa).toBe(6);
      processPetMonsterBattles(ctx, hako, () => 0);
      expect(isl.esa).toBe(1);
    },
  );
});

const STRONG = { atk: 60, spd: 50, skl: 50 };
const WEAK = { hp: 1, atk: 0, spd: 0, skl: 0 };

/** 遠征命令の後と同じ状態にする（Perl hako-turn.cgi:4354-4373） */
function startExpedition(
  attacker: Island,
  defender: Island,
  attackerPet: Partial<PetExt>,
  defenderPet: Partial<PetExt>,
): { atk: PetExt; def: PetExt } {
  const atk = makePet(`${attacker.name}Pet`, {
    ...attackerPet,
    away: true,
    targetId: defender.id,
  });
  const def = makePet(`${defender.name}Pet`, {
    ...defenderPet,
    targetId: attacker.id,
  });
  attacker.petMonster = atk;
  defender.petMonster = def;
  return { atk, def };
}

describe("[B2] 遠征先が凍結中の怪獣は、凍結が解けるまで待つ (Perl hako-turn.cgi:6527-6541)", () => {
  it("遠征先が凍結中の怪獣が2体いても、その2体は戦わない", async () => {
    const { hako, islands } = await setup([
      "AtkA",
      "AtkB",
      "FrozenA",
      "FrozenB",
    ]);
    const [a, b, frozenA, frozenB] = islands;
    const pairA = startExpedition(a, frozenA, STRONG, WEAK);
    const pairB = startExpedition(b, frozenB, WEAK, WEAK);
    frozenA.predelete = true;
    frozenB.predelete = true;

    const { ctx, eventKeys } = makeCtx(hako, 11);
    processPetMonsterBattles(ctx, hako, () => 0);
    expect(eventKeys).toEqual([]);
    expect(pairA.atk).toMatchObject({
      away: true,
      targetId: frozenA.id,
      wins: 0,
    });
    expect(pairB.atk).toMatchObject({
      away: true,
      targetId: frozenB.id,
      hp: 1,
      loses: 0,
    });

    // 凍結が解けたら、本来の相手と戦う
    frozenA.predelete = false;
    processPetMonsterBattles(ctx, hako, () => 0);
    expect(pairA.atk).toMatchObject({ away: false, wins: 1 });
    expect(pairA.def).toMatchObject({ targetId: undefined, loses: 1 });
    expect(pairB.atk).toMatchObject({ away: true, targetId: frozenB.id });
  });
});

describe("[B3] 遠征した側の島が凍結中でも、防衛側の島の処理で戦う (Perl hako-turn.cgi:6527-6563)", () => {
  it("遠征側が凍結中なら戦い、防衛側が凍結中なら戦わない", async () => {
    const { hako, islands } = await setup(["Atk", "Def"]);
    const [attacker, defender] = islands;
    const { atk, def } = startExpedition(attacker, defender, STRONG, WEAK);
    const { ctx } = makeCtx(hako, 11);

    defender.predelete = true;
    processPetMonsterBattles(ctx, hako, () => 0);
    expect(atk.wins).toBe(0);

    defender.predelete = false;
    attacker.predelete = true;
    processPetMonsterBattles(ctx, hako, () => 0);
    expect(atk).toMatchObject({
      away: false,
      targetId: undefined,
      wins: 1,
      winh: 1,
    });
    expect(def).toMatchObject({ targetId: undefined, loses: 1 });
  });
});

describe("[B4] 怪獣杯は島ごとに「バトル→杯の判定→0に戻す」の順で決まる (Perl hako-turn.cgi:6794-6889)", () => {
  it.each([
    {
      label: "遠征側が先: 勝ち星は来期に入る",
      attackerFirst: true,
      champion: null,
      winh: 1,
    },
    {
      label: "防衛側が先: 勝ち星は今期に入る",
      attackerFirst: false,
      champion: "Atk",
      winh: 0,
    },
  ])("遠征側の勝利、$label", async ({ attackerFirst, champion, winh }) => {
    const { hako, islands } = await setup(["Atk", "Def"]);
    const [attacker, defender] = islands;
    const { atk } = startExpedition(
      attacker,
      defender,
      { ...STRONG, winh: 2 },
      WEAK,
    );
    const { ctx } = makeCtx(hako, 100);
    const championId = processPetMonsterBattles(
      ctx,
      hako,
      () => 0,
      attackerFirst ? [0, 1] : [1, 0],
      { deferCupAward: true },
    );
    expect(championId).toBe(champion ? attacker.id : null);
    expect(atk).toMatchObject({ wins: 1, winh });
    // 授与は呼び出し側に任せる
    expect(attacker.presents[10]).toBe(0);
  });

  it.each([[[0, 1]], [[1, 0]]])(
    "防衛側の勝利は処理順 %j によらず今期に入る",
    async (order) => {
      const { hako, islands } = await setup(["Atk", "Def"]);
      const [attacker, defender] = islands;
      const { def } = startExpedition(attacker, defender, WEAK, {
        ...STRONG,
        winh: 2,
      });
      const { ctx } = makeCtx(hako, 100);
      processPetMonsterBattles(ctx, hako, () => 0, order);
      expect(defender.presents[10]).toBe(1);
      expect(attacker.presents[10]).toBe(0);
      expect(def).toMatchObject({ wins: 1, winh: 0 });
    },
  );
});
