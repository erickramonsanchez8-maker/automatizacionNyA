import test from "node:test";
import assert from "node:assert/strict";
import { createOctopClient } from "./octop.mjs";

test("health is a public reachability check and does not send a bearer token", async () => {
  let seen;
  const client = createOctopClient({
    baseUrl: "http://127.0.0.1:8088/",
    accessToken: "secret-test-token",
    fetchImpl: async (url, options) => {
      seen = { url, headers: options.headers };
      return new Response(JSON.stringify({ service: "Octop", version: "1.2.3" }), { status: 200 });
    }
  });
  assert.deepEqual(await client.health(), { configured: true, reachable: true, service: "Octop", version: "1.2.3" });
  assert.equal(seen.url, "http://127.0.0.1:8088/api/health");
  assert.equal(seen.headers.authorization, undefined);
});

test("agent listing requires token and sends it only in the server-side request", async () => {
  let seen;
  const client = createOctopClient({
    baseUrl: "http://127.0.0.1:8088",
    accessToken: "private-token",
    fetchImpl: async (url, options) => {
      seen = { url, headers: options.headers };
      return new Response(JSON.stringify([{ agent_id: "agent_1", name: "Research", state: "running", kind: "expert" }]), { status: 200 });
    }
  });
  assert.deepEqual(await client.listAgents(), [{
    id: "agent_1", name: "Research", state: "running", kind: "expert", unreadCount: 0, lastActive: null
  }]);
  assert.equal(seen.url, "http://127.0.0.1:8088/api/agents");
  assert.equal(seen.headers.authorization, "Bearer private-token");
});

test("missing token fails closed", async () => {
  const client = createOctopClient({ baseUrl: "http://127.0.0.1:8088", accessToken: "" });
  await assert.rejects(client.listAgents(), error => error.status === 503);
});

test("agent status rejects path injection", async () => {
  const client = createOctopClient({ baseUrl: "http://127.0.0.1:8088", accessToken: "token" });
  await assert.rejects(client.getAgentStatus("../admin"), /Identificador de agente inválido/);
});

test("invalid base URLs are rejected", () => {
  assert.throws(() => createOctopClient({ baseUrl: "file:///etc/passwd" }), /HTTP\(S\)/);
  assert.throws(() => createOctopClient({ baseUrl: "https://user:pass@example.com" }), /HTTP\(S\)/);
});

test("non-success responses do not expose remote response bodies", async () => {
  const client = createOctopClient({
    baseUrl: "http://127.0.0.1:8088",
    accessToken: "token",
    fetchImpl: async () => new Response("sensitive internal response", { status: 401 })
  });
  await assert.rejects(client.listAgents(), error => error.status === 502 && !error.message.includes("sensitive"));
});

test("session listing uses the documented sessions endpoint", async () => {
  let requested;
  const client = createOctopClient({
    baseUrl: "http://127.0.0.1:8088",
    accessToken: "token",
    fetchImpl: async url => {
      requested = url;
      return new Response(JSON.stringify([{ thread_id: "thread_1", title: "Planning" }]), { status: 200 });
    }
  });
  const sessions = await client.listSessions("agent_1");
  assert.equal(requested, "http://127.0.0.1:8088/api/agents/agent_1/chat/sessions");
  assert.equal(sessions[0].thread_id, "thread_1");
});

test("history route validates both identifiers", async () => {
  let requested;
  const client = createOctopClient({
    baseUrl: "http://127.0.0.1:8088",
    accessToken: "token",
    fetchImpl: async url => {
      requested = url;
      return new Response(JSON.stringify({ messages: [] }), { status: 200 });
    }
  });
  await client.getHistory("agent_1", "thread_1");
  assert.equal(requested, "http://127.0.0.1:8088/api/agents/agent_1/chat/sessions/thread_1/history");
  await assert.rejects(client.getHistory("agent_1", "../admin"), /Identificador de conversación inválido/);
});

test("sliding token renewal is retained for subsequent requests", async () => {
  const authorization = [];
  let call = 0;
  const client = createOctopClient({
    baseUrl: "http://127.0.0.1:8088",
    accessToken: "old-token",
    fetchImpl: async (_url, options) => {
      authorization.push(options.headers.authorization);
      call++;
      if (call === 1) return new Response("[]", { status: 200, headers: { "x-octop-access-token": "renewed-token" } });
      return new Response(JSON.stringify({ state: "running" }), { status: 200 });
    }
  });
  await client.listAgents();
  await client.getAgentStatus("agent_1");
  assert.deepEqual(authorization, ["Bearer old-token", "Bearer renewed-token"]);
});

test("remote Octop endpoints require HTTPS", () => {
  assert.throws(() => createOctopClient({ baseUrl: "http://octop.example.com" }), /Usa HTTPS/);
  assert.doesNotThrow(() => createOctopClient({ baseUrl: "http://localhost:8088" }));
});
