import { afterEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import { processGameModeTurnEnd } from "../../../src/core/gameMode";
import Hakojima from "../../../src/core/Hakojima";
import {
  bigMonsterSpec,
  encodeBigMonsterValue,
  encodeMonsterValue,
  encodeShipValue,
  estimateIsland,
  monsterSpec,
  shipSpec,
  stepHex,
} from "../../../src/core/hex";
import { lands as LandKind } from "../../../src/core/Island";
import { createNewIsland } from "../../../src/core/islandActions";
import { formatPrize, parsePrize } from "../../../src/core/prize";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { executeCommand } from "../../../src/core/turn/commands";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { processIslandDisastersAndPrizes } from "../../../src/core/turn/disasters";
import { applyQhakoIncome } from "../../../src/core/turn/economy";
import { turnMain } from "../../../src/core/turn/engine";
import { processEachHex } from "../../../src/core/turn/growth";
import { getAegisPool, setAegisPool } from "../../../src/core/turn/missile";
import {
  applyMonsterSei,
  executePetMonsterCommand,
  MONS_BTL_MAX_HP,
  MONS_BTL_MAX_PA,
  MONSTER_BATTLE_SP,
  monSeaCls,
  type PetMonsterExt,
  processPetMonsterBattles,
} from "../../../src/core/turn/monsterBattle";
import { evaluateDepartmentPrizes } from "../../../src/core/turn/qhakoEvents";
import {
  clearKInoraMultiHex,
  computeMissileK,
  kinoraDamage,
  MONSTER_L1,
  MONSTER_L2,
  MONSTER_L3,
  MONSTER_L4,
  MONSTER_L5,
  processQhakoMonsters,
  selectMissileOverloadMonsterKind,
  selectWildMonsterKind,
  spawnKInoraMultiHex,
  spawnMissileOverloadMonster,
} from "../../../src/core/turn/qhakoMonsters";
import {
  COM_SPECIAL_SPP,
  executeShipCommand,
  getShipMeta,
  processQhakoShips,
  type QhakoShipIslandExt,
  restoreUnderTerrain,
  SHIP_SPECS,
  shipAppear,
  shipComeBack,
  shipEvacuation,
} from "../../../src/core/turn/qhakoShips";
import {
  executeOceanCommand,
  executeSpaceCommand,
  getEarthAttackCount,
  getSpaceDis,
  isOceanSeaAround7,
  isSolarWindActive,
  OCEAN_LOG_ID,
  oceanMente,
  placeIslandOnOceanMap,
  processOceanTurn,
  processSpaceTurn,
  SPACE_LOG_ID,
  type SpaceSubmapState,
  spaceEstimate,
  spaceHex,
  syncOceanMap,
} from "../../../src/core/turn/submaps";
import {
  executeUndergroundCommand,
  processUndergroundEconomy,
  restoreSeaBackingTerrain,
} from "../../../src/core/turn/underground";
import {
  en,
  formatLogText,
  getLocale,
  ja,
  type LogEvent,
} from "../../../src/i18n";

async function mustCreateIsland(hako: Hakojima, name: string): Promise<number> {
  const res = await createNewIsland(hako, {
    name,
    password: "pass",
    password2: "pass",
  });
  if (!res.ok) throw new Error(`createNewIsland failed: ${res.err}`);
  return res.id;
}

function mustGetIsland(hako: Hakojima, id: number) {
  const isl = hako.islands.find((i) => i.id === id);
  if (!isl) throw new Error(`island ${id} not found`);
  return isl;
}

describe("Agent-05: Chapter 5 (qhakoMonsters & KInora) Perl parity", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("selects monsters strictly from Perl 5-tier whitelist and MissileK>=30 specials", () => {
    for (let i = 0; i < 20; i++) {
      const r = (n: number) => i % n;
      expect(MONSTER_L1).toContain(selectWildMonsterKind(1000, r));
      expect(MONSTER_L2).toContain(selectWildMonsterKind(2500, r));
      expect(MONSTER_L3).toContain(selectWildMonsterKind(4000, r));
      expect(MONSTER_L4).toContain(selectWildMonsterKind(6000, r));
      expect(MONSTER_L5).toContain(selectWildMonsterKind(8000, r));
    }
    expect(selectMissileOverloadMonsterKind(9969)).toBeNull();
    expect(selectMissileOverloadMonsterKind(9970)).toBe(23); // カネゴン
    expect(selectMissileOverloadMonsterKind(9975)).toBe(30); // 回復いのら
    expect(selectMissileOverloadMonsterKind(9980)).toBe(21); // シーゴースト
    expect(selectMissileOverloadMonsterKind(9985)).toBe(20); // スペースいのら
    expect(selectMissileOverloadMonsterKind(9990)).toBe(18); // 反撃いのら
    expect(selectMissileOverloadMonsterKind(9995)).toBe(17); // タイムボカン
  });

  it("spawns Sea Ghost (kind=21) on hakojs submarine cities (Sea+kind2=Town and Oil>=35) and logs monsterAppear for all 6 MissileK>=30 monsters", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0, disMonster: 5 });

    const cases: Array<{
      rVal: number;
      expectedKind: number;
      seaCityMode?: "sub" | "oil";
    }> = [
      { rVal: 9995, expectedKind: 17 }, // タイムボカン
      { rVal: 9990, expectedKind: 18 }, // 反撃いのら
      { rVal: 9985, expectedKind: 20 }, // スペースいのら
      { rVal: 9980, expectedKind: 21, seaCityMode: "sub" }, // シーゴースト (Sea + kind2=Town)
      { rVal: 9980, expectedKind: 21, seaCityMode: "oil" }, // シーゴースト (Oil lv>=35)
      { rVal: 9975, expectedKind: 30 }, // 回復いのら
      { rVal: 9970, expectedKind: 23 }, // カネゴン
    ];

    for (const tc of cases) {
      const hako = new Hakojima();
      const id = await mustCreateIsland(hako, `Overload_${tc.expectedKind}`);
      const isl = mustGetIsland(hako, id);
      isl.turnsu = 100;
      isl.evil = 100;

      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      // MissileK >= 30 を満たすミサイル基地を配置 (Lv5基地: 発射能力5 * 6 = 30)
      for (let x = 0; x < 6; x++) {
        isl.lands[x][0] = { kind: LandKind.Base, value: 200 };
      }

      if (tc.seaCityMode === "sub") {
        isl.lands[4][4] = {
          kind: LandKind.Sea,
          value: 0,
          kind2: LandKind.Town,
          value2: 45,
        };
      } else if (tc.seaCityMode === "oil") {
        isl.lands[4][4] = { kind: LandKind.Oil, value: 50 };
      } else {
        isl.lands[4][4] = { kind: LandKind.Town, value: 60 };
      }

      const rpx: number[] = [];
      const rpy: number[] = [];
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          rpx.push(x);
          rpy.push(y);
        }
      }

      const appearLogs: Array<{
        monsterKind: number;
        point: [number, number];
        landKind: number;
        landValue: number;
      }> = [];
      const ctx: TurnContext = {
        turn: 50,
        logData: hako.logData,
        islandMemo: { [isl.id]: createIslandMemo() },
        getIsland: (gid) => hako.islands.find((i) => i.id === gid),
        random: (n) => (n === 10000 ? tc.rVal : 0),
        logEvent: (ev) => {
          if (ev.kind === "disaster.monsterAppear") {
            appearLogs.push({
              monsterKind: ev.monsterKind,
              point: ev.point,
              landKind: ev.landKind,
              landValue: ev.landValue,
            });
          }
        },
        pushHistoryEvent: () => {},
        logPrize: () => {},
        enqueueDelayedCommand: () => {},
      };

      processQhakoMonsters(ctx, hako, isl, rpx, rpy);

      // 出現ログが必ず1件出力されること
      expect(appearLogs).toHaveLength(1);
      expect(appearLogs[0].monsterKind).toBe(tc.expectedKind);
      expect(appearLogs[0].point).toEqual([4, 4]);
      if (tc.expectedKind === 21) {
        expect(appearLogs[0].landKind).toBe(LandKind.Oil);
        expect(appearLogs[0].landValue).toBeGreaterThanOrEqual(35);
      } else {
        expect(appearLogs[0].landKind).toBe(LandKind.Town);
        expect(appearLogs[0].landValue).toBe(60);
      }

      // 盤面に該当怪獣が存在すること（移動後を含めて確認）
      const hasMonster = isl.lands
        .flat()
        .some(
          (c) =>
            c.kind === LandKind.Monster &&
            monsterSpec(c.value).kind === tc.expectedKind,
        );
      expect(hasMonster).toBe(true);
    }
  });

  it("moves normal monsters (special=0), applies Kanegon/Rich/Devil/Gluttoness/Space/Split/Deathtrap/Manipulate", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "MonParity");
    const isl = mustGetIsland(hako, id);
    isl.turnsu = 100;
    isl.evil = 10;
    isl.money = 1000;
    isl.food = 100000;

    // 周囲を平地で埋めて移動可能な領域を作成
    for (let x = 2; x <= 12; x++) {
      for (let y = 2; y <= 12; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }

    // 1. 通常怪獣 (kind=1, special=0) が (4,4) から必ず移動する
    isl.lands[4][4] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    // 2. カネゴン (kind=23): 資金+1000 の益獣
    isl.lands[7][7] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(23, 2),
    };
    // 3. デビルいのら (kind=10): 移動元に汚染土壌を残す
    isl.lands[10][4] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(10, 4),
    };
    // 4. グラテネス (kind=22): 食料5%消費
    isl.lands[10][8] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(22, 3),
    };
    // 5. スペースいのら (kind=20): meteo増加
    isl.lands[4][10] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(20, 5),
    };

    // manipulate=2 (右方向) を指定して全怪獣が方向2へ移動することを検証
    (isl as typeof isl & { manipulate?: number }).manipulate = 2;
    const prevMoney = isl.money;
    const prevFood = isl.food;

    turnMain(hako, { random: (n) => (n > 1 ? 1 : 0) });

    // 通常怪獣が (4,4) から方向2=(5,4) へ移動し、(4,4) は荒地に
    expect(isl.lands[4][4].kind).toBe(LandKind.Waste);
    expect(isl.lands[5][4].kind).toBe(LandKind.Monster);
    // カネゴンにより資金が +1000 増加していること
    expect(isl.money).toBeGreaterThanOrEqual(prevMoney + 1000);
    // デビルいのらが移動元に汚染土壌を残していること
    expect(isl.lands[10][4].kind).toBe(LandKind.Osen);
    // グラテネスが食料5%以上消費していること
    expect(isl.food).toBeLessThanOrEqual(prevFood - 4000);
    // スペースいのらが meteo を加算していること
    expect((isl as typeof isl & { meteo?: number }).meteo).toBeGreaterThan(0);

    // 6. デストラップ Lv1 はミサイル怪獣(18)無効・通常怪獣HP>3は-2ダメージ（討伐賞なし）
    const hako2 = new Hakojima();
    const id2 = await mustCreateIsland(hako2, "TrapTest");
    const isl2 = mustGetIsland(hako2, id2);
    isl2.turnsu = 100;
    isl2.evil = 10;
    for (let x = 2; x <= 10; x++) {
      for (let y = 2; y <= 10; y++) {
        isl2.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    isl2.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(18, 5), // 反撃いのら
    };
    const nextPt = stepHex(5, 5, 2);
    isl2.lands[nextPt.sx][nextPt.sy] = { kind: LandKind.Deathtrap, value: 2 };
    // 分裂いのら(27, HP=6)
    isl2.lands[5][8] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(27, 6),
    };
    (isl2 as typeof isl2 & { manipulate?: number }).manipulate = 2;

    // random(2) === 0 で分裂発動
    turnMain(hako2, { random: (n) => (n === 2 ? 0 : Math.min(n - 1, 500)) });

    // 反撃いのらはLv2デストラップを無効化して生存
    expect(isl2.lands[nextPt.sx][nextPt.sy].kind).toBe(LandKind.Monster);
    expect(monsterSpec(isl2.lands[nextPt.sx][nextPt.sy].value).hp).toBe(5);
    // 分裂いのらは元マスと移動先に HP=3 ずつ分裂
    const splitDest = stepHex(5, 8, 2);
    expect(isl2.lands[5][8].kind).toBe(LandKind.Monster);
    expect(isl2.lands[splitDest.sx][splitDest.sy].kind).toBe(LandKind.Monster);
    expect(monsterSpec(isl2.lands[5][8].value).hp).toBe(3);
    expect(monsterSpec(isl2.lands[splitDest.sx][splitDest.sy].value).hp).toBe(
      3,
    );

    // computeMissileK check
    isl2.lands[2][2] = { kind: LandKind.Base, value: 0 };
    expect(computeMissileK(isl2)).toBeGreaterThanOrEqual(1);
  });

  it("spawns 7-hex KInora without encoding overflow, restores Sea/Shoal/Waste on clear, aggregates kinoraDamage, and awards golden age on defeat", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "KInoraIsl");
    const isl = mustGetIsland(hako, id);
    isl.turnsu = 100;
    isl.evil = 10;
    isl.money = 1000;

    // 中心(6,6)=陸、周囲に海(0)・浅瀬(1)・陸(2)を混在させる
    isl.lands[6][6] = { kind: LandKind.Town, value: 50 };
    const p1 = stepHex(6, 6, 1);
    const p2 = stepHex(6, 6, 2);
    const p3 = stepHex(6, 6, 3);
    isl.lands[p1.sx][p1.sy] = { kind: LandKind.Sea, value: 0 };
    isl.lands[p2.sx][p2.sy] = { kind: LandKind.Sea, value: 1 };
    isl.lands[p3.sx][p3.sy] = { kind: LandKind.Farm, value: 20 };

    spawnKInoraMultiHex(isl, 6, 6, 5, 10);

    // 7マスすべて KInora かつ桁あふれなし
    expect(isl.lands[6][6].kind).toBe(LandKind.KInora);
    const centerSpec = bigMonsterSpec(isl.lands[6][6].value);
    expect(centerSpec.limit).toBe(5);
    expect(centerSpec.hp).toBe(10);
    expect(centerSpec.landKind).toBe(2);
    expect(centerSpec.pos).toBe(0);

    expect(bigMonsterSpec(isl.lands[p1.sx][p1.sy].value)).toMatchObject({
      landKind: 0,
      pos: 1,
    });
    expect(bigMonsterSpec(isl.lands[p2.sx][p2.sy].value)).toMatchObject({
      landKind: 1,
      pos: 2,
    });
    expect(bigMonsterSpec(isl.lands[p3.sx][p3.sy].value)).toMatchObject({
      landKind: 2,
      pos: 3,
    });

    // kinoraDamage: 外周(pos=1)を叩くと中心HPが減る
    expect(kinoraDamage(isl.lands, p1.sx, p1.sy, 1, 3)).toBe(true);
    expect(bigMonsterSpec(isl.lands[6][6].value).hp).toBe(7);

    // clearKInoraMultiHex: 海・浅瀬・荒地が正確に復元される
    clearKInoraMultiHex(isl);
    expect(isl.lands[p1.sx][p1.sy]).toEqual({ kind: LandKind.Sea, value: 0 });
    expect(isl.lands[p2.sx][p2.sy]).toEqual({ kind: LandKind.Sea, value: 1 });
    expect(isl.lands[p3.sx][p3.sy]).toEqual({ kind: LandKind.Waste, value: 0 });
    expect(isl.lands[6][6]).toEqual({ kind: LandKind.Waste, value: 0 });

    // 外周ダメージ合算で撃破 -> 資金+20000・bit11賞・黄金期(evil=20000)
    spawnKInoraMultiHex(isl, 6, 6, 5, 2);
    // 外周 p1 にダメージ 2 (= 200) を加算 + lastKInoraDamageId設定
    isl.lands[p1.sx][p1.sy].value = encodeBigMonsterValue(0, 2, 0, 1);
    (isl as { lastKInoraDamageId?: number }).lastKInoraDamageId = id;
    const moneyBefore = isl.money;
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    expect(isl.money).toBeGreaterThanOrEqual(moneyBefore + 20000);
    expect(isl.evil).toBe(20000);
    expect((parsePrize(isl.prize).flags & (1 << 11)) !== 0).toBe(true);
  });
});

describe("Agent-05: Chapter 5 (monsterBattle) Perl parity", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("handles MonSeaCls evolution, MonsterSei growth, non-turn Egg/Train vs turn-consuming Feed", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "PetEvo");
    const isl = mustGetIsland(hako, id);
    isl.money = 50000;

    // MonSeaCls unit check
    expect(monSeaCls(2, 1)).toBe(6); // サンジラ(grp1,cls1) -> クジラ(grp1,cls2)
    expect(monSeaCls(6, 2)).toBe(2); // クジラ(grp1,cls2) -> サンジラ(grp1,cls1)
    expect(monSeaCls(6, 3)).toBe(2); // grp1のcls1 -> サンジラ(2)

    // MonsterSei unit check
    expect(applyMonsterSei(1, [3, 3, 0, 3, 3])).toEqual([4, 4, 0, 4, 4]);
    expect(applyMonsterSei(4, [3, 3, 0, 3, 3])).toEqual([3, 3, 2, 3, 3]);

    // 卵購入(非消費: return 0) & 模擬訓練(非消費: return 0) & 餌やり(消費: return 1)
    const mockCtx = {
      turn: 1,
      logData: hako.logData,
      islandMemo: {},
      getIsland: (i: number) => hako.islands.find((x) => x.id === i),
      random: (n: number) => (n > 0 ? 0 : 0),
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    const rEgg = executePetMonsterCommand(
      mockCtx,
      isl,
      { kind: coms.coms.monsEgg.id, target: id, x: 0, y: 0, arg: 0 },
      1000,
    );
    expect(rEgg).toBe(1);
    expect(isl.petMonster?.kind).toBe(1); // 初期種族=いのら(1)

    const rTrain = executePetMonsterCommand(
      mockCtx,
      isl,
      { kind: coms.coms.monsTrain.id, target: id, x: 0, y: 0, arg: 0 },
      500,
    );
    expect(rTrain).toBe(0);

    // 餌(クジラ=6, grp1, cls2)を与えると MonSeaCls(6,3)=サンジラ(2) へ進化＆ターン消費(return 1)
    isl.esa = 6;
    const rFeed = executePetMonsterCommand(
      mockCtx,
      isl,
      { kind: coms.coms.monsFeed.id, target: id, x: 0, y: 0, arg: 0 },
      500,
    );
    expect(rFeed).toBe(1);
    expect(isl.petMonster?.kind).toBe(2);
    expect(isl.petMonster?.special).toBe(MONSTER_BATTLE_SP[2]);
    expect(isl.esa).toBe(0);
  });

  it("runs AGI/SKL combat, special 10 nullify, loser growth & full heal, and period-win Monster Cup reset", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "CupA");
    const idB = await mustCreateIsland(hako, "CupB");
    const islA = mustGetIsland(hako, idA);
    islA.turnsu = 100;
    islA.evil = 10;
    const islB = mustGetIsland(hako, idB);

    const petA: PetMonsterExt = {
      name: "Devil",
      imageUrl: "",
      kind: 10, // デビルいのら (SP=10 能力無効, STR=13)
      hp: 30,
      maxHp: 30,
      atk: 15,
      def: 5,
      spd: 5,
      skl: 4,
      exp: 0,
      stage: 0,
      special: 10,
      away: true,
      wins: 0,
      winh: 0,
      loses: 0,
    };
    const petB: PetMonsterExt = {
      name: "Kujira",
      imageUrl: "",
      kind: 6, // クジラ (SP=2 奇数硬化だが、SP=10で無効化される)
      hp: 5,
      maxHp: 25,
      atk: 2,
      def: 1,
      spd: 1,
      skl: 1,
      exp: 0,
      stage: 0,
      special: 2,
      away: true,
      wins: 0,
      winh: 0,
      loses: 0,
    };
    islA.petMonster = petA;
    islB.petMonster = petB;

    const mockCtx = {
      turn: 99, // 奇数ターンでもSP=10によりクジラの奇数硬化が無効化される
      logData: hako.logData,
      islandMemo: {},
      getIsland: (i: number) => hako.islands.find((x) => x.id === i),
      random: (n: number) => (n > 0 ? n - 1 : 0),
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    processPetMonsterBattles(mockCtx, hako, (n) => (n > 0 ? n - 1 : 0));

    // A勝利、両者とも帰還＆HP全回復、敗者Bも maxHp 成長上限内
    expect(petA.wins).toBe(1);
    expect(petA.winh).toBe(1);
    expect(petA.away).toBe(false);
    expect(petA.hp).toBe(petA.maxHp);
    expect(petB.away).toBe(false);
    expect(petB.hp).toBe(petB.maxHp);
    expect(petB.maxHp).toBeLessThanOrEqual(MONS_BTL_MAX_HP);
    expect(
      petA.atk + petA.def + petA.spd + (petA.skl ?? 0),
    ).toBeLessThanOrEqual(MONS_BTL_MAX_PA + 4);

    // 100ターン目で怪獣杯表彰 (Perl: winh >= 3 で怪獣記念碑付与 & winhリセット)
    petA.winh = 3;
    const cupCtx = { ...mockCtx, turn: 100 };
    processPetMonsterBattles(cupCtx, hako, () => 0);
    expect(islA.presents[10]).toBeGreaterThanOrEqual(1);
    expect(petA.winh).toBe(0);
  });
});

describe("Agent-05: Chapter 6 (qhakoShips) Perl parity", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("matches Perl init-game.cgi SHIP_SPECS, perimeter shipAppear, and shipEvacuation", async () => {
    applyRuleset("qhako");
    expect(SHIP_SPECS.length).toBe(14);
    expect(getShipMeta(LandKind.TreasureS)?.sellPrice).toBe(9999);
    expect(getShipMeta(LandKind.Pirate)?.sellPrice).toBe(2000);
    expect(getShipMeta(LandKind.Pirate)?.hp).toBe(3);
    expect(getShipMeta(LandKind.WingDragon)?.kai).toBe(1);
    expect(getShipMeta(LandKind.WingDragon)?.ex).toBe(60);
    expect(getShipMeta(LandKind.ProbeShip)?.moneyCost).toBe(100);
    expect(getShipMeta(LandKind.ProbeShip)?.foodCost).toBe(100);
    expect(getShipMeta(LandKind.AegisShip)?.moneyCost).toBe(50);

    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "ShipEdge");
    const isl = mustGetIsland(hako, id);
    const max = settings.islandSize - 1;
    const p0 = shipAppear(isl.lands, 0);
    const p1 = shipAppear(isl.lands, 1);
    const p2 = shipAppear(isl.lands, 2);
    const p3 = shipAppear(isl.lands, 3);
    expect(p0.sx).toBe(max);
    expect(p1.sy).toBe(max);
    expect(p2.sx).toBe(0);
    expect(p3.sy).toBe(0);

    const evacDirs = shipEvacuation(2, 2, () => 0);
    expect(evacDirs.length).toBeGreaterThan(0);
  });

  it("handles UN pirate kill, ownerless wreck, defense +1 heal, Pirate hijack/plunder, Fishing capture, IceFloe sinking Titanic, and perimeter evacuation", async () => {
    applyRuleset("qhako", { unProtectionTurns: 20 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "FleetA");
    const idB = await mustCreateIsland(hako, "FleetB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    // 1. 国連保護中の海賊船成敗 & 存在しない所有島の遭難
    islA.turnsu = 1;
    islA.evil = 0;
    islA.lands[0][0] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 3, 0),
      kind2: LandKind.Sea,
      value2: 0,
    };
    islA.lands[0][2] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(2, 1, 88), // 存在しない島ID=88
      kind2: LandKind.Sea,
      value2: 0,
    };
    // 自島イージス艦(防御 order=2, HP=1 -> 2へ回復)
    islA.lands[0][4] = {
      kind: LandKind.AegisShip,
      value: encodeShipValue(2, 1, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    islA.money = 1000;
    islA.food = 10000;

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(islA.lands[0][0].kind).toBe(LandKind.Sea);
    expect(islA.lands[0][2].kind).toBe(LandKind.Sea);
    expect(islA.lands[0][4].kind).toBe(LandKind.AegisShip);
    expect(shipSpec(islA.lands[0][4].value).hp).toBe(2);

    // 2. 国連保護解除後: 擬装海賊船の民間船乗っ取り・漁船の流氷拿捕・流氷の豪華客船沈没・外周撤退帰還
    islB.turnsu = 100;
    islB.evil = 50;
    islB.money = 5000;
    islB.food = 10000;
    islA.turnsu = 100;
    islA.evil = 50;

    // 擬装海賊船(owner=idA)の隣にB島の小型漁船 -> 乗っ取りで owner=idA になる
    islB.lands[0][1] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(2, 3, idA), // 防御中は乗っ取りしないので order=1 にする
      kind2: LandKind.Sea,
      value2: 0,
    };
    islB.lands[0][1].value = encodeShipValue(1, 3, idA);
    islB.lands[0][2] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(2, 1, idB),
      kind2: LandKind.Sea,
      value2: 0,
    };

    // 漁船(order=0:特殊, owner=idB) の隣に無所属の流氷 -> 拿捕されて owner=idB
    islB.lands[14][1] = {
      kind: LandKind.FishMShip,
      value: encodeShipValue(0, 2, idB),
      kind2: LandKind.Sea,
      value2: 0,
    };
    islB.lands[14][2] = {
      kind: LandKind.IceFloe,
      value: encodeShipValue(2, 1, 0),
      kind2: LandKind.Sea,
      value2: 0,
    };

    // 外周(0,10)にいるA島の大型漁船に撤退指令(order=3) -> A島外周へ生還(order=2)
    islB.lands[0][10] = {
      kind: LandKind.FishLShip,
      value: encodeShipValue(3, 3, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    // B島(0,2)の漁船はA島に乗っ取られた
    expect(shipSpec(islB.lands[0][2].value).ownerId).toBe(idA);
    // B島(14,2)の流氷はB島に拿捕された
    expect(shipSpec(islB.lands[14][2].value).ownerId).toBe(idB);
    // B島(0,10)から撤退した大型漁船がA島外周へ生還している
    expect(islB.lands[0][10].kind).toBe(LandKind.Sea);
    const returnedOnA = islA.lands.some((col) =>
      col.some(
        (c) =>
          c.kind === LandKind.FishLShip &&
          shipSpec(c.value).ownerId === idA &&
          shipSpec(c.value).order === 2,
      ),
    );
    expect(returnedOnA).toBe(true);
  });
});

function makeSubmapCtx(
  hako: Hakojima,
  randomFn: (n: number) => number,
): TurnContext {
  const islandMemo: TurnContext["islandMemo"] = {};
  for (const isl of hako.islands) {
    islandMemo[isl.id] = createIslandMemo();
    islandMemo[isl.id].oldPop = isl.pop;
  }
  return {
    turn: hako.islandTurn,
    logData: hako.logData,
    islandMemo,
    oceanMap: hako.oceanMap,
    spaceMap: hako.spaceMap,
    getAllIslands: () => hako.islands,
    getIsland: (id) => hako.islands.find((i) => i.id === id),
    random: randomFn,
    logEvent: (event, id, targetId = 0, mode = "public") =>
      hako.logData.pushEvent(event, hako.islandTurn, id, targetId, mode),
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: () => {},
  };
}

function grantSpacePrize(isl: { prize: string }): void {
  const p = parsePrize(isl.prize);
  p.flags |= 512;
  isl.prize = formatPrize(p);
}

describe("Agent-05: Group 1 - Space map Perl parity (submaps.ts)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("persists solar wind on spaceMap without WeakMap, disables satellites & space king during solar wind, and runs two-phase spaceEstimate(0)/(1)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SolarIsl");
    const isl = mustGetIsland(hako, id);
    isl.pop = 500;
    isl.money = 10000;
    hako.islandTurn = 20;
    hako.spaceMap.solarWindTurn = 20;
    hako.spaceMap.grid[2][2] = {
      kind: LandKind.SpaceSatellite,
      value: 0,
      value2: 100,
      nation: id,
    };
    isl.satellites[0] = 1;

    const ctx = makeSubmapCtx(hako, () => 0);
    spaceEstimate(ctx, hako, 0, () => 0);

    // 太陽風が永続フィールド上で有効化され、solarWindTurn は開始ターンのまま保持される
    expect(isSolarWindActive(hako.spaceMap)).toBe(true);
    expect(hako.spaceMap.solarWindTurn).toBe(20);
    // 太陽風中は宇宙衛星が無効化され、宇宙王(spa)からも除外される
    expect(isl.satellites[0]).toBe(0);
    spaceEstimate(ctx, hako, 1, () => 0);
    expect((hako.spaceMap as SpaceSubmapState).space).toBe(0);

    // JSON 永続化往復後も太陽風状態が保持される (WeakMap 解消)
    const cloned = JSON.parse(
      JSON.stringify(hako.spaceMap),
    ) as SpaceSubmapState;
    expect(isSolarWindActive(cloned)).toBe(true);

    // 9ターン経過後 (solarWindTurn < turn - 8) に収束すると衛星と宇宙王スコアが復活する
    hako.islandTurn = 29;
    const ctxEnd = makeSubmapCtx(hako, () => 0);
    spaceEstimate(ctxEnd, hako, 0, () => 0);
    expect(isSolarWindActive(hako.spaceMap)).toBe(false);
    expect(isl.satellites[0]).toBe(1);
    spaceEstimate(ctxEnd, hako, 1, () => 0);
    // 宇宙資産点は開始時 200 + 終了時 200 の合計 (Perl hako-turn.cgi:9024-9068, 9590)
    expect(String((hako.spaceMap as SpaceSubmapState).space)).toContain(
      `${id},400`,
    );
  });

  it("computes detailed space dissatisfaction ($di), space food balance, 5x efficiency, and anomaly reset", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SpaceEco");
    const isl = mustGetIsland(hako, id);
    isl.pop = 200; // spop=100 -> pop < spop*3 (+7), no farm (+4), damage=0 (-3) => di=+8
    isl.money = 1000;
    hako.islandTurn = 20;
    hako.spaceMap.solarWindTurn = 100;

    hako.spaceMap.grid[2][2] = {
      kind: LandKind.SpaceCity,
      value: 100,
      value2: 10,
      nation: id,
    };
    hako.spaceMap.grid[2][3] = {
      kind: LandKind.SpaceFactory,
      value: 500, // 5x効率 (100 * 5 = 500) で全500が稼働し 500 * 5 = 2500億収入
      value2: 0,
      nation: id,
    };
    // 異常値セル (value > 500, Monster > 4000)
    hako.spaceMap.grid[3][3] = {
      kind: LandKind.SpaceFactory,
      value: 999,
      value2: 50,
      nation: id,
    };
    hako.spaceMap.grid[3][4] = {
      kind: LandKind.Monster,
      value: 5000,
      value2: 0,
      nation: 0,
    };

    const ctx = makeSubmapCtx(hako, (n) => (n > 0 ? n - 1 : 0));
    spaceEstimate(ctx, hako, 0, (n) => (n > 0 ? n - 1 : 0));

    // 異常値が完成ユニット (SpaceUnit lv=10) にリセットされていること
    expect(hako.spaceMap.grid[3][3]).toEqual({
      kind: LandKind.SpaceUnit,
      value: 10,
      value2: 0,
      nation: 0,
    });
    expect(hako.spaceMap.grid[3][4]).toEqual({
      kind: LandKind.SpaceUnit,
      value: 10,
      value2: 0,
      nation: 0,
    });

    // 宇宙食料収支: farm=0 -> foodP=0, pop=100 -> foodC=20, food=-20
    const sp = hako.spaceMap as SpaceSubmapState;
    expect(sp.foodP).toBe(0);
    expect(sp.foodC).toBe(Math.trunc(100 * settings.eatenFood));
    expect(sp.food).toBe(-Math.trunc(100 * settings.eatenFood));

    // 5倍稼働倍率で工場 500 規模全稼働 -> +2500億
    spaceHex(ctx, hako, (n) => (n === 1000000 ? 999999 : n === 100 ? 99 : 0));
    expect(isl.money).toBe(3500);

    // mode=1 で詳細不満度 $di (+7 +4 -3 = +8) が加算される
    spaceEstimate(ctx, hako, 1, () => 0);
    expect(hako.spaceMap.grid[2][2].value2).toBe(18);
  });

  it("charges 1000 money on spaceFood and adds to shared space food, slides back 4 space build commands, consumes weapon in war mode, and syncs satellites", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "CmdA");
    const idB = await mustCreateIsland(hako, "CmdB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    grantSpacePrize(islA);
    islA.money = 10000;
    islA.food = 500;
    islA.weapon = 100;
    hako.islandTurn = 20;
    hako.spaceMap.solarWindTurn = 100;

    const ctx = makeSubmapCtx(hako, () => 0);

    // 1. 宇宙食料打上げ: 資金1000消費 + 共有食料庫へ +300
    const foodRes = executeSpaceCommand(
      ctx,
      islA,
      { kind: coms.coms.spaceFood.id, target: idA, x: 2, y: 2, arg: 3 },
      coms.coms.spaceFood.cost,
    );
    expect(foodRes).toBe(1);
    expect(islA.money).toBe(9000);
    expect(islA.food).toBe(200);
    expect((hako.spaceMap as SpaceSubmapState).food).toBe(300);

    // 2. 宇宙建設4コマンドの回数付き差し戻し (arg=3 -> 先頭に arg=2)
    islA.commands = [];
    const buildRes = executeSpaceCommand(
      ctx,
      islA,
      { kind: coms.coms.spaceLaunch.id, target: idA, x: 4, y: 4, arg: 3 },
      coms.coms.spaceLaunch.cost,
    );
    expect(buildRes).toBe(1);
    expect(islA.commands[0]?.kind).toBe(coms.coms.spaceLaunch.id);
    expect(islA.commands[0]?.arg).toBe(2);

    // 3. 衛星占領。island.satellites は開始時の値のまま (Perl hako-turn.cgi:3856-3858, 9055-9063)
    hako.spaceMap.grid[5][5] = {
      kind: LandKind.SpaceSatellite,
      value: 2,
      value2: 100,
      nation: idB,
    };
    islB.satellites[2] = 1;
    islA.satellites[2] = 0;
    const occRes = executeSpaceCommand(
      ctx,
      islA,
      { kind: coms.coms.spaceOccupy.id, target: idA, x: 5, y: 5, arg: 0 },
      coms.coms.spaceOccupy.cost,
    );
    expect(occRes).toBe(1);
    expect(islB.satellites[2]).toBe(1);
    expect(islA.satellites[2]).toBe(0);

    // 4. 戦争モード時の宇宙/海域ミサイル兵器消費 (cost < 500 -> int(cost / 10))
    settings.gameMode = "war";
    hako.spaceMap.grid[1][1] = {
      kind: LandKind.SpaceBase,
      value: 0,
      nation: idA,
    };
    const moneyBeforeWar = islA.money;
    const weaponBeforeWar = islA.weapon;
    const smRes = executeSpaceCommand(
      makeSubmapCtx(hako, (n) => (n === 2 ? 1 : 0)),
      islA,
      { kind: coms.coms.spaceMissilePP.id, target: idA, x: 3, y: 3, arg: 1 },
      200,
    );
    expect(smRes).toBe(1);
    expect(islA.money).toBe(moneyBeforeWar);
    expect(islA.weapon).toBe(weaponBeforeWar - 20);

    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };
    const omRes = executeOceanCommand(
      makeSubmapCtx(hako, () => 0),
      islA,
      { kind: coms.coms.oceanMissilePP.id, target: idA, x: 3, y: 3, arg: 1 },
      50,
    );
    expect(omRes).toBe(1);
    expect(islA.money).toBe(moneyBeforeWar);
    expect(islA.weapon).toBe(weaponBeforeWar - 20 - 5);
  });

  it("handles space monster Earth attack (HearthAttack), SpaceDefence self-destruct, disSHugeMeteo=25*area, and area/sea-linked monster spawns", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "EarthDef");
    const isl = mustGetIsland(hako, id);
    hako.islandTurn = 20;
    hako.spaceMap.solarWindTurn = 100;

    // 1. 宇宙防衛施設を踏んだ宇宙怪獣の自衛自爆 (wideDamageSpace mode=0 -> 消滅)
    hako.spaceMap.grid[4][7] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(32, 5),
    };
    hako.spaceMap.grid[5][7] = {
      kind: LandKind.SpaceDefence,
      value: 0,
      nation: id,
    };
    // random(4)=1 (!==0), random(3)=0 (horizontal -> dir=2 right toward Earth(7,7))
    const defCtx = makeSubmapCtx(hako, (n) => (n === 4 ? 1 : 0));
    processSpaceTurn(defCtx, hako, (n) => (n === 4 ? 1 : 0));
    expect(hako.spaceMap.grid[4][7].kind).toBe(LandKind.Sea);
    expect(hako.spaceMap.grid[5][7].kind).toBe(LandKind.Sea);

    // 2. 地球(7,7)の左隣(6,7)から宇宙怪獣が地球到達 -> HearthAttack++
    hako.islandTurn = 21;
    hako.spaceMap.grid[6][7] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(32, 5),
    };
    const earthCtx = makeSubmapCtx(hako, (n) => (n === 4 ? 1 : 0));
    processSpaceTurn(earthCtx, hako, (n) => (n === 4 ? 1 : 0));
    expect(getEarthAttackCount(hako.spaceMap)).toBe(1);
    expect(hako.spaceMap.grid[6][7].kind).toBe(LandKind.Sea);

    // 3. 宇宙巨大隕石確率: 25 * area (area=1 -> 24 < 25 で発動)
    hako.islandTurn = 22;
    for (let x = 0; x < hako.spaceMap.size; x++) {
      for (let y = 0; y < hako.spaceMap.size; y++) {
        if (x === 7 && y === 7) continue;
        hako.spaceMap.grid[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    hako.spaceMap.grid[2][2] = {
      kind: LandKind.SpaceFactory,
      value: 50,
      value2: 40,
      nation: id,
    };
    const meteoCtx = makeSubmapCtx(hako, (n) => (n === 1000000 ? 24 : n - 1));
    processSpaceTurn(meteoCtx, hako, (n) => (n === 1000000 ? 24 : n - 1));
    expect(hako.spaceMap.grid[2][2].kind).toBe(LandKind.Sea);

    // 4. 海域怪獣出現: random(8000) === 1 で海マスに出現
    for (let x = 0; x < hako.oceanMap.size; x++) {
      for (let y = 0; y < hako.oceanMap.size; y++) {
        hako.oceanMap.grid[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    let spawnedOnce = false;
    const oceanRng = (n: number) => {
      if (n === 8000 && !spawnedOnce) {
        spawnedOnce = true;
        return 1;
      }
      return 0;
    };
    const oceanCtx = makeSubmapCtx(hako, oceanRng);
    processOceanTurn(oceanCtx, hako, oceanRng);
    const oceanMons = hako.oceanMap.grid
      .flat()
      .filter((c) => c.kind === LandKind.OceanMonster).length;
    expect(oceanMons).toBe(1);
    void isl;
  });
});

describe("Agent-05: Group 2 - Ocean & Underground/Dokan Perl parity (submaps.ts & underground.ts)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("applies Ocean PP err=7, shield-0 Meteo+=5 without instant waste, preserves OceanIsland, and clears other ocean tiles", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "OceanA");
    const idB = await mustCreateIsland(hako, "OceanB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.money = 50000;
    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };
    islB.turnsu = 100;
    islB.evil = 100;

    // 1. シールド0の他島へ海域ミサイル命中 -> 99%で Meteo += 5 (即時5マス荒地化はしない)
    hako.oceanMap.grid[3][3] = {
      kind: LandKind.OceanPlayer,
      value: idB,
      value2: 0,
    };
    const wasteBefore = islB.lands
      .flat()
      .filter((c) => c.kind === LandKind.Waste).length;
    const ctxHit = makeSubmapCtx(hako, (n) => (n === 100 ? 50 : 0));
    const res1 = executeOceanCommand(
      ctxHit,
      islA,
      { kind: coms.coms.oceanMissilePP.id, target: idB, x: 3, y: 3, arg: 1 },
      50,
    );
    expect(res1).toBe(1);
    expect((islB as typeof islB & { meteo?: number }).meteo).toBe(5);
    const wasteAfter = islB.lands
      .flat()
      .filter((c) => c.kind === LandKind.Waste).length;
    expect(wasteAfter).toBe(wasteBefore);

    // 2. 海域PPミサイル誤差 err=7 (random(7)=1 -> 隣接ヘクスへ着弾)
    const adj = stepHex(5, 5, 1);
    hako.oceanMap.grid[adj.sx][adj.sy] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(0, 3, idB),
    };
    const ctxErr = makeSubmapCtx(hako, (n) => (n === 7 ? 1 : 0));
    const res2 = executeOceanCommand(
      ctxErr,
      islA,
      { kind: coms.coms.oceanMissilePP.id, target: idB, x: 5, y: 5, arg: 1 },
      50,
    );
    expect(res2).toBe(1);
    // その他地形（艦船）は海(Sea)へ消去される
    expect(hako.oceanMap.grid[adj.sx][adj.sy].kind).toBe(LandKind.Sea);

    // 3. 無人島 (OceanIsland=71) は空中爆破扱いとなり消去されない
    hako.oceanMap.grid[6][6] = { kind: LandKind.OceanIsland, value: 0 };
    const res3 = executeOceanCommand(
      makeSubmapCtx(hako, () => 0),
      islA,
      { kind: coms.coms.oceanMissilePP.id, target: idB, x: 6, y: 6, arg: 1 },
      50,
    );
    expect(res3).toBe(1);
    expect(hako.oceanMap.grid[6][6].kind).toBe(LandKind.OceanIsland);
  });

  it("restores Sea backing terrain (kind2/value2), enforces ugBuild facility initial values & 3x oil cost, and prevents Dokan firing count inflation", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "UgParity");
    const isl = mustGetIsland(hako, id);
    isl.money = 10000;
    isl.food = 5000;
    isl.lands[4][4] = { kind: LandKind.Plains, value: 0 };

    // 1. 海地形の裏地形 (kind2/value2) 自動復帰
    isl.lands[2][2] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Sbase,
      value2: 40,
    };
    restoreSeaBackingTerrain(isl);
    expect(isl.lands[2][2].kind).toBe(LandKind.Sbase);
    expect(isl.lands[2][2].value).toBe(40);
    expect(isl.lands[2][2].kind2).toBe(LandKind.Sea);
    expect(isl.lands[2][2].value2).toBe(0);

    const ctx = makeSubmapCtx(hako, () => 0);

    // 2. 土管建設 + 地下施設建設（施設別初期値・arg>=4は合成石油で3倍コスト2400億）
    expect(
      executeUndergroundCommand(
        ctx,
        isl,
        { kind: coms.coms.dokan.id, target: id, x: 4, y: 4, arg: 0 },
        coms.coms.dokan.cost,
      ),
    ).toBe(1);

    // arg=0 -> 地下都市 value=1
    expect(
      executeUndergroundCommand(
        ctx,
        isl,
        {
          kind: coms.coms.ugBuild.id,
          target: id,
          x: 4,
          y: 4,
          arg: 0,
          tx: 0,
          ty: 1,
        },
        800,
      ),
    ).toBe(1);
    expect(isl.underground[0].grid[0][1]).toEqual({ kind: 4, value: 1 });

    // arg=2 -> 地下工場 value=30
    expect(
      executeUndergroundCommand(
        ctx,
        isl,
        {
          kind: coms.coms.ugBuild.id,
          target: id,
          x: 4,
          y: 4,
          arg: 2,
          tx: 0,
          ty: 2,
        },
        800,
      ),
    ).toBe(1);
    expect(isl.underground[0].grid[0][2]).toEqual({ kind: 6, value: 30 });

    // arg=3 -> 地下基地 value=0 & 地上土管 value++
    expect(
      executeUndergroundCommand(
        ctx,
        isl,
        {
          kind: coms.coms.ugBuild.id,
          target: id,
          x: 4,
          y: 4,
          arg: 3,
          tx: 2,
          ty: 1,
        },
        800,
      ),
    ).toBe(1);
    expect(isl.underground[0].grid[2][1]).toEqual({ kind: 7, value: 0 });
    expect(isl.lands[4][4].value).toBe(1);

    // arg=5 (旧arg%5周回なら地下都市だった) -> Perl準拠で合成石油工場(kind=8, value=30, コスト3倍=2400)
    const moneyBeforeOil = isl.money;
    expect(
      executeUndergroundCommand(
        ctx,
        isl,
        {
          kind: coms.coms.ugBuild.id,
          target: id,
          x: 4,
          y: 4,
          arg: 5,
          tx: 2,
          ty: 2,
        },
        800,
      ),
    ).toBe(1);
    expect(isl.underground[0].grid[2][2]).toEqual({ kind: 8, value: 30 });
    expect(isl.money).toBe(moneyBeforeOil - 2400);

    // 資金不足 (< 2400) の合成石油工場は拒否される
    isl.money = 2000;
    expect(
      executeUndergroundCommand(
        ctx,
        isl,
        {
          kind: coms.coms.ugBuild.id,
          target: id,
          x: 4,
          y: 4,
          arg: 4,
          tx: 2,
          ty: 2,
        },
        800,
      ),
    ).toBe(0);

    // 地下基地を他施設で上書きすると地上土管 value--
    isl.money = 5000;
    expect(
      executeUndergroundCommand(
        ctx,
        isl,
        {
          kind: coms.coms.ugBuild.id,
          target: id,
          x: 4,
          y: 4,
          arg: 1,
          tx: 2,
          ty: 1,
        },
        800,
      ),
    ).toBe(1);
    expect(isl.lands[4][4].value).toBe(0);

    // 3. 土管の毎ターン値リセット (int(value / 100)) で発射数が累積膨張しない
    executeUndergroundCommand(
      ctx,
      isl,
      {
        kind: coms.coms.ugBuild.id,
        target: id,
        x: 4,
        y: 4,
        arg: 3,
        tx: 2,
        ty: 1,
      },
      800,
    );
    processUndergroundEconomy(ctx, isl, { strictPerl: true });
    processUndergroundEconomy(ctx, isl, { strictPerl: true });
    processUndergroundEconomy(ctx, isl, { strictPerl: true });
    // 地下基地1基なので3ターン経過後も value=1 のまま（3に膨張しない）
    expect(isl.lands[4][4].value).toBe(1);
  });

  it("auto-logs Forest on dokan build, clears underground coords on Dokan loss, and reuses destroyed slots", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "DokanReuse");
    const isl = mustGetIsland(hako, id);
    isl.money = 50000;
    const ctx = makeSubmapCtx(hako, () => 0);

    // 1. 森マスの自動伐採 (+treeValue * lv) 後に土管建設
    isl.lands[1][1] = { kind: LandKind.Forest, value: 20 };
    const moneyBeforeForest = isl.money;
    expect(
      executeUndergroundCommand(
        ctx,
        isl,
        { kind: coms.coms.dokan.id, target: id, x: 1, y: 1, arg: 0 },
        500,
      ),
    ).toBe(1);
    expect(isl.lands[1][1].kind).toBe(LandKind.Dokan);
    expect(isl.money).toBe(moneyBeforeForest + settings.treeValue * 20 - 500);

    // 残り4スロットを埋めて満杯 (5スロット) にする
    for (let i = 2; i <= 5; i++) {
      isl.lands[1][i] = { kind: LandKind.Plains, value: 0 };
      expect(
        executeUndergroundCommand(
          ctx,
          isl,
          { kind: coms.coms.dokan.id, target: id, x: 1, y: i, arg: 0 },
          500,
        ),
      ).toBe(1);
    }
    expect(isl.underground).toHaveLength(5);

    // 2. スロット2 (1,3) の地上土管が喪失 -> processUndergroundEconomy で座標 (-1, -1) クリア
    isl.lands[1][3] = { kind: LandKind.Waste, value: 0 };
    processUndergroundEconomy(ctx, isl, { strictPerl: true });
    expect(isl.underground[2].x).toBe(-1);
    expect(isl.underground[2].y).toBe(-1);

    // 3. 新規座標 (2,2) への土管建設で消滅スロットを再利用可能
    isl.lands[2][2] = { kind: LandKind.Plains, value: 0 };
    expect(
      executeUndergroundCommand(
        ctx,
        isl,
        { kind: coms.coms.dokan.id, target: id, x: 2, y: 2, arg: 0 },
        500,
      ),
    ).toBe(1);
    expect(isl.underground).toHaveLength(5);
    expect(isl.underground[2].x).toBe(2);
    expect(isl.underground[2].y).toBe(2);
  });

  it("emits both secret landSuccess log and public plantPublic log on Dokan build (Perl logPBSuc, w2_04)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "DokanLog");
    const isl = mustGetIsland(hako, id);
    isl.money = 10000;
    isl.lands[3][3] = { kind: LandKind.Plains, value: 0 };
    const ctx = makeSubmapCtx(hako, () => 0);

    expect(
      executeUndergroundCommand(
        ctx,
        isl,
        { kind: coms.coms.dokan.id, target: id, x: 3, y: 3, arg: 0 },
        500,
      ),
    ).toBe(1);

    const allLogs = hako.logData.getLog();
    const secretSuc = allLogs.find(
      (e) =>
        e.secret &&
        e.id === id &&
        e.log.includes('"kind":"command.landSuccess"') &&
        e.log.includes(`"comId":${coms.coms.dokan.id}`),
    );
    const publicPlant = allLogs.find(
      (e) =>
        !e.secret &&
        e.id === id &&
        e.log.includes('"kind":"command.plantPublic"'),
    );
    expect(secretSuc).toBeDefined();
    expect(publicPlant).toBeDefined();
  });
});

describe("OceanMente & Space missile monster kill displus parity", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("clears all cells owned by a removed island per Perl OceanMente (oceanMente / syncOceanMap / survival sink)", async () => {
    applyRuleset("qhako", {
      gameMode: "survival",
      survivalStartTurn: 10,
      survivalInterval: 2,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "OceanKeep");
    const idB = await mustCreateIsland(hako, "OceanSink");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.pop = 500;
    islB.pop = 100;

    // 現役島の配置時に nation が設定されていること
    const placedA = hako.oceanMap.grid
      .flat()
      .find((c) => c.kind === LandKind.OceanPlayer && c.value === idA);
    expect(placedA?.nation).toBe(idA);

    // oceanMente 単体検証: OceanPlayer / OceanIsland / 艦船 / その他施設 (nation一致)
    for (let x = 0; x < hako.oceanMap.size; x++) {
      for (let y = 0; y < hako.oceanMap.size; y++) {
        hako.oceanMap.grid[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    hako.oceanMap.grid[1][1] = {
      kind: LandKind.OceanPlayer,
      value: idB,
      kind2: LandKind.Base,
      value2: 5,
      nation: idB,
    };
    hako.oceanMap.grid[1][2] = {
      kind: LandKind.OceanIsland,
      value: 3,
      kind2: LandKind.Farm,
      value2: 2,
      nation: idB,
    };
    hako.oceanMap.grid[1][3] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(0, 3, idB),
      kind2: LandKind.Sea,
      value2: 7,
      nation: idB,
    };
    hako.oceanMap.grid[1][4] = {
      kind: LandKind.AegisShip,
      value: encodeShipValue(1, 5, idB),
      value2: 4,
    };
    hako.oceanMap.grid[1][5] = {
      kind: LandKind.Base,
      value: 10,
      kind2: LandKind.Plains,
      value2: 9,
      nation: idB,
    };
    // 他島(idA)のマスは保持される
    hako.oceanMap.grid[2][1] = {
      kind: LandKind.OceanPlayer,
      value: idA,
      value2: 5,
      nation: idA,
    };
    hako.oceanMap.grid[2][2] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(0, 3, idA),
      nation: idA,
    };

    oceanMente(hako, idB);

    expect(hako.oceanMap.grid[1][1]).toEqual({
      kind: LandKind.OceanIsland,
      value: 0,
      kind2: LandKind.Sea,
      value2: 0,
      nation: 0,
    });
    expect(hako.oceanMap.grid[1][2]).toEqual({
      kind: LandKind.OceanIsland,
      value: 0,
      kind2: LandKind.Sea,
      value2: 0,
      nation: 0,
    });
    expect(hako.oceanMap.grid[1][3]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Sea,
      value2: 0,
      nation: 0,
    });
    expect(hako.oceanMap.grid[1][4]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Sea,
      value2: 0,
      nation: 0,
    });
    expect(hako.oceanMap.grid[1][5]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Sea,
      value2: 0,
      nation: 0,
    });
    expect(hako.oceanMap.grid[2][1].kind).toBe(LandKind.OceanPlayer);
    expect(hako.oceanMap.grid[2][1].nation).toBe(idA);
    expect(hako.oceanMap.grid[2][2].kind).toBe(LandKind.FishSShip);

    // サバイバル沈没 (processGameModeTurnEnd -> clearIslandFromOcean -> oceanMente) 検証
    hako.oceanMap.grid[4][4] = {
      kind: LandKind.OceanPlayer,
      value: idB,
      kind2: LandKind.Town,
      value2: 5,
      nation: idB,
    };
    hako.oceanMap.grid[4][5] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 2, idB),
      value2: 3,
      nation: idB,
    };
    hako.islandTurn = 12;
    processGameModeTurnEnd(hako, () => 0);

    expect(hako.islands.some((i) => i.id === idB)).toBe(false);
    expect(hako.oceanMap.grid[4][4]).toEqual({
      kind: LandKind.OceanIsland,
      value: 0,
      kind2: LandKind.Sea,
      value2: 0,
      nation: 0,
    });
    expect(hako.oceanMap.grid[4][5]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Sea,
      value2: 0,
      nation: 0,
    });

    // syncOceanMap でも消滅島の nation 所属マス（OceanIsland / 海域施設）が全クリアされる
    hako.oceanMap.grid[6][6] = {
      kind: LandKind.OceanIsland,
      value: 5,
      kind2: LandKind.Farm,
      value2: 8,
      nation: idB,
    };
    hako.oceanMap.grid[6][7] = {
      kind: LandKind.Base,
      value: 12,
      kind2: LandKind.Waste,
      value2: 4,
      nation: idB,
    };
    syncOceanMap(hako, () => 0);
    expect(hako.oceanMap.grid[6][6]).toEqual({
      kind: LandKind.OceanIsland,
      value: 0,
      kind2: LandKind.Sea,
      value2: 0,
      nation: 0,
    });
    expect(hako.oceanMap.grid[6][7]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Sea,
      value2: 0,
      nation: 0,
    });
  });

  it("sets island.displus = 200 when a space missile kills a space monster and applies it in spaceEstimate(mode=1)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SpaceKiller");
    const isl = mustGetIsland(hako, id) as ReturnType<typeof mustGetIsland> & {
      displus?: number;
      spop?: number;
      spaceHasFarm?: number;
    };
    isl.money = 100000;
    isl.pop = 1000;
    isl.prize = "512,0,";

    for (let x = 0; x < hako.spaceMap.size; x++) {
      for (let y = 0; y < hako.spaceMap.size; y++) {
        hako.spaceMap.grid[x][y] = {
          kind: LandKind.Sea,
          value: 0,
          value2: 0,
          nation: 0,
        };
      }
    }
    // 宇宙基地と宇宙都市を配置
    hako.spaceMap.grid[2][2] = {
      kind: LandKind.SpaceBase,
      value: 0,
      value2: 20,
      nation: id,
    };
    hako.spaceMap.grid[2][3] = {
      kind: LandKind.SpaceCity,
      value: 100,
      value2: 50,
      nation: id,
    };
    hako.spaceMap.grid[2][4] = {
      kind: LandKind.SpaceFarm,
      value: 10,
      value2: 0,
      nation: id,
    };

    // 1. HP 2 の宇宙怪獣へ命中（未撃破） -> displus は未設定のまま
    hako.spaceMap.grid[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(0, 2),
      value2: 0,
      nation: 0,
    };
    const ctx = makeSubmapCtx(hako, (n) => (n === 2 ? 1 : 0));
    ctx.islandMemo[id].oldPop = 1000;

    const hitRes = executeSpaceCommand(
      ctx,
      isl,
      { kind: coms.coms.spaceMissilePP.id, target: id, x: 5, y: 5, arg: 1 },
      500,
    );
    expect(hitRes).toBe(1);
    expect(hako.spaceMap.grid[5][5].kind).toBe(LandKind.Monster);
    expect(isl.displus).toBeUndefined();

    // 2. HP 1 になった宇宙怪獣を撃破 -> displus = 200 が設定される
    const killRes = executeSpaceCommand(
      ctx,
      isl,
      { kind: coms.coms.spaceMissilePP.id, target: id, x: 5, y: 5, arg: 1 },
      500,
    );
    expect(killRes).toBe(1);
    expect(hako.spaceMap.grid[5][5].kind).toBe(LandKind.Sea);
    expect(isl.displus).toBe(200);

    // 3. spaceEstimate(mode=1) で damage = oldPop(1000) - (pop(1000) + displus(200)) = -200 -> di -= 15 が適用され displus が 0 リセットされる
    isl.spop = 100;
    isl.spaceHasFarm = 1;
    spaceEstimate(ctx, hako, 1, () => 0);
    expect(hako.spaceMap.grid[2][3].value2).toBe(35); // 50 - 15
    expect(isl.displus).toBe(0);
  });
});

describe("qhako 5.54 parity (Pirate/GhostShip plunder on Sea+kind2 undersea city/farm & Oil/aquaculture)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("plunders hakojs Sea+kind2 undersea farm (lv*80) and undersea city (lv*20), Perl Oil undersea, and aquaculture (shallow=1)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const ownerId = await mustCreateIsland(hako, "PirateOwner");
    const victimId = await mustCreateIsland(hako, "UnderseaVictim");
    const ownerIsl = mustGetIsland(hako, ownerId);
    const victimIsl = mustGetIsland(hako, victimId);
    victimIsl.turnsu = 100;
    victimIsl.evil = 100;

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }
    const setupWaterBoard = () => {
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          victimIsl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
        }
      }
      // (5,5) に船を置き、方向1の隣接マス (sx,sy) のみを海系にすることで確実にそこへ移動させる
      const dst = stepHex(5, 5, 1);
      return dst;
    };

    // 1. hakojs 海底農場 (Sea + kind2=Farm, value2=20) を海賊船(order=0)で略奪 -> lv * 80 = +1600
    let dst = setupWaterBoard();
    victimIsl.lands[5][5] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 3, ownerId),
      kind2: LandKind.Sea,
      value2: 0,
    };
    victimIsl.lands[dst.sx][dst.sy] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 20,
    };
    ownerIsl.money = 1000;
    ownerIsl.food = 1000;
    const events1: Array<{ kind: string; eventKey?: string }> = [];
    const ctx1 = makeSubmapCtx(hako, () => 0);
    ctx1.logEvent = (ev) => {
      events1.push(ev as { kind: string; eventKey?: string });
    };
    processQhakoShips(ctx1, victimIsl, rpx, rpy);
    expect(ownerIsl.money).toBe(1000 + 20 * 80);
    expect(ownerIsl.food).toBe(1000 + 20 * 80);
    expect(victimIsl.lands[dst.sx][dst.sy].kind).toBe(LandKind.Pirate);
    expect(victimIsl.lands[dst.sx][dst.sy].kind2).toBe(LandKind.Sea);
    expect(victimIsl.lands[dst.sx][dst.sy].value2).toBe(0);
    expect(
      events1.some(
        (e) => e.kind === "qhako.shipEvent" && e.eventKey === "plundered",
      ),
    ).toBe(true);

    // 2. hakojs 海底都市 (Sea + kind2=Town, value2=50) を幽霊船(order=0)で略奪 -> lv * 20 = +1000
    dst = setupWaterBoard();
    victimIsl.lands[5][5] = {
      kind: LandKind.GhostShip,
      value: encodeShipValue(0, 3, ownerId),
      kind2: LandKind.Sea,
      value2: 0,
    };
    victimIsl.lands[dst.sx][dst.sy] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 50,
    };
    ownerIsl.money = 1000;
    ownerIsl.food = 1000;
    processQhakoShips(
      makeSubmapCtx(hako, () => 0),
      victimIsl,
      rpx,
      rpy,
    );
    expect(ownerIsl.money).toBe(1000 + 50 * 20);
    expect(ownerIsl.food).toBe(1000 + 50 * 20);
    expect(victimIsl.lands[dst.sx][dst.sy].kind).toBe(LandKind.GhostShip);
    expect(victimIsl.lands[dst.sx][dst.sy].kind2).toBe(LandKind.Sea);
    expect(victimIsl.lands[dst.sx][dst.sy].value2).toBe(0);

    // 3. Perl表現 海底農場 (Oil, value=15) を海賊船で略奪 -> 15 * 80 = +1200、海(0)に戻る
    dst = setupWaterBoard();
    victimIsl.lands[5][5] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 3, ownerId),
      kind2: LandKind.Sea,
      value2: 0,
    };
    victimIsl.lands[dst.sx][dst.sy] = {
      kind: LandKind.Oil,
      value: 15,
    };
    ownerIsl.money = 1000;
    ownerIsl.food = 1000;
    processQhakoShips(
      makeSubmapCtx(hako, () => 0),
      victimIsl,
      rpx,
      rpy,
    );
    expect(ownerIsl.money).toBe(1000 + 15 * 80);
    expect(ownerIsl.food).toBe(1000 + 15 * 80);
    expect(victimIsl.lands[dst.sx][dst.sy].kind2).toBe(LandKind.Sea);
    expect(victimIsl.lands[dst.sx][dst.sy].value2).toBe(0);

    // 4. 養殖場 (Sea, value=30) を海賊船で略奪 -> 30 * 20 = +600、浅瀬(1)に戻る
    dst = setupWaterBoard();
    victimIsl.lands[5][5] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 3, ownerId),
      kind2: LandKind.Sea,
      value2: 0,
    };
    victimIsl.lands[dst.sx][dst.sy] = {
      kind: LandKind.Sea,
      value: 30,
    };
    ownerIsl.money = 1000;
    ownerIsl.food = 1000;
    processQhakoShips(
      makeSubmapCtx(hako, () => 0),
      victimIsl,
      rpx,
      rpy,
    );
    expect(ownerIsl.money).toBe(1000 + 30 * 20);
    expect(ownerIsl.food).toBe(1000 + 30 * 20);
    expect(victimIsl.lands[dst.sx][dst.sy].kind2).toBe(LandKind.Sea);
    expect(victimIsl.lands[dst.sx][dst.sy].value2).toBe(1);
  });
});

describe("qhako 5.54 parity (shipBuild Oil forbid & Sea(1) under-terrain, shipOrder missing target abort, shipOrderAll late log, shipAction logs & monster attack)", () => {
  it("forbids shipBuild on Oil, forces Sea(1) under-terrain on Sea(lv>0), aborts shipOrder on missing target, and emits late log on shipOrderAll", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ShipParA");
    const idB = await mustCreateIsland(hako, "ShipParB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    islA.lands[2][2] = { kind: LandKind.Port, value: 40 };
    islA.lands[2][3] = { kind: LandKind.Oil, value: 0 };
    islA.lands[3][2] = { kind: LandKind.Sea, value: 15 }; // 養殖場(lv>0)
    islA.lands[4][4] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(2, 1, idA),
      kind2: LandKind.Sea,
      value2: 1,
    };
    islA.money = 10000;

    const logged: Array<{
      event: { kind: string; eventKey?: string };
      id: number;
      targetId?: number;
      mode?: string;
    }> = [];
    const ctx = {
      ...makeSubmapCtx(hako, (n) => (n > 0 ? n - 1 : 0)),
      logEvent: (
        event: { kind: string; eventKey?: string },
        id: number,
        targetId?: number,
        mode?: string,
      ) => {
        logged.push({ event, id, targetId, mode });
      },
    };

    // 1. 油田マスへの新規造船は拒否 (Perl hako-turn.cgi:1731)
    const oilRes = executeShipCommand(
      ctx,
      islA,
      { kind: coms.coms.shipBuild.id, target: idA, x: 2, y: 3, arg: 0 },
      500,
    );
    expect(oilRes).toBe(0);
    expect(islA.lands[2][3].kind).toBe(LandKind.Oil);
    expect(islA.money).toBe(10000);

    // 2. Sea(lv>0) への新規造船は成功し、下地は一律 Sea(1) に上書き (Perl L1735-1736)
    const seaRes = executeShipCommand(
      ctx,
      islA,
      { kind: coms.coms.shipBuild.id, target: idA, x: 3, y: 2, arg: 0 },
      500,
    );
    expect(seaRes).toBe(1);
    expect(islA.lands[3][2]).toEqual({
      kind: LandKind.FishSShip,
      value: encodeShipValue(2, 1, idA),
      kind2: LandKind.Sea,
      value2: 1,
    });

    // 3. shipOrder で存在しないターゲット島 (id=99) を指定した場合は自島へフォールバックせず中止 (Perl L3298-3299)
    const moneyBeforeOrder = islA.money;
    const orderRes = executeShipCommand(
      ctx,
      islA,
      { kind: coms.coms.shipOrder.id, target: 99, x: 4, y: 4, arg: 1 },
      100,
    );
    expect(orderRes).toBe(0);
    expect(shipSpec(islA.lands[4][4].value).order).toBe(2); // 自島船は変更されない
    expect(islA.money).toBe(moneyBeforeOrder);

    // 4. shipOrderAll は実行側への secret ログと対象島への late ログの両方を出力 (Perl L3285, 8359-8363)
    const moveRes = executeShipCommand(
      ctx,
      islA,
      { kind: coms.coms.shipOrderAll.id, target: idB, x: 0, y: 0, arg: 3 },
      200,
    );
    expect(moveRes).toBe(1);
    expect(
      logged.some(
        (l) =>
          l.event.kind === "qhako.event" &&
          l.event.eventKey === "shipMove" &&
          l.id === idA &&
          l.targetId === idB &&
          l.mode === "secret",
      ),
    ).toBe(true);
    expect(
      logged.some(
        (l) =>
          l.event.kind === "qhako.event" &&
          l.event.eventKey === "shipMove" &&
          l.id === idB &&
          l.mode === "late",
      ),
    ).toBe(true);
  });

  it("emits shipAction logs for monster hit/kill (without prize bit), pirate hijack/sink, iceberg sink, capture, and evacuation (Perl L10498-10629)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ActShipA");
    const idB = await mustCreateIsland(hako, "ActShipB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Plains, value: 0 };
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    islA.turnsu = 100;
    islA.evil = 50;
    islA.money = 10000;
    islA.prize = "0,0,";
    islB.turnsu = 100;
    islB.evil = 50;
    islB.money = 10000;

    // 1. AegisShip (order=4, matk=1) が隣接怪獣(HP=2 -> HP=1 で monsterHit)を攻撃
    islA.lands[2][2] = {
      kind: LandKind.AegisShip,
      value: encodeShipValue(4, 3, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const m1 = stepHex(2, 2, 1);
    islA.lands[m1.sx][m1.sy] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(0, 2),
    };

    // 2. AegisShip (order=4, matk=1) が隣接怪獣(HP=1 -> 消滅で monsterKilled、討伐賞ビットは付与しない)
    islA.lands[5][5] = {
      kind: LandKind.AegisShip,
      value: encodeShipValue(4, 3, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const m2 = stepHex(5, 5, 1);
    islA.lands[m2.sx][m2.sy] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(0, 1),
    };

    // 3. 擬装海賊船(owner=idB)が隣接漁船を乗っ取り -> pirateHijack
    islA.lands[8][2] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(1, 3, idB),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const pHijack = stepHex(8, 2, 1);
    islA.lands[pHijack.sx][pHijack.sy] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(2, 1, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };

    // 4. 無所属海賊船(owner=0)が隣接漁船を撃沈 -> pirateSink
    islA.lands[8][6] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(1, 3, 0),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const pSink = stepHex(8, 6, 1);
    islA.lands[pSink.sx][pSink.sy] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(2, 1, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };

    // 5. 流氷が隣接豪華客船を撃沈 -> icebergSink
    islA.lands[11][2] = {
      kind: LandKind.IceFloe,
      value: encodeShipValue(1, 1, 0),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const tPos = stepHex(11, 2, 1);
    islA.lands[tPos.sx][tPos.sy] = {
      kind: LandKind.Titanic,
      value: encodeShipValue(2, 2, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };

    // 6. 漁船(order=0, owner=idA)が隣接夫婦岩を拿捕 -> captured
    islA.lands[11][6] = {
      kind: LandKind.FishMShip,
      value: encodeShipValue(0, 2, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const cPos = stepHex(11, 6, 1);
    islA.lands[cPos.sx][cPos.sy] = {
      kind: LandKind.CoupleRock,
      value: encodeShipValue(2, 1, 0),
      kind2: LandKind.Sea,
      value2: 0,
    };

    // 7. 外周(0,10)の艦船(order=3: 撤退)が領海離脱 -> evacuated
    islA.lands[0][10] = {
      kind: LandKind.FishLShip,
      value: encodeShipValue(3, 3, idB),
      kind2: LandKind.Sea,
      value2: 0,
    };

    const shipEvents: string[] = [];
    const ctx = {
      ...makeSubmapCtx(hako, (n) => (n > 0 ? n - 1 : 0)),
      logEvent: (event: { kind: string; eventKey?: string }) => {
        if (event.kind === "qhako.shipEvent" && event.eventKey) {
          shipEvents.push(event.eventKey);
        }
      },
    };
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    processQhakoShips(ctx, islA, rpx, rpy);

    expect(shipEvents).toContain("monsterHit");
    expect(shipEvents).toContain("monsterKilled");
    expect(shipEvents).toContain("pirateHijack");
    expect(shipEvents).toContain("pirateSink");
    expect(shipEvents).toContain("icebergSink");
    expect(shipEvents).toContain("captured");
    expect(shipEvents).toContain("evacuated");
    // 対怪獣攻撃による消滅では討伐賞ビットが付与されない (Perl L10504-10508)
    expect(islA.prize).toBe("0,0,");
  });
});

describe("Wave 5 parity: towerD/kaiteipop/earthAttack/shared-rMon, treasure/ghost ship, warp meteor", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("applies towerD -100 to rMon, shares rMon with missile-overload monsters, and falls back to Forest/Base on kaiteipop or earthAttack", async () => {
    applyRuleset("qhako", { disMonster: 1, disMonsBorder1: 100 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "MonParity");
    const isl = mustGetIsland(hako, id);

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    // 商業過剰 (pop >= 2000, (factory + port) * 2 < tower) で towerD > 0 を発生させる
    isl.pop = 2500;
    isl.food = 100000;
    isl.area = 10;
    isl.tower = 50;
    isl.factory = 0;
    isl.port = 0;
    isl.evil = 100;
    isl.turnsu = 100;
    isl.lands[2][2] = { kind: LandKind.Town, value: 100 };
    isl.lands[2][3] = { kind: LandKind.Tower, value: 50 };
    // MissileK >= 30 を満たす基地 6 基
    for (let x = 0; x < 6; x++) {
      isl.lands[x][0] = { kind: LandKind.Base, value: 200 };
    }

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    // applyQhakoIncome で towerD > 0 をセット
    applyQhakoIncome(isl, () => 0);

    // 1) towerD > 0 なら r=50 は -100 されて -50 < disMonster(1)*area(10) となり通常怪獣が出現する
    const ctxTowerD = makeSubmapCtx(hako, (n) =>
      n === 10000 ? 50 : n >= 100 ? n - 1 : 0,
    );
    processIslandDisastersAndPrizes(ctxTowerD, isl, rpx, rpy);
    expect(isl.lands[2][2].kind).toBe(LandKind.Monster);

    // 2) towerD > 0 だと r=9995 も 9895 <= 9969 となりミサイル過多怪獣は出現しない
    isl.pop = 2500;
    isl.food = 100000;
    isl.lands[2][2] = { kind: LandKind.Town, value: 100 };
    const ctxNoOverload = makeSubmapCtx(hako, (n) =>
      n === 10000 ? 9995 : n >= 100 ? n - 1 : 0,
    );
    processIslandDisastersAndPrizes(ctxNoOverload, isl, rpx, rpy);
    expect(isl.lands[2][2].kind).toBe(LandKind.Town);

    // 3) towerD === 0 で r=9995 (> 9969) のとき、共有 rMon でミサイル過多怪獣 (タイムボカン kind=17) が出現
    isl.pop = 2500;
    isl.food = 100000;
    isl.tower = 10;
    isl.factory = 100;
    isl.lands[2][3] = { kind: LandKind.Factory, value: 100 };
    isl.lands[2][4] = { kind: LandKind.Tower, value: 10 };
    applyQhakoIncome(isl, () => 0);
    const ctxOverload = makeSubmapCtx(hako, (n) =>
      n === 10000 ? 9995 : n >= 100 ? n - 1 : 0,
    );
    processIslandDisastersAndPrizes(ctxOverload, isl, rpx, rpy);
    expect(isl.lands[2][2].kind).toBe(LandKind.Monster);
    expect(monsterSpec(isl.lands[2][2].value).kind).toBe(17);

    // 4) 町系が無く海底人口優勢 (kaiteipop === 1) のとき Forest / Base へフォールバック出現
    isl.pop = 2500;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    isl.lands[3][3] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 80,
    };
    isl.lands[4][4] = { kind: LandKind.Forest, value: 10 };
    processIslandDisastersAndPrizes(
      makeSubmapCtx(hako, (n) => (n >= 100 ? n - 1 : 0)),
      isl,
      rpx,
      rpy,
      { kind: 3, x: 0, y: 0 },
      true,
    );
    expect(isl.lands[4][4].kind).toBe(LandKind.Monster);

    // 5) 海底人口優勢でなくても earthAttack > 0 なら Forest / Base へフォールバック出現
    isl.pop = 2500;
    isl.lands[3][3] = { kind: LandKind.Sea, value: 0 };
    isl.lands[4][4] = { kind: LandKind.Base, value: 10 };
    (hako.spaceMap as SpaceSubmapState).earthAttack = 1;
    processIslandDisastersAndPrizes(
      makeSubmapCtx(hako, (n) => (n >= 100 ? n - 1 : 0)),
      isl,
      rpx,
      rpy,
      { kind: 3, x: 0, y: 0 },
      true,
    );
    expect(isl.lands[4][4].kind).toBe(LandKind.Monster);
  });

  it("keeps pirate roll at 1000 on the turn TreasureS first spawns, uses 500 if already present, and hides GhostShip spawn coords", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "ShipRollIsl");
    const isl = mustGetIsland(hako, id);
    isl.evil = 100;
    isl.turnsu = 100;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    // 1) ターン開始時に宝船不在 -> 当ターン宝船が新規出現しても海賊船の乱数上限は 1000 のまま
    const seenRandomArgs: number[] = [];
    let treasureRollDone = false;
    const ctx1 = makeSubmapCtx(hako, (n) => {
      seenRandomArgs.push(n);
      if (n === 1000 && !treasureRollDone) {
        treasureRollDone = true;
        return 0; // 宝船出現
      }
      return n - 1;
    });
    processQhakoShips(ctx1, isl, rpx, rpy);
    expect(seenRandomArgs.filter((n) => n === 1000).length).toBe(2); // 宝船 + 海賊船(1000)
    expect(seenRandomArgs).not.toContain(500);

    // 2) ターン開始時に既に宝船がいる場合は海賊船の乱数上限が 500 になる & 幽霊船出現ログは座標秘匿 ("hidden" -> "(?, ?)")
    const seenRandomArgs2: number[] = [];
    (isl as typeof isl & { ghost?: number }).ghost = 1;
    const shipEvents: Array<{
      shipKind: number;
      point: [number, number] | "hidden";
    }> = [];
    const ctx2: TurnContext = {
      ...makeSubmapCtx(hako, (n) => {
        seenRandomArgs2.push(n);
        return n - 1;
      }),
      logEvent: (ev) => {
        if (ev.kind === "qhako.shipEvent" && ev.eventKey === "appeared") {
          shipEvents.push({ shipKind: ev.shipKind, point: ev.point });
        }
        hako.logData.pushEvent(ev, 50, isl.id);
      },
    };
    processQhakoShips(ctx2, isl, rpx, rpy);
    expect(seenRandomArgs2).toContain(500);
    const ghostEv = shipEvents.find((e) => e.shipKind === LandKind.GhostShip);
    expect(ghostEv?.point).toBe("hidden");
    const ghostLogEntry = hako.logData
      .getLog()
      .find((entry) => entry.log.includes('"hidden"'));
    expect(ghostLogEntry).toBeDefined();
    if (ghostLogEntry) {
      expect(formatLogText(ghostLogEntry.log, getLocale("ja"))).toContain(
        "(?, ?)",
      );
      expect(formatLogText(ghostLogEntry.log, getLocale("en"))).toContain(
        "(?, ?)",
      );
    }
  });

  it("unconditionally turns warp meteor destination into deep sea without Defence/Aegis intercept or Mountain->Waste exception (Perl hako-turn.cgi:6415-6421, 10885-10888)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "WarpSrc");
    const idB = await mustCreateIsland(hako, "WarpDst");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.evil = 100;
    islA.turnsu = 100;
    islB.evil = 100;
    islB.turnsu = 100;
    islB.money = 10000;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    // islA (0,0) に islB 行きの Warp を配置
    islA.lands[0][0] = { kind: LandKind.Warp, value: idB };

    // 1) 転移先が山（kind2/value2 付き）でも山→荒地特例を適用せず無条件で深海化し kind2/value2 もクリア
    islB.lands[0][0] = {
      kind: LandKind.Mountain,
      value: 5,
      kind2: LandKind.Town,
      value2: 30,
    };
    const ctx1 = makeSubmapCtx(hako, (n) => (n === 2 ? 1 : 0));
    processIslandDisastersAndPrizes(
      ctx1,
      islA,
      rpx,
      rpy,
      { kind: 7, x: 0, y: 0 },
      true,
    );
    expect(islB.lands[0][0]).toEqual({ kind: LandKind.Sea, value: 0 });
    expect(islB.lands[0][0].kind2).toBeUndefined();
    expect(islB.lands[0][0].value2).toBeUndefined();
    expect(islA.lands[0][0]).toEqual({ kind: LandKind.Warp, value: idB });

    // 2) 転移先の周囲2hexに S防衛施設 (Defence lv=2) とイージス艦があっても迎撃されず無条件で深海化
    islB.lands[0][0] = {
      kind: LandKind.Mountain,
      value: 0,
      kind2: LandKind.Sea,
      value2: 1,
    };
    islB.lands[1][0] = { kind: LandKind.Defence, value: 2 };
    const ctx2 = makeSubmapCtx(hako, (n) => (n === 2 ? 1 : 0));
    setAegisPool(islB, ctx2.turn, 10);
    const moneyBefore = islB.money;
    processIslandDisastersAndPrizes(
      ctx2,
      islA,
      rpx,
      rpy,
      { kind: 7, x: 0, y: 0 },
      true,
    );
    expect(islB.lands[0][0]).toEqual({ kind: LandKind.Sea, value: 0 });
    expect(islB.lands[0][0].kind2).toBeUndefined();
    expect(islB.lands[0][0].value2).toBeUndefined();
    // 迎撃処理が走らないためイージス艦プールも資金も消費されない
    expect(getAegisPool(islB, ctx2.turn)).toBe(10);
    expect(islB.money).toBe(moneyBefore);
  });

  it("excludes satellites from evaluateDepartmentPrizes Space King during solar wind and does not force-downgrade heavy rain with weather satellite", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SatKing");
    const islA = mustGetIsland(hako, idA);
    islA.pop = 500;
    islA.money = 10000;
    hako.islandTurn = 20;
    hako.spaceMap.solarWindTurn = 20;
    hako.spaceMap.grid[2][2] = {
      kind: LandKind.SpaceSatellite,
      value: 0,
      value2: 100,
      nation: idA,
    };
    islA.satellites[0] = 1;

    // 太陽風中は宇宙王部門賞 (vprizes[12]) が宇宙衛星のみの島には授与されない
    const ctxSw = makeSubmapCtx(hako, () => 0);
    spaceEstimate(ctxSw, hako, 0, () => 0);
    expect(isSolarWindActive(hako.spaceMap)).toBe(true);
    evaluateDepartmentPrizes(ctxSw, hako);
    expect(islA.vprizes[12] ?? 0).toBe(0);

    // 太陽風終了 (turn=40) 後は宇宙王部門賞が授与される
    hako.islandTurn = 40;
    const ctxClear = makeSubmapCtx(hako, () => 0);
    spaceEstimate(ctxClear, hako, 0, () => 0);
    expect(isSolarWindActive(hako.spaceMap)).toBe(false);
    evaluateDepartmentPrizes(ctxClear, hako);
    expect(islA.vprizes[12]).toBe(1);

    // 気象衛星があっても spaceHex で大雨 (today=5) は強制的に 4 へ格下げされない
    islA.weather = 5; // today=5 (大雨)
    islA.satellites[0] = 1;
    spaceHex(ctxClear, hako, () => 99);
    expect(islA.weather % 10).toBe(5);
  });

  it("tracks satellite dissatisfaction separately from fuel (hit +8, spaceEstimate $di, rebellion & 1-hex propagation)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SatOwnerA");
    const idB = await mustCreateIsland(hako, "SatOwnerB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.pop = 100;
    islA.money = 50000;
    islB.money = 50000;
    islB.prize = formatPrize({
      turns: [],
      flags: 512,
      monsters: 0,
      monstersMask: 0n,
    });
    hako.islandTurn = 10;
    hako.spaceMap.solarWindTurn = 100;

    // 宇宙基地 (0,0) から宇宙衛星 (2,2) へ宇宙ミサイル発射 -> 燃料 100-40=60、不満度 dis = 8
    hako.spaceMap.grid[0][0] = {
      kind: LandKind.SpaceBase,
      value: 10,
      value2: 0,
      nation: idB,
    };
    hako.spaceMap.grid[2][2] = {
      kind: LandKind.SpaceSatellite,
      value: 0,
      value2: 100,
      dis: 0,
      nation: idA,
    };
    islA.satellites[0] = 1;

    // random: 命中判定 random(2) -> 1 (外れない), 誤差 random(7) -> 0 (直撃), 中立化 random(5) -> 1 (中立化しない)
    const ctxHit = makeSubmapCtx(hako, (n) => (n === 7 ? 0 : 1));
    executeSpaceCommand(
      ctxHit,
      islB,
      {
        kind: coms.coms.spaceMissilePP.id,
        target: 0,
        x: 2,
        y: 2,
        arg: 1,
      },
      100,
    );
    expect(hako.spaceMap.grid[2][2].kind).toBe(LandKind.SpaceSatellite);
    expect(hako.spaceMap.grid[2][2].value2).toBe(60); // 燃料のみ減少
    expect(getSpaceDis(hako.spaceMap.grid[2][2])).toBe(8); // 不満度 +8

    // spaceEstimate(1) で衛星にも $di が加算される (spop=0 -> +3, no farm -> +4, damage=0 -> -3 => +4)
    const ctxEst = makeSubmapCtx(hako, () => 0);
    spaceEstimate(ctxEst, hako, 1, () => 0);
    expect(getSpaceDis(hako.spaceMap.grid[2][2])).toBe(12);
    expect(hako.spaceMap.grid[2][2].value2).toBe(60); // 燃料は変化しない

    // 衛星の不満度を 50 にして spaceHex で蜂起独立 + 隣接1hexの衛星・施設へ不満度波及
    hako.spaceMap.grid[2][2].dis = 50;
    const adjSame = stepHex(2, 2, 1);
    const adjOther = stepHex(2, 2, 2);
    hako.spaceMap.grid[adjSame.sx][adjSame.sy] = {
      kind: LandKind.SpaceSatellite,
      value: 1,
      value2: 90,
      dis: 10,
      nation: idA,
    };
    hako.spaceMap.grid[adjOther.sx][adjOther.sy] = {
      kind: LandKind.SpaceSatellite,
      value: 2,
      value2: 90,
      dis: 10,
      nation: idB,
    };
    islA.satellites[0] = 1;
    islA.satellites[1] = 1;
    islB.satellites[2] = 1;

    // random(100) < prob (3) となるよう 0 を返す
    spaceHex(ctxEst, hako, () => 0);
    expect(hako.spaceMap.grid[2][2].nation).toBe(0);
    // 衛星の効果は次の spaceEstimate まで残る (Perl hako-turn.cgi:9055-9063)
    expect(islA.satellites[0]).toBe(1);
    expect(getSpaceDis(hako.spaceMap.grid[2][2])).toBe(25); // 50 - 25
    expect(hako.spaceMap.grid[2][2].value2).toBe(59); // 燃料 -1 のみ
    // 隣接同所属衛星 +10、他所属衛星 -5
    expect(getSpaceDis(hako.spaceMap.grid[adjSame.sx][adjSame.sy])).toBe(20);
    expect(getSpaceDis(hako.spaceMap.grid[adjOther.sx][adjOther.sy])).toBe(5);
  });

  it("doubles island monster spawn rate ($HdisMonster *= 2) when space.earthAttack > 0", async () => {
    applyRuleset("qhako", {
      disMonster: 10,
      disMonsBorder1: 50,
      disHangen: 0,
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      disFalldown: 0,
    });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "EarthMon");
    const isl = mustGetIsland(hako, id);
    // estimateIsland で area と pop が再計算されるため、陸地10マス＋町(pop=100)を配置
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    for (let i = 0; i < 9; i++) {
      isl.lands[2 + i][2] = { kind: LandKind.Plains, value: 0 };
    }
    isl.lands[5][5] = { kind: LandKind.Town, value: 100 };
    isl.area = 10;
    isl.pop = 100;

    const size = settings.islandSize;
    const rpx: number[] = [5];
    const rpy: number[] = [5];
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        if (x === 5 && y === 5) continue;
        rpx.push(x);
        rpy.push(y);
      }
    }

    // disMonster*area = 10*10 = 100。random(10000) が 150 の場合:
    // earthAttack = 0 -> 150 < 100 は false (怪獣出現しない)
    (hako.spaceMap as SpaceSubmapState).earthAttack = 0;
    const ctxNoAttack = makeSubmapCtx(hako, (n) => (n === 10000 ? 150 : 0));
    processIslandDisastersAndPrizes(ctxNoAttack, isl, rpx, rpy);
    const monstersBefore = isl.lands
      .flat()
      .filter((c) => c.kind === LandKind.Monster).length;
    expect(monstersBefore).toBe(0);

    // earthAttack = 1 -> disMonster*2*area = 200。150 < 200 が true (怪獣出現!)
    (hako.spaceMap as SpaceSubmapState).earthAttack = 1;
    const ctxAttack = makeSubmapCtx(hako, (n) => (n === 10000 ? 150 : 0));
    processIslandDisastersAndPrizes(ctxAttack, isl, rpx, rpy);
    const monstersAfter = isl.lands
      .flat()
      .filter((c) => c.kind === LandKind.Monster).length;
    expect(monstersAfter).toBeGreaterThanOrEqual(1);
  });
});

describe("qhako 5.54 parity (Wave 6: oceanMap placement seaAround==7 fallback & full rejection)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("places new islands on OceanIsland first, falls back to seaAround==7, records oceanX/oceanY, and rejects when full", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const ocean = hako.oceanMap;
    const size = ocean.size;

    // 1. 全マスを他島(OceanPlayer=99)で埋め、(3,3) だけ無人島(OceanIsland)にする
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        ocean.grid[x][y] = {
          kind: LandKind.OceanPlayer,
          value: 99,
          nation: 99,
        };
      }
    }
    ocean.grid[3][3] = { kind: LandKind.OceanIsland, value: 0 };

    const res1 = await createNewIsland(hako, {
      name: "UninhabitedPick",
      password: "pw",
      password2: "pw",
    });
    expect(res1.ok).toBe(true);
    if (!res1.ok) return;
    const isl1 = mustGetIsland(hako, res1.id);
    expect(isl1.oceanX).toBe(3);
    expect(isl1.oceanY).toBe(3);
    expect(ocean.grid[3][3].kind).toBe(LandKind.OceanPlayer);
    expect(ocean.grid[3][3].value).toBe(res1.id);

    // 2. 無人島なし・海マスが1マスだけ(周囲はOceanPlayerなので seaAround < 7) -> 満杯拒否され島登録されない
    ocean.grid[5][5] = { kind: LandKind.Sea, value: 0 };
    expect(isOceanSeaAround7(ocean, 5, 5)).toBe(false);
    const countBeforeFull = hako.islands.length;
    const resFull = await createNewIsland(hako, {
      name: "OceanFullReject",
      password: "pw",
      password2: "pw",
    });
    expect(resFull.ok).toBe(false);
    if (!resFull.ok) {
      expect(resFull.errCode).toBe("ISLAND_FULL");
    }
    expect(hako.islands.length).toBe(countBeforeFull);

    // 3. (5,5) と周囲6ヘクスをすべて Sea にすると seaAround==7 となり配置成功
    for (let d = 0; d < 7; d++) {
      const { sx, sy } = stepHex(5, 5, d);
      if (sx >= 0 && sx < size && sy >= 0 && sy < size) {
        ocean.grid[sx][sy] = { kind: LandKind.Sea, value: 0 };
      }
    }
    expect(isOceanSeaAround7(ocean, 5, 5)).toBe(true);
    const res2 = await createNewIsland(hako, {
      name: "SeaAround7Pick",
      password: "pw",
      password2: "pw",
    });
    expect(res2.ok).toBe(true);
    if (!res2.ok) return;
    const isl2 = mustGetIsland(hako, res2.id);
    expect(isl2.oceanX).toBe(5);
    expect(isl2.oceanY).toBe(5);
    expect(ocean.grid[5][5].kind).toBe(LandKind.OceanPlayer);
    expect(ocean.grid[5][5].value).toBe(res2.id);
    void placeIslandOnOceanMap;
  });
});

describe("qhako parity w1_04: special command COM_SPECIAL_SPP (200)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("keeps COM_SPECIAL_SPP unregistered for user input while executing without consuming a turn", async () => {
    applyRuleset("qhako", { unProtectionTurns: 20, giveupTurn: 999 });
    // ユーザー入力不可 (commandDefs 未登録) を維持
    expect(coms.comFromId(COM_SPECIAL_SPP)).toBeUndefined();

    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SpecialSppIsl");
    const isl = mustGetIsland(hako, id);
    isl.money = 10000;
    isl.food = 10000;
    isl.turnsu = 50;
    isl.evil = 50;

    // 自島待機中の海獣掃討艇 (order=0, owner=id) と他島所属の海賊船 (HP=2, owner=999) を配置
    isl.lands[1][1] = {
      kind: LandKind.MonsShip,
      value: encodeShipValue(0, 2, id),
      kind2: LandKind.Sea,
      value2: 0,
    };
    isl.lands[2][2] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 2, 999),
      kind2: LandKind.Sea,
      value2: 0,
    };
    isl.lands[3][3] = { kind: LandKind.Plains, value: 0 };

    // 先頭に COM_SPECIAL_SPP、次に通常コマンド(植林)を積む
    isl.commands[0] = {
      kind: COM_SPECIAL_SPP,
      target: id,
      x: 2,
      y: 2,
      arg: 5,
    };
    isl.commands[1] = {
      kind: coms.coms.plant.id,
      target: id,
      x: 3,
      y: 3,
      arg: 0,
    };

    const ctx: TurnContext = {
      turn: 10,
      logData: hako.logData,
      islandMemo: { [id]: createIslandMemo() },
      getIsland: (gid) => hako.islands.find((i) => i.id === gid),
      random: (n) => (n === 8 ? 0 : 1),
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };

    // 1回目: COM_SPECIAL_SPP が発射されて海賊船を撃破し、ターン非消費 (0) を返す
    const res1 = executeCommand(ctx, isl, [], []);
    expect(res1).toBe(0);
    expect(isl.lands[2][2].kind).toBe(LandKind.Sea);
    expect(isl.money).toBe(10000 - coms.coms.missileSPP.cost * 5);

    // 2回目: ターン非消費だったため同一ターンで後続の植林が実行され、ターン消費 (1) を返す
    const res2 = executeCommand(ctx, isl, [], []);
    expect(res2).toBe(1);
    expect(isl.lands[3][3].kind).toBe(LandKind.Forest);
  });

  it("skips COM_SPECIAL_SPP without consuming a turn under UN protection or when no MonsShip exists", async () => {
    applyRuleset("qhako", { unProtectionTurns: 20, giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SpecialSppSkip");
    const isl = mustGetIsland(hako, id);
    isl.money = 10000;
    isl.turnsu = 50;
    isl.evil = 0; // 国連保護中

    isl.lands[1][1] = {
      kind: LandKind.MonsShip,
      value: encodeShipValue(0, 2, id),
      kind2: LandKind.Sea,
      value2: 0,
    };
    isl.lands[2][2] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 2, 999),
      kind2: LandKind.Sea,
      value2: 0,
    };
    isl.commands[0] = {
      kind: COM_SPECIAL_SPP,
      target: id,
      x: 2,
      y: 2,
      arg: 5,
    };

    const ctx: TurnContext = {
      turn: 10,
      logData: hako.logData,
      islandMemo: { [id]: createIslandMemo() },
      getIsland: (gid) => hako.islands.find((i) => i.id === gid),
      random: () => 1,
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };

    // 国連保護中は発射カットかつターン非消費 (0)
    expect(executeCommand(ctx, isl, [], [])).toBe(0);
    expect(isl.lands[2][2].kind).toBe(LandKind.Pirate);
    expect(isl.money).toBe(10000);

    // 国連保護を解除しても海獣掃討艇不在なら発射カットかつターン非消費 (0)
    isl.evil = 50;
    isl.lands[1][1] = { kind: LandKind.Sea, value: 0 };
    (isl as unknown as { monsship?: number }).monsship = undefined;
    isl.commands[0] = {
      kind: COM_SPECIAL_SPP,
      target: id,
      x: 2,
      y: 2,
      arg: 5,
    };
    expect(executeCommand(ctx, isl, [], [])).toBe(0);
    expect(isl.lands[2][2].kind).toBe(LandKind.Pirate);
    expect(isl.money).toBe(10000);
  });
});

describe("qhako parity w4_01: auto-enqueue SpecialSPP in turnMain", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("auto-enqueues and fires COM_SPECIAL_SPP for enemy pirates and sea monsters during turnMain without consuming the turn", async () => {
    applyRuleset("qhako", {
      unProtectionTurns: 0,
      giveupTurn: 999,
      disMonster: 0,
      disFire: 0,
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
    });

    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "AutoSppIsl");
    const isl = mustGetIsland(hako, id);
    isl.money = 20000;
    isl.food = 20000;
    isl.turnsu = 50;
    isl.evil = 50;
    isl.weather = 1114;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    isl.lands[0][0] = { kind: LandKind.Town, value: 100 };
    isl.lands[6][6] = { kind: LandKind.Plains, value: 0 };

    // 自島待機中の海獣掃討艇 x2 (発射プール = 10)
    isl.lands[1][1] = {
      kind: LandKind.MonsShip,
      value: encodeShipValue(0, 2, id),
      kind2: LandKind.Sea,
      value2: 0,
    };
    isl.lands[1][2] = {
      kind: LandKind.MonsShip,
      value: encodeShipValue(0, 2, id),
      kind2: LandKind.Sea,
      value2: 0,
    };
    // 迎撃対象: 他島所属の海賊船 (HP=2, owner=999) と海獣 (kind=9, HP=2)
    isl.lands[2][2] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 2, 999),
      kind2: LandKind.Sea,
      value2: 0,
    };
    isl.lands[3][3] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(9, 2),
    };
    // 非対象: 自島所属の海賊船 (owner=id) と陸棲怪獣 (kind=0, HP=3)
    isl.lands[4][4] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 2, id),
      kind2: LandKind.Sea,
      value2: 0,
    };
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(0, 3),
    };

    // 通常コマンド(植林)のみキューに積む（COM_SPECIAL_SPP は自動挿入される）
    isl.commands[0] = {
      kind: coms.coms.plant.id,
      target: id,
      x: 6,
      y: 6,
      arg: 0,
    };

    const safeRand = (n: number) => (n > 0 ? Math.min(n - 1, 500) : 0);
    turnMain(hako, { random: safeRand });

    // 他島海賊船は海に戻り、海獣は統一ミサイル処理 (Perl hako-turn.cgi:3138-3142) により荒地 (Waste lv=1) になる
    expect(isl.lands[2][2].kind).toBe(LandKind.Sea);
    expect(isl.lands[3][3].kind).toBe(LandKind.Waste);
    expect(isl.lands[3][3].value).toBe(1);
    // 自島海賊船と陸棲怪獣は自動迎撃対象外（海賊船は移動し得るため全体で残存確認）
    const ownPirateExists = isl.lands.some((col) =>
      col.some(
        (c) => c.kind === LandKind.Pirate && shipSpec(c.value).ownerId === id,
      ),
    );
    const landMonsterExists = isl.lands.some((col) =>
      col.some(
        (c) => c.kind === LandKind.Monster && monsterSpec(c.value).kind === 0,
      ),
    );
    expect(ownPirateExists).toBe(true);
    expect(landMonsterExists).toBe(true);
    // ターン非消費だったため後続の植林も同ターンに実行されている
    expect(isl.lands[6][6].kind).toBe(LandKind.Forest);
  });

  it("does not enqueue COM_SPECIAL_SPP on Battle Field islands or for non-standby MonsShip", async () => {
    applyRuleset("qhako", {
      unProtectionTurns: 0,
      giveupTurn: 999,
      disMonster: 0,
    });

    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "BfSkipSpp");
    const isl = mustGetIsland(hako, id);
    isl.id = 95;
    isl.isBattleField = true;
    isl.money = 20000;
    isl.turnsu = 50;
    isl.evil = 50;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    isl.lands[1][1] = {
      kind: LandKind.MonsShip,
      value: encodeShipValue(0, 2, 95),
      kind2: LandKind.Sea,
      value2: 0,
    };
    isl.lands[3][3] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(9, 2),
    };

    const safeRand = (n: number) => (n > 0 ? Math.min(n - 1, 500) : 0);
    turnMain(hako, { random: safeRand });

    // Battle Field では自動迎撃が走らず海獣が HP=2 のまま生存する
    let bfSeaMonsterHp = 0;
    for (const col of isl.lands) {
      for (const c of col) {
        if (c.kind === LandKind.Monster && monsterSpec(c.value).kind === 9) {
          bfSeaMonsterHp = monsterSpec(c.value).hp;
        }
      }
    }
    expect(bfSeaMonsterHp).toBe(2);

    // 通常島でも order !== 0 の海獣掃討艇は発射プールに加算されない
    const hako2 = new Hakojima();
    const id2 = await mustCreateIsland(hako2, "NonStandbyMonsShip");
    const isl2 = mustGetIsland(hako2, id2);
    isl2.money = 20000;
    isl2.food = 20000;
    isl2.turnsu = 50;
    isl2.evil = 50;
    isl2.weather = 1114;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl2.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    isl2.lands[0][0] = { kind: LandKind.Town, value: 100 };
    isl2.lands[1][1] = {
      kind: LandKind.MonsShip,
      value: encodeShipValue(1, 2, id2), // order=1 (待機中ではない)
      kind2: LandKind.Sea,
      value2: 0,
    };
    isl2.lands[3][3] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(9, 2),
    };
    turnMain(hako2, { random: safeRand });
    let nonStandbyHp = 0;
    for (const col of isl2.lands) {
      for (const c of col) {
        if (c.kind === LandKind.Monster && monsterSpec(c.value).kind === 9) {
          nonStandbyHp = monsterSpec(c.value).hp;
        }
      }
    }
    expect(nonStandbyHp).toBe(2);
  });
});

describe("qhako 5.54 parity (spaceOccupy SpaceSatellite dissatisfaction vs fuel)", () => {
  it("updates SpaceSatellite dis (not fuel value2) on spaceOccupy success and failure (Perl hako-turn.cgi:3856-3863)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "OccA");
    const idB = await mustCreateIsland(hako, "OccB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    grantSpacePrize(islA);
    islA.money = 10000;
    if (!hako.spaceMap) throw new Error("spaceMap missing");
    hako.islandTurn = 20;
    hako.spaceMap.solarWindTurn = 100;

    // 衛星 (5,5) に隣接する同国施設 (SpaceBase) を置いて count = 2 にする
    const adj = stepHex(5, 5, 1);
    hako.spaceMap.grid[5][5] = {
      kind: LandKind.SpaceSatellite,
      value: 2,
      value2: 85,
      dis: 35,
      nation: idB,
    };
    hako.spaceMap.grid[adj.sx][adj.sy] = {
      kind: LandKind.SpaceBase,
      value: 0,
      value2: 10,
      nation: idB,
    };
    islB.satellites[2] = 1;
    islA.satellites[2] = 0;

    // 占領失敗 (random(2) -> 1): dis が +20 され、燃料 value2 は不変
    const failRes = executeSpaceCommand(
      makeSubmapCtx(hako, () => 1),
      islA,
      { kind: coms.coms.spaceOccupy.id, target: idA, x: 5, y: 5, arg: 0 },
      coms.coms.spaceOccupy.cost,
    );
    expect(failRes).toBe(1);
    expect(hako.spaceMap.grid[5][5].nation).toBe(idB);
    expect(hako.spaceMap.grid[5][5].value2).toBe(85);
    expect(getSpaceDis(hako.spaceMap.grid[5][5])).toBe(55);
    expect(hako.spaceMap.grid[5][5].dis).toBe(55);

    // 占領成功 (random(2) -> 0): dis が -20 され、所有移転、燃料 value2 は不変
    const sucRes = executeSpaceCommand(
      makeSubmapCtx(hako, () => 0),
      islA,
      { kind: coms.coms.spaceOccupy.id, target: idA, x: 5, y: 5, arg: 0 },
      coms.coms.spaceOccupy.cost,
    );
    expect(sucRes).toBe(1);
    expect(hako.spaceMap.grid[5][5].nation).toBe(idA);
    expect(islB.satellites[2]).toBe(1);
    expect(islA.satellites[2]).toBe(0);
    expect(hako.spaceMap.grid[5][5].value2).toBe(85);
    expect(getSpaceDis(hako.spaceMap.grid[5][5])).toBe(35);
    expect(hako.spaceMap.grid[5][5].dis).toBe(35);

    // 非衛星施設 (SpaceBase) は従来通り value2 が不満度として増減する
    hako.spaceMap.grid[adj.sx][adj.sy] = {
      kind: LandKind.SpaceBase,
      value: 0,
      value2: 30,
      nation: idB,
    };
    const baseSuc = executeSpaceCommand(
      makeSubmapCtx(hako, () => 0),
      islA,
      {
        kind: coms.coms.spaceOccupy.id,
        target: idA,
        x: adj.sx,
        y: adj.sy,
        arg: 0,
      },
      coms.coms.spaceOccupy.cost,
    );
    expect(baseSuc).toBe(1);
    expect(hako.spaceMap.grid[adj.sx][adj.sy].nation).toBe(idA);
    expect(hako.spaceMap.grid[adj.sx][adj.sy].value2).toBe(10);
    expect(getSpaceDis(hako.spaceMap.grid[adj.sx][adj.sy])).toBe(10);
  });
});

describe("SpaceDefence interception center at aim coordinates (w2_09)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("checks SpaceDefence around aim (x, y) rather than impact (tx, ty)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SpDefAtk");
    const idB = await mustCreateIsland(hako, "SpDefDef");
    const islA = mustGetIsland(hako, idA);
    islA.money = 50000;
    islA.prize = formatPrize({
      turns: [],
      flags: 512,
      monsters: 0,
      monstersMask: 0n,
    });
    if (!hako.spaceMap) throw new Error("spaceMap missing");
    // 盤面をクリア（SpaceBase のみ残す）
    for (let cx = 0; cx < hako.spaceMap.size; cx++) {
      for (let cy = 0; cy < hako.spaceMap.size; cy++) {
        hako.spaceMap.grid[cx][cy] = {
          kind: LandKind.Sea,
          value: 0,
          value2: 0,
          nation: 0,
        };
      }
    }
    hako.spaceMap.grid[0][0] = {
      kind: LandKind.SpaceBase,
      value: 0,
      value2: 0,
      nation: idA,
    };

    // 照準 (5, 5)、random(7)=1 -> 着弾点 impact = stepHex(5, 5, 1)
    const aimX = 5;
    const aimY = 5;
    const impact = stepHex(aimX, aimY, 1);

    // 照準の2hex圏内かつ着弾点から3hex離れた座標を探す
    const aimRange2 = new Set<string>();
    for (let d = 1; d < 19; d++) {
      const p = stepHex(aimX, aimY, d);
      aimRange2.add(`${p.sx},${p.sy}`);
    }
    const impactRange2 = new Set<string>();
    for (let d = 0; d < 19; d++) {
      const p = stepHex(impact.sx, impact.sy, d);
      impactRange2.add(`${p.sx},${p.sy}`);
    }
    let onlyNearAim: [number, number] | null = null;
    let onlyNearImpact: [number, number] | null = null;
    for (let cx = 1; cx < hako.spaceMap.size - 1; cx++) {
      for (let cy = 1; cy < hako.spaceMap.size - 1; cy++) {
        const key = `${cx},${cy}`;
        if (cx === aimX && cy === aimY) continue;
        if (cx === impact.sx && cy === impact.sy) continue;
        if (!onlyNearAim && aimRange2.has(key) && !impactRange2.has(key)) {
          onlyNearAim = [cx, cy];
        }
        if (!onlyNearImpact && !aimRange2.has(key) && impactRange2.has(key)) {
          onlyNearImpact = [cx, cy];
        }
      }
    }
    if (!onlyNearAim || !onlyNearImpact) {
      throw new Error("Could not find asymmetric test coordinates");
    }

    const missileRand = (n: number) => {
      if (n === 2) return 1; // 50% miss 回避
      if (n === 7) return 1; // stepHex(aim, 1) = impact へ着弾
      return 0;
    };

    // Case A: 防衛施設が照準2hex圏内（着弾点からは3hex外） -> 照準起点のため迎撃される
    hako.spaceMap.grid[impact.sx][impact.sy] = {
      kind: LandKind.SpaceUnit,
      value: 0,
      value2: 0,
      nation: idB,
    };
    hako.spaceMap.grid[onlyNearAim[0]][onlyNearAim[1]] = {
      kind: LandKind.SpaceDefence,
      value: 0,
      value2: 0,
      nation: idB,
    };
    const resA = executeSpaceCommand(
      makeSubmapCtx(hako, missileRand),
      islA,
      {
        kind: coms.coms.spaceMissilePP.id,
        target: idA,
        x: aimX,
        y: aimY,
        arg: 1,
      },
      coms.coms.spaceMissilePP.cost,
    );
    expect(resA).toBe(1);
    expect(hako.spaceMap.grid[impact.sx][impact.sy].kind).toBe(
      LandKind.SpaceUnit,
    );

    // Case B: 防衛施設を着弾点2hex圏内（照準からは3hex外）へ移動 -> 照準起点のため迎撃されず破壊される
    hako.spaceMap.grid[onlyNearAim[0]][onlyNearAim[1]] = {
      kind: LandKind.Sea,
      value: 0,
      value2: 0,
      nation: 0,
    };
    hako.spaceMap.grid[onlyNearImpact[0]][onlyNearImpact[1]] = {
      kind: LandKind.SpaceDefence,
      value: 0,
      value2: 0,
      nation: idB,
    };
    const resB = executeSpaceCommand(
      makeSubmapCtx(hako, missileRand),
      islA,
      {
        kind: coms.coms.spaceMissilePP.id,
        target: idA,
        x: aimX,
        y: aimY,
        arg: 1,
      },
      coms.coms.spaceMissilePP.cost,
    );
    expect(resB).toBe(1);
    expect(hako.spaceMap.grid[impact.sx][impact.sy].kind).toBe(LandKind.Sea);
  });
});

describe("spaceLaunch overwriting SpaceSatellite (w2_09)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("derives dissatisfaction from dis rather than fuel value2", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "LaunchSat");
    const islA = mustGetIsland(hako, idA);
    islA.money = 50000;
    islA.prize = formatPrize({
      turns: [],
      flags: 512,
      monsters: 0,
      monstersMask: 0n,
    });
    islA.satellites[2] = 1;
    if (!hako.spaceMap) throw new Error("spaceMap missing");

    // 衛星セル: value2=100(燃料), dis=50(不満度)
    hako.spaceMap.grid[4][4] = {
      kind: LandKind.SpaceSatellite,
      value: 2000,
      value2: 100,
      dis: 50,
      nation: idA,
    };

    const res = executeSpaceCommand(
      makeSubmapCtx(hako, () => 0),
      islA,
      {
        kind: coms.coms.spaceLaunch.id,
        target: idA,
        x: 4,
        y: 4,
        arg: 1,
      },
      coms.coms.spaceLaunch.cost,
    );
    expect(res).toBe(1);
    expect(islA.satellites[2]).toBe(1); // 次の spaceEstimate まで変わらない
    expect(hako.spaceMap.grid[4][4]).toEqual({
      kind: LandKind.SpaceUnit,
      value: 0,
      value2: 20, // Math.max(0, 50 - 30); 燃料100から-30(70)にならないこと
      nation: idA,
    });
  });
});

describe("qhako parity w2_10: Ocean PP missile removes legacy value<100 branch", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("always uses err=7 scatter, monsterSpec decoding, and 1 damage even when OceanMonster value < 100 (Perl hako-turn.cgi:4038-4153)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0, giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "OceanPpLegacyIsl");
    const isl = mustGetIsland(hako, id);
    isl.money = 10000;
    isl.turnsu = 50;
    isl.evil = 50;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    isl.lands[1][1] = { kind: LandKind.Base, value: 200 }; // Lv5 基地

    // value < 100 の怪獣 (kind=0, HP=3 -> encodeMonsterValue(0, 3) === 3)
    hako.oceanMap.grid[4][4] = {
      kind: LandKind.OceanMonster,
      value: encodeMonsterValue(0, 3),
    };

    // 1) err=7 誤差着弾が value < 100 でも無効化されず、r=1 なら (4,4) を外すこと
    const ctxMiss: TurnContext = {
      turn: 10,
      logData: hako.logData,
      islandMemo: { [id]: createIslandMemo() },
      getIsland: (gid) => hako.islands.find((i) => i.id === gid),
      random: (n) => (n === 7 ? 1 : 0),
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
      oceanMap: hako.oceanMap,
    };
    const resMiss = executeOceanCommand(
      ctxMiss,
      isl,
      { kind: coms.coms.oceanMissilePP.id, target: id, x: 4, y: 4, arg: 1 },
      coms.coms.oceanMissilePP.cost,
    );
    expect(resMiss).toBe(1);
    expect(hako.oceanMap.grid[4][4].kind).toBe(LandKind.OceanMonster);
    expect(hako.oceanMap.grid[4][4].value).toBe(3);

    // 2) r=0 で中心着弾してもダメージは 1 固定（旧3ダメージで即死しない）
    const ctxHit: TurnContext = {
      ...ctxMiss,
      random: () => 0,
    };
    executeOceanCommand(
      ctxHit,
      isl,
      { kind: coms.coms.oceanMissilePP.id, target: id, x: 4, y: 4, arg: 1 },
      coms.coms.oceanMissilePP.cost,
    );
    expect(hako.oceanMap.grid[4][4].kind).toBe(LandKind.OceanMonster);
    expect(hako.oceanMap.grid[4][4].value).toBe(2);

    // 3) 残り2発で撃破時、種別は monsterSpec 通り kind=0（旧レガシー種別9誤判定にならない）
    // Perl hako-turn.cgi:4131-4132: 餌は一時値に入り、ストックは変わらない
    isl.esa = 6;
    ctxHit.islandMemo[id].esaAcquired = -1;
    executeOceanCommand(
      ctxHit,
      isl,
      { kind: coms.coms.oceanMissilePP.id, target: id, x: 4, y: 4, arg: 2 },
      coms.coms.oceanMissilePP.cost,
    );
    expect(hako.oceanMap.grid[4][4].kind).toBe(LandKind.Sea);
    expect(ctxHit.islandMemo[id].esaAcquired).toBe(0);
    expect(isl.esa).toBe(6);
  });
});

describe("qhako parity w2_10: SpaceSatellite new build subtracts 30 from existing dis", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("inherits existing cell dis minus 30 (not 0) when building a satellite on SpaceUnit or SpaceCity (Perl hako-turn.cgi:3950-3954, 3997)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SatDisIsl");
    const isl = mustGetIsland(hako, id);
    isl.money = 100000;
    isl.prize = formatPrize({
      turns: [],
      flags: 512,
      monsters: 0,
      monstersMask: 0n,
    });
    if (!hako.spaceMap) throw new Error("spaceMap missing");

    // 衛星建設の前提条件: 自国所有の宇宙工場
    hako.spaceMap.grid[1][1] = {
      kind: LandKind.SpaceFactory,
      value: 30,
      value2: 0,
      nation: id,
    };

    // 1) 不満度 80 の完成済み SpaceUnit 上に衛星を新規建設 -> dis = 50 (0 ではない)
    hako.spaceMap.grid[2][2] = {
      kind: LandKind.SpaceUnit,
      value: 10,
      value2: 80,
      nation: id,
    };
    const resUnit = executeSpaceCommand(
      makeSubmapCtx(hako, () => 0),
      isl,
      {
        kind: coms.coms.satWeather.id,
        target: id,
        x: 2,
        y: 2,
        arg: 0,
      },
      coms.coms.satWeather.cost,
    );
    expect(resUnit).toBe(1);
    expect(hako.spaceMap.grid[2][2]).toEqual({
      kind: LandKind.SpaceSatellite,
      value: 0,
      value2: 100,
      dis: 50,
      nation: id,
    });

    // 2) 不満度 80 の SpaceCity 上に衛星を新規建設 -> dis = 50 (0 ではない)
    hako.spaceMap.grid[3][3] = {
      kind: LandKind.SpaceCity,
      value: 20,
      value2: 80,
      nation: id,
    };
    const resCity = executeSpaceCommand(
      makeSubmapCtx(hako, () => 0),
      isl,
      {
        kind: coms.coms.satDefence.id,
        target: id,
        x: 3,
        y: 3,
        arg: 0,
      },
      coms.coms.satDefence.cost,
    );
    expect(resCity).toBe(1);
    expect(hako.spaceMap.grid[3][3]).toEqual({
      kind: LandKind.SpaceSatellite,
      value: coms.coms.satDefence.id - coms.coms.satWeather.id,
      value2: 100,
      dis: 50,
      nation: id,
    });

    // 3) 不満度 20 の SpaceUnit 上に新規建設 -> 即時 0 クランプせず -10 を保持 (Perl hako-turn.cgi:3997)
    hako.spaceMap.grid[4][4] = {
      kind: LandKind.SpaceUnit,
      value: 10,
      value2: 20,
      nation: id,
    };
    const resClamp = executeSpaceCommand(
      makeSubmapCtx(hako, () => 0),
      isl,
      {
        kind: coms.coms.satWeather.id,
        target: id,
        x: 4,
        y: 4,
        arg: 0,
      },
      coms.coms.satWeather.cost,
    );
    expect(resClamp).toBe(1);
    expect(hako.spaceMap.grid[4][4].dis).toBe(-10);
  });
});

describe("qhako parity w3_10/w4_03: space monster Earth arrival does not force-drop a monster onto a random island", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("increments earthAttack and logs spaceMonsterEarthAttack without directly placing a monster on any island (Perl hako-turn.cgi:9235, 10249-10252)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "EarthSafeIsl");
    const isl = mustGetIsland(hako, id);
    hako.islandTurn = 20;
    if (!hako.spaceMap) throw new Error("spaceMap missing");
    hako.spaceMap.solarWindTurn = 100;

    // 島の全マスを既知の状態に固定（町・森・基地を配置し、怪獣は0体にする）
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    isl.lands[2][2] = { kind: LandKind.Town, value: 50 };
    isl.lands[3][3] = { kind: LandKind.Forest, value: 10 };
    isl.lands[4][4] = { kind: LandKind.Base, value: 0 };

    // 宇宙マップの地球(7,7)の左隣(6,7)に宇宙怪獣を配置し、地球方向へ移動させる
    for (let x = 0; x < hako.spaceMap.size; x++) {
      for (let y = 0; y < hako.spaceMap.size; y++) {
        if (x === 7 && y === 7) continue;
        hako.spaceMap.grid[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    hako.spaceMap.grid[6][7] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(32, 5),
    };

    const events: string[] = [];
    const baseCtx = makeSubmapCtx(hako, (n) => (n === 4 ? 1 : 0));
    const ctx: TurnContext = {
      ...baseCtx,
      logEvent: (event) => {
        if (event.kind === "qhako.spaceEvent") {
          events.push(event.eventKey);
        }
      },
    };

    processSpaceTurn(ctx, hako, (n) => (n === 4 ? 1 : 0));

    // earthAttack が +1 され、宇宙怪獣は消滅し、地球は維持される
    expect(getEarthAttackCount(hako.spaceMap)).toBe(1);
    expect(hako.spaceMap.grid[6][7].kind).toBe(LandKind.Sea);
    expect(hako.spaceMap.grid[7][7].kind).toBe(LandKind.SpaceEarth);

    // 地球到達ログのみが出力され、島への直接特攻ログは出力されない
    expect(events).toContain("spaceMonsterEarthAttack");
    expect(events).not.toContain("spaceMonsterAttack");

    // 島上に怪獣が即座に強制配置されないこと（町・森・基地も無傷）
    const islandMonsters = isl.lands
      .flat()
      .filter((cell) => cell.kind === LandKind.Monster);
    expect(islandMonsters).toHaveLength(0);
    expect(isl.lands[2][2]).toEqual({ kind: LandKind.Town, value: 50 });
    expect(isl.lands[3][3]).toEqual({ kind: LandKind.Forest, value: 10 });
    expect(isl.lands[4][4]).toEqual({ kind: LandKind.Base, value: 0 });
  });

  it("restores Sea backing terrain in estimateIsland and at turn end for normal islands but not on Battle Field while preserving undersea Town/Farm (Perl hako-turn.cgi:9622-9630)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const normalId = await mustCreateIsland(hako, "SeaRestoreNormal");
    const bfId = await mustCreateIsland(hako, "SeaRestoreBF");
    const normalIsl = mustGetIsland(hako, normalId);
    const bfIsl = mustGetIsland(hako, bfId);
    bfIsl.id = 91; // Battle Field

    for (const isl of [normalIsl, bfIsl]) {
      isl.food = 50000;
      isl.money = 50000;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      isl.lands[1][1] = { kind: LandKind.Town, value: 50 };
    }

    // 1. estimateIsland 単体で海セルの裏地形が表へ復帰し、海底都市・海底農場は維持されること
    normalIsl.lands[2][2] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Sbase,
      value2: 40,
    };
    normalIsl.lands[2][3] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Sea,
      value2: 15,
    };
    normalIsl.lands[3][2] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 60,
    };
    normalIsl.lands[3][3] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 25,
    };

    estimateIsland(normalIsl);

    expect(normalIsl.lands[2][2]).toEqual({
      kind: LandKind.Sbase,
      value: 40,
      kind2: LandKind.Sea,
      value2: 0,
    });
    expect(normalIsl.lands[2][3]).toEqual({
      kind: LandKind.Sea,
      value: 15,
      kind2: LandKind.Sea,
      value2: 0,
    });
    expect(normalIsl.lands[3][2]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 60,
    });
    expect(normalIsl.lands[3][3]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 25,
    });
    expect(normalIsl.pop).toBe(110); // Town(50) + UnderseaTown(60)
    expect(normalIsl.farm).toBe(25); // UnderseaFarm(25)

    // 2. ターン中に海セルへ裏地形が残った場合、災害処理中は戻らず、当ターン終了時の最終集計で表へ復帰すること
    normalIsl.lands[4][4] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Oil,
      value2: 0,
    };
    const rpx = [0];
    const rpy = [0];
    processIslandDisastersAndPrizes(
      makeSubmapCtx(hako, (n) => (n > 0 ? n - 1 : 0)),
      normalIsl,
      rpx,
      rpy,
    );
    expect(normalIsl.lands[4][4].kind).toBe(LandKind.Sea);
    estimateIsland(normalIsl);
    expect(normalIsl.lands[4][4]).toEqual({
      kind: LandKind.Oil,
      value: 0,
      kind2: LandKind.Sea,
      value2: 0,
    });
    // 海底都市・海底農場は引き続き維持
    expect(normalIsl.lands[3][2].kind).toBe(LandKind.Sea);
    expect(normalIsl.lands[3][2].kind2).toBe(LandKind.Town);
    expect(normalIsl.lands[3][3].kind).toBe(LandKind.Sea);
    expect(normalIsl.lands[3][3].kind2).toBe(LandKind.Farm);

    // 3. Battle Field は estimateE を通らないので海裏地形が戻らず (Perl hako-turn.cgi:5779-5810)、海底都市・海底農場は維持されること
    bfIsl.lands[5][5] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Sbase,
      value2: 30,
    };
    bfIsl.lands[5][6] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 45,
    };
    bfIsl.lands[6][5] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 20,
    };

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    expect(bfIsl.lands[5][5]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Sbase,
      value2: 30,
    });
    expect(bfIsl.lands[5][6].kind).toBe(LandKind.Sea);
    expect(bfIsl.lands[5][6].kind2).toBe(LandKind.Town);
    expect(bfIsl.lands[6][5].kind).toBe(LandKind.Sea);
    expect(bfIsl.lands[6][5].kind2).toBe(LandKind.Farm);
  });
});

describe("qhako parity w3_04: MissileK>=30 overload monster UN protection removal", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("spawns MissileK>=30 overload monsters even under UN protection (Perl hako-turn.cgi:6092)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 30, disMonster: 5 });

    const setupIsland = async (name: string, turnsu: number, evil: number) => {
      const hako = new Hakojima();
      const id = await mustCreateIsland(hako, name);
      const isl = mustGetIsland(hako, id);
      isl.turnsu = turnsu;
      isl.evil = evil;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      // MissileK >= 30 を満たす基地 6 基 (Lv5 x 6 = 30)
      for (let x = 0; x < 6; x++) {
        isl.lands[x][0] = { kind: LandKind.Base, value: 200 };
      }
      isl.lands[4][4] = { kind: LandKind.Town, value: 60 };

      const rpx: number[] = [];
      const rpy: number[] = [];
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          rpx.push(x);
          rpy.push(y);
        }
      }
      return { hako, isl, rpx, rpy };
    };

    // 1) turnsu + evil < unProtectionTurns の国連保護期間中でも出現する
    {
      const { hako, isl, rpx, rpy } = await setupIsland(
        "UnProtOverload1",
        5,
        10,
      );
      const appearedKinds: number[] = [];
      const ctx: TurnContext = {
        hako,
        turn: 10,
        logData: hako.logData,
        islandMemo: { [isl.id]: createIslandMemo() },
        getIsland: (gid) => hako.islands.find((i) => i.id === gid),
        random: () => 0,
        logEvent: (ev) => {
          if (ev.kind === "disaster.monsterAppear") {
            appearedKinds.push(ev.monsterKind);
          }
        },
        pushHistoryEvent: () => {},
        logPrize: () => {},
        enqueueDelayedCommand: () => {},
      };
      const spawned = spawnMissileOverloadMonster(ctx, isl, 9995, rpx, rpy);
      expect(spawned).toBe(true);
      expect(isl.lands[4][4].kind).toBe(LandKind.Monster);
      expect(appearedKinds).toEqual([17]); // タイムボカン
    }

    // 2) evil === 0 の国連保護中でも出現する（spawnMissileOverloadMonster / processQhakoMonsters 双方）
    {
      const { hako, isl, rpx, rpy } = await setupIsland(
        "UnProtOverload2",
        100,
        0,
      );
      const appearedKinds: number[] = [];
      const ctx: TurnContext = {
        hako,
        turn: 100,
        logData: hako.logData,
        islandMemo: { [isl.id]: createIslandMemo() },
        getIsland: (gid) => hako.islands.find((i) => i.id === gid),
        random: (n) => (n === 10000 ? 9990 : 0),
        logEvent: (ev) => {
          if (ev.kind === "disaster.monsterAppear") {
            appearedKinds.push(ev.monsterKind);
          }
        },
        pushHistoryEvent: () => {},
        logPrize: () => {},
        enqueueDelayedCommand: () => {},
      };
      processQhakoMonsters(ctx, hako, isl, rpx, rpy);
      expect(appearedKinds).toEqual([18]); // 反撃いのらが出現ログに記録される
    }

    // 3) disMonster === 0 または r <= 9969 では出現しない
    {
      applyRuleset("qhako", { unProtectionTurns: 30, disMonster: 0 });
      const { hako, isl, rpx, rpy } = await setupIsland(
        "UnProtOverloadZero",
        5,
        0,
      );
      const ctx: TurnContext = {
        hako,
        turn: 10,
        logData: hako.logData,
        islandMemo: { [isl.id]: createIslandMemo() },
        getIsland: (gid) => hako.islands.find((i) => i.id === gid),
        random: () => 0,
        logEvent: () => {},
        pushHistoryEvent: () => {},
        logPrize: () => {},
        enqueueDelayedCommand: () => {},
      };
      expect(spawnMissileOverloadMonster(ctx, isl, 9995, rpx, rpy)).toBe(false);
      expect(isl.lands[4][4].kind).toBe(LandKind.Town);

      applyRuleset("qhako", { unProtectionTurns: 30, disMonster: 5 });
      expect(spawnMissileOverloadMonster(ctx, isl, 9969, rpx, rpy)).toBe(false);
      expect(isl.lands[4][4].kind).toBe(LandKind.Town);
    }
  });
});

describe("w2_09 Task 1: oceanHex monster movement retry, ship trampling, and movement logs", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("retries up to 3 times to avoid obstacles, tramples ocean ships, and emits localized movement/trample logs", async () => {
    applyRuleset("qhako", { disMonster: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "OceanMonTest");
    const size = hako.oceanMap.size;

    const clearOcean = () => {
      for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
          hako.oceanMap.grid[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
    };

    // 1. 障害物隣接時の最大3回リトライ移動 & 通常移動ログ (monsterMove)
    clearOcean();
    const mx = 5;
    const my = 5;
    const monVal = encodeMonsterValue(9, 18); // シーいのら
    hako.oceanMap.grid[mx][my] = {
      kind: LandKind.OceanMonster,
      value: monVal,
    };
    const p1 = stepHex(mx, my, 1);
    const p2 = stepHex(mx, my, 2);
    const p3 = stepHex(mx, my, 3);
    hako.oceanMap.grid[p1.sx][p1.sy] = {
      kind: LandKind.OceanIsland,
      value: 0,
    };
    hako.oceanMap.grid[p2.sx][p2.sy] = {
      kind: LandKind.Fuji,
      value: 0,
    };

    const shuffleCalls = size * size - 1;
    let callCount = 0;
    const dirs1 = [0, 1, 2]; // d=1(OceanIsland), d=2(Fuji), d=3(Sea)
    let dirIdx1 = 0;
    const rng1 = (n: number) => {
      callCount++;
      if (callCount <= shuffleCalls) return 0;
      if (n === 6) {
        return dirs1[dirIdx1++] ?? 2;
      }
      return 0;
    };

    const logs1: Array<{ event: unknown; id?: number; tId?: number }> = [];
    const ctx1: TurnContext = {
      turn: 10,
      logData: hako.logData,
      islandMemo: { [id]: createIslandMemo() },
      getIsland: (gid) => hako.islands.find((i) => i.id === gid),
      random: rng1,
      logEvent: (event, logId, tId) => {
        logs1.push({ event, id: logId, tId });
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
      oceanMap: hako.oceanMap,
    };

    processOceanTurn(ctx1, hako, rng1);

    // 1回目(OceanIsland)・2回目(Fuji)を回避し、3回目(d=3, Sea)へ移動
    expect(hako.oceanMap.grid[mx][my].kind).toBe(LandKind.Sea);
    expect(hako.oceanMap.grid[p3.sx][p3.sy].kind).toBe(LandKind.OceanMonster);
    expect(hako.oceanMap.grid[p3.sx][p3.sy].value).toBe(monVal);
    expect(dirIdx1).toBe(3);

    const moveLog = logs1.find(
      (l) =>
        (l.event as { kind?: string; eventKey?: string }).kind ===
          "qhako.oceanEvent" &&
        (l.event as { eventKey?: string }).eventKey === "monsterMove",
    );
    expect(moveLog).toBeDefined();
    expect(moveLog?.id).toBe(OCEAN_LOG_ID);
    expect(
      (moveLog?.event as { point?: [number, number] } | undefined)?.point,
    ).toEqual([p3.sx, p3.sy]);

    // 2. 海域艦船の踏破 & 踏破ログ (monsterTrample)
    clearOcean();
    hako.oceanMap.grid[mx][my] = {
      kind: LandKind.OceanMonster,
      value: monVal,
    };
    hako.oceanMap.grid[p1.sx][p1.sy] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(0, 5, id),
      kind2: LandKind.Sea,
      value2: 3,
      nation: id,
    };

    let callCount2 = 0;
    const rng2 = (n: number) => {
      callCount2++;
      if (callCount2 <= shuffleCalls) return 0;
      if (n === 6) return 0; // d=1 -> p1 (FishSShip)
      return 0;
    };
    const logs2: Array<{ event: unknown; id?: number; tId?: number }> = [];
    const ctx2: TurnContext = {
      ...ctx1,
      random: rng2,
      logEvent: (event, logId, tId) => {
        logs2.push({ event, id: logId, tId });
      },
    };

    processOceanTurn(ctx2, hako, rng2);

    expect(hako.oceanMap.grid[mx][my].kind).toBe(LandKind.Sea);
    expect(hako.oceanMap.grid[p1.sx][p1.sy].kind).toBe(LandKind.OceanMonster);
    expect(hako.oceanMap.grid[p1.sx][p1.sy].value).toBe(monVal);
    expect(hako.oceanMap.grid[p1.sx][p1.sy].value2).toBe(0);
    expect(hako.oceanMap.grid[p1.sx][p1.sy].nation).toBe(0);

    const trampleLog = logs2.find(
      (l) =>
        (l.event as { kind?: string; eventKey?: string }).kind ===
          "qhako.oceanEvent" &&
        (l.event as { eventKey?: string }).eventKey === "monsterTrample",
    );
    expect(trampleLog).toBeDefined();
    expect(trampleLog?.id).toBe(OCEAN_LOG_ID);
    expect(
      (trampleLog?.event as { point?: [number, number] } | undefined)?.point,
    ).toEqual([p1.sx, p1.sy]);

    // 3. 日英ロケールでフォールバック文字列にならないこと
    const jaMove = formatLogText(
      JSON.stringify(moveLog?.event),
      getLocale("ja"),
    );
    const enMove = formatLogText(
      JSON.stringify(moveLog?.event),
      getLocale("en"),
    );
    const jaTrample = formatLogText(
      JSON.stringify(trampleLog?.event),
      getLocale("ja"),
    );
    const enTrample = formatLogText(
      JSON.stringify(trampleLog?.event),
      getLocale("en"),
    );
    expect(jaMove).not.toContain("monsterMove");
    expect(enMove).not.toContain("monsterMove");
    expect(jaTrample).not.toContain("monsterTrample");
    expect(enTrample).not.toContain("monsterTrample");
  });
});

describe("w2_09 Task 2: spaceHex SpaceFactory huge meteor appearance log", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("emits spaceHugeMeteo event log before wideDamageSpace damage logs with ja/en localization", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SpaceMeteoTest");
    hako.islandTurn = 20;
    hako.spaceMap.solarWindTurn = 100;

    const size = hako.spaceMap.size;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        if (x === 7 && y === 7) continue;
        hako.spaceMap.grid[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    hako.spaceMap.grid[3][3] = {
      kind: LandKind.SpaceFactory,
      value: 50,
      value2: 40,
      nation: id,
    };
    const adj = stepHex(3, 3, 1);
    hako.spaceMap.grid[adj.sx][adj.sy] = {
      kind: LandKind.SpaceCity,
      value: 20,
      value2: 10,
      nation: id,
    };

    const logs: Array<{
      event: {
        kind?: string;
        eventKey?: string;
        island?: string;
        point?: [number, number];
      };
      id?: number;
      tId?: number;
    }> = [];
    const rng = (n: number) => (n === 1000000 ? 0 : n === 100 ? 99 : 0);
    const ctx: TurnContext = {
      turn: 20,
      logData: hako.logData,
      islandMemo: { [id]: createIslandMemo() },
      getIsland: (gid) => hako.islands.find((i) => i.id === gid),
      random: rng,
      logEvent: (event, logId, tId) => {
        logs.push({
          event: event as {
            kind?: string;
            eventKey?: string;
            island?: string;
            point?: [number, number];
          },
          id: logId,
          tId,
        });
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
      spaceMap: hako.spaceMap,
    };

    (hako.spaceMap as SpaceSubmapState).area = 2;
    spaceHex(ctx, hako, rng);

    // 巨大隕石により中心の宇宙工場は虚無化、隣接都市は破壊ユニット化
    expect(hako.spaceMap.grid[3][3].kind).toBe(LandKind.Sea);
    expect(hako.spaceMap.grid[adj.sx][adj.sy].kind).toBe(LandKind.SpaceUnit);
    expect(hako.spaceMap.grid[adj.sx][adj.sy].value).toBe(20);

    // wideDamageSpace 被害ログより前に spaceHugeMeteo 出現ログが出力されていること
    const appearIdx = logs.findIndex(
      (l) =>
        l.event.kind === "qhako.spaceEvent" &&
        l.event.eventKey === "spaceHugeMeteo",
    );
    const voidIdx = logs.findIndex(
      (l) =>
        l.event.kind === "qhako.spaceEvent" &&
        l.event.eventKey === "wideDamageSpaceVoid",
    );
    expect(appearIdx).toBeGreaterThanOrEqual(0);
    expect(voidIdx).toBeGreaterThan(appearIdx);

    const appearLog = logs[appearIdx];
    expect(appearLog.id).toBe(id);
    expect(appearLog.tId).toBe(SPACE_LOG_ID);
    expect(appearLog.event.island).toBe("SpaceMeteoTest");
    expect(appearLog.event.point).toEqual([3, 3]);

    // 日英ロケールでフォールバックにならないこと
    const jaText = formatLogText(
      JSON.stringify(appearLog.event),
      getLocale("ja"),
    );
    const enText = formatLogText(
      JSON.stringify(appearLog.event),
      getLocale("en"),
    );
    expect(jaText).toContain("巨大な隕石");
    expect(jaText).not.toContain("spaceHugeMeteo");
    expect(enText).toContain("huge meteor");
    expect(enText).not.toContain("spaceHugeMeteo");
  });
});

describe("qhako parity w3_02: unclamped ship upkeep in processEachHex propagates to facility upkeep shortage", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("deducts own-island ship upkeep without 0-clamping in processEachHex and cascades shortage to subsequent Fire and foggy Defence hexes without double-charging", async () => {
    applyRuleset("qhako", {
      disFire: 0,
      disMonster: 0,
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFalldown: 0,
    });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "ShipUpkeepCascadeIsl");
    const isl = mustGetIsland(hako, id);
    isl.evil = 100;
    isl.turnsu = 100;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }

    // (0,0) に自島所属 ProbeShip (moneyCost=100, foodCost=100)
    isl.lands[0][0] = {
      kind: LandKind.ProbeShip,
      value: encodeShipValue(2, 2, id),
      kind2: LandKind.Sea,
      value2: 0,
    };
    // (1,0) に消防署 (維持費3億, 不足時荒地化)
    isl.lands[1][0] = { kind: LandKind.Fire, value: 0 };
    // (5,0) に霧付き防衛施設 (lv=20, 維持費50億, 不足時自爆: 消防署と離して自爆の広域被害を分離)
    isl.lands[5][0] = { kind: LandKind.Defence, value: 20 };

    // 初期資金 60億: 船舶維持費が無ければ消防署(3億)+霧付き防衛施設(50億)=53億を払って両施設生存する残高
    // ProbeShip (100億) を先に減算すると -40億 (0クランプなし) となり、後続2施設がともに維持費不足になる
    isl.money = 60;
    isl.food = 50;

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let y = 0; y < settings.islandSize; y++) {
      for (let x = 0; x < settings.islandSize; x++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    const ctx = makeSubmapCtx(hako, (n) => (n > 0 ? n - 1 : 0));
    processEachHex(ctx, isl, rpx, rpy);

    // 資金・食料は 0 クランプされずマイナスになる
    expect(isl.money).toBe(-40);
    expect(isl.food).toBe(-50);
    // 後続の消防署は維持費不足で荒地化
    expect(isl.lands[1][0].kind).toBe(LandKind.Waste);
    // 後続の霧付き防衛施設は維持費不足で自爆（wideDamage により中心マスは海没）
    expect(isl.lands[5][0].kind).toBe(LandKind.Sea);

    // engine.ts と同様に skipUpkeep: true で後続の processQhakoShips を実行しても二重減算されない
    processQhakoShips(ctx, isl, rpx, rpy, { skipUpkeep: true });
    expect(isl.money).toBe(-40);
    expect(isl.food).toBe(-50);
  });

  it("does not double-deduct ship upkeep across processEachHex and processQhakoShips during turnMain", async () => {
    applyRuleset("qhako", {
      disFire: 0,
      disMonster: 0,
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFalldown: 0,
      unProtectionTurns: 0,
    });
    const hako = new Hakojima();
    const idWithShip = await mustCreateIsland(hako, "ShipUpkeepWithShip");
    const idNoShip = await mustCreateIsland(hako, "ShipUpkeepNoShip");
    const islWithShip = mustGetIsland(hako, idWithShip);
    const islNoShip = mustGetIsland(hako, idNoShip);

    for (const isl of [islWithShip, islNoShip]) {
      isl.evil = 100;
      isl.turnsu = 100;
      isl.money = 500;
      isl.food = 500;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      // 人口維持用の最小限の町 (死滅防止)
      isl.lands[5][5] = { kind: LandKind.Town, value: 10 };
    }
    // 島Aのみ防御中の自島イージス艦 (moneyCost=50, foodCost=0) を配置
    islWithShip.lands[0][0] = {
      kind: LandKind.AegisShip,
      value: encodeShipValue(2, 4, idWithShip),
      kind2: LandKind.Sea,
      value2: 0,
    };

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    // AegisShip維持費は processEachHex で1回分(-50)のみ減算され、processQhakoShips で二重減算(-100)されない
    expect(islWithShip.money).toBe(islNoShip.money - 50);
  });
});

describe("qhako parity w4_03: ship attack (order==4) uses MONSTER_DESTROY terrain on monster kill", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("leaves Island.lands.Osen when AegisShip kills Devil Inora (mKind===10) and Sea for Sea Inora (mKind===9) (Perl hako-turn.cgi:10506)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "ShipDestroyTerrainIsl");
    const isl = mustGetIsland(hako, id);
    isl.evil = 100;
    isl.turnsu = 100;
    isl.money = 10000;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }

    // 1) AegisShip (order=4, matk=1) の隣接マスにデビルいのら (mKind=10, HP=1) を配置
    isl.lands[3][3] = {
      kind: LandKind.AegisShip,
      value: encodeShipValue(4, 4, id),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const devilPt = stepHex(3, 3, 1);
    isl.lands[devilPt.sx][devilPt.sy] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(10, 1),
    };

    // 2) AegisShip (order=4, matk=1) の隣接マスにシーいのら (mKind=9, HP=1) を配置
    isl.lands[9][9] = {
      kind: LandKind.AegisShip,
      value: encodeShipValue(4, 4, id),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const seaPt = stepHex(9, 9, 1);
    isl.lands[seaPt.sx][seaPt.sy] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(9, 1),
    };

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    // 移動先を海以外にする必要はないが、攻撃対象マスが踏まれる前に攻撃が実行される
    const ctx = makeSubmapCtx(hako, (n) => (n > 0 ? n - 1 : 0));
    processQhakoShips(ctx, isl, rpx, rpy);

    // デビルいのら (mKind===10) 撃破跡地は汚染土壌 (Osen, value=0)
    expect(isl.lands[devilPt.sx][devilPt.sy]).toEqual({
      kind: LandKind.Osen,
      value: 0,
    });
    // シーいのら (mKind===9) 撃破跡地は海 (Sea, value=0)
    expect(isl.lands[seaPt.sx][seaPt.sy]).toEqual({
      kind: LandKind.Sea,
      value: 0,
    });
  });

  it("clamps HcomShip (shipOrder) arg >= 4 to 4 and arg < 0 to 0 (Perl hako-turn.cgi:3311-3316 / w2_07)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ClampShipA");
    const idB = await mustCreateIsland(hako, "ClampShipB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    islA.money = 10000;

    const resetShip = (order: number) => {
      islA.lands[3][3] = {
        kind: LandKind.AegisShip,
        value: encodeShipValue(order, 4, idA),
        kind2: LandKind.Sea,
        value2: 0,
      };
    };

    const logged: Array<{ event: unknown; mode?: string }> = [];
    const ctx = makeSubmapCtx(hako, () => 0);
    ctx.logEvent = (event, _id, _targetId, mode) => {
      logged.push({ event, mode });
    };

    // arg = 5 -> order = 4（arg = 4 と同等に処理されコスト消費・機密ログ出力）
    resetShip(2);
    const moneyBefore5 = islA.money;
    const res5 = executeShipCommand(
      ctx,
      islA,
      { kind: coms.coms.shipOrder.id, target: idA, x: 3, y: 3, arg: 5 },
      100,
    );
    expect(res5).toBe(0);
    expect(shipSpec(islA.lands[3][3].value).order).toBe(4);
    expect(islA.money).toBe(moneyBefore5 - 100);
    expect(logged).toHaveLength(1);
    expect(logged[0]?.mode).toBe("secret");

    // 既に order = 4 の船に arg = 5 を指定した場合は同一指令として中止（資金非消費・ログなし）
    const moneyBeforeSame = islA.money;
    const resSame = executeShipCommand(
      ctx,
      islA,
      { kind: coms.coms.shipOrder.id, target: idA, x: 3, y: 3, arg: 5 },
      100,
    );
    expect(resSame).toBe(0);
    expect(shipSpec(islA.lands[3][3].value).order).toBe(4);
    expect(islA.money).toBe(moneyBeforeSame);
    expect(logged).toHaveLength(1);

    // arg = 8 も後方互換特例なしで 4 にクランプ
    resetShip(1);
    const res8 = executeShipCommand(
      ctx,
      islA,
      { kind: coms.coms.shipOrder.id, target: idA, x: 3, y: 3, arg: 8 },
      100,
    );
    expect(res8).toBe(0);
    expect(shipSpec(islA.lands[3][3].value).order).toBe(4);

    // arg = 7 + 他島指定でも非Perl派遣せず、ターゲット島の該当マスに船が無いため中止
    resetShip(2);
    const moneyBefore7 = islA.money;
    const res7Foreign = executeShipCommand(
      ctx,
      islA,
      { kind: coms.coms.shipOrder.id, target: idB, x: 3, y: 3, arg: 7 },
      100,
    );
    expect(res7Foreign).toBe(0);
    expect(islA.lands[3][3].kind).toBe(LandKind.AegisShip);
    expect(shipSpec(islA.lands[3][3].value).order).toBe(2);
    expect(islA.money).toBe(moneyBefore7);

    // 他島滞在中の自船に対して arg = 7 を指定した場合は 4 にクランプ
    islB.lands[5][5] = {
      kind: LandKind.AegisShip,
      value: encodeShipValue(1, 4, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const res7OnB = executeShipCommand(
      ctx,
      islA,
      { kind: coms.coms.shipOrder.id, target: idB, x: 5, y: 5, arg: 7 },
      100,
    );
    expect(res7OnB).toBe(0);
    expect(shipSpec(islB.lands[5][5].value).order).toBe(4);

    // arg < 0 -> order = 0 にクランプ
    resetShip(2);
    const resNeg = executeShipCommand(
      ctx,
      islA,
      { kind: coms.coms.shipOrder.id, target: idA, x: 3, y: 3, arg: -3 },
      100,
    );
    expect(resNeg).toBe(0);
    expect(shipSpec(islA.lands[3][3].value).order).toBe(0);
  });
});

describe("qhako 5.54 parity (shipBuild silent return 0 on missing port or unsuitable terrain)", () => {
  it("returns 0 without emitting any log when no port is within 2 hexes or terrain is unsuitable (Perl hako-turn.cgi:1728, 1770-1772)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "ShipSilent");
    const isl = mustGetIsland(hako, id);

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    isl.money = 10000;
    const ctx = makeSubmapCtx(hako, (n) => (n > 0 ? n - 1 : 0));

    // 1) 港なし（浅瀬だが周囲2ヘクスに港がない）-> ログを出さず return 0
    isl.lands[5][5] = { kind: LandKind.Sea, value: 1 };
    const logCountBeforeNoPort = hako.logData.getLog().length;
    const noPortRes = executeShipCommand(
      ctx,
      isl,
      { kind: coms.coms.shipBuild.id, target: id, x: 5, y: 5, arg: 0 },
      500,
    );
    expect(noPortRes).toBe(0);
    expect(hako.logData.getLog().length).toBe(logCountBeforeNoPort);
    expect(isl.lands[5][5]).toEqual({ kind: LandKind.Sea, value: 1 });
    expect(isl.money).toBe(10000);

    // 2) 港あり・不適地形（平地 / 深海 Sea lv=0 / 油田）-> いずれもログを出さず return 0
    isl.lands[2][2] = { kind: LandKind.Port, value: 40 };
    isl.lands[2][3] = { kind: LandKind.Plains, value: 0 };
    isl.lands[3][2] = { kind: LandKind.Sea, value: 0 };
    isl.lands[3][3] = { kind: LandKind.Oil, value: 0 };

    const logCountBeforeBadTerrain = hako.logData.getLog().length;
    for (const [tx, ty] of [
      [2, 3],
      [3, 2],
      [3, 3],
    ] as const) {
      const res = executeShipCommand(
        ctx,
        isl,
        { kind: coms.coms.shipBuild.id, target: id, x: tx, y: ty, arg: 0 },
        500,
      );
      expect(res).toBe(0);
    }
    expect(hako.logData.getLog().length).toBe(logCountBeforeBadTerrain);
    expect(isl.lands[2][3]).toEqual({ kind: LandKind.Plains, value: 0 });
    expect(isl.lands[3][2]).toEqual({ kind: LandKind.Sea, value: 0 });
    expect(isl.lands[3][3]).toEqual({ kind: LandKind.Oil, value: 0 });
    expect(isl.money).toBe(10000);
  });
});

describe("qhako parity w2_09: space missile inner loop resource check uses strict > (Perl hako-turn.cgi:3620)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("stops firing when money equals unitCost (exact boundary) and fires when money > unitCost", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SpaceMsBoundaryA");
    const idB = await mustCreateIsland(hako, "SpaceMsBoundaryB");
    const islA = mustGetIsland(hako, idA);
    grantSpacePrize(islA);

    // Lv3 相当の宇宙基地を配置 (exp=100 -> Lv3)
    hako.spaceMap.grid[1][1] = {
      kind: LandKind.SpaceBase,
      value: 100,
      value2: 0,
      nation: idA,
    };

    const unitCost = 500;
    const hitRand = (n: number) => (n === 2 ? 1 : 0);

    // 1) money === unitCost: 内部ループ条件 (money > cost) が偽のため 0 発
    hako.spaceMap.grid[4][4] = {
      kind: LandKind.SpaceUnit,
      value: 0,
      value2: 0,
      nation: idB,
    };
    islA.money = unitCost;
    const resExact = executeSpaceCommand(
      makeSubmapCtx(hako, hitRand),
      islA,
      {
        kind: coms.coms.spaceMissilePP.id,
        target: idA,
        x: 4,
        y: 4,
        arg: 3,
      },
      unitCost,
    );
    // 1) money === unitCost: 外側ループ (>=) で基地到達し $flag=1 となるが、内側ループ (>) を満たさず0発でターン消費 (M17: Perl L3605,3615,3620,3820)
    expect(resExact).toBe(1);
    expect(islA.money).toBe(unitCost);
    expect(hako.spaceMap.grid[4][4].kind).toBe(LandKind.SpaceUnit);

    // 2) money === unitCost * 2: 1発目後に money === unitCost となるため 1 発で打ち切り
    islA.money = unitCost * 2;
    const resTwoUnits = executeSpaceCommand(
      makeSubmapCtx(hako, hitRand),
      islA,
      {
        kind: coms.coms.spaceMissilePP.id,
        target: idA,
        x: 4,
        y: 4,
        arg: 3,
      },
      unitCost,
    );
    expect(resTwoUnits).toBe(1);
    expect(islA.money).toBe(unitCost);
    expect(hako.spaceMap.grid[4][4].kind).toBe(LandKind.Sea);

    // 3) money === unitCost * 2 + 1: 2発発射でき、残高 1 となる
    hako.spaceMap.grid[4][4] = {
      kind: LandKind.SpaceCity,
      value: 100,
      value2: 0,
      nation: idB,
    };
    islA.money = unitCost * 2 + 1;
    const resTwoPlusOne = executeSpaceCommand(
      makeSubmapCtx(hako, hitRand),
      islA,
      {
        kind: coms.coms.spaceMissilePP.id,
        target: idA,
        x: 4,
        y: 4,
        arg: 3,
      },
      unitCost,
    );
    expect(resTwoPlusOne).toBe(1);
    expect(islA.money).toBe(1);
  });

  it("applies the same strict > boundary to weapon consumption in war mode", async () => {
    applyRuleset("qhako", { gameMode: "war" });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SpaceMsWarA");
    const idB = await mustCreateIsland(hako, "SpaceMsWarB");
    const islA = mustGetIsland(hako, idA);
    grantSpacePrize(islA);

    hako.spaceMap.grid[1][1] = {
      kind: LandKind.SpaceBase,
      value: 100,
      value2: 0,
      nation: idA,
    };
    hako.spaceMap.grid[4][4] = {
      kind: LandKind.SpaceUnit,
      value: 0,
      value2: 0,
      nation: idB,
    };

    const rawCost = 200; // < 500 -> warMode では weapon を unitCost = 20 消費
    const unitCost = Math.trunc(rawCost / 10);
    const hitRand = (n: number) => (n === 2 ? 1 : 0);

    // weapon === unitCost: 発射されない
    islA.weapon = unitCost;
    const ctxExact = { ...makeSubmapCtx(hako, hitRand), warMode: true };
    const resExact = executeSpaceCommand(
      ctxExact,
      islA,
      {
        kind: coms.coms.spaceMissilePP.id,
        target: idA,
        x: 4,
        y: 4,
        arg: 2,
      },
      rawCost,
    );
    // weapon === unitCost: 外側ループ (>=) で $flag=1、内側ループ (>) で0発発射・ターン消費 (M17: Perl L3605,3620,3820)
    expect(resExact).toBe(1);
    expect(islA.weapon).toBe(unitCost);
    expect(hako.spaceMap.grid[4][4].kind).toBe(LandKind.SpaceUnit);

    // weapon === unitCost + 1: 1発発射されて残高 1
    islA.weapon = unitCost + 1;
    const ctxPlusOne = { ...makeSubmapCtx(hako, hitRand), warMode: true };
    const resPlusOne = executeSpaceCommand(
      ctxPlusOne,
      islA,
      {
        kind: coms.coms.spaceMissilePP.id,
        target: idA,
        x: 4,
        y: 4,
        arg: 2,
      },
      rawCost,
    );
    expect(resPlusOne).toBe(1);
    expect(islA.weapon).toBe(1);
    expect(hako.spaceMap.grid[4][4].kind).toBe(LandKind.Sea);
  });
});

describe("qhako parity w2_09: space missile preserves value2 (dis) on completed SpaceUnit (>= 10) (Perl hako-turn.cgi:3706-3717)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("preserves value2 when hitting SpaceUnit with value >= 10 while clearing value2 for incomplete SpaceUnit (< 10)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SpaceUnitDisA");
    const idB = await mustCreateIsland(hako, "SpaceUnitDisB");
    const islA = mustGetIsland(hako, idA);
    islA.money = 50000;
    grantSpacePrize(islA);

    hako.spaceMap.grid[1][1] = {
      kind: LandKind.SpaceBase,
      value: 100,
      value2: 0,
      nation: idA,
    };

    const hitRand = (n: number) => (n === 2 ? 1 : 0);

    // 1) 完成済み SpaceUnit (value === 10, value2 === 45) に命中 -> value=20, nation=0, value2=45 を保持
    hako.spaceMap.grid[4][4] = {
      kind: LandKind.SpaceUnit,
      value: 10,
      value2: 45,
      nation: idB,
    };
    const resCompleted = executeSpaceCommand(
      makeSubmapCtx(hako, hitRand),
      islA,
      {
        kind: coms.coms.spaceMissilePP.id,
        target: idA,
        x: 4,
        y: 4,
        arg: 1,
      },
      coms.coms.spaceMissilePP.cost,
    );
    expect(resCompleted).toBe(1);
    expect(hako.spaceMap.grid[4][4]).toEqual({
      kind: LandKind.SpaceUnit,
      value: 20,
      value2: 45,
      nation: 0,
    });

    // 2) 破壊済み SpaceUnit (value === 20, value2 === 60) への再命中 -> value2=60 を保持
    hako.spaceMap.grid[4][4] = {
      kind: LandKind.SpaceUnit,
      value: 20,
      value2: 60,
      nation: 0,
    };
    const resDamaged = executeSpaceCommand(
      makeSubmapCtx(hako, hitRand),
      islA,
      {
        kind: coms.coms.spaceMissilePP.id,
        target: idA,
        x: 4,
        y: 4,
        arg: 1,
      },
      coms.coms.spaceMissilePP.cost,
    );
    expect(resDamaged).toBe(1);
    expect(hako.spaceMap.grid[4][4]).toEqual({
      kind: LandKind.SpaceUnit,
      value: 20,
      value2: 60,
      nation: 0,
    });

    // 3) 未完成 SpaceUnit (value < 10, value2 === 45) に命中 -> Sea 化し value2=0 にクリア
    hako.spaceMap.grid[4][4] = {
      kind: LandKind.SpaceUnit,
      value: 1,
      value2: 45,
      nation: idB,
    };
    const resIncomplete = executeSpaceCommand(
      makeSubmapCtx(hako, hitRand),
      islA,
      {
        kind: coms.coms.spaceMissilePP.id,
        target: idA,
        x: 4,
        y: 4,
        arg: 1,
      },
      coms.coms.spaceMissilePP.cost,
    );
    expect(resIncomplete).toBe(1);
    expect(hako.spaceMap.grid[4][4]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      value2: 0,
      nation: 0,
    });
  });
});

describe("qhako parity w2_09: space command dissatisfaction subtraction omits immediate 0-clamp", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("allows negative dis right after space commands and normalizes to >= 0 at turn end (Perl hako-turn.cgi:3755,3770,3857,3997,9086)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SpaceDisNeg");
    const otherId = await mustCreateIsland(hako, "SpaceDisOther");
    const isl = mustGetIsland(hako, id);
    isl.money = 100000;
    isl.pop = 500;
    const p = parsePrize(isl.prize);
    p.flags |= 512; // 宇宙開発許可
    isl.prize = formatPrize(p);
    if (!hako.spaceMap) throw new Error("spaceMap missing");
    hako.spaceMap.solarWindTurn = 9999;

    // 宇宙工場（基地・衛星建設の前提）
    hako.spaceMap.grid[1][1] = {
      kind: LandKind.SpaceFactory,
      value: 30,
      value2: 10,
      nation: id,
    };

    const ctx = makeSubmapCtx(hako, () => 0);
    ctx.islandMemo[id] = { ...createIslandMemo(), oldPop: 1000 }; // damage = 500 (>= 400 -> di += 12)

    // ターン開始時の spaceEstimate(0) を先に実行（実ターン順: estimate(0) -> コマンド -> estimate(1)）
    hako.spaceMap.grid[2][2] = {
      kind: LandKind.SpaceCity,
      value: 20,
      value2: 10,
      nation: id,
    };
    spaceEstimate(ctx, hako, 0, () => 0);

    // 1) 宇宙建設系 (spaceCity): 10 - 30 = -20 (即時 0 クランプなし)
    expect(
      executeSpaceCommand(
        ctx,
        isl,
        { kind: coms.coms.spaceCity.id, target: id, x: 2, y: 2, arg: 1 },
        coms.coms.spaceCity.cost,
      ),
    ).toBe(1);
    expect(getSpaceDis(hako.spaceMap.grid[2][2])).toBe(-20);

    // 2) 宇宙衛星追加建設: dis 5 - 30 = -25 (即時 0 クランプなし)
    hako.spaceMap.grid[3][3] = {
      kind: LandKind.SpaceSatellite,
      value: 0,
      value2: 100,
      dis: 5,
      nation: id,
    };
    expect(
      executeSpaceCommand(
        ctx,
        isl,
        { kind: coms.coms.satWeather.id, target: id, x: 3, y: 3, arg: 1 },
        coms.coms.satWeather.cost,
      ),
    ).toBe(1);
    expect(getSpaceDis(hako.spaceMap.grid[3][3])).toBe(-25);

    // 3) 宇宙占領成功: 5 - 20 = -15 (即時 0 クランプなし)
    hako.spaceMap.grid[4][4] = {
      kind: LandKind.SpaceFarm,
      value: 10,
      value2: 5,
      nation: otherId,
    };
    expect(
      executeSpaceCommand(
        ctx,
        isl,
        { kind: coms.coms.spaceOccupy.id, target: id, x: 4, y: 4, arg: 0 },
        coms.coms.spaceOccupy.cost,
      ),
    ).toBe(1);
    expect(getSpaceDis(hako.spaceMap.grid[4][4])).toBe(-15);

    // 4) 宇宙ミサイル基地 (SpaceBase) が施設に命中: 2 - 6 = -4 (即時 0 クランプなし)
    // random(2) === 1 で50%外れ判定を通過させ、err=1 の spaceMissileGM で (6,6) に確定命中させる
    const hitCtx = makeSubmapCtx(hako, (n) => (n === 2 ? 1 : 0));
    hako.spaceMap.grid[5][5] = {
      kind: LandKind.SpaceBase,
      value: 0,
      value2: 2,
      nation: id,
    };
    hako.spaceMap.grid[6][6] = {
      kind: LandKind.SpaceCity,
      value: 100,
      value2: 0,
      nation: otherId,
    };
    expect(
      executeSpaceCommand(
        hitCtx,
        isl,
        { kind: coms.coms.spaceMissileGM.id, target: id, x: 6, y: 6, arg: 1 },
        coms.coms.spaceMissileGM.cost,
      ),
    ).toBe(1);
    expect(getSpaceDis(hako.spaceMap.grid[5][5])).toBe(-4);

    // 5) ターン末処理 (spaceEstimate mode=1):
    //    spop=20, pop=500 >= spop*5 (+0), spaceHasFarm=0 (+4), damage=500 (+12) => di = +16
    //    負値のまま di (+16) が加算された上で最終的に [0, 200] へ正規化される:
    //    - (2,2) SpaceCity: -20 + 16 = -4 -> 0 に正規化
    //    - (3,3) SpaceSatellite: -25 + 16 = -9 -> 0 に正規化
    //    - (4,4) SpaceFarm: -15 + 16 = 1 (即時 0 クランプしていれば 0 + 16 = 16)
    //    - (5,5) SpaceBase: (4,4) の SpaceFarm 走査で spaceHasFarm=1 になるため di=+12、
    //      -4 + 12 = 8 (即時 0 クランプしていれば 0 + 12 = 12)
    spaceEstimate(ctx, hako, 1, () => 0);
    expect(getSpaceDis(hako.spaceMap.grid[2][2])).toBe(0);
    expect(getSpaceDis(hako.spaceMap.grid[3][3])).toBe(0);
    expect(getSpaceDis(hako.spaceMap.grid[4][4])).toBe(1);
    expect(getSpaceDis(hako.spaceMap.grid[5][5])).toBe(8);
  });
});

describe("qhako parity w2_10: ocean missile launch base scan follows rpx/rpy random order", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("selects launch bases in rpx/rpy order when multiple bases exist (Perl hako-turn.cgi:4053-4059)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "OceanBaseOrder");
    const isl = mustGetIsland(hako, id);
    isl.money = 100000;
    const oceanMap = hako.oceanMap;
    if (!oceanMap) throw new Error("oceanMap missing");

    // 島マップを海で初期化し、(1,1) と (8,8) にそれぞれミサイル基地(経験値0, Lv1)を配置
    const resetBasesAndMonster = () => {
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      isl.lands[1][1] = { kind: LandKind.Base, value: 0 };
      isl.lands[8][8] = { kind: LandKind.Base, value: 0 };
      // 海域 (5,5) に HP=1 の海域怪獣（いのら kind=0）を配置
      oceanMap.grid[5][5] = {
        kind: LandKind.OceanMonster,
        value: encodeMonsterValue(0, 1),
        nation: 0,
      };
    };

    // 1) (8,8) が (1,1) より先に来る rpx/rpy を渡す -> (8,8) の基地が選ばれ経験値を得る
    resetBasesAndMonster();
    const rpxBFirst = [8, 1];
    const rpyBFirst = [8, 1];
    const ctx1 = makeSubmapCtx(hako, () => 0);
    const res1 = executeOceanCommand(
      ctx1,
      isl,
      {
        kind: coms.coms.oceanMissilePP.id,
        target: id,
        x: 5,
        y: 5,
        arg: 1,
      },
      coms.coms.oceanMissilePP.cost,
      rpxBFirst,
      rpyBFirst,
    );
    expect(res1).toBe(1);
    expect(isl.lands[8][8].value).toBeGreaterThan(0);
    expect(isl.lands[1][1].value).toBe(0);

    // 2) (1,1) が (8,8) より先に来る rpx/rpy を渡す -> (1,1) の基地が選ばれ経験値を得る
    resetBasesAndMonster();
    const rpxAFirst = [1, 8];
    const rpyAFirst = [1, 8];
    const ctx2 = makeSubmapCtx(hako, () => 0);
    const res2 = executeOceanCommand(
      ctx2,
      isl,
      {
        kind: coms.coms.oceanMissilePP.id,
        target: id,
        x: 5,
        y: 5,
        arg: 1,
      },
      coms.coms.oceanMissilePP.cost,
      rpxAFirst,
      rpyAFirst,
    );
    expect(res2).toBe(1);
    expect(isl.lands[1][1].value).toBeGreaterThan(0);
    expect(isl.lands[8][8].value).toBe(0);

    // 3) executeCommand 経由でも rpx/rpy が executeOceanCommand に伝播することを確認
    resetBasesAndMonster();
    isl.commands = [
      {
        kind: coms.coms.oceanMissilePP.id,
        target: id,
        x: 5,
        y: 5,
        arg: 1,
      },
    ];
    const ctx3 = makeSubmapCtx(hako, () => 0);
    const res3 = executeCommand(ctx3, isl, rpxBFirst, rpyBFirst);
    expect(res3).toBe(1);
    expect(isl.lands[8][8].value).toBeGreaterThan(0);
    expect(isl.lands[1][1].value).toBe(0);
  });
});

describe("qhako parity w2_10: ocean missile strict cost boundary (>) and independent evil===0 UN protection", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("requires strictly greater resource (> unitCost) to fire ocean missiles in normal and war modes (Perl hako-turn.cgi:4067)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "OceanCostA");
    const idB = await mustCreateIsland(hako, "OceanCostB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islB.turnsu = 100;
    islB.evil = 100;
    // Lv2基地 (2発発射可能) を配置
    islA.lands[1][1] = { kind: LandKind.Base, value: 25 };

    hako.oceanMap.grid[3][3] = {
      kind: LandKind.OceanPlayer,
      value: idB,
      value2: 5,
    };

    const unitCost = 50;

    // 1) money === unitCost (ちょうど同額) は外側ループ (>=) で $flag=1 となるが内側 (>) を満たさず0発・ターン消費 (M18: Perl L4051,4067,4170)
    islA.money = unitCost;
    const resExact = executeOceanCommand(
      makeSubmapCtx(hako, () => 0),
      islA,
      { kind: coms.coms.oceanMissilePP.id, target: idB, x: 3, y: 3, arg: 2 },
      unitCost,
    );
    expect(resExact).toBe(1);
    expect(islA.money).toBe(unitCost);
    expect(hako.oceanMap.grid[3][3].value2).toBe(5);

    // 2) money === unitCost * 2 のとき 1発目 (100 > 50) は発射、2発目 (50 > 50 は偽) は不発
    islA.money = unitCost * 2;
    const resTwoX = executeOceanCommand(
      makeSubmapCtx(hako, () => 0),
      islA,
      { kind: coms.coms.oceanMissilePP.id, target: idB, x: 3, y: 3, arg: 2 },
      unitCost,
    );
    expect(resTwoX).toBe(1);
    expect(islA.money).toBe(unitCost);
    expect(hako.oceanMap.grid[3][3].value2).toBe(4);

    // 3) money === unitCost + 1 のとき 1発発射して残金 1
    islA.money = unitCost + 1;
    const resPlusOne = executeOceanCommand(
      makeSubmapCtx(hako, () => 0),
      islA,
      { kind: coms.coms.oceanMissilePP.id, target: idB, x: 3, y: 3, arg: 1 },
      unitCost,
    );
    expect(resPlusOne).toBe(1);
    expect(islA.money).toBe(1);
    expect(hako.oceanMap.grid[3][3].value2).toBe(3);

    // 4) 戦争モード (cost < 500 -> unitCost = trunc(50/10) = 5 兵器消費): weapon === 5 は不発、weapon === 6 は1発発射
    applyRuleset("qhako", { unProtectionTurns: 0, gameMode: "war" });
    const warUnitCost = Math.trunc(unitCost / 10);
    islA.weapon = warUnitCost;
    const warCtx = { ...makeSubmapCtx(hako, () => 0), warMode: true };
    const resWarExact = executeOceanCommand(
      warCtx,
      islA,
      { kind: coms.coms.oceanMissilePP.id, target: idB, x: 3, y: 3, arg: 1 },
      unitCost,
    );
    // 戦争モード weapon === warUnitCost も外側 (>=) で $flag=1、内側 (>) で0発・ターン消費 (M18: Perl L4051,4067,4170)
    expect(resWarExact).toBe(1);
    expect(islA.weapon).toBe(warUnitCost);
    expect(hako.oceanMap.grid[3][3].value2).toBe(3);

    islA.weapon = warUnitCost + 1;
    const resWarPlusOne = executeOceanCommand(
      warCtx,
      islA,
      { kind: coms.coms.oceanMissilePP.id, target: idB, x: 3, y: 3, arg: 1 },
      unitCost,
    );
    expect(resWarPlusOne).toBe(1);
    expect(islA.weapon).toBe(1);
    expect(hako.oceanMap.grid[3][3].value2).toBe(2);
  });

  it("enforces UN protection for target evil===0 independently of unProtectionTurns===0 on ocean missiles (Perl hako-turn.cgi:4100)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "OceanUNAtk");
    const idB = await mustCreateIsland(hako, "OceanUNDef");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.money = 10000;
    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };

    // turnsu=100 だが evil=0 -> unProtectionTurns===0 でも国連保護対象（シールド減算・Meteo加算されない）
    islB.turnsu = 100;
    islB.evil = 0;
    hako.oceanMap.grid[4][4] = {
      kind: LandKind.OceanPlayer,
      value: idB,
      value2: 3,
    };

    const loggedEvents: Array<Record<string, unknown>> = [];
    const ctx = {
      ...makeSubmapCtx(hako, () => 0),
      logEvent: (ev: Record<string, unknown>) => {
        loggedEvents.push(ev);
      },
    };
    const resShield = executeOceanCommand(
      ctx,
      islA,
      { kind: coms.coms.oceanMissilePP.id, target: idB, x: 4, y: 4, arg: 1 },
      50,
    );
    expect(resShield).toBe(1);
    expect(hako.oceanMap.grid[4][4].value2).toBe(3);
    expect((islB as typeof islB & { meteo?: number }).meteo ?? 0).toBe(0);
    expect(
      loggedEvents.some(
        (e) => e.kind === "qhako.oceanEvent" && e.eventKey === "missileSplash",
      ),
    ).toBe(true);

    // シールド0でも evil===0 なら空中爆破 (Meteo加算されない)
    hako.oceanMap.grid[4][4].value2 = 0;
    const resZeroShield = executeOceanCommand(
      ctx,
      islA,
      { kind: coms.coms.oceanMissilePP.id, target: idB, x: 4, y: 4, arg: 1 },
      50,
    );
    expect(resZeroShield).toBe(1);
    expect((islB as typeof islB & { meteo?: number }).meteo ?? 0).toBe(0);

    // evil > 0 かつ unProtectionTurns === 0 なら保護解除され Meteo += 5 が適用される
    islB.evil = 10;
    const ctxHit = makeSubmapCtx(hako, (n) => (n === 100 ? 50 : 0));
    const resUnlocked = executeOceanCommand(
      ctxHit,
      islA,
      { kind: coms.coms.oceanMissilePP.id, target: idB, x: 4, y: 4, arg: 1 },
      50,
    );
    expect(resUnlocked).toBe(1);
    expect((islB as typeof islB & { meteo?: number }).meteo).toBe(5);
  });
});

describe("qhako parity: space & ocean missile monster hit/kill logs and bounty (Perl hako-turn.cgi:3760-3801, 4116-4155)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("logs monsterHit, monsterKilled, and missile.monsterMoney with bounty on space & ocean missile hits/kills", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SubmapBountyIsl");
    const isl = mustGetIsland(hako, id);
    if (!hako.spaceMap || !hako.oceanMap) {
      throw new Error("spaceMap/oceanMap missing");
    }

    // 1) 宇宙ミサイル: SpaceBase (Lv>=2) から HP=2 の怪獣 (kind=1) を攻撃
    isl.money = 10000;
    isl.prize = formatPrize({
      turns: [],
      flags: 512,
      monsters: 0,
      monstersMask: 0n,
    });
    hako.spaceMap.grid[1][1] = {
      kind: LandKind.SpaceBase,
      value: 20,
      value2: 0,
      nation: id,
    };
    const spaceMonKind = 1;
    const spaceExpectedBounty = settings.monsterValue[spaceMonKind] ?? 0;
    expect(spaceExpectedBounty).toBeGreaterThan(0);
    hako.spaceMap.grid[3][3] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(spaceMonKind, 2),
      value2: 0,
      nation: 0,
    };

    const spaceEvents: Array<{
      event: Record<string, unknown>;
      id1: number;
      id2?: number;
    }> = [];
    const spacePrizeCalls: Array<{ id: number; amount: number }> = [];
    const spaceCtx: TurnContext = {
      turn: 10,
      logData: hako.logData,
      islandMemo: { [id]: createIslandMemo() },
      getIsland: (gid) => hako.islands.find((i) => i.id === gid),
      // random(2) は 1 を返して 50% ミスを回避、それ以外は 0 で直撃
      random: (n) => (n === 2 ? 1 : 0),
      logEvent: (ev, id1, id2) => {
        spaceEvents.push({
          event: ev as unknown as Record<string, unknown>,
          id1,
          id2,
        });
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
      addPrizeMoney: (tid, amount) => {
        spacePrizeCalls.push({ id: tid, amount });
      },
      spaceMap: hako.spaceMap,
    };

    const moneyBeforeSpace = isl.money;
    const spaceCmdCost = coms.coms.spaceMissileGM.cost;
    const spaceRes = executeSpaceCommand(
      spaceCtx,
      isl,
      { kind: coms.coms.spaceMissileGM.id, target: id, x: 3, y: 3, arg: 2 },
      spaceCmdCost,
    );
    expect(spaceRes).toBe(1);
    expect(hako.spaceMap.grid[3][3].kind).toBe(LandKind.Sea);
    expect(isl.money).toBe(
      moneyBeforeSpace - spaceCmdCost * 2 + spaceExpectedBounty,
    );
    expect(spacePrizeCalls).toEqual([{ id, amount: spaceExpectedBounty }]);

    expect(
      spaceEvents.some(
        (e) =>
          e.event.kind === "qhako.spaceEvent" &&
          e.event.eventKey === "monsterHit" &&
          e.id1 === id &&
          e.id2 === 999,
      ),
    ).toBe(true);
    expect(
      spaceEvents.some(
        (e) =>
          e.event.kind === "qhako.spaceEvent" &&
          e.event.eventKey === "monsterKilled" &&
          e.id1 === id &&
          e.id2 === 999,
      ),
    ).toBe(true);
    expect(
      spaceEvents.some(
        (e) =>
          e.event.kind === "missile.monsterMoney" &&
          e.event.monsterKind === spaceMonKind &&
          e.event.amount === spaceExpectedBounty &&
          e.id1 === id &&
          e.id2 === undefined,
      ),
    ).toBe(true);

    // 2) 海域ミサイル: 基地 (Lv>=2) から HP=2 の海域怪獣 (kind=1) を攻撃 -> 賞金2倍 & ログ出力
    isl.money = 10000;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    isl.lands[0][0] = { kind: LandKind.Base, value: 20 };

    const oceanMonKind = 1;
    const oceanExpectedBounty = (settings.monsterValue[oceanMonKind] ?? 0) * 2;
    expect(oceanExpectedBounty).toBeGreaterThan(0);
    hako.oceanMap.grid[4][4] = {
      kind: LandKind.OceanMonster,
      value: encodeMonsterValue(oceanMonKind, 2),
    };

    const oceanEvents: Array<{
      event: Record<string, unknown>;
      id1: number;
      id2?: number;
    }> = [];
    const oceanPrizeCalls: Array<{ id: number; amount: number }> = [];
    const oceanCtx: TurnContext = {
      turn: 10,
      logData: hako.logData,
      islandMemo: { [id]: createIslandMemo() },
      getIsland: (gid) => hako.islands.find((i) => i.id === gid),
      random: () => 0,
      logEvent: (ev, id1, id2) => {
        oceanEvents.push({
          event: ev as unknown as Record<string, unknown>,
          id1,
          id2,
        });
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
      addPrizeMoney: (tid, amount) => {
        oceanPrizeCalls.push({ id: tid, amount });
      },
      oceanMap: hako.oceanMap,
    };

    const moneyBeforeOcean = isl.money;
    const oceanCmdCost = coms.coms.oceanMissilePP.cost;
    const oceanRes = executeOceanCommand(
      oceanCtx,
      isl,
      { kind: coms.coms.oceanMissilePP.id, target: id, x: 4, y: 4, arg: 2 },
      oceanCmdCost,
    );
    expect(oceanRes).toBe(1);
    expect(hako.oceanMap.grid[4][4].kind).toBe(LandKind.Sea);
    expect(isl.money).toBe(
      moneyBeforeOcean - oceanCmdCost * 2 + oceanExpectedBounty,
    );
    expect(oceanPrizeCalls).toEqual([{ id, amount: oceanExpectedBounty }]);

    expect(
      oceanEvents.some(
        (e) =>
          e.event.kind === "qhako.oceanEvent" &&
          e.event.eventKey === "monsterHit" &&
          e.id1 === id &&
          e.id2 === 888,
      ),
    ).toBe(true);
    expect(
      oceanEvents.some(
        (e) =>
          e.event.kind === "qhako.oceanEvent" &&
          e.event.eventKey === "monsterKilled" &&
          e.id1 === id &&
          e.id2 === 888,
      ),
    ).toBe(true);
    expect(
      oceanEvents.some(
        (e) =>
          e.event.kind === "missile.monsterMoney" &&
          e.event.monsterKind === oceanMonKind &&
          e.event.amount === oceanExpectedBounty &&
          e.id1 === id &&
          e.id2 === undefined,
      ),
    ).toBe(true);
  });
});

describe("w7_03 Task 1: space monster move and trample logs (hako-turn.cgi L42)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("logs spaceMonsterMove when moving to Sea and spaceMonsterTrample when destroying a facility", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SpaceMonsLog");
    if (!hako.spaceMap) throw new Error("spaceMap missing");
    hako.spaceMap.solarWindTurn = 100;

    const resetSpace = () => {
      if (!hako.spaceMap) return;
      for (let x = 0; x < hako.spaceMap.size; x++) {
        for (let y = 0; y < hako.spaceMap.size; y++) {
          if (x === 7 && y === 7) continue;
          hako.spaceMap.grid[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
    };

    const dest = stepHex(2, 2, 1);

    // 1) 通常移動 (移動先が Sea)
    resetSpace();
    hako.spaceMap.grid[2][2] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(32, 5),
    };
    const moveEvents: Array<{ event: LogEvent; id: number }> = [];
    const baseCtx1 = makeSubmapCtx(hako, () => 0);
    spaceHex(
      {
        ...baseCtx1,
        logEvent: (event, id) => {
          moveEvents.push({ event, id });
        },
      },
      hako,
      () => 0,
    );

    expect(hako.spaceMap.grid[2][2].kind).toBe(LandKind.Sea);
    expect(hako.spaceMap.grid[dest.sx][dest.sy].kind).toBe(LandKind.Monster);
    const moveLog = moveEvents.find(
      (e) =>
        e.event.kind === "qhako.spaceEvent" &&
        e.event.eventKey === "spaceMonsterMove",
    );
    expect(moveLog).toBeDefined();
    if (!moveLog) return;
    expect(moveLog.id).toBe(999);
    if (moveLog.event.kind === "qhako.spaceEvent") {
      expect(moveLog.event.point).toEqual([dest.sx, dest.sy]);
      expect(moveLog.event.monsterKind).toBe(32);
    }
    const moveJa = formatLogText(JSON.stringify(moveLog.event), ja);
    expect(moveJa).toContain(`宇宙(${dest.sx}, ${dest.sy})に怪獣`);
    expect(moveJa).toContain("が移動しました。");
    expect(moveJa).not.toContain("宇宙島");
    expect(formatLogText(JSON.stringify(moveLog.event), en)).toContain(
      "Space monster moved",
    );

    // 2) 施設踏み潰し (移動先が SpaceFactory)
    resetSpace();
    hako.spaceMap.grid[2][2] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(32, 5),
    };
    hako.spaceMap.grid[dest.sx][dest.sy] = {
      kind: LandKind.SpaceFactory,
      value: 30,
      value2: 0,
      nation: id,
    };
    const trampleEvents: Array<{ event: LogEvent; id: number }> = [];
    const baseCtx2 = makeSubmapCtx(hako, () => 0);
    spaceHex(
      {
        ...baseCtx2,
        logEvent: (event, id) => {
          trampleEvents.push({ event, id });
        },
      },
      hako,
      () => 0,
    );

    expect(hako.spaceMap.grid[2][2].kind).toBe(LandKind.Sea);
    expect(hako.spaceMap.grid[dest.sx][dest.sy].kind).toBe(LandKind.Monster);
    const trampleLog = trampleEvents.find(
      (e) =>
        e.event.kind === "qhako.spaceEvent" &&
        e.event.eventKey === "spaceMonsterTrample",
    );
    expect(trampleLog).toBeDefined();
    if (!trampleLog) return;
    expect(trampleLog.id).toBe(999);
    if (trampleLog.event.kind === "qhako.spaceEvent") {
      expect(trampleLog.event.point).toEqual([dest.sx, dest.sy]);
    }
    expect(formatLogText(JSON.stringify(trampleLog.event), ja)).toContain(
      "宇宙怪獣が施設を破壊",
    );
    expect(formatLogText(JSON.stringify(trampleLog.event), en)).toContain(
      "Space monster destroyed a facility",
    );
  });
});

describe("w7_03 Task 2: SpaceUnit auto-urbanization sets initial dis=20 (hako-turn.cgi L43)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("sets initial dissatisfaction (value2 / dis) to 20 when completed SpaceUnit becomes SpaceCity", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SpaceUnitUrban");
    if (!hako.spaceMap) throw new Error("spaceMap missing");
    hako.spaceMap.solarWindTurn = 100;

    for (let x = 0; x < hako.spaceMap.size; x++) {
      for (let y = 0; y < hako.spaceMap.size; y++) {
        if (x === 7 && y === 7) continue;
        hako.spaceMap.grid[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }

    const adj1 = stepHex(3, 3, 1);
    const adj2 = stepHex(9, 9, 1);

    // 1) 所有者ありの完成済み SpaceUnit (隣接に SpaceFarm あり)
    hako.spaceMap.grid[3][3] = {
      kind: LandKind.SpaceUnit,
      value: 10,
      value2: 0,
      nation: id,
    };
    hako.spaceMap.grid[adj1.sx][adj1.sy] = {
      kind: LandKind.SpaceFarm,
      value: 10,
      value2: 0,
      nation: id,
    };

    // 2) 無所属 (nation=0) の完成済み SpaceUnit (隣接に SpaceFarm あり)
    hako.spaceMap.grid[9][9] = {
      kind: LandKind.SpaceUnit,
      value: 10,
      value2: 0,
      nation: 0,
    };
    hako.spaceMap.grid[adj2.sx][adj2.sy] = {
      kind: LandKind.SpaceFarm,
      value: 10,
      value2: 0,
      nation: 0,
    };

    // random(10) === 0 で自動都市化を発火させる (巨大隕石・怪獣発生等は 0 で回避されるよう disMonster=0)
    settings.disMonster = 0;
    const ctx = makeSubmapCtx(hako, () => 0);
    spaceHex(ctx, hako, () => 0);

    expect(hako.spaceMap.grid[3][3].kind).toBe(LandKind.SpaceCity);
    expect(hako.spaceMap.grid[3][3].value).toBe(1);
    expect(hako.spaceMap.grid[3][3].value2).toBe(20);
    expect(getSpaceDis(hako.spaceMap.grid[3][3])).toBe(20);

    expect(hako.spaceMap.grid[9][9].kind).toBe(LandKind.SpaceCity);
    expect(hako.spaceMap.grid[9][9].value).toBe(1);
    expect(hako.spaceMap.grid[9][9].value2).toBe(20);
    expect(getSpaceDis(hako.spaceMap.grid[9][9])).toBe(20);
  });
});

describe("qhako 5.54 parity (pirate/iceberg sink preserves kind2/value2 L47)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("restores underlying kind2/value2 terrain when pirate or ice floe sinks a civilian ship", async () => {
    applyRuleset("qhako", { unProtectionTurns: 30 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SinkPreserveA");
    const islA = mustGetIsland(hako, idA);
    islA.turnsu = 100;
    islA.evil = 10;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }

    // 1. 無所属海賊船が浅瀬(Sea, value=1)上の漁船を撃沈 -> ターン末に Sea(1)が復元される
    islA.lands[4][4] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(1, 3, 0),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const pSink = stepHex(4, 4, 1);
    islA.lands[pSink.sx][pSink.sy] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(2, 1, idA),
      kind2: LandKind.Sea,
      value2: 1,
    };

    // 2. 流氷が海底都市(Oil, value=35)上の豪華客船を撃沈 -> ターン末に海底都市が復元される
    islA.lands[8][8] = {
      kind: LandKind.IceFloe,
      value: encodeShipValue(1, 1, 0),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const tPos = stepHex(8, 8, 1);
    islA.lands[tPos.sx][tPos.sy] = {
      kind: LandKind.Titanic,
      value: encodeShipValue(2, 2, idA),
      kind2: LandKind.Oil,
      value2: 35,
    };

    const shipEvents: string[] = [];
    const ctx: TurnContext = {
      ...makeSubmapCtx(hako, (n) => (n > 0 ? n - 1 : 0)),
      logEvent: (event) => {
        if (
          event.kind === "qhako.shipEvent" &&
          "eventKey" in event &&
          event.eventKey
        ) {
          shipEvents.push(event.eventKey);
        }
      },
    };
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    processQhakoShips(ctx, islA, rpx, rpy);

    expect(shipEvents).toContain("pirateSink");
    expect(shipEvents).toContain("icebergSink");
    // Perl hako-turn.cgi:10578-10579, 10595-10596: その場では深い海になる
    for (const pos of [pSink, tPos]) {
      expect(islA.lands[pos.sx][pos.sy]).toMatchObject({
        kind: LandKind.Sea,
        value: 0,
      });
    }
    estimateIsland(islA);
    expect(islA.lands[pSink.sx][pSink.sy]).toMatchObject({
      kind: LandKind.Sea,
      value: 1,
    });
    expect(islA.lands[tPos.sx][tPos.sy]).toMatchObject({
      kind: LandKind.Sea,
      kind2: LandKind.Town,
      value2: 35,
    });
  });
});

describe("qhako 5.54 parity (warpShipToTarget failure emits warpMonsterMiss L48)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("logs warpMonsterMiss with warp device coords [sx, sy] when warpShipToTarget fails (Perl hako-turn.cgi:10704-10720)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 30 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ShipWarpMissSrc");
    const idB = await mustCreateIsland(hako, "ShipWarpMissDst");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    islA.turnsu = 100;
    islA.evil = 10;

    const size = settings.islandSize;
    const warpPt = stepHex(4, 4, 1);

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    type MissLog = {
      kind: string;
      eventKey?: string;
      island?: string;
      point?: [number, number];
    };

    const runCase = (targetId: number) => {
      for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
          // 周囲は山で塞ぎ、方向1 (warpPt) のみ転移装置にする
          islA.lands[x][y] = { kind: LandKind.Mountain, value: 0 };
        }
      }
      islA.lands[4][4] = {
        kind: LandKind.FishSShip,
        value: encodeShipValue(1, 1, idA),
        kind2: LandKind.Sea,
        value2: 1,
      };
      islA.lands[warpPt.sx][warpPt.sy] = {
        kind: LandKind.Warp,
        value: targetId,
      };

      const logs: MissLog[] = [];
      const ctx: TurnContext = {
        ...makeSubmapCtx(hako, () => 0),
        logEvent: (event) => {
          logs.push(event as MissLog);
        },
      };

      processQhakoShips(ctx, islA, rpx, rpy);

      // 元マスは裏地形(Sea lv=1)に復元され、転移装置自体は残る
      expect(islA.lands[4][4]).toEqual({ kind: LandKind.Sea, value: 1 });
      expect(islA.lands[warpPt.sx][warpPt.sy]).toEqual({
        kind: LandKind.Warp,
        value: targetId,
      });

      return logs.filter(
        (e) => e.kind === "qhako.event" && e.eventKey === "warpMonsterMiss",
      );
    };

    // 1) 相手島不在: Perl warp() は 0 を返し、転移装置を復元しつつ warpMonsterMiss は出力しない
    const missingLogs = runCase(9999);
    expect(missingLogs).toHaveLength(0);

    // 2) 相手島が国連保護中: Perl warp() は 0 を返し、warpMonsterMiss は出力しない
    islB.turnsu = 10;
    islB.evil = 5;
    const unProtectedLogs = runCase(idB);
    expect(unProtectedLogs).toHaveLength(0);

    // 3) 相手島の転移装置周囲に海マスなし: Perl warp() === 1 で warpMonsterMiss 出力
    islB.turnsu = 100;
    islB.evil = 10;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        islB.lands[x][y] = { kind: LandKind.Mountain, value: 0 };
      }
    }
    islB.lands[5][5] = { kind: LandKind.WarpR, value: 1 };
    const blockedLogs = runCase(idB);
    expect(blockedLogs).toHaveLength(1);
    expect(blockedLogs[0]).toMatchObject({
      island: islA.name,
      point: [warpPt.sx, warpPt.sy],
    });
  });
});

describe("H01 parity: turnMain spaceEstimate(0) / spaceHex / spaceEstimate(1) ordering", () => {
  it("runs spaceEstimate(0) before commands so solar wind onset and SpaceUnit auto-build take effect on the same turn", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "OrderSw");
    const isl = mustGetIsland(hako, id);
    isl.money = 50000;
    isl.food = 50000;
    const prizeParsed = parsePrize(isl.prize);
    prizeParsed.flags |= 512;
    isl.prize = formatPrize(prizeParsed);

    // 1) turn 20 -> 21: solarWindTurn = 21 の開始ターンにコマンド実行前で太陽風判定＆衛星無効化される
    hako.islandTurn = 20;
    hako.spaceMap.solarWindTurn = 21;
    (hako.spaceMap as SpaceSubmapState).solarWindActive = false;
    hako.spaceMap.grid[2][2] = {
      kind: LandKind.SpaceSatellite,
      value: 1, // 通信衛星 (type 1: satControl で資金+100)
      value2: 100,
      nation: id,
    };
    isl.satellites = [0, 1, 0, 0, 0];
    isl.commands[0] = {
      kind: coms.coms.spaceFood.id,
      target: id,
      x: 0,
      y: 0,
      arg: 1,
    };
    isl.commands[1] = {
      kind: coms.coms.donothing.id,
      target: id,
      x: 0,
      y: 0,
      arg: 0,
    };

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    expect(hako.islandTurn).toBe(21);
    expect(isSolarWindActive(hako.spaceMap)).toBe(true);
    expect(isl.satellites[1]).toBe(0);
    const swAbortEvents = hako.logData
      .getLog()
      .filter((l) => l.log.includes("solarWindAbort"));
    expect(swAbortEvents.length).toBe(1);

    // 2) 非太陽風ターンに SpaceUnit(value=1) がコマンド実行前に value=10 へ自動完成し、当ターンに宇宙農場建設が通る
    (hako.spaceMap as SpaceSubmapState).solarWindActive = false;
    hako.spaceMap.solarWindTurn = 100;
    hako.spaceMap.grid[3][3] = {
      kind: LandKind.SpaceUnit,
      value: 1,
      value2: 0,
      nation: id,
    };
    isl.commands[0] = {
      kind: coms.coms.spaceFarm.id,
      target: id,
      x: 3,
      y: 3,
      arg: 1,
    };
    isl.commands[1] = {
      kind: coms.coms.donothing.id,
      target: id,
      x: 0,
      y: 0,
      arg: 0,
    };

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    expect(hako.spaceMap.grid[3][3].kind).toBe(LandKind.SpaceFarm);
    expect(hako.spaceMap.grid[3][3].nation).toBe(id);
  });

  it("runs spaceEstimate(1) after ground disasters and applies suzerain death nation=0 & dis-30 on the death turn", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idAlive = await mustCreateIsland(hako, "DmgOwner");
    const idDead = await mustCreateIsland(hako, "DoomOwner");
    const alive = mustGetIsland(hako, idAlive);
    const doomed = mustGetIsland(hako, idDead);

    hako.islandTurn = 20;
    hako.spaceMap.solarWindTurn = 100;

    // alive: 地上人口 1000 (Town 200 x 5)、制裁4(巨大隕石 7,7)で地上人口を大きく失わせる
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        alive.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        doomed.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    const alivePts: Array<[number, number]> = [
      [7, 7],
      [6, 7],
      [8, 7],
      [7, 6],
      [7, 8],
    ];
    for (const [px, py] of alivePts) {
      alive.lands[px][py] = { kind: LandKind.Town, value: 200 };
    }
    alive.lands[2][2] = { kind: LandKind.Town, value: 200 };
    alive.money = 10000;
    alive.food = 50000;
    alive.commands[0] = {
      kind: coms.coms.donothing.id,
      target: idAlive,
      x: 0,
      y: 0,
      arg: 0,
    };

    // doomed: Town(50) 1マスのみ、制裁4(巨大隕石 5,5)で当ターンに地上人口 0 -> 滅亡
    doomed.lands[5][5] = { kind: LandKind.Town, value: 50 };
    doomed.money = 10000;
    doomed.food = 50000;
    doomed.commands[0] = {
      kind: coms.coms.donothing.id,
      target: idDead,
      x: 0,
      y: 0,
      arg: 0,
    };

    // alive の宇宙都市: spop=20, 初期不満度 50, 宇宙農場あり
    hako.spaceMap.grid[2][2] = {
      kind: LandKind.SpaceCity,
      value: 20,
      value2: 50,
      nation: idAlive,
    };
    hako.spaceMap.grid[2][3] = {
      kind: LandKind.SpaceFarm,
      value: 10,
      value2: 0,
      nation: idAlive,
    };

    // doomed の宇宙施設: SpaceFactory, 初期不満度 80, 宇宙農場あり
    hako.spaceMap.grid[4][4] = {
      kind: LandKind.SpaceFactory,
      value: 10,
      value2: 80,
      nation: idDead,
    };
    hako.spaceMap.grid[4][5] = {
      kind: LandKind.SpaceFarm,
      value: 10,
      value2: 0,
      nation: idDead,
    };

    hako.community.punishQueue = [
      { islandId: idAlive, kind: 6, x: 7, y: 7, turn: 20 },
      { islandId: idDead, kind: 6, x: 5, y: 5, turn: 20 },
    ];

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    // alive: oldPop=1200 -> 巨大隕石で 5マス(1000)水没し地上 pop ≈ 200 -> damage >= 900 (>= 400 -> +12 or >= 1000 -> +18)
    // 従来バグでは spaceEstimate(1) が災害前に走り damage=0 (-3) で不満度が減っていたが、修正後は大幅に上昇する
    expect(getSpaceDis(hako.spaceMap.grid[2][2])).toBeGreaterThan(60);

    // doomed: 当ターン中に死滅除外され、宇宙セルは当ターン内に nation=0 化 かつ $di 加算後 -30 が適用される
    // doomed: oldPop=50, dead pop=-100 -> spop=0 (pop < 0*3 is true -> di=7), sfarm=1 (+0), damage=50-(-100)=150 (>=70 -> +4) => +11 -> 80+11-30 = 61
    expect(hako.islands.find((i) => i.id === idDead)).toBeUndefined();
    expect(hako.spaceMap.grid[4][4].nation).toBe(0);
    expect(getSpaceDis(hako.spaceMap.grid[4][4])).toBe(61);
  });
});

describe("qhako 5.54 parity (H03: $HcomSpecialSPP unified missile routing)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("enforces strict > remaining money check in inner loop (Perl hako-turn.cgi:2302)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 20, giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SppStrictMoney");
    const isl = mustGetIsland(hako, id);
    const sppCost = coms.coms.missileSPP.cost;
    isl.turnsu = 50;
    isl.evil = 50;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    isl.lands[1][1] = {
      kind: LandKind.MonsShip,
      value: encodeShipValue(0, 2, id),
      kind2: LandKind.Sea,
      value2: 0,
    };
    isl.lands[4][4] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(9, 2),
    };

    const makeCtx = (): TurnContext => ({
      turn: 10,
      logData: hako.logData,
      islandMemo: { [id]: createIslandMemo() },
      getIsland: (gid) => hako.islands.find((i) => i.id === gid),
      random: (n) => (n === 8 ? 0 : 1),
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    });

    // 1. 残金 === sppCost のときは厳密不等号 (>) により1発も発射されず資金が残る
    isl.money = sppCost;
    isl.missileA = 0;
    (isl as unknown as { monsship?: number }).monsship = 5;
    isl.commands[0] = {
      kind: COM_SPECIAL_SPP,
      target: id,
      x: 4,
      y: 4,
      arg: 5,
    };
    expect(executeCommand(makeCtx(), isl, [], [])).toBe(0);
    expect(isl.money).toBe(sppCost);
    expect(isl.missileA).toBe(0);
    expect(monsterSpec(isl.lands[4][4].value).hp).toBe(2);

    // 2. 残金 === sppCost + 1 のときは1発のみ発射され、残金1で停止する
    isl.money = sppCost + 1;
    (isl as unknown as { monsship?: number }).monsship = 5;
    isl.commands[0] = {
      kind: COM_SPECIAL_SPP,
      target: id,
      x: 4,
      y: 4,
      arg: 5,
    };
    expect(executeCommand(makeCtx(), isl, [], [])).toBe(0);
    expect(isl.money).toBe(1);
    expect(isl.missileA).toBe(1);
    expect(monsterSpec(isl.lands[4][4].value).hp).toBe(1);
  });

  it("applies self-terrain damage, defence interception, missileA count, summary log, and non-turn return without setting afMissile", async () => {
    applyRuleset("qhako", { unProtectionTurns: 20, giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SppUnifiedImpact");
    const isl = mustGetIsland(hako, id);
    isl.money = 10000;
    isl.turnsu = 50;
    isl.evil = 50;
    isl.missileA = 0;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    const cx = 5;
    const cy = 5;
    const townPos = stepHex(cx, cy, 1); // r=1: 誤爆で自島町に着弾
    const farmPos = stepHex(cx, cy, 4); // r=4: 防衛施設の迎撃圏内にある自島農場
    const defPos = stepHex(farmPos.sx, farmPos.sy, 4); // farmPos に隣接し、townPos からは3hex離れる位置

    isl.lands[0][0] = {
      kind: LandKind.MonsShip,
      value: encodeShipValue(0, 2, id),
      kind2: LandKind.Sea,
      value2: 0,
    };
    isl.lands[townPos.sx][townPos.sy] = { kind: LandKind.Town, value: 150 };
    isl.lands[farmPos.sx][farmPos.sy] = { kind: LandKind.Farm, value: 30 };
    isl.lands[defPos.sx][defPos.sy] = { kind: LandKind.Defence, value: 0 };
    isl.lands[0][11] = { kind: LandKind.Plains, value: 0 };

    isl.commands[0] = {
      kind: COM_SPECIAL_SPP,
      target: id,
      x: cx,
      y: cy,
      arg: 2,
    };
    isl.commands[1] = {
      kind: coms.coms.plant.id,
      target: id,
      x: 0,
      y: 11,
      arg: 0,
    };

    const events: LogEvent[] = [];
    const rolls = [1, 4]; // 1発目: townPos 誤爆、2発目: farmPos (防衛施設で迎撃)
    let rollIdx = 0;
    const memo = createIslandMemo();
    const ctx: TurnContext = {
      turn: 10,
      logData: hako.logData,
      islandMemo: { [id]: memo },
      getIsland: (gid) => hako.islands.find((i) => i.id === gid),
      random: (n) => (n === 8 ? (rolls[rollIdx++] ?? 0) : 1),
      logEvent: (ev) => {
        events.push(ev);
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };

    // SpecialSPP 実行: ターン非消費 (0) かつ afMissile は設定されない
    expect(executeCommand(ctx, isl, [], [])).toBe(0);
    expect(memo.afMissile).toBe(0);
    // 1発目で自島町(150)がダメージを受け value=50 に減少、2発目は防衛施設で迎撃され農場(30)は無傷
    expect(isl.lands[townPos.sx][townPos.sy].kind).toBe(LandKind.Town);
    expect(isl.lands[townPos.sx][townPos.sy].value).toBe(50);
    expect(isl.lands[farmPos.sx][farmPos.sy].kind).toBe(LandKind.Farm);
    expect(isl.lands[farmPos.sx][farmPos.sy].value).toBe(30);
    // 発射数統計とサマリーログが記録される
    expect(isl.missileA).toBe(2);
    const summary = events.find((e) => e.kind === "qhako.missileSummary");
    expect(summary).toBeDefined();
    if (summary?.kind === "qhako.missileSummary") {
      expect(summary.comId).toBe(coms.coms.missileSPP.id);
      expect(summary.fired).toBe(2);
      expect(summary.hits).toBe(1);
      expect(summary.intercepted).toBe(1);
    }

    // afMissile が立っていないため、後続コマンド (植林) が同一ターン内に実行可能
    expect(executeCommand(ctx, isl, [], [])).toBe(1);
    expect(isl.lands[0][11].kind).toBe(LandKind.Forest);
  });

  it("credits monster kill bounty to prize ranking and logs missile.monsterMoney while leaving Waste(1)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0, giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SppBountyIsl");
    const isl = mustGetIsland(hako, id);
    isl.money = 5000;
    isl.turnsu = 50;
    isl.evil = 50;
    isl.missileA = 0;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    isl.lands[1][1] = {
      kind: LandKind.MonsShip,
      value: encodeShipValue(0, 2, id),
      kind2: LandKind.Sea,
      value2: 0,
    };
    // シーいのら (kind=9, HP=1, bounty=settings.monsterValue[9]=2000)
    isl.lands[4][4] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(9, 1),
    };

    isl.commands[0] = {
      kind: COM_SPECIAL_SPP,
      target: id,
      x: 4,
      y: 4,
      arg: 1,
    };

    const events: LogEvent[] = [];
    const prizeCalls: Array<{
      islandId: number;
      amount: number;
      category?: string;
    }> = [];
    const killCalls: Array<{
      attackerId: number;
      targetId: number;
      kind: number;
    }> = [];
    const ctx: TurnContext = {
      turn: 10,
      logData: hako.logData,
      islandMemo: { [id]: createIslandMemo() },
      getIsland: (gid) => hako.islands.find((i) => i.id === gid),
      random: (n) => (n === 8 ? 0 : 1),
      logEvent: (ev) => {
        events.push(ev);
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
      addPrizeMoney: (islandId, amount, category) => {
        prizeCalls.push({ islandId, amount, category });
      },
      recordMonsterKill: (attackerId, targetId, monsterKind) => {
        killCalls.push({ attackerId, targetId, kind: monsterKind });
      },
    };

    const expectedBounty = settings.monsterValue[9] ?? 0;
    expect(expectedBounty).toBeGreaterThan(0);

    expect(executeCommand(ctx, isl, [], [])).toBe(0);
    expect(isl.lands[4][4].kind).toBe(LandKind.Waste);
    expect(isl.lands[4][4].value).toBe(1);
    expect(isl.money).toBe(5000 - coms.coms.missileSPP.cost + expectedBounty);
    expect(isl.missileA).toBe(1);
    expect(prizeCalls).toEqual([
      { islandId: id, amount: expectedBounty, category: undefined },
    ]);
    expect(killCalls).toEqual([{ attackerId: id, targetId: id, kind: 9 }]);
    expect(
      events.some(
        (e) =>
          e.kind === "missile.monsterMoney" &&
          e.monsterKind === 9 &&
          e.amount === expectedBounty,
      ),
    ).toBe(true);

    // unProtectionTurns=0 でも evil=0 なら国連保護としてカットされる (Perl hako-turn.cgi:859)
    isl.evil = 0;
    isl.lands[6][6] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(9, 1),
    };
    isl.commands[0] = {
      kind: COM_SPECIAL_SPP,
      target: id,
      x: 6,
      y: 6,
      arg: 1,
    };
    expect(executeCommand(ctx, isl, [], [])).toBe(0);
    expect(isl.lands[6][6].kind).toBe(LandKind.Monster);
  });
});

describe("qhako 5.54 parity (H06: TreasureS/GoldenAge displus propagation to spaceEstimate(1))", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("propagates TreasureS (displus=70) and GoldenAge (displus=150) from growth to spaceEstimate(1) dissatisfaction calculation (Perl hako-turn.cgi:4873-4884, 8972)", async () => {
    const runScenario = async (mode: "none" | "treasure" | "golden") => {
      applyRuleset("qhako", {
        giveupTurn: 999,
        disEarthquake: 0,
        disTsunami: 0,
        disMonster: 0,
        disFire: 0,
        disTyphoon: 0,
        disMeteo: 0,
        disHugeMeteo: 0,
        disEruption: 0,
        disPollution: 0,
        disCrime: 0,
        disAkasio: 0,
        disPirate: 0,
        disTreasureS: 0,
        disTinka: 0,
        disSpaceMonster1: 0,
        disSpaceMonster2: 0,
        disSeaMonster: 0,
      });
      const hako = new Hakojima();
      hako.islandTurn = 20;
      const id = await mustCreateIsland(hako, `Displus_${mode}`);
      const isl = mustGetIsland(hako, id);
      isl.money = 100000;
      isl.food = 100000;
      isl.turnsu = 50;
      isl.evil = 50;
      isl.weather = 1114;

      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      // 満員町(200) 5マス (= pop 1000、成長による pop 変動を 0 に固定)
      for (let i = 0; i < 5; i++) {
        isl.lands[2 + i][2] = { kind: LandKind.Town, value: 200 };
      }
      if (mode === "treasure") {
        isl.lands[10][10] = {
          kind: LandKind.TreasureS,
          value: encodeShipValue(0, 2, 0),
          kind2: LandKind.Sea,
          value2: 0,
        };
      }
      if (mode === "golden") {
        // 黄金期フラグ: evil === 20000 (Perl hako-turn.cgi:629-633)
        isl.evil = 20000;
      }

      // 宇宙都市(spop=10, 初期不満度=50) + 宇宙農場(sfarm=1) -> 人口比率/農場ペナルティなし (基本 di=0)
      hako.spaceMap.grid[3][3] = {
        kind: LandKind.SpaceCity,
        value: 10,
        value2: 50,
        nation: id,
      };
      hako.spaceMap.grid[3][4] = {
        kind: LandKind.SpaceFarm,
        value: 10,
        value2: 0,
        nation: id,
      };

      isl.commands[0] = {
        kind: coms.coms.donothing.id,
        target: id,
        x: 0,
        y: 0,
        arg: 0,
      };

      // random(n) は常に n-1 を返して良性イベント・太陽風・ランダム災害を抑止
      turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
      return {
        dis: getSpaceDis(hako.spaceMap.grid[3][3]),
        displusAfter: (isl as unknown as { displus?: number }).displus,
      };
    };

    const resNone = await runScenario("none");
    const resTreasure = await runScenario("treasure");
    const resGolden = await runScenario("golden");

    // damage = oldPop(1000) - (pop(1000) + displus):
    // none: damage = 0 (> -50) -> di -= 3 => 50 - 3 = 47
    // treasure (displus=70): damage = -70 (-100 < -70 <= -50) -> di -= 6 => 50 - 6 = 44
    // golden (displus=150): damage = -150 (-200 < -150 <= -100) -> di -= 10 => 50 - 10 = 40
    expect(resNone.dis).toBe(47);
    expect(resTreasure.dis).toBe(44);
    expect(resGolden.dis).toBe(40);
    // spaceEstimate(1) 末尾で displus は 0 リセットされている
    expect(resTreasure.displusAfter).toBe(0);
    expect(resGolden.displusAfter).toBe(0);
  });
});

describe("H11: ships preserve undersea city/farm (Sea + kind2=Town/Farm) across move, spawn, return, and warp", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("preserves undersea city and undersea farm when friendly ships traverse, return, spawn, or warp onto them", async () => {
    applyRuleset("qhako", {
      unProtectionTurns: 30,
      disPirate: 0,
      disTreasureS: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "UnderseaShipA");
    const idB = await mustCreateIsland(hako, "UnderseaShipB");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    islA.turnsu = 100;
    islA.evil = 10;
    islB.turnsu = 100;
    islB.evil = 10;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }

    // 1. 味方船の通常移動: (4,4) の小型漁船が dir=1 の海底都市 (pop=42) へ移動し、次ステップで海底農場 (scale=20) へ移動
    const posCity = stepHex(4, 4, 1);
    const posFarm = stepHex(posCity.sx, posCity.sy, 1);
    islA.lands[4][4] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(1, 1, idA),
      kind2: LandKind.Sea,
      value2: 1,
    };
    islA.lands[posCity.sx][posCity.sy] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 42,
    };
    islA.lands[posFarm.sx][posFarm.sy] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 20,
    };

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    // 船全体移動指令 dir=1 を設定して確実に dir=1 へ1歩ずつ移動させる
    const extA = islA as QhakoShipIslandExt;
    extA.shipMoveM = 1;
    extA.shipMoveMt = idA;
    extA.shipMoveMid = idA;
    const ctx = makeSubmapCtx(hako, () => 0);

    // 1ターン目: (4,4) -> posCity へ移動。(4,4) は浅瀬 Sea(1) に戻り、posCity の船が海底都市を保持
    processQhakoShips(ctx, islA, rpx, rpy);
    expect(islA.lands[4][4]).toEqual({ kind: LandKind.Sea, value: 1 });
    expect(islA.lands[posCity.sx][posCity.sy]).toMatchObject({
      kind: LandKind.FishSShip,
      kind2: LandKind.Town,
      value2: 42,
    });

    // 2ターン目: posCity -> posFarm へ移動。posCity に海底都市 (pop=42) が完全復元され、posFarm の船が海底農場を保持
    extA.shipMoveM = 1;
    extA.shipMoveMt = idA;
    extA.shipMoveMid = idA;
    processQhakoShips(ctx, islA, rpx, rpy);
    expect(islA.lands[posCity.sx][posCity.sy]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 42,
    });
    expect(islA.lands[posFarm.sx][posFarm.sy]).toMatchObject({
      kind: LandKind.FishSShip,
      kind2: LandKind.Farm,
      value2: 20,
    });

    // 売却で船を取り除くと posFarm の海底農場 (scale=20) も完全復元される
    executeShipCommand(
      ctx,
      islA,
      {
        kind: coms.coms.shipSell.id,
        target: idA,
        x: posFarm.sx,
        y: posFarm.sy,
        arg: 0,
      },
      0,
    );
    expect(islA.lands[posFarm.sx][posFarm.sy]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 20,
    });

    // 2. shipComeBack (帰還) と自然出現キュー (wingdragon): 外周 (max, 0) の海底都市上に帰還・出現しても裏地形を保持
    const max = settings.islandSize - 1;
    islB.lands[max][0] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 55,
    };
    expect(
      shipComeBack(ctx, idB, LandKind.AegisShip, encodeShipValue(1, 4, idB)),
    ).toBe(true);
    expect(islB.lands[max][0]).toMatchObject({
      kind: LandKind.AegisShip,
      kind2: LandKind.Town,
      value2: 55,
    });
    restoreUnderTerrain(islB.lands, max, 0);
    expect(islB.lands[max][0]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 55,
    });

    // 派遣キュー出現 (direction=0 -> (max, 0))
    const extB = islB as QhakoShipIslandExt;
    extB.wingdragon = 1;
    processQhakoShips(ctx, islB, rpx, rpy);
    expect(islB.lands[max][0]).toMatchObject({
      kind: LandKind.WingDragon,
      kind2: LandKind.Town,
      value2: 55,
    });
    restoreUnderTerrain(islB.lands, max, 0);
    expect(islB.lands[max][0]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 55,
    });

    // 3. ワープ転移 (Warp -> WarpR 隣接の海底農場): 転移先でも海底農場を裏地形に保持
    islA.lands[6][6] = {
      kind: LandKind.ProbeShip,
      value: encodeShipValue(1, 2, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const warpGate = stepHex(6, 6, 1);
    islA.lands[warpGate.sx][warpGate.sy] = {
      kind: LandKind.Warp,
      value: idB,
    };
    islB.lands[5][5] = {
      kind: LandKind.WarpR,
      value: 1,
    };
    const warpDest = stepHex(5, 5, 1);
    islB.lands[warpDest.sx][warpDest.sy] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 25,
    };

    extA.shipMoveM = 1;
    extA.shipMoveMt = idA;
    extA.shipMoveMid = idA;
    processQhakoShips(ctx, islA, rpx, rpy);
    expect(islB.lands[warpDest.sx][warpDest.sy]).toMatchObject({
      kind: LandKind.ProbeShip,
      kind2: LandKind.Farm,
      value2: 25,
    });
    restoreUnderTerrain(islB.lands, warpDest.sx, warpDest.sy);
    expect(islB.lands[warpDest.sx][warpDest.sy]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Farm,
      value2: 25,
    });
  });
});
