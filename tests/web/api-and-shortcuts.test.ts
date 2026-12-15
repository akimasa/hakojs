import { describe, expect, it } from "vitest";
import coms from "../../src/core/coms";
import { lands as Lands } from "../../src/core/lands";
import { getLocale, type LogPart } from "../../src/i18n";

function renderLogPartsText(parts: LogPart[]): string {
  return parts.map((p) => (typeof p === "string" ? p : p.text)).join("");
}

import { isPopupCommandHidden } from "../../src/web/components/CommandPopupMenu";
import {
  formatIslandScale,
  type LandCell,
  type SummarySettings,
} from "../../src/web/lib/api";
import {
  applyAutoCutCommand,
  applyAutoWasteCommand,
  BUY_COMMAND_IDS,
  filterCommandsByCategory,
  isBuyCommand,
  makeEmptyCommand,
  POPUP_BUILD_DIVIDER_AFTER_ID,
  POPUP_QHAKO_BUILD_IDS,
  POPUP_QHAKO_DEVELOP_IDS,
} from "../../src/web/lib/commandEditor";
import { getLandMeta } from "../../src/web/lib/landMeta";

const ja = getLocale("ja");
const en = getLocale("en");

describe("Agent 08 qhako 5.54 parity (Group 1: i18n, GhostShip image, shortcuts)", () => {
  it("resolves SpaceSatellite names for both 0..4 and >=1000 values in ja and en", () => {
    const expectedJa = [
      "気象衛星",
      "観測衛星",
      "迎撃衛星",
      "軍事衛星",
      "防衛衛星",
    ];
    const expectedEn = [
      "Weather Satellite",
      "Observation Satellite",
      "Interceptor Satellite",
      "Military Satellite",
      "Defense Satellite",
    ];
    for (let i = 0; i < 5; i++) {
      expect(ja.lands.name(Lands.SpaceSatellite, i)).toBe(expectedJa[i]);
      expect(en.lands.name(Lands.SpaceSatellite, i)).toBe(expectedEn[i]);
      expect(ja.lands.name(Lands.SpaceSatellite, i * 1000 + 50)).toBe(
        expectedJa[i],
      );
      expect(en.lands.name(Lands.SpaceSatellite, i * 1000 + 50)).toBe(
        expectedEn[i],
      );
    }
    expect(ja.lands.name(Lands.SpaceSatellite, 9000)).toBe("人工衛星");
    expect(en.lands.name(Lands.SpaceSatellite, 9000)).toBe("Satellite");
  });

  it("does not hardcode 150万人 / 1.5M for expoAward and supports milestone amounts", () => {
    const genericJa = renderLogPartsText(
      ja.logs["qhako.event"]({
        v: 1,
        kind: "qhako.event",
        island: "テスト",
        eventKey: "expoAward",
      }),
    );
    expect(genericJa).not.toContain("150万人");
    expect(genericJa).toContain("博覧会");

    const genericEn = renderLogPartsText(
      en.logs["qhako.event"]({
        v: 1,
        kind: "qhako.event",
        island: "Test",
        eventKey: "expoAward",
      }),
    );
    expect(genericEn).not.toContain("1.5M");
    expect(genericEn).toContain("Expo");

    const stage30Ja = renderLogPartsText(
      ja.logs["qhako.event"]({
        v: 1,
        kind: "qhako.event",
        island: "テスト",
        eventKey: "expoAward",
        amount: 3000,
      }),
    );
    expect(stage30Ja).toContain("30万人");

    const stage50En = renderLogPartsText(
      en.logs["qhako.event"]({
        v: 1,
        kind: "qhako.event",
        island: "Test",
        eventKey: "expoAward",
        amount: 5000,
      }),
    );
    expect(stage50En).toContain("500K");
  });

  it("translates previously missing qhako.event, shipEvent, oceanEvent, spaceEvent, and resourceTrade keys", () => {
    const eventKeys = [
      "exchangeSellerAbandoned",
      "exchangeBidderAbandoned",
      "exchangeDefault",
      "exchangeSettled",
      "exchangeExpired",
      "tournament_advance",
      "tournament_lose_out",
      "meteoIntercepted",
      "sss1",
      "sss2",
      "sss2Blocked",
      "unProtected",
      "stCaughtReveal",
      "monsterCounterHugeMeteo",
      "monsterCounterMeteo",
      "balloonMeteo",
      "spyFail",
      "spyArson",
      "spyFoil",
      "reconBase",
      "reconSpot",
      "reconHaribote",
      "reconHariboteInora",
      "noSpacePrize",
      "invalidSMonster",
      "sendSMonsterArrive",
      "manipulateMonster",
      "manipulateMonsterST",
      "possessDisarm",
      "unShipKill",
      "shipWreck",
      "kinoraDefeated",
      "kinoraJump",
      "kinoraFly",
      "kinoraArrive",
    ];
    for (const eventKey of eventKeys) {
      const jaText = renderLogPartsText(
        ja.logs["qhako.event"]({
          v: 1,
          kind: "qhako.event",
          island: "テスト",
          eventKey,
        }),
      );
      const enText = renderLogPartsText(
        en.logs["qhako.event"]({
          v: 1,
          kind: "qhako.event",
          island: "Test",
          eventKey,
        }),
      );
      expect(jaText).not.toContain(eventKey);
      expect(enText).not.toContain(eventKey);
    }

    for (const shipKey of [
      "appear",
      "appeared",
      "left",
      "evacuated",
      "returned",
      "unShipKill",
      "shipWreck",
      "warped",
      "orderChanged",
      "deathtrapSunk",
      "probeOilFound",
      "pirateSink",
      "pirateHijack",
      "icebergSink",
      "captured",
      "sold",
      "built",
      "plundered",
      "monsterHit",
      "monsterKilled",
      "dispatched",
    ]) {
      const jaParts = ja.logs["qhako.shipEvent"]({
        v: 1,
        kind: "qhako.shipEvent",
        island: "テスト",
        point: [1, 2],
        shipKind: Lands.Pirate,
        eventKey: shipKey,
      });
      const enParts = en.logs["qhako.shipEvent"]({
        v: 1,
        kind: "qhako.shipEvent",
        island: "Test",
        point: [1, 2],
        shipKind: Lands.Pirate,
        eventKey: shipKey,
      });
      expect(renderLogPartsText(jaParts)).not.toContain(shipKey);
      if (/[A-Z]/.test(shipKey)) {
        expect(renderLogPartsText(enParts)).not.toContain(shipKey);
      }
      expect(
        jaParts.some((p) => typeof p !== "string" && p.style === "point"),
      ).toBe(false);
      expect(
        enParts.some((p) => typeof p !== "string" && p.style === "point"),
      ).toBe(false);
    }

    expect(
      renderLogPartsText(
        en.logs["qhako.shipEvent"]({
          v: 1,
          kind: "qhako.shipEvent",
          island: "Test",
          point: [0, 3],
          shipKind: Lands.BalloonS,
          eventKey: "left",
        }),
      ),
    ).toBe("Sea Balloon left the waters of Test Island (0, 3).");

    // Perl hako-turn.cgi:8172-8175 (logShipCome) 準拠の艦船出現文面・座標色(.name)
    for (const appearKey of ["appear", "appeared"]) {
      const balloonParts = ja.logs["qhako.shipEvent"]({
        v: 1,
        kind: "qhako.shipEvent",
        island: "ランゲルハンス",
        point: [7, 2],
        shipKind: Lands.BalloonS,
        eventKey: appearKey,
      });
      expect(renderLogPartsText(balloonParts)).toBe(
        "ランゲルハンス島(7, 2)に海風船出現！！",
      );
      expect(balloonParts).toEqual([
        { style: "name", text: "ランゲルハンス島(7, 2)" },
        "に",
        { style: "bold", text: "海風船" },
        "出現！！",
      ]);
    }
    const ghostParts = ja.logs["qhako.shipEvent"]({
      v: 1,
      kind: "qhako.shipEvent",
      island: "ランゲルハンス",
      point: "hidden",
      shipKind: Lands.GhostShip,
      eventKey: "appeared",
    });
    expect(renderLogPartsText(ghostParts)).toBe(
      "ランゲルハンス島(?, ?)に幽霊船出現！！",
    );
    expect(ghostParts[0]).toEqual({
      style: "name",
      text: "ランゲルハンス島(?, ?)",
    });

    // Perl hako-turn.cgi:8183-8186, 10629, 10674 (logShipDis) 準拠の領海離脱・撤退文面
    for (const leaveKey of ["left", "evacuated"]) {
      const leftParts = ja.logs["qhako.shipEvent"]({
        v: 1,
        kind: "qhako.shipEvent",
        island: "ランゲルハンス",
        point: [0, 3],
        shipKind: Lands.BalloonS,
        eventKey: leaveKey,
      });
      expect(renderLogPartsText(leftParts)).toBe(
        "ランゲルハンス島(0, 3)の海風船が島の領海から離れていきました。",
      );
      expect(leftParts).toEqual([
        { style: "name", text: "ランゲルハンス島(0, 3)" },
        "の",
        { style: "bold", text: "海風船" },
        "が島の領海から離れていきました。",
      ]);
    }

    // Perl 準拠のその他艦船ログ文面（生還・国連成敗・遭難・デストラップ・油田発見・乗っ取り・指令変更・略奪・転移・造船・売却・怪獣攻撃）
    expect(
      renderLogPartsText(
        ja.logs["qhako.shipEvent"]({
          v: 1,
          kind: "qhako.shipEvent",
          island: "ランゲルハンス",
          point: [2, 4],
          shipKind: Lands.AegisShip,
          eventKey: "returned",
        }),
      ),
    ).toBe("ランゲルハンス島(2, 4)にイージス艦が、帰ってきました！！");

    expect(
      renderLogPartsText(
        ja.logs["qhako.shipEvent"]({
          v: 1,
          kind: "qhako.shipEvent",
          island: "ランゲルハンス",
          point: [1, 1],
          shipKind: Lands.Pirate,
          eventKey: "unShipKill",
        }),
      ),
    ).toBe(
      "ランゲルハンス島(1, 1)地点の海賊船は、国連軍によって成敗されました。",
    );

    expect(
      renderLogPartsText(
        ja.logs["qhako.shipEvent"]({
          v: 1,
          kind: "qhako.shipEvent",
          island: "ランゲルハンス",
          point: [1, 1],
          shipKind: Lands.FishSShip,
          eventKey: "shipWreck",
        }),
      ),
    ).toBe(
      "ランゲルハンス島(1, 1)地点の小型漁船は、保有島が存在しない為遭難しました。",
    );

    expect(
      renderLogPartsText(
        ja.logs["qhako.shipEvent"]({
          v: 1,
          kind: "qhako.shipEvent",
          island: "ランゲルハンス",
          point: [3, 5],
          shipKind: Lands.Pirate,
          eventKey: "deathtrapSunk",
          landKind: Lands.Oil,
          landValue: 6,
        }),
      ),
    ).toBe(
      "海賊船がランゲルハンス島(3, 5)の海底デストラップへ到達、海底デストラップが作動し海賊船は撃沈しました！！",
    );

    expect(
      renderLogPartsText(
        ja.logs["qhako.shipEvent"]({
          v: 1,
          kind: "qhako.shipEvent",
          island: "ランゲルハンス",
          point: [4, 6],
          shipKind: Lands.ProbeShip,
          eventKey: "probeOilFound",
        }),
      ),
    ).toBe("ランゲルハンス島(4, 6)で油田が発見されたようです。");

    expect(
      renderLogPartsText(
        ja.logs["qhako.shipEvent"]({
          v: 1,
          kind: "qhako.shipEvent",
          island: "ランゲルハンス",
          target: "相手",
          point: [2, 3],
          shipKind: Lands.FishSShip,
          eventKey: "pirateHijack",
        }),
      ),
    ).toBe(
      "ランゲルハンス島(2, 3)の小型漁船が海賊襲来により相手島に乗っ取られました。",
    );

    expect(
      renderLogPartsText(
        ja.logs["qhako.shipEvent"]({
          v: 1,
          kind: "qhako.shipEvent",
          island: "ランゲルハンス",
          point: [2, 3],
          shipKind: Lands.AegisShip,
          eventKey: "orderChanged",
          order: 4,
        }),
      ),
    ).toBe("ランゲルハンス島(2, 3)のイージス艦の指令を攻撃に変更しました。");

    expect(
      renderLogPartsText(
        ja.logs["qhako.shipEvent"]({
          v: 1,
          kind: "qhako.shipEvent",
          island: "ランゲルハンス",
          point: [5, 5],
          shipKind: Lands.Pirate,
          eventKey: "plundered",
          landKind: Lands.Oil,
          landValue: 10,
        }),
      ),
    ).toBe(
      "ランゲルハンス島(5, 5)の海底農場付近に海賊船が移動しました。その際に略奪を行い海底農場は破壊されました。",
    );

    expect(
      renderLogPartsText(
        ja.logs["qhako.shipEvent"]({
          v: 1,
          kind: "qhako.shipEvent",
          island: "送り元",
          target: "送り先",
          point: [6, 7],
          shipKind: Lands.Pirate,
          eventKey: "warped",
        }),
      ),
    ).toBe(
      "送り先島(6, 7)地点の空間が歪み、突然海賊船が出現しました。どうやら送り元島産のようです。",
    );

    expect(
      renderLogPartsText(
        ja.logs["qhako.shipEvent"]({
          v: 1,
          kind: "qhako.shipEvent",
          island: "ランゲルハンス",
          point: [3, 3],
          shipKind: Lands.MonsShip,
          eventKey: "built",
        }),
      ),
    ).toBe("ランゲルハンス島(3, 3)で海獣掃討艇造船が行われました。");

    expect(
      renderLogPartsText(
        ja.logs["qhako.shipEvent"]({
          v: 1,
          kind: "qhako.shipEvent",
          island: "ランゲルハンス",
          point: [3, 3],
          shipKind: Lands.FishSShip,
          eventKey: "sold",
        }),
      ),
    ).toBe("ランゲルハンス島(3, 3)の船が売却されました。");

    expect(
      renderLogPartsText(
        ja.logs["qhako.shipEvent"]({
          v: 1,
          kind: "qhako.shipEvent",
          island: "ランゲルハンス",
          point: [4, 4],
          shipKind: Lands.AegisShip,
          eventKey: "monsterKilled",
          monsterKind: 1,
        }),
      ),
    ).toBe(
      "ランゲルハンス島(4, 4)の怪獣いのらは、どこからかの攻撃により消滅したようです。",
    );

    // Perl 準拠: ログ中の座標は style="point" ではなく style="name" で描画されること
    const coordLogSamples = [
      ja.logs["command.cancel.landFail"]({
        v: 1,
        kind: "command.cancel.landFail",
        island: "テスト",
        comId: 1,
        point: [2, 3],
        landKind: Lands.Sea,
        landValue: 0,
      }),
      ja.logs["command.cancel.noLandAround"]({
        v: 1,
        kind: "command.cancel.noLandAround",
        island: "テスト",
        comId: 3,
        point: [2, 3],
        requiredTerrain: "land",
      }),
      ja.logs["qhako.recon"]({
        v: 1,
        kind: "qhako.recon",
        island: "自",
        target: "相手",
        point: [4, 5],
        bases: 1,
        traps: 2,
      }),
      ja.logs["qhako.oceanEvent"]({
        v: 1,
        kind: "qhako.oceanEvent",
        island: "海域",
        eventKey: "monsterCome",
        point: [3, 4],
        monsterKind: 9,
      }),
      ja.logs["qhako.spaceEvent"]({
        v: 1,
        kind: "qhako.spaceEvent",
        island: "宇宙",
        eventKey: "spaceMonsterCome",
        point: [5, 6],
        monsterKind: 1,
      }),
    ];
    for (const parts of coordLogSamples) {
      expect(
        parts.some((p) => typeof p !== "string" && p.style === "point"),
      ).toBe(false);
      expect(
        parts.some(
          (p) =>
            typeof p !== "string" && p.style === "name" && p.text.includes("("),
        ),
      ).toBe(true);
    }

    // Perl hako-turn.cgi:4760, 4765 (logEvent2) 準拠の洪水・日照り文面
    const droughtParts = ja.logs["qhako.event"]({
      v: 1,
      kind: "qhako.event",
      island: "なつかしすぎ",
      eventKey: "drought",
      amount: 0,
    });
    expect(renderLogPartsText(droughtParts)).toBe(
      "なつかしすぎ島で日照りが発生！！いろんな被害が出ました。",
    );
    expect(droughtParts).toContainEqual({
      style: "disaster",
      text: "日照りが発生！！",
    });

    const floodParts = ja.logs["qhako.event"]({
      v: 1,
      kind: "qhako.event",
      island: "なつかしすぎ",
      eventKey: "flood",
      amount: 120,
    });
    expect(renderLogPartsText(floodParts)).toBe(
      "なつかしすぎ島で洪水が発生！！島の人口が減りました。",
    );
    expect(floodParts).toContainEqual({
      style: "disaster",
      text: "洪水が発生！！",
    });

    // Perl hako-turn.cgi:4787-4826 準拠の良性ランダムイベント（プレゼント発見）文面
    expect(
      renderLogPartsText(
        ja.logs["qhako.event"]({
          v: 1,
          kind: "qhako.event",
          island: "なつかしすぎ",
          eventKey: "giftFound",
          amount: 1,
        }),
      ),
    ).toBe(
      "なつかしすぎ島で、大陸のゼネコンからスタジアム建設資金を寄付され、観光客が集まりました。",
    );
    expect(
      renderLogPartsText(
        ja.logs["qhako.event"]({
          v: 1,
          kind: "qhako.event",
          island: "なつかしすぎ",
          eventKey: "giftFound",
          amount: 10,
        }),
      ),
    ).toBe("なつかしすぎ島に翼竜が出現！！観光客が集まりました。");

    // Perl hako-turn.cgi:8281-8283 (logMonsMoveSpace2) 準拠の海域・宇宙怪獣移動文面
    const oceanMoveParts = ja.logs["qhako.oceanEvent"]({
      v: 1,
      kind: "qhako.oceanEvent",
      island: "海域",
      eventKey: "monsterMove",
      point: [5, 9],
      monsterKind: 9,
    });
    expect(renderLogPartsText(oceanMoveParts)).toBe(
      "海域(5, 9)に怪獣シーいのらが移動しました。",
    );
    expect(oceanMoveParts).toContainEqual({
      style: "bold",
      text: "怪獣シーいのら",
    });
    expect(renderLogPartsText(oceanMoveParts)).not.toContain("海域島");

    // Perl hako-turn.cgi:8260-8269, 8285-8293 準拠の海域・宇宙怪獣出現・到達文面
    const oceanComeParts = ja.logs["qhako.oceanEvent"]({
      v: 1,
      kind: "qhako.oceanEvent",
      island: "海域",
      eventKey: "monsterCome",
      point: [10, 2],
      monsterKind: 21,
    });
    expect(renderLogPartsText(oceanComeParts)).toBe(
      "海域に怪獣シーゴースト出現！！(10, 2)の海が跡形も無く破壊されました。",
    );
    expect(oceanComeParts).toContainEqual({
      style: "bold",
      text: "怪獣シーゴースト",
    });

    const spaceComeParts = ja.logs["qhako.spaceEvent"]({
      v: 1,
      kind: "qhako.spaceEvent",
      island: "宇宙",
      eventKey: "spaceMonsterCome",
      point: [3, 4],
      monsterKind: 32,
    });
    expect(renderLogPartsText(spaceComeParts)).toMatch(
      /^宇宙に怪獣.+出現！！\(3, 4\)の宇宙都市が跡形も無く破壊されました。$/,
    );

    const spaceEarthParts = ja.logs["qhako.spaceEvent"]({
      v: 1,
      kind: "qhako.spaceEvent",
      island: "宇宙",
      eventKey: "spaceMonsterEarthAttack",
      point: [5, 5],
      monsterKind: 32,
    });
    expect(renderLogPartsText(spaceEarthParts)).toMatch(
      /^怪獣.+が宇宙\(5, 5\)の地球の引力に引きずり込まれ跡形も無く消え去りました。$/,
    );

    const spaceDefParts = ja.logs["qhako.spaceEvent"]({
      v: 1,
      kind: "qhako.spaceEvent",
      island: "宇宙",
      eventKey: "spaceDefenceSelfDestruct",
      point: [6, 7],
      monsterKind: 32,
    });
    expect(renderLogPartsText(spaceDefParts)).toMatch(
      /^怪獣.+が宇宙\(6, 7\)の宇宙防衛施設へ到達、宇宙防衛施設の自爆装置が作動！！$/,
    );

    for (const oceanKey of ["shieldHit", "playerHit"]) {
      const jaText = renderLogPartsText(
        ja.logs["qhako.oceanEvent"]({
          v: 1,
          kind: "qhako.oceanEvent",
          island: "テスト",
          eventKey: oceanKey,
        }),
      );
      expect(jaText).not.toContain(oceanKey);
    }

    for (const spaceKey of [
      "wideDamageSpace",
      "wideDamageSpaceVoid",
      "wideDamageSpaceShatter",
      "noSpacePrize",
      "solarWindAbort",
      "solarWindEnd",
      "satelliteFall",
    ]) {
      const jaText = renderLogPartsText(
        ja.logs["qhako.spaceEvent"]({
          v: 1,
          kind: "qhako.spaceEvent",
          island: "テスト",
          eventKey: spaceKey,
        }),
      );
      expect(jaText).not.toContain(spaceKey);
    }

    const oilTradeJa = renderLogPartsText(
      ja.logs["qhako.resourceTrade"]({
        v: 1,
        kind: "qhako.resourceTrade",
        island: "テスト",
        resource: "oil",
        action: "sell",
        amount: 20,
      }),
    );
    expect(oilTradeJa).toContain("原油");
    expect(oilTradeJa).toContain("20万バレル");

    const weaponTradeJa = renderLogPartsText(
      ja.logs["qhako.resourceTrade"]({
        v: 1,
        kind: "qhako.resourceTrade",
        island: "テスト",
        resource: "weapon",
        action: "buy",
        amount: 5,
      }),
    );
    expect(weaponTradeJa).toContain("兵器");
    expect(weaponTradeJa).toContain("5万トン");
  });

  it("aligns shortcut legend with actual bindings in ja and en", () => {
    const jaJoined = ja.ui.loginPage.shortcutLines.join("\n");
    expect(jaJoined).toContain("-=行挿入");
    expect(jaJoined).toContain(".=行削除");
    expect(jaJoined).toContain("P=プレゼント建設");
    expect(jaJoined).toContain("Y=怪獣誘導弾発射");

    const enJoined = en.ui.loginPage.shortcutLines.join("\n");
    expect(enJoined).toContain("-=Insert Row");
    expect(enJoined).toContain(".=Delete Row");
    expect(enJoined).toContain("P=Build Present");
    expect(enJoined).toContain("Y=Monster Lure");
  });

  it("renders GhostShip with land0.gif matching Perl init-game.cgi:629", () => {
    const metaJa = getLandMeta(
      { kind: Lands.GhostShip, value: 1001 },
      { ruleset: "qhako" } as SummarySettings,
      ja,
    );
    expect(metaJa.image).toBe("/img/land0.gif");
    expect(metaJa.alt).toBe("海");
  });

  it("provides Japanese traditional month names, resource unit formatters, space particles, and ranking labels", () => {
    expect(ja.format.seasonMonth(1)).toBe("睦月");
    expect(ja.format.seasonMonth(6)).toBe("水無月");
    expect(ja.format.seasonMonth(12)).toBe("師走");
    expect(en.format.seasonMonth(1)).toBe("January");
    expect(en.format.seasonMonth(12)).toBe("December");

    expect(ja.format.ore(15)).toBe("15トン");
    expect(ja.format.oil(12)).toBe("12万バレル");
    expect(ja.format.arms(8)).toBe("8万トン");

    expect(
      renderLogPartsText(
        ja.ui.loginPage.formatSlotSpace("宇宙", 3, 4, "宇宙農場", "で"),
      ),
    ).toBe("宇宙(3, 4)で宇宙農場");
    expect(
      renderLogPartsText(
        ja.ui.loginPage.formatSlotSpace("宇宙", 3, 4, "人工衛星打上げ", "に"),
      ),
    ).toBe("宇宙(3, 4)に人工衛星打上げ");

    expect(ja.ui.loginPage.presentBuildLabel("公園")).toBe("公園建設");
    expect(ja.ui.loginPage.presentAidLabel("公園", 2)).toBe("公園譲渡(2)");
    expect(ja.ui.loginPage.noPresents).toBe("プレゼントはありません。");
    expect(ja.ui.rankingPage.monsterKillCountLabel).toBe("撃退数");
  });
});

describe("Agent 08 qhako 5.54 parity (Group 2: commandEditor & api.ts)", () => {
  it("filters applyAutoCutCommand by forest tree count (lv <= arg, 0 -> 1) instead of tile count", () => {
    const size = 3;
    const grid: LandCell[][] = Array.from({ length: size }, () =>
      Array.from({ length: size }, () => ({ kind: Lands.Plains, value: 0 })),
    );
    grid[0][0] = { kind: Lands.Forest, value: 1 };
    grid[0][1] = { kind: Lands.Forest, value: 5 };
    grid[0][2] = { kind: Lands.Forest, value: 10 };
    grid[1][0] = { kind: Lands.Forest, value: 50 };

    const base = Array.from({ length: 10 }, () =>
      makeEmptyCommand(coms.coms.donothing.id),
    );

    // arg = 0 -> Perl treats as 1 (only lv <= 1)
    const cut0 = applyAutoCutCommand(
      base,
      0,
      grid,
      size,
      coms.coms.selltree.id,
      () => 0.5,
      0,
    );
    const cmds0 = cut0.commands.filter((c) => c.kind === coms.coms.selltree.id);
    expect(cmds0).toHaveLength(1);
    expect(cmds0[0]).toMatchObject({ x: 0, y: 0 });

    // arg = 10 -> matches all 3 forests with lv <= 10 (not sliced to 10 tiles, excludes lv=50)
    const cut10 = applyAutoCutCommand(
      base,
      0,
      grid,
      size,
      coms.coms.selltree.id,
      () => 0.5,
      10,
    );
    const cmds10 = cut10.commands.filter(
      (c) => c.kind === coms.coms.selltree.id,
    );
    expect(cmds10).toHaveLength(3);
    expect(cmds10.some((c) => c.x === 1 && c.y === 0)).toBe(false);

    // undefined -> matches all 4 forests
    const cutAll = applyAutoCutCommand(
      base,
      0,
      grid,
      size,
      coms.coms.selltree.id,
      () => 0.5,
    );
    expect(
      cutAll.commands.filter((c) => c.kind === coms.coms.selltree.id),
    ).toHaveLength(4);
  });

  it("includes Meisai Inora (monster kind=26) as disguised Waste in applyAutoWasteCommand while protecting hot springs and other monsters", () => {
    const size = 3;
    const grid: LandCell[][] = Array.from({ length: size }, () =>
      Array.from({ length: size }, () => ({ kind: Lands.Plains, value: 0 })),
    );
    grid[0][0] = { kind: Lands.Waste, value: 0 };
    grid[0][1] = { kind: Lands.Waste, value: 12 }; // 温泉 (保護)
    grid[1][0] = { kind: Lands.Monster, value: 2605 }; // 迷彩いのら (kind=26 -> 荒地擬態)
    grid[1][1] = { kind: Lands.Monster, value: 105 }; // 通常怪獣 (対象外)

    const base = Array.from({ length: 5 }, () =>
      makeEmptyCommand(coms.coms.donothing.id),
    );
    const res = applyAutoWasteCommand(
      base,
      0,
      grid,
      size,
      coms.coms.prepare.id,
      () => 0.5,
    );
    const prepCmds = res.commands.filter(
      (c) => c.kind === coms.coms.prepare.id,
    );
    expect(prepCmds).toHaveLength(2);
    expect(prepCmds.some((c) => c.x === 0 && c.y === 0)).toBe(true);
    expect(prepCmds.some((c) => c.x === 1 && c.y === 0)).toBe(true);
    expect(prepCmds.some((c) => c.x === 0 && c.y === 1)).toBe(false);
    expect(prepCmds.some((c) => c.x === 1 && c.y === 1)).toBe(false);
  });

  it("excludes resource buy commands when disableBuyCommand ($Hbuycommand) is enabled and aligns popup develop/build groups", () => {
    expect(BUY_COMMAND_IDS.has(107)).toBe(true);
    expect(BUY_COMMAND_IDS.has(108)).toBe(true);
    expect(BUY_COMMAND_IDS.has(109)).toBe(true);
    expect(isBuyCommand(107)).toBe(true);
    expect(isBuyCommand(101)).toBe(false);

    const allCmds = Object.values(coms.coms);
    const withoutBuy = filterCommandsByCategory(allCmds, "all", {
      disableBuyCommand: true,
    });
    expect(withoutBuy.some((c) => isBuyCommand(c.id))).toBe(false);

    const withBuy = filterCommandsByCategory(allCmds, "all", {
      disableBuyCommand: false,
    });
    expect(withBuy.some((c) => isBuyCommand(c.id))).toBe(true);
    expect(
      filterCommandsByCategory(allCmds, "manage", {
        disableBuyCommand: true,
      }).some((c) => isBuyCommand(c.id)),
    ).toBe(false);
    expect(isPopupCommandHidden(107, { disableBuyCommand: true })).toBe(true);
    expect(isPopupCommandHidden(108, { disableBuyCommand: true })).toBe(true);
    expect(isPopupCommandHidden(109, { disableBuyCommand: true })).toBe(true);
    expect(isPopupCommandHidden(101, { disableBuyCommand: true })).toBe(false);
    expect(isPopupCommandHidden(107, { disableBuyCommand: false })).toBe(false);

    expect(POPUP_QHAKO_DEVELOP_IDS).toContain(coms.coms.plant.id);
    expect(POPUP_QHAKO_DEVELOP_IDS).toContain(coms.coms.farm.id);
    expect(POPUP_QHAKO_DEVELOP_IDS).toContain(coms.coms.factory.id);
    expect(POPUP_QHAKO_DEVELOP_IDS).toContain(coms.coms.mountain.id);
    expect(POPUP_QHAKO_BUILD_IDS).not.toContain(coms.coms.haribote.id);
    expect(POPUP_QHAKO_BUILD_IDS).not.toContain(coms.coms.police.id);
    expect(POPUP_QHAKO_BUILD_IDS).not.toContain(coms.coms.myhome.id);
    expect(POPUP_QHAKO_BUILD_IDS).not.toContain(coms.coms.ugBuild.id);
    expect(POPUP_BUILD_DIVIDER_AFTER_ID).toBe(coms.coms.sfarm.id);
  });

  it("adds port scale into industry/factory scale in formatIslandScale (Perl hako-top.cgi:366)", () => {
    const withPort = formatIslandScale(
      { farm: 10, factory: 20, mountain: 5, port: 15 },
      ja,
    );
    expect(withPort.farm).toBe("10000人");
    expect(withPort.factory).toBe("35000人");
    expect(withPort.industry).toBe("35000人");
    expect(withPort.port).toBe("15000人");
    expect(withPort.mountain).toBe("5000人");

    const withoutPort = formatIslandScale(
      { farm: 0, factory: 12, mountain: 0 },
      ja,
    );
    expect(withoutPort.factory).toBe("12000人");
    expect(withoutPort.industry).toBe("12000人");
    expect(withoutPort.port).toBe("保有せず");
  });
});
