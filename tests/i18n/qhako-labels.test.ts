import { afterEach, describe, expect, it } from "vitest";
import coms from "../../src/core/coms";
import { lands } from "../../src/core/lands";
import { applyRuleset, resetSettingsToDefaults } from "../../src/core/settings";
import {
  en,
  encodeHistoryEvent,
  encodeLogEvent,
  formatHistoryText,
  formatLogText,
  ja,
} from "../../src/i18n/index";

describe("qhako parity i18n fixes (agent-07)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  describe("monster ID decoding in landName", () => {
    it("decodes with /100 in qhako ruleset including kind 0 (value < 100)", () => {
      applyRuleset("qhako");
      expect(ja.lands.name(lands.Monster, 5)).toBe("メカいのら");
      expect(en.lands.name(lands.Monster, 5)).toBe("Mecha-Inora");
      expect(ja.lands.name(lands.Monster, 105)).toBe("いのら");
      expect(en.lands.name(lands.Monster, 105)).toBe("Inora");
      expect(ja.lands.name(lands.Monster, 2610)).toBe("迷彩いのら");
      expect(en.lands.name(lands.Monster, 2610)).toBe("Camo Inora");
      expect(ja.lands.name(lands.Monster, 3501)).toBe("宇宙怪獣(青)");
      expect(en.lands.name(lands.Monster, 3501)).toBe("Space Monster (Blue)");
    });

    it("remains compatible with classic ruleset (value < 100 uses /10, value >= 100 uses /100)", () => {
      applyRuleset("classic");
      expect(ja.lands.name(lands.Monster, 15)).toBe("いのら");
      expect(en.lands.name(lands.Monster, 15)).toBe("Inora");
      expect(ja.lands.name(lands.Monster, 25)).toBe("サンジラ");
      expect(en.lands.name(lands.Monster, 25)).toBe("Sanjira");
      expect(ja.lands.name(lands.Monster, 2610)).toBe("迷彩いのら");
      expect(en.lands.name(lands.Monster, 2610)).toBe("Camo Inora");
    });
  });

  describe("15 derived terrain & level-based landName branches", () => {
    it("1. Sea (aquaculture / shallows / sea)", () => {
      expect(ja.lands.name(lands.Sea, 10)).toBe("養殖場");
      expect(en.lands.name(lands.Sea, 10)).toBe("Aquaculture Farm");
      expect(ja.lands.name(lands.Sea, 1)).toBe("浅瀬");
      expect(en.lands.name(lands.Sea, 1)).toBe("Shallows");
      expect(ja.lands.name(lands.Sea, 0)).toBe("海");
      expect(en.lands.name(lands.Sea, 0)).toBe("Sea");
    });

    it("2. Waste (hot spring / wasteland)", () => {
      expect(ja.lands.name(lands.Waste, 10)).toBe("温泉");
      expect(en.lands.name(lands.Waste, 10)).toBe("Hot Spring");
      expect(ja.lands.name(lands.Waste, 0)).toBe("荒地");
      expect(en.lands.name(lands.Waste, 0)).toBe("Wasteland");
    });

    it("3. Defence (6 variants + default)", () => {
      const cases: Array<[number, string, string]> = [
        [0, "防衛施設", "Defense Base"],
        [2, "S防衛施設", "S Defense Base"],
        [3, "SS防衛施設", "SS Defense Base"],
        [10, "ST防衛施設", "ST Defense Base"],
        [11, "SST防衛施設", "SST Defense Base"],
        [20, "霧付き防衛施設", "Fog Defense Base"],
        [21, "S霧付き防衛施設", "S Fog Defense Base"],
      ];
      for (const [lv, expJa, expEn] of cases) {
        expect(ja.lands.name(lands.Defence, lv)).toBe(expJa);
        expect(en.lands.name(lands.Defence, lv)).toBe(expEn);
      }
    });

    it("4. Oil (seabed facilities + oil field)", () => {
      const cases: Array<[number, string, string]> = [
        [0, "海底油田", "Oil Field"],
        [5, "海底防衛施設", "Seabed Defense Base"],
        [6, "海底デストラップ", "Seabed Deathtrap"],
        [7, "海底消防署", "Seabed Fire Station"],
        [10, "海底農場", "Seabed Farm"],
        [34, "海底農場", "Seabed Farm"],
        [35, "海底都市", "Seabed City"],
      ];
      for (const [lv, expJa, expEn] of cases) {
        expect(ja.lands.name(lands.Oil, lv)).toBe(expJa);
        expect(en.lands.name(lands.Oil, lv)).toBe(expEn);
      }
    });

    it("5. Flower (cactus / flowers)", () => {
      expect(ja.lands.name(lands.Flower, 13)).toBe("サボテン");
      expect(en.lands.name(lands.Flower, 13)).toBe("Cactus");
      expect(ja.lands.name(lands.Flower, 0)).toBe("お花");
      expect(en.lands.name(lands.Flower, 0)).toBe("Flowers");
    });

    it("6. Trump (back / 1..13 / joker)", () => {
      expect(ja.lands.name(lands.Trump, 0)).toBe("トランプ裏");
      expect(en.lands.name(lands.Trump, 0)).toBe("Trump Card (Back)");
      expect(ja.lands.name(lands.Trump, 15)).toBe("トランプ裏");
      expect(en.lands.name(lands.Trump, 15)).toBe("Trump Card (Back)");
      expect(ja.lands.name(lands.Trump, 1)).toBe("トランプ1");
      expect(en.lands.name(lands.Trump, 1)).toBe("Trump 1");
      expect(ja.lands.name(lands.Trump, 13)).toBe("トランプ13");
      expect(en.lands.name(lands.Trump, 13)).toBe("Trump 13");
      expect(ja.lands.name(lands.Trump, 14)).toBe("トランプジョーカー");
      expect(en.lands.name(lands.Trump, 14)).toBe("Trump Joker");
    });

    it("7. Seisei (copper / gold / coal refinery)", () => {
      expect(ja.lands.name(lands.Seisei, 10)).toBe("銅精製場");
      expect(en.lands.name(lands.Seisei, 10)).toBe("Copper Refinery");
      expect(ja.lands.name(lands.Seisei, 30)).toBe("金精製場");
      expect(en.lands.name(lands.Seisei, 30)).toBe("Gold Refinery");
      expect(ja.lands.name(lands.Seisei, 0)).toBe("石炭精製場");
      expect(en.lands.name(lands.Seisei, 0)).toBe("Coal Refinery");
    });

    it("8. Megacity / Megatower / MegaFact / MegaFarm (6 directional suffixes)", () => {
      const dirs: Array<[number, string, string]> = [
        [0, "", ""],
        [1, "−南西", " - SW"],
        [2, "−西", " - W"],
        [3, "−北西", " - NW"],
        [4, "−北東", " - NE"],
        [5, "−東", " - E"],
        [6, "−南東", " - SE"],
      ];
      const kinds: Array<[lands, string, string]> = [
        [lands.Megacity, "巨大都市", "Mega City"],
        [lands.Megatower, "巨大ビル", "Mega Tower"],
        [lands.MegaFact, "巨大工場", "Mega Factory"],
        [lands.MegaFarm, "巨大農場", "Mega Farm"],
      ];
      for (const [kind, baseJa, baseEn] of kinds) {
        for (const [lv, sufJa, sufEn] of dirs) {
          expect(ja.lands.name(kind, lv)).toBe(`${baseJa}${sufJa}`);
          expect(en.lands.name(kind, lv)).toBe(`${baseEn}${sufEn}`);
        }
      }
    });

    it("9. Hugecity (5 districts)", () => {
      const cases: Array<[number, string, string]> = [
        [0, "超巨大都市(中心)", "Huge City (Center)"],
        [50, "超巨大都市(都市)", "Huge City (Urban)"],
        [60, "超巨大都市(工場)", "Huge City (Industrial)"],
        [70, "超巨大都市(商業)", "Huge City (Commercial)"],
        [80, "超巨大都市(農場)", "Huge City (Agricultural)"],
      ];
      for (const [lv, expJa, expEn] of cases) {
        expect(ja.lands.name(lands.Hugecity, lv)).toBe(expJa);
        expect(en.lands.name(lands.Hugecity, lv)).toBe(expEn);
      }
    });

    it("10. Haribote (decoy / monster decoy)", () => {
      applyRuleset("qhako");
      expect(ja.lands.name(lands.Haribote, 0)).toBe("ハリボテ");
      expect(en.lands.name(lands.Haribote, 0)).toBe("Decoy");
      expect(ja.lands.name(lands.Haribote, 705)).toBe("キングいのら");
      expect(en.lands.name(lands.Haribote, 705)).toBe("King Inora");
    });

    it("11. Ships (101..116 including reserve slots 105..106)", () => {
      for (let kind = 101; kind <= 116; kind++) {
        expect(ja.lands.name(kind, 0)).not.toBe("不明");
        expect(en.lands.name(kind, 0)).not.toBe("Unknown");
      }
      expect(ja.lands.name(105, 0)).toBe("予備");
      expect(en.lands.name(105, 0)).toBe("Reserve Ship");
      expect(ja.lands.name(106, 0)).toBe("予備");
      expect(en.lands.name(106, 0)).toBe("Reserve Ship");
    });

    it("12. Fire (S fire station / fire station)", () => {
      expect(ja.lands.name(lands.Fire, 10)).toBe("S消防署");
      expect(en.lands.name(lands.Fire, 10)).toBe("S Fire Station");
      expect(ja.lands.name(lands.Fire, 0)).toBe("消防署");
      expect(en.lands.name(lands.Fire, 0)).toBe("Fire Station");
    });

    it("13. SpaceUnit (4 states)", () => {
      expect(ja.lands.name(lands.SpaceUnit, 20)).toBe("宇宙破壊ユニット");
      expect(en.lands.name(lands.SpaceUnit, 20)).toBe("Space Demolition Unit");
      expect(ja.lands.name(lands.SpaceUnit, 1)).toBe("宇宙建設中ユニット");
      expect(en.lands.name(lands.SpaceUnit, 1)).toBe(
        "Space Unit (Under Construction)",
      );
      expect(ja.lands.name(lands.SpaceUnit, 10)).toBe("宇宙ユニット");
      expect(en.lands.name(lands.SpaceUnit, 10)).toBe("Space Unit");
      expect(ja.lands.name(lands.SpaceUnit, 0)).toBe("宇宙基礎ユニット");
      expect(en.lands.name(lands.SpaceUnit, 0)).toBe("Space Foundation Unit");
    });

    it("14. SpaceCity (village / town / city)", () => {
      expect(ja.lands.name(lands.SpaceCity, 10)).toBe("宇宙村");
      expect(en.lands.name(lands.SpaceCity, 10)).toBe("Space Village");
      expect(ja.lands.name(lands.SpaceCity, 50)).toBe("宇宙町");
      expect(en.lands.name(lands.SpaceCity, 50)).toBe("Space Town");
      expect(ja.lands.name(lands.SpaceCity, 100)).toBe("宇宙都市");
      expect(en.lands.name(lands.SpaceCity, 100)).toBe("Space City");
    });

    it("15. SpaceSatellite (5 satellite types by Math.floor(value / 1000))", () => {
      const cases: Array<[number, string, string]> = [
        [0, "気象衛星", "Weather Satellite"],
        [1000, "観測衛星", "Observation Satellite"],
        [2500, "迎撃衛星", "Interceptor Satellite"],
        [3050, "軍事衛星", "Military Satellite"],
        [4999, "防衛衛星", "Defense Satellite"],
        [9000, "人工衛星", "Satellite"],
      ];
      for (const [lv, expJa, expEn] of cases) {
        expect(ja.lands.name(lands.SpaceSatellite, lv)).toBe(expJa);
        expect(en.lands.name(lands.SpaceSatellite, lv)).toBe(expEn);
      }
    });

    it("defines reserve monuments (4..7)", () => {
      for (const lv of [4, 5, 6, 7]) {
        expect(ja.lands.name(lands.Monument, lv)).toBe("予備記念碑");
        expect(en.lands.name(lands.Monument, lv)).toBe("Reserve Monument");
      }
    });
  });

  describe("prizes 10 and 11", () => {
    it("provides Space Prize (10) and K-Inora Slayer Prize (11) in ja and en", () => {
      expect(ja.prizes[10]).toBe("宇宙賞");
      expect(en.prizes[10]).toBe("Space Prize");
      expect(ja.prizes[11]).toBe("究想いのら賞");
      expect(en.prizes[11]).toBe("K-Inora Slayer Prize");

      const log10Ja = formatLogText(
        encodeLogEvent({
          v: 1,
          kind: "island.prize",
          island: "Alpha",
          prizeKind: 10,
        }),
        ja,
      );
      expect(log10Ja).toContain("宇宙賞");

      const hist11En = formatHistoryText(
        encodeHistoryEvent({
          v: 1,
          kind: "history.prize",
          island: "Alpha",
          prizeKind: 11,
        }),
        en,
      );
      expect(hist11En).toContain("K-Inora Slayer Prize");

      expect(ja.prizes[12]).toBe("怪獣杯");
      expect(en.prizes[12]).toBe("Monster Cup");
      const hist12Ja = formatHistoryText(
        encodeHistoryEvent({
          v: 1,
          kind: "history.prize",
          island: "Alpha",
          prizeKind: 12,
        }),
        ja,
      );
      expect(hist12Ja).toContain("怪獣杯");
      const hist12En = formatHistoryText(
        encodeHistoryEvent({
          v: 1,
          kind: "history.prize",
          island: "Alpha",
          prizeKind: 12,
        }),
        en,
      );
      expect(hist12En).toContain("Monster Cup");
    });
  });

  describe("admin punishment labels alignment with community.ts (0..11)", () => {
    it("matches punish IDs 0..11 in ja and en UI, and keeps legacy names for qhako.event logs", () => {
      expect(ja.ui.loginPage.punishNames).toEqual([
        // Perl hako-make.cgi:1022-1034
        "なし（予約の取り消し）",
        "地震（座標指定）",
        "津波",
        "怪獣（人口条件クリア時のみ）",
        "地盤沈下（面積条件クリア時のみ）",
        "台風",
        "巨大隕石（座標指定）",
        "隕石",
        "噴火（座標指定）",
        "船を強制退避",
        "究想いのら降臨（座標指定）",
        "火災（座標指定）",
      ]);
      expect(en.ui.loginPage.punishNames).toEqual([
        "None (cancel the queued sanction)",
        "Earthquake (at coords)",
        "Tsunami",
        "Monster (only if population condition is met)",
        "Land Subsidence (only if area condition is met)",
        "Typhoon",
        "Huge Meteor (at coords)",
        "Meteor",
        "Eruption (at coords)",
        "Force Ships to Leave",
        "K-Inora Descent (at coords)",
        "Fire (at coords)",
      ]);

      const punish0Ja = formatLogText(
        encodeLogEvent({
          v: 1,
          kind: "qhako.event",
          eventKey: "punish_0",
          island: "Alpha",
        }),
        ja,
      );
      expect(punish0Ja).toContain("資金半減");

      const punish9En = formatLogText(
        encodeLogEvent({
          v: 1,
          kind: "qhako.event",
          eventKey: "punish_9",
          island: "Alpha",
        }),
        en,
      );
      expect(punish9En).toContain("Monster Appearance");
    });
  });

  describe("qhako.event missing event keys", () => {
    it("translates dummyOrder, weatherAbort, colonySss1, colonySss2, fireAutoRecover", () => {
      const keys: Array<[string, string, string]> = [
        ["dummyOrder", "ダミー命令実行", "Dummy Order Executed"],
        ["weatherAbort", "天候不順により中止", "Cancelled due to bad weather"],
        [
          "colonySss1",
          "コロニー落し（SSS1防衛）",
          "Colony Drop (SSS1 Defense)",
        ],
        [
          "colonySss2",
          "コロニー落し（SSS2防衛）",
          "Colony Drop (SSS2 Defense)",
        ],
        [
          "fireAutoRecover",
          "消防署の自動再建を予約",
          "Auto-Rebuild Fire Station Scheduled",
        ],
        [
          "rainForestGrowth",
          "雨のおかげで、木々が潤いました。",
          "thanks to the rain",
        ],
      ];

      for (const [eventKey, expJa, expEn] of keys) {
        const raw = encodeLogEvent({
          v: 1,
          kind: "qhako.event",
          eventKey,
          island: "Alpha",
        });
        const textJa = formatLogText(raw, ja);
        const textEn = formatLogText(raw, en);
        expect(textJa).toContain(expJa);
        expect(textJa).not.toContain(eventKey);
        expect(textEn).toContain(expEn);
        expect(textEn).not.toContain(eventKey);
      }
    });

    it("translates monsterHeal and formats disaster.earthquakeStart with and without epicenter point", () => {
      const healRaw = encodeLogEvent({
        v: 1,
        kind: "qhako.event",
        eventKey: "monsterHeal",
        island: "Alpha",
        point: [3, 4],
      });
      expect(formatLogText(healRaw, ja)).toContain("怪獣の傷回復");
      expect(formatLogText(healRaw, ja)).not.toContain("monsterHeal");
      expect(formatLogText(healRaw, en)).toContain("Monster Full Recovery");
      expect(formatLogText(healRaw, en)).not.toContain("monsterHeal");

      const eqWithPt = encodeLogEvent({
        v: 1,
        kind: "disaster.earthquakeStart",
        island: "Alpha",
        point: [5, 6],
      });
      expect(formatLogText(eqWithPt, ja)).toContain("震源は(5, 6)付近の模様。");
      expect(formatLogText(eqWithPt, en)).toContain(
        "The epicenter appears to be near (5, 6).",
      );

      const eqNoPt = encodeLogEvent({
        v: 1,
        kind: "disaster.earthquakeStart",
        island: "Alpha",
      });
      expect(formatLogText(eqNoPt, ja)).not.toContain("震源は");
      expect(formatLogText(eqNoPt, en)).not.toContain("epicenter");
    });

    it("formats disaster.tsunamiHit separately for partial damage vs collapse in ja and en", () => {
      const damagedRaw = encodeLogEvent({
        v: 1,
        kind: "disaster.tsunamiHit",
        island: "Alpha",
        point: [2, 3],
        landKind: lands.Town,
        landValue: 100,
        damaged: true,
      });
      expect(formatLogText(damagedRaw, ja)).toContain(
        "津波により被害を受けました。",
      );
      expect(formatLogText(damagedRaw, ja)).not.toContain("崩壊しました");
      expect(formatLogText(damagedRaw, en)).toContain(
        "was damaged by the tsunami.",
      );
      expect(formatLogText(damagedRaw, en)).not.toContain("collapsed under");

      const collapsedRaw = encodeLogEvent({
        v: 1,
        kind: "disaster.tsunamiHit",
        island: "Alpha",
        point: [2, 3],
        landKind: lands.Town,
        landValue: 40,
      });
      expect(formatLogText(collapsedRaw, ja)).toContain(
        "津波により崩壊しました。",
      );
      expect(formatLogText(collapsedRaw, ja)).not.toContain("被害を受けました");
      expect(formatLogText(collapsedRaw, en)).toContain(
        "collapsed under the tsunami.",
      );
      expect(formatLogText(collapsedRaw, en)).not.toContain("was damaged by");
    });

    it("formats disaster.typhoonHit separately for damaged/destroyed/shipwrecked/blown in ja and en", () => {
      const damagedRaw = encodeLogEvent({
        v: 1,
        kind: "disaster.typhoonHit",
        island: "Alpha",
        point: [2, 3],
        landKind: lands.Farm,
        landValue: 25,
        outcome: "damaged",
      });
      expect(formatLogText(damagedRaw, ja)).toContain(
        "農場は台風で被害を受けました。",
      );
      expect(formatLogText(damagedRaw, ja)).not.toContain("飛ばされました");
      expect(formatLogText(damagedRaw, en)).toContain(
        "was damaged by the typhoon.",
      );

      const destroyedRaw = encodeLogEvent({
        v: 1,
        kind: "disaster.typhoonHit",
        island: "Alpha",
        point: [2, 4],
        landKind: lands.Breakwater,
        landValue: 0,
        outcome: "destroyed",
      });
      expect(formatLogText(destroyedRaw, ja)).toContain(
        "防波堤は台風で破壊されました。",
      );
      expect(formatLogText(destroyedRaw, en)).toContain(
        "was destroyed by the typhoon.",
      );

      const shipwreckedRaw = encodeLogEvent({
        v: 1,
        kind: "disaster.typhoonHit",
        island: "Alpha",
        point: [2, 5],
        landKind: lands.FishSShip,
        landValue: 1001,
        outcome: "shipwrecked",
      });
      expect(formatLogText(shipwreckedRaw, ja)).toContain(
        "小型漁船は台風で難破しました。",
      );
      expect(formatLogText(shipwreckedRaw, en)).toContain(
        "was shipwrecked by the typhoon.",
      );

      const blownRaw = encodeLogEvent({
        v: 1,
        kind: "disaster.typhoonHit",
        island: "Alpha",
        point: [2, 6],
        landKind: lands.Farm,
        landValue: 10,
      });
      expect(formatLogText(blownRaw, ja)).toContain(
        "農場は台風で飛ばされました。",
      );
      expect(formatLogText(blownRaw, en)).toContain(
        "was blown away by the typhoon.",
      );
    });
  });

  describe("command names match Perl init-game.cgi @HcomName (w1_03)", () => {
    it("keeps ja.commands and coms.coms synchronized for every command id", () => {
      for (const def of Object.values(coms.coms)) {
        expect(ja.commands[def.id]).toBe(def.name);
      }
    });

    it("matches init-game.cgi @HcomName for qhako and unified command names", () => {
      const expected: Array<[number, string]> = [
        // 整地・開発・運営系
        [coms.coms.prepare.id, "整地"],
        [coms.coms.prepare2.id, "地ならし"],
        [coms.coms.reclaim2.id, "高速埋め立て"],
        [coms.coms.destroy2.id, "高速掘削"],
        [coms.coms.bank.id, "銀行投資"],
        [coms.coms.warp.id, "転移装置建設"],
        [coms.coms.deathtrap.id, "デストラップ建設"],
        [coms.coms.myhome.id, "マイホーム建設"],
        [coms.coms.flower.id, "お花を植える"],
        [coms.coms.sell.id, "食料売却"],
        [coms.coms.food.id, "食料援助"],
        // 船・資源取引系
        [coms.coms.shipBuild.id, "造船"],
        [coms.coms.shipOrder.id, "船指令変更"],
        [coms.coms.shipOrderAll.id, "船全体移動"],
        [coms.coms.shipSell.id, "船売却"],
        [coms.coms.sellOil.id, "原油売却"],
        [coms.coms.aidOil.id, "原油援助"],
        [coms.coms.buyOil.id, "原油購入"],
        // 怪獣育成系
        [coms.coms.monsEgg.id, "怪獣エッグ購入"],
        [coms.coms.monsTrain.id, "怪獣模擬訓練"],
        [coms.coms.monsFeed.id, "怪獣に餌"],
        [coms.coms.monsEnsei.id, "怪獣遠征"],
        [coms.coms.monsTettai.id, "怪獣撤退"],
        [coms.coms.monsEsaAid.id, "怪獣餌譲渡"],
        [coms.coms.monsAid.id, "怪獣譲渡"],
        [coms.coms.monsSell.id, "怪獣売却"],
        // 宇宙・海域系
        [coms.coms.spaceLaunch.id, "宇宙ユニット建設"],
        [coms.coms.spaceFarm.id, "宇宙農場建設"],
        [coms.coms.spaceFood.id, "宇宙食料打上げ"],
        [coms.coms.spaceFactory.id, "宇宙工場建設"],
        [coms.coms.spaceBase.id, "宇宙ミ基地建設"],
        [coms.coms.spaceDefence.id, "宇宙防衛施設建設"],
        [coms.coms.spaceMissile.id, "宇宙ミサイル発射"],
        [coms.coms.spaceOccupy.id, "宇宙占領"],
        [coms.coms.spaceDestroy.id, "宇宙ユニット破壊"],
        [coms.coms.spaceMissileGM.id, "宇宙誘導ミサイル発射"],
        [coms.coms.spaceMissilePP.id, "宇宙PPミサイル発射"],
        [coms.coms.spaceMissileMGM.id, "宇宙怪獣誘導弾発射"],
        [coms.coms.spacePioneer.id, "宇宙入植"],
        [coms.coms.oceanMissileNM.id, "海域ミサイル"],
        [coms.coms.oceanMissilePP.id, "海域PPミサイル"],
        [coms.coms.oceanMissileST.id, "海域SPPミサイル"],
      ];

      for (const [id, name] of expected) {
        expect(ja.commands[id]).toBe(name);
        expect(coms.comFromId(id)?.name).toBe(name);
      }
    });
  });
});
