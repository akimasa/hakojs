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
import { getLocale } from "../../../src/i18n";
import { createApp } from "../../../src/server/app";
import { openNodeRepository } from "../../../src/server/db/node-driver";
import type { GameRepository } from "../../../src/server/db/repository";
import { SubmapBbsSection } from "../../../src/web/components/SubmapBbsSection";
import { I18nProvider } from "../../../src/web/i18n/I18nContext";
import {
  buildExchangeNotes,
  formatExchangeAmount,
} from "../../../src/web/lib/exchange";
import { describeDeleteError } from "../../../src/web/pages/ExchangePage";
import { padLbbsRows } from "../../../src/web/pages/LbbsListPage";
import { getExchangeBidView } from "../../../src/web/pages/LoginPage";
import {
  describeProfileSaveError,
  mergeProfileForm,
  profileFieldMaxLength,
} from "../../../src/web/pages/ProfilesPage";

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

type LbbsBody = {
  entries: Array<{
    source: string;
    turn: number;
    isRecent: boolean;
    masked?: boolean;
    postType?: string;
    speakerName?: string;
    raw: string;
  }>;
};

describe("J17: 横断掲示板のパスワード違い (Perl lbbslist.cgi:277-281, 390-393)", () => {
  it("管理人・島のどちらのパスワードが違っても、極秘を伏せた一覧を返す", async () => {
    settings.masterPassword = "master-pw";
    const server = setupServer();
    const isl = await mustCreate(server, "SecretIsl", "own-pw");
    isl.bbs = [
      `1<SecretIsl,${isl.id}<0>1：送信者>秘密の本文`,
      "0<<0>1：客>公開の本文",
    ];
    server.hako.spaceMap.bbs = [`1<SecretIsl,${isl.id}<0>1：送信者>宇宙の秘密`];

    for (const body of [
      { masterPassword: "wrong" },
      { viewerIslandId: isl.id, password: "wrong" },
      { masterPassword: "wrong", viewerIslandId: isl.id, password: "wrong" },
    ]) {
      const res = await server.post("/api/lbbs", body);
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain("公開の本文");
      expect(text).not.toContain("秘密の本文");
      expect(text).not.toContain("宇宙の秘密");
      expect(text).not.toContain("送信者");
      const masked = (JSON.parse(text) as LbbsBody).entries.filter(
        (e) => e.masked,
      );
      expect(masked).toHaveLength(2);
      for (const e of masked) {
        expect(e.speakerName).toBeUndefined();
        expect(e.postType).toBeUndefined();
        expect(e.turn).toBe(0);
      }
    }

    // 島のパスワードが違っても、管理人パスワードが正しければ全部見える
    const master = await server.post("/api/lbbs", {
      masterPassword: "master-pw",
      viewerIslandId: isl.id,
      password: "wrong",
    });
    expect(await master.text()).toContain("秘密の本文");
  });
});

describe("J16: 横断掲示板からのゲスト用パスワードでの記帳 (Perl lbbslist.cgi:419, hako-map.cgi:555-576)", () => {
  it("記帳した後の一覧の取得が通り、自島への記帳も GUEST として通る", async () => {
    settings.guestPassword = "bbsPass";
    const server = setupServer();
    const own = await mustCreate(server, "OwnIsl", "own-pw");
    const other = await mustCreate(server, "OtherIsl", "other-pw");
    for (const target of [other, own]) {
      const res = await server.post(`/api/island/${target.id}/bbs`, {
        mode: "foreigner",
        name: "客",
        message: "ゲストの記帳",
        password: "bbsPass",
        foreignerId: own.id,
      });
      expect(res.status).toBe(200);
      expect(target.bbs[0]).toMatch(/^0<GUEST<0>/);
    }
    const list = await server.post("/api/lbbs", {
      viewerIslandId: own.id,
      password: "bbsPass",
    });
    expect(list.status).toBe(200);
    const body = (await list.json()) as LbbsBody;
    expect(body.entries.filter((e) => e.speakerName === "GUEST")).toHaveLength(
      2,
    );
  });
});

describe("J20: 横断掲示板の表示 (Perl lbbslist.cgi:424-468)", () => {
  it("伏せた極秘は、直近30ターンの記帳かどうかだけを伝える", async () => {
    const server = setupServer();
    server.hako.islandTurn = 100;
    const isl = await mustCreate(server, "SecretIsl", "own-pw");
    isl.bbs = [
      `1<SecretIsl,${isl.id}<0>70：送信者>新しい秘密`,
      `1<SecretIsl,${isl.id}<0>69：送信者>古い秘密`,
    ];
    server.hako.spaceMap.bbs = [`1<SecretIsl,${isl.id}<0>70：送信者>宇宙`];
    server.hako.oceanMap.bbs = [`1<SecretIsl,${isl.id}<0>69：送信者>海域`];
    const res = await server.post("/api/lbbs", {});
    const { entries } = (await res.json()) as LbbsBody;
    expect(entries.map((e) => [e.masked, e.turn, e.isRecent])).toEqual([
      [true, 0, true],
      [true, 0, false],
      [true, 0, true],
      [true, 0, false],
    ]);
  });

  it("記帳の無い行を足して、いつも lbbsMax 行にする", () => {
    const entry = {
      source: "A",
      turn: 1,
      isRecent: true,
      secret: false,
      raw: "0<<0>1：客>本文",
    };
    expect(padLbbsRows([entry], 3)).toEqual([entry, null, null]);
    expect(padLbbsRows([], 2)).toEqual([null, null]);
    expect(padLbbsRows([entry, entry], 1)).toEqual([entry, entry]);
  });

  it("宇宙・海域の掲示板で、もう無い島の発言者名をリンクにしない", () => {
    const html = renderSpaceBbs({
      bbs: ["0<現存島,1<0>5：A>本文1", "0<消滅島,2<0>5：B>本文2"],
      islands: [{ id: 1, name: "現存" }],
      settings: { useLbbs: 1, lbbsAuth: 1, lbbsAnon: 0, lbbsSpeaker: 1 },
    });
    expect(html).toContain('href="/island/1"');
    expect(html).not.toContain('href="/island/2"');
    expect(html).toContain("消滅島");
  });
});

const saved = {
  bio: "保存済みの紹介",
  address: "保存済みの住所",
  age: "20",
  sex: "male" as const,
  job: "",
  email: "",
  icq: "",
  webTitle: "",
  webAddress: "",
  photo: "",
  bestWeb1: "",
  bestWeb2: "",
  bestWeb3: "",
  hideProfile: true,
};

describe("F3: 編集中のプロフィールの取り直し (Perl profile.cgi:918)", () => {
  it("書き換えた欄は残し、触っていない欄だけを保存済みの内容にする", () => {
    const editing = { ...saved, bio: "書きかけ", address: "", age: "" };
    expect(
      mergeProfileForm(
        { ...editing, hideProfile: false },
        saved,
        new Set(["bio", "address"]),
      ),
    ).toEqual({ ...saved, bio: "書きかけ", address: "" });
  });

  it("何も書き換えていなければ、すべて保存済みの内容にする", () => {
    const blank = { ...saved, bio: "", address: "", hideProfile: false };
    expect(mergeProfileForm(blank, saved, new Set())).toEqual(saved);
  });
});

describe("F4: プロフィールの欄の長さ (Perl profile.cgi:788-835, 897-911)", () => {
  it("入力欄は Perl の上限で止め、保存済みの長い内容はその長さまで編集できる", () => {
    expect(profileFieldMaxLength("address", saved)).toBe(40);
    expect(profileFieldMaxLength("age", saved)).toBe(3);
    expect(profileFieldMaxLength("icq", saved)).toBe(10);
    expect(profileFieldMaxLength("photo", saved)).toBe(80);
    const long = { ...saved, photo: `https://example.com/${"a".repeat(130)}` };
    expect(profileFieldMaxLength("photo", long)).toBe(150);
  });

  it("保存を断ったときは欄の名前を返し、パスワード違いと分けて案内する", async () => {
    const server = setupServer();
    const isl = await mustCreate(server, "ProfIsl", "own-pw");
    const base = { password: "own-pw", bio: "紹介", hideProfile: false };

    const tooLong = await server.post(`/api/profiles/${isl.id}`, {
      ...base,
      address: "あ".repeat(81),
      bestWebsites: ["a".repeat(201), "b".repeat(201)],
    });
    expect(tooLong.status).toBe(400);
    const longBody = (await tooLong.json()) as { fields: string[] };
    expect(longBody.fields).toEqual(["address", "bestWebsites"]);
    expect(describeProfileSaveError(longBody, true)).toBe(
      "保存に失敗しました。次の欄が長すぎるか、使えない文字を含んでいます: 住所、おすすめサイト",
    );
    expect(server.hako.community.profiles[isl.id]).toBeUndefined();

    const wrongPw = await server.post(`/api/profiles/${isl.id}`, {
      ...base,
      password: "wrong",
    });
    expect(wrongPw.status).toBe(403);
    expect(
      describeProfileSaveError(
        (await wrongPw.json()) as { errCode: string },
        true,
      ),
    ).toContain("パスワードを確認");
    expect(describeProfileSaveError(null, true)).toBe("保存に失敗しました。");

    // 以前の上限いっぱいの内容も、これまでどおり保存できる
    const legacy = await server.post(`/api/profiles/${isl.id}`, {
      ...base,
      address: "あ".repeat(80),
    });
    expect(legacy.status).toBe(200);
  });
});

describe("X5: 取引の応募と削除 (Perl exchange.cgi:727-774, 960-966)", () => {
  it("他島の取引と、もう無い取引を分けて返す", async () => {
    const server = setupServer();
    const seller = await mustCreate(server, "SellIsl", "sell-pw");
    const other = await mustCreate(server, "OtherIsl", "other-pw");
    const created = await server.post("/api/exchange/offer", {
      islandId: seller.id,
      password: "sell-pw",
      sellResource: "ore",
      sellAmount: 50,
      wantResource: "money",
      wantAmount: 100,
    });
    const { offer } = (await created.json()) as { offer: { id: number } };
    const del = async (islandId: number, password: string) => {
      const res = await server.post("/api/exchange/delete", {
        offerId: offer.id,
        islandId,
        password,
      });
      const body = (await res.json()) as { reason?: string };
      return { status: res.status, reason: body.reason };
    };

    const notOwner = await del(other.id, "other-pw");
    expect(notOwner).toEqual({ status: 403, reason: "NOT_OWNER" });
    expect(describeDeleteError(notOwner.reason, true)).toBe(
      "これは他島の依頼した取引です。",
    );
    expect(server.hako.community.offers).toHaveLength(1);

    const wrongPw = await del(seller.id, "wrong");
    expect(wrongPw).toEqual({ status: 403, reason: undefined });
    expect(describeDeleteError(wrongPw.reason, true)).toContain("パスワード");

    expect((await del(seller.id, "sell-pw")).status).toBe(200);
    const gone = await del(seller.id, "sell-pw");
    expect(gone).toEqual({ status: 404, reason: "OFFER_NOT_FOUND" });
    expect(describeDeleteError(gone.reason, true)).toBeNull();

    const bid = await server.post("/api/exchange/bid", {
      offerId: offer.id,
      islandId: other.id,
      password: "other-pw",
      bidAmount: 105,
    });
    expect(await bid.json()).toMatchObject({ reason: "OFFER_NOT_FOUND" });
  });
});

describe("X6: 取引所の説明と単位 (Perl exchange.cgi:36, 368-381)", () => {
  type Info = { delTurns: number; autoMode: boolean; penaltySwitch: boolean };

  it("期限・自動処理・制裁の有無を、いまの設定から説明する", async () => {
    const server = setupServer();
    const notesNow = async () => {
      const res = await server.app.request("/api/exchange");
      return buildExchangeNotes((await res.json()) as Info, true);
    };
    const byDefault = await notesNow();
    expect(byDefault.map((n) => n.text).join("\n")).toContain("12 ターン");
    expect(byDefault.filter((n) => n.warning).map((n) => n.text)).toEqual([
      "不足があると制裁が行われます。",
    ]);

    settings.exchangeDelTurns = 5;
    settings.exchangeAutoMode = false;
    settings.exchangePenaltySwitch = false;
    const changed = await notesNow();
    expect(changed.map((n) => n.text).join("\n")).toContain("5 ターン");
    expect(changed.filter((n) => n.warning).map((n) => n.text)).toEqual([
      "取引が成立したら責任を持って取引を実行してください。自動では実行されません。",
    ]);
  });

  it("数量に単位を付ける", () => {
    const { format } = getLocale("ja");
    expect(
      ["money", "food", "ore", "oil", "weapon"].map((r) =>
        formatExchangeAmount(format, r, 100),
      ),
    ).toEqual(["100億円", "10000トン", "100トン", "100万バレル", "100万トン"]);
  });
});

describe("X7: 更新された取引情報の応募欄 (Perl exchange.cgi infoExchange2)", () => {
  it("応募が無ければ数量0・島なし、あれば応募した島と数量を出す", () => {
    // 応募前の bidAmount には希望数量が入っている
    expect(getExchangeBidView({ bidderId: 0, bidAmount: 100 })).toEqual({
      amount: 0,
      bidderId: null,
    });
    expect(getExchangeBidView({ bidderId: 3, bidAmount: 120 })).toEqual({
      amount: 120,
      bidderId: 3,
    });
  });
});
