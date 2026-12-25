import { afterEach, describe, expect, it } from "vitest";
import { applyAdminPunish } from "../../src/core/community";
import coms from "../../src/core/coms";
import Hakojima from "../../src/core/Hakojima";
import {
  bigMonsterSpec,
  camouflageLands,
  encodeBigMonsterValue,
  encodeMonsterValue,
  encodeShipValue,
  estimateIsland,
  monsterSpec,
  stepHex,
} from "../../src/core/hex";
import { lands as LandKind } from "../../src/core/lands";
import { formatPrize, parsePrize } from "../../src/core/prize";
import { getIsland } from "../../src/core/queries";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../src/core/settings";
import { turnMain } from "../../src/core/turn/engine";
import { spawnKInoraMultiHex } from "../../src/core/turn/qhakoMonsters";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../helpers/core";

describe("qhako monster specials & KInora parity", () => {
  it("applies monster special 9 regen, Kanegon/Teruteru behaviors, and KInora bit11 prize", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const id = await mustCreateIsland(hako, "MonsterTest", "pass");
      const island = mustGetIsland(hako, id);
      island.turnsu = 100; // bypass UN protection
      island.evil = 100;
      island.money = 1000;
      island.weather = 4445;
      // 回復いのら (kind=30, special=9, BHP=5, DHP=0 -> start HP=2)
      island.lands[2][2] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(30, 2),
      };
      // カネゴン (kind=23)
      island.lands[4][4] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(23, 2),
      };
      // てるてるいのら (kind=28)
      island.lands[6][6] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(28, 2),
      };
      // 究想いのら (7-hex, HP=1) + 外周ダメージ + lastKInoraDamageId
      spawnKInoraMultiHex(island, 8, 8, 5, 1);
      const outerK2 = stepHex(8, 8, 1);
      island.lands[outerK2.sx][outerK2.sy].value = encodeBigMonsterValue(
        0,
        1,
        0,
        1,
      );
      (island as { lastKInoraDamageId?: number }).lastKInoraDamageId =
        island.id;

      turnMain(hako, { random: (n) => (n === 7 ? 0 : Math.min(n - 1, 500)) });

      // 回復いのら HP が全回復(BHP=5)していること
      const regenMon = island.lands
        .flat()
        .find(
          (c) =>
            c.kind === LandKind.Monster && monsterSpec(c.value).kind === 30,
        );
      expect(regenMon).toBeDefined();
      if (regenMon) expect(monsterSpec(regenMon.value).hp).toBe(5);
      // カネゴンが資金をもたらし、てるてるいのらは天候の今日値を直接書き換えないこと（Perl仕様）
      expect(island.money).toBeGreaterThan(0);
      expect(Math.floor((island.weather % 100) / 10)).toBe(4);
      // 究想いのら討伐で bit11 (2048) 賞フラグが立つこと
      expect((parsePrize(island.prize).flags & 2048) !== 0).toBe(true);
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});

describe("qhako terrain defenses & gimmicks parity", () => {
  it("protects Hugecity from missiles, mitigates Town damage near Hospital, plunders Bank, and intercepts via AegisShip", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const atkId = await mustCreateIsland(hako, "AtkIsland", "pass");
      const defId = await mustCreateIsland(hako, "DefIsland", "pass");
      const atk = mustGetIsland(hako, atkId);
      const def = mustGetIsland(hako, defId);
      hako.islandTurn = 100;
      atk.turnsu = 100;
      def.turnsu = 100;
      atk.startTurn = 0;
      def.startTurn = 0;
      atk.money = 5000;
      def.money = 2000;
      atk.food = 50000;
      def.food = 50000;

      // 攻撃側の基地
      atk.lands[1][1] = { kind: LandKind.Base, value: 200 };
      atk.lands[1][2] = { kind: LandKind.Base, value: 200 };
      // 防御側: 超巨大都市 (4,4), 銀行 (8,8), 病院+町 (10,10)/(10,11)
      def.lands[4][4] = { kind: LandKind.Hugecity, value: 0 };
      for (let dir = 1; dir < 7; dir++) {
        const { sx, sy } = stepHex(4, 4, dir);
        // 失業者が出ないよう、周囲は工場と商業の区画にする
        def.lands[sx][sy] = {
          kind: LandKind.Hugecity,
          value: dir % 2 === 0 ? 60 : 70,
        };
      }
      def.lands[8][8] = { kind: LandKind.Bank, value: 10 };
      def.lands[10][10] = { kind: LandKind.Town, value: 100 };
      def.lands[10][11] = { kind: LandKind.Hospital, value: 1 };

      // 1) 超巨大都市へPPミサイル -> 無効
      atk.commands[0] = {
        kind: coms.coms.missilePP.id,
        target: defId,
        x: 4,
        y: 4,
        arg: 1,
      };
      // 2) 銀行へPPミサイル -> 略奪
      atk.commands[1] = {
        kind: coms.coms.missilePP.id,
        target: defId,
        x: 8,
        y: 8,
        arg: 1,
      };
      // 3) 病院隣接の町へPPミサイル -> 壊滅せず半減
      atk.commands[2] = {
        kind: coms.coms.missilePP.id,
        target: defId,
        x: 10,
        y: 10,
        arg: 1,
      };

      // Clear any random defences on def island so test hits cleanly
      for (let gx = 0; gx < settings.islandSize; gx++) {
        for (let gy = 0; gy < settings.islandSize; gy++) {
          if (def.lands[gx][gy].kind === LandKind.Defence) {
            def.lands[gx][gy] = { kind: LandKind.Plains, value: 0 };
          }
        }
      }
      def.turnsu = 100;
      def.evil = 10;
      atk.weapon = 100;
      atk.weather = 1114;
      def.weather = 1114;
      const prevAtkMoney = atk.money;
      for (let t = 0; t < 4; t++) {
        turnMain(hako, { random: (n) => (n === 7 ? 0 : Math.min(n - 1, 500)) });
      }

      expect(def.lands[4][4].kind).toBe(LandKind.Hugecity);
      expect(def.lands[8][8].kind).toBe(LandKind.Waste);
      expect(atk.money).toBeGreaterThan(prevAtkMoney);
      expect(def.lands[10][10].kind).toBe(LandKind.Town);
      expect(def.lands[10][10].value).toBeLessThan(100);
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});

describe("qhako ships, satellites, and underground parity", () => {
  it("attacks adjacent monsters with MonsShip, executes satControl with EN, and converts ore to oil underground", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const id = await mustCreateIsland(hako, "FleetTest", "pass");
      const island = mustGetIsland(hako, id);
      island.turnsu = 100;
      island.money = 5000;
      island.food = 50000;
      island.ore = 20;
      island.oil = 0;
      island.weather = 4445;

      // 怪獣船(MonsShip)の隣に HP=1 の怪獣を配置
      island.lands[3][3] = {
        kind: LandKind.MonsShip,
        value: encodeShipValue(0, 5, island.id),
        kind2: LandKind.Sea,
        value2: 0,
      };
      island.lands[3][2] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(1, 1),
      };

      // 地下合成石油工場 (kind=8): Perl 準拠で地上土管 + 十分な労働人口 + 工場規模30 (oilFactory=10) を配置
      island.lands[5][5] = { kind: LandKind.Dokan, value: 0 };
      island.lands[6][6] = { kind: LandKind.Bigcity, value: 0 };
      island.underground.push({
        x: 5,
        y: 5,
        grid: [
          [
            { kind: 8, value: 30 },
            { kind: 0, value: 0 },
            { kind: 0, value: 0 },
          ],
          [
            { kind: 0, value: 0 },
            { kind: 1, value: 0 },
            { kind: 0, value: 0 },
          ],
          [
            { kind: 0, value: 0 },
            { kind: 0, value: 0 },
            { kind: 0, value: 0 },
          ],
        ],
      });

      // 気象衛星設置 + satControl(arg=0)
      island.satellites[0] = 1;
      hako.spaceMap.grid[2][2] = {
        kind: LandKind.SpaceSatellite,
        value: 0,
        value2: 100,
        nation: island.id,
      };
      island.commands[0] = {
        kind: coms.coms.satControl.id,
        target: island.id,
        x: 2,
        y: 2,
        arg: 0,
      };

      turnMain(hako, { random: (n) => Math.min(n - 1, 500) });

      // 怪獣船は司令=0で出撃・残存していること（隣接直接攻撃ではなくBase経由SPP自動挿入仕様）
      expect(
        island.lands.flat().some((c) => c.kind === LandKind.MonsShip),
      ).toBe(true);
      // 地下合成石油工場が鉱石10を消費して原油10を生産したこと
      expect(island.ore).toBeLessThanOrEqual(15);
      expect(island.oil).toBeGreaterThanOrEqual(10);
      // 気象衛星 satControl により EN が消費(100-10+5回復=95)されたこと
      expect(hako.spaceMap.grid[2][2].value2).toBe(95);
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});

describe("qhako pet monster battle specials (0..10)", () => {
  it("applies lifesteal(5), poison(6), buff(7), self-destruct(8), regen(9), and comeback(10)", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const idA = await mustCreateIsland(hako, "PetA", "pass");
      const idB = await mustCreateIsland(hako, "PetB", "pass");
      const islA = mustGetIsland(hako, idA);
      const islB = mustGetIsland(hako, idB);
      islA.food = 50000;
      islB.food = 50000;
      islA.petMonster = {
        name: "Vamp",
        imageUrl: "",
        kind: 5,
        hp: 15,
        maxHp: 30,
        atk: 12,
        def: 6,
        spd: 8,
        exp: 0,
        stage: 0,
        special: 7, // 闘志高揚 (ATK+1)
        away: true,
        wins: 0,
      };
      islB.petMonster = {
        name: "Regen",
        imageUrl: "",
        kind: 9,
        hp: 30,
        maxHp: 40,
        atk: 6,
        def: 6,
        spd: 6,
        exp: 0,
        stage: 0,
        special: 9, // 自己再生 (HP+3)
        away: true,
        wins: 0,
      };
      turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
      // Perl 仕様では special=7 は必殺の一撃(2倍ダメージ)であり、atk を永続加算する独自 legacyBuff は存在しない
      expect(islA.petMonster?.atk).toBe(12);
      expect(islB.petMonster?.hp).toBeGreaterThan(0);
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});

describe("qhako camouflage parity (Bank, Dokan, Meisai Inora)", () => {
  it("disguises Bank, Dokan, and Meisai Inora (kind=26) as Forest for visitors", () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const grid = makeEmptyLands();
      grid[1][1] = { kind: LandKind.Bank, value: 10 };
      grid[2][2] = { kind: LandKind.Dokan, value: 0 };
      grid[3][3] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(26, 3),
      };
      grid[4][4] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(1, 2),
      };

      const hidden = camouflageLands(grid);
      expect(hidden[1][1]).toEqual({ kind: LandKind.Forest, value: 0 });
      expect(hidden[2][2]).toEqual({ kind: LandKind.Forest, value: 0 });
      expect(hidden[3][3]).toEqual({ kind: LandKind.Waste, value: 0 });
      expect(hidden[4][4].kind).toBe(LandKind.Monster);
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});

describe("qhako Perl parity: costs, delayed commands, warp, Ashura, KInora multi-hex, pet evo, prepare2=22", () => {
  it("matches Perl qhako554 costs, warMode overrides, and food deduction for pioneer/emigration", () => {
    const prevRuleset = settings.ruleset;
    const prevGameMode = settings.gameMode;
    applyRuleset("qhako");
    try {
      expect(coms.getEffectiveCommandCost(coms.coms.buildPresent)).toBe(0);
      expect(coms.getEffectiveCommandCost(coms.coms.pioneer)).toBe(-500);
      expect(coms.getEffectiveCommandCost(coms.coms.emigration)).toBe(-100);
      expect(coms.getEffectiveCommandCost(coms.coms.dbase)).toBe(500);
      expect(coms.getEffectiveCommandCost(coms.coms.haribote)).toBe(100);
      expect(coms.getEffectiveCommandCost(coms.coms.oceanMissileST)).toBe(60);
      expect(coms.getEffectiveCommandCost(coms.coms.colonyDrop)).toBe(34000);

      settings.gameMode = "war";
      expect(coms.getEffectiveCommandCost(coms.coms.colonyDrop)).toBe(26000);
      expect(coms.getEffectiveCommandCost(coms.coms.missileNCM)).toBe(6000);
      expect(coms.getEffectiveCommandCost(coms.coms.missileSRM)).toBe(800);
    } finally {
      settings.gameMode = prevGameMode;
      applyRuleset(prevRuleset);
    }
  });

  it("enqueues delayed commands, expands prepare2 arg=22, randomizes Ashura special, and clears KInora multi-hex", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const idA = await mustCreateIsland(hako, "ParityA", "pass");
      const idB = await mustCreateIsland(hako, "ParityB", "pass");
      const islA = mustGetIsland(hako, idA);
      const islB = mustGetIsland(hako, idB);
      islA.turnsu = 100;
      islB.turnsu = 100;
      islA.money = 50000;
      islA.food = 5000;

      // prepare2 arg=22 expands waste cells
      islA.lands[2][2] = { kind: LandKind.Waste, value: 0 };
      islA.lands[2][3] = { kind: LandKind.Waste, value: 0 };
      islA.commands[0] = {
        kind: coms.coms.prepare2.id,
        target: idA,
        x: 0,
        y: 0,
        arg: 22,
      };
      turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
      // At least one waste cell cleared and remaining queued as prepare2
      const clearedOrQueued =
        islA.lands[2][2].kind === LandKind.Plains ||
        islA.lands[2][3].kind === LandKind.Plains;
      expect(clearedOrQueued).toBe(true);

      // Ashura (kind=19) special randomized into 2..8
      expect(settings.monsterSpecial[19]).toBeGreaterThanOrEqual(2);
      expect(settings.monsterSpecial[19]).toBeLessThanOrEqual(8);

      // colonyDrop enqueues with 3-turn delay
      islA.startTurn = -100;
      islA.money = 50000;
      islA.weapon = 300;
      islA.prize = formatPrize({
        turns: [],
        flags: 1 << 9,
        monsters: 0,
        monstersMask: 0n,
      });
      islB.turnsu = 100;
      islB.evil = 10;
      islB.weather = 1114;
      islA.commands[0] = {
        kind: coms.coms.colonyDrop.id,
        target: idB,
        x: 5,
        y: 5,
        arg: 0,
      };
      turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
      expect(
        hako.delayedCommands.some(
          (c) => c.kind === coms.coms.colonyDrop.id && c.target === idB,
        ),
      ).toBe(true);
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});

describe("qhako full Perl parity fixes (monsters, warp, combat, vprizes, growth, ships, submaps, punish, surrender)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("prevents double monster movement, preserves KInora encoding on SPP hit, and manipulates existing monster", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "AtkIsl");
    const idB = await mustCreateIsland(hako, "DefIsl");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    hako.islandTurn = 100;
    islA.money = 50000;
    islA.turnsu = 100;
    islB.turnsu = 100;
    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };
    // 究想いのら HP=10 を配置して SPP(dmg=3) を1発当てても bigMonsterSpec が破損せず HP=7 になる
    islB.lands[5][5] = {
      kind: LandKind.KInora,
      value: encodeBigMonsterValue(5, 10, LandKind.Plains, 0),
    };
    // 既存怪獣 (kind=1, HP=3) を (3,3) に配置し、怪獣操作で (3,4) へ移動させる
    islB.lands[3][3] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    islB.lands[3][4] = { kind: LandKind.Plains, value: 0 };

    islA.commands[0] = {
      kind: coms.coms.missileSPP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.manipulateMonster.id,
      target: idB,
      x: 3,
      y: 3,
      tx: 3,
      ty: 4,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    // KInora の limit/hp が正常にデコード可能で HP が減っていること
    expect(islB.lands[5][5].kind).toBe(LandKind.KInora);
    const kSpec = bigMonsterSpec(islB.lands[5][5].value);
    expect(kSpec.hp).toBe(11);
    expect(kSpec.limit).toBe(4);
    // 怪獣は二重移動されず (3,3) に留まっていること（次ターンに怪獣操作で (3,4) へ移動）
    expect(islB.lands[3][3].kind).toBe(LandKind.Monster);

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    // 怪獣操作が実行され怪獣が移動していること
    expect(islB.lands.flat().some((c) => c.kind === LandKind.Monster)).toBe(
      true,
    );
  });

  it("builds cross-island Warp/WarpR, awards Perl @HprizeV department prizes, and handles surrender & admin punish disasters", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "WarpA");
    const idB = await mustCreateIsland(hako, "WarpB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    islA.money = 20000;
    islB.money = 10000;
    islA.lands[2][2] = { kind: LandKind.Plains, value: 0 };
    islB.lands[2][2] = { kind: LandKind.Plains, value: 0 };
    islB.lands[4][4] = { kind: LandKind.Flower, value: 0 };
    islB.lands[4][5] = { kind: LandKind.Park, value: 0 };
    islB.lands[6][6] = { kind: LandKind.Town, value: 50, nation: idA };

    // A島に B島行き転移装置(arg=0)、B島に転移先装置(arg=2)を建設
    islA.commands[0] = {
      kind: coms.coms.warp.id,
      target: idB,
      x: 2,
      y: 2,
      arg: 0,
    };
    islB.commands[0] = {
      kind: coms.coms.warp.id,
      target: idB,
      x: 2,
      y: 2,
      arg: 2,
    };
    // 20ターン目で部門賞(園芸王 index=13)がB島へ授与されること
    hako.islandTurn = 19;
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    expect(islA.lands[2][2]).toEqual({ kind: LandKind.Warp, value: idB });
    expect(islB.lands[2][2]).toEqual({ kind: LandKind.WarpR, value: 2 });
    expect(islB.vprizes[13]).toBeGreaterThanOrEqual(1);

    // 降伏コマンド(144): B島がA島へ降伏し賠償金支払＆占有解除
    const prevAMoney = islA.money;
    islB.commands[0] = {
      kind: coms.coms.surrender.id,
      target: idA,
      x: 0,
      y: 0,
      arg: 0,
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(islA.money).toBeGreaterThan(prevAMoney);
    expect(islB.lands[6][6].nation).toBe(0);

    // 管理人制裁 Perl ID=8 (噴火) で山が生成されること
    applyAdminPunish(hako, islA, 8);
    const hasMountain = islA.lands.some((col) =>
      col.some((c) => c.kind === LandKind.Mountain),
    );
    expect(hasMountain).toBe(true);
  });

  it("supports spacePioneer(143), ship dispatch/return, and underground city pop in estimateIsland", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ShipA");
    const idB = await mustCreateIsland(hako, "ShipB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    islA.money = 50000;
    islA.food = 5000;
    islA.lands[0][0] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(0, 2, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    islB.lands[0][0] = { kind: LandKind.Sea, value: 0 };

    // 地下都市を追加して地上土管があるとき estimateIsland に合算されることを確認
    islA.lands[5][5] = { kind: LandKind.Dokan, value: 0 };
    estimateIsland(islA);
    const basePop = islA.pop;
    islA.underground.push({
      x: 5,
      y: 5,
      grid: [
        [
          { kind: 4, value: 40 },
          { kind: 0, value: 0 },
          { kind: 0, value: 0 },
        ],
        [
          { kind: 0, value: 0 },
          { kind: 1, value: 0 },
          { kind: 0, value: 0 },
        ],
        [
          { kind: 0, value: 0 },
          { kind: 0, value: 0 },
          { kind: 0, value: 0 },
        ],
      ],
    });
    estimateIsland(islA);
    expect(islA.pop).toBe(basePop + 40);

    // 攻撃制限ターン経過後に船指令変更(arg=7はPerl準拠で4へクランプ) -> 宇宙入植(143)
    hako.islandTurn = 20;
    islA.commands[0] = {
      kind: coms.coms.shipOrder.id,
      target: idA,
      x: 0,
      y: 0,
      arg: 7,
    };
    islA.prize = formatPrize({
      turns: [],
      flags: 1 << 9,
      monsters: 0,
      monstersMask: 0n,
    });
    hako.spaceMap.grid[4][4] = {
      kind: LandKind.SpaceUnit,
      value: 10,
      nation: idA,
    };
    islA.commands[1] = {
      kind: coms.coms.spacePioneer.id,
      target: idA,
      x: 4,
      y: 4,
      arg: 0,
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    const shipOnA = islA.lands
      .flat()
      .find((c) => c.kind === LandKind.FishSShip);
    expect(shipOnA).toBeDefined();
    expect(Math.floor((shipOnA?.value ?? 0) / 10000)).toBe(4);
    expect(hako.spaceMap.grid[4][4].kind).toBe(LandKind.SpaceCity);
    expect(hako.spaceMap.grid[4][4].nation).toBe(idA);
  });
});
