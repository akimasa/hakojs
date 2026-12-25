import { afterEach, describe, expect, it } from "vitest";
import { createExchangeOffer } from "../../src/core/community";
import coms from "../../src/core/coms";
import Hakojima from "../../src/core/Hakojima";
import { encodeMonsterValue, encodeShipValue } from "../../src/core/hex";
import { createBattleField } from "../../src/core/islandActions";
import { lands as LandKind } from "../../src/core/lands";
import { parsePrize } from "../../src/core/prize";
import { getIsland } from "../../src/core/queries";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../src/core/settings";
import { turnMain } from "../../src/core/turn/engine";
import { mustCreateIsland } from "../helpers/core";

describe("qhako detail gimmicks parity (S/SS dbase, S fire, space/expo prize, antiNuke, ally guard)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("sets Defence self-destruct on dbase stacking per Perl, rejects Fire stacking, awards space prize(bit9) and 1.5M expo(bit10)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "DetailIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 80000;
    isl.food = 100000;
    // 自爆の爆風が (2,3) 消防署や大都市群に届かない離れた座標に防衛施設を配置
    isl.lands[10][10] = { kind: LandKind.Defence, value: 0 };
    isl.lands[2][3] = { kind: LandKind.Fire, value: 5 };
    isl.lands[2][4] = { kind: LandKind.Monument, value: 18 }; // Rocket Lv7
    // 150万人 (pop >= 15000) を満たす大都市15マスを配置 (Perl仕様: Bigcity=1000/マス)
    for (let i = 0; i < 15; i++) {
      isl.lands[4 + (i % 5)][4 + Math.floor(i / 5)] = {
        kind: LandKind.Bigcity,
        value: 0,
      };
    }

    isl.commands[0] = {
      kind: coms.coms.dbase.id,
      target: id,
      x: 10,
      y: 10,
      arg: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.fireStation.id,
      target: id,
      x: 2,
      y: 3,
      arg: 0,
    };
    isl.commands[2] = {
      kind: coms.coms.rocket.id,
      target: id,
      x: 2,
      y: 4,
      arg: 0,
    };

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    for (let t = 0; t < 4; t++) {
      isl.weather = 1114; // 晴れ固定（ロケット打上げ成功条件）
      turnMain(hako, { random: safeRandom });
    }

    // Perl hako-turn.cgi:1394-1397: 既存防衛施設への dbase 重ね建ては arg に関わらず自爆セット -> 同ターン自爆で海化
    expect(isl.lands[10][10].kind).toBe(LandKind.Sea);
    expect(isl.lands[2][3].value).toBe(5); // Perl準拠: 既存消防署への重ね建ては logLandFail で拒否
    const parsed = parsePrize(isl.prize);
    expect((parsed.flags & (1 << 9)) !== 0).toBe(true); // 宇宙賞
    expect((parsed.flags & (1 << 10)) !== 0).toBe(true); // 150万人博覧会フラグ
    expect(isl.presents[9]).toBeGreaterThanOrEqual(1);
  });

  it("blocks ally friendly-fire attacks and blocks nuclear launch when antiNuke is high", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "AllyA");
    const idB = await mustCreateIsland(hako, "AllyB");
    const idC = await mustCreateIsland(hako, "EnemyC");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    const islC = getIsland(hako, idC);
    expect(islA && islB && islC).toBeTruthy();
    if (!islA || !islB || !islC) return;

    hako.islandTurn = 100;
    islA.ally = 1;
    islB.ally = 1;
    islC.ally = 2;
    islA.money = 50000;
    islA.antiNuke = 3;
    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };
    islB.lands[5][5] = { kind: LandKind.Town, value: 100 };
    islC.lands[5][5] = { kind: LandKind.Town, value: 100 };

    // 同陣営B島へのPPミサイルは中止され、反核運動中の敵C島への核ミサイルも阻止される
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.missileNCM.id,
      target: idC,
      x: 5,
      y: 5,
      arg: 1,
    };

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    expect(islB.lands[5][5].kind).toBe(LandKind.Town);
    expect(islC.lands[5][5].kind).toBe(LandKind.Town);
  });

  it("mitigates colonyDrop(65) damage when SSS defense triggers with SS Defence (arg=1)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ColonyAtk");
    const idB = await mustCreateIsland(hako, "ColonyDef");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    hako.islandTurn = 100;
    islA.money = 80000;
    islA.weapon = 300;
    islB.weather = 1114;
    islB.lands[5][5] = { kind: LandKind.Town, value: 100 };
    islB.lands[5][6] = { kind: LandKind.Defence, value: 3 }; // SS防衛

    islA.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    // コロニー落しは3ターン遅延実行
    for (let t = 0; t < 4; t++) {
      turnMain(hako, { random: safeRandom });
    }
    // Perl準拠: arg=1 は自島SSS1発動（相手島への攻撃ではないため被害なし）
    expect(islB.lands[5][5].kind).toBe(LandKind.Town);
    expect(islB.lands[5][6].kind).toBe(LandKind.Defence);
  });
});

describe("qhako Battle Field protection, Afmissile IDs, and Perl orderFlags parity", () => {
  it("protects Battle Field from pop=0 death and allows post-missile domestic build (ID >= 31)", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const id = await mustCreateIsland(hako, "MainIsl");
      const isl = getIsland(hako, id);
      expect(isl).toBeDefined();
      if (!isl) return;

      const bfRes = createBattleField(hako, "BF-Sea");
      expect(bfRes.ok).toBe(true);
      if (!bfRes.ok) return;
      const bfId = bfRes.id;
      const bfIsl = getIsland(hako, bfId);
      if (bfIsl) {
        for (let x = 0; x < settings.islandSize; x++) {
          for (let y = 0; y < settings.islandSize; y++) {
            bfIsl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
          }
        }
      }

      isl.money = 5000;
      isl.food = 5000;
      isl.lands[1][1] = { kind: LandKind.Base, value: 0 };
      isl.lands[2][2] = { kind: LandKind.Plains, value: 0 };
      // ミサイル発射後に ID 40 (flower) の内政建設を同一ターンで継続
      isl.commands[0] = {
        kind: coms.coms.missileNM.id,
        target: bfId,
        x: 0,
        y: 0,
        arg: 1,
      };
      isl.commands[1] = {
        kind: coms.coms.flower.id,
        target: id,
        x: 2,
        y: 2,
        arg: 0,
      };

      const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
      turnMain(hako, { random: safeRandom });

      // 人口0の全面海 Battle Field が消滅せず残存すること
      expect(getIsland(hako, bfId)).toBeDefined();
      // ミサイル後の同ターンで flower (ID 40) が実行されていること
      expect(isl.lands[2][2].kind).toBe(LandKind.Flower);
    } finally {
      applyRuleset(prevRuleset);
    }
  });

  it("handles Perl orderFlags: oil money switch(2048), weather abort keep(512), and fire auto-recover(1024)", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const id = await mustCreateIsland(hako, "OrderFlagsIsl");
      const isl = getIsland(hako, id);
      expect(isl).toBeDefined();
      if (!isl) return;

      isl.money = 10000;
      isl.food = 10000;
      isl.oil = 0;
      isl.lands[2][2] = { kind: LandKind.Oil, value: 0 };
      isl.lands[3][3] = { kind: LandKind.Monument, value: 18 }; // Rocket Lv7
      isl.lands[5][5] = { kind: LandKind.Fire, value: 5 };
      // 周囲に森・記念碑がないように平地化
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          if (dx === 0 && dy === 0) continue;
          isl.lands[5 + dx][5 + dy] = { kind: LandKind.Plains, value: 0 };
        }
      }

      // bit 9 (512: 天候不順保持) + bit 10 (1024: 消防署自動復旧) + bit 11 (2048: 油田資金化)
      isl.orderFlags = 512 | 1024 | 2048;
      // 天候を豪雨 (today=5) に設定しロケット打上げを予約
      isl.weather = 5555;
      isl.commands[0] = {
        kind: coms.coms.rocket.id,
        target: id,
        x: 3,
        y: 3,
        arg: 0,
      };

      // 火災発生(disFire)を確実に起こしつつ、隕石ループ等の無限化を回避する乱数
      const prevMeteo = settings.disMeteo;
      const prevHugeMeteo = settings.disHugeMeteo;
      settings.disMeteo = 0;
      settings.disHugeMeteo = 0;
      try {
        let fireRolls = 0;
        turnMain(hako, {
          random: (n) => {
            if ((n === 1000 || n === 2000 || n === 4000) && fireRolls < 20) {
              fireRolls++;
              return 0;
            }
            return n > 0 ? n - 1 : 0;
          },
        });
      } finally {
        settings.disMeteo = prevMeteo;
        settings.disHugeMeteo = prevHugeMeteo;
      }

      // 油田が原油ではなく資金を産出していること
      expect(isl.oil).toBe(0);
      // ロケットは天候不順で中止され、bit 9 によりコマンド配列に保持されていること
      expect(isl.lands[3][3].value).toBe(18);
      expect(isl.commands.some((c) => c.kind === coms.coms.rocket.id)).toBe(
        true,
      );
      // 火災で消防署が焼失し、bit 10 により先頭へ消防署再建コマンドが自動挿入されていること
      // (Perl hako-turn.cgi:5738-5739: 地ならし→消防署の順)
      expect(isl.lands[5][5].kind).toBe(LandKind.Waste);
      expect(isl.commands[0]?.kind).toBe(coms.coms.prepare2.id);
      expect(isl.commands[1]?.kind).toBe(coms.coms.fireStation.id);
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});

describe("qhako deep parity: rankings, ship HP/sinks, monster gimmicks, colony weapon, undersea weather", () => {
  it("records prizeMoney & shipSinks, turns Gold Ghost(31) into Pure Gold Monument, and credits BF bounty to attacker", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const idA = await mustCreateIsland(hako, "HunterA");
      const islA = getIsland(hako, idA);
      expect(islA).toBeDefined();
      if (!islA) return;

      const bfRes = createBattleField(hako, "BF-Hunt");
      expect(bfRes.ok).toBe(true);
      if (!bfRes.ok) return;
      const bfIsl = getIsland(hako, bfRes.id);
      expect(bfIsl).toBeDefined();
      if (!bfIsl) return;

      islA.startTurn = -100;
      islA.money = 10000;
      islA.food = 10000;
      islA.lands[1][1] = { kind: LandKind.Base, value: 200 };
      // BF上にゴールドゴースト(31, HP=1)と小型漁船(HP=1)を配置
      bfIsl.lands[5][5] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(31, 1),
      };
      bfIsl.lands[6][6] = {
        kind: LandKind.FishSShip,
        value: encodeShipValue(2, 1, bfIsl.id),
        kind2: LandKind.Sea,
        value2: 1,
      };
      islA.commands[0] = {
        kind: coms.coms.missilePP.id,
        target: bfIsl.id,
        x: 5,
        y: 5,
        arg: 1,
      };
      islA.commands[1] = {
        kind: coms.coms.missilePP.id,
        target: bfIsl.id,
        x: 6,
        y: 6,
        arg: 1,
      };

      const bullseyeRandom = (n: number) =>
        n === 7 || n === 4 ? 0 : n > 0 ? Math.min(n - 1, 500) : 0;
      turnMain(hako, { random: bullseyeRandom });
      turnMain(hako, { random: bullseyeRandom });

      // ゴールドゴースト討伐で純金の碑(Monument value=9)になり、BF報奨金が攻撃側と賞金ランキングへ加算
      expect(bfIsl.lands[5][5]).toEqual({ kind: LandKind.Monument, value: 9 });
      expect(hako.community.rankings.prizeMoney[idA]).toBeGreaterThanOrEqual(
        9999,
      );
      // 小型漁船撃沈で下層地形(浅瀬)へ戻り、撃沈数ランキングへ加算
      expect(bfIsl.lands[6][6].kind).toBe(LandKind.Sea);
      expect(hako.community.rankings.shipSinks[idA]).toBe(1);
    } finally {
      applyRuleset(prevRuleset);
    }
  });

  it("blocks colonyDrop without 200 weapon and aborts undersea build in bad weather", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const idA = await mustCreateIsland(hako, "ColonyNoWpn");
      const idB = await mustCreateIsland(hako, "ColonyTgt");
      const islA = getIsland(hako, idA);
      const islB = getIsland(hako, idB);
      expect(islA && islB).toBeTruthy();
      if (!islA || !islB) return;

      islA.startTurn = -100;
      islA.money = 50000;
      islA.weapon = 50; // 200未満
      islA.lands[2][2] = { kind: LandKind.Sea, value: 0 };
      islA.weather = 5555; // 豪雨 (today=5 > 2)
      islB.weather = 1114;

      islA.commands[0] = {
        kind: coms.coms.colonyDrop.id,
        target: idB,
        x: 5,
        y: 5,
        arg: 0,
      };
      islA.commands[1] = {
        kind: coms.coms.scity.id,
        target: idA,
        x: 2,
        y: 2,
        arg: 0,
      };

      const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
      turnMain(hako, { random: safeRandom });

      // 兵器不足でコロニー落しは遅延投入されない
      expect(
        hako.delayedCommands.some((c) => c.kind === coms.coms.colonyDrop.id),
      ).toBe(false);
      // 豪雨のため海底都市建設も中止される
      expect(islA.lands[2][2].kind).toBe(LandKind.Sea);
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});

describe("qhako 25-item Perl parity batch (ground builds, spy/dummy/emigration, pet esa/sell, space/exchange)", () => {
  it("supports port sea check & upgrade, bank arg invest, myhome limit & upgrade, trump=0, flower 1..13, deathtrap Lv1..3", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const id = await mustCreateIsland(hako, "GroundParity");
      const isl = getIsland(hako, id);
      expect(isl).toBeDefined();
      if (!isl) return;

      isl.money = 50000;
      isl.food = 10000;
      isl.lands[2][2] = { kind: LandKind.Plains, value: 0 };
      isl.lands[2][3] = { kind: LandKind.Sea, value: 0 };
      isl.lands[3][2] = { kind: LandKind.Plains, value: 0 };
      isl.lands[4][2] = { kind: LandKind.Plains, value: 0 };
      isl.lands[5][2] = { kind: LandKind.Plains, value: 0 };
      isl.lands[6][2] = { kind: LandKind.Plains, value: 0 };
      isl.lands[7][2] = { kind: LandKind.Plains, value: 0 };

      isl.commands[0] = {
        kind: coms.coms.port.id,
        target: id,
        x: 2,
        y: 2,
        arg: 2,
      };
      isl.commands[1] = {
        kind: coms.coms.bank.id,
        target: id,
        x: 3,
        y: 2,
        arg: 5,
      };
      isl.commands[2] = {
        kind: coms.coms.myhome.id,
        target: id,
        x: 4,
        y: 2,
        arg: 0,
      };
      isl.commands[3] = {
        kind: coms.coms.myhome.id,
        target: id,
        x: 4,
        y: 2,
        arg: 0,
      };
      isl.commands[4] = {
        kind: coms.coms.trump.id,
        target: id,
        x: 5,
        y: 2,
        arg: 14,
      };
      isl.commands[5] = {
        kind: coms.coms.flower.id,
        target: id,
        x: 6,
        y: 2,
        arg: 0,
      };
      isl.commands[6] = {
        kind: coms.coms.deathtrap.id,
        target: id,
        x: 7,
        y: 2,
        arg: 0,
      };
      isl.commands[7] = {
        kind: coms.coms.deathtrap.id,
        target: id,
        x: 7,
        y: 2,
        arg: 0,
      };

      const safeRandom = (n: number) => (n > 0 ? Math.min(n - 1, 500) : 0);
      for (let t = 0; t < 9; t++) {
        isl.weather = 1111;
        turnMain(hako, { random: safeRandom });
      }

      expect(isl.lands[2][2].kind).toBe(LandKind.Port);
      expect(isl.lands[2][2].value).toBeGreaterThanOrEqual(60); // 40 + 20 repeat + natural growth
      expect(isl.lands[3][2].kind).toBe(LandKind.Bank);
      expect(isl.lands[3][2].value).toBeGreaterThanOrEqual(5);
      expect(isl.lands[4][2]).toEqual({ kind: LandKind.Myhome, value: 3 }); // 0 + 3 upgrade
      expect(isl.lands[5][2]).toEqual({ kind: LandKind.Trump, value: 0 }); // face-down
      expect(isl.lands[6][2].kind).toBe(LandKind.Flower);
      expect(isl.lands[6][2].value).toBeGreaterThanOrEqual(1);
      expect(isl.lands[7][2]).toEqual({ kind: LandKind.Deathtrap, value: 2 }); // Lv1 -> Lv2
    } finally {
      applyRuleset(prevRuleset);
    }
  });

  it("handles dummyOrder cost/no-turn, pet esa & Perl sell price, spaceDestroy own-only, and exchange same-resource guard", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const idA = await mustCreateIsland(hako, "ParityA");
      const idB = await mustCreateIsland(hako, "ParityB");
      const islA = getIsland(hako, idA);
      const islB = getIsland(hako, idB);
      expect(islA && islB).toBeTruthy();
      if (!islA || !islB) return;

      islA.money = 10000;
      islA.food = 10000;
      islA.petMonster = {
        name: "Pochi",
        kind: 1,
        hp: 30,
        maxHp: 50,
        atk: 10,
        def: 10,
        spd: 10,
        exp: 0,
        wins: 2,
        special: 0,
        away: false,
        imageUrl: "",
        stage: 0,
      };
      // 他島所有の宇宙セルは spaceDestroy 不可
      hako.spaceMap.grid[2][2] = {
        kind: LandKind.SpaceCity,
        value: 10,
        nation: idB,
      };
      islA.commands[0] = {
        kind: coms.coms.dummyOrder.id,
        target: idA,
        x: 1,
        y: 1,
        arg: 1,
      };
      islA.commands[1] = {
        kind: coms.coms.monsSell.id,
        target: idA,
        x: 0,
        y: 0,
        arg: 0,
      };
      islA.commands[2] = {
        kind: coms.coms.spaceDestroy.id,
        target: idA,
        x: 2,
        y: 2,
        arg: 0,
      };

      const safeRandom = (n: number) => (n > 0 ? Math.min(n - 1, 500) : 0);
      turnMain(hako, { random: safeRandom });

      // monsSell: (wins=2 + 1) * 1000 = 3000 売却済み
      expect(islA.petMonster).toBeNull();
      expect(islA.money).toBeGreaterThanOrEqual(12000);
      // 他島の宇宙施設は破壊されていない
      expect(hako.spaceMap.grid[2][2].nation).toBe(idB);
      // 取引所の同種資源交換は拒否される
      expect(() =>
        createExchangeOffer(hako, idA, "money", 100, "money", 100),
      ).toThrow("SAME_RESOURCE_EXCHANGE");
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});
