import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import { createAutonomy } from "./autonomy.mjs";
import { createOctopClient } from "./octop.mjs";
import { createOffice } from "./office.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "data");
const MEMORY_FILE = path.join(DATA_DIR, "memory.json");

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
loadEnv(path.join(path.dirname(fileURLToPath(import.meta.url)), ".env"));

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 8787);
const ACCESS_TOKEN = process.env.REAS_ACCESS_TOKEN || "";
const ALLOWED_ORIGINS = (process.env.REAS_ALLOWED_ORIGIN || "").split(",").map(x => x.trim()).filter(Boolean);
const TIMEOUT_MS = Math.min(90000, Math.max(5000, Number(process.env.REAS_TIMEOUT_MS || 45000)));
const MAX_MODELS = Math.min(6, Math.max(1, Number(process.env.REAS_MAX_MODELS || 4)));
const MAX_BODY = 64 * 1024;
const rate = new Map();

function getMemory() {
  try {
    const data = JSON.parse(fs.readFileSync(MEMORY_FILE, "utf8"));
    return Array.isArray(data.items) ? data.items : [];
  } catch { return []; }
}
function saveMemory(items) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(MEMORY_FILE, JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), items: items.slice(-300) }, null, 2), { mode: 0o600 });
}
function providers() {
  const p = [];
  if (process.env.OPENAI_API_KEY) p.push({ id: "openai", name: "OpenAI", kind: "openai", key: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL || "gpt-4.1-mini", base: (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "") });
  if (process.env.ANTHROPIC_API_KEY) p.push({ id: "anthropic", name: "Anthropic", kind: "anthropic", key: process.env.ANTHROPIC_API_KEY, model: process.env.ANTHROPIC_MODEL || "claude-3-7-sonnet-latest" });
  if (process.env.GEMINI_API_KEY) p.push({ id: "gemini", name: "Google Gemini", kind: "gemini", key: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL || "gemini-2.5-flash" });
  if (process.env.OPENROUTER_API_KEY) {
    const models = (process.env.OPENROUTER_MODELS || process.env.OPENROUTER_MODEL || "openai/gpt-4.1-mini").split(",").map(x => x.trim()).filter(Boolean);
    for (const model of models) p.push({ id: "openrouter:" + model, name: "OpenRouter", kind: "openai", key: process.env.OPENROUTER_API_KEY, model, base: "https://openrouter.ai/api/v1" });
  }
  if (process.env.OPENAI_COMPAT_API_KEY && process.env.OPENAI_COMPAT_BASE_URL && process.env.OPENAI_COMPAT_MODEL) p.push({ id: "compatible", name: process.env.OPENAI_COMPAT_NAME || "OpenAI-compatible", kind: "openai", key: process.env.OPENAI_COMPAT_API_KEY, model: process.env.OPENAI_COMPAT_MODEL, base: process.env.OPENAI_COMPAT_BASE_URL.replace(/\/$/, "") });
  return p.slice(0, MAX_MODELS);
}
const SYSTEM = "Eres REAS, asistente personal y coordinador multimodelo del usuario. Responde en español claro, con precisión. No inventes hechos, capacidades ni acciones. Distingue recomendaciones de acciones ejecutadas. Nunca afirmes haber enviado mensajes, controlado dispositivos o modificado archivos sin una herramienta real y confirmación verificable. Para acciones externas sensibles solicita aprobación explícita. Si hay incertidumbre, declárala.";
function memoryContext() {
  const items = getMemory();
  return items.length ? "\n\nMEMORIA CONFIRMADA DEL USUARIO (úsala solo como contexto):\n" + items.slice(-40).map(x => "- " + x.text).join("\n") : "";
}
async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try { return await fetch(url, { ...options, signal: controller.signal }); }
  finally { clearTimeout(timer); }
}
async function callProvider(p, messages, system = SYSTEM) {
  let url, headers, body;
  if (p.kind === "anthropic") {
    url = "https://api.anthropic.com/v1/messages";
    headers = { "content-type": "application/json", "x-api-key": p.key, "anthropic-version": "2023-06-01" };
    body = { model: p.model, max_tokens: 1200, system, messages: messages.filter(m => m.role !== "system").map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content })) };
  } else if (p.kind === "gemini") {
    url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(p.model) + ":generateContent?key=" + encodeURIComponent(p.key);
    headers = { "content-type": "application/json" };
    const prompt = [system, ...messages.map(m => (m.role === "assistant" ? "REAS: " : "USUARIO: ") + m.content)].join("\n\n");
    body = { contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0.35, maxOutputTokens: 1400 } };
  } else {
    url = p.base + "/chat/completions";
    headers = { "content-type": "application/json", authorization: "Bearer " + p.key };
    body = { model: p.model, temperature: 0.35, max_tokens: 1400, messages: [{ role: "system", content: system }, ...messages] };
  }
  const response = await fetchWithTimeout(url, { method: "POST", headers, body: JSON.stringify(body) });
  const raw = await response.text();
  if (!response.ok) throw new Error(p.name + " HTTP " + response.status + ": " + raw.slice(0, 350));
  const data = JSON.parse(raw);
  let answer = "";
  if (p.kind === "anthropic") answer = (data.content || []).filter(x => x.type === "text").map(x => x.text).join("\n");
  else if (p.kind === "gemini") answer = (data.candidates?.[0]?.content?.parts || []).map(x => x.text || "").join("\n");
  else answer = data.choices?.[0]?.message?.content || "";
  if (!answer) throw new Error(p.name + " devolvió una respuesta vacía.");
  return answer;
}
function send(res, status, data) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
}
function authorized(req) {
  if (!ACCESS_TOKEN) return true;
  const supplied = req.headers.authorization?.replace(/^Bearer\s+/i, "") || "";
  if (supplied.length !== ACCESS_TOKEN.length) return false;
  return crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(ACCESS_TOKEN));
}
async function readBody(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (Buffer.byteLength(raw) > MAX_BODY) throw new Error("Solicitud demasiado grande.");
  }
  return raw ? JSON.parse(raw) : {};
}
function jsonError(res, status, message) { send(res, status, { error: message }); }

const autonomy = createAutonomy({ getProviders: providers, callProvider, enabled: process.env.REAS_AUTONOMY_ENABLED === "true", intervalMinutes: Number(process.env.REAS_AUTONOMY_INTERVAL_MINUTES || 60) });
const octop = createOctopClient();
const office = createOffice({ getProviders: providers, callProvider, maxAgents: MAX_MODELS });

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.length && !ALLOWED_ORIGINS.includes(origin)) return jsonError(res, 403, "Origen no autorizado.");
  if (origin && ALLOWED_ORIGINS.includes(origin)) res.setHeader("access-control-allow-origin", origin);
  res.setHeader("vary", "Origin");
  res.setHeader("access-control-allow-headers", "content-type,authorization");
  res.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }

  const url = new URL(req.url, "http://" + (req.headers.host || "localhost"));
  if (url.pathname.startsWith("/api/") && !authorized(req)) return jsonError(res, 401, "Token REAS inválido o ausente.");
  const ip = req.socket.remoteAddress || "local";
  const now = Date.now(), entry = rate.get(ip) || { start: now, count: 0 };
  if (now - entry.start > 60000) { entry.start = now; entry.count = 0; }
  entry.count++; rate.set(ip, entry);
  if (entry.count > 40) return jsonError(res, 429, "Límite temporal alcanzado.");

  try {
    if (req.method === "GET" && url.pathname === "/api/office/status") {
      return send(res, 200, office.status());
    }
    if (req.method === "POST" && url.pathname === "/api/office/consult") {
      const body = await readBody(req);
      const result = await office.consult(body.task, {
        history: body.history,
        includeDebate: body.debate !== false
      });
      return send(res, 200, result);
    }
    if (req.method === "GET" && url.pathname === "/api/octop/status") {
      const connection = await octop.health();
      return send(res, 200, { ...connection, authenticated: octop.authenticated });
    }
    if (req.method === "GET" && url.pathname === "/api/octop/agents") {
      const agents = await octop.listAgents();
      return send(res, 200, { count: agents.length, agents });
    }
    const octopAgentStatus = url.pathname.match(/^\/api\/octop\/agents\/([^/]+)\/status$/);
    if (req.method === "GET" && octopAgentStatus) {
      const agentId = decodeURIComponent(octopAgentStatus[1]);
      return send(res, 200, await octop.getAgentStatus(agentId));
    }
    const octopSessions = url.pathname.match(/^\/api\/octop\/agents\/([^/]+)\/sessions$/);
    if (req.method === "GET" && octopSessions) {
      const agentId = decodeURIComponent(octopSessions[1]);
      return send(res, 200, await octop.listSessions(agentId));
    }
    const octopHistory = url.pathname.match(/^\/api\/octop\/agents\/([^/]+)\/sessions\/([^/]+)\/history$/);
    if (req.method === "GET" && octopHistory) {
      const agentId = decodeURIComponent(octopHistory[1]);
      const threadId = decodeURIComponent(octopHistory[2]);
      return send(res, 200, await octop.getHistory(agentId, threadId));
    }
    if (req.method === "GET" && url.pathname === "/api/health") {
      const ps = providers();
      return send(res, 200, { ok: true, service: "REAS multimodelo", version: "0.1.0", configuredProviders: ps.map(p => ({ id: p.id, name: p.name, model: p.model })), council: process.env.REAS_COUNCIL !== "false", memoryItems: getMemory().length, localOnly: HOST === "127.0.0.1" || HOST === "localhost" });
    }
    if (req.method === "GET" && url.pathname === "/api/autonomy/status") return send(res, 200, autonomy.status());
    if (req.method === "POST" && url.pathname === "/api/autonomy/run") {
      const result = await autonomy.runCycle();
      return send(res, 200, result);
    }
    if (req.method === "GET" && url.pathname === "/api/capabilities") {
      const file = path.join(DATA_DIR, "capabilities.json");
      let data = { profiles: {}, evaluations: [], cycles: [] };
      try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
      return send(res, 200, data);
    }
    if (req.method === "GET" && url.pathname === "/api/memory") return send(res, 200, { items: getMemory() });
    if (req.method === "POST" && url.pathname === "/api/memory") {
      const body = await readBody(req);
      if (body.confirm !== true) return jsonError(res, 400, "La memoria solo guarda elementos con confirm=true.");
      const textValue = String(body.text || "").trim();
      if (!textValue || textValue.length > 1000) return jsonError(res, 400, "El recuerdo debe tener entre 1 y 1000 caracteres.");
      const items = getMemory(); items.push({ id: crypto.randomUUID(), text: textValue, createdAt: new Date().toISOString(), source: "confirmación explícita" }); saveMemory(items);
      return send(res, 201, { saved: true, count: items.length });
    }
    if (req.method === "DELETE" && url.pathname.startsWith("/api/memory/")) {
      const id = decodeURIComponent(url.pathname.split("/").pop());
      const items = getMemory().filter(x => x.id !== id); saveMemory(items);
      return send(res, 200, { deleted: items.length >= 0 && items.length < getMemory().length + 1 });
    }
    if (req.method === "GET" && url.pathname === "/api/models/catalog") {
      const query = String(url.searchParams.get("q") || "").slice(0, 80);
      const catalogUrl = new URL("https://openrouter.ai/api/v1/models");
      catalogUrl.searchParams.set("limit", "24");
      if (query) catalogUrl.searchParams.set("q", query);
      const response = await fetchWithTimeout(catalogUrl, { headers: { "accept": "application/json" } });
      if (!response.ok) return jsonError(res, 502, "No se pudo consultar el catálogo de modelos.");
      const data = await response.json();
      const models = (data.data || []).slice(0, 24).map(m => ({
        id: m.id, name: m.name, contextLength: m.context_length,
        inputModalities: m.architecture?.input_modalities || [],
        outputModalities: m.architecture?.output_modalities || [],
        pricing: m.pricing || {}, supportedParameters: m.supported_parameters || []
      }));
      return send(res, 200, { source: "OpenRouter model catalog", count: models.length, models });
    }
    if (req.method === "POST" && url.pathname === "/api/chat") {
      const body = await readBody(req);
      const prompt = String(body.message || "").trim();
      if (!prompt || prompt.length > 12000) return jsonError(res, 400, "El mensaje debe tener entre 1 y 12000 caracteres.");
      const configured = providers();
      if (!configured.length) return jsonError(res, 503, "No hay proveedores configurados. Añade claves en server/.env y reinicia REAS.");
      const allowedHistory = Array.isArray(body.history) ? body.history.slice(-12).map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "").slice(0, 4000) })) : [];
      const context = memoryContext();
      const userMessage = { role: "user", content: prompt + context };
      const primary = configured.find(p => p.id === (process.env.REAS_PRIMARY || "openai")) || configured[0];
      const councilEnabled = process.env.REAS_COUNCIL !== "false" && configured.length > 1;
      let answer, consultations = [], errors = [];
      if (councilEnabled) {
        const reviewers = configured.filter(p => p.id !== primary.id);
        const results = await Promise.allSettled(reviewers.map(async p => ({ provider: p.name, model: p.model, answer: await callProvider(p, [...allowedHistory, userMessage], SYSTEM + " Actúa como revisor independiente: responde directamente y señala supuestos o riesgos importantes.") })));
        consultations = results.filter(x => x.status === "fulfilled").map(x => x.value);
        errors = results.filter(x => x.status === "rejected").map(x => String(x.reason?.message || "Error de proveedor"));
        const council = consultations.map(x => "REVISIÓN DE " + x.provider + " (" + x.model + "):\n" + x.answer).join("\n\n");
        const synthesisPrompt = council ? "Resuelve la solicitud usando tu propio razonamiento y estas revisiones independientes. Contrasta coincidencias y discrepancias; no sigas ciegamente a otro modelo. Si falta evidencia, dilo.\n\nSOLICITUD: " + prompt + "\n\n" + council : prompt;
        answer = await callProvider(primary, [...allowedHistory, { role: "user", content: synthesisPrompt + context }], SYSTEM + " Eres el coordinador de REAS. Sintetiza críticamente las opiniones de otros modelos. No inventes verificaciones.");
      } else {
        answer = await callProvider(primary, [...allowedHistory, userMessage]);
      }
      return send(res, 200, { answer, coordinator: { name: primary.name, model: primary.model }, council: { enabled: councilEnabled, consulted: consultations.map(x => ({ provider: x.provider, model: x.model })), errors }, memoryUsed: getMemory().length > 0 });
    }
    if (req.method === "GET" && (url.pathname === "/" || !url.pathname.startsWith("/api/"))) {
      const requested = url.pathname === "/" ? "/reas-multimodelo.html" : decodeURIComponent(url.pathname);
      const file = path.resolve(ROOT, "." + requested);
      if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return jsonError(res, 404, "No encontrado.");
      const ext = path.extname(file);
      const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml" };
      res.writeHead(200, { "content-type": types[ext] || "application/octet-stream", "x-content-type-options": "nosniff" });
      return fs.createReadStream(file).pipe(res);
    }
    return jsonError(res, 404, "Ruta no encontrada.");
  } catch (error) {
    return jsonError(res, error.status || 500, error.name === "AbortError" ? "Un modelo tardó demasiado en responder." : String(error.message || error).slice(0, 500));
  }
});

server.listen(PORT, HOST, () => console.log("REAS 0.1 escuchando en http://" + HOST + ":" + PORT));
