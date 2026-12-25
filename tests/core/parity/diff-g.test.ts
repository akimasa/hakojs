import { afterEach, describe, expect, it } from "vitest";
import Hakojima from "../../../src/core/Hakojima";
import {
  bigMonsterSpec,
  encodeBigMonsterValue,
  encodeMonsterValue,
  encodeShipValue,
  stepHex,
} from "../../../src/core/hex";
import { lands as LandKind } from "../../../src/core/Island";
import { createBattleField } from "../../../src/core/islandActions";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { getQhakoEconomyMeta } from "../../../src/core/turn/economy";
import { turnMain } from "../../../src/core/turn/engine";
import {
  getAegisPool,
  setSss2ActiveTurn,
} from "../../../src/core/turn/missile";
import {
  processPriorityMonsters,
  processQhakoMonsters,
  spawnKInoraMultiHex,
} from "../../../src/core/turn/qhakoMonsters";
import {
  enqueueSpecialSppCommands,
  processShipSpawns,
  type QhakoShipIslandExt,
} from "../../../src/core/turn/qhakoShips";
import {
  clearShipCounts,
  collectTurnStart,
} from "../../../src/core/turn/turnStart";
import type { LogEvent } from "../../../src/i18n";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

function makeOrderedGrid(): { rpx: number[]; rpy: number[] } {
  const rpx: number[] = [];
  const rpy: number[] = [];
  for (let y = 0; y < settings.islandSize; y++) {
    for (let x = 0; x < settings.islandSize; x++) {
      rpx.push(x);
      rpy.push(y);
    }
  }
  return { rpx, rpy };
}

function makeCtx(
  hako: Hakojima,
  random: (n: number) => number,
): { ctx: TurnContext; events: LogEvent[] } {
  const events: LogEvent[] = [];
  const islandMemo: TurnContext["islandMemo"] = {};
  for (const isl of hako.islands) {
    islandMemo[isl.id] = createIslandMemo();
  }
  const ctx: TurnContext = {
    hako,
    turn: hako.islandTurn,
    warMode: false,
    logData: hako.logData,
    islandMemo,
    getAllIslands: () => hako.islands,
    getIsland: (id: number) => hako.islands.find((i) => i.id === id),
    random,
    logEvent: (event) => {
      events.push(event);
    },
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: () => {},
  };
  return { ctx, events };
}

function countEvents(events: LogEvent[], eventKey: string): number {
  return events.filter((e) => "eventKey" in e && e.eventKey === eventKey)
    .length;
}

function kinoraCenters(
  island: ReturnType<typeof mustGetIsland>,
): { x: number; y: number; limit: number }[] {
  const found: { x: number; y: number; limit: number }[] = [];
  for (let x = 0; x < settings.islandSize; x++) {
    for (let y = 0; y < settings.islandSize; y++) {
      const cell = island.lands[x][y];
      if (cell.kind !== LandKind.KInora) continue;
      const spec = bigMonsterSpec(cell.value);
      if (spec.pos === 0 && cell.value > 0) {
        found.push({ x, y, limit: spec.limit });
      }
    }
  }
  return found;
}

describe("[B7] 究想いのらは同じターンに2度動かない", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("後から処理される島へ飛来した個体は動かず、同じ座標の別個体は動く", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0, disMonster: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "KinoraFrom");
    const idB = await mustCreateIsland(hako, "KinoraTo");
    const idC = await mustCreateIsland(hako, "KinoraOther");
    for (const id of [idA, idB, idC]) {
      const isl = mustGetIsland(hako, id);
      isl.lands = makeEmptyLands();
      isl.turnsu = 100;
      isl.evil = 100;
    }
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    const islC = mustGetIsland(hako, idC);
    // limit 0 = 他島へ飛ぶ
    spawnKInoraMultiHex(islA, 3, 3, 0, 50);
    // 別の島の、飛来先と同じ座標にいる別個体
    spawnKInoraMultiHex(islC, 8, 8, 5, 50);

    const pickB = hako.islands.findIndex((isl) => isl.id === idB);
    let jump = 8;
    const { ctx, events } = makeCtx(hako, (n) => {
      if (n === settings.islandSize) return jump;
      if (n === hako.islands.length) return pickB;
      return n - 1;
    });
    const { rpx, rpy } = makeOrderedGrid();
    const opts = { skipOverloadSpawn: true };
    processQhakoMonsters(ctx, hako, islA, rpx, rpy, opts);
    expect(countEvents(events, "kinoraFly")).toBe(1);

    jump = 4;
    processQhakoMonsters(ctx, hako, islB, rpx, rpy, opts);
    expect(countEvents(events, "kinoraJump")).toBe(0);
    expect(kinoraCenters(islB)).toEqual([{ x: 8, y: 8, limit: 5 }]);

    processQhakoMonsters(ctx, hako, islC, rpx, rpy, opts);
    expect(countEvents(events, "kinoraJump")).toBe(1);
    expect(kinoraCenters(islC)).toEqual([{ x: 4, y: 4, limit: 5 }]);

    // 次のターンには動く
    const { ctx: next, events: nextEvents } = makeCtx(hako, (n) =>
      n === settings.islandSize ? 4 : n - 1,
    );
    processQhakoMonsters(next, hako, islB, rpx, rpy, opts);
    expect(countEvents(nextEvents, "kinoraJump")).toBe(1);
  });

  it("Battle Field に出現したターンはジャンプしない", async () => {
    applyRuleset("qhako", { disMonster: 0 });
    const hako = new Hakojima();
    await mustCreateIsland(hako, "Owner");
    hako.islandTurn = 300;
    const created = createBattleField(hako, "KinoraBF");
    if (!created.ok) throw new Error("Battle Field の作成に失敗");
    const bf = mustGetIsland(hako, created.id);
    bf.lands = makeEmptyLands();
    const { ctx, events } = makeCtx(hako, (n) =>
      n === settings.islandSize ? 8 : 0,
    );
    const { rpx, rpy } = makeOrderedGrid();
    processQhakoMonsters(ctx, hako, bf, rpx, rpy, { skipOverloadSpawn: true });
    expect(events.map((e) => e.kind)).toEqual(["disaster.monsterAppear"]);
    expect(kinoraCenters(bf)).toEqual([{ x: rpx[0], y: rpy[0], limit: 5 }]);
    expect(bf.lands[rpx[0]][rpy[0]].value).toBe(
      encodeBigMonsterValue(5, 40, 0, 0),
    );
  });
});

describe("[B13] 先に動く怪獣が動けないとき、次の先移動の怪獣の番になる", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  async function setup() {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "PriorityMons");
    const isl = mustGetIsland(hako, id);
    isl.lands = makeEmptyLands();
    // makeOrderedGrid では (2,2) が (6,6) より先に処理される
    const idaten = { kind: LandKind.Monster, value: encodeMonsterValue(13, 5) };
    isl.lands[2][2] = { ...idaten };
    isl.lands[6][6] = { ...idaten };
    for (let d = 1; d <= 6; d++) {
      const pt = stepHex(6, 6, d);
      isl.lands[pt.sx][pt.sy] = { kind: LandKind.Plains, value: 0 };
    }
    return { hako, isl };
  }

  it("四方が海で動けないイダテンの後に、別のイダテンが動く", async () => {
    const { hako, isl } = await setup();
    const { ctx } = makeCtx(hako, () => 0);
    const { rpx, rpy } = makeOrderedGrid();
    expect(settings.monsterSpecial[13]).toBe(6);
    expect(processPriorityMonsters(ctx, isl, rpx, rpy)).toBe(1);
    expect(isl.lands[2][2].kind).toBe(LandKind.Monster);
    expect(isl.lands[6][6].kind).toBe(LandKind.Waste);
  });

  it("先のイダテンが動けたら、後のイダテンは動かない", async () => {
    const { hako, isl } = await setup();
    const pt = stepHex(2, 2, 1);
    isl.lands[pt.sx][pt.sy] = { kind: LandKind.Plains, value: 0 };
    const { ctx } = makeCtx(hako, () => 0);
    const { rpx, rpy } = makeOrderedGrid();
    expect(processPriorityMonsters(ctx, isl, rpx, rpy)).toBe(1);
    expect(isl.lands[2][2].kind).toBe(LandKind.Waste);
    expect(isl.lands[6][6].kind).toBe(LandKind.Monster);
  });
});

describe("[S6] 出現の予約と操作の向きは、ターンの終わりに消える", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  type TurnScoped = QhakoShipIslandExt & {
    manipulate?: number;
    lastKInoraDamageId?: number;
  };

  it("SSS 発動中・凍結中に残った予約と向きを次のターンへ持ち越さない", async () => {
    applyRuleset("qhako", { disPirate: 0, disTreasureS: 0, disMonster: 0 });
    const hako = new Hakojima();
    const idSss = await mustCreateIsland(hako, "SssIsland");
    const idFrozen = await mustCreateIsland(hako, "FrozenIsland");
    const sss = mustGetIsland(hako, idSss) as TurnScoped;
    const frozen = mustGetIsland(hako, idFrozen) as TurnScoped;
    for (const isl of [sss, frozen]) {
      isl.lands = makeEmptyLands();
      isl.lands[1][1] = { kind: LandKind.Town, value: 100 };
      isl.turnsu = 1000;
      isl.evil = 100;
      isl.food = 9000;
    }
    frozen.lands[6][6] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    frozen.predelete = true;
    const random = (n: number) => n - 1;

    setSss2ActiveTurn(sss, hako.islandTurn + 1);
    sss.wingdragon = 1;
    sss.icefloe = 1;
    sss.couplerock = 1;
    sss.piratesend = idFrozen;
    frozen.ghost = 1;
    frozen.piratesend = idSss;
    frozen.manipulate = 1;
    frozen.shipMoveM = 2;
    frozen.shipMoveMt = idFrozen;
    frozen.shipMoveMid = idFrozen;
    frozen.shipMoveT = 3;
    frozen.shipMoveTt = idFrozen;
    frozen.shipMoveTid = idSss;
    // B15 (実装しない): 究想いのらへの攻撃記録は残す
    frozen.lastKInoraDamageId = idSss;
    turnMain(hako, { random });

    const keys = [
      "wingdragon",
      "icefloe",
      "couplerock",
      "ghost",
      "piratesend",
      "manipulate",
      "shipMoveM",
      "shipMoveMt",
      "shipMoveMid",
      "shipMoveT",
      "shipMoveTt",
      "shipMoveTid",
    ] as const;
    for (const isl of [sss, frozen]) {
      for (const key of keys) {
        expect(isl[key], `${isl.name}.${key}`).toBeUndefined();
      }
    }
    expect(frozen.lastKInoraDamageId).toBe(idSss);

    // SSS が切れた次のターンにも、予約されていた船は出ない
    turnMain(hako, { random });
    const ships = sss.lands.flat().filter((c) => c.kind > 100);
    expect(ships).toEqual([]);
  });
});

describe("[S7] 船の強制退避を受けたターンは、島の船と船の下の地形を数えない", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("船の下から出てきた地形は次のターンから集計に入る", async () => {
    applyRuleset("qhako", { disMonster: 0 });
    const hako = new Hakojima();
    const idHome = await mustCreateIsland(hako, "ShipOwner");
    const id = await mustCreateIsland(hako, "Punished");
    const home = mustGetIsland(hako, idHome);
    const isl = mustGetIsland(hako, id);
    for (const i of [home, isl]) {
      i.lands = makeEmptyLands();
      i.lands[1][1] = { kind: LandKind.Town, value: 100 };
      i.turnsu = 1000;
      i.evil = 100;
      i.food = 9000;
    }
    // 凍結中の島はターン末の再集計が無く、開始時の集計がそのまま残る
    isl.predelete = true;
    isl.lands[5][5] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(1, 1, idHome),
      kind2: LandKind.Oil,
      value2: 50,
    };
    const random = (n: number) => n - 1;
    hako.community.punishQueue = [
      { turn: 0, islandId: id, kind: 9, x: 0, y: 0 },
    ];
    turnMain(hako, { random });
    expect(isl.lands[5][5].kind).toBe(LandKind.Oil);
    expect(isl.pop).toBe(100);

    turnMain(hako, { random });
    expect(isl.pop).toBe(150);
  });

  it("海底基地・無所属の宝船・帰ってきた自島のイージス艦を、そのターンは数えない", async () => {
    applyRuleset("qhako", { disMonster: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "PunishedOwn");
    const isl = mustGetIsland(hako, id);
    isl.lands = makeEmptyLands();
    isl.lands[1][1] = { kind: LandKind.Town, value: 100 };
    isl.turnsu = 1000;
    isl.evil = 100;
    isl.food = 9000;
    isl.lands[5][5] = {
      kind: LandKind.AegisShip,
      value: encodeShipValue(0, 3, id),
      kind2: LandKind.Sbase,
      value2: 0,
    };
    isl.lands[8][8] = {
      kind: LandKind.TreasureS,
      value: encodeShipValue(1, 1, 0),
      kind2: LandKind.Sea,
      value2: 0,
    };
    hako.community.punishQueue = [
      { turn: 0, islandId: id, kind: 9, x: 0, y: 0 },
    ];
    turnMain(hako, { random: (n) => n - 1 });
    expect(isl.lands[5][5].kind).toBe(LandKind.Sbase);
    const meta = getQhakoEconomyMeta(isl);
    expect(meta?.missileK).toBe(0);
    expect(meta?.hasTreasureShip).toBe(false);
    expect(getAegisPool(isl, hako.islandTurn)).toBe(0);

    turnMain(hako, { random: (n) => n - 1 });
    expect(getQhakoEconomyMeta(isl)?.missileK).toBe(1);
  });

  it("無所属の海賊船は迎撃の対象にならず、宝船がいても宝船の出現判定をする", async () => {
    applyRuleset("qhako", { disPirate: 0, disTreasureS: 1000 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "PunishedNeutral");
    const isl = mustGetIsland(hako, id);
    isl.lands = makeEmptyLands();
    isl.lands[4][4] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(0, 3, 0),
    };
    isl.lands[6][6] = {
      kind: LandKind.TreasureS,
      value: encodeShipValue(1, 1, 0),
    };
    isl.commands = [];
    expect(enqueueSpecialSppCommands(isl, true)).toBe(0);
    expect(enqueueSpecialSppCommands(isl)).toBe(1);

    const treasures = () =>
      isl.lands.flat().filter((c) => c.kind === LandKind.TreasureS).length;
    const { ctx } = makeCtx(hako, (n) => n - 1);
    processShipSpawns(ctx, isl);
    expect(treasures()).toBe(1);
    const start = collectTurnStart(isl);
    clearShipCounts(start);
    ctx.islandMemo[id].start = start;
    processShipSpawns(ctx, isl);
    expect(treasures()).toBe(2);
  });
});
