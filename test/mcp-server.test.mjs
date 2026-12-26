import assert from "node:assert/strict";
import test from "node:test";
import { shortUrl, truncate } from "../src/cdp.mjs";
import { TOOLS, createMcpHandler } from "../src/mcp-server.mjs";

test("shortUrl strips tracking params and keeps core path", () => {
  const dirty =
    "https://example.com/search?q=mcp&utm_source=x&utm_medium=y&fbclid=123&gclid=456";
  assert.equal(shortUrl(dirty), "example.com/search?q=mcp");
});

test("shortUrl compacts data URIs and truncates long URLs", () => {
  const data = "data:image/png;base64," + "A".repeat(200);
  assert.equal(shortUrl(data), "data:(222b)");
  const long = "https://example.com/" + "a".repeat(120);
  const out = shortUrl(long, 40);
  assert.equal(out.length, 40);
  assert.ok(out.endsWith("…"));
});

test("truncate leaves short strings intact and caps long strings", () => {
  assert.equal(truncate("hello", 10), "hello");
  const res = truncate("abcdefghij", 4);
  assert.equal(res, "abcd\n…[+6 chars]");
});

test("MCP tool schemas include annotations, parameter descriptions, and stay under budget", () => {
  assert.equal(TOOLS.length, 7);
  for (const tool of TOOLS) {
    assert.ok(tool.title, `${tool.name} missing title`);
    assert.ok(tool.description && tool.description.length > 40, `${tool.name} thin description`);
    assert.ok(tool.annotations, `${tool.name} missing annotations`);
    for (const key of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"]) {
      assert.equal(typeof tool.annotations[key], "boolean", `${tool.name} missing ${key}`);
    }
    for (const [prop, spec] of Object.entries(tool.inputSchema.properties || {})) {
      assert.ok(spec.description, `${tool.name}.${prop} missing description`);
      if (spec.type === "array" && spec.items?.properties) {
        for (const [sub, subSpec] of Object.entries(spec.items.properties)) {
          assert.ok(subSpec.description, `${tool.name}.${prop}[].${sub} missing description`);
        }
      }
    }
  }
  const bytes = JSON.stringify(TOOLS).length;
  assert.ok(bytes < 7500, `tool schemas grew to ${bytes} chars`);
});

test("MCP handler supports initialize, ping, tools/list, and errors", async () => {
  const handler = createMcpHandler({ cdpUrl: "http://127.0.0.1:59999" });
  try {
    const init = await handler.handleRequest({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05" },
    });
    assert.equal(init.result.serverInfo.name, "chromium-mcp");
    assert.equal(init.result.serverInfo.version, "2.0.1");

    const ping = await handler.handleRequest({ jsonrpc: "2.0", id: 2, method: "ping" });
    assert.deepEqual(ping.result, {});

    const list = await handler.handleRequest({ jsonrpc: "2.0", id: 3, method: "tools/list" });
    assert.equal(list.result.tools.length, 7);

    const missing = await handler.handleRequest({ jsonrpc: "2.0", id: 4, method: "nope/x" });
    assert.equal(missing.error.code, -32601);

    const badTool = await handler.handleRequest({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: { name: "does_not_exist", arguments: {} },
    });
    assert.equal(badTool.result.isError, true);

    const note = await handler.handleRequest({
      jsonrpc: "2.0",
      method: "notifications/initialized",
    });
    assert.equal(note, null);
  } finally {
    handler.close();
  }
});
