import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import path from "node:path";
import net from "node:net";

const serverDir = path.dirname(fileURLToPath(import.meta.url));
const reasToken = "reas-integration-test-token";
const octopToken = "octop-integration-test-token";
let mockOctop, reasProcess, reasBase;
const seen = [];

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}
async function freePort() {
  const socket = net.createServer();
  const port = await listen(socket);
  await new Promise(resolve => socket.close(resolve));
  return port;
}
async function waitForReas() {
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(reasBase + "/api/health", { headers: { authorization: "Bearer " + reasToken } });
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("REAS no inició dentro del tiempo esperado.");
}

before(async () => {
  mockOctop = createServer((req, res) => {
    seen.push({ path: req.url, authorization: req.headers.authorization || null });
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/health") return res.end(JSON.stringify({ service: "Octop", version: "mock-1" }));
    if (req.url === "/api/agents") return res.end(JSON.stringify([{ agent_id: "agent_1", name: "Agente de prueba", state: "running", kind: "expert" }]));
    if (req.url === "/api/agents/agent_1/status") return res.end(JSON.stringify({ state: "running" }));
    if (req.url === "/api/agents/agent_1/chat/sessions") return res.end(JSON.stringify([{ thread_id: "thread_1", title: "Sesión de prueba" }]));
    if (req.url === "/api/agents/agent_1/chat/sessions/thread_1/history") return res.end(JSON.stringify({ messages: [{ role: "user", content: "hola" }] }));
    res.statusCode = 404;
    res.end(JSON.stringify({ error: "not found" }));
  });
  const octopPort = await listen(mockOctop);
  const reasPort = await freePort();
  reasBase = "http://127.0.0.1:" + reasPort;
  reasProcess = spawn(process.execPath, ["server.mjs"], {
    cwd: serverDir,
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(reasPort),
      REAS_ACCESS_TOKEN: reasToken,
      OCTOP_BASE_URL: "http://127.0.0.1:" + octopPort,
      OCTOP_ACCESS_TOKEN: octopToken,
      REAS_AUTONOMY_ENABLED: "false"
    },
    stdio: "ignore"
  });
  await waitForReas();
});

after(async () => {
  if (reasProcess && !reasProcess.killed) reasProcess.kill("SIGTERM");
  if (mockOctop) { mockOctop.closeAllConnections?.(); await new Promise(resolve => mockOctop.close(resolve)); }
});

async function reasGet(route, authorized = true) {
  return fetch(reasBase + route, authorized ? { headers: { authorization: "Bearer " + reasToken } } : {});
}

test("Octop proxy requires REAS authentication", async () => {
  const response = await reasGet("/api/octop/status", false);
  assert.equal(response.status, 401);
});

test("status and agent endpoints proxy to Octop with server-side credentials", async () => {
  const statusResponse = await reasGet("/api/octop/status");
  assert.equal(statusResponse.status, 200);
  const status = await statusResponse.json();
  assert.equal(status.service, "Octop");
  assert.equal(status.authenticated, true);

  const agentsResponse = await reasGet("/api/octop/agents");
  assert.equal(agentsResponse.status, 200);
  const agents = await agentsResponse.json();
  assert.equal(agents.agents[0].id, "agent_1");

  const statusAgentResponse = await reasGet("/api/octop/agents/agent_1/status");
  assert.equal(statusAgentResponse.status, 200);
  assert.equal((await statusAgentResponse.json()).state, "running");

  assert.equal(seen.find(x => x.path === "/api/health").authorization, null);
  assert.equal(seen.find(x => x.path === "/api/agents").authorization, "Bearer " + octopToken);
});

test("sessions and history are available through the REAS read-only proxy", async () => {
  const sessionsResponse = await reasGet("/api/octop/agents/agent_1/sessions");
  assert.equal(sessionsResponse.status, 200);
  const sessions = await sessionsResponse.json();
  assert.equal(sessions[0].thread_id, "thread_1");

  const historyResponse = await reasGet("/api/octop/agents/agent_1/sessions/thread_1/history");
  assert.equal(historyResponse.status, 200);
  const history = await historyResponse.json();
  assert.equal(history.messages[0].content, "hola");
});
