import { afterEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import {
  encodeMonsterValue,
  encodeShipValue,
  shipSpec,
} from "../../../src/core/hex";
import { createNewIsland } from "../../../src/core/islandActions";
import { lands as LandKind } from "../../../src/core/lands";
import { formatPrize, parsePrize } from "../../../src/core/prize";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { executeSingleCommand } from "../../../src/core/turn/commands";
import { processIslandDisastersAndPrizes } from "../../../src/core/turn/disasters";
import { ORDER_FLAG_KEEP_WEATHER_ABORT } from "../../../src/core/turn/economy";
import { turnMain } from "../../../src/core/turn/engine";
import { setSss2ActiveTurn } from "../../../src/core/turn/missile";
import {
  executeQhakoCombatCommand,
  isSss1Active,
  isSss2ActiveTurn,
} from "../../../src/core/turn/qhakoCombat";
import {
  en,
  encodeLogEvent,
  formatHistoryText,
  formatLogText,
  ja,
  parseHistoryEvent,
  parseLogEvent,
} from "../../../src/i18n";

async function mustCreateIsland(
  hako: Hakojima,
  name: string,
  password = "pass",
): Promise<number> {
  const res = await createNewIsland(hako, {
    name,
    password,
    password2: password,
  });
  if (!res.ok) {
    throw new Error(`Failed to create island ${name}: ${res.err}`);
  }
  return res.id;
}

function getIsland(hako: Hakojima, id: number) {
  const isl = hako.islands.find((i) => i.id === id);
  if (!isl) throw new Error(`Island ${id} not found`);
  return isl;
}

function bullseyeRandom(n: number): number {
  if (
    n === 1 ||
    n === 7 ||
    n === 8 ||
    n === 14 ||
    n === 18 ||
    n === 19 ||
    n === 25 ||
    n === 37 ||
    n === 61
  ) {
    return 0;
  }
  return n > 0 ? Math.min(n - 1, 500) : 0;
}

function clearDefences(isl: ReturnType<typeof getIsland>) {
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      if (
        isl.lands[x][y].kind === LandKind.Defence ||
        isl.lands[x][y].kind === LandKind.AegisShip ||
        (isl.lands[x][y].kind === LandKind.Oil && isl.lands[x][y].value === 5)
      ) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
  }
}

describe("Agent-04 qhako 5.54 parity (Ch.4 combat & Ch.9 stealth/spy logs)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("enforces UN protection, evil += 30, weapon cost per command, and war-mode weapon substitution", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "AtkUN");
    const idB = await mustCreateIsland(hako, "DefUN");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    islA.money = 50000;
    islA.weapon = 100;
    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };
    islB.lands[5][5] = { kind: LandKind.Plains, value: 0 };
    clearDefences(islB);

    // 1) 国連保護中の島 (turnsu=0, evil=1 < 50) への攻撃は中止されるが evil += 30
    islB.turnsu = 0;
    islB.evil = 1;
    const evilBefore = islA.evil;
    islA.commands[0] = {
      kind: coms.coms.missileGM.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(islA.evil).toBeGreaterThanOrEqual(evilBefore + 30);
    expect(islB.lands[5][5].kind).toBe(LandKind.Plains);

    // 2) 兵器不足 (weapon=0) での通常ミサイル発射は中止される
    islB.turnsu = 100;
    islB.evil = 10;
    islA.absent = 0;
    islB.absent = 0;
    islA.weapon = 0;
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(islB.lands[5][5].kind).toBe(LandKind.Plains);

    // 3) 戦争モードで cost < 500 の他島攻撃は資金の代わりに兵器 floor(cost/10) 消費
    settings.gameMode = "war";
    islA.weapon = 50;
    islA.money = 50000;
    const moneyBeforeWar = islA.money;
    const weaponBeforeWar = islA.weapon;
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    // コマンド兵器消費1 + 戦争モードPPコスト floor(50/10)=5 -> 計6兵器消費、資金は消費されない
    expect(islA.weapon).toBeLessThan(weaponBeforeWar);
    expect(islA.money).toBeGreaterThanOrEqual(moneyBeforeWar);
    expect(islB.lands[5][5].kind).toBe(LandKind.Waste);
  });

  it("consumes turn for ST/NCM (no Afmissile), supports Dokan/SS-Defence launchers, and fires continuous NM/PP", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "LaunchA");
    const idB = await mustCreateIsland(hako, "TargetB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    islA.money = 50000;
    islA.weapon = 100;
    islB.turnsu = 100;
    islB.evil = 10;
    islA.absent = 0;
    islB.absent = 0;
    clearDefences(islA);
    clearDefences(islB);

    // SS防衛(value=3) と 土管(value=2) のみ配置して発射元として機能することを確認
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        if (
          islA.lands[x][y].kind === LandKind.Base ||
          islA.lands[x][y].kind === LandKind.Sbase
        ) {
          islA.lands[x][y] = { kind: LandKind.Plains, value: 0 };
        }
      }
    }
    islA.lands[2][2] = { kind: LandKind.Defence, value: 3 };
    islA.lands[3][3] = { kind: LandKind.Dokan, value: 2 };
    islA.lands[4][4] = { kind: LandKind.Plains, value: 0 };
    islB.lands[6][6] = { kind: LandKind.Plains, value: 0 };

    // ST ミサイルはターン消費 (return 1) のため後続の整地/花は同ターン実行されない
    islA.commands[0] = {
      kind: coms.coms.missileST.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.flower.id,
      target: idA,
      x: 4,
      y: 4,
      arg: 0,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(islB.lands[6][6].kind).toBe(LandKind.Waste);
    expect(islA.lands[4][4].kind).toBe(LandKind.Plains);

    // 連続ミサイル (PP -> PP) が同一基地の残レベルを引き継いで連射する
    islA.lands[2][2] = { kind: LandKind.Base, value: 250 }; // Lv6
    islA.lands[3][3] = { kind: LandKind.Plains, value: 0 };
    islB.lands[7][7] = { kind: LandKind.Plains, value: 0 };
    islB.lands[8][8] = { kind: LandKind.Plains, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 7,
      y: 7,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 8,
      y: 8,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(islB.lands[7][7].kind).toBe(LandKind.Waste);
    expect(islB.lands[8][8].kind).toBe(LandKind.Waste);
  });

  it("records target point and separates harmless vs weather misses in qhako.missileSummary", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SumAtk");
    const idB = await mustCreateIsland(hako, "SumDef");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    islA.money = 50000;
    islA.weapon = 100;
    islB.turnsu = 100;
    islB.evil = 10;
    islA.absent = 0;
    islB.absent = 0;
    islA.weather = 14; // 晴れ
    islB.weather = 14;
    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };
    clearDefences(islB);

    // Case 1: 深い海への無害着弾 (harmless=1, weather=0)
    islB.lands[6][7] = { kind: LandKind.Sea, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.missileNM.id,
      target: idB,
      x: 6,
      y: 7,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });

    const logs1 = hako.logData.getIslandLogs(idA, true, 1);
    const raw1 = logs1.find((e) => {
      const ev = parseLogEvent(e.log);
      return ev?.kind === "qhako.missileSummary";
    });
    if (!raw1) throw new Error("raw1 missing");
    const ev1 = parseLogEvent(raw1.log);
    expect(ev1).toMatchObject({
      kind: "qhako.missileSummary",
      island: "SumAtk",
      target: "SumDef",
      point: [6, 7],
      fired: 1,
      hits: 0,
      harmless: 1,
      weather: 0,
      intercepted: 0,
    });
    const jaText1 = formatLogText(raw1.log, ja);
    const enText1 = formatLogText(raw1.log, en);
    expect(jaText1).toContain("SumDef島(6, 7)地点に向けて");
    expect(jaText1).toContain("無害1、天候0");
    expect(enText1).toContain("SumDef Island (6, 7)");
    expect(enText1).toContain("harmless 1, weather 0");

    // Case 2: 悪天候による外れ (harmless=0, weather=1)
    islA.weather = 44; // 雨 (today >= 2)
    islA.satellites[3] = 0; // 軍事衛星なし
    islB.lands[4][5] = { kind: LandKind.Plains, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.missileNM.id,
      target: idB,
      x: 4,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 6 ? 0 : bullseyeRandom(n)) });

    const logs2 = hako.logData.getIslandLogs(idA, true, 1);
    const raw2 = logs2.find((e) => {
      const ev = parseLogEvent(e.log);
      return ev?.kind === "qhako.missileSummary" && ev.point[0] === 4;
    });
    if (!raw2) throw new Error("raw2 missing");
    const ev2 = parseLogEvent(raw2.log);
    expect(ev2).toMatchObject({
      kind: "qhako.missileSummary",
      island: "SumAtk",
      target: "SumDef",
      point: [4, 5],
      fired: 1,
      hits: 0,
      harmless: 0,
      weather: 1,
      intercepted: 0,
    });
    const jaText2 = formatLogText(raw2.log, ja);
    const enText2 = formatLogText(raw2.log, en);
    expect(jaText2).toContain("SumDef島(4, 5)地点に向けて");
    expect(jaText2).toContain("無害0、天候1");
    expect(enText2).toContain("SumDef Island (4, 5)");
    expect(enText2).toContain("harmless 0, weather 1");
  });

  it("prevents stealth log sender leak for missileST and manipulateMonsterST (secret + late 2-log)", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "StealthAtk");
    const idB = await mustCreateIsland(hako, "StealthDef");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    islA.money = 50000;
    islA.weapon = 100;
    islB.turnsu = 100;
    islB.evil = 10;
    islA.absent = 0;
    islB.absent = 0;
    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };
    islB.lands[5][5] = { kind: LandKind.Plains, value: 0 };
    clearDefences(islB);

    islA.commands[0] = {
      kind: coms.coms.missileST.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });

    // 攻撃側の公開ログにステルス遅延ログが出ていないこと（発信元漏洩防止）
    const atkPublicLogs = hako.logData.getIslandLogs(idA, false, 1);
    const atkLeaked = atkPublicLogs.some((e) => {
      const ev = parseLogEvent(e.log);
      return ev?.kind === "qhako.missileSummary" && ev.island === undefined;
    });
    expect(atkLeaked).toBe(false);

    // 攻撃側の機密ログには発信元付きで記録されていること
    const atkOwnerLogs = hako.logData.getIslandLogs(idA, true, 1);
    const atkHasSecret = atkOwnerLogs.some((e) => {
      const ev = parseLogEvent(e.log);
      return (
        e.secret &&
        ev?.kind === "qhako.missileSummary" &&
        ev.island === islA.name &&
        ev.point[0] === 5 &&
        ev.point[1] === 5 &&
        ev.harmless === 0 &&
        ev.weather === 0
      );
    });
    expect(atkHasSecret).toBe(true);

    // 防御側の公開ログには発信元なし遅延ログがあること
    const defPublicLogs = hako.logData.getIslandLogs(idB, false, 1);
    const defHasLate = defPublicLogs.some((e) => {
      const ev = parseLogEvent(e.log);
      return (
        !e.secret &&
        ev?.kind === "qhako.missileSummary" &&
        ev.island === undefined &&
        ev.point[0] === 5 &&
        ev.point[1] === 5
      );
    });
    expect(defHasLate).toBe(true);

    // ST怪獣操作 (71): 機密+遅延2本立て、command.sendMonster 誤用なし
    islB.lands[3][3] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    islB.lands[3][4] = { kind: LandKind.Plains, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.manipulateMonsterST.id,
      target: idB,
      x: 3,
      y: 3,
      tx: 3,
      ty: 4,
      arg: 1,
    };
    const turnBeforeManip = hako.islandTurn;
    turnMain(hako, { random: bullseyeRandom });

    const manipLogs = hako.logData
      .getLog()
      .filter((e) => e.turn === turnBeforeManip + 1);
    expect(
      manipLogs.some(
        (e) => parseLogEvent(e.log)?.kind === "command.sendMonster",
      ),
    ).toBe(false);
    expect(
      manipLogs.some(
        (e) =>
          e.secret &&
          e.id === idA &&
          parseLogEvent(e.log)?.kind === "qhako.event",
      ),
    ).toBe(true);
    expect(
      manipLogs.some(
        (e) =>
          !e.secret &&
          e.id === idB &&
          e.targetId === 0 &&
          parseLogEvent(e.log)?.kind === "qhako.event",
      ),
    ).toBe(true);
  });

  it("handles defence direct-hit downgrade, 1/25 S-evolution, Bio +1, PLD/RM/SRM, and NCM wideDamage", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "WarheadA");
    const idB = await mustCreateIsland(hako, "WarheadB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    islA.money = 100000;
    islA.food = 50000;
    islB.food = 50000;
    islA.weapon = 200;
    islB.turnsu = 100;
    islB.evil = 10;
    islA.absent = 0;
    islB.absent = 0;
    clearDefences(islB);

    // ランダム初期配置の町が攻撃座標と重なって島消滅しないよう安全地帯に町を確保
    islA.lands[12][12] = { kind: LandKind.Town, value: 50 };
    islB.lands[12][12] = { kind: LandKind.Town, value: 50 };

    // 基地配置
    islA.lands[1][1] = { kind: LandKind.Base, value: 250 }; // Lv6
    islA.lands[1][2] = { kind: LandKind.Base, value: 250 }; // Lv6 -> 計12レベル(NCM労力9+発射1可能)

    // 1) 防衛施設への直撃降格 (SS=3 -> S=2)
    islB.lands[5][5] = { kind: LandKind.Defence, value: 3 };
    islA.commands[0] = {
      kind: coms.coms.missileGM.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(islB.lands[5][5].value).toBe(2);

    // 2) 通常迎撃時の 1/25 進化 (random=0 で S=2 -> SS=3 へ進化)
    islB.lands[5][6] = { kind: LandKind.Plains, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.missileGM.id,
      target: idB,
      x: 5,
      y: 6,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(islB.lands[5][5].value).toBe(3);

    // 3) Bio ミサイルは既存汚染土壌の汚染度 +1
    clearDefences(islB);
    islB.lands[8][8] = { kind: LandKind.Osen, value: 2 };
    islA.commands[0] = {
      kind: coms.coms.bioMissile.id,
      target: idB,
      x: 8,
      y: 8,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(islB.lands[8][8].kind).toBe(LandKind.Osen);
    expect(islB.lands[8][8].value).toBe(3);

    // 4) PLD: 山→荒地、陸→浅瀬、海→深海
    islB.lands[9][9] = { kind: LandKind.Mountain, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.missilePLD.id,
      target: idB,
      x: 9,
      y: 9,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(islB.lands[9][9].kind).toBe(LandKind.Waste);

    // 5) SRM: 深海→浅瀬→荒地の段階埋立
    islB.lands[10][10] = { kind: LandKind.Sea, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.missileSRM.id,
      target: idB,
      x: 10,
      y: 10,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(islB.lands[10][10]).toEqual({ kind: LandKind.Sea, value: 1 });

    // 6) NCM: 戦争モードで反核回避し、中心深海・1hex浅瀬・2hex汚染
    settings.gameMode = "war";
    islA.lands[1][2] = { kind: LandKind.Base, value: 250 };
    islA.lands[1][3] = { kind: LandKind.Base, value: 250 };
    islA.weapon = 100;
    islA.money = 50000;
    islA.weather = 1114;
    islB.weather = 1114;
    for (let dx = 4; dx <= 8; dx++) {
      for (let dy = 4; dy <= 8; dy++) {
        islB.lands[dx][dy] = { kind: LandKind.Plains, value: 0 };
      }
    }
    islA.commands[0] = {
      kind: coms.coms.missileNCM.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(islB.lands[6][6]).toEqual({ kind: LandKind.Sea, value: 0 });
    expect(islB.lands[7][6]).toEqual({ kind: LandKind.Sea, value: 1 });
    expect(islB.lands[8][6].kind).toBe(LandKind.Osen);
  });

  it("handles facility durability, giant downgrade, Bank +tLv*500, Trump pair, TreasureS +5000, and refugees", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "DmgA");
    const idB = await mustCreateIsland(hako, "DmgB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    islA.money = 50000;
    islA.weapon = 100;
    islB.turnsu = 100;
    islB.evil = 10;
    islA.absent = 0;
    islB.absent = 0;
    islB.money = 2000;
    islA.food = 50000;
    islB.food = 50000;
    clearDefences(islB);

    islA.lands[1][1] = { kind: LandKind.Base, value: 250 };
    // 農場耐久 (value=20 -> GM以外で -5 -> 15、壊滅せず残存)
    islB.lands[4][4] = { kind: LandKind.Farm, value: 20 };
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 4,
      y: 4,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(islB.lands[4][4].kind).toBe(LandKind.Farm);
    expect(islB.lands[4][4].value).toBe(15);

    // 巨大都市 -> 通常町(190)へ降格
    const megaPartner = stepHex(5, 5, 1);
    islB.lands[5][5] = { kind: LandKind.Megacity, value: 1 };
    islB.lands[megaPartner.sx][megaPartner.sy] = {
      kind: LandKind.Megacity,
      value: 4,
    };
    islA.commands[0] = {
      kind: coms.coms.missileGM.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(islB.lands[5][5].kind).toBe(LandKind.Town);
    expect(islB.lands[5][5].value).toBeGreaterThanOrEqual(180);

    // 銀行破壊: 攻撃側 +tLv*500、防御側資金は減らない
    islB.lands[6][6] = { kind: LandKind.Bank, value: 10 };
    const atkMoneyBeforeBank = islA.money;
    const defMoneyBeforeBank = islB.money;
    islA.commands[0] = {
      kind: coms.coms.missileGM.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(islB.lands[6][6].kind).toBe(LandKind.Waste);
    expect(islA.money).toBeGreaterThanOrEqual(atkMoneyBeforeBank + 3900);
    expect(islB.money).toBeGreaterThanOrEqual(defMoneyBeforeBank);

    // トランプめくり + ペア賞金 (+10000)
    islB.lands[7][7] = { kind: LandKind.Trump, value: 1 };
    islB.lands[7][8] = { kind: LandKind.Trump, value: 0 };
    const atkMoneyBeforeTrump = islA.money;
    islA.commands[0] = {
      kind: coms.coms.missileGM.id,
      target: idB,
      x: 7,
      y: 8,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom }); // random(14)+1 = 1 -> ペア成立!
    expect(islB.lands[7][8].kind).toBe(LandKind.Waste);
    expect(islA.money).toBeGreaterThanOrEqual(atkMoneyBeforeTrump + 8900);

    // 宝船撃沈: 双方 +5000
    islB.lands[8][8] = {
      kind: LandKind.TreasureS,
      value: encodeShipValue(1, 1, 0),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const atkMoneyBeforeShip = islA.money;
    const defMoneyBeforeShip = islB.money;
    islA.commands[0] = {
      kind: coms.coms.missileGM.id,
      target: idB,
      x: 8,
      y: 8,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(islB.lands[8][8].kind).toBe(LandKind.Sea);
    expect(islA.money).toBeGreaterThanOrEqual(atkMoneyBeforeShip + 3900);
    expect(islB.money).toBeGreaterThanOrEqual(defMoneyBeforeShip + 4500);
  });

  it("handles colonyDrop SSS1/SSS2 and normal SuperDamage + tsunami with 2-turn delay", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ColA");
    const idB = await mustCreateIsland(hako, "ColB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    islA.money = 200000;
    islA.weapon = 500;
    islB.money = 200000;
    islB.turnsu = 100;
    islB.evil = 10;
    islA.absent = 0;
    islB.absent = 0;
    islB.weather = 1114;

    // 1) arg=1 自島 SSS1 即時発動
    islB.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 1,
    };
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
    expect(isSss1Active(islB)).toBe(true);

    // 2) arg=2 自島 SSS2 1T後発動 -> そのターンの他島攻撃を遮断
    islB.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 2,
      tx: 4,
      ty: 5,
    };
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
    expect(hako.delayedCommands.length).toBe(1);
    expect(hako.delayedCommands[0]?.turn2).toBe(hako.islandTurn);
    expect(hako.delayedCommands[0]?.tx).toBe(4);
    expect(hako.delayedCommands[0]?.ty).toBe(5);
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
    expect(isSss2ActiveTurn(islB, hako.islandTurn)).toBe(true);

    // 3) 通常コロニー落し: 宇宙賞(bit9=512)必須、evil += 200、遅延2T、災害フェーズでランダム座標に SuperDamage(中心山隆起)
    const p = parsePrize(islA.prize);
    p.flags |= 512;
    islA.prize = formatPrize(p);
    const maxPos = settings.islandSize - 1;
    islB.lands[6][6] = { kind: LandKind.Plains, value: 0 };
    islB.lands[7][6] = { kind: LandKind.Plains, value: 0 };
    islB.lands[maxPos][maxPos] = { kind: LandKind.Plains, value: 0 };
    islB.lands[maxPos - 1][maxPos] = { kind: LandKind.Plains, value: 0 };
    islB.weather = 1114;
    const evilBeforeColony = islA.evil;

    islA.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 0,
      tx: 7,
      ty: 8,
    };
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
    expect(islA.evil).toBeGreaterThanOrEqual(evilBeforeColony + 200);
    const queued = hako.delayedCommands.find(
      (c) => c.kind === coms.coms.colonyDrop.id && c.target === idB,
    );
    expect(queued).toBeDefined();
    expect(queued?.executeTurn).toBe(hako.islandTurn + 2);
    expect(queued?.turn2).toBe(hako.islandTurn);
    expect(queued?.tx).toBe(7);
    expect(queued?.ty).toBe(8);

    // 2T後に災害フェーズでランダム座標 (maxPos, maxPos) へ着弾 -> 中心が山隆起、隣接1hexが深海
    // コマンド指定座標 (6,6) へのピンポイント着弾にはならない (Perl hako-turn.cgi:4605-4608, 6358-6365)
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
    expect(islB.lands[maxPos][maxPos].kind).toBe(LandKind.Mountain);
    expect(islB.lands[maxPos - 1][maxPos]).toEqual({
      kind: LandKind.Sea,
      value: 0,
    });
    expect(islB.lands[6][6].kind).not.toBe(LandKind.Mountain);
  });

  it("handles spyAgent (arg=0 earthquake, arg=1 local 2-hex 1T foil, arg>=2 immediate 20% food burn) and recon turn consumption", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SpyA");
    const idB = await mustCreateIsland(hako, "SpyB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    islA.money = 50000;
    islA.weapon = 50;
    islB.turnsu = 100;
    islB.evil = 10;
    islA.absent = 0;
    islB.absent = 0;
    islB.food = 10000;
    clearDefences(islB);

    // 1) arg=2: 即時食料20%減少（遅延キューに入らない）
    islA.commands[0] = {
      kind: coms.coms.spyAgent.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 2,
    };
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
    expect(hako.delayedCommands.length).toBe(0);
    expect(islB.food).toBeLessThan(9000);

    // 2) arg=1: 1T後に周囲2hexのみ1T防衛無効（foilTurns=2は使わない）
    islA.commands[0] = {
      kind: coms.coms.spyAgent.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
    expect(hako.delayedCommands.length).toBe(1);
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
    expect(islB.foilTurns).toBe(0);

    // 3) 偵察: ターン消費 (return 1) かつ銀行・幽霊船・海賊船を看破
    islA.lands[2][2] = { kind: LandKind.Plains, value: 0 };
    islB.lands[5][5] = { kind: LandKind.Bank, value: 5 };
    islB.lands[5][6] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(1, 2, 0),
    };
    islA.commands[0] = {
      kind: coms.coms.recon.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 0,
    };
    islA.commands[1] = {
      kind: coms.coms.flower.id,
      target: idA,
      x: 2,
      y: 2,
      arg: 0,
    };
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
    // 偵察がターン消費するため後続の flower はまだ未実行
    expect(islA.lands[2][2].kind).toBe(LandKind.Plains);
    const reconSecretLogs = hako.logData.getIslandLogs(
      idA,
      true,
      hako.islandTurn,
    );
    expect(
      reconSecretLogs.some((e) => {
        const ev = parseLogEvent(e.log);
        return (
          e.secret &&
          ev?.kind === "qhako.event" &&
          ev.eventKey === "reconSpot" &&
          ev.landKind === LandKind.Bank
        );
      }),
    ).toBe(true);
  });

  it("branches HcomSpy for arg=0, arg=1, and arg=2 in both immediate and delayed execution per Perl hako-turn.cgi", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SpyBranchA");
    const idB = await mustCreateIsland(hako, "SpyBranchB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    const resetState = () => {
      islA.money = 50000;
      islA.weapon = 50;
      islA.weather = 1114;
      islB.weather = 1114;
      islA.absent = 0;
      islB.absent = 0;
      islA.food = 10000;
      islB.turnsu = 100;
      islB.evil = 10;
      islB.food = 10000;
      islA.lands[1][1] = { kind: LandKind.Town, value: 100 };
      islB.lands[1][1] = { kind: LandKind.Town, value: 100 };
      clearDefences(islB);
      hako.delayedCommands = [];
    };

    // 1) 通常実行: arg=0 (3T後地震キュー登録), arg=1 (1T後アルミ箔キュー登録), arg=2 (即時食料20%減)
    resetState();
    islB.lands[5][5] = { kind: LandKind.Plains, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.spyAgent.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    expect(hako.delayedCommands).toHaveLength(1);
    expect(hako.delayedCommands[0].arg).toBe(0);
    expect(hako.delayedCommands[0].executeTurn).toBe(hako.islandTurn + 3);

    resetState();
    islA.commands[0] = {
      kind: coms.coms.spyAgent.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: safeRandom });
    expect(hako.delayedCommands).toHaveLength(1);
    expect(hako.delayedCommands[0].arg).toBe(1);
    expect(hako.delayedCommands[0].executeTurn).toBe(hako.islandTurn + 1);

    resetState();
    const foodBefore = islB.food;
    islA.commands[0] = {
      kind: coms.coms.spyAgent.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 2,
    };
    turnMain(hako, { random: safeRandom });
    expect(hako.delayedCommands).toHaveLength(0);
    expect(islB.food).toBeLessThan(foodBefore - 1500);

    // 2) 遅延実行: arg=0 -> 地震発動 (spyFoil ではない)
    resetState();
    islB.lands[6][6] = { kind: LandKind.Factory, value: 0 };
    hako.delayedCommands.push({
      executeTurn: hako.islandTurn + 1,
      turn2: hako.islandTurn - 2,
      islandId: idA,
      kind: coms.coms.spyAgent.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 0,
    });
    turnMain(hako, { random: safeRandom });
    const logsArg0 = hako.logData.getPublicLogs(hako.islandTurn);
    expect(
      logsArg0.some((e) => {
        const ev = parseLogEvent(e.log);
        return ev?.kind === "disaster.earthquakeStart";
      }),
    ).toBe(true);
    expect(
      logsArg0.some((e) => {
        const ev = parseLogEvent(e.log);
        return ev?.kind === "qhako.event" && ev.eventKey === "spyFoil";
      }),
    ).toBe(false);
    expect(islB.lands[6][6].kind).toBe(LandKind.Waste);

    // 3) 遅延実行: arg=1 -> アルミ箔散布 (spyFoil + 周囲2hex防衛無効)
    resetState();
    islA.lands[2][2] = { kind: LandKind.Base, value: 0 };
    islB.lands[5][5] = { kind: LandKind.Defence, value: 0 };
    islB.lands[5][6] = { kind: LandKind.Bank, value: 2 };
    hako.delayedCommands.push({
      executeTurn: hako.islandTurn + 1,
      turn2: hako.islandTurn,
      islandId: idA,
      kind: coms.coms.spyAgent.id,
      target: idB,
      x: 5,
      y: 6,
      arg: 1,
    });
    islA.commands[0] = {
      kind: coms.coms.missileGM.id,
      target: idB,
      x: 5,
      y: 6,
      arg: 1,
    };
    turnMain(hako, { random: safeRandom });
    const logsArg1 = hako.logData.getPublicLogs(hako.islandTurn);
    expect(
      logsArg1.some((e) => {
        const ev = parseLogEvent(e.log);
        return ev?.kind === "qhako.event" && ev.eventKey === "spyFoil";
      }),
    ).toBe(true);
    expect(islB.lands[5][6].kind).toBe(LandKind.Waste);

    // 4) 遅延実行: arg=2 (arg !== 0) -> Perl hako-turn.cgi:4579-4595 準拠でアルミ箔散布 (spyFoil + 防衛無効)
    resetState();
    islA.lands[2][2] = { kind: LandKind.Base, value: 0 };
    islB.lands[5][5] = { kind: LandKind.Defence, value: 0 };
    islB.lands[5][6] = { kind: LandKind.Bank, value: 2 };
    hako.delayedCommands.push({
      executeTurn: hako.islandTurn + 1,
      turn2: hako.islandTurn,
      islandId: idA,
      kind: coms.coms.spyAgent.id,
      target: idB,
      x: 5,
      y: 6,
      arg: 2,
    });
    islA.commands[0] = {
      kind: coms.coms.missileGM.id,
      target: idB,
      x: 5,
      y: 6,
      arg: 1,
    };
    turnMain(hako, { random: safeRandom });
    const logsArg2 = hako.logData.getPublicLogs(hako.islandTurn);
    expect(
      logsArg2.some((e) => {
        const ev = parseLogEvent(e.log);
        return ev?.kind === "qhako.event" && ev.eventKey === "spyFoil";
      }),
    ).toBe(true);
    expect(islB.lands[5][6].kind).toBe(LandKind.Waste);
  });

  it("handles sendSMonster (200 weapon, evil+=40, preserves monster ID) and possess victory disarmament + UN protection", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "BossA");
    const idB = await mustCreateIsland(hako, "BossB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    islA.money = 50000;
    islA.weapon = 250;
    islB.turnsu = 100;
    islB.evil = 10;
    islA.absent = 0;
    islB.absent = 0;

    // 1) S怪獣派遣: 兵器200消費・evil+=40・指定怪獣ID(7:キングいのら)を2T後に配置
    const evilBefore = islA.evil;
    islA.commands[0] = {
      kind: coms.coms.sendSMonster.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 7,
    };
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
    expect(islA.weapon).toBe(50);
    expect(islA.evil).toBeGreaterThanOrEqual(evilBefore + 40);
    expect(
      hako.delayedCommands.some(
        (c) => c.kind === coms.coms.sendSMonster.id && c.arg === 7,
      ),
    ).toBe(true);

    // 2) 占有勝敗: 勝利報酬 (99999/99999/9999) + 敗北島武装放棄 (花/海) + 国連保護化 (evil=0)
    islB.lands[2][2] = { kind: LandKind.Base, value: 100, nation: idA };
    islB.lands[2][3] = { kind: LandKind.Defence, value: 3, nation: idA };
    islB.lands[2][4] = { kind: LandKind.Dokan, value: 1, nation: idA };
    islB.lands[2][5] = { kind: LandKind.Sbase, value: 50, nation: idA };
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islB.lands[x][y].nation = idA;
      }
    }
    settings.possessThreshold = 70;
    islA.money = 100;
    islA.food = 100;
    islA.weapon = 10;
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });

    expect(islA.money).toBeGreaterThanOrEqual(99999);
    expect(islA.food).toBeGreaterThanOrEqual(99999);
    expect(islA.weapon).toBeGreaterThanOrEqual(9999);
    expect(islB.lands[2][2].kind).toBe(LandKind.Flower);
    expect(islB.lands[2][3].kind).toBe(LandKind.Flower);
    expect(islB.lands[2][4].kind).toBe(LandKind.Flower);
    expect(islB.lands[2][5].kind).toBe(LandKind.Sea);
    expect(islB.evil).toBe(0);
    expect(islB.lands[2][2].nation).toBe(0);
    expect(shipSpec(encodeShipValue(2, 1, idA)).ownerId).toBe(idA);
  });
});

import {
  bigMonsterSpec,
  encodeBigMonsterValue,
  monsterSpec,
  stepHex,
} from "../../../src/core/hex";
import { createBattleField } from "../../../src/core/islandActions";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import {
  clearKInoraMultiHex,
  getSpaceInoraMeteoBonus,
  processPriorityMonsters,
  processQhakoMonsters,
  spawnKInoraMultiHex,
} from "../../../src/core/turn/qhakoMonsters";
import {
  COM_SPECIAL_SPP,
  countMonsShipPool,
  createGhostShipCell,
  DIS_PIRATE,
  enqueueSpecialSppCommands,
  executeShipCommand,
  executeSpecialSppCommand,
  processQhakoShips,
  type QhakoShipIslandExt,
} from "../../../src/core/turn/qhakoShips";

function makePoints(): { rpx: number[]; rpy: number[] } {
  const rpx: number[] = [];
  const rpy: number[] = [];
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      rpx.push(x);
      rpy.push(y);
    }
  }
  return { rpx, rpy };
}

function makeTestCtx(
  hako: Hakojima,
  turn: number,
  random: (n: number) => number,
): {
  ctx: TurnContext;
  events: Array<{
    kind: string;
    eventKey?: string;
    point?: [number, number] | "hidden";
    damaged?: boolean;
    landKind?: number;
  }>;
} {
  const events: Array<{
    kind: string;
    eventKey?: string;
    point?: [number, number] | "hidden";
    damaged?: boolean;
    landKind?: number;
  }> = [];
  const islandMemo: Record<number, ReturnType<typeof createIslandMemo>> = {};
  for (const isl of hako.islands) {
    islandMemo[isl.id] = createIslandMemo();
  }
  const ctx: TurnContext = {
    turn,
    logData: hako.logData,
    islandMemo,
    getAllIslands: () => hako.islands,
    getIsland: (id: number) => hako.islands.find((i) => i.id === id),
    random,
    logEvent: (event) => {
      events.push({
        kind: event.kind,
        eventKey: "eventKey" in event ? event.eventKey : undefined,
        point: "point" in event ? event.point : undefined,
        damaged: "damaged" in event ? event.damaged : undefined,
        landKind: "landKind" in event ? event.landKind : undefined,
      });
    },
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: () => {},
  };
  return { ctx, events };
}

describe("Agent-04 (v2): Diff Group 1 - ships, pirates, eruption, warp/UN, monsters & KInora", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("auto-inserts and fires $HcomSpecialSPP(200) for MonsShip without consuming turn", async () => {
    applyRuleset("qhako", { unProtectionTurns: 20 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "MonsShipIsl");
    const isl = getIsland(hako, id);
    isl.turnsu = 100;
    isl.evil = 10;
    isl.money = 5000;

    // 海獣掃討艇 (order=0, own) を2隻配置 -> 発射プール10 (各コマンドで5発チャンク消費)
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
    // 敵海賊船と海獣(シーいのら kind=9, HP=2)を配置
    isl.lands[2][2] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 2, 0),
      kind2: LandKind.Sea,
      value2: 0,
    };
    isl.lands[3][3] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(9, 2),
    };

    expect(countMonsShipPool(isl)).toBe(10);
    const inserted = enqueueSpecialSppCommands(isl);
    expect(inserted).toBe(2);
    expect(isl.commands[0].kind).toBe(COM_SPECIAL_SPP);
    expect(isl.commands[1].kind).toBe(COM_SPECIAL_SPP);

    const { ctx } = makeTestCtx(hako, 10, (n) => (n === 8 ? 0 : n > 1 ? 1 : 0));
    // 1つ目の SpecialSPP を実行 -> ターン非消費(0)で撃破
    const ret1 = executeSpecialSppCommand(ctx, isl, isl.commands[0]);
    expect(ret1).toBe(0);
    const ret2 = executeSpecialSppCommand(ctx, isl, isl.commands[1]);
    expect(ret2).toBe(0);

    expect(isl.lands[2][2].kind).toBe(LandKind.Sea);
    // Perl hako-turn.cgi:3138-3142: 通常ミサイル/SPP による怪獣（海獣含む）撃破跡地は荒地 (Waste lv=1)
    expect(isl.lands[3][3].kind).toBe(LandKind.Waste);
    expect(isl.lands[3][3].value).toBe(1);
    expect((isl as QhakoShipIslandExt).monsship).toBe(0);

    // 国連保護 (evil == 0) 中は SpecialSPP をカット
    isl.evil = 0;
    isl.lands[4][4] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(9, 2),
    };
    (isl as QhakoShipIslandExt).monsship = 5;
    executeSpecialSppCommand(ctx, isl, {
      kind: COM_SPECIAL_SPP,
      target: id,
      x: 4,
      y: 4,
      arg: 5,
    });
    expect(isl.lands[4][4].kind).toBe(LandKind.Monster);
  });

  it("applies SPP scatter err=8 (r=0/7 center, r=1..6 adjacent hex) in executeSpecialSppCommand (Perl hako-turn.cgi:2223-2224, 2413-2418)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SppScatterIsl");
    const isl = getIsland(hako, id);
    isl.turnsu = 100;
    isl.evil = 10;
    isl.money = 5000;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }

    const cx = 5;
    const cy = 5;
    const adj1 = stepHex(cx, cy, 1);
    // 中心(5,5)と周囲dir=1にそれぞれ海獣(HP=2)を配置
    isl.lands[cx][cy] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(9, 2),
    };
    isl.lands[adj1.sx][adj1.sy] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(9, 2),
    };
    (isl as QhakoShipIslandExt).monsship = 5;

    // 1発目: r=1 (周囲dir=1へ着弾), 2発目: r=2 (空海に逸弾→継続), 3発目: r=7 (中心0扱い)
    const rolls = [1, 2, 7];
    let rollIdx = 0;
    const { ctx } = makeTestCtx(hako, 10, (n) =>
      n === 8 ? (rolls[rollIdx++] ?? 0) : 1,
    );

    const ret = executeSpecialSppCommand(ctx, isl, {
      kind: COM_SPECIAL_SPP,
      target: id,
      x: cx,
      y: cy,
      arg: 3,
    });
    expect(ret).toBe(0);
    // 中心は r=7 の1発のみ命中 -> HP 2 -> 1
    expect(monsterSpec(isl.lands[cx][cy].value).hp).toBe(1);
    // 周囲dir=1は r=1 の1発が命中 -> HP 2 -> 1
    expect(monsterSpec(isl.lands[adj1.sx][adj1.sy].value).hp).toBe(1);
  });

  it("moves ships in specified direction via $HcomShipM (ID 82) with turn consumption", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "ShipMoveIsl");
    const isl = getIsland(hako, id);
    isl.turnsu = 100;
    isl.evil = 10;
    isl.money = 5000;

    for (let x = 2; x <= 8; x++) {
      for (let y = 2; y <= 8; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    isl.lands[4][4] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(1, 1, id),
      kind2: LandKind.Sea,
      value2: 0,
    };

    const { ctx } = makeTestCtx(hako, 10, (n) => (n > 0 ? n - 1 : 0));
    const ret = executeShipCommand(
      ctx,
      isl,
      { kind: coms.coms.shipOrderAll.id, target: id, x: 0, y: 0, arg: 2 },
      100,
    );
    // Perl: ターン消費 (return 1) かつ指令(order=1)は変更しない
    expect(ret).toBe(1);
    expect(shipSpec(isl.lands[4][4].value).order).toBe(1);

    const { rpx, rpy } = makePoints();
    processQhakoShips(ctx, isl, rpx, rpy);
    const expected = stepHex(4, 4, 2);
    expect(isl.lands[expected.sx][expected.sy].kind).toBe(LandKind.FishSShip);
    expect(shipSpec(isl.lands[expected.sx][expected.sy].value).order).toBe(1);
  });

  it("uses disPirate=20 (no winter IceFloe swap), drains dispatch queues, and queues piratesend on border leave", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "PirateA");
    const idB = await mustCreateIsland(hako, "PirateB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    islA.turnsu = 100;
    islA.evil = 10;
    islB.turnsu = 100;
    islB.evil = 10;

    // 冬季ターン(turn=1)でも random(1000)=15 < DIS_PIRATE(20) で海賊船が出現し流氷差し替えしない
    expect(DIS_PIRATE).toBe(20);
    const { rpx, rpy } = makePoints();
    const { ctx: ctxSpawn } = makeTestCtx(hako, 1, (n) =>
      n === 1000 ? 15 : 0,
    );
    processQhakoShips(ctxSpawn, islA, rpx, rpy);
    const hasPirate = islA.lands.some((col) =>
      col.some((c) => c.kind === LandKind.Pirate),
    );
    const hasIceFloe = islA.lands.some((col) =>
      col.some((c) => c.kind === LandKind.IceFloe),
    );
    expect(hasPirate).toBe(true);
    expect(hasIceFloe).toBe(false);

    // 派遣キュー (ghost + piratesend) がすべて消化されること
    const extB = islB as QhakoShipIslandExt;
    extB.ghost = 1;
    extB.piratesend = idA;
    const { ctx: ctxQueue } = makeTestCtx(hako, 2, (n) =>
      n === 1000 ? 999 : 0,
    );
    processQhakoShips(ctxQueue, islB, rpx, rpy);
    expect(extB.ghost).toBe(0);
    expect(extB.piratesend).toBe(0);
    const spawnedGhost = islB.lands.some((col) =>
      col.some((c) => c.kind === LandKind.GhostShip),
    );
    const spawnedOwnedPirate = islB.lands.some((col) =>
      col.some(
        (c) => c.kind === LandKind.Pirate && shipSpec(c.value).ownerId === idA,
      ),
    );
    expect(spawnedGhost).toBe(true);
    expect(spawnedOwnedPirate).toBe(true);

    // 領海離脱時: 海賊船は相手島へ即時配置せず piratesend キューへ積む
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    islA.lands[0][0] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(1, 3, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    // random: allIslands.length(2)->1(islB), dir(6)->4(dir=5: 左外周外)
    const { ctx: ctxLeave } = makeTestCtx(hako, 3, (n) => {
      if (n === 2) return 1;
      if (n === 6) return 4;
      return n > 0 ? n - 1 : 0;
    });
    processQhakoShips(ctxLeave, islA, rpx, rpy);
    expect(islA.lands[0][0].kind).toBe(LandKind.Sea);
    expect((islB as QhakoShipIslandExt).piratesend).toBe(idA);
    expect(
      islB.lands.some((col) => col.some((c) => c.kind === LandKind.Pirate)),
    ).toBe(false);
  });

  it("reserves ProbeShip submarine eruption (p==83) as punish 8 and executes via disaster phase with SSS protection, BF exclusion, School defense, and disasterCount++ (Perl hako-turn.cgi:10765-10770, 6443-6486)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "ProbeErupt");
    const isl = getIsland(hako, id);
    isl.turnsu = 100;
    isl.evil = 10;
    isl.disasterCount = 0;

    const setupProbeBoard = (withSchool: boolean) => {
      for (let x = 3; x <= 7; x++) {
        for (let y = 3; y <= 7; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
      const pLand = stepHex(5, 5, 3);
      const pStep1 = stepHex(5, 5, 2);
      const pStep2 = stepHex(pStep1.sx, pStep1.sy, 2);
      isl.lands[pLand.sx][pLand.sy] = { kind: LandKind.Town, value: 50 };
      isl.lands[pStep2.sx][pStep2.sy] = { kind: LandKind.Mountain, value: 0 };
      if (withSchool) {
        const pSchool = stepHex(5, 5, 4);
        isl.lands[pSchool.sx][pSchool.sy] = { kind: LandKind.School, value: 0 };
      }
      isl.lands[5][5] = {
        kind: LandKind.ProbeShip,
        value: encodeShipValue(0, 2, id),
        kind2: LandKind.Sea,
        value2: 0,
      };
      (isl as QhakoShipIslandExt).shipMoveM = 2;
      (isl as QhakoShipIslandExt).shipMoveMt = id;
      (isl as QhakoShipIslandExt).shipMoveMid = id;
      return pLand;
    };

    const { rpx, rpy } = makePoints();

    // 1) 通常時（学校なし）: runShipActionStep では制裁8予約のみ行い、Phase 6 で噴火＋disasterCount++
    const pLand1 = setupProbeBoard(false);
    const { ctx, events } = makeTestCtx(hako, 10, (n) => {
      if (n === 100) return 83;
      if (n === 1000) return 999;
      return 0;
    });
    processQhakoShips(ctx, isl, rpx, rpy);
    expect(isl.lands[5][5].kind).toBe(LandKind.Sea);
    expect(isl.lands[pLand1.sx][pLand1.sy].kind).toBe(LandKind.Town);
    expect(isl.disasterCount).toBe(0);
    expect(ctx.islandMemo[id].pendingPunish).toEqual({ kind: 8, x: 5, y: 5 });

    processIslandDisastersAndPrizes(ctx, isl, rpx, rpy, undefined, true);
    expect(isl.lands[5][5].kind).toBe(LandKind.Mountain);
    expect(isl.lands[pLand1.sx][pLand1.sy].kind).toBe(LandKind.Waste);
    expect(isl.disasterCount).toBe(1);
    expect(ctx.islandMemo[id].pendingPunish).toBeUndefined();
    expect(events.some((e) => e.kind === "disaster.eruptionStart")).toBe(true);
    expect(events.some((e) => e.kind === "disaster.eruptionDamage")).toBe(true);

    // 2) 周囲1hexに学校あり: 中心は山になり disasterCount++ されるが周囲町は荒地化されない
    const pLand2 = setupProbeBoard(true);
    const { ctx: ctx2 } = makeTestCtx(hako, 11, (n) => {
      if (n === 100) return 83;
      if (n === 1000) return 999;
      return 0;
    });
    processQhakoShips(ctx2, isl, rpx, rpy);
    expect(ctx2.islandMemo[id].pendingPunish).toEqual({ kind: 8, x: 5, y: 5 });
    processIslandDisastersAndPrizes(ctx2, isl, rpx, rpy, undefined, true);
    expect(isl.lands[5][5].kind).toBe(LandKind.Mountain);
    expect(isl.lands[pLand2.sx][pLand2.sy].kind).toBe(LandKind.Town);
    expect(isl.disasterCount).toBe(2);

    // 3) SSS 発動中: 予約された制裁8噴火は抑止され、地形も disasterCount も変化しない
    const pLand3 = setupProbeBoard(false);
    setSss2ActiveTurn(isl, 12);
    const { ctx: ctx3, events: events3 } = makeTestCtx(hako, 12, (n) => {
      if (n === 100) return 83;
      if (n === 1000) return 999;
      return 0;
    });
    processQhakoShips(ctx3, isl, rpx, rpy);
    expect(ctx3.islandMemo[id].pendingPunish).toEqual({ kind: 8, x: 5, y: 5 });
    processIslandDisastersAndPrizes(ctx3, isl, rpx, rpy, undefined, true);
    expect(isl.lands[5][5].kind).toBe(LandKind.Sea);
    expect(isl.lands[pLand3.sx][pLand3.sy].kind).toBe(LandKind.Town);
    expect(isl.disasterCount).toBe(2);
    expect(events3.some((e) => e.kind === "disaster.eruptionStart")).toBe(
      false,
    );

    // 4) Battle Field: 制裁8が予約されていても BF 除外により噴火せず disasterCount も増えない
    const pLand4 = setupProbeBoard(false);
    isl.isBattleField = true;
    const { ctx: ctx4, events: events4 } = makeTestCtx(hako, 13, (n) => {
      if (n === 100) return 83;
      if (n === 1000) return 999;
      return 0;
    });
    processQhakoShips(ctx4, isl, rpx, rpy);
    expect(ctx4.islandMemo[id].pendingPunish).toEqual({ kind: 8, x: 5, y: 5 });
    processIslandDisastersAndPrizes(ctx4, isl, rpx, rpy, undefined, true);
    expect(isl.lands[5][5].kind).toBe(LandKind.Sea);
    expect(isl.lands[pLand4.sx][pLand4.sy].kind).toBe(LandKind.Town);
    expect(isl.disasterCount).toBe(2);
    expect(events4.some((e) => e.kind === "disaster.eruptionStart")).toBe(
      false,
    );
  });

  it("blocks Warp to UN-protected (incl. evil==0) islands and enforces evil==0 UN kills for ships/monsters/KInora", async () => {
    applyRuleset("qhako", { unProtectionTurns: 20 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "WarpSrc");
    const idB = await mustCreateIsland(hako, "WarpDst");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    islA.turnsu = 100;
    islA.evil = 10;
    // 相手島は turnsu=100 だが evil=0（国連保護中）
    islB.turnsu = 100;
    islB.evil = 0;

    // islB に受信用 WarpR を配置
    for (let x = 2; x <= 6; x++) {
      for (let y = 2; y <= 6; y++) {
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    islB.lands[4][4] = { kind: LandKind.WarpR, value: 1 };
    const bAdjLand = stepHex(4, 4, 2);
    islB.lands[bAdjLand.sx][bAdjLand.sy] = { kind: LandKind.Plains, value: 0 };

    // islA で船と怪獣を Warp(dest=idB) へ移動させる -> evil==0 のためワープ拒否
    islA.lands[4][4] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(1, 1, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const shipWarpPt = stepHex(4, 4, 2);
    islA.lands[shipWarpPt.sx][shipWarpPt.sy] = {
      kind: LandKind.Warp,
      value: idB,
    };
    (islA as QhakoShipIslandExt).shipMoveM = 2;
    (islA as QhakoShipIslandExt).shipMoveMt = idA;
    (islA as QhakoShipIslandExt).shipMoveMid = idA;

    islA.lands[8][8] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    const monWarpPt = stepHex(8, 8, 2);
    islA.lands[monWarpPt.sx][monWarpPt.sy] = {
      kind: LandKind.Warp,
      value: idB,
    };
    (islA as typeof islA & { manipulate?: number }).manipulate = 2;

    const { rpx, rpy } = makePoints();
    const { ctx } = makeTestCtx(hako, 10, (n) => (n > 0 ? n - 1 : 0));
    processQhakoShips(ctx, islA, rpx, rpy);
    processQhakoMonsters(ctx, hako, islA, rpx, rpy);

    // islB に船も怪獣も転移していないこと
    expect(
      islB.lands.some((col) =>
        col.some(
          (c) => c.kind === LandKind.FishSShip || c.kind === LandKind.Monster,
        ),
      ),
    ).toBe(false);

    // evil==0 (turnsu=100 >= 20) でも国連保護成敗が海賊・幽霊船・怪獣・究想いのらに適用されること
    islB.lands[1][1] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 3, 0),
      kind2: LandKind.Sea,
      value2: 0,
    };
    islB.lands[1][2] = createGhostShipCell(LandKind.Sea, 0);
    expect(shipSpec(islB.lands[1][2].value).hp).toBe(1);
    islB.lands[7][7] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    spawnKInoraMultiHex(islB, 10, 10, 5, 10);

    processQhakoShips(ctx, islB, rpx, rpy);
    processQhakoMonsters(ctx, hako, islB, rpx, rpy);

    expect(islB.lands[1][1].kind).toBe(LandKind.Sea);
    expect(islB.lands[1][2].kind).toBe(LandKind.Sea);
    expect(islB.lands[7][7].kind).toBe(LandKind.Waste);
    expect(islB.lands[10][10].kind).not.toBe(LandKind.KInora);
  });

  it("handles priority monsters, full-heal regen, KInora missing-killer survival, BF 100T deterministic KInora, and no duplicate wild spawn", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "MonRules");
    const isl = getIsland(hako, id);
    isl.turnsu = 100;
    isl.evil = 10;
    isl.pop = 5000;
    isl.area = 100;

    for (let x = 2; x <= 10; x++) {
      for (let y = 2; y <= 10; y++) {
        isl.lands[x][y] = { kind: LandKind.Town, value: 50 };
      }
    }

    // 1) processQhakoMonsters では通常怪獣の自然出現を二重実行しない（random=0 でも出現しない）
    const { rpx, rpy } = makePoints();
    const { ctx: ctxNoDup } = makeTestCtx(hako, 10, () => 0);
    processQhakoMonsters(ctxNoDup, hako, isl, rpx, rpy);
    const spawnedWild = isl.lands.some((col) =>
      col.some((c) => c.kind === LandKind.Monster),
    );
    expect(spawnedWild).toBe(false);

    // 2) 回復いのら (kind=30, special=9, BHP=5) が HP=1 から全回復(5)すること + スペースいのら Meteo += 40
    isl.lands[4][4] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(30, 1),
    };
    isl.lands[6][6] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(20, 3),
    };
    isl.lands[11][6] = { kind: LandKind.Sea, value: 0 };
    (isl as typeof isl & { manipulate?: number }).manipulate = 2;
    const { ctx: ctxHeal } = makeTestCtx(hako, 11, (n) => (n > 0 ? n - 1 : 0));
    processQhakoMonsters(ctxHeal, hako, isl, rpx, rpy);
    const healedPt = stepHex(4, 4, 2);
    expect(isl.lands[healedPt.sx][healedPt.sy].kind).toBe(LandKind.Monster);
    expect(monsterSpec(isl.lands[healedPt.sx][healedPt.sy].value).hp).toBe(5);
    // スペースいのら (kind=20, special=7) は Perl hako-turn.cgi:10337-10341 準拠で $monsterMove=2 となり1歩のみ移動して Meteo += 40
    expect(getSpaceInoraMeteoBonus(isl)).toBe(40);

    // 3) 先移動怪獣 (special == 6) 用関数 processPriorityMonsters
    // monsterSpecial[13] = 6 (イダテン)
    settings.monsterSpecial[13] = 6;
    isl.lands[8][8] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(13, 3),
    };
    const { ctx: ctxPri } = makeTestCtx(hako, 12, () => 0);
    const movedPri = processPriorityMonsters(ctxPri, isl, rpx, rpy);
    expect(movedPri).toBeGreaterThanOrEqual(1);
    expect(isl.lands[8][8].kind).toBe(LandKind.Waste);

    // 4) 究想いのら: 撃破者(lastKInoraDamageId)不在時は死なず HP=1 で生存
    spawnKInoraMultiHex(isl, 5, 5, 5, 2);
    const p1 = stepHex(5, 5, 1);
    isl.lands[p1.sx][p1.sy].value = encodeBigMonsterValue(0, 5, 2, 1);
    const { ctx: ctxKinora } = makeTestCtx(hako, 13, () => 0);
    processQhakoMonsters(ctxKinora, hako, isl, rpx, rpy);
    let survivedCenterHp = 0;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        const c = isl.lands[x][y];
        if (c.kind === LandKind.KInora && bigMonsterSpec(c.value).pos === 0) {
          survivedCenterHp = bigMonsterSpec(c.value).hp;
        }
      }
    }
    expect(survivedCenterHp).toBe(1);

    // 5) BF究想いのら: 250T以降 100T周期(turn=300)で確定出現
    const bfRes = createBattleField(hako, "BFKinora");
    expect(bfRes.ok).toBe(true);
    if (bfRes.ok) {
      const bf = getIsland(hako, bfRes.id);
      const { ctx: ctxBf } = makeTestCtx(hako, 300, (n) => (n > 0 ? n - 1 : 0));
      processQhakoMonsters(ctxBf, hako, bf, rpx, rpy);
      const bfHasKinora = bf.lands.some((col) =>
        col.some((c) => c.kind === LandKind.KInora),
      );
      expect(bfHasKinora).toBe(true);
    }
  });
});

import {
  applyTournamentInitialPetMonster,
  createTournamentInitialPetMonster,
  executePetMonsterCommand,
  getTournamentGuardianMonsterOptions,
  MONSTER_BATTLE_CLS,
  MONSTER_BATTLE_SP,
  MONSTER_CUP_PRESENT_SLOT,
  MONSTER_CUP_PRIZE_KIND,
  type PetMonsterExt,
  processPetMonsterBattles,
} from "../../../src/core/turn/monsterBattle";

describe("Agent-04 (v2): Diff Group 2 - monsterBattle, Monster Cup & Monster Tournament", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("consumes turn for monsEgg/monsTrain/monsFeed and enforces esa check on monsTrain", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "PetTurnA");
    const isl = getIsland(hako, id);
    isl.money = 10000;
    const { ctx } = makeTestCtx(hako, 10, () => 0);

    // 1) 怪獣エッグ購入: ターン消費 (return 1)
    const rEgg = executePetMonsterCommand(
      ctx,
      isl,
      { kind: coms.coms.monsEgg.id, target: id, x: 0, y: 0, arg: 0 },
      1000,
    );
    expect(rEgg).toBe(1);
    expect(isl.petMonster).not.toBeNull();

    // 2) 模擬訓練: 餌なし (esa=0) なら中止 (return 0, 資金非消費)
    isl.esa = 0;
    const moneyBeforeNoEsa = isl.money;
    const rTrainNoEsa = executePetMonsterCommand(
      ctx,
      isl,
      { kind: coms.coms.monsTrain.id, target: id, x: 0, y: 0, arg: 0 },
      500,
    );
    expect(rTrainNoEsa).toBe(0);
    expect(isl.money).toBe(moneyBeforeNoEsa);

    // 3) 模擬訓練: 餌あり (esa=2) なら実行・餌消費・ターン消費 (return 1)
    isl.esa = 2;
    const rTrainWithEsa = executePetMonsterCommand(
      ctx,
      isl,
      { kind: coms.coms.monsTrain.id, target: id, x: 0, y: 0, arg: 0 },
      500,
    );
    expect(rTrainWithEsa).toBe(1);
    expect(isl.esa).toBe(0);
    expect(isl.money).toBe(moneyBeforeNoEsa - 500);
  });

  it("sets opponent targetId on monsEnsei, allows defender retreat, blocks monsSell in battle, and auto-returns when opponent vanishes", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "BtlA");
    const idB = await mustCreateIsland(hako, "BtlB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    islA.money = 10000;
    islB.money = 10000;

    const { ctx } = makeTestCtx(hako, 20, () => 0);
    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsEgg.id, target: idA, x: 0, y: 0, arg: 0 },
      1000,
    );
    executePetMonsterCommand(
      ctx,
      islB,
      { kind: coms.coms.monsEgg.id, target: idB, x: 0, y: 0, arg: 0 },
      1000,
    );

    // 1) A -> B へ遠征: A.away=true, A.targetId=idB, B.targetId=idA (B.away=false)
    const rEnsei = executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsEnsei.id, target: idB, x: 0, y: 0, arg: 0 },
      500,
    );
    expect(rEnsei).toBe(0);
    expect(islA.petMonster?.away).toBe(true);
    expect(islA.petMonster?.targetId).toBe(idB);
    expect(islB.petMonster?.away).toBe(false);
    expect(islB.petMonster?.targetId).toBe(idA);

    // 2) 遠征中(A)・防衛中(B)ともに売却は中止されること
    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsSell.id, target: idA, x: 0, y: 0, arg: 0 },
      0,
    );
    executePetMonsterCommand(
      ctx,
      islB,
      { kind: coms.coms.monsSell.id, target: idB, x: 0, y: 0, arg: 0 },
      0,
    );
    expect(islA.petMonster).not.toBeNull();
    expect(islB.petMonster).not.toBeNull();

    // 3) 防衛側(B)から撤退可能: B敗北・A勝利・両者帰還&HP全回復
    if (islA.petMonster && islB.petMonster) {
      islA.petMonster.hp = 5;
      islB.petMonster.hp = 5;
    }
    const rRetreat = executePetMonsterCommand(
      ctx,
      islB,
      { kind: coms.coms.monsTettai.id, target: idB, x: 0, y: 0, arg: 0 },
      0,
    );
    expect(rRetreat).toBe(0);
    expect(islA.petMonster?.away).toBe(false);
    expect(islA.petMonster?.targetId).toBeUndefined();
    expect(islA.petMonster?.wins).toBe(1);
    expect(islA.petMonster?.hp).toBe(islA.petMonster?.maxHp);
    expect(islB.petMonster?.targetId).toBeUndefined();
    expect((islB.petMonster as PetMonsterExt | null)?.loses).toBe(1);
    expect(islB.petMonster?.hp).toBe(islB.petMonster?.maxHp);

    // 4) 相手消滅時の自動帰還: AがBへ遠征後、Bが消滅 -> 戦闘処理でAが自動帰還&HP全回復
    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsEnsei.id, target: idB, x: 0, y: 0, arg: 0 },
      500,
    );
    if (islA.petMonster) {
      islA.petMonster.hp = 3;
    }
    hako.islands = hako.islands.filter((i) => i.id !== idB);
    processPetMonsterBattles(ctx, hako, () => 0);
    expect(islA.petMonster?.away).toBe(false);
    expect(islA.petMonster?.targetId).toBeUndefined();
    expect(islA.petMonster?.hp).toBe(islA.petMonster?.maxHp);
  });

  it("requires 3+ wins for Monster Cup (awards presents[10] monument) and grants 500 refugees on Monster Tournament win", async () => {
    applyRuleset("qhako", { gameMode: "tournament_monster" });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "CupTourA");
    const idB = await mustCreateIsland(hako, "CupTourB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    // 1) TOURNAMENTMONS 選択肢と初期育成怪獣生成ヘルパー (hako-make.cgi:154-158)
    const options = getTournamentGuardianMonsterOptions();
    expect(options.length).toBeGreaterThan(10);
    expect(options[0].id).toBe(1);

    const preview = createTournamentInitialPetMonster("Test", 7);
    expect(preview.kind).toBe(7);
    expect(preview.hp).toBe(24);
    expect(preview.maxHp).toBe(24);
    expect(preview.atk).toBe(8);
    expect(preview.def).toBe(0);
    expect(preview.spd).toBe(0);
    expect(preview.skl).toBe(4);

    expect(applyTournamentInitialPetMonster(islA, 10)).toBe(true);
    expect(applyTournamentInitialPetMonster(islB, 1)).toBe(true);
    expect(islA.esa).toBe(1);
    expect(islA.petMonster?.kind).toBe(10);

    // 2) 怪獣トーナメント勝利時の難民500人ボーナス
    for (let x = 2; x <= 6; x++) {
      for (let y = 2; y <= 6; y++) {
        islA.lands[x][y] = { kind: LandKind.Town, value: 10 };
      }
    }
    const townPopBefore = islA.lands
      .flat()
      .reduce((acc, c) => (c.kind === LandKind.Town ? acc + c.value : acc), 0);
    if (islA.petMonster && islB.petMonster) {
      islA.petMonster.atk = 25;
      islA.petMonster.spd = 10;
      islB.petMonster.spd = 1;
      islA.petMonster.away = true;
      islA.petMonster.targetId = idB;
      islB.petMonster.hp = 1;
      islB.petMonster.targetId = idA;
    }
    const { ctx: ctxWin, events } = makeTestCtx(hako, 99, (n) =>
      n > 0 ? n - 1 : 0,
    );
    processPetMonsterBattles(ctxWin, hako, (n) => (n > 0 ? n - 1 : 0));
    const townPopAfter = islA.lands
      .flat()
      .reduce((acc, c) => (c.kind === LandKind.Town ? acc + c.value : acc), 0);
    expect(townPopAfter).toBe(townPopBefore + 500);
    expect(events.some((e) => e.kind === "missile.refugees")).toBe(true);

    // 3) 怪獣杯 (turn=100): 2勝では表彰されない、3勝以上で怪獣記念碑 (presents[10]++) のみ授与
    const petA = islA.petMonster as PetMonsterExt;
    petA.winh = 2;
    const moneyBeforeCup = islA.money;
    const rankBeforeCup = islA.rankPoint;
    const { ctx: ctxCup2 } = makeTestCtx(hako, 100, () => 0);
    processPetMonsterBattles(ctxCup2, hako, () => 0);
    expect(islA.presents[MONSTER_CUP_PRESENT_SLOT]).toBe(0);
    expect(petA.winh).toBe(0);

    petA.winh = 3;
    const { ctx: ctxCup3 } = makeTestCtx(hako, 200, () => 0);
    processPetMonsterBattles(ctxCup3, hako, () => 0);
    expect(islA.presents[MONSTER_CUP_PRESENT_SLOT]).toBe(1);
    expect(islA.money).toBe(moneyBeforeCup);
    expect(islA.rankPoint).toBe(rankBeforeCup);
    expect(petA.winh).toBe(0);
  });

  it("moves priority monsters (special 6/7) before commands in turnMain and matches Perl smons/break parity", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "PriorityMonsIsl");
    const isl = getIsland(hako, id);
    isl.turnsu = 100;
    isl.evil = 100;
    isl.money = 5000;
    isl.food = 5000;

    // 盤面をすべて平地にし、中心(6,6)にイダテン(kind=13, special=6)を配置
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    // 人口維持用の町を端へ配置（死滅防止）
    isl.lands[0][0] = { kind: LandKind.Town, value: 50 };
    isl.lands[6][6] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(13, 3),
    };
    // (6,6) に対して整地コマンドを予約：先移動がコマンドより前に実行されれば
    // (6,6) は荒地になり、続く整地コマンドが成功して平地に戻る
    isl.commands[0] = {
      kind: coms.coms.prepare.id,
      target: id,
      x: 6,
      y: 6,
      arg: 0,
    };

    // 災害・新規怪獣出現を抑制しつつ、怪獣移動方向は常に1(dir=1)になるランダム関数
    const detRand = (n: number) => (n === 6 ? 0 : n > 0 ? n - 1 : 0);
    turnMain(hako, { random: detRand });

    const movedPt = stepHex(6, 6, 1);
    // 先移動後の跡地(6,6)がコマンドフェイズの整地で平地化されている
    expect(isl.lands[6][6].kind).toBe(LandKind.Plains);
    // イダテンは先移動で1歩だけ移動し、同ターンの通常怪獣フェイズでは二重移動しない
    expect(isl.lands[movedPt.sx][movedPt.sy].kind).toBe(LandKind.Monster);
    expect(monsterSpec(isl.lands[movedPt.sx][movedPt.sy].value).kind).toBe(13);

    // Perl smons > 0 / special==6 打ち切り / special==7 複数移動パリティ検証
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    // (a) 先移動怪獣がいない場合 (smons == 0): 通常怪獣(kind=1)は動かず 0 を返す
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    isl.lands[4][4] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    const { ctx: ctxNone } = makeTestCtx(hako, 20, () => 0);
    expect(processPriorityMonsters(ctxNone, isl, rpx, rpy)).toBe(0);
    expect(isl.lands[4][4].kind).toBe(LandKind.Monster);

    // (b) special == 6 (イダテン) が2体いる場合: 1体移動した時点で打ち切り (Perl `last if ($special == 6)`)
    isl.lands[4][4] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(13, 3),
    };
    isl.lands[10][10] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(13, 3),
    };
    const { ctx: ctxSp6 } = makeTestCtx(hako, 21, () => 0);
    expect(processPriorityMonsters(ctxSp6, isl, rpx, rpy)).toBe(1);
    expect(isl.lands[4][4].kind).toBe(LandKind.Waste);
    // 2体目は打ち切りにより元の座標に残る
    expect(isl.lands[10][10].kind).toBe(LandKind.Monster);

    // (c) special == 7 (ラピットいのら): 打ち切られず複数体移動し、
    // 走査順で移動先が後続にある場合は追加歩数も移動可能
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    isl.lands[3][3] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(14, 3),
    };
    isl.lands[10][10] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(14, 3),
    };
    // dir = 4 (右下: x/y増加方向) を選べば rpx/rpy の後続走査で再訪問される
    const { ctx: ctxSp7 } = makeTestCtx(hako, 22, (n) => (n === 6 ? 3 : 0));
    const sp7Moves = processPriorityMonsters(ctxSp7, isl, rpx, rpy);
    expect(sp7Moves).toBeGreaterThanOrEqual(3);
    expect(isl.lands[3][3].kind).toBe(LandKind.Waste);
    expect(isl.lands[10][10].kind).toBe(LandKind.Waste);

    // (d) Perl hako-turn.cgi:727-742 準拠: 国連保護中 (evil === 0) でも先移動怪獣 (special == 6, 7) はスキップされず移動する
    isl.evil = 0;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    isl.lands[4][4] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(13, 3),
    };
    const { ctx: ctxUnSp6 } = makeTestCtx(hako, 23, () => 0);
    expect(processPriorityMonsters(ctxUnSp6, isl, rpx, rpy)).toBe(1);
    expect(isl.lands[4][4].kind).toBe(LandKind.Waste);

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(14, 3),
    };
    const { ctx: ctxUnSp7 } = makeTestCtx(hako, 24, () => 0);
    expect(
      processPriorityMonsters(ctxUnSp7, isl, rpx, rpy),
    ).toBeGreaterThanOrEqual(1);
    expect(isl.lands[5][5].kind).toBe(LandKind.Waste);
  });

  it("matches Perl $shipMove sp=0/1/2 stepping semantics and unclamped ship food upkeep", async () => {
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "ShipSpeedIsl", "pw");
    const isl = getIsland(hako, id);
    if (!isl) return;
    isl.evil = 100;

    // 全面海にして東方向 (dir=2: x+1) に連続移動可能な環境を作る
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    const { rpx, rpy } = makePoints();

    // 1) sp=0 (FishSShip): 移動先 (3,4) が後続走査されても 1歩で終了 (shipMove=2)
    isl.lands[2][4] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(1, 1, id),
    };
    // 2) sp=1 (ProbeShip, foodCost=100): (2,6)->(3,6)->(4,6) と最大2歩で停止し、維持食料は初回のみ減算され負値になり得る
    isl.lands[2][6] = {
      kind: LandKind.ProbeShip,
      value: encodeShipValue(1, 2, id),
    };
    // 3) sp=2 (GhostShip): (2,8)->(3,8)->(4,8)->... と後続走査で再踏破される限り3歩以上連続移動
    isl.lands[2][8] = {
      kind: LandKind.GhostShip,
      value: encodeShipValue(1, 1, 0),
    };
    isl.food = 30;

    // random(6) === 1 => dir = 2 (東: x+1), 探査船の特殊イベント回避のため他ロールは最大値寄り
    const { ctx } = makeTestCtx(hako, 30, (n) =>
      n === 6 ? 1 : n > 0 ? n - 1 : 0,
    );
    processQhakoShips(ctx, isl, rpx, rpy);

    // sp=0: 1歩のみ (2,4)->(3,4)
    expect(isl.lands[3][4].kind).toBe(LandKind.FishSShip);
    expect(isl.lands[4][4].kind).toBe(LandKind.Sea);

    // sp=1: 最大2歩 (2,6)->(3,6)->(4,6) で停止
    expect(isl.lands[4][6].kind).toBe(LandKind.ProbeShip);
    expect(isl.lands[5][6].kind).toBe(LandKind.Sea);

    // 維持食料: 30 + 30(FishSShip収入) - 100(ProbeShip初回維持食料) = -40（0クランプされず、2歩目で二重減算されない）
    expect(isl.food).toBe(-40);

    // sp=2: 3歩以上移動 (x >= 5 へ到達)
    expect(isl.lands[2][8].kind).toBe(LandKind.Sea);
    expect(isl.lands[3][8].kind).toBe(LandKind.Sea);
    expect(isl.lands[4][8].kind).toBe(LandKind.Sea);
    let ghostX = -1;
    for (let x = 5; x < settings.islandSize; x++) {
      if (isl.lands[x][8].kind === LandKind.GhostShip) {
        ghostX = x;
        break;
      }
    }
    expect(ghostX).toBeGreaterThanOrEqual(5);

    // sp=1 で移動先が後続走査に含まれない場合は1歩のみ
    const revRpx = [...rpx].reverse();
    const revRpy = [...rpy].reverse();
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    isl.lands[2][6] = {
      kind: LandKind.ProbeShip,
      value: encodeShipValue(1, 2, id),
    };
    const { ctx: ctxRev } = makeTestCtx(hako, 31, (n) =>
      n === 6 ? 1 : n > 0 ? n - 1 : 0,
    );
    processQhakoShips(ctxRev, isl, revRpx, revRpy);
    expect(isl.lands[3][6].kind).toBe(LandKind.ProbeShip);
    expect(isl.lands[4][6].kind).toBe(LandKind.Sea);
  });

  it("matches Perl $monsterMove special=0/1/2/7 semantics and allows trampling Hugecity", async () => {
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "MonSpeedIsl", "pw");
    const isl = getIsland(hako, id);
    if (!isl) return;
    isl.evil = 100;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    // (3,2) に超巨大都市を配置し、通常怪獣が踏み荒らせることを確認
    isl.lands[3][2] = { kind: LandKind.Hugecity, value: 0 };

    // kind=1 (special=0, いのら): (2,2)->(3,2) の1歩のみ（Hugecity を踏破して停止）
    isl.lands[2][2] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    // kind=4 (special=1, 高速): (2,4)->(3,4)->(4,4) の最大2歩で停止
    isl.lands[2][4] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(4, 3),
    };
    // kind=5 (special=2, 超高速): (2,6)->(3,6)->(4,6)->... 3歩以上移動
    isl.lands[2][6] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(5, 3),
    };
    // kind=14 (special=7, ラピットいのら) + manipulate=2: Perl L5418-5426 準拠で monsterMove=2 となり1歩で停止
    isl.lands[2][8] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(14, 3),
    };

    const { rpx, rpy } = makePoints();
    (isl as typeof isl & { manipulate?: number }).manipulate = 2; // 東 (x+1)
    const { ctx } = makeTestCtx(hako, 40, (n) => (n > 0 ? n - 1 : 0));
    processQhakoMonsters(ctx, hako, isl, rpx, rpy);

    // special=0: Hugecity (3,2) を踏み荒らし、1歩で停止
    expect(isl.lands[2][2].kind).toBe(LandKind.Waste);
    expect(isl.lands[3][2].kind).toBe(LandKind.Monster);
    expect(isl.lands[4][2].kind).toBe(LandKind.Plains);

    // special=1: 最大2歩 (2,4)->(3,4)->(4,4) で停止
    expect(isl.lands[2][4].kind).toBe(LandKind.Waste);
    expect(isl.lands[3][4].kind).toBe(LandKind.Waste);
    expect(isl.lands[4][4].kind).toBe(LandKind.Monster);
    expect(isl.lands[5][4].kind).toBe(LandKind.Plains);

    // special=2: 3歩以上移動して東端まで到達
    expect(isl.lands[2][6].kind).toBe(LandKind.Waste);
    expect(isl.lands[3][6].kind).toBe(LandKind.Waste);
    expect(isl.lands[4][6].kind).toBe(LandKind.Waste);
    expect(isl.lands[settings.islandSize - 1][6].kind).toBe(LandKind.Monster);

    // special=7: Perl L5418-5426 準拠で monsterMove=2 となり1歩 (2,8)->(3,8) で停止
    expect(isl.lands[2][8].kind).toBe(LandKind.Waste);
    expect(isl.lands[3][8].kind).toBe(LandKind.Monster);
    expect(isl.lands[4][8].kind).toBe(LandKind.Plains);

    // special=1 で後続走査に移動先が含まれない場合は1歩のみ
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    isl.lands[2][4] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(4, 3),
    };
    const revRpx = [...rpx].reverse();
    const revRpy = [...rpy].reverse();
    (isl as typeof isl & { manipulate?: number }).manipulate = 2; // 東 (x+1)
    const { ctx: ctxRev } = makeTestCtx(hako, 41, (n) => (n > 0 ? n - 1 : 0));
    processQhakoMonsters(ctxRev, hako, isl, revRpx, revRpy);
    expect(isl.lands[3][4].kind).toBe(LandKind.Monster);
    expect(isl.lands[4][4].kind).toBe(LandKind.Plains);
  });

  it("does not run non-Perl Teruteru weather rewrite or Jibakurei pre-move self-destruct in processQhakoMonsters (Perl hako-turn.cgi:5384-5426)", async () => {
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "NonPerlMonIsl", "pw");
    const isl = getIsland(hako, id);
    if (!isl) return;
    isl.evil = 100;
    isl.weather = 3335;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }

    // てるてるいのら (kind=28) と 逆さてるてる (kind=29)
    isl.lands[2][2] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(28, 3),
    };
    isl.lands[2][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(29, 3),
    };

    // ジバクレイ (kind=15) HP=1 (瀕死) かつ周囲に町を配置し random=0 でも移動前自爆しないことを確認
    isl.lands[6][6] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(15, 1),
    };
    isl.lands[6][5] = { kind: LandKind.Town, value: 50 };
    isl.lands[5][6] = { kind: LandKind.Town, value: 50 };

    const { rpx, rpy } = makePoints();
    (isl as typeof isl & { manipulate?: number }).manipulate = 2; // 東 (x+1)
    const { ctx, events } = makeTestCtx(hako, 50, () => 0);
    processQhakoMonsters(ctx, hako, isl, rpx, rpy);

    // てるてる/逆さてるてるによる weather 直接書き換えは発生しない
    expect(isl.weather).toBe(3335);

    // ジバクレイは自爆 (wideDamage) せず通常移動し、周囲の町は壊滅しない
    expect(isl.lands[6][5].kind).toBe(LandKind.Town);
    expect(isl.lands[5][6].kind).toBe(LandKind.Town);
    const hasWideDamage = events.some((e) => e.kind.startsWith("wideDamage."));
    expect(hasWideDamage).toBe(false);
    // ジバクレイは special=2 なので東端まで移動して生存している
    expect(isl.lands[settings.islandSize - 1][6].kind).toBe(LandKind.Monster);
    expect(monsterSpec(isl.lands[settings.islandSize - 1][6].value).kind).toBe(
      15,
    );
  });

  it("emits every-turn monsterHeal log for special==9, unMonsterKill log for UN-cleared KInora, and epicenter point on earthquakeStart (Perl hako-turn.cgi:5408-5412, 5429-5433, 5835)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 20 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "LogParityIsl", "pw");
    const isl = getIsland(hako, id);
    isl.turnsu = 100;
    isl.evil = 100;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }

    // 1) 回復いのら (kind=30, special=9, BHP=5): HP減少時も満タン時も毎ターン monsterHeal ログを出力
    isl.lands[3][3] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(30, 2),
    };
    const { rpx, rpy } = makePoints();
    (isl as typeof isl & { manipulate?: number }).manipulate = 2;
    const { ctx: ctxHeal1, events: evHeal1 } = makeTestCtx(hako, 30, () => 0);
    processQhakoMonsters(ctxHeal1, hako, isl, rpx, rpy);
    expect(
      evHeal1.some(
        (e) =>
          e.kind === "qhako.event" &&
          e.eventKey === "monsterHeal" &&
          Array.isArray(e.point) &&
          e.point[0] === 3 &&
          e.point[1] === 3,
      ),
    ).toBe(true);
    const movedPt = stepHex(3, 3, 2);
    expect(monsterSpec(isl.lands[movedPt.sx][movedPt.sy].value).hp).toBe(5);

    // 満タン (HP=5) の次ターンでも毎ターン回復ログを出力する (Perl L5408-5412)
    (isl as typeof isl & { manipulate?: number }).manipulate = 2;
    const { ctx: ctxHeal2, events: evHeal2 } = makeTestCtx(hako, 31, () => 0);
    processQhakoMonsters(ctxHeal2, hako, isl, rpx, rpy);
    expect(
      evHeal2.some(
        (e) =>
          e.kind === "qhako.event" &&
          e.eventKey === "monsterHeal" &&
          Array.isArray(e.point) &&
          e.point[0] === movedPt.sx &&
          e.point[1] === movedPt.sy,
      ),
    ).toBe(true);

    // 2) 究想いのらが国連保護 (evil == 0) で成敗された際に unMonsterKill ログを出力 (Perl L5429-5433)
    isl.evil = 0;
    spawnKInoraMultiHex(isl, 9, 9, 5, 30);
    const { ctx: ctxUn, events: evUn } = makeTestCtx(hako, 32, () => 0);
    processQhakoMonsters(ctxUn, hako, isl, rpx, rpy);
    expect(isl.lands[9][9].kind).not.toBe(LandKind.KInora);
    expect(
      evUn.some(
        (e) =>
          e.kind === "qhako.event" &&
          e.eventKey === "unMonsterKill" &&
          Array.isArray(e.point) &&
          e.point[0] === 9 &&
          e.point[1] === 9,
      ),
    ).toBe(true);

    // 3) 地震発生時に disaster.earthquakeStart へ震源座標 point が付与される (Perl L5835)
    isl.evil = 100;
    const { ctx: ctxEq, events: evEq } = makeTestCtx(hako, 33, () => 0);
    processIslandDisastersAndPrizes(
      ctxEq,
      isl,
      rpx,
      rpy,
      { kind: 1, x: 5, y: 6 },
      true,
    );
    const eqStart = evEq.find((e) => e.kind === "disaster.earthquakeStart");
    expect(eqStart).toBeDefined();
    expect(eqStart?.point).toEqual([5, 6]);
  });

  it("runs auto monster missile (order & 16) inside doCommand loop: fires after SpecialSPP(200), allows post-missile domestic builds, and defers blocked commands", async () => {
    applyRuleset("qhako", {
      disEarthquake: 0,
      disTsunami: 0,
      disMonster: 0,
      disFalldown: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      unProtectionTurns: 0,
      attackRestrictTurn: 0,
    });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "AutoMgmIsl");
    const isl = getIsland(hako, id);
    isl.turnsu = 100;
    isl.evil = 100;
    isl.money = 20000;
    isl.food = 10000;
    isl.weapon = 500;
    isl.weather = 1114;
    isl.orderFlags = 16; // ORDER_FLAG_AUTO_MONSTER_MISSILE

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    isl.lands[0][0] = { kind: LandKind.Town, value: 100 };
    isl.lands[2][2] = { kind: LandKind.Base, value: 200 };
    isl.lands[6][6] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 5),
    };

    const safeRand = (n: number) => (n > 0 ? n - 1 : 0);

    // 1. ミサイル後同時実行不可コマンド(ミサイル基地)が先頭:
    //    強制怪獣誘導弾が1回発射され、基地建設は消費されず次ターンへ持ち越される
    isl.commands[0] = {
      kind: coms.coms.base.id,
      target: id,
      x: 4,
      y: 4,
      arg: 0,
    };
    const missileABeforeBase = isl.missileA;
    turnMain(hako, { random: safeRand });
    expect(isl.missileA).toBe(missileABeforeBase + 1);
    expect(isl.commands[0].kind).toBe(coms.coms.base.id);
    expect(isl.lands[4][4].kind).toBe(LandKind.Plains);

    // 2. ミサイル後同時実行可能コマンド(農場建設)が先頭:
    //    強制怪獣誘導弾が1回発射された後もループが継続し、同ターン内に農場建設が実行される
    isl.lands[6][6] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 5),
    };
    isl.commands[0] = {
      kind: coms.coms.farm.id,
      target: id,
      x: 4,
      y: 4,
      arg: 1,
    };
    isl.weather = 1114;
    const missileABeforeFarm = isl.missileA;
    turnMain(hako, { random: safeRand });
    expect(isl.missileA).toBe(missileABeforeFarm + 1);
    expect(isl.lands[4][4].kind).toBe(LandKind.Farm);
    expect(isl.commands[0].kind).toBe(coms.coms.donothing.id);

    // 3. 先頭が SpecialSPP(200) で後続に農場建設がある場合:
    //    先に SpecialSPP(200) がターン非消費で消化され、次反復で強制怪獣誘導弾が発射され、
    //    さらに後続の農場建設も同一ターン内に実行される (Perl hako-turn.cgi:844-853)
    isl.lands[4][5] = { kind: LandKind.Plains, value: 0 };
    isl.lands[6][6] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 5),
    };
    isl.commands[0] = {
      kind: 200,
      target: id,
      x: 6,
      y: 6,
      arg: 1,
    };
    isl.commands[1] = {
      kind: coms.coms.farm.id,
      target: id,
      x: 4,
      y: 5,
      arg: 1,
    };
    isl.weather = 1114;
    const missileABeforeSpp = isl.missileA;
    turnMain(hako, { random: safeRand });
    expect(isl.missileA).toBe(missileABeforeSpp + 1);
    expect(isl.lands[4][5].kind).toBe(LandKind.Farm);
    expect(isl.commands[0].kind).toBe(coms.coms.donothing.id);

    // 4. 先頭が SpecialSPP(200) で後続に同時実行不可コマンド(基地建設)がある場合:
    //    SpecialSPP(200) 消化後に強制怪獣誘導弾が発射され、基地建設は次ターンへ持ち越される
    isl.lands[4][6] = { kind: LandKind.Plains, value: 0 };
    isl.lands[6][6] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 5),
    };
    isl.commands[0] = {
      kind: 200,
      target: id,
      x: 6,
      y: 6,
      arg: 1,
    };
    isl.commands[1] = {
      kind: coms.coms.base.id,
      target: id,
      x: 4,
      y: 6,
      arg: 0,
    };
    isl.weather = 1114;
    const missileABeforeSppBase = isl.missileA;
    turnMain(hako, { random: safeRand });
    expect(isl.missileA).toBe(missileABeforeSppBase + 1);
    expect(isl.lands[4][6].kind).toBe(LandKind.Plains);
    expect(isl.commands[0].kind).toBe(coms.coms.base.id);

    // 5. 基地がない場合は強制怪獣誘導弾が不発となり、通常コマンド(基地建設)がそのまま実行される
    isl.weather = 1114;
    isl.lands[2][2] = { kind: LandKind.Plains, value: 0 };
    isl.lands[4][6] = { kind: LandKind.Plains, value: 0 };
    isl.lands[6][6] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 5),
    };
    isl.commands[0] = {
      kind: coms.coms.base.id,
      target: id,
      x: 4,
      y: 6,
      arg: 0,
    };
    turnMain(hako, { random: safeRand });
    expect(isl.lands[4][6].kind).toBe(LandKind.Base);
  });

  it("resets colonyDrop delayed arg=0, uses settings.colonyDelayTurns, sets Crime=1 on SSS2 delayed activation, and fixes recon Deathtrap/Haribote parity", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0, colonyDelayTurns: 3 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ColonyA");
    const idB = await mustCreateIsland(hako, "ColonyB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    islA.money = 50000;
    islA.weapon = 500;
    islA.turnsu = 100;
    islA.evil = 100;
    islA.prize = formatPrize({ ...parsePrize(islA.prize), flags: 512 }); // 宇宙賞保有
    islB.money = 50000;
    islB.turnsu = 100;
    islB.evil = 100;
    islA.food = 50000;
    islB.food = 50000;
    islA.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islB.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islB.weather = 1111; // 晴れ

    const safeRand = (n: number) => (n > 0 ? n - 1 : 0);

    // 1) コロニー落し遅延登録: arg が非0 (1,2以外の例: 3) でも arg=0 にリセットされ、executeTurn = turn + settings.colonyDelayTurns
    islA.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 3,
    };
    // 同時に B島で SSS2 (arg=2, target=idB) を予約
    islB.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 2,
    };
    turnMain(hako, { random: safeRand });

    const colonyDelayed = hako.delayedCommands.find(
      (d) => d.islandId === idA && d.target === idB,
    );
    expect(colonyDelayed).toBeDefined();
    expect(colonyDelayed?.arg).toBe(0);
    expect(colonyDelayed?.executeTurn).toBe(hako.islandTurn + 3);

    // 2) 次ターンで SSS2 遅延発動時に Crime = 1 が設定される
    turnMain(hako, { random: safeRand });
    expect(isSss2ActiveTurn(islB, hako.islandTurn)).toBe(true);
    expect((islB as typeof islB & { Crime?: number }).Crime).toBe(1);

    // 3) 偵察 (recon): Deathtrap は看破対象外 (traps===0)、Haribote は value===0 (防衛施設) と value>0 (ハリボテいのら) を区別報告
    islA.money = 50000;
    islB.lands[4][4] = { kind: LandKind.Deathtrap, value: 3 };
    islB.lands[5][5] = { kind: LandKind.Haribote, value: 0 };
    islB.lands[5][6] = { kind: LandKind.Haribote, value: 1 };
    islA.commands[0] = {
      kind: coms.coms.recon.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 0,
    };
    turnMain(hako, { random: safeRand });

    const secretLogs = hako.logData.getIslandLogs(idA, true, hako.islandTurn);
    const parsedEvents = secretLogs
      .filter((e) => e.secret)
      .map((e) => parseLogEvent(e.log));

    const reconSummary = parsedEvents.find((ev) => ev?.kind === "qhako.recon");
    expect(reconSummary?.kind === "qhako.recon" && reconSummary.traps).toBe(0);

    expect(
      parsedEvents.some(
        (ev) =>
          ev?.kind === "qhako.event" &&
          ev.eventKey === "reconHaribote" &&
          ev.point?.[0] === 5 &&
          ev.point?.[1] === 5,
      ),
    ).toBe(true);
    expect(
      parsedEvents.some(
        (ev) =>
          ev?.kind === "qhako.event" &&
          ev.eventKey === "reconHariboteInora" &&
          ev.point?.[0] === 5 &&
          ev.point?.[1] === 6 &&
          ev.amount === 1,
      ),
    ).toBe(true);
    expect(
      parsedEvents.some(
        (ev) =>
          ev?.kind === "qhako.event" &&
          ev.point?.[0] === 4 &&
          ev.point?.[1] === 4,
      ),
    ).toBe(false);
  });

  it("localizes clearKInoraMultiHex to 7 hexes, fixes KInora fly off-by-one (limit===0), logs/ranks kills, and protects ProbeShip undersea facilities + logs", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "KinoraA");
    const idB = await mustCreateIsland(hako, "KinoraB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    islA.turnsu = 100;
    islA.evil = 100;
    islB.turnsu = 100;
    islB.evil = 100;

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    // 1) clearKInoraMultiHex(island, cx, cy) は指定7ヘクスのみ消去し別個体を巻き込まない
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    spawnKInoraMultiHex(islA, 3, 3, 5, 20);
    spawnKInoraMultiHex(islA, 10, 10, 5, 20);
    clearKInoraMultiHex(islA, 3, 3);
    expect(islA.lands[3][3].kind).toBe(LandKind.Sea);
    expect(islA.lands[10][10].kind).toBe(LandKind.KInora);

    // 2) limit===1 では他島へ飛ばず島内ジャンプ + limit-- (=0) + kinoraJump ログ
    clearKInoraMultiHex(islA);
    spawnKInoraMultiHex(islA, 4, 4, 1, 20);
    const { ctx: ctxJump, events: evJump } = makeTestCtx(hako, 10, (n) =>
      n === settings.islandSize ? 8 : 0,
    );
    processQhakoMonsters(ctxJump, hako, islA, rpx, rpy);
    expect(islA.lands[8][8].kind).toBe(LandKind.KInora);
    expect(bigMonsterSpec(islA.lands[8][8].value).limit).toBe(0);
    expect(
      islB.lands.some((col) => col.some((c) => c.kind === LandKind.KInora)),
    ).toBe(false);
    expect(
      evJump.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "kinoraJump",
      ),
    ).toBe(true);

    // 3) limit===0 で他島(islB)へ飛来し limit=5、kinoraFly + kinoraArrive ログが出力される
    const { ctx: ctxFly, events: evFly } = makeTestCtx(hako, 11, (n) =>
      n === settings.islandSize ? 6 : n === hako.islands.length ? 1 : 0,
    );
    processQhakoMonsters(ctxFly, hako, islA, rpx, rpy);
    expect(islB.lands[6][6].kind).toBe(LandKind.KInora);
    expect(bigMonsterSpec(islB.lands[6][6].value).limit).toBe(5);
    expect(
      evFly.some((e) => e.kind === "qhako.event" && e.eventKey === "kinoraFly"),
    ).toBe(true);
    expect(
      evFly.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "kinoraArrive",
      ),
    ).toBe(true);

    // 4) 究想いのら撃破時に kinoraDefeated ログ出力 + monsterKills[killerId][36] 加算
    clearKInoraMultiHex(islB);
    spawnKInoraMultiHex(islB, 5, 5, 5, 2);
    const outerPt = stepHex(5, 5, 1);
    islB.lands[outerPt.sx][outerPt.sy].value = encodeBigMonsterValue(
      0,
      5,
      0,
      1,
    );
    (islB as typeof islB & { lastKInoraDamageId?: number }).lastKInoraDamageId =
      idA;
    const { ctx: ctxKill, events: evKill } = makeTestCtx(hako, 12, () => 0);
    processQhakoMonsters(ctxKill, hako, islB, rpx, rpy);
    expect(islB.lands[5][5].kind).toBe(LandKind.Sea);
    expect(hako.community.rankings.monsterKillDetails?.[idA]?.ext[36]).toBe(1);
    expect(hako.community.rankings.monsterKills[idA]).toBe(15);
    expect(
      evKill.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "kinoraDefeated",
      ),
    ).toBe(true);

    // 5) 海底探査船 (ProbeShip): 油田発見ログ、海底都市/農場保護、シーいのら(81)/シーゴースト(82)出現ログ
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    // 5a) 通常海で p < 3 -> 油田発見 + probeOilFound ログ
    islA.lands[5][5] = {
      kind: LandKind.ProbeShip,
      value: encodeShipValue(0, 2, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const { ctx: ctxOil, events: evOil } = makeTestCtx(hako, 20, (n) =>
      n === 100 ? 1 : 0,
    );
    processQhakoShips(ctxOil, islA, rpx, rpy);
    expect(islA.lands[5][5].kind).toBe(LandKind.Oil);
    expect(
      evOil.some(
        (e) => e.kind === "qhako.shipEvent" && e.eventKey === "probeOilFound",
      ),
    ).toBe(true);

    // 5b) 海底都市 (kind2=Town) 上で p < 3 -> 上書き保護（油田化されない）
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    islA.lands[5][5] = {
      kind: LandKind.ProbeShip,
      value: encodeShipValue(0, 2, idA),
      kind2: LandKind.Town,
      value2: 30,
    };
    const { ctx: ctxProt, events: evProt } = makeTestCtx(hako, 21, (n) =>
      n === 100 ? 1 : 0,
    );
    processQhakoShips(ctxProt, islA, rpx, rpy);
    expect(islA.lands[5][5]).toEqual({
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 30,
    });
    expect(
      evProt.some(
        (e) => e.kind === "qhako.shipEvent" && e.eventKey === "probeOilFound",
      ),
    ).toBe(false);

    // 5c) p === 81 -> シーいのら出現 + disaster.monsterCome ログ
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    islA.lands[5][5] = {
      kind: LandKind.ProbeShip,
      value: encodeShipValue(0, 2, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const { ctx: ctxM81, events: evM81 } = makeTestCtx(hako, 22, (n) =>
      n === 100 ? 81 : 0,
    );
    processQhakoShips(ctxM81, islA, rpx, rpy);
    expect(islA.lands[5][5].kind).toBe(LandKind.Monster);
    expect(monsterSpec(islA.lands[5][5].value).kind).toBe(9);
    expect(evM81.some((e) => e.kind === "disaster.monsterAppear")).toBe(true);
  });
});

describe("UN protection logUNMiss (unProtected) & resource aid parity", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("emits unProtected log and blocks monument, smonument, spyAgent, and recon even when unProtectionTurns === 0 if target evil === 0", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0, attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "UnAttacker");
    const idB = await mustCreateIsland(hako, "UnTarget");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    islA.money = 100000;
    islA.pop = 500;
    islA.turnsu = 100;
    islA.evil = 50;
    islB.pop = 500;
    islB.turnsu = 100;
    islB.evil = 0; // evil === 0 -> unProtectionTurns === 0 でも国連保護中

    islA.lands[2][2] = { kind: LandKind.Monument, value: 0 };
    islA.lands[2][3] = { kind: LandKind.SMonument, value: 0 };

    const { ctx, events } = makeTestCtx(hako, 10, (n) => Math.min(n - 1, 500));
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    const countUnProtectedLogs = () =>
      events.filter(
        (ev) => ev.kind === "qhako.event" && ev.eventKey === "unProtected",
      ).length;

    const evilBefore = islA.evil;
    // 1. 記念碑発射 (monument)
    expect(
      executeSingleCommand(
        ctx,
        islA,
        { kind: coms.coms.monument.id, target: idB, x: 2, y: 2, arg: 0 },
        rpx,
        rpy,
      ),
    ).toBe(0);
    // 2. 海底記念碑発射 (smonument)
    expect(
      executeSingleCommand(
        ctx,
        islA,
        { kind: coms.coms.smonument.id, target: idB, x: 2, y: 3, arg: 0 },
        rpx,
        rpy,
      ),
    ).toBe(0);
    // 3. 工作員派遣 (spyAgent)
    expect(
      executeSingleCommand(
        ctx,
        islA,
        { kind: coms.coms.spyAgent.id, target: idB, x: 4, y: 4, arg: 0 },
        rpx,
        rpy,
      ),
    ).toBe(0);
    // 4. 偵察 (recon)
    expect(
      executeSingleCommand(
        ctx,
        islA,
        { kind: coms.coms.recon.id, target: idB, x: 4, y: 4, arg: 0 },
        rpx,
        rpy,
      ),
    ).toBe(0);

    // 4 コマンドすべて国連保護で中止 (return 0) され、各々 unProtected ログが出力される
    expect(countUnProtectedLogs()).toBe(4);
    expect(islA.lands[2][2].kind).toBe(LandKind.Monument);
    expect(islA.lands[2][3].kind).toBe(LandKind.SMonument);
    expect(islA.evil).toBe(evilBefore);
    expect(hako.delayedCommands).toHaveLength(0);
  });

  it("blocks resource aid (aidOre/aidOil/aidWeapon) to BattleField (Perl hako-turn.cgi:893-919) and logs aid to normal island even when stock is 0", async () => {
    applyRuleset("qhako", { aidMinPop: 10 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "AidSender");
    const idB = await mustCreateIsland(hako, "AidReceiver");
    const bfRes = createBattleField(hako, "AidBF");
    expect(bfRes.ok).toBe(true);
    if (!bfRes.ok) return;
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    const bf = getIsland(hako, bfRes.id);

    islA.pop = 200;
    islA.ore = 10;
    islA.oil = 0; // 在庫 0 でも通常島への援助ログを出力する
    islA.weapon = 5;
    const bOreBefore = islB.ore;
    const bOilBefore = islB.oil;
    const bWeaponBefore = islB.weapon;
    const bfOreBefore = bf.ore;

    islA.commands[0] = {
      kind: coms.coms.aidOre.id,
      target: bf.id,
      x: 0,
      y: 0,
      arg: 4,
    };
    islA.commands[1] = {
      kind: coms.coms.aidOre.id,
      target: islB.id,
      x: 0,
      y: 0,
      arg: 4,
    };
    islA.commands[2] = {
      kind: coms.coms.aidOil.id,
      target: islB.id,
      x: 0,
      y: 0,
      arg: 3,
    };
    islA.commands[3] = {
      kind: coms.coms.aidWeapon.id,
      target: islB.id,
      x: 0,
      y: 0,
      arg: 2,
    };

    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });

    // BF宛の資源援助は Perl hako-turn.cgi:906-918 により拒否される
    expect(bf.ore).toBe(bfOreBefore);
    // 通常島宛は資源移動＋在庫0でも援助ログ出力
    expect(islB.ore).toBe(bOreBefore + 4);
    expect(islB.oil).toBe(bOilBefore);
    expect(islB.weapon).toBe(bWeaponBefore + 2);

    const aidEvents = hako.logData
      .getLog()
      .map((entry) => parseLogEvent(entry.log))
      .filter(
        (ev) => ev?.kind === "qhako.resourceTrade" && ev.action === "aid",
      );
    expect(aidEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ resource: "ore", amount: 4 }),
        expect.objectContaining({ resource: "oil", amount: 0 }),
        expect.objectContaining({ resource: "weapon", amount: 2 }),
      ]),
    );
  });

  it("enforces 1-slot esa transfer on monsEsaAid and removes MONS_BTL_MAX_PA cap and custom exp gain on monsTrain", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "EsaAidA");
    const idB = await mustCreateIsland(hako, "EsaAidB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    islA.money = 10000;

    const { ctx, events } = makeTestCtx(hako, 30, () => 0);

    // 1) monsEsaAid: esa=0 なら monsterFeed があっても中止・monsterFeed 不変
    islA.esa = 0;
    islA.monsterFeed = 20;
    islB.esa = 0;
    islB.monsterFeed = 0;
    expect(
      executePetMonsterCommand(
        ctx,
        islA,
        { kind: coms.coms.monsEsaAid.id, target: idB, x: 0, y: 0, arg: 1 },
        0,
      ),
    ).toBe(0);
    expect(islA.monsterFeed).toBe(20);
    expect(islB.monsterFeed).toBe(0);

    // 2) monsEsaAid: 相手に既に餌がある (tIsland.esa !== 0) なら中止
    islA.esa = 6;
    islB.esa = 3;
    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsEsaAid.id, target: idB, x: 0, y: 0, arg: 1 },
      0,
    );
    expect(islA.esa).toBe(6);
    expect(islB.esa).toBe(3);

    // 3) monsEsaAid: 相手が空 (tIsland.esa === 0) なら 1 スロットそのまま譲渡しログ出力
    islB.esa = 0;
    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsEsaAid.id, target: idB, x: 0, y: 0, arg: 1 },
      0,
    );
    expect(islA.esa).toBe(0);
    expect(islB.esa).toBe(6);
    expect(
      events.some(
        (e) => e.kind === "qhako.monsterBattle" && e.eventKey === "esaAid",
      ),
    ).toBe(true);

    // 4) monsTrain: 能力値和が MONS_BTL_MAX_PA 以上でも必ず +1 し、独自 exp+=10 は行わない
    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsEgg.id, target: idA, x: 0, y: 0, arg: 0 },
      1000,
    );
    const pet = islA.petMonster as PetMonsterExt;
    pet.atk = 15;
    pet.def = 15;
    pet.spd = 15;
    pet.skl = 15; // 合計 60 >= MONS_BTL_MAX_PA(40)
    pet.exp = 0;

    // random(10) = 0 -> str(atk)++, 3 -> def++, 4 -> agi(spd)++, 7 -> skl++
    const rolls = [0, 3, 4, 7];
    let idx = 0;
    const { ctx: trainCtx } = makeTestCtx(hako, 31, () => rolls[idx++] ?? 0);
    for (let i = 0; i < 4; i++) {
      islA.esa = 2;
      expect(
        executePetMonsterCommand(
          trainCtx,
          islA,
          { kind: coms.coms.monsTrain.id, target: idA, x: 0, y: 0, arg: 0 },
          500,
        ),
      ).toBe(1);
    }
    expect(pet.atk).toBe(16);
    expect(pet.def).toBe(16);
    expect(pet.spd).toBe(16);
    expect(pet.skl).toBe(16);
    expect(pet.exp).toBe(0);
  });

  it("halts both monsters on speed tie (no atk tiebreak) and emits detailed Perl battle logs", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "LogBtlA");
    const idB = await mustCreateIsland(hako, "LogBtlB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    const makePet = (
      name: string,
      overrides: Partial<PetMonsterExt>,
    ): PetMonsterExt => ({
      name,
      imageUrl: "",
      kind: 1,
      hp: 40,
      maxHp: 40,
      atk: 10,
      def: 2,
      spd: 5,
      skl: 20,
      exp: 0,
      stage: 0,
      special: 0,
      away: false,
      wins: 0,
      winh: 0,
      loses: 0,
      ...overrides,
    });

    // 1) 同速 (speedA === speedB) のとき atk に差があっても両者不動 + noAttack ログ + esaGet ログ
    islA.petMonster = makePet("Alpha", {
      atk: 30,
      spd: 5,
      away: true,
      targetId: idB,
    });
    islB.petMonster = makePet("Beta", {
      atk: 1,
      spd: 5,
      away: false,
      targetId: idA,
    });
    const { ctx: tieCtx, events: tieEvents } = makeTestCtx(hako, 10, () => 0);
    tieCtx.islandMemo[idA].esaAcquired = 6;
    processPetMonsterBattles(tieCtx, hako, () => 0);
    expect(islA.petMonster.hp).toBe(40);
    expect(islB.petMonster.hp).toBe(40);
    expect(islA.esa).toBe(6);
    expect(
      tieEvents.some(
        (e) => e.kind === "qhako.monsterBattle" && e.eventKey === "esaGet",
      ),
    ).toBe(true);
    expect(
      tieEvents.some(
        (e) => e.kind === "qhako.monsterBattle" && e.eventKey === "noAttack",
      ),
    ).toBe(true);

    // 2) 必殺の一撃 (special=7) / 防御側HP回復 (special=11) ログ
    islA.petMonster = makePet("CritMon", {
      kind: 7,
      special: 7,
      hp: 40,
      maxHp: 40,
      atk: 5,
      spd: 15,
      skl: 30,
      away: true,
      targetId: idB,
    });
    islB.petMonster = makePet("HealMon", {
      kind: 30,
      special: 11,
      hp: 30,
      maxHp: 40,
      atk: 1,
      def: 20,
      spd: 1,
      skl: 0,
      away: false,
      targetId: idA,
    });
    const { ctx: critCtx, events: critEvents } = makeTestCtx(hako, 11, () => 0);
    processPetMonsterBattles(critCtx, hako, () => 0);
    expect(
      critEvents.some(
        (e) => e.kind === "qhako.monsterBattle" && e.eventKey === "critical",
      ),
    ).toBe(true);
    expect(
      critEvents.some(
        (e) => e.kind === "qhako.monsterBattle" && e.eventKey === "miss",
      ),
    ).toBe(true);
    expect(
      critEvents.some(
        (e) => e.kind === "qhako.monsterBattle" && e.eventKey === "recover",
      ),
    ).toBe(true);

    // 3) 自爆失敗 (special=8, hp<=10, random(2)=1) -> selfDestructMiss + selfDestructFail + win
    islA.petMonster = makePet("BombMon", {
      kind: 15,
      special: 8,
      hp: 5,
      maxHp: 40,
      atk: 10,
      spd: 20,
      skl: 30,
      away: true,
      targetId: idB,
    });
    islB.petMonster = makePet("TargetMon", {
      kind: 1,
      special: 0,
      hp: 40,
      maxHp: 40,
      atk: 5,
      spd: 1,
      skl: 5,
      away: false,
      targetId: idA,
    });
    const { ctx: bombCtx, events: bombEvents } = makeTestCtx(hako, 12, (n) =>
      n === 2 ? 1 : 0,
    );
    processPetMonsterBattles(bombCtx, hako, (n) => (n === 2 ? 1 : 0));
    expect(
      bombEvents.some(
        (e) =>
          e.kind === "qhako.monsterBattle" && e.eventKey === "selfDestructMiss",
      ),
    ).toBe(true);
    expect(
      bombEvents.some(
        (e) =>
          e.kind === "qhako.monsterBattle" && e.eventKey === "selfDestructFail",
      ),
    ).toBe(true);
    expect(
      bombEvents.some(
        (e) => e.kind === "qhako.monsterBattle" && e.eventKey === "win",
      ),
    ).toBe(true);

    // 4) ジバクレイ転生 (special=3 敗北時 1/3) -> reincarnate ログ
    islA.petMonster = makePet("Slayer", {
      kind: 1,
      special: 0,
      hp: 40,
      maxHp: 40,
      atk: 30,
      spd: 20,
      skl: 30,
      away: true,
      targetId: idB,
    });
    islB.petMonster = makePet("Ghost", {
      kind: 5,
      special: 3,
      hp: 1,
      maxHp: 40,
      atk: 1,
      spd: 1,
      skl: 1,
      away: false,
      targetId: idA,
    });
    const { ctx: reinCtx, events: reinEvents } = makeTestCtx(hako, 13, () => 0);
    processPetMonsterBattles(reinCtx, hako, () => 0);
    expect(islB.petMonster.kind).toBe(15);
    expect(
      reinEvents.some(
        (e) => e.kind === "qhako.monsterBattle" && e.eventKey === "reincarnate",
      ),
    ).toBe(true);
  });

  it("grants initial tournament petMonster and esa=1 in createNewIsland when tournament mode is 2 (hako-make.cgi:154-158)", async () => {
    const prevMode = settings.gameMode;
    try {
      settings.gameMode = "tournament_monster";
      const hako = new Hakojima();

      // Explicit tournamentMonsterId (1..35)
      const resExplicit = await createNewIsland(hako, {
        name: "MonsTourA",
        password: "pass",
        password2: "pass",
        tournamentMonsterId: 12,
      });
      expect(resExplicit.ok).toBe(true);
      if (!resExplicit.ok) return;
      const islA = getIsland(hako, resExplicit.id);
      expect(islA?.esa).toBe(1);
      expect(islA?.petMonster).toBeDefined();
      expect(islA?.petMonster?.name).toBe("MonsTourA");
      expect(islA?.petMonster?.kind).toBe(12);
      expect(islA?.petMonster?.hp).toBe(24);
      expect(islA?.petMonster?.maxHp).toBe(24);
      expect(islA?.petMonster?.atk).toBe(8);
      expect(islA?.petMonster?.def).toBe(0);
      expect(islA?.petMonster?.spd).toBe(0);
      expect((islA?.petMonster as { skl?: number } | undefined)?.skl).toBe(4);

      // Omitted tournamentMonsterId defaults to 1
      const resDefault = await createNewIsland(hako, {
        name: "MonsTourDef",
        password: "pass",
        password2: "pass",
      });
      expect(resDefault.ok).toBe(true);
      if (!resDefault.ok) return;
      const islDef = getIsland(hako, resDefault.id);
      expect(islDef?.esa).toBe(1);
      expect(islDef?.petMonster?.kind).toBe(1);

      // Out-of-range tournamentMonsterId falls back to 1
      const resOut = await createNewIsland(hako, {
        name: "MonsTourOut",
        password: "pass",
        password2: "pass",
        tournamentMonsterId: 99,
      });
      expect(resOut.ok).toBe(true);
      if (!resOut.ok) return;
      const islOut = getIsland(hako, resOut.id);
      expect(islOut?.esa).toBe(1);
      expect(islOut?.petMonster?.kind).toBe(1);

      // Upper bound 35 is accepted
      const resMax = await createNewIsland(hako, {
        name: "MonsTourMax",
        password: "pass",
        password2: "pass",
        tournamentMonsterId: 35,
      });
      expect(resMax.ok).toBe(true);
      if (!resMax.ok) return;
      const islMax = getIsland(hako, resMax.id);
      expect(islMax?.petMonster?.kind).toBe(35);

      // Normal mode and standard tournament (mode 1) do NOT grant petMonster
      settings.gameMode = "tournament";
      const hakoT1 = new Hakojima();
      const resT1 = await createNewIsland(hakoT1, {
        name: "NormalTour",
        password: "pass",
        password2: "pass",
        tournamentMonsterId: 10,
      });
      expect(resT1.ok).toBe(true);
      if (!resT1.ok) return;
      const islT1 = getIsland(hakoT1, resT1.id);
      expect(islT1?.petMonster).toBeNull();
      expect(islT1?.esa).toBe(0);

      // setGameModeFlags({ tournament: 2 }) also grants petMonster
      settings.gameMode = "normal";
      const { setGameModeFlags } = await import("../../../src/core/gameMode");
      setGameModeFlags({ tournament: 2 });
      try {
        const hakoOverride = new Hakojima();
        const resOvr = await createNewIsland(hakoOverride, {
          name: "OverrideTour",
          password: "pass",
          password2: "pass",
          tournamentMonsterId: 7,
        });
        expect(resOvr.ok).toBe(true);
        if (!resOvr.ok) return;
        const islOvr = getIsland(hakoOverride, resOvr.id);
        expect(islOvr?.esa).toBe(1);
        expect(islOvr?.petMonster?.kind).toBe(7);
      } finally {
        setGameModeFlags(undefined);
      }
    } finally {
      settings.gameMode = prevMode;
    }
  });

  it("sets Crime=1 when colonyDrop arg=1 (SSS1) is activated (Perl hako-turn.cgi:2073-2078)", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "Sss1CrimeIsl");
    const islA = getIsland(hako, idA);

    islA.money = 50000;
    islA.food = 50000;
    islA.turnsu = 100;
    islA.evil = 100;
    islA.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islA.weather = 1111;

    islA.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idA,
      x: 0,
      y: 0,
      arg: 1,
    };

    const safeRand = (n: number) => (n > 0 ? n - 1 : 0);
    turnMain(hako, { random: safeRand });

    expect(isSss1Active(islA)).toBe(true);
    expect((islA as typeof islA & { Crime?: number }).Crime).toBe(1);
  });

  it("activates SSS1 (arg=1) and SSS2 (arg=2) on self island regardless of target value (Perl hako-turn.cgi:2073-2083)", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0, giveupTurn: 999 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SssAnyTargetA");
    const idB = await mustCreateIsland(hako, "SssAnyTargetB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    const safeRand = (n: number) => (n > 0 ? n - 1 : 0);

    for (const isl of [islA, islB]) {
      isl.money = 200000;
      isl.food = 50000;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1111;
      isl.lands[0][0] = { kind: LandKind.Town, value: 100 };
    }

    // 1) arg=1 + target=idB (他島指定) でも自島に SSS1 即時発動・Crime=1
    islA.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 1,
    };
    turnMain(hako, { random: safeRand });
    expect((islA as { Crime?: number }).Crime).toBe(1);
    const sss1Logs = hako.logData
      .getLog()
      .filter((e) => e.turn === hako.islandTurn)
      .map((e) => parseLogEvent(e.log));
    expect(
      sss1Logs.some(
        (ev) =>
          ev?.kind === "qhako.event" &&
          ev.eventKey === "sss1" &&
          ev.island === islA.name,
      ),
    ).toBe(true);
    expect(hako.delayedCommands).toHaveLength(0);

    // 2) arg=2 + target=idB (他島指定) でも自島に SSS2 が1ターン遅延登録され次ターン発動
    islA.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 2,
    };
    turnMain(hako, { random: safeRand });
    expect(
      hako.delayedCommands.some(
        (d) =>
          d.kind === coms.coms.colonyDrop.id &&
          d.islandId === idA &&
          d.arg === 2,
      ),
    ).toBe(true);

    // 次ターンに遅延実行で自島に SSS2 発動・Crime=1
    islA.commands[0] = {
      kind: coms.coms.donothing.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    turnMain(hako, { random: safeRand });
    expect((islA as { Crime?: number }).Crime).toBe(1);
    const sss2Logs = hako.logData
      .getLog()
      .filter((e) => e.turn === hako.islandTurn)
      .map((e) => parseLogEvent(e.log));
    expect(
      sss2Logs.some(
        (ev) =>
          ev?.kind === "qhako.event" &&
          ev.eventKey === "sss2" &&
          ev.island === islA.name,
      ),
    ).toBe(true);
  });

  it("uses slideBackWeatherAborted and returns 0 on colonyDrop weather abort so subsequent command runs and colonyDrop retries next turn (Perl hako-turn.cgi:2142-2149)", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0, colonyDelayTurns: 3 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ColonyWeatherA");
    const idB = await mustCreateIsland(hako, "ColonyWeatherB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    islA.money = 50000;
    islA.food = 50000;
    islA.weapon = 500;
    islA.turnsu = 100;
    islA.evil = 100;
    islA.prize = formatPrize({ ...parsePrize(islA.prize), flags: 512 });
    islA.satellites[3] = 0; // 軍事衛星なし
    islA.orderFlags = ORDER_FLAG_KEEP_WEATHER_ABORT;
    islA.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islA.lands[4][4] = { kind: LandKind.Waste, value: 0 };
    islA.weather = 1111;

    islB.money = 50000;
    islB.food = 50000;
    islB.turnsu = 100;
    islB.evil = 100;
    islB.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islB.weather = 5555; // 標的島が天候不順 (today=5 > 1)

    islA.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 0,
    };
    islA.commands[1] = {
      kind: coms.coms.prepare.id,
      target: idA,
      x: 4,
      y: 4,
      arg: 0,
    };

    const safeRand = (n: number) => (n > 0 ? n - 1 : 0);
    turnMain(hako, { random: safeRand });

    // 同一ターンで colonyDrop は戻されつつターン消費せず後続の prepare が実行される
    expect(islA.lands[4][4].kind).toBe(LandKind.Plains);
    expect(islA.commands[0]?.kind).toBe(coms.coms.colonyDrop.id);
    expect(
      hako.delayedCommands.some(
        (d) =>
          d.islandId === idA &&
          d.target === idB &&
          d.kind === coms.coms.colonyDrop.id,
      ),
    ).toBe(false);

    // 次ターンに標的島が晴れになれば戻された colonyDrop が再実行されて遅延登録される
    islB.weather = 1111;
    turnMain(hako, { random: safeRand });
    expect(
      hako.delayedCommands.some(
        (d) =>
          d.islandId === idA &&
          d.target === idB &&
          d.kind === coms.coms.colonyDrop.id,
      ),
    ).toBe(true);
  });
});

describe("Ashura (kind=19) special randomization timing and per-turn granularity (w2_02)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("randomizes monsterSpecial[19] once at turnMain start before command phase and keeps it consistent across all islands", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "AshuraAtk");
    const idB = await mustCreateIsland(hako, "AshuraDef");
    const idC = await mustCreateIsland(hako, "AshuraThird");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    const islC = getIsland(hako, idC);

    for (const isl of [islA, islB, islC]) {
      isl.turnsu = 100;
      isl.money = 50000;
      isl.food = 5000;
      isl.weapon = 100;
      isl.weather = 1111;
      clearDefences(isl);
    }

    // 攻撃元にミサイル基地を配置し、標的島にアシュラ (kind=19, hp=5) を配置
    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };
    islB.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(19, 5),
    };
    islA.commands[0] = {
      kind: coms.coms.missileNM.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };

    // ターン開始前は 0 の状態から、turnMain 冒頭の 1 回だけ random(7) が 1 -> special=3 (奇数ターン硬化) を引く
    // 以降の random(7) (ミサイル着弾誤差など) は 0 を返すため、島ごとに再抽選されていれば 2 に上書きされてしまう
    settings.monsterSpecial[19] = 0;
    hako.islandTurn = 0; // turnMain でターン1（奇数ターン）へ進む
    let random7Calls = 0;
    turnMain(hako, {
      random: (n) => {
        if (n === 7) {
          random7Calls++;
          return random7Calls === 1 ? 1 : 0;
        }
        return bullseyeRandom(n);
      },
    });

    // 抽選結果はターン処理の外に残らない (Perl の描画は init-game.cgi:345 の 0 を見る)
    expect(settings.monsterSpecial[19]).toBe(0);
    // コマンドフェイズのミサイル発射時点で既に special=3 (奇数ターン硬化) が適用されている
    const events = hako.logData
      .getIslandLogs(idA, true, hako.islandTurn)
      .map((entry) => parseLogEvent(entry.log));
    expect(events.some((e) => e?.kind === "missile.monsterHard")).toBe(true);
  });

  it("does not mutate monsterSpecial[19] inside processQhakoMonsters or under classic ruleset", async () => {
    applyRuleset("classic");
    const hako = new Hakojima();
    await mustCreateIsland(hako, "ClassicOnly");
    const before = settings.monsterSpecial[19];
    turnMain(hako, { random: () => 5 });
    expect(settings.monsterSpecial[19]).toBe(before);
  });
});

describe("manipulateMonster / manipulateMonsterST command-phase parity (Perl hako-turn.cgi:3263-3295)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("sets manipulate direction without immediate teleport so monster moves only once in growth phase, and clamps arg to 1..6", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0, giveupTurn: 999 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ManipSrc");
    const idB = await mustCreateIsland(hako, "ManipDst");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    hako.islandTurn = 50;
    for (const isl of [islA, islB]) {
      isl.money = 50000;
      isl.food = 50000;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1111;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
        }
      }
      isl.lands[0][0] = { kind: LandKind.Town, value: 50 };
    }

    // 普通怪獣 (kind=1, special=0, HP=5) を (5,5) に配置
    islB.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 5),
    };

    // arg=2 (東方向 x+1) で怪獣操作 -> コマンドフェイズでは即時移動せず、成長フェイズで (6,5) へ1歩のみ移動
    islA.commands[0] = {
      kind: coms.coms.manipulateMonster.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 2,
    };
    const safeRand = (n: number) => (n > 0 ? n - 1 : 0);
    turnMain(hako, { random: safeRand });

    expect(islB.lands[5][5].kind).toBe(LandKind.Waste);
    expect(islB.lands[6][5].kind).toBe(LandKind.Monster);
    expect(islB.lands[7][5].kind).toBe(LandKind.Plains);

    // arg=0 は 1 に、arg=9 は 6 にクランプされ、怪獣不在・移動先閉塞でも成立してログ出力・ターン消費する
    islB.lands[6][5] = { kind: LandKind.Plains, value: 0 }; // 怪獣不在
    islA.commands[0] = {
      kind: coms.coms.manipulateMonster.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 0,
    };
    islA.commands[1] = {
      kind: coms.coms.prepare.id,
      target: idA,
      x: 2,
      y: 2,
      arg: 0,
    };
    islA.lands[2][2] = { kind: LandKind.Waste, value: 0 };
    turnMain(hako, { random: safeRand });

    // return 1 でターン消費したため後続の prepare は未実行のまま
    expect(islA.lands[2][2].kind).toBe(LandKind.Waste);
    const logs1 = hako.logData
      .getIslandLogs(idA, true, hako.islandTurn)
      .map((e) => parseLogEvent(e.log));
    expect(
      logs1.some(
        (ev) =>
          ev?.kind === "qhako.event" &&
          ev.eventKey === "manipulateMonster" &&
          ev.amount === 1,
      ),
    ).toBe(true);

    // ST怪獣操作 arg=9 -> 6 にクランプされ、移動先が山で塞がっていても成立する
    islB.lands[4][4] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(0, 5),
    };
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue;
        islB.lands[4 + dx][4 + dy] = { kind: LandKind.Mountain, value: 0 };
      }
    }
    islA.commands[0] = {
      kind: coms.coms.manipulateMonsterST.id,
      target: idB,
      x: 4,
      y: 4,
      arg: 9,
    };
    turnMain(hako, { random: safeRand });

    const logs2 = hako.logData
      .getIslandLogs(idA, true, hako.islandTurn)
      .map((e) => parseLogEvent(e.log));
    expect(
      logs2.some(
        (ev) =>
          ev?.kind === "qhako.event" &&
          ev.eventKey === "manipulateMonsterST" &&
          ev.amount === 6,
      ),
    ).toBe(true);
  });
});

describe("checkPossessVictory tournament mode override (Perl hako-init.cgi:124,161)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("forces possess victory off in tournament mode even when settings.possessThreshold > 0, and triggers normally when tournament mode is off", async () => {
    applyRuleset("qhako", {
      attackRestrictTurn: 0,
      giveupTurn: 999,
      possessThreshold: 70,
      gameMode: "tournament",
    });
    const hako = new Hakojima();
    const idAtk = await mustCreateIsland(hako, "PossessAtk");
    const idDef = await mustCreateIsland(hako, "PossessDef");
    const atk = getIsland(hako, idAtk);
    const def = getIsland(hako, idDef);

    for (const isl of [atk, def]) {
      isl.money = 50000;
      isl.food = 50000;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1111;
    }
    // 防衛島の全マスを攻撃側 nation で占有し、防衛施設を1つ配置
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        def.lands[x][y] = { kind: LandKind.Plains, value: 0, nation: idAtk };
      }
    }
    def.lands[1][1] = { kind: LandKind.Defence, value: 0, nation: idAtk };
    def.lands[0][0] = { kind: LandKind.Town, value: 50, nation: idAtk };

    const safeRand = (n: number) => (n > 0 ? n - 1 : 0);

    // トーナメントモード有効時は possessThreshold=70 でも占有勝敗が発動しない
    turnMain(hako, { random: safeRand });
    expect(def.lands[1][1].kind).toBe(LandKind.Defence);
    expect(def.lands[1][1].nation).toBe(idAtk);
    expect(def.evil).toBeGreaterThan(0);
    expect(atk.winP).toBe(0);
    expect(def.loseP).toBe(0);
    const tourneyLogs = hako.logData
      .getLog()
      .filter((e) => e.turn === hako.islandTurn)
      .map((e) => parseLogEvent(e.log));
    expect(tourneyLogs.some((ev) => ev?.kind === "qhako.possessVictory")).toBe(
      false,
    );

    // トーナメントモード無効化後は同一条件で占有勝敗が発動し武装放棄・報酬・winP/loseP付与される
    const rankBeforeNormal = atk.rankPoint;
    settings.gameMode = "normal";
    turnMain(hako, { random: safeRand });
    expect(def.lands[1][1].kind).toBe(LandKind.Flower);
    expect(def.lands[1][1].nation).toBe(0);
    expect(def.evil).toBe(0);
    expect(atk.winP).toBe(300);
    expect(def.loseP).toBe(300);
    expect(atk.rankPoint).toBeLessThan(rankBeforeNormal + 50);
    const normalLogs = hako.logData
      .getLog()
      .filter((e) => e.turn === hako.islandTurn)
      .map((e) => parseLogEvent(e.log));
    expect(normalLogs.some((ev) => ev?.kind === "qhako.possessVictory")).toBe(
      true,
    );
  });

  it("triggers possess victory strictly on unoccupied < possessThreshold, distributes winP/loseP to top and runner-up attackers (w > 1), and does not add rankPoint (Perl hako-turn.cgi:9875-9925)", async () => {
    applyRuleset("qhako", {
      attackRestrictTurn: 0,
      giveupTurn: 999,
      possessThreshold: 50,
      gameMode: "normal",
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "PosAtk1");
    const idB = await mustCreateIsland(hako, "PosAtk2");
    const idC = await mustCreateIsland(hako, "PosAtk3");
    const idDef = await mustCreateIsland(hako, "PosDef");
    const atk1 = getIsland(hako, idA);
    const atk2 = getIsland(hako, idB);
    const atk3 = getIsland(hako, idC);
    const def = getIsland(hako, idDef);
    const safeRand = (n: number) => (n > 0 ? n - 1 : 0);

    for (const isl of [atk1, atk2, atk3, def]) {
      isl.money = 1000;
      isl.food = 1000;
      isl.weapon = 100;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1111;
    }

    // 1) 陸地100%占有でも未占有マス数 >= possessThreshold (50) なら発動しない（旧 OR 条件の削除確認）
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        def.lands[x][y] = { kind: LandKind.Sea, value: 0, nation: 0 };
      }
    }
    for (let i = 0; i < 10; i++) {
      def.lands[0][i] = { kind: LandKind.Plains, value: 0, nation: idA };
    }
    def.lands[0][0] = { kind: LandKind.Town, value: 50, nation: idA };
    turnMain(hako, { random: safeRand });
    expect(atk1.winP).toBe(0);
    expect(def.loseP).toBe(0);
    expect(def.evil).toBeGreaterThan(0);

    // 2) 未占有マス数 40 (< 50): 1位 atk1=160マス, 2位 atk2=54マス, 3位 atk3=2マス (w <= 1 対象外)
    // totalPoints = 16 * 16 = 256
    // atk1: w = Math.floor(160 * 10000 / 256 + 0.5) / 100 = 62.5 -> int(62.5) + int(125) = 62 + 125 = 187
    // atk2: w = Math.floor(54 * 10000 / 256 + 0.5) / 100 = 21.09 -> int(21.09) = 21
    // atk3: w = Math.floor(2 * 10000 / 256 + 0.5) / 100 = 0.78 (<= 1 -> 対象外)
    let idx = 0;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        let nation = 0;
        if (idx < 160) nation = idA;
        else if (idx < 214) nation = idB;
        else if (idx < 216) nation = idC;
        def.lands[x][y] = { kind: LandKind.Plains, value: 0, nation };
        idx++;
      }
    }
    def.lands[0][0] = { kind: LandKind.Town, value: 50, nation: idA };
    def.lands[1][1] = { kind: LandKind.Base, value: 10, nation: idA };

    const rank1Before = atk1.rankPoint;
    const money2Before = atk2.money;
    turnMain(hako, { random: safeRand });

    expect(atk1.winP).toBe(187);
    expect(atk2.winP).toBe(21);
    expect(atk3.winP).toBe(0);
    expect(def.loseP).toBe(187 + 21);
    expect(atk1.rankPoint).toBeLessThan(rank1Before + 50);
    expect(atk1.evil).toBe(20000);
    expect(atk1.money).toBeGreaterThanOrEqual(99999);
    // 2位には報酬・evil=20000は付与されない
    expect(atk2.evil).toBeLessThan(20000);
    expect(atk2.money).toBeLessThan(money2Before + 99999);
    // 防御側は武装放棄・国連保護化
    expect(def.evil).toBe(0);
    expect(def.lands[1][1].kind).toBe(LandKind.Flower);
    expect(def.lands[1][1].nation).toBe(0);
  });
});

describe("qhako 5.54 parity (warpShipToTarget / warpMonsterToTarget Perl sub warp)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("force-warps ships and monsters to random coords when target island has no Warp/WarpR (Perl hako-turn.cgi:10872-10876)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "WarpSrcA");
    const idB = await mustCreateIsland(hako, "WarpDstNoDev");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) throw new Error("missing islands");

    islA.turnsu = 100;
    islA.evil = 10;
    islB.turnsu = 100;
    islB.evil = 10;

    const size = settings.islandSize;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        islB.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    // islB には Warp / WarpR を1つも置かず、(2,2) は山、(3,3) は海にしておく
    islB.lands[2][2] = { kind: LandKind.Mountain, value: 0 };
    islB.lands[3][3] = { kind: LandKind.Sea, value: 0 };

    // 船を Warp(idB) へ移動 -> random(size) が 2 を返すので (2,2) へ強制ワープ
    islA.lands[4][4] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(1, 1, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const shipWarpPt = stepHex(4, 4, 2);
    islA.lands[shipWarpPt.sx][shipWarpPt.sy] = {
      kind: LandKind.Warp,
      value: idB,
    };
    (islA as QhakoShipIslandExt).shipMoveM = 2;
    (islA as QhakoShipIslandExt).shipMoveMt = idA;
    (islA as QhakoShipIslandExt).shipMoveMid = idA;

    // 怪獣を Warp(idB) へ移動 -> random(size) が 3 を返すので (3,3) へ強制ワープ
    islA.lands[8][8] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    const monWarpPt = stepHex(8, 8, 2);
    islA.lands[monWarpPt.sx][monWarpPt.sy] = {
      kind: LandKind.Warp,
      value: idB,
    };
    (islA as typeof islA & { manipulate?: number }).manipulate = 2;

    const { rpx, rpy } = makePoints();
    const shipCtx = makeTestCtx(hako, 20, (n) => (n === size ? 2 : n - 1)).ctx;
    processQhakoShips(shipCtx, islA, rpx, rpy);
    expect(islB.lands[2][2].kind).toBe(LandKind.FishSShip);
    expect(islB.lands[2][2].kind2).toBe(LandKind.Mountain);

    const monCtx = makeTestCtx(hako, 20, (n) => (n === size ? 3 : n - 1)).ctx;
    processQhakoMonsters(monCtx, hako, islA, rpx, rpy);
    expect(islB.lands[3][3].kind).toBe(LandKind.Monster);
    expect(islA.lands[monWarpPt.sx][monWarpPt.sy].kind).toBe(LandKind.Warp);
  });

  it("matches Perl sub warp: accepts Warp and WarpR in rpx/rpy order, respects WarpR start direction, and fails immediately when first device has no valid neighbor", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "WarpSrcB");
    const idB = await mustCreateIsland(hako, "WarpDstDev");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) throw new Error("missing islands");

    islA.turnsu = 100;
    islA.evil = 10;
    islB.turnsu = 100;
    islB.evil = 10;

    const size = settings.islandSize;
    const clearBoards = () => {
      for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
          islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
          islB.lands[x][y] = { kind: LandKind.Mountain, value: 0 };
        }
      }
    };

    const { rpx, rpy } = makePoints();

    // 1) 通常 Warp (WarpR でない) でも受信し、dir=1..6 の最初の適合マスへ転送される
    clearBoards();
    islB.lands[5][5] = { kind: LandKind.Warp, value: idA };
    const dir2 = stepHex(5, 5, 2);
    const dir3 = stepHex(5, 5, 3);
    islB.lands[dir2.sx][dir2.sy] = { kind: LandKind.Sea, value: 0 };
    islB.lands[dir3.sx][dir3.sy] = { kind: LandKind.Plains, value: 0 };

    islA.lands[4][4] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(1, 1, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    const shipWarpPt = stepHex(4, 4, 2);
    islA.lands[shipWarpPt.sx][shipWarpPt.sy] = {
      kind: LandKind.Warp,
      value: idB,
    };
    (islA as QhakoShipIslandExt).shipMoveM = 2;
    (islA as QhakoShipIslandExt).shipMoveMt = idA;
    (islA as QhakoShipIslandExt).shipMoveMid = idA;

    islA.lands[8][8] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    const monWarpPt = stepHex(8, 8, 2);
    islA.lands[monWarpPt.sx][monWarpPt.sy] = {
      kind: LandKind.Warp,
      value: idB,
    };
    (islA as typeof islA & { manipulate?: number }).manipulate = 2;

    const ctx1 = makeTestCtx(hako, 21, (n) => (n > 0 ? n - 1 : 0)).ctx;
    processQhakoShips(ctx1, islA, rpx, rpy);
    processQhakoMonsters(ctx1, hako, islA, rpx, rpy);
    expect(islB.lands[dir2.sx][dir2.sy].kind).toBe(LandKind.FishSShip);
    expect(islB.lands[dir3.sx][dir3.sy].kind).toBe(LandKind.Monster);

    // 2) WarpR(value=4) は方向 4..6 のみ探索し、方向 1..3 の適合マスを飛ばす
    clearBoards();
    islB.lands[5][5] = { kind: LandKind.WarpR, value: 4 };
    const d1 = stepHex(5, 5, 1);
    const d5 = stepHex(5, 5, 5);
    const d6 = stepHex(5, 5, 6);
    islB.lands[d1.sx][d1.sy] = { kind: LandKind.Sea, value: 0 };
    islB.lands[d5.sx][d5.sy] = { kind: LandKind.Sea, value: 0 };
    islB.lands[d6.sx][d6.sy] = { kind: LandKind.Plains, value: 0 };

    islA.lands[4][4] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(1, 1, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    islA.lands[shipWarpPt.sx][shipWarpPt.sy] = {
      kind: LandKind.Warp,
      value: idB,
    };
    (islA as QhakoShipIslandExt).shipMoveM = 2;
    (islA as QhakoShipIslandExt).shipMoveMt = idA;
    (islA as QhakoShipIslandExt).shipMoveMid = idA;

    islA.lands[8][8] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    islA.lands[monWarpPt.sx][monWarpPt.sy] = {
      kind: LandKind.Warp,
      value: idB,
    };
    (islA as typeof islA & { manipulate?: number }).manipulate = 2;

    const ctx2 = makeTestCtx(hako, 22, (n) => (n > 0 ? n - 1 : 0)).ctx;
    processQhakoShips(ctx2, islA, rpx, rpy);
    processQhakoMonsters(ctx2, hako, islA, rpx, rpy);
    // 方向1の海はスキップされ、方向5へ船、方向6へ怪獣が転送される
    expect(islB.lands[d1.sx][d1.sy].kind).toBe(LandKind.Sea);
    expect(islB.lands[d5.sx][d5.sy].kind).toBe(LandKind.FishSShip);
    expect(islB.lands[d6.sx][d6.sy].kind).toBe(LandKind.Monster);

    // 3) rpx/rpy 順で最初に見つかった WarpR の周囲 4..6 に適合マスが無ければ、
    //    別の WarpR があっても探索を継続せず・ランダム転移もせず即転送失敗する
    clearBoards();
    // (1,1) が rpx/rpy 先頭側、(7,7) が後ろ側
    islB.lands[1][1] = { kind: LandKind.WarpR, value: 4 };
    // (1,1) の方向 1 だけ海・平地（方向 4..6 はすべて Mountain で適合なし）
    const b1d1 = stepHex(1, 1, 1);
    islB.lands[b1d1.sx][b1d1.sy] = { kind: LandKind.Sea, value: 0 };
    // 2つ目の WarpR (7,7) の周囲はすべて適合するが、最初に見つかった (1,1) で即終了すべき
    islB.lands[7][7] = { kind: LandKind.WarpR, value: 1 };
    const b7d1 = stepHex(7, 7, 1);
    const b7d2 = stepHex(7, 7, 2);
    islB.lands[b7d1.sx][b7d1.sy] = { kind: LandKind.Sea, value: 0 };
    islB.lands[b7d2.sx][b7d2.sy] = { kind: LandKind.Plains, value: 0 };

    islA.lands[4][4] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(1, 1, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    islA.lands[shipWarpPt.sx][shipWarpPt.sy] = {
      kind: LandKind.Warp,
      value: idB,
    };
    (islA as QhakoShipIslandExt).shipMoveM = 2;
    (islA as QhakoShipIslandExt).shipMoveMt = idA;
    (islA as QhakoShipIslandExt).shipMoveMid = idA;

    islA.lands[8][8] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    islA.lands[monWarpPt.sx][monWarpPt.sy] = {
      kind: LandKind.Warp,
      value: idB,
    };
    (islA as typeof islA & { manipulate?: number }).manipulate = 2;

    const ctx3 = makeTestCtx(hako, 23, (n) => (n > 0 ? n - 1 : 0)).ctx;
    processQhakoShips(ctx3, islA, rpx, rpy);
    processQhakoMonsters(ctx3, hako, islA, rpx, rpy);

    // islB のどこにも船も怪獣も転移していないこと
    let shipped = false;
    let monstered = false;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        if (islB.lands[x][y].kind === LandKind.FishSShip) shipped = true;
        if (islB.lands[x][y].kind === LandKind.Monster) monstered = true;
      }
    }
    expect(shipped).toBe(false);
    expect(monstered).toBe(false);
  });
});

describe("Monster kill ranking recording via turnMain (w3_08)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("records normal missile own/ext kills and gold monument (kind=31) kill while excluding stealth missile kills", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "MonRankA");
    const idB = await mustCreateIsland(hako, "MonRankB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    for (const isl of [islA, islB]) {
      isl.turnsu = 100;
      isl.money = 50000;
      isl.food = 5000;
      isl.weapon = 100;
      isl.weather = 1111;
      clearDefences(isl);
    }

    // 1) 自島通常ミサイル撃破 (kind=0 メカいのら -> own=1, 3pt)
    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };
    islA.lands[4][4] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(0, 1),
    };
    islA.commands[0] = {
      kind: coms.coms.missileNM.id,
      target: idA,
      x: 4,
      y: 4,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(hako.community.rankings.monsterKillDetails?.[idA]?.own[0]).toBe(1);
    const ptsAfterOwn = hako.community.rankings.monsterKills[idA] ?? 0;
    expect(ptsAfterOwn).toBeGreaterThan(0);

    // 2) 他島純金の碑化撃破 (kind=31 ゴールドゴースト -> ext=1, 40*0.5=20pt)
    islB.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(31, 1),
    };
    islA.commands[0] = {
      kind: coms.coms.missileNM.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 4 ? 0 : bullseyeRandom(n)) });
    expect(islB.lands[5][5]).toEqual({ kind: LandKind.Monument, value: 9 });
    expect(hako.community.rankings.monsterKillDetails?.[idA]?.ext[31]).toBe(1);
    expect(hako.community.rankings.monsterKills[idA]).toBe(ptsAfterOwn + 20);

    // 3) ステルスミサイル撃破 (logMsMonKillS -> ranking.log 除外)
    const ptsBeforeStealth = hako.community.rankings.monsterKills[idA];
    islB.lands[6][6] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 1),
    };
    islA.commands[0] = {
      kind: coms.coms.missileST.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(islB.lands[6][6].kind).not.toBe(LandKind.Monster);
    expect(
      hako.community.rankings.monsterKillDetails?.[idA]?.ext[1],
    ).toBeUndefined();
    expect(hako.community.rankings.monsterKills[idA]).toBe(ptsBeforeStealth);
  });

  it("records ocean and space missile monster kills as external kills (tId=888/999)", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SubmapRankA");
    const islA = getIsland(hako, idA);
    islA.turnsu = 100;
    islA.money = 50000;
    islA.food = 5000;
    islA.weapon = 100;
    islA.weather = 1111;
    clearDefences(islA);

    // 1) 海域ミサイル怪獣撃破 (tId=888 -> ext 扱い 0.5倍)
    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };
    if (!hako.oceanMap) throw new Error("oceanMap missing");
    hako.oceanMap.grid[3][3] = {
      kind: LandKind.OceanMonster,
      value: encodeMonsterValue(22, 1),
    };
    islA.commands[0] = {
      kind: coms.coms.oceanMissilePP.id,
      target: idA,
      x: 3,
      y: 3,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(hako.community.rankings.monsterKillDetails?.[idA]?.ext[22]).toBe(1);
    const ptsAfterOcean = hako.community.rankings.monsterKills[idA] ?? 0;
    expect(ptsAfterOcean).toBeGreaterThan(0);

    // 2) 宇宙ミサイル怪獣撃破 (tId=999 -> ext 扱い 0.5倍)
    islA.prize = formatPrize({
      turns: [],
      flags: 512,
      monsters: 0,
      monstersMask: 0n,
    });
    if (!hako.spaceMap) throw new Error("spaceMap missing");
    hako.spaceMap.grid[1][1] = {
      kind: LandKind.SpaceBase,
      value: 0,
      nation: idA,
    };
    hako.spaceMap.grid[3][3] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(32, 1),
      nation: 0,
    };
    islA.commands[0] = {
      kind: coms.coms.spaceMissileGM.id,
      target: idA,
      x: 3,
      y: 3,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n === 2 ? 1 : bullseyeRandom(n)) });
    expect(hako.community.rankings.monsterKillDetails?.[idA]?.ext[32]).toBe(1);
    expect(hako.community.rankings.monsterKills[idA]).toBeGreaterThan(
      ptsAfterOcean,
    );
  });
});

describe("Ship sink ranking recording via recordShipSink (w3_08)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("records ship-type points with 0.5x missile weight on normal missile sink, and ignores damage-only and stealth sinks", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ShipRankA");
    const idB = await mustCreateIsland(hako, "ShipRankB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    for (const isl of [islA, islB]) {
      isl.turnsu = 100;
      isl.evil = 10;
      isl.money = 50000;
      isl.food = 5000;
      isl.weapon = 100;
      isl.weather = 1111;
      clearDefences(isl);
    }

    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };

    // 1) ダメージのみ (HP=2 -> HP=1, logMsShipD): ランキング未記録
    islB.lands[5][5] = {
      kind: LandKind.GhostShip,
      value: encodeShipValue(1, 2, 0),
    };
    islA.commands[0] = {
      kind: coms.coms.missileNM.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(hako.community.rankings.shipSinks[idA]).toBeUndefined();
    expect(hako.community.rankings.shipSinkDetails?.[idA]).toBeUndefined();

    // 2) 通常ミサイル撃沈 (GhostShip=105 -> index 4, 11pt * 0.5 = 5.5pt)
    islB.lands[5][5] = {
      kind: LandKind.GhostShip,
      value: encodeShipValue(1, 1, 0),
    };
    islA.commands[0] = {
      kind: coms.coms.missileNM.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(hako.community.rankings.shipSinkDetails?.[idA]?.missile[4]).toBe(1);
    expect(hako.community.rankings.shipSinks[idA]).toBe(5.5);

    // 3) 通常ミサイル撃沈 (WingDragon=110 -> index 9, 10pt * 0.5 = 5pt, 累計 10.5pt)
    islB.lands[6][6] = {
      kind: LandKind.WingDragon,
      value: encodeShipValue(1, 1, 0),
    };
    islA.commands[0] = {
      kind: coms.coms.missileNM.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(hako.community.rankings.shipSinkDetails?.[idA]?.missile[9]).toBe(1);
    expect(hako.community.rankings.shipSinks[idA]).toBe(10.5);

    // 4) ステルスミサイル撃沈 (logMsShipS): ランキング未記録
    islB.lands[7][7] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(1, 1, 0),
    };
    islA.commands[0] = {
      kind: coms.coms.missileST.id,
      target: idB,
      x: 7,
      y: 7,
      arg: 1,
    };
    turnMain(hako, { random: bullseyeRandom });
    expect(
      hako.community.rankings.shipSinkDetails?.[idA]?.missile[0],
    ).toBeUndefined();
    expect(hako.community.rankings.shipSinks[idA]).toBe(10.5);
  });
});

describe("sendMonster / sendSMonster delay turn settings parity (Perl hako-init.cgi:315-316, hako-turn.cgi:3249,3251)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("uses settings.sendMonsterDelayTurns and settings.sSendMonsterDelayTurns when enqueueing delayed commands", async () => {
    applyRuleset("qhako", {
      attackRestrictTurn: 0,
      giveupTurn: 999,
      sendMonsterDelayTurns: 4,
      sSendMonsterDelayTurns: 5,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SendDelayA");
    const idB = await mustCreateIsland(hako, "SendDelayB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    for (const isl of [islA, islB]) {
      isl.money = 50000;
      isl.food = 50000;
      isl.weapon = 500;
      isl.turnsu = 100;
      isl.evil = 100;
      isl.weather = 1111;
      isl.lands[0][0] = { kind: LandKind.Town, value: 100 };
    }

    const safeRand = (n: number) => (n > 0 ? n - 1 : 0);

    // 1) 通常怪獣派遣 (sendMonster): turn + settings.sendMonsterDelayTurns (4)
    islA.commands[0] = {
      kind: coms.coms.sendmonster.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 0,
    };
    turnMain(hako, { random: safeRand });
    const delayedNormal = hako.delayedCommands.find(
      (d) =>
        d.islandId === idA &&
        d.target === idB &&
        d.kind === coms.coms.sendmonster.id,
    );
    expect(delayedNormal).toBeDefined();
    expect(delayedNormal?.executeTurn).toBe(hako.islandTurn + 4);

    // 2) S怪獣派遣 (sendSMonster): turn + settings.sSendMonsterDelayTurns (5)
    islA.commands[0] = {
      kind: coms.coms.sendSMonster.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: safeRand });
    const delayedS = hako.delayedCommands.find(
      (d) =>
        d.islandId === idA &&
        d.target === idB &&
        d.kind === coms.coms.sendSMonster.id,
    );
    expect(delayedS).toBeDefined();
    expect(delayedS?.executeTurn).toBe(hako.islandTurn + 5);
  });

  it("logs success and cancellation events for all 5 pet monster commands (ensei/tettai/aid/sell/train) in ja and en", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "LogPetA");
    const idB = await mustCreateIsland(hako, "LogPetB");
    const idC = await mustCreateIsland(hako, "LogPetC");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    const islC = getIsland(hako, idC);
    islA.money = 50000;
    islB.money = 50000;
    islC.money = 50000;

    const captured: Array<{
      event: Parameters<TurnContext["logEvent"]>[0];
      id1?: number;
      id2?: number;
    }> = [];
    const { ctx } = makeTestCtx(hako, 30, () => 0);
    ctx.logEvent = (event, id1, id2) => {
      captured.push({ event, id1, id2 });
    };

    const popLast = () => {
      const items = captured.splice(0, captured.length);
      return items;
    };

    // 怪獣なし中止 (全コマンド共通: 遠征/撤退/譲渡/売却/模擬訓練)
    for (const cmdId of [
      coms.coms.monsEnsei.id,
      coms.coms.monsTettai.id,
      coms.coms.monsAid.id,
      coms.coms.monsSell.id,
      coms.coms.monsTrain.id,
    ]) {
      executePetMonsterCommand(
        ctx,
        islA,
        { kind: cmdId, target: idB, x: 0, y: 0, arg: 0 },
        0,
      );
      const logs = popLast();
      expect(logs).toHaveLength(1);
      expect(logs[0].event.kind).toBe("qhako.monsterBattle");
      if (logs[0].event.kind === "qhako.monsterBattle") {
        expect(logs[0].event.eventKey).toBe("cancelNoMonster");
        expect(logs[0].event.comId).toBe(cmdId);
      }
      const raw = encodeLogEvent(logs[0].event);
      expect(formatLogText(raw, ja)).toContain(
        "怪獣がいないため中止されました",
      );
      expect(formatLogText(raw, en)).toContain("no pet monster");
    }

    // A・B に育成怪獣を孵化
    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsEgg.id, target: idA, x: 0, y: 0, arg: 0 },
      1000,
    );
    executePetMonsterCommand(
      ctx,
      islB,
      { kind: coms.coms.monsEgg.id, target: idB, x: 0, y: 0, arg: 0 },
      1000,
    );
    popLast();

    // 1) 模擬訓練 (monsTrain): 中止(餌なし) -> 成功(餌あり)
    islA.esa = 0;
    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsTrain.id, target: idA, x: 0, y: 0, arg: 0 },
      500,
    );
    let logs = popLast();
    expect(logs).toHaveLength(1);
    expect(logs[0].event).toMatchObject({
      kind: "qhako.monsterBattle",
      eventKey: "cancelNoEsa",
      comId: coms.coms.monsTrain.id,
    });
    expect(formatLogText(encodeLogEvent(logs[0].event), ja)).toContain(
      "餌が無いため中止されました",
    );
    expect(formatLogText(encodeLogEvent(logs[0].event), en)).toContain(
      "no monster feed",
    );

    islA.esa = 2;
    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsTrain.id, target: idA, x: 0, y: 0, arg: 0 },
      500,
    );
    logs = popLast();
    expect(logs).toHaveLength(1);
    expect(logs[0].event).toMatchObject({
      kind: "qhako.monsterBattle",
      eventKey: "exer",
      comId: coms.coms.monsTrain.id,
    });
    expect(formatLogText(encodeLogEvent(logs[0].event), ja)).toContain(
      "餌がなくなりました",
    );
    expect(formatLogText(encodeLogEvent(logs[0].event), en)).toContain(
      "feed was consumed",
    );

    // 2) 遠征 (monsEnsei): 中止3種 (自島 / 相手怪獣なし / 相手戦闘中) -> 成功
    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsEnsei.id, target: idA, x: 0, y: 0, arg: 0 },
      500,
    );
    logs = popLast();
    expect(logs).toHaveLength(1);
    expect(logs[0].event).toMatchObject({
      kind: "qhako.monsterBattle",
      eventKey: "cancelSelfTarget",
    });
    expect(formatLogText(encodeLogEvent(logs[0].event), ja)).toContain(
      "自分の島だったため中止されました",
    );

    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsEnsei.id, target: idC, x: 0, y: 0, arg: 0 },
      500,
    );
    logs = popLast();
    expect(logs).toHaveLength(1);
    expect(logs[0].event).toMatchObject({
      kind: "qhako.monsterBattle",
      eventKey: "cancelTargetNoMonster",
    });
    expect(formatLogText(encodeLogEvent(logs[0].event), ja)).toContain(
      "ターゲットに怪獣がいないか遠征中のため中止されました",
    );

    if (islB.petMonster) {
      islB.petMonster.targetId = idC;
    }
    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsEnsei.id, target: idB, x: 0, y: 0, arg: 0 },
      500,
    );
    logs = popLast();
    expect(logs).toHaveLength(1);
    expect(logs[0].event).toMatchObject({
      kind: "qhako.monsterBattle",
      eventKey: "cancelTargetInBattle",
    });
    expect(formatLogText(encodeLogEvent(logs[0].event), ja)).toContain(
      "ターゲットが戦闘中のため中止されました",
    );
    if (islB.petMonster) {
      islB.petMonster.targetId = undefined;
    }

    // 撤退 (monsTettai): 戦闘中でない中止
    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsTettai.id, target: idA, x: 0, y: 0, arg: 0 },
      0,
    );
    logs = popLast();
    expect(logs).toHaveLength(1);
    expect(logs[0].event).toMatchObject({
      kind: "qhako.monsterBattle",
      eventKey: "cancelNotInBattle",
    });
    expect(formatLogText(encodeLogEvent(logs[0].event), ja)).toContain(
      "戦闘中でないため中止されました",
    );

    // 遠征成功 (A -> B)
    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsEnsei.id, target: idB, x: 0, y: 0, arg: 0 },
      500,
    );
    logs = popLast();
    expect(logs).toHaveLength(1);
    expect(logs[0].event).toMatchObject({
      kind: "qhako.monsterBattle",
      eventKey: "ensei",
      island: "LogPetA",
      target: "LogPetB",
    });
    expect(logs[0].id1).toBe(idA);
    expect(logs[0].id2).toBe(idB);
    expect(formatLogText(encodeLogEvent(logs[0].event), ja)).toContain(
      "に出撃しました",
    );
    expect(formatLogText(encodeLogEvent(logs[0].event), en)).toContain(
      "sortied to",
    );

    // 戦闘中の売却中止
    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsSell.id, target: idA, x: 0, y: 0, arg: 0 },
      0,
    );
    logs = popLast();
    expect(logs).toHaveLength(1);
    expect(logs[0].event).toMatchObject({
      kind: "qhako.monsterBattle",
      eventKey: "cancelInBattle",
      comId: coms.coms.monsSell.id,
    });
    expect(formatLogText(encodeLogEvent(logs[0].event), ja)).toContain(
      "戦闘中のため中止されました",
    );

    // 3) 撤退成功 (A 撤退 -> A 逃走ログ + B 勝利ログの2件)
    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsTettai.id, target: idA, x: 0, y: 0, arg: 0 },
      0,
    );
    logs = popLast();
    expect(logs).toHaveLength(2);
    expect(logs[0].event).toMatchObject({
      kind: "qhako.monsterBattle",
      eventKey: "flee",
      island: "LogPetA",
      target: "LogPetB",
    });
    expect(logs[1].event).toMatchObject({
      kind: "qhako.monsterBattle",
      eventKey: "win",
      island: "LogPetB",
      target: "LogPetA",
    });
    expect(formatLogText(encodeLogEvent(logs[0].event), ja)).toContain(
      "戦いから逃げました",
    );
    expect(formatLogText(encodeLogEvent(logs[0].event), en)).toContain(
      "fled from battle",
    );
    expect(formatLogText(encodeLogEvent(logs[1].event), ja)).toContain(
      "勝利しました",
    );

    // 4) 譲渡 (monsAid): 相手に既に怪獣がいる中止 -> C へ譲渡成功
    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsAid.id, target: idB, x: 0, y: 0, arg: 0 },
      0,
    );
    logs = popLast();
    expect(logs).toHaveLength(1);
    expect(logs[0].event).toMatchObject({
      kind: "qhako.monsterBattle",
      eventKey: "cancelTargetHasMonster",
    });
    expect(formatLogText(encodeLogEvent(logs[0].event), ja)).toContain(
      "ターゲットに既に怪獣がいるため中止されました",
    );

    executePetMonsterCommand(
      ctx,
      islA,
      { kind: coms.coms.monsAid.id, target: idC, x: 0, y: 0, arg: 0 },
      0,
    );
    logs = popLast();
    expect(logs).toHaveLength(1);
    expect(logs[0].event).toMatchObject({
      kind: "qhako.monsterBattle",
      eventKey: "aid",
      island: "LogPetA",
      target: "LogPetC",
    });
    expect(logs[0].id1).toBe(idA);
    expect(logs[0].id2).toBe(idC);
    expect(formatLogText(encodeLogEvent(logs[0].event), ja)).toContain(
      "に怪獣を譲渡しました",
    );
    expect(formatLogText(encodeLogEvent(logs[0].event), en)).toContain(
      "transferred its pet monster",
    );

    // 5) 売却 (monsSell): C の怪獣売却成功
    executePetMonsterCommand(
      ctx,
      islC,
      { kind: coms.coms.monsSell.id, target: idC, x: 0, y: 0, arg: 0 },
      0,
    );
    logs = popLast();
    expect(logs).toHaveLength(1);
    expect(logs[0].event).toMatchObject({
      kind: "qhako.monsterBattle",
      eventKey: "sell",
      island: "LogPetC",
      comId: coms.coms.monsSell.id,
    });
    expect(formatLogText(encodeLogEvent(logs[0].event), ja)).toContain(
      "怪獣はいなくなりました",
    );
    expect(formatLogText(encodeLogEvent(logs[0].event), en)).toContain(
      "pet monster is gone",
    );
  });
});

describe("w2_02: Monster Cup history registration parity (hako-turn.cgi:311-316)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("records Monster Cup award in hako.history when a champion wins with >= 3 wins on a turnPrizeUnit turn", async () => {
    applyRuleset("qhako", { turnPrizeUnit: 100 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "CupWinner");
    const idB = await mustCreateIsland(hako, "CupRunner");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    for (const isl of [islA, islB]) {
      isl.money = 10000;
      isl.food = 10000;
      isl.lands[0][0] = { kind: LandKind.Town, value: 100 };
    }

    islA.petMonster = {
      name: "WinnerPet",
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
      wins: 2,
      winh: 2,
      loses: 0,
    } as PetMonsterExt;
    islB.petMonster = {
      name: "RunnerPet",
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
      wins: 1,
      winh: 1,
      loses: 0,
    } as PetMonsterExt;

    const safeRand = (n: number) => (n > 0 ? n - 1 : 0);

    // 2勝では怪獣杯未受賞のため history.prize (prizeKind=12) は追加されない
    hako.islandTurn = 99;
    hako.history = [];
    turnMain(hako, { random: safeRand });
    expect(islA.presents[MONSTER_CUP_PRESENT_SLOT]).toBe(0);
    expect(
      hako.history.some((entry) => {
        const ev = parseHistoryEvent(entry.log);
        return (
          ev?.kind === "history.prize" &&
          ev.prizeKind === MONSTER_CUP_PRIZE_KIND
        );
      }),
    ).toBe(false);

    // 3勝以上で怪獣杯受賞: presents[10]++ とともに hako.history に history.prize (prizeKind=12) が登録される
    (islA.petMonster as PetMonsterExt).winh = 3;
    hako.islandTurn = 199;
    hako.history = [];
    turnMain(hako, { random: safeRand });
    expect(islA.presents[MONSTER_CUP_PRESENT_SLOT]).toBe(1);

    const cupHistoryEntry = hako.history.find((entry) => {
      const ev = parseHistoryEvent(entry.log);
      return (
        ev?.kind === "history.prize" && ev.prizeKind === MONSTER_CUP_PRIZE_KIND
      );
    });
    expect(cupHistoryEntry).toBeDefined();
    expect(cupHistoryEntry?.turn).toBe(200);
    expect(parseHistoryEvent(cupHistoryEntry?.log ?? "")).toEqual({
      v: 1,
      kind: "history.prize",
      island: islA.name,
      prizeKind: MONSTER_CUP_PRIZE_KIND,
    });
    expect(formatHistoryText(cupHistoryEntry?.log ?? "", ja)).toContain(
      "怪獣杯",
    );
    expect(formatHistoryText(cupHistoryEntry?.log ?? "", en)).toContain(
      "Monster Cup",
    );
  });
});

describe("w3_05: Monster battle ongoing recovery (sp === 11) prioritizes defender (hako-turn.cgi:6529-6545, 6852-6871)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("heals only the defender when both expedition and defender have sp === 11, and heals expedition when only expedition has sp === 11", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ExpHealIsl");
    const idB = await mustCreateIsland(hako, "DefHealIsl");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    // 1) 両者 sp === 11 のミラーマッチ: 同速 (noAttack) で戦闘継続し、防衛側 (islB) のみ HP+5 回復
    islA.petMonster = {
      name: "ExpHealer",
      imageUrl: "",
      kind: 30,
      hp: 20,
      maxHp: 40,
      atk: 5,
      def: 5,
      spd: 10,
      skl: 10,
      exp: 0,
      stage: 5,
      special: 11,
      away: true,
      targetId: idB,
      wins: 0,
      winh: 0,
      loses: 0,
    } as PetMonsterExt;
    islB.petMonster = {
      name: "DefHealer",
      imageUrl: "",
      kind: 30,
      hp: 20,
      maxHp: 40,
      atk: 5,
      def: 5,
      spd: 10,
      skl: 10,
      exp: 0,
      stage: 5,
      special: 11,
      away: false,
      targetId: idA,
      wins: 0,
      winh: 0,
      loses: 0,
    } as PetMonsterExt;

    const mirrorLogs: Array<{
      kind: string;
      eventKey?: string;
      island?: string;
      target?: string;
      monsterName?: string;
      amount?: number;
    }> = [];
    const { ctx: mirrorCtx } = makeTestCtx(hako, 15, () => 0);
    mirrorCtx.logEvent = (event) => {
      mirrorLogs.push(event as (typeof mirrorLogs)[number]);
    };

    processPetMonsterBattles(mirrorCtx, hako, () => 0);

    expect(islB.petMonster.hp).toBe(25);
    expect(islA.petMonster.hp).toBe(20);
    const recoverEvents = mirrorLogs.filter(
      (e) => e.kind === "qhako.monsterBattle" && e.eventKey === "recover",
    );
    expect(recoverEvents).toHaveLength(1);
    expect(recoverEvents[0]?.island).toBe(islB.name);
    expect(recoverEvents[0]?.target).toBe(islA.name);
    expect(recoverEvents[0]?.monsterName).toBe("DefHealer");
    expect(recoverEvents[0]?.amount).toBe(5);

    // 2) 遠征側のみ sp === 11 の場合は遠征側が HP+5 回復
    islB.petMonster.kind = 1;
    islB.petMonster.special = 0;
    // MONSTER_BATTLE_AGI[30](9) + 10 === MONSTER_BATTLE_AGI[1](5) + 14 で同速 (noAttack)
    islB.petMonster.spd = 14;
    islA.petMonster.hp = 20;
    islB.petMonster.hp = 20;

    const expOnlyLogs: typeof mirrorLogs = [];
    const { ctx: expOnlyCtx } = makeTestCtx(hako, 16, () => 0);
    expOnlyCtx.logEvent = (event) => {
      expOnlyLogs.push(event as (typeof mirrorLogs)[number]);
    };

    processPetMonsterBattles(expOnlyCtx, hako, () => 0);

    expect(islA.petMonster.hp).toBe(25);
    expect(islB.petMonster.hp).toBe(20);
    const expRecoverEvents = expOnlyLogs.filter(
      (e) => e.kind === "qhako.monsterBattle" && e.eventKey === "recover",
    );
    expect(expRecoverEvents).toHaveLength(1);
    expect(expRecoverEvents[0]?.island).toBe(islA.name);
    expect(expRecoverEvents[0]?.monsterName).toBe("ExpHealer");
    expect(expRecoverEvents[0]?.amount).toBe(5);
  });
});

describe("w4_02: KInora cross-island flight single random draw parity (hako-turn.cgi:10146-10167)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("falls back to self-island jump without re-drawing when a UN-protected island or self island is drawn", async () => {
    applyRuleset("qhako", { unProtectionTurns: 100 });
    const hako = new Hakojima();
    const idSelf = await mustCreateIsland(hako, "KinoraSelf");
    const idProtected = await mustCreateIsland(hako, "KinoraProtected");
    const idEligible = await mustCreateIsland(hako, "KinoraEligible");
    const islSelf = getIsland(hako, idSelf);
    const islProtected = getIsland(hako, idProtected);
    const islEligible = getIsland(hako, idEligible);

    // 自島・通常他島は保護対象外、保護国は途上国 (turnsu + evil < 100)
    islSelf.turnsu = 100;
    islSelf.evil = 100;
    islProtected.turnsu = 10;
    islProtected.evil = 10;
    islEligible.turnsu = 100;
    islEligible.evil = 100;

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islSelf.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        islProtected.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        islEligible.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        rpx.push(x);
        rpy.push(y);
      }
    }

    // 1) 保護国 (index 1) がランダム抽出された場合、islEligible へ再抽選せず自島内ジャンプへフォールバック
    spawnKInoraMultiHex(islSelf, 3, 3, 0, 20);
    const { ctx: ctxProt, events: evProt } = makeTestCtx(hako, 20, (n) =>
      n === settings.islandSize ? 8 : n === hako.islands.length ? 1 : 0,
    );
    processQhakoMonsters(ctxProt, hako, islSelf, rpx, rpy);

    expect(islSelf.lands[8][8].kind).toBe(LandKind.KInora);
    expect(bigMonsterSpec(islSelf.lands[8][8].value).limit).toBe(0);
    expect(
      islProtected.lands.some((col) =>
        col.some((c) => c.kind === LandKind.KInora),
      ),
    ).toBe(false);
    expect(
      islEligible.lands.some((col) =>
        col.some((c) => c.kind === LandKind.KInora),
      ),
    ).toBe(false);
    expect(
      evProt.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "kinoraJump",
      ),
    ).toBe(true);
    expect(
      evProt.some(
        (e) =>
          e.kind === "qhako.event" &&
          (e.eventKey === "kinoraFly" || e.eventKey === "kinoraArrive"),
      ),
    ).toBe(false);

    // 2) 自島 (index 0) がランダム抽出された場合も Perl L10148-10160 準拠で自島除外せず飛来処理（limit=5, kinoraFly+kinoraArrive）
    const { ctx: ctxSelf, events: evSelf } = makeTestCtx(hako, 21, (n) =>
      n === settings.islandSize ? 4 : n === hako.islands.length ? 0 : 0,
    );
    processQhakoMonsters(ctxSelf, hako, islSelf, rpx, rpy);

    expect(islSelf.lands[4][4].kind).toBe(LandKind.KInora);
    expect(bigMonsterSpec(islSelf.lands[4][4].value).limit).toBe(5);
    expect(
      islEligible.lands.some((col) =>
        col.some((c) => c.kind === LandKind.KInora),
      ),
    ).toBe(false);
    expect(
      evSelf.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "kinoraFly",
      ),
    ).toBe(true);
    expect(
      evSelf.some(
        (e) =>
          e.kind === "qhako.event" &&
          e.eventKey === "kinoraArrive" &&
          e.landKind !== undefined,
      ),
    ).toBe(true);

    // 3) 飛来可能な通常他島 (index 2) がランダム抽出された場合は正常に他島へ飛来する
    clearKInoraMultiHex(islSelf);
    spawnKInoraMultiHex(islSelf, 4, 4, 0, 20);
    const { ctx: ctxFly, events: evFly } = makeTestCtx(hako, 22, (n) =>
      n === settings.islandSize ? 7 : n === hako.islands.length ? 2 : 0,
    );
    processQhakoMonsters(ctxFly, hako, islSelf, rpx, rpy);

    expect(islEligible.lands[7][7].kind).toBe(LandKind.KInora);
    expect(bigMonsterSpec(islEligible.lands[7][7].value).limit).toBe(5);
    expect(
      islSelf.lands.some((col) => col.some((c) => c.kind === LandKind.KInora)),
    ).toBe(false);
    expect(
      evFly.some((e) => e.kind === "qhako.event" && e.eventKey === "kinoraFly"),
    ).toBe(true);
    expect(
      evFly.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "kinoraArrive",
      ),
    ).toBe(true);
  });
});

describe("w4_03: moveMonsterStep event logging parity (hako-turn.cgi:10280, 10361-10388, 10397-10455)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  function makeGridCoords(): { rpx: number[]; rpy: number[] } {
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }
    return { rpx, rpy };
  }

  function resetIslandLand(
    isl: ReturnType<typeof getIsland>,
    fillKind: LandKind = LandKind.Sea,
  ): void {
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: fillKind, value: 0 };
      }
    }
  }

  function makeLogCtx(
    hako: Hakojima,
    turn: number,
    random: (n: number) => number,
  ) {
    const events: Parameters<TurnContext["logEvent"]>[0][] = [];
    const { ctx } = makeTestCtx(hako, turn, random);
    ctx.logEvent = (event) => {
      events.push(event);
    };
    return { ctx, events };
  }

  it("logs monsterSplit, deathtrapResist/Damage (Lv1/Lv2), self-destruct, money drop, Rich vanish/income/weaken, Gluttoness eat, Camouflage hidden coords, normal trample, and Osen mutation", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0, disMonster: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "LogMons");
    const isl = getIsland(hako, id);
    isl.turnsu = 100;
    isl.evil = 100;
    const { rpx, rpy } = makeGridCoords();
    const dest = stepHex(5, 5, 1);

    // 1) 分裂いのら(27): 分裂ログ (monsterSplit) + 踏破ログ (growth.monsterTrample)
    resetIslandLand(isl);
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(27, 4),
    };
    isl.lands[dest.sx][dest.sy] = { kind: LandKind.Plains, value: 0 };
    const { ctx: ctxSplit, events: evSplit } = makeLogCtx(hako, 11, () => 0);
    processQhakoMonsters(ctxSplit, hako, isl, rpx, rpy);
    expect(
      evSplit.some(
        (e) =>
          e.kind === "qhako.event" &&
          e.eventKey === "monsterSplit" &&
          Array.isArray(e.point) &&
          e.point[0] === 5 &&
          e.point[1] === 5,
      ),
    ).toBe(true);
    expect(
      evSplit.some(
        (e) =>
          e.kind === "growth.monsterTrample" &&
          e.monsterKind === 27 &&
          e.point[0] === dest.sx &&
          e.point[1] === dest.sy,
      ),
    ).toBe(true);

    // 2a) デストラップ Lv2 耐性 (反撃いのら kind=18) -> deathtrapResist
    resetIslandLand(isl);
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(18, 4),
    };
    isl.lands[dest.sx][dest.sy] = { kind: LandKind.Deathtrap, value: 2 };
    const { ctx: ctxDt2Res, events: evDt2Res } = makeLogCtx(hako, 11, () => 0);
    processQhakoMonsters(ctxDt2Res, hako, isl, rpx, rpy);
    expect(
      evDt2Res.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "deathtrapResist",
      ),
    ).toBe(true);

    // 2b) デストラップ Lv2 ダメージ生存 (hp=5 > 3) -> deathtrapDamage
    resetIslandLand(isl);
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 5),
    };
    isl.lands[dest.sx][dest.sy] = { kind: LandKind.Deathtrap, value: 2 };
    const { ctx: ctxDt2Dmg, events: evDt2Dmg } = makeLogCtx(hako, 12, () => 0);
    processQhakoMonsters(ctxDt2Dmg, hako, isl, rpx, rpy);
    expect(
      evDt2Dmg.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "deathtrapDamage",
      ),
    ).toBe(true);
    expect(monsterSpec(isl.lands[dest.sx][dest.sy].value).hp).toBe(2);

    // 2c) デストラップ Lv1 耐性 (ミサイル過多怪獣 kind=17) -> deathtrapResist
    resetIslandLand(isl);
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(17, 3),
    };
    isl.lands[dest.sx][dest.sy] = { kind: LandKind.Deathtrap, value: 1 };
    const { ctx: ctxDt1Res, events: evDt1Res } = makeLogCtx(hako, 13, () => 0);
    processQhakoMonsters(ctxDt1Res, hako, isl, rpx, rpy);
    expect(
      evDt1Res.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "deathtrapResist",
      ),
    ).toBe(true);

    // 2d) デストラップ Lv1 ダメージ生存 (hp=2 > 1) -> deathtrapDamage
    resetIslandLand(isl);
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 2),
    };
    isl.lands[dest.sx][dest.sy] = { kind: LandKind.Deathtrap, value: 1 };
    const { ctx: ctxDt1Dmg, events: evDt1Dmg } = makeLogCtx(hako, 14, () => 0);
    processQhakoMonsters(ctxDt1Dmg, hako, isl, rpx, rpy);
    expect(
      evDt1Dmg.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "deathtrapDamage",
      ),
    ).toBe(true);
    expect(monsterSpec(isl.lands[dest.sx][dest.sy].value).hp).toBe(1);

    // 3a) タイムボカン(17) 自爆 (random(5) === 0) -> monsterSelfDestruct
    resetIslandLand(isl);
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(17, 3),
    };
    isl.lands[dest.sx][dest.sy] = { kind: LandKind.Plains, value: 0 };
    const { ctx: ctxTb, events: evTb } = makeLogCtx(hako, 15, () => 0);
    processQhakoMonsters(ctxTb, hako, isl, rpx, rpy);
    expect(
      evTb.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "monsterSelfDestruct",
      ),
    ).toBe(true);

    // 3b) カネゴン(23) 自爆 (random(25) === 0) -> monsterSelfDestruct
    resetIslandLand(isl);
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(23, 3),
    };
    isl.lands[dest.sx][dest.sy] = { kind: LandKind.Plains, value: 0 };
    const { ctx: ctxKngBoom, events: evKngBoom } = makeLogCtx(
      hako,
      16,
      () => 0,
    );
    processQhakoMonsters(ctxKngBoom, hako, isl, rpx, rpy);
    expect(
      evKngBoom.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "monsterSelfDestruct",
      ),
    ).toBe(true);

    // 3c) カネゴン(23) 資金収入 (1000億) -> monsterMoneyDrop(amount=1000)
    resetIslandLand(isl);
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(23, 3),
    };
    isl.lands[dest.sx][dest.sy] = { kind: LandKind.Plains, value: 0 };
    const { ctx: ctxKngMoney, events: evKngMoney } = makeLogCtx(
      hako,
      17,
      (n) => (n === 25 ? 1 : 0),
    );
    processQhakoMonsters(ctxKngMoney, hako, isl, rpx, rpy);
    expect(
      evKngMoney.some(
        (e) =>
          e.kind === "qhako.event" &&
          e.eventKey === "monsterMoneyDrop" &&
          e.amount === 1000,
      ),
    ).toBe(true);

    // 4a) リッチいのら(24) 自然消滅 (hp=1, random(4)===0) -> growth.monsterTrample + monsterVanish
    resetIslandLand(isl);
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(24, 1),
    };
    isl.lands[dest.sx][dest.sy] = { kind: LandKind.Plains, value: 0 };
    const { ctx: ctxRichVan, events: evRichVan } = makeLogCtx(
      hako,
      18,
      () => 0,
    );
    processQhakoMonsters(ctxRichVan, hako, isl, rpx, rpy);
    expect(
      evRichVan.some(
        (e) => e.kind === "growth.monsterTrample" && e.monsterKind === 24,
      ),
    ).toBe(true);
    expect(
      evRichVan.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "monsterVanish",
      ),
    ).toBe(true);

    // 4b) リッチいのら(24) 2000億収入 (hp=1, random(4)!==0) -> monsterMoneyDrop(amount=2000)
    resetIslandLand(isl);
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(24, 1),
    };
    isl.lands[dest.sx][dest.sy] = { kind: LandKind.Plains, value: 0 };
    const { ctx: ctxRich2000, events: evRich2000 } = makeLogCtx(
      hako,
      19,
      (n) => (n === 4 ? 1 : 0),
    );
    processQhakoMonsters(ctxRich2000, hako, isl, rpx, rpy);
    expect(
      evRich2000.some(
        (e) =>
          e.kind === "qhako.event" &&
          e.eventKey === "monsterMoneyDrop" &&
          e.amount === 2000,
      ),
    ).toBe(true);

    // 4c) リッチいのら(24) 500億収入 + 弱体化 (hp=3, random(4)===0) -> monsterMoneyDrop(500) + monsterWeaken
    resetIslandLand(isl);
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(24, 3),
    };
    isl.lands[dest.sx][dest.sy] = { kind: LandKind.Plains, value: 0 };
    const { ctx: ctxRich500, events: evRich500 } = makeLogCtx(
      hako,
      20,
      () => 0,
    );
    processQhakoMonsters(ctxRich500, hako, isl, rpx, rpy);
    expect(
      evRich500.some(
        (e) =>
          e.kind === "qhako.event" &&
          e.eventKey === "monsterMoneyDrop" &&
          e.amount === 500,
      ),
    ).toBe(true);
    expect(
      evRich500.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "monsterWeaken",
      ),
    ).toBe(true);

    // 5) グラテネスいのら(22): 移動ログ + 食料消費ログ (monsterEatFood)
    resetIslandLand(isl);
    isl.food = 100000;
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(22, 3),
    };
    isl.lands[dest.sx][dest.sy] = { kind: LandKind.Plains, value: 0 };
    const { ctx: ctxGlut, events: evGlut } = makeLogCtx(hako, 21, () => 0);
    processQhakoMonsters(ctxGlut, hako, isl, rpx, rpy);
    expect(
      evGlut.some(
        (e) => e.kind === "growth.monsterTrample" && e.monsterKind === 22,
      ),
    ).toBe(true);
    expect(
      evGlut.some(
        (e) =>
          e.kind === "qhako.event" &&
          e.eventKey === "monsterEatFood" &&
          e.amount === 5000,
      ),
    ).toBe(true);

    // 6) 迷彩いのら(26): 座標秘匿移動ログ (?, ?)
    resetIslandLand(isl);
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(26, 3),
    };
    isl.lands[dest.sx][dest.sy] = { kind: LandKind.Plains, value: 0 };
    const { ctx: ctxCamo, events: evCamo } = makeLogCtx(hako, 22, () => 0);
    processQhakoMonsters(ctxCamo, hako, isl, rpx, rpy);
    const camoEv = evCamo.find(
      (e) => e.kind === "qhako.event" && e.eventKey === "monsterMoveHidden",
    );
    expect(camoEv).toBeDefined();
    expect(camoEv && camoEv.kind === "qhako.event" ? camoEv.point : null).toBe(
      "hidden",
    );
    expect(evCamo.some((e) => e.kind === "growth.monsterTrample")).toBe(false);
    if (camoEv) {
      const encodedCamo = encodeLogEvent(camoEv);
      const jaCamo = formatLogText(encodedCamo, ja);
      const enCamo = formatLogText(encodedCamo, en);
      expect(jaCamo).toContain("(?, ?)");
      expect(enCamo).toContain("(?, ?)");
      expect(jaCamo).not.toContain(`(${dest.sx}, ${dest.sy})`);
      expect(enCamo).not.toContain(`(${dest.sx}, ${dest.sy})`);
    }

    // 7) 通常怪獣(kind=1): 踏破移動ログ (growth.monsterTrample)
    resetIslandLand(isl);
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    isl.lands[dest.sx][dest.sy] = { kind: LandKind.Town, value: 30 };
    const { ctx: ctxNorm, events: evNorm } = makeLogCtx(hako, 23, () => 0);
    processQhakoMonsters(ctxNorm, hako, isl, rpx, rpy);
    expect(
      evNorm.some(
        (e) =>
          e.kind === "growth.monsterTrample" &&
          e.monsterKind === 1 &&
          e.landKind === LandKind.Town &&
          e.point[0] === dest.sx &&
          e.point[1] === dest.sy,
      ),
    ).toBe(true);

    // 8) 汚染土壌による特殊変異 (クジラ kind=6, special=4(偶数硬化) なので奇数ターン -> イダテン kind=13): 踏破 + osenMonsterMutate
    resetIslandLand(isl);
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(6, 5),
    };
    isl.lands[dest.sx][dest.sy] = { kind: LandKind.Osen, value: 2 };
    const { ctx: ctxOsen, events: evOsen } = makeLogCtx(hako, 25, () => 0);
    processQhakoMonsters(ctxOsen, hako, isl, rpx, rpy);
    expect(monsterSpec(isl.lands[dest.sx][dest.sy].value).kind).toBe(13);
    expect(
      evOsen.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "osenMonsterMutate",
      ),
    ).toBe(true);

    // 9) 全追加イベントキーが日英ロケールで生キー名のままにならず正常フォーマットされること
    const newKeys = [
      "monsterSplit",
      "deathtrapResist",
      "deathtrapDamage",
      "monsterSelfDestruct",
      "monsterMoneyDrop",
      "monsterVanish",
      "monsterWeaken",
      "monsterEatFood",
      "monsterMoveHidden",
      "osenMonsterMutate",
    ];
    for (const key of newKeys) {
      const encoded = encodeLogEvent({
        v: 1,
        kind: "qhako.event",
        eventKey: key,
        island: isl.name,
        point: key === "monsterMoveHidden" ? "hidden" : [dest.sx, dest.sy],
        ...(key === "monsterMoneyDrop" ? { amount: 1000 } : {}),
      });
      for (const locale of [ja, en]) {
        const text = formatLogText(encoded, locale);
        expect(text.length).toBeGreaterThan(0);
        expect(text).not.toContain(key);
        expect(text).not.toContain("undefined");
      }
    }
  });
});

describe("qhako 5.54 parity (グラテネスいのら食料消費 0 クランプ除去 w4_03)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("allows island.food to go negative (-500 from 500) when Gluttoness Inora (22) eats food (Perl hako-turn.cgi:10435-10437)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "GluttonStarve");
    const isl = getIsland(hako, id);
    if (!isl) throw new Error("missing island");

    isl.turnsu = 100;
    isl.evil = 10;
    isl.food = 500;

    const size = settings.islandSize;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }

    isl.lands[4][4] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(22, 3),
    };
    const dest = stepHex(4, 4, 2);
    (isl as typeof isl & { manipulate?: number }).manipulate = 2;

    const { rpx, rpy } = makePoints();
    const { ctx } = makeTestCtx(hako, 10, () => 0);
    processQhakoMonsters(ctx, hako, isl, rpx, rpy);

    expect(isl.lands[4][4].kind).toBe(LandKind.Waste);
    expect(isl.lands[dest.sx][dest.sy].kind).toBe(LandKind.Monster);
    expect(isl.food).toBe(-500);
  });
});

describe("qhako 5.54 parity (怪獣転移失敗時の warpMonsterMiss ログ出力と転移装置座標 w4_03)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("logs warpMonsterMiss with warp device coords [sx, sy] on missing target, UN protection, and no available landing hex (Perl hako-turn.cgi:10389-10396)", async () => {
    applyRuleset("qhako", { unProtectionTurns: 30 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "WarpMissSrc");
    const idB = await mustCreateIsland(hako, "WarpMissDst");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    if (!islA || !islB) throw new Error("missing islands");

    islA.turnsu = 100;
    islA.evil = 10;

    const size = settings.islandSize;
    const resetBoards = () => {
      for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
          islA.lands[x][y] = { kind: LandKind.Sea, value: 0 };
          islB.lands[x][y] = { kind: LandKind.Mountain, value: 0 };
        }
      }
    };

    const { rpx, rpy } = makePoints();
    const warpPt = stepHex(4, 4, 2);

    type MissLog = {
      kind: string;
      eventKey?: string;
      island?: string;
      point?: [number, number];
    };

    const runCase = (targetId: number, turn: number) => {
      islA.lands[4][4] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(1, 3),
      };
      islA.lands[warpPt.sx][warpPt.sy] = {
        kind: LandKind.Warp,
        value: targetId,
      };
      (islA as typeof islA & { manipulate?: number }).manipulate = 2;

      const logs: MissLog[] = [];
      const { ctx } = makeTestCtx(hako, turn, () => 0);
      ctx.logEvent = (event) => {
        logs.push(event as MissLog);
      };
      processQhakoMonsters(ctx, hako, islA, rpx, rpy);
      return logs.filter(
        (e) => e.kind === "qhako.event" && e.eventKey === "warpMonsterMiss",
      );
    };

    // 1) 相手島不在: Perl warp() は 0 を返し、転移装置を復元しつつ warpMonsterMiss は出力しない
    resetBoards();
    const missingLogs = runCase(9999, 30);
    expect(missingLogs).toHaveLength(0);
    expect(islA.lands[warpPt.sx][warpPt.sy].kind).toBe(LandKind.Warp);

    // 2) 相手島が国連保護中 (turnsu + evil < unProtectionTurns): warp() は 0 を返し、warpMonsterMiss なし
    resetBoards();
    islB.turnsu = 10;
    islB.evil = 5;
    const unProtectedLogs = runCase(idB, 31);
    expect(unProtectedLogs).toHaveLength(0);
    expect(islA.lands[warpPt.sx][warpPt.sy].kind).toBe(LandKind.Warp);

    // 3) 転移先装置の周囲に空きマスなし（周囲すべて Mountain）: warp() === 1 で warpMonsterMiss 出力 & 怪獣残留
    resetBoards();
    islB.turnsu = 100;
    islB.evil = 10;
    islB.lands[6][6] = { kind: LandKind.Warp, value: idA };
    const noSpaceLogs = runCase(idB, 32);
    expect(noSpaceLogs).toHaveLength(1);
    expect(noSpaceLogs[0]).toMatchObject({
      island: islA.name,
      point: [warpPt.sx, warpPt.sy],
    });
    expect(islA.lands[warpPt.sx][warpPt.sy].kind).toBe(LandKind.Monster);
  });

  it("checks Amusement earthquake suppression using epicenter x as chkAround range (Perl hako-turn.cgi:5832)", async () => {
    applyRuleset("qhako", {
      disEarthquake: 0,
      disTsunami: 0,
      disMonster: 0,
      disFalldown: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
    });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "AmusementEqIsl");
    const isl = getIsland(hako, id);
    const { rpx, rpy } = makePoints();

    const resetBoard = () => {
      isl.food = 10000;
      isl.money = 10000;
      isl.weather = 1114;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Plains, value: 0 };
        }
      }
    };

    const runEq = (ex: number, ey: number, turn: number) => {
      const { ctx, events } = makeTestCtx(hako, turn, () => 0);
      processIslandDisastersAndPrizes(
        ctx,
        isl,
        rpx,
        rpy,
        { kind: 1, x: ex, y: ey },
        true,
      );
      return events.some((e) => e.kind === "disaster.earthquakeStart");
    };

    // 1) ex=0: chkAround(..., 0) は 0 マス判定なので震源に遊園地があっても地震が発生する
    resetBoard();
    isl.lands[0][5] = { kind: LandKind.Amusement, value: 0 };
    expect(runEq(0, 5, 40)).toBe(true);

    // 2) ex=1: i=0 (震源自身) のみ判定。震源に遊園地があれば不発、隣接1hexだけでは発生
    resetBoard();
    isl.lands[1][5] = { kind: LandKind.Amusement, value: 0 };
    expect(runEq(1, 5, 41)).toBe(false);

    resetBoard();
    const adj1 = stepHex(1, 5, 1);
    isl.lands[adj1.sx][adj1.sy] = { kind: LandKind.Amusement, value: 0 };
    expect(runEq(1, 5, 42)).toBe(true);

    // 3) ex=7: 周囲1hex (i=0..6) のみ判定。1hex以内は不発、2hex先(i=10)は範囲外で発生
    resetBoard();
    const near7 = stepHex(7, 5, 6);
    isl.lands[near7.sx][near7.sy] = { kind: LandKind.Amusement, value: 0 };
    expect(runEq(7, 5, 43)).toBe(false);

    resetBoard();
    const far7 = stepHex(7, 5, 10);
    isl.lands[far7.sx][far7.sy] = { kind: LandKind.Amusement, value: 0 };
    expect(runEq(7, 5, 44)).toBe(true);

    // 4) ex=islandSize-1 (例: 15): 2hex先 (i=14 < ex) が判定対象となり不発
    resetBoard();
    const maxEx = settings.islandSize - 1;
    const nearMax = stepHex(maxEx, 5, 14); // i=14 (2hex西寄り) < maxEx
    isl.lands[nearMax.sx][nearMax.sy] = { kind: LandKind.Amusement, value: 0 };
    expect(runEq(maxEx, 5, 45)).toBe(false);
  });

  it("avoids duplicate tsunami start logs on sea-epicenter earthquake and separates partial damage vs collapse tsunamiHit logs (Perl hako-turn.cgi:5926-5977)", async () => {
    applyRuleset("qhako", {
      disEarthquake: 0,
      disTsunami: 0,
      disMonster: 0,
      disFalldown: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
    });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "TsunamiLogIsl");
    const isl = getIsland(hako, id);
    const { rpx, rpy } = makePoints();

    const makeAllSeaBoard = () => {
      isl.food = 10000;
      isl.money = 10000;
      isl.weather = 1114;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
        }
      }
    };

    // 1) 海震源地震 -> 大津波連動: quakeTsunami のみ出力され disaster.tsunamiStart が重複しない
    makeAllSeaBoard();
    const { ctx: ctxQuake, events: evQuake } = makeTestCtx(hako, 50, () => 0);
    processIslandDisastersAndPrizes(
      ctxQuake,
      isl,
      rpx,
      rpy,
      { kind: 1, x: 5, y: 5 },
      true,
    );
    expect(
      evQuake.filter(
        (e) => e.kind === "qhako.event" && e.eventKey === "quakeTsunami",
      ),
    ).toHaveLength(1);
    expect(
      evQuake.filter((e) => e.kind === "disaster.tsunamiStart"),
    ).toHaveLength(0);

    // 2) 通常津波 (制裁2): disaster.tsunamiStart のみ出力され quakeTsunami は出ない
    //    同時に一部損壊 (Town>=60, Base>0, Farm>10, Factory>30, Port>40) と
    //    壊滅 (Town<60, 養殖場 Sea>=10) の tsunamiHit ログの damaged フラグを検証
    makeAllSeaBoard();
    isl.lands[2][2] = { kind: LandKind.Town, value: 100 }; // 一部損壊
    isl.lands[4][2] = { kind: LandKind.Base, value: 20 }; // 一部損壊
    isl.lands[6][2] = { kind: LandKind.Farm, value: 30 }; // 一部損壊
    isl.lands[8][2] = { kind: LandKind.Factory, value: 50 }; // 一部損壊
    isl.lands[10][2] = { kind: LandKind.Port, value: 60 }; // 一部損壊
    isl.lands[2][6] = { kind: LandKind.Town, value: 40 }; // 壊滅 -> Waste
    isl.lands[6][6] = { kind: LandKind.Sea, value: 20 }; // 養殖場壊滅 -> Sea(1)

    const { ctx: ctxTsunami, events: evTsunami } = makeTestCtx(
      hako,
      51,
      () => 0,
    );
    processIslandDisastersAndPrizes(
      ctxTsunami,
      isl,
      rpx,
      rpy,
      { kind: 2, x: 0, y: 0 },
      true,
    );

    expect(
      evTsunami.filter((e) => e.kind === "disaster.tsunamiStart"),
    ).toHaveLength(1);
    expect(
      evTsunami.filter(
        (e) => e.kind === "qhako.event" && e.eventKey === "quakeTsunami",
      ),
    ).toHaveLength(0);

    const hits = evTsunami.filter((e) => e.kind === "disaster.tsunamiHit");
    const findHit = (px: number, py: number) =>
      hits.find(
        (e) => Array.isArray(e.point) && e.point[0] === px && e.point[1] === py,
      );

    // 一部損壊 5種: damaged === true、地形維持
    for (const [px, py, expectedKind] of [
      [2, 2, LandKind.Town],
      [4, 2, LandKind.Base],
      [6, 2, LandKind.Farm],
      [8, 2, LandKind.Factory],
      [10, 2, LandKind.Port],
    ] as const) {
      const hit = findHit(px, py);
      expect(hit).toBeDefined();
      expect(hit?.damaged).toBe(true);
      expect(isl.lands[px][py].kind).toBe(expectedKind);
    }

    // 壊滅 2種: damaged が付かず Waste / Sea(1) に変化
    const townCollapse = findHit(2, 6);
    expect(townCollapse).toBeDefined();
    expect(townCollapse?.damaged).toBeUndefined();
    expect(isl.lands[2][6]).toEqual({ kind: LandKind.Waste, value: 0 });

    const fishCollapse = findHit(6, 6);
    expect(fishCollapse).toBeDefined();
    expect(fishCollapse?.damaged).toBeUndefined();
    expect(isl.lands[6][6]).toEqual({ kind: LandKind.Sea, value: 1 });
  });
});

describe("qhako parity w2_10: pet monster default name and esaKind===1 stage reset", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("initializes monsEgg with default name 'いのら(名前未設定)' and stage=0, and resets pet.stage=0 (and unset name) on monsFeed esaKind===1 (Perl hako-turn.cgi:4257,4294-4297)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "PetInoraIsl");
    const isl = getIsland(hako, id);
    isl.money = 20000;
    const { ctx } = makeTestCtx(hako, 10, () => 0);

    // 1) 怪獣エッグ購入: デフォルト名 "いのら(名前未設定)", kind=1, stage=0
    const rEgg = executePetMonsterCommand(
      ctx,
      isl,
      { kind: coms.coms.monsEgg.id, target: id, x: 0, y: 0, arg: 0 },
      1000,
    );
    expect(rEgg).toBe(1);
    expect(isl.petMonster?.name).toBe("いのら(名前未設定)");
    expect(isl.petMonster?.kind).toBe(1);
    expect(isl.petMonster?.stage).toBe(0);

    // 2) 高段階へ進化後に esaKind === 1（いのら）を与えると kind=1, stage=0 へ戻り、設定済み名は保持される
    if (!isl.petMonster) throw new Error("petMonster missing");
    isl.petMonster.kind = 10;
    isl.petMonster.stage = 5;
    isl.petMonster.name = "カスタム怪獣";
    isl.esa = 1;
    const rFeedNamed = executePetMonsterCommand(
      ctx,
      isl,
      { kind: coms.coms.monsFeed.id, target: id, x: 0, y: 0, arg: 0 },
      500,
    );
    expect(rFeedNamed).toBe(1);
    expect(isl.petMonster.kind).toBe(1);
    expect(isl.petMonster.stage).toBe(0);
    expect(isl.petMonster.name).toBe("カスタム怪獣");
    expect(isl.esa).toBe(0);

    // 3) 名前未設定（空文字）の状態で esaKind === 1 を与えると stage=0 かつ "いのら(名前未設定)" に補完される
    isl.petMonster.kind = 7;
    isl.petMonster.stage = 4;
    isl.petMonster.name = "";
    isl.esa = 1;
    const rFeedUnnamed = executePetMonsterCommand(
      ctx,
      isl,
      { kind: coms.coms.monsFeed.id, target: id, x: 0, y: 0, arg: 0 },
      500,
    );
    expect(rFeedUnnamed).toBe(1);
    expect(isl.petMonster.kind).toBe(1);
    expect(isl.petMonster.stage).toBe(0);
    expect(isl.petMonster.name).toBe("いのら(名前未設定)");
    expect(isl.esa).toBe(0);
  });
});

describe("Jibakurei reincarnation updates pet.stage to MONSTER_BATTLE_CLS[15] (Perl hako-turn.cgi:6787-6808, w3_05/w3_07)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("updates pet.stage to MONSTER_BATTLE_CLS[15] (2) when either defender or attacker reincarnates as Jibakurei", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const resA = await createNewIsland(hako, {
      name: "ReincA",
      password: "pass",
      password2: "pass",
    });
    const resB = await createNewIsland(hako, {
      name: "ReincB",
      password: "pass",
      password2: "pass",
    });
    expect(resA.ok && resB.ok).toBe(true);
    if (!resA.ok || !resB.ok) return;

    const islA = getIsland(hako, resA.id);
    const islB = getIsland(hako, resB.id);
    expect(islA).toBeDefined();
    expect(islB).toBeDefined();
    if (!islA || !islB) return;

    const makePet = (
      name: string,
      overrides: Partial<PetMonsterExt>,
    ): PetMonsterExt => ({
      name,
      imageUrl: "",
      kind: 1,
      hp: 40,
      maxHp: 40,
      atk: 10,
      def: 2,
      spd: 5,
      skl: 10,
      exp: 0,
      stage: 0,
      special: 0,
      away: false,
      wins: 0,
      winh: 0,
      loses: 0,
      ...overrides,
    });

    const runBattle = (turn: number) => {
      const events: Array<{ kind: string; eventKey?: string }> = [];
      const ctx: TurnContext = {
        hako,
        turn,
        logData: hako.logData,
        islandMemo: {
          [islA.id]: createIslandMemo(),
          [islB.id]: createIslandMemo(),
        },
        getIsland: (id) => getIsland(hako, id),
        random: () => 0,
        logEvent: (ev) => {
          events.push({
            kind: ev.kind,
            eventKey: "eventKey" in ev ? ev.eventKey : undefined,
          });
        },
        pushHistoryEvent: () => {},
        logPrize: () => {},
        enqueueDelayedCommand: () => {},
      };
      processPetMonsterBattles(ctx, hako, () => 0);
      return events;
    };

    // Case 1: 防衛側 (islB) が敗北してジバクレイ転生 -> stage が 5 -> 2 に更新
    islA.petMonster = makePet("AttackerWin", {
      kind: 1,
      stage: 0,
      special: 0,
      hp: 40,
      maxHp: 40,
      atk: 30,
      spd: 20,
      skl: 30,
      away: true,
      targetId: resB.id,
    });
    islB.petMonster = makePet("DefenderGhost", {
      kind: 5,
      stage: 5,
      special: 3,
      hp: 1,
      maxHp: 40,
      atk: 1,
      spd: 1,
      skl: 1,
      away: false,
      targetId: resA.id,
    });

    const events1 = runBattle(20);
    expect(islB.petMonster.kind).toBe(15);
    expect(islB.petMonster.special).toBe(MONSTER_BATTLE_SP[15]);
    expect(islB.petMonster.stage).toBe(MONSTER_BATTLE_CLS[15]);
    expect(islB.petMonster.stage).toBe(2);
    expect(
      events1.some(
        (e) => e.kind === "qhako.monsterBattle" && e.eventKey === "reincarnate",
      ),
    ).toBe(true);

    // Case 2: 遠征側 (islA) が敗北してジバクレイ転生 -> stage が 0 -> 2 に更新
    islA.petMonster = makePet("AttackerGhost", {
      kind: 5,
      stage: 0,
      special: 3,
      hp: 1,
      maxHp: 40,
      atk: 1,
      spd: 1,
      skl: 1,
      away: true,
      targetId: resB.id,
    });
    islB.petMonster = makePet("DefenderWin", {
      kind: 1,
      stage: 0,
      special: 0,
      hp: 40,
      maxHp: 40,
      atk: 30,
      spd: 20,
      skl: 30,
      away: false,
      targetId: resA.id,
    });

    const events2 = runBattle(21);
    expect(islA.petMonster.kind).toBe(15);
    expect(islA.petMonster.special).toBe(MONSTER_BATTLE_SP[15]);
    expect(islA.petMonster.stage).toBe(MONSTER_BATTLE_CLS[15]);
    expect(islA.petMonster.stage).toBe(2);
    expect(
      events2.some(
        (e) => e.kind === "qhako.monsterBattle" && e.eventKey === "reincarnate",
      ),
    ).toBe(true);
  });
});

describe("qhako 5.54 parity (H04 & H08: delayed colonyDrop phase, random impact, SSS1/SSS2 defense, unified tsunami)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("defers colonyDrop SuperDamage and tsunami to disaster phase at random coordinates (Perl hako-turn.cgi:4604-4608, 6358-6365)", async () => {
    applyRuleset("qhako", {
      attackRestrictTurn: 0,
      giveupTurn: 999,
      disEarthquake: 0,
      disTsunami: 0,
      disMonster: 0,
      disFire: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ColLateA");
    const idB = await mustCreateIsland(hako, "ColLateB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    islA.money = 100000;
    islA.food = 50000;
    islB.money = 100000;
    islB.food = 50000;
    islB.turnsu = 100;
    islB.evil = 10;
    islB.weather = 1114;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islB.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    islB.lands[0][0] = { kind: LandKind.Town, value: 100 };

    // 1. doCommandLate 実行時点では memo.colony++ / memo.tunami=2 と colonyDrop ログのみで地形破壊しない
    const { ctx, events } = makeTestCtx(hako, 10, (n) => (n > 0 ? n - 1 : 0));
    const ret = executeQhakoCombatCommand(
      ctx,
      islA,
      {
        kind: coms.coms.colonyDrop.id,
        target: idB,
        x: 2,
        y: 2,
        arg: 0,
      },
      0,
      [],
      [],
      true,
    );
    expect(ret).toBe(1);
    expect(ctx.islandMemo[idB].colony).toBe(1);
    expect(ctx.islandMemo[idB].tunami).toBe(2);
    expect(islB.lands[2][2].kind).toBe(LandKind.Plains);
    expect(
      events.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "colonyDrop",
      ),
    ).toBe(true);

    // 2. turnMain 経由ではコマンドフェーズの植林(2,2)が実行された後、災害フェーズでランダム座標(10,10)に落下
    hako.delayedCommands.push({
      executeTurn: hako.islandTurn + 1,
      turn2: hako.islandTurn,
      islandId: idA,
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 2,
      y: 2,
      arg: 0,
    });
    islB.commands[0] = {
      kind: coms.coms.plant.id,
      target: idB,
      x: 2,
      y: 2,
      arg: 0,
    };
    const nextTurn = hako.islandTurn + 1;
    turnMain(hako, {
      random: (n) => (n === settings.islandSize ? 10 : n > 0 ? n - 1 : 0),
    });

    // 指定座標 (2,2) はコマンドで森になり、ランダム落下先 (10,10) が山隆起
    expect(islB.lands[2][2].kind).toBe(LandKind.Forest);
    expect(islB.lands[10][10].kind).toBe(LandKind.Mountain);
    const turnLogs = hako.logData.getLog().filter((l) => l.turn === nextTurn);
    expect(turnLogs.some((l) => l.log.includes('"disaster.bigMissile"'))).toBe(
      true,
    );
    expect(
      turnLogs.some((l) => l.log.includes('"disaster.tsunamiStart"')),
    ).toBe(true);
  });

  it("defends against delayed colonyDrop and its tsunami via SSS1 and SSS2 in disaster phase without sss2Blocked in doCommandLate", async () => {
    applyRuleset("qhako", {
      attackRestrictTurn: 0,
      giveupTurn: 999,
      disEarthquake: 0,
      disTsunami: 0,
      disMonster: 0,
      disFire: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
    });

    // Case 1: 同ターン通常コマンドで SSS1 (arg=1) を発動 -> 到着したコロニー落しと併発津波を完全防御
    const hako1 = new Hakojima();
    const idA1 = await mustCreateIsland(hako1, "Sss1Atk");
    const idB1 = await mustCreateIsland(hako1, "Sss1Def");
    const islA1 = getIsland(hako1, idA1);
    const islB1 = getIsland(hako1, idB1);
    islA1.money = 100000;
    islB1.money = 100000;
    islB1.food = 50000;
    islB1.turnsu = 100;
    islB1.evil = 10;
    islB1.weather = 1114;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islB1.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    islB1.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islB1.lands[8][8] = { kind: LandKind.Town, value: 100 };

    hako1.delayedCommands.push({
      executeTurn: hako1.islandTurn + 1,
      turn2: hako1.islandTurn,
      islandId: idA1,
      kind: coms.coms.colonyDrop.id,
      target: idB1,
      x: 8,
      y: 8,
      arg: 0,
    });
    islB1.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idB1,
      x: 0,
      y: 0,
      arg: 1,
    };
    const t1 = hako1.islandTurn + 1;
    turnMain(hako1, {
      random: (n) => (n === settings.islandSize ? 8 : n > 0 ? n - 1 : 0),
    });

    // SSS1 により災害フェーズがスキップされ、山隆起も津波も起きない
    expect(islB1.lands[8][8].kind).toBe(LandKind.Town);
    const logs1 = hako1.logData.getLog().filter((l) => l.turn === t1);
    expect(logs1.some((l) => l.log.includes('"colonyDrop"'))).toBe(true);
    expect(logs1.some((l) => l.log.includes('"disaster.bigMissile"'))).toBe(
      false,
    );
    expect(logs1.some((l) => l.log.includes('"disaster.tsunamiStart"'))).toBe(
      false,
    );

    // Case 2: 同ターンに SSS2 (arg=2) が遅延発動 -> doCommandLate では sss2Blocked を出さず colonyDrop を記録し、災害フェーズで防御
    const hako2 = new Hakojima();
    const idA2 = await mustCreateIsland(hako2, "Sss2Atk");
    const idB2 = await mustCreateIsland(hako2, "Sss2Def");
    const islA2 = getIsland(hako2, idA2);
    const islB2 = getIsland(hako2, idB2);
    islA2.money = 100000;
    islB2.money = 100000;
    islB2.food = 50000;
    islB2.turnsu = 100;
    islB2.evil = 10;
    islB2.weather = 1114;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islB2.lands[x][y] = { kind: LandKind.Plains, value: 0 };
      }
    }
    islB2.lands[0][0] = { kind: LandKind.Town, value: 100 };
    islB2.lands[8][8] = { kind: LandKind.Town, value: 100 };

    // SSS2 と コロニー落しが同ターン到着
    hako2.delayedCommands.push(
      {
        executeTurn: hako2.islandTurn + 1,
        turn2: hako2.islandTurn,
        islandId: idB2,
        kind: coms.coms.colonyDrop.id,
        target: idB2,
        x: 0,
        y: 0,
        arg: 2,
      },
      {
        executeTurn: hako2.islandTurn + 1,
        turn2: hako2.islandTurn,
        islandId: idA2,
        kind: coms.coms.colonyDrop.id,
        target: idB2,
        x: 8,
        y: 8,
        arg: 0,
      },
    );
    const t2 = hako2.islandTurn + 1;
    turnMain(hako2, {
      random: (n) => (n === settings.islandSize ? 8 : n > 0 ? n - 1 : 0),
    });

    expect(islB2.lands[8][8].kind).toBe(LandKind.Town);
    const logs2 = hako2.logData.getLog().filter((l) => l.turn === t2);
    expect(logs2.some((l) => l.log.includes('"sss2Blocked"'))).toBe(false);
    expect(logs2.some((l) => l.log.includes('"colonyDrop"'))).toBe(true);
    expect(logs2.some((l) => l.log.includes('"disaster.bigMissile"'))).toBe(
      false,
    );
    expect(logs2.some((l) => l.log.includes('"disaster.tsunamiStart"'))).toBe(
      false,
    );
  });

  it("uses unified Perl tsunami logic for colonyDrop (breakwater exclusion, target filtering, staged mitigation, no duplicate tsunami)", async () => {
    applyRuleset("qhako", {
      attackRestrictTurn: 0,
      giveupTurn: 999,
      disEarthquake: 0,
      disTsunami: 1000, // 自然津波も同ターン発生条件だが二重発生しないことを確認
      disMonster: 0,
      disFire: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
    });

    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "TsuColA");
    const idB = await mustCreateIsland(hako, "TsuColB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    islA.money = 100000;
    islB.money = 100000;
    islB.food = 50000;
    islB.turnsu = 100;
    islB.evil = 10;
    islB.weather = 1114;

    // 全面海にしてから検証用セルを配置（random=0 でコロニー本体は (0,0) に落下するため4hex以上離す）
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    // 1. 津波非対象施設（病院・記念碑・消防署・警察署）: 海に囲まれていても津波で壊れない
    islB.lands[8][1] = { kind: LandKind.Hospital, value: 0 };
    islB.lands[8][4] = { kind: LandKind.Monument, value: 0 };
    islB.lands[8][7] = { kind: LandKind.Fire, value: 0 };
    islB.lands[10][4] = { kind: LandKind.Police, value: 0 };

    // 2. 防波堤で囲んだ町 (8,9): seaAround(..., true) === 0 なので津波被害なし
    islB.lands[8][9] = { kind: LandKind.Town, value: 100 };
    for (let dir = 1; dir < 7; dir++) {
      const pt = stepHex(8, 9, dir);
      islB.lands[pt.sx][pt.sy] = { kind: LandKind.Breakwater, value: 1 };
    }

    // 3. 海に囲まれた町 (5,6, lv=100): 段階ダメージ軽減 (random(2)===0 -> lv -= random(40)+20) で壊滅せず残存
    islB.lands[5][6] = { kind: LandKind.Town, value: 100 };

    hako.delayedCommands.push({
      executeTurn: hako.islandTurn + 1,
      turn2: hako.islandTurn,
      islandId: idA,
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 8,
      y: 1,
      arg: 0,
    });

    const targetTurn = hako.islandTurn + 1;
    // 津波判定(p=12)・段階軽減(2)・ダメージ幅(40)・落下座標(islandSize=18)のみ 0 を返し、他の確率イベントを抑止
    turnMain(hako, {
      random: (n) =>
        n === 12 || n === 2 || n === 40 || n === settings.islandSize
          ? 0
          : n > 0
            ? n - 1
            : 0,
    });

    // コロニー本体は (0,0) に落下して山隆起
    expect(islB.lands[0][0].kind).toBe(LandKind.Mountain);
    // 津波非対象施設（病院・記念碑・消防署・警察署）は海に囲まれていても無傷
    expect(islB.lands[8][1].kind).toBe(LandKind.Hospital);
    expect(islB.lands[8][4].kind).toBe(LandKind.Monument);
    expect(islB.lands[8][7].kind).toBe(LandKind.Fire);
    expect(islB.lands[10][4].kind).toBe(LandKind.Police);
    // 防波堤に囲まれた町 (8,9) は津波被害なし (成長で >= 100)
    expect(islB.lands[8][9].kind).toBe(LandKind.Town);
    expect(islB.lands[8][9].value).toBeGreaterThanOrEqual(100);
    // 海囲みの町 (5,6) は段階軽減により壊滅せずダメージ軽減されて残存 (100 - 20 = 80 前後)
    expect(islB.lands[5][6].kind).toBe(LandKind.Town);
    expect(islB.lands[5][6].value).toBeLessThan(100);
    // 自然津波 (disTsunami=1000) とコロニー津波 (tunami=2) が統合され、津波開始ログは1回のみ
    const tsunamiStartLogs = hako.logData
      .getLog()
      .filter(
        (l) =>
          l.turn === targetTurn &&
          l.id === idB &&
          l.log.includes('"disaster.tsunamiStart"'),
      );
    expect(tsunamiStartLogs).toHaveLength(1);
  });
});

describe("qhako 5.54 parity (H05: delayed sendSMonster delegates to disaster phase via monsEnsei)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("sets memo.monsEnsei in doCommandLate without overwriting bases/defence/monuments, spawns on Town in disaster phase, and overwrites multiple arrivals to 1 (Perl hako-turn.cgi:4574-4577, 5988-6071)", async () => {
    applyRuleset("qhako", {
      attackRestrictTurn: 0,
      giveupTurn: 999,
      disEarthquake: 0,
      disTsunami: 0,
      disMonster: 0,
      disFire: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SMonAtk1");
    const idC = await mustCreateIsland(hako, "SMonAtk2");
    const idB = await mustCreateIsland(hako, "SMonDef");
    const islA = getIsland(hako, idA);
    const islC = getIsland(hako, idC);
    const islB = getIsland(hako, idB);

    islA.money = 100000;
    islC.money = 100000;
    islB.money = 100000;
    islB.food = 50000;
    islB.turnsu = 100;
    islB.evil = 10;
    islB.weather = 1114;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    // 非対象施設のみ（基地・防衛施設・記念碑）と、対象地形の町(6,6)を配置
    islB.lands[2][2] = { kind: LandKind.Base, value: 50 };
    islB.lands[2][3] = { kind: LandKind.Defence, value: 3 };
    islB.lands[2][4] = { kind: LandKind.Monument, value: 0 };
    islB.lands[6][6] = { kind: LandKind.Town, value: 100 };

    // 1. doCommandLate 直接呼び出し時は monsEnsei 設定と到着ログのみで地形を書き換えない
    const { ctx, events } = makeTestCtx(hako, 10, (n) => (n > 0 ? n - 1 : 0));
    const ret = executeQhakoCombatCommand(
      ctx,
      islA,
      {
        kind: coms.coms.sendSMonster.id,
        target: idB,
        x: 2,
        y: 2,
        arg: 7,
      },
      0,
      [],
      [],
      true,
    );
    expect(ret).toBe(1);
    expect(ctx.islandMemo[idB].monsEnsei).toBe(7);
    expect(islB.lands[2][2].kind).toBe(LandKind.Base);
    expect(islB.lands[6][6].kind).toBe(LandKind.Town);
    expect(
      events.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "sendSMonsterArrive",
      ),
    ).toBe(true);

    // 2. 同一ターンに2島から S怪獣派遣 (arg=7 と arg=18) が到着しても、
    //    Perl L4546 (for $i = $#HcomL .. 0) 逆順走査のため先頭登録の1体 (kind=7) が最後に上書きして出現し、
    //    災害フェーズで町(6,6)のみに出現（基地・防衛・記念碑は破壊されない）
    //    さらに追加の町(6,7)を置いて複数出現しないことも確認
    islB.lands[6][7] = { kind: LandKind.Town, value: 100 };
    hako.delayedCommands.push(
      {
        executeTurn: hako.islandTurn + 1,
        turn2: hako.islandTurn,
        islandId: idA,
        kind: coms.coms.sendSMonster.id,
        target: idB,
        x: 2,
        y: 2,
        arg: 7,
      },
      {
        executeTurn: hako.islandTurn + 1,
        turn2: hako.islandTurn,
        islandId: idC,
        kind: coms.coms.sendSMonster.id,
        target: idB,
        x: 2,
        y: 3,
        arg: 18,
      },
    );

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    // 基地・防衛・記念碑は直接上書きされない
    expect(islB.lands[2][2].kind).toBe(LandKind.Base);
    expect(islB.lands[2][3].kind).toBe(LandKind.Defence);
    expect(islB.lands[2][4].kind).toBe(LandKind.Monument);

    // 出現した怪獣は逆順走査で最後に上書きされた kind=7 の1体のみで、町マスにのみ出現
    const monsters = islB.lands
      .flat()
      .filter((c) => c.kind === LandKind.Monster);
    expect(monsters).toHaveLength(1);
    expect(monsterSpec(monsters[0].value).kind).toBe(7);
  });

  it("does not overwrite bases/defence when no Town/Slum/Bigcity/Windmill exists and is blocked by SSS1", async () => {
    applyRuleset("qhako", {
      attackRestrictTurn: 0,
      giveupTurn: 999,
      disEarthquake: 0,
      disTsunami: 0,
      disMonster: 0,
      disFire: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SMonNoTownA");
    const idB = await mustCreateIsland(hako, "SMonNoTownB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);

    islA.money = 100000;
    islB.money = 100000;
    islB.food = 50000;
    islB.turnsu = 100;
    islB.evil = 10;
    islB.weather = 1114;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        islB.lands[x][y] = { kind: LandKind.Sea, value: 0 };
      }
    }
    // 町系なし・海底人口なし -> 基地/防衛/記念碑/工場があっても出現せず破壊されない
    islB.lands[3][3] = { kind: LandKind.Base, value: 50 };
    islB.lands[3][4] = { kind: LandKind.Defence, value: 3 };
    islB.lands[3][5] = { kind: LandKind.Monument, value: 0 };
    islB.lands[3][6] = { kind: LandKind.Factory, value: 50 };

    // 1) 町系なし状態: doCommandLate で monsEnsei を設定し災害フェーズを通しても基地/防衛/記念碑/工場は無傷
    const { ctx } = makeTestCtx(hako, 10, (n) => (n > 0 ? n - 1 : 0));
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let cx = 0; cx < settings.islandSize; cx++) {
      for (let cy = 0; cy < settings.islandSize; cy++) {
        rpx.push(cx);
        rpy.push(cy);
      }
    }
    executeQhakoCombatCommand(
      ctx,
      islA,
      {
        kind: coms.coms.sendSMonster.id,
        target: idB,
        x: 3,
        y: 3,
        arg: 7,
      },
      0,
      rpx,
      rpy,
      true,
    );
    expect(ctx.islandMemo[idB].monsEnsei).toBe(7);
    processIslandDisastersAndPrizes(ctx, islB, rpx, rpy);
    expect(ctx.islandMemo[idB].monsEnsei).toBe(0);
    expect(islB.lands[3][3].kind).toBe(LandKind.Base);
    expect(islB.lands[3][4].kind).toBe(LandKind.Defence);
    expect(islB.lands[3][5].kind).toBe(LandKind.Monument);
    expect(islB.lands[3][6].kind).toBe(LandKind.Factory);
    expect(
      islB.lands.flat().filter((c) => c.kind === LandKind.Monster),
    ).toHaveLength(0);

    // 2) 町ありでも SSS1 発動時は災害フェーズ自体がスキップされるため S怪獣は出現しない
    islB.lands[9][9] = { kind: LandKind.Town, value: 100 };
    hako.delayedCommands.push({
      executeTurn: hako.islandTurn + 1,
      turn2: hako.islandTurn,
      islandId: idA,
      kind: coms.coms.sendSMonster.id,
      target: idB,
      x: 3,
      y: 3,
      arg: 7,
    });
    islB.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    expect(islB.lands[3][3].kind).toBe(LandKind.Base);
    expect(islB.lands[3][4].kind).toBe(LandKind.Defence);
    expect(islB.lands[3][5].kind).toBe(LandKind.Monument);
    expect(islB.lands[3][6].kind).toBe(LandKind.Factory);
    expect(islB.lands[9][9].kind).toBe(LandKind.Town);
    expect(
      islB.lands.flat().filter((c) => c.kind === LandKind.Monster),
    ).toHaveLength(0);
  });
});
