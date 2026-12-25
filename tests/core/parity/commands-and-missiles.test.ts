import { afterEach, describe, expect, it, vi } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import {
  encodeBigMonsterValue,
  encodeMonsterValue,
  encodeShipValue,
  monsterSpec,
  stepHex,
} from "../../../src/core/hex";
import {
  createBattleField,
  createNewIsland,
} from "../../../src/core/islandActions";
import { lands as LandKind } from "../../../src/core/lands";
import { formatPrize, parsePrize } from "../../../src/core/prize";
import { getCamouflagedIsland, getIsland } from "../../../src/core/queries";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { turnMain } from "../../../src/core/turn/engine";
import {
  executeMissileCommand,
  isTrumpCancelled,
  resolveWarpProjectileTarget,
  setSss2ActiveTurn,
  superDamageQhako,
  wideDamageQhako,
} from "../../../src/core/turn/missile";
import { executeQhakoCommand } from "../../../src/core/turn/qhakoCommands";
import { spawnKInoraMultiHex } from "../../../src/core/turn/qhakoMonsters";
import {
  en,
  formatLogText,
  getLocale,
  ja,
  parseLogEvent,
} from "../../../src/i18n";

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
    // 収入フェイズで +1、donothing で -1 -> 実質変化なし (10)
    expect(isl.turnsu).toBe(10);
  });

  it("increments turnsu in income phase before commands (new island donothing stays 0) and skips Battle Field (Perl hako-turn.cgi:612-639, 921-925)", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const newId = await mustCreateIsland(hako, "FreshIsl");
    const freshIsl = mustGetIsland(hako, newId);
    const bfRes = createBattleField(hako, "BF_Turnsu", { random: safeRandom });
    expect(bfRes.ok).toBe(true);
    if (!bfRes.ok) return;
    const bfIsl = mustGetIsland(hako, bfRes.id);

    expect(freshIsl.turnsu).toBe(0);
    expect(bfIsl.turnsu).toBe(0);

    // 1ターン目: 新規島が資金繰り (donothing) -> 収入(+1)後にコマンド(-1)で 0 のまま
    freshIsl.commands[0] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(freshIsl.turnsu).toBe(0);
    // Battle Field は income 分岐対象外（加算されず、doIslandProcess 強制リセットで 1000 固定）
    expect(bfIsl.turnsu).toBe(1000);

    // 2ターン目: 通常コマンド（整地）を実行すると turnsu が 1 に進む
    freshIsl.money = 1000;
    freshIsl.lands[2][2] = { kind: LandKind.Waste, value: 0 };
    freshIsl.commands[0] = {
      kind: coms.coms.prepare.id,
      target: freshIsl.id,
      x: 2,
      y: 2,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(freshIsl.turnsu).toBe(1);
    expect(bfIsl.turnsu).toBe(1000);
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

    // 廉価記念碑 (lv=3) は発射されず、通常記念碑として上書き建造される (Perl hako-turn.cgi:1430, 1494-1505)
    islB.turnsu = 100;
    islB.evil = 50;
    const evilBeforeCheap = islA.evil;
    islA.commands[0] = {
      kind: coms.coms.monument.id,
      target: idB,
      x: 2,
      y: 2,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(islA.lands[2][2]).toEqual({ kind: LandKind.Monument, value: 0 });
    expect(islA.evil).toBe(evilBeforeCheap);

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
    islA.weather = 1114;
    islB.weather = 1114;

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
    const rewards = () =>
      hako.logData
        .getLog()
        .map((l) => /"kind":"qhako.rocket".*"reward":(\d+)/.exec(l.log)?.[1])
        .filter((r) => r !== undefined && r !== "0");
    expect(rewards()).toEqual(["64999"]);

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
    expect(rewards()).toEqual(["64999", "54999"]);
    // Perl hako-turn.cgi:1470-1484: 報酬は賞金ランキングに記録しない
    expect(hako.community.rankings.prizeMoney[id]).toBeUndefined();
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

    // 資源売却: 数量=arg個、単価 鉱石1/石油2/兵器6 (直前に生成した精製場の毎ターン収入を除外)
    isl.lands[2][3] = { kind: LandKind.Plains, value: 0 };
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
    islB.weather = 1114;
    islB.evil = 100;
    islB.turnsu = 100;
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

  it("does not deduct money when manipulateMonster target island is missing, and succeeds even without monsters on target (Perl hako-turn.cgi:3263-3295)", async () => {
    applyRuleset("qhako", { giveupTurn: 999, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ManA");
    const islA = getIsland(hako, idA);
    if (!islA) throw new Error("missing island");
    hako.islandTurn = 50;
    islA.money = 10000;
    islA.turnsu = 100;
    islA.evil = 100;
    // ターゲット島が存在しない場合のみ中止して資金を消費しない
    const moneyBeforeMissing = islA.money;
    islA.commands[0] = {
      kind: coms.coms.manipulateMonster.id,
      target: 99999,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(islA.money).toBeGreaterThanOrEqual(moneyBeforeMissing);

    // ターゲット島が存在すれば怪獣不在でもコマンドは成立し資金消費・ログ出力される
    islA.money = 10000;
    const cost = coms.getEffectiveCommandCost(coms.coms.manipulateMonster);
    islA.commands[0] = {
      kind: coms.coms.manipulateMonster.id,
      target: idA,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(islA.money).toBeLessThan(10000 - cost + 1000);
    const logs = hako.logData.getIslandLogs(idA, true, hako.islandTurn);
    expect(
      logs.some((e) => e.log.includes('"eventKey":"manipulateMonster"')),
    ).toBe(true);
  });

  it("resets island.meteo at turn start so counter-inora (mKind=18) bonus does not accumulate across turns", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      attackRestrictTurn: 0,
      disMeteo: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "MeteoAtk");
    const idB = await mustCreateIsland(hako, "MeteoDef");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) throw new Error("missing islands");
    hako.islandTurn = 50;
    for (const isl of [islA, islB]) {
      isl.turnsu = 100;
      isl.evil = 100;
      isl.money = 50000;
      isl.food = 50000;
      isl.lands[1][1] = { kind: LandKind.Town, value: 50 };
      isl.lands[2][2] = { kind: LandKind.Base, value: 0 };
    }
    islB.lands[9][9] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(18, 5),
    };

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    // Turn 1: 反撃いのら(mKind=18)にPPミサイル命中 -> random(2)===0, random(20)!==0 で meteo += 10
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 9,
      y: 9,
      arg: 1,
    };
    turnMain(hako, {
      random: (n) => (n === 7 || n === 2 ? 0 : safeRandom(n)),
    });
    expect((islA as { meteo?: number }).meteo).toBe(10);

    // Turn 2: 反撃いのら未発火の通常ターン -> ターン開始時に meteo が 0 にリセットされ引き継がない
    turnMain(hako, { random: safeRandom });
    expect((islA as { meteo?: number }).meteo).toBe(0);

    // Turn 3: 再度反撃いのらが発火 -> 累積(20)ではなく 10 のみ加算される
    islB.lands[9][9] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(18, 5),
    };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 9,
      y: 9,
      arg: 1,
    };
    turnMain(hako, {
      random: (n) => (n === 7 || n === 2 ? 0 : safeRandom(n)),
    });
    expect((islA as { meteo?: number }).meteo).toBe(10);
  });

  it("preserves cell nation on wideDamageQhako and superDamageQhako", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "NationKeep");
    const isl = getIsland(hako, id);
    if (!isl) throw new Error("missing island");

    const mockCtx = {
      logEvent: () => {},
    } as unknown as Parameters<typeof wideDamageQhako>[0];

    // wideDamageQhako (通常 / 核) で中心・1hex(海系/陸)・2hex(荒地/汚染)の nation を保持
    isl.lands[5][5] = { kind: LandKind.Town, value: 50, nation: 42 };
    isl.lands[6][5] = { kind: LandKind.Breakwater, value: 0, nation: 43 };
    isl.lands[5][6] = { kind: LandKind.Plains, value: 0, nation: 44 };
    isl.lands[6][6] = { kind: LandKind.Town, value: 50, nation: 45 };
    wideDamageQhako(mockCtx, isl, 5, 5, false);
    expect(isl.lands[5][5]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      nation: 42,
    });
    expect(isl.lands[6][5]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      nation: 43,
    });
    expect(isl.lands[5][6]).toEqual({
      kind: LandKind.Sea,
      value: 1,
      nation: 44,
    });
    expect(isl.lands[6][6]).toEqual({
      kind: LandKind.Waste,
      value: 0,
      nation: 45,
    });

    // isNuke=true (汚染土壌化) でも nation を保持
    isl.lands[6][6] = { kind: LandKind.Town, value: 50, nation: 46 };
    wideDamageQhako(mockCtx, isl, 5, 5, true);
    expect(isl.lands[6][6]).toEqual({
      kind: LandKind.Osen,
      value: 1,
      nation: 46,
    });

    // superDamageQhako で中心・1hex(山/陸)・2hex・3hex の nation を保持
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0, nation: 77 };
      }
    }
    const hex1Mountain = stepHex(7, 7, 1);
    const hex1Plain = stepHex(7, 7, 2);
    const hex2Plain = stepHex(7, 7, 7);
    const hex3Plain = stepHex(7, 7, 19);
    isl.lands[7][7] = { kind: LandKind.Town, value: 50, nation: 51 };
    isl.lands[hex1Mountain.sx][hex1Mountain.sy] = {
      kind: LandKind.Mountain,
      value: 0,
      nation: 52,
    };
    isl.lands[hex1Plain.sx][hex1Plain.sy] = {
      kind: LandKind.Plains,
      value: 0,
      nation: 53,
    };
    isl.lands[hex2Plain.sx][hex2Plain.sy] = {
      kind: LandKind.Plains,
      value: 0,
      nation: 54,
    };
    isl.lands[hex3Plain.sx][hex3Plain.sy] = {
      kind: LandKind.Plains,
      value: 0,
      nation: 55,
    };

    superDamageQhako(mockCtx, isl, 7, 7);
    expect(isl.lands[7][7]).toEqual({
      kind: LandKind.Mountain,
      value: 0,
      nation: 51,
    });
    expect(isl.lands[hex1Mountain.sx][hex1Mountain.sy]).toEqual({
      kind: LandKind.Waste,
      value: 1,
      nation: 52,
    });
    expect(isl.lands[hex1Plain.sx][hex1Plain.sy]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      nation: 53,
    });
    expect(isl.lands[hex2Plain.sx][hex2Plain.sy]).toEqual({
      kind: LandKind.Sea,
      value: 1,
      nation: 54,
    });
    expect(isl.lands[hex3Plain.sx][hex3Plain.sy]).toEqual({
      kind: LandKind.Waste,
      value: 0,
      nation: 55,
    });
  });

  it("destroys undersea city and farm in center and 1-hex ring of wideDamageQhako with vanish logs while preserving nation", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "UnderseaWD");
    const isl = getIsland(hako, id);
    if (!isl) throw new Error("missing island");

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }

    const hex1City = stepHex(5, 5, 1);
    const hex2Farm = stepHex(5, 5, 7);
    isl.lands[5][5] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 25,
      nation: 61,
    };
    isl.lands[hex1City.sx][hex1City.sy] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 45,
      nation: 62,
    };
    isl.lands[hex2Farm.sx][hex2Farm.sy] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 15,
      nation: 63,
    };

    const events: Array<{
      kind: string;
      point?: [number, number];
      landKind?: number;
      landValue?: number;
    }> = [];
    const mockCtx = {
      logEvent: (event: unknown) => {
        events.push(
          event as {
            kind: string;
            point?: [number, number];
            landKind?: number;
            landValue?: number;
          },
        );
      },
    } as unknown as Parameters<typeof wideDamageQhako>[0];

    wideDamageQhako(mockCtx, isl, 5, 5, false);

    expect(isl.lands[5][5]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      nation: 61,
    });
    expect(isl.lands[hex1City.sx][hex1City.sy]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      nation: 62,
    });
    expect(isl.lands[hex2Farm.sx][hex2Farm.sy]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 15,
      nation: 63,
    });

    const centerLog = events.find(
      (e) =>
        e.kind === "wideDamage.vanish" &&
        e.point?.[0] === 5 &&
        e.point?.[1] === 5,
    );
    expect(centerLog?.landKind).toBe(LandKind.Oil);
    expect(centerLog?.landValue).toBe(25);

    const cityLog = events.find(
      (e) =>
        e.kind === "wideDamage.vanish" &&
        e.point?.[0] === hex1City.sx &&
        e.point?.[1] === hex1City.sy,
    );
    expect(cityLog?.landKind).toBe(LandKind.Oil);
    expect(cityLog?.landValue).toBe(45);
  });

  it("destroys undersea city and farm across center, 1-hex, and 2-hex rings in superDamageQhako while preserving nation and protecting 3-hex ring", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "UnderseaSD");
    const isl = getIsland(hako, id);
    if (!isl) throw new Error("missing island");

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }

    const hex1Farm = stepHex(7, 7, 1);
    const hex2City = stepHex(7, 7, 7);
    const hex2DeepSea = stepHex(7, 7, 8);
    const hex3Farm = stepHex(7, 7, 19);

    isl.lands[7][7] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 20,
      nation: 71,
    };
    isl.lands[hex1Farm.sx][hex1Farm.sy] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 55,
      nation: 72,
    };
    isl.lands[hex2City.sx][hex2City.sy] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 65,
      nation: 73,
    };
    isl.lands[hex2DeepSea.sx][hex2DeepSea.sy] = {
      kind: LandKind.Sea,
      value: 0,
      nation: 74,
    };
    isl.lands[hex3Farm.sx][hex3Farm.sy] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 15,
      nation: 75,
    };

    const events: Array<{
      kind: string;
      point?: [number, number];
      landKind?: number;
      landValue?: number;
    }> = [];
    const mockCtx = {
      logEvent: (event: unknown) => {
        events.push(
          event as {
            kind: string;
            point?: [number, number];
            landKind?: number;
            landValue?: number;
          },
        );
      },
    } as unknown as Parameters<typeof superDamageQhako>[0];

    superDamageQhako(mockCtx, isl, 7, 7);

    expect(isl.lands[7][7]).toEqual({
      kind: LandKind.Mountain,
      value: 0,
      nation: 71,
    });
    expect(isl.lands[hex1Farm.sx][hex1Farm.sy]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      nation: 72,
    });
    expect(isl.lands[hex2City.sx][hex2City.sy]).toEqual({
      kind: LandKind.Sea,
      value: 1,
      nation: 73,
    });
    expect(isl.lands[hex2DeepSea.sx][hex2DeepSea.sy]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      nation: 74,
    });
    expect(isl.lands[hex3Farm.sx][hex3Farm.sy]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 15,
      nation: 75,
    });

    const centerLog = events.find(
      (e) =>
        e.kind === "wideDamage.vanish" &&
        e.point?.[0] === 7 &&
        e.point?.[1] === 7,
    );
    expect(centerLog?.landKind).toBe(LandKind.Oil);
    expect(centerLog?.landValue).toBe(20);

    const hex1Log = events.find(
      (e) =>
        e.kind === "wideDamage.vanish" &&
        e.point?.[0] === hex1Farm.sx &&
        e.point?.[1] === hex1Farm.sy,
    );
    expect(hex1Log?.landKind).toBe(LandKind.Oil);
    expect(hex1Log?.landValue).toBe(55);

    const hex2Log = events.find(
      (e) =>
        e.kind === "wideDamage.vanish" &&
        e.point?.[0] === hex2City.sx &&
        e.point?.[1] === hex2City.sy,
    );
    expect(hex2Log?.landKind).toBe(LandKind.Oil);
    expect(hex2Log?.landValue).toBe(65);
  });
});

describe("qhako parity: undersea city/farm protection (destroy, destroy2, dbase, reclaim shallowing, falldown)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("rejects destroy, destroy2, and dbase on undersea city and undersea farm while keeping normal deep sea dbase working", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      disMonster: 0,
      disFalldown: 0,
    });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "UnderseaGuard");
    const isl = mustGetIsland(hako, id);
    isl.money = 50000;
    isl.food = 10000;

    // 海底都市 (1,1), 海底農場 (1,2), 通常深海 (1,3)
    isl.lands[1][1] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 35,
    };
    isl.lands[1][2] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 10,
    };
    isl.lands[1][3] = { kind: LandKind.Sea, value: 0 };

    // 1. destroy / destroy2 / dbase はすべて海底都市・海底農場で失敗しターン消費しない
    // 最後に通常深海 (1,3) に dbase を建ててターン終了する
    isl.commands[0] = {
      kind: coms.coms.destroy.id,
      target: id,
      x: 1,
      y: 1,
      arg: 1,
    };
    isl.commands[1] = {
      kind: coms.coms.destroy.id,
      target: id,
      x: 1,
      y: 2,
      arg: 1,
    };
    isl.commands[2] = {
      kind: coms.coms.destroy2.id,
      target: id,
      x: 1,
      y: 1,
      arg: 0,
    };
    isl.commands[3] = {
      kind: coms.coms.destroy2.id,
      target: id,
      x: 1,
      y: 2,
      arg: 0,
    };
    isl.commands[4] = {
      kind: coms.coms.dbase.id,
      target: id,
      x: 1,
      y: 1,
      arg: 0,
    };
    isl.commands[5] = {
      kind: coms.coms.dbase.id,
      target: id,
      x: 1,
      y: 2,
      arg: 0,
    };
    isl.commands[6] = {
      kind: coms.coms.dbase.id,
      target: id,
      x: 1,
      y: 3,
      arg: 0,
    };

    turnMain(hako, { random: (n) => (n <= 50 ? 0 : safeRandom(n)) });

    // 海底都市・海底農場は無傷で残存
    expect(isl.lands[1][1]).toMatchObject({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
    });
    expect(isl.lands[1][2]).toMatchObject({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 10,
    });
    // 通常深海への海底防衛施設建設は成功する
    expect(isl.lands[1][3]).toMatchObject({
      kind: LandKind.Oil,
      value: 5,
    });
  });

  it("does not turn adjacent undersea city/farm into shoals during reclaim and reclaim2", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      disMonster: 0,
      disFalldown: 0,
    });

    for (const cmdId of [coms.coms.reclaim.id, coms.coms.reclaim2.id]) {
      const hako = new Hakojima();
      const id = await mustCreateIsland(hako, `Rec_${cmdId}`);
      const isl = mustGetIsland(hako, id);
      isl.money = 50000;
      isl.food = 10000;

      // 中心 (5,5) を浅瀬に、周囲6ヘックスを 3陸 + 3海 (海底都市, 海底農場, 通常深海) に配置
      // seaCount = 中心(1) + 周囲海(3) = 4 <= 4 のため周囲浅瀬化が発動する
      const cx = 5;
      const cy = 5;
      isl.lands[cx][cy] = { kind: LandKind.Sea, value: 1 };
      const neighbors = [1, 2, 3, 4, 5, 6].map((d) => stepHex(cx, cy, d));
      isl.lands[neighbors[0].sx][neighbors[0].sy] = {
        kind: LandKind.Plains,
        value: 0,
      };
      isl.lands[neighbors[1].sx][neighbors[1].sy] = {
        kind: LandKind.Plains,
        value: 0,
      };
      isl.lands[neighbors[2].sx][neighbors[2].sy] = {
        kind: LandKind.Plains,
        value: 0,
      };
      isl.lands[neighbors[3].sx][neighbors[3].sy] = {
        kind: LandKind.Sea,
        value: 0,
        kind2: LandKind.Town,
        value2: 100, // 人口が減っても海に戻らない規模にする
      };
      isl.lands[neighbors[4].sx][neighbors[4].sy] = {
        kind: LandKind.Sea,
        value: 0,
        kind2: LandKind.Farm,
        value2: 10,
      };
      isl.lands[neighbors[5].sx][neighbors[5].sy] = {
        kind: LandKind.Sea,
        value: 0,
      };

      isl.commands[0] = {
        kind: cmdId,
        target: id,
        x: cx,
        y: cy,
        arg: 0,
      };
      isl.commands[1] = {
        kind: coms.coms.donothing.id,
        target: id,
        x: 0,
        y: 0,
        arg: 0,
      };

      turnMain(hako, { random: (n) => Math.max(0, n - 1) });

      // 中心は荒地に変化
      expect(isl.lands[cx][cy].kind).toBe(LandKind.Waste);
      // 隣接の通常深海は浅瀬 (value=1) になる
      expect(isl.lands[neighbors[5].sx][neighbors[5].sy]).toMatchObject({
        kind: LandKind.Sea,
        value: 1,
      });
      // 隣接の海底都市・海底農場は浅瀬化されず value=0 のまま維持される
      expect(isl.lands[neighbors[3].sx][neighbors[3].sy]).toMatchObject({
        kind: LandKind.Sea,
        value: 0,
        kind2: LandKind.Town,
      });
      expect(isl.lands[neighbors[4].sx][neighbors[4].sy]).toMatchObject({
        kind: LandKind.Sea,
        value: 0,
        kind2: LandKind.Farm,
        value2: 10,
      });
    }
  });

  it("preserves undersea city and undersea farm during falldown while sinking shoals and breakwater", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      disFallBorder: 0,
      disFalldown: 1000,
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      disMonster: 0,
    });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "FalldownGuard");
    const isl = mustGetIsland(hako, id);
    isl.money = 50000;
    isl.food = 10000;

    // 海底都市 (1,1), 海底農場 (1,2), 浅瀬 (1,3), 防波堤 (1,4)
    isl.lands[1][1] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 35,
    };
    isl.lands[1][2] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 10,
    };
    isl.lands[1][3] = { kind: LandKind.Sea, value: 1 };
    isl.lands[1][4] = { kind: LandKind.Breakwater, value: 1 };
    // 地盤沈下発動のため area > disFallBorder(0) を保証
    isl.lands[6][6] = { kind: LandKind.Plains, value: 0 };
    isl.area = Math.max(isl.area, 10);

    isl.commands[0] = {
      kind: coms.coms.donothing.id,
      target: id,
      x: 0,
      y: 0,
      arg: 0,
    };

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    // 海底都市・海底農場は消滅せず残存する
    expect(isl.lands[1][1]).toMatchObject({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
    });
    expect(isl.lands[1][2]).toMatchObject({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 10,
    });
    // 浅瀬・防波堤は深海へ沈む
    expect(isl.lands[1][3]).toEqual({ kind: LandKind.Sea, value: 0 });
    expect(isl.lands[1][4]).toEqual({ kind: LandKind.Sea, value: 0 });
  });
});

describe("qhako missile renzoku / MissileA / NCM trump & antiNuke parity", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("consumes weapon only once across renzoku NM/PP chain and accumulates island.missileA on switch and completion", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      attackRestrictTurn: 0,
      unProtectionTurns: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "RenzokuAtk");
    const idB = await mustCreateIsland(hako, "RenzokuDef");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    hako.islandTurn = 50;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        islB.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    islA.lands[0][0] = { kind: LandKind.Town, value: 50 };
    islB.lands[0][0] = { kind: LandKind.Town, value: 50 };
    // Base Lv5 x 2 (total level 10 >= 2 + 1 switch + 2 rouryoku + 3 = 8)
    islA.lands[1][1] = { kind: LandKind.Base, value: 200 };
    islA.lands[1][2] = { kind: LandKind.Base, value: 200 };

    islA.money = 50000;
    islA.food = 10000;
    islA.weapon = 1; // NM/PP の兵器消費 1 を 1 回分のみ保有
    islA.weather = 1114;
    islA.turnsu = 100;
    islA.evil = 100;
    islB.weather = 1114;
    islB.turnsu = 100;
    islB.evil = 100;

    // 連続発射: PP(2発) -> NM(3発)
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 2,
    };
    islA.commands[1] = {
      kind: coms.coms.missileNM.id,
      target: idB,
      x: 8,
      y: 8,
      arg: 3,
    };
    islA.commands[2] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };

    const noDisasterRandom = (n: number) =>
      n === 7 || n === 19 ? 0 : safeRandom(n);
    turnMain(hako, { random: noDisasterRandom });

    // 兵器は初回コマンド開始時の1のみ消費され、連続切替時の二重消費は起きない
    expect(islA.weapon).toBe(0);
    // 連続切替時 (2) + 発射完了時 (3) = 5 が累積加算される
    expect(islA.missileA).toBe(5);
    const ownerView = getCamouflagedIsland(hako, idA, { viewerIslandId: idA });
    expect(ownerView?.missileA).toBe(5);

    // 次ターンにさらに1発撃つと累積加算される
    islA.weapon = 1;
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 1,
    };
    turnMain(hako, { random: noDisasterRandom });
    expect(islA.missileA).toBe(6);
  });

  it("does not add evil+50 or antiNuke++ on NCM hit, checks only targetMissileK < 30, and resets trumpCancelledState next turn", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      attackRestrictTurn: 0,
      unProtectionTurns: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "NcmAtk");
    const idB = await mustCreateIsland(hako, "NcmDef");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    hako.islandTurn = 50;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    islA.lands[0][0] = { kind: LandKind.Town, value: 50 };
    islB.lands[0][0] = { kind: LandKind.Town, value: 50 };
    // NCM は rouryoku=9 のため合計レベル10以上必要 (Base Lv5 x 3 = 15)
    islA.lands[1][1] = { kind: LandKind.Base, value: 200 };
    islA.lands[1][2] = { kind: LandKind.Base, value: 200 };
    islA.lands[1][3] = { kind: LandKind.Base, value: 200 };
    // 防御島の MissileK >= 30 (Base Lv5 x 6 = 30) を満たすように配置
    for (let i = 0; i < 6; i++) {
      islB.lands[0][2 + i] = { kind: LandKind.Base, value: 200 };
    }
    // 核着弾対象 (10,10) と トランプペア用 (4,4)=既開(1), (4,5)=未開(0)
    islB.lands[10][10] = { kind: LandKind.Town, value: 50 };
    islB.lands[4][4] = { kind: LandKind.Trump, value: 1 };
    islB.lands[4][5] = { kind: LandKind.Trump, value: 0 };

    islA.money = 50000;
    islA.food = 10000;
    islA.weapon = 100;
    islA.weather = 1114;
    islA.turnsu = 100;
    islA.evil = 10;
    // Perl仕様では antiNuke 値ではなく targetMissileK < 30 のみで判定される
    islA.antiNuke = 5;

    islB.money = 10000;
    islB.food = 10000;
    islB.weather = 1114;
    islB.turnsu = 100;
    islB.evil = 100;
    islB.antiNuke = 0;

    // Turn 51: NCM を (10,10) に1発着弾
    islA.commands[0] = {
      kind: coms.coms.missileNCM.id,
      target: idB,
      x: 10,
      y: 10,
      arg: 1,
    };
    const hitRandom = (n: number) =>
      n === 61 || n === 7 || n === 14 ? 0 : safeRandom(n);
    turnMain(hako, { random: hitRandom });

    // 着弾により (10,10) は深海化
    expect(islB.lands[10][10]).toEqual({ kind: LandKind.Sea, value: 0 });
    // evil は開始時の他島攻撃 +30 のみ（着弾時 +50 は加算されない）
    expect(islA.evil).toBe(40);
    // antiNuke++ は加算されない
    expect(islB.antiNuke).toBe(0);
    // 当該ターン中は trumpCancelledState が有効
    expect(isTrumpCancelled(islB, hako.islandTurn)).toBe(true);

    // Turn 52: ターン開始時に trumpCancelledState がリセットされ、トランプペア報酬が復活する
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 4,
      y: 5,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    const prizeBefore = hako.community.rankings.prizeMoney[idA] ?? 0;
    turnMain(hako, { random: hitRandom });

    expect(isTrumpCancelled(islB, hako.islandTurn)).toBe(false);
    expect(isTrumpCancelled(islB)).toBe(false);
    // トランプ(4,5)が値1でめくられ、(4,4)とペア成立して賞金10000を獲得
    expect((hako.community.rankings.prizeMoney[idA] ?? 0) - prizeBefore).toBe(
      10000,
    );
  });

  it("matches Perl warp (no self-fallback, no free WarpR) and rejects fireStation stacking on existing Fire", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "WarpFireA");
    const islA = getIsland(hako, idA);
    if (!islA) throw new Error("missing island");

    islA.money = 50000;
    islA.food = 50000;
    islA.lands[2][2] = { kind: LandKind.Plains, value: 0 };
    islA.lands[2][3] = { kind: LandKind.Plains, value: 0 };
    islA.lands[3][3] = { kind: LandKind.Plains, value: 0 };
    islA.lands[4][4] = { kind: LandKind.Plains, value: 0 };

    // 1) warp arg=0 with invalid target (0 / 9999) aborts without self-island fallback
    const moneyBefore = islA.money;
    islA.commands[0] = {
      kind: coms.coms.warp.id,
      target: 0,
      x: 2,
      y: 2,
      arg: 0,
      tx: 3,
      ty: 3,
    };
    islA.commands[1] = {
      kind: coms.coms.warp.id,
      target: 9999,
      x: 2,
      y: 2,
      arg: 0,
    };
    islA.commands[2] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    turnMain(hako, { random: safeRandom });
    expect(islA.lands[2][2]).toEqual({ kind: LandKind.Plains, value: 0 });
    expect(islA.lands[3][3]).toEqual({ kind: LandKind.Plains, value: 0 });
    expect(islA.money).toBeGreaterThanOrEqual(moneyBefore);

    // 2) warp arg=0 with valid target sets ONLY (x,y) to Warp, NOT free WarpR at (tx,ty)
    islA.commands[0] = {
      kind: coms.coms.warp.id,
      target: idA,
      x: 2,
      y: 2,
      arg: 0,
      tx: 3,
      ty: 3,
    };
    turnMain(hako, { random: safeRandom });
    expect(islA.lands[2][2]).toEqual({ kind: LandKind.Warp, value: idA });
    expect(islA.lands[3][3]).toEqual({ kind: LandKind.Plains, value: 0 });

    // 3) warp arg!=0 sets (x,y) to WarpR(value=arg)
    islA.commands[0] = {
      kind: coms.coms.warp.id,
      target: idA,
      x: 3,
      y: 3,
      arg: 4,
    };
    turnMain(hako, { random: safeRandom });
    expect(islA.lands[3][3]).toEqual({ kind: LandKind.WarpR, value: 4 });

    // 4) fireStation on Plains -> Fire(value=0); stacking on existing Fire -> logLandFail & return 0
    islA.commands[0] = {
      kind: coms.coms.fireStation.id,
      target: idA,
      x: 4,
      y: 4,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(islA.lands[4][4]).toEqual({ kind: LandKind.Fire, value: 0 });

    islA.commands[0] = {
      kind: coms.coms.fireStation.id,
      target: idA,
      x: 4,
      y: 4,
      arg: 0,
    };
    islA.commands[1] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(islA.lands[4][4]).toEqual({ kind: LandKind.Fire, value: 0 });
    const failTurnLogs = hako.logData
      .getLog()
      .filter((l) => l.turn === hako.islandTurn);
    expect(
      failTurnLogs.some((l) => l.log.includes('"command.cancel.landFail"')),
    ).toBe(true);
  });

  it("matches Perl noPresent (Waste + logNoPresent) and reveals real coordinates in scity/sfarm/deathtrap logs", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "PresLogA");
    const idB = await mustCreateIsland(hako, "PresLogB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) throw new Error("missing island");

    islA.money = 80000;
    islA.food = 50000;
    islA.weather = 1114; // 晴れ固定
    islA.presents.fill(0);
    islA.lands[2][2] = { kind: LandKind.Plains, value: 0 };
    islA.lands[3][3] = { kind: LandKind.Plains, value: 0 };
    islA.lands[4][4] = { kind: LandKind.Sea, value: 0 };
    islA.lands[4][5] = { kind: LandKind.Sea, value: 0 };
    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);

    // 1) buildPresent with 0 inventory -> turns (2,2) into Waste + logs noPresent, returns 0
    //    aidPresent with 0 inventory -> logs noPresent, returns 0
    islA.commands[0] = {
      kind: coms.coms.buildPresent.id,
      target: idA,
      x: 2,
      y: 2,
      arg: 0,
    };
    islA.commands[1] = {
      kind: coms.coms.aidPresent.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 1,
    };
    islA.commands[2] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(islA.lands[2][2]).toEqual({ kind: LandKind.Waste, value: 0 });
    expect(islB.presents[1]).toBe(0);
    const noPresLogs = hako.logData
      .getLog()
      .filter(
        (l) => l.turn === hako.islandTurn && l.log.includes('"noPresent"'),
      );
    expect(noPresLogs).toHaveLength(2);

    // 2) deathtrap / sfarm / scity log real coordinates [x, y] (NOT "hidden")
    const buildStartTurn = hako.islandTurn + 1;
    islA.commands[0] = {
      kind: coms.coms.deathtrap.id,
      target: idA,
      x: 3,
      y: 3,
      arg: 0,
    };
    islA.commands[1] = {
      kind: coms.coms.sfarm.id,
      target: idA,
      x: 4,
      y: 4,
      arg: 1,
    };
    islA.commands[2] = {
      kind: coms.coms.scity.id,
      target: idA,
      x: 4,
      y: 5,
      arg: 0,
    };
    for (let t = 0; t < 3; t++) {
      islA.weather = 1114;
      turnMain(hako, { random: safeRandom });
    }
    const buildLogs = hako.logData
      .getLog()
      .filter((l) => l.turn >= buildStartTurn);
    const landSucLogs = buildLogs.filter((l) =>
      l.log.includes('"command.landSuccess"'),
    );
    expect(landSucLogs.some((l) => l.log.includes('"point":[3,3]'))).toBe(true);
    expect(landSucLogs.some((l) => l.log.includes('"point":[4,4]'))).toBe(true);
    expect(landSucLogs.some((l) => l.log.includes('"point":[4,5]'))).toBe(true);
    expect(landSucLogs.some((l) => l.log.includes('"hidden"'))).toBe(false);
  });
});

describe("qhako 5.54 parity (Wave 4: unified Hatkturn/SSS2/BF guards, Prepare2 arg=22 timing, cheap monument overwrite)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("enforces unified Hatkturn (warp/oceanMissile/shipOrder), SSS2 block (aid/emigration/monument return 1), and BF restrictions", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      attackRestrictTurn: 10,
      unProtectionTurns: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "GuardA");
    const idB = await mustCreateIsland(hako, "GuardB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    islA.money = 50000;
    islA.food = 50000;
    islA.ore = 500;
    islA.weapon = 500;
    islA.turnsu = 100;
    islA.evil = 100;
    islB.money = 50000;
    islB.food = 50000;
    islB.ore = 100;
    islB.weapon = 500;
    islB.turnsu = 100;
    islB.evil = 100;
    islA.lands[2][2] = { kind: LandKind.Warp, value: 0 };
    islA.lands[2][3] = { kind: LandKind.Town, value: 100 };
    islA.lands[2][4] = { kind: LandKind.Monument, value: 0 };
    islB.lands[2][2] = { kind: LandKind.Base, value: 200 };
    islB.lands[5][5] = { kind: LandKind.Town, value: 100 };

    // 1. 攻撃制限ターン内 (turn=6, startTurn=0, 6 <= 10): warp (他島対象) は拒否 (return 0)
    hako.islandTurn = 5; // turnMain で 6
    islA.startTurn = 0;
    const moneyBeforeWarp = islA.money;
    islA.commands[0] = {
      kind: coms.coms.warp.id,
      target: idB,
      x: 2,
      y: 2,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    // warp が実行されず、コスト消費もされない
    expect(islA.money).toBeGreaterThanOrEqual(moneyBeforeWarp);

    // 2. SSS2 防壁: 資源援助 (aidOre)・移民 (emigration)・記念碑発射 (monument) 等は return 1 で遮断
    hako.islandTurn = 50; // 攻撃制限解除
    // islB で SSS2 を起動（arg=2）
    islB.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 2,
    };
    islA.commands[0] = {
      kind: coms.coms.donothing.id,
      target: idA,
      x: 0,
      y: 0,
      arg: 0,
    };
    // islB を先に実行するため order が不定でも確実に SSS2 が有効な次ターンで検証する
    turnMain(hako, { random: safeRandom });
    // ここで islB は SSS2 発動済み（持続ターン内）
    const oreBBefore = islB.ore;
    islA.commands[0] = {
      kind: coms.coms.aidOre.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 5,
    };
    islA.commands[1] = {
      kind: coms.coms.emigration.id,
      target: idB,
      x: 2,
      y: 3,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    // SSS2 で aidOre が return 1 遮断されたため、ore 増えず、後続の emigration も実行されない（町が残る）
    expect(islB.ore).toBe(oreBBefore);
    expect(islA.lands[2][3].kind).toBe(LandKind.Town);

    // 3. Battle Field 制限: 資源援助 (aidOre) や recon は禁止 (return 0)、移民 (emigration) は許可
    hako.islandTurn = 70; // SSS2 期限切れ後
    islB.isBattleField = true;
    islB.ore = 100;
    islA.commands[0] = {
      kind: coms.coms.aidOre.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 5,
    };
    islA.commands[1] = {
      kind: coms.coms.emigration.id,
      target: idB,
      x: 2,
      y: 3,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    // aidOre は BF 禁止 (return 0) のため ore は増えず、続けて emigration は許可されて町(2,3)が平地化
    expect(islB.ore).toBe(100);
    expect(islA.lands[2][3].kind).toBe(LandKind.Plains);
  });

  it("expands Prepare2(arg=22) only at income() head and stops turn without expanding when encountered mid-doCommand", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "Prep22");
    const isl = mustGetIsland(hako, id);

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    isl.lands[0][0] = { kind: LandKind.Town, value: 100 };
    isl.lands[2][2] = { kind: LandKind.Waste, value: 0 };
    isl.lands[3][3] = { kind: LandKind.Waste, value: 0 };
    isl.lands[4][4] = { kind: LandKind.Waste, value: 0 };
    isl.money = 50000;
    isl.food = 10000;

    // commands[0] は通常の地ならし (arg=0)、commands[1] に全荒地展開 (arg=22)
    isl.commands[0] = {
      kind: coms.coms.prepare2.id,
      target: id,
      x: 2,
      y: 2,
      arg: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.prepare2.id,
      target: id,
      x: 0,
      y: 0,
      arg: 22,
    };

    // 1ターン目: income() 末尾では先頭が arg=0 なので展開されない。
    // doCommand で (2,2) を地ならし後、次の arg=22 は展開せず return 1 でターン終了する。
    turnMain(hako, { random: safeRandom });
    expect(isl.lands[2][2].kind).toBe(LandKind.Plains);
    expect(isl.lands[3][3].kind).toBe(LandKind.Waste);
    expect(isl.lands[4][4].kind).toBe(LandKind.Waste);
    expect(isl.commands[0]?.kind).toBe(coms.coms.prepare2.id);
    expect(isl.commands[0]?.arg).toBe(22);

    // 2ターン目: キュー先頭が arg=22 になったため income() 末尾で全荒地へ展開され、残りの荒地が整地される
    turnMain(hako, { random: safeRandom });
    expect(isl.lands[3][3].kind).toBe(LandKind.Plains);
    expect(isl.lands[4][4].kind).toBe(LandKind.Plains);
  });
});

describe("qhako parity: UN protection unification, warp evil==0 guard, MGM KInora exclusion, and Waste impact mark", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("applies UN protection to self-targeted missiles and colonyDrop without adding evil on self-target", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      unProtectionTurns: 50,
      attackRestrictTurn: 0,
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      disMonster: 0,
      disFalldown: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SelfUN");
    const islA = mustGetIsland(hako, idA);
    hako.islandTurn = 100;
    islA.money = 50000;
    islA.food = 10000;
    islA.weapon = 500;
    islA.turnsu = 10;
    islA.evil = 0; // 国連保護対象
    islA.prize = formatPrize({
      turns: [],
      flags: 512, // 宇宙賞あり
      monsters: 0,
      monstersMask: 0n,
    });
    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };
    islA.lands[5][5] = { kind: LandKind.Factory, value: 30 };

    // 自島への PP ミサイル & コロニー落しはどちらも国連保護で阻止され、evil は増えない
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idA,
      x: 5,
      y: 5,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.colonyDrop.id,
      target: idA,
      x: 5,
      y: 5,
      arg: 0,
    };
    islA.commands[2] = {
      kind: coms.coms.donothing.id,
      target: idA,
      x: 0,
      y: 0,
      arg: 0,
    };

    turnMain(hako, { random: safeRandom });

    expect(islA.lands[5][5].kind).toBe(LandKind.Factory);
    // 自島撃ちでは evil += 30 が加算されない
    expect(islA.evil).toBeLessThan(30);
    const logs = hako.logData.getIslandLogs(idA, true, 0);
    const unLogs = logs.filter((l) => l.log.includes('"unProtected"'));
    expect(unLogs.length).toBeGreaterThanOrEqual(2);
  });

  it("blocks warp projectile target when destIsland.evil === 0 even if unProtectionTurns === 0", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      unProtectionTurns: 0,
    });
    const hako = new Hakojima();
    const idDest = await mustCreateIsland(hako, "WarpDest");
    const dest = mustGetIsland(hako, idDest);
    dest.lands[5][5] = { kind: LandKind.Warp, value: 0 };
    dest.lands[5][4] = { kind: LandKind.Town, value: 50 };

    const size = settings.islandSize;
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }
    const stubCtx = {
      getIsland: (id: number) => getIsland(hako, id),
    } as Parameters<typeof resolveWarpProjectileTarget>[0];

    // evil === 0 なら unProtectionTurns === 0 でもワープ中止 (null)
    dest.evil = 0;
    expect(resolveWarpProjectileTarget(stubCtx, idDest, rpx, rpy)).toBeNull();

    // evil > 0 ならワープ先が解決される
    dest.evil = 10;
    const resolved = resolveWarpProjectileTarget(stubCtx, idDest, rpx, rpy);
    expect(resolved).not.toBeNull();
    expect(resolved?.targetIsland.id).toBe(idDest);
  });

  it("excludes KInora from MGM targeting and logs cancel + refunds cost when no valid Monster exists", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      unProtectionTurns: 0,
      attackRestrictTurn: 0,
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      disMonster: 0,
      disFalldown: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "MgmAtk");
    const idB = await mustCreateIsland(hako, "MgmDef");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    hako.islandTurn = 100;
    islA.money = 50000;
    islA.food = 10000;
    islA.weapon = 500;
    islA.evil = 100;
    islB.evil = 100;
    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };
    // 標的島には KInora のみ配置し、通常 Monster は置かない
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        if (islB.lands[x][y].kind === LandKind.Monster) {
          islB.lands[x][y] = { kind: LandKind.Plains, value: 0 };
        }
      }
    }
    islB.lands[6][6] = {
      kind: LandKind.KInora,
      value: encodeBigMonsterValue(5, 10, 2, 0),
    };

    const moneyBefore = islA.money;
    islA.commands[0] = {
      kind: coms.coms.missileMGM.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.donothing.id,
      target: idA,
      x: 0,
      y: 0,
      arg: 0,
    };

    turnMain(hako, { random: safeRandom });

    // KInora は MGM に撃破されず島内に残存し、失敗ログが出力されコストも返還される
    const hasKInora = islB.lands.some((row) =>
      row.some((c) => c.kind === LandKind.KInora),
    );
    expect(hasKInora).toBe(true);
    expect(islA.money).toBeGreaterThanOrEqual(moneyBefore);
    const logs = hako.logData.getIslandLogs(idA, true, 0);
    expect(logs.some((l) => l.log.includes('"command.cancel.noTarget"'))).toBe(
      true,
    );
  });

  it("updates Waste (lv=0) to impact crater Waste (lv=1) on normal missile hit", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      unProtectionTurns: 0,
      attackRestrictTurn: 0,
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      disMonster: 0,
      disFalldown: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "WasteAtk");
    const idB = await mustCreateIsland(hako, "WasteDef");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    hako.islandTurn = 100;
    islA.money = 50000;
    islA.food = 10000;
    islA.weapon = 500;
    islA.evil = 100;
    islB.evil = 100;
    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };
    islB.lands[5][5] = { kind: LandKind.Waste, value: 0 };

    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };

    turnMain(hako, { random: (n) => (n <= 50 ? 0 : safeRandom(n)) });

    expect(islB.lands[5][5].kind).toBe(LandKind.Waste);
    expect(islB.lands[5][5].value).toBe(1);
  });
});

describe("qhako Wave 4 parity (ship sink Sea(0)+nation, gold ghost/S-monster HP, refugees war/reject, wideDamageQhako pollution)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("sinks ships to Sea(0) with nation (non-ST) and fixes gold ghost / S-monster HP random(DHP) upper bound", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      attackRestrictTurn: 0,
      unProtectionTurns: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SinkAtk");
    const idB = await mustCreateIsland(hako, "SinkDef");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    hako.islandTurn = 50;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    islA.lands[0][0] = { kind: LandKind.Town, value: 50 };
    islB.lands[0][0] = { kind: LandKind.Town, value: 50 };
    islA.lands[1][1] = { kind: LandKind.Base, value: 200 };
    islA.money = 50000;
    islA.food = 10000;
    islA.weapon = 100;
    islA.weather = 1114;
    islB.weather = 1114;
    islB.evil = 10;

    // 1) 通常ミサイルで艦船撃沈 -> 着弾時は Sea(0) + nation=idA、裏地形(浅瀬 Sea(1))はターン末に復帰
    //    (Perl hako-turn.cgi:3121-3124 は land2 に触れず、9622-9630 で戻す)
    islB.lands[5][5] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(0, 1, idB),
      kind2: LandKind.Sea,
      value2: 1,
    };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    const exactHitMaxRoll = (n: number) =>
      n === 7 || n === 19 ? 0 : n > 0 ? n - 1 : 0;
    turnMain(hako, { random: exactHitMaxRoll });
    expect(islB.lands[5][5]).toMatchObject({
      kind: LandKind.Sea,
      value: 1,
      nation: idA,
    });

    // 2) STミサイルで艦船撃沈 -> 裏地形はターン末に復帰するが nation は付与されない
    islB.lands[6][6] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(0, 1, idB),
      kind2: LandKind.Sea,
      value2: 1,
    };
    islA.commands[0] = {
      kind: coms.coms.missileST.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 1,
    };
    turnMain(hako, { random: exactHitMaxRoll });
    expect(islB.lands[6][6].kind).toBe(LandKind.Sea);
    expect(islB.lands[6][6].value).toBe(1);
    expect(islB.lands[6][6].nation).toBeUndefined();

    // 3) 海風船ゴールドゴースト (kind=31): HP = BHP + random(DHP) (最大 BHP + DHP - 1)
    islB.lands[7][7] = {
      kind: LandKind.BalloonS,
      value: encodeShipValue(0, 1, 0),
      kind2: LandKind.Sea,
      value2: 0,
    };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 7,
      y: 7,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    // n===7 -> 0 (直撃), n===100 -> 99 (ゴールドゴースト), その他は最大値 n-1
    turnMain(hako, {
      random: (n) => (n === 7 ? 0 : n === 100 ? 99 : n > 0 ? n - 1 : 0),
    });
    const goldGhostCell = islB.lands
      .flat()
      .find(
        (c) => c.kind === LandKind.Monster && monsterSpec(c.value).kind === 31,
      );
    expect(goldGhostCell).toBeDefined();
    if (goldGhostCell) {
      const bhp31 = settings.monsterBHP[31] ?? 1;
      const dhp31 = settings.monsterDHP[31] ?? 3;
      expect(monsterSpec(goldGhostCell.value).hp).toBe(
        bhp31 + Math.max(0, dhp31 - 1),
      );
    }

    // 4) S怪獣派遣到着時 (arg=18: 反撃いのら): HP = BHP + random(DHP) (最大 BHP + DHP - 1)
    islB.lands[8][8] = { kind: LandKind.Town, value: 50 };
    islB.evil = 100;
    islA.money = 100000;
    islA.weapon = 300;
    islA.commands[0] = {
      kind: coms.coms.sendSMonster.id,
      target: idB,
      x: 8,
      y: 8,
      arg: 18,
    };
    // 派遣(T+0) -> 2ターン後(T+2)に到着
    for (let step = 0; step < 3; step++) {
      turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    }
    const sMonCell = islB.lands
      .flat()
      .find(
        (c) => c.kind === LandKind.Monster && monsterSpec(c.value).kind === 18,
      );
    expect(sMonCell).toBeDefined();
    if (sMonCell) {
      const bhp18 = settings.monsterBHP[18] ?? 5;
      const dhp18 = settings.monsterDHP[18] ?? 3;
      expect(monsterSpec(sMonCell.value).hp).toBe(
        bhp18 + Math.max(0, dhp18 - 1),
      );
    }
  });

  it("resets refugee achive to 0 in war mode, logs rejection when achive=0, and logs pollution on wideDamageQhako nuke 2-hex ring", async () => {
    // 1) 戦争モード時の難民判定: achive は 0 として記録される
    applyRuleset("qhako", {
      gameMode: "war",
      giveupTurn: 999,
      attackRestrictTurn: 0,
      unProtectionTurns: 0,
    });
    const hakoWar = new Hakojima();
    const wIdA = await mustCreateIsland(hakoWar, "WarRefA");
    const wIdB = await mustCreateIsland(hakoWar, "WarRefB");
    const wIslA = mustGetIsland(hakoWar, wIdA);
    const wIslB = mustGetIsland(hakoWar, wIdB);
    hakoWar.islandTurn = 50;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        wIslA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        wIslB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    wIslA.lands[0][0] = { kind: LandKind.Town, value: 50 };
    wIslA.lands[1][1] = { kind: LandKind.Base, value: 200 };
    wIslB.lands[0][0] = { kind: LandKind.Town, value: 50 };
    wIslB.lands[5][5] = { kind: LandKind.Town, value: 100 };
    wIslA.money = 50000;
    wIslA.weapon = 100;
    wIslA.weather = 1114;
    wIslB.weather = 1114;
    wIslB.evil = 10;
    wIslA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: wIdB,
      x: 5,
      y: 5,
      arg: 1,
    };
    wIslA.commands[1] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    turnMain(hakoWar, {
      random: (n) => (n === 7 ? 0 : safeRandom(n)),
    });
    expect(
      hakoWar.logData
        .getLog()
        .some((l) => l.id === wIdA && l.log.includes('"missile.refugees"')),
    ).toBe(true);
    expect((wIslA as { achive?: number }).achive).toBe(0);

    // 2) 難民受け入れ先なし (achive === 0) -> 拒絶ログ出力
    applyRuleset("qhako", {
      gameMode: "normal",
      giveupTurn: 999,
      attackRestrictTurn: 0,
      unProtectionTurns: 0,
    });
    const hakoRej = new Hakojima();
    const rIdA = await mustCreateIsland(hakoRej, "RejRefA");
    const rIdB = await mustCreateIsland(hakoRej, "RejRefB");
    const rIslA = mustGetIsland(hakoRej, rIdA);
    const rIslB = mustGetIsland(hakoRej, rIdB);
    hakoRej.islandTurn = 50;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rIslA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        rIslB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    // rIslA には満員町 (value=200) と基地のみ配置し、平地や空き町なし -> achive = 0
    rIslA.lands[0][0] = { kind: LandKind.Town, value: 200 };
    rIslA.lands[1][1] = { kind: LandKind.Base, value: 200 };
    rIslB.lands[0][0] = { kind: LandKind.Town, value: 50 };
    rIslB.lands[5][5] = { kind: LandKind.Town, value: 100 };
    rIslA.money = 50000;
    rIslA.weapon = 100;
    rIslA.weather = 1114;
    rIslB.weather = 1114;
    rIslB.evil = 10;
    rIslA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: rIdB,
      x: 5,
      y: 5,
      arg: 1,
    };
    rIslA.commands[1] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    turnMain(hakoRej, {
      random: (n) => (n === 7 ? 0 : safeRandom(n)),
    });
    expect(
      hakoRej.logData
        .getLog()
        .some((l) => l.id === rIdA && l.log.includes('"refugeesRejected"')),
    ).toBe(true);

    // 3) wideDamageQhako (isNuke=true): 2ヘクス圏の Osen(1) 変換時に pollution ログ出力
    const ring2 = stepHex(5, 5, 7);
    rIslB.lands[ring2.sx][ring2.sy] = { kind: LandKind.Plains, value: 0 };
    const pollutionEvents: Array<{
      kind: string;
      eventKey?: string;
      point?: [number, number];
    }> = [];
    wideDamageQhako(
      {
        turn: hakoRej.islandTurn,
        logData: hakoRej.logData,
        islandMemo: {},
        getIsland: (id) => getIsland(hakoRej, id),
        random: () => 0,
        logEvent: (ev) => {
          pollutionEvents.push(
            ev as { kind: string; eventKey?: string; point?: [number, number] },
          );
        },
        pushHistoryEvent: () => {},
        logPrize: () => {},
        enqueueDelayedCommand: () => {},
      },
      rIslB,
      5,
      5,
      true,
    );
    expect(rIslB.lands[ring2.sx][ring2.sy]).toEqual({
      kind: LandKind.Osen,
      value: 1,
    });
    expect(
      pollutionEvents.some(
        (ev) =>
          ev.kind === "qhako.event" &&
          ev.eventKey === "wideDamageOsen" &&
          ev.point?.[0] === ring2.sx &&
          ev.point?.[1] === ring2.sy,
      ),
    ).toBe(true);
  });

  it("keeps defense satellite (eis4) for one more intercepting turn after interception exhausts its fuel (Perl hako-turn.cgi:9199-9225)", async () => {
    applyRuleset("qhako", { giveupTurn: 999, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SatAtk");
    const idB = await mustCreateIsland(hako, "SatDef");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) throw new Error("missing islands");

    for (const isl of [islA, islB]) {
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
    islB.lands[6][6] = { kind: LandKind.Town, value: 50 };

    // 防衛衛星の残燃料 = 2。2回迎撃すると残燃料0になるが、落ちるのは次のターンの spaceHex
    islB.satellites[4] = 1;
    hako.spaceMap.solarWindTurn = 100;
    hako.spaceMap.grid[2][2] = {
      kind: LandKind.SpaceSatellite,
      value: 4,
      value2: 2,
      nation: idB,
    };

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    const fireTurn = () => {
      islA.commands[0] = {
        kind: coms.coms.missilePP.id,
        target: idB,
        x: 6,
        y: 6,
        arg: 2,
      };
      // random(2)===0 で防衛衛星迎撃成功
      turnMain(hako, {
        random: (n) => (n === 2 || n === 7 ? 0 : safeRandom(n)),
      });
    };

    fireTurn();
    expect(hako.spaceMap.grid[2][2]).toMatchObject({
      kind: LandKind.SpaceSatellite,
      value: 4,
      value2: 0,
    });
    expect(islB.satellites[4]).toBe(1);

    // 次のターンも迎撃してから落下し、海化・保有数0・落下ログが出ていること
    const townBefore = islB.lands[6][6].value;
    fireTurn();
    expect(islB.lands[6][6].kind).toBe(LandKind.Town);
    expect(islB.lands[6][6].value).toBeGreaterThanOrEqual(townBefore);
    expect(hako.spaceMap.grid[2][2].kind).toBe(LandKind.Sea);
    expect(islB.satellites[4]).toBe(0);
    expect(
      hako.logData.getLog().some((l) => l.log.includes('"satelliteFall"')),
    ).toBe(true);
  });

  it("emits detailed impact logs for defence downgrade/upgrade, warp, reclaim, nuke, LD, bio, normal hit, bank reward, and ship hit/sink/surrender", async () => {
    applyRuleset("qhako", { giveupTurn: 999, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "LogAtk");
    const idB = await mustCreateIsland(hako, "LogDef");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) throw new Error("missing islands");

    for (const isl of [islA, islB]) {
      isl.money = 100000;
      isl.food = 50000;
      isl.weapon = 500;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1114;
      for (let x = 0; x < 16; x++) {
        for (let y = 0; y < 16; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      isl.lands[12][12] = { kind: LandKind.Town, value: 100 };
    }
    islA.lands[1][1] = { kind: LandKind.Base, value: 200 };
    islA.lands[1][2] = { kind: LandKind.Base, value: 200 };
    islA.lands[1][3] = { kind: LandKind.Base, value: 200 };

    // 1) 防衛施設 Lvダウン (S防衛 lv=2 -> 0) + 周囲防衛の S進化 (lv=0 -> 2)
    islB.lands[3][3] = { kind: LandKind.Defence, value: 2 };
    const adjDef = stepHex(3, 3, 1);
    islB.lands[adjDef.sx][adjDef.sy] = { kind: LandKind.Defence, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 3,
      y: 3,
      arg: 1,
    };
    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    // random(25)===0 で周囲防衛進化も発火
    turnMain(hako, {
      random: (n) => (n === 7 || n === 25 ? 0 : safeRandom(n)),
    });
    const logs1 = hako.logData.getLog().map((l) => l.log);
    expect(logs1.some((l) => l.includes('"defenceDowngrade"'))).toBe(true);
    expect(logs1.some((l) => l.includes('"defenceUpgrade"'))).toBe(true);

    // 2) 転送装置・埋立弾・陸地破壊弾(山/陸)・バイオ・銀行・艦船(損傷/撃沈/海賊帰属)
    islB.lands[3][3] = { kind: LandKind.Plains, value: 0 };
    islB.lands[adjDef.sx][adjDef.sy] = { kind: LandKind.Plains, value: 0 };
    islB.lands[5][5] = { kind: LandKind.Warp, value: 0 };
    islB.lands[6][6] = { kind: LandKind.Sea, value: 0 };
    islB.lands[7][7] = { kind: LandKind.Mountain, value: 0 };
    islB.lands[8][8] = { kind: LandKind.Waste, value: 1 };
    islB.lands[9][9] = { kind: LandKind.Bank, value: 10 };
    const cmds = [
      { kind: coms.coms.missilePP.id, target: idB, x: 5, y: 5, arg: 1 }, // Warp
      { kind: coms.coms.missileRM.id, target: idB, x: 6, y: 6, arg: 1 }, // RM
      { kind: coms.coms.missilePLD.id, target: idB, x: 7, y: 7, arg: 1 }, // LD Mountain
      { kind: coms.coms.bioMissile.id, target: idB, x: 8, y: 8, arg: 1 }, // Bio
      { kind: coms.coms.missilePP.id, target: idB, x: 9, y: 9, arg: 1 }, // Bank
    ];
    for (const cmd of cmds) {
      islA.commands[0] = cmd;
      turnMain(hako, {
        random: (n) => (n === 7 || n === 19 ? 0 : safeRandom(n)),
      });
    }
    // 艦船は移動するため砲撃直前に配置
    islB.lands[10][10] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(0, 2, idB),
      kind2: LandKind.Sea,
      value2: 0,
    };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 10,
      y: 10,
      arg: 2,
    };
    turnMain(hako, {
      random: (n) => (n === 7 || n === 19 ? 0 : safeRandom(n)),
    });
    islB.lands[10][11] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 1, 0),
      kind2: LandKind.Sea,
      value2: 0,
    };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 10,
      y: 11,
      arg: 1,
    };
    turnMain(hako, {
      random: (n) => (n === 7 || n === 19 ? 0 : safeRandom(n)),
    });
    const allLogs = hako.logData.getLog().map((l) => l.log);
    expect(allLogs.some((l) => l.includes('"warpMissile"'))).toBe(true);
    expect(allLogs.some((l) => l.includes('"missileReclaim"'))).toBe(true);
    expect(allLogs.some((l) => l.includes('"missile.ldMountain"'))).toBe(true);
    expect(allLogs.some((l) => l.includes('"bioMissileHit"'))).toBe(true);
    expect(allLogs.some((l) => l.includes('"missileBankReward"'))).toBe(true);
    expect(allLogs.some((l) => l.includes('"missile.hit"'))).toBe(true);
    expect(allLogs.some((l) => l.includes('"missileShipDamage"'))).toBe(true);
    expect(allLogs.some((l) => l.includes('"missileShipSink"'))).toBe(true);
    expect(allLogs.some((l) => l.includes('"pirateSurrender"'))).toBe(true);
  });
});

describe("qhako parity w2_04: dbase stacking on existing Defence always sets self-destruct", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("sets Defence value=1 and emits dbaseSelfDestructSet for arg=0, 1, 2 on existing Defence (including S/ST)", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "DbaseBombSet");
    const isl = mustGetIsland(hako, id);
    isl.money = 50000;
    isl.food = 50000;

    // それぞれ爆風が干渉しない座標に既存防衛施設 (通常0 / S2 / ST10) を配置
    isl.lands[1][1] = { kind: LandKind.Defence, value: 0 };
    isl.lands[1][10] = { kind: LandKind.Defence, value: 2 };
    isl.lands[10][1] = { kind: LandKind.Defence, value: 10 };

    // arg=0, 2, 1 のいずれで重ね建てしても S/SS 強化ではなく自爆セット (value=1) になり、growth で自爆海化する
    isl.commands[0] = {
      kind: coms.coms.dbase.id,
      target: id,
      x: 1,
      y: 1,
      arg: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.dbase.id,
      target: id,
      x: 1,
      y: 10,
      arg: 2,
    };
    isl.commands[2] = {
      kind: coms.coms.dbase.id,
      target: id,
      x: 10,
      y: 1,
      arg: 1,
    };

    for (let t = 0; t < 3; t++) {
      isl.weather = 1114;
      turnMain(hako, { random: safeRandom });
    }

    expect(isl.lands[1][1].kind).toBe(LandKind.Sea);
    expect(isl.lands[1][10].kind).toBe(LandKind.Sea);
    expect(isl.lands[10][1].kind).toBe(LandKind.Sea);

    const bombLogs = hako.logData
      .getLog()
      .filter((entry) => entry.log.includes('"command.dbaseSelfDestructSet"'));
    expect(bombLogs.length).toBe(3);
  });
});

describe("qhako parity w2_07: missile hits on Waste (lv<=1) never occupy nation", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("preserves existing nation on Waste (lv<=1) for PP/normal, Bio, and Stealth missiles while still occupying non-Waste land", async () => {
    applyRuleset("qhako", {
      unProtectionTurns: 0,
      attackRestrictTurn: 0,
      giveupTurn: 999,
      disFire: 0,
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disMonster: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "WasteAttacker");
    const idB = await mustCreateIsland(hako, "WasteDefender");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    islA.money = 50000;
    islA.food = 50000;
    islA.weapon = 5000;
    islA.turnsu = 100;
    islA.evil = 100;
    islB.turnsu = 100;
    islB.evil = 100;

    // 攻撃島に Lv5 ミサイル基地を配置
    islA.lands[2][2] = { kind: LandKind.Base, value: 200 };

    // 防衛島に防衛施設がないよう平地で初期化し、荒地3種と対照用の平地を配置
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islB.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    islB.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islB.lands[4][4] = { kind: LandKind.Waste, value: 0 }; // PP弾 -> nation未占有のまま
    islB.lands[4][5] = { kind: LandKind.Waste, value: 1, nation: 77 }; // バイオ弾 -> 既存nation(77)保持
    islB.lands[4][6] = { kind: LandKind.Waste, value: 0, nation: 88 }; // ST弾 -> 既存nation(88)保持
    islB.lands[4][7] = { kind: LandKind.Plains, value: 0 }; // 対照: 平地へPP弾 -> nation=idA に占有

    // ミサイル誤差抽選(err<=19)のみ 0 を返し、災害・イベント抽選は安全側 (n-1) にする
    const zeroRand = (n: number) => (n === 7 || n === 19 ? 0 : n - 1);

    // 1T目: PP弾 -> Waste(4,4)
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 4,
      y: 4,
      arg: 1,
    };
    islA.weather = 1114;
    islB.weather = 1114;
    turnMain(hako, { random: zeroRand });
    expect(islB.lands[4][4].kind).toBe(LandKind.Waste);
    expect(islB.lands[4][4].value).toBe(1);
    expect(islB.lands[4][4].nation).toBeUndefined();

    // 2T目: バイオ弾 -> Waste(4,5)
    islA.commands[0] = {
      kind: coms.coms.bioMissile.id,
      target: idB,
      x: 4,
      y: 5,
      arg: 1,
    };
    islA.weather = 1114;
    islB.weather = 1114;
    turnMain(hako, { random: zeroRand });
    expect(islB.lands[4][5].kind).toBe(LandKind.Osen);
    expect(islB.lands[4][5].value).toBe(1);
    expect(islB.lands[4][5].nation).toBe(77);

    // 3T目: ステルス弾 -> Waste(4,6)
    islA.commands[0] = {
      kind: coms.coms.missileST.id,
      target: idB,
      x: 4,
      y: 6,
      arg: 1,
    };
    islA.weather = 1114;
    islB.weather = 1114;
    turnMain(hako, { random: zeroRand });
    expect(islB.lands[4][6].kind).toBe(LandKind.Waste);
    expect(islB.lands[4][6].value).toBe(1);
    expect(islB.lands[4][6].nation).toBe(88);

    // 4T目: 対照 - PP弾 -> Plains(4,7) は通常通り nation = idA に占有される
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 4,
      y: 7,
      arg: 1,
    };
    islA.weather = 1114;
    islB.weather = 1114;
    turnMain(hako, { random: zeroRand });
    expect(islB.lands[4][7].kind).toBe(LandKind.Waste);
    expect(islB.lands[4][7].nation).toBe(idA);
  });

  it("logs Hatkturn/SSS2/BF cancellations, includes aidOre/aidOil/aidWeapon in target guards, and applies SSS2 without self-target exclusion (Perl hako-turn.cgi:886-919, w2_03)", async () => {
    applyRuleset("qhako", {
      attackRestrictTurn: 10,
      unProtectionTurns: 0,
      aidMinPop: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "GuardA");
    const idB = await mustCreateIsland(hako, "GuardB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    const clearToBasic = (isl: typeof islA) => {
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      isl.lands[1][1] = { kind: LandKind.Town, value: 100 };
      isl.lands[1][2] = { kind: LandKind.Farm, value: 50 };
      isl.lands[2][2] = { kind: LandKind.Base, value: 200 };
      isl.money = 10000;
      isl.food = 10000;
      isl.ore = 500;
      isl.oil = 500;
      isl.weapon = 500;
      isl.evil = 100;
      isl.turnsu = 100;
      isl.weather = 1114;
    };
    clearToBasic(islA);
    clearToBasic(islB);

    const safeRand = (n: number) => (n > 0 ? n - 1 : 0);

    // 1) 攻撃制限 (Hatkturn) 中止時に attackRestricted ログを出力 (Perl hako-turn.cgi:889)
    hako.islandTurn = 5;
    islA.startTurn = 0;
    islA.commands[0] = {
      kind: coms.coms.missileNM.id,
      target: idB,
      x: 1,
      y: 1,
      arg: 1,
    };
    turnMain(hako, { random: safeRand });
    const logsAtk = hako.logData.getLog();
    expect(
      logsAtk.some(
        (l) =>
          l.id === idA &&
          l.log.includes('"attackRestricted"') &&
          l.log.includes(`"landKind":${coms.coms.missileNM.id}`),
      ),
    ).toBe(true);

    // 2) SSS2 防壁: 自島撃ち(id === target)でも除外されず sss2Blocked ログを出力してターン消費
    hako.islandTurn = 50;
    islA.weather = 1114;
    islB.weather = 1114;
    setSss2ActiveTurn(islA, hako.islandTurn + 1);
    islA.commands[0] = {
      kind: coms.coms.missileNM.id,
      target: idA,
      x: 1,
      y: 1,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.prepare.id,
      target: 0,
      x: 3,
      y: 3,
      arg: 0,
    };
    islA.lands[3][3] = { kind: LandKind.Waste, value: 0 };
    turnMain(hako, { random: safeRand });
    expect(
      hako.logData
        .getLog()
        .some(
          (l) => l.turn === hako.islandTurn && l.log.includes('"sss2Blocked"'),
        ),
    ).toBe(true);
    // ターン消費 (return 1) のため後続の整地は実行されない
    expect(islA.lands[3][3].kind).toBe(LandKind.Waste);

    // 3) SSS2 防壁は aidOre / aidOil / aidWeapon にも適用され sss2Blocked ログ出力＆資源未移動
    islA.weather = 1114;
    islB.weather = 1114;
    setSss2ActiveTurn(islB, hako.islandTurn + 1);
    const oreBeforeA = islA.ore;
    const oreBeforeB = islB.ore;
    islA.commands[0] = {
      kind: coms.coms.aidOre.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 50,
    };
    turnMain(hako, { random: safeRand });
    expect(islA.ore).toBe(oreBeforeA);
    expect(islB.ore).toBe(oreBeforeB);
    expect(
      hako.logData
        .getLog()
        .some(
          (l) => l.turn === hako.islandTurn && l.log.includes('"sss2Blocked"'),
        ),
    ).toBe(true);

    // 4) Battle Field 非許可コマンド (aidOil / aidWeapon 含む) 中止時に bfTargetBlocked ログ出力 (Perl hako-turn.cgi:915)
    islA.weather = 1114;
    islB.weather = 1114;
    islB.isBattleField = true;
    const oilBeforeA = islA.oil;
    const oilBeforeB = islB.oil;
    islA.commands[0] = {
      kind: coms.coms.aidOil.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 50,
    };
    islA.commands[1] = {
      kind: coms.coms.aidWeapon.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 50,
    };
    turnMain(hako, { random: safeRand });
    expect(islA.oil).toBe(oilBeforeA);
    expect(islB.oil).toBe(oilBeforeB);
    const logsBf = hako.logData
      .getLog()
      .filter((l) => l.turn === hako.islandTurn && l.id === idA);
    expect(
      logsBf.some(
        (l) =>
          l.log.includes('"bfTargetBlocked"') &&
          l.log.includes(`"landKind":${coms.coms.aidOil.id}`),
      ),
    ).toBe(true);
    expect(
      logsBf.some(
        (l) =>
          l.log.includes('"bfTargetBlocked"') &&
          l.log.includes(`"landKind":${coms.coms.aidWeapon.id}`),
      ),
    ).toBe(true);
  });

  it("reinserts repeat commands (farm/factory/base/sfarm/port/tower) after weather-aborted commands via slideBackRepeatCommand (Perl hako-turn.cgi:1568-1577, 1637-1640, w2_05)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "RepeatSlideA");
    const islA = getIsland(hako, idA);
    expect(islA).toBeDefined();
    if (!islA) return;

    const cases: Array<{
      name: string;
      cmdKind: number;
      setupLand: () => void;
      x: number;
      y: number;
    }> = [
      {
        name: "farm",
        cmdKind: coms.coms.farm.id,
        setupLand: () => {
          islA.lands[3][3] = { kind: LandKind.Plains, value: 0 };
        },
        x: 3,
        y: 3,
      },
      {
        name: "factory",
        cmdKind: coms.coms.factory.id,
        setupLand: () => {
          islA.lands[3][3] = { kind: LandKind.Plains, value: 0 };
        },
        x: 3,
        y: 3,
      },
      {
        name: "base",
        cmdKind: coms.coms.base.id,
        setupLand: () => {
          islA.lands[3][3] = { kind: LandKind.Plains, value: 0 };
        },
        x: 3,
        y: 3,
      },
      {
        name: "sfarm",
        cmdKind: coms.coms.sfarm.id,
        setupLand: () => {
          islA.lands[3][3] = { kind: LandKind.Sea, value: 0 };
        },
        x: 3,
        y: 3,
      },
      {
        name: "port",
        cmdKind: coms.coms.port.id,
        setupLand: () => {
          islA.lands[3][3] = { kind: LandKind.Plains, value: 0 };
          islA.lands[3][4] = { kind: LandKind.Sea, value: 0 };
        },
        x: 3,
        y: 3,
      },
      {
        name: "tower",
        cmdKind: coms.coms.tower.id,
        setupLand: () => {
          islA.lands[3][3] = { kind: LandKind.Plains, value: 0 };
        },
        x: 3,
        y: 3,
      },
    ];

    for (const tc of cases) {
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      islA.lands[1][1] = { kind: LandKind.Town, value: 100 };
      islA.lands[1][2] = { kind: LandKind.Farm, value: 50 };
      islA.lands[2][2] = { kind: LandKind.Sea, value: 0 }; // scity 対象 (大雨 wkind=5 で天候中止)
      tc.setupLand();
      islA.money = 50000;
      islA.food = 50000;
      islA.weather = 5555; // 大雨 (today=5): scity は天候不順中止、通常建築/sfarm は実行される
      islA.orderFlags = 512; // ORDER_FLAG_KEEP_WEATHER_ABORT (bit 9: 天候不順コマンド保持)

      islA.commands = Array.from({ length: settings.commandMax }, () => ({
        kind: coms.coms.donothing.id,
        target: 0,
        x: 0,
        y: 0,
        arg: 0,
      }));
      // 先頭: 海底都市建設 (大雨で天候不順中止され index 0 に保持される)
      islA.commands[0] = {
        kind: coms.coms.scity.id,
        target: 0,
        x: 2,
        y: 2,
        arg: 0,
      };
      // 2番目: 回数指定リピートコマンド (arg=3 -> 実行後 arg=2 で index 1 に戻されるべき)
      islA.commands[1] = {
        kind: tc.cmdKind,
        target: 0,
        x: tc.x,
        y: tc.y,
        arg: 3,
      };

      turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

      expect(islA.commands[0].kind).toBe(coms.coms.scity.id);
      expect(islA.commands[1].kind).toBe(tc.cmdKind);
      expect(islA.commands[1].arg).toBe(2);
    }
  });

  it("enforces UN protection for target evil===0 even when unProtectionTurns===0 on both initial and chained missile fire (Perl hako-turn.cgi:2200,2359)", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      attackRestrictTurn: 0,
      unProtectionTurns: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "UnZeroAtk");
    const idB = await mustCreateIsland(hako, "UnZeroDef");
    const idC = await mustCreateIsland(hako, "UnZeroNorm");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    const islC = mustGetIsland(hako, idC);

    hako.islandTurn = 50;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        islC.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    islA.lands[0][0] = { kind: LandKind.Town, value: 50 };
    islA.lands[1][1] = { kind: LandKind.Base, value: 250 };
    islA.lands[1][2] = { kind: LandKind.Base, value: 250 };
    islB.lands[0][0] = { kind: LandKind.Town, value: 50 };
    islB.lands[5][5] = { kind: LandKind.Town, value: 80 };
    islC.lands[0][0] = { kind: LandKind.Town, value: 50 };
    islC.lands[5][5] = { kind: LandKind.Town, value: 80 };

    islA.money = 50000;
    islA.food = 10000;
    islA.weapon = 100;
    islA.turnsu = 100;
    islA.evil = 100;
    islA.weather = 1114;

    // islB: turnsu=100 だが evil=0 -> unProtectionTurns===0 でも国連保護対象
    islB.money = 10000;
    islB.food = 10000;
    islB.turnsu = 100;
    islB.evil = 0;
    islB.weather = 1114;

    // islC: evil=100 -> 攻撃可能
    islC.money = 10000;
    islC.food = 10000;
    islC.turnsu = 100;
    islC.evil = 100;
    islC.weather = 1114;

    const exactHit = (n: number) => (n === 7 || n === 19 ? 0 : safeRandom(n));

    // 1) 初回発射で evil===0 の islB を狙うと unProtected で中止 (return 0)
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    turnMain(hako, { random: exactHit });
    expect(islB.lands[5][5].kind).toBe(LandKind.Town);
    expect(
      hako.logData.getLog().some((l) => l.log.includes('"unProtected"')),
    ).toBe(true);

    // 2) 連続発射の2コマンド目で evil===0 の islB を狙うと unProtected で中断 (return 1)
    islA.weather = 1114;
    islB.weather = 1114;
    islC.weather = 1114;
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idC,
      x: 5,
      y: 5,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    islA.commands[2] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    const prevUnCount = hako.logData
      .getLog()
      .filter((l) => l.log.includes('"unProtected"')).length;
    turnMain(hako, { random: exactHit });
    expect(islC.lands[5][5].kind).not.toBe(LandKind.Town);
    expect(islB.lands[5][5].kind).toBe(LandKind.Town);
    const nextUnCount = hako.logData
      .getLog()
      .filter((l) => l.log.includes('"unProtected"')).length;
    expect(nextUnCount).toBeGreaterThan(prevUnCount);
  });

  it("enforces sendMonster UN protection for evil===0 independently of unProtectionTurns and logs unProtected without consuming turn (Perl hako-turn.cgi:3225-3229)", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      attackRestrictTurn: 0,
      unProtectionTurns: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SmUnAtk");
    const idB = await mustCreateIsland(hako, "SmUnDef");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    hako.islandTurn = 50;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    islA.lands[0][0] = { kind: LandKind.Town, value: 50 };
    islA.lands[2][2] = { kind: LandKind.Waste, value: 0 }; // 次コマンド prepare で整地される確認用
    islB.lands[0][0] = { kind: LandKind.Town, value: 50 };

    islA.money = 50000;
    islA.food = 10000;
    islA.weapon = 500;
    islA.turnsu = 100;
    islA.evil = 100;
    islA.weather = 1114;

    // islB: turnsu=100, evil=0 -> unProtectionTurns===0 でも国連保護対象
    islB.money = 10000;
    islB.food = 10000;
    islB.turnsu = 100;
    islB.evil = 0;
    islB.weather = 1114;

    // 1) sendMonster が国連保護で中止 (return 0) -> unProtected ログ出力＆遅延キュー未投入＆後続 prepare が実行される
    islA.commands[0] = {
      kind: coms.coms.sendmonster.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 2,
    };
    islA.commands[1] = {
      kind: coms.coms.prepare.id,
      target: 0,
      x: 2,
      y: 2,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });

    expect(hako.delayedCommands).toHaveLength(0);
    expect(islA.weapon).toBe(500);
    expect(islA.lands[2][2].kind).toBe(LandKind.Plains);
    expect(
      hako.logData.getLog().some((l) => l.log.includes('"unProtected"')),
    ).toBe(true);

    // 2) unProtectionTurns=50 かつ turnsu+evil < 50 (evil>0) でも同様に中止＆unProtectedログ出力
    applyRuleset("qhako", {
      giveupTurn: 999,
      attackRestrictTurn: 0,
      unProtectionTurns: 50,
    });
    islB.turnsu = 10;
    islB.evil = 10;
    islA.weather = 1114;
    islB.weather = 1114;
    islA.commands[0] = {
      kind: coms.coms.sendmonster.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 2,
    };
    islA.commands[1] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    const prevCount = hako.logData
      .getLog()
      .filter((l) => l.log.includes('"unProtected"')).length;
    turnMain(hako, { random: safeRandom });
    expect(hako.delayedCommands).toHaveLength(0);
    expect(islA.weapon).toBe(500);
    const nextCount = hako.logData
      .getLog()
      .filter((l) => l.log.includes('"unProtected"')).length;
    expect(nextCount).toBeGreaterThan(prevCount);
  });
});
describe("qhako 5.54 parity (disguised Defence lv=10/11 hides real coords in downgrade/upgrade logs)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("masks coordinates as hidden/(?, ?) for disguised Defence lv=11->10 downgrade and lv=10->11 upgrade while keeping real coords for normal Defence (Perl hako-turn.cgi:2478-2481, 2537-2539)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "DefAtk");
    const idB = await mustCreateIsland(hako, "DefDef");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) throw new Error("missing islands");

    for (const isl of [islA, islB]) {
      isl.money = 100000;
      isl.food = 50000;
      isl.weapon = 500;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1114;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      isl.lands[12][12] = { kind: LandKind.Town, value: 100 };
    }
    islA.lands[1][1] = { kind: LandKind.Base, value: 200 };

    // 擬装S防衛 (lv=11) 直撃降格 -> lv=10、かつ隣接の擬装防衛 (lv=10) が進化 -> lv=11
    islB.lands[4][4] = { kind: LandKind.Defence, value: 11 };
    const adjDisguised = stepHex(4, 4, 1);
    islB.lands[adjDisguised.sx][adjDisguised.sy] = {
      kind: LandKind.Defence,
      value: 10,
    };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 4,
      y: 4,
      arg: 1,
    };
    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    turnMain(hako, {
      random: (n) => (n === 7 || n === 25 ? 0 : safeRandom(n)),
    });

    expect(islB.lands[4][4]).toEqual({ kind: LandKind.Defence, value: 10 });
    expect(islB.lands[adjDisguised.sx][adjDisguised.sy]).toEqual({
      kind: LandKind.Defence,
      value: 11,
    });

    const rawLogs = hako.logData.getLog().map((l) => l.log);
    const downRaw = rawLogs.find((l) => l.includes('"defenceDowngrade"'));
    const upRaw = rawLogs.find((l) => l.includes('"defenceUpgrade"'));
    expect(downRaw).toBeDefined();
    expect(upRaw).toBeDefined();
    expect(downRaw).not.toContain("[4,4]");
    expect(upRaw).not.toContain(`[${adjDisguised.sx},${adjDisguised.sy}]`);

    const downEv = parseLogEvent(downRaw as string);
    const upEv = parseLogEvent(upRaw as string);
    expect(downEv?.kind === "qhako.event" && downEv.point).toBe("hidden");
    expect(upEv?.kind === "qhako.event" && upEv.point).toBe("hidden");

    // ja / en フォーマッタで "(?, ?)" と表示され実座標が出ないこと
    expect(formatLogText(downRaw as string, getLocale("ja"))).toContain(
      "(?, ?)",
    );
    expect(formatLogText(downRaw as string, getLocale("en"))).toContain(
      "(?, ?)",
    );
    expect(formatLogText(upRaw as string, getLocale("ja"))).toContain("(?, ?)");
    expect(formatLogText(upRaw as string, getLocale("en"))).toContain("(?, ?)");

    // 通常 S防衛 (lv=2->0) / 防衛 (lv=0->2) は実座標が記録・表示されること
    const turnBeforeNormal = hako.islandTurn;
    islB.lands[6][6] = { kind: LandKind.Defence, value: 2 };
    const adjNormal = stepHex(6, 6, 1);
    islB.lands[adjNormal.sx][adjNormal.sy] = {
      kind: LandKind.Defence,
      value: 0,
    };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 1,
    };
    turnMain(hako, {
      random: (n) => (n === 7 || n === 25 ? 0 : safeRandom(n)),
    });
    const rawLogs2 = hako.logData
      .getLog()
      .filter((l) => l.turn > turnBeforeNormal)
      .map((l) => l.log);
    const downRaw2 = rawLogs2.find((l) => l.includes('"defenceDowngrade"'));
    const upRaw2 = rawLogs2.find((l) => l.includes('"defenceUpgrade"'));
    expect(formatLogText(downRaw2 as string, getLocale("ja"))).toContain(
      "(6, 6)",
    );
    expect(formatLogText(upRaw2 as string, getLocale("ja"))).toContain(
      `(${adjNormal.sx}, ${adjNormal.sy})`,
    );
  });
});
describe("qhako 5.54 parity (TreasureS sink prizeMoney category treasureShip)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("records TreasureS missile sink reward under treasureShip category (not monster) for both attacker and defender (Perl hako-turn.cgi:2903-2911)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "TreasAtk");
    const idB = await mustCreateIsland(hako, "TreasDef");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) throw new Error("missing islands");

    for (const isl of [islA, islB]) {
      isl.money = 10000;
      isl.food = 50000;
      isl.weapon = 500;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1114;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      isl.lands[12][12] = { kind: LandKind.Town, value: 100 };
    }
    islA.lands[1][1] = { kind: LandKind.Base, value: 200 };
    islB.lands[5][5] = {
      kind: LandKind.TreasureS,
      value: encodeShipValue(1, 1, 0),
      kind2: LandKind.Sea,
      value2: 0,
    };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    turnMain(hako, {
      random: (n) => (n === 7 ? 0 : safeRandom(n)),
    });

    const detailsA = hako.community.rankings.prizeMoneyDetails?.[idA];
    const detailsB = hako.community.rankings.prizeMoneyDetails?.[idB];
    expect(detailsA?.treasureShip).toBe(5000);
    expect(detailsB?.treasureShip).toBe(5000);
    expect(detailsA?.monster ?? 0).toBe(0);
    expect(detailsB?.monster ?? 0).toBe(0);
    expect(hako.community.rankings.prizeMoney[idA]).toBe(5000);
    expect(hako.community.rankings.prizeMoney[idB]).toBe(5000);
  });

  it("records BalloonS money bonus under balloon category in prizeMoneyDetails (Perl hako-turn.cgi:2926, ranking.cgi:567)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "BalloonShooter");
    const idB = await mustCreateIsland(hako, "BalloonTarget");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    for (const isl of [islA, islB]) {
      isl.money = 50000;
      isl.food = 50000;
      isl.weapon = 500;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1114;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      isl.lands[12][12] = { kind: LandKind.Town, value: 100 };
    }
    islA.lands[1][1] = { kind: LandKind.Base, value: 200 };
    islB.lands[5][5] = {
      kind: LandKind.BalloonS,
      value: encodeShipValue(1, 1, 0),
      kind2: LandKind.Sea,
      value2: 0,
    };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    turnMain(hako, {
      random: (n) => {
        if (n === 7) return 0; // direct hit
        if (n === 100) return 10; // p < 20 (money bonus)
        if (n === 10000) return 3456; // bonus = 3456
        return safeRandom(n);
      },
    });

    const detailsA = hako.community.rankings.prizeMoneyDetails?.[idA];
    expect(detailsA?.balloon).toBe(3456);
    expect(detailsA?.monster ?? 0).toBe(0);
    expect(hako.community.rankings.prizeMoney[idA]).toBe(3456);
  });

  it("records Trump pair rewards (10000/5000/4000) under trump category in prizeMoneyDetails (Perl hako-turn.cgi:3062, ranking.cgi:572)", async () => {
    for (const { card, expected } of [
      { card: 3, expected: 10000 },
      { card: 7, expected: 5000 },
      { card: 11, expected: 4000 },
    ]) {
      applyRuleset("qhako", { unProtectionTurns: 0, attackRestrictTurn: 0 });
      const hako = new Hakojima();
      const idA = await mustCreateIsland(hako, "TrumpShooter");
      const idB = await mustCreateIsland(hako, "TrumpTarget");
      const islA = mustGetIsland(hako, idA);
      const islB = mustGetIsland(hako, idB);
      for (const isl of [islA, islB]) {
        isl.money = 50000;
        isl.food = 50000;
        isl.weapon = 500;
        isl.turnsu = 100;
        isl.evil = 100;
        isl.weather = 1114;
        for (let x = 0; x < settings.islandSize; x++) {
          for (let y = 0; y < settings.islandSize; y++) {
            isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
          }
        }
        isl.lands[12][12] = { kind: LandKind.Town, value: 100 };
      }
      islA.lands[1][1] = { kind: LandKind.Base, value: 200 };
      islB.lands[5][5] = { kind: LandKind.Trump, value: 0 };
      islB.lands[5][6] = { kind: LandKind.Trump, value: card };
      islA.commands[0] = {
        kind: coms.coms.missilePP.id,
        target: idB,
        x: 5,
        y: 5,
        arg: 1,
      };
      const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
      turnMain(hako, {
        random: (n) => {
          if (n === 7) return 0; // direct hit
          if (n === 14) return card - 1; // tNumber === card -> matches pair
          return safeRandom(n);
        },
      });

      const detailsA = hako.community.rankings.prizeMoneyDetails?.[idA];
      expect(detailsA?.trump).toBe(expected);
      expect(detailsA?.monster ?? 0).toBe(0);
      expect(hako.community.rankings.prizeMoney[idA]).toBe(expected);
    }
  });
});

describe("qhako parity: logOmit2 (0/1/2) seichi log consolidation", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  async function setupSeichiIsland(
    logOmit2?: 0 | 1 | 2,
  ): Promise<{ hako: Hakojima; id: number }> {
    applyRuleset("qhako", {
      giveupTurn: 999,
      disMaizo: 0,
      ...(logOmit2 !== undefined ? { logOmit2 } : {}),
    });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SeichiTest");
    const isl = getIsland(hako, id);
    if (!isl) throw new Error("missing island");
    isl.money = 50000;
    isl.food = 50000;
    isl.weather = 1114;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    isl.lands[2][2] = { kind: LandKind.Waste, value: 0 }; // prepare2
    isl.lands[3][3] = { kind: LandKind.Sea, value: 0 }; // reclaim2 (surrounded by plains)
    isl.lands[4][4] = { kind: LandKind.Plains, value: 0 }; // destroy2
    isl.lands[5][5] = { kind: LandKind.Waste, value: 0 }; // prepare
    isl.lands[6][6] = { kind: LandKind.Town, value: 50 }; // keep pop alive
    return { hako, id };
  }

  it("consolidates seichi-family commands with coordinates by default (logOmit2 = 1)", async () => {
    const { hako, id } = await setupSeichiIsland();
    expect(settings.logOmit2).toBe(1);
    const isl = getIsland(hako, id);
    if (!isl) throw new Error("missing island");

    isl.commands[0] = {
      kind: coms.coms.prepare2.id,
      target: id,
      x: 2,
      y: 2,
      arg: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.reclaim2.id,
      target: id,
      x: 3,
      y: 3,
      arg: 0,
    };
    isl.commands[2] = {
      kind: coms.coms.destroy2.id,
      target: id,
      x: 4,
      y: 4,
      arg: 0,
    };
    isl.commands[3] = {
      kind: coms.coms.dummyOrder.id,
      target: id,
      x: 7,
      y: 7,
      arg: 2,
    };
    isl.commands[4] = {
      kind: coms.coms.prepare.id,
      target: id,
      x: 5,
      y: 5,
      arg: 0,
    };

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    turnMain(hako, { random: safeRandom });

    const turnLogs = hako.logData
      .getLog()
      .filter((l) => l.turn === hako.islandTurn);
    const events = turnLogs
      .map((l) => parseLogEvent(l.log))
      .filter((e) => e !== null);

    // 個別 command.landSuccess は出ず、1本の qhako.prepareSummary に集約される
    expect(events.filter((e) => e.kind === "command.landSuccess")).toHaveLength(
      0,
    );
    const summaries = events.filter((e) => e.kind === "qhako.prepareSummary");
    expect(summaries).toHaveLength(1);
    const summary = summaries[0];
    if (summary.kind !== "qhako.prepareSummary") throw new Error("unexpected");
    expect(summary.count).toBe(5);
    expect(summary.points).toEqual([
      { x: 2, y: 2, kind: "prepare" },
      { x: 3, y: 3, kind: "reclaim" },
      { x: 4, y: 4, kind: "destroy" },
      { x: 7, y: 7, kind: "reclaim" },
      { x: 5, y: 5, kind: "prepare" },
    ]);

    const summaryRaw = turnLogs.find(
      (l) => parseLogEvent(l.log)?.kind === "qhako.prepareSummary",
    );
    expect(summaryRaw).toBeDefined();
    if (!summaryRaw) return;
    const jaText = formatLogText(summaryRaw.log, getLocale("ja"));
    expect(jaText).toContain("整地、埋め立て、掘削");
    expect(jaText).toContain(
      "整(2, 2) 埋(3, 3) 掘(4, 4) 埋(7, 7) 整(5, 5)の5ケ所",
    );

    const enText = formatLogText(summaryRaw.log, getLocale("en"));
    expect(enText).toContain("Land Clearing, Reclamation, Excavation");
    expect(enText).toContain(
      "P(2, 2) R(3, 3) D(4, 4) R(7, 7) P(5, 5) (5 hexes)",
    );
  });

  it("outputs count-only summary without coordinates when logOmit2 = 2", async () => {
    const { hako, id } = await setupSeichiIsland(2);
    const isl = getIsland(hako, id);
    if (!isl) throw new Error("missing island");

    isl.commands[0] = {
      kind: coms.coms.prepare2.id,
      target: id,
      x: 2,
      y: 2,
      arg: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.reclaim.id,
      target: id,
      x: 3,
      y: 3,
      arg: 0,
    };

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    turnMain(hako, { random: safeRandom });

    const turnLogs = hako.logData
      .getLog()
      .filter((l) => l.turn === hako.islandTurn);
    const events = turnLogs
      .map((l) => parseLogEvent(l.log))
      .filter((e) => e !== null);

    expect(events.filter((e) => e.kind === "command.landSuccess")).toHaveLength(
      0,
    );
    const summaries = events.filter((e) => e.kind === "qhako.prepareSummary");
    expect(summaries).toHaveLength(1);
    const summary = summaries[0];
    if (summary.kind !== "qhako.prepareSummary") throw new Error("unexpected");
    expect(summary.count).toBe(2);
    expect(summary.points).toBeUndefined();

    const summaryRaw = turnLogs.find(
      (l) => parseLogEvent(l.log)?.kind === "qhako.prepareSummary",
    );
    expect(summaryRaw).toBeDefined();
    if (!summaryRaw) return;
    expect(formatLogText(summaryRaw.log, getLocale("ja"))).toContain(
      "2 回実行",
    );
    expect(formatLogText(summaryRaw.log, getLocale("ja"))).not.toContain(
      "(2, 2)",
    );
    expect(formatLogText(summaryRaw.log, getLocale("en"))).toContain(
      "2 land-clearing commands",
    );
  });

  it("outputs individual logLandSuc entries without summary when logOmit2 = 0", async () => {
    const { hako, id } = await setupSeichiIsland(0);
    const isl = getIsland(hako, id);
    if (!isl) throw new Error("missing island");

    isl.commands[0] = {
      kind: coms.coms.prepare2.id,
      target: id,
      x: 2,
      y: 2,
      arg: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.reclaim2.id,
      target: id,
      x: 3,
      y: 3,
      arg: 0,
    };
    isl.commands[2] = {
      kind: coms.coms.destroy.id,
      target: id,
      x: 4,
      y: 4,
      arg: 0,
    };

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    turnMain(hako, { random: safeRandom });

    const turnLogs = hako.logData
      .getLog()
      .filter((l) => l.turn === hako.islandTurn);
    const events = turnLogs
      .map((l) => parseLogEvent(l.log))
      .filter((e) => e !== null);

    expect(
      events.filter((e) => e.kind === "qhako.prepareSummary"),
    ).toHaveLength(0);
    const landSuc = events.filter((e) => e.kind === "command.landSuccess");
    expect(landSuc).toHaveLength(3);
  });
});

describe("qhako parity: auto-cut forest before ground construction (no pre-cost maxMoney clamp & unified log)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("offsets construction cost near maxMoney without pre-clamping and emits unified auto-cut log across commands/qhakoCommands/underground", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "AutoCutTest");
    const isl = getIsland(hako, id);
    if (!isl) throw new Error("missing island");

    isl.food = 50000;
    isl.weather = 1114;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    // 死滅防止の最小町＋十分な農場（pop <= farm なので資金収入0）
    isl.lands[10][10] = { kind: LandKind.Town, value: 10 };
    isl.lands[10][11] = { kind: LandKind.Farm, value: 100 };
    isl.pop = 10;
    isl.farm = 100;
    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);

    // 1. commands.ts 経路: dbase (qhakoCost=500) を森(lv=40, 売値200)に資金上限で建設
    isl.money = settings.maxMoney;
    isl.lands[2][2] = { kind: LandKind.Forest, value: 40 };
    isl.commands[0] = {
      kind: coms.coms.dbase.id,
      target: id,
      x: 2,
      y: 2,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(isl.lands[2][2].kind).toBe(LandKind.Defence);
    // クランプなしなら 99999 + 200 - 500 = 99699（クランプありだと 99499）
    expect(isl.money).toBe(settings.maxMoney + settings.treeValue * 40 - 500);
    const logs1 = hako.logData
      .getLog()
      .filter((l) => l.turn === hako.islandTurn);
    const autoCutLog1 = logs1.find((l) => {
      const ev = parseLogEvent(l.log);
      return ev?.kind === "command.landSuccess" && ev.labelKey === "autoCut";
    });
    expect(autoCutLog1).toBeDefined();
    if (autoCutLog1) {
      expect(formatLogText(autoCutLog1.log, getLocale("ja"))).toContain(
        "自動伐採",
      );
      expect(formatLogText(autoCutLog1.log, getLocale("en"))).toContain(
        "Auto-Logging",
      );
    }

    // 2. qhakoCommands.ts 経路: warp (cost=1800) を森(lv=100, 売値500)に資金上限で建設
    isl.money = settings.maxMoney;
    isl.lands[3][3] = { kind: LandKind.Forest, value: 100 };
    isl.commands[0] = {
      kind: coms.coms.warp.id,
      target: id,
      x: 3,
      y: 3,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(isl.lands[3][3].kind).toBe(LandKind.Warp);
    // クランプなしなら 99999 + 500 - 1800 = 98699（クランプありだと 98199）
    expect(isl.money).toBe(settings.maxMoney + settings.treeValue * 100 - 1800);
    const logs2 = hako.logData
      .getLog()
      .filter((l) => l.turn === hako.islandTurn);
    const autoCutLog2 = logs2.find((l) => {
      const ev = parseLogEvent(l.log);
      return ev?.kind === "command.landSuccess" && ev.labelKey === "autoCut";
    });
    expect(autoCutLog2).toBeDefined();

    // 3. underground.ts 経路: dokan (cost=1000) を森(lv=100, 売値500)に資金上限で建設
    isl.money = settings.maxMoney;
    isl.lands[4][4] = { kind: LandKind.Forest, value: 100 };
    isl.commands[0] = {
      kind: coms.coms.dokan.id,
      target: id,
      x: 4,
      y: 4,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(isl.lands[4][4].kind).toBe(LandKind.Dokan);
    // クランプなしなら 99999 + 500 - 1000 = 99499（クランプありだと 98999）
    expect(isl.money).toBe(settings.maxMoney + settings.treeValue * 100 - 1000);
    const logs3 = hako.logData
      .getLog()
      .filter((l) => l.turn === hako.islandTurn);
    const autoCutLog3 = logs3.find((l) => {
      const ev = parseLogEvent(l.log);
      return ev?.kind === "command.landSuccess" && ev.labelKey === "autoCut";
    });
    expect(autoCutLog3).toBeDefined();
    if (autoCutLog3) {
      expect(formatLogText(autoCutLog3.log, getLocale("ja"))).toContain(
        "自動伐採",
      );
      expect(formatLogText(autoCutLog3.log, getLocale("en"))).toContain(
        "Auto-Logging",
      );
    }
  });
});

describe("qhako 5.54 parity (w2_07 monster mutation HP upper bound)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  async function setupMissileIslands() {
    applyRuleset("qhako", {
      giveupTurn: 999,
      unProtectionTurns: 0,
      attackRestrictTurn: 0,
    });
    const hako = new Hakojima();
    hako.islandTurn = 50; // 実行時 turn=51 (奇数ターン: いのらゴースト/ジバクレイ非硬化)
    const idA = await mustCreateIsland(hako, "MutAtk");
    const idB = await mustCreateIsland(hako, "MutDef");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    for (const isl of [islA, islB]) {
      isl.money = 100000;
      isl.food = 50000;
      isl.weapon = 500;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1114;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      isl.lands[12][12] = { kind: LandKind.Town, value: 100 };
    }
    islA.lands[1][1] = { kind: LandKind.Base, value: 200 };
    return { hako, idA, idB, islA, islB };
  }

  it("caps Jibakurei(15) mutation HP at BHP + DHP - 1 when random returns max (Perl hako-turn.cgi:2715-2718)", async () => {
    const { hako, idB, islA, islB } = await setupMissileIslands();
    islB.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(5, 1),
    };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };

    turnMain(hako, {
      random: (n) => {
        if (n === 7) return 0; // 直撃
        if (n === 5) return 0; // 1/5 でジバクレイ変異
        return n > 0 ? n - 1 : 0; // 最大乱数
      },
    });

    const jibakurei = islB.lands
      .flat()
      .find(
        (c) => c.kind === LandKind.Monster && monsterSpec(c.value).kind === 15,
      );
    expect(jibakurei).toBeDefined();
    if (jibakurei) {
      const bhp15 = settings.monsterBHP[15] ?? 2;
      const dhp15 = settings.monsterDHP[15] ?? 2;
      expect(monsterSpec(jibakurei.value).hp).toBe(bhp15 + dhp15 - 1);
    }
  });

  it("caps bio-missile mutation Idaten(13) and Rapid(14) HP at BHP + DHP - 1 when random returns max (Perl hako-turn.cgi:2772-2778)", async () => {
    // 1) イダテン(13)
    {
      const { hako, idB, islA, islB } = await setupMissileIslands();
      islB.lands[5][5] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(7, 3), // キングいのら (HP=3, 硬化なし)
      };
      islA.commands[0] = {
        kind: coms.coms.bioMissile.id,
        target: idB,
        x: 5,
        y: 5,
        arg: 1,
      };

      let sawBioTrigger = false;
      let pickedMutKind = false;
      turnMain(hako, {
        random: (n) => {
          if (n === 7) return 0; // 直撃
          if (n === 4) {
            sawBioTrigger = true;
            return 0; // 1/4 でバイオ変異
          }
          if (sawBioTrigger && !pickedMutKind && n === 2) {
            pickedMutKind = true;
            return 0; // イダテン(13)を選択
          }
          return n > 0 ? n - 1 : 0; // 最大乱数
        },
      });

      const idaten = islB.lands
        .flat()
        .find(
          (c) =>
            c.kind === LandKind.Monster && monsterSpec(c.value).kind === 13,
        );
      expect(idaten).toBeDefined();
      if (idaten) {
        const bhp13 = settings.monsterBHP[13] ?? 1;
        const dhp13 = settings.monsterDHP[13] ?? 2;
        expect(monsterSpec(idaten.value).hp).toBe(bhp13 + dhp13 - 1);
      }
    }

    // 2) ラピットいのら(14)
    {
      const { hako, idB, islA, islB } = await setupMissileIslands();
      islB.lands[5][5] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(7, 3), // キングいのら (HP=3, 硬化なし)
      };
      islA.commands[0] = {
        kind: coms.coms.bioMissile.id,
        target: idB,
        x: 5,
        y: 5,
        arg: 1,
      };

      turnMain(hako, {
        random: (n) => {
          if (n === 7) return 0; // 直撃
          if (n === 4) return 0; // 1/4 でバイオ変異
          return n > 0 ? n - 1 : 0; // mutKind=14(n=2->1) および最大乱数
        },
      });

      const rapid = islB.lands
        .flat()
        .find(
          (c) =>
            c.kind === LandKind.Monster && monsterSpec(c.value).kind === 14,
        );
      expect(rapid).toBeDefined();
      if (rapid) {
        const bhp14 = settings.monsterBHP[14] ?? 2;
        const dhp14 = settings.monsterDHP[14] ?? 2;
        expect(monsterSpec(rapid.value).hp).toBe(bhp14 + dhp14 - 1);
      }
    }
  });
});

describe("qhako 5.54 parity (w2_08 refugee boat += tLv launch base check)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  async function runRefugeeLaunchCase(
    launchCell: { kind: number; value: number },
    targetCell: { kind: number; value: number },
  ) {
    applyRuleset("qhako", {
      giveupTurn: 999,
      unProtectionTurns: 0,
      attackRestrictTurn: 0,
    });
    const hako = new Hakojima();
    hako.islandTurn = 50;
    const idA = await mustCreateIsland(hako, "RefAtk");
    const idB = await mustCreateIsland(hako, "RefDef");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    for (const isl of [islA, islB]) {
      isl.money = 100000;
      isl.food = 50000;
      isl.weapon = 500;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1114;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      isl.lands[0][0] = { kind: LandKind.Town, value: 50 };
    }
    islA.lands[1][1] = { ...launchCell };
    if (launchCell.kind === LandKind.Dokan) {
      islA.underground = [
        {
          x: 1,
          y: 1,
          grid: [
            [
              { kind: 0, value: 0 },
              { kind: 7, value: 0 },
              { kind: 3, value: 0 },
            ],
            [
              { kind: 1, value: 0 },
              { kind: 2, value: 0 },
              { kind: 2, value: 0 },
            ],
            [
              { kind: 0, value: 0 },
              { kind: 3, value: 0 },
              { kind: 3, value: 0 },
            ],
          ],
        },
      ];
    }
    islB.lands[5][5] = { ...targetCell };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };

    turnMain(hako, {
      random: (n) => (n === 7 ? 0 : safeRandom(n)),
    });

    const refugeeLogs = hako.logData
      .getLog()
      .filter((l) => l.id === idA && l.log.includes('"missile.refugees"'));
    return { islA, islB, refugeeLogs };
  }

  it("adds refugees on destroyed Town/Slum from Base and Sbase, but not from Dokan (Perl hako-turn.cgi:3093-3101)", async () => {
    // 1) Base -> Town(80) 壊滅: 難民発生 (rawBoat=80 -> boat=40)
    const fromBase = await runRefugeeLaunchCase(
      { kind: LandKind.Base, value: 200 },
      { kind: LandKind.Town, value: 80 },
    );
    expect(fromBase.islB.lands[5][5].kind).toBe(LandKind.Waste);
    expect(fromBase.refugeeLogs.length).toBe(1);
    expect(parseLogEvent(fromBase.refugeeLogs[0].log)).toMatchObject({
      kind: "missile.refugees",
      amount: 40,
    });

    // 2) Sbase -> Town(80) 壊滅: 難民発生 (rawBoat=80 -> boat=40)
    const fromSbase = await runRefugeeLaunchCase(
      { kind: LandKind.Sbase, value: 200 },
      { kind: LandKind.Town, value: 80 },
    );
    expect(fromSbase.islB.lands[5][5].kind).toBe(LandKind.Waste);
    expect(fromSbase.refugeeLogs.length).toBe(1);
    expect(parseLogEvent(fromSbase.refugeeLogs[0].log)).toMatchObject({
      kind: "missile.refugees",
      amount: 40,
    });

    // 3) Dokan -> Town(80) 壊滅: 難民発生なし
    const fromDokanTown = await runRefugeeLaunchCase(
      { kind: LandKind.Dokan, value: 1 },
      { kind: LandKind.Town, value: 80 },
    );
    expect(fromDokanTown.islB.lands[5][5].kind).toBe(LandKind.Waste);
    expect(fromDokanTown.refugeeLogs.length).toBe(0);

    // 4) Dokan -> Slum(80) 壊滅: 難民発生なし
    const fromDokanSlum = await runRefugeeLaunchCase(
      { kind: LandKind.Dokan, value: 1 },
      { kind: LandKind.Slum, value: 80 },
    );
    expect(fromDokanSlum.islB.lands[5][5].kind).toBe(LandKind.Waste);
    expect(fromDokanSlum.refugeeLogs.length).toBe(0);
  });
});

describe("qhako 5.54 parity (sendMonster delayed arrival log & Bigcity spawn without Town)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("logs command.sendMonsterArrive for arg=0..3 and spawns monsters on Bigcity-only islands (and submarine city for arg=3) without vanishing (Perl hako-turn.cgi:4563-4573, 5987-6089)", async () => {
    const cases: Array<{
      arg: number;
      expectedKind: number;
      needsSubCity?: boolean;
    }> = [
      { arg: 0, expectedKind: 0 },
      { arg: 1, expectedKind: 11 },
      { arg: 2, expectedKind: 22 },
      { arg: 3, expectedKind: 25, needsSubCity: true },
    ];

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);

    for (const tc of cases) {
      applyRuleset("qhako", {
        giveupTurn: 999,
        attackRestrictTurn: 0,
        unProtectionTurns: 0,
        sendMonsterDelayTurns: 1,
        disMonster: 0,
      });
      const hako = new Hakojima();
      const idA = await mustCreateIsland(hako, `SendAtk${tc.arg}`);
      const idB = await mustCreateIsland(hako, `SendDef${tc.arg}`);
      const islA = getIsland(hako, idA);
      const islB = getIsland(hako, idB);
      if (!islA || !islB) throw new Error("missing islands");

      for (const isl of [islA, islB]) {
        isl.money = 50000;
        isl.food = 50000;
        isl.weapon = 500;
        isl.turnsu = 100;
        isl.evil = 100;
        isl.weather = 1114;
        for (let x = 0; x < settings.islandSize; x++) {
          for (let y = 0; y < settings.islandSize; y++) {
            isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
          }
        }
      }
      islA.lands[1][1] = { kind: LandKind.Town, value: 100 };
      // 対象島は通常 Town を一切持たず Bigcity（大都市）のみを配置
      islB.lands[5][5] = { kind: LandKind.Bigcity, value: 250 };
      if (tc.needsSubCity) {
        // 海底メカいのら (arg=3, kind=25) は海底都市 (Oil lv>=35) に出現
        islB.lands[6][6] = { kind: LandKind.Oil, value: 40 };
      }

      islA.commands[0] = {
        kind: coms.coms.sendmonster.id,
        target: idB,
        x: 0,
        y: 0,
        arg: tc.arg,
      };
      // 1ターン目: 派遣コマンド実行 -> 遅延キュー投入
      turnMain(hako, { random: safeRandom });
      expect(
        hako.delayedCommands.some(
          (c) => c.kind === coms.coms.sendmonster.id && c.arg === tc.arg,
        ),
      ).toBe(true);

      // 2ターン目: 遅延到着 -> 到着ログ出力 + 災害フェーズで怪獣出現
      turnMain(hako, { random: safeRandom });

      const arriveLogs = hako.logData
        .getLog()
        .filter((entry) => entry.log.includes('"command.sendMonsterArrive"'));
      expect(arriveLogs.length).toBeGreaterThanOrEqual(1);
      const arriveRaw = arriveLogs[0].log;
      expect(formatLogText(arriveRaw, ja)).toContain("が、送り込んだ怪獣が");
      expect(formatLogText(arriveRaw, ja)).toContain("に到着した模様！！");
      expect(formatLogText(arriveRaw, en)).toContain("appears to have arrived");

      const spawned = islB.lands.some((col) =>
        col.some(
          (c) =>
            c.kind === LandKind.Monster &&
            monsterSpec(c.value).kind === tc.expectedKind,
        ),
      );
      expect(spawned).toBe(true);
    }
  });
});

describe("qhako 5.54 parity (onsen dig & derived build/sell logs, w2_04, w2_05)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("logs command.onsenFound / command.onsenNotFound and command.searchResult in Perl format (w2_04)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "OnsenTest");
    const isl = mustGetIsland(hako, id);
    const ja = getLocale("ja");
    const en = getLocale("en");
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    isl.lands[10][10] = { kind: LandKind.Town, value: 50 };
    isl.lands[10][9] = { kind: LandKind.Farm, value: 50 };
    isl.pop = 50;
    isl.food = 10000;
    isl.money = 50000;
    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);

    // 1. 温泉掘削失敗 (random(100)=99 >= p=1)
    isl.commands[0] = {
      kind: coms.coms.destroy.id,
      target: id,
      x: 2,
      y: 2,
      arg: 1,
    };
    turnMain(hako, { random: safeRandom });
    expect(isl.lands[2][2]).toEqual({ kind: LandKind.Waste, value: 1 });
    const onsenFail = hako.logData
      .getLog()
      .find(
        (l) =>
          l.turn === hako.islandTurn &&
          parseLogEvent(l.log)?.kind === "command.onsenNotFound",
      );
    expect(onsenFail).toBeDefined();
    if (onsenFail) {
      expect(formatLogText(onsenFail.log, ja)).toContain(
        "温泉は見つからず荒地になりました。",
      );
      expect(formatLogText(onsenFail.log, en)).toContain(
        "found no hot spring and turned the area into wasteland.",
      );
    }

    // 2. 温泉掘削成功 (random(100)=0 < p=1)
    isl.commands[0] = {
      kind: coms.coms.destroy.id,
      target: id,
      x: 3,
      y: 3,
      arg: 1,
    };
    turnMain(hako, {
      random: (n) => (n === 100 ? 0 : safeRandom(n)),
    });
    expect(isl.lands[3][3].kind).toBe(LandKind.Waste);
    expect(isl.lands[3][3].value).toBeGreaterThanOrEqual(20);
    const onsenFound = hako.logData
      .getLog()
      .find(
        (l) =>
          l.turn === hako.islandTurn &&
          parseLogEvent(l.log)?.kind === "command.onsenFound",
      );
    expect(onsenFound).toBeDefined();
    if (onsenFound) {
      expect(formatLogText(onsenFound.log, ja)).toContain(
        "温泉が掘り当てられました。",
      );
      expect(formatLogText(onsenFound.log, en)).toContain(
        "struck a hot spring!",
      );
    }

    // 3. 地質調査失敗 -> command.searchResult(none) (油田ログにならない)
    isl.commands[0] = {
      kind: coms.coms.search.id,
      target: id,
      x: 4,
      y: 4,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 1000 ? 500 : safeRandom(n)) });
    const searchNone = hako.logData.getLog().find((l) => {
      const ev = parseLogEvent(l.log);
      return (
        l.turn === hako.islandTurn &&
        ev?.kind === "command.searchResult" &&
        ev.outcome === "none"
      );
    });
    expect(searchNone).toBeDefined();
    if (searchNone) {
      expect(formatLogText(searchNone.log, ja)).toContain(
        "何も見つからず荒地になりました。",
      );
      expect(formatLogText(searchNone.log, en)).toContain(
        "found nothing and turned the area into wasteland.",
      );
    }
  });

  it("logs Perl-parity derived construction/sell/port-cancel messages (fujiBuild, aquaculture, sellFish, port no-sea, warpDest, underseaFireStation, rocketPad, underseaDeathtrap) (w2_05)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "DerivedLog");
    const isl = mustGetIsland(hako, id);
    const ja = getLocale("ja");
    const en = getLocale("en");
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    isl.lands[10][10] = { kind: LandKind.Town, value: 150 };
    isl.lands[10][9] = { kind: LandKind.Farm, value: 50 };
    isl.lands[9][10] = { kind: LandKind.Factory, value: 100 };
    isl.lands[10][11] = { kind: LandKind.Forest, value: 10 };
    isl.pop = 150;
    isl.food = 50000;
    isl.money = 90000;
    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);

    // 1. 富士山造成 (周囲に山2つ・海0の平地へ埋め立て)
    isl.lands[5][4] = { kind: LandKind.Mountain, value: 0 };
    isl.lands[6][5] = { kind: LandKind.Mountain, value: 0 };
    isl.commands[0] = {
      kind: coms.coms.reclaim.id,
      target: id,
      x: 5,
      y: 5,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    const fujiLog = hako.logData.getLog().find((l) => {
      const ev = parseLogEvent(l.log);
      return (
        l.turn === hako.islandTurn &&
        ev?.kind === "command.landSuccess" &&
        ev.labelKey === "fujiBuild"
      );
    });
    expect(fujiLog).toBeDefined();
    if (fujiLog) {
      expect(formatLogText(fujiLog.log, ja)).toContain(
        "富士山造成が行われました。突如として周囲の地盤が隆起し富士山になりました。",
      );
      expect(formatLogText(fujiLog.log, en)).toContain("Mt. Fuji Construction");
    }

    // 2. 養殖場整備 (浅瀬への植林) & 3. 魚売却 (養殖場への伐採)
    isl.lands[1][1] = { kind: LandKind.Sea, value: 1 };
    isl.commands[0] = {
      kind: coms.coms.plant.id,
      target: id,
      x: 1,
      y: 1,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    const aquaLog = hako.logData.getLog().find((l) => {
      const ev = parseLogEvent(l.log);
      return (
        l.turn === hako.islandTurn &&
        ev?.kind === "command.landSuccess" &&
        ev.labelKey === "aquaculture"
      );
    });
    expect(aquaLog).toBeDefined();
    if (aquaLog) {
      expect(formatLogText(aquaLog.log, ja)).toContain("養殖場整備");
      expect(formatLogText(aquaLog.log, en)).toContain("Aquaculture Setup");
    }

    isl.lands[1][1] = { kind: LandKind.Sea, value: 20 };
    isl.commands[0] = {
      kind: coms.coms.selltree.id,
      target: id,
      x: 1,
      y: 1,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    const fishSellLog = hako.logData.getLog().find((l) => {
      const ev = parseLogEvent(l.log);
      return (
        l.turn === hako.islandTurn &&
        ev?.kind === "command.landSuccess" &&
        ev.labelKey === "sellFish"
      );
    });
    expect(fishSellLog).toBeDefined();
    if (fishSellLog) {
      expect(formatLogText(fishSellLog.log, ja)).toContain("魚売却");
      expect(formatLogText(fishSellLog.log, en)).toContain("Fish Sale");
    }

    // 4. 港建設で周囲に海がない場合 -> command.cancel.noLandAround (requiredTerrain="sea")
    isl.commands[0] = {
      kind: coms.coms.port.id,
      target: id,
      x: 8,
      y: 8,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    const portCancelLog = hako.logData.getLog().find((l) => {
      const ev = parseLogEvent(l.log);
      return (
        l.turn === hako.islandTurn &&
        ev?.kind === "command.cancel.noLandAround" &&
        ev.requiredTerrain === "sea"
      );
    });
    expect(portCancelLog).toBeDefined();
    if (portCancelLog) {
      expect(formatLogText(portCancelLog.log, ja)).toContain(
        "周辺に海がなかったため中止されました。",
      );
      expect(formatLogText(portCancelLog.log, en)).toContain(
        "there was no sea around",
      );
    }

    // 5. 転移先装置建設 (warp arg!=0)
    isl.commands[0] = {
      kind: coms.coms.warp.id,
      target: id,
      x: 8,
      y: 8,
      arg: 1,
    };
    turnMain(hako, { random: safeRandom });
    const warpDestLog = hako.logData.getLog().find((l) => {
      const ev = parseLogEvent(l.log);
      return (
        l.turn === hako.islandTurn &&
        ev?.kind === "command.landSuccess" &&
        ev.labelKey === "warpDest"
      );
    });
    expect(warpDestLog).toBeDefined();
    if (warpDestLog) {
      expect(formatLogText(warpDestLog.log, ja)).toContain("転移先装置建設");
      expect(formatLogText(warpDestLog.log, en)).toContain(
        "Warp Receiver Construction",
      );
    }

    // 6. 海底消防署建設 (深海へ消防署建設)
    isl.lands[0][0] = { kind: LandKind.Sea, value: 0 };
    isl.commands[0] = {
      kind: coms.coms.fireStation.id,
      target: id,
      x: 0,
      y: 0,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    const underseaFireLog = hako.logData.getLog().find((l) => {
      const ev = parseLogEvent(l.log);
      return (
        l.turn === hako.islandTurn &&
        ev?.kind === "command.landSuccess" &&
        ev.labelKey === "underseaFireStation"
      );
    });
    expect(underseaFireLog).toBeDefined();
    if (underseaFireLog) {
      expect(formatLogText(underseaFireLog.log, ja)).toContain(
        "海底消防署建設",
      );
      expect(formatLogText(underseaFireLog.log, en)).toContain(
        "Undersea Fire Station Construction",
      );
    }

    // 7. ロケット台建設 (ミサイル基地上へ記念碑建造)
    isl.lands[2][2] = { kind: LandKind.Base, value: 0 };
    isl.commands[0] = {
      kind: coms.coms.monument.id,
      target: id,
      x: 2,
      y: 2,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    const rocketPadLog = hako.logData.getLog().find((l) => {
      const ev = parseLogEvent(l.log);
      return (
        l.turn === hako.islandTurn &&
        ev?.kind === "command.landSuccess" &&
        ev.labelKey === "rocketPad"
      );
    });
    expect(rocketPadLog).toBeDefined();
    if (rocketPadLog) {
      expect(formatLogText(rocketPadLog.log, ja)).toContain("ロケット台建設");
      expect(formatLogText(rocketPadLog.log, en)).toContain(
        "Rocket Pad Construction",
      );
    }

    // 8. 海底デストラップ建設 (深海へデストラップ建設)
    isl.lands[0][1] = { kind: LandKind.Sea, value: 0 };
    isl.commands[0] = {
      kind: coms.coms.deathtrap.id,
      target: id,
      x: 0,
      y: 1,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    const underseaDtLog = hako.logData.getLog().find((l) => {
      const ev = parseLogEvent(l.log);
      return (
        l.turn === hako.islandTurn &&
        ev?.kind === "command.landSuccess" &&
        ev.labelKey === "underseaDeathtrap"
      );
    });
    expect(underseaDtLog).toBeDefined();
    if (underseaDtLog) {
      expect(formatLogText(underseaDtLog.log, ja)).toContain(
        "海底デストラップ建設",
      );
      expect(formatLogText(underseaDtLog.log, en)).toContain(
        "Undersea Deathtrap Construction",
      );
    }
  });
});

describe("qhako 5.54 parity (w5_07: simpleBuilds flower lazy random)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("consumes ctx.random(13) only when building flower on buildable ground, not on other simpleBuilds or failed flower builds", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "LazyRand");
    const isl = mustGetIsland(hako, id);
    isl.money = 50000;
    isl.lands[2][2] = { kind: LandKind.Plains, value: 0 };
    isl.lands[2][3] = { kind: LandKind.Plains, value: 0 };
    isl.lands[2][4] = { kind: LandKind.Plains, value: 0 };
    isl.lands[2][5] = { kind: LandKind.Plains, value: 0 };
    isl.lands[2][6] = { kind: LandKind.Plains, value: 0 };
    isl.lands[2][7] = { kind: LandKind.Plains, value: 0 };
    isl.lands[3][2] = { kind: LandKind.Sea, value: 0 };
    isl.lands[3][3] = { kind: LandKind.Plains, value: 0 };

    const randomSpy = vi.fn((n: number) => Math.min(5, Math.max(0, n - 1)));
    const ctx: TurnContext = {
      hako,
      turn: 1,
      logData: hako.logData,
      islandMemo: { [id]: createIslandMemo() },
      getIsland: (islandId) => getIsland(hako, islandId),
      random: randomSpy,
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };

    // flower 以外の簡易建設では ctx.random を一切消費しない
    const nonFlowerBuilds = [
      { kind: coms.coms.tower.id, x: 2, y: 2 },
      { kind: coms.coms.seisei.id, x: 2, y: 3 },
      { kind: coms.coms.windmill.id, x: 2, y: 4 },
      { kind: coms.coms.police.id, x: 2, y: 5 },
      { kind: coms.coms.hospital.id, x: 2, y: 6 },
      { kind: coms.coms.trump.id, x: 2, y: 7 },
    ];
    for (const cmd of nonFlowerBuilds) {
      const res = executeQhakoCommand(
        ctx,
        isl,
        { kind: cmd.kind, target: id, x: cmd.x, y: cmd.y, arg: 0 },
        10,
      );
      expect(res).toBe(1);
    }
    expect(randomSpy).not.toHaveBeenCalled();

    // flower でも不適地形（海）への建設失敗時は ctx.random を消費しない
    const failRes = executeQhakoCommand(
      ctx,
      isl,
      { kind: coms.coms.flower.id, target: id, x: 3, y: 2, arg: 0 },
      10,
    );
    expect(failRes).toBe(0);
    expect(randomSpy).not.toHaveBeenCalled();

    // flower を建設可能地形に建てるときのみ ctx.random(13) が 1 回呼ばれる
    const flowerRes = executeQhakoCommand(
      ctx,
      isl,
      { kind: coms.coms.flower.id, target: id, x: 3, y: 3, arg: 0 },
      10,
    );
    expect(flowerRes).toBe(1);
    expect(randomSpy).toHaveBeenCalledTimes(1);
    expect(randomSpy).toHaveBeenCalledWith(13);
    expect(isl.lands[3][3]).toEqual({ kind: LandKind.Flower, value: 6 });
  });
});

describe("qhako 5.54 parity (w5_07: deathtrap / myhome logLandFail on invalid terrain)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("logs command.cancel.landFail when deathtrap or myhome targets invalid terrain, while keeping silent abort for duplicate myhome on valid terrain", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "LandFailTest");
    const isl = mustGetIsland(hako, id);
    isl.money = 50000;
    isl.lands[2][2] = { kind: LandKind.Mountain, value: 0 };
    isl.lands[2][3] = { kind: LandKind.Sea, value: 1 }; // 浅瀬 (deathtrap 不適)
    isl.lands[3][2] = { kind: LandKind.Sea, value: 0 }; // 海 (myhome 不適)
    isl.lands[3][3] = { kind: LandKind.Myhome, value: 0 }; // 既存マイホーム
    isl.lands[3][4] = { kind: LandKind.Plains, value: 0 }; // 2軒目マイホーム候補（平地）

    const ctx: TurnContext = {
      hako,
      turn: 10,
      logData: hako.logData,
      islandMemo: { [id]: createIslandMemo() },
      getIsland: (islandId) => getIsland(hako, islandId),
      random: (n) => (n > 0 ? n - 1 : 0),
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };

    // 1) deathtrap on Mountain -> logLandFail & return 0
    expect(
      executeQhakoCommand(
        ctx,
        isl,
        { kind: coms.coms.deathtrap.id, target: id, x: 2, y: 2, arg: 0 },
        100,
      ),
    ).toBe(0);
    // 2) deathtrap on Shoal (Sea lv=1) -> logLandFail & return 0
    expect(
      executeQhakoCommand(
        ctx,
        isl,
        { kind: coms.coms.deathtrap.id, target: id, x: 2, y: 3, arg: 0 },
        100,
      ),
    ).toBe(0);
    // 3) myhome on Sea (even when island already has myhome) -> logLandFail & return 0 (Perl L1222-1244)
    expect(
      executeQhakoCommand(
        ctx,
        isl,
        { kind: coms.coms.myhome.id, target: id, x: 3, y: 2, arg: 0 },
        100,
      ),
    ).toBe(0);

    const landFailLogs = hako.logData
      .getLog()
      .filter((entry) => entry.log.includes('"command.cancel.landFail"'));
    expect(landFailLogs).toHaveLength(3);
    expect(
      landFailLogs.some(
        (e) =>
          e.log.includes(`"comId":${coms.coms.deathtrap.id}`) &&
          e.log.includes('"point":[2,2]'),
      ),
    ).toBe(true);
    expect(
      landFailLogs.some(
        (e) =>
          e.log.includes(`"comId":${coms.coms.deathtrap.id}`) &&
          e.log.includes('"point":[2,3]'),
      ),
    ).toBe(true);
    expect(
      landFailLogs.some(
        (e) =>
          e.log.includes(`"comId":${coms.coms.myhome.id}`) &&
          e.log.includes('"point":[3,2]'),
      ),
    ).toBe(true);

    // 4) myhome on Plains when island already has myhome -> silent return 0 (no additional landFail, Perl L1551-1554)
    expect(
      executeQhakoCommand(
        ctx,
        isl,
        { kind: coms.coms.myhome.id, target: id, x: 3, y: 4, arg: 0 },
        100,
      ),
    ).toBe(0);
    const landFailLogsAfter = hako.logData
      .getLog()
      .filter((entry) => entry.log.includes('"command.cancel.landFail"'));
    expect(landFailLogsAfter).toHaveLength(3);
  });
});

describe("qhako 5.54 parity (monument arg=3 pre-check threshold 9999)", () => {
  it("cancels monument arg=3 with noMoney at 9998 and succeeds with 2500 cost deduction at 9999 (Perl hako-turn.cgi:945-950, 1497-1499)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "MonThresh");
    const isl = mustGetIsland(hako, id);
    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    isl.lands[1][1] = { kind: LandKind.Town, value: 100 };
    isl.lands[2][2] = { kind: LandKind.Plains, value: 0 };
    isl.food = 10000;
    isl.weather = 1114;

    // 資金 9998: 事前チェック閾値 9999 未満のため資金不足で中止
    isl.money = 9998;
    isl.commands[0] = {
      kind: coms.coms.monument.id,
      target: id,
      x: 2,
      y: 2,
      arg: 3,
    };
    turnMain(hako, { random: safeRandom });
    expect(isl.lands[2][2]).toEqual({ kind: LandKind.Plains, value: 0 });
    const noMoneyLogs = hako.logData
      .getLog()
      .filter(
        (entry) =>
          entry.log.includes('"command.cancel.noMoney"') &&
          entry.log.includes(`"comId":${coms.coms.monument.id}`),
      );
    expect(noMoneyLogs.length).toBe(1);

    // 資金 9999: 事前チェックを通過し、廉価記念碑 (lv=3) 建造 & 実消費は 2500 億
    isl.money = 9999;
    isl.commands[0] = {
      kind: coms.coms.monument.id,
      target: id,
      x: 2,
      y: 2,
      arg: 3,
    };
    turnMain(hako, { random: safeRandom });
    expect(isl.lands[2][2]).toEqual({ kind: LandKind.Monument, value: 3 });
    // 町の収入等が加算されるため 9999 - 2500 = 7499 付近（9999 消費なら 0 付近）になることを検証
    expect(isl.money).toBeGreaterThanOrEqual(7499);
    expect(isl.money).toBeLessThan(9999);
  });
});

describe("qhako 5.54 parity (missile inner loop strict cost check >)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("fires according to Perl strict > check on remaining money/weapon in inner loop (Perl hako-turn.cgi:2302)", async () => {
    applyRuleset("qhako");
    const unitCost = coms.coms.missileNM.cost; // 20
    const cases = [
      { initialMoney: unitCost, expectedFired: 0, expectedMoney: unitCost },
      { initialMoney: unitCost + 1, expectedFired: 1, expectedMoney: 1 },
      {
        initialMoney: unitCost * 2,
        expectedFired: 1,
        expectedMoney: unitCost,
      },
      { initialMoney: unitCost * 2 + 1, expectedFired: 2, expectedMoney: 1 },
    ];

    const noDisasterRandom = (n: number) =>
      n === 7 || n === 19 ? 0 : safeRandom(n);

    for (const tc of cases) {
      const hako = new Hakojima();
      const idA = await mustCreateIsland(hako, "MslBoundA");
      const idB = await mustCreateIsland(hako, "MslBoundB");
      const islA = getIsland(hako, idA);
      const islB = getIsland(hako, idB);
      if (!islA || !islB) throw new Error("island missing");
      hako.islandTurn = 50;

      for (const isl of [islA, islB]) {
        isl.food = 10000;
        isl.weapon = 10;
        isl.turnsu = 100;
        isl.evil = 100;
        isl.weather = 1114;
        for (let x = 0; x < settings.islandSize; x++) {
          for (let y = 0; y < settings.islandSize; y++) {
            isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
          }
        }
      }
      // 経験値200 -> Lv5 ミサイル基地 (最大5発/基地)
      islA.lands[0][0] = { kind: LandKind.Town, value: 1 };
      islA.lands[2][2] = { kind: LandKind.Base, value: 200 };
      islA.money = tc.initialMoney;
      islB.lands[0][0] = { kind: LandKind.Town, value: 100 };
      islB.lands[5][5] = { kind: LandKind.Plains, value: 0 };

      islA.commands[0] = {
        kind: coms.coms.missileNM.id,
        target: idB,
        x: 5,
        y: 5,
        arg: 5,
      };
      islA.commands[1] = {
        kind: coms.coms.donothing.id,
        target: 0,
        x: 0,
        y: 0,
        arg: 0,
      };

      turnMain(hako, { random: noDisasterRandom });

      expect(islA.missileA).toBe(tc.expectedFired);
      expect(islA.money).toBe(tc.expectedMoney);
    }

    // 戦争モード時の兵器消費 (unitCost = floor(20/10) = 2, コマンド開始時 weaponReq = 1)
    settings.gameMode = "war";
    const warUnitCost = Math.floor(unitCost / 10);
    const warCases = [
      {
        initialWeapon: 1 + warUnitCost,
        expectedFired: 0,
        expectedWeapon: warUnitCost,
      },
      {
        initialWeapon: 1 + warUnitCost + 1,
        expectedFired: 1,
        expectedWeapon: 1,
      },
    ];

    for (const tc of warCases) {
      const hako = new Hakojima();
      const idA = await mustCreateIsland(hako, "WarMslA");
      const idB = await mustCreateIsland(hako, "WarMslB");
      const islA = getIsland(hako, idA);
      const islB = getIsland(hako, idB);
      if (!islA || !islB) throw new Error("island missing");
      hako.islandTurn = 50;

      for (const isl of [islA, islB]) {
        isl.money = 10000;
        isl.food = 10000;
        isl.turnsu = 100;
        isl.evil = 100;
        isl.weather = 1114;
        for (let x = 0; x < settings.islandSize; x++) {
          for (let y = 0; y < settings.islandSize; y++) {
            isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
          }
        }
      }
      islA.lands[0][0] = { kind: LandKind.Town, value: 1 };
      islA.lands[2][2] = { kind: LandKind.Base, value: 200 };
      islA.weapon = tc.initialWeapon;
      islB.lands[0][0] = { kind: LandKind.Town, value: 100 };
      islB.lands[5][5] = { kind: LandKind.Plains, value: 0 };

      islA.commands[0] = {
        kind: coms.coms.missileNM.id,
        target: idB,
        x: 5,
        y: 5,
        arg: 5,
      };
      islA.commands[1] = {
        kind: coms.coms.donothing.id,
        target: 0,
        x: 0,
        y: 0,
        arg: 0,
      };

      turnMain(hako, { random: noDisasterRandom });

      expect(islA.missileA).toBe(tc.expectedFired);
      expect(islA.weapon).toBe(tc.expectedWeapon);
    }
  });
});

describe("qhako 5.54 parity (w2_06 renzoku cNo indexing)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("連続発射(renzoku)がコマンド0固定ではなくcNo位置の次コマンドを参照・消費する (w2_06)", async () => {
    applyRuleset("qhako", {
      attackRestrictTurn: 0,
      unProtectionTurns: 0,
      giveupTurn: 999,
    });
    const hako = new Hakojima();
    hako.islandTurn = 100;
    const idA = await mustCreateIsland(hako, "RenzokuA");
    const idB = await mustCreateIsland(hako, "RenzokuB");
    const islA = hako.islands.find((i) => i.id === idA);
    const islB = hako.islands.find((i) => i.id === idB);
    if (!islA || !islB) throw new Error("missing island");
    islA.startTurn = 0;
    islB.startTurn = 0;

    for (const isl of [islA, islB]) {
      isl.money = 50000;
      isl.food = 50000;
      isl.weapon = 500;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1114;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
    }

    // 攻撃島: 天候悪化 (today=4 > 1) + 天候中止戻し (512) + ロケット台(lv=12) + Lv5基地(exp=200)
    islA.weather = 4444;
    islA.orderFlags = 512;
    islA.lands[2][2] = { kind: LandKind.Monument, value: 12 };
    islA.lands[3][3] = { kind: LandKind.Base, value: 200 };
    islA.lands[1][1] = { kind: LandKind.Town, value: 100 };

    // 対象島: 存続用の町と着弾目標2地点 (5,5), (9,9) にそれぞれ平地を配置
    islB.lands[1][1] = { kind: LandKind.Town, value: 100 };
    islB.lands[5][5] = { kind: LandKind.Plains, value: 0 };
    islB.lands[9][9] = { kind: LandKind.Plains, value: 0 };

    // commands[0]: ロケット打ち上げ (天候不順で commands[0] に戻され、cNo=1 へスキップ)
    // commands[1]: PPミサイル(arg=1) -> (5,5)
    // commands[2]: PPミサイル(arg=1) -> (9,9) (連続発射で cNo=1 から参照・消費されるべき)
    // commands[3]: 防衛施設建設 (連続発射対象外かつミサイル後の同ターン継続対象外なので消費されずに残るべき)
    islA.commands[0] = {
      kind: coms.coms.monument.id,
      target: idA,
      x: 2,
      y: 2,
      arg: 0,
    };
    islA.commands[1] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    islA.commands[2] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 9,
      y: 9,
      arg: 1,
    };
    islA.commands[3] = {
      kind: coms.coms.dbase.id,
      target: idA,
      x: 4,
      y: 4,
      arg: 0,
    };

    // 誤差0で狙った地点に命中させ、災害等は起こらない乱数
    const hitExactRandom = (n: number) => (n === 7 || n === 19 ? 0 : n - 1);
    turnMain(hako, { random: hitExactRandom });

    // 両方の PP ミサイルが連続発射され2発命中している
    expect(islA.missileA).toBe(2);
    expect(islB.lands[5][5].kind).toBe(LandKind.Waste);
    expect(islB.lands[9][9].kind).toBe(LandKind.Waste);

    // commands[0] のロケット打ち上げは壊されず残り、commands[1] には元の commands[3] (防衛施設建設) が詰まる
    expect(islA.commands[0].kind).toBe(coms.coms.monument.id);
    expect(islA.commands[1].kind).toBe(coms.coms.dbase.id);
  });

  it("cNo > 0 のとき commands[0] にミサイルがあっても cNo 位置の非ミサイルを見て連続発射しない (w2_06)", async () => {
    applyRuleset("qhako", {
      attackRestrictTurn: 0,
      unProtectionTurns: 0,
      giveupTurn: 999,
    });
    const { executeQhakoMissileUnified } = await import(
      "../../../src/core/turn/missile"
    );
    const hako = new Hakojima();
    hako.islandTurn = 100;
    const idA = await mustCreateIsland(hako, "RenzokuGuardA");
    const idB = await mustCreateIsland(hako, "RenzokuGuardB");
    const islA = hako.islands.find((i) => i.id === idA);
    const islB = hako.islands.find((i) => i.id === idB);
    if (!islA || !islB) throw new Error("missing island");
    islA.startTurn = 0;
    islB.startTurn = 0;

    for (const isl of [islA, islB]) {
      isl.money = 50000;
      isl.food = 50000;
      isl.weapon = 500;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1114;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
    }
    islA.lands[3][3] = { kind: LandKind.Base, value: 200 };
    islB.lands[5][5] = { kind: LandKind.Plains, value: 0 };
    islB.lands[9][9] = { kind: LandKind.Plains, value: 0 };

    // commands[0] は別用途の PP、cNo=1 の次コマンドは整地（非ミサイル）
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 9,
      y: 9,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.prepare.id,
      target: idA,
      x: 4,
      y: 4,
      arg: 0,
    };

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }
    const ctx = {
      turn: hako.islandTurn,
      islands: hako.islands,
      getIsland: (id: number) => hako.islands.find((i) => i.id === id),
      random: (n: number) => (n === 7 || n === 19 ? 0 : n - 1),
      logData: hako.logData,
      logEvent: () => {},
      islandMemo: {
        [idA]: {
          afMissile: 0,
          bigmissile: 0,
          prepare2: 0,
          weatherAbortRemaining: 3,
        },
        [idB]: {
          afMissile: 0,
          bigmissile: 0,
          prepare2: 0,
          weatherAbortRemaining: 3,
        },
      },
      warMode: false,
    } as unknown as Parameters<typeof executeQhakoMissileUnified>[0];

    executeQhakoMissileUnified(
      ctx,
      islA,
      coms.coms.missilePP.id,
      idB,
      5,
      5,
      1,
      coms.coms.missilePP.cost,
      rpx,
      rpy,
      1,
    );

    // cNo=1 の次コマンド(prepare)を見るため連続発射は発動せず1発のみ、commands[0] も未消費
    expect(islA.missileA).toBe(1);
    expect(islB.lands[5][5].kind).toBe(LandKind.Waste);
    expect(islB.lands[9][9].kind).toBe(LandKind.Plains);
    expect(islA.commands[0].kind).toBe(coms.coms.missilePP.id);
    expect(islA.commands[1].kind).toBe(coms.coms.prepare.id);
  });
});

describe("qhako 5.54 parity (w2_06 missile terrain replacement preserves nation)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("巨大地形降格・埋立弾(RM/SRM)・LD山着弾・純金の碑化の地形置換時に既存nationを保持する (w2_06)", async () => {
    applyRuleset("qhako", {
      attackRestrictTurn: 0,
      unProtectionTurns: 0,
      giveupTurn: 999,
    });
    const { executeQhakoMissileUnified } = await import(
      "../../../src/core/turn/missile"
    );
    const hako = new Hakojima();
    hako.islandTurn = 100;
    const idA = await mustCreateIsland(hako, "NationAttacker");
    const idB = await mustCreateIsland(hako, "NationTarget");
    const islA = hako.islands.find((i) => i.id === idA);
    const islB = hako.islands.find((i) => i.id === idB);
    if (!islA || !islB) throw new Error("missing island");

    for (const isl of [islA, islB]) {
      isl.startTurn = 0;
      isl.money = 100000;
      isl.food = 100000;
      isl.weapon = 1000;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1114;
      isl.area = 10;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
    }
    islA.lands[1][1] = { kind: LandKind.Base, value: 200 };
    islA.lands[1][2] = { kind: LandKind.Town, value: 100 };
    islB.lands[1][2] = { kind: LandKind.Town, value: 100 };

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }
    const makeCtx = () =>
      ({
        turn: hako.islandTurn,
        islands: hako.islands,
        getIsland: (id: number) => hako.islands.find((i) => i.id === id),
        random: (n: number) => (n === 7 || n === 19 || n === 4 ? 0 : n - 1),
        logData: hako.logData,
        logEvent: () => {},
        islandMemo: {
          [idA]: {
            afMissile: 0,
            bigmissile: 0,
            prepare2: 0,
            weatherAbortRemaining: 3,
          },
          [idB]: {
            afMissile: 0,
            bigmissile: 0,
            prepare2: 0,
            weatherAbortRemaining: 3,
          },
        },
        warMode: false,
      }) as unknown as Parameters<typeof executeQhakoMissileUnified>[0];

    // 1) 巨大地形4種への通常PPミサイル着弾 -> 通常施設降格時に既存 nation を保持
    const giantCases = [
      {
        x: 4,
        y: 4,
        src: LandKind.Megacity,
        dst: LandKind.Town,
        dstVal: 190,
        nation: 7,
      },
      {
        x: 4,
        y: 6,
        src: LandKind.MegaFarm,
        dst: LandKind.Farm,
        dstVal: 50,
        nation: 8,
      },
      {
        x: 6,
        y: 4,
        src: LandKind.MegaFact,
        dst: LandKind.Factory,
        dstVal: 90,
        nation: 9,
      },
      {
        x: 6,
        y: 6,
        src: LandKind.Megatower,
        dst: LandKind.Tower,
        dstVal: 190,
        nation: 10,
      },
    ];
    for (const tc of giantCases) {
      islB.lands[tc.x][tc.y] = { kind: tc.src, value: 1, nation: tc.nation };
      executeQhakoMissileUnified(
        makeCtx(),
        islA,
        coms.coms.missilePP.id,
        idB,
        tc.x,
        tc.y,
        1,
        coms.coms.missilePP.cost,
        rpx,
        rpy,
      );
      expect(islB.lands[tc.x][tc.y]).toEqual({
        kind: tc.dst,
        value: tc.dstVal,
        nation: tc.nation,
      });
    }

    // 2) 埋立弾 (RM): 海(lv=0, nation=11) -> 浅瀬(lv=1, nation=11) -> 荒地(lv=1, nation=11)
    islB.lands[8][4] = { kind: LandKind.Sea, value: 0, nation: 11 };
    executeQhakoMissileUnified(
      makeCtx(),
      islA,
      coms.coms.missileRM.id,
      idB,
      8,
      4,
      1,
      coms.coms.missileRM.cost,
      rpx,
      rpy,
    );
    expect(islB.lands[8][4]).toEqual({
      kind: LandKind.Sea,
      value: 1,
      nation: 11,
    });
    executeQhakoMissileUnified(
      makeCtx(),
      islA,
      coms.coms.missileRM.id,
      idB,
      8,
      4,
      1,
      coms.coms.missileRM.cost,
      rpx,
      rpy,
    );
    expect(islB.lands[8][4]).toEqual({
      kind: LandKind.Waste,
      value: 1,
      nation: 11,
    });

    // 3) 戦争用埋立弾 (SRM): 浅瀬(lv=1, nation=12) -> 荒地(lv=1, nation=12)
    islB.lands[8][6] = { kind: LandKind.Sea, value: 1, nation: 12 };
    executeQhakoMissileUnified(
      makeCtx(),
      islA,
      coms.coms.missileSRM.id,
      idB,
      8,
      6,
      1,
      coms.coms.missileSRM.cost,
      rpx,
      rpy,
    );
    expect(islB.lands[8][6]).toEqual({
      kind: LandKind.Waste,
      value: 1,
      nation: 12,
    });

    // 4) 陸地破壊弾 (LD) 山着弾 -> 荒地(lv=0, nation=13)
    islB.lands[9][5] = { kind: LandKind.Mountain, value: 50, nation: 13 };
    executeQhakoMissileUnified(
      makeCtx(),
      islA,
      coms.coms.missileLD.id,
      idB,
      9,
      5,
      1,
      coms.coms.missileLD.cost,
      rpx,
      rpy,
    );
    expect(islB.lands[9][5]).toEqual({
      kind: LandKind.Waste,
      value: 0,
      nation: 13,
    });

    // 5) 純金の怪獣(kind=31, hp=1, nation=14)撃破 -> 純金の碑(Monument lv=9, nation=14)
    islB.lands[9][7] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(31, 1),
      nation: 14,
    };
    executeQhakoMissileUnified(
      makeCtx(),
      islA,
      coms.coms.missilePP.id,
      idB,
      9,
      7,
      1,
      coms.coms.missilePP.cost,
      rpx,
      rpy,
    );
    expect(islB.lands[9][7]).toEqual({
      kind: LandKind.Monument,
      value: 9,
      nation: 14,
    });
  });
});

describe("qhako 5.54 parity (KInora hit logs & Trump flip/pair/joker logs / w2_07, w2_08)", () => {
  it("emits kinoraMissileHeal on center hit, kinoraMissileDamage on outer hit, and no KInora hit log on stealth missile (Perl hako-turn.cgi:3001-3023)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "KInoraLogA");
    const idB = await mustCreateIsland(hako, "KInoraLogB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) throw new Error("missing islands");

    for (const isl of [islA, islB]) {
      isl.money = 100000;
      isl.food = 50000;
      isl.weapon = 500;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1114;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      isl.lands[12][12] = { kind: LandKind.Town, value: 100 };
    }
    islA.lands[1][1] = { kind: LandKind.Base, value: 200 };

    // 究想いのら: 中心 (4,4) pos=0, 外周 (6,6) pos=1
    islB.lands[4][4] = {
      kind: LandKind.KInora,
      value: encodeBigMonsterValue(10, 5, 1, 0),
    };
    islB.lands[6][6] = {
      kind: LandKind.KInora,
      value: encodeBigMonsterValue(10, 5, 1, 1),
    };

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);

    // 1) 中心 (pos=0) へ通常PPミサイル命中 -> kinoraMissileHeal
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 4,
      y: 4,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 7 ? 0 : safeRandom(n)) });

    const healEntry = hako.logData
      .getLog()
      .find((entry) => entry.log.includes('"kinoraMissileHeal"'));
    expect(healEntry).toBeDefined();
    expect(healEntry?.secret).toBe(false);
    expect(formatLogText(healEntry?.log ?? "", ja)).toContain(
      "効果が無いばかりか回復しているようだ。",
    );
    expect(formatLogText(healEntry?.log ?? "", en)).toContain(
      "appears to be healing",
    );

    // 2) 外周 (pos=1) へ通常PPミサイル命中 -> kinoraMissileDamage
    islB.lands[6][6] = {
      kind: LandKind.KInora,
      value: encodeBigMonsterValue(10, 5, 1, 1),
    };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 7 ? 0 : safeRandom(n)) });

    const dmgEntry = hako.logData
      .getLog()
      .find((entry) => entry.log.includes('"kinoraMissileDamage"'));
    expect(dmgEntry).toBeDefined();
    expect(dmgEntry?.secret).toBe(false);
    expect(formatLogText(dmgEntry?.log ?? "", ja)).toContain(
      "怪獣究想いのらはダメージを受けました。",
    );
    expect(formatLogText(dmgEntry?.log ?? "", en)).toContain("dealing damage");

    // 3) ステルスミサイルは空中爆破扱いで KInora 個別ログを出さない
    islA.lands[1][2] = { kind: LandKind.Sbase, value: 200 };
    islB.lands[6][6] = {
      kind: LandKind.KInora,
      value: encodeBigMonsterValue(10, 5, 1, 1),
    };
    const prevLogCount = hako.logData.getLog().length;
    islA.commands[0] = {
      kind: coms.coms.missileST.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 7 ? 0 : safeRandom(n)) });
    const stLogs = hako.logData.getLog().slice(prevLogCount);
    expect(
      stLogs.some(
        (entry) =>
          entry.log.includes('"kinoraMissileHeal"') ||
          entry.log.includes('"kinoraMissileDamage"'),
      ),
    ).toBe(false);
  });

  it("emits individual logs for Trump flip (normal & stealth), pair rewards (10000/5000/4000/MegaCity), and Joker (Perl hako-turn.cgi:3024-3080)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "TrumpLogA");
    const idB = await mustCreateIsland(hako, "TrumpLogB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) throw new Error("missing islands");

    for (const isl of [islA, islB]) {
      isl.money = 100000;
      isl.food = 50000;
      isl.weapon = 500;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1114;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      isl.lands[12][12] = { kind: LandKind.Town, value: 100 };
    }
    islA.lands[1][1] = { kind: LandKind.Base, value: 200 };

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);

    // 1) 通常ミサイルでトランプめくり (cardNumber=3) + ペア成立 (10000億円)
    islB.lands[2][2] = { kind: LandKind.Trump, value: 3 };
    islB.lands[4][4] = { kind: LandKind.Trump, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 4,
      y: 4,
      arg: 1,
    };
    let startIdx = hako.logData.getLog().length;
    turnMain(hako, {
      random: (n) => (n === 7 ? 0 : n === 14 ? 2 : safeRandom(n)),
    });
    let newLogs = hako.logData.getLog().slice(startIdx);
    const flip1 = newLogs.find((e) => e.log.includes('"missile.trumpFlip"'));
    const pair1 = newLogs.find((e) => e.log.includes('"trumpPairMoney"'));
    expect(flip1).toBeDefined();
    expect(flip1?.secret).toBe(false);
    expect(formatLogText(flip1?.log ?? "", ja)).toContain("めくられトランプ3");
    expect(formatLogText(flip1?.log ?? "", en)).toContain("Trump 3");
    expect(pair1).toBeDefined();
    expect(formatLogText(pair1?.log ?? "", ja)).toContain(
      "引いたカードが揃い賞金を10000億円ゲットしました。",
    );
    expect(formatLogText(pair1?.log ?? "", en)).toContain("10,000");

    // 2) ペア成立 (cardNumber=7 -> 5000億円)
    islB.lands[2][3] = { kind: LandKind.Trump, value: 7 };
    islB.lands[4][5] = { kind: LandKind.Trump, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 4,
      y: 5,
      arg: 1,
    };
    startIdx = hako.logData.getLog().length;
    turnMain(hako, {
      random: (n) => (n === 7 ? 0 : n === 14 ? 6 : safeRandom(n)),
    });
    newLogs = hako.logData.getLog().slice(startIdx);
    const pair2 = newLogs.find((e) => e.log.includes('"trumpPairMoney"'));
    expect(pair2).toBeDefined();
    expect(formatLogText(pair2?.log ?? "", ja)).toContain("5000億円");

    // 3) ペア成立 (cardNumber=11 -> 4000億円 + プレゼントセット)
    islB.lands[2][4] = { kind: LandKind.Trump, value: 11 };
    islB.lands[4][6] = { kind: LandKind.Trump, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 4,
      y: 6,
      arg: 1,
    };
    startIdx = hako.logData.getLog().length;
    turnMain(hako, {
      random: (n) => (n === 7 ? 0 : n === 14 ? 10 : safeRandom(n)),
    });
    newLogs = hako.logData.getLog().slice(startIdx);
    const pair3 = newLogs.find((e) => e.log.includes('"trumpPairPresent"'));
    expect(pair3).toBeDefined();
    expect(formatLogText(pair3?.log ?? "", ja)).toContain(
      "賞金を4000億円とプレゼントセットをゲットしました。",
    );
    expect(formatLogText(pair3?.log ?? "", en)).toContain("present set");

    // 4) ペア成立 (cardNumber=13 -> 大都市建設予定)
    islB.lands[2][5] = { kind: LandKind.Trump, value: 13 };
    islB.lands[4][7] = { kind: LandKind.Trump, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 4,
      y: 7,
      arg: 1,
    };
    startIdx = hako.logData.getLog().length;
    turnMain(hako, {
      random: (n) => (n === 7 ? 0 : n === 14 ? 12 : safeRandom(n)),
    });
    newLogs = hako.logData.getLog().slice(startIdx);
    const pair4 = newLogs.find((e) => e.log.includes('"trumpPairMegaCity"'));
    expect(pair4).toBeDefined();
    expect(formatLogText(pair4?.log ?? "", ja)).toContain(
      "何故か大都市が建設予定になりました。",
    );
    expect(formatLogText(pair4?.log ?? "", en)).toContain("Metropolis");

    // 5) ステルスミサイルでトランプめくり -> late(発信元なし) + secret(発信元あり) の2通
    islA.lands[1][2] = { kind: LandKind.Sbase, value: 200 };
    islA.weather = 1114;
    islB.weather = 1114;
    islB.lands[6][6] = { kind: LandKind.Trump, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.missileST.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 1,
    };
    turnMain(hako, {
      random: (n) => (n === 7 || n === 19 ? 0 : n === 14 ? 4 : safeRandom(n)),
    });
    newLogs = hako.logData.getLog().filter((e) => e.turn === hako.islandTurn);
    const stFlips = newLogs.filter((e) =>
      e.log.includes('"missile.trumpFlip"'),
    );
    expect(stFlips).toHaveLength(2);
    const stPublic = stFlips.find((e) => !e.secret);
    const stSecret = stFlips.find((e) => e.secret);
    expect(stPublic).toBeDefined();
    expect(stSecret).toBeDefined();
    const stPublicEv = parseLogEvent(stPublic?.log ?? "");
    const stSecretEv = parseLogEvent(stSecret?.log ?? "");
    expect(
      stPublicEv?.kind === "missile.trumpFlip" ? stPublicEv.island : "bad",
    ).toBeUndefined();
    expect(
      stSecretEv?.kind === "missile.trumpFlip" ? stSecretEv.island : "bad",
    ).toBe("TrumpLogA");
    expect(formatLogText(stPublic?.log ?? "", ja)).toContain("何者か");

    // 6) ジョーカー発動 (cardNumber=14)
    islB.lands[5][5] = { kind: LandKind.Trump, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, {
      random: (n) => (n === 7 ? 0 : n === 14 ? 13 : safeRandom(n)),
    });
    newLogs = hako.logData.getLog().filter((e) => e.turn === hako.islandTurn);
    const flipJoker = newLogs.find((e) =>
      e.log.includes('"missile.trumpFlip"'),
    );
    const jokerLog = newLogs.find((e) => e.log.includes('"trumpJoker"'));
    expect(flipJoker).toBeDefined();
    expect(formatLogText(flipJoker?.log ?? "", ja)).toContain(
      "トランプジョーカー",
    );
    expect(jokerLog).toBeDefined();
    expect(formatLogText(jokerLog?.log ?? "", ja)).toContain(
      "ジョーカーが怪獣をTrumpLogA島に生み出そうとしている。",
    );
    expect(formatLogText(jokerLog?.log ?? "", en)).toContain("Joker");
  });
});

describe("qhako 5.54 parity (refugees Plains -> Town value=0 when boat <= 5)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("converts Plains to Town with value=0 when boat <= 5 in refugees (Perl hako-turn.cgi:10063-10075)", async () => {
    applyRuleset("qhako", {
      gameMode: "normal",
      giveupTurn: 999,
      attackRestrictTurn: 0,
      unProtectionTurns: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "RefA");
    const idB = await mustCreateIsland(hako, "RefB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA).toBeDefined();
    expect(islB).toBeDefined();
    if (!islA || !islB) return;

    hako.islandTurn = 50;
    for (const isl of [islA, islB]) {
      isl.money = 10000;
      isl.food = 10000;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1114;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
    }

    // 攻撃側: Base + 平地1マス
    islA.lands[2][2] = { kind: LandKind.Base, value: 200 };
    islA.lands[4][4] = { kind: LandKind.Plains, value: 0 };
    islA.weapon = 100;

    // 防衛側: Town(100) + value=10 の Town（破壊時に rawBoat=10 -> boat=5 <= 5）
    islB.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islB.lands[5][5] = { kind: LandKind.Town, value: 10 };

    const size = settings.islandSize;
    const totalPoints = size * size;
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let i = 0; i < totalPoints; i++) {
      rpx.push(i % size);
      rpy.push(Math.floor(i / size));
    }

    const ctx: TurnContext = {
      hako,
      turn: 50,
      logData: hako.logData,
      islandMemo: {
        [idA]: createIslandMemo(),
        [idB]: createIslandMemo(),
      },
      getIsland: (islandId) => getIsland(hako, islandId),
      random: (n) => (n <= 20 ? 0 : safeRandom(n)),
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };

    const res = executeMissileCommand(
      ctx,
      islA,
      coms.coms.missileNM.id,
      idB,
      5,
      5,
      1,
      0,
      rpx,
      rpy,
    );
    expect(res).toBe(0);
    expect(islA.lands[4][4].kind).toBe(LandKind.Town);
    expect(islA.lands[4][4].value).toBe(0);
  });

  it("allows money and food aid to SSS2-active islands and Battle Fields without turn consumption (Perl hako-turn.cgi:897, 3447-3480 / H02)", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const idSender = await mustCreateIsland(hako, "AidSender");
    const idSss2 = await mustCreateIsland(hako, "AidSss2");
    const idBf = await mustCreateIsland(hako, "AidBf");
    const sender = mustGetIsland(hako, idSender);
    const sss2Isl = mustGetIsland(hako, idSss2);
    const bfIsl = mustGetIsland(hako, idBf);

    // Battle Field として設定 (id > 90 & isBattleField = true)
    bfIsl.id = 91;
    bfIsl.isBattleField = true;

    for (const isl of [sender, sss2Isl]) {
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      // 援助可能人口 (>= aidMinPop=1000) を確保
      for (let i = 0; i < 6; i++) {
        isl.lands[2 + i][2] = { kind: LandKind.Town, value: 200 };
      }
      isl.weather = 1114;
      isl.money = 10000;
      isl.food = 10000;
      isl.commands[0] = {
        kind: coms.coms.donothing.id,
        target: isl.id,
        x: 0,
        y: 0,
        arg: 0,
      };
    }
    sender.lands[4][4] = { kind: LandKind.Waste, value: 0 };
    bfIsl.money = 1000;
    bfIsl.food = 1000;

    // 1) SSS2 発動中の島へ資金援助 (arg=2 -> 200億)・食料援助 (arg=3 -> 300) + 後続の整地が同一ターンに通る
    hako.islandTurn = 50;
    setSss2ActiveTurn(sss2Isl, 51);
    sender.commands[0] = {
      kind: coms.coms.money.id,
      target: idSss2,
      x: 0,
      y: 0,
      arg: 2,
    };
    sender.commands[1] = {
      kind: coms.coms.food.id,
      target: idSss2,
      x: 0,
      y: 0,
      arg: 3,
    };
    sender.commands[2] = {
      kind: coms.coms.prepare.id,
      target: idSender,
      x: 4,
      y: 4,
      arg: 0,
    };

    const sss2MoneyStart = sss2Isl.money;
    const safeRand = (n: number) => (n > 0 ? n - 1 : 0);
    turnMain(hako, { random: safeRand });

    const turn51Logs = hako.logData.getLog().filter((l) => l.turn === 51);
    expect(turn51Logs.some((l) => l.log.includes('"sss2Blocked"'))).toBe(false);
    expect(
      turn51Logs.filter(
        (l) => l.id === idSender && l.log.includes('"command.aid"'),
      ),
    ).toHaveLength(2);
    expect(sss2Isl.money).toBeGreaterThanOrEqual(sss2MoneyStart + 200);
    // ターン非消費 (return 0) のため後続の整地まで実行されている
    expect(sender.lands[4][4].kind).toBe(LandKind.Plains);

    // 2) Battle Field (id=91) へ資金援助 (arg=4 -> 400億)・食料援助 (arg=5 -> 500) + 後続の植林が同一ターンに通る
    sender.weather = 1114;
    sss2Isl.weather = 1114;
    sender.commands[0] = {
      kind: coms.coms.money.id,
      target: 91,
      x: 0,
      y: 0,
      arg: 4,
    };
    sender.commands[1] = {
      kind: coms.coms.food.id,
      target: 91,
      x: 0,
      y: 0,
      arg: 5,
    };
    sender.commands[2] = {
      kind: coms.coms.plant.id,
      target: idSender,
      x: 4,
      y: 4,
      arg: 0,
    };

    const bfMoneyBefore = bfIsl.money;
    const bfFoodBefore = bfIsl.food;
    turnMain(hako, { random: safeRand });

    const turn52Logs = hako.logData.getLog().filter((l) => l.turn === 52);
    expect(
      turn52Logs.some(
        (l) =>
          l.log.includes('"command.cancel.noTargetPeople"') ||
          l.log.includes('"command.cancel.noTarget"'),
      ),
    ).toBe(false);
    // bfIsl 自身の資金繰り (+10) + 資金援助 (+400)
    expect(bfIsl.money).toBe(bfMoneyBefore + 400 + 10);
    expect(bfIsl.food).toBe(bfFoodBefore + 500);
    expect(sender.lands[4][4].kind).toBe(LandKind.Forest);
  });
});
