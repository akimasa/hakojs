import { afterEach, beforeEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import { encodeShipValue, stepHex } from "../../../src/core/hex";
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
import { processHexBank } from "../../../src/core/turn/qhakoEvents";
import {
  processQhakoMonsters,
  spawnKInoraMultiHex,
} from "../../../src/core/turn/qhakoMonsters";
import { processQhakoShips } from "../../../src/core/turn/qhakoShips";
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
        { v: 1, kind: "qhako.event", eventKey: "spyFail", island: "Alpha" },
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
