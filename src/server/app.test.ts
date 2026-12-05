import { afterEach, describe, expect, it } from "vitest";
import coms from "../core/coms";
import Hakojima from "../core/Hakojima";
import { createApp } from "./app";
import { GameRepository } from "./db/repository";

describe("Hono API routes", () => {
  const repos: GameRepository[] = [];

  function setupServer() {
    const repo = GameRepository.open(":memory:");
    repos.push(repo);
    const hako = new Hakojima();
    repo.saveAll(hako);
    const app = createApp(hako, repo);
    return { app, hako, repo };
  }

  afterEach(() => {
    while (repos.length > 0) {
      repos.pop()?.close();
    }
  });

  it("handles full island lifecycle: create, summary, tourism, login, command update, and debug turn", async () => {
    const { app, repo } = setupServer();

    // Initial summary
    const initRes = await app.request("/api/islands");
    expect(initRes.status).toBe(200);
    const initBody = await initRes.json();
    expect(initBody.islands).toEqual([]);

    // Invalid island creation -> 400
    const badCreateRes = await app.request("/api/island/new", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Test", password: "pw1", password2: "pw2" }),
    });
    expect(badCreateRes.status).toBe(400);

    // Valid island creation -> 200
    const createRes = await app.request("/api/island/new", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "TestIsland",
        password: "mypassword",
        password2: "mypassword",
      }),
    });
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as { id: number };
    expect(created.id).toBe(1);

    // Tourism view -> 200 (without password)
    const viewRes = await app.request(`/api/island/${created.id}`);
    expect(viewRes.status).toBe(200);
    const viewBody = await viewRes.json();
    expect(viewBody.island.name).toBe("TestIsland");
    expect(viewBody.island.password).toBeUndefined();

    // Missing island -> 404
    const notFoundRes = await app.request("/api/island/999");
    expect(notFoundRes.status).toBe(404);

    // Wrong password login -> 403
    const badLoginRes = await app.request(`/api/island/${created.id}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "wrong" }),
    });
    expect(badLoginRes.status).toBe(403);

    // Correct login -> 200
    const loginRes = await app.request(`/api/island/${created.id}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "mypassword" }),
    });
    expect(loginRes.status).toBe(200);
    const loginBody = await loginRes.json();
    expect(loginBody.island.commands.length).toBeGreaterThan(0);

    // Update commands -> 200 and persisted in SQLite
    const nextCommands = [...loginBody.island.commands];
    nextCommands[0] = {
      kind: coms.coms.prepare.id,
      target: created.id,
      x: 5,
      y: 5,
      arg: 1,
    };
    const updateRes = await app.request(
      `/api/island/${created.id}/command/update`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password: "mypassword",
          commands: nextCommands,
        }),
      },
    );
    expect(updateRes.status).toBe(200);

    const restored = new Hakojima();
    repo.loadInto(restored);
    expect(restored.getIsland(created.id)?.commands[0]).toEqual(
      nextCommands[0],
    );

    // Advance turn via debug endpoint
    const debugRes = await app.request("/api/debug");
    expect(debugRes.status).toBe(200);

    const afterTurn = new Hakojima();
    repo.loadInto(afterTurn);
    expect(afterTurn.islandTurn).toBe(2);
  });
});
