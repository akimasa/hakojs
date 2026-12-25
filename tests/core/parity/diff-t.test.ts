import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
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
import { SubmapBbsSection } from "../../../src/web/components/SubmapBbsSection";
import { I18nProvider } from "../../../src/web/i18n/I18nContext";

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

function renderSpaceBbs(
  props: Partial<Parameters<typeof SubmapBbsSection>[0]>,
): string {
  const noop = () => {};
  return renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(
        I18nProvider,
        null,
        createElement(SubmapBbsSection, {
          variant: "space",
          bbs: [],
          islands: [],
          bbsName: "",
          bbsMessage: "",
          bbsPostType: "public",
          bbsIslandId: "",
          bbsPassword: "",
          deleteIdx: 0,
          bbsStatus: null,
          onChangeName: noop,
          onChangeMessage: noop,
          onChangePostType: noop,
          onChangeIslandId: noop,
          onChangePassword: noop,
          onChangeDeleteIdx: noop,
          onSubmit: noop,
          onDelete: noop,
          ...props,
        }),
      ),
    ),
  );
}

describe("J22: 宇宙の掲示板の島選択欄に付く陣営の印 (Perl hako-io.cgi:73-81)", () => {
  it("/api/space が所属陣営を返し、選択欄に印が付く", async () => {
    const server = setupServer();
    const isl = await mustCreate(server, "CampIsl", "pw");
    isl.ally = 1;
    const res = await server.app.request("/api/space");
    const body = (await res.json()) as {
      islands: Array<{
        id: number;
        name: string;
        ally: number;
        isBattleField: boolean;
      }>;
    };
    expect(body.islands[0]).toMatchObject({ ally: 1, isBattleField: false });

    const html = renderSpaceBbs({
      islands: body.islands,
      settings: { useLbbs: 1, lbbsAuth: 1, lbbsAnon: 0, allyFlg: 1 },
    });
    expect(html).toContain("＋ CampIsl島");
  });
});
