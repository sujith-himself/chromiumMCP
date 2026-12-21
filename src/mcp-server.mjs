import { writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import {
  CdpSession,
  closeTarget,
  createTarget,
  listTargets,
  resolveTarget,
  shortUrl,
  truncate,
} from "./cdp.mjs";
import {
  buildActScript,
  buildInteractiveScript,
  buildSelectorScript,
  buildTextScript,
} from "./dom.mjs";

const PROTOCOL_VERSION = "2024-11-05";

export const TOOLS = [
  {
    name: "tabs",
    description: "List open browser tabs",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "nav",
    description: "Open, navigate, or close a tab",
    inputSchema: {
      type: "object",
      properties: {
        op: { type: "string", enum: ["go", "open", "close"] },
        id: { type: "string" },
        url: { type: "string" },
      },
      required: ["op"],
    },
  },
  {
    name: "read",
    description: "Read tab (interactive refs, text, or selector)",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        mode: { type: "string", enum: ["interactive", "text", "selector"] },
        sel: { type: "string" },
        max: { type: "number" },
      },
    },
  },
  {
    name: "act",
    description: "Batch background actions (click/fill/paste/key/scroll/wait)",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        steps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              op: {
                type: "string",
                enum: ["click", "fill", "paste", "key", "scroll", "wait"],
              },
              ref: { type: "string" },
              sel: { type: "string" },
              val: { type: "string" },
              key: { type: "string" },
              y: { type: "number" },
              ms: { type: "number" },
            },
            required: ["op"],
          },
        },
      },
      required: ["steps"],
    },
  },
  {
    name: "eval",
    description: "Eval JS in tab context",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        js: { type: "string" },
        max: { type: "number" },
      },
      required: ["js"],
    },
  },
  {
    name: "logs",
    description: "Get console errors and failed requests",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        clear: { type: "boolean" },
      },
    },
  },
  {
    name: "shot",
    description: "Save PNG screenshot to disk",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        path: { type: "string" },
        full: { type: "boolean" },
      },
    },
  },
];

export function createMcpHandler({ cdpUrl, maxChars = 4000 }) {
  const sessions = new Map();

  async function getSession(idOrPrefix) {
    const targets = await listTargets(cdpUrl);
    const target = resolveTarget(targets, idOrPrefix);
    let session = sessions.get(target.id);
    if (!session) {
      session = new CdpSession(target.webSocketDebuggerUrl);
      sessions.set(target.id, session);
    }
    await session.connect();
    return { target, session };
  }

  function ok(text) {
    return { content: [{ type: "text", text: String(text) }] };
  }

  function fail(message) {
    return { content: [{ type: "text", text: `err: ${message}` }], isError: true };
  }

  async function callTool(name, args = {}) {
    try {
      if (name === "tabs") {
        const targets = await listTargets(cdpUrl);
        if (!targets.length) return ok("(no tabs)");
        const lines = targets.map(
          (t) => `${t.id.slice(0, 8)} | ${(t.title || "-").slice(0, 48)} | ${shortUrl(t.url, 64)}`
        );
        return ok(truncate(lines.join("\n"), maxChars));
      }

      if (name === "nav") {
        const op = args.op;
        if (op === "open") {
          const created = await createTarget(cdpUrl, args.url || "about:blank");
          return ok(`opened ${created.id.slice(0, 8)} ${shortUrl(created.url || args.url || "", 64)}`);
        }
        if (op === "close") {
          const targets = await listTargets(cdpUrl);
          const target = resolveTarget(targets, args.id);
          const old = sessions.get(target.id);
          if (old) {
            old.close();
            sessions.delete(target.id);
          }
          const closed = await closeTarget(cdpUrl, target.id);
          return closed ? ok(`closed ${target.id.slice(0, 8)}`) : fail("close failed");
        }
        if (op === "go") {
          if (!args.url) return fail("url required");
          const { target, session } = await getSession(args.id);
          await session.send("Page.navigate", { url: args.url });
          return ok(`nav ${target.id.slice(0, 8)} -> ${shortUrl(args.url, 64)}`);
        }
        return fail(`bad op: ${op}`);
      }

      if (name === "read") {
        const { session } = await getSession(args.id);
        const mode = args.mode || "interactive";
        const limit = Number.isFinite(args.max) && args.max > 0 ? Math.min(args.max, 20000) : maxChars;
        let data;
        if (mode === "text") {
          data = await session.evaluate(buildTextScript());
        } else if (mode === "selector") {
          if (!args.sel) return fail("sel required");
          data = await session.evaluate(buildSelectorScript(args.sel));
        } else {
          data = await session.evaluate(buildInteractiveScript());
        }
        const header = `${data.title || "-"} | ${shortUrl(data.url, 64)}`;
        return ok(truncate(`${header}\n${data.body || ""}`, limit));
      }

      if (name === "act") {
        if (!Array.isArray(args.steps) || !args.steps.length) {
          return fail("steps required");
        }
        const { session } = await getSession(args.id);
        const res = await session.evaluate(buildActScript(args.steps));
        return ok(`${res.steps} | ${res.title || "-"} | ${shortUrl(res.url, 64)}`);
      }

      if (name === "eval") {
        if (!args.js) return fail("js required");
        const { session } = await getSession(args.id);
        const limit = Number.isFinite(args.max) && args.max > 0 ? Math.min(args.max, 20000) : maxChars;
        const val = await session.evaluate(args.js);
        const out = typeof val === "string" ? val : JSON.stringify(val);
        return ok(truncate(out ?? "undefined", limit));
      }

      if (name === "logs") {
        const { session } = await getSession(args.id);
        await session.enableLogs();
        return ok(truncate(session.formatLogs(Boolean(args.clear)), maxChars));
      }

      if (name === "shot") {
        const { target, session } = await getSession(args.id);
        const res = await session.send("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: Boolean(args.full),
        });
        const outPath =
          args.path ||
          path.join(os.tmpdir(), `chromium-mcp-${target.id.slice(0, 8)}-${Date.now()}.png`);
        await writeFile(outPath, Buffer.from(res.data, "base64"));
        return ok(`saved ${outPath}`);
      }

      return fail(`unknown tool: ${name}`);
    } catch (err) {
      return fail(err.message);
    }
  }

  async function handleRequest(msg) {
    const { id, method, params } = msg;
    if (method === "notifications/initialized" || method === "notifications/cancelled") {
      return null;
    }
    if (method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: params?.protocolVersion || PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: { name: "chromium-mcp", version: "2.0.0" },
        },
      };
    }
    if (method === "ping") {
      return { jsonrpc: "2.0", id, result: {} };
    }
    if (method === "tools/list") {
      return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
    }
    if (method === "tools/call") {
      const result = await callTool(params?.name, params?.arguments);
      return { jsonrpc: "2.0", id, result };
    }
    if (id === undefined) return null;
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  }

  function close() {
    for (const s of sessions.values()) s.close();
    sessions.clear();
  }

  return { handleRequest, close };
}

export function startStdioServer({ cdpUrl, maxChars = 4000 }) {
  const handler = createMcpHandler({ cdpUrl, maxChars });
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        })}\n`
      );
      return;
    }
    const resp = await handler.handleRequest(msg);
    if (resp) {
      process.stdout.write(`${JSON.stringify(resp)}\n`);
    }
  });

  const shutdown = () => {
    handler.close();
    process.exit(0);
  };
  rl.on("close", shutdown);
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
