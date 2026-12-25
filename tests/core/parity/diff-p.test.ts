import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Hakojima from "../../../src/core/Hakojima";
import {
  type Island,
  lands as LandKind,
  type PetMonster,
} from "../../../src/core/Island";
import { createNewIsland } from "../../../src/core/islandActions";
import { sanitizePetImageUrl } from "../../../src/core/lib";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import type { GameRepository } from "../../../src/server/db/repository";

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
});
