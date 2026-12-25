import { afterEach, beforeEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import {
  executeSpaceCommand,
  OCEAN_LOG_ID,
  SPACE_LOG_ID,
} from "../../../src/core/turn/submaps";
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import type { GameRepository } from "../../../src/server/db/repository";
import { mustCreateIsland, mustGetIsland } from "../../helpers/core";

const C = coms.coms;

describe("qhako 差分 W: 近況・一覧・リンク", () => {
  const repos: GameRepository[] = [];

  beforeEach(() => {
    applyRuleset("qhako");
  });

  afterEach(() => {
    resetSettingsToDefaults();
    while (repos.length > 0) repos.pop()?.close();
  });

  function setupApp(hako: Hakojima) {
    const repo = openNodeRepository(":memory:");
    repos.push(repo);
    repo.saveAll(hako);
    return createApp(hako, repo);
  }

  it("[Y1][L19] 宇宙・海域の近況に、その番号が付いた公開ログだけを出す", async () => {
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "宇宙海域");
    hako.logData.replaceLogs([]);
    const turn = hako.islandTurn;
    const spaceEvent = (eventKey: string) =>
      ({
        v: 1,
        kind: "qhako.spaceEvent",
        island: "宇宙海域",
        eventKey,
        point: [1, 2],
      }) as Parameters<typeof hako.logData.pushEvent>[0];
    // 島の番号だけが付いたログは、種類や島名に関係なく出さない
    hako.logData.pushEvent(
      {
        v: 1,
        kind: "qhako.shipEvent",
        island: "宇宙海域",
        eventKey: "returned",
        point: [1, 1],
      },
      turn,
      id,
    );
    hako.logData.pushEvent(spaceEvent("noSpacePrize"), turn, id);
    // 宇宙・海域の番号が付いたログ (id1 でも id2 でもよい)
    hako.logData.pushEvent(spaceEvent("solarWindEnd"), turn, SPACE_LOG_ID);
    hako.logData.pushEvent(spaceEvent("rebellion"), turn, id, SPACE_LOG_ID);
    hako.logData.pushEvent(
      {
        v: 1,
        kind: "qhako.oceanEvent",
        island: "宇宙海域",
        eventKey: "monsterHit",
        point: [3, 3],
      },
      turn,
      id,
      OCEAN_LOG_ID,
    );
    // 機密ログは番号が合っても出さない
    hako.logData.pushEvent(
      spaceEvent("solarWind"),
      turn,
      SPACE_LOG_ID,
      0,
      "secret",
    );
    const app = setupApp(hako);
    const keys = async (path: string) => {
      const body = (await (await app.request(path)).json()) as {
        logs: Array<{ log: string }>;
      };
      return body.logs.map((l) => JSON.parse(l.log).eventKey);
    };
    expect(await keys("/api/space")).toEqual(["solarWindEnd", "rebellion"]);
    expect(await keys("/api/ocean")).toEqual(["monsterHit"]);
  });

  it("[Y1] 技術不足・宇宙風・基地が無いことによる中止に、宇宙の番号を付けない", async () => {
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "W");
    const island = mustGetIsland(hako, id);
    island.money = 1000000;
    const logged: Array<[string, number, number]> = [];
    const ctx: TurnContext = {
      turn: hako.islandTurn,
      hako,
      spaceMap: hako.spaceMap,
      logData: hako.logData,
      islandMemo: { [id]: createIslandMemo() },
      getAllIslands: () => hako.islands,
      getIsland: (n) => hako.islands.find((i) => i.id === n),
      random: () => 0,
      logEvent: (event, logId, targetId = 0) => {
        logged.push([
          "eventKey" in event ? String(event.eventKey) : event.kind,
          logId,
          targetId,
        ]);
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    const run = () =>
      executeSpaceCommand(
        ctx,
        island,
        { kind: C.spaceMissile.id, target: id, x: 1, y: 1, arg: 1 },
        100,
      );
    island.prize = "0,0,";
    expect(run()).toBe(0);
    island.prize = "512,0,";
    const space = hako.spaceMap as typeof hako.spaceMap & {
      solarWindActive?: boolean;
      solarWindTurn?: number;
    };
    space.solarWindActive = true;
    space.solarWindTurn = undefined;
    expect(run()).toBe(0);
    space.solarWindActive = false;
    expect(run()).toBe(0);
    expect(logged).toEqual([
      ["noSpacePrize", id, 0],
      ["solarWindAbort", id, 0],
      ["missile.noBase", id, 0],
    ]);
  });
});
