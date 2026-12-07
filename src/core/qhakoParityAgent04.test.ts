import { afterEach, describe, expect, it } from "vitest";
import { parseLogEvent } from "../i18n";
import coms from "./coms";
import Hakojima from "./Hakojima";
import { encodeMonsterValue, encodeShipValue, shipSpec } from "./hex";
import { createNewIsland } from "./islandActions";
import { lands as LandKind } from "./lands";
import { formatPrize, parsePrize } from "./prize";
import settings, { applyRuleset, resetSettingsToDefaults } from "./settings";
import { turnMain } from "./turn/engine";
import { isSss1Active, isSss2ActiveTurn } from "./turn/qhakoCombat";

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
        ev.island === islA.name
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
        ev.island === undefined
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
    islB.lands[5][5] = { kind: LandKind.Megacity, value: 0 };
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
    };
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
    expect(hako.delayedCommands.length).toBe(1);
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
    expect(isSss2ActiveTurn(islB, hako.islandTurn)).toBe(true);

    // 3) 通常コロニー落し: 宇宙賞(bit9=512)必須、evil += 200、遅延2T、SuperDamage(中心山隆起)
    const p = parsePrize(islA.prize);
    p.flags |= 512;
    islA.prize = formatPrize(p);
    islB.lands[6][6] = { kind: LandKind.Plains, value: 0 };
    islB.lands[7][6] = { kind: LandKind.Plains, value: 0 };
    islB.weather = 1114;
    const evilBeforeColony = islA.evil;

    islA.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 6,
      y: 6,
      arg: 0,
    };
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
    expect(islA.evil).toBeGreaterThanOrEqual(evilBeforeColony + 200);
    const queued = hako.delayedCommands.find(
      (c) => c.kind === coms.coms.colonyDrop.id && c.target === idB,
    );
    expect(queued).toBeDefined();
    expect(queued?.executeTurn).toBe(hako.islandTurn + 2);

    // 2T後に着弾 -> 中心(6,6)が山隆起、1hex(7,6)が深海
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
    turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
    expect(islB.lands[6][6].kind).toBe(LandKind.Mountain);
    expect(islB.lands[7][6]).toEqual({ kind: LandKind.Sea, value: 0 });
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
          ev.amount === LandKind.Bank
        );
      }),
    ).toBe(true);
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
