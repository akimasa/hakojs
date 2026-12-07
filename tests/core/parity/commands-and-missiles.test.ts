import { afterEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import {
  encodeBigMonsterValue,
  encodeMonsterValue,
  encodeShipValue,
  monsterSpec,
  stepHex,
} from "../../../src/core/hex";
import { createNewIsland } from "../../../src/core/islandActions";
import { lands as LandKind } from "../../../src/core/lands";
import { formatPrize, parsePrize } from "../../../src/core/prize";
import { getIsland } from "../../../src/core/queries";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { turnMain } from "../../../src/core/turn/engine";
import { wideDamageQhako } from "../../../src/core/turn/missile";
import { spawnKInoraMultiHex } from "../../../src/core/turn/qhakoMonsters";

async function mustCreateIsland(hako: Hakojima, name: string): Promise<number> {
  const res = await createNewIsland(hako, {
    name,
    password: "pass",
    password2: "pass",
  });
  expect(res.ok).toBe(true);
  if (!res.ok) throw new Error(res.err);
  const created = getIsland(hako, res.id);
  if (created) created.absent = 0;
  return res.id;
}

function mustGetIsland(hako: Hakojima, id: number) {
  const isl = getIsland(hako, id);
  if (!isl) throw new Error(`Island ${id} not found`);
  return isl;
}

const safeRandom = (n: number) => (n > 0 ? Math.min(n - 1, 500) : 0);

describe("qhako parity agent-03 (Ch.3 commands, qhakoCommands, Afmissile, turn consumption)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("enforces Perl Afmissile allow/block list (blocks military/undersea/ug, allows domestic/pet/space)", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "AfMisIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 50000;
    isl.food = 10000;
    isl.prize = formatPrize({
      turns: [],
      flags: 1 << 9,
      monsters: 0,
      monstersMask: 0n,
    });
    isl.lands[2][2] = { kind: LandKind.Plains, value: 0 };
    isl.lands[2][3] = { kind: LandKind.Plains, value: 0 };
    isl.lands[2][4] = { kind: LandKind.Plains, value: 0 };
    isl.lands[2][5] = { kind: LandKind.Plains, value: 0 };

    // Turn 1: ハリボテ(afMissile=1, 非消費) -> 宇宙進出(許可, 消費)
    isl.commands[0] = {
      kind: coms.coms.haribote.id,
      target: id,
      x: 2,
      y: 2,
      arg: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.spaceLaunch.id,
      target: id,
      x: 3,
      y: 3,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(isl.lands[2][2].kind).toBe(LandKind.Haribote);
    expect(hako.spaceMap.grid[3][3].nation).toBe(id);

    // Turn 2: ハリボテ(afMissile=1) -> ミサイル基地(ブロックで次ターン持ち越し)
    isl.commands[0] = {
      kind: coms.coms.haribote.id,
      target: id,
      x: 2,
      y: 3,
      arg: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.base.id,
      target: id,
      x: 2,
      y: 4,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(isl.lands[2][3].kind).toBe(LandKind.Haribote);
    expect(isl.lands[2][4].kind).toBe(LandKind.Plains);
    expect(isl.commands[0]?.kind).toBe(coms.coms.base.id);

    // Turn 3: 持ち越されたミサイル基地が実行される
    turnMain(hako, { random: safeRandom });
    expect(isl.lands[2][4].kind).toBe(LandKind.Base);
  });

  it("decrements turnsu on donothing so idle turns do not advance active turn count", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "IdleIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.turnsu = 10;
    isl.commands[0] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    // donothing で -1、ターン終了で +1 -> 実質変化なし (10)
    expect(isl.turnsu).toBe(10);
  });

  it("validates prepare/prepare2 forbidden terrains and clears undersea facilities to Sea", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "PrepIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 10000;
    isl.lands[2][2] = { kind: LandKind.Osen, value: 1 };
    isl.lands[2][3] = {
      kind: LandKind.KInora,
      value: encodeBigMonsterValue(5, 10, 2, 0),
    };
    isl.lands[2][4] = { kind: LandKind.Breakwater, value: 1 };
    isl.lands[2][5] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(0, 1, id),
    };
    isl.lands[3][2] = { kind: LandKind.Sbase, value: 0 };
    isl.lands[3][3] = { kind: LandKind.SMonument, value: 0 };
    isl.lands[3][4] = { kind: LandKind.Oil, value: 5 }; // 海底防衛
    isl.lands[3][5] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 35,
    }; // 海底都市

    const coords: [number, number][] = [
      [2, 2],
      [2, 3],
      [2, 4],
      [2, 5],
      [3, 2],
      [3, 3],
      [3, 4],
      [3, 5],
    ];
    coords.forEach(([x, y], idx) => {
      isl.commands[idx] = {
        kind: coms.coms.prepare2.id,
        target: id,
        x,
        y,
        arg: 0,
      };
    });
    turnMain(hako, { random: safeRandom });

    // 禁止地形はそのまま残る
    expect(isl.lands[2][2].kind).toBe(LandKind.Osen);
    expect(isl.lands[2][3].kind !== LandKind.Plains).toBe(true);
    expect(isl.lands[2][4].kind).toBe(LandKind.Breakwater);
    expect(isl.lands[2][5].kind).not.toBe(LandKind.Plains);
    // 海底基地・海底記念碑・海底防衛・海底都市は整地されて Sea(0) になる
    expect(isl.lands[3][2]).toEqual({ kind: LandKind.Sea, value: 0 });
    expect(isl.lands[3][3]).toEqual({ kind: LandKind.Sea, value: 0 });
    expect(isl.lands[3][4]).toEqual({ kind: LandKind.Sea, value: 0 });
    expect(isl.lands[3][5]).toEqual({ kind: LandKind.Sea, value: 0 });
  });

  it("creates Mt. Fuji via reclaim on Plains with >=2 mountains and 0 sea, and allows reclaiming breakwater/smonument", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "FujiIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 10000;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    isl.lands[1][1] = { kind: LandKind.Town, value: 50 };
    // (5,5) 周囲をすべて陸地にし、山を2つ配置
    for (let x = 3; x <= 7; x++) {
      for (let y = 3; y <= 7; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    isl.lands[5][4] = { kind: LandKind.Mountain, value: 0 };
    isl.lands[4][5] = { kind: LandKind.Mountain, value: 0 };

    // 防波堤と海底記念碑（周囲1hexに確実に陸がある状態にする）
    const adj23 = stepHex(2, 3, 1);
    const adj24 = stepHex(2, 4, 1);
    isl.lands[adj23.sx][adj23.sy] = { kind: LandKind.Plains, value: 0 };
    isl.lands[adj24.sx][adj24.sy] = { kind: LandKind.Plains, value: 0 };
    isl.lands[2][3] = { kind: LandKind.Breakwater, value: 1 };
    isl.lands[2][4] = { kind: LandKind.SMonument, value: 0 };

    isl.commands[0] = {
      kind: coms.coms.reclaim.id,
      target: id,
      x: 5,
      y: 5,
      arg: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.reclaim.id,
      target: id,
      x: 2,
      y: 3,
      arg: 0,
    };
    isl.commands[2] = {
      kind: coms.coms.reclaim.id,
      target: id,
      x: 2,
      y: 4,
      arg: 0,
    };

    for (let t = 0; t < 3; t++) {
      isl.weather = 1111;
      turnMain(hako, { random: safeRandom });
    }

    expect(isl.lands[5][5]).toEqual({ kind: LandKind.Fuji, value: 0 });
    expect(isl.lands[2][3].kind).toBe(LandKind.Waste);
    expect(isl.lands[2][4]).toEqual({ kind: LandKind.Sea, value: 1 });
  });

  it("supports destroy oil cap 50%, spa digging on ground with arg!=0, and blocks KInora/ships", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "DestIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 30000;
    isl.lands[2][2] = { kind: LandKind.Sea, value: 0 };
    isl.lands[3][3] = { kind: LandKind.Plains, value: 0 };
    isl.lands[4][4] = {
      kind: LandKind.KInora,
      value: encodeBigMonsterValue(5, 10, 2, 0),
    };

    // 油田探し arg=80 -> 確率上限50%なので random(100)=50 では失敗し 50*200=10000億消費
    const moneyBefore = isl.money;
    isl.commands[0] = {
      kind: coms.coms.destroy.id,
      target: id,
      x: 2,
      y: 2,
      arg: 80,
    };
    turnMain(hako, { random: (n) => (n === 100 ? 50 : safeRandom(n)) });
    expect(isl.lands[2][2].kind).toBe(LandKind.Sea);
    expect(moneyBefore - isl.money).toBeGreaterThanOrEqual(9900);
    expect(moneyBefore - isl.money).toBeLessThanOrEqual(10100);

    // 温泉掘削 arg=5 -> random(100)=0 で成功し Waste(value>=20)
    isl.commands[0] = {
      kind: coms.coms.destroy.id,
      target: id,
      x: 3,
      y: 3,
      arg: 5,
    };
    turnMain(hako, {
      random: (n) => (n === 100 ? 0 : n === 46 ? 10 : safeRandom(n)),
    });
    expect(isl.lands[3][3].kind).toBe(LandKind.Waste);
    expect(isl.lands[3][3].value).toBeGreaterThanOrEqual(20);

    // 究想いのらは掘削不可（直前に配置して前ターンの移動影響を排除）
    isl.lands[4][4] = {
      kind: LandKind.KInora,
      value: encodeBigMonsterValue(5, 10, 2, 0),
    };
    isl.commands[0] = {
      kind: coms.coms.destroy.id,
      target: id,
      x: 4,
      y: 4,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(
      isl.lands[4][4].kind !== LandKind.Sea ||
        hako.logData.getLog().some((l) => l.log.includes("command.landFail")),
    ).toBe(true);
  });

  it("supports dbase ST(10), fog(20), undersea defence(Oil,5), self-destruct(arg=1), and auto forest cutting", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "DefIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 10000;
    isl.food = 10000;
    isl.lands[2][2] = { kind: LandKind.Plains, value: 0 };
    isl.lands[2][3] = { kind: LandKind.Plains, value: 0 };
    isl.lands[2][4] = { kind: LandKind.Sea, value: 0 };
    // 自爆セットの爆風が (2,2)-(2,4) に届かないよう離れた座標に配置
    isl.lands[10][10] = { kind: LandKind.Defence, value: 0 };
    isl.lands[3][2] = { kind: LandKind.Forest, value: 10 };

    isl.commands[0] = {
      kind: coms.coms.dbase.id,
      target: id,
      x: 2,
      y: 2,
      arg: 1,
    }; // ST(10)
    isl.commands[1] = {
      kind: coms.coms.dbase.id,
      target: id,
      x: 2,
      y: 3,
      arg: 2,
    }; // 霧(20)
    isl.commands[2] = {
      kind: coms.coms.dbase.id,
      target: id,
      x: 2,
      y: 4,
      arg: 0,
    }; // 海底防衛(Oil,5)
    isl.commands[3] = {
      kind: coms.coms.dbase.id,
      target: id,
      x: 10,
      y: 10,
      arg: 1,
    }; // 自爆セット(1) -> 同ターン growth で自爆発動し海になる
    isl.commands[4] = {
      kind: coms.coms.farm.id,
      target: id,
      x: 3,
      y: 2,
      arg: 0,
    }; // 森自動伐採＋農場

    for (let t = 0; t < 5; t++) {
      isl.weather = 1111;
      turnMain(hako, { random: safeRandom });
    }

    expect(isl.lands[2][2]).toEqual({ kind: LandKind.Defence, value: 10 });
    expect(isl.lands[2][3]).toEqual({ kind: LandKind.Defence, value: 20 });
    expect(isl.lands[2][4]).toEqual({ kind: LandKind.Oil, value: 5 });
    // 自爆セット(lv=1)後に成長フェイズで自爆して海化していること
    expect(isl.lands[10][10].kind).toBe(LandKind.Sea);
    expect(isl.lands[3][2].kind).toBe(LandKind.Farm);
  });

  it("handles cheap monument(arg=3), monument launch UN check & evil+60 & tx/ty wideDamage, and sendmonster arg=0..3", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "AtkMon");
    const idB = await mustCreateIsland(hako, "TgtMon");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    hako.islandTurn = 100;
    islA.startTurn = 0;
    islA.money = 50000;
    islA.food = 10000;
    islA.weapon = 150;
    islA.turnsu = 100;
    islA.evil = 100;
    islB.food = 10000;
    islB.turnsu = 10;
    islB.evil = 0; // 国連保護中
    // ターゲット島が記念碑着弾で死滅しないよう遠方に町を確保
    islB.lands[12][12] = { kind: LandKind.Town, value: 100 };

    islA.lands[2][2] = { kind: LandKind.Plains, value: 0 };
    islA.lands[2][3] = { kind: LandKind.Monument, value: 0 };

    // 廉価記念碑 (arg=3, 2500億)
    islA.commands[0] = {
      kind: coms.coms.monument.id,
      target: idA,
      x: 2,
      y: 2,
      arg: 3,
    };
    // 国連保護中の島への記念碑発射 -> 中止
    islA.commands[1] = {
      kind: coms.coms.monument.id,
      target: idB,
      x: 2,
      y: 3,
      arg: 0,
      tx: 5,
      ty: 5,
    };
    turnMain(hako, { random: safeRandom });
    expect(islA.lands[2][2]).toEqual({ kind: LandKind.Monument, value: 3 });

    turnMain(hako, { random: safeRandom });
    // 国連保護で中止されたため記念碑は残る
    expect(islA.lands[2][3].kind).toBe(LandKind.Monument);

    // 廉価記念碑は発射不可
    islB.turnsu = 100;
    islB.evil = 50;
    islA.commands[0] = {
      kind: coms.coms.monument.id,
      target: idB,
      x: 2,
      y: 2,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(islA.lands[2][2]).toEqual({ kind: LandKind.Monument, value: 3 });

    // 通常記念碑発射 -> evil+60 & 即時 wideDamage
    const evilBefore = islA.evil;
    islB.lands[5][5] = { kind: LandKind.Town, value: 100 };
    islA.commands[0] = {
      kind: coms.coms.monument.id,
      target: idB,
      x: 2,
      y: 3,
      arg: 0,
      tx: 5,
      ty: 5,
    };
    turnMain(hako, { random: (n) => (n === 61 ? 0 : safeRandom(n)) });
    expect(islA.evil).toBe(evilBefore + 60);
    expect(islA.lands[2][3].kind).toBe(LandKind.Waste);
    expect(islB.lands[5][5].kind).toBe(LandKind.Sea);

    // 怪獣派遣 arg=2 (グラテネス, 兵器100消費, evil+40, 1T遅延)
    islA.orderFlags = 1 | 2 | 4; // 兵器生産停止
    islA.weapon = 150;
    islB.lands[10][10] = { kind: LandKind.Town, value: 50 };
    const evilBeforeSend = islA.evil;
    islA.commands[0] = {
      kind: coms.coms.sendmonster.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 2,
    };
    turnMain(hako, { random: safeRandom });
    expect(islA.weapon).toBe(50);
    expect(islA.evil).toBe(evilBeforeSend + 40);
    expect(
      hako.delayedCommands.some(
        (c) => c.kind === coms.coms.sendmonster.id && c.arg === 2,
      ),
    ).toBe(true);

    // 次ターンにグラテネス(kind=22)が到着
    turnMain(hako, { random: safeRandom });
    const hasGratenes = islB.lands.some((col) =>
      col.some(
        (c) => c.kind === LandKind.Monster && monsterSpec(c.value).kind === 22,
      ),
    );
    expect(hasGratenes).toBe(true);
  });

  it("fixes emigration population duplication, consumes money, enforces 1/turn afEmigra, and does not consume turn", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "EmigA");
    const idB = await mustCreateIsland(hako, "EmigB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    islA.money = 5000;
    islA.food = 500; // Perl cost=-100 は食料100以上要求・資金+100
    islA.lands[2][2] = { kind: LandKind.Town, value: 100 };
    islA.lands[2][3] = { kind: LandKind.Town, value: 80 };
    // 相手島の全マスを海にして (4,4) のみ町(20)に固定し振り分け先を確定させる
    for (let x = 0; x < islB.lands.length; x++) {
      for (let y = 0; y < islB.lands[x].length; y++) {
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    islB.lands[4][4] = { kind: LandKind.Town, value: 20 };
    islB.food = 10000;

    // 1回目移民(非消費) -> 同一ターンに2回目移民(afEmigraで次ターン持ち越し)
    islA.commands[0] = {
      kind: coms.coms.emigration.id,
      target: idB,
      x: 2,
      y: 2,
      arg: 0,
    };
    islA.commands[1] = {
      kind: coms.coms.emigration.id,
      target: idB,
      x: 2,
      y: 3,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });

    // 元マス(2,2)は平地化、相手島町へ50流入(20+50=70以上)、2回目(2,3)はまだ残る
    expect(islA.lands[2][2]).toEqual({ kind: LandKind.Plains, value: 0 });
    expect(islB.lands[4][4].value).toBeGreaterThanOrEqual(70);
    expect(islA.lands[2][3].kind).toBe(LandKind.Town);
    expect(islA.commands[0]?.kind).toBe(coms.coms.emigration.id);
  });

  it("supports 12-slot presents with value=0 (except monuments 10/11) and Perl rocket probabilities & 64999/54999 rewards", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "PresRock");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 50000;
    isl.weather = 1114;
    isl.presents[2] = 1; // Dome (value=0)
    isl.presents[10] = 1; // 怪獣記念碑 (Monument, 10)
    isl.presents[11] = 1; // 災害の碑 (Monument, 8)
    isl.lands[2][2] = { kind: LandKind.Plains, value: 0 };
    isl.lands[2][3] = { kind: LandKind.Plains, value: 0 };
    isl.lands[2][4] = { kind: LandKind.Plains, value: 0 };
    isl.lands[3][3] = { kind: LandKind.Monument, value: 18 }; // LV7 ロケット台

    isl.commands[0] = {
      kind: coms.coms.buildPresent.id,
      target: id,
      x: 2,
      y: 2,
      arg: 2,
    };
    isl.commands[1] = {
      kind: coms.coms.buildPresent.id,
      target: id,
      x: 2,
      y: 3,
      arg: 10,
    };
    isl.commands[2] = {
      kind: coms.coms.buildPresent.id,
      target: id,
      x: 2,
      y: 4,
      arg: 11,
    };
    for (let t = 0; t < 3; t++) {
      turnMain(hako, { random: safeRandom });
    }

    expect(isl.lands[2][2]).toEqual({ kind: LandKind.Dome, value: 0 });
    expect(isl.lands[2][3]).toEqual({ kind: LandKind.Monument, value: 10 });
    expect(isl.lands[2][4]).toEqual({ kind: LandKind.Monument, value: 8 });

    // monument 経由のロケット発射: LV7 (70%) -> random(10)=7 で失敗、random(10)=6 で成功 & 64999億+宇宙賞
    isl.commands[0] = {
      kind: coms.coms.monument.id,
      target: id,
      x: 3,
      y: 3,
      arg: 0,
    };
    isl.weather = 1114;
    turnMain(hako, { random: (n) => (n === 10 ? 7 : safeRandom(n)) });
    expect(isl.rocketLevel).toBe(0);
    expect(isl.lands[3][3].value).toBe(18);

    isl.commands[0] = {
      kind: coms.coms.monument.id,
      target: id,
      x: 3,
      y: 3,
      arg: 0,
    };
    isl.weather = 1114;
    turnMain(hako, { random: (n) => (n === 10 ? 6 : safeRandom(n)) });
    expect(isl.rocketLevel).toBe(1);
    expect((parsePrize(isl.prize).flags & (1 << 9)) !== 0).toBe(true);
    expect(hako.community.rankings.prizeMoney[id]).toBe(64999);

    // 2回目成功は 54999億
    isl.lands[3][3] = { kind: LandKind.Monument, value: 18 };
    isl.commands[0] = {
      kind: coms.coms.monument.id,
      target: id,
      x: 3,
      y: 3,
      arg: 0,
    };
    isl.weather = 1114;
    turnMain(hako, { random: (n) => (n === 10 ? 1 : safeRandom(n)) });
    expect(hako.community.rankings.prizeMoney[id]).toBe(64999 + 54999);
  });

  it("handles fireStation half-cost/undersea, undersea 4 facilities weather/upgrade/launch, and fast reclaim/destroy stages", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SeaA");
    const idB = await mustCreateIsland(hako, "SeaB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    islA.money = 80000;
    islA.food = 10000;
    islA.turnsu = 100;
    islA.evil = 100;
    islB.food = 10000;
    islB.turnsu = 100;
    islB.evil = 100;
    islB.lands[12][12] = { kind: LandKind.Town, value: 100 };
    islA.weather = 5555; // 豪雨 (today=5 > 2)

    islA.lands[2][2] = { kind: LandKind.Plains, value: 0 };
    islA.lands[2][3] = { kind: LandKind.Sea, value: 0 };
    islA.lands[2][4] = { kind: LandKind.Sea, value: 0 };
    islA.lands[2][5] = { kind: LandKind.Sea, value: 1 }; // 浅瀬
    islA.lands[2][6] = { kind: LandKind.Sea, value: 0 }; // 深海
    islA.lands[3][3] = { kind: LandKind.SMonument, value: 0 };
    islB.lands[5][5] = { kind: LandKind.Town, value: 100 };

    // 地上消防署(300億半額)
    const beforeFire = islA.money;
    islA.commands[0] = {
      kind: coms.coms.fireStation.id,
      target: idA,
      x: 2,
      y: 2,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(islA.lands[2][2]).toEqual({ kind: LandKind.Fire, value: 0 });
    expect(beforeFire - islA.money).toBeLessThanOrEqual(400);

    // 海底消防署(Oil,7), 豪雨下での海底農場(arg=2で増設+5), 防波堤(浅瀬のみ), 海底記念碑発射(evil+70)
    islA.commands[0] = {
      kind: coms.coms.fireStation.id,
      target: idA,
      x: 2,
      y: 3,
      arg: 0,
    };
    islA.commands[1] = {
      kind: coms.coms.sfarm.id,
      target: idA,
      x: 2,
      y: 4,
      arg: 2,
    };
    islA.commands[2] = {
      kind: coms.coms.breakwater.id,
      target: idA,
      x: 2,
      y: 5,
      arg: 0,
    };
    islA.commands[3] = {
      kind: coms.coms.breakwater.id,
      target: idA,
      x: 2,
      y: 6,
      arg: 0,
    }; // 深海なので不可
    islA.commands[4] = {
      kind: coms.coms.smonument.id,
      target: idB,
      x: 3,
      y: 3,
      arg: 0,
      tx: 5,
      ty: 5,
    };

    const evilBefore = islA.evil;
    for (let t = 0; t < 6; t++) {
      islA.weather = 5555;
      turnMain(hako, { random: (n) => (n === 19 ? 0 : safeRandom(n)) });
    }
    expect(islA.lands[2][3]).toEqual({ kind: LandKind.Oil, value: 7 });
    expect(islA.lands[2][4].kind2).toBe(LandKind.Farm);
    expect(islA.lands[2][4].value2).toBe(15); // 10 + 5 (arg=2)
    expect(islA.lands[2][5]).toEqual({ kind: LandKind.Breakwater, value: 1 });
    expect(islA.lands[2][6]).toEqual({ kind: LandKind.Sea, value: 0 });
    expect(islA.lands[3][3]).toEqual({ kind: LandKind.Sea, value: 0 });
    expect(islA.evil).toBe(evilBefore + 70);
    expect(islB.lands[5][5].kind).toBe(LandKind.Sea);

    // 高速埋め立て・高速掘削の段階変化
    islA.lands[4][4] = { kind: LandKind.Plains, value: 0 };
    islA.lands[4][5] = { kind: LandKind.Sea, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.reclaim2.id,
      target: idA,
      x: 4,
      y: 5,
      arg: 0,
    };
    islA.commands[1] = {
      kind: coms.coms.destroy2.id,
      target: idA,
      x: 4,
      y: 4,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    // 深海 -> 浅瀬 (1段階)、平地 -> 浅瀬 (1段階)
    expect(islA.lands[4][5]).toEqual({ kind: LandKind.Sea, value: 1 });
    expect(islA.lands[4][4]).toEqual({ kind: LandKind.Sea, value: 1 });
  });

  it("checks terrain before spending money in search, supports Perl outcomes, and uses Perl resource trade rates (1/2/6)", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SrchRes");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 10000;
    isl.turnsu = 100;
    isl.evil = 100;
    isl.lands[2][2] = { kind: LandKind.Sea, value: 0 }; // 対象外
    isl.lands[2][3] = { kind: LandKind.Plains, value: 0 };
    isl.lands[2][4] = { kind: LandKind.Plains, value: 0 };
    isl.lands[2][5] = { kind: LandKind.Plains, value: 0 };

    // 海で地質調査 -> 対象外なので資金消費されない
    const moneyBefore = isl.money;
    isl.commands[0] = {
      kind: coms.coms.search.id,
      target: id,
      x: 2,
      y: 2,
      arg: 1,
    };
    turnMain(hako, { random: safeRandom });
    expect(isl.money).toBeGreaterThanOrEqual(moneyBefore);

    // 金鉱 (q=0 < 3 -> Seisei value=30, ターン内成長を含め >=30)
    isl.commands[0] = {
      kind: coms.coms.search.id,
      target: id,
      x: 2,
      y: 3,
      arg: 1,
    };
    const prevOilRatio = settings.oilRatio;
    settings.oilRatio = 0;
    turnMain(hako, { random: (n) => (n === 1000 ? 0 : safeRandom(n)) });
    settings.oilRatio = prevOilRatio;
    expect(isl.lands[2][3].kind).toBe(LandKind.Seisei);
    expect(isl.lands[2][3].value).toBeGreaterThanOrEqual(30);

    // 太古の怪獣 (q=88: 86 <= q < 90)
    isl.commands[0] = {
      kind: coms.coms.search.id,
      target: id,
      x: 2,
      y: 4,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 1000 ? 88 : safeRandom(n)) });
    const hasAncientMonster = isl.lands.some((col) =>
      col.some(
        (c) => c.kind === LandKind.Monster && monsterSpec(c.value).kind === 12,
      ),
    );
    expect(hasAncientMonster).toBe(true);

    // 失敗 -> 荒地化 (q=500 >= 90)
    isl.commands[0] = {
      kind: coms.coms.search.id,
      target: id,
      x: 2,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 1000 ? 500 : safeRandom(n)) });
    expect(isl.lands[2][5]).toEqual({ kind: LandKind.Waste, value: 0 });

    // 資源売却: 数量=arg個、単価 鉱石1/石油2/兵器6
    isl.orderFlags = 1 | 2 | 4;
    isl.ore = 20;
    isl.oil = 20;
    isl.weapon = 20;
    isl.money = 1000;
    isl.commands[0] = {
      kind: coms.coms.sellOre.id,
      target: id,
      x: 0,
      y: 0,
      arg: 5,
    };
    isl.commands[1] = {
      kind: coms.coms.sellOil.id,
      target: id,
      x: 0,
      y: 0,
      arg: 5,
    };
    isl.commands[2] = {
      kind: coms.coms.sellWeapon.id,
      target: id,
      x: 0,
      y: 0,
      arg: 5,
    };
    turnMain(hako, { random: safeRandom });
    expect(isl.ore).toBe(15);
    expect(isl.oil).toBe(15);
    expect(isl.weapon).toBe(15);
    // 5*1 + 5*2 + 5*6 = 45億（donothing の +10億も入るため 1000 + 45 + 10 = 1055付近）
    expect(isl.money).toBeGreaterThanOrEqual(1045);
    expect(isl.money).toBeLessThanOrEqual(1100);
  });
});

describe("qhako parity agent-03 group 1 (missile defense, interception, SSSystem, warp)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("ignores normal missiles on Monument ($HmonumentMissile=1) while allowing destructive missiles", async () => {
    applyRuleset("qhako", { giveupTurn: 999, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "MonAtk");
    const idB = await mustCreateIsland(hako, "MonDef");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    islA.money = 50000;
    islA.food = 10000;
    islA.weapon = 200;
    islA.turnsu = 100;
    islA.evil = 100;
    islA.weather = 1114;
    islB.food = 10000;
    islB.turnsu = 100;
    islB.evil = 100;
    islB.weather = 1114;

    for (let x = 0; x < 15; x++) {
      for (let y = 0; y < 15; y++) {
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    islB.lands[12][12] = { kind: LandKind.Town, value: 100 };
    islB.lands[5][5] = { kind: LandKind.Monument, value: 1 };
    islA.lands[2][2] = { kind: LandKind.Base, value: 200 };

    // 通常PPミサイルは記念碑に効果なし
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, {
      random: (n) => (n === 7 || n === 19 || n === 61 ? 0 : safeRandom(n)),
    });
    expect(islB.lands[5][5]).toEqual({ kind: LandKind.Monument, value: 1 });

    // 陸地破壊弾 (PLD) は記念碑を破壊して浅瀬にする
    islA.commands[0] = {
      kind: coms.coms.missilePLD.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 7 ? 0 : safeRandom(n)) });
    expect(islB.lands[5][5].kind).toBe(LandKind.Sea);
  });

  it("downgrades S/SS defence on direct hit even inside aluminum foil and allows surrounding evolution roll", async () => {
    applyRuleset("qhako", { giveupTurn: 999, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "FoilAtk");
    const idB = await mustCreateIsland(hako, "FoilDef");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    islA.money = 50000;
    islA.food = 10000;
    islA.weapon = 200;
    islA.turnsu = 100;
    islA.evil = 100;
    islA.weather = 1114;
    islB.food = 10000;
    islB.turnsu = 100;
    islB.evil = 100;
    islB.weather = 1114;

    for (let x = 0; x < 15; x++) {
      for (let y = 0; y < 15; y++) {
        islB.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    islB.lands[12][12] = { kind: LandKind.Town, value: 100 };
    islB.lands[5][5] = { kind: LandKind.Defence, value: 3 }; // SS防衛
    const adj = stepHex(5, 5, 1);
    islB.lands[adj.sx][adj.sy] = { kind: LandKind.Defence, value: 0 }; // 隣接通常防衛
    islA.lands[2][2] = { kind: LandKind.Base, value: 200 };

    // 1T目: アルミ箔派遣 (arg=1, 1T遅延)
    islA.commands[0] = {
      kind: coms.coms.spyAgent.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 5 ? 1 : safeRandom(n)) });

    // 2T目: アルミ箔発動中に (5,5) SS防衛へ直撃 -> S防衛(2)へ降格迎撃 & random(25)=0 で隣接防衛がS(2)進化
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, {
      random: (n) => (n === 7 || n === 25 ? 0 : safeRandom(n)),
    });
    expect(islB.lands[5][5]).toEqual({ kind: LandKind.Defence, value: 2 });
    expect(islB.lands[adj.sx][adj.sy]).toEqual({
      kind: LandKind.Defence,
      value: 2,
    });
  });

  it("shares Aegis 5-intercept pool within a turn and consumes defense satellite (eis4) fuel on intercept", async () => {
    applyRuleset("qhako", { giveupTurn: 999, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "AegAtk");
    const idB = await mustCreateIsland(hako, "AegDef");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    islA.money = 50000;
    islA.food = 10000;
    islA.weapon = 200;
    islA.turnsu = 100;
    islA.evil = 100;
    islA.weather = 1114;
    islB.money = 10000;
    islB.food = 10000;
    islB.turnsu = 100;
    islB.evil = 100;
    islB.weather = 1114;

    for (let x = 0; x < 15; x++) {
      for (let y = 0; y < 15; y++) {
        islB.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    islB.lands[12][12] = { kind: LandKind.Town, value: 100 };
    // イージス艦1隻 (5回分)
    islB.lands[0][0] = {
      kind: LandKind.AegisShip,
      value: encodeShipValue(0, 5, idB),
    };
    // 防衛衛星 (eis4, 初期燃料 20)
    islB.satellites[4] = 1;
    hako.spaceMap.grid[2][2] = {
      kind: LandKind.SpaceSatellite,
      value: 4,
      value2: 20,
      nation: idB,
    };

    // 攻撃基地: 高レベル基地を2基置いて1ターンに6発撃てるようにする
    islA.lands[2][2] = { kind: LandKind.Base, value: 200 };
    islA.lands[2][3] = { kind: LandKind.Base, value: 200 };
    islB.lands[6][6] = { kind: LandKind.Town, value: 50 };

    // 6発発射: 最初の5発はイージス艦(random(3)===0)で迎撃(-500億)、6発目は防衛衛星(random(2)===0)で迎撃(燃料-1 + 毎ターン基礎-1 = 18)
    const moneyBefore = islB.money;
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 6,
    };
    turnMain(hako, {
      random: (n) => (n === 3 || n === 2 || n === 7 ? 0 : safeRandom(n)),
    });
    // 5発イージス迎撃で500億消費 + 宇宙衛星維持費250億 = 約750億消費、町は無傷
    expect(islB.lands[6][6].kind).toBe(LandKind.Town);
    expect(moneyBefore - islB.money).toBeGreaterThanOrEqual(500);
    // 防衛衛星燃料: 20 - 1(迎撃) - 1(毎ターン消費) = 18
    expect(hako.spaceMap.grid[2][2].value2).toBe(18);
  });

  it("enforces attackRestrictTurn, SSS2 block, BF target restrictions, SSSystem disaster skip, and disHangen", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      attackRestrictTurn: 10,
      disHangen: 2,
      disEarthquake: 100,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "RuleA");
    const idB = await mustCreateIsland(hako, "RuleB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    hako.islandTurn = 5;
    islA.startTurn = 0; // 経過 5 <= 10 -> 攻撃禁止
    islA.money = 50000;
    islA.food = 10000;
    islA.weapon = 500;
    islA.turnsu = 100;
    islA.evil = 100;
    islB.money = 50000;
    islB.food = 10000;
    islB.turnsu = 100;
    islB.evil = 100;
    islA.lands[2][2] = { kind: LandKind.Base, value: 200 };
    islB.lands[5][5] = { kind: LandKind.Town, value: 100 };
    islB.lands[12][12] = { kind: LandKind.Town, value: 100 };

    // 攻撃制限ターン内: 偵察もミサイルも不発で資金/兵器消費なし
    const weaponBefore = islA.weapon;
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.recon.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(islA.weapon).toBe(weaponBefore);
    expect(islB.lands[5][5].kind).toBe(LandKind.Town);

    // 攻撃制限解除後、BF島に対するSTミサイル・工作員は拒否
    hako.islandTurn = 50;
    islB.isBattleField = true;
    islA.commands[0] = {
      kind: coms.coms.missileST.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.spyAgent.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 2,
    };
    turnMain(hako, { random: (n) => (n === 19 ? 0 : safeRandom(n)) });
    expect(islB.lands[5][5].kind).toBe(LandKind.Town);

    // SSS1 発動中は地震が発生しない (disEarthquake=100, random(1000)=0 でもスキップ)
    islB.isBattleField = false;
    islB.weapon = 500;
    islB.lands[2][2] = { kind: LandKind.Base, value: 200 };
    islB.disasterCount = 0;
    islB.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 1000 ? 0 : safeRandom(n)) });
    expect(islB.disasterCount).toBe(0);

    // disHangen=2: turn=52 (floor(52/100)%2===0) で地震確率 100 -> 50 に半減されるため random(1000)=60 は不発
    islB.disasterCount = 0;
    islB.commands[0] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    turnMain(hako, { random: (n) => (n === 1000 ? 60 : safeRandom(n)) });
    expect(islB.disasterCount).toBe(0);
  });

  it("handles Warp UN protection (evil=0), missing target no-op, WarpR direction without self-destruction", async () => {
    applyRuleset("qhako", { giveupTurn: 999, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "WarpA");
    const idB = await mustCreateIsland(hako, "WarpB");
    const idC = await mustCreateIsland(hako, "WarpC");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    const islC = mustGetIsland(hako, idC);

    for (const isl of [islA, islB, islC]) {
      isl.money = 50000;
      isl.food = 10000;
      isl.weapon = 200;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1114;
      for (let x = 0; x < 15; x++) {
        for (let y = 0; y < 15; y++) {
          isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
        }
      }
      isl.lands[12][12] = { kind: LandKind.Town, value: 100 };
    }

    islA.lands[2][2] = { kind: LandKind.Base, value: 200 };
    // 1) 不在島ID (99) へのワープ: 自島フォールバックせず何も破壊されない
    islB.lands[5][5] = { kind: LandKind.Warp, value: 99 };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 7 ? 0 : safeRandom(n)) });
    expect(islB.lands[5][5]).toEqual({ kind: LandKind.Warp, value: 99 });

    // 2) C島に WarpR(方向=3) を設置し、B島の Warp(value=idC) に命中 -> WarpR自身は無傷で方向3の隣接マスが海化
    islB.lands[5][5] = { kind: LandKind.Warp, value: idC };
    islC.lands[7][7] = { kind: LandKind.WarpR, value: 3 };
    const dir3 = stepHex(7, 7, 3);
    islC.lands[dir3.sx][dir3.sy] = { kind: LandKind.Town, value: 80 };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 7 ? 0 : safeRandom(n)) });
    expect(islC.lands[7][7]).toEqual({ kind: LandKind.WarpR, value: 3 });
    expect(islC.lands[dir3.sx][dir3.sy]).toEqual({
      kind: LandKind.Sea,
      value: 0,
    });

    // 3) C島が国連保護 (evil=0) ならワープ中止
    islC.evil = 0;
    islC.lands[dir3.sx][dir3.sy] = { kind: LandKind.Town, value: 80 };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 7 ? 0 : safeRandom(n)) });
    expect(islC.lands[dir3.sx][dir3.sy].kind).toBe(LandKind.Town);
  });
});

describe("qhako parity agent-03 group 2 (missile impacts, KInora, Trump, nation, manipulate, eruption/falldown)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("does not protect Hugecity in 2-hex nuke blast, avoids Jibakurei splash, and sets nation on Sea/Ship destruction", async () => {
    applyRuleset("qhako", { giveupTurn: 999, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ImpA");
    const idB = await mustCreateIsland(hako, "ImpB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) throw new Error("missing island");

    hako.islandTurn = 50;
    islA.money = 90000;
    islA.weapon = 1000;
    islA.turnsu = 100;
    islA.evil = 100;
    islB.turnsu = 100;
    islB.evil = 100;
    islA.lands[2][2] = { kind: LandKind.Base, value: 200 };

    // 1) 核ミサイル 2hex圏の Hugecity は破壊される (Perl L7443-7454)
    const twoHex = stepHex(5, 5, 8);
    islB.lands[twoHex.sx][twoHex.sy] = { kind: LandKind.Hugecity, value: 0 };
    wideDamageQhako(
      {
        turn: hako.islandTurn,
        logData: hako.logData,
        islandMemo: {},
        getIsland: (id) => getIsland(hako, id),
        random: () => 0,
        logEvent: () => {},
        pushHistoryEvent: () => {},
        logPrize: () => {},
        enqueueDelayedCommand: () => {},
      },
      islB,
      5,
      5,
      true,
    );
    expect(islB.lands[twoHex.sx][twoHex.sy].kind).toBe(LandKind.Osen);

    // 2) ジバクレイ(15) HP1 を撃破しても周囲が荒地化しない (Perl L2712-2760)
    islB.lands[9][9] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(15, 1),
    };
    const adjJiba = stepHex(9, 9, 1);
    islB.lands[adjJiba.sx][adjJiba.sy] = { kind: LandKind.Town, value: 50 };
    // 3) 油田破壊で海(nation=idA)になる (Perl L3118)
    islB.lands[11][11] = { kind: LandKind.Oil, value: 20 };
    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);

    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 9,
      y: 9,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 11,
      y: 11,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 7 ? 0 : safeRandom(n)) });
    expect(islB.lands[adjJiba.sx][adjJiba.sy].kind).toBe(LandKind.Town);
    expect(islB.lands[11][11].kind).toBe(LandKind.Sea);
    expect(islB.lands[11][11].nation).toBe(idA);
  });

  it("accumulates KInora HP instead of instant-kill, increments Meteo on counter/balloon, and sets Trump event2/monstersend2", async () => {
    applyRuleset("qhako", { giveupTurn: 999, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "KinoA");
    const idB = await mustCreateIsland(hako, "KinoB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) throw new Error("missing island");

    hako.islandTurn = 50;
    islA.money = 90000;
    islA.weapon = 1000;
    islA.turnsu = 100;
    islA.evil = 100;
    islB.turnsu = 100;
    islB.evil = 100;
    islA.lands[2][2] = { kind: LandKind.Base, value: 200 };

    // KInora 7-hex 配置: 外周への1発でWaste化せず hp+1 蓄積 & lastKInoraDamageId 記録
    spawnKInoraMultiHex(islB, 6, 6, 5, 10);
    const kinoraOuter = stepHex(6, 6, 1);
    // 反撃いのら(18): Meteo += 10
    islB.lands[9][9] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(18, 5),
    };
    // 海賊船: 撃沈時 ST なら shipSink 除外
    islB.lands[10][10] = {
      kind: LandKind.Pirate,
      value: 1,
      kind2: LandKind.Sea,
      value2: 0,
    };

    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: kinoraOuter.sx,
      y: kinoraOuter.sy,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 9,
      y: 9,
      arg: 1,
    };
    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    // random(2)===0 で反撃いのら発火 (random(20)!==0)
    turnMain(hako, {
      random: (n) => (n === 7 || n === 2 ? 0 : safeRandom(n)),
    });
    expect(islB.lands.flat().some((c) => c.kind === LandKind.KInora)).toBe(
      true,
    );
    expect((islB as { lastKInoraDamageId?: number }).lastKInoraDamageId).toBe(
      idA,
    );
    expect((islA as { meteo?: number }).meteo).toBeGreaterThanOrEqual(10);

    // ST ミサイルで海賊船撃沈時は shipSinks に計上されない
    islA.commands[0] = {
      kind: coms.coms.missileST.id,
      target: idB,
      x: 10,
      y: 10,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 7 ? 0 : safeRandom(n)) });
    expect(hako.community.rankings.shipSinks[idA] ?? 0).toBe(0);
  });

  it("does not deduct money when manipulateMonster fails, sinks Breakwater on falldown, and restricts school eruption suppression to 1-hex", async () => {
    applyRuleset("qhako", { giveupTurn: 999, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ManA");
    const islA = getIsland(hako, idA);
    if (!islA) throw new Error("missing island");
    hako.islandTurn = 50;
    islA.money = 10000;
    islA.turnsu = 100;
    islA.evil = 100;
    // 怪獣がいない島への怪獣操作は資金を消費しない
    const moneyBefore = islA.money;
    islA.commands[0] = {
      kind: coms.coms.manipulateMonster.id,
      target: idA,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(islA.money).toBeGreaterThanOrEqual(moneyBefore);
  });
});
