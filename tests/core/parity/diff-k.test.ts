import { afterEach, describe, expect, it } from "vitest";
import {
  EXCHANGE_PENALTY_SELLER_ID,
  processExchangePenalties,
} from "../../../src/core/community";
import coms from "../../../src/core/coms";
import {
  getEffectiveUnitTime,
  isGameEnded,
  isIslandFrozenForTurn,
  processGameModePostSort,
  processGameModeTurnEnd,
} from "../../../src/core/gameMode";
import Hakojima from "../../../src/core/Hakojima";
import type { Island } from "../../../src/core/Island";
import { createBattleField } from "../../../src/core/islandActions";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { checkAndAdvanceTurn, turnMain } from "../../../src/core/turn/engine";
import { mustCreateIsland, mustGetIsland } from "../../helpers/core";

afterEach(() => {
  resetSettingsToDefaults();
});

describe("[E4] 制裁を「行わない」間は予約を残す (Perl exchange.cgi:391-392, 454-462)", () => {
  it("「行う」に戻した次のターンに実行する", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const isl = mustGetIsland(hako, await mustCreateIsland(hako, "Penal"));
    hako.community.offers.push({
      id: 1,
      sellerId: EXCHANGE_PENALTY_SELLER_ID,
      sellResource: "food",
      sellAmount: 0,
      wantResource: "money",
      wantAmount: 0,
      expireTurn: 0,
      bidStage: 0,
      bidderId: isl.id,
      bidAmount: 3,
      rtime: 0,
    });
    const reserved = () =>
      hako.community.offers.filter(
        (o) => o.sellerId === EXCHANGE_PENALTY_SELLER_ID,
      ).length;

    hako.community.settingsOverrides = {
      exchangePenaltySwitch: false,
      exchangePenaltyAttack: 1,
    };
    expect(processExchangePenalties(hako, () => 0)).toBe(0);
    expect(reserved()).toBe(1);

    hako.community.settingsOverrides.exchangePenaltySwitch = true;
    expect(processExchangePenalties(hako, () => 0)).toBe(1);
    expect(reserved()).toBe(0);
  });
});

describe("[E2] 資源の援助を自島に向けると売却になる (Perl hako-turn.cgi:3363-3416)", () => {
  const cases = [
    { name: "aidOre", resource: "ore", rate: 1 },
    { name: "aidOil", resource: "oil", rate: 2 },
    { name: "aidWeapon", resource: "weapon", rate: 6 },
  ] as const;

  // aim: 自島、または存在しない島を目標にする
  const run = async (
    name: (typeof cases)[number]["name"],
    resource: (typeof cases)[number]["resource"],
    aim: "self" | "nobody",
  ) => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    hako.islandTurn = 10;
    const isl = mustGetIsland(hako, await mustCreateIsland(hako, "SelfAid"));
    isl.money = 5000;
    isl[resource] = 100;
    isl.commands[0] = {
      kind: coms.coms[name].id,
      target: aim === "self" ? isl.id : 80,
      x: 0,
      y: 0,
      arg: 40,
    };
    turnMain(hako, { random: (n) => Math.max(0, n - 1) });
    return { hako, isl };
  };

  it.each(cases)(
    "$name は単価 $rate で売れる",
    async ({ name, resource, rate }) => {
      const sold = await run(name, resource, "self");
      const kept = await run(name, resource, "nobody");
      expect(kept.isl[resource] - sold.isl[resource]).toBe(40);
      expect(sold.isl.money - kept.isl.money).toBe(40 * rate);
      expect(
        sold.hako.logData
          .getLog()
          .some(
            (l) =>
              l.log.includes("qhako.resourceTrade") && l.log.includes('"sell"'),
          ),
      ).toBe(true);
    },
  );
});

describe("[T4] サバイバルは最後の1島になっても続く (Perl hako-turn.cgi:462-474)", () => {
  const survive = async (ruleset: "qhako" | "classic") => {
    applyRuleset(ruleset, {
      gameMode: "survival",
      survivalStartTurn: 100,
      survivalInterval: 6,
      survivalPrize: 20000,
    });
    const hako = new Hakojima();
    const top = mustGetIsland(hako, await mustCreateIsland(hako, "Top"));
    await mustCreateIsland(hako, "Low");
    top.money = 100;
    hako.islandTurn = 106;
    processGameModePostSort(hako, () => 0);
    expect(hako.islands).toEqual([top]);
    return { hako, top };
  };

  it("優勝ログも賞金も出さず、次の削除の回も最後の島は残る", async () => {
    const { hako, top } = await survive("qhako");
    expect(isGameEnded(hako)).toBe(false);
    expect(top.money).toBe(100);
    expect(
      hako.logData.getLog().some((l) => l.log.includes("survival_win")),
    ).toBe(false);
    hako.islandTurn = 112;
    processGameModePostSort(hako, () => 0);
    expect(hako.islands).toEqual([top]);
  });

  it("classic の優勝と賞金は変えない", async () => {
    const { hako, top } = await survive("classic");
    expect(isGameEnded(hako)).toBe(true);
    expect(top.money).toBeGreaterThan(100);
  });
});

// 人口の多い順に並べた島を作る
async function makeIslands(hako: Hakojima, pops: Record<string, number>) {
  for (const [name, pop] of Object.entries(pops)) {
    const isl = mustGetIsland(hako, await mustCreateIsland(hako, name));
    isl.pop = pop;
  }
}

// ターン終了時の Battle Field の人口は -id になる (Perl hako-turn.cgi:5783)
function addBattleField(hako: Hakojima): Island {
  const res = createBattleField(hako, "Field", { password: "pw" });
  if (!res.ok) throw new Error("Battle Field を作れない");
  const field = mustGetIsland(hako, res.id);
  field.pop = -field.id;
  return field;
}

function endTurn(hako: Hakojima, turn: number): void {
  hako.islandTurn = turn;
  processGameModeTurnEnd(hako, () => 0);
}

const names = (hako: Hakojima) => hako.islands.map((i) => i.name);

describe("[T5] Battle Field とあずかり島も1島と数える (Perl hako-turn.cgi:340-477)", () => {
  it("サバイバルでは末尾の Battle Field、あずかり島の順に削られる", async () => {
    applyRuleset("qhako", {
      gameMode: "survival",
      survivalStartTurn: 100,
      survivalInterval: 6,
    });
    const hako = new Hakojima();
    await makeIslands(hako, { A: 3000, B: 2000, Kept: 1000 });
    hako.islands[2].predelete = true;
    addBattleField(hako);

    endTurn(hako, 106);
    expect(names(hako)).toEqual(["A", "B", "Kept"]);
    endTurn(hako, 112);
    expect(names(hako)).toEqual(["A", "B"]);
  });

  it("トーナメントでは Battle Field が対戦相手になり、決勝が1回戦分遅れる", async () => {
    applyRuleset("qhako", { gameMode: "tournament" });
    const hako = new Hakojima();
    await makeIslands(hako, { A: 3000, B: 2000 });
    const field = addBattleField(hako);
    const [a, b] = hako.islands;
    const tournament = hako.community.tournament;

    endTurn(hako, 48);
    endTurn(hako, 56);
    expect(tournament.phase).toBe("battle");
    expect(tournament.pairs).toEqual([
      { islandAId: a.id, islandBId: field.id },
      { islandAId: b.id, islandBId: -1 },
    ]);
    endTurn(hako, 62);
    expect(names(hako)).toEqual(["A", "B"]);

    // 敗退したのと同じ番号で作り直しても数える
    hako.islands.push(field);
    endTurn(hako, 70);
    expect(tournament.phase).toBe("battle");
    endTurn(hako, 76);
    endTurn(hako, 84);
    expect(tournament.phase).toBe("final");
  });
});

describe("[T7] トーナメントの決着の細部 (Perl hako-turn.cgi:332-461)", () => {
  const setupTournament = async (pops: Record<string, number>) => {
    applyRuleset("qhako", { gameMode: "tournament" });
    const hako = new Hakojima();
    await makeIslands(hako, pops);
    return { hako, tournament: hako.community.tournament };
  };

  it("開発期間の終わりに1島なら、不戦勝で凍結したまま決勝期間を過ごして優勝する", async () => {
    const { hako, tournament } = await setupTournament({ Solo: 1000 });
    const solo = hako.islands[0];
    endTurn(hako, 48);
    endTurn(hako, 56);
    expect(tournament.phase).toBe("final");
    expect(isIslandFrozenForTurn(hako, solo)).toBe(true);
    endTurn(hako, 67);
    expect(tournament.phase).toBe("final");
    endTurn(hako, 68);
    expect(tournament.phase).toBe("finished");
    expect(hako.community.gameWinnerId).toBe(solo.id);
  });

  it("0島でも決勝期間へ進み、優勝者なしで終わる", async () => {
    const { hako, tournament } = await setupTournament({});
    endTurn(hako, 48);
    endTurn(hako, 56);
    expect(tournament.phase).toBe("final");
    endTurn(hako, 68);
    expect(tournament.phase).toBe("finished");
    expect(hako.community.gameWinnerId).toBeNull();
  });

  it("人口が同じなら、組み合わせのときではなく直前の順位が上の島が勝つ", async () => {
    const { hako, tournament } = await setupTournament({ A: 2000, B: 1000 });
    endTurn(hako, 48);
    endTurn(hako, 56);
    const [a, b] = hako.islands;
    hako.islands = [b, a];
    a.pop = 1500;
    b.pop = 1500;
    endTurn(hako, 68);
    expect(tournament.phase).toBe("finished");
    expect(hako.community.gameWinnerId).toBe(b.id);
  });

  it("同じ人口の敗者からは、直前の順位が下の勝者に負けた島が復活する", async () => {
    const { hako } = await setupTournament({
      A: 6000,
      B: 5000,
      C: 4000,
      D: 3000,
      E: 2000,
      F: 1000,
    });
    endTurn(hako, 48);
    endTurn(hako, 56);
    // 対戦は A-F, B-E, C-D。勝者の直前の順位は C, B, A の順になる
    const [a, b, c, d, e, f] = hako.islands;
    hako.islands = [c, b, a, d, e, f];
    for (const loser of [d, e, f]) loser.pop = 1000;
    endTurn(hako, 62);
    expect(names(hako).sort()).toEqual(["A", "B", "C", "F"]);
  });
});

describe("[T3] 決着後と終了ターンの後 (Perl hako-main.cgi:505-536)", () => {
  const quiet = { random: (n: number) => Math.max(0, n - 1) };
  const HOUR = 3600 * 1000;

  it("トーナメントの決着後も通常の更新間隔で進み、画面には終了と出す", async () => {
    applyRuleset("qhako", { gameMode: "tournament", unitTime: 6 * 3600 });
    const hako = new Hakojima();
    await makeIslands(hako, { A: 2000, B: 1000 });
    hako.islandTurn = 67;
    hako.islandLastTime = 1000;
    const tournament = hako.community.tournament;
    tournament.phase = "final";
    tournament.round = 1;
    tournament.turnCount = 11;
    tournament.pairs = [
      { islandAId: hako.islands[0].id, islandBId: hako.islands[1].id },
    ];
    turnMain(hako, quiet);
    expect(tournament.phase).toBe("finished");
    expect(tournament.turnCount).toBe(12);

    const last = hako.islandLastTime;
    expect(checkAndAdvanceTurn(hako, last + 6 * HOUR - 1, quiet)).toBe(false);
    expect(checkAndAdvanceTurn(hako, last + 6 * HOUR, quiet)).toBe(true);
    expect(hako.islandTurn).toBe(69);
    expect(hako.islandLastTime).toBe(last + 6 * HOUR);
    expect(tournament.turnCount).toBe(13);
    expect(isGameEnded(hako)).toBe(true);

    // flexTime は期間内のターン数で選ぶ (13 % 2 = 1)
    (settings as unknown as { flexTime: number[] }).flexTime = [3, 5];
    expect(getEffectiveUnitTime(hako.islandTurn, hako)).toBe(5 * 3600);
  });

  it("lastTurn では優勝を決めずに止まり、増やせば再開する", async () => {
    applyRuleset("qhako", { lastTurn: 11, unitTime: 3600 });
    const hako = new Hakojima();
    await makeIslands(hako, { A: 2000 });
    hako.islandTurn = 10;
    hako.islandLastTime = 1000;
    const later = 1000 + 100 * HOUR;
    expect(checkAndAdvanceTurn(hako, later, quiet)).toBe(true);
    expect(hako.islandTurn).toBe(11);
    expect(isGameEnded(hako)).toBe(true);
    expect(hako.community.gameWinnerId).toBeNull();
    expect(hako.logData.getLog().some((l) => l.log.includes("game_end"))).toBe(
      false,
    );
    expect(checkAndAdvanceTurn(hako, later, quiet)).toBe(false);

    // 以前の版が終了時に保存した印が残っていても再開できる
    hako.community.gameEnded = true;
    settings.lastTurn = 12;
    expect(checkAndAdvanceTurn(hako, later, quiet)).toBe(true);
    expect(hako.islandTurn).toBe(12);
  });
});
