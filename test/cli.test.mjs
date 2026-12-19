import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(__dirname, "../bin/chromium-mcp.mjs");

function run(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    encoding: "utf8",
    timeout: 10000,
  });
}

test("--help prints usage and exits 0", () => {
  const res = run(["--help"]);
  assert.equal(res.status, 0);
  assert.match(res.stdout, /chromium-mcp/);
  assert.match(res.stdout, /--headless/);
  assert.match(res.stdout, /--all/);
});

test("invalid --port is rejected on launch", () => {
  for (const bad of ["abc", "0", "-1", "70000"]) {
    const res = run(["launch", `--port=${bad}`]);
    assert.equal(res.status, 1);
    assert.match(res.stderr, /Invalid port/);
  }
});

test("invalid --browser-url is rejected on status", () => {
  const res = run(["status", "--browser-url=not-a-url"]);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /Invalid CDP URL/);
});

test("non-http protocol in --browser-url is rejected", () => {
  const res = run(["status", "--browser-url=ws://127.0.0.1:9222"]);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /http:\/\/ or https:\/\//);
});

test("status normalizes trailing slash and reports unreachable port cleanly", () => {
  const res = run(["status", "--browser-url=http://127.0.0.1:59999/"]);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /not reachable at http:\/\/127\.0\.0\.1:59999 \(/);
  assert.doesNotMatch(res.stderr, /59999\/\//);
});
