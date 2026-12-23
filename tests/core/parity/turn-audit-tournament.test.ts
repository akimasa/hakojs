import { afterEach, describe, expect, it } from "vitest";
import { processGameModePreSort } from "../../../src/core/gameMode";
import Hakojima from "../../../src/core/Hakojima";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { mustCreateIsland, mustGetIsland } from "../../helpers/core";

afterEach(() => {
  resetSettingsToDefaults();
});

function setupTournamentHako(mode: 1 | 2 = 1): Hakojima {
  applyRuleset("qhako");
  settings.gameMode = mode === 2 ? "tournament_monster" : "tournament";
  settings.yosenTurn = 10;
  const hako = new Hakojima();
  return hako;
}

describe("hako_turn_audit 塊A: トーナメント・ゲームモード差分回帰テスト", () => {
  it("[C01-05] トーナメント勝利時に rankPoint を加算せず、敗者復活の同点タイブレークは後勝ちになる", async () => {
    const hako = setupTournamentHako(1);
    const id1 = await mustCreateIsland(hako, "Win1");
    const id2 = await mustCreateIsland(hako, "Lose1");
    const id3 = await mustCreateIsland(hako, "Win2");
    const id4 = await mustCreateIsland(hako, "Lose2");
    const id5 = await mustCreateIsland(hako, "Win3");
    const id6 = await mustCreateIsland(hako, "Lose3");

    const win1 = mustGetIsland(hako, id1);
    const lose1 = mustGetIsland(hako, id2);
    const win2 = mustGetIsland(hako, id3);
    const lose2 = mustGetIsland(hako, id4);
    const win3 = mustGetIsland(hako, id5);
    const lose3 = mustGetIsland(hako, id6);

    win1.pop = 1000;
    lose1.pop = 500;
    win2.pop = 900;
    lose2.pop = 500; // Lose1 と同点（後勝ちで Lose2 が復活すべき）
    win3.pop = 800;
    lose3.pop = 300;

    win1.rankPoint = 12;
    win2.rankPoint = 34;
    win3.rankPoint = 56;

    // round=1 の developEnd = 10 + 1*30 = 40, battleEnd = 40 + 20 = 60
    hako.islandTurn = 60;
    hako.community.tournament.phase = "battle";
    hako.community.tournament.round = 1;
    hako.community.tournament.pairs = [
      { islandAId: id1, islandBId: id2 },
      { islandAId: id3, islandBId: id4 },
      { islandAId: id5, islandBId: id6 },
    ];

    const handled = processGameModePreSort(hako, () => 0);
    expect(handled).toBe(true);

    // 勝利時に rankPoint += 20 されないこと
    expect(win1.rankPoint).toBe(12);
    expect(win2.rankPoint).toBe(34);
    expect(win3.rankPoint).toBe(56);

    // 勝者3島(奇数)のため敗者復活が発生し、同点(500)の Lose1/Lose2 のうち後勝ちの Lose2 が残る
    const survivorIds = hako.islands.map((isl) => isl.id);
    expect(survivorIds).toContain(id4);
    expect(survivorIds).not.toContain(id2);
    expect(survivorIds).not.toContain(id6);

    const consolationRec = hako.community.tournament.matchRecords?.find(
      (r) => r.outcome === "consolation",
    );
    expect(consolationRec?.winnerId).toBe(id4);
    expect(consolationRec?.winnerName).toBe("Lose2");
  });
});
