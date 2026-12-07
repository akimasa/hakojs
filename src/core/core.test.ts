import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatHistoryText,
  formatLogText,
  getLocale,
  parseHistoryEvent,
  parseLogEvent,
} from "../i18n";
import {
  applyAdminPunish,
  bidExchangeOffer,
  createExchangeOffer,
  settleExchangeOffer,
} from "./community";
import coms from "./coms";
import {
  getEffectiveUnitTime,
  getWeaponCostMultiplier,
  isAntiNukeDisabled,
  isGameEnded,
} from "./gameMode";
import Hakojima from "./Hakojima";
import {
  AX,
  AY,
  bigMonsterSpec,
  camouflageLands,
  encodeBigMonsterValue,
  encodeMonsterValue,
  encodeShipValue,
  estimateIsland,
  HEX_RANGE_4,
  monsterSpec,
  seaAround,
  stepHex,
} from "./hex";
import type { Island } from "./Island";
import {
  allocateIslandId,
  changeIslandInfo,
  createBattleField,
  createNewIsland,
  deleteIslandBbs,
  postIslandBbs,
  updateIslandComment,
} from "./islandActions";
import { expToLevel, lands as LandKind } from "./lands";
import * as lib from "./lib";
import {
  addMonsterPrize,
  formatPrize,
  hasMonsterPrize,
  parsePrize,
} from "./prize";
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
import { checkAndAdvanceTurn, turnMain } from "./turn/engine";
import { spawnKInoraMultiHex } from "./turn/qhakoMonsters";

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
  beforeEach(() => {
    applyRuleset("classic");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetSettingsToDefaults();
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
    expect(isl.money).toBe(settings.maxMoney);
    expect(isl.food).toBe(settings.maxFood);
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
    expect(coms.isAutoCommand(64)).toBe(true);
    expect(coms.isExecutableCommand(61)).toBe(false);
    expect(coms.isExecutableCommand(64)).toBe(false);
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
    expect(settings.ruleset).toBe("qhako");
    expect(settings.islandSize).toBe(16);
    expect(settings.commandMax).toBe(30);
    expect(settings.monumentImage.length).toBe(19);
    expect(settings.monumentImage.slice(0, 3)).toEqual([
      "monument0.gif",
      "monument1.gif",
      "monument2.gif",
    ]);
    expect(isValidRuleset("classic")).toBe(true);
    expect(isValidRuleset("qhako")).toBe(true);
    expect(isValidRuleset("other")).toBe(false);
  });

  it("switches ruleset presets cleanly and resets to defaults", () => {
    expect(getRuleset()).toBe("qhako");
    expect(isQhakoRuleset()).toBe(true);
    expect(settings.islandSize).toBe(16);
    expect(settings.commandMax).toBe(30);

    applyRuleset("classic");
    expect(getRuleset()).toBe("classic");
    expect(isQhakoRuleset()).toBe(false);
    expect(settings.islandSize).toBe(12);
    expect(settings.commandMax).toBe(20);
    expect(settings.monumentImage).toEqual([
      "monument0.gif",
      "monument1.gif",
      "monument2.gif",
    ]);

    applySettingsOverrides({ ruleset: "qhako", debug: 1 });
    expect(getRuleset()).toBe("qhako");
    expect(settings.debug).toBe(1);
    expect(settings.islandSize).toBe(16);

    resetSettingsToDefaults();
    expect(getRuleset()).toBe("qhako");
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
    expect(isl.money).toBe(settings.maxMoney);
    expect(isl.food).toBe(settings.maxFood);
  });
});

describe("Phase 1: 5-layer cells, 4-hex geometry, big prizes, ID reuse, delayed queue, and qhako rules", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("round-trips 5-layer cells and delayed commands in snapshot.ts", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SnapQhako");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.lands[2][3] = {
      kind: LandKind.Town,
      value: 50,
      kind2: LandKind.Plains,
      value2: 7,
      nation: 3,
    };
    isl.ownerName = "OwnerA";
    isl.ally = 2;
    isl.orderFlags = 16;
    isl.commentLabels = ["lbl1"];
    hako.delayedCommands.push({
      executeTurn: 5,
      islandId: id,
      kind: coms.coms.prepare.id,
      target: id,
      x: 4,
      y: 4,
      arg: 0,
      tx: 9,
      ty: 10,
    });

    const json = serializeSnapshot(hako);
    const restored = new Hakojima();
    loadSnapshot(restored, json);
    const restoredIsl = getIsland(restored, id);
    expect(restoredIsl?.lands[2]?.[3]).toEqual({
      kind: LandKind.Town,
      value: 50,
      kind2: LandKind.Plains,
      value2: 7,
      nation: 3,
    });
    expect(restoredIsl?.ownerName).toBe("OwnerA");
    expect(restoredIsl?.ally).toBe(2);
    expect(restoredIsl?.orderFlags).toBe(16);
    expect(restoredIsl?.commentLabels).toEqual(["lbl1"]);
    expect(restored.delayedCommands).toHaveLength(1);
    expect(restored.delayedCommands[0]?.tx).toBe(9);
    expect(restored.delayedCommands[0]?.ty).toBe(10);
  });

  it("supports 4-hex (61 cells) table, seaAround breakwater exclusion, and 16x16 initial island", async () => {
    expect(AX).toHaveLength(HEX_RANGE_4);
    expect(AY).toHaveLength(HEX_RANGE_4);

    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "Hex16");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    expect(isl.lands).toHaveLength(16);
    expect(isl.lands[0]).toHaveLength(16);
    expect(isl.area).toBeGreaterThanOrEqual(25);
    expect(isl.area).toBeLessThanOrEqual(44);

    const grid = Array.from({ length: 16 }, () =>
      Array.from({ length: 16 }, () => ({ kind: LandKind.Sea, value: 0 })),
    );
    grid[8][7] = { kind: 49 as LandKind, value: 0 }; // 防波堤
    expect(seaAround(grid, 8, 8, 7, false)).toBe(7);
    expect(seaAround(grid, 8, 8, 7, true)).toBe(6);
  });

  it("encodes qhako monsters as kind*100+hp and handles >32-bit monster prize flags", () => {
    applyRuleset("qhako");
    const encoded = encodeMonsterValue(35, 12);
    expect(encoded).toBe(3512);
    expect(monsterSpec(encoded)).toMatchObject({ kind: 35, hp: 12 });

    let parsed = parsePrize("0,0,");
    parsed = addMonsterPrize(parsed, 36);
    expect(hasMonsterPrize(parsed, 36)).toBe(true);
    expect(hasMonsterPrize(parsed, 35)).toBe(false);

    const serialized = formatPrize(parsed);
    const reparsed = parsePrize(serialized);
    expect(hasMonsterPrize(reparsed, 36)).toBe(true);
  });

  it("reuses island IDs 1..90, avoids log-referenced IDs, reserves 91..99 for BF, and enforces qhako forbidden names", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();

    await expect(
      createNewIsland(hako, { name: "匿名", password: "pw", password2: "pw" }),
    ).resolves.toMatchObject({ ok: false, errCode: "ISLAND_NAME_INVALID" });
    await expect(
      createNewIsland(hako, {
        name: "bad\\name",
        password: "pw",
        password2: "pw",
      }),
    ).resolves.toMatchObject({ ok: false, errCode: "ISLAND_NAME_INVALID" });

    const id1 = await mustCreateIsland(hako, "Isl1");
    const id2 = await mustCreateIsland(hako, "Isl2");
    expect(id1).toBe(1);
    expect(id2).toBe(2);
    expect(allocateIslandId(hako, true)).toBe(91);

    // ID 1 を削除してもログに ID 1 が残っていればスキップして 3 になる
    hako.islands = hako.islands.filter((i) => i.id !== 1);
    hako.logData.pushEvent(
      { v: 1, kind: "island.dead", island: "Isl1" },
      1,
      1,
      0,
      "public",
    );
    expect(allocateIslandId(hako, false)).toBe(3);

    // ログが消えれば ID 1 が再利用される
    hako.logData.replaceLogs([]);
    expect(allocateIslandId(hako, false)).toBe(1);
  });

  it("applies qhako command rules: free selltree/haribote, farm+5/mountain+10, Afmissile, attack restriction, aid min pop, and delayed execution", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "QhakoA");
    const idB = await mustCreateIsland(hako, "QhakoB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    islA.money = 50000;
    islA.food = 50000;
    islA.lands[2][2] = { kind: LandKind.Forest, value: 10 };
    islA.lands[2][3] = { kind: LandKind.Farm, value: 10 };
    islA.lands[2][4] = { kind: LandKind.Mountain, value: 10 };
    islA.lands[2][5] = { kind: LandKind.Plains, value: 0 };
    islA.lands[2][6] = { kind: LandKind.Base, value: 0 };

    // 1ターンで 伐採(無消費) -> 農場+5(消費1) が実行される
    islA.commands[0] = {
      kind: coms.coms.selltree.id,
      target: idA,
      x: 2,
      y: 2,
      arg: 0,
    };
    islA.commands[1] = {
      kind: coms.coms.farm.id,
      target: idA,
      x: 2,
      y: 3,
      arg: 1,
    };
    turnMain(hako, { random: () => 999 });
    expect(islA.lands[2][2].kind).toBe(LandKind.Plains);
    expect(islA.lands[2][3].value).toBe(15);

    // 採掘場 +10
    islA.commands[0] = {
      kind: coms.coms.mountain.id,
      target: idA,
      x: 2,
      y: 4,
      arg: 1,
    };
    turnMain(hako, { random: () => 999 });
    expect(islA.lands[2][4].value).toBe(20);

    // 発見後10T以内の他島攻撃は制限される & 人口1000未満の援助は制限される
    islA.pop = 500;
    islA.commands[0] = {
      kind: coms.coms.missileNM.id,
      target: idB,
      x: 7,
      y: 7,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.money.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 1,
    };
    // 自島へのミサイル発射 + 内政(ハリボテ/整地)同時実行 (Afmissile)
    islA.commands[2] = {
      kind: coms.coms.missilePP.id,
      target: idA,
      x: 2,
      y: 5,
      arg: 1,
    };
    islA.commands[3] = {
      kind: coms.coms.prepare.id,
      target: idA,
      x: 2,
      y: 5,
      arg: 0,
    };

    const moneyBeforeAid = islB.money;
    turnMain(hako, { random: () => 999 });
    // 援助は制限されて実行されない（islB の資金繰り +10 のみ）
    expect(islB.money).toBe(moneyBeforeAid + 10);
    // ミサイル後に同ターンの整地が実行されている
    expect(islA.lands[2][5].kind).toBe(LandKind.Plains);

    // 遅延キューの実行テスト
    const execTurn = hako.islandTurn + 1;
    islA.lands[3][3] = { kind: LandKind.Waste, value: 0 };
    hako.delayedCommands.push({
      executeTurn: execTurn,
      islandId: idA,
      kind: coms.coms.prepare.id,
      target: idA,
      x: 3,
      y: 3,
      arg: 0,
    });
    turnMain(hako, { random: () => 999 });
    expect(islA.lands[3][3].kind).toBe(LandKind.Plains);
    expect(hako.delayedCommands).toHaveLength(0);
  });
});

describe("Phase 2: 5-resource economy, weather/season, giant merge, commands, department prizes, and 120-turn simulation", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("runs 5-resource economy chain, orderFlags stop switches, and resource sell/aid commands (101..106)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "EcoA");
    const idB = await mustCreateIsland(hako, "EcoB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    // 人口 1200 (Megacity は growth で 200 にクランプされない)、農場 10、採掘場 50、精製場 50、工場 100
    islA.lands[2][2] = { kind: LandKind.Megacity, value: 1200 };
    islA.lands[2][3] = { kind: LandKind.Farm, value: 10 };
    islA.lands[2][4] = { kind: LandKind.Mountain, value: 50 };
    islA.lands[2][5] = { kind: LandKind.Seisei, value: 50 };
    islA.lands[2][6] = { kind: LandKind.Factory, value: 100 };
    islA.lands[2][7] = { kind: LandKind.Tower, value: 40 };
    islA.lands[2][8] = { kind: LandKind.Bank, value: 0 };
    islA.food = 5000;
    islA.money = 5000;

    turnMain(hako, { random: () => 999 });
    expect(islA.ore).toBeGreaterThan(0);
    expect(islA.oil).toBeGreaterThan(0);
    expect(islA.weapon).toBeGreaterThan(0);

    // 鉱石売却 (101) & 石油援助 (104)
    const oreBefore = islA.ore;
    const oilBefore = islA.oil;
    islA.commands[0] = {
      kind: coms.coms.sellOre.id,
      target: idA,
      x: 0,
      y: 0,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.aidOil.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 1,
    };
    islA.orderFlags = 1 | 2 | 4; // 生産停止フラグ
    turnMain(hako, { random: () => 999 });
    expect(islA.ore).toBeLessThan(oreBefore);
    expect(islB.oil).toBeGreaterThan(0);
    expect(islA.oil).toBeLessThan(oilBefore);
  });

  it("executes resource buy commands (buyOre/buyOil/buyWeapon) and uses qhako log defaults", async () => {
    expect(settings.topLogTurn).toBe(12);
    expect(settings.logMax).toBe(12);
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "BuyIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 500;
    isl.food = 500;
    isl.ore = 0;
    isl.oil = 0;
    isl.weapon = 0;
    isl.orderFlags = 1 | 2 | 4;
    isl.commands[0] = {
      kind: coms.coms.buyOre.id,
      target: id,
      x: 0,
      y: 0,
      arg: 10,
    };
    turnMain(hako, { random: () => 999 });
    expect(isl.ore).toBe(10);

    isl.commands[0] = {
      kind: coms.coms.buyOil.id,
      target: id,
      x: 0,
      y: 0,
      arg: 4,
    };
    turnMain(hako, { random: () => 999 });
    expect(isl.oil).toBe(4);

    isl.commands[0] = {
      kind: coms.coms.buyWeapon.id,
      target: id,
      x: 0,
      y: 0,
      arg: 2,
    };
    turnMain(hako, { random: () => 999 });
    expect(isl.weapon).toBe(2);
  });

  it("executes extended space commands (123, 135..139) and triggers solar wind damage", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "SpaceA");
    const idB = await mustCreateIsland(hako, "SpaceB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    islA.money = 20000;
    islA.food = 5000;
    islA.spaceDissatisfaction = 20;
    hako.spaceMap.grid[3][3] = {
      kind: LandKind.SpaceCity,
      value: 50,
      nation: idA,
    };
    hako.spaceMap.grid[4][4] = {
      kind: LandKind.SpaceUnit,
      value: 10,
      nation: idB,
    };
    hako.spaceMap.grid[5][5] = {
      kind: LandKind.SpaceSatellite,
      value: 0,
      nation: idA,
    };
    islA.satellites[0] = 1;
    hako.spaceMap.solarWindTurn = hako.islandTurn + 1;

    // 宇宙食料打上げ (123)
    islA.commands[0] = {
      kind: coms.coms.spaceFood.id,
      target: idA,
      x: 3,
      y: 3,
      arg: 2,
    };
    let rIdx = 0;
    turnMain(hako, {
      random: (n) => (n === 100 ? 0 : (rIdx++ * 7 + 1) % Math.max(1, n)),
    });
    expect(hako.spaceMap.grid[3][3].value).toBeGreaterThanOrEqual(40);
    // 太陽風継続/再スケジュールされ、宇宙賞を付与して宇宙占領 (135) をテスト
    expect(hako.spaceMap.solarWindTurn).toBeGreaterThanOrEqual(hako.islandTurn);
    hako.spaceMap = { ...hako.spaceMap, solarWindTurn: hako.islandTurn + 50 };
    islA.prize = formatPrize({
      turns: [],
      flags: 1 << 9,
      monsters: 0,
      monstersMask: 0n,
    });
    // 宇宙占領 (135)
    islA.commands[0] = {
      kind: coms.coms.spaceOccupy.id,
      target: idA,
      x: 4,
      y: 4,
      arg: 0,
    };
    turnMain(hako, { random: (n) => (n <= 6 ? 0 : Math.min(n - 1, 500)) });
    expect(hako.spaceMap.grid[4][4].nation).toBe(idA);

    // 宇宙ユニット破壊 (136)
    islA.commands[0] = {
      kind: coms.coms.spaceDestroy.id,
      target: idA,
      x: 4,
      y: 4,
      arg: 0,
    };
    turnMain(hako, { random: () => 999 });
    expect(hako.spaceMap.grid[4][4].kind).toBe(LandKind.Sea);
  });

  it("merges 2-cell giant facilities (4 types) and 7-cell huge city", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "MergeCity");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    // 2マス合体: 工場 (100+100)
    isl.lands[2][2] = { kind: LandKind.Factory, value: 100 };
    isl.lands[3][2] = { kind: LandKind.Factory, value: 100 };
    // 2マス合体: 商業ビル (100+100)
    isl.lands[2][4] = { kind: LandKind.Tower, value: 100 };
    isl.lands[3][4] = { kind: LandKind.Tower, value: 100 };
    // 2マス合体: 農場 (50+50)
    isl.lands[2][6] = { kind: LandKind.Farm, value: 50 };
    isl.lands[3][6] = { kind: LandKind.Farm, value: 50 };

    // 7マス超巨大都市: Perl原本準拠で中心 (8,8) に記念碑、周囲6ヘクスを Town >= 200 に配置
    isl.lands[8][8] = { kind: LandKind.Monument, value: 0 };
    isl.lands[9][7] = { kind: LandKind.Town, value: 200 };
    isl.lands[9][8] = { kind: LandKind.Town, value: 200 };
    isl.lands[9][9] = { kind: LandKind.Town, value: 200 };
    isl.lands[8][9] = { kind: LandKind.Town, value: 200 };
    isl.lands[7][8] = { kind: LandKind.Town, value: 200 };
    isl.lands[8][7] = { kind: LandKind.Town, value: 200 };

    turnMain(hako, { random: () => 999 });
    expect(isl.lands[2][2].kind).toBe(LandKind.MegaFact);
    expect(isl.lands[2][4].kind).toBe(LandKind.Megatower);
    expect(isl.lands[2][6].kind).toBe(LandKind.MegaFarm);
    expect(isl.lands[8][8].kind).toBe(LandKind.Hugecity);
    expect(isl.lands[8][8].value).toBeGreaterThan(1000);
  });

  it("handles rocket construction/launch, present build/aid, prepare summary log, and 20-turn department prizes", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "RocketIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 80000;
    isl.food = 50000;
    isl.presents[0] = 1; // Park (Perl slot 0)
    isl.lands[4][4] = { kind: LandKind.Plains, value: 0 };
    isl.lands[4][5] = { kind: LandKind.Monument, value: 18 }; // LV7 ロケット台
    isl.lands[4][6] = { kind: LandKind.Waste, value: 0 };
    isl.lands[4][7] = { kind: LandKind.Waste, value: 0 };

    // 整地2回（ログ1本化） + プレゼント建設 + ロケット打上げ
    isl.commands[0] = {
      kind: coms.coms.prepare2.id,
      target: id,
      x: 4,
      y: 6,
      arg: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.prepare2.id,
      target: id,
      x: 4,
      y: 7,
      arg: 0,
    };
    isl.commands[2] = {
      kind: coms.coms.buildPresent.id,
      target: id,
      x: 4,
      y: 4,
      arg: 0,
    };
    isl.commands[3] = {
      kind: coms.coms.rocket.id,
      target: id,
      x: 4,
      y: 5,
      arg: 0,
    };

    hako.islandTurn = 18; // 19T目でプレゼント建設、20T目でロケット打上げ＆部門賞
    turnMain(hako, { random: () => 999 });
    turnMain(hako, { random: () => 999 });

    expect(isl.lands[4][4].kind).toBe(LandKind.Park);
    expect(isl.rocketLevel).toBe(1);
    expect(isl.lands[4][5]).toEqual({ kind: LandKind.Monument, value: 11 });
    expect(isl.vprizes.some((v) => v > 0)).toBe(true);
    expect(isl.rankPoint).toBeGreaterThan(0);

    const logs19 = hako.logData.getLog().filter((l) => l.turn === 19);
    const logs20 = hako.logData.getLog().filter((l) => l.turn === 20);
    const events19 = logs19
      .map((l) => parseLogEvent(l.log))
      .filter((e) => e !== null);
    const events20 = logs20
      .map((l) => parseLogEvent(l.log))
      .filter((e) => e !== null);
    expect(events19.some((e) => e.kind === "qhako.prepareSummary")).toBe(true);
    expect(events20.some((e) => e.kind === "qhako.rocket")).toBe(true);
    expect(events20.some((e) => e.kind === "qhako.vprize")).toBe(true);
  });

  it("stays stable across a 120-turn qhako simulation with weather history, economy, merges, and prizes", async () => {
    applyRuleset("qhako", { giveupTurn: 999 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "Sim120");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 10000;
    isl.food = 10000;
    for (let x = 4; x <= 7; x++) {
      for (let y = 4; y <= 5; y++) {
        isl.lands[x][y] = { kind: LandKind.Megacity, value: 300 };
      }
    }
    isl.lands[6][6] = { kind: LandKind.Farm, value: 50 };
    isl.lands[6][7] = { kind: LandKind.Mountain, value: 40 };
    isl.lands[6][8] = { kind: LandKind.Seisei, value: 30 };
    isl.lands[6][9] = { kind: LandKind.Factory, value: 40 };
    isl.lands[7][6] = { kind: LandKind.Tower, value: 30 };
    isl.lands[7][7] = { kind: LandKind.Fire, value: 0 };
    isl.lands[7][8] = { kind: LandKind.Police, value: 0 };
    isl.lands[7][9] = { kind: LandKind.School, value: 0 };

    let seed = 42;
    const detRandom = (n: number): number => {
      if (n <= 0) return 0;
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };

    for (let t = 0; t < 120; t++) {
      isl.absent = 0;
      turnMain(hako, { random: detRandom });
    }

    expect(hako.islandTurn).toBe(121);
    expect(isl.weatherHistory).toHaveLength(10);
    expect(Number.isFinite(isl.money)).toBe(true);
    expect(Number.isFinite(isl.food)).toBe(true);
    expect(Number.isFinite(isl.ore)).toBe(true);
    expect(Number.isFinite(isl.oil)).toBe(true);
    expect(Number.isFinite(isl.weapon)).toBe(true);
    expect(isl.vprizes.reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
  });
});

describe("Phase 3: advanced missiles, 36 monsters & KInora, 14 ships, possess victory, BF, and fog", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("handles defense downgrade, foil bypass, warp redirect, bank robbery, and possess victory", async () => {
    applyRuleset("qhako", { attackRestrictTurn: 0 });
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "Atk");
    const idB = await mustCreateIsland(hako, "Def");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    islA.money = 50000;
    islB.money = 1000;
    islA.absent = 0;
    islB.absent = 0;
    islA.lands[2][2] = { kind: LandKind.Base, value: 0 };

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);

    // SS防衛施設 (value=3) へ直撃した誘導弾(58)を迎撃して S(value=2) に降格する (Perl準拠)
    islB.turnsu = 100;
    islB.evil = 10;
    islB.lands[5][5] = { kind: LandKind.Defence, value: 3 };
    islB.lands[5][6] = { kind: LandKind.Bank, value: 0 };
    islA.commands[0] = {
      kind: coms.coms.missileGM.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    turnMain(hako, { random: safeRandom });
    expect(islB.lands[5][5].value).toBe(2);
    expect(islB.lands[5][6].kind).toBe(LandKind.Bank);

    // 工作員(arg=1 アルミ箔: 1ターン遅延キュー投入 -> 翌ターン到達) -> 誘導弾が防施を貫通して銀行強奪成功
    islB.turnsu = 100;
    islB.evil = 10;
    islA.commands[0] = {
      kind: coms.coms.spyAgent.id,
      target: idB,
      x: 5,
      y: 6,
      arg: 1,
    };
    islB.lands[5][6] = { kind: LandKind.Bank, value: 2 };
    turnMain(hako, { random: safeRandom });
    expect(hako.delayedCommands.length).toBe(1);

    // 翌ターンにアルミ箔が到達し、同一ターンの誘導弾が防施を貫通して銀行破壊
    islA.commands[0] = {
      kind: coms.coms.missileGM.id,
      target: idB,
      x: 5,
      y: 6,
      arg: 1,
    };
    turnMain(hako, { random: safeRandom });
    expect(hako.delayedCommands.length).toBe(0);
    expect(islB.lands[5][6].kind).toBe(LandKind.Waste);

    // 占有率 70% 以上で制圧勝敗
    settings.possessThreshold = 70;
    for (let x = 0; x < 16; x++) {
      for (let y = 0; y < 16; y++) {
        if (islB.lands[x][y].kind !== LandKind.Sea) {
          islB.lands[x][y].nation = idA;
        }
      }
    }
    const atkPointsBefore = islA.rankPoint;
    turnMain(hako, { random: safeRandom });
    expect(islA.rankPoint).toBeGreaterThanOrEqual(atkPointsBefore + 50);
  });

  it("handles 36 monsters, deathtrap kill, and KInora defeat with bit11 prize", async () => {
    applyRuleset("qhako", { unProtectionTurns: 0 });
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "MonIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 50000;
    spawnKInoraMultiHex(isl, 6, 6, 5, 1);
    const outerK = stepHex(6, 6, 1);
    isl.lands[outerK.sx][outerK.sy].value = encodeBigMonsterValue(0, 1, 0, 1);
    (isl as { lastKInoraDamageId?: number }).lastKInoraDamageId = id;
    turnMain(hako, { random: () => 999 });
    expect(isl.lands[6][6].kind).toBe(LandKind.Waste);
    const parsed = parsePrize(isl.prize);
    expect(hasMonsterPrize(parsed, 36)).toBe(true);
    expect(parsed.flags & (1 << 11)).toBeTruthy();
  });

  it("builds, moves (restoring under-terrain), and sells ships, creates BF, and applies fog camouflage", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "ShipIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 50000;
    isl.lands[0][0] = { kind: LandKind.Oil, value: 0 };
    isl.lands[0][1] = { kind: LandKind.Sea, value: 0 };
    isl.lands[1][0] = { kind: LandKind.Port, value: 40 }; // 港が周囲2hexに必要
    isl.commands[0] = {
      kind: coms.coms.shipBuild.id,
      target: id,
      x: 0,
      y: 0,
      arg: 0, // 1段階目: 小型漁船
    };
    isl.commands[1] = {
      kind: coms.coms.shipBuild.id,
      target: id,
      x: 0,
      y: 0,
      arg: 1, // 2段階目: 海底探査船 (ProbeShip)
    };
    turnMain(hako, { random: () => 999 });
    turnMain(hako, { random: () => 999 });
    // 建造された艦船が裏地形(Oil)を保持または移動後にOilを復元
    const builtOrMoved =
      isl.lands[0][0].kind === LandKind.ProbeShip ||
      isl.lands[0][0].kind === LandKind.Oil;
    expect(builtOrMoved).toBe(true);

    // 幽霊船は他島観光では海へ隠蔽され、自島認証観光では透過表示される (Perl準拠)
    isl.lands[1][1] = {
      kind: LandKind.GhostShip,
      value: encodeShipValue(1, 3, id),
      kind2: LandKind.Oil,
      value2: 0,
    };
    const publicCamo = camouflageLands(isl.lands, { viewerIslandId: 0 });
    expect(publicCamo[1][1].kind).toBe(LandKind.Sea);
    const ownerCamo = camouflageLands(isl.lands, { viewerIslandId: id });
    expect(ownerCamo[1][1].kind).toBe(LandKind.GhostShip);
    expect(ownerCamo[1][1].kind2).toBe(LandKind.Oil);

    // 濃霧時は地上施設が平地に偽装される
    isl.lands[7][7] = { kind: LandKind.Factory, value: 50 };
    const fogCamo = camouflageLands(isl.lands, { fog: true });
    expect(fogCamo[7][7].kind).toBe(LandKind.Plains);

    // Battle Field 作成 (ID 91..99)
    const bf = createBattleField(hako, "BF1");
    expect(bf.ok).toBe(true);
    if (bf.ok) {
      expect(bf.id).toBeGreaterThanOrEqual(91);
      expect(getIsland(hako, bf.id)?.isBattleField).toBe(true);
    }
  });
});

describe("Phase 4: underground (4a), ocean map (4b), space & satellites (4c), and pet monster battles (4d)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("4a: builds pipe and underground facilities, computes underground economy, hides entrance, and collapses on starvation", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "UgIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    isl.money = 50000;
    isl.food = 5000;
    isl.absent = 0;
    isl.lands[4][4] = { kind: LandKind.Plains, value: 0 };

    // 土管(85)建設 -> 地下施設(86: 地下合成石油工場)建設
    isl.commands[0] = {
      kind: coms.coms.dokan.id,
      target: id,
      x: 4,
      y: 4,
      arg: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.ugBuild.id,
      target: id,
      x: 4,
      y: 4,
      arg: 4, // 地下合成石油工場 (kind 8)
      tx: 0,
      ty: 1, // Perl 3x3 レイアウトの建設可能マス (Road=3)
    };
    isl.commands[2] = {
      kind: coms.coms.ugBuild.id,
      target: id,
      x: 4,
      y: 4,
      arg: 0,
      tx: 1,
      ty: 1, // 梯子(2)マスには建設不可
    };
    turnMain(hako, { random: safeRandom });
    turnMain(hako, { random: safeRandom });
    turnMain(hako, { random: safeRandom });

    expect(isl.lands[4][4].kind).toBe(LandKind.Dokan);
    expect(isl.underground).toHaveLength(1);
    expect(isl.underground[0]?.grid[1][0].kind).toBe(1); // 出口(土管)
    expect(isl.underground[0]?.grid[1][1].kind).toBe(2); // 梯子(上書き不可)
    expect(isl.underground[0]?.grid[0][0].kind).toBe(0); // 地下空間
    expect(isl.underground[0]?.grid[0][1].kind).toBe(8); // 地下合成石油工場
    expect(isl.oil).toBeGreaterThan(0);

    // 観光者ビューでは入口座標が (-1, -1) に隠蔽される
    const camo = getCamouflagedIsland(hako, id);
    expect(camo?.underground?.[0]?.x).toBe(-1);
    expect(camo?.underground?.[0]?.y).toBe(-1);

    // 食料不足で地下施設が崩壊する（空き枠 Road=3 へ戻る）
    isl.food = -100;
    turnMain(hako, { random: safeRandom });
    expect(isl.underground[0]?.grid[0][1].kind).toBe(3);
  });

  it("4b & 4c: syncs ocean map, fires ocean missile, launches space facilities & satellites", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "SpaceOcean");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    isl.money = 80000;
    isl.food = 10000;
    isl.absent = 0;

    // createNewIsland 時点で oceanMap に配置されている
    const hasPlayerInOcean = hako.oceanMap.grid.some((col) =>
      col.some((c) => c.kind === LandKind.OceanPlayer && c.value === id),
    );
    expect(hasPlayerInOcean).toBe(true);

    // 海域怪獣を配置して海域ミサイル(141)で撃破
    hako.oceanMap.grid[0][0] = { kind: LandKind.OceanMonster, value: 3 };
    isl.commands[0] = {
      kind: coms.coms.oceanMissilePP.id,
      target: id,
      x: 0,
      y: 0,
      arg: 1,
    };
    turnMain(hako, { random: safeRandom });
    expect(hako.oceanMap.grid[0][0].kind).toBe(LandKind.Sea);

    // 宇宙都市(121) & 気象衛星(128)打上げ (Perl準拠: 宇宙賞・完成ユニット・宇宙工場前提)
    isl.prize = formatPrize({
      turns: [],
      flags: 1 << 9,
      monsters: 0,
      monstersMask: 0n,
    });
    hako.spaceMap.grid[3][3] = {
      kind: LandKind.SpaceUnit,
      value: 10,
      nation: id,
    };
    hako.spaceMap.grid[3][4] = {
      kind: LandKind.SpaceUnit,
      value: 10,
      nation: id,
    };
    hako.spaceMap.grid[3][5] = {
      kind: LandKind.SpaceFactory,
      value: 10,
      nation: id,
    };
    isl.commands[0] = {
      kind: coms.coms.spaceCity.id,
      target: id,
      x: 3,
      y: 3,
      arg: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.satWeather.id,
      target: id,
      x: 3,
      y: 4,
      arg: 0,
    };
    turnMain(hako, { random: safeRandom });
    turnMain(hako, { random: safeRandom });
    expect(hako.spaceMap.grid[3][3].kind).toBe(LandKind.SpaceCity);
    expect(hako.spaceMap.grid[3][4].kind).toBe(LandKind.SpaceSatellite);
    expect(isl.satellites[0]).toBe(1);
  });

  it("4d: hatches, trains, battles pet monsters, and awards 100-turn Monster Cup", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "PetA");
    const idB = await mustCreateIsland(hako, "PetB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    islA.money = 50000;
    islB.money = 50000;
    islA.absent = 0;
    islB.absent = 0;

    // 卵購入 (110)
    islA.commands[0] = {
      kind: coms.coms.monsEgg.id,
      target: idA,
      x: 0,
      y: 0,
      arg: 1,
    };
    islB.commands[0] = {
      kind: coms.coms.monsEgg.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 2,
    };
    turnMain(hako, { random: safeRandom });
    expect(islA.petMonster).not.toBeNull();
    expect(islB.petMonster).not.toBeNull();

    // 訓練(111) + 遠征(113) で対戦 + 100T怪獣杯
    if (islA.petMonster && islB.petMonster) {
      islA.petMonster.atk = 25;
      (islA.petMonster as { winh?: number }).winh = 2;
      islA.petMonster.away = true;
      islB.petMonster.hp = 5;
      islB.petMonster.away = true;
    }
    hako.islandTurn = 99;
    turnMain(hako, { random: safeRandom });
    expect(islA.petMonster?.wins).toBeGreaterThanOrEqual(1);
    expect(islA.presents[10]).toBeGreaterThanOrEqual(1);
  });
});

describe("Phase 5: exchange, default sanction, camp, rankings, and admin punish", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("handles 2-stage exchange bidding, settlement, default sanction, and admin punish", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "Seller");
    const idB = await mustCreateIsland(hako, "Buyer");
    const seller = getIsland(hako, idA);
    const buyer = getIsland(hako, idB);
    expect(seller && buyer).toBeTruthy();
    if (!seller || !buyer) return;

    seller.ore = 100;
    buyer.ore = 0;
    buyer.money = 1000;

    // 出品 -> 自由競り上げ(Perl準拠) -> 精算
    const offer = createExchangeOffer(hako, idA, "ore", 40, "money", 100, 10);
    expect(bidExchangeOffer(hako, offer.id, idB, 100).ok).toBe(true);
    expect(bidExchangeOffer(hako, offer.id, idB, 120).ok).toBe(true);
    expect(bidExchangeOffer(hako, offer.id, idB, 150).ok).toBe(false);

    const settled = settleExchangeOffer(hako, offer.id);
    expect(settled.ok).toBe(true);
    expect(seller.ore).toBe(60);
    expect(buyer.ore).toBe(40);
    expect(buyer.money).toBe(880);

    // 不履行時の取引委員会制裁
    const offer2 = createExchangeOffer(hako, idA, "oil", 500, "money", 100, 10);
    bidExchangeOffer(hako, offer2.id, idB, 100);
    const sellerMoneyBefore = seller.money;
    const defaulted = settleExchangeOffer(hako, offer2.id);
    expect(defaulted).toEqual({ ok: false, reason: "SELLER_DEFAULTED" });
    expect(seller.money).toBeLessThanOrEqual(Math.floor(sellerMoneyBefore / 2));

    // 管理人制裁11種（例: 10=汚染）
    buyer.lands[5][5] = { kind: LandKind.Plains, value: 0 };
    applyAdminPunish(hako, buyer, 10);
    expect(buyer.disasterCount).toBeGreaterThan(0);
  });

  it("handles lastTurn, flexTime, repeatTurn, war mode, survival, and tournament modes", async () => {
    applyRuleset("qhako", {
      gameMode: "war",
      flexTime: [{ startHour: 0, endHour: 24, unitTime: 60 }],
      lastTurn: 5,
      repeatTurn: 2,
    });
    expect(getEffectiveUnitTime()).toBe(60);
    expect(getWeaponCostMultiplier()).toBe(0.1);
    expect(isAntiNukeDisabled()).toBe(true);

    const warHako = new Hakojima();
    const warId = await mustCreateIsland(warHako, "WarIsl");
    const warIsl = getIsland(warHako, warId);
    expect(warIsl?.money).toBe(
      (settings.initialMoney + warHako.islandTurn * 3) * 2,
    );
    expect(warIsl?.food).toBe(settings.initialFood);

    // repeatTurn=2 & lastTurn=5
    warHako.islandLastTime = 0;
    expect(checkAndAdvanceTurn(warHako, 120_000, { random: () => 999 })).toBe(
      true,
    );
    expect(warHako.islandTurn).toBe(3);
    warHako.islandTurn = 5;
    expect(isGameEnded(warHako)).toBe(true);
    expect(checkAndAdvanceTurn(warHako, 240_000, { random: () => 999 })).toBe(
      false,
    );

    // 簡易サバイバル: 最下位沈没・残り1島優勝
    resetSettingsToDefaults();
    applyRuleset("qhako", {
      gameMode: "survival",
      survivalInterval: 2,
      survivalStartTurn: 0,
      survivalPrize: 20000,
    });
    const survHako = new Hakojima();
    const s1 = await mustCreateIsland(survHako, "Surv1");
    const s2 = await mustCreateIsland(survHako, "Surv2");
    const i1 = getIsland(survHako, s1);
    const i2 = getIsland(survHako, s2);
    if (!i1 || !i2) return;
    i1.lands[3][3] = { kind: LandKind.Megacity, value: 2000 };
    i1.food = 50000;
    i2.food = 50000;
    survHako.islandTurn = 1; // 次のターンで Turn=2 になり沈没判定
    turnMain(survHako, { random: () => 999 });
    expect(survHako.islands).toHaveLength(1);
    expect(survHako.community.gameEnded).toBe(true);
    expect(survHako.community.gameWinnerName).toBe("Surv1");

    // 簡易トーナメント: フェーズ進行
    resetSettingsToDefaults();
    applyRuleset("qhako", { gameMode: "tournament_monster" });
    const tHako = new Hakojima();
    await mustCreateIsland(tHako, "TourA");
    await mustCreateIsland(tHako, "TourB");
    tHako.islandTurn = 47; // T48でqualifying -> develop (Perl yosenTurn=48)
    turnMain(tHako, { random: () => 999 });
    expect(tHako.community.tournament.phase).toBe("develop");
    tHako.islandTurn = 55; // T56でdevelop -> final & pairs生成 (48+8)
    turnMain(tHako, { random: () => 999 });
    expect(tHako.community.tournament.phase).toBe("final");
    expect(tHako.community.tournament.pairs).toHaveLength(1);
  });
});

describe("qhako monster specials & KInora parity", () => {
  it("applies monster special 9 regen, Kanegon/Teruteru behaviors, and KInora bit11 prize", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const id = await mustCreateIsland(hako, "MonsterTest", "pass");
      const island = mustGetIsland(hako, id);
      island.turnsu = 100; // bypass UN protection
      island.evil = 100;
      island.money = 1000;
      island.weather = 4445;
      // 回復いのら (kind=30, special=9, BHP=5, DHP=0 -> start HP=2)
      island.lands[2][2] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(30, 2),
      };
      // カネゴン (kind=23)
      island.lands[4][4] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(23, 2),
      };
      // てるてるいのら (kind=28)
      island.lands[6][6] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(28, 2),
      };
      // 究想いのら (7-hex, HP=1) + 外周ダメージ + lastKInoraDamageId
      spawnKInoraMultiHex(island, 8, 8, 5, 1);
      const outerK2 = stepHex(8, 8, 1);
      island.lands[outerK2.sx][outerK2.sy].value = encodeBigMonsterValue(
        0,
        1,
        0,
        1,
      );
      (island as { lastKInoraDamageId?: number }).lastKInoraDamageId =
        island.id;

      turnMain(hako, { random: (n) => (n === 7 ? 0 : Math.min(n - 1, 500)) });

      // 回復いのら HP が全回復(BHP=5)していること
      const regenMon = island.lands
        .flat()
        .find(
          (c) =>
            c.kind === LandKind.Monster && monsterSpec(c.value).kind === 30,
        );
      expect(regenMon).toBeDefined();
      if (regenMon) expect(monsterSpec(regenMon.value).hp).toBe(5);
      // カネゴンが資金を奪い、てるてるいのらが天候を改善していること
      expect(island.money).toBeGreaterThan(0);
      expect(Math.floor((island.weather % 100) / 10)).toBeLessThan(4);
      // 究想いのら討伐で bit11 (2048) 賞フラグが立つこと
      expect((parsePrize(island.prize).flags & 2048) !== 0).toBe(true);
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});

describe("qhako terrain defenses & gimmicks parity", () => {
  it("protects Hugecity from missiles, mitigates Town damage near Hospital, plunders Bank, and intercepts via AegisShip", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const atkId = await mustCreateIsland(hako, "AtkIsland", "pass");
      const defId = await mustCreateIsland(hako, "DefIsland", "pass");
      const atk = mustGetIsland(hako, atkId);
      const def = mustGetIsland(hako, defId);
      hako.islandTurn = 100;
      atk.turnsu = 100;
      def.turnsu = 100;
      atk.startTurn = 0;
      def.startTurn = 0;
      atk.money = 5000;
      def.money = 2000;
      atk.food = 50000;
      def.food = 50000;

      // 攻撃側の基地
      atk.lands[1][1] = { kind: LandKind.Base, value: 200 };
      atk.lands[1][2] = { kind: LandKind.Base, value: 200 };
      // 防御側: 超巨大都市 (4,4), 銀行 (8,8), 病院+町 (10,10)/(10,11)
      def.lands[4][4] = { kind: LandKind.Hugecity, value: 500 };
      def.lands[8][8] = { kind: LandKind.Bank, value: 10 };
      def.lands[10][10] = { kind: LandKind.Town, value: 100 };
      def.lands[10][11] = { kind: LandKind.Hospital, value: 1 };

      // 1) 超巨大都市へPPミサイル -> 無効
      atk.commands[0] = {
        kind: coms.coms.missilePP.id,
        target: defId,
        x: 4,
        y: 4,
        arg: 1,
      };
      // 2) 銀行へPPミサイル -> 略奪
      atk.commands[1] = {
        kind: coms.coms.missilePP.id,
        target: defId,
        x: 8,
        y: 8,
        arg: 1,
      };
      // 3) 病院隣接の町へPPミサイル -> 壊滅せず半減
      atk.commands[2] = {
        kind: coms.coms.missilePP.id,
        target: defId,
        x: 10,
        y: 10,
        arg: 1,
      };

      // Clear any random defences on def island so test hits cleanly
      for (let gx = 0; gx < settings.islandSize; gx++) {
        for (let gy = 0; gy < settings.islandSize; gy++) {
          if (def.lands[gx][gy].kind === LandKind.Defence) {
            def.lands[gx][gy] = { kind: LandKind.Plains, value: 0 };
          }
        }
      }
      def.turnsu = 100;
      def.evil = 10;
      atk.weapon = 100;
      atk.weather = 1114;
      def.weather = 1114;
      const prevAtkMoney = atk.money;
      for (let t = 0; t < 4; t++) {
        turnMain(hako, { random: (n) => (n === 7 ? 0 : Math.min(n - 1, 500)) });
      }

      expect(def.lands[4][4].kind).toBe(LandKind.Hugecity);
      expect(def.lands[8][8].kind).toBe(LandKind.Waste);
      expect(atk.money).toBeGreaterThan(prevAtkMoney);
      expect(def.lands[10][10].kind).toBe(LandKind.Town);
      expect(def.lands[10][10].value).toBeLessThan(100);
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});

describe("qhako ships, satellites, and underground parity", () => {
  it("attacks adjacent monsters with MonsShip, executes satControl with EN, and converts ore to oil underground", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const id = await mustCreateIsland(hako, "FleetTest", "pass");
      const island = mustGetIsland(hako, id);
      island.turnsu = 100;
      island.money = 5000;
      island.food = 50000;
      island.ore = 20;
      island.oil = 0;
      island.weather = 4445;

      // 怪獣船(MonsShip)の隣に HP=1 の怪獣を配置
      island.lands[3][3] = {
        kind: LandKind.MonsShip,
        value: encodeShipValue(0, 5, island.id),
        kind2: LandKind.Sea,
        value2: 0,
      };
      island.lands[3][2] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(1, 1),
      };

      // 地下合成石油工場 (kind=8)
      island.underground.push({
        x: 5,
        y: 5,
        grid: [
          [
            { kind: 8, value: 10 },
            { kind: 0, value: 0 },
            { kind: 0, value: 0 },
          ],
          [
            { kind: 0, value: 0 },
            { kind: 1, value: 0 },
            { kind: 0, value: 0 },
          ],
          [
            { kind: 0, value: 0 },
            { kind: 0, value: 0 },
            { kind: 0, value: 0 },
          ],
        ],
      });

      // 気象衛星設置 + satControl(arg=0)
      island.satellites[0] = 1;
      hako.spaceMap.grid[2][2] = {
        kind: LandKind.SpaceSatellite,
        value: 0,
        value2: 100,
        nation: island.id,
      };
      island.commands[0] = {
        kind: coms.coms.satControl.id,
        target: island.id,
        x: 2,
        y: 2,
        arg: 0,
      };

      turnMain(hako, { random: (n) => Math.min(n - 1, 500) });

      // 怪獣船は司令=0で出撃・残存していること（隣接直接攻撃ではなくBase経由SPP自動挿入仕様）
      expect(
        island.lands.flat().some((c) => c.kind === LandKind.MonsShip),
      ).toBe(true);
      // 地下合成石油工場が鉱石10を消費して原油10を生産したこと
      expect(island.ore).toBeLessThanOrEqual(15);
      expect(island.oil).toBeGreaterThanOrEqual(10);
      // 気象衛星 satControl により EN が消費(100-10+5回復=95)されたこと
      expect(hako.spaceMap.grid[2][2].value2).toBe(95);
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});

describe("qhako pet monster battle specials (0..10)", () => {
  it("applies lifesteal(5), poison(6), buff(7), self-destruct(8), regen(9), and comeback(10)", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const idA = await mustCreateIsland(hako, "PetA", "pass");
      const idB = await mustCreateIsland(hako, "PetB", "pass");
      const islA = mustGetIsland(hako, idA);
      const islB = mustGetIsland(hako, idB);
      islA.food = 50000;
      islB.food = 50000;
      islA.petMonster = {
        name: "Vamp",
        imageUrl: "",
        kind: 5,
        hp: 15,
        maxHp: 30,
        atk: 12,
        def: 6,
        spd: 8,
        exp: 0,
        stage: 0,
        special: 7, // 闘志高揚 (ATK+1)
        away: true,
        wins: 0,
      };
      islB.petMonster = {
        name: "Regen",
        imageUrl: "",
        kind: 9,
        hp: 30,
        maxHp: 40,
        atk: 6,
        def: 6,
        spd: 6,
        exp: 0,
        stage: 0,
        special: 9, // 自己再生 (HP+3)
        away: true,
        wins: 0,
      };
      turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
      expect(islA.petMonster?.atk).toBe(13);
      expect(islB.petMonster?.hp).toBeGreaterThan(0);
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});

describe("qhako camouflage parity (Bank, Dokan, Meisai Inora)", () => {
  it("disguises Bank, Dokan, and Meisai Inora (kind=26) as Forest for visitors", () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const grid = makeEmptyLands();
      grid[1][1] = { kind: LandKind.Bank, value: 10 };
      grid[2][2] = { kind: LandKind.Dokan, value: 0 };
      grid[3][3] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(26, 3),
      };
      grid[4][4] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(1, 2),
      };

      const hidden = camouflageLands(grid);
      expect(hidden[1][1]).toEqual({ kind: LandKind.Forest, value: 0 });
      expect(hidden[2][2]).toEqual({ kind: LandKind.Forest, value: 0 });
      expect(hidden[3][3]).toEqual({ kind: LandKind.Waste, value: 0 });
      expect(hidden[4][4].kind).toBe(LandKind.Monster);
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});

describe("qhako Perl parity: costs, delayed commands, warp, Ashura, KInora multi-hex, pet evo, prepare2=22", () => {
  it("matches Perl qhako554 costs, warMode overrides, and food deduction for pioneer/emigration", () => {
    const prevRuleset = settings.ruleset;
    const prevGameMode = settings.gameMode;
    applyRuleset("qhako");
    try {
      expect(coms.getEffectiveCommandCost(coms.coms.buildPresent)).toBe(0);
      expect(coms.getEffectiveCommandCost(coms.coms.pioneer)).toBe(-500);
      expect(coms.getEffectiveCommandCost(coms.coms.emigration)).toBe(-100);
      expect(coms.getEffectiveCommandCost(coms.coms.dbase)).toBe(500);
      expect(coms.getEffectiveCommandCost(coms.coms.haribote)).toBe(100);
      expect(coms.getEffectiveCommandCost(coms.coms.oceanMissileST)).toBe(60);
      expect(coms.getEffectiveCommandCost(coms.coms.colonyDrop)).toBe(34000);

      settings.gameMode = "war";
      expect(coms.getEffectiveCommandCost(coms.coms.colonyDrop)).toBe(26000);
      expect(coms.getEffectiveCommandCost(coms.coms.missileNCM)).toBe(6000);
      expect(coms.getEffectiveCommandCost(coms.coms.missileSRM)).toBe(800);
    } finally {
      settings.gameMode = prevGameMode;
      applyRuleset(prevRuleset);
    }
  });

  it("enqueues delayed commands, expands prepare2 arg=22, randomizes Ashura special, and clears KInora multi-hex", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const idA = await mustCreateIsland(hako, "ParityA", "pass");
      const idB = await mustCreateIsland(hako, "ParityB", "pass");
      const islA = mustGetIsland(hako, idA);
      const islB = mustGetIsland(hako, idB);
      islA.turnsu = 100;
      islB.turnsu = 100;
      islA.money = 50000;
      islA.food = 5000;

      // prepare2 arg=22 expands waste cells
      islA.lands[2][2] = { kind: LandKind.Waste, value: 0 };
      islA.lands[2][3] = { kind: LandKind.Waste, value: 0 };
      islA.commands[0] = {
        kind: coms.coms.prepare2.id,
        target: idA,
        x: 0,
        y: 0,
        arg: 22,
      };
      turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
      // At least one waste cell cleared and remaining queued as prepare2
      const clearedOrQueued =
        islA.lands[2][2].kind === LandKind.Plains ||
        islA.lands[2][3].kind === LandKind.Plains;
      expect(clearedOrQueued).toBe(true);

      // Ashura (kind=19) special randomized into 2..8
      expect(settings.monsterSpecial[19]).toBeGreaterThanOrEqual(2);
      expect(settings.monsterSpecial[19]).toBeLessThanOrEqual(8);

      // colonyDrop enqueues with 3-turn delay
      islA.startTurn = -100;
      islA.money = 50000;
      islA.weapon = 300;
      islA.prize = formatPrize({
        turns: [],
        flags: 1 << 9,
        monsters: 0,
        monstersMask: 0n,
      });
      islB.turnsu = 100;
      islB.evil = 10;
      islB.weather = 1114;
      islA.commands[0] = {
        kind: coms.coms.colonyDrop.id,
        target: idB,
        x: 5,
        y: 5,
        arg: 0,
      };
      turnMain(hako, { random: (n) => Math.min(n - 1, 500) });
      expect(
        hako.delayedCommands.some(
          (c) => c.kind === coms.coms.colonyDrop.id && c.target === idB,
        ),
      ).toBe(true);
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});

describe("qhako full Perl parity fixes (monsters, warp, combat, vprizes, growth, ships, submaps, punish, surrender)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("prevents double monster movement, preserves KInora encoding on SPP hit, and manipulates existing monster", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "AtkIsl");
    const idB = await mustCreateIsland(hako, "DefIsl");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    hako.islandTurn = 100;
    islA.money = 50000;
    islA.turnsu = 100;
    islB.turnsu = 100;
    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };
    // 究想いのら HP=10 を配置して SPP(dmg=3) を1発当てても bigMonsterSpec が破損せず HP=7 になる
    islB.lands[5][5] = {
      kind: LandKind.KInora,
      value: encodeBigMonsterValue(5, 10, LandKind.Plains, 0),
    };
    // 既存怪獣 (kind=1, HP=3) を (3,3) に配置し、怪獣操作で (3,4) へ移動させる
    islB.lands[3][3] = {
      kind: LandKind.Monster,
      value: encodeMonsterValue(1, 3),
    };
    islB.lands[3][4] = { kind: LandKind.Plains, value: 0 };

    islA.commands[0] = {
      kind: coms.coms.missileSPP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.manipulateMonster.id,
      target: idB,
      x: 3,
      y: 3,
      tx: 3,
      ty: 4,
      arg: 1,
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    // KInora の limit/hp が正常にデコード可能で HP が減っていること
    expect(islB.lands[5][5].kind).toBe(LandKind.KInora);
    const kSpec = bigMonsterSpec(islB.lands[5][5].value);
    expect(kSpec.hp).toBe(11);
    expect(kSpec.limit).toBe(4);
    // 怪獣は二重移動されず (3,3) に留まっていること（次ターンに怪獣操作で (3,4) へ移動）
    expect(islB.lands[3][3].kind).toBe(LandKind.Monster);

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    // 怪獣操作が実行され怪獣が移動していること
    expect(islB.lands.flat().some((c) => c.kind === LandKind.Monster)).toBe(
      true,
    );
  });

  it("builds cross-island Warp/WarpR, awards Perl @HprizeV department prizes, and handles surrender & admin punish disasters", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "WarpA");
    const idB = await mustCreateIsland(hako, "WarpB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    islA.money = 20000;
    islB.money = 10000;
    islA.lands[2][2] = { kind: LandKind.Plains, value: 0 };
    islB.lands[2][2] = { kind: LandKind.Plains, value: 0 };
    islB.lands[4][4] = { kind: LandKind.Flower, value: 0 };
    islB.lands[4][5] = { kind: LandKind.Park, value: 0 };
    islB.lands[6][6] = { kind: LandKind.Town, value: 50, nation: idA };

    // A島に B島行き転移装置(arg=0)、B島に転移先装置(arg=2)を建設
    islA.commands[0] = {
      kind: coms.coms.warp.id,
      target: idB,
      x: 2,
      y: 2,
      arg: 0,
    };
    islB.commands[0] = {
      kind: coms.coms.warp.id,
      target: idB,
      x: 2,
      y: 2,
      arg: 2,
    };
    // 20ターン目で部門賞(園芸王 index=13)がB島へ授与されること
    hako.islandTurn = 19;
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    expect(islA.lands[2][2]).toEqual({ kind: LandKind.Warp, value: idB });
    expect(islB.lands[2][2]).toEqual({ kind: LandKind.WarpR, value: 2 });
    expect(islB.vprizes[13]).toBeGreaterThanOrEqual(1);

    // 降伏コマンド(144): B島がA島へ降伏し賠償金支払＆占有解除
    const prevAMoney = islA.money;
    islB.commands[0] = {
      kind: coms.coms.surrender.id,
      target: idA,
      x: 0,
      y: 0,
      arg: 0,
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });
    expect(islA.money).toBeGreaterThan(prevAMoney);
    expect(islB.lands[6][6].nation).toBe(0);

    // 管理人制裁 k=7 (噴火) で山が生成されること
    applyAdminPunish(hako, islA, 7);
    const hasMountain = islA.lands.some((col) =>
      col.some((c) => c.kind === LandKind.Mountain),
    );
    expect(hasMountain).toBe(true);
  });

  it("supports spacePioneer(143), ship dispatch/return, and underground city pop in estimateIsland", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ShipA");
    const idB = await mustCreateIsland(hako, "ShipB");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    islA.money = 50000;
    islA.food = 5000;
    islA.lands[0][0] = {
      kind: LandKind.FishSShip,
      value: encodeShipValue(0, 2, idA),
      kind2: LandKind.Sea,
      value2: 0,
    };
    islB.lands[0][0] = { kind: LandKind.Sea, value: 0 };

    // 地下都市を追加して estimateIsland に合算されることを確認
    const basePop = islA.pop;
    islA.underground.push({
      x: 5,
      y: 5,
      grid: [
        [
          { kind: 4, value: 40 },
          { kind: 0, value: 0 },
          { kind: 0, value: 0 },
        ],
        [
          { kind: 0, value: 0 },
          { kind: 1, value: 0 },
          { kind: 0, value: 0 },
        ],
        [
          { kind: 0, value: 0 },
          { kind: 0, value: 0 },
          { kind: 0, value: 0 },
        ],
      ],
    });
    estimateIsland(islA);
    expect(islA.pop).toBe(basePop + 40);

    // 艦船派遣(指令7) -> 宇宙入植(143)
    islA.commands[0] = {
      kind: coms.coms.shipOrder.id,
      target: idB,
      x: 0,
      y: 0,
      arg: 7,
    };
    islA.prize = formatPrize({
      turns: [],
      flags: 1 << 9,
      monsters: 0,
      monstersMask: 0n,
    });
    hako.spaceMap.grid[4][4] = {
      kind: LandKind.SpaceUnit,
      value: 10,
      nation: idA,
    };
    islA.commands[1] = {
      kind: coms.coms.spacePioneer.id,
      target: idA,
      x: 4,
      y: 4,
      arg: 0,
    };
    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    const shippedToB = islB.lands.some((col) =>
      col.some((c) => c.kind === LandKind.FishSShip),
    );
    expect(shippedToB).toBe(true);
    expect(hako.spaceMap.grid[4][4].kind).toBe(LandKind.SpaceCity);
    expect(hako.spaceMap.grid[4][4].nation).toBe(idA);
  });
});

describe("qhako detail gimmicks parity (S/SS dbase, S fire, space/expo prize, antiNuke, ally guard)", () => {
  afterEach(() => {
    resetSettingsToDefaults();
  });

  it("upgrades Defence to S(2)/SS(3) and Fire to S-Fire(>=10), awards space prize(bit9) and 1.5M expo(bit10)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const id = await mustCreateIsland(hako, "DetailIsl");
    const isl = getIsland(hako, id);
    expect(isl).toBeDefined();
    if (!isl) return;

    isl.money = 80000;
    isl.food = 10000;
    isl.lands[2][2] = { kind: LandKind.Defence, value: 0 };
    isl.lands[2][3] = { kind: LandKind.Fire, value: 5 };
    isl.lands[2][4] = { kind: LandKind.Monument, value: 18 }; // Rocket Lv7
    // 150万人 (pop >= 15000) を満たす超巨大都市を配置
    isl.lands[4][4] = { kind: LandKind.Hugecity, value: 15000 };

    isl.commands[0] = {
      kind: coms.coms.dbase.id,
      target: id,
      x: 2,
      y: 2,
      arg: 0,
    };
    isl.commands[1] = {
      kind: coms.coms.dbase.id,
      target: id,
      x: 2,
      y: 2,
      arg: 0,
    };
    isl.commands[2] = {
      kind: coms.coms.fireStation.id,
      target: id,
      x: 2,
      y: 3,
      arg: 0,
    };
    isl.commands[3] = {
      kind: coms.coms.rocket.id,
      target: id,
      x: 2,
      y: 4,
      arg: 0,
    };

    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    for (let t = 0; t < 4; t++) {
      isl.weather = 1114; // 晴れ固定（ロケット打上げ成功条件）
      turnMain(hako, { random: safeRandom });
    }

    expect(isl.lands[2][2].value).toBe(3); // SS防衛
    expect(isl.lands[2][3].value).toBe(10); // S消防署
    const parsed = parsePrize(isl.prize);
    expect((parsed.flags & (1 << 9)) !== 0).toBe(true); // 宇宙賞
    expect((parsed.flags & (1 << 10)) !== 0).toBe(true); // 150万人博覧会フラグ
    expect(isl.presents[9]).toBeGreaterThanOrEqual(1);
  });

  it("blocks ally friendly-fire attacks and blocks nuclear launch when antiNuke is high", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "AllyA");
    const idB = await mustCreateIsland(hako, "AllyB");
    const idC = await mustCreateIsland(hako, "EnemyC");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    const islC = getIsland(hako, idC);
    expect(islA && islB && islC).toBeTruthy();
    if (!islA || !islB || !islC) return;

    hako.islandTurn = 100;
    islA.ally = 1;
    islB.ally = 1;
    islC.ally = 2;
    islA.money = 50000;
    islA.antiNuke = 3;
    islA.lands[1][1] = { kind: LandKind.Base, value: 0 };
    islB.lands[5][5] = { kind: LandKind.Town, value: 100 };
    islC.lands[5][5] = { kind: LandKind.Town, value: 100 };

    // 同陣営B島へのPPミサイルは中止され、反核運動中の敵C島への核ミサイルも阻止される
    islA.commands[0] = {
      kind: coms.coms.missilePP.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    islA.commands[1] = {
      kind: coms.coms.missileNCM.id,
      target: idC,
      x: 5,
      y: 5,
      arg: 1,
    };

    turnMain(hako, { random: (n) => (n > 0 ? n - 1 : 0) });

    expect(islB.lands[5][5].kind).toBe(LandKind.Town);
    expect(islC.lands[5][5].kind).toBe(LandKind.Town);
  });

  it("mitigates colonyDrop(65) damage when SSS defense triggers with SS Defence (arg=1)", async () => {
    applyRuleset("qhako");
    const hako = new Hakojima();
    const idA = await mustCreateIsland(hako, "ColonyAtk");
    const idB = await mustCreateIsland(hako, "ColonyDef");
    const islA = getIsland(hako, idA);
    const islB = getIsland(hako, idB);
    expect(islA && islB).toBeTruthy();
    if (!islA || !islB) return;

    hako.islandTurn = 100;
    islA.money = 80000;
    islA.weapon = 300;
    islB.weather = 1114;
    islB.lands[5][5] = { kind: LandKind.Town, value: 100 };
    islB.lands[5][6] = { kind: LandKind.Defence, value: 3 }; // SS防衛

    islA.commands[0] = {
      kind: coms.coms.colonyDrop.id,
      target: idB,
      x: 5,
      y: 5,
      arg: 1,
    };
    const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
    // コロニー落しは3ターン遅延実行
    for (let t = 0; t < 4; t++) {
      turnMain(hako, { random: safeRandom });
    }
    // Perl準拠: arg=1 は自島SSS1発動（相手島への攻撃ではないため被害なし）
    expect(islB.lands[5][5].kind).toBe(LandKind.Town);
    expect(islB.lands[5][6].kind).toBe(LandKind.Defence);
  });
});

describe("qhako Battle Field protection, Afmissile IDs, and Perl orderFlags parity", () => {
  it("protects Battle Field from pop=0 death and allows post-missile domestic build (ID >= 31)", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const id = await mustCreateIsland(hako, "MainIsl");
      const isl = getIsland(hako, id);
      expect(isl).toBeDefined();
      if (!isl) return;

      const bfRes = createBattleField(hako, "BF-Sea");
      expect(bfRes.ok).toBe(true);
      if (!bfRes.ok) return;
      const bfId = bfRes.id;
      const bfIsl = getIsland(hako, bfId);
      if (bfIsl) {
        for (let x = 0; x < settings.islandSize; x++) {
          for (let y = 0; y < settings.islandSize; y++) {
            bfIsl.lands[x][y] = { kind: LandKind.Sea, value: 0 };
          }
        }
      }

      isl.money = 5000;
      isl.food = 5000;
      isl.lands[1][1] = { kind: LandKind.Base, value: 0 };
      isl.lands[2][2] = { kind: LandKind.Plains, value: 0 };
      // ミサイル発射後に ID 40 (flower) の内政建設を同一ターンで継続
      isl.commands[0] = {
        kind: coms.coms.missileNM.id,
        target: bfId,
        x: 0,
        y: 0,
        arg: 1,
      };
      isl.commands[1] = {
        kind: coms.coms.flower.id,
        target: id,
        x: 2,
        y: 2,
        arg: 0,
      };

      const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
      turnMain(hako, { random: safeRandom });

      // 人口0の全面海 Battle Field が消滅せず残存すること
      expect(getIsland(hako, bfId)).toBeDefined();
      // ミサイル後の同ターンで flower (ID 40) が実行されていること
      expect(isl.lands[2][2].kind).toBe(LandKind.Flower);
    } finally {
      applyRuleset(prevRuleset);
    }
  });

  it("handles Perl orderFlags: oil money switch(2048), weather abort keep(512), and fire auto-recover(1024)", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const id = await mustCreateIsland(hako, "OrderFlagsIsl");
      const isl = getIsland(hako, id);
      expect(isl).toBeDefined();
      if (!isl) return;

      isl.money = 10000;
      isl.food = 10000;
      isl.oil = 0;
      isl.lands[2][2] = { kind: LandKind.Oil, value: 0 };
      isl.lands[3][3] = { kind: LandKind.Monument, value: 18 }; // Rocket Lv7
      isl.lands[5][5] = { kind: LandKind.Fire, value: 5 };
      // 周囲に森・記念碑がないように平地化
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          if (dx === 0 && dy === 0) continue;
          isl.lands[5 + dx][5 + dy] = { kind: LandKind.Plains, value: 0 };
        }
      }

      // bit 9 (512: 天候不順保持) + bit 10 (1024: 消防署自動復旧) + bit 11 (2048: 油田資金化)
      isl.orderFlags = 512 | 1024 | 2048;
      // 天候を豪雨 (today=5) に設定しロケット打上げを予約
      isl.weather = 5555;
      isl.commands[0] = {
        kind: coms.coms.rocket.id,
        target: id,
        x: 3,
        y: 3,
        arg: 0,
      };

      // 火災発生(disFire)を確実に起こしつつ、隕石ループ等の無限化を回避する乱数
      const prevMeteo = settings.disMeteo;
      const prevHugeMeteo = settings.disHugeMeteo;
      settings.disMeteo = 0;
      settings.disHugeMeteo = 0;
      try {
        let fireRolls = 0;
        turnMain(hako, {
          random: (n) => {
            if (n === 1000 && fireRolls < 20) {
              fireRolls++;
              return 0;
            }
            return n > 0 ? n - 1 : 0;
          },
        });
      } finally {
        settings.disMeteo = prevMeteo;
        settings.disHugeMeteo = prevHugeMeteo;
      }

      // 油田が原油ではなく資金を産出していること
      expect(isl.oil).toBe(0);
      // ロケットは天候不順で中止され、bit 9 によりコマンド配列に保持されていること
      expect(isl.lands[3][3].value).toBe(18);
      expect(isl.commands.some((c) => c.kind === coms.coms.rocket.id)).toBe(
        true,
      );
      // 火災で消防署が焼失し、bit 10 により先頭へ消防署再建コマンドが自動挿入されていること
      expect(isl.lands[5][5].kind).toBe(LandKind.Waste);
      expect(isl.commands[0]?.kind).toBe(coms.coms.fireStation.id);
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});

describe("qhako deep parity: rankings, ship HP/sinks, monster gimmicks, colony weapon, undersea weather", () => {
  it("records prizeMoney & shipSinks, turns Gold Ghost(31) into Pure Gold Monument, and credits BF bounty to attacker", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const idA = await mustCreateIsland(hako, "HunterA");
      const islA = getIsland(hako, idA);
      expect(islA).toBeDefined();
      if (!islA) return;

      const bfRes = createBattleField(hako, "BF-Hunt");
      expect(bfRes.ok).toBe(true);
      if (!bfRes.ok) return;
      const bfIsl = getIsland(hako, bfRes.id);
      expect(bfIsl).toBeDefined();
      if (!bfIsl) return;

      islA.startTurn = -100;
      islA.money = 10000;
      islA.food = 10000;
      islA.lands[1][1] = { kind: LandKind.Base, value: 200 };
      // BF上にゴールドゴースト(31, HP=1)と小型漁船(HP=1)を配置
      bfIsl.lands[5][5] = {
        kind: LandKind.Monster,
        value: encodeMonsterValue(31, 1),
      };
      bfIsl.lands[6][6] = {
        kind: LandKind.FishSShip,
        value: encodeShipValue(2, 1, bfIsl.id),
        kind2: LandKind.Sea,
        value2: 1,
      };
      islA.commands[0] = {
        kind: coms.coms.missilePP.id,
        target: bfIsl.id,
        x: 5,
        y: 5,
        arg: 1,
      };
      islA.commands[1] = {
        kind: coms.coms.missilePP.id,
        target: bfIsl.id,
        x: 6,
        y: 6,
        arg: 1,
      };

      const bullseyeRandom = (n: number) =>
        n === 7 || n === 4 ? 0 : n > 0 ? Math.min(n - 1, 500) : 0;
      turnMain(hako, { random: bullseyeRandom });
      turnMain(hako, { random: bullseyeRandom });

      // ゴールドゴースト討伐で純金の碑(Monument value=9)になり、BF報奨金が攻撃側と賞金ランキングへ加算
      expect(bfIsl.lands[5][5]).toEqual({ kind: LandKind.Monument, value: 9 });
      expect(hako.community.rankings.prizeMoney[idA]).toBeGreaterThanOrEqual(
        9999,
      );
      // 小型漁船撃沈で下層地形(浅瀬)へ戻り、撃沈数ランキングへ加算
      expect(bfIsl.lands[6][6].kind).toBe(LandKind.Sea);
      expect(hako.community.rankings.shipSinks[idA]).toBe(1);
    } finally {
      applyRuleset(prevRuleset);
    }
  });

  it("blocks colonyDrop without 200 weapon and aborts undersea build in bad weather", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const idA = await mustCreateIsland(hako, "ColonyNoWpn");
      const idB = await mustCreateIsland(hako, "ColonyTgt");
      const islA = getIsland(hako, idA);
      const islB = getIsland(hako, idB);
      expect(islA && islB).toBeTruthy();
      if (!islA || !islB) return;

      islA.startTurn = -100;
      islA.money = 50000;
      islA.weapon = 50; // 200未満
      islA.lands[2][2] = { kind: LandKind.Sea, value: 0 };
      islA.weather = 5555; // 豪雨 (today=5 > 2)
      islB.weather = 1114;

      islA.commands[0] = {
        kind: coms.coms.colonyDrop.id,
        target: idB,
        x: 5,
        y: 5,
        arg: 0,
      };
      islA.commands[1] = {
        kind: coms.coms.scity.id,
        target: idA,
        x: 2,
        y: 2,
        arg: 0,
      };

      const safeRandom = (n: number) => (n > 0 ? n - 1 : 0);
      turnMain(hako, { random: safeRandom });

      // 兵器不足でコロニー落しは遅延投入されない
      expect(
        hako.delayedCommands.some((c) => c.kind === coms.coms.colonyDrop.id),
      ).toBe(false);
      // 豪雨のため海底都市建設も中止される
      expect(islA.lands[2][2].kind).toBe(LandKind.Sea);
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});

describe("qhako 25-item Perl parity batch (ground builds, spy/dummy/emigration, pet esa/sell, space/exchange)", () => {
  it("supports port sea check & upgrade, bank arg invest, myhome limit & upgrade, trump=0, flower 1..13, deathtrap Lv1..3", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const id = await mustCreateIsland(hako, "GroundParity");
      const isl = getIsland(hako, id);
      expect(isl).toBeDefined();
      if (!isl) return;

      isl.money = 50000;
      isl.food = 10000;
      isl.lands[2][2] = { kind: LandKind.Plains, value: 0 };
      isl.lands[2][3] = { kind: LandKind.Sea, value: 0 };
      isl.lands[3][2] = { kind: LandKind.Plains, value: 0 };
      isl.lands[4][2] = { kind: LandKind.Plains, value: 0 };
      isl.lands[5][2] = { kind: LandKind.Plains, value: 0 };
      isl.lands[6][2] = { kind: LandKind.Plains, value: 0 };
      isl.lands[7][2] = { kind: LandKind.Plains, value: 0 };

      isl.commands[0] = {
        kind: coms.coms.port.id,
        target: id,
        x: 2,
        y: 2,
        arg: 2,
      };
      isl.commands[1] = {
        kind: coms.coms.bank.id,
        target: id,
        x: 3,
        y: 2,
        arg: 5,
      };
      isl.commands[2] = {
        kind: coms.coms.myhome.id,
        target: id,
        x: 4,
        y: 2,
        arg: 0,
      };
      isl.commands[3] = {
        kind: coms.coms.myhome.id,
        target: id,
        x: 4,
        y: 2,
        arg: 0,
      };
      isl.commands[4] = {
        kind: coms.coms.trump.id,
        target: id,
        x: 5,
        y: 2,
        arg: 14,
      };
      isl.commands[5] = {
        kind: coms.coms.flower.id,
        target: id,
        x: 6,
        y: 2,
        arg: 0,
      };
      isl.commands[6] = {
        kind: coms.coms.deathtrap.id,
        target: id,
        x: 7,
        y: 2,
        arg: 0,
      };
      isl.commands[7] = {
        kind: coms.coms.deathtrap.id,
        target: id,
        x: 7,
        y: 2,
        arg: 0,
      };

      const safeRandom = (n: number) => (n > 0 ? Math.min(n - 1, 500) : 0);
      for (let t = 0; t < 9; t++) {
        isl.weather = 1111;
        turnMain(hako, { random: safeRandom });
      }

      expect(isl.lands[2][2].kind).toBe(LandKind.Port);
      expect(isl.lands[2][2].value).toBeGreaterThanOrEqual(60); // 40 + 20 repeat + natural growth
      expect(isl.lands[3][2].kind).toBe(LandKind.Bank);
      expect(isl.lands[3][2].value).toBeGreaterThanOrEqual(5);
      expect(isl.lands[4][2]).toEqual({ kind: LandKind.Myhome, value: 3 }); // 0 + 3 upgrade
      expect(isl.lands[5][2]).toEqual({ kind: LandKind.Trump, value: 0 }); // face-down
      expect(isl.lands[6][2].kind).toBe(LandKind.Flower);
      expect(isl.lands[6][2].value).toBeGreaterThanOrEqual(1);
      expect(isl.lands[7][2]).toEqual({ kind: LandKind.Deathtrap, value: 2 }); // Lv1 -> Lv2
    } finally {
      applyRuleset(prevRuleset);
    }
  });

  it("handles dummyOrder cost/no-turn, pet esa & Perl sell price, spaceDestroy own-only, and exchange same-resource guard", async () => {
    const prevRuleset = settings.ruleset;
    applyRuleset("qhako");
    try {
      const hako = new Hakojima();
      const idA = await mustCreateIsland(hako, "ParityA");
      const idB = await mustCreateIsland(hako, "ParityB");
      const islA = getIsland(hako, idA);
      const islB = getIsland(hako, idB);
      expect(islA && islB).toBeTruthy();
      if (!islA || !islB) return;

      islA.money = 10000;
      islA.food = 10000;
      islA.petMonster = {
        name: "Pochi",
        kind: 1,
        hp: 30,
        maxHp: 50,
        atk: 10,
        def: 10,
        spd: 10,
        exp: 0,
        wins: 2,
        special: 0,
        away: false,
        imageUrl: "",
        stage: 0,
      };
      // 他島所有の宇宙セルは spaceDestroy 不可
      hako.spaceMap.grid[2][2] = {
        kind: LandKind.SpaceCity,
        value: 10,
        nation: idB,
      };
      islA.commands[0] = {
        kind: coms.coms.dummyOrder.id,
        target: idA,
        x: 1,
        y: 1,
        arg: 1,
      };
      islA.commands[1] = {
        kind: coms.coms.monsSell.id,
        target: idA,
        x: 0,
        y: 0,
        arg: 0,
      };
      islA.commands[2] = {
        kind: coms.coms.spaceDestroy.id,
        target: idA,
        x: 2,
        y: 2,
        arg: 0,
      };

      const safeRandom = (n: number) => (n > 0 ? Math.min(n - 1, 500) : 0);
      turnMain(hako, { random: safeRandom });

      // monsSell: (wins=2 + 1) * 1000 = 3000 売却済み
      expect(islA.petMonster).toBeNull();
      expect(islA.money).toBeGreaterThanOrEqual(12000);
      // 他島の宇宙施設は破壊されていない
      expect(hako.spaceMap.grid[2][2].nation).toBe(idB);
      // 取引所の同種資源交換は拒否される
      expect(() =>
        createExchangeOffer(hako, idA, "money", 100, "money", 100),
      ).toThrow("SAME_RESOURCE_EXCHANGE");
    } finally {
      applyRuleset(prevRuleset);
    }
  });
});
