import { describe, expect, it } from "vitest";
import Log from "../../src/core/Log";
import { lands } from "../../src/core/lands";
import { formatPublicMoney } from "../../src/core/queries";
import settings from "../../src/core/settings";
import {
  en,
  encodeHistoryEvent,
  encodeLogEvent,
  formatHistoryParts,
  formatHistoryText,
  formatLogParts,
  formatLogText,
  getAvailableLocales,
  getLocale,
  type HistoryEvent,
  ja,
  type LocaleBundle,
  type LogEvent,
  parseHistoryEvent,
  parseLogEvent,
  registerLocale,
  resolveLocale,
} from "../../src/i18n/index";

const ALL_LOG_EVENTS: LogEvent[] = [
  { v: 1, kind: "command.cancel.noMoney", island: "Alpha", comId: 1 },
  { v: 1, kind: "command.cancel.noFood", island: "Alpha", comId: 42 },
  {
    v: 1,
    kind: "command.cancel.landFail",
    island: "Alpha",
    comId: 12,
    point: [1, 2],
    landKind: lands.Mountain,
    landValue: 0,
  },
  {
    v: 1,
    kind: "command.cancel.noLandAround",
    island: "Alpha",
    comId: 3,
    point: [0, 0],
  },
  { v: 1, kind: "command.cancel.noTargetPeople", island: "Alpha", comId: 31 },
  { v: 1, kind: "command.cancel.noTarget", island: "Alpha", comId: 43 },
  { v: 1, kind: "command.cancel.maxLevel", island: "Alpha", comId: 13 },
  {
    v: 1,
    kind: "command.landSuccess",
    island: "Alpha",
    comId: 1,
    point: [3, 4],
  },
  {
    v: 1,
    kind: "command.landSuccess",
    island: "Alpha",
    comId: 17,
    point: "hidden",
  },
  { v: 1, kind: "command.landSuccess", island: "Alpha", comId: 45 },
  { v: 1, kind: "command.plantPublic", island: "Alpha" },
  { v: 1, kind: "command.maizo", island: "Alpha", comId: 1, amount: 500 },
  { v: 1, kind: "command.gold", island: "Alpha", comId: 12, amount: 500 },
  {
    v: 1,
    kind: "command.oilFound",
    island: "Alpha",
    comId: 4,
    point: [2, 3],
    budget: 200,
  },
  {
    v: 1,
    kind: "command.oilNotFound",
    island: "Alpha",
    comId: 4,
    point: [2, 3],
    budget: 200,
  },
  {
    v: 1,
    kind: "command.onsenFound",
    island: "Alpha",
    comId: 4,
    point: [2, 3],
    budget: 200,
  },
  {
    v: 1,
    kind: "command.onsenNotFound",
    island: "Alpha",
    comId: 4,
    point: [2, 3],
    budget: 200,
  },
  {
    v: 1,
    kind: "command.searchResult",
    island: "Alpha",
    comId: 130,
    point: [2, 3],
    budget: 100,
    outcome: "none",
  },
  {
    v: 1,
    kind: "command.dbaseSelfDestructSet",
    island: "Alpha",
    point: [4, 4],
    landKind: lands.Defence,
    landValue: 0,
  },
  {
    v: 1,
    kind: "command.monumentLaunch",
    island: "Alpha",
    point: [5, 5],
    landKind: lands.Monument,
    landValue: 0,
  },
  { v: 1, kind: "command.sendMonster", island: "Alpha", target: "Beta" },
  { v: 1, kind: "command.sellFood", island: "Alpha", comId: 42, amount: 100 },
  {
    v: 1,
    kind: "command.aid",
    island: "Alpha",
    target: "Beta",
    comId: 43,
    resource: "money",
    amount: 200,
  },
  {
    v: 1,
    kind: "command.aid",
    island: "Alpha",
    target: "Beta",
    comId: 44,
    resource: "food",
    amount: 100,
  },
  { v: 1, kind: "command.giveup", island: "Alpha" },
  { v: 1, kind: "missile.noBase", island: "Alpha", comId: 31 },
  {
    v: 1,
    kind: "qhako.missileSummary",
    island: "Alpha",
    target: "Beta",
    point: [4, 7],
    comId: 31,
    fired: 5,
    hits: 2,
    harmless: 1,
    weather: 1,
    intercepted: 1,
  },
  {
    v: 1,
    kind: "missile.outOfBounds",
    island: "Alpha",
    target: "Beta",
    point: [0, 0],
    comId: 31,
  },
  {
    v: 1,
    kind: "missile.outOfBounds",
    target: "Beta",
    point: [0, 0],
    comId: 33,
  },
  {
    v: 1,
    kind: "missile.caught",
    island: "Alpha",
    target: "Beta",
    point: [5, 5],
    targetPoint: [5, 6],
    comId: 31,
  },
  {
    v: 1,
    kind: "missile.noDamage",
    island: "Alpha",
    target: "Beta",
    point: [5, 5],
    targetPoint: [5, 5],
    comId: 31,
    landKind: lands.Sea,
    landValue: 0,
  },
  {
    v: 1,
    kind: "missile.ldMountain",
    island: "Alpha",
    target: "Beta",
    point: [5, 5],
    targetPoint: [5, 5],
    comId: 34,
    landKind: lands.Mountain,
    landValue: 0,
  },
  {
    v: 1,
    kind: "missile.ldSbase",
    island: "Alpha",
    target: "Beta",
    point: [5, 5],
    targetPoint: [5, 5],
    comId: 34,
    landKind: lands.Sbase,
    landValue: 0,
  },
  {
    v: 1,
    kind: "missile.ldMonster",
    island: "Alpha",
    target: "Beta",
    point: [5, 5],
    targetPoint: [5, 5],
    comId: 34,
    monsterKind: 1,
  },
  {
    v: 1,
    kind: "missile.ldSea",
    island: "Alpha",
    target: "Beta",
    point: [5, 5],
    targetPoint: [5, 5],
    comId: 34,
    landKind: lands.Sea,
    landValue: 1,
  },
  {
    v: 1,
    kind: "missile.ldLand",
    island: "Alpha",
    target: "Beta",
    point: [5, 5],
    targetPoint: [5, 5],
    comId: 34,
    landKind: lands.Town,
    landValue: 20,
  },
  {
    v: 1,
    kind: "missile.waste",
    island: "Alpha",
    target: "Beta",
    point: [5, 5],
    targetPoint: [5, 5],
    comId: 31,
    landKind: lands.Waste,
    landValue: 0,
  },
  {
    v: 1,
    kind: "missile.monsterHard",
    island: "Alpha",
    target: "Beta",
    point: [5, 5],
    targetPoint: [5, 5],
    comId: 31,
    monsterKind: 2,
  },
  {
    v: 1,
    kind: "missile.monsterKill",
    island: "Alpha",
    target: "Beta",
    point: [5, 5],
    targetPoint: [5, 5],
    comId: 31,
    monsterKind: 1,
  },
  {
    v: 1,
    kind: "missile.monsterDamage",
    island: "Alpha",
    target: "Beta",
    point: [5, 5],
    targetPoint: [5, 5],
    comId: 31,
    monsterKind: 1,
  },
  {
    v: 1,
    kind: "missile.hit",
    island: "Alpha",
    target: "Beta",
    point: [5, 5],
    targetPoint: [5, 5],
    comId: 31,
    landKind: lands.Town,
    landValue: 50,
  },
  { v: 1, kind: "missile.monsterMoney", monsterKind: 1, amount: 400 },
  { v: 1, kind: "missile.refugees", island: "Alpha", amount: 500 },
  {
    v: 1,
    kind: "growth.dbaseSelfDestruct",
    island: "Alpha",
    point: [1, 1],
    landKind: lands.Defence,
    landValue: 1,
  },
  {
    v: 1,
    kind: "growth.oilIncome",
    island: "Alpha",
    point: [2, 2],
    landKind: lands.Oil,
    landValue: 0,
    amount: 1000,
  },
  {
    v: 1,
    kind: "growth.oilDry",
    island: "Alpha",
    point: [2, 2],
    landKind: lands.Oil,
    landValue: 0,
  },
  {
    v: 1,
    kind: "growth.slum",
    island: "Alpha",
    point: [3, 4],
    landKind: lands.Town,
    landValue: 50,
  },
  {
    v: 1,
    kind: "growth.monsterDbaseTrigger",
    island: "Alpha",
    point: [1, 0],
    landKind: lands.Defence,
    landValue: 0,
    monsterKind: 1,
  },
  {
    v: 1,
    kind: "growth.monsterTrample",
    island: "Alpha",
    point: [1, 0],
    landKind: lands.Town,
    landValue: 20,
    monsterKind: 1,
  },
  {
    v: 1,
    kind: "disaster.fire",
    island: "Alpha",
    point: [3, 3],
    landKind: lands.Factory,
    landValue: 30,
  },
  {
    v: 1,
    kind: "wideDamage.vanish",
    island: "Alpha",
    point: [0, 0],
    landKind: lands.Oil,
    landValue: 0,
  },
  {
    v: 1,
    kind: "wideDamage.monsterSink",
    island: "Alpha",
    point: [0, 0],
    monsterKind: 1,
  },
  {
    v: 1,
    kind: "wideDamage.sink",
    island: "Alpha",
    point: [0, 0],
    landKind: lands.Town,
    landValue: 20,
  },
  {
    v: 1,
    kind: "wideDamage.monsterBlown",
    island: "Alpha",
    point: [1, 1],
    monsterKind: 1,
  },
  {
    v: 1,
    kind: "wideDamage.waste",
    island: "Alpha",
    point: [1, 1],
    landKind: lands.Town,
    landValue: 20,
  },
  { v: 1, kind: "disaster.earthquakeStart", island: "Alpha" },
  {
    v: 1,
    kind: "disaster.earthquakeHit",
    island: "Alpha",
    point: [4, 4],
    landKind: lands.Factory,
    landValue: 30,
  },
  { v: 1, kind: "disaster.starvationStart", island: "Alpha" },
  {
    v: 1,
    kind: "disaster.starvationHit",
    island: "Alpha",
    point: [4, 4],
    landKind: lands.Farm,
    landValue: 10,
  },
  { v: 1, kind: "disaster.tsunamiStart", island: "Alpha" },
  {
    v: 1,
    kind: "disaster.tsunamiHit",
    island: "Alpha",
    point: [4, 4],
    landKind: lands.Town,
    landValue: 20,
  },
  {
    v: 1,
    kind: "disaster.monsterAppear",
    island: "Alpha",
    point: [4, 4],
    landKind: lands.Town,
    landValue: 20,
    monsterKind: 1,
  },
  { v: 1, kind: "disaster.falldownStart", island: "Alpha" },
  {
    v: 1,
    kind: "disaster.falldownHit",
    island: "Alpha",
    point: [4, 4],
    landKind: lands.Plains,
    landValue: 0,
  },
  { v: 1, kind: "disaster.typhoonStart", island: "Alpha" },
  {
    v: 1,
    kind: "disaster.typhoonHit",
    island: "Alpha",
    point: [4, 4],
    landKind: lands.Farm,
    landValue: 10,
  },
  { v: 1, kind: "disaster.hugeMeteo", island: "Alpha", point: [6, 6] },
  { v: 1, kind: "disaster.bigMissile", island: "Alpha", point: [6, 6] },
  {
    v: 1,
    kind: "disaster.meteoSea",
    island: "Alpha",
    point: [6, 6],
    landKind: lands.Sea,
    landValue: 0,
  },
  {
    v: 1,
    kind: "disaster.meteoMountain",
    island: "Alpha",
    point: [6, 6],
    landKind: lands.Mountain,
    landValue: 0,
  },
  {
    v: 1,
    kind: "disaster.meteoSbase",
    island: "Alpha",
    point: [6, 6],
    landKind: lands.Sbase,
    landValue: 0,
  },
  {
    v: 1,
    kind: "disaster.meteoMonster",
    island: "Alpha",
    point: [6, 6],
    monsterKind: 1,
  },
  { v: 1, kind: "disaster.meteoShallow", island: "Alpha", point: [6, 6] },
  {
    v: 1,
    kind: "disaster.meteoLand",
    island: "Alpha",
    point: [6, 6],
    landKind: lands.Town,
    landValue: 10,
  },
  { v: 1, kind: "disaster.eruptionStart", island: "Alpha", point: [7, 7] },
  {
    v: 1,
    kind: "disaster.eruptionLand",
    island: "Alpha",
    point: [7, 8],
    landKind: lands.Sea,
    landValue: 1,
  },
  {
    v: 1,
    kind: "disaster.eruptionShallow",
    island: "Alpha",
    point: [7, 8],
    landKind: lands.Sea,
    landValue: 0,
  },
  {
    v: 1,
    kind: "disaster.eruptionDamage",
    island: "Alpha",
    point: [7, 8],
    landKind: lands.Town,
    landValue: 20,
  },
  { v: 1, kind: "island.prize", island: "Alpha", prizeKind: 1 },
  {
    v: 1,
    kind: "island.prize",
    island: "Alpha",
    prizeKind: 0,
    turnPrize: 100,
  },
  { v: 1, kind: "island.dead", island: "Alpha" },
];

const ALL_HISTORY_EVENTS: HistoryEvent[] = [
  { v: 1, kind: "history.discover", island: "Alpha" },
  { v: 1, kind: "history.rename", oldName: "Alpha", newName: "Beta" },
  { v: 1, kind: "history.giveup", island: "Alpha" },
  { v: 1, kind: "history.dead", island: "Alpha" },
  { v: 1, kind: "history.prize", island: "Alpha", prizeKind: 1 },
  {
    v: 1,
    kind: "history.prize",
    island: "Alpha",
    prizeKind: 0,
    turnPrize: 100,
  },
];

describe("i18n event codecs and locales", () => {
  it("formats all LogEvent variants in both ja and en without undefined/NaN", () => {
    for (const locale of [ja, en]) {
      for (const event of ALL_LOG_EVENTS) {
        const encoded = encodeLogEvent(event);
        expect(parseLogEvent(encoded)).toEqual(event);

        const parts = formatLogParts(encoded, locale);
        expect(parts).not.toBeNull();
        const text = formatLogText(encoded, locale);
        expect(text.length).toBeGreaterThan(0);
        expect(text).not.toContain("undefined");
        expect(text).not.toContain("NaN");
      }
    }
  });

  it("formats all HistoryEvent variants in both ja and en without undefined/NaN", () => {
    for (const locale of [ja, en]) {
      for (const event of ALL_HISTORY_EVENTS) {
        const encoded = encodeHistoryEvent(event);
        expect(parseHistoryEvent(encoded)).toEqual(event);

        const parts = formatHistoryParts(encoded, locale);
        expect(parts).not.toBeNull();
        const text = formatHistoryText(encoded, locale);
        expect(text.length).toBeGreaterThan(0);
        expect(text).not.toContain("undefined");
        expect(text).not.toContain("NaN");
      }
    }
  });

  it("falls back cleanly for legacy HTML log and history strings", () => {
    const legacy =
      '<span class="name">Test島</span>で<b>整地</b>が行われました。';
    expect(parseLogEvent(legacy)).toBeNull();
    expect(parseHistoryEvent(legacy)).toBeNull();
    expect(formatLogParts(legacy, en)).toBeNull();
    expect(formatHistoryParts(legacy, en)).toBeNull();
    expect(formatLogText(legacy, en)).toBe("Test島で整地が行われました。");
    expect(formatHistoryText(legacy, en)).toBe("Test島で整地が行われました。");
  });

  it("supports registering and resolving locales dynamically", () => {
    expect(resolveLocale("en-US")).toBe("en");
    expect(resolveLocale("ja-JP")).toBe("ja");
    expect(resolveLocale("fr-FR")).toBe("ja");
    expect(getAvailableLocales().map((l) => l.code)).toEqual(
      expect.arrayContaining(["ja", "en"]),
    );

    const customBundle: LocaleBundle = {
      ...en,
      code: "fr",
      label: "Français",
    };
    registerLocale(customBundle);
    expect(resolveLocale("fr-FR")).toBe("fr");
    expect(getLocale("fr").label).toBe("Français");
  });

  it("formats public money across hideMoneyMode 0/1/2 for ja and en", () => {
    const origMode = settings.hideMoneyMode;
    try {
      settings.hideMoneyMode = 0;
      expect(formatPublicMoney(1500, "ja")).toBeNull();
      expect(formatPublicMoney(1500, "en")).toBeNull();

      settings.hideMoneyMode = 1;
      expect(formatPublicMoney(1500, "ja")).toBe("1500億円");
      expect(formatPublicMoney(1500, "en")).toBe("$1,500M");

      settings.hideMoneyMode = 2;
      expect(formatPublicMoney(499, "ja")).toBe("推定500億円未満");
      expect(formatPublicMoney(1500, "ja")).toBe("推定2000億円");
      expect(formatPublicMoney(499, "en")).toBe("Est. < $500M");
      expect(formatPublicMoney(1500, "en")).toBe("Est. $2,000M");
    } finally {
      settings.hideMoneyMode = origMode;
    }
  });
});

describe("Log class turn pooling and visibility", () => {
  it("flushes turn pools in order (public -> late -> secret) and filters secret logs", () => {
    const log = new Log();
    log.beginTurn();
    log.pushSecret("secret-1", 5, 1, 2);
    log.pushLate("late-1", 5, 2, 0);
    log.pushPublic("public-1", 5, 1, 0);
    expect(log.getLog()).toHaveLength(0);

    log.flushTurn();
    expect(log.getLog().map((e) => e.log)).toEqual([
      "public-1",
      "late-1",
      "secret-1",
    ]);

    expect(log.getPublicLogs(5).map((e) => e.log)).toEqual([
      "public-1",
      "late-1",
    ]);
    expect(log.getIslandLogs(1, true, 5).map((e) => e.log)).toEqual([
      "public-1",
      "secret-1",
    ]);
    expect(log.getIslandLogs(2, true, 5).map((e) => e.log)).toEqual(["late-1"]);
    expect(log.getIslandLogs(1, false, 5).map((e) => e.log)).toEqual([
      "public-1",
    ]);
  });

  it("supports replaceLogs and resetTurn", () => {
    const log = new Log();
    log.beginTurn();
    log.pushPublic("unflushed", 2, 1);
    log.resetTurn();
    log.pushPublic("after-reset", 2, 1);
    expect(log.getLog().map((e) => e.log)).toEqual(["after-reset"]);

    log.replaceLogs([
      { log: "replaced", turn: 3, id: 1, targetId: 0, secret: false },
    ]);
    expect(log.getLog()).toHaveLength(1);
    expect(log.getLog()[0]?.log).toBe("replaced");
  });

  it("provides Phase 6 UI keys and qhako.event labels in ja and en", () => {
    const jaEvent = formatLogText(
      encodeLogEvent({
        v: 1,
        kind: "qhako.event",
        eventKey: "survival_win",
        island: "Alpha",
        amount: 20000,
      }),
      ja,
    );
    const enEvent = formatLogText(
      encodeLogEvent({
        v: 1,
        kind: "qhako.event",
        eventKey: "survival_win",
        island: "Alpha",
        amount: 20000,
      }),
      en,
    );
    expect(jaEvent).toContain("サバイバル優勝");
    expect(enEvent).toContain("Survival Victory");
    expect(ja.ui.layout.skins.khako).toBeTruthy();
    expect(en.ui.layout.skins.space).toBe("Space");
    expect(ja.ui.helpPage.title).toBeTruthy();
    expect(en.ui.rulesPage.title).toBeTruthy();
  });
});
