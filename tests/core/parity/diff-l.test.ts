import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Hakojima from "../../../src/core/Hakojima";
import { lands as LandKind } from "../../../src/core/lands";
import {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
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
import { mustCreateIsland } from "../../helpers/core";

type QhakoEvent = Extract<LogEvent, { kind: "qhako.event" }>;

const repos: GameRepository[] = [];

function setupServer() {
  const repo = openNodeRepository(":memory:");
  repos.push(repo);
  const hako = new Hakojima();
  repo.saveAll(hako);
  return { app: createApp(hako, repo), hako, repo };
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
