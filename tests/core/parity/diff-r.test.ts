import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type ExchangeOffer,
  settleExchangeOffer,
} from "../../../src/core/community";
import coms from "../../../src/core/coms";
import { processGameModePreSort } from "../../../src/core/gameMode";
import Hakojima from "../../../src/core/Hakojima";
import {
  encodeMonsterValue,
  encodeShipValue,
  stepHex,
} from "../../../src/core/hex";
import type { Command, Land } from "../../../src/core/Island";
import { lands as LandKind } from "../../../src/core/lands";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { executeSingleCommand } from "../../../src/core/turn/commands";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { processIslandDisastersAndPrizes } from "../../../src/core/turn/disasters";
import {
  maintainMegaAndHugeFacilities,
  tryMergeGiantPairAtHex,
} from "../../../src/core/turn/merge";
import {
  processHexBank,
  processHexPollutionSpreadAndSeisei,
} from "../../../src/core/turn/qhakoEvents";
import { processQhakoMonsters } from "../../../src/core/turn/qhakoMonsters";
import {
  executeOceanCommand,
  executeSpaceCommand,
  wideDamageSpace,
} from "../../../src/core/turn/submaps";
import {
  en,
  formatLogText,
  ja,
  type LogEvent,
  parseLogEvent,
} from "../../../src/i18n";
import { sanitizeLogForApi } from "../../../src/i18n/publicLog";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

interface RecordedLog {
  event: LogEvent;
  id: number;
  targetId: number;
  mode: "public" | "late" | "secret";
}

function makeCtx(hako: Hakojima, random: (n: number) => number) {
  const logs: RecordedLog[] = [];
  const islandMemo: TurnContext["islandMemo"] = {};
  for (const isl of hako.islands) islandMemo[isl.id] = createIslandMemo();
  const ctx: TurnContext = {
    turn: hako.islandTurn,
    hako,
    islandMemo,
    logData: hako.logData,
    random,
    getIsland: (id) => hako.islands.find((isl) => isl.id === id),
    getAllIslands: () => hako.islands,
    logEvent: (event, id, targetId = 0, mode = "public") => {
      logs.push({ event, id, targetId, mode });
    },
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: () => {},
    oceanMap: hako.oceanMap,
    spaceMap: hako.spaceMap,
  };
  return { ctx, logs };
}

function orderedPoints(): [number[], number[]] {
  const size = settings.islandSize;
  const points = Array.from({ length: size ** 2 }, (_, i) => i);
  return [points.map((i) => i % size), points.map((i) => Math.floor(i / size))];
}

/** 命令を1つ実行し、記録されたログを返す */
function runCommand(
  hako: Hakojima,
  command: Command,
  islandId: number,
  random: (n: number) => number,
) {
  const { ctx, logs } = makeCtx(hako, random);
  const result = executeSingleCommand(
    ctx,
    mustGetIsland(hako, islandId),
    command,
    ...orderedPoints(),
  );
  return { logs, result };
}

const sanitize = (event: LogEvent, secret = false) =>
  parseLogEvent(sanitizeLogForApi(JSON.stringify(event), secret));

beforeEach(() => {
  applyRuleset("qhako", { attackRestrictTurn: 0 });
});

afterEach(() => {
  resetSettingsToDefaults();
});

const textOf = (event: LogEvent, locale = ja) =>
  formatLogText(JSON.stringify(event), locale);

/** 公開・機密のログから、指定した eventKey の日本語の文を集める */
const textsOf = (logs: RecordedLog[], ...keys: string[]) =>
  logs
    .filter(({ event }) => "eventKey" in event && keys.includes(event.eventKey))
    .map(({ event }) => textOf(event));

const newHako = async () => {
  const hako = new Hakojima();
  for (const name of ["Alpha", "Beta"]) {
    const isl = mustGetIsland(hako, await mustCreateIsland(hako, name));
    isl.turnsu = 1000;
    isl.evil = 100;
    isl.money = 9000;
    isl.weapon = 9000;
    isl.food = 9000;
    isl.weather = 1114;
  }
  const [alpha, beta] = hako.islands;
  alpha.lands = makeEmptyLands();
  beta.lands = makeEmptyLands();
  return { hako, alpha, beta };
};

const cmd = (kind: number, rest: Partial<Command> = {}): Command => ({
  kind,
  target: 0,
  x: 5,
  y: 5,
  arg: 0,
  ...rest,
});

describe("[C8] 命令の中止", () => {
  it("names the cancelled command and the protected target island", async () => {
    const { hako, alpha, beta } = await newHako();
    beta.evil = 0;
    const { logs } = runCommand(
      hako,
      cmd(coms.coms.missileNM.id, { target: beta.id, arg: 1 }),
      alpha.id,
      () => 0,
    );
    const texts = textsOf(logs, "unProtected");
    expect(texts).toEqual([
      "Alpha島で予定されていたミサイル発射は、目標のBeta島が国連保護期間のため中止されました。",
    ]);
  });

  it("names the command cancelled by bad weather", async () => {
    const { hako, alpha } = await newHako();
    alpha.weather = 3335;
    alpha.lands[5][5] = { kind: LandKind.Monument, value: 12 };
    const { logs } = runCommand(
      hako,
      cmd(coms.coms.rocket.id),
      alpha.id,
      () => 0,
    );
    expect(textsOf(logs, "weatherAbort")).toEqual([
      "Alpha島で予定されていたロケット打ち上げは、天候不順のため中止されました。",
    ]);
  });

  it("does not print the present slot number", async () => {
    const { hako, alpha, beta } = await newHako();
    const { logs } = runCommand(
      hako,
      cmd(coms.coms.aidPresent.id, { target: beta.id, arg: 3 }),
      alpha.id,
      () => 0,
    );
    expect(textsOf(logs, "noPresent")).toEqual([
      "Alpha島(5, 5)でプレゼント譲渡は該当のプレゼントが無い為、中止されました。",
    ]);
  });

  it("falls back to the generic text for old logs without the command", () => {
    const old: LogEvent = {
      v: 1,
      kind: "qhako.event",
      eventKey: "unProtected",
      island: "Alpha",
    };
    for (const locale of [ja, en]) {
      expect(textOf(old, locale)).not.toMatch(/undefined|コマンド#/);
    }
  });
});

describe("[C8] 災害と成長", () => {
  it("shows the warped meteor at the target island", () => {
    const event: LogEvent = {
      v: 1,
      kind: "qhako.event",
      eventKey: "warpMeteor",
      island: "Alpha",
      target: "Beta",
      point: [3, 4],
    };
    expect(textOf(event)).toBe(
      "Beta島(3, 4)地点の空間が歪み、突然隕石が出現しました。どうやらAlpha島産のようです。",
    );
  });

  // 海底都市・海底農場は「海」ではなく、独立した地形として書く (Perl hako-turn.cgi:6341, 6385, 6425)
  it.each([
    ["隕石の迎撃", 7, true, "meteoIntercepted"],
    ["巨大隕石の迎撃", 6, true, "meteoIntercepted"],
    ["隕石の落下", 7, false, "disaster.meteoLand"],
  ] as const)("names the undersea city: %s", async (_, kind, defended, key) => {
    const { hako, alpha } = await newHako();
    alpha.lands[5][5] = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 50,
    };
    if (defended) alpha.lands[5][6] = { kind: LandKind.Defence, value: 2 };
    const { ctx, logs } = makeCtx(hako, (n) =>
      n === settings.islandSize ? 5 : n - 1,
    );
    processIslandDisastersAndPrizes(ctx, alpha, ...orderedPoints(), {
      kind,
      x: 5,
      y: 5,
    });
    const texts = logs
      .filter(({ event }) =>
        [event.kind, "eventKey" in event && event.eventKey].includes(key),
      )
      .map(({ event }) => textOf(event));
    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain("海底都市に");
  });

  it("logs the bank bailout as Perl does, without the scale", async () => {
    const { hako, alpha } = await newHako();
    alpha.lands[4][7] = { kind: LandKind.Bank, value: 60 };
    const { ctx, logs } = makeCtx(hako, () => 0);
    processHexBank(ctx, alpha, 4, 7);
    expect(logs.map((l) => [l.mode, textOf(l.event)])).toEqual([
      [
        "public",
        "Alpha島(?, ?)の銀行が倒産しそうになりましたが、公的資金投入により規模は半分になりましたが倒産を免れました。",
      ],
      ["secret", "倒産しそうになったのは(4, 7)地点の銀行です。"],
    ]);
    expect(JSON.stringify(logs)).not.toContain("amount");
  });

  it("names the terrain before and after a huge city collapses", async () => {
    const { hako, alpha } = await newHako();
    alpha.lands[5][5] = { kind: LandKind.Hugecity, value: 50 };
    const { ctx, logs } = makeCtx(hako, () => 0);
    maintainMegaAndHugeFacilities(alpha, ctx);
    expect(textsOf(logs, "hugeCityCollapse")).toEqual([
      "Alpha島(5, 5)の超巨大都市(都市)は、都市に戻ってしまいました。",
    ]);
  });

  it("names the contaminated terrain, rounded for the API", async () => {
    const { hako, alpha } = await newHako();
    alpha.lands[5][5] = { kind: LandKind.Farm, value: 37 };
    alpha.lands[5][6] = { kind: LandKind.Osen, value: 1 };
    const { ctx, logs } = makeCtx(hako, () => 0);
    processHexPollutionSpreadAndSeisei(ctx, alpha, 5, 5);
    const [log] = logs;
    expect(textOf(log.event)).toBe(
      "Alpha島(5, 5)の農場が汚染され壊滅しました。",
    );
    expect(sanitize(log.event)).not.toHaveProperty("landValue");
  });

  it("does not print the lost food of a flood in any locale", () => {
    const event: LogEvent = {
      v: 1,
      kind: "qhako.event",
      eventKey: "flood",
      island: "Alpha",
      amount: 777,
    };
    for (const locale of [ja, en]) {
      expect(textOf(event, locale)).not.toContain("777");
    }
    expect(sanitize(event)).not.toHaveProperty("amount");
  });
});

describe("[C8] ミサイル", () => {
  const fire = async (
    kind: number,
    land: Land,
    random: (n: number) => number = () => 0,
  ) => {
    const { hako, alpha, beta } = await newHako();
    alpha.money = 99999;
    alpha.lands[1][1] = { kind: LandKind.Base, value: 200 };
    beta.lands[5][5] = land;
    const { logs } = runCommand(
      hako,
      cmd(kind, { target: beta.id, arg: 1 }),
      alpha.id,
      random,
    );
    return logs;
  };

  it("names the aborted nuke and its target", async () => {
    const logs = await fire(coms.coms.missileNCM.id, {
      kind: LandKind.Plains,
      value: 0,
    });
    expect(textsOf(logs, "antiNukeBlock")).toEqual([
      `Alpha島がBeta島(5, 5)地点に向けて${ja.commands[coms.coms.missileNCM.id]}を行おうとしましたが、激しい反核運動のため中止されました。`,
    ]);
  });

  it("names the raised terrain", async () => {
    const logs = await fire(coms.coms.missileRM.id, {
      kind: LandKind.Sea,
      value: 1,
    });
    expect(textsOf(logs, "missileReclaim")).toEqual([
      "--- (5, 5)の浅瀬に命中、一帯が隆起しました。",
    ]);
  });

  it("names the downgraded defence facility", async () => {
    const logs = await fire(
      coms.coms.missileNM.id,
      { kind: LandKind.Defence, value: 3 },
      () => 0,
    );
    expect(textsOf(logs, "defenceDowngrade")).toEqual([
      "--- (5, 5)のSS防衛施設はS防衛施設にレベルダウンしました。",
    ]);
  });

  it("names the monster before and after the mutation", async () => {
    const logs = await fire(coms.coms.bioMissile.id, {
      kind: LandKind.Monster,
      value: encodeMonsterValue(6, 4),
    });
    expect(textsOf(logs, "bioMonsterMutate")).toEqual([
      `Beta島(5, 5)の怪獣${ja.monsters[6]}が汚染の影響で怪獣${ja.monsters[13]}に突然変異しました。`,
    ]);
  });
});

describe("[C8] 工作員・コロニー・地下・ダミー命令", () => {
  it("names the kind of the successful spy operation only in the secret log", async () => {
    const { hako, alpha, beta } = await newHako();
    const { logs } = runCommand(
      hako,
      cmd(coms.coms.spyAgent.id, { target: beta.id, arg: 1 }),
      alpha.id,
      (n) => n - 1,
    );
    expect(textsOf(logs, "spyAgent")).toEqual([
      "Alpha島がBeta島に工作員派遣：アルミ箔散布(5, 5)を行い見事成功しました。",
    ]);
    expect(logs.every(({ mode }) => mode === "secret")).toBe(true);
  });

  it("names the target of a failed spy operation", async () => {
    const { hako, alpha, beta } = await newHako();
    const { logs } = runCommand(
      hako,
      cmd(coms.coms.spyAgent.id, { target: beta.id, arg: 1 }),
      alpha.id,
      () => 0,
    );
    expect(textsOf(logs, "spyFail")).toEqual([
      "Alpha島がBeta島に工作員派遣をしましたが、失敗して捕らえられました。",
    ]);
  });

  it("names the disguised command of a dummy order", async () => {
    const { hako, alpha } = await newHako();
    const { logs } = runCommand(
      hako,
      cmd(coms.coms.dummyOrder.id, { arg: 2 }),
      alpha.id,
      () => 0,
    );
    expect(textsOf(logs, "dummyOrder")).toEqual([
      "Alpha島(5, 5)の埋め立てはダミー命令です。",
    ]);
  });

  it("names the island hit by the colony and the S monster, not the kind", () => {
    const base = {
      v: 1,
      kind: "qhako.event",
      island: "Alpha",
      target: "Beta",
    } as const;
    expect(textOf({ ...base, eventKey: "colonyDrop" })).toBe(
      "Alpha島が、降下させたスペースコロニーが遂にBeta島へ墜落しました。",
    );
    expect(textOf({ ...base, eventKey: "sendSMonsterArrive" })).toBe(
      "Alpha島が、送り込んだ怪獣がBeta島に到着した模様！！",
    );
  });

  it("logs the underground facility and both coordinates in the secret log", async () => {
    const { hako, alpha } = await newHako();
    alpha.lands[5][5] = { kind: LandKind.Plains, value: 0 };
    runCommand(hako, cmd(coms.coms.dokan.id), alpha.id, () => 0);
    hako.logData.beginTurn();
    runCommand(
      hako,
      cmd(coms.coms.ugBuild.id, { arg: 1, tx: 0, ty: 1 }),
      alpha.id,
      () => 0,
    );
    hako.logData.flushTurn();
    const texts = hako.logData
      .getLog()
      .filter((l) => l.secret)
      .map((l) => formatLogText(l.log, ja));
    expect(texts).toContain(
      "Alpha島(5, 5)の(0, 1)で地下農場建設が行われました。",
    );
    const publicLogs = hako.logData.getLog().filter((l) => !l.secret);
    expect(JSON.stringify(publicLogs)).not.toContain("undergroundPoint");
  });
});

describe("[C8] 怪獣", () => {
  const step = async (
    monster: [number, number],
    land: Land,
    random: (n: number) => number,
    turn = 11,
  ) => {
    const { hako, alpha } = await newHako();
    hako.islandTurn = turn;
    const dest = stepHex(5, 5, 1);
    alpha.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(...monster),
    };
    alpha.lands[dest.sx][dest.sy] = land;
    const { ctx, logs } = makeCtx(hako, random);
    processQhakoMonsters(ctx, hako, alpha, ...orderedPoints());
    return { logs, at: `Alpha島(${dest.sx}, ${dest.sy})` };
  };

  it("names the monster and the deathtrap", async () => {
    const { logs, at } = await step(
      [1, 1],
      { kind: LandKind.Deathtrap, value: 3 },
      () => 0,
    );
    const name = `怪獣${ja.monsters[1]}`;
    expect(textsOf(logs, "deathtrapKill")).toEqual([
      `${name}が${at}のデストラップへ到達、デストラップが作動し${name}は跡形も無く消え去りました！！`,
    ]);
  });

  it("names the trampled terrain when money is dropped", async () => {
    const { logs, at } = await step(
      [24, 1],
      { kind: LandKind.Farm, value: 20 },
      (n) => (n === 4 ? 1 : 0),
    );
    expect(textsOf(logs, "monsterMoneyDrop")).toEqual([
      `${at}の農場が怪獣${ja.monsters[24]}に踏み荒らされましたが、2000億円を落としました。`,
    ]);
  });

  it("names the undersea farm trampled by a sea monster", async () => {
    const { logs, at } = await step(
      [9, 3],
      { kind: LandKind.Sea, value: 0, kind2: LandKind.Farm, value2: 20 },
      () => 0,
    );
    expect(logs.map(({ event }) => textOf(event)).join()).toContain(
      `${at}の海底農場が`,
    );
  });

  it("hides only the coordinates of the camouflaged monster", async () => {
    const { logs } = await step(
      [26, 3],
      { kind: LandKind.Farm, value: 20 },
      () => 0,
    );
    expect(textsOf(logs, "monsterMoveHidden")).toEqual([
      `Alpha島(?, ?)の農場が怪獣${ja.monsters[26]}に踏み荒らされました。`,
    ]);
  });

  it("names the owner of the trampled ship", () => {
    const event: LogEvent = {
      v: 1,
      kind: "growth.monsterTrample",
      island: "Alpha",
      point: [1, 2],
      landKind: LandKind.FishSShip,
      landValue: encodeShipValue(1, 1, 2),
      landOwner: "Beta",
      monsterKind: 1,
    };
    expect(textOf(event)).toContain("小型漁船(Beta島所属)");
  });
});

describe("[L4][C8] 予定地に建てられないとき", () => {
  const failText = async (land: Land, kind = coms.coms.farm.id) => {
    const { hako, alpha } = await newHako();
    alpha.lands[5][5] = land;
    hako.logData.beginTurn();
    runCommand(hako, cmd(kind), alpha.id, () => 0);
    hako.logData.flushTurn();
    return hako.logData.getLog().map((l) => formatLogText(l.log, ja));
  };

  it("names undersea cities and farms instead of the sea", async () => {
    const city: Land = {
      kind: LandKind.Sea,
      value: 0,
      kind2: LandKind.Town,
      value2: 50,
    };
    const farm: Land = { ...city, kind2: LandKind.Farm, value2: 20 };
    expect((await failText(city)).join()).toContain("が海底都市だったため");
    expect((await failText(farm)).join()).toContain("が海底農場だったため");
  });

  it("names the owner of a ship but keeps the ghost ship disguised", async () => {
    const value = encodeShipValue(1, 1, 2);
    expect(
      (await failText({ kind: LandKind.FishSShip, value })).join(),
    ).toContain("が小型漁船(Beta島所属)だったため");
    expect(
      (await failText({ kind: LandKind.GhostShip, value })).join(),
    ).toContain("が海だったため");
  });
});

describe("[L1] ミサイルが当たった施設の状態", () => {
  const hit = async (land: Land, kind = coms.coms.missileNM.id) => {
    const { hako, alpha, beta } = await newHako();
    alpha.lands[1][1] = { kind: LandKind.Base, value: 200 };
    beta.lands[5][5] = land;
    hako.logData.beginTurn();
    runCommand(hako, cmd(kind, { target: beta.id, arg: 1 }), alpha.id, () => 0);
    hako.logData.flushTurn();
    return hako.logData
      .getLog()
      .filter((l) => parseLogEvent(l.log)?.kind === "missile.hit")
      .map((l) => formatLogText(l.log, ja));
  };

  it("distinguishes damaged, reverted and destroyed facilities", async () => {
    const [damaged] = await hit({ kind: LandKind.Town, value: 200 });
    expect(damaged).toContain("都市に命中、一帯が被害を受けました。");
    const [reverted] = await hit({ kind: LandKind.MegaFact, value: 1 });
    expect(reverted).toContain(
      "に命中、一帯が被害を受け工場に戻ってしまいました。",
    );
    const [destroyed] = await hit({ kind: LandKind.Town, value: 50 });
    expect(destroyed).toContain("に命中、一帯が壊滅しました。");
  });
});

describe("[L2] 兵器不足の中止", () => {
  it.each([
    ["ミサイル発射", coms.coms.missileLD.id, 1],
    ["コロニー降下", coms.coms.colonyDrop.id, 0],
    ["怪獣建造", coms.coms.sendSMonster.id, 1],
    ["怪獣建造", coms.coms.sendmonster.id, 2],
  ])("says that weapons are short for %s (%i)", async (label, kind, arg) => {
    const { hako, alpha, beta } = await newHako();
    alpha.money = 99999;
    alpha.weapon = 0;
    alpha.prize = "512,0,0,";
    const { logs } = runCommand(
      hako,
      cmd(kind, { target: beta.id, arg }),
      alpha.id,
      () => 0,
    );
    expect(logs.map((l) => textOf(l.event))).toEqual([
      `Alpha島で予定されていた${ja.commands[kind]}は、${label}に必要な兵器不足のため中止されました。`,
    ]);
  });
});

describe("[L3] 誘導弾の対象がいないとき", () => {
  it("says that there is no suitable monster", async () => {
    const { hako, alpha, beta } = await newHako();
    alpha.lands[1][1] = { kind: LandKind.Base, value: 200 };
    const { logs } = runCommand(
      hako,
      cmd(coms.coms.missileMGM.id, { target: beta.id, arg: 1 }),
      alpha.id,
      () => 0,
    );
    expect(logs.map((l) => textOf(l.event))).toEqual([
      `Alpha島で予定されていた${ja.commands[coms.coms.missileMGM.id]}は、適当な怪獣がいなかったため中止されました。`,
    ]);
  });
});

describe("[L5] 巨大地形への発展", () => {
  it("names the merged town by its size, rounded for the API", async () => {
    const { hako, alpha } = await newHako();
    alpha.lands[5][5] = { kind: LandKind.Town, value: 205 };
    const partner = stepHex(5, 5, 1);
    alpha.lands[partner.sx][partner.sy] = { kind: LandKind.Town, value: 200 };
    const { ctx, logs } = makeCtx(hako, () => 0);
    tryMergeGiantPairAtHex(alpha, 5, 5, 205, 2, {
      ctx,
      random: () => 0,
      strictPerl: true,
    });
    const [log] = logs;
    expect(textOf(log.event)).toContain("の都市が巨大都市に発展しました。");
    expect(sanitize(log.event)).toMatchObject({ landValue: 100 });
  });
});

describe("[L8] 1発も撃てなかったとき", () => {
  const nm = coms.coms.missileNM;

  it("logs 0 shots when the money equals the cost of one shot", async () => {
    const { hako, alpha, beta } = await newHako();
    alpha.lands[1][1] = { kind: LandKind.Base, value: 200 };
    alpha.money = nm.cost;
    const { logs } = runCommand(
      hako,
      cmd(nm.id, { target: beta.id, arg: 1 }),
      alpha.id,
      () => 0,
    );
    expect(logs.map((l) => textOf(l.event))).toEqual([
      `Alpha島がBeta島(5, 5)地点に向けて0発の${ja.commands[nm.id]}を行いました。(命中0、無害0、天候0、防衛0)`,
    ]);
  });

  it("logs 0 shots of a stealth missile to both islands", async () => {
    const { hako, alpha, beta } = await newHako();
    alpha.lands[1][1] = { kind: LandKind.Dokan, value: 0 };
    const { logs } = runCommand(
      hako,
      cmd(coms.coms.missileST.id, { target: beta.id, arg: 1 }),
      alpha.id,
      () => 0,
    );
    expect(logs.map((l) => [l.mode, l.id])).toEqual([
      ["secret", alpha.id],
      ["late", beta.id],
    ]);
    expect(textOf(logs[1].event)).toContain("何者かが");
    expect(textOf(logs[1].event)).toContain("0発の");
  });
});

describe("[C8][L6] 宇宙と海域のログ", () => {
  const spaceCmd = async (kind: number, land: Land, arg = 0) => {
    const { hako, alpha } = await newHako();
    alpha.prize = "512,0,0,";
    alpha.money = 99999;
    hako.spaceMap.grid[3][3] = land;
    const { ctx, logs } = makeCtx(hako, () => 0);
    executeSpaceCommand(ctx, alpha, cmd(kind, { x: 3, y: 3, arg }), 100);
    return logs;
  };

  it("puts the coordinates of a space command on the space map", async () => {
    const [log] = await spaceCmd(coms.coms.spaceLaunch.id, {
      kind: LandKind.Sea,
      value: 0,
    });
    expect(textOf(log.event)).toBe(
      "宇宙(3, 3)でAlpha島による宇宙ユニット建設が行われました。",
    );
  });

  it("logs how much food was sent to space", async () => {
    const [log] = await spaceCmd(
      coms.coms.spaceFood.id,
      { kind: LandKind.Sea, value: 0 },
      2,
    );
    expect(textOf(log.event)).toBe(
      "Alpha島が宇宙へ20000トンの宇宙食料打上げを行いました。",
    );
  });

  it("names the terrain lost to wide damage", async () => {
    const { hako } = await newHako();
    hako.spaceMap.grid[3][3] = { kind: LandKind.SpaceFactory, value: 30 };
    const { ctx, logs } = makeCtx(hako, () => 0);
    wideDamageSpace(ctx, hako.spaceMap, 3, 3, 1, 1);
    expect(logs.map((l) => textOf(l.event))).toEqual([
      "宇宙(3, 3)の宇宙工場は一瞬にして虚無になりました。",
    ]);
  });

  it("names the monster and the raided island on the ocean", async () => {
    const event: LogEvent = {
      v: 1,
      kind: "qhako.oceanEvent",
      eventKey: "monsterAttack",
      island: "Beta",
      point: [4, 5],
      monsterKind: 9,
    };
    expect(textOf(event)).toBe(
      "怪獣シーいのらが海域(4, 5)のBeta島へ特攻しました。",
    );
    // 値の無い古いログも、座標を島のものとして書かない
    const old: LogEvent = {
      v: 1,
      kind: "qhako.spaceEvent",
      eventKey: "rebellion",
      island: "Alpha",
      point: [1, 2],
    };
    expect(textOf(old)).toBe("宇宙(1, 2)（Alpha島）：宇宙施設が独立蜂起。");
    expect(textOf(old, en)).toContain("Space (1, 2) (Alpha Island)");
  });
});

describe("[L13] 海域ミサイルの1発ごとのログ", () => {
  it.each([
    [
      "protected island",
      { kind: LandKind.OceanPlayer, value: 2, value2: 0 },
      0,
    ],
    ["shield", { kind: LandKind.OceanPlayer, value: 2, value2: 3 }, 100],
    ["uninhabited island", { kind: LandKind.OceanIsland, value: 0 }, 100],
    ["sea", { kind: LandKind.Sea, value: 0 }, 100],
  ] as Array<[string, Land, number]>)(
    "logs only the summary for a shot at a %s",
    async (_name, land, evil) => {
      const { hako, alpha, beta } = await newHako();
      beta.evil = evil;
      alpha.lands[1][1] = { kind: LandKind.Base, value: 200 };
      hako.oceanMap.grid[4][4] = land;
      const { ctx, logs } = makeCtx(hako, () => 0);
      const kind = coms.coms.oceanMissilePP.id;
      executeOceanCommand(ctx, alpha, cmd(kind, { x: 4, y: 4, arg: 1 }), 50);
      expect(logs.map((l) => l.event.kind)).toEqual(["qhako.missileSummary"]);
    },
  );
});

describe("[L11] 宇宙の命令の中止理由", () => {
  const C = coms.coms;
  const other = { value2: 0, nation: 2 };
  it.each([
    [C.spaceOccupy.id, { kind: LandKind.Sea, value: 0 }, "占領できない地形の"],
    [
      C.spaceCity.id,
      { kind: LandKind.SpaceUnit, value: 10, ...other },
      "所有以外の",
    ],
    [
      C.spaceFarm.id,
      { kind: LandKind.SpaceUnit, value: 0 },
      "建設できない地形の",
    ],
    [C.satWeather.id, { kind: LandKind.SpaceUnit, value: 10 }, "資材不足の"],
    [C.spaceBase.id, { kind: LandKind.SpaceUnit, value: 10 }, "資材不足の"],
  ] as Array<[number, Land, string]>)(
    "logs why command %i was cancelled",
    async (kind, land, reason) => {
      const { hako, alpha } = await newHako();
      alpha.prize = "512,0,0,";
      hako.spaceMap.grid[3][3] = land;
      const { ctx, logs } = makeCtx(hako, () => 0);
      const command = cmd(kind, { x: 3, y: 3 });
      expect(executeSpaceCommand(ctx, alpha, command, 100)).toBe(0);
      expect(alpha.money).toBe(9000);
      expect(logs.map((l) => [l.id, l.targetId, textOf(l.event)])).toEqual([
        [
          alpha.id,
          0,
          `宇宙(3, 3)で予定されていた${ja.commands[kind]}は、${reason}ため中止されました。`,
        ],
      ]);
    },
  );

  it("distinguishes a failed occupation from a successful one", async () => {
    const { hako, alpha } = await newHako();
    alpha.prize = "512,0,0,";
    hako.spaceMap.grid[3][3] = {
      kind: LandKind.SpaceFarm,
      value: 10,
      ...other,
    };
    const near = stepHex(3, 3, 1);
    hako.spaceMap.grid[near.sx][near.sy] = {
      kind: LandKind.SpaceFarm,
      value: 10,
      ...other,
    };
    const command = cmd(C.spaceOccupy.id, { x: 3, y: 3 });
    const run = (roll: number) => {
      const { ctx, logs } = makeCtx(hako, () => roll);
      executeSpaceCommand(ctx, alpha, command, 100);
      return logs.map((l) => textOf(l.event));
    };
    const name = ja.commands[C.spaceOccupy.id];
    expect(run(1)).toEqual([
      `宇宙(3, 3)で予定されていた${name}は、抵抗勢力のため失敗しました。`,
    ]);
    expect(run(0)).toEqual([
      `宇宙(3, 3)でAlpha島による${name}が行われました。`,
    ]);
  });
});

describe("[L10] トーナメントの敗退", () => {
  it("logs the defeat of every loser, including the revived one", async () => {
    applyRuleset("qhako");
    settings.gameMode = "tournament";
    settings.yosenTurn = 10;
    const hako = new Hakojima();
    const ids: number[] = [];
    for (const [name, pop] of [
      ["Win1", 1000],
      ["Lose1", 500],
      ["Win2", 900],
      ["Lose2", 600],
      ["Win3", 800],
      ["Lose3", 300],
    ] as const) {
      const id = await mustCreateIsland(hako, name);
      mustGetIsland(hako, id).pop = pop;
      ids.push(id);
    }
    hako.islandTurn = 60;
    Object.assign(hako.community.tournament, {
      phase: "battle",
      round: 1,
      pairs: [0, 2, 4].map((i) => ({
        islandAId: ids[i],
        islandBId: ids[i + 1],
      })),
    });
    hako.logData.beginTurn();
    processGameModePreSort(hako, () => 0);
    hako.logData.flushTurn();
    const texts = hako.logData.getLog().map((l) => formatLogText(l.log, ja));
    for (const name of ["Lose1", "Lose2", "Lose3"]) {
      expect(texts).toContain(`${name}島、敗退。`);
    }
    expect(texts).toContain("Lose2島、敗者復活！");
  });

  it("says that an island failed to qualify", () => {
    expect(
      textOf({
        v: 1,
        kind: "qhako.event",
        eventKey: "tournament_lose_out",
        island: "Alpha",
      }),
    ).toBe("Alpha島、予選落ち。");
  });
});

describe("[L29] 取引のログ", () => {
  const settle = async (
    stock: number,
    offer: Partial<ExchangeOffer> = {},
    overrides: {
      exchangeAutoMode?: boolean;
      exchangePenaltySwitch?: boolean;
    } = {},
  ) => {
    const { hako, alpha, beta } = await newHako();
    alpha.ore = 500;
    beta.money = stock;
    hako.community.settingsOverrides = {
      ...hako.community.settingsOverrides,
      ...overrides,
    };
    hako.community.offers.push({
      id: 7,
      sellerId: alpha.id,
      sellResource: "ore",
      sellAmount: 100,
      wantResource: "money",
      wantAmount: 200,
      bidStage: 1,
      bidderId: beta.id,
      bidAmount: 300,
      expireTurn: 99,
      ...offer,
    });
    hako.logData.beginTurn();
    settleExchangeOffer(hako, 7);
    hako.logData.flushTurn();
    return hako.logData
      .getLog()
      .map((l) => formatLogText(l.log, ja))
      .filter((text) => text.startsWith("取引番号"));
  };
  const settled =
    "取引番号 7 はAlpha島が鉱石100トン、Beta島が資金300億円を交換することで成立しました。";
  const shortage = "取引番号 7 はBeta島に資金300億円の備蓄がないことが判明！！";

  it("logs what was exchanged", async () => {
    expect(await settle(1000)).toEqual([`${settled}（自動取引）`]);
    expect(await settle(1000, {}, { exchangeAutoMode: false })).toEqual([
      `${settled}（手動取引）`,
    ]);
    const npc = { sellerId: -1, npc: "鉱石組合" };
    expect(await settle(1000, npc, { exchangeAutoMode: false })).toEqual([
      "取引番号 7 は鉱石組合が鉱石100トン、Beta島が資金300億円を交換することで成立しました。（自動取引）",
    ]);
  });

  it("logs what was short and the size of the sanction", async () => {
    expect(await settle(100)).toContain(
      `${shortage}箱庭資源取引委員会では制裁発動(3)を決定しました。`,
    );
  });

  it("does not mention sanctions when they are turned off", async () => {
    expect(await settle(100, {}, { exchangePenaltySwitch: false })).toContain(
      `${shortage}取引は行われませんでした。`,
    );
  });

  it("explains void and reopened trades", () => {
    const base = {
      v: 1,
      kind: "qhako.event",
      island: "Alpha",
      amount: 7,
    } as const;
    expect(textOf({ ...base, eventKey: "exchangeExpired" })).toBe(
      "取引番号 7 は応募がなかったために無効となりました。",
    );
    expect(textOf({ ...base, eventKey: "exchangeSellerAbandoned" })).toBe(
      "取引番号 7 はAlpha島が無人島になったために無効となりました。",
    );
    expect(textOf({ ...base, eventKey: "exchangeBidderAbandoned" })).toBe(
      "取引番号 7 はAlpha島が無人島になったために募集継続となりました。",
    );
  });
});
