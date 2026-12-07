import { afterEach, describe, expect, it } from "vitest";
import { applyWarModeToNewIsland, processGameModeTurnEnd } from "./gameMode";
import Hakojima from "./Hakojima";
import {
  createBattleField,
  createNewIsland,
  maskBbsForViewer,
  postIslandBbs,
} from "./islandActions";
import { expToLevel, lands } from "./lands";
import { getIsland } from "./queries";
import settings, {
  applyRuleset,
  getEffectiveBaseLevelUp,
  getEffectiveSBaseLevelUp,
  getMaxBaseLevel,
  getMaxSBaseLevel,
  resetSettingsToDefaults,
} from "./settings";
import { resetWorld } from "./snapshot";

describe("qhako 5.54 parity (agent-01: settings, lands, gameMode, islandActions, snapshot)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("sets qhako preset constants, 12 prizes, 5 monster borders/whitelists, war level helpers, and admin flags without breaking classic", () => {
    applyRuleset("qhako");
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

    // 100 + 6 = 106ターン目で最下位が沈没して決着
    hako.islandTurn = 106;
    processGameModeTurnEnd(hako, () => 0);
    expect(hako.islands).toHaveLength(1);
    expect(hako.community.gameEnded).toBe(true);
    expect(hako.community.gameWinnerName).toBe("SurvA");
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
    expect(getIsland(hako, ids[1])?.predelete).toBe(true);

    // T62 (56+6) で決着: 実人口比較で TopIsl 勝利、MidIsl 不戦勝解凍
    hako.islandTurn = 62;
    processGameModeTurnEnd(hako, () => 0);
    expect(getIsland(hako, ids[1])?.predelete).toBe(false);
    expect(hako.community.tournament.eliminatedIds).toContain(ids[2]);
    expect(
      hako.community.tournament.logs.some((l) => l.includes("不戦勝")),
    ).toBe(true);
    expect(
      hako.community.tournament.logs.some((l) => l.includes("決勝戦進出！")),
    ).toBe(true);
    expect(hako.community.tournament.phase).toBe("develop");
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

    // lbbsAnon=0 では匿名投稿不可
    const anonDenied = await postIslandBbs(hako, islA.id, {
      mode: "tourist",
      postType: "anon",
      name: "",
      message: "Anon",
    });
    expect("errCode" in anonDenied && anonDenied.errCode).toBe(
      "PASSWORD_INVALID",
    );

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
