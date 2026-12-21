/* REAS × NyA · Núcleo local v1
   IndexedDB es la fuente persistente del centro de control.
   No ejecuta operaciones externas: solo registra trabajos y aprobaciones.
*/
(function (global) {
  "use strict";
  const DB_NAME = "nya_reas_core";
  const DB_VERSION = 1;
  const STORES = ["worlds", "jobs", "approvals", "audit", "clients", "memories"];
  let dbPromise;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in global)) return reject(new Error("IndexedDB no está disponible en este navegador."));
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("worlds")) db.createObjectStore("worlds", { keyPath: "id" });
        if (!db.objectStoreNames.contains("jobs")) {
          const s = db.createObjectStore("jobs", { keyPath: "id" });
          s.createIndex("status", "status", { unique: false });
          s.createIndex("clientId", "clientId", { unique: false });
          s.createIndex("createdAt", "createdAt", { unique: false });
        }
        if (!db.objectStoreNames.contains("approvals")) {
          const s = db.createObjectStore("approvals", { keyPath: "id" });
          s.createIndex("status", "status", { unique: false });
          s.createIndex("jobId", "jobId", { unique: false });
        }
        if (!db.objectStoreNames.contains("audit")) db.createObjectStore("audit", { keyPath: "id", autoIncrement: true });
        if (!db.objectStoreNames.contains("clients")) db.createObjectStore("clients", { keyPath: "id" });
        if (!db.objectStoreNames.contains("memories")) {
          const s = db.createObjectStore("memories", { keyPath: "id" });
          s.createIndex("agentId", "agentId", { unique: false });
          s.createIndex("clientId", "clientId", { unique: false });
        }
      };
      request.onsuccess = () => { dbPromise = Promise.resolve(request.result); resolve(request.result); };
      request.onerror = () => { dbPromise = null; reject(request.error || new Error("No se pudo abrir la base local.")); };
      request.onblocked = () => reject(new Error("La base de datos está ocupada por otra pestaña. Cierra las pestañas antiguas de NyA."));
    });
    return dbPromise;
  }

  async function tx(store, mode, action) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(store, mode);
      let result;
      let request;
      try {
        request = action(transaction.objectStore(store));
      } catch (error) {
        reject(error);
        return;
      }
      if (request) request.onsuccess = () => { result = request.result; };
      if (request) request.onerror = () => reject(request.error || transaction.error);
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error || new Error("Falló la transacción local."));
      transaction.onabort = () => reject(transaction.error || new Error("La operación local fue cancelada."));
    });
  }

  const api = {
    ready: openDB(),
    async put(store, value) {
      if (!STORES.includes(store)) throw new Error("Almacén no permitido.");
      return tx(store, "readwrite", s => s.put(value));
    },
    async get(store, key) {
      if (!STORES.includes(store)) throw new Error("Almacén no permitido.");
      return tx(store, "readonly", s => s.get(key));
    },
    async all(store) {
      if (!STORES.includes(store)) throw new Error("Almacén no permitido.");
      return tx(store, "readonly", s => s.getAll());
    },
    async saveWorld(data) {
      return this.put("worlds", { id: "main", data, updatedAt: new Date().toISOString() });
    },
    async getWorld() {
      const row = await this.get("worlds", "main");
      return row ? row.data : null;
    },
    async createJob(input) {
      const job = {
        id: input.id || crypto.randomUUID(),
        title: String(input.title || "Trabajo sin título").slice(0, 140),
        clientId: String(input.clientId || "general").slice(0, 80),
        kind: String(input.kind || "general").slice(0, 60),
        status: "received",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        payload: input.payload || {},
        createdBy: input.createdBy || "owner",
        assignedAgent: input.assignedAgent || "director",
        source: input.source || null
      };
      await this.put("jobs", job);
      await this.audit("job.created", { jobId: job.id, title: job.title });
      return job;
    },
    async updateJob(id, patch) {
      const job = await this.get("jobs", id);
      if (!job) throw new Error("No existe ese trabajo.");
      const allowed = ["title", "clientId", "kind", "status", "payload", "result", "error", "assignedAgent", "source"];
      allowed.forEach(k => { if (Object.prototype.hasOwnProperty.call(patch, k)) job[k] = patch[k]; });
      job.updatedAt = new Date().toISOString();
      await this.put("jobs", job);
      await this.audit("job.updated", { jobId: id, status: job.status });
      return job;
    },
    async requestApproval(input) {
      const approval = {
        id: crypto.randomUUID(),
        jobId: input.jobId || null,
        title: String(input.title || "Acción pendiente").slice(0, 140),
        detail: String(input.detail || "").slice(0, 2000),
        clientId: String(input.clientId || "general").slice(0, 80),
        status: "pending",
        createdAt: new Date().toISOString(),
        reviewedAt: null,
        reviewedBy: null,
        snapshot: input.snapshot || null
      };
      await this.put("approvals", approval);
      await this.audit("approval.requested", { approvalId: approval.id, jobId: approval.jobId });
      return approval;
    },
    async reviewApproval(id, decision, reviewer) {
      if (!["approved", "rejected"].includes(decision)) throw new Error("Decisión no válida.");
      const approval = await this.get("approvals", id);
      if (!approval || approval.status !== "pending") throw new Error("La aprobación ya fue revisada o no existe.");
      approval.status = decision;
      approval.reviewedAt = new Date().toISOString();
      approval.reviewedBy = String(reviewer || "owner");
      await this.put("approvals", approval);
      await this.audit("approval." + decision, { approvalId: id, jobId: approval.jobId });
      return approval;
    },
    async audit(type, detail) {
      return tx("audit", "readwrite", s => s.add({
        type: String(type).slice(0, 80),
        detail: detail || {},
        at: new Date().toISOString()
      }));
    },
    async migrateLegacy() {
      const current = await this.getWorld();
      if (current) return { migrated: false, reason: "already-migrated" };
      let raw = null;
      try { raw = localStorage.getItem("reas.v1"); } catch (_) {}
      if (!raw) return { migrated: false, reason: "no-legacy-world" };
      try {
        const world = JSON.parse(raw);
        if (!world || !world.map || !Array.isArray(world.folks)) return { migrated: false, reason: "invalid-legacy-world" };
        await this.saveWorld(world);
        await this.audit("migration.reas-localstorage", { version: world.v || 1 });
        return { migrated: true, reason: "reas.v1" };
      } catch (error) {
        return { migrated: false, reason: "migration-error", error: String(error.message || error) };
      }
    },
    async exportAll() {
      const data = {};
      for (const store of STORES) data[store] = await this.all(store);
      return { app: "NyA-REAS", format: "nya-reas-backup", version: 1, exportedAt: new Date().toISOString(), data };
    },
    async restoreAll(packet, replace) {
      if (!packet || packet.app !== "NyA-REAS" || packet.format !== "nya-reas-backup" || !packet.data) throw new Error("El respaldo REAS no tiene un formato válido.");
      const db = await openDB();
      return new Promise((resolve, reject) => {
        const transaction = db.transaction(STORES, "readwrite");
        try {
          STORES.forEach(name => {
            const store = transaction.objectStore(name);
            if (replace) store.clear();
            const rows = Array.isArray(packet.data[name]) ? packet.data[name] : [];
            rows.forEach(row => store.put(row));
          });
        } catch (error) { transaction.abort(); reject(error); return; }
        transaction.oncomplete = async () => {
          try { await this.audit("backup.restored", { replace: !!replace }); resolve(true); }
          catch (error) { reject(error); }
        };
        transaction.onerror = () => reject(transaction.error || new Error("No se pudo restaurar la base REAS."));
        transaction.onabort = () => reject(transaction.error || new Error("La restauración REAS fue cancelada."));
      });
    },
    async snapshot() {
      const [jobs, approvals, audit] = await Promise.all([this.all("jobs"), this.all("approvals"), this.all("audit")]);
      return {
        jobs,
        approvals,
        audit: audit.slice(-100).reverse(),
        counts: {
          jobs: jobs.length,
          received: jobs.filter(x => x.status === "received").length,
          active: jobs.filter(x => x.status === "in_progress").length,
          completed: jobs.filter(x => x.status === "completed").length,
          pendingApprovals: approvals.filter(x => x.status === "pending").length,
          errors: jobs.filter(x => x.status === "error").length
        }
      };
    }
  };
  global.NYACore = api;
})(window);
