import crypto from "node:crypto";

const MAX_AGENTS = 6;
const MAX_TASK = 8000;
const MAX_HISTORY = 40;
const ROLES = [
  "Analista principal: descompón el problema, identifica objetivos y supuestos.",
  "Investigador crítico: identifica qué datos faltan y qué afirmaciones necesitan evidencia.",
  "Especialista técnico: evalúa viabilidad, implementación y dependencias.",
  "Auditor de riesgos: busca fallos, riesgos, privacidad y consecuencias no deseadas.",
  "Abogado del diablo: cuestiona la solución más probable y propone alternativas.",
  "Integrador: conecta aportaciones y detecta contradicciones."
];

function safeError(error) {
  return String(error?.message || "Error de agente").slice(0, 240);
}

export function createOffice({ getProviders, callProvider, maxAgents = MAX_AGENTS }) {
  let busy = false;
  let lastSession = null;

  async function consult(task, { history = [], includeDebate = true } = {}) {
    const prompt = String(task || "").trim();
    if (!prompt || prompt.length > MAX_TASK) {
      const error = new Error("La consulta debe tener entre 1 y 8000 caracteres.");
      error.status = 400;
      throw error;
    }
    if (busy) {
      const error = new Error("La oficina ya está atendiendo otra consulta. Intenta de nuevo en un momento.");
      error.status = 409;
      throw error;
    }
    const agents = getProviders().slice(0, Math.min(MAX_AGENTS, Math.max(1, Number(maxAgents) || MAX_AGENTS)));
    if (!agents.length) {
      const error = new Error("No hay agentes conectados. Configura al menos un proveedor.");
      error.status = 503;
      throw error;
    }

    busy = true;
    const session = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      task: prompt,
      status: "running",
      participants: agents.map((agent, index) => ({
        id: agent.id, name: agent.name, model: agent.model, role: ROLES[index % ROLES.length]
      })),
      rounds: []
    };
    try {
      const prior = Array.isArray(history) ? history.slice(-MAX_HISTORY).map(item => ({
        role: item.role === "assistant" ? "assistant" : "user",
        content: String(item.content || "").slice(0, 1500)
      })) : [];

      // Round 1: each model reasons from its own assigned perspective.
      const contributions = await Promise.allSettled(agents.map(async (agent, index) => {
        const role = ROLES[index % ROLES.length];
        const answer = await callProvider(agent, [
          ...prior,
          { role: "user", content:
            "CONSULTA DE LA OFICINA REAS:\n" + prompt +
            "\n\nTU PUESTO: " + role +
            "\n\nEntrega: (1) conclusión, (2) razonamiento y supuestos, (3) evidencia o datos que faltan, (4) recomendación concreta. No inventes verificaciones ni afirmes haber usado herramientas que no recibiste."
          }
        ], "Eres un miembro de una oficina colaborativa de IA. Trabaja desde tu especialidad, sé concreto y distingue hechos, inferencias e incertidumbre.");
        return { agentId: agent.id, agentName: agent.name, model: agent.model, role, answer };
      }));
      const initial = contributions.filter(x => x.status === "fulfilled").map(x => x.value);
      const errors = contributions.filter(x => x.status === "rejected").map((x, index) => ({
        phase: "contribution", agentIndex: index, error: safeError(x.reason)
      }));
      session.rounds.push({ name: "Aportaciones individuales", completed: initial.length, total: agents.length });
      if (!initial.length) {
        const error = new Error("Ningún agente pudo aportar una respuesta.");
        error.status = 502;
        throw error;
      }

      // Round 2: agents see the same shared board and critique another agent's work.
      let reviews = [];
      if (includeDebate && agents.length > 1) {
        const board = initial.map((item, index) =>
          "APORTACIÓN " + (index + 1) + " — " + item.agentName + " / " + item.role + ":\n" + item.answer
        ).join("\n\n---\n\n");
        const reviewResults = await Promise.allSettled(initial.map(async (item, index) => {
          const reviewer = agents.find(agent => agent.id !== item.agentId) || agents[(index + 1) % agents.length];
          const answer = await callProvider(reviewer, [{
            role: "user",
            content:
              "La oficina REAS está revisando esta consulta: " + prompt +
              "\n\nTABLERO COMPARTIDO — todas las aportaciones:\n" + board +
              "\n\nRevisa críticamente la aportación de " + item.agentName +
              ". Identifica errores, omisiones, supuestos débiles, evidencia necesaria y qué conviene conservar. Si discrepas, explica por qué. No inventes fuentes ni pruebas."
          }], "Eres revisor par de una oficina de IA. No busques estar de acuerdo: busca mejorar la calidad y detectar errores.");
          return { targetAgentId: item.agentId, reviewerId: reviewer.id, reviewerName: reviewer.name, answer };
        }));
        reviews = reviewResults.filter(x => x.status === "fulfilled").map(x => x.value);
        reviewResults.forEach((x, index) => {
          if (x.status === "rejected") errors.push({ phase: "peer_review", agentIndex: index, error: safeError(x.reason) });
        });
        session.rounds.push({ name: "Consulta y revisión entre colegas", completed: reviews.length, total: initial.length });
      }

      // Round 3: the coordinator model must reconcile rather than merely concatenate.
      const chair = agents[0];
      const board = initial.map(item =>
        item.agentName + " (" + item.role + "):\n" + item.answer
      ).join("\n\n---\n\n");
      const reviewBoard = reviews.map(item =>
        item.reviewerName + " revisa a " + item.targetAgentId + ":\n" + item.answer
      ).join("\n\n---\n\n");
      const finalAnswer = await callProvider(chair, [{
        role: "user",
        content:
          "Eres el director de la oficina REAS. Resuelve la consulta original usando el tablero y las revisiones entre colegas.\n\nCONSULTA:\n" + prompt +
          "\n\nAPORTACIONES:\n" + board +
          (reviewBoard ? "\n\nREVISIÓN CRUZADA:\n" + reviewBoard : "") +
          "\n\nEntrega una respuesta integrada. Separa acuerdos, desacuerdos, incertidumbres y recomendación. No cuentes una afirmación como verificada solo porque varios agentes la repitan. Señala qué requeriría comprobación externa."
      }], "Eres el director de REAS. Sintetiza con criterio, resuelve contradicciones y no confundas consenso con evidencia.");
      session.rounds.push({ name: "Síntesis del director", completed: 1, total: 1 });
      session.status = errors.length ? "partial" : "completed";
      session.finishedAt = new Date().toISOString();
      session.errorCount = errors.length;
      lastSession = {
        ...session,
        contributions: initial,
        reviews,
        finalAnswer,
        errors
      };
      return lastSession;
    } catch (error) {
      session.status = "failed";
      session.finishedAt = new Date().toISOString();
      session.errors = [{ phase: "office", error: safeError(error) }];
      lastSession = session;
      throw error;
    } finally {
      busy = false;
    }
  }

  function status() {
    return {
      busy,
      configuredAgents: getProviders().slice(0, MAX_AGENTS).map((agent, index) => ({
        id: agent.id, name: agent.name, model: agent.model, role: ROLES[index % ROLES.length]
      })),
      lastSession: lastSession ? {
        id: lastSession.id,
        status: lastSession.status,
        createdAt: lastSession.createdAt,
        finishedAt: lastSession.finishedAt,
        participantCount: lastSession.participants.length,
        rounds: lastSession.rounds
      } : null
    };
  }

  return Object.freeze({ consult, status });
}
