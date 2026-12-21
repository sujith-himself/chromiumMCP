const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "fbclid",
  "gclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "mstk",
  "elids",
  "oq",
  "sourceid",
  "aioh",
  "aep",
  "atvm",
  "mtid",
  "csuir",
  "lns_mode",
  "udm",
]);

export function shortUrl(raw, maxLen = 72) {
  if (!raw) return "";
  if (raw.startsWith("data:")) return `data:(${raw.length}b)`;
  try {
    const u = new URL(raw);
    for (const key of [...u.searchParams.keys()]) {
      if (TRACKING_PARAMS.has(key) || key.startsWith("utm_")) {
        u.searchParams.delete(key);
      }
    }
    const qs = u.searchParams.toString();
    const compact = `${u.host}${u.pathname}${qs ? `?${qs}` : ""}${u.hash || ""}`;
    return compact.length > maxLen ? `${compact.slice(0, maxLen - 1)}…` : compact;
  } catch {
    return raw.length > maxLen ? `${raw.slice(0, maxLen - 1)}…` : raw;
  }
}

export function truncate(text, maxChars = 4000) {
  const str = String(text ?? "");
  if (str.length <= maxChars) return str;
  const omitted = str.length - maxChars;
  return `${str.slice(0, maxChars)}\n…[+${omitted} chars]`;
}

export async function fetchJson(url, options = {}, timeoutMs = 3000) {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function listTargets(cdpUrl) {
  const targets = await fetchJson(`${cdpUrl}/json/list`);
  return (Array.isArray(targets) ? targets : []).filter((t) => t.type === "page");
}

export async function createTarget(cdpUrl, url = "about:blank") {
  const encoded = encodeURIComponent(url);
  try {
    return await fetchJson(`${cdpUrl}/json/new?${encoded}`, { method: "PUT" });
  } catch {
    return await fetchJson(`${cdpUrl}/json/new?${encoded}`, { method: "GET" });
  }
}

export async function closeTarget(cdpUrl, targetId) {
  const res = await fetch(`${cdpUrl}/json/close/${encodeURIComponent(targetId)}`, {
    signal: AbortSignal.timeout(3000),
  });
  return res.ok;
}

export function resolveTarget(targets, idOrPrefix) {
  if (!targets.length) {
    throw new Error("No open browser tabs found.");
  }
  if (!idOrPrefix) return targets[0];
  const exact = targets.find((t) => t.id === idOrPrefix);
  if (exact) return exact;
  const prefix = targets.find((t) => t.id.startsWith(idOrPrefix));
  if (prefix) return prefix;
  throw new Error(`Tab "${idOrPrefix}" not found.`);
}

export class CdpSession {
  constructor(wsUrl, { logLimit = 30 } = {}) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.logs = [];
    this.logLimit = logLimit;
    this.logsEnabled = false;
  }

  async connect(timeoutMs = 5000) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return;
    if (typeof WebSocket === "undefined") {
      throw new Error("Global WebSocket is required (Node.js 22+).");
    }

    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`CDP WebSocket timeout: ${this.wsUrl}`));
      }, timeoutMs);

      ws.addEventListener("open", () => {
        clearTimeout(timer);
        this.ws = ws;
        resolve();
      });

      ws.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new Error(`CDP WebSocket error: ${this.wsUrl}`));
      });

      ws.addEventListener("close", () => {
        for (const { reject: rej, timer: t } of this.pending.values()) {
          clearTimeout(t);
          rej(new Error("CDP connection closed."));
        }
        this.pending.clear();
        this.ws = null;
      });

      ws.addEventListener("message", (evt) => {
        this.#handleMessage(evt.data);
      });
    });
  }

  #pushLog(entry) {
    const last = this.logs[this.logs.length - 1];
    if (last && last.k === entry.k && last.m === entry.m) {
      last.n = (last.n || 1) + 1;
      return;
    }
    this.logs.push({ ...entry, n: 1 });
    if (this.logs.length > this.logLimit) {
      this.logs.shift();
    }
  }

  #handleMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    if (msg.id && this.pending.has(msg.id)) {
      const { resolve, reject, timer } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      clearTimeout(timer);
      if (msg.error) {
        reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      } else {
        resolve(msg.result);
      }
      return;
    }

    if (msg.method === "Runtime.exceptionThrown") {
      const desc =
        msg.params?.exceptionDetails?.exception?.description ||
        msg.params?.exceptionDetails?.text ||
        "exception";
      this.#pushLog({ k: "err", m: desc.split("\n")[0].slice(0, 180) });
    } else if (msg.method === "Runtime.consoleAPICalled") {
      const type = msg.params?.type;
      if (type === "error" || type === "warning") {
        const text = (msg.params?.args || [])
          .map((a) => a.value ?? a.description ?? a.type)
          .join(" ")
          .slice(0, 180);
        this.#pushLog({ k: type === "error" ? "err" : "warn", m: text });
      }
    } else if (msg.method === "Network.responseReceived") {
      const status = msg.params?.response?.status || 0;
      if (status >= 400) {
        const url = shortUrl(msg.params?.response?.url || "", 60);
        this.#pushLog({ k: `http:${status}`, m: url });
      }
    } else if (msg.method === "Network.loadingFailed") {
      const err = msg.params?.errorText || "failed";
      this.#pushLog({ k: "net", m: err });
    }
  }

  async send(method, params = {}, timeoutMs = 15000) {
    await this.connect();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async enableLogs() {
    if (this.logsEnabled) return;
    await this.send("Runtime.enable");
    await this.send("Network.enable");
    this.logsEnabled = true;
  }

  async evaluate(expression, { awaitPromise = true, returnByValue = true } = {}) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise,
      returnByValue,
    });
    if (res.exceptionDetails) {
      const detail =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        "Evaluation failed";
      throw new Error(detail.split("\n")[0]);
    }
    return res.result?.value;
  }

  formatLogs(clear = false) {
    const out = this.logs
      .map((l) => `${l.k}${l.n > 1 ? ` x${l.n}` : ""}: ${l.m}`)
      .join("\n");
    if (clear) this.logs = [];
    return out || "(no errors)";
  }

  close() {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore close errors.
      }
      this.ws = null;
    }
  }
}
