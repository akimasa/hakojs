import { afterEach, beforeEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import {
  camouflageLands,
  encodeMonsterValue,
  encodeShipValue,
  stepHex,
} from "../../../src/core/hex";
import type { Command } from "../../../src/core/Island";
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
import { turnMain } from "../../../src/core/turn/engine";
import { processHexBank } from "../../../src/core/turn/qhakoEvents";
import {
  processQhakoMonsters,
  spawnKInoraMultiHex,
} from "../../../src/core/turn/qhakoMonsters";
import { processQhakoShips } from "../../../src/core/turn/qhakoShips";
import { executeSpaceCommand } from "../../../src/core/turn/submaps";
import {
  en,
  formatLogText,
  ja,
  type LogEvent,
  parseLogEvent,
} from "../../../src/i18n";
import {
  sanitizeLogForApi,
  toPublicLandValue,
} from "../../../src/i18n/publicLog";
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import type { GameRepository } from "../../../src/server/db/repository";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

type QhakoEvent = Extract<LogEvent, { kind: "qhako.event" }>;

const repos: GameRepository[] = [];

function setupServer() {
  const repo = openNodeRepository(":memory:");
  repos.push(repo);
  const hako = new Hakojima();
  repo.saveAll(hako);
  return { app: createApp(hako, repo), hako, repo };
}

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

const post = (body: unknown) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const sanitize = (event: LogEvent, secret = false) =>
  parseLogEvent(sanitizeLogForApi(JSON.stringify(event), secret));

beforeEach(() => {
  applyRuleset("qhako", { attackRestrictTurn: 0 });
});

afterEach(() => {
  for (const repo of repos.splice(0)) repo.close();
  resetSettingsToDefaults();
});

describe("[V1] API が返すログの内部値", () => {
  it("rounds land values without changing the displayed name in any locale", () => {
    for (const kind of Object.values(LandKind)) {
      if (typeof kind !== "number") continue;
      for (const value of [-1, 0, 1, 2, 5, 10, 21, 29, 57, 135, 1203, 3080]) {
        const rounded = toPublicLandValue(kind, value);
        for (const locale of [ja, en]) {
          expect(locale.lands.name(kind, rounded)).toBe(
            locale.lands.name(kind, value),
          );
        }
      }
    }
    // 経験値・規模・木の数・転移先は残らない
    for (const kind of [
      LandKind.Base,
      LandKind.Bank,
      LandKind.Forest,
      LandKind.Warp,
    ]) {
      expect(toPublicLandValue(kind, 137)).toBe(0);
    }
  });

  it("removes them from old saved logs on every route and keeps the text", async () => {
    const { app, hako, repo } = setupServer();
    const idA = await mustCreateIsland(hako, "Alpha");
    const idB = await mustCreateIsland(hako, "Beta");
    const hit: LogEvent = {
      v: 1,
      kind: "missile.hit",
      island: "Alpha",
      target: "Beta",
      point: [3, 4],
      targetPoint: [3, 5],
      comId: 31,
      landKind: LandKind.Base,
      landValue: 137,
    };
    hako.logData.pushEvent(hit, hako.islandTurn, idA, idB);
    // ST ミサイルの機密ログも相手の島の地形を持つ
    hako.logData.pushEvent(hit, hako.islandTurn, idA, idB, "secret");
    repo.saveAll(hako);

    const responses = await Promise.all([
      app.request("/api/logs"),
      app.request(`/api/island/${idB}`),
      app.request(`/api/island/${idB}/visit`, post({})),
      app.request(`/api/island/${idA}/login`, post({ password: "pw" })),
      app.request("/api/history/logs", post({ islandId: idA, password: "pw" })),
    ]);
    for (const res of responses) {
      expect(res.status).toBe(200);
      const body = (await res.json()) as
        | Array<{ log: string }>
        | { logs: Array<{ log: string }> };
      const logs = (Array.isArray(body) ? body : body.logs).filter((l) =>
        l.log.includes("missile.hit"),
      );
      expect(logs.length).toBeGreaterThan(0);
      for (const { log } of logs) {
        expect(log).not.toContain("137");
        expect(formatLogText(log, ja)).toBe(
          formatLogText(JSON.stringify(hit), ja),
        );
      }
    }
    // 保存されているログは変えない
    expect(hako.logData.getLog().some((l) => l.log.includes("137"))).toBe(true);
  });

  it("does not expose the aimed coordinates of an attack blocked by SSS2", () => {
    const base = {
      v: 1,
      kind: "qhako.event",
      eventKey: "sss2Blocked",
      island: "Alpha",
      point: [7, 8],
    } as const;
    const current = { ...base, target: "Beta", landKind: 31 } as const;
    for (const event of [base, current] as unknown as QhakoEvent[]) {
      const out = sanitize(event) as QhakoEvent;
      expect(out.point).toBeUndefined();
      expect(formatLogText(JSON.stringify(out), ja)).not.toContain("(7, 8)");
      expect(out.landKind).toBe(event.landKind);
    }
  });
});

describe("[V2] 森の自動伐採", () => {
  it("does not expose the point and income of old saved logs", () => {
    const old: LogEvent = {
      v: 1,
      kind: "qhako.event",
      eventKey: "autoTree",
      island: "Alpha",
      amount: 1000,
      point: [3, 4],
    };
    expect(sanitize(old)).toEqual({
      v: 1,
      kind: "qhako.event",
      eventKey: "autoTree",
      island: "Alpha",
    });
  });
});

describe("[V3] 銀行の公的資金救済", () => {
  it("keeps the bank size out of the public log, including old saved logs", async () => {
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "Alpha");
    const isl = mustGetIsland(hako, id);
    isl.lands[4][4] = { kind: LandKind.Bank, value: 90 };
    const { ctx, logs } = makeCtx(hako, () => 0);
    processHexBank(ctx, isl, 4, 4);
    expect(isl.lands[4][4].value).toBe(45);
    const pub = logs.find((l) => l.mode === "public");
    expect(pub?.event).toMatchObject({
      eventKey: "bankBailout",
      point: "hidden",
    });
    expect(JSON.stringify(pub?.event)).not.toContain("45");

    const old: LogEvent = {
      v: 1,
      kind: "qhako.event",
      eventKey: "bankBailout",
      island: "Alpha",
      amount: 45,
      point: "hidden",
    };
    expect(sanitize(old)).not.toHaveProperty("amount");
    // 島主だけが見る機密ログは変えない
    expect(sanitize(old, true)).toEqual(old);
  });
});

describe("[V4] 工作員の失敗", () => {
  it("does not reveal the kind of the operation", async () => {
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "Alpha");
    const idB = await mustCreateIsland(hako, "Beta");
    mustGetIsland(hako, idA).money = 100000;
    mustGetIsland(hako, idB).evil = 1000;
    for (const arg of [0, 1, 2]) {
      const { logs } = runCommand(
        hako,
        { kind: coms.coms.spyAgent.id, target: idB, x: 4, y: 4, arg },
        idA,
        () => 0,
      );
      expect(logs.map((l) => l.event)).toEqual([
        {
          v: 1,
          kind: "qhako.event",
          eventKey: "spyFail",
          island: "Alpha",
          target: "Beta",
          comId: coms.coms.spyAgent.id,
        },
      ]);
    }
    const old: LogEvent = {
      v: 1,
      kind: "qhako.event",
      eventKey: "spyFail",
      island: "Alpha",
      amount: 1,
    };
    expect(sanitize(old)).not.toHaveProperty("amount");
  });
});

describe("[V5] トーナメントで敗れた島の地図", () => {
  it("drops maps saved by older versions and does not serve them", async () => {
    const { app, hako, repo } = setupServer();
    await mustCreateIsland(hako, "Alpha");
    Object.assign(hako.community.tournament, {
      loserMaps: { 2: { islandName: "Beta", lands: [] } },
    });
    repo.saveAll(hako);
    const loaded = new Hakojima();
    repo.loadInto(loaded);
    expect(loaded.community.tournament).not.toHaveProperty("loserMaps");

    const summary = await createApp(loaded, repo).request("/api/islands");
    expect(await summary.text()).not.toContain("loserMaps");
    expect((await app.request("/api/tournament/fight-map/2")).status).toBe(404);
  });
});

describe("[V6] 相手の島の近況に出さないログ", () => {
  async function setupPair() {
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "Alpha");
    const idB = await mustCreateIsland(hako, "Beta");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    for (const isl of [islA, islB]) {
      isl.turnsu = 1000;
      isl.evil = 1000;
      isl.lands = makeEmptyLands();
    }
    return { hako, islA, islB };
  }

  it("records kinoraFly only for the island it left (Perl logEventP)", async () => {
    const { hako, islA, islB } = await setupPair();
    spawnKInoraMultiHex(islA, 3, 3, 0, 20);
    const { ctx, logs } = makeCtx(hako, (n) =>
      n === settings.islandSize ? 7 : n === hako.islands.length ? 1 : 0,
    );
    processQhakoMonsters(ctx, hako, islA, ...orderedPoints(), {
      skipOverloadSpawn: true,
    });
    const find = (key: string) =>
      logs.find((l) => "eventKey" in l.event && l.event.eventKey === key);
    expect(find("kinoraFly")).toMatchObject({ id: islA.id, targetId: 0 });
    expect(find("kinoraArrive")).toMatchObject({ id: islB.id, targetId: 0 });
  });

  it("records pirateHijack only for the island where it happened (Perl logShipDis)", async () => {
    const { hako, islA, islB } = await setupPair();
    const sea = { kind2: LandKind.Sea, value2: 0 };
    islA.lands[8][2] = {
      kind: LandKind.Pirate,
      value: encodeShipValue(1, 3, islB.id),
      ...sea,
    };
    const victim = stepHex(8, 2, 1);
    islA.lands[victim.sx][victim.sy] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(2, 1, islA.id),
      ...sea,
    };
    const { ctx, logs } = makeCtx(hako, (n) => n - 1);
    processQhakoShips(ctx, islA, ...orderedPoints());
    const hijack = logs.find(
      (l) => "eventKey" in l.event && l.event.eventKey === "pirateHijack",
    );
    expect(hijack).toMatchObject({ id: islA.id, targetId: 0 });
  });

  it("records a pet monster's retreat only for the retreating island (Perl logMonsEND)", async () => {
    const { hako, islA, islB } = await setupPair();
    const pet = {
      imageUrl: "",
      kind: 1,
      special: 0,
      stage: 1,
      hp: 10,
      maxHp: 40,
      atk: 5,
      def: 5,
      spd: 5,
      exp: 0,
      wins: 0,
    };
    islA.petMonster = { ...pet, name: "P", away: true, targetId: islB.id };
    islB.petMonster = { ...pet, name: "Q", away: false, targetId: islA.id };
    const { logs } = runCommand(
      hako,
      { kind: coms.coms.monsTettai.id, target: islB.id, x: 0, y: 0, arg: 0 },
      islA.id,
      () => 0,
    );
    expect(
      logs.map((l) => [
        "eventKey" in l.event && l.event.eventKey,
        l.id,
        l.targetId,
      ]),
    ).toEqual([
      ["flee", islA.id, 0],
      ["win", islA.id, 0],
    ]);
  });
});

describe("[V9] 偵察の結果", () => {
  it("names the terrain and what it really is (Perl logLandTruth)", async () => {
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "Alpha");
    const idB = await mustCreateIsland(hako, "Beta");
    mustGetIsland(hako, idA).money = 100000;
    const islB = mustGetIsland(hako, idB);
    islB.evil = 1000;
    islB.lands = makeEmptyLands();
    const cells: Array<[LandKind, number, string, string]> = [
      [LandKind.Forest, 77, "森はどうやら本物", "Forest"],
      [LandKind.Defence, 3, "SS防衛施設はどうやら本物", "SS Defense Base"],
      [LandKind.Bank, 88, "森はどうやら銀行", "Bank"],
      [LandKind.Haribote, 0, "防衛施設はどうやらハリボテ", "Decoy"],
      [LandKind.Haribote, 1, "防衛施設はどうやらハリボテいのら", "Inora"],
      [LandKind.GhostShip, 5000, "海はどうやら幽霊船", "Ghost"],
      [
        LandKind.Pirate,
        encodeShipValue(1, 3, idA),
        "海賊船はどうやら海賊船(Alpha島所属)",
        "Alpha",
      ],
    ];
    cells.forEach(([kind, value], i) => {
      const { sx, sy } = stepHex(5, 5, i);
      islB.lands[sx][sy] = { kind, value };
    });
    const { logs } = runCommand(
      hako,
      { kind: coms.coms.recon.id, target: idB, x: 5, y: 5, arg: 0 },
      idA,
      () => 0,
    );
    cells.forEach(([, , jaText, enText], i) => {
      const { sx, sy } = stepHex(5, 5, i);
      const { event, mode } = logs[i];
      expect(mode).toBe("secret");
      // API を通しても文は変わらず、規模や木の数は残らない
      const raw = sanitizeLogForApi(JSON.stringify(event), true);
      expect(raw).not.toMatch(/77|88/);
      expect(formatLogText(raw, ja)).toBe(
        `Beta島(${sx}, ${sy})地点の${jaText}のようです。`,
      );
      expect(formatLogText(raw, en)).toContain(enText);
    });
    // 地形種別だけを持つ古いログも名前で出る
    const old: LogEvent = {
      v: 1,
      kind: "qhako.event",
      eventKey: "reconSpot",
      island: "Beta",
      point: [5, 5],
      amount: LandKind.Bank,
    };
    expect(formatLogText(JSON.stringify(old), ja)).toBe(
      "Beta島(5, 5)地点の森はどうやら銀行のようです。",
    );
  });
});

describe("[V10] 宇宙ミサイルの戦果", () => {
  async function setupSpace() {
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "Alpha");
    const idB = await mustCreateIsland(hako, "Beta");
    const islA = mustGetIsland(hako, idA);
    islA.money = 1000000;
    islA.prize = "512,0,0,";
    const { grid } = hako.spaceMap;
    for (const col of grid) {
      for (const cell of col) {
        Object.assign(cell, { kind: LandKind.Sea, value: 0, nation: 0 });
      }
    }
    grid[1][1] = { kind: LandKind.SpaceBase, value: 0, nation: idA };
    const shoot = (
      random: (n: number) => number,
      command: Partial<Command> = {},
    ) => {
      const { ctx, logs } = makeCtx(hako, random);
      const kind = command.kind ?? coms.coms.spaceMissileGM.id;
      const result = executeSpaceCommand(
        ctx,
        islA,
        { kind, target: idA, x: 6, y: 6, arg: 1, ...command },
        100,
      );
      const texts = logs.map((l) => formatLogText(JSON.stringify(l.event), ja));
      return { result, logs, texts };
    };
    return { hako, grid, idA, idB, shoot };
  }
  // 50% の外れだけを避ける
  const hitRandom = (n: number) => (n === 2 ? 1 : 0);
  const summary = (counts: string) =>
    `Alpha島が宇宙(6, 6)地点に向けて1発の宇宙誘導ミサイル発射を行いました。(${counts})`;

  it("reports what was hit, its owner, and the breakdown", async () => {
    const { grid, idB, shoot } = await setupSpace();
    const cases: Array<[LandKind, number, string]> = [
      [
        LandKind.SpaceCity,
        150,
        "宇宙都市(Beta島)に命中、一帯が被害を受けました。",
      ],
      [
        LandKind.SpaceFarm,
        11,
        "宇宙農場(Beta島)に命中、一帯が破壊されました。",
      ],
      [
        LandKind.SpaceUnit,
        1,
        "宇宙建設中ユニット(Beta島)に命中、一帯が宇宙の塵になりました。",
      ],
      [
        LandKind.SpaceUnit,
        10,
        "宇宙ユニット(Beta島)に命中、一帯が破壊されました。",
      ],
    ];
    for (const [kind, value, text] of cases) {
      grid[6][6] = { kind, value, nation: idB };
      const { result, logs, texts } = shoot(hitRandom);
      expect(result).toBe(1);
      expect(texts).toEqual([
        `--- (6, 6)の${text}`,
        summary("命中1、無害0、失敗0、防衛0"),
      ]);
      expect(logs.every((l) => l.targetId === 999)).toBe(true);
      expect(formatLogText(JSON.stringify(logs[0].event), en)).toContain(
        "(Beta",
      );
    }
  });

  it("names the monster that was hit or killed", async () => {
    const { grid, shoot } = await setupSpace();
    grid[6][6] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 2),
      nation: 0,
    };
    const name = ja.monsters[1];
    expect(shoot(hitRandom).texts[0]).toBe(
      `--- (6, 6)の怪獣${name}に命中、怪獣${name}は苦しそうに咆哮しました。`,
    );
    expect(shoot(hitRandom).texts[0]).toBe(
      `--- (6, 6)の怪獣${name}に命中、怪獣${name}は力尽き、倒れました。`,
    );
  });

  it("counts harmless, missed and intercepted shots", async () => {
    const { grid, idB, shoot } = await setupSpace();
    expect(shoot(hitRandom).texts).toEqual([
      summary("命中0、無害1、失敗0、防衛0"),
    ]);
    expect(shoot(() => 0).texts).toEqual([
      summary("命中0、無害0、失敗1、防衛0"),
    ]);
    // 何も無い所への着弾も、宇宙防衛施設の範囲内なら迎撃される
    const { sx, sy } = stepHex(6, 6, 1);
    grid[sx][sy] = { kind: LandKind.SpaceDefence, value: 10, nation: idB };
    expect(shoot(hitRandom).texts).toEqual([
      summary("命中0、無害0、失敗0、防衛1"),
    ]);
  });

  it("logs the cancellation when the guided missile finds no monster", async () => {
    const { idA, shoot } = await setupSpace();
    const { result, logs, texts } = shoot(hitRandom, {
      kind: coms.coms.spaceMissileMGM.id,
    });
    expect(result).toBe(0);
    expect(texts).toEqual([
      "Alpha島で予定されていた宇宙怪獣誘導弾発射は、適当な怪獣がいなかったため中止されました。",
    ]);
    expect(logs[0]).toMatchObject({ id: idA, targetId: 0 });
  });
});

describe("[V11] ST ミサイルで起きた変化", () => {
  it("records them for both the shooter and the target (Perl logDefenceD / logDefenceS / logMonsRei)", async () => {
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "Alpha");
    const idB = await mustCreateIsland(hako, "Beta");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);
    for (const isl of [islA, islB]) {
      isl.turnsu = 1000;
      isl.evil = 1000;
      isl.money = 100000;
    }
    const shoot = (kind: LandKind, value: number) => {
      islA.lands = makeEmptyLands();
      islA.lands[1][1] = { kind: LandKind.Base, value: 200 };
      islB.lands = makeEmptyLands();
      islB.lands[5][5] = { kind, value };
      if (kind === LandKind.Town) {
        const { sx, sy } = stepHex(5, 5, 1);
        islB.lands[sx][sy] = { kind: LandKind.Defence, value: 0 };
      }
      const st = coms.coms.missileST.id;
      return runCommand(
        hako,
        { kind: st, target: idB, x: 5, y: 5, arg: 1 },
        idA,
        () => 0,
      ).logs;
    };
    const cases: Array<[string, LandKind, number]> = [
      ["defenceDowngrade", LandKind.Defence, 2],
      ["defenceUpgrade", LandKind.Town, 100],
      ["warpMissile", LandKind.Warp, idA],
      ["monsterMutateJibakurei", LandKind.Monster, encodeMonsterValue(5, 1)],
    ];
    for (const [key, kind, value] of cases) {
      const log = shoot(kind, value).find(
        (l) => "eventKey" in l.event && l.event.eventKey === key,
      );
      expect(log, key).toMatchObject({
        id: idA,
        targetId: idB,
        mode: "public",
      });
    }
  });
});

describe("[V13] アシュラの属性", () => {
  it("uses the drawn special only during the turn, not for the map", async () => {
    const hako = new Hakojima();
    const isl = mustGetIsland(hako, await mustCreateIsland(hako, "Alpha"));
    const during = new Set<number>();
    const push = hako.logData.pushEvent.bind(hako.logData);
    hako.logData.pushEvent = (...args) => {
      during.add(settings.monsterSpecial[19]);
      push(...args);
    };
    // random(7) = 6 -> 属性8 (周囲1ヘックスに霧)
    turnMain(hako, { random: (n) => n - 1 });
    expect([...during]).toEqual([8]);
    expect(settings.monsterSpecial[19]).toBe(0);

    isl.lands = makeEmptyLands();
    isl.lands[5][5] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(19, 3),
    };
    const { sx, sy } = stepHex(5, 5, 1);
    isl.lands[sx][sy] = { kind: LandKind.Town, value: 50 };
    const shown = camouflageLands(isl.lands, {
      isOwner: true,
      islandId: isl.id,
    });
    expect(shown[sx][sy]).toMatchObject({ kind: LandKind.Town, value: 50 });
  });
});
