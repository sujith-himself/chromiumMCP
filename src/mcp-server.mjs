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
    title: "List Browser Tabs",
    description:
      "List open page tabs (excludes extensions/workers). Read-only; call first for tab ID prefixes. Returns 'id8 | title | url' lines (tracking params stripped) or '(no tabs)', capped at --max-chars (default 4000).",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: {
      title: "List Browser Tabs",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "nav",
    title: "Navigate or Manage Tabs",
    description:
      "Open, navigate, or close a tab. 'open' creates a tab; 'go' navigates (no wait for load); 'close' destroys the tab immediately (no undo). Returns 'opened id8 url', 'nav id8 -> url', or 'closed id8'. Use 'tabs' for IDs; 'read'/'act' for page content.",
    inputSchema: {
      type: "object",
      properties: {
        op: {
          type: "string",
          enum: ["go", "open", "close"],
          description: "'open' (new tab), 'go' (navigate; needs url), or 'close' (destroy tab).",
        },
        id: {
          type: "string",
          description: "Tab ID/prefix from 'tabs' (default: first tab). Ignored by 'open'.",
        },
        url: {
          type: "string",
          description: "Target URL. Required for 'go'; optional for 'open' (about:blank); ignored by 'close'.",
        },
      },
      required: ["op"],
      additionalProperties: false,
    },
    annotations: {
      title: "Navigate or Manage Tabs",
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: "read",
    title: "Read Tab Content",
    description:
      "Extract tab content in background (no focus). Modes: 'interactive' (default; stamps data-cmcp-ref on visible controls for 'act'), 'text' (visible body text), 'selector' (CSS matches). Returns 'title | url' + lines, truncated to max (default 4000, cap 20000). Prefer over 'eval' for reading.",
    inputSchema: {
      type: "object",
      properties: {
        id: {
          type: "string",
          description: "Tab ID/prefix from 'tabs' (default: first tab).",
        },
        mode: {
          type: "string",
          enum: ["interactive", "text", "selector"],
          default: "interactive",
          description: "'interactive' ('@ref' list), 'text' (body text), or 'selector' (needs sel).",
        },
        sel: {
          type: "string",
          description: "CSS selector. Required for mode='selector'; ignored otherwise.",
        },
        max: {
          type: "number",
          description: "Max output chars (default 4000, cap 20000).",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      title: "Read Tab Content",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "act",
    title: "Batch Background Tab Actions",
    description:
      "Run DOM actions sequentially in background (no bringToFront). Mutates page state; stops at first error. Call 'read' (interactive) first for '@ref' IDs. Returns '1:ok 2:ok | title | url' (or 'N:err(msg)'). Use 'nav' to load URLs or 'eval' for custom JS.",
    inputSchema: {
      type: "object",
      properties: {
        id: {
          type: "string",
          description: "Tab ID/prefix from 'tabs' (default: first tab).",
        },
        steps: {
          type: "array",
          description: "Actions executed in order until done or first error.",
          items: {
            type: "object",
            properties: {
              op: {
                type: "string",
                enum: ["click", "fill", "paste", "key", "scroll", "wait"],
                description: "Action: click, fill, paste, key, scroll, or wait.",
              },
              ref: {
                type: "string",
                description: "'@ref' from 'read' (e.g. '@3' or '3'); checked before sel.",
              },
              sel: {
                type: "string",
                description: "CSS selector fallback when ref is omitted (first match).",
              },
              val: {
                type: "string",
                description: "Text for fill/paste, or 'top'/'bottom' for scroll.",
              },
              key: {
                type: "string",
                description: "Key name for 'key' (default 'Enter'; keydown+keyup).",
              },
              y: {
                type: "number",
                description: "Scroll delta px (default 500 unless val is top/bottom).",
              },
              ms: {
                type: "number",
                description: "Wait ms (default 250, clamped 0..10000).",
              },
            },
            required: ["op"],
            additionalProperties: false,
          },
        },
      },
      required: ["steps"],
      additionalProperties: false,
    },
    annotations: {
      title: "Batch Background Tab Actions",
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: "eval",
    title: "Evaluate JavaScript in Tab",
    description:
      "Evaluate arbitrary JS in tab Runtime context (awaits Promises). Side effects: can mutate DOM, storage, network, or navigate. Prefer 'read'/'act' when possible. Returns string/JSON (or 'undefined'), capped at max (default 4000, cap 20000); isError on throw.",
    inputSchema: {
      type: "object",
      properties: {
        id: {
          type: "string",
          description: "Tab ID/prefix from 'tabs' (default: first tab).",
        },
        js: {
          type: "string",
          description: "JS expression or async IIFE to run in page context.",
        },
        max: {
          type: "number",
          description: "Max output chars (default 4000, cap 20000).",
        },
      },
      required: ["js"],
      additionalProperties: false,
    },
    annotations: {
      title: "Evaluate JavaScript in Tab",
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: "logs",
    title: "Get Console & Network Errors",
    description:
      "Enable CDP Runtime/Network listeners (first call starts capture) and return deduplicated console errors/warnings, exceptions, HTTP >=400, and failed requests (buffer: 30). clear=true permanently empties buffer. Returns 'kind [xN]: msg' or '(no errors)', capped at --max-chars (default 4000).",
    inputSchema: {
      type: "object",
      properties: {
        id: {
          type: "string",
          description: "Tab ID/prefix from 'tabs' (default: first tab).",
        },
        clear: {
          type: "boolean",
          default: false,
          description: "Permanently clear captured logs after returning (default false).",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      title: "Get Console & Network Errors",
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: "shot",
    title: "Save PNG Screenshot",
    description:
      "Save a PNG screenshot of a tab to disk (no base64 in context). Overwrites existing file at 'path'. Returns 'saved <path>' or isError on CDP/IO failure. Prefer 'read' when text or refs suffice.",
    inputSchema: {
      type: "object",
      properties: {
        id: {
          type: "string",
          description: "Tab ID/prefix from 'tabs' (default: first tab).",
        },
        path: {
          type: "string",
          description: "Output PNG path; overwrites existing file (default: temp file).",
        },
        full: {
          type: "boolean",
          default: false,
          description: "Capture full scrollable page instead of viewport (default false).",
        },
      },
      additionalProperties: false,
    },
    annotations: {
      title: "Save PNG Screenshot",
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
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
          serverInfo: { name: "chromium-mcp", version: "2.0.1" },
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
