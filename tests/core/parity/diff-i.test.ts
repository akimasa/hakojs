import { afterEach, describe, expect, it } from "vitest";
import {
  computeCampInfoList,
  recordMonsterKill,
  recordPrizeMoney,
  recordWorldStatsHistory,
} from "../../../src/core/community";
import coms from "../../../src/core/coms";
import Hakojima from "../../../src/core/Hakojima";
import { encodeShipValue } from "../../../src/core/hex";
import {
  type Island,
  type Land,
  lands as LandKind,
} from "../../../src/core/Island";
import { createBattleField } from "../../../src/core/islandActions";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { turnMain } from "../../../src/core/turn/engine";
import { evaluateDepartmentPrizes } from "../../../src/core/turn/qhakoEvents";
import { spaceEstimate } from "../../../src/core/turn/submaps";
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import type { GameRepository } from "../../../src/server/db/repository";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

const repos: GameRepository[] = [];

afterEach(() => {
  resetSettingsToDefaults();
  while (repos.length > 0) repos.pop()?.close();
});

function openMemoryRepo(): GameRepository {
  const repo = openNodeRepository(":memory:");
  repos.push(repo);
  return repo;
}

// 災害・天候などの確率イベントが起きにくい乱数
const highRandom = (n: number) => Math.max(0, n - 1);

/** 次のターンが部門賞ターンになる世界に、町だけの島を並べる。 */
async function setupPrizeTurn(
  names: string[],
): Promise<{ hako: Hakojima; islands: Island[] }> {
  applyRuleset("qhako", { giveupTurn: 999 });
  const hako = new Hakojima();
  const islands: Island[] = [];
  for (const name of names) {
    const isl = mustGetIsland(hako, await mustCreateIsland(hako, name));
    isl.lands = makeEmptyLands();
    isl.lands[5][5] = { kind: LandKind.Town, value: 100 };
    isl.food = 50000;
    isl.money = 10000;
    islands.push(isl);
  }
  hako.islandTurn = settings.turnPrizeVarious - 1;
  return { hako, islands };
}

function place(isl: Island, cells: Land[], row = 1): void {
  cells.forEach((cell, i) => {
    isl.lands[1 + i][row] = cell;
  });
}

describe("[R1] 部門賞の採点基準 (Perl hako-turn.cgi:212-307, 9633-9693)", () => {
  const cell = (kind: LandKind, value = 0): Land => ({ kind, value });

  it("ミサイル王は基地の個数でなく発射可能数で決まり、SS防衛施設と土管も数える", async () => {
    const { hako, islands } = await setupPrizeTurn(["Count", "Level"]);
    const [count, level] = islands;
    place(
      count,
      [1, 2, 3].map(() => cell(LandKind.Base, 0)),
    ); // 1発 x 3
    // Lv2 + SS防衛 + 土管 (前のターンに数えた地下基地1つ) = 4発
    place(level, [
      cell(LandKind.Base, settings.baseLevelUp[0]),
      cell(LandKind.Defence, 3),
      cell(LandKind.Dokan, 1),
    ]);
    turnMain(hako, { random: highRandom });
    expect(level.vprizes[5]).toBe(1);
    expect(count.vprizes[5]).toBe(0);
  });

  it("石油王は油田の数だけで決まる", async () => {
    const { hako, islands } = await setupPrizeTurn(["Stock", "Field"]);
    const [stock, field] = islands;
    stock.oil = 5000;
    place(stock, [cell(LandKind.Oil, 10), cell(LandKind.Oil, 10)]); // 海底農場
    place(field, [cell(LandKind.Oil, 0)]);
    turnMain(hako, { random: highRandom });
    expect(field.vprizes[8]).toBe(1);
    expect(stock.vprizes[8]).toBe(0);
  });

  it("水産王に漁船、園芸王に公園を数えない", async () => {
    const { hako, islands } = await setupPrizeTurn(["Extra", "Plain"]);
    const [extra, plain] = islands;
    place(extra, [
      cell(LandKind.Sea, 12),
      cell(LandKind.FishSShip, encodeShipValue(0, 3, extra.id)),
      cell(LandKind.Flower, 1),
      cell(LandKind.Park, 0),
      cell(LandKind.Park, 0),
    ]);
    place(plain, [
      cell(LandKind.Sea, 15),
      cell(LandKind.Flower, 1),
      cell(LandKind.Flower, 1),
    ]);
    turnMain(hako, { random: highRandom });
    expect(plain.vprizes[3]).toBe(1);
    expect(plain.vprizes[13]).toBe(1);
  });

  it("船舶王は放棄した島にいる船を数え、Battle Field と凍結島にいる船を数えない", async () => {
    const { hako, islands } = await setupPrizeTurn([
      "Away",
      "Home",
      "Quit",
      "Frozen",
    ]);
    const [away, home, quit, frozen] = islands;
    createBattleField(hako, "BF");
    const bf = hako.islands.find((i) => i.isBattleField);
    if (!bf) throw new Error("missing BF");
    bf.lands = makeEmptyLands();
    frozen.predelete = true;
    const ship = (owner: Island) =>
      cell(LandKind.FishSShip, encodeShipValue(0, 3, owner.id));
    place(quit, [ship(away), ship(away)], 8);
    place(home, [ship(home)], 8);
    place(bf, [ship(home), ship(home)], 8);
    place(frozen, [ship(home), ship(home)], 8);
    quit.commands[0] = {
      kind: coms.coms.giveup.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    turnMain(hako, { random: highRandom });
    expect(hako.islands).not.toContain(quit);
    expect(away.vprizes[10]).toBe(1);
    expect(home.vprizes[10]).toBe(0);
  });
});

describe("[R2] 宇宙王はターンの開始時と終了時の宇宙資産点の合計で競う (Perl hako-turn.cgi:9024-9127, 9590)", () => {
  it("終了時だけなら負ける島が、合計で勝てば受賞する", async () => {
    const { hako, islands } = await setupPrizeTurn(["Lost", "Grown"]);
    const [lost, grown] = islands;
    hako.islandTurn = settings.turnPrizeVarious;
    hako.spaceMap.solarWindTurn = 1000;
    const setBases = (owners: Island[]) => {
      for (let i = 0; i < 4; i++) {
        hako.spaceMap.grid[i][0] = owners[i]
          ? { kind: LandKind.SpaceBase, value: 0, nation: owners[i].id }
          : { kind: LandKind.Sea, value: 0 };
      }
    };
    const ctx: TurnContext = {
      hako,
      turn: hako.islandTurn,
      logData: hako.logData,
      islandMemo: {
        [lost.id]: createIslandMemo(),
        [grown.id]: createIslandMemo(),
      },
      getIsland: (id) => hako.islands.find((i) => i.id === id),
      random: highRandom,
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    setBases([lost, lost, lost, grown]);
    spaceEstimate(ctx, hako, 0, highRandom);
    setBases([lost, grown, grown]);
    spaceEstimate(ctx, hako, 1, highRandom);
    evaluateDepartmentPrizes(ctx, hako);

    expect(lost.spa).toBe(450 + 150);
    expect(grown.spa).toBe(150 + 300);
    expect(lost.vprizes[12]).toBe(1);
    expect(grown.vprizes[12]).toBe(0);
  });
});

describe("[R3] ロケットの報酬と、前の島の記録", () => {
  it("ロケット打ち上げの報酬は賞金ランキングに記録されない (Perl hako-turn.cgi:1470-1484)", async () => {
    const { hako, islands } = await setupPrizeTurn(["Rocket"]);
    const [isl] = islands;
    hako.islandTurn = 3;
    isl.weather = 1111;
    isl.lands[3][3] = { kind: LandKind.Monument, value: 18 };
    isl.commands[0] = {
      kind: coms.coms.monument.id,
      target: isl.id,
      x: 3,
      y: 3,
      arg: 0,
    };
    turnMain(hako, { random: (n) => (n === 10 ? 0 : highRandom(n)) });
    expect(isl.rocketLevel).toBe(1);
    expect(isl.money).toBeGreaterThan(64999);
    expect(hako.community.rankings.prizeMoney[isl.id]).toBeUndefined();
    expect(hako.community.rankings.prizeMoneyEvents ?? []).toHaveLength(0);
  });

  it("島の開始ターン以前の撃退・賞金は順位に入らない (Perl ranking.cgi:241, 289)", async () => {
    const { hako, islands } = await setupPrizeTurn(["Reborn", "Old"]);
    const [reborn, old] = islands;
    for (const isl of islands) {
      hako.islandTurn = 10;
      recordMonsterKill(hako, isl.id, isl.id, 1);
      recordPrizeMoney(hako, isl.id, "monster", 400);
      hako.islandTurn = 40;
      recordMonsterKill(hako, isl.id, isl.id, 1);
      recordPrizeMoney(hako, isl.id, "monster", 30);
    }
    reborn.startTurn = 30; // 30ターンに同じIDで作り直された島
    old.startTurn = 1;

    const app = createApp(hako, openMemoryRepo());
    const body = (await (await app.request("/api/ranking")).json()) as {
      monsterKills: Array<{ id: number; count: number }>;
      prizeMoneyRanking: Array<{ id: number; total: number }>;
    };
    const kills = new Map(body.monsterKills.map((r) => [r.id, r.count]));
    const money = new Map(body.prizeMoneyRanking.map((r) => [r.id, r.total]));
    expect(kills.get(reborn.id)).toBe(1);
    expect(kills.get(old.id)).toBe(2);
    expect(money.get(reborn.id)).toBe(30);
    expect(money.get(old.id)).toBe(430);
  });
});

describe("[R4] 箱庭諸島統計の時点と対象 (Perl hako-turn.cgi:167-182, 9951-9959)", () => {
  it("宇宙人口を含まず、換金前の資金を使い、放棄した島も数える", async () => {
    const { hako, islands } = await setupPrizeTurn(["Stay", "Quit"]);
    const [stay, quit] = islands;
    for (const isl of islands) {
      isl.lands[5][5] = { kind: LandKind.Bigcity, value: 0 }; // 人口 1000 で固定
    }
    stay.weapon = settings.maxWeapon + 1000; // ターン末に 6000 の資金に換わる
    hako.spaceMap.solarWindTurn = 1000;
    hako.spaceMap.grid[1][1] = {
      kind: LandKind.SpaceCity,
      value: 100,
      nation: stay.id,
    };
    quit.commands[0] = {
      kind: coms.coms.giveup.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };
    turnMain(hako, { random: highRandom });

    const entry = hako.community.worldStatsHistory?.at(-1);
    expect(hako.islands).toEqual([stay]);
    expect(stay.popspace).toBeGreaterThan(0);
    expect(stay.pop).toBe(1000 + stay.popspace);
    expect(entry?.totalPop).toBe(2000);
    expect(entry?.totalArea).toBe(2);
    expect(entry?.islandCount).toBe(2);
    // 換金の 6000 を含む stay と、除外済みの quit の、ターン末の資金の合計より少ない
    expect(entry?.totalMoney).toBeLessThan(stay.money + quit.money - 5000);
    expect(entry?.totalMoney).toBeGreaterThan(quit.money);
  });

  it("履歴は100件を超えても消えない", async () => {
    const { hako } = await setupPrizeTurn(["Solo"]);
    for (let i = 1; i <= 120; i++) {
      hako.islandTurn = settings.turnPrizeVarious * i;
      recordWorldStatsHistory(hako);
    }
    expect(hako.community.worldStatsHistory).toHaveLength(120);
  });
});

describe("[R6] 陣営の統計履歴 (Perl hako-turn.cgi:479-511)", () => {
  it("陣営機能が無効なら記録せず、有効なら島数・領土・経済力・軍事力も残す", async () => {
    const { hako, islands } = await setupPrizeTurn(["One", "Two"]);
    for (const isl of islands) isl.ally = 1;
    settings.allyFlg = 0;
    turnMain(hako, { random: highRandom });
    expect(hako.community.campShareHistory).toHaveLength(0);

    settings.allyFlg = 1;
    turnMain(hako, { random: highRandom });
    const camp = computeCampInfoList(hako)[0];
    expect(hako.community.campShareHistory).toEqual([
      {
        turn: hako.islandTurn,
        shares: { 1: 100 },
        pops: { 1: camp.totalPop },
        islandCounts: { 1: 2 },
        areas: { 1: 2 },
        moneys: { 1: camp.totalMoney },
        militaries: { 1: camp.totalMilitary },
      },
    ]);
  });
});

/** 保存してから別の世界へ読み込む (再起動や Workers での読み込み直しに当たる)。 */
function reload(repo: GameRepository, hako: Hakojima): Hakojima {
  repo.saveAll(hako);
  const loaded = new Hakojima();
  expect(repo.loadInto(loaded)).toBe(true);
  return loaded;
}

describe("[D3] 今の期間に取っている部門賞 (status) の保存 (Perl hako-main.cgi:717, 1150)", () => {
  it("読み込み直しても残り、保存していない古いデータでは0になる", async () => {
    const { hako, islands } = await setupPrizeTurn(["Holder", "None"]);
    const [holder, none] = islands;
    holder.status = (1 << 0) | (1 << 13);
    const repo = openMemoryRepo();
    const loaded = reload(repo, hako);
    expect(mustGetIsland(loaded, holder.id).status).toBe(holder.status);
    expect(mustGetIsland(loaded, none.id).status).toBe(0);

    // 計画の保存だけでも消えない
    repo.saveCommands(holder.id, holder.commands, holder);
    const again = new Hakojima();
    repo.loadInto(again);
    expect(mustGetIsland(again, holder.id).status).toBe(holder.status);
  });
});

describe("[D1] 読み込み直しても人口などの集計値が変わらない (Perl hako-main.cgi:1104)", () => {
  it("宇宙人口が抜けず、Battle Field の人口も変わらない", async () => {
    const { hako, islands } = await setupPrizeTurn(["Orbit"]);
    const [isl] = islands;
    createBattleField(hako, "BF");
    hako.spaceMap.solarWindTurn = 1000;
    hako.spaceMap.grid[1][1] = {
      kind: LandKind.SpaceCity,
      value: 100,
      nation: isl.id,
    };
    turnMain(hako, { random: highRandom });
    expect(isl.popspace).toBeGreaterThan(0);
    const values = (h: Hakojima) =>
      h.islands.map((i) => [i.id, i.pop, i.popspace, i.area, i.farm, i.forest]);
    const before = values(hako);

    const repo = openMemoryRepo();
    const loaded = reload(repo, hako);
    expect(values(loaded)).toEqual(before);
    expect(computeCampInfoList(loaded)).toEqual(computeCampInfoList(hako));
    // 読み込んだ状態で保存しても変わらない
    expect(values(reload(repo, loaded))).toEqual(before);
  });

  it("管理人が地形を変えても、人口と面積は次のターンまで変わらない (Perl hako-make.cgi:1148-1189)", async () => {
    const { hako, islands } = await setupPrizeTurn(["Edited"]);
    const [isl] = islands;
    hako.islandTurn = 3;
    turnMain(hako, { random: highRandom });
    const { pop, area } = isl;
    const app = createApp(hako, openMemoryRepo());
    const res = await app.request("/api/maintenance/edit-land", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        password: settings.specialPassword,
        islandId: isl.id,
        x: 1,
        y: 1,
        kind: LandKind.Slum,
        value: 150,
      }),
    });
    expect(res.status).toBe(200);
    expect(isl.lands[1][1]).toEqual({ kind: LandKind.Slum, value: 150 });
    expect(isl.pop).toBe(pop);
    expect(isl.area).toBe(area);

    turnMain(hako, { random: highRandom });
    expect(isl.pop).toBeGreaterThan(pop + 100);
    expect(isl.area).toBe(area + 1);
  });
});
