import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { recordWorldStatsHistory } from "../../../src/core/community";
import Hakojima from "../../../src/core/Hakojima";
import { encodeMonsterValue, encodeShipValue } from "../../../src/core/hex";
import {
  type Island,
  type Land,
  lands as LandKind,
  type PetMonster,
} from "../../../src/core/Island";
import {
  createNewIsland,
  parseBbsEntry,
  postIslandBbs,
} from "../../../src/core/islandActions";
import { sanitizePetImageUrl } from "../../../src/core/lib";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { getLocale } from "../../../src/i18n";
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import type { GameRepository } from "../../../src/server/db/repository";
import {
  formatBbsSpeakerName,
  parseBbsLine,
  resolveBbsSecretLabelKind,
} from "../../../src/web/components/LocalBbs";
import { extractLatestBbsTurn } from "../../../src/web/pages/LoginPage";

describe("qhako parity (グループP: 公開される情報・管理操作・掲示板の表示)", () => {
  const repos: GameRepository[] = [];
  let hako: Hakojima;
  let app: ReturnType<typeof createApp>;

  async function addIsland(name: string, password = "pw"): Promise<Island> {
    const res = await createNewIsland(hako, {
      name,
      password,
      password2: password,
    });
    if (!res.ok) throw new Error(res.err);
    const island = hako.islands.find((i) => i.id === res.id);
    if (!island) throw new Error("missing island");
    return island;
  }

  function post(path: string, body: unknown) {
    return app.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  beforeEach(() => {
    resetSettingsToDefaults();
    applyRuleset("qhako");
    const repo = openNodeRepository(":memory:");
    repos.push(repo);
    hako = new Hakojima();
    repo.saveAll(hako);
    app = createApp(hako, repo);
  });

  afterEach(() => {
    resetSettingsToDefaults();
    for (const r of repos.splice(0)) r.close();
  });

  const makePet = (extra: Record<string, unknown> = {}): PetMonster => ({
    name: "ポチ",
    imageUrl: "",
    kind: 2,
    hp: 10,
    maxHp: 10,
    atk: 1,
    def: 1,
    spd: 1,
    exp: 0,
    stage: 0,
    special: 3,
    away: false,
    wins: 1,
    ...extra,
  });

  it("[N4] 怪獣の名前と画像URLは空欄や http:// 以外でもそのまま保存し、画像は http:// だけ使う", async () => {
    const isl = await addIsland("Pet");
    isl.petMonster = makePet();
    for (const imageUrl of ["https://example.com/a.gif", "a.gif", ""]) {
      const res = await post(`/api/island/${isl.id}/monster/profile`, {
        password: "pw",
        name: "",
        imageUrl,
      });
      expect(res.status).toBe(200);
      expect(isl.petMonster).toMatchObject({ name: "", imageUrl });
      expect(sanitizePetImageUrl(imageUrl)).toBe("");
    }
    expect(sanitizePetImageUrl("http://example.com/a.gif")).toBe(
      "http://example.com/a.gif",
    );
  });

  it("[W2] 管理操作はマスターパスワードだけ、強制削除は特殊パスワードだけで通る", async () => {
    settings.masterPassword = "master-only";
    settings.specialPassword = "special-only";
    const isl = await addIsland("Admin");
    const islandId = isl.id;
    const masterOnly: Array<[string, Record<string, unknown>]> = [
      ["present", { islandId, money: 1 }],
      ["punish", { islandId, kind: 5 }],
      ["edit-land", { islandId, x: 2, y: 2, kind: LandKind.Plains, value: 0 }],
      ["freeze", { islandId }],
      ["edit-island", { islandId, food: 5 }],
      ["bf", { name: "Field", bfPassword: "p", bfPassword2: "p" }],
    ];
    for (const [name, body] of masterOnly) {
      const path = `/api/maintenance/${name}`;
      const denied = await post(path, { ...body, password: "special-only" });
      expect([name, denied.status]).toEqual([name, 403]);
      const ok = await post(path, { ...body, password: "master-only" });
      expect([name, ok.status]).toEqual([name, 200]);
    }
    const path = "/api/maintenance/force-delete";
    const denied = await post(path, { islandId, password: "master-only" });
    expect(denied.status).toBe(403);
    const ok = await post(path, { islandId, password: "special-only" });
    expect(ok.status).toBe(200);
    expect(hako.islands.some((i) => i.id === islandId)).toBe(false);
  });

  it("[W15] 無所属の島主は自分では陣営に入れず、管理人だけが割り当てる", async () => {
    settings.allyFlg = 1;
    const isl = await addIsland("Free");
    const body = { islandId: isl.id, ally: 2 };
    const own = await post("/api/camp/join", { ...body, password: "pw" });
    expect(own.status).toBe(403);
    expect(isl.ally).toBe(0);
    const admin = await post("/api/camp/join", {
      ...body,
      password: settings.masterPassword,
    });
    expect(admin.status).toBe(200);
    expect(isl.ally).toBe(2);
  });

  it("[O2] 自島の認証観光は偽装や極秘を外さず、観光者と同じ内容を返す", async () => {
    const isl = await addIsland("Own");
    isl.lands[1][1] = { kind: LandKind.Base, value: 30 };
    isl.lands[1][2] = { kind: LandKind.Forest, value: 40 };
    isl.lands[1][3] = { kind: LandKind.Warp, value: 7 };
    isl.lands[1][4] = { kind: LandKind.Dokan, value: 0 };
    isl.lands[1][5] = { kind: LandKind.Haribote, value: 0 };
    isl.underground = [{ x: 1, y: 4, grid: [] }];
    isl.bbs[0] = "1<Other,99<0>1：a>secret text";
    const res = await post(`/api/island/${isl.id}/visit`, {
      viewerIslandId: isl.id,
      password: "pw",
    });
    const { island, authVerified } = await res.json();
    expect(authVerified).toBe(true);
    const plain = await (await app.request(`/api/island/${isl.id}`)).json();
    expect(island).toEqual(plain.island);
    expect(island.lands[1][1]).toEqual({ kind: LandKind.Forest, value: 0 });
    expect(island.lands[1][5].kind).toBe(LandKind.Defence);
    expect(island.underground[0]).toMatchObject({ x: -1, y: -1 });
    expect(island.missileK).toBeUndefined();
    expect(JSON.stringify(island)).not.toContain("secret text");

    const login = await post(`/api/island/${isl.id}/login`, { password: "pw" });
    const owner = (await login.json()).island;
    expect(owner.lands[1][1]).toEqual({ kind: LandKind.Base, value: 30 });
    expect(owner.bbs[0]).toContain("secret text");
  });

  it("[O3] 他島にいる自分の船の下の地形は認証観光でも返さない", async () => {
    const own = await addIsland("Sailor");
    const host = await addIsland("Host");
    const ship = encodeShipValue(1, 3, own.id);
    host.lands[1][1] = {
      kind: LandKind.ProbeShip,
      value: ship,
      kind2: LandKind.Sbase,
      value2: 77,
    };
    const res = await post(`/api/island/${host.id}/visit`, {
      viewerIslandId: own.id,
      password: "pw",
    });
    expect((await res.json()).island.lands[1][1]).toEqual({
      kind: LandKind.ProbeShip,
      value: ship,
    });
  });

  it("[O1] 認証なしの応答に、画面で隠している値を含めない", async () => {
    const isl = await addIsland("Leak");
    isl.evil = 77;
    isl.turnsu = 60;
    isl.lands[1][1] = {
      kind: LandKind.Haribote,
      value: encodeMonsterValue(3, 5),
    };
    isl.lands[1][2] = { kind: LandKind.Bank, value: 5 };
    hako.oceanMap.grid[0][0] = {
      kind: LandKind.OceanPlayer,
      value: isl.id,
      value2: 3,
    };
    const hidden = ["bank", "forest", "forestRate", "seaRate", "shipCount"];

    const summary = await (await app.request("/api/islands")).json();
    const detail = (await (await app.request(`/api/island/${isl.id}`)).json())
      .island;
    for (const target of [summary.islands[0], detail]) {
      for (const key of [...hidden, "evil"]) {
        expect(target).not.toHaveProperty(key);
      }
    }
    expect(summary.islands[0].protectionMark).toBe("○");
    expect(summary.campSummary).toEqual([]);
    expect(detail.lands[1][1]).toEqual({
      kind: LandKind.Monster,
      value: encodeMonsterValue(3, 5),
    });

    const ocean = await (await app.request("/api/ocean")).json();
    expect(JSON.stringify(ocean.oceanMap.grid)).not.toContain("value2");

    const login = await post(`/api/island/${isl.id}/login`, { password: "pw" });
    const owner = (await login.json()).island;
    for (const key of [...hidden, "evil"]) expect(owner).toHaveProperty(key);
    expect(owner.lands[1][1].kind).toBe(LandKind.Haribote);
  });

  it("[O1] 宇宙の不満度は画面の3段階だけを返し、衛星の EN は残す", async () => {
    const cells: Array<[Land, Partial<Land>]> = [
      [{ kind: LandKind.SpaceCity, value: 5, value2: 30 }, { value2: 0 }],
      [{ kind: LandKind.SpaceCity, value: 5, value2: 40 }, { value2: 31 }],
      [{ kind: LandKind.SpaceCity, value: 5, value2: 99 }, { value2: 46 }],
      [{ kind: LandKind.SpaceCity, value: 5, value2: 180 }, { value2: 101 }],
      [
        { kind: LandKind.SpaceSatellite, value: 1, value2: 88, dis: 60 },
        { value2: 88, dis: 46 },
      ],
    ];
    cells.forEach(([cell], i) => {
      hako.spaceMap.grid[0][i] = cell;
    });
    const { spaceMap } = await (await app.request("/api/space")).json();
    cells.forEach(([, shown], i) => {
      expect(spaceMap.grid[0][i]).toMatchObject(shown);
    });
  });

  it("[O6] 宇宙マップの応答は上位5島の宇宙資産だけを返し、収支・衛星・不満度を含めない", async () => {
    const islands: Island[] = [];
    for (let i = 0; i < 6; i++) {
      const isl = await addIsland(`Space${i}`);
      isl.spaceDissatisfaction = 9;
      isl.spa = 100 - i * 10;
      islands.push(isl);
      hako.spaceMap.grid[i][0] = {
        kind: LandKind.SpaceCity,
        value: 100 - i * 10,
        nation: isl.id,
      };
    }
    Object.assign(hako.spaceMap, { food: 500, foodP: 30, foodC: 10 });
    const body = await (await app.request("/api/space")).json();
    expect(body.topIds).toEqual(islands.slice(0, 5).map((i) => i.id));
    expect(body.islands).toHaveLength(6);
    for (const isl of body.islands) {
      const top = body.topIds.includes(isl.id);
      expect(Object.keys(isl)).toEqual([
        "id",
        "name",
        "ally",
        "isBattleField",
        ...(top ? ["spaceScore"] : []),
      ]);
    }
    expect(body.spaceMap.food).toBe(500);
    expect(body.spaceMap).not.toHaveProperty("foodP");
    expect(body.spaceMap).not.toHaveProperty("foodC");
  });

  it("[O7] 怪獣一覧と島の応答に、特殊技の番号と期間勝利数を含めない", async () => {
    const isl = await addIsland("Pet");
    isl.petMonster = makePet({ winh: 2 });
    const list = await (await app.request("/api/monsters")).json();
    const detail = await (await app.request(`/api/island/${isl.id}`)).json();
    for (const pet of [list.monsters[0].monster, detail.island.petMonster]) {
      expect(pet.name).toBe("ポチ");
      expect(pet).not.toHaveProperty("winh");
      expect(pet).not.toHaveProperty("special");
    }
    expect(isl.petMonster).toMatchObject({ winh: 2, special: 3 });
  });

  it("[O8] 統計は20ターンごとの記録だけを返し、今の値の行を付けない", async () => {
    await addIsland("Stat");
    hako.islandTurn = 20;
    recordWorldStatsHistory(hako);
    hako.islandTurn = 27;
    const stats = await (await app.request("/api/stats")).json();
    for (const key of ["worldStatsHistory", "worldHistory"]) {
      expect(stats[key].map((s: { turn: number }) => s.turn)).toEqual([20]);
    }
  });

  it("[J12] 軽量表示の最新の書き込みは、記帳したターンを出し、記帳なしなら出さない", async () => {
    const isl = await addIsland("Light");
    hako.islandTurn = 37;
    expect(extractLatestBbsTurn(isl.bbs)).toBeNull();
    expect(extractLatestBbsTurn(["0>>"])).toBeNull();
    for (const mode of ["owner", "tourist"] as const) {
      settings.lbbsAuth = 0;
      const res = await postIslandBbs(hako, isl.id, {
        mode,
        name: "名前",
        message: "本文",
        password: mode === "owner" ? "pw" : "",
      });
      if (!("ok" in res)) throw new Error(res.err);
      expect(extractLatestBbsTurn(res.bbs)).toBe(37);
    }
  });

  it("[J13] 掲示板の発言者名と記号の表示を Perl に合わせる", async () => {
    const host = await addIsland("Host");
    const guest = await addIsland("Guest");
    const name = "a<b>&lt;c";
    const res = await postIslandBbs(hako, host.id, {
      mode: "foreigner",
      foreignerId: guest.id,
      password: "pw",
      name,
      message: "1<2>3",
    });
    if (!("ok" in res)) throw new Error(res.err);
    const line = parseBbsLine(res.bbs[0]);
    expect(line).toMatchObject({
      name: `${hako.islandTurn}：${name}`,
      message: "1<2>3",
      speakerIslandId: guest.id,
    });
    expect(parseBbsEntry(res.bbs[0])?.author).toBe(name);
    const ja = getLocale("ja").format.islandName;
    const speakerIslandId = guest.id;
    expect(
      formatBbsSpeakerName({ speakerName: "A", speakerIslandId }, ja),
    ).toBe("A島");
    expect(
      formatBbsSpeakerName({ speakerName: "A(1.2.3.4)", speakerIslandId }, ja),
    ).toBe("A島(1.2.3.4)");
    expect(
      formatBbsSpeakerName({ speakerName: "管理人", speakerIslandId: 0 }, ja),
    ).toBe("管理人");

    // 島主モードは管理人パスワードでも発言者名なし
    const asOwner = await postIslandBbs(hako, host.id, {
      mode: "owner",
      password: settings.masterPassword,
      name: "n",
      message: "m",
    });
    if (!("ok" in asOwner)) throw new Error(asOwner.err);
    expect(parseBbsLine(asOwner.bbs[0])).toMatchObject({
      isOwner: true,
      speakerName: "",
    });

    // 海域・宇宙の管理人の記帳は島主の色にしない
    const space = await post("/api/space/bbs", {
      name: "n",
      message: "x>y",
      password: settings.masterPassword,
    });
    expect(parseBbsLine((await space.json()).bbs[0])).toMatchObject({
      isOwner: false,
      speakerName: "管理人",
      message: "x>y",
    });
  });

  it("[J14] 陣営内の極秘は、同じ陣営なら自分が書いた分にも (陣) を付ける", () => {
    const own = parseBbsLine("1<Guest,2<0>5：n>m");
    if (!own) throw new Error("parse failed");
    const label = (viewerAlly: number, allyBbs = 1) =>
      resolveBbsSecretLabelKind(own, {
        mode: "tourist",
        viewerAlly,
        islandAlly: 3,
        allyBbs,
      });
    expect(label(3)).toBe("ally_secret");
    expect(label(1)).toBe("secret");
    expect(label(3, 0)).toBe("secret");
  });
});
