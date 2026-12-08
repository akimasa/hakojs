import type { AddressInfo } from "node:net";
import { createAdaptorServer } from "@hono/node-server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import Hakojima from "../../src/core/Hakojima";
import settings, {
  applyRuleset,
  resetSettingsToDefaults,
} from "../../src/core/settings";
import { extractClientNetworkInfo } from "../../src/server/api";
import { createApp } from "../../src/server/app";
import { openNodeRepository } from "../../src/server/db/node-driver";
import type { GameRepository } from "../../src/server/db/repository";

function makeMockContext(
  headers: Record<string, string | undefined>,
  env?: unknown,
) {
  const lower = new Map<string, string>();
  for (const [k, v] of Object.entries(headers)) {
    if (v !== undefined) {
      lower.set(k.toLowerCase(), v);
    }
  }
  return {
    req: {
      header: (name: string) => lower.get(name.toLowerCase()),
    },
    env,
  };
}

describe("Direct connection REMOTE_ADDR fallback (Perl hako-io.cgi:167-196)", () => {
  const repos: GameRepository[] = [];

  function setupServer() {
    const repo = openNodeRepository(":memory:");
    repos.push(repo);
    const hako = new Hakojima();
    repo.saveAll(hako);
    const app = createApp(hako, repo);
    return { app, hako, repo };
  }

  beforeEach(() => {
    applyRuleset("qhako");
  });

  afterEach(() => {
    resetSettingsToDefaults();
    while (repos.length > 0) {
      repos.pop()?.close();
    }
  });

  it("extracts socket remoteAddress from c.env when proxy headers are absent", () => {
    expect(
      extractClientNetworkInfo(
        makeMockContext(
          {},
          { incoming: { socket: { remoteAddress: "198.51.100.42" } } },
        ),
      ),
    ).toEqual({ clientIp: "198.51.100.42", clientHost: undefined });

    expect(
      extractClientNetworkInfo(
        makeMockContext(
          {},
          {
            server: {
              incoming: { socket: { remoteAddress: "203.0.113.10" } },
            },
          },
        ),
      ),
    ).toEqual({ clientIp: "203.0.113.10", clientHost: undefined });

    // IPv4-mapped IPv6 は IPv4 へ正規化、純粋な IPv6 は維持
    expect(
      extractClientNetworkInfo(
        makeMockContext(
          {},
          { incoming: { socket: { remoteAddress: "::ffff:127.0.0.1" } } },
        ),
      ).clientIp,
    ).toBe("127.0.0.1");

    expect(
      extractClientNetworkInfo(
        makeMockContext({}, { incoming: { socket: { remoteAddress: "::1" } } }),
      ).clientIp,
    ).toBe("::1");

    // env 未設定時は undefined
    expect(extractClientNetworkInfo(makeMockContext({}))).toEqual({
      clientIp: undefined,
      clientHost: undefined,
    });
  });

  it("prefers proxy headers over socket remoteAddress when present", () => {
    const env = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };

    expect(
      extractClientNetworkInfo(
        makeMockContext({ "cf-connecting-ip": "198.51.100.1" }, env),
      ).clientIp,
    ).toBe("198.51.100.1");

    expect(
      extractClientNetworkInfo(
        makeMockContext({ "x-forwarded-for": "198.51.100.2, 10.0.0.1" }, env),
      ).clientIp,
    ).toBe("198.51.100.2");

    expect(
      extractClientNetworkInfo(
        makeMockContext({ "x-real-ip": "198.51.100.3" }, env),
      ).clientIp,
    ).toBe("198.51.100.3");
  });

  it("records socket remoteAddress in axeslog and BBS get_host without proxy headers", async () => {
    const { app, hako } = setupServer();
    settings.lipdisp = 1;
    settings.useLbbs = 1;
    settings.lbbsAnon = 1;

    const env = {
      incoming: { socket: { remoteAddress: "::ffff:198.51.100.77" } },
    };

    // axeslog ミドルウェア (トップ閲覧 GET /api/islands は topAxes=2 で記録)
    settings.topAxes = 2;
    const res = await app.request("/api/islands", {}, env);
    expect(res.status).toBe(200);
    expect(hako.community.accessStats.recent[0]?.ip).toBe("198.51.100.77");
    expect(hako.community.accessStats.recent[0]?.host).toBe("198.51.100.77");

    // 海域BBS投稿 (get_host 相当)
    const bbsRes = await app.request(
      "/api/ocean/bbs",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "テスト",
          message: "直接接続テスト",
          postType: "anon",
        }),
      },
      env,
    );
    expect(bbsRes.status).toBe(200);
    const bbsBody = (await bbsRes.json()) as { bbs: string[] };
    // 匿名投稿の発信元IPは内部保存されるが、一般閲覧者レスポンスでは秘匿される (w4_06)
    expect(hako.oceanMap.bbs[0]).toContain("(198.51.100.77)");
    expect(bbsBody.bbs[0]).toContain("3<匿名<0>");
    expect(bbsBody.bbs[0]).not.toContain("198.51.100.77");
  });

  it("captures direct client IP over a real @hono/node-server HTTP socket", async () => {
    const { app, hako } = setupServer();
    settings.topAxes = 2;
    const server = createAdaptorServer({ fetch: app.fetch });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });

    try {
      const addr = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/islands`);
      expect(res.status).toBe(200);
      expect(hako.community.accessStats.recent[0]?.ip).toBe("127.0.0.1");
      expect(hako.community.accessStats.recent[0]?.host).toBe("127.0.0.1");
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    }
  });
});
