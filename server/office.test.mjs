import test from "node:test";
import assert from "node:assert/strict";
import { createOffice } from "./office.mjs";

function setup({ count = 3, failIds = [] } = {}) {
  const agents = Array.from({ length: count }, (_, index) => ({
    id: "agent-" + index, name: "Agente " + index, model: "model-" + index
  }));
  const calls = [];
  const office = createOffice({
    getProviders: () => agents,
    callProvider: async (agent, messages, system) => {
      calls.push({ id: agent.id, messages, system });
      if (failIds.includes(agent.id)) throw new Error("simulated provider failure");
      return "Aporte de " + agent.id;
    }
  });
  return { office, calls };
}

test("office runs contributions, peer reviews and director synthesis", async () => {
  const { office, calls } = setup();
  const result = await office.consult("Diseña una estrategia de respaldo");
  assert.equal(result.status, "completed");
  assert.equal(result.contributions.length, 3);
  assert.equal(result.reviews.length, 3);
  assert.equal(result.revisions.length, 3);
  assert.equal(result.rounds.length, 4);
  assert.equal(result.finalAnswer, "Aporte de agent-0");
  assert.equal(calls.length, 10);
  assert.ok(calls.some(call => call.messages[0].content.includes("TABLERO COMPARTIDO")));
});

test("single agent still produces a useful consultation without peer review", async () => {
  const { office } = setup({ count: 1 });
  const result = await office.consult("Explica un concepto");
  assert.equal(result.contributions.length, 1);
  assert.equal(result.reviews.length, 0);
  assert.equal(result.revisions.length, 1);
  assert.equal(result.status, "completed");
});

test("failed agents are reported while successful agents continue", async () => {
  const { office } = setup({ count: 3, failIds: ["agent-2"] });
  const result = await office.consult("Evalúa una propuesta");
  assert.equal(result.status, "partial");
  assert.equal(result.contributions.length, 2);
  assert.ok(result.errors.length >= 1);
});

test("rejects empty or oversized tasks", async () => {
  const { office } = setup();
  await assert.rejects(office.consult("  "), /entre 1 y 8000/);
  await assert.rejects(office.consult("x".repeat(8001)), /entre 1 y 8000/);
});

test("prevents concurrent consultations", async () => {
  let releaseFirst;
  let callCount = 0;
  const agents = [{ id: "a", name: "A", model: "m" }];
  const office = createOffice({
    getProviders: () => agents,
    callProvider: async () => {
      callCount++;
      if (callCount === 1) return new Promise(resolve => { releaseFirst = () => resolve("ok"); });
      return "ok";
    }
  });
  const first = office.consult("Primera");
  await new Promise(resolve => setImmediate(resolve));
  await assert.rejects(office.consult("Segunda"), /ya está atendiendo/);
  releaseFirst();
  await first;
});
