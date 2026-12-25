import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Hakojima from "../../../src/core/Hakojima";
import { lands as LandKind } from "../../../src/core/lands";
import {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { processHexBank } from "../../../src/core/turn/qhakoEvents";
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
import { mustCreateIsland, mustGetIsland } from "../../helpers/core";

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

const post = (body: unknown) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const sanitize = (event: LogEvent, secret = false) =>
  parseLogEvent(sanitizeLogForApi(JSON.stringify(event), secret));

beforeEach(() => {
  applyRuleset("qhako");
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
