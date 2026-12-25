import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Hakojima from "../../../src/core/Hakojima";
import { createNewIsland } from "../../../src/core/islandActions";
import { getIsland } from "../../../src/core/queries";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../../src/core/settings";
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import type { GameRepository } from "../../../src/server/db/repository";

const repos: GameRepository[] = [];

function setupServer() {
  const repo = openNodeRepository(":memory:");
  repos.push(repo);
  const hako = new Hakojima();
  repo.saveAll(hako);
  const app = createApp(hako, repo);
  const post = (path: string, body: unknown) =>
    app.request(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  return { app, hako, repo, post };
}

async function mustCreate(
  { hako, repo }: ReturnType<typeof setupServer>,
  name: string,
  password: string,
) {
  const res = await createNewIsland(hako, {
    name,
    password,
    password2: password,
  });
  if (!res.ok) throw new Error(res.err);
  const island = getIsland(hako, res.id);
  if (!island) throw new Error("island not found");
  repo.saveAll(hako);
  return island;
}

beforeEach(() => {
  resetSettingsToDefaults();
  applyRuleset("qhako");
});

afterEach(() => {
  resetSettingsToDefaults();
  for (const r of repos.splice(0)) r.close();
});

describe("J21: 島のパスワードがゲスト用と同じ島の記帳 (Perl hako-map.cgi:590-599)", () => {
  it("島主の記帳は通り、他の島への記帳は GUEST になる", async () => {
    settings.guestPassword = "bbsPass";
    const server = setupServer();
    const { post } = server;
    const own = await mustCreate(server, "OwnIsl", "bbsPass");
    const other = await mustCreate(server, "OtherIsl", "other-pw");

    const ownRes = await post(`/api/island/${own.id}/bbs`, {
      mode: "owner",
      name: "主",
      message: "自島",
      password: "bbsPass",
    });
    expect(ownRes.status).toBe(200);
    expect(own.bbs[0]).toMatch(/^1>[0-9]+：主>自島$/);

    const foreignRes = await post(`/api/island/${other.id}/bbs`, {
      mode: "foreigner",
      name: "主",
      message: "他島",
      password: "bbsPass",
      foreignerId: own.id,
    });
    expect(foreignRes.status).toBe(200);
    expect(other.bbs[0]).toMatch(/^0<GUEST<0>/);
  });

  it("島のパスワードが違う島では、ゲスト用パスワードで島主になれない", async () => {
    settings.guestPassword = "bbsPass";
    const server = setupServer();
    const isl = await mustCreate(server, "OwnIsl", "own-pw");
    const res = await server.post(`/api/island/${isl.id}/bbs`, {
      mode: "owner",
      name: "客",
      message: "なりすまし",
      password: "bbsPass",
    });
    expect(res.status).toBe(403);
  });
});
