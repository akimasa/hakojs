import { afterEach, describe, expect, it } from "vitest";
import coms from "../../../src/core/coms";
import {
  processGameModePostSort,
  processGameModePreSort,
} from "../../../src/core/gameMode";
import Hakojima from "../../../src/core/Hakojima";
import { lands as LandKind } from "../../../src/core/Island";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { executeSingleCommand } from "../../../src/core/turn/commands";
import {
  createIslandMemo,
  randomPointArray,
  type TurnContext,
} from "../../../src/core/turn/context";
import { processEachHex } from "../../../src/core/turn/growth";
import { en, formatHistoryText, formatLogText, ja } from "../../../src/i18n";
import {
  makeEmptyLands,
  mustCreateIsland,
  mustGetIsland,
} from "../../helpers/core";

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

function makeTurnCtx(
  hako: Hakojima,
  random: (n: number) => number = () => 0,
): TurnContext {
  const islandMemo: Record<number, ReturnType<typeof createIslandMemo>> = {};
  for (const isl of hako.islands) {
    islandMemo[isl.id] = createIslandMemo();
  }
  return {
    hako,
    turn: hako.islandTurn,
    logData: hako.logData,
    islandMemo,
    getAllIslands: () => hako.islands,
    getIsland: (id) => hako.islands.find((i) => i.id === id),
    random,
    logEvent: (event, id, targetId = 0, mode = "public") => {
      hako.logData.pushEvent(event, hako.islandTurn, id, targetId, mode);
    },
    pushHistoryEvent: () => {},
    logPrize: () => {},
    enqueueDelayedCommand: () => {},
  };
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

  it("[C02-04] 怪獣付きトーナメントの自動遠征は戦闘期間中の毎ターン doCommand 冒頭で実行される", async () => {
    const hako = setupTournamentHako(2);
    const idA = await mustCreateIsland(hako, "Alpha");
    const idB = await mustCreateIsland(hako, "Beta");
    const islA = mustGetIsland(hako, idA);
    const islB = mustGetIsland(hako, idB);

    const petA = {
      kind: 0,
      name: "PochiA",
      imageUrl: "",
      hp: 100,
      maxHp: 100,
      atk: 20,
      def: 10,
      spd: 10,
      exp: 0,
      stage: 0,
      special: 0,
      wins: 0,
      away: false,
      targetId: 0,
    };
    const petB = {
      kind: 0,
      name: "PochiB",
      imageUrl: "",
      hp: 100,
      maxHp: 100,
      atk: 20,
      def: 10,
      spd: 10,
      exp: 0,
      stage: 0,
      special: 0,
      wins: 0,
      away: false,
      targetId: 0,
    };
    islA.petMonster = petA;
    islB.petMonster = petB;

    // develop -> final 切替時点では前倒し自動遠征しない (Perl hako-turn.cgi:802-819 は doCommand で実行)
    hako.islandTurn = 18; // yosenTurn(10) + 1*8 = 18
    hako.community.tournament.phase = "develop";
    hako.community.tournament.round = 1;
    processGameModePostSort(hako, () => 0);
    expect(hako.community.tournament.phase).toBe("final");
    expect(petA.away).toBe(false);
    expect(petB.away).toBe(false);

    // 戦闘期間中のターンで doCommand (executeSingleCommand) 冒頭にて自動遠征が発火すること
    hako.islandTurn = 19;
    const ctx = makeTurnCtx(hako);

    executeSingleCommand(
      ctx,
      islA,
      { kind: coms.coms.donothing.id, target: idA, x: 0, y: 0, arg: 0 },
      [0],
      [0],
    );
    expect(petA.away).toBe(true);
    expect(petA.targetId).toBe(idB);
    expect(petB.targetId).toBe(idA);

    // 戦闘期間途中で相手怪獣が帰還/未設定になった場合も、次ターンの doCommand で自動再遠征されること
    petA.away = false;
    petA.targetId = 0;
    petB.away = false;
    petB.targetId = 0;

    hako.islandTurn = 20;
    const ctx2 = makeTurnCtx(hako);
    executeSingleCommand(
      ctx2,
      islA,
      { kind: coms.coms.donothing.id, target: idA, x: 0, y: 0, arg: 0 },
      [0],
      [0],
    );
    expect(petA.away).toBe(true);
    expect(petA.targetId).toBe(idB);
    expect(petB.targetId).toBe(idA);
  });

  it("[C11-06] 簡易トーナメント非戦闘期間の転移装置→お花変換が doEachHex (processEachHex) 内で実行される", async () => {
    const hako = setupTournamentHako(1);
    const id = await mustCreateIsland(hako, "WarpIsle");
    const isl = mustGetIsland(hako, id);
    isl.lands = makeEmptyLands();
    isl.lands[2][2] = { kind: LandKind.Warp, value: 1 };
    isl.weather = 1111;

    // 開発期間（非戦闘）に processEachHex を実行すると、その場で Flower へ変換されること
    hako.islandTurn = 12;
    hako.community.tournament.phase = "develop";
    const ctx = makeTurnCtx(hako, (n) => (n === 13 ? 4 : 0));
    const { rpx, rpy } = randomPointArray();
    processEachHex(ctx, isl, rpx, rpy);

    expect(isl.lands[2][2].kind).toBe(LandKind.Flower);
    expect(isl.lands[2][2].value).toBe(5);
    expect(
      hako.logData
        .getLog()
        .some((l) => l.log.includes('"tournament_warp_to_flower"')),
    ).toBe(true);

    // 戦闘期間中は変換されないこと
    isl.lands[3][3] = { kind: LandKind.Warp, value: 1 };
    hako.community.tournament.phase = "battle";
    processEachHex(ctx, isl, rpx, rpy);
    expect(isl.lands[3][3].kind).toBe(LandKind.Warp);
  });

  it("[C23-01] logWin 公開ログに勝因（勝利/不戦勝）と進出回戦（準決勝/決勝戦/N回戦・優勝）が正しく表示される", async () => {
    const hako = setupTournamentHako(1);
    const id1 = await mustCreateIsland(hako, "Alpha");
    const id2 = await mustCreateIsland(hako, "Beta");
    const id3 = await mustCreateIsland(hako, "Gamma");
    const isl1 = mustGetIsland(hako, id1);
    const isl2 = mustGetIsland(hako, id2);
    const isl3 = mustGetIsland(hako, id3);
    isl1.pop = 1000;
    isl2.pop = 400;
    isl3.pop = 800;

    // 残り3島(<=4) -> 次は決勝戦進出
    hako.islandTurn = 24; // yosen(10) + 1*8 + 6 = 24
    hako.community.tournament.phase = "battle";
    hako.community.tournament.round = 1;
    hako.community.tournament.pairs = [
      { islandAId: id1, islandBId: id2 },
      { islandAId: id3, islandBId: -1 },
    ];

    processGameModePreSort(hako, () => 0);

    const renderedJa = hako.logData
      .getLog()
      .map((l) => formatLogText(l.log, ja));
    expect(
      renderedJa.some((t) => t.includes("Alpha島勝利し、決勝戦進出！")),
    ).toBe(true);
    expect(
      renderedJa.some((t) => t.includes("Gamma島不戦勝し、決勝戦進出！")),
    ).toBe(true);
    expect(renderedJa.some((t) => t.includes("予選通過"))).toBe(false);

    const renderedEn = hako.logData
      .getLog()
      .map((l) => formatLogText(l.log, en));
    expect(
      renderedEn.some((t) =>
        t.includes("Alpha Island won and advanced to the Final!"),
      ),
    ).toBe(true);
    expect(
      renderedEn.some((t) =>
        t.includes("Gamma Island won by bye and advanced to the Final!"),
      ),
    ).toBe(true);
  });

  it("[C23-02] 敗者復活公開ログ (tournament_consolation) が日英ロケールで生キー露出せず描画される", () => {
    const raw = JSON.stringify({
      v: 1,
      kind: "qhako.event",
      eventKey: "tournament_consolation",
      island: "Phoenix",
    });
    const textJa = formatLogText(raw, ja);
    const textEn = formatLogText(raw, en);
    expect(textJa).toBe("Phoenix島、敗者復活！");
    expect(textJa).not.toContain("tournament_consolation");
    expect(textEn).toBe("Phoenix Island was revived via Consolation Match!");
    expect(textEn).not.toContain("tournament_consolation");
  });

  it("[C23-04] 発見の記録が構造化され島サフィックス付きで描画され、対戦記録・予選落ちの並び順と敗者復活位置がPerl準拠になる", async () => {
    const hako = setupTournamentHako(1);
    // 18島作成して予選落ち2島（人口降順: 17位=200, 18位=100）を作る
    const ids: number[] = [];
    for (let i = 0; i < 18; i++) {
      const id = await mustCreateIsland(hako, `Isl${i + 1}`);
      const isl = mustGetIsland(hako, id);
      isl.pop = (18 - i) * 100; // Isl1=1800 .. Isl17=200, Isl18=100
      ids.push(id);
    }

    hako.islandTurn = 10; // yosenTurn
    hako.community.tournament.phase = "qualifying";
    processGameModePostSort(hako, () => 0);

    // 予選落ちの並び順が人口降順 (Isl17 -> Isl18) であること
    const qualRecords = hako.community.tournament.matchRecords ?? [];
    expect(qualRecords.map((r) => r.loserName)).toEqual(["Isl17", "Isl18"]);

    // 予選落ちの発見の記録が構造化され「島」付きで描画されること
    const histJaAfterQual = hako.history.map((h) =>
      formatHistoryText(h.log, ja),
    );
    expect(histJaAfterQual).toContain("Isl17島、予選落ちで沈没。");
    expect(histJaAfterQual).toContain("Isl18島、予選落ちで沈没。");

    // 続いて本戦(3試合+敗者復活)を実行: 同ラウンド内は対戦順 -> 末尾に敗者復活、予選落ちより先頭に配置
    hako.islandTurn = 24;
    hako.community.tournament.phase = "battle";
    hako.community.tournament.round = 1;
    hako.community.tournament.pairs = [
      { islandAId: ids[0], islandBId: ids[1] }, // Isl1 win, Isl2 lose (1700)
      { islandAId: ids[2], islandBId: ids[3] }, // Isl3 win, Isl4 lose (1500)
      { islandAId: ids[4], islandBId: ids[5] }, // Isl5 win, Isl6 lose (1300)
    ];
    processGameModePreSort(hako, () => 0);

    const allRecords = hako.community.tournament.matchRecords ?? [];
    // ラウンド1の4件（試合1, 試合2, 試合3, 敗者復活）が先頭、その後ろに予選落ち2件
    expect(allRecords.slice(0, 4).map((r) => r.outcome)).toEqual([
      "win",
      "win",
      "win",
      "consolation",
    ]);
    expect(allRecords.slice(0, 3).map((r) => r.winnerName)).toEqual([
      "Isl1",
      "Isl3",
      "Isl5",
    ]);
    expect(allRecords[3]?.winnerName).toBe("Isl2"); // 最大人口敗者
    expect(allRecords.slice(4, 6).map((r) => r.loserName)).toEqual([
      "Isl17",
      "Isl18",
    ]);

    // 敗退の発見の記録も構造化され日英で描画されること
    const histJa = hako.history.map((h) => formatHistoryText(h.log, ja));
    const histEn = hako.history.map((h) => formatHistoryText(h.log, en));
    expect(histJa).toContain("Isl4島、敗退で沈没。");
    expect(histJa).toContain("Isl6島、敗退で沈没。");
    expect(histEn).toContain("Isl4 Island was eliminated and sank.");
  });
});
