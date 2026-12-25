import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyAdminPunish,
  createExchangeOffer,
} from "../../../src/core/community";
import coms, {
  getStandardQhakoCommands,
  isHakojsExtensionCommand,
} from "../../../src/core/coms";
import {
  applyWarModeToNewIsland,
  isIslandFrozenForTurn,
  isTournamentBye,
  processGameModeTurnEnd,
} from "../../../src/core/gameMode";
import Hakojima from "../../../src/core/Hakojima";
import { encodeShipValue, monsterSpec, shipSpec } from "../../../src/core/hex";
import {
  checkPassLocalBbs,
  createBattleField,
  createNewIsland,
  maskBbsForViewer,
  parseBbsEntry,
  postIslandBbs,
} from "../../../src/core/islandActions";
import { expToLevel, lands } from "../../../src/core/lands";
import { parsePrize } from "../../../src/core/prize";
import { getIsland, getSummary } from "../../../src/core/queries";
import settings, {
  applyRuleset,
  getEffectiveBaseLevelUp,
  getEffectiveSBaseLevelUp,
  getMaxBaseLevel,
  getMaxSBaseLevel,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { resetWorld } from "../../../src/core/snapshot";
import {
  createIslandMemo,
  type TurnContext,
} from "../../../src/core/turn/context";
import { processIslandDisastersAndPrizes } from "../../../src/core/turn/disasters";
import {
  applyQhakoIncome,
  getQhakoEconomyMeta,
} from "../../../src/core/turn/economy";
import {
  checkAndAdvanceTurn,
  debugAdvanceTurn,
  turnMain,
} from "../../../src/core/turn/engine";
import { processEachHex } from "../../../src/core/turn/growth";
import {
  calcMegaMergeDenom,
  mergeGiantFacilities,
} from "../../../src/core/turn/merge";
import {
  setSss1Active,
  setSss2ActiveTurn,
} from "../../../src/core/turn/missile";
import {
  evaluateDepartmentPrizes,
  evaluatePreHexQhakoEvents,
  processQhakoDisastersAndEvents,
  recordTurnStartBalance,
  setIslandRefugeeAchive,
} from "../../../src/core/turn/qhakoEvents";
import {
  processQhakoShips,
  type QhakoShipIslandExt,
} from "../../../src/core/turn/qhakoShips";
import {
  advanceWeather,
  evaluateIslandOpinions,
  getWeatherTurnFlags,
  parseWeather,
  setWeatherTurnFlags,
  WEATHER_HEAVY_RAIN,
  WEATHER_SUNNY,
} from "../../../src/core/weather";
import {
  en,
  encodeLogEvent,
  formatLogText,
  getLocale,
  ja,
  type LogEvent,
  parseLogEvent,
} from "../../../src/i18n";

describe("qhako 5.54 parity (agent-01: settings, lands, gameMode, islandActions, snapshot)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("sets qhako preset constants, 12 prizes, 5 monster borders/whitelists, war level helpers, and admin flags without breaking classic", () => {
    applyRuleset("qhako");
    expect(settings.maxIsland).toBe(20);
    expect(settings.backupTurn).toBe(1);
    expect(settings.backupTimes).toBe(4);
    expect(settings.maxOre).toBe(9999);
    expect(settings.maxOil).toBe(9999);
    expect(settings.maxWeapon).toBe(9999);
    expect(settings.initialMoney).toBe(2000);
    expect(settings.initialArea).toBe(0);
    expect(settings.initialBase).toBe(3);
    expect(settings.costChangeName).toBe(0);
    expect(settings.oilMoney).toBe(400);
    expect(settings.possessThreshold).toBe(0);
    expect(settings.survivalStartTurn).toBe(100);
    expect(settings.survivalInterval).toBe(6);
    expect(settings.colonyDelayTurns).toBe(2);
    expect(settings.sSendMonsterDelayTurns).toBe(2);
    expect(settings.sendMonsterDelayTurns).toBe(1);
    expect(settings.disMonsBorder1).toBe(1000);
    expect(settings.disMonsBorder2).toBe(2500);
    expect(settings.disMonsBorder3).toBe(4000);
    expect(settings.disMonsBorder4).toBe(6000);
    expect(settings.disMonsBorder5).toBe(8000);
    expect(settings.monsterLevels).toEqual([
      [1, 2],
      [1, 2, 3, 4, 5],
      [1, 2, 3, 4, 5, 6, 7],
      [1, 3, 4, 5, 6, 7, 8, 9, 10, 24, 26],
      [3, 4, 5, 6, 7, 8, 9, 10, 19, 24, 26, 27],
    ]);
    expect(settings.prize).toHaveLength(12);
    expect(settings.prize[10]).toBe("宇宙賞");
    expect(settings.prize[11]).toBe("究想いのら賞");
    expect(settings.lbbsAuth).toBe(1);
    expect(settings.lbbsAnon).toBe(0);
    expect(settings.allyFlg).toBe(0);
    expect(settings.allyBbs).toBe(0);
    expect(settings.allyDisp).toBe(1);
    expect(settings.disHangen).toBe(0);

    // 通常時の基地Lv上限: 6 / 4
    expect(getMaxBaseLevel()).toBe(6);
    expect(getMaxSBaseLevel()).toBe(4);

    // 戦争モード時の基地Lv上限: 9 / 6
    settings.gameMode = "war";
    expect(getEffectiveBaseLevelUp()).toEqual([
      10, 30, 50, 70, 100, 150, 200, 250,
    ]);
    expect(getEffectiveSBaseLevelUp()).toEqual([20, 60, 120, 200, 250]);
    expect(getMaxBaseLevel()).toBe(9);
    expect(getMaxSBaseLevel()).toBe(6);

    // classic プリセットは既存仕様を維持
    applyRuleset("classic");
    expect(settings.maxIsland).toBe(30);
    expect(settings.backupTurn).toBe(12);
    expect(settings.initialBase).toBe(1);
    expect(settings.costChangeName).toBe(500);
    expect(settings.oilMoney).toBe(1000);
    expect(settings.prize).toHaveLength(10);
    expect(settings.lbbsAuth).toBe(0);
    expect(settings.lbbsAnon).toBe(1);
  });

  it("computes expToLevel for SpaceBase, Dokan (exp % 100), and war mode Lv9/Lv6 tables", () => {
    applyRuleset("qhako", { gameMode: "normal" });
    expect(expToLevel(lands.Base, 120)).toBe(4);
    expect(expToLevel(lands.SpaceBase, 120)).toBe(4);
    expect(expToLevel(lands.Sbase, 120)).toBe(2);
    expect(expToLevel(lands.Dokan, 345)).toBe(45);
    expect(expToLevel(lands.Dokan, 100)).toBe(0);

    settings.gameMode = "war";
    // 戦争モードでは明示的に通常テーブルが渡されても Lv9/Lv6 テーブルを参照する
    expect(
      expToLevel(lands.Base, 250, settings.baseLevelUp, settings.sBaseLevelUp),
    ).toBe(9);
    expect(
      expToLevel(
        lands.SpaceBase,
        150,
        settings.baseLevelUp,
        settings.sBaseLevelUp,
      ),
    ).toBe(7);
    expect(
      expToLevel(lands.Sbase, 250, settings.baseLevelUp, settings.sBaseLevelUp),
    ).toBe(6);
    expect(expToLevel(lands.Dokan, 207)).toBe(7);
  });

  it("applies war mode to new islands (money*2 only, orderFlags=0) and sets qhako initial resources & turn money bonus", async () => {
    applyRuleset("qhako", { gameMode: "normal" });
    const hako = new Hakojima();
    hako.islandTurn = 10;
    const res = await createNewIsland(hako, {
      name: "NormalIsl",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    expect(isl?.money).toBe(2000 + 10 * 3);
    expect(isl?.food).toBe(settings.initialFood);
    expect(isl?.ore).toBe(30);
    expect(isl?.oil).toBe(30);
    expect(isl?.weapon).toBe(10);
    expect(isl?.orderFlags).toBe(128);
    expect(isl?.evil).toBe(1);

    // 戦争モード: 資金のみ2倍、食料はそのまま、orderFlags=0
    settings.gameMode = "war";
    const warRes = await createNewIsland(hako, {
      name: "WarIsl",
      password: "pw",
      password2: "pw",
    });
    expect(warRes.ok).toBe(true);
    if (!warRes.ok) return;
    const warIsl = getIsland(hako, warRes.id);
    expect(warIsl?.money).toBe((2000 + 10 * 3) * 2);
    expect(warIsl?.food).toBe(settings.initialFood);
    expect(warIsl?.orderFlags).toBe(0);

    // applyWarModeToNewIsland 単体でも食料は増えない
    if (warIsl) {
      const foodBefore = warIsl.food;
      warIsl.orderFlags = 128;
      applyWarModeToNewIsland(warIsl);
      expect(warIsl.food).toBe(foodBefore);
      expect(warIsl.orderFlags).toBe(0);
    }

    // トーナメントモード: evil=200
    settings.gameMode = "tournament";
    const tourRes = await createNewIsland(hako, {
      name: "TourIsl",
      password: "pw",
      password2: "pw",
    });
    expect(tourRes.ok).toBe(true);
    if (!tourRes.ok) return;
    expect(getIsland(hako, tourRes.id)?.evil).toBe(200);
  });

  it("enforces survivalStartTurn in survival mode", async () => {
    applyRuleset("qhako", {
      gameMode: "survival",
      survivalStartTurn: 100,
      survivalInterval: 6,
    });
    const hako = new Hakojima();
    const a = await createNewIsland(hako, {
      name: "SurvA",
      password: "pw",
      password2: "pw",
    });
    const b = await createNewIsland(hako, {
      name: "SurvB",
      password: "pw",
      password2: "pw",
    });
    expect(a.ok && b.ok).toBe(true);

    // 開始ターン100以下では沈没しない
    hako.islandTurn = 100;
    processGameModeTurnEnd(hako, () => 0);
    expect(hako.islands).toHaveLength(2);

    // 100 + 6 = 106ターン目で最下位が沈没する。優勝は決めない (Perl hako-turn.cgi:462-474)
    hako.islandTurn = 106;
    processGameModeTurnEnd(hako, () => 0);
    expect(hako.islands).toHaveLength(1);
    expect(hako.islands[0].name).toBe("SurvA");
    expect(hako.community.gameEnded).toBe(false);
  });

  it("runs Perl-parity tournament phases, 1st-vs-last pairing, bye freeze, actual pop resolution, and logs", async () => {
    applyRuleset("qhako", { gameMode: "tournament" });
    const hako = new Hakojima();
    resetWorld(hako);
    expect(hako.islandTurn).toBe(2);

    // 3島作成（奇数で不戦勝凍結を検証）
    const ids: number[] = [];
    for (const [name, pop] of [
      ["TopIsl", 5000],
      ["MidIsl", 3000],
      ["LowIsl", 1000],
    ] as const) {
      const res = await createNewIsland(hako, {
        name,
        password: "pw",
        password2: "pw",
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        ids.push(res.id);
        const isl = getIsland(hako, res.id);
        if (isl) isl.pop = pop;
      }
    }

    // 予選期間 (T47 ではまだ qualifying)
    hako.islandTurn = 47;
    processGameModeTurnEnd(hako, () => 0);
    expect(hako.community.tournament.phase).toBe("qualifying");

    // T48 で qualifying -> develop
    hako.islandTurn = 48;
    processGameModeTurnEnd(hako, () => 0);
    expect(hako.community.tournament.phase).toBe("develop");

    // T56 (48+8) で develop -> battle、1位 vs 最下位ペアリング & 中央島不戦勝凍結
    hako.islandTurn = 56;
    processGameModeTurnEnd(hako, () => 0);
    expect(hako.community.tournament.phase).toBe("battle");
    expect(hako.community.tournament.pairs).toEqual([
      { islandAId: ids[0], islandBId: ids[2] },
      { islandAId: ids[1], islandBId: -1 },
    ]);
    // 不戦勝島は tournamentBye=true かつターン凍結対象だが、管理人あずかり (predelete) にはならない
    const midIsl = getIsland(hako, ids[1]);
    expect(midIsl?.predelete).toBe(false);
    expect(isTournamentBye(hako, ids[1])).toBe(true);
    expect(midIsl ? isIslandFrozenForTurn(hako, midIsl) : false).toBe(true);
    const midSummaryDuringBye = getSummary(hako).islands.find(
      (i) => i.id === ids[1],
    );
    expect(midSummaryDuringBye?.predelete).toBe(false);
    expect(midSummaryDuringBye?.tournamentBye).toBe(true);

    // T62 (56+6) で決着: 実人口比較で TopIsl 勝利、MidIsl 不戦勝解除（predelete は変わらず false）
    hako.islandTurn = 62;
    processGameModeTurnEnd(hako, () => 0);
    expect(getIsland(hako, ids[1])?.predelete).toBe(false);
    expect(isTournamentBye(hako, ids[1])).toBe(false);
    expect(hako.community.tournament.eliminatedIds).toContain(ids[2]);
    expect(
      hako.community.tournament.logs.some((l) => l.includes("不戦勝")),
    ).toBe(true);
    expect(
      hako.community.tournament.logs.some((l) => l.includes("決勝戦進出！")),
    ).toBe(true);
    expect(hako.community.tournament.phase).toBe("develop");
  });

  it("separates tournament bye from admin predelete in turn freeze, getSummary, and round resolution (w6_03)", async () => {
    applyRuleset("qhako", { gameMode: "tournament" });
    const hako = new Hakojima();
    resetWorld(hako);

    const ids: number[] = [];
    for (const [name, pop] of [
      ["Seed1", 6000],
      ["Seed2", 4000],
      ["Seed3", 2000],
    ] as const) {
      const res = await createNewIsland(hako, {
        name,
        password: "pw",
        password2: "pw",
      });
      expect(res.ok).toBe(true);
      if (res.ok) {
        ids.push(res.id);
        const isl = getIsland(hako, res.id);
        if (isl) isl.pop = pop;
      }
    }

    // Seed1 に管理人あずかり (predelete) を設定した状態で T48 -> T56 へ進行
    const seed1 = getIsland(hako, ids[0]);
    const seed2 = getIsland(hako, ids[1]);
    expect(seed1 && seed2).toBeTruthy();
    if (!seed1 || !seed2) return;
    seed1.predelete = true;

    hako.islandTurn = 48;
    processGameModeTurnEnd(hako, () => 0);
    hako.islandTurn = 56;
    processGameModeTurnEnd(hako, () => 0);

    // Seed2 は不戦勝だが管理人あずかりではない / Seed1 は管理人あずかりだが不戦勝ではない
    expect(seed2.predelete).toBe(false);
    expect(isTournamentBye(hako, seed2.id)).toBe(true);
    expect(isIslandFrozenForTurn(hako, seed2)).toBe(true);

    expect(seed1.predelete).toBe(true);
    expect(isTournamentBye(hako, seed1.id)).toBe(false);
    expect(isIslandFrozenForTurn(hako, seed1)).toBe(true);

    const summaryBattle = getSummary(hako);
    const sum1 = summaryBattle.islands.find((i) => i.id === seed1.id);
    const sum2 = summaryBattle.islands.find((i) => i.id === seed2.id);
    expect(sum1?.predelete).toBe(true);
    expect(sum1?.tournamentBye).toBe(false);
    expect(sum2?.predelete).toBe(false);
    expect(sum2?.tournamentBye).toBe(true);

    // 戦闘中の1ターン進行で、不戦勝の Seed2 も管理人あずかりの Seed1 もコマンド実行・turnsu 進行がスキップされる（凍結）
    const seed3 = getIsland(hako, ids[2]);
    expect(seed3).toBeTruthy();
    if (!seed3) return;
    for (const isl of [seed1, seed2, seed3]) {
      isl.money = 1000;
      isl.lands[0][0] = { kind: lands.Waste, value: 0 };
      isl.commands[0] = {
        kind: coms.coms.prepare.id,
        target: 0,
        x: 0,
        y: 0,
        arg: 0,
      };
    }
    const prevTurnsu1 = seed1.turnsu;
    const prevTurnsu2 = seed2.turnsu;
    const prevTurnsu3 = seed3.turnsu;
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(seed1.turnsu).toBe(prevTurnsu1);
    expect(seed2.turnsu).toBe(prevTurnsu2);
    expect(seed3.turnsu).toBe(prevTurnsu3 + 1);

    // 管理人あずかり中の島が不戦勝や相手沈没で勝ち上がっても predelete が勝手に解除されないこと
    seed2.predelete = true;
    hako.islandTurn = 62;
    processGameModeTurnEnd(hako, () => 0);
    expect(isTournamentBye(hako, seed2.id)).toBe(false);
    expect(seed2.predelete).toBe(true);
    expect(seed1.predelete).toBe(true);
  });

  it("excludes Battle Fields from maxIsland limit, deletes reused profile, and supports 4 BF presets + ocean/history", async () => {
    applyRuleset("qhako", { maxIsland: 1 });
    const hako = new Hakojima();
    resetWorld(hako, Date.now(), () => 0.25);

    // 4種 BF プリセット作成（maxIsland=1 でも通常島上限を圧迫しない）
    const bfSea = createBattleField(hako, "BF-Sea", {
      preset: 2,
      password: "bfpw",
      ownerName: "Admin",
    });
    expect(bfSea.ok).toBe(true);
    if (!bfSea.ok) return;
    const bfSeaIsl = getIsland(hako, bfSea.id);
    expect(bfSeaIsl?.password).toBe("bfpw");
    expect(bfSeaIsl?.ownerName).toBe("Admin");
    expect(
      bfSeaIsl?.lands.every((col) =>
        col.every((cell) => cell.kind === lands.Sea && cell.value === 0),
      ),
    ).toBe(true);
    // 発見ログ・海域配置されていること
    expect(hako.history.length).toBeGreaterThanOrEqual(1);
    const hasOceanBf = hako.oceanMap.grid.some((col) =>
      col.some(
        (cell) =>
          cell.kind === lands.OceanPlayer &&
          (cell.value === bfSea.id || cell.nation === bfSea.id),
      ),
    );
    expect(hasOceanBf).toBe(true);

    const bfPlains = createBattleField(hako, "BF-Plains", {
      preset: 3,
      random: () => 0,
    });
    expect(bfPlains.ok).toBe(true);
    if (bfPlains.ok) {
      const isl = getIsland(hako, bfPlains.id);
      expect(
        isl?.lands.some((col) => col.some((c) => c.kind === lands.Plains)),
      ).toBe(true);
    }

    const bfTown = createBattleField(hako, "BF-Town", {
      preset: 4,
      random: () => 0,
    });
    expect(bfTown.ok).toBe(true);
    if (bfTown.ok) {
      const isl = getIsland(hako, bfTown.id);
      expect(
        isl?.lands.some((col) =>
          col.some((c) => c.kind === lands.Town && c.value === 200),
        ),
      ).toBe(true);
    }

    // BF が3つあっても maxIsland=1 の通常島が1つ作成できる + ID再利用時プロフィール削除
    hako.community.profiles[1] = {
      islandId: 1,
      bio: "Old bio",
      myhomeImage: "",
      customBg: "",
      customCss: "",
      hideProfile: false,
    };
    const normalRes = await createNewIsland(hako, {
      name: "RealIsl",
      password: "pw",
      password2: "pw",
    });
    expect(normalRes.ok).toBe(true);
    if (normalRes.ok) {
      expect(normalRes.id).toBe(1);
      expect(hako.community.profiles[1]).toBeUndefined();
    }

    // 2つ目の通常島は maxIsland=1 で拒否される
    const overflow = await createNewIsland(hako, {
      name: "OverflowIsl",
      password: "pw",
      password2: "pw",
    });
    expect(overflow).toMatchObject({ ok: false, errCode: "ISLAND_FULL" });
  });

  it("enforces lbbsAuth/lbbsAnon in postIslandBbs and allyBbs in maskBbsForViewer", async () => {
    applyRuleset("qhako", { lbbsAuth: 1, lbbsAnon: 0, allyBbs: 0 });
    const hako = new Hakojima();
    const resA = await createNewIsland(hako, {
      name: "IslA",
      password: "pwa",
      password2: "pwa",
    });
    const resB = await createNewIsland(hako, {
      name: "IslB",
      password: "pwb",
      password2: "pwb",
    });
    expect(resA.ok && resB.ok).toBe(true);
    if (!resA.ok || !resB.ok) return;
    const islA = getIsland(hako, resA.id);
    const islB = getIsland(hako, resB.id);
    if (!islA || !islB) return;
    islA.ally = 1;
    islB.ally = 1;

    // lbbsAuth=1 では無認証 tourist 投稿不可
    const unauth = await postIslandBbs(hako, islA.id, {
      mode: "tourist",
      name: "NoAuth",
      message: "Hello",
    });
    expect("errCode" in unauth && unauth.errCode).toBe("PASSWORD_INVALID");

    // lbbsAnon=0 では匿名投稿不可 (lbbsAuth=1)
    const anonDenied = await postIslandBbs(hako, islA.id, {
      mode: "tourist",
      postType: "anon",
      name: "",
      message: "Anon",
    });
    expect("errCode" in anonDenied && anonDenied.errCode).toBe(
      "PASSWORD_INVALID",
    );

    // lbbsAuth=0 かつ lbbsAnon=0 でも匿名投稿不可 (w4_06)
    settings.lbbsAuth = 0;
    const anonDeniedNoAuth = await postIslandBbs(hako, islA.id, {
      mode: "tourist",
      postType: "anon",
      name: "",
      message: "AnonNoAuth",
    });
    expect("errCode" in anonDeniedNoAuth && anonDeniedNoAuth.errCode).toBe(
      "PASSWORD_INVALID",
    );
    const anonDeniedForeignerNoAuth = await postIslandBbs(hako, islA.id, {
      mode: "foreigner",
      postType: "anon",
      name: "",
      message: "AnonForeignerNoAuth",
    });
    expect(
      "errCode" in anonDeniedForeignerNoAuth &&
        anonDeniedForeignerNoAuth.errCode,
    ).toBe("PASSWORD_INVALID");
    settings.lbbsAuth = 1;

    // lbbsAnon=1 で匿名投稿許可
    settings.lbbsAnon = 1;
    const anonOk = await postIslandBbs(hako, islA.id, {
      mode: "tourist",
      postType: "anon",
      name: "",
      message: "AnonOk",
    });
    expect("ok" in anonOk).toBe(true);

    // 他島オーナーによる極秘投稿
    const secretOk = await postIslandBbs(hako, islA.id, {
      mode: "foreigner",
      postType: "secret",
      name: "OwnerB",
      message: "SecretMsg",
      foreignerId: islB.id,
      password: "pwb",
    });
    expect("ok" in secretOk).toBe(true);

    // allyBbs=0 では同陣営の第三者には極秘がマスクされる
    const maskedOff = maskBbsForViewer(islA.bbs, islA, {
      viewerIslandId: 99,
      viewerAlly: 1,
    });
    expect(maskedOff[0]).toContain("- 極秘 -");

    // allyBbs=1 では同陣営認証閲覧者が極秘を閲覧可能
    settings.allyBbs = 1;
    const maskedOn = maskBbsForViewer(islA.bbs, islA, {
      viewerIslandId: 99,
      viewerAlly: 1,
    });
    expect(maskedOn[0]).toContain("SecretMsg");
  });

  it("supports checkPassLocalBbs 4-tier auth and lipdisp IP/host recording in postIslandBbs", async () => {
    applyRuleset("qhako", { lbbsAuth: 1, lbbsAnon: 1, guestPassword: "guest" });
    // Perl init-game.cgi:87 デフォルト確認 ($Hlipdisp = 0)
    expect(settings.lipdisp).toBe(0);

    const hako = new Hakojima();
    const resA = await createNewIsland(hako, {
      name: "LipHost",
      password: "pwa",
      password2: "pwa",
    });
    const resB = await createNewIsland(hako, {
      name: "LipGuest",
      password: "pwb",
      password2: "pwb",
    });
    expect(resA.ok && resB.ok).toBe(true);
    if (!resA.ok || !resB.ok) return;

    // 4段階認証 (3:管理人, 2:GUEST, 1:島PW, 0:不一致)
    expect(
      await checkPassLocalBbs(hako, resB.id, settings.masterPassword),
    ).toBe(3);
    expect(await checkPassLocalBbs(hako, resB.id, "guest")).toBe(2);
    expect(await checkPassLocalBbs(hako, resB.id, "pwb")).toBe(1);
    expect(await checkPassLocalBbs(hako, resB.id, "wrong")).toBe(0);
    expect(await checkPassLocalBbs(hako, resB.id, "")).toBe(0);

    // lipdisp=0: IPは付記されない
    const offRes = await postIslandBbs(hako, resA.id, {
      mode: "foreigner",
      name: "GuestB",
      message: "NoIpMsg",
      foreignerId: resB.id,
      password: "pwb",
      clientIp: "203.0.113.10",
    });
    expect("ok" in offRes).toBe(true);
    if (!("ok" in offRes)) return;
    expect(offRes.bbs[0]).not.toContain("203.0.113.10");

    // lipdisp=1: 島主・他島・GUEST・管理人・匿名すべてに IP/ホストが付記される
    settings.lipdisp = 1;

    const fRes = await postIslandBbs(hako, resA.id, {
      mode: "foreigner",
      name: "GuestB",
      message: "ForeignWithIp",
      foreignerId: resB.id,
      password: "pwb",
      clientIp: "203.0.113.10",
    });
    expect("ok" in fRes).toBe(true);
    if (!("ok" in fRes)) return;
    const parsedF = parseBbsEntry(fRes.bbs[0]);
    expect(parsedF?.speakerName).toBe("LipGuest(203.0.113.10)");
    expect(parsedF?.speakerIslandId).toBe(resB.id);

    const gRes = await postIslandBbs(hako, resA.id, {
      mode: "tourist",
      name: "Visitor",
      message: "GuestWithIp",
      password: "guest",
      clientIp: "203.0.113.11",
    });
    expect("ok" in gRes).toBe(true);
    if (!("ok" in gRes)) return;
    expect(parseBbsEntry(gRes.bbs[0])?.speakerName).toBe("GUEST(203.0.113.11)");

    const oRes = await postIslandBbs(hako, resA.id, {
      mode: "owner",
      name: "OwnerA",
      message: "OwnerWithIp",
      password: "pwa",
      clientIp: "203.0.113.12",
    });
    expect("ok" in oRes).toBe(true);
    if (!("ok" in oRes)) return;
    expect(parseBbsEntry(oRes.bbs[0])?.speakerName).toBe("(203.0.113.12)");

    const anonRes = await postIslandBbs(hako, resA.id, {
      mode: "tourist",
      postType: "anon",
      name: "",
      message: "AnonWithHost",
      clientIp: "203.0.113.13",
      clientHost: "client.example.jp",
    });
    expect("ok" in anonRes).toBe(true);
    if (!("ok" in anonRes)) return;
    expect(parseBbsEntry(anonRes.bbs[0])?.speakerName).toBe(
      "匿名(client.example.jp)",
    );

    const islA = getIsland(hako, resA.id);
    if (!islA) return;
    // lipdisp=1 でも一般閲覧者・島主には匿名投稿の IP/ホストを秘匿し、管理人のみ表示 (w4_06)
    const maskedGuestLip1 = maskBbsForViewer(islA.bbs, islA, {});
    expect(parseBbsEntry(maskedGuestLip1[0])?.speakerName).toBe("匿名");
    expect(maskedGuestLip1[0]).not.toContain("client.example.jp");
    const maskedOwnerLip1 = maskBbsForViewer(islA.bbs, islA, {
      isOwner: true,
    });
    expect(parseBbsEntry(maskedOwnerLip1[0])?.speakerName).toBe("匿名");
    expect(maskedOwnerLip1[0]).not.toContain("client.example.jp");
    const maskedAdminLip1 = maskBbsForViewer(islA.bbs, islA, {
      isAdmin: true,
    });
    expect(parseBbsEntry(maskedAdminLip1[0])?.speakerName).toBe(
      "匿名(client.example.jp)",
    );

    // lipdisp=0 でも匿名投稿の発信元ホスト/IP を常時保存し、管理人閲覧時のみ表示 (w4_06)
    settings.lipdisp = 0;
    const anonLip0Res = await postIslandBbs(hako, resA.id, {
      mode: "foreigner",
      postType: "anon",
      name: "",
      message: "AnonLip0Host",
      clientIp: "203.0.113.14",
      clientHost: "lip0-anon.example.jp",
    });
    expect("ok" in anonLip0Res).toBe(true);
    if (!("ok" in anonLip0Res)) return;
    expect(parseBbsEntry(anonLip0Res.bbs[0])?.speakerName).toBe(
      "匿名(lip0-anon.example.jp)",
    );
    const maskedGuestLip0 = maskBbsForViewer(islA.bbs, islA, {});
    expect(parseBbsEntry(maskedGuestLip0[0])?.speakerName).toBe("匿名");
    expect(maskedGuestLip0[0]).not.toContain("lip0-anon.example.jp");
    const maskedAdminLip0 = maskBbsForViewer(islA.bbs, islA, {
      isAdmin: true,
    });
    expect(parseBbsEntry(maskedAdminLip0[0])?.speakerName).toBe(
      "匿名(lip0-anon.example.jp)",
    );
  });

  it("populates uninhabited OceanIsland(71) cells on resetWorld in qhako mode", () => {
    applyRuleset("qhako", { maxIsland: 10, gameMode: "normal" });
    const hako = new Hakojima();
    let seed = 1;
    const detRandom = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    resetWorld(hako, Date.now(), detRandom);
    expect(hako.islandTurn).toBe(1);
    let oceanIslands = 0;
    for (const col of hako.oceanMap.grid) {
      for (const cell of col) {
        if (cell.kind === lands.OceanIsland) {
          oceanIslands++;
        }
      }
    }
    expect(oceanIslands).toBe(10);
  });
});

describe("qhako 5.54 parity (agent-01 Group 1: turn phase order, repeatTurn, disHangen, crime/achive, flood/drought)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("advances weather in growth phase (not before commands), executes delayed commands only on due turn, and removes dead islands before exchange", async () => {
    applyRuleset("qhako", { gameMode: "normal", attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const resA = await createNewIsland(hako, {
      name: "PhaseA",
      password: "pw",
      password2: "pw",
    });
    const resB = await createNewIsland(hako, {
      name: "PhaseB",
      password: "pw",
      password2: "pw",
    });
    expect(resA.ok && resB.ok).toBe(true);
    if (!resA.ok || !resB.ok) return;
    const islA = getIsland(hako, resA.id);
    const islB = getIsland(hako, resB.id);
    if (!islA || !islB) return;

    // 現在の天気=晴れ(1), 明日=大雨(5) -> コマンド実行時は晴れ(1)のまま扱われ、ターン終了後に大雨(5)へ遷移する
    islA.weather = 1514;
    islA.money = 5000;
    islA.food = 5000;
    // 未来ターンの遅延命令は前倒し実行されない
    hako.delayedCommands.push({
      executeTurn: hako.islandTurn + 3,
      islandId: islA.id,
      kind: coms.coms.colonyDrop.id,
      target: islB.id,
      x: 5,
      y: 5,
      arg: 0,
    });

    // islB の全町を消去して同ターン死滅させ、取引所出品が決済前に放棄扱いとなることを検証
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        if (islB.lands[x][y].kind === lands.Town) {
          islB.lands[x][y] = { kind: lands.Plains, value: 0 };
        }
      }
    }
    islB.pop = 0;
    islB.food = 1000;
    createExchangeOffer(hako, islB.id, "food", 100, "money", 100, 1);

    turnMain(hako, { random: (n) => (n === 10 ? 5 : Math.min(n - 1, 500)) });

    // 未来の遅延命令はまだ残っている
    expect(hako.delayedCommands).toHaveLength(1);
    // 天候は成長フェイズで明日(5)へ遷移している
    expect(parseWeather(islA.weather).today).toBe(WEATHER_HEAVY_RAIN);
    // 死滅した islB は除外されている
    expect(getIsland(hako, islB.id)).toBeUndefined();
  });

  it("increments islandLastTime only once per repeatTurn batch (Perl hako-turn.cgi:19-25)", async () => {
    applyRuleset("qhako", {
      unitTime: 100,
      repeatTurn: 3,
      flexTime: [],
      lastTurn: 0,
    });
    const hako = new Hakojima();
    hako.islandTurn = 1;
    hako.islandLastTime = 1_000_000;
    const res = await createNewIsland(hako, {
      name: "RepeatIsl",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);

    const advanced = checkAndAdvanceTurn(hako, 1_000_000 + 100_000, {
      random: () => 500,
    });
    expect(advanced).toBe(true);
    expect(hako.islandTurn).toBe(4);
    // 3ターン進行しても islandLastTime の加算は 1 単位時間 (100_000ms) のみ
    expect(hako.islandLastTime).toBe(1_100_000);
  });

  it("applies disHangen disaster halving only when disHangen > 0 on even 100-turn periods and restores settings", async () => {
    applyRuleset("qhako", {
      disHangen: 0,
      disFire: 10,
      disEarthquake: 10,
    });
    const hako = new Hakojima();
    hako.islandTurn = 10; // even 100T period
    const res = await createNewIsland(hako, {
      name: "HangenIsl",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    if (!isl) return;
    // 火災対象マスを1つ用意し、random(1000) が 7 を返すようにする
    // disFire=10 なら 7 < 10 で発生、半減(5)なら 7 < 5 は不発
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: lands.Plains, value: 0 };
      }
    }
    isl.lands[5][5] = { kind: lands.Factory, value: 50 };
    isl.lands[0][0] = { kind: lands.Town, value: 100 };
    isl.weather = 1124; // 曇り, whp=4 (天候倍率 1.0)
    isl.money = 5000;
    isl.food = 5000;

    // disHangen=0: 半減されないため disFire=10 で random=7 が発火する
    turnMain(hako, {
      random: (n) => (n === 1000 ? 7 : Math.min(n - 1, 500)),
    });
    expect(isl.lands[5][5].kind).toBe(lands.Waste);

    // disHangen=2: 偶数100T期 (turn=12) で半減され disFire=5 となるため random=7 は不発
    settings.disHangen = 2;
    isl.lands[5][5] = { kind: lands.Factory, value: 50 };
    isl.weather = 1124;
    turnMain(hako, {
      random: (n) => (n === 1000 ? 7 : Math.min(n - 1, 500)),
    });
    expect(isl.lands[5][5].kind).toBe(lands.Factory);
    // settings.disFire はターン後に元の 10 に復元されている
    expect(settings.disFire).toBe(10);
    expect(settings.disEarthquake).toBe(10);
  });

  it("multiplies $HdisCrime (=10) in crime formula and links refugee achive to unemployment/slumification", async () => {
    applyRuleset("qhako", { disCrime: 10 });
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "CrimeIsl",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    if (!isl) return;
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: lands.Plains, value: 0 };
      }
    }
    isl.lands[5][5] = { kind: lands.Town, value: 50 };
    isl.pop = 500;
    isl.farm = 50; // jobs = 650 -> 難民なしなら失業0
    isl.police = 0;
    isl.food = 1000;

    // 難民 achive=100 を設定 -> unemployment = max(0, 500 - 650 + 3000) = 2850
    // 犯罪閾値 = 10 * (500 + 0 + 2850) * 0.1 = 3350 (旧実装の10倍)
    setIslandRefugeeAchive(isl, 100);
    const events: string[] = [];
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }
    const ctx = {
      turn: 10,
      logData: hako.logData,
      islandMemo: {
        [isl.id]: {
          bigmissile: 0,
          propaganda: 0,
          dead: 0,
          oldPop: 500,
          prepare2: 0,
          monstersend: 0,
          afMissile: 0,
          prepareCount: 0,
          weatherAbortRemaining: 10,
          afEmigra: 0,
          foilHexes: new Set<string>(),
        },
      },
      getIsland: (id: number) => getIsland(hako, id),
      // crimeDenom=100000 に対して 1000 を返す -> 旧式(335)では不発、新式(3350)で発火
      // slum判定 random(1000) に対して 10 を返す -> (2850*1000)/100000 = 28.5 なのでスラム化発火
      random: (n: number) => (n === 100000 ? 1000 : n === 1000 ? 10 : n - 1),
      logEvent: (ev: { kind: string; eventKey?: string }) => {
        if (ev.kind === "qhako.event" && ev.eventKey) {
          events.push(ev.eventKey);
        }
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    // Crime はヘックス成長ループ前 (processEachHex) に判定され、難民 achive はスラム化 (processQhakoDisastersAndEvents) にも引き継がれる
    processEachHex(ctx, isl, rpx, rpy);
    expect(events).toContain("crime");
    processQhakoDisastersAndEvents(ctx, isl, rpx, rpy);
    expect(isl.lands[5][5].kind).toBe(lands.Slum);
  });

  it("applies flood/drought population penalty via triggered flags (not inverted whp) and clamps invalid weather >= 6 to Sunny(1)", () => {
    applyRuleset("qhako");
    // 不正桁 (>=6) は 1 (晴れ) にクランプ
    const parsedInvalid = parseWeather(1784);
    expect(parsedInvalid.dayAfter).toBe(1);
    expect(parsedInvalid.tomorrow).toBe(WEATHER_SUNNY);
    expect(parsedInvalid.today).toBe(WEATHER_SUNNY);
    expect(parsedInvalid.whp).toBe(4);

    const hako = new Hakojima();
    // 洪水時は人口が減少し、非洪水 (whp=9 だが floodTriggered=false) では減少しない
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }
    const createGrid = () =>
      Array.from({ length: settings.islandSize }, () =>
        Array.from({ length: settings.islandSize }, () => ({
          kind: lands.Sea,
          value: 0,
        })),
      );

    // Case A: 洪水確定 (5559 -> advanceWeather -> whp=8, floodTriggered=true)
    resetWorld(hako);
    const gridA = createGrid();
    gridA[5][5] = { kind: lands.Town, value: 80 };
    const islandA = {
      ...hako.islands[0],
      id: 1,
      name: "FloodA",
      lands: gridA,
      area: 50,
      pop: 80,
      food: 500,
      money: 500,
      weather: 5559,
      weatherHistory: [],
      satellites: [0, 0, 0, 0, 0],
      hospital: 0,
      orderFlags: 0,
      commands: [],
    } as unknown as Parameters<typeof advanceWeather>[0];
    advanceWeather(islandA, (n) => (n === 10 ? 1 : 0));
    expect(parseWeather(islandA.weather).whp).toBe(8);
    const ctxA = {
      turn: 10,
      logData: hako.logData,
      islandMemo: {
        1: {
          bigmissile: 0,
          propaganda: 0,
          dead: 0,
          oldPop: 80,
          prepare2: 0,
          monstersend: 0,
          afMissile: 0,
          prepareCount: 0,
          weatherAbortRemaining: 10,
          afEmigra: 0,
          foilHexes: new Set<string>(),
        },
      },
      getIsland: () => undefined,
      // random(30)=15 -> addpop = 10 - (15+5) = -10 -> 人口減少 (火災・良性イベント・犯罪は高値で回避)
      random: (n: number) =>
        n === 1000 || n === 100 || n === 100000 ? n - 1 : n === 30 ? 15 : 0,
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    processEachHex(ctxA, islandA, rpx, rpy);
    expect(islandA.lands[5][5].value).toBeLessThan(80);

    // Case B: 非洪水だが whp=9 (floodTriggered=false) -> 人口は減少せず増加する
    const gridB = createGrid();
    gridB[5][5] = { kind: lands.Town, value: 80 };
    const islandB = {
      ...islandA,
      id: 2,
      name: "NoFloodB",
      lands: gridB,
      weather: 1119,
    } as unknown as Parameters<typeof advanceWeather>[0];
    setWeatherTurnFlags(islandB, {
      prevToday: 1,
      prevWhp: 9,
      floodTriggered: false,
      droughtTriggered: false,
      rainForestGrowth: false,
      teruteruReserve: 0,
    });
    const ctxB = {
      ...ctxA,
      islandMemo: { 2: { ...ctxA.islandMemo[1] } },
      random: (n: number) => (n === 1000 ? 999 : n === 10 ? 5 : 0),
    };
    processEachHex(ctxB, islandB, rpx, rpy);
    expect(islandB.lands[5][5].value).toBeGreaterThan(80);
  });
});

describe("qhako 5.54 parity (agent-01 Group 2: economy, growth, events, merge, disaster king, secret log, space prize)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("applies top-5 money bonus, top-10 rankPoint, turnPrizeUnit reset, protectorate prepare2++, harvest whp rules, displus, and bigcityFood", async () => {
    applyRuleset("qhako", { turnPrizeUnit: 100, bigcityFood: 0 });
    expect(settings.disHugeMeteo).toBe(4);

    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "EcoIsl",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    if (!isl) return;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: lands.Plains, value: 0 };
      }
    }
    isl.lands[1][1] = { kind: lands.Bigcity, value: 200 };
    isl.lands[2][2] = { kind: lands.TreasureS, value: 0 };
    isl.lands[3][3] = { kind: lands.Slum, value: 135 }; // >= 130 -> 自動復帰
    isl.pop = 2000;
    isl.farm = 50;
    isl.money = 1000;
    isl.food = 5000;
    isl.evil = 0;
    isl.rankPoint = 45; // >= 40 かつ保護国 -> prepare2++
    isl.weather = 1124; // whp=4 (1 < whp < 8)

    const memo = {
      bigmissile: 0,
      propaganda: 0,
      dead: 0,
      oldPop: 2000,
      prepare2: 0,
      monstersend: 0,
      afMissile: 0,
      prepareCount: 0,
      weatherAbortRemaining: 10,
      afEmigra: 0,
      foilHexes: new Set<string>(),
    };

    // rankIndex=0, turn=101 -> +100億ボーナス, rankPoint += 10, 大豊作(agRoll=5 < 10 -> x4)
    const meta = applyQhakoIncome(isl, (n) => (n === 1000 ? 5 : 0), {
      rankIndex: 0,
      turn: 101,
      memo,
    });
    expect(memo.prepare2).toBe(1);
    expect(isl.rankPoint).toBe(55);
    expect(meta.harvestEvent).toBe("greatHarvest");
    expect(meta.displus).toBe(70); // 宝船
    expect(isl.lands[3][3].kind).toBe(lands.Town); // スラム135 -> Town自動復帰

    // 黄金期 -> displus = 150、ターン杯対象ターン (turn=200) -> rankPoint リセット
    isl.evil = 12000;
    const meta2 = applyQhakoIncome(isl, (n) => (n === 1000 ? 500 : 0), {
      rankIndex: 0,
      turn: 200,
      memo,
    });
    expect(meta2.goldenAge).toBe(true);
    expect(meta2.displus).toBe(150);
    expect(isl.rankPoint).toBe(0);

    // bigcityFood=1 なら processEachHex 内の大都市追加食料消費(400)が0になる (Perl hako-turn.cgi:5336-5338)
    const rpxBig: number[] = [];
    const rpyBig: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpxBig.push(x);
        rpyBig.push(y);
      }
    }
    const bigCtx: TurnContext = {
      hako,
      turn: 10,
      logData: hako.logData,
      islandMemo: { [isl.id]: createIslandMemo() },
      getIsland: (id: number) => getIsland(hako, id),
      random: (n) => (n > 0 ? n - 1 : 0),
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    isl.food = 5000;
    isl.farm = 0;
    isl.pop = 0;
    settings.bigcityFood = 0;
    processEachHex(bigCtx, isl, rpxBig, rpyBig);
    const foodWithExtra = isl.food;
    isl.food = 5000;
    settings.bigcityFood = 1;
    processEachHex(bigCtx, isl, rpxBig, rpyBig);
    expect(isl.food - foodWithExtra).toBe(400);
  });

  it("handles aquaculture growth/decay, forest auto-cut/drought/rain(+5 only), monument gold ghost & 300B pure gold, oilfield 400, and seisei depletion", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "GrowthIsl",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    if (!isl) return;

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: lands.Sea, value: 0 };
        rpx.push(x);
        rpy.push(y);
      }
    }
    isl.money = 1000;
    isl.food = 5000;
    isl.oil = 0;
    isl.orderFlags = 0;
    isl.lands[1][1] = { kind: lands.Sea, value: 20 }; // 養殖場
    isl.lands[2][2] = { kind: lands.Forest, value: 200 }; // 自動伐採対象
    isl.lands[3][3] = { kind: lands.Forest, value: 10 }; // 雨天+5対象
    isl.lands[4][4] = { kind: lands.Monument, value: 9 }; // 純金の碑 (+300億)
    isl.lands[5][5] = { kind: lands.Oil, value: 0 }; // 海底油田 (原油+400)
    isl.lands[6][6] = { kind: lands.Seisei, value: 10 }; // 精製場 (+1000億 & 枯渇)

    setWeatherTurnFlags(isl, {
      prevToday: 4,
      prevWhp: 4,
      floodTriggered: false,
      droughtTriggered: false,
      rainForestGrowth: true,
      teruteruReserve: 0,
    });

    const ctx = {
      turn: 10,
      logData: hako.logData,
      islandMemo: {
        [isl.id]: {
          bigmissile: 0,
          propaganda: 0,
          dead: 0,
          oldPop: 0,
          prepare2: 0,
          monstersend: 0,
          afMissile: 0,
          prepareCount: 0,
          weatherAbortRemaining: 10,
          afEmigra: 0,
          foilHexes: new Set<string>(),
        },
      },
      getIsland: (id: number) => getIsland(hako, id),
      // random(1000)=10 -> oilRatio(40)未満で枯渇、random(10000)=1 -> ゴールドゴースト回避
      random: (n: number) => (n === 10000 ? 1 : n === 1000 ? 10 : 0),
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };

    processEachHex(ctx, isl, rpx, rpy);

    expect(isl.lands[1][1].value).toBe(21); // 養殖場 +1
    expect(isl.lands[2][2].value).toBe(1); // 森 lv>=200 自動伐採
    expect(isl.lands[3][3].value).toBe(15); // 雨天 +5 (重複+6ではない)
    expect(isl.oil).toBe(400); // 油田産出 400
    expect(isl.lands[6][6].kind).toBe(lands.Waste); // 精製場枯渇
    // 資金: 1000 + 自動伐採(5*200=1000) + 純金の碑(300) + 精製場(10*100=1000) = 3300
    expect(isl.money).toBe(3300);

    // 記念碑 1/10000 ゴールドゴースト化
    isl.lands[4][4] = { kind: lands.Monument, value: 0 };
    processEachHex({ ...ctx, random: () => 0 }, isl, rpx, rpy);
    expect(isl.lands[4][4].kind).toBe(lands.Monster);
    expect(Math.floor(isl.lands[4][4].value / 100)).toBe(31);
  });

  it("spreads Osen without double purification, closes landlocked ports, bails out large banks, clamps Town>200 on failed merge, and applies hasDisaster to merge", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "EnvIsl",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    if (!isl) return;

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: lands.Plains, value: 0 };
        rpx.push(x);
        rpy.push(y);
      }
    }
    // 内陸港 (周囲に海なし -> 閉鎖対象) と 沿岸港 (周囲に海あり -> 閉鎖されない)
    isl.lands[5][5] = { kind: lands.Port, value: 10 };
    isl.lands[10][10] = { kind: lands.Port, value: 10 };
    isl.lands[10][11] = { kind: lands.Sea, value: 0 };
    // 銀行: lv=40 (公的資金注入で半減20), lv=20 (倒産荒地化)
    isl.lands[2][2] = { kind: lands.Bank, value: 40 };
    isl.lands[3][3] = { kind: lands.Bank, value: 20 };
    // 汚染土壌とその隣接平地 (拡散対象)
    isl.lands[8][8] = { kind: lands.Osen, value: 3 };
    isl.lands[8][9] = { kind: lands.Plains, value: 0 };
    isl.pop = 1000;
    isl.farm = 100;
    isl.money = 1000;
    isl.food = 1000;

    const ctx = {
      turn: 10,
      logData: hako.logData,
      islandMemo: {
        [isl.id]: {
          bigmissile: 0,
          propaganda: 0,
          dead: 0,
          oldPop: 1000,
          prepare2: 0,
          monstersend: 0,
          afMissile: 0,
          prepareCount: 0,
          weatherAbortRemaining: 10,
          afEmigra: 0,
          foilHexes: new Set<string>(),
        },
      },
      getIsland: (id: number) => getIsland(hako, id),
      random: (n: number) => (n === 5 || n === 3 || n === 1000 ? 0 : n - 1),
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };

    processQhakoDisastersAndEvents(ctx, isl, rpx, rpy);

    expect(isl.lands[5][5].kind).toBe(lands.Waste); // 内陸港閉鎖
    expect(isl.lands[10][10].kind).toBe(lands.Port); // 沿岸港維持
    expect(isl.lands[2][2]).toEqual({ kind: lands.Bank, value: 20 }); // 公的資金注入で半減
    expect(isl.lands[3][3].kind).toBe(lands.Waste); // 規模30未満は倒産荒地化
    expect(isl.lands[8][9].kind).toBe(lands.Osen); // 汚染拡散

    // 大都市 lv=203 が合体失敗時に 200 へクランプされ、hasDisaster で分母 +1000
    expect(
      calcMegaMergeDenom(isl, { hasDisaster: true }) -
        calcMegaMergeDenom(isl, { hasDisaster: false }),
    ).toBe(1000);
    isl.lands[1][1] = { kind: lands.Town, value: 203 };
    mergeGiantFacilities(isl, { random: () => 1, strictPerl: true });
    expect(isl.lands[1][1].value).toBe(200);
    void getQhakoEconomyMeta;
  });

  it("awards Disaster King by accumulated pop loss (>3000 -> presents[11]), logs balance deltas in secret log, and logs Space Prize (prize[10])", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const r1 = await createNewIsland(hako, {
      name: "DKA",
      password: "pw",
      password2: "pw",
    });
    const r2 = await createNewIsland(hako, {
      name: "DKB",
      password: "pw",
      password2: "pw",
    });
    expect(r1.ok && r2.ok).toBe(true);
    if (!r1.ok || !r2.ok) return;
    const islA = getIsland(hako, r1.id);
    const islB = getIsland(hako, r2.id);
    if (!islA || !islB) return;

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    // ターン開始時: money=1000, food=2000, hadSpacePrize=false
    // ターン終了時: money=1250 (+250), food=1800 (-200), pop 5000 -> 1500 (-3500), bit 9 (512) 獲得
    recordTurnStartBalance(islA, 1000, 2000, false);
    islA.money = 1250;
    islA.food = 1800;
    islA.pop = 1500;
    islA.score = 0;
    islA.prize = "512,0,";

    const prizeLogs: number[] = [];
    hako.logData.beginTurn();
    const ctx = {
      turn: 20,
      logData: hako.logData,
      islandMemo: {
        [islA.id]: {
          bigmissile: 0,
          propaganda: 0,
          dead: 0,
          oldPop: 5000,
          prepare2: 0,
          monstersend: 0,
          afMissile: 0,
          prepareCount: 0,
          weatherAbortRemaining: 10,
          afEmigra: 0,
          foilHexes: new Set<string>(),
        },
      },
      getIsland: (id: number) => getIsland(hako, id),
      random: (n: number) => n - 1,
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: (_id: number, _name: string, prizeKind: number) => {
        prizeLogs.push(prizeKind);
      },
      enqueueDelayedCommand: () => {},
    };

    processQhakoDisastersAndEvents(ctx, islA, rpx, rpy);
    hako.logData.flushTurn();

    // 宇宙賞 (prizeKind=10) がログ出力されたこと
    expect(prizeLogs).toContain(10);
    // 機密収支ログが現在値ではなく差分 (+250億円, -20000トン) を出力していること
    const secrets = hako.logData
      .getIslandLogs(islA.id, true, 0)
      .filter((l) => l.secret);
    expect(
      secrets.some(
        (l) => l.log.includes("資金+250億円") && l.log.includes("食糧-200"),
      ),
    ).toBe(true);
    // 人口減少分 3500 が score へ累計されていること
    expect(islA.score).toBe(3500);

    // 20T部門賞: score > 3000 で災害王 + 災害の碑 (presents[11]) を獲得し、score が 0 リセット
    islB.score = 500;
    evaluateDepartmentPrizes(ctx, hako);
    expect(islA.vprizes[9]).toBe(1);
    expect(islA.presents[11]).toBe(1);
    expect(islA.score).toBe(0);
    expect(islB.score).toBe(0);
  });

  it("evaluates Crime/event before hex growth loop and applies Crime/event/event2 pop seed modifiers (Perl L4779-4872)", async () => {
    applyRuleset("qhako", { disCrime: 10 });
    const hako = new Hakojima();

    const makeCleanIsland = async (name: string) => {
      const res = await createNewIsland(hako, {
        name,
        password: "pw",
        password2: "pw",
      });
      if (!res.ok) throw new Error("failed to create island");
      const isl = getIsland(hako, res.id);
      if (!isl) throw new Error("missing island");
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: lands.Plains, value: 0 };
        }
      }
      isl.weather = 2224;
      isl.food = 5000;
      isl.money = 5000;
      isl.pop = 1000;
      isl.farm = 100; // jobs=1300 -> 失業0
      isl.police = 1; // デフォルトは犯罪抑止
      return isl;
    };

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    const makeCtx = (
      isl: NonNullable<ReturnType<typeof getIsland>>,
      random: (n: number) => number,
      propaganda = 0,
      eventsOut?: string[],
    ) => ({
      turn: 10,
      logData: hako.logData,
      islandMemo: {
        [isl.id]: {
          bigmissile: 0,
          propaganda,
          dead: 0,
          oldPop: isl.pop,
          prepare2: 0,
          monstersend: 0,
          afMissile: 0,
          prepareCount: 0,
          weatherAbortRemaining: 10,
          afEmigra: 0,
          foilHexes: new Set<string>(),
        },
      },
      getIsland: (id: number) => getIsland(hako, id),
      random,
      logEvent: (ev: { kind: string; eventKey?: string }) => {
        if (eventsOut && ev.kind === "qhako.event" && ev.eventKey) {
          eventsOut.push(ev.eventKey);
        }
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    });

    // 1. Crime == 1: pop1 -= random(10)+5, pop2 -= 4, pop3 -= 5
    // propaganda=0, random(10)=6 -> pop1 = 10 - (6+5) = -1 < 0 -> Town(50) 減少
    const islCrime = await makeCleanIsland("CrimePop");
    islCrime.police = 0;
    islCrime.pop = 5000;
    islCrime.farm = 0;
    islCrime.lands[5][5] = { kind: lands.Town, value: 50 };
    const crimeEvents: string[] = [];
    let crimeRollCount = 0;
    processEachHex(
      makeCtx(
        islCrime,
        (n) => {
          if (n === 100000) {
            crimeRollCount++;
            return crimeRollCount === 1 ? 0 : 99999; // 1回目のみ Crime 発火、スラム化は非発火
          }
          if (n === 100) return 99; // 良性イベント不発
          if (n === 10) return 6; // pop1 -= 6+5 = 11 -> pop1 = -1
          if (n === 1000) return 999; // 火災回避
          return 0;
        },
        0,
        crimeEvents,
      ),
      islCrime,
      rpx,
      rpy,
    );
    expect(crimeEvents).toContain("crime");
    expect(islCrime.lands[5][5].value).toBe(49); // 50 - (random(1)+1) = 49

    // Crime 時の pop2 -= 4, pop3 -= 5 検証: propaganda=1 (pop2=4, pop3=4) が Crime で (0, -1) となり都市・大都市が成長しない
    const islCrimeUrban = await makeCleanIsland("CrimeUrban");
    islCrimeUrban.police = 0;
    islCrimeUrban.pop = 5000;
    islCrimeUrban.farm = 0;
    islCrimeUrban.lands[5][5] = { kind: lands.Town, value: 110 };
    islCrimeUrban.lands[8][8] = { kind: lands.Town, value: 150 };
    processEachHex(
      makeCtx(
        islCrimeUrban,
        (n) => {
          if (n === 100000) return 0; // Crime 発火
          if (n === 100) return 99; // 良性イベント不発
          if (n === 1000) return 999; // 火災回避
          return n > 0 ? n - 1 : 0;
        },
        1, // propaganda=1
      ),
      islCrimeUrban,
      rpx,
      rpy,
    );
    expect(islCrimeUrban.lands[5][5].value).toBe(110);
    expect(islCrimeUrban.lands[8][8].value).toBe(150);

    // 2. event == 1 (良性イベント): pop1 += 30, pop2 += 5, pop3 += 5
    // ベース (10, 0, 0) -> (40, 5, 5)
    const islEvent = await makeCleanIsland("BenignPop");
    islEvent.lands[3][3] = { kind: lands.Town, value: 50 };
    islEvent.lands[6][6] = { kind: lands.Town, value: 110 };
    islEvent.lands[9][9] = { kind: lands.Town, value: 150 };
    const benignEvents: string[] = [];
    const evCtx = makeCtx(
      islEvent,
      (n) => {
        if (n === 100) return 0; // 良性イベント発火 & eve=0
        if (n === 1000) return 999; // 火災回避
        if (n === 100000) return 99999; // 犯罪回避
        return n > 0 ? n - 1 : 0;
      },
      0,
      benignEvents,
    );
    processEachHex(evCtx, islEvent, rpx, rpy);
    expect(benignEvents).toContain("giftFound");
    // pop1=40 -> random(40)=39 -> 50+39+1 = 90
    expect(islEvent.lands[3][3].value).toBe(90);
    // pop2=5 -> random(6)=5 -> 110+5 = 115
    expect(islEvent.lands[6][6].value).toBe(115);
    // pop3=5 -> random(5)=4 -> 150+4 = 154
    expect(islEvent.lands[9][9].value).toBe(154);

    // 後続の processQhakoDisastersAndEvents では良性イベントを再発火・二重加算しない
    const giftCountBefore = benignEvents.filter(
      (k) => k === "giftFound",
    ).length;
    processQhakoDisastersAndEvents(evCtx, islEvent, rpx, rpy);
    expect(benignEvents.filter((k) => k === "giftFound").length).toBe(
      giftCountBefore,
    );
    expect(islEvent.lands[3][3].value).toBe(90);

    // 3. event2 == 1 (トランプ一致・ボーナス): pop1 += 50, pop2 += 15, pop3 += 10 & 消費後リセット
    // ベース (10, 0, 0) -> (60, 15, 10)
    const islEvent2 = await makeCleanIsland("Event2Pop");
    (islEvent2 as typeof islEvent2 & { event2?: number }).event2 = 1;
    islEvent2.lands[3][3] = { kind: lands.Town, value: 20 };
    islEvent2.lands[6][6] = { kind: lands.Town, value: 110 };
    islEvent2.lands[9][9] = { kind: lands.Town, value: 150 };
    processEachHex(
      makeCtx(islEvent2, (n) => {
        if (n === 100) return 99; // 良性イベント不発
        if (n === 1000) return 999; // 火災回避
        if (n === 100000) return 99999; // 犯罪回避
        return n > 0 ? n - 1 : 0;
      }),
      islEvent2,
      rpx,
      rpy,
    );
    // pop1=60 -> random(60)=59 -> 20+59+1 = 80
    expect(islEvent2.lands[3][3].value).toBe(80);
    // pop2=15 -> random(16)=15 -> 110+15 = 125
    expect(islEvent2.lands[6][6].value).toBe(125);
    // pop3=10 -> random(10)=9 -> 150+9 = 159
    expect(islEvent2.lands[9][9].value).toBe(159);
    // event2 は1ターン消費後にリセットされる
    expect((islEvent2 as typeof islEvent2 & { event2?: number }).event2).toBe(
      0,
    );
  });

  it("matches Perl Bank income lv*(random(3)+1) without auto-growth/caps and skips income on bailout or bankruptcy (Perl L5244-5256)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "BankParity",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    if (!isl) return;

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: lands.Plains, value: 0 };
        rpx.push(x);
        rpy.push(y);
      }
    }

    // 1. applyQhakoIncome では銀行収入を加算せず、銀行 lv の自動増加もしない
    isl.lands[1][1] = { kind: lands.Bank, value: 50 };
    isl.lands[1][2] = { kind: lands.Bank, value: 0 };
    isl.pop = 1000;
    isl.farm = 100;
    isl.tower = 0;
    isl.port = 0;
    isl.money = 10000;
    isl.food = 5000;
    isl.weather = 2224;
    applyQhakoIncome(isl, () => 500);
    expect(isl.money).toBe(10000);
    expect(isl.lands[1][1].value).toBe(50);
    expect(isl.lands[1][2].value).toBe(0);

    // 2. 通常時は lv * (random(3) + 1) を上限なしで加算、lv=0 は 0、lv 増減なし
    // 200 * 3 * 5 = 3000 (> 旧島上限2000, 1マス600 > 旧1マス上限500)
    for (let i = 0; i < 5; i++) {
      isl.lands[2][i] = { kind: lands.Bank, value: 200 };
    }
    isl.lands[1][1] = { kind: lands.Plains, value: 0 };
    isl.lands[1][2] = { kind: lands.Bank, value: 0 }; // lv=0 -> 収入0
    isl.money = 1000;

    const makeCtx = (random: (n: number) => number) => ({
      turn: 10,
      logData: hako.logData,
      islandMemo: {
        [isl.id]: {
          bigmissile: 0,
          propaganda: 0,
          dead: 0,
          oldPop: 1000,
          prepare2: 0,
          monstersend: 0,
          afMissile: 0,
          prepareCount: 0,
          weatherAbortRemaining: 10,
          afEmigra: 0,
          foilHexes: new Set<string>(),
        },
      },
      getIsland: (id: number) => getIsland(hako, id),
      random,
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    });

    processQhakoDisastersAndEvents(
      makeCtx((n) => (n === 3 ? 2 : n - 1)),
      isl,
      rpx,
      rpy,
    );
    expect(isl.money).toBe(1000 + 200 * 3 * 5);
    for (let i = 0; i < 5; i++) {
      expect(isl.lands[2][i].value).toBe(200);
    }
    expect(isl.lands[1][2].value).toBe(0);

    // 3. 公的資金投入 (lv>=30, random(1000)===0) および倒産 (lv<30, random(1000)===0) 時は銀行収入をスキップ
    for (let i = 0; i < 5; i++) {
      isl.lands[2][i] = { kind: lands.Plains, value: 0 };
    }
    isl.lands[1][2] = { kind: lands.Plains, value: 0 };
    isl.lands[4][4] = { kind: lands.Bank, value: 40 }; // 公的資金投入 -> 20
    isl.lands[5][5] = { kind: lands.Bank, value: 20 }; // 倒産 -> Waste
    isl.money = 1000;

    processQhakoDisastersAndEvents(
      makeCtx((n) => (n === 1000 ? 0 : n === 3 ? 2 : n - 1)),
      isl,
      rpx,
      rpy,
    );
    expect(isl.lands[4][4]).toEqual({ kind: lands.Bank, value: 20 });
    expect(isl.lands[5][5]).toEqual({ kind: lands.Waste, value: 0 });
    expect(isl.money).toBe(1000); // 両マスとも銀行収入は加算されない
  });
});

describe("qhako 5.54 parity (flexTime/tournament unitTime args & disHangen single halving + disPirate)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("uses hako.islandTurn modulo @HflexTime in checkAndAdvanceTurn and turnMain", async () => {
    applyRuleset("qhako", { unitTime: 21600, repeatTurn: 1 });
    (settings as unknown as { flexTime: number[] }).flexTime = [2, 4, 6];

    const hako = new Hakojima();
    await createNewIsland(hako, {
      name: "FlexIsl",
      password: "pw",
      password2: "pw",
    });
    hako.islandTurn = 0;
    // 意図的に 3 で割り切れないタイムスタンプ基準にし、now % 3 ではなく islandTurn % 3 が使われることを検証
    hako.islandLastTime = 1_000_001;

    // turn 0 -> flexTime[0] = 2h (7,200,000 ms)
    expect(
      checkAndAdvanceTurn(hako, 1_000_001 + 2 * 3600 * 1000 - 1, {
        random: () => 999,
      }),
    ).toBe(false);
    expect(
      checkAndAdvanceTurn(hako, 1_000_001 + 2 * 3600 * 1000, {
        random: () => 999,
      }),
    ).toBe(true);
    expect(hako.islandTurn).toBe(1);
    expect(hako.islandLastTime).toBe(1_000_001 + 2 * 3600 * 1000);

    // turn 1 -> flexTime[1] = 4h (14,400,000 ms)
    const afterTurn1 = hako.islandLastTime;
    expect(
      checkAndAdvanceTurn(hako, afterTurn1 + 2 * 3600 * 1000, {
        random: () => 999,
      }),
    ).toBe(false);
    expect(
      checkAndAdvanceTurn(hako, afterTurn1 + 4 * 3600 * 1000, {
        random: () => 999,
      }),
    ).toBe(true);
    expect(hako.islandTurn).toBe(2);
    expect(hako.islandLastTime).toBe(afterTurn1 + 4 * 3600 * 1000);

    // turn 2 -> flexTime[2] = 6h (21,600,000 ms)
    const afterTurn2 = hako.islandLastTime;
    turnMain(hako, { now: afterTurn2 + 6 * 3600 * 1000, random: () => 999 });
    expect(hako.islandTurn).toBe(3);
    expect(hako.islandLastTime).toBe(afterTurn2 + 6 * 3600 * 1000);

    // turn 3 -> flexTime[3 % 3] = flexTime[0] = 2h
    const afterTurn3 = hako.islandLastTime;
    turnMain(hako, { now: afterTurn3 + 2 * 3600 * 1000, random: () => 999 });
    expect(hako.islandTurn).toBe(4);
    expect(hako.islandLastTime).toBe(afterTurn3 + 2 * 3600 * 1000);
  });

  it("uses @HtmTime1..3 tournament phase unitTime and ignores flexTime/repeatTurn in tournament mode", async () => {
    applyRuleset("qhako", {
      gameMode: "tournament",
      unitTime: 21600,
      repeatTurn: 3,
    });
    (settings as unknown as { flexTime: number[] }).flexTime = [1, 1];

    const hako = new Hakojima();
    await createNewIsland(hako, {
      name: "TmIslA",
      password: "pw",
      password2: "pw",
    });
    await createNewIsland(hako, {
      name: "TmIslB",
      password: "pw",
      password2: "pw",
    });
    hako.islandTurn = 10;
    hako.islandLastTime = 50_000;
    hako.community.tournament.phase = "battle";
    hako.community.tournament.turnCount = 0;

    // 戦闘フェーズ @HtmTime3 = [8, 0, 8, 0, 8, 0]: turnCount=0 は 8時間
    expect(
      checkAndAdvanceTurn(hako, 50_000 + 4 * 3600 * 1000, {
        random: () => 999,
      }),
    ).toBe(false);
    expect(
      checkAndAdvanceTurn(hako, 50_000 + 8 * 3600 * 1000, {
        random: () => 999,
      }),
    ).toBe(true);
    // repeatTurn=3 はトーナメントでは無視され1ターンのみ進む
    expect(hako.islandTurn).toBe(11);
    expect(hako.islandLastTime).toBe(50_000 + 8 * 3600 * 1000);
    expect(hako.community.tournament.turnCount).toBe(1);

    // turnCount=1 は @HtmTime3[1] = 0時間 -> 即座に進行し加算も 0
    const afterBattle0 = hako.islandLastTime;
    expect(
      checkAndAdvanceTurn(hako, afterBattle0, {
        random: () => 999,
      }),
    ).toBe(true);
    expect(hako.islandTurn).toBe(12);
    expect(hako.islandLastTime).toBe(afterBattle0);
    expect(hako.community.tournament.turnCount).toBe(2);

    // debugAdvanceTurn でも repeatTurn=3 は無視され1ターンのみ進む
    settings.debug = 1;
    expect(debugAdvanceTurn(hako, { random: () => 999 })).toBe(true);
    expect(hako.islandTurn).toBe(13);
    expect(hako.community.tournament.turnCount).toBe(3);
  });

  it("halves disaster rates exactly once (not 1/4) during disHangen even 100-turn periods", async () => {
    applyRuleset("qhako", {
      disHangen: 1,
      disEarthquake: 100,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      disMonster: 0,
      disFalldown: 0,
    });
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "SingleHalfIsl",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    if (!isl) return;

    const resetMap = () => {
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: lands.Plains, value: 0 };
        }
      }
      isl.lands[5][5] = { kind: lands.Town, value: 100 };
      isl.weather = 1124;
      isl.money = 5000;
      isl.food = 5000;
      isl.disasterCount = 0;
    };

    // turn=10 (偶数100T期): disEarthquake 100 -> 50 (二重半減の 25 ではない)
    // random(1000) = 40 は 40 < 50 で地震発火するはず（旧バグの 1/4=25 だと不発だった）
    resetMap();
    hako.islandTurn = 9; // turnMain で 10 になる
    turnMain(hako, {
      random: (n) => (n === 1000 ? 40 : n - 1),
    });
    expect(isl.disasterCount).toBeGreaterThanOrEqual(1);
    expect(settings.disEarthquake).toBe(100);

    // turn=11 (偶数100T期): random(1000) = 60 は 60 < 50 が偽なので不発
    resetMap();
    hako.islandTurn = 10; // turnMain で 11 になる
    turnMain(hako, {
      random: (n) => (n === 1000 ? 60 : n - 1),
    });
    expect(isl.disasterCount).toBe(0);

    // turn=110 (奇数100T期): 半減対象外なので disEarthquake=100 のまま random(1000)=60 で発火
    resetMap();
    hako.islandTurn = 109; // turnMain で 110 になる
    turnMain(hako, {
      random: (n) => (n === 1000 ? 60 : n - 1),
    });
    expect(isl.disasterCount).toBeGreaterThanOrEqual(1);
  });

  it("halves disPirate (20 -> 10) during disHangen even 100-turn periods", async () => {
    applyRuleset("qhako", {
      disHangen: 1,
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      disMonster: 0,
      disFalldown: 0,
    });
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "PirateHangenIsl",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    if (!isl) return;

    const resetSeaIsland = () => {
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          const isBorder =
            x === 0 ||
            y === 0 ||
            x === settings.islandSize - 1 ||
            y === settings.islandSize - 1;
          isl.lands[x][y] = isBorder
            ? { kind: lands.Sea, value: 0 }
            : { kind: lands.Plains, value: 0 };
        }
      }
      isl.lands[5][5] = { kind: lands.Town, value: 100 };
      isl.weather = 1124;
      isl.money = 5000;
      isl.food = 5000;
    };

    const countPirates = () => {
      let c = 0;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          if (isl.lands[x][y].kind === lands.Pirate) c++;
        }
      }
      return c;
    };

    // turn=10 (偶数100T期, disHangen=1): disPirate=20 -> 10 なので random(1000)=15 は不発
    // ※ random(100)=99 で良性イベント(翼竜予約)の暴発を抑止
    resetSeaIsland();
    hako.islandTurn = 9;
    turnMain(hako, {
      random: (n) => (n === 1000 ? 15 : n === 100 ? 99 : 0),
    });
    expect(countPirates()).toBe(0);

    // turn=11 (偶数100T期, disHangen=1): random(1000)=9 (< 10) なら出現する
    resetSeaIsland();
    hako.islandTurn = 10;
    turnMain(hako, {
      random: (n) => (n === 1000 ? 9 : n === 100 ? 99 : 0),
    });
    expect(countPirates()).toBeGreaterThanOrEqual(1);

    // turn=110 (奇数100T期, disHangen=1): 半減なし disPirate=20 なので random(1000)=15 で出現する
    resetSeaIsland();
    hako.islandTurn = 109;
    turnMain(hako, {
      random: (n) => (n === 1000 ? 15 : n === 100 ? 99 : 0),
    });
    expect(countPirates()).toBeGreaterThanOrEqual(1);
  });

  it("consumes monsEnsei, monstersend..monstersend3, and teruteruReserve in Perl order without infinite loop and spawns monstersend3 on submarine cities", async () => {
    applyRuleset("qhako", {
      disEarthquake: 0,
      disTsunami: 0,
      disMonster: 0,
      disFalldown: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      giveupTurn: 999,
      attackRestrictTurn: 0,
    });
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "SendMonIsl",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    if (!isl) return;

    // 盤面を初期化し、陸の町6マスと海底都市2種(Sea+kind2=Town, Oil lv>=35)を配置
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: lands.Sea, value: 0 };
      }
    }
    for (let x = 1; x <= 6; x++) {
      isl.lands[x][1] = { kind: lands.Town, value: 50 };
    }
    isl.lands[2][5] = {
      kind: lands.Sea,
      value: 0,
      kind2: lands.Town,
      value2: 40,
    };
    isl.lands[3][5] = { kind: lands.Oil, value: 50 };
    isl.pop = 300;
    isl.area = 6;

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    const memo = createIslandMemo();
    memo.monsEnsei = 7;
    memo.monstersend = 1;
    memo.monstersend1 = 1;
    memo.monstersend2 = 2;
    memo.monstersend3 = 2;

    setWeatherTurnFlags(isl, {
      prevToday: 1,
      prevWhp: 1,
      floodTriggered: false,
      droughtTriggered: false,
      rainForestGrowth: false,
      teruteruReserve: 1,
    });

    const appearLogs: Array<{
      monsterKind: number;
      point: [number, number];
      landKind: number;
      landValue: number;
    }> = [];
    const ctx: TurnContext = {
      turn: 30,
      logData: hako.logData,
      islandMemo: { [isl.id]: memo },
      getIsland: (id: number) => getIsland(hako, id),
      random: (n: number) => (n > 0 ? n - 1 : 0),
      logEvent: (ev) => {
        if (ev.kind === "disaster.monsterAppear") {
          appearLogs.push({
            monsterKind: ev.monsterKind,
            point: ev.point,
            landKind: ev.landKind,
            landValue: ev.landValue,
          });
        }
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };

    processIslandDisastersAndPrizes(ctx, isl, rpx, rpy);

    // すべて消費され無限ループしない
    expect(memo.monsEnsei).toBe(0);
    expect(memo.monstersend).toBe(0);
    expect(memo.monstersend1).toBe(0);
    expect(memo.monstersend2).toBe(0);
    expect(memo.monstersend3).toBe(0);

    // Perl 順序通りに出現: monsEnsei(7) -> send(0) -> send1(11) -> send2(22)x2 -> send3(25)x2 -> teruteru(28)
    expect(appearLogs.map((l) => l.monsterKind)).toEqual([
      7, 0, 11, 22, 22, 25, 25, 28,
    ]);

    // 海底メカいのら(25)は Sea+kind2=Town と Oil(lv>=35) の両方に出現し、ログは海底都市 (Oil, lv>=35)
    const subLogs = appearLogs.filter((l) => l.monsterKind === 25);
    expect(subLogs).toHaveLength(2);
    expect(subLogs[0]).toMatchObject({
      point: [2, 5],
      landKind: lands.Oil,
      landValue: 40,
    });
    expect(subLogs[1]).toMatchObject({
      point: [3, 5],
      landKind: lands.Oil,
      landValue: 50,
    });
    expect(isl.lands[2][5].kind).toBe(lands.Monster);
    expect(monsterSpec(isl.lands[2][5].value).kind).toBe(25);
    expect(isl.lands[3][5].kind).toBe(lands.Monster);
    expect(monsterSpec(isl.lands[3][5].value).kind).toBe(25);
  });

  it("does not hang on turnMain when Trump joker increments monstersend2 and spawns Gluttoness (kind=22)", async () => {
    applyRuleset("qhako", {
      disEarthquake: 0,
      disTsunami: 0,
      disMonster: 0,
      disFalldown: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      giveupTurn: 999,
      attackRestrictTurn: 0,
      unProtectionTurns: 0,
    });
    const hako = new Hakojima();
    const rA = await createNewIsland(hako, {
      name: "JokerA",
      password: "pw",
      password2: "pw",
    });
    const rB = await createNewIsland(hako, {
      name: "JokerB",
      password: "pw",
      password2: "pw",
    });
    if (!rA.ok || !rB.ok) throw new Error("create island failed");
    const islA = getIsland(hako, rA.id);
    const islB = getIsland(hako, rB.id);
    if (!islA || !islB) throw new Error("missing island");

    islA.money = 50000;
    islA.food = 50000;
    islA.turnsu = 100;
    islA.evil = 100;
    islB.turnsu = 100;
    islB.evil = 100;
    islA.lands[2][2] = { kind: lands.Base, value: 200 };
    islA.lands[4][4] = { kind: lands.Town, value: 100 };
    islB.lands[6][6] = { kind: lands.Trump, value: 0 };

    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: rB.id,
      x: 6,
      y: 6,
      arg: 1,
    };

    // random(14) === 13 -> tNumber = 14 (ジョーカー) -> monstersend2++
    turnMain(hako, {
      random: (n) => (n === 14 ? 13 : n === 7 ? 0 : Math.max(0, n - 1)),
    });

    const spawnedGluttoness = islA.lands
      .flat()
      .some(
        (c) => c.kind === lands.Monster && monsterSpec(c.value).kind === 22,
      );
    expect(spawnedGluttoness).toBe(true);
  });
});

describe("qhako 5.54 parity (Wave 5: flood food timing, oil/fishship no pre-clamp, pre-cap secret delta, 2-slot opinions)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("applies flood 10% food loss immediately in advanceWeather without double deduction in qhakoEvents", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "FloodIsl",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    if (!isl) return;

    // 大雨(5) + whp=9 -> advanceWeather で whp > 9 となり洪水確定、即座に食料10%減 (1000 -> 900)
    isl.food = 1000;
    isl.weather = 5559;
    isl.forest = 0;
    isl.area = 50;
    isl.disasterCount = 0;
    advanceWeather(isl, (n) => Math.max(0, n - 1));

    expect(isl.food).toBe(900);
    const flags = getWeatherTurnFlags(isl);
    expect(flags?.floodTriggered).toBe(true);
    expect(flags?.floodFoodLoss).toBe(100);

    // processQhakoDisastersAndEvents では二重に10%減されないこと
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }
    hako.logData.beginTurn();
    processQhakoDisastersAndEvents(
      {
        turn: 10,
        logData: hako.logData,
        islandMemo: {
          [isl.id]: createIslandMemo(),
        },
        getIsland: (id) => getIsland(hako, id),
        random: (n) => Math.max(0, n - 1),
        logEvent: () => {},
        pushHistoryEvent: () => {},
        logPrize: () => {},
        enqueueDelayedCommand: () => {},
      },
      isl,
      rpx,
      rpy,
    );
    hako.logData.flushTurn();

    expect(isl.food).toBe(900);
    expect(isl.disasterCount).toBeGreaterThanOrEqual(1);
  });

  it("does not pre-clamp oilfield oil production or fishship food income so overflow converts to money at turn end", async () => {
    applyRuleset("qhako", { oilRatio: 0, oilMoney: 400 });
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "OverflowIsl",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    if (!isl) return;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: lands.Plains, value: 0 };
      }
    }
    isl.lands[2][2] = { kind: lands.Oil, value: 0 }; // 海底油田
    isl.lands[0][0] = {
      kind: lands.FishSShip,
      value: encodeShipValue(2, 3, isl.id),
      kind2: lands.Sea,
      value2: 0,
    };
    isl.oil = settings.maxOil;
    isl.food = settings.maxFood;
    isl.money = 1000;
    isl.orderFlags = 0; // 原油産出モード

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }
    const ctx: TurnContext = {
      turn: 10,
      logData: hako.logData,
      islandMemo: {
        [isl.id]: createIslandMemo(),
      },
      getIsland: (id: number) => getIsland(hako, id),
      random: (n: number) => Math.max(0, n - 1),
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };

    processEachHex(ctx, isl, rpx, rpy);
    // 海底油田は事前上限クランプされず maxOil + 400 になっていること
    expect(isl.oil).toBe(settings.maxOil + 400);

    processQhakoShips(ctx, isl, rpx, rpy);
    // 漁船(FishSShip)も事前上限クランプされず maxFood + 30 になっていること
    expect(isl.food).toBeGreaterThan(settings.maxFood);
  });

  it("computes secret balance deltas ($mo, $fo) before capping/conversion and evaluates 2-slot opinions ($iken, $iken2)", async () => {
    applyRuleset("qhako", {
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      disMonster: 0,
      disFalldown: 0,
    });
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "OpinionIsl",
      password: "pw",
      password2: "pw",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const isl = getIsland(hako, res.id);
    if (!isl) return;

    // 1. evaluateIslandOpinions の2枠判定テスト
    isl.area = 95; // > disFallBorder(90) -> areaOver
    expect(
      evaluateIslandOpinions(isl, {
        forestRate: 2,
        seaRate: 10,
        towerD: 0,
        kaiteiPop: false,
        random: () => 0,
      }),
    ).toEqual(["lowForest", "areaOver"]);

    isl.area = 50;
    expect(
      evaluateIslandOpinions(isl, {
        forestRate: 3,
        seaRate: 10,
        towerD: 1050,
        kaiteiPop: false,
        random: (n) => (n === 5 ? 1 : 0),
      }),
    ).toEqual(["lowForestProtest", "commerceOver"]);

    expect(
      evaluateIslandOpinions(isl, {
        forestRate: 10,
        seaRate: 60,
        towerD: 0,
        kaiteiPop: true,
        random: () => 1,
      }),
    ).toEqual(["highSea", "seaPopOver"]);

    expect(
      evaluateIslandOpinions(isl, {
        forestRate: 10,
        seaRate: 10,
        towerD: 1000,
        kaiteiPop: false,
        random: () => 1,
      }),
    ).toEqual(["commerceUnder"]);

    // 2. disasters.ts -> qhakoEvents.ts 経由で上限カット前の $mo/$fo が機密ログに出力され、その後上限カットされること
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: lands.Sea, value: 0 };
      }
    }
    // 海底系 > 50% かつ 海底人口過剰で2枠同時発火
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: lands.Oil, value: 0 };
      }
    }
    isl.lands[0][0] = { kind: lands.Town, value: 50 };
    isl.lands[0][1] = { kind: lands.Forest, value: 10 };
    isl.lands[1][1] = {
      kind: lands.Sea,
      value: 0,
      kind2: lands.Town,
      value2: 100,
    };
    recordTurnStartBalance(isl, 99000, settings.maxFood, false);
    isl.money = settings.maxMoney + 500;
    isl.food = settings.maxFood + 400;

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }
    const loggedOpinions: string[] = [];
    hako.logData.beginTurn();
    const memo = createIslandMemo();
    memo.oldPop = 150;
    const ctx: TurnContext = {
      turn: 15,
      logData: hako.logData,
      islandMemo: {
        [isl.id]: memo,
      },
      getIsland: (id: number) => getIsland(hako, id),
      random: (n: number) => (n > 1 ? n - 1 : 0),
      logEvent: (ev) => {
        if (ev.kind === "qhako.opinion") {
          loggedOpinions.push(ev.opinionKey);
        }
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };

    processIslandDisastersAndPrizes(ctx, isl, rpx, rpy);
    // qhakoMode では disasters.ts 時点で上限カットされていないこと
    expect(isl.food).toBe(settings.maxFood + 400);
    expect(isl.money).toBe(settings.maxMoney + 500);

    processQhakoDisastersAndEvents(ctx, isl, rpx, rpy);
    hako.logData.flushTurn();

    // 機密ログには上限カット前の増減 (+1499億, +400トン) が出力される
    const secretLogs = hako.logData
      .getIslandLogs(isl.id, true, 0)
      .filter((l) => l.secret);
    const expectedMoneyDelta = settings.maxMoney + 500 - 99000;
    expect(
      secretLogs.some(
        (l) =>
          l.log.includes(`資金+${expectedMoneyDelta}`) &&
          l.log.includes("食糧+400"),
      ),
    ).toBe(true);
    // 処理後は上限クランプ済み
    expect(isl.food).toBe(settings.maxFood);
    expect(isl.money).toBe(settings.maxMoney);
    // 2枠の意見 ($iken=highSea, $iken2=seaPopOver) が両方出力される
    expect(loggedOpinions).toContain("highSea");
    expect(loggedOpinions).toContain("seaPopOver");
  });

  it("integrates slumification, pollution chain, port closure, and onsen income into single growth.ts hex loop without double execution", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "SingleHexLoop",
      password: "pw",
      password2: "pw",
    });
    if (!res.ok) throw new Error("create island failed");
    const isl = getIsland(hako, res.id);
    if (!isl) throw new Error("missing island");

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: lands.Plains, value: 0 };
      }
    }
    // 走査順 (0,0)=温泉 -> (1,0)=消防署 -> (2,0)=スラム化対象町 -> (3,0)=内陸港
    isl.lands[0][0] = { kind: lands.Waste, value: 20 }; // 温泉: 20 * 1 = +20億
    isl.lands[1][0] = { kind: lands.Fire, value: 0 }; // 消防署: 維持費3億（温泉収入が即座に使われて生存）
    isl.lands[2][0] = { kind: lands.Town, value: 50 }; // スラム化対象町（同ターン成長スキップ）
    isl.lands[5][5] = { kind: lands.Port, value: 0 }; // 内陸港（周囲海なし -> 閉鎖）
    isl.money = 0;
    isl.food = 10000;
    isl.pop = 5000;
    isl.farm = 0;
    isl.police = 1; // 犯罪多発ログを抑止しつつ失業率でスラム化を検証

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let y = 0; y < settings.islandSize; y++) {
      for (let x = 0; x < settings.islandSize; x++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    let onsenIncomeCount = 0;
    const ctx: TurnContext = {
      turn: 30,
      logData: hako.logData,
      islandMemo: { [isl.id]: createIslandMemo() },
      getIsland: (id) => getIsland(hako, id),
      random: (n) => {
        if (n === 100) return 99; // 良性イベント不発
        if (n === 1000) return 999; // 公害・火災・噴火回避
        if (n === 10) return 9; // 温泉枯渇回避
        return 0; // スラム化発火・港閉鎖発火・温泉収入最小(1倍)
      },
      logEvent: (ev) => {
        if (ev.kind === "growth.oilIncome") {
          onsenIncomeCount++;
        }
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };

    processEachHex(ctx, isl, rpx, rpy);

    // 温泉収入(+20)が同ループ内で消防署維持費(-3)に即座に使われ、消防署が生存する
    expect(isl.lands[1][0].kind).toBe(lands.Fire);
    expect(isl.money).toBe(17);
    // スラム化した町は同ターン成長をスキップし value=50 のまま Slum 化
    expect(isl.lands[2][0]).toEqual({ kind: lands.Slum, value: 50 });
    // 内陸港は growth.ts 内で閉鎖
    expect(isl.lands[5][5].kind).toBe(lands.Waste);
    expect(onsenIncomeCount).toBe(1);

    // 続く processQhakoDisastersAndEvents で温泉収入が二重実行されないこと
    processQhakoDisastersAndEvents(ctx, isl, rpx, rpy);
    expect(onsenIncomeCount).toBe(1);
    expect(isl.money).toBe(17);
  });

  it("routes applyAdminPunish meteo(7) and eruption(8) through standard disaster logic and filters hakojsExt commands from standard qhako list", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "PunishStd",
      password: "pw",
      password2: "pw",
    });
    if (!res.ok) throw new Error("create island failed");
    const isl = getIsland(hako, res.id);
    if (!isl) throw new Error("missing island");

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: lands.Sea, value: 0 };
      }
    }
    // 1) 隕石(Perl ID=7): 隣接 S防衛施設(lv=2)で迎撃され、対象マス(5,5)が破壊されない
    isl.lands[5][5] = { kind: lands.Town, value: 80 };
    isl.lands[5][4] = { kind: lands.Defence, value: 2 };
    applyAdminPunish(hako, isl, 7, 5, 5);
    expect(isl.lands[5][5].kind).toBe(lands.Town);

    // 2) 噴火(Perl ID=8): 隣接1hexに学校(School)があれば中心のみ山化し周囲の町は守られる
    isl.lands[10][10] = { kind: lands.Plains, value: 0 };
    isl.lands[10][9] = { kind: lands.School, value: 0 };
    isl.lands[10][11] = { kind: lands.Town, value: 60 };
    applyAdminPunish(hako, isl, 8, 10, 10);
    expect(isl.lands[10][10].kind).toBe(lands.Mountain);
    expect(isl.lands[10][11].kind).toBe(lands.Town);

    // 3) Perl 非存在の独自6コマンドは getStandardQhakoCommands および isExecutableCommand から除外される
    const stdCommands = getStandardQhakoCommands();
    for (const key of [
      "rocket",
      "seisei",
      "spaceCity",
      "spaceTransport",
      "satControl",
      "surrender",
    ] as const) {
      const def = coms.coms[key];
      expect(isHakojsExtensionCommand(def.id)).toBe(true);
      expect(stdCommands[key]).toBeUndefined();
      expect(coms.comFromId(def.id)).toBeDefined();
      expect(coms.isExecutableCommand(def.id)).toBe(false);
    }
    expect(stdCommands.prepare).toBeDefined();
    expect(stdCommands.scity).toBeDefined();
  });

  it("sets initial HP to 1 (Perl $HshipHP[6]=1) when a shipwrecked fishing boat becomes a GhostShip in a typhoon", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "TyphoonGhost",
      password: "pw",
      password2: "pw",
    });
    if (!res.ok) throw new Error("create island failed");
    const isl = getIsland(hako, res.id);
    if (!isl) throw new Error("missing island");

    const size = settings.islandSize;
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        isl.lands[x][y] = { kind: lands.Sea, value: 0 };
        rpx.push(x);
        rpy.push(y);
      }
    }
    // 小型・中型漁船を配置（下層地形 kind2/value2 も保持されることを確認）
    isl.lands[2][2] = {
      kind: lands.FishSShip,
      value: encodeShipValue(0, 1, isl.id),
      kind2: lands.Sea,
      value2: 1,
    };
    isl.lands[4][4] = {
      kind: lands.FishMShip,
      value: encodeShipValue(0, 2, isl.id),
      kind2: lands.Sea,
      value2: 0,
    };

    const ctx: TurnContext = {
      turn: 5, // 5月（冬季以外）
      logData: hako.logData,
      islandMemo: { [isl.id]: createIslandMemo() },
      getIsland: (id) => getIsland(hako, id),
      random: () => 0, // random(10)===0(難破) & random(20)===0(幽霊船化)
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };

    processIslandDisastersAndPrizes(
      ctx,
      isl,
      rpx,
      rpy,
      { kind: 5, x: 0, y: 0 },
      true,
    );

    expect(isl.lands[2][2].kind).toBe(lands.GhostShip);
    expect(isl.lands[2][2].value).toBe(encodeShipValue(0, 1, 0));
    expect(shipSpec(isl.lands[2][2].value).hp).toBe(1);
    expect(isl.lands[2][2].kind2).toBe(lands.Sea);
    expect(isl.lands[2][2].value2).toBe(1);

    expect(isl.lands[4][4].kind).toBe(lands.GhostShip);
    expect(isl.lands[4][4].value).toBe(encodeShipValue(0, 1, 0));
    expect(shipSpec(isl.lands[4][4].value).hp).toBe(1);
    expect(isl.lands[4][4].kind2).toBe(lands.Sea);
    expect(isl.lands[4][4].value2).toBe(0);
  });

  it("triggers hot-spring adjacent mountain re-eruption (AEruption) with halving, bypasses School suppression, logs re-eruption, and clears flag", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "OnsenVolcano",
      password: "pw",
      password2: "pw",
    });
    if (!res.ok) throw new Error("create island failed");
    const isl = getIsland(hako, res.id);
    if (!isl) throw new Error("missing island");

    const size = settings.islandSize;
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        isl.lands[x][y] = { kind: lands.Sea, value: 0 };
        rpx.push(x);
        rpy.push(y);
      }
    }

    // (6,6) に採掘場付き山、周囲1hexに温泉(lv=10)、学校、町を配置
    // (2,2) には採掘場なしの山と温泉を配置（再噴火対象外）
    isl.lands[6][6] = { kind: lands.Mountain, value: 5 };
    isl.lands[6][5] = { kind: lands.Waste, value: 10 }; // 隣接温泉1個
    isl.lands[6][7] = { kind: lands.School, value: 0 }; // 隣接学校（再噴火では抑止されない）
    isl.lands[5][6] = { kind: lands.Town, value: 80 }; // 隣接町（再噴火で壊滅）
    isl.lands[2][2] = { kind: lands.Mountain, value: 0 };
    isl.lands[2][1] = { kind: lands.Waste, value: 10 };

    type ExtIsland = typeof isl & {
      AEruption?: number;
      AEruptionX?: number;
      AEruptionY?: number;
    };

    // 1) 災害半減期(disHangen=1, turn=10): 確率は 1 * 2 / 1000 -> random(1000)=2 では不発
    settings.disHangen = 1;
    const ctxHalfMiss: TurnContext = {
      turn: 10,
      logData: hako.logData,
      islandMemo: { [isl.id]: createIslandMemo() },
      getIsland: (id) => getIsland(hako, id),
      random: (n) => (n === 1000 ? 2 : n - 1),
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    processEachHex(ctxHalfMiss, isl, rpx, rpy);
    expect((isl as ExtIsland).AEruption ?? 0).toBe(0);

    // 2) 災害半減期で random(1000)=1 (< 2) なら AEruption=1, (6,6) が設定される
    // (温泉が枯渇しないように再セット)
    isl.lands[6][5] = { kind: lands.Waste, value: 20 };
    const ctxHalfHit: TurnContext = {
      turn: 10,
      logData: hako.logData,
      islandMemo: { [isl.id]: createIslandMemo() },
      getIsland: (id) => getIsland(hako, id),
      random: (n) => (n === 1000 ? 1 : n - 1),
      logEvent: () => {},
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    processEachHex(ctxHalfHit, isl, rpx, rpy);
    expect((isl as ExtIsland).AEruption).toBe(1);
    expect((isl as ExtIsland).AEruptionX).toBe(6);
    expect((isl as ExtIsland).AEruptionY).toBe(6);

    // 3) 噴火判定: 通常噴火確率を外す乱数(999)でも確定再噴火し、学校抑止をスキップして周囲に被害を与える
    const events: LogEvent[] = [];
    const ctxDis: TurnContext = {
      turn: 10,
      logData: hako.logData,
      islandMemo: { [isl.id]: createIslandMemo() },
      getIsland: (id) => getIsland(hako, id),
      random: (n) => n - 1, // 通常災害は一切引かない
      logEvent: (ev) => {
        events.push(ev);
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    processIslandDisastersAndPrizes(ctxDis, isl, rpx, rpy);

    // 中心は採掘場が吹き飛び山(lv=0)、隣接町と学校も荒地化
    expect(isl.lands[6][6]).toEqual({ kind: lands.Mountain, value: 0 });
    expect(isl.lands[5][6]).toEqual({ kind: lands.Waste, value: 0 });
    expect(isl.lands[6][7]).toEqual({ kind: lands.Waste, value: 0 });
    // 処理終了時に AEruption フラグがクリアされている
    expect((isl as ExtIsland).AEruption).toBe(0);

    // 再噴火ログの検証 (ja / en)
    const erupEv = events.find((e) => e.kind === "disaster.eruptionStart");
    expect(erupEv).toBeDefined();
    if (erupEv && erupEv.kind === "disaster.eruptionStart") {
      expect(erupEv.reEruption).toBe(true);
      expect(erupEv.point).toEqual([6, 6]);
      const jaText = formatLogText(JSON.stringify(erupEv), getLocale("ja"));
      const enText = formatLogText(JSON.stringify(erupEv), getLocale("en"));
      expect(jaText).toContain("火山が再噴火");
      expect(enText).toContain("volcano re-erupted");
    }

    // 4) turnMain 開始時に残留 AEruption フラグがリセットされる
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        isl.lands[x][y] = { kind: lands.Sea, value: 0 };
      }
    }
    isl.lands[3][3] = { kind: lands.Town, value: 50 };
    (isl as ExtIsland).AEruption = 1;
    (isl as ExtIsland).AEruptionX = 3;
    (isl as ExtIsland).AEruptionY = 3;
    turnMain(hako, { random: (n) => n - 1 });
    expect((isl as ExtIsland).AEruption).toBe(0);
    expect(isl.lands[3][3].kind).toBe(lands.Town);
  });

  it("tallies winP (including self-id) and loseP (excluding self-id) and clears cell.nation on turnPrizeUnit turns only", async () => {
    applyRuleset("qhako", {
      turnPrizeUnit: 100,
      possessThreshold: 0,
      disEarthquake: 0,
      disTsunami: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disFire: 0,
      disMonster: 0,
      disFalldown: 0,
      giveupTurn: 999,
    });
    const hako = new Hakojima();
    const resA = await createNewIsland(hako, {
      name: "OccupyA",
      password: "pw",
      password2: "pw",
    });
    const resB = await createNewIsland(hako, {
      name: "OccupyB",
      password: "pw",
      password2: "pw",
    });
    expect(resA.ok && resB.ok).toBe(true);
    if (!resA.ok || !resB.ok) return;

    const islA = getIsland(hako, resA.id);
    const islB = getIsland(hako, resB.id);
    if (!islA || !islB) throw new Error("missing islands");

    // 死滅防止用に町と農場を確保
    islA.lands[2][2] = { kind: lands.Town, value: 100 };
    islA.lands[2][3] = { kind: lands.Farm, value: 50 };
    islB.lands[2][2] = { kind: lands.Town, value: 100 };
    islB.lands[2][3] = { kind: lands.Farm, value: 50 };
    islA.food = 50000;
    islB.food = 50000;

    // 1) 非ターン杯ターン (98 -> 99): nation はクリアされず winP/loseP も変動しない
    hako.islandTurn = 98;
    islB.lands[0][0].nation = islA.id;
    islB.lands[0][1].nation = islA.id;
    islB.lands[0][2].nation = islB.id; // 自島ID
    turnMain(hako, { random: (n) => n - 1 });
    expect(hako.islandTurn).toBe(99);
    expect(islA.winP).toBe(0);
    expect(islB.loseP).toBe(0);
    expect(islB.lands[0][0].nation).toBe(islA.id);
    expect(islB.lands[0][1].nation).toBe(islA.id);
    expect(islB.lands[0][2].nation).toBe(islB.id);

    // 2) ターン杯ターン (99 -> 100): 他島占有2マスが islA.winP / islB.loseP に加算、自島ID1マスは islB.winP のみ加算、全占有マスの nation が 0 にクリアされる
    turnMain(hako, { random: (n) => n - 1 });
    expect(hako.islandTurn).toBe(100);
    expect(islA.winP).toBe(2);
    expect(islB.loseP).toBe(2);
    expect(islB.winP).toBe(1);
    expect(islA.loseP).toBe(0);
    expect(islB.lands[0][0].nation).toBe(0);
    expect(islB.lands[0][1].nation).toBe(0);
    expect(islB.lands[0][2].nation).toBe(0);

    // 3) 次回ターン杯ターン (199 -> 200): 既存の winP/loseP に累積加算される
    hako.islandTurn = 199;
    islB.lands[1][0].nation = islA.id;
    islA.lands[1][0].nation = islB.id;
    turnMain(hako, { random: (n) => n - 1 });
    expect(hako.islandTurn).toBe(200);
    expect(islA.winP).toBe(3);
    expect(islB.loseP).toBe(3);
    expect(islB.winP).toBe(2);
    expect(islA.loseP).toBe(1);
    expect(islB.lands[1][0].nation).toBe(0);
    expect(islA.lands[1][0].nation).toBe(0);
  });

  it("runs Battle Field (id > 90) dedicated doEachHex growth, monster spawn, and weather update (Perl hako-turn.cgi:4643-4703, w3_01)", () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const bfRes = createBattleField(hako, "BF-Hex", { preset: 1 });
    expect(bfRes.ok).toBe(true);
    if (!bfRes.ok) return;
    const bf = getIsland(hako, bfRes.id);
    expect(bf).toBeDefined();
    if (!bf) return;

    const size = settings.islandSize;
    const clearSea = () => {
      for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
          bf.lands[x][y] = { kind: lands.Sea, value: 0 };
        }
      }
    };
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    // 1) BF 天候更新: wkind3*1000 + wkind2*100 + wkind*10 + random(10)、洪水/日照り・森潤いは発生しない
    bf.weather = 2345; // dayAfter=2, tomorrow=3, today=4, whp=5
    bf.weatherHistory = [];
    advanceWeather(bf, (n) => (n === 10 ? 7 : n === 12 ? 0 : 1));
    // random(10)=7 (>0, >=3) -> nextToday=3, nextTomorrow=2; random(12)=0 -> nextDayAfter=1; bfWhp=7
    expect(bf.weather).toBe(1237);
    expect(parseWeather(bf.weather)).toEqual({
      dayAfter: 1,
      tomorrow: 2,
      today: 3,
      whp: 7,
    });
    // Perl hako-turn.cgi:4628-4637: 履歴には遷移前の today (4) を記録
    expect(bf.weatherHistory[0]).toBe(4);
    const wFlags = getWeatherTurnFlags(bf);
    expect(wFlags?.floodTriggered).toBe(false);
    expect(wFlags?.droughtTriggered).toBe(false);
    expect(wFlags?.rainForestGrowth).toBe(false);

    // 2) BF 専用 doEachHex: Town急速成長(+random(20), 上限200)、Slum->Town、Plains->Town(1)、Waste->Plains(0)、通常島火災・食料不足減衰は発生しない
    clearSea();
    bf.food = -1000; // 通常島なら食料不足で人口減少するが BF では急速成長
    bf.lands[1][1] = { kind: lands.Town, value: 190 };
    bf.lands[1][2] = { kind: lands.Slum, value: 40 };
    bf.lands[1][3] = { kind: lands.Plains, value: 0 };
    bf.lands[1][4] = { kind: lands.Waste, value: 1 };
    bf.lands[1][5] = { kind: lands.Forest, value: 10 }; // BFでは森成長しない

    const memo = createIslandMemo();
    const events: LogEvent[] = [];
    const makeCtx = (rnd: (n: number) => number): TurnContext => ({
      turn: 50,
      warMode: false,
      islandMemo: { [bf.id]: memo },
      getIsland: (id) => getIsland(hako, id),
      random: rnd,
      logEvent: (ev) => events.push(ev),
      logData: hako.logData,
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    });

    // random(500)=1 (非怪獣), random(20)=15 (190+15->200上限), random(2)=0 (Slum->Town, Waste->Plains), random(5)=0 (Plains->Town(1))
    processEachHex(
      makeCtx((n) => (n === 500 ? 1 : n === 20 ? 15 : 0)),
      bf,
      rpx,
      rpy,
    );
    expect(bf.lands[1][1]).toEqual({ kind: lands.Town, value: 200 });
    expect(bf.lands[1][2]).toEqual({ kind: lands.Town, value: 40 });
    expect(bf.lands[1][3]).toEqual({ kind: lands.Town, value: 1 });
    expect(bf.lands[1][4]).toEqual({ kind: lands.Plains, value: 0 });
    expect(bf.lands[1][5]).toEqual({ kind: lands.Forest, value: 10 });

    // 3) BF Town の monstersend / monstersend1..3 優先出現 と random(500)===0 の L3 怪獣出現
    clearSea();
    bf.lands[2][1] = { kind: lands.Town, value: 50 };
    bf.lands[2][2] = { kind: lands.Town, value: 50 };
    bf.lands[2][3] = { kind: lands.Town, value: 50 };
    memo.monstersend = 1;
    memo.monstersend1 = 1;
    processEachHex(
      makeCtx((n) => (n === 500 ? 0 : 0)),
      bf,
      rpx,
      rpy,
    );
    expect(bf.lands[2][1].kind).toBe(lands.Monster);
    expect(monsterSpec(bf.lands[2][1].value).kind).toBe(0); // メカいのら
    expect(bf.lands[2][2].kind).toBe(lands.Monster);
    expect(monsterSpec(bf.lands[2][2].value).kind).toBe(11); // メカジラ
    expect(bf.lands[2][3].kind).toBe(lands.Monster);
    expect([1, 2, 3, 4, 5, 6, 7]).toContain(
      monsterSpec(bf.lands[2][3].value).kind,
    ); // L3怪獣
    expect(memo.monstersend).toBe(0);
    expect(memo.monstersend1).toBe(0);

    // 4) turnMain 経由: 250T以降の100T周期で BF に究想いのらが1体のみ出現し、二重出現しない
    clearSea();
    bf.lands[1][1] = { kind: lands.Town, value: 100 };
    hako.islandTurn = 299;
    turnMain(hako, { random: (n) => (n === 500 ? 1 : 0) });
    let kinoraCenters = 0;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        if (bf.lands[x][y].kind === lands.KInora) {
          const pos = bf.lands[x][y].value % 10;
          if (pos === 0) kinoraCenters++;
        }
      }
    }
    expect(kinoraCenters).toBe(1);
  });

  it("forcibly resets Battle Field (id > 90) status fields every turn in turnMain (Perl hako-turn.cgi:5777-5810, w3_03)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const normRes = await createNewIsland(hako, {
      name: "NormalIsl",
      password: "p",
      password2: "p",
    });
    expect(normRes.ok).toBe(true);
    const bf1Res = createBattleField(hako, "BF-Reset-1", { preset: 1 });
    const bf2Res = createBattleField(hako, "BF-Reset-2", { preset: 2 });
    expect(bf1Res.ok && bf2Res.ok).toBe(true);
    if (!normRes.ok || !bf1Res.ok || !bf2Res.ok) return;

    const norm = getIsland(hako, normRes.id);
    const bf1 = getIsland(hako, bf1Res.id);
    const bf2 = getIsland(hako, bf2Res.id);
    expect(norm && bf1 && bf2).toBeTruthy();
    if (!norm || !bf1 || !bf2) return;

    // テスト前に BF 側の各集計・ステータスへ非ゼロ値を設定
    bf1.pop = 50000;
    bf1.evil = 0;
    bf1.turnsu = 12;
    bf1.zyuni = 1;
    bf1.rankPoint = 999;
    bf1.score = 12345;
    bf1.absent = 5;
    bf1.area = 80;
    bf1.forest = 10;
    bf1.farm = 20;
    bf1.port = 3;
    bf1.factory = 15;
    bf1.tower = 8;
    bf1.mountain = 6;
    bf1.sfarm = 4;
    bf1.seisei = 2;
    bf1.bank = 1;
    bf1.popspace = 300;
    bf1.spa = 500;

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    // BF1 は Perl hako-turn.cgi:5777-5810 に従い強制リセット
    expect(bf1.pop).toBe(-bf1.id);
    expect(bf1.evil).toBe(200);
    expect(bf1.turnsu).toBe(1000);
    expect(bf1.zyuni).toBe(0);
    expect(bf1.rankPoint).toBe(0);
    expect(bf1.score).toBe(0);
    expect(bf1.absent).toBe(0);
    expect(bf1.area).toBe(0);
    expect(bf1.forest).toBe(0);
    expect(bf1.farm).toBe(0);
    expect(bf1.port).toBe(0);
    expect(bf1.factory).toBe(0);
    expect(bf1.tower).toBe(0);
    expect(bf1.mountain).toBe(0);
    expect(bf1.sfarm).toBe(0);
    expect(bf1.seisei).toBe(0);
    expect(bf1.bank).toBe(0);
    expect(bf1.popspace).toBe(0);
    expect(bf1.spa).toBe(0);

    // BF2 も同様にリセットされ、通常島より下位にソートされ消滅しない
    expect(bf2.pop).toBe(-bf2.id);
    expect(bf2.zyuni).toBe(0);
    expect(hako.islands.map((i) => i.id)).toEqual([norm.id, bf1.id, bf2.id]);
    expect(norm.zyuni).toBe(1);
    expect(norm.pop).toBeGreaterThan(0);
  });

  it("resets island Pollution flag at the start of every turn so pollution does not persist across turns (Perl hako-turn.cgi:4770-4778)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "PollutionReset",
      password: "pw",
      password2: "pw",
    });
    if (!res.ok) throw new Error("create island failed");
    const isl = getIsland(hako, res.id);
    if (!isl) throw new Error("missing island");

    const size = settings.islandSize;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        isl.lands[x][y] = { kind: lands.Sea, value: 0 };
      }
    }
    // 人口 >= 3000 (30万人以上) を確保
    for (let i = 0; i < 20; i++) {
      isl.lands[i % size][Math.floor(i / size)] = {
        kind: lands.Town,
        value: 200,
      };
    }
    isl.money = 50000;
    isl.food = 50000;

    type ExtIsland = typeof isl & { Pollution?: number };
    // 1) 事前に残留している Pollution=1 がターン開始時にリセットされる
    (isl as ExtIsland).Pollution = 1;
    turnMain(hako, { random: (n) => n - 1 });
    expect((isl as ExtIsland).Pollution).toBe(0);

    // 2) 公害が発生した翌ターンに抽選外れなら Pollution=0 に戻る
    turnMain(hako, {
      random: (n) => (n === 1000 ? 0 : n - 1),
    });
    // 工場・町などで発生した可能性があるため、明示的に 1 を設定して次ターンを検証
    (isl as ExtIsland).Pollution = 1;
    turnMain(hako, { random: (n) => n - 1 });
    expect((isl as ExtIsland).Pollution).toBe(0);
  });
});
describe("qhako 5.54 parity (SSS active & Battle Field skip red tide and ship/event spawns)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("skips red tide and TreasureS/Pirate/GhostShip/WingDragon/IceFloe/CoupleRock spawns during SSS1, SSS2, and on Battle Field (Perl hako-turn.cgi:5760-6489)", async () => {
    applyRuleset("qhako");
    const size = settings.islandSize;
    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    const setupScenario = async (mode: "sss1" | "sss2" | "bf" | "normal") => {
      const hako = new Hakojima();
      const res = await createNewIsland(hako, {
        name: `Guard_${mode}`,
        password: "pw",
        password2: "pw",
      });
      if (!res.ok) throw new Error("create island failed");
      const isl = getIsland(hako, res.id);
      if (!isl) throw new Error("missing island");

      for (let x = 0; x < size; x++) {
        for (let y = 0; y < size; y++) {
          isl.lands[x][y] = { kind: lands.Sea, value: 0 };
        }
      }
      // 養殖場＋隣接工場（赤潮条件）
      isl.lands[5][5] = { kind: lands.Sea, value: 50 };
      isl.lands[5][6] = { kind: lands.Factory, value: 50 };
      isl.weather = 101; // 非冬季

      const ext = isl as QhakoShipIslandExt;
      ext.wingdragon = 1;
      ext.icefloe = 1;
      ext.couplerock = 1;
      ext.ghost = 1;
      ext.piratesend = 1;

      const turn = 20;
      if (mode === "sss1") {
        setSss1Active(isl, true, turn);
      } else if (mode === "sss2") {
        setSss2ActiveTurn(isl, turn);
      } else if (mode === "bf") {
        isl.isBattleField = true;
      }

      const events: Array<{ kind: string; eventKey?: string }> = [];
      const ctx: TurnContext = {
        turn,
        logData: hako.logData,
        islandMemo: { [isl.id]: createIslandMemo() },
        getIsland: (id) => getIsland(hako, id),
        random: () => 0,
        logEvent: (ev) => {
          events.push({
            kind: ev.kind,
            eventKey: "eventKey" in ev ? ev.eventKey : undefined,
          });
        },
        pushHistoryEvent: () => {},
        logPrize: () => {},
        enqueueDelayedCommand: () => {},
      };

      processQhakoDisastersAndEvents(ctx, isl, rpx, rpy);
      processQhakoShips(ctx, isl, rpx, rpy);
      return { isl, ext, events };
    };

    for (const mode of ["sss1", "sss2", "bf"] as const) {
      const { isl, ext, events } = await setupScenario(mode);
      // 赤潮が発生していないこと（養殖場 value=50 が残存）
      expect(isl.lands[5][5]).toEqual({ kind: lands.Sea, value: 50 });
      expect(events.some((e) => e.eventKey === "redTide")).toBe(false);
      // 宝船・海賊船・幽霊船・翼竜・流氷・夫婦岩の出現判定がスキップされ、キューも消費されないこと
      expect(events.some((e) => e.kind === "qhako.shipEvent")).toBe(false);
      expect(ext.wingdragon).toBe(1);
      expect(ext.icefloe).toBe(1);
      expect(ext.couplerock).toBe(1);
      expect(ext.ghost).toBe(1);
      expect(ext.piratesend).toBe(1);
    }

    // 通常島では赤潮・宝船・キュー内出現が正常に実行されること
    const normal = await setupScenario("normal");
    expect(normal.isl.lands[5][5]).toEqual({ kind: lands.Sea, value: 1 });
    expect(normal.events.some((e) => e.eventKey === "redTide")).toBe(true);
    expect(
      normal.events.filter(
        (e) => e.kind === "qhako.shipEvent" && e.eventKey === "appeared",
      ).length,
    ).toBeGreaterThanOrEqual(6);
    expect(normal.ext.wingdragon).toBe(0);
    expect(normal.ext.icefloe).toBe(0);
    expect(normal.ext.couplerock).toBe(0);
    expect(normal.ext.ghost).toBe(0);
    expect(normal.ext.piratesend).toBe(0);
  });
});

describe("turnMain end-of-turn phase ordering (Perl hako-turn.cgi:176-485, w2_02)", () => {
  async function mustCreateIsland(
    hako: Hakojima,
    name: string,
  ): Promise<number> {
    const res = await createNewIsland(hako, {
      name,
      password: "pass",
      password2: "pass",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) throw new Error(res.err);
    const created = getIsland(hako, res.id);
    if (created) created.absent = 0;
    return res.id;
  }

  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("evaluates department prizes before population sort so tie-breaks follow previous-turn rank order", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "DeptTieA");
    const idB = await mustCreateIsland(hako, "DeptTieB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    // 盤面をクリアして確定的な人口・農場を構成
    for (const isl of [islA, islB]) {
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: lands.Sea, value: 0 };
        }
      }
      isl.food = 50000;
      isl.money = 10000;
      isl.weather = 1111;
      // 農業王 (index 0) を完全同点に設定
      isl.lands[2][2] = { kind: lands.Farm, value: 50 };
    }
    // 前ターン順位: A (index 0) > B (index 1) だが、今ターン人口は B > A
    islA.lands[1][1] = { kind: lands.Town, value: 50 };
    islB.lands[1][1] = { kind: lands.Town, value: 200 };
    hako.islands = [islA, islB];
    hako.islandTurn = 19;

    const safeRand = (n: number) => (n > 0 ? n - 1 : 0);
    turnMain(hako, { random: safeRand });

    expect(hako.islandTurn).toBe(20);
    // 人口ソート後は B が 1 位
    expect(hako.islands[0]?.id).toBe(islB.id);
    // 部門賞は人口ソート前（前ターン順位順）でタイブレークされるため A が農業王を獲得
    expect(islA.vprizes[0]).toBe(1);
    expect(islB.vprizes[0]).toBe(0);
  });

  it("runs turn prize after population sort and before survival elimination, and records campShareHistory after elimination", async () => {
    applyRuleset("qhako", {
      gameMode: "survival",
      giveupTurn: 999,
      survivalStartTurn: 94,
      survivalInterval: 6,
      turnPrizeUnit: 100,
      allyFlg: 1, // 陣営の履歴は陣営機能が有効なときだけ残る (Perl hako-turn.cgi:480)
    });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SurvOrderA");
    const idB = await mustCreateIsland(hako, "SurvOrderB");
    const idC = await mustCreateIsland(hako, "SurvOrderC");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    const islC = getIsland(hako, idC);
    expect(islA && islB && islC).toBeTruthy();
    if (!islA || !islB || !islC) return;

    for (const isl of [islA, islB, islC]) {
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: lands.Sea, value: 0 };
        }
      }
      isl.food = 50000;
      isl.money = 10000;
      isl.weather = 1111;
      isl.lands[2][2] = { kind: lands.Farm, value: 50 };
    }
    // 陣営: A, B = 陣営1, C = 陣営2 (最下位でサバイバル削除対象)
    islA.ally = 1;
    islB.ally = 1;
    islC.ally = 2;
    // 前ターン順位は A, B, C だが今ターン人口は B > A > C
    islA.lands[1][1] = { kind: lands.Town, value: 100 };
    islB.lands[1][1] = { kind: lands.Town, value: 250 };
    islC.lands[1][1] = { kind: lands.Town, value: 20 };
    hako.islands = [islA, islB, islC];
    hako.islandTurn = 99;

    const safeRand = (n: number) => (n > 0 ? n - 1 : 0);
    turnMain(hako, { random: safeRand });

    expect(hako.islandTurn).toBe(100);
    // 人口ソート後の首位 B がターン杯を獲得
    expect(parsePrize(islB.prize).turns).toContain(100);
    expect(parsePrize(islA.prize).turns).not.toContain(100);
    // 最下位 C はサバイバル削除されている
    expect(hako.islands.some((isl) => isl.id === islC.id)).toBe(false);
    // 陣営統計履歴は削除後に記録されるため、削除された C の陣営2は含まれない
    const latestShare =
      hako.community.campShareHistory?.[
        hako.community.campShareHistory.length - 1
      ];
    expect(latestShare).toBeDefined();
    expect(latestShare?.turn).toBe(100);
    expect(latestShare?.shares[2]).toBeUndefined();
    expect(latestShare?.shares[1]).toBe(100);
  });

  it("controls monster spawning on Bigcity via settings.bigCityMFlg ($HbigCityMFlg)", async () => {
    const setupBigcityOnlyIsland = async (
      bigCityMFlg: number,
      name: string,
    ) => {
      applyRuleset("qhako", {
        bigCityMFlg,
        disEarthquake: 0,
        disTsunami: 0,
        disTyphoon: 0,
        disMeteo: 0,
        disHugeMeteo: 0,
        disEruption: 0,
        disAEruption: 0,
        disFire: 0,
        disMaizo: 0,
        disCrime: 0,
        disFalldown: 0,
        disMonsBorder1: 1,
        disMonster: 10000,
      });
      const hako = new Hakojima();
      const id = await mustCreateIsland(hako, name);
      const isl = getIsland(hako, id);
      if (!isl) throw new Error("missing island");
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: lands.Sea, value: 0 };
        }
      }
      // 陸地は大都市のみ配置し、怪獣出現判定を強制発生させる
      isl.lands[5][5] = { kind: lands.Bigcity, value: 0 };
      isl.food = 50000;
      isl.money = 10000;
      isl.weather = 1111;
      return { hako, isl };
    };

    // デフォルト値確認
    applyRuleset("qhako");
    expect(settings.bigCityMFlg).toBe(1);
    applyRuleset("classic");
    expect(settings.bigCityMFlg).toBe(1);

    // bigCityMFlg = 1 のとき大都市に怪獣が出現する
    const enabled = await setupBigcityOnlyIsland(1, "BigCityMonOn");
    turnMain(enabled.hako, { random: () => 0 });
    expect(enabled.isl.lands[5][5].kind).toBe(lands.Monster);

    // bigCityMFlg = 0 のとき大都市に怪獣が出現しない
    const disabled = await setupBigcityOnlyIsland(0, "BigCityMonOff");
    turnMain(disabled.hako, { random: () => 0 });
    expect(disabled.isl.lands[5][5].kind).toBe(lands.Bigcity);
  });
});

describe("qhako 5.54 parity (rainForestGrowth & island-wide pollution logs)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("emits rainForestGrowth as a secret log when rain/fog with whp<8 triggers forest nourishment (Perl hako-turn.cgi:4624-4627)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "RainForestLog",
      password: "pw",
      password2: "pw",
    });
    if (!res.ok) throw new Error("create island failed");
    const isl = getIsland(hako, res.id);
    if (!isl) throw new Error("missing island");

    const size = settings.islandSize;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        isl.lands[x][y] = { kind: lands.Sea, value: 0 };
      }
    }
    isl.lands[4][4] = { kind: lands.Forest, value: 10 };
    isl.lands[4][5] = { kind: lands.Plains, value: 0 };
    isl.lands[5][5] = { kind: lands.Town, value: 100 };
    isl.money = 50000;
    isl.food = 50000;
    // today=4(雨), whp=4 (<8)
    isl.weather = 1144;

    // random(4) -> 0 で rainForestGrowth 発動、他の災害抽選は回避
    turnMain(hako, {
      random: (n) => (n === 4 ? 0 : n === 2 ? 0 : Math.max(0, n - 1)),
    });

    const publicRainLogs = hako.logData
      .getIslandLogs(isl.id, false, 0)
      .map((entry) => parseLogEvent(entry.log))
      .filter(
        (ev): ev is Extract<LogEvent, { kind: "qhako.event" }> =>
          ev !== null &&
          ev.kind === "qhako.event" &&
          ev.eventKey === "rainForestGrowth",
      );
    expect(publicRainLogs.length).toBe(0);

    const rainLogs = hako.logData
      .getIslandLogs(isl.id, true, 0)
      .map((entry) => parseLogEvent(entry.log))
      .filter(
        (ev): ev is Extract<LogEvent, { kind: "qhako.event" }> =>
          ev !== null &&
          ev.kind === "qhako.event" &&
          ev.eventKey === "rainForestGrowth",
      );
    expect(rainLogs.length).toBe(1);
    expect(rainLogs[0].island).toBe("RainForestLog");

    const rawRain = hako.logData
      .getIslandLogs(isl.id, true, 0)
      .find((entry) => {
        const ev = parseLogEvent(entry.log);
        return (
          ev !== null &&
          ev.kind === "qhako.event" &&
          ev.eventKey === "rainForestGrowth"
        );
      });
    expect(rawRain).toBeDefined();
    if (!rawRain) throw new Error("missing rainForestGrowth log");
    expect(rawRain.secret).toBe(true);
    expect(formatLogText(rawRain.log, getLocale("ja"))).toContain(
      "雨のおかげで、木々が潤いました。",
    );
    expect(formatLogText(rawRain.log, getLocale("en"))).toContain(
      "thanks to the rain",
    );
  });

  it("emits island-wide pollution log even when the island has a hospital (Perl hako-turn.cgi:4773-4778)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "HospitalPollution",
      password: "pw",
      password2: "pw",
    });
    if (!res.ok) throw new Error("create island failed");
    const isl = getIsland(hako, res.id);
    if (!isl) throw new Error("missing island");

    const size = settings.islandSize;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        isl.lands[x][y] = { kind: lands.Sea, value: 0 };
      }
    }
    // 人口 >= 3000 (30万人以上) + 病院あり
    for (let i = 0; i < 20; i++) {
      isl.lands[i % size][Math.floor(i / size)] = {
        kind: lands.Town,
        value: 200,
      };
    }
    isl.lands[10][10] = { kind: lands.Hospital, value: 1 };
    isl.hospital = 1;
    isl.money = 50000;
    isl.food = 50000;
    isl.weather = 1114;

    // random(1000) -> 0 で公害発生 (polRate = 4)
    turnMain(hako, {
      random: (n) => (n === 1000 ? 0 : Math.max(0, n - 1)),
    });

    const polLogs = hako.logData
      .getIslandLogs(isl.id, false, 0)
      .map((entry) => parseLogEvent(entry.log))
      .filter(
        (ev): ev is Extract<LogEvent, { kind: "qhako.event" }> =>
          ev !== null &&
          ev.kind === "qhako.event" &&
          ev.eventKey === "pollution",
      );
    // 病院ありなので町の汚染化ログ(pointあり)は出ず、全体公害ログ(pointなし)が出力される
    expect(polLogs.some((ev) => ev.point === undefined)).toBe(true);
    expect(polLogs.some((ev) => ev.point !== undefined)).toBe(false);
    // 病院があるため汚染土壌 (Osen) は一切発生しない
    let osenCount = 0;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        if (isl.lands[x][y].kind === lands.Osen) osenCount++;
      }
    }
    expect(osenCount).toBe(0);
  });
});

describe("qhako 5.54 parity (floating-point pollution rate without Math.floor)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("triggers pollution when pop=3500 and random(1000) returns 3 (3 < 3.5) without Math.floor truncation (Perl hako-turn.cgi:4770-4773)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "FloatPollution",
      password: "pw",
      password2: "pw",
    });
    if (!res.ok) throw new Error("create island failed");
    const isl = getIsland(hako, res.id);
    if (!isl) throw new Error("missing island");

    const size = settings.islandSize;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        isl.lands[x][y] = { kind: lands.Sea, value: 0 };
      }
    }
    isl.lands[2][2] = { kind: lands.Town, value: 200 };
    isl.pop = 3500;
    isl.hospital = 0;
    isl.money = 50000;
    isl.food = 50000;

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    // 1) evaluatePreHexQhakoEvents: pop=3500 -> polRate=3.5, random(1000)=3 -> 3 < 3.5 で公害発生
    const emittedPre: LogEvent[] = [];
    const ctxPre: TurnContext = {
      turn: 10,
      logData: hako.logData,
      islandMemo: { [isl.id]: createIslandMemo() },
      getIsland: (id: number) => getIsland(hako, id),
      random: (n: number) => (n === 1000 ? 3 : Math.max(0, n - 1)),
      logEvent: (ev) => {
        emittedPre.push(ev);
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    const preState = evaluatePreHexQhakoEvents(ctxPre, isl, rpx, rpy);
    expect(preState.pollution).toBe(true);
    expect(
      emittedPre.some(
        (ev) => ev.kind === "qhako.event" && ev.eventKey === "pollution",
      ),
    ).toBe(true);

    // 2) random(1000)=4 -> 4 < 3.5 は偽なので公害非発生
    (isl as typeof isl & { Pollution?: number }).Pollution = 0;
    const ctxMiss: TurnContext = {
      ...ctxPre,
      random: (n: number) => (n === 1000 ? 4 : Math.max(0, n - 1)),
      logEvent: () => {},
    };
    const preMiss = evaluatePreHexQhakoEvents(ctxMiss, isl, rpx, rpy);
    expect(preMiss.pollution).toBe(false);

    // 3) processQhakoDisastersAndEvents 単体呼び出し経路でも同様に 3 < 3.5 で発生
    // preHexState を消費するため、別島で単独検証
    const res2 = await createNewIsland(hako, {
      name: "FloatPollutionDirect",
      password: "pw",
      password2: "pw",
    });
    if (!res2.ok) throw new Error("create island 2 failed");
    const isl2 = getIsland(hako, res2.id);
    if (!isl2) throw new Error("missing island 2");
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        isl2.lands[x][y] = { kind: lands.Sea, value: 0 };
      }
    }
    isl2.lands[3][3] = { kind: lands.Town, value: 200 };
    isl2.pop = 3500;
    isl2.hospital = 0;
    const emittedDirect: LogEvent[] = [];
    const ctxDirect: TurnContext = {
      turn: 10,
      logData: hako.logData,
      islandMemo: { [isl2.id]: createIslandMemo() },
      getIsland: (id: number) => getIsland(hako, id),
      random: (n: number) => (n === 1000 ? 3 : Math.max(0, n - 1)),
      logEvent: (ev) => {
        emittedDirect.push(ev);
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    processQhakoDisastersAndEvents(ctxDirect, isl2, rpx, rpy);
    expect(isl2.lands[3][3].kind).toBe(lands.Osen);
    expect(
      emittedDirect.some(
        (ev) =>
          ev.kind === "qhako.event" &&
          ev.eventKey === "pollution" &&
          ev.point === undefined,
      ),
    ).toBe(true);
  });
});

describe("qhako 5.54 parity (bankBailout coordinate masking & i18n labels)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("masks real coordinates as (?, ?) in public bankBailout log, records real coords in secret log, and formats ja/en without raw key (Perl hako-turn.cgi:5246-5248)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const created = await createNewIsland(hako, {
      name: "BailoutIsl",
      password: "pw",
      password2: "pw",
    });
    expect(created.ok).toBe(true);
    const id = created.ok ? created.id : 0;
    const isl = getIsland(hako, id);
    if (!isl) throw new Error("island not found");

    const size = settings.islandSize;
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        isl.lands[x][y] = { kind: lands.Plains, value: 0 };
      }
    }
    isl.lands[4][7] = { kind: lands.Bank, value: 40 };
    isl.money = 1000;

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    hako.logData.beginTurn();
    const ctx: TurnContext = {
      turn: 10,
      logData: hako.logData,
      islandMemo: { [id]: createIslandMemo() },
      getIsland: (iid) => getIsland(hako, iid),
      random: (n) => (n === 1000 ? 0 : n - 1),
      logEvent: (event, eid, targetId = 0, mode = "public") => {
        hako.logData.pushEvent(event, 10, eid, targetId, mode);
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };
    processQhakoDisastersAndEvents(ctx, isl, rpx, rpy);
    hako.logData.flushTurn();

    expect(isl.lands[4][7]).toEqual({ kind: lands.Bank, value: 20 });

    const allLogs = hako.logData.getLog();
    const publicBailout = allLogs.find(
      (l) => !l.secret && l.log.includes('"bankBailout"'),
    );
    const secretBailout = allLogs.find(
      (l) => l.secret && l.log.includes('"bankBailout"'),
    );
    expect(publicBailout).toBeDefined();
    expect(secretBailout).toBeDefined();

    // 公開ログには実座標が含まれず point="hidden"
    expect(publicBailout?.log).not.toContain("[4,7]");
    const pubEv = parseLogEvent(publicBailout?.log ?? "");
    expect(pubEv?.kind === "qhako.event" && pubEv.point).toBe("hidden");

    // 機密ログには実座標 [4, 7] が含まれる
    const secEv = parseLogEvent(secretBailout?.log ?? "");
    expect(secEv?.kind === "qhako.event" && secEv.point).toEqual([4, 7]);

    // 日英フォーマッタで生キー "bankBailout" が出ず、公開は (?, ?)、機密は (4, 7) を表示
    const ja = getLocale("ja");
    const en = getLocale("en");
    const pubJa = formatLogText(publicBailout?.log ?? "", ja);
    const pubEn = formatLogText(publicBailout?.log ?? "", en);
    const secJa = formatLogText(secretBailout?.log ?? "", ja);
    const secEn = formatLogText(secretBailout?.log ?? "", en);

    expect(pubJa).toContain("銀行公的資金注入");
    expect(pubJa).toContain("(?, ?)");
    expect(pubJa).not.toContain("(4, 7)");
    expect(pubJa).not.toContain("bankBailout");

    expect(pubEn).toContain("Bank Bailout");
    expect(pubEn).toContain("(?, ?)");
    expect(pubEn).not.toContain("(4, 7)");
    expect(pubEn).not.toContain("bankBailout");

    expect(secJa).toContain("銀行公的資金注入");
    expect(secJa).toContain("(4, 7)");
    expect(secJa).not.toContain("bankBailout");

    expect(secEn).toContain("Bank Bailout");
    expect(secEn).toContain("(4, 7)");
    expect(secEn).not.toContain("bankBailout");
  });
});

describe("qhako 5.54 parity (onsen dry-up growth.oilDry log)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("logs growth.oilDry (not onsenEvent) with Hot Spring land name when onsen dries up (Perl hako-turn.cgi:5309-5314)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "OnsenDry",
      password: "pw",
      password2: "pw",
    });
    if (!res.ok) throw new Error("create island failed");
    const isl = getIsland(hako, res.id);
    if (!isl) throw new Error("missing island");

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: lands.Plains, value: 0 };
      }
    }
    isl.lands[3][4] = { kind: lands.Waste, value: 15 };
    isl.money = 100;
    isl.food = 10000;

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let y = 0; y < settings.islandSize; y++) {
      for (let x = 0; x < settings.islandSize; x++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    const events: LogEvent[] = [];
    const ctx: TurnContext = {
      turn: 12,
      logData: hako.logData,
      islandMemo: { [isl.id]: createIslandMemo() },
      getIsland: (id) => getIsland(hako, id),
      random: (n) => {
        if (n === 10) return 0; // random(10) < 6 -> 減衰側
        if (n === 21) return 10; // 15 - 10 = 5 < 10 -> 枯渇
        if (n === 23) return 0; // 収入 15 * 1
        return n - 1;
      },
      logEvent: (ev) => {
        events.push(ev);
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };

    processEachHex(ctx, isl, rpx, rpy);

    expect(isl.lands[3][4]).toEqual({ kind: lands.Waste, value: 1 });
    const dryEvents = events.filter((e) => e.kind === "growth.oilDry");
    expect(dryEvents).toHaveLength(1);
    expect(dryEvents[0]).toEqual({
      v: 1,
      kind: "growth.oilDry",
      island: "OnsenDry",
      point: [3, 4],
      landKind: lands.Waste,
      landValue: 15,
    });
    expect(
      events.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "onsenEvent",
      ),
    ).toBe(false);
    expect(formatLogText(encodeLogEvent(dryEvents[0]), ja)).toContain("温泉");
    expect(formatLogText(encodeLogEvent(dryEvents[0]), ja)).toContain("枯渇");
    expect(formatLogText(encodeLogEvent(dryEvents[0]), en)).toContain(
      "Hot Spring",
    );
    expect(formatLogText(encodeLogEvent(dryEvents[0]), en)).toContain(
      "run dry",
    );

    // qhakoEvents.ts 側のフォールバックパス (handledInGrowth=false) でも同様に growth.oilDry を出力する
    const res2 = await createNewIsland(hako, {
      name: "OnsenDryFallback",
      password: "pw",
      password2: "pw",
    });
    if (!res2.ok) throw new Error("create island failed");
    const isl2 = getIsland(hako, res2.id);
    if (!isl2) throw new Error("missing island");
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl2.lands[x][y] = { kind: lands.Plains, value: 0 };
      }
    }
    isl2.lands[4][5] = { kind: lands.Waste, value: 12 };
    isl2.money = 100;
    isl2.food = 10000;
    const fallbackEvents: LogEvent[] = [];
    const fallbackCtx: TurnContext = {
      ...ctx,
      islandMemo: { [isl2.id]: createIslandMemo() },
      logEvent: (ev) => {
        fallbackEvents.push(ev);
      },
    };
    processQhakoDisastersAndEvents(fallbackCtx, isl2, rpx, rpy);

    expect(isl2.lands[4][5]).toEqual({ kind: lands.Waste, value: 1 });
    const fallbackDry = fallbackEvents.filter(
      (e) => e.kind === "growth.oilDry",
    );
    expect(fallbackDry).toHaveLength(1);
    expect(fallbackDry[0]).toEqual({
      v: 1,
      kind: "growth.oilDry",
      island: "OnsenDryFallback",
      point: [4, 5],
      landKind: lands.Waste,
      landValue: 12,
    });
    expect(
      fallbackEvents.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "onsenEvent",
      ),
    ).toBe(false);
  });

  it("logs dedicated growth.slum event (not crime) with original town name and point on slumification (Perl hako-turn.cgi:4899, 8384-8387)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "SlumLogIsl",
      password: "pw",
      password2: "pw",
    });
    if (!res.ok) throw new Error("create island failed");
    const isl = getIsland(hako, res.id);
    if (!isl) throw new Error("missing island");

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: lands.Plains, value: 0 };
      }
    }
    isl.lands[2][3] = { kind: lands.Town, value: 50 };
    isl.pop = 5000;
    isl.farm = 0;
    isl.food = 10000;
    isl.money = 1000;
    isl.police = 1; // 犯罪多発を抑止してスラム化ログのみを検証

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let y = 0; y < settings.islandSize; y++) {
      for (let x = 0; x < settings.islandSize; x++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    const events: LogEvent[] = [];
    const ctx: TurnContext = {
      turn: 15,
      logData: hako.logData,
      islandMemo: { [isl.id]: createIslandMemo() },
      getIsland: (id) => getIsland(hako, id),
      random: (n) => {
        if (n === 100000) return 0; // スラム化発火
        return n - 1;
      },
      logEvent: (ev) => {
        events.push(ev);
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };

    processEachHex(ctx, isl, rpx, rpy);

    expect(isl.lands[2][3]).toEqual({ kind: lands.Slum, value: 50 });
    const slumEvents = events.filter((e) => e.kind === "growth.slum");
    expect(slumEvents).toHaveLength(1);
    expect(slumEvents[0]).toEqual({
      v: 1,
      kind: "growth.slum",
      island: "SlumLogIsl",
      point: [2, 3],
      landKind: lands.Town,
      landValue: 50,
    });
    expect(
      events.some((e) => e.kind === "qhako.event" && e.eventKey === "crime"),
    ).toBe(false);

    const jaText = formatLogText(encodeLogEvent(slumEvents[0]), ja);
    expect(jaText).toContain("(2, 3)");
    expect(jaText).toContain("町");
    expect(jaText).toContain("スラム街");
    const enText = formatLogText(encodeLogEvent(slumEvents[0]), en);
    expect(enText).toContain("(2, 3)");
    expect(enText).toContain("Town");
    expect(enText).toContain("slum");

    // qhakoEvents.ts 側のフォールバックパス (handledInGrowth=false) でも growth.slum を出力し crime にならないこと
    const res2 = await createNewIsland(hako, {
      name: "SlumFallback",
      password: "pw",
      password2: "pw",
    });
    if (!res2.ok) throw new Error("create island failed");
    const isl2 = getIsland(hako, res2.id);
    if (!isl2) throw new Error("missing island");
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl2.lands[x][y] = { kind: lands.Plains, value: 0 };
      }
    }
    isl2.lands[4][1] = { kind: lands.Town, value: 110 };
    isl2.pop = 5000;
    isl2.farm = 0;
    isl2.food = 10000;
    isl2.money = 1000;
    isl2.police = 1;
    isl2.hospital = 1;

    const fallbackEvents: LogEvent[] = [];
    const fallbackCtx: TurnContext = {
      ...ctx,
      islandMemo: { [isl2.id]: createIslandMemo() },
      random: (n) => (n === 1000 ? 0 : n - 1),
      logEvent: (ev) => {
        fallbackEvents.push(ev);
      },
    };
    processQhakoDisastersAndEvents(fallbackCtx, isl2, rpx, rpy);

    expect(isl2.lands[4][1]).toEqual({ kind: lands.Slum, value: 110 });
    const fallbackSlum = fallbackEvents.filter((e) => e.kind === "growth.slum");
    expect(fallbackSlum).toHaveLength(1);
    expect(fallbackSlum[0]).toEqual({
      v: 1,
      kind: "growth.slum",
      island: "SlumFallback",
      point: [4, 1],
      landKind: lands.Town,
      landValue: 110,
    });
    expect(
      fallbackEvents.some(
        (e) => e.kind === "qhako.event" && e.eventKey === "crime",
      ),
    ).toBe(false);
    expect(formatLogText(encodeLogEvent(fallbackSlum[0]), ja)).toContain(
      "都市",
    );
    expect(formatLogText(encodeLogEvent(fallbackSlum[0]), en)).toContain(
      "City",
    );
  });
});

describe("qhako 5.54 parity (Landfill Inora natural spawn suppression)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("suppresses natural Landfill Inora (kind=16) only when survival mode and disMonster===0 (Perl hako-turn.cgi:5648-5657)", async () => {
    const runCheck = async (
      gameMode: "normal" | "survival",
      disMonster: number,
    ) => {
      applyRuleset("qhako", { gameMode, disMonster });
      const hako = new Hakojima();
      const created = await createNewIsland(hako, {
        name: `Landfill_${gameMode}_${disMonster}`,
        password: "pw",
        password2: "pw",
      });
      if (!created.ok) throw new Error("createNewIsland failed");
      const id = created.id;
      const isl = getIsland(hako, id);
      expect(isl).toBeDefined();
      if (!isl) return { kind: lands.Sea, appearedKinds: [] as number[] };

      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: lands.Plains, value: 0 };
        }
      }
      isl.lands[3][3] = { kind: lands.Sea, value: 0 };
      isl.pop = Math.max(settings.disMonsBorder1, 1000);
      isl.food = 100000;
      isl.money = 10000;
      isl.weather = 1111;

      const rpx: number[] = [];
      const rpy: number[] = [];
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          rpx.push(x);
          rpy.push(y);
        }
      }

      const appearedKinds: number[] = [];
      const ctx: TurnContext = {
        hako,
        turn: 10,
        logData: hako.logData,
        islandMemo: { [isl.id]: createIslandMemo() },
        getIsland: (gid: number) => getIsland(hako, gid),
        // 埋め立ていのら判定 (random(20000)) は 0、他のランダム災害・イベントは不発側を返す
        random: (n: number) => (n === 20000 ? 0 : n > 1 ? n - 1 : 0),
        logEvent: (ev) => {
          if (ev.kind === "disaster.monsterAppear") {
            appearedKinds.push(ev.monsterKind);
          }
        },
        pushHistoryEvent: () => {},
        logPrize: () => {},
        enqueueDelayedCommand: () => {},
      };

      processQhakoDisastersAndEvents(ctx, isl, rpx, rpy);
      return { kind: isl.lands[3][3].kind, appearedKinds };
    };

    // 通常モードでは disMonster === 0 でも埋め立ていのら (kind=16) が出現する
    const normalZero = await runCheck("normal", 0);
    expect(normalZero.kind).toBe(lands.Monster);
    expect(normalZero.appearedKinds).toContain(16);

    // サバイバルモードかつ disMonster === 0 では出現しない（海風船にもフォールバックしない）
    const survivalZero = await runCheck("survival", 0);
    expect(survivalZero.kind).toBe(lands.Sea);
    expect(survivalZero.appearedKinds).not.toContain(16);

    // サバイバルモードでも disMonster > 0 なら出現する
    const survivalPositive = await runCheck("survival", 5);
    expect(survivalPositive.kind).toBe(lands.Monster);
    expect(survivalPositive.appearedKinds).toContain(16);
  });
});

describe("qhako 5.54 parity (survival departmental prize +2000 Space King exclusion, w2_01)", () => {
  it("excludes Space King (prizeIdx=12) from +2000 survival bonus while granting it to other departmental prizes", async () => {
    applyRuleset("qhako");
    const prevMode = settings.gameMode;
    try {
      settings.gameMode = "survival";
      const hako = new Hakojima();
      const createdSpace = await createNewIsland(hako, {
        name: "SpaceOnly",
        password: "pw",
        password2: "pw",
      });
      const createdMonster = await createNewIsland(hako, {
        name: "MonsterOnly",
        password: "pw",
        password2: "pw",
      });
      if (!createdSpace.ok || !createdMonster.ok) {
        throw new Error("createNewIsland failed");
      }
      const idSpace = createdSpace.id;
      const idMonster = createdMonster.id;
      const islSpace = getIsland(hako, idSpace);
      const islMonster = getIsland(hako, idMonster);
      if (!islSpace || !islMonster) throw new Error("getIsland failed");

      // 両島とも地形を平地で初期化して意図しない部門賞獲得を防ぐ
      for (const isl of [islSpace, islMonster]) {
        for (let x = 0; x < settings.islandSize; x++) {
          for (let y = 0; y < settings.islandSize; y++) {
            isl.lands[x][y] = { kind: lands.Plains, value: 0 };
          }
        }
        isl.money = 1000;
        isl.rankPoint = 0;
        isl.farm = 0;
        isl.sfarm = 0;
        isl.factory = 0;
        isl.port = 0;
        isl.mountain = 0;
        isl.tower = 0;
        isl.oil = 0;
        isl.seisei = 0;
        isl.score = 0;
        isl.disasterCount = 0;
      }

      // SpaceOnly: 宇宙マップにステーションを配置して宇宙王(prizeIdx=12)のみ獲得
      hako.spaceMap.grid[1][1] = {
        kind: lands.SpaceCity,
        value: 1,
        value2: 0,
        nation: idSpace,
      };
      islSpace.spa = 21; // spaceEstimate を通さないので、宇宙資産点を直接入れる
      // MonsterOnly: 通常怪獣を1体配置して怪獣王(prizeIdx=7)のみ獲得
      islMonster.lands[2][2] = { kind: lands.Monster, value: 0 };

      hako.islandTurn = 20;
      const loggedPrizes: number[] = [];
      const ctx: TurnContext = {
        hako,
        turn: 20,
        logData: hako.logData,
        islandMemo: {
          [idSpace]: createIslandMemo(),
          [idMonster]: createIslandMemo(),
        },
        getIsland: (gid: number) => getIsland(hako, gid),
        random: () => 0,
        logEvent: (ev) => {
          if (ev.kind === "qhako.vprize") {
            loggedPrizes.push(ev.prizeIndex);
          }
        },
        pushHistoryEvent: () => {},
        logPrize: () => {},
        enqueueDelayedCommand: () => {},
      };

      evaluateDepartmentPrizes(ctx, hako);

      // 宇宙王は賞・順位点(+50)・ログは付与されるがサバイバル賞金(+2000)は対象外 (Perl hako-turn.cgi:9115-9120)
      expect(islSpace.vprizes[12]).toBe(1);
      expect(islSpace.rankPoint).toBe(50);
      expect(islSpace.money).toBe(1000);
      expect(loggedPrizes).toContain(12);

      // 怪獣王など通常部門賞はサバイバル賞金(+2000)が付与される (Perl hako-turn.cgi:192-307)
      expect(islMonster.vprizes[7]).toBe(1);
      expect(islMonster.rankPoint).toBe(50);
      expect(islMonster.money).toBe(3000);
      expect(loggedPrizes).toContain(7);
    } finally {
      settings.gameMode = prevMode;
    }
  });

  it("auto-fills startTurn === 0 using hako.islandTurn - island.turnsu * 3 (clamped >= 1) in turnMain (Perl hako-turn.cgi:9368-9372)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    hako.islandTurn = 49;

    const r1 = await createNewIsland(hako, {
      name: "FallbackNormal",
      password: "pw",
      password2: "pw",
    });
    const r2 = await createNewIsland(hako, {
      name: "FallbackClamp",
      password: "pw",
      password2: "pw",
    });
    const r3 = await createNewIsland(hako, {
      name: "AlreadySet",
      password: "pw",
      password2: "pw",
    });
    if (!r1.ok || !r2.ok || !r3.ok) throw new Error("create island failed");

    const isl1 = getIsland(hako, r1.id);
    const isl2 = getIsland(hako, r2.id);
    const isl3 = getIsland(hako, r3.id);
    if (!isl1 || !isl2 || !isl3) throw new Error("missing island");

    // 1) startTurn === 0 かつ turnsu = 10 -> 50 - 10 * 3 = 20
    isl1.startTurn = 0;
    isl1.turnsu = 10;

    // 2) startTurn === 0 かつ turnsu = 20 -> 50 - 20 * 3 = -10 -> 1 にクランプ
    isl2.startTurn = 0;
    isl2.turnsu = 20;

    // 3) 既に startTurn > 0 が設定されている場合は上書きしない
    isl3.startTurn = 15;
    isl3.turnsu = 10;

    let seed = 1;
    turnMain(hako, {
      random: (n) => {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        return seed % n;
      },
    });

    expect(hako.islandTurn).toBe(50);
    expect(isl1.startTurn).toBe(20);
    expect(isl2.startTurn).toBe(1);
    expect(isl3.startTurn).toBe(15);
  });
});

describe("red tide header log and event-unit disasterCount (Perl hako-turn.cgi:6235-6255, w3_05)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("emits redTideStart header log before damage logs and increments disasterCount only once across multiple damaged hexes", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const res = await createNewIsland(hako, {
      name: "RedTideIso",
      password: "pass",
      password2: "pass",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const isl = getIsland(hako, res.id);
    expect(isl).toBeDefined();
    if (!isl) return;

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: lands.Sea, value: 0 };
      }
    }
    // 養殖場を3マス配置し、周囲に工場を置いて全マス赤潮被害が発生する状況を作る
    isl.lands[5][5] = { kind: lands.Sea, value: 50 };
    isl.lands[5][6] = { kind: lands.Sea, value: 50 };
    isl.lands[6][5] = { kind: lands.Sea, value: 50 };
    isl.lands[4][5] = { kind: lands.Factory, value: 10 };
    isl.lands[6][6] = { kind: lands.Factory, value: 10 };
    isl.disasterCount = 0;

    const rpx: number[] = [];
    const rpy: number[] = [];
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        rpx.push(x);
        rpy.push(y);
      }
    }

    const events: Array<{
      kind: string;
      eventKey?: string;
      point?: [number, number] | "hidden";
    }> = [];
    const ctx: TurnContext = {
      hako,
      turn: 10, // 非冬季
      logData: hako.logData,
      islandMemo: { [isl.id]: createIslandMemo() },
      getIsland: (gid) => getIsland(hako, gid),
      // 赤潮判定 (random(1000) / random(100)) のみ必ず発生させ、他のイベントは不発にする
      random: (n) => (n === 1000 || n === 100 ? 0 : n > 1 ? n - 1 : 0),
      logEvent: (ev) => {
        if (ev.kind === "qhako.event") {
          events.push({
            kind: ev.kind,
            eventKey: ev.eventKey,
            point: ev.point,
          });
        }
      },
      pushHistoryEvent: () => {},
      logPrize: () => {},
      enqueueDelayedCommand: () => {},
    };

    // 他のランダムイベントで disasterCount が動かないよう天気・食料・人口を調整
    isl.pop = 10;
    isl.food = 10000;
    isl.money = 10000;
    const beforeCount = isl.disasterCount;
    processQhakoDisastersAndEvents(ctx, isl, rpx, rpy);

    // 3マスすべて浅瀬に崩壊していること
    expect(isl.lands[5][5]).toEqual({ kind: lands.Sea, value: 1 });
    expect(isl.lands[5][6]).toEqual({ kind: lands.Sea, value: 1 });
    expect(isl.lands[6][5]).toEqual({ kind: lands.Sea, value: 1 });

    // ヘッダログ (redTideStart) が1回、被害ログ (redTide) が3回、ヘッダが先頭に出力されること
    const redTideEvents = events.filter(
      (e) => e.eventKey === "redTideStart" || e.eventKey === "redTide",
    );
    expect(redTideEvents).toHaveLength(4);
    expect(redTideEvents[0].eventKey).toBe("redTideStart");
    expect(redTideEvents[0].point).toBeUndefined();
    expect(redTideEvents.slice(1).every((e) => e.eventKey === "redTide")).toBe(
      true,
    );
    expect(redTideEvents.slice(1).every((e) => Array.isArray(e.point))).toBe(
      true,
    );

    // disasterCount の増分が被害ヘックス数(3)ではなくイベント単位で 1 であること
    expect(isl.disasterCount - beforeCount).toBe(1);

    // i18n フォーマッタ (ja / en) でヘッダ・被害ログが正しく描画されること
    const joinParts = (parts: ReadonlyArray<string | { text: string }>) =>
      parts
        .map((part) => (typeof part === "string" ? part : part.text))
        .join("");

    const jaHeader = joinParts(
      ja.logs["qhako.event"]({
        v: 1,
        kind: "qhako.event",
        eventKey: "redTideStart",
        island: "RedTideIso",
      }),
    );
    expect(jaHeader).toContain("赤潮");
    expect(jaHeader).toContain("発生！！");

    const jaDamage = joinParts(
      ja.logs["qhako.event"]({
        v: 1,
        kind: "qhako.event",
        eventKey: "redTide",
        island: "RedTideIso",
        point: [5, 5],
      }),
    );
    expect(jaDamage).toContain("(5, 5)");
    expect(jaDamage).toContain("養殖場");
    expect(jaDamage).toContain("赤潮");
    expect(jaDamage).toContain("全滅しました");

    const enHeader = joinParts(
      en.logs["qhako.event"]({
        v: 1,
        kind: "qhako.event",
        eventKey: "redTideStart",
        island: "RedTideIso",
      }),
    );
    expect(enHeader).toContain("red tide");
    expect(enHeader).toContain("RedTideIso");

    const enDamage = joinParts(
      en.logs["qhako.event"]({
        v: 1,
        kind: "qhako.event",
        eventKey: "redTide",
        island: "RedTideIso",
        point: [5, 5],
      }),
    );
    expect(enDamage).toContain("Aquaculture Farm");
    expect(enDamage).toContain("(5, 5)");
    expect(enDamage).toContain("red tide");
  });
});

describe("qhako 5.54 parity (H09: doIslandProcess2 phase order after qhako disasters, pet monster battles, and exchange)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("reflects qhako disaster pop loss (onsen subsidence) in final pop, Disaster Prize, score, and secret balance log on the same turn", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      disEarthquake: 0,
      disTsunami: 0,
      disMonster: 0,
      disFire: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disPollution: 0,
      disCrime: 0,
      disAkasio: 0,
      disPirate: 0,
      disTreasureS: 0,
      disTinka: 10000, // 温泉地盤沈下を確定発生
      disSpaceMonster1: 0,
      disSpaceMonster2: 0,
      disSeaMonster: 0,
    });
    const hako = new Hakojima();
    hako.islandTurn = 20;
    const res = await createNewIsland(hako, {
      name: "OnsenSinkOrder",
      password: "pw",
      password2: "pw",
    });
    if (!res.ok) throw new Error("create island failed");
    const isl = getIsland(hako, res.id);
    if (!isl) throw new Error("missing island");

    isl.money = 50000;
    isl.food = 50000;
    isl.weather = 1114;
    isl.score = 0;
    isl.prize = "0,0,";

    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        isl.lands[x][y] = { kind: lands.Sea, value: 0 };
      }
    }
    // 温泉 (Waste lv>=10) を (6,5) と (5,6) に配置し、周囲1hex圏へ満員町(200) x 5 (= 1000人) + 離れた安全地帯に満員町(200) x 2 (= 400人)
    isl.lands[6][5] = { kind: lands.Waste, value: 15 };
    isl.lands[5][6] = { kind: lands.Waste, value: 15 };
    const sinkTargets: Array<[number, number]> = [
      [5, 4],
      [6, 4],
      [4, 5],
      [5, 5],
      [6, 6],
    ];
    for (const [tx, ty] of sinkTargets) {
      isl.lands[tx][ty] = { kind: lands.Town, value: 200 };
    }
    isl.lands[14][14] = { kind: lands.Town, value: 200 };
    isl.lands[14][15] = { kind: lands.Town, value: 200 };

    isl.commands[0] = {
      kind: coms.coms.donothing.id,
      target: isl.id,
      x: 0,
      y: 0,
      arg: 0,
    };

    // 温泉地盤沈下 (random(10000) < nearbyOnsen * disTinka) のみ発火させ他イベントを抑止
    // randomPointArray のシャッフルを無回転に固定し、温泉自身より先に周囲町が確実に判定されるようにする
    const mathRandomSpy = vi.spyOn(Math, "random").mockReturnValue(0.99);
    try {
      turnMain(hako, {
        random: (n) => (n === 10000 ? 0 : n > 0 ? n - 1 : 0),
      });
    } finally {
      mathRandomSpy.mockRestore();
    }

    // 初期人口1400から温泉地盤沈下で少なくとも600人以上減少している
    const popLoss = 1400 - isl.pop;
    expect(popLoss).toBeGreaterThanOrEqual(600);
    // 減少分が同ターンに災害王スコア (score) と災難賞 (damage>=500 -> bit6=64) に反映
    expect(isl.score).toBe(popLoss);
    expect(parsePrize(isl.prize).flags & 64).toBe(64);
    // 機密収支ログにも減少差分 (-popLoss) が出力される
    const secretLogs = hako.logData
      .getIslandLogs(isl.id, true, 0)
      .filter((l) => l.secret);
    expect(secretLogs.some((l) => l.log.includes(`人口-${popLoss}`))).toBe(
      true,
    );
  });

  it("reflects pet monster tournament 500-refugee bonus in same-turn pop, Prosperity Prize (300k), and secret balance log", async () => {
    applyRuleset("qhako", {
      gameMode: "tournament_monster",
      giveupTurn: 999,
      disEarthquake: 0,
      disTsunami: 0,
      disMonster: 0,
      disFire: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disPollution: 0,
      disCrime: 0,
      disAkasio: 0,
      disPirate: 0,
      disTreasureS: 0,
      disTinka: 0,
      disSpaceMonster1: 0,
      disSpaceMonster2: 0,
      disSeaMonster: 0,
    });
    const hako = new Hakojima();
    hako.islandTurn = 20;
    const resA = await createNewIsland(hako, {
      name: "PetWinA",
      password: "pw",
      password2: "pw",
    });
    const resB = await createNewIsland(hako, {
      name: "PetLoseB",
      password: "pw",
      password2: "pw",
    });
    if (!resA.ok || !resB.ok) throw new Error("create island failed");
    const islA = getIsland(hako, resA.id);
    const islB = getIsland(hako, resB.id);
    if (!islA || !islB) throw new Error("missing islands");

    for (const isl of [islA, islB]) {
      isl.money = 50000;
      isl.food = 50000;
      isl.weather = 1114;
      isl.prize = "0,0,";
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: lands.Sea, value: 0 };
        }
      }
      isl.commands[0] = {
        kind: coms.coms.donothing.id,
        target: isl.id,
        x: 0,
        y: 0,
        arg: 0,
      };
    }

    // islA: 満員町(200) x 13 (= 2600) + 受入余地のある町(10) x 10 (= 100) => 合計 2700 (< 3000)
    // 勝利時の難民500人で 3200 (>= 3000) に到達する設計
    for (let i = 0; i < 13; i++) {
      islA.lands[1 + (i % 6)][1 + Math.floor(i / 6)] = {
        kind: lands.Town,
        value: 200,
      };
    }
    for (let i = 0; i < 10; i++) {
      islA.lands[1 + (i % 5)][5 + Math.floor(i / 5)] = {
        kind: lands.Town,
        value: 10,
      };
    }
    islB.lands[2][2] = { kind: lands.Town, value: 200 };

    // islA の育成怪獣が islB へ遠征中、一撃で勝利するステータスを設定
    islA.petMonster = {
      kind: 1,
      name: "WinnerMon",
      imageUrl: "",
      stage: 0,
      hp: 40,
      maxHp: 40,
      atk: 30,
      def: 10,
      spd: 20,
      exp: 0,
      wins: 0,
      special: 0,
      away: true,
      targetId: islB.id,
    };
    islB.petMonster = {
      kind: 1,
      name: "LoserMon",
      imageUrl: "",
      stage: 0,
      hp: 1,
      maxHp: 40,
      atk: 1,
      def: 1,
      spd: 1,
      exp: 0,
      wins: 0,
      special: 0,
      away: false,
      targetId: islA.id,
    };

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    // 難民500人が当ターン pop に反映され、30万人繁栄賞 (bit0=1) と博覧会プレゼントが当ターン内に授与
    expect(islA.pop).toBeGreaterThanOrEqual(3000);
    expect(parsePrize(islA.prize).flags & 1).toBe(1);
    expect(islA.presents[9]).toBeGreaterThanOrEqual(1);
    // 機密収支ログにも大幅な人口増加が反映されている
    const secretLogs = hako.logData
      .getIslandLogs(islA.id, true, 0)
      .filter((l) => l.secret);
    expect(secretLogs.some((l) => /人口\+[5-9]\d{2}/.test(l.log))).toBe(true);
  });

  it("reflects exchange settlement money and food deltas in same-turn secret balance logs", async () => {
    applyRuleset("qhako", {
      giveupTurn: 999,
      disEarthquake: 0,
      disTsunami: 0,
      disMonster: 0,
      disFire: 0,
      disTyphoon: 0,
      disMeteo: 0,
      disHugeMeteo: 0,
      disEruption: 0,
      disPollution: 0,
      disCrime: 0,
      disAkasio: 0,
      disPirate: 0,
      disTreasureS: 0,
      disTinka: 0,
      disSpaceMonster1: 0,
      disSpaceMonster2: 0,
      disSeaMonster: 0,
    });
    const hako = new Hakojima();
    hako.islandTurn = 20;
    const resA = await createNewIsland(hako, {
      name: "ExSeller",
      password: "pw",
      password2: "pw",
    });
    const resB = await createNewIsland(hako, {
      name: "ExBuyer",
      password: "pw",
      password2: "pw",
    });
    if (!resA.ok || !resB.ok) throw new Error("create island failed");
    const islA = getIsland(hako, resA.id);
    const islB = getIsland(hako, resB.id);
    if (!islA || !islB) throw new Error("missing islands");

    for (const isl of [islA, islB]) {
      isl.money = 10000;
      isl.food = 10000;
      isl.weather = 1114;
      for (let x = 0; x < settings.islandSize; x++) {
        for (let y = 0; y < settings.islandSize; y++) {
          isl.lands[x][y] = { kind: lands.Sea, value: 0 };
        }
      }
      isl.lands[2][2] = { kind: lands.Town, value: 100 };
      isl.commands[0] = {
        kind: coms.coms.donothing.id,
        target: isl.id,
        x: 0,
        y: 0,
        arg: 0,
      };
    }

    // 島Aが食糧2000を資金5000で出品、島Bが落札済み -> turnMain 内の processExchangeTurn で決済される
    hako.community.offers.push({
      id: 1,
      sellerId: islA.id,
      turn: 20,
      sellResource: "food",
      sellAmount: 2000,
      wantResource: "money",
      wantAmount: 5000,
      bidStage: 1,
      bidderId: islB.id,
      bidAmount: 5000,
      expireTurn: 30,
    });

    const startMoneyA = islA.money;
    const startFoodB = islB.food;

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    const actualMoneyDeltaA = islA.money - startMoneyA;
    const actualFoodDeltaB = islB.food - startFoodB;
    expect(actualMoneyDeltaA).toBeGreaterThanOrEqual(5000);
    expect(actualFoodDeltaB).toBeGreaterThanOrEqual(1900);

    // 取引精算による資金+・食糧+が同ターンの機密収支ログに一致して反映される
    const secretA = hako.logData
      .getIslandLogs(islA.id, true, 0)
      .filter((l) => l.secret);
    const secretB = hako.logData
      .getIslandLogs(islB.id, true, 0)
      .filter((l) => l.secret);
    expect(
      secretA.some((l) => l.log.includes(`資金+${actualMoneyDeltaA}`)),
    ).toBe(true);
    expect(
      secretB.some((l) => l.log.includes(`食糧+${actualFoodDeltaB}`)),
    ).toBe(true);
  });
});
