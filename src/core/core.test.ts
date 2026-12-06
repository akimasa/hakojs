import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  formatHistoryText,
  formatLogText,
  getLocale,
  parseHistoryEvent,
  parseLogEvent,
} from "../i18n";
import coms from "./coms";
import Hakojima from "./Hakojima";
import type { Island } from "./Island";
import {
  changeIslandInfo,
  createNewIsland,
  deleteIslandBbs,
  postIslandBbs,
  updateIslandComment,
} from "./islandActions";
import { expToLevel, lands as LandKind } from "./lands";
import * as lib from "./lib";
import { parsePrize } from "./prize";
import {
  authIsland,
  formatPublicMoney,
  getCamouflagedIsland,
  getIsland,
} from "./queries";
import settings, {
  applyRuleset,
  applySettingsOverrides,
  getRuleset,
  isQhakoRuleset,
  isValidRuleset,
  resetSettingsToDefaults,
} from "./settings";
import {
  getDebugSnapshotJson,
  loadSnapshot,
  resetWorld,
  serializeSnapshot,
} from "./snapshot";
import { turnMain } from "./turn/engine";

function loadFixtureHakojima(): Hakojima {
  const fixturePath = path.resolve(process.cwd(), "src/test/test.json.gz");
  const buf = zlib.gunzipSync(fs.readFileSync(fixturePath));
  const hako = new Hakojima();
  loadSnapshot(hako, buf.toString("utf-8"));
  return hako;
}

function makeEmptyLands() {
  return Array.from({ length: settings.islandSize }, () =>
    Array.from({ length: settings.islandSize }, () => ({
      kind: LandKind.Sea,
      value: 0,
    })),
  );
}

function mustGetIsland(hako: Hakojima, id: number): Island {
  const island = getIsland(hako, id);
  if (!island) {
    throw new Error(`Expected island ${id} to exist`);
  }
  return island;
}

async function mustCreateIsland(
  hako: Hakojima,
  name: string,
  password = "pw",
): Promise<number> {
  const res = await createNewIsland(hako, {
    name,
    password,
    password2: password,
  });
  if (!res.ok) {
    throw new Error(`Expected createNewIsland(${name}) to succeed: ${res.err}`);
  }
  return res.id;
}

describe("Hakojima core", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("validates and creates islands via createNewIsland (1 base, $ rejected, discovery history)", async () => {
    const hako = loadFixtureHakojima();

    expect(
      await createNewIsland(hako, {
        name: "higee",
        password: "pass",
        password2: "passwrong",
      }),
    ).toMatchObject({ ok: false, errCode: "PASSWORD_MISMATCH" });

    expect(
      await createNewIsland(hako, {
        name: "hoge",
        password: "pass",
        password2: "pass",
      }),
    ).toMatchObject({ ok: false, errCode: "ISLAND_NAME_TAKEN" });

    expect(
      await createNewIsland(hako, {
        name: "hogehoge",
        password: "",
        password2: "",
      }),
    ).toMatchObject({ ok: false, errCode: "PASSWORD_REQUIRED" });

    expect(
      await createNewIsland(hako, {
        name: "<>",
        password: "pass",
        password2: "pass",
      }),
    ).toMatchObject({ ok: false, errCode: "ISLAND_NAME_INVALID" });

    expect(
      await createNewIsland(hako, {
        name: "bad$name",
        password: "pass",
        password2: "pass",
      }),
    ).toMatchObject({ ok: false, errCode: "ISLAND_NAME_INVALID" });

    expect(
      await createNewIsland(hako, {
        name: "",
        password: "pass",
        password2: "pass",
      }),
    ).toMatchObject({ ok: false, errCode: "ISLAND_NAME_REQUIRED" });

    const createdRes = await createNewIsland(hako, {
      name: "higehige",
      password: "pass",
      password2: "pass",
    });
    expect(createdRes.ok).toBe(true);
    if (!createdRes.ok) return;

    const created = getIsland(hako, createdRes.id);
    expect(created?.name).toBe("higehige");
    expect(created?.prize).toBe("0,0,");
    expect(created?.money).toBe(settings.initialMoney);
    expect(
      hako.history.some(
        (h) =>
          parseHistoryEvent(h.log)?.kind === "history.discover" &&
          formatHistoryText(h.log, getLocale("ja")).includes("higehige島") &&
          formatHistoryText(h.log, getLocale("en")).includes("higehige Island"),
      ),
    ).toBe(true);

    let baseCount = 0;
    for (const col of created?.lands ?? []) {
      for (const cell of col) {
        if (cell.kind === LandKind.Base) baseCount++;
      }
    }
    expect(baseCount).toBe(1);
  });

  it("rejects creation when island count reaches maxIsland", async () => {
    const hako = loadFixtureHakojima();
    while (hako.islands.length < settings.maxIsland) {
      const idx = hako.islands.length + 1;
      const res = await createNewIsland(hako, {
        name: `extra-${idx}`,
        password: "pass",
        password2: "pass",
      });
      expect(res.ok).toBe(true);
    }

    const overflow = await createNewIsland(hako, {
      name: "overflow-island",
      password: "pass",
      password2: "pass",
    });
    expect(overflow).toMatchObject({ ok: false, errCode: "ISLAND_FULL" });
  });

  it("advances turns and fetches island by id", () => {
    const hako = loadFixtureHakojima();
    const initialTurn = hako.islandTurn;
    expect(getIsland(hako, 1)?.name).toBe("hoge");

    turnMain(hako);
    expect(hako.islandTurn).toBe(initialTurn + 1);
  });

  it("computes full base and sbase levels up to Lv5 and Lv3", () => {
    expect(
      expToLevel(LandKind.Base, 0, settings.baseLevelUp, settings.sBaseLevelUp),
    ).toBe(1);
    expect(
      expToLevel(
        LandKind.Base,
        20,
        settings.baseLevelUp,
        settings.sBaseLevelUp,
      ),
    ).toBe(2);
    expect(
      expToLevel(
        LandKind.Base,
        200,
        settings.baseLevelUp,
        settings.sBaseLevelUp,
      ),
    ).toBe(5);

    expect(
      expToLevel(
        LandKind.Sbase,
        0,
        settings.baseLevelUp,
        settings.sBaseLevelUp,
      ),
    ).toBe(1);
    expect(
      expToLevel(
        LandKind.Sbase,
        50,
        settings.baseLevelUp,
        settings.sBaseLevelUp,
      ),
    ).toBe(2);
    expect(
      expToLevel(
        LandKind.Sbase,
        200,
        settings.baseLevelUp,
        settings.sBaseLevelUp,
      ),
    ).toBe(3);
  });

  it("aborts food-cost commands on food shortage and credits money aid to money (not food)", async () => {
    const hako = new Hakojima();
    const id1 = await mustCreateIsland(hako, "Donor");
    const id2 = await mustCreateIsland(hako, "Receiver");

    const donor = mustGetIsland(hako, id1);
    const receiver = mustGetIsland(hako, id2);
    donor.lands = makeEmptyLands();
    donor.lands[5][5] = { kind: LandKind.Town, value: 10 };
    receiver.lands = makeEmptyLands();
    receiver.lands[5][5] = { kind: LandKind.Town, value: 10 };

    donor.food = 10; // < 100 required for sell/food
    donor.money = 500;
    receiver.money = 100;
    receiver.food = 100;

    donor.commands[0] = {
      kind: coms.coms.sell.id,
      target: id1,
      x: 0,
      y: 0,
      arg: 1,
    };
    donor.commands[1] = {
      kind: coms.coms.money.id,
      target: id2,
      x: 0,
      y: 0,
      arg: 2,
    };

    vi.spyOn(Math, "random").mockReturnValue(0.99);
    turnMain(hako);

    // sell aborted due to food shortage, then money aid ran (+200), plus receiver's donothing (+10)
    expect(receiver.money).toBe(310);
    expect(receiver.food).toBe(98); // 100 + 0(farm) - 2(eaten)
    expect(
      hako.logData.getLog().some((l) => {
        const ev = parseLogEvent(l.log);
        return (
          ev?.kind === "command.cancel.noFood" &&
          formatLogText(l.log, getLocale("ja")).includes(
            "備蓄食料不足のため中止",
          ) &&
          formatLogText(l.log, getLocale("en")).includes("insufficient food")
        );
      }),
    ).toBe(true);
  });

  it("credits monster kill corpse money to victim island and updates attacker prize", async () => {
    const hako = new Hakojima();
    const id1 = await mustCreateIsland(hako, "Attacker");
    const id2 = await mustCreateIsland(hako, "Victim");

    const attacker = mustGetIsland(hako, id1);
    const victim = mustGetIsland(hako, id2);
    attacker.lands = makeEmptyLands();
    attacker.lands[5][5] = { kind: LandKind.Town, value: 10 };
    attacker.lands[4][4] = { kind: LandKind.Base, value: 0 };
    attacker.money = 1000;

    victim.lands = makeEmptyLands();
    victim.lands[5][5] = { kind: LandKind.Town, value: 10 };
    // Monster kind=1 (いのら), HP=1 -> lv = 11, monsterValue[1] = 400
    victim.lands[6][6] = { kind: LandKind.Monster, value: 11 };
    victim.money = 100;

    attacker.commands[0] = {
      kind: coms.coms.missileNM.id,
      target: id2,
      x: 6,
      y: 6,
      arg: 1,
    };

    turnMain(hako, {
      random: (n) => (n === 19 ? 0 : n - 1),
    });

    // Victim receives monsterValue[1] = 400 + 10 (donothing)
    expect(victim.money).toBe(510);
    // Attacker did NOT receive corpse money (spent 20 on 1 missile)
    expect(attacker.money).toBe(980);
    expect(
      hako.logData.getLog().some((l) => {
        const ev = parseLogEvent(l.log);
        return (
          l.id === id2 &&
          ev?.kind === "missile.monsterMoney" &&
          formatLogText(l.log, getLocale("ja")).includes("残骸には")
        );
      }),
    ).toBe(true);
    expect(parsePrize(attacker.prize).monsters & (1 << 1)).toBeTruthy();
  });

  it("handles refugee arrival properly and awards peace prize", async () => {
    const hako = new Hakojima();
    const id1 = await mustCreateIsland(hako, "Raider");
    const id2 = await mustCreateIsland(hako, "Target");

    const raider = mustGetIsland(hako, id1);
    const target = mustGetIsland(hako, id2);
    raider.lands = makeEmptyLands();
    raider.lands[4][4] = { kind: LandKind.Base, value: 200 }; // Lv5 -> 5 missiles
    raider.money = 1000;

    target.lands = makeEmptyLands();
    for (let x = 0; x < settings.islandSize; x++) {
      for (let y = 0; y < settings.islandSize; y++) {
        target.lands[x][y] = { kind: LandKind.Town, value: 200 };
        if (x !== 4 || y !== 4) {
          raider.lands[x][y] = { kind: LandKind.Town, value: 10 };
        }
      }
    }

    raider.commands[0] = {
      kind: coms.coms.missileNM.id,
      target: id2,
      x: 6,
      y: 6,
      arg: 5,
    };

    let scatterIdx = 0;
    turnMain(hako, {
      random: (n) => (n === 19 ? scatterIdx++ : n - 1),
    });

    // 5 missiles hit 5 distinct 200-pop towns -> boat = 1000 -> /2 = 500 -> achive >= 200
    expect(
      hako.logData
        .getLog()
        .some((l) =>
          formatLogText(l.log, getLocale("ja")).includes("難民が漂着"),
        ),
    ).toBe(true);
    expect(parsePrize(raider.prize).flags & 8).toBeTruthy();
    for (const col of raider.lands) {
      for (const cell of col) {
        expect(Number.isNaN(cell.value)).toBe(false);
        if (cell.kind === LandKind.Town) {
          expect(cell.value).toBeLessThanOrEqual(200);
        }
      }
    }
  });

  it("hides stealth missile sender, delays public log to turn end, and hides haribote", async () => {
    const hako = new Hakojima();
    const id1 = await mustCreateIsland(hako, "StealthSender");
    const id2 = await mustCreateIsland(hako, "StealthVictim");

    const sender = mustGetIsland(hako, id1);
    const victim = mustGetIsland(hako, id2);
    sender.lands = makeEmptyLands();
    sender.lands[5][5] = { kind: LandKind.Town, value: 10 };
    sender.lands[4][4] = { kind: LandKind.Base, value: 0 };
    sender.lands[3][3] = { kind: LandKind.Plains, value: 0 };
    sender.money = 1000;

    victim.lands = makeEmptyLands();
    victim.lands[5][5] = { kind: LandKind.Town, value: 10 };

    sender.commands[0] = {
      kind: coms.coms.missileST.id,
      target: id2,
      x: 5,
      y: 5,
      arg: 1,
    };
    sender.commands[1] = {
      kind: coms.coms.haribote.id,
      target: id1,
      x: 3,
      y: 3,
      arg: 0,
    };

    vi.spyOn(Math, "random").mockReturnValue(0.99);
    turnMain(hako);
    turnMain(hako);

    const jaLocale = getLocale("ja");
    const enLocale = getLocale("en");
    const publicLogs = hako.logData.getPublicLogs(1);
    const stealthPub = publicLogs.find((l) =>
      formatLogText(l.log, jaLocale).includes("何者か"),
    );
    expect(stealthPub).toBeDefined();
    expect(stealthPub?.id).toBe(id2);
    expect(formatLogText(stealthPub?.log ?? "", jaLocale)).toContain(
      "StealthVictim島",
    );
    expect(formatLogText(stealthPub?.log ?? "", jaLocale)).not.toContain(
      "StealthSender",
    );
    expect(formatLogText(stealthPub?.log ?? "", enLocale)).toContain("Someone");
    expect(formatLogText(stealthPub?.log ?? "", enLocale)).not.toContain(
      "StealthSender",
    );

    const haribotePub = publicLogs.find((l) =>
      formatLogText(l.log, jaLocale).includes("防衛施設建設"),
    );
    expect(haribotePub).toBeDefined();
    expect(
      publicLogs.some((l) =>
        formatLogText(l.log, jaLocale).includes("ハリボテ設置"),
      ),
    ).toBe(false);

    const senderLogs = hako.logData.getIslandLogs(id1, true, 1);
    expect(
      senderLogs.some(
        (l) =>
          l.secret && formatLogText(l.log, jaLocale).includes("ハリボテ設置"),
      ),
    ).toBe(true);

    const camouflaged = getCamouflagedIsland(hako, id1);
    expect(camouflaged?.lands[3][3].kind).toBe(LandKind.Defence);
  });

  it("triggers defence auto-detonation when monster steps on it and handles wideDamage near map edge", async () => {
    const hako = new Hakojima();
    const id1 = await mustCreateIsland(hako, "MonsterIsl");
    const island = mustGetIsland(hako, id1);
    island.lands = makeEmptyLands();
    island.lands[0][0] = { kind: LandKind.Monster, value: 12 }; // いのら HP2
    island.lands[1][0] = { kind: LandKind.Defence, value: 0 };
    island.lands[0][1] = { kind: LandKind.Defence, value: 0 };
    island.lands[2][0] = { kind: LandKind.Town, value: 20 };

    expect(() =>
      turnMain(hako, {
        random: (n) => (n === 6 ? 1 : n - 1), // d = 1+1 = 2 -> (1, 0)
      }),
    ).not.toThrow();

    const jaLocale = getLocale("ja");
    const logs = hako.logData.getPublicLogs(1);
    const detLog = logs.find((l) =>
      formatLogText(l.log, jaLocale).includes("自爆装置が作動！！"),
    );
    expect(detLog).toBeDefined();
    expect(formatLogText(detLog?.log ?? "", jaLocale)).toContain("怪獣いのら");
    expect(formatLogText(detLog?.log ?? "", jaLocale)).toContain("(1, 0)");

    const wasteLog = logs.find((l) =>
      formatLogText(l.log, jaLocale).includes("荒地と化しました"),
    );
    expect(wasteLog).toBeDefined();
    expect(formatLogText(wasteLog?.log ?? "", jaLocale)).not.toContain(
      "(1, 0)",
    );
  });

  it("executes turn phase 2: resource caps, monument, sorting, prizes, dead removal, log pruning", async () => {
    const hako = new Hakojima();
    const id1 = await mustCreateIsland(hako, "Rich");
    const id2 = await mustCreateIsland(hako, "Doomed");

    const rich = mustGetIsland(hako, id1);
    const doomed = mustGetIsland(hako, id2);

    rich.lands = makeEmptyLands();
    rich.lands[5][5] = { kind: LandKind.Town, value: 200 };
    rich.lands[5][6] = { kind: LandKind.Town, value: 200 };
    rich.lands[6][5] = { kind: LandKind.Town, value: 200 };
    rich.lands[6][6] = { kind: LandKind.Town, value: 200 };
    for (let i = 0; i < 11; i++) {
      rich.lands[0][i] = { kind: LandKind.Town, value: 200 };
    }
    rich.lands[4][4] = { kind: LandKind.Monument, value: 0 };
    rich.money = 25000;
    rich.food = 11000;

    doomed.lands = makeEmptyLands();
    doomed.lands[5][5] = { kind: LandKind.Town, value: 5 };
    doomed.commands[0] = {
      kind: coms.coms.giveup.id,
      target: 0,
      x: 0,
      y: 0,
      arg: 0,
    };

    rich.commands[0] = {
      kind: coms.coms.monument.id,
      target: id1,
      x: 4,
      y: 4,
      arg: 0,
    };

    hako.islandTurn = 99;
    hako.logData.pushPublic("old log", 1, id1);

    vi.spyOn(Math, "random").mockReturnValue(0.99);
    turnMain(hako);

    expect(getIsland(hako, id2)).toBeUndefined();
    expect(hako.islands).toHaveLength(1);
    expect(rich.food).toBe(9999);
    expect(rich.money).toBe(9999);

    const jaLocale = getLocale("ja");
    expect(
      hako.logData
        .getLog()
        .some((l) =>
          formatLogText(l.log, jaLocale).includes("轟音とともに飛び立ち"),
        ),
    ).toBe(true);
    expect(
      hako.logData
        .getLog()
        .some((l) =>
          formatLogText(l.log, jaLocale).includes("何かとてつもないもの"),
        ),
    ).toBe(true);

    const p = parsePrize(rich.prize);
    expect(p.flags & 1).toBeTruthy();
    expect(p.turns).toContain(100);
    expect(hako.logData.getLog().some((l) => l.turn === 1)).toBe(false);
  });

  it("supports hideMoneyMode formatting, comment, changeIslandInfo (incl. specialPassword), and BBS", async () => {
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "Meta", "pw1");

    const origMode = settings.hideMoneyMode;
    try {
      settings.hideMoneyMode = 0;
      expect(formatPublicMoney(1500)).toBeNull();
      settings.hideMoneyMode = 1;
      expect(formatPublicMoney(1500)).toBe(`1500${settings.unitMoney}`);
      settings.hideMoneyMode = 2;
      expect(formatPublicMoney(499)).toBe(`推定500${settings.unitMoney}未満`);
      expect(formatPublicMoney(1500)).toBe(`推定2000${settings.unitMoney}`);
    } finally {
      settings.hideMoneyMode = origMode;
    }

    const cRes = await updateIslandComment(hako, id, "pw1", "こんにちは");
    expect(cRes).toEqual({ ok: true });
    expect(getIsland(hako, id)?.comment).toBe("こんにちは");

    const chRes = await changeIslandInfo(hako, {
      id,
      name: "Meta2",
      oldPassword: settings.specialPassword,
      password: "pw2",
      password2: "pw2",
    });
    expect(chRes).toEqual({ ok: true });
    const isl = mustGetIsland(hako, id);
    expect(isl.name).toBe("Meta2");
    expect(isl.money).toBe(9999);
    expect(isl.food).toBe(9999);
    await expect(authIsland(hako, id, "pw2")).resolves.toBeUndefined();

    const b1 = await postIslandBbs(hako, id, {
      mode: "tourist",
      name: "Guest>1",
      message: "Nice island",
    });
    expect("ok" in b1).toBe(true);
    expect(isl.bbs[0]).toContain("0>1：Guest＞1>Nice island");

    const b2 = await deleteIslandBbs(hako, id, { index: 0, password: "pw2" });
    expect("ok" in b2).toBe(true);
    expect(isl.bbs[0]).toBe("0>>");
  });

  it("serializes, loads, and resets world snapshots cleanly", async () => {
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SnapWorld");
    turnMain(hako);

    const origDebug = settings.debug;
    try {
      settings.debug = 0;
      expect(getDebugSnapshotJson(hako)).toBeUndefined();
      settings.debug = 1;
      const debugJson = getDebugSnapshotJson(hako);
      expect(debugJson).toBeDefined();

      const serialized = serializeSnapshot(hako);
      expect(debugJson).toBe(serialized);

      const restored = new Hakojima();
      loadSnapshot(restored, serialized);
      expect(restored.nextId).toBe(hako.nextId);
      expect(restored.islandTurn).toBe(hako.islandTurn);
      expect(restored.islandLastTime).toBe(hako.islandLastTime);
      expect(getIsland(restored, id)?.name).toBe("SnapWorld");
      expect(restored.logData.getLog()).toEqual(hako.logData.getLog());
      expect(restored.history).toEqual(hako.history);

      resetWorld(restored);
      expect(restored.nextId).toBe(1);
      expect(restored.islandTurn).toBe(1);
      expect(restored.islands).toHaveLength(0);
      expect(restored.logData.getLog()).toEqual([]);
      expect(restored.history).toEqual([]);
    } finally {
      settings.debug = origDebug;
    }
  });
});

describe("lib password hashing", () => {
  it("verifies valid, invalid, master, and blank passwords", async () => {
    const saved = await lib.encodepass("str");
    await expect(lib.checkPassword(saved, "str")).resolves.toBeUndefined();
    await expect(lib.checkPassword(saved, "s")).rejects.toThrow();
    await expect(
      lib.checkPassword(saved, settings.masterPassword),
    ).resolves.toBeUndefined();
    await expect(lib.checkPassword(saved, "")).rejects.toThrow();
  });

  it("is byte-for-byte compatible with legacy node:crypto pbkdf2 hashes", async () => {
    const salt = crypto.randomBytes(16);
    const derived = crypto.pbkdf2Sync(
      "legacy-pass",
      salt,
      settings.passwordIterations,
      128,
      "sha512",
    );
    const legacySaved = `${salt.toString("base64")}:${derived.toString("base64")}`;
    await expect(
      lib.checkPassword(legacySaved, "legacy-pass"),
    ).resolves.toBeUndefined();
    await expect(
      lib.checkPassword(legacySaved, "wrong-pass"),
    ).rejects.toThrow();

    const webSaved = await lib.encodepass("web-pass");
    const [saltB64, keyB64] = webSaved.split(":");
    const nodeCheck = crypto.pbkdf2Sync(
      "web-pass",
      Buffer.from(saltB64, "base64"),
      settings.passwordIterations,
      128,
      "sha512",
    );
    expect(nodeCheck.toString("base64")).toBe(keyB64);
  });
});

describe("coms definitions", () => {
  it("finds known command, auto commands, and returns undefined for unknown id", () => {
    expect(coms.comFromId(1)?.name).toBe("整地");
    expect(coms.comFromId(61)?.name).toBe("整地自動入力");
    expect(coms.isAutoCommand(61)).toBe(true);
    expect(coms.isExecutableCommand(61)).toBe(false);
    expect(coms.isExecutableCommand(1)).toBe(true);
    expect(coms.comFromId(999)).toBeUndefined();
  });
});

describe("Phase 0: settings, ruleset presets, and secret password hashing", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("uses secure defaults for debug, monumentImage, and ruleset", () => {
    expect(settings.debug).toBe(0);
    expect(settings.ruleset).toBe("classic");
    expect(settings.monumentImage).toEqual([
      "monument0.gif",
      "monument1.gif",
      "monument2.gif",
    ]);
    expect(isValidRuleset("classic")).toBe(true);
    expect(isValidRuleset("qhako")).toBe(true);
    expect(isValidRuleset("other")).toBe(false);
  });

  it("switches ruleset presets cleanly and resets to defaults", () => {
    expect(getRuleset()).toBe("classic");
    expect(isQhakoRuleset()).toBe(false);

    applyRuleset("qhako");
    expect(getRuleset()).toBe("qhako");
    expect(isQhakoRuleset()).toBe(true);

    applySettingsOverrides({ ruleset: "classic", debug: 1 });
    expect(getRuleset()).toBe("classic");
    expect(settings.debug).toBe(1);

    resetSettingsToDefaults();
    expect(getRuleset()).toBe("classic");
    expect(settings.debug).toBe(0);
  });

  it("verifies masterPassword and specialPassword in both plaintext and pbkdf2: hash formats", async () => {
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SecretCheck", "owner-pw");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    const hashedMaster = await lib.encodeSecretPassword("hashed-master");
    const hashedSpecial = await lib.encodeSecretPassword("hashed-special");
    expect(hashedMaster.startsWith("pbkdf2:")).toBe(true);
    expect(hashedSpecial.startsWith("pbkdf2:")).toBe(true);

    applySettingsOverrides({
      masterPassword: hashedMaster,
      specialPassword: hashedSpecial,
    });

    await expect(lib.verifyMasterPassword("hashed-master")).resolves.toBe(true);
    await expect(lib.verifyMasterPassword("wrong")).resolves.toBe(false);
    await expect(lib.verifySpecialPassword("hashed-special")).resolves.toBe(
      true,
    );
    await expect(lib.verifySpecialPassword("wrong")).resolves.toBe(false);

    await expect(
      lib.checkPassword(isl.password, "hashed-master"),
    ).resolves.toBeUndefined();

    const changeRes = await changeIslandInfo(hako, {
      id,
      name: "",
      oldPassword: "hashed-special",
      password: "",
      password2: "",
    });
    expect(changeRes).toEqual({ ok: true });
    expect(isl.money).toBe(9999);
    expect(isl.food).toBe(9999);
  });
});
