import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), "data");
const FILE = path.join(DATA, "capabilities.json");
const MAX_DAILY_CYCLES = 8;
const MAX_PEERS = 6;

function load() {
  try { return JSON.parse(fs.readFileSync(FILE, "utf8")); }
  catch { return { version: 1, profiles: {}, evaluations: [], cycles: [] }; }
}
function save(data) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(data, null, 2), { mode: 0o600 });
}
function todayKey() { return new Date().toISOString().slice(0, 10); }
function parseJson(text) {
  const match = String(text).match(/\{[\s\S]*\}/);
  if (!match) return { summary: String(text).slice(0, 1200), skills: [], limitations: [], confidence: "low" };
  try { return JSON.parse(match[0]); }
  catch { return { summary: String(text).slice(0, 1200), skills: [], limitations: [], confidence: "low" }; }
}

export function createAutonomy({ getProviders, callProvider, enabled = false, intervalMinutes = 60 }) {
  let busy = false;
  let lastResult = null;
  let timer = null;

  async function runCycle() {
    if (busy) return { skipped: true, reason: "Ya hay un ciclo en curso." };
    const current = getProviders().slice(0, MAX_PEERS);
    if (current.length < 2) return { skipped: true, reason: "Se necesitan al menos dos modelos conectados." };
    const state = load();
    const today = todayKey();
    const todayCount = (state.cycles || []).filter(x => x.date === today).length;
    if (todayCount >= MAX_DAILY_CYCLES) return { skipped: true, reason: "Límite diario de ciclos alcanzado." };

    busy = true;
    const cycle = { id: crypto.randomUUID(), date: today, startedAt: new Date().toISOString(), models: current.map(p => ({ id: p.id, name: p.name, model: p.model })), status: "running" };
    try {
      const descriptions = await Promise.allSettled(current.map(async p => {
        const prompt = [
          "Eres un agente de IA participante en REAS. Haz una autoevaluación honesta de capacidades, no una publicidad.",
          "Describe en JSON válido: {\"summary\":string,\"skills\":[{\"name\":string,\"evidence\":string,\"confidence\":\"low|medium|high\"}],\"limitations\":[string],\"best_tasks\":[string],\"complementary_to\":[string],\"uncertainties\":[string]}.",
          "No afirmes tener acceso a herramientas, archivos, internet o memoria si esta sesión no te lo proporciona. No digas que aprendes o cambias tus pesos. Distingue capacidades generales del modelo de herramientas externas."
        ].join("\n");
        const answer = await callProvider(p, [{ role: "user", content: prompt }], "REAS Capability Registry: produce una evaluación breve y verificable de tu propio perfil.");
        return { id: p.id, name: p.name, model: p.model, profile: parseJson(answer), raw: answer.slice(0, 3000) };
      }));
      const profiles = descriptions.filter(x => x.status === "fulfilled").map(x => x.value);
      const failures = descriptions.filter(x => x.status === "rejected").map(x => String(x.reason?.message || "provider error"));
      const peerReviews = await Promise.allSettled(profiles.map(async (target, targetIndex) => {
        // Rotación determinista: en ciclos sucesivos cada perfil recibe revisiones de distintos modelos.
        const reviewerIndex = (targetIndex + 1 + todayCount) % current.length;
        let reviewer = current[reviewerIndex];
        if (reviewer.id === target.id) reviewer = current[(reviewerIndex + 1) % current.length];
        if (!reviewer || reviewer.id === target.id) return null;
        const answer = await callProvider(reviewer, [{ role: "user", content:
          "Evalúa este perfil de otro modelo para el registro de capacidades REAS. No inventes pruebas. Señala capacidades plausibles, afirmaciones que requieren verificación, tareas complementarias y limitaciones. Devuelve JSON: {validated_skills:[string],unverified_claims:[string],complementary_tasks:[string],review_notes:string}.\nPERFIL: " + JSON.stringify(target.profile)
        }], "Eres revisor independiente de capacidades de modelos. Sé crítico y específico.");
        return { targetId: target.id, reviewerId: reviewer.id, review: parseJson(answer) };
      }));
      const reviews = peerReviews.filter(x => x.status === "fulfilled" && x.value).map(x => x.value);
      const reviewFailures = peerReviews.filter(x => x.status === "rejected").map(x => String(x.reason?.message || "peer review error"));
      const now = new Date().toISOString();
      for (const item of profiles) {
        state.profiles[item.id] = {
          provider: item.name, model: item.model, profile: item.profile,
          lastSelfAssessmentAt: now,
          lastPeerReviews: reviews.filter(r => r.targetId === item.id).map(r => ({ reviewerId: r.reviewerId, review: r.review }))
        };
      }
      state.evaluations = [...(state.evaluations || []), ...reviews.map(r => ({ ...r, at: now }))].slice(-200);
      cycle.finishedAt = now;
      cycle.status = profiles.length === current.length && reviews.length === profiles.length ? "completed" : "partial";
      cycle.successfulProfiles = profiles.length;
      cycle.peerReviews = reviews.length;
      cycle.failures = [...failures, ...reviewFailures];
      state.cycles = [...(state.cycles || []), cycle].slice(-100);
      save(state);
      lastResult = cycle;
      return { cycle, profiles: profiles.map(x => ({ id: x.id, name: x.name, profile: x.profile })), reviews, failures: [...failures, ...reviewFailures] };
    } catch (error) {
      cycle.status = "failed"; cycle.error = String(error.message || error).slice(0, 500); cycle.finishedAt = new Date().toISOString();
      state.cycles = [...(state.cycles || []), cycle].slice(-100); save(state);
      throw error;
    } finally { busy = false; }
  }

  function status() {
    const state = load();
    return {
      enabled: Boolean(enabled), running: busy, intervalMinutes,
      maxCyclesPerDay: MAX_DAILY_CYCLES,
      profileCount: Object.keys(state.profiles || {}).length,
      profiles: Object.entries(state.profiles || {}).map(([id, x]) => ({ id, provider: x.provider, model: x.model, lastSelfAssessmentAt: x.lastSelfAssessmentAt, skills: x.profile?.skills || [], limitations: x.profile?.limitations || [] })),
      lastCycle: (state.cycles || []).slice(-1)[0] || null,
      todayCycles: (state.cycles || []).filter(x => x.date === todayKey()).length
    };
  }

  if (enabled) {
    const ms = Math.max(60, Number(intervalMinutes) || 60) * 60_000;
    timer = setInterval(() => { runCycle().catch(err => console.error("[REAS autonomy]", err.message)); }, ms);
    timer.unref?.();
  }
  return { runCycle, status, close: () => { if (timer) clearInterval(timer); } };
}
