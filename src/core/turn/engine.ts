import type Hakojima from "../Hakojima";
import { estimateIsland } from "../hex";
import { formatPrize, parsePrize } from "../prize";
import { getIsland, pushHistory } from "../queries";
import settings from "../settings";
import { executeCommand } from "./commands";
import {
  applyIncome,
  createIslandMemo,
  type IslandMemo,
  randomArray,
  randomPointArray,
  type TurnContext,
} from "./context";
import { processIslandDisastersAndPrizes } from "./disasters";
import { processEachHex } from "./growth";

export interface TurnOptions {
  random?: (i: number) => number;
}

function defaultRandom(i: number): number {
  return Math.floor(Math.random() * i);
}

function createTurnContext(
  hako: Hakojima,
  islandMemo: Record<number, IslandMemo>,
  random: (i: number) => number,
): TurnContext {
  const publicLog = (log: string, id: number, targetId = 0): void => {
    hako.logData.pushPublic(log, hako.islandTurn, id, targetId);
  };
  const lateLog = (log: string, id: number, targetId = 0): void => {
    hako.logData.pushLate(log, hako.islandTurn, id, targetId);
  };
  const privateLog = (log: string, id: number, targetId = 0): void => {
    hako.logData.pushSecret(log, hako.islandTurn, id, targetId);
  };
  const logPrize = (id: number, name: string, prizeName: string): void => {
    publicLog(
      `<span class="name">${name}島</span>が<b>${prizeName}</b>を受賞しました。`,
      id,
    );
    pushHistory(
      hako,
      `<span class="name">${name}島</span>、<b>${prizeName}</b>を受賞`,
    );
  };

  return {
    get turn() {
      return hako.islandTurn;
    },
    get logData() {
      return hako.logData;
    },
    islandMemo,
    getIsland: (id) => getIsland(hako, id),
    random,
    publicLog,
    lateLog,
    privateLog,
    pushHistory: (log) => pushHistory(hako, log),
    logPrize,
  };
}

function sortIslandsByPop(hako: Hakojima): void {
  hako.islands = hako.islands
    .map((island, idx) => ({ island, idx }))
    .sort((a, b) => b.island.pop - a.island.pop || a.idx - b.idx)
    .map((item) => item.island);
}

export function turnMain(hako: Hakojima, options?: TurnOptions): void {
  // 最終更新時間を更新
  hako.islandLastTime += settings.unitTime * 1000;

  // ターン番号
  hako.islandTurn++;

  hako.logData.beginTurn();

  // 順番決め
  const order = randomArray(hako.islands.length);
  const { rpx, rpy } = randomPointArray();

  // islandMemoをリセットして初期化
  const islandMemo: Record<number, IslandMemo> = {};
  for (const island of hako.islands) {
    islandMemo[island.id] = createIslandMemo();
  }

  const ctx = createTurnContext(
    hako,
    islandMemo,
    options?.random ?? defaultRandom,
  );

  // 収入、消費フェイズ
  for (let i = 0; i < hako.islands.length; i++) {
    const island = hako.islands[order[i]];
    estimateIsland(island);
    applyIncome(island);
    islandMemo[island.id].oldPop = island.pop;
  }

  // コマンド処理
  for (let i = 0; i < hako.islands.length; i++) {
    const island = hako.islands[order[i]];
    while (executeCommand(ctx, island, rpx, rpy) === 0) {
      // コマンドがターンを消費しない間は続けて実行する
    }
  }

  // 成長および単ヘックス災害
  for (let i = 0; i < hako.islands.length; i++) {
    processEachHex(ctx, hako.islands[order[i]], rpx, rpy);
  }

  // 島全体処理および死滅判定
  for (let i = 0; i < hako.islands.length; i++) {
    const island = hako.islands[order[i]];
    processIslandDisastersAndPrizes(ctx, island, rpx, rpy);

    const memo = islandMemo[island.id];
    if (memo.dead === 1) {
      island.pop = 0;
    } else if (island.pop === 0) {
      memo.dead = 1;
      ctx.publicLog(
        `<span class="name">${island.name}島</span>から人がいなくなり、<b>無人島</b>になりました。`,
        island.id,
      );
      pushHistory(
        hako,
        `<span class="name">${island.name}島</span>、人がいなくなり<b>無人島</b>となる。`,
      );
    }
  }

  // 人口順に安定ソートし、消滅した島を除外
  sortIslandsByPop(hako);
  hako.islands = hako.islands.filter(
    (island) => islandMemo[island.id]?.dead !== 1,
  );

  // ターン杯処理
  if (
    hako.islands.length > 0 &&
    hako.islandTurn % settings.turnPrizeUnit === 0
  ) {
    const topIsland = hako.islands[0];
    ctx.logPrize(
      topIsland.id,
      topIsland.name,
      `${hako.islandTurn}${settings.prize[0]}`,
    );
    const parsed = parsePrize(topIsland.prize);
    parsed.turns.push(hako.islandTurn);
    topIsland.prize = formatPrize(parsed);
  }

  hako.logData.flushTurn();
  hako.logData.pruneOlderThan(hako.islandTurn - settings.logMax + 1);
}

export function checkAndAdvanceTurn(
  hako: Hakojima,
  now = Date.now(),
  options?: TurnOptions,
): boolean {
  if (now - hako.islandLastTime >= settings.unitTime * 1000) {
    turnMain(hako, options);
    return true;
  }
  return false;
}

export function debugAdvanceTurn(
  hako: Hakojima,
  options?: TurnOptions,
): boolean {
  if (settings.debug) {
    turnMain(hako, options);
    return true;
  }
  return false;
}
