import { afterEach, describe, expect, it } from "vitest";
import { createExchangeOffer } from "../../../src/core/community";
import coms from "../../../src/core/coms";
import {
  applyWarModeToNewIsland,
  processGameModeTurnEnd,
} from "../../../src/core/gameMode";
import Hakojima from "../../../src/core/Hakojima";
import {
  createBattleField,
  createNewIsland,
  maskBbsForViewer,
  postIslandBbs,
} from "../../../src/core/islandActions";
import { expToLevel, lands } from "../../../src/core/lands";
import { getIsland } from "../../../src/core/queries";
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
  applyQhakoIncome,
  getQhakoEconomyMeta,
} from "../../../src/core/turn/economy";
import { checkAndAdvanceTurn, turnMain } from "../../../src/core/turn/engine";
import { processEachHex } from "../../../src/core/turn/growth";
import {
  calcMegaMergeDenom,
  mergeGiantFacilities,
} from "../../../src/core/turn/merge";
import {
  evaluateDepartmentPrizes,
  processQhakoDisastersAndEvents,
  recordTurnStartBalance,
  setIslandRefugeeAchive,
} from "../../../src/core/turn/qhakoEvents";
import {
  advanceWeather,
  parseWeather,
  setWeatherTurnFlags,
  WEATHER_HEAVY_RAIN,
  WEATHER_SUNNY,
} from "../../../src/core/weather";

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
    processQhakoDisastersAndEvents(ctx, isl, rpx, rpy);

    expect(events).toContain("crime");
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
      // random(30)=15 -> addpop = 10 - (15+5) = -10 -> 人口減少 (火災は random(1000)=999 で回避)
      random: (n: number) => (n === 1000 ? 999 : n === 30 ? 15 : 0),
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

    // bigcityFood=1 なら大都市追加食料消費(400)が0になる
    isl.food = 5000;
    isl.farm = 0;
    isl.pop = 0;
    settings.bigcityFood = 0;
    applyQhakoIncome(isl, () => 500);
    const foodWithExtra = isl.food;
    isl.food = 5000;
    settings.bigcityFood = 1;
    applyQhakoIncome(isl, () => 500);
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
    // 資金: 1000 + 自動伐採(5*200=1000) + 純金の碑(300) = 2300
    expect(isl.money).toBe(2300);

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
});
