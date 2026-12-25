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
