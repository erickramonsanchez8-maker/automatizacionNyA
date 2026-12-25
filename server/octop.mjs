const DEFAULT_TIMEOUT_MS = 8000;

function normalizeBaseUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  let parsed;
  try { parsed = new URL(raw); }
  catch { throw new Error("OCTOP_BASE_URL no es una URL válida."); }
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error("OCTOP_BASE_URL debe ser HTTP(S), sin credenciales, query ni fragmento.");
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname.toLowerCase());
  if (parsed.protocol === "http:" && !loopback) throw new Error("Usa HTTPS para conectar con Octop fuera de localhost.");
  return parsed.origin + parsed.pathname.replace(/\/+$/, "");
}

export function createOctopClient({
  baseUrl = process.env.OCTOP_BASE_URL,
  accessToken = process.env.OCTOP_ACCESS_TOKEN,
  timeoutMs = Number(process.env.OCTOP_TIMEOUT_MS || DEFAULT_TIMEOUT_MS),
  fetchImpl = globalThis.fetch
} = {}) {
  const base = normalizeBaseUrl(baseUrl);
  let token = String(accessToken || "").trim();
  const timeout = Math.min(30000, Math.max(1000, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));

  async function request(path, { authenticated = true } = {}) {
    if (!base) throw new Error("Octop no está configurado.");
    if (authenticated && !token) { const err = new Error("Falta OCTOP_ACCESS_TOKEN en server/.env."); err.status = 503; throw err; }
    if (!path.startsWith("/api/") || path.includes("..")) throw new Error("Ruta Octop no permitida.");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const headers = { accept: "application/json" };
      if (authenticated) headers.authorization = "Bearer " + token;
      const response = await fetchImpl(base + path, { method: "GET", headers, signal: controller.signal });
      const renewedToken = response.headers.get("x-octop-access-token");
      if (renewedToken) token = renewedToken;
      const raw = await response.text();
      if (!response.ok) {
        const err = new Error("Octop respondió HTTP " + response.status + ".");
        err.status = response.status === 401 || response.status === 403 ? 502 : 502;
        throw err;
      }
      try { return raw ? JSON.parse(raw) : null; }
      catch { throw new Error("Octop devolvió una respuesta que no es JSON válido."); }
    } catch (error) {
      if (error.name === "AbortError") throw new Error("Tiempo de espera agotado al conectar con Octop.");
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  return Object.freeze({
    configured: Boolean(base),
    authenticated: Boolean(token),
    async health() {
      if (!base) return { configured: false, reachable: false };
      const data = await request("/api/health", { authenticated: false });
      return { configured: true, reachable: true, service: data?.service || "Octop", version: data?.version || null };
    },
    async listAgents() {
      const data = await request("/api/agents");
      if (!Array.isArray(data)) throw new Error("Octop no devolvió una lista de agentes.");
      return data.map(agent => ({
        id: String(agent.agent_id || agent.id || ""),
        name: String(agent.name || "Agente sin nombre"),
        state: String(agent.state || "unknown"),
        kind: String(agent.kind || "expert"),
        unreadCount: Number(agent.unread_count || 0),
        lastActive: agent.last_active ?? null
      }));
    },
    async getAgentStatus(agentId) {
      const id = String(agentId || "");
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error("Identificador de agente inválido.");
      return request("/api/agents/" + encodeURIComponent(id) + "/status");
    },
    async listSessions(agentId) {
      const id = String(agentId || "");
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error("Identificador de agente inválido.");
      return request("/api/agents/" + encodeURIComponent(id) + "/chat/sessions");
    },
    async getHistory(agentId, threadId) {
      const agent = String(agentId || ""), thread = String(threadId || "");
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(agent)) throw new Error("Identificador de agente inválido.");
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(thread)) throw new Error("Identificador de conversación inválido.");
      return request("/api/agents/" + encodeURIComponent(agent) + "/chat/sessions/" + encodeURIComponent(thread) + "/history");
    }
  });
}
