import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Hakojima from "../../../src/core/Hakojima";
import type { Island, PetMonster } from "../../../src/core/Island";
import { createNewIsland } from "../../../src/core/islandActions";
import { sanitizePetImageUrl } from "../../../src/core/lib";
import {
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
});
