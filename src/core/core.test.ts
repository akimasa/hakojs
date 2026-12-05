import * as fs from "node:fs";
import * as path from "node:path";
import * as zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import coms from "./coms";
import Hakojima from "./Hakojima";
import * as lib from "./lib";
import settings from "./settings";

function loadFixtureHakojima(): Hakojima {
  const fixturePath = path.resolve(process.cwd(), "src/test/test.json.gz");
  const buf = zlib.gunzipSync(fs.readFileSync(fixturePath));
  const hako = new Hakojima();
  hako.load(buf.toString("utf-8"));
  return hako;
}

describe("Hakojima core", () => {
  it("validates and creates islands via newIslandMain", () => {
    const hako = loadFixtureHakojima();

    expect(
      hako.newIslandMain({
        name: "higee",
        password: "pass",
        password2: "passwrong",
      }),
    ).toBeTypeOf("string");

    expect(
      hako.newIslandMain({ name: "hoge", password: "pass", password2: "pass" }),
    ).toBeTypeOf("string");

    expect(
      hako.newIslandMain({ name: "hogehoge", password: "", password2: "" }),
    ).toBeTypeOf("string");

    expect(
      hako.newIslandMain({ name: "<>", password: "pass", password2: "pass" }),
    ).toBeTypeOf("string");

    expect(
      hako.newIslandMain({ name: "", password: "pass", password2: "pass" }),
    ).toBeTypeOf("string");

    const createdId = hako.newIslandMain({
      name: "higehige",
      password: "pass",
      password2: "pass",
    });
    expect(createdId).toBeTypeOf("number");
    expect(hako.getIsland(createdId as number)?.name).toBe("higehige");
  });

  it("rejects creation when island count reaches maxIsland", () => {
    const hako = loadFixtureHakojima();
    while (hako.islands.length < settings.maxIsland) {
      const idx = hako.islands.length + 1;
      const res = hako.newIslandMain({
        name: `extra-${idx}`,
        password: "pass",
        password2: "pass",
      });
      expect(res).toBeTypeOf("number");
    }

    const overflow = hako.newIslandMain({
      name: "overflow-island",
      password: "pass",
      password2: "pass",
    });
    expect(overflow).toBeTypeOf("string");
  });

  it("advances turns and fetches island by id", () => {
    const hako = loadFixtureHakojima();
    const initialTurn = hako.islandTurn;
    expect(hako.getIsland(1)?.name).toBe("hoge");

    hako.turnMain();
    expect(hako.islandTurn).toBe(initialTurn + 1);
  });
});

describe("lib password hashing", () => {
  it("verifies valid, invalid, master, and blank passwords", async () => {
    const saved = lib.encodepass("str");
    await expect(lib.checkPassword(saved, "str")).resolves.toBeUndefined();
    await expect(lib.checkPassword(saved, "s")).rejects.toThrow();
    await expect(
      lib.checkPassword(saved, settings.masterPassword),
    ).resolves.toBeUndefined();
    await expect(lib.checkPassword(saved, "")).rejects.toThrow();
  });
});

describe("coms definitions", () => {
  it("finds known command and returns undefined for unknown id", () => {
    expect(coms.comFromId(1)?.name).toBe("整地");
    expect(coms.comFromId(999)).toBeUndefined();
  });
});
