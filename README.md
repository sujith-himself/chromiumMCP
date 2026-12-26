# chromiumMCP

[![CI](https://github.com/sujith-himself/chromiumMCP/actions/workflows/ci.yml/badge.svg)](https://github.com/sujith-himself/chromiumMCP/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/chromium-mcp)](https://www.npmjs.com/package/chromium-mcp)
[![Node](https://img.shields.io/badge/node-%3E%3D22-brightgreen)](package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Glama MCP server](https://glama.ai/mcp/servers/sujith-himself/chromiumMCP/badges/score.svg)](https://glama.ai/mcp/servers/sujith-himself/chromiumMCP)

Zero-dependency, low-token native CDP MCP server and CLI for connecting AI agents to any active Chromium-based browser session (**Brave**, **Google Chrome**, **Chromium**, **Microsoft Edge**, **Vivaldi**).

Keeps your existing tabs, cookies, and logged-in sessions intact, runs in the background without stealing focus, and cuts tool-schema overhead by **~82%** compared to `chrome-devtools-mcp` (with full parameter descriptions and MCP safety annotations on all 7 tools).

## Measured Schema Overhead

Measured directly from `tools/list` JSON payloads (~4 chars/token):

| Server | Tools | Schema Size | Est. Tokens / Turn |
| --- | ---: | ---: | ---: |
| `chromium-mcp` (native, default) | 7 | 6,337 bytes | ~1,584 |
| `chrome-devtools-mcp` (`--full`) | 38 | 35,894 bytes | ~8,974 |

Need Lighthouse, heap snapshots, CSS inspection, or performance traces? Pass `--full` to proxy `chrome-devtools-mcp` on demand.

## Requirements

- Node.js 22+ (uses built-in `WebSocket` and `fetch`; zero required npm dependencies)
- Any Chromium-based browser (Brave, Chrome, Chromium, Edge, Vivaldi)

## Install

Run directly with `npx` (no clone needed):

```bash
npx -y chromium-mcp doctor
```

Or install globally:

```bash
npm install -g chromium-mcp
```

From source:

```bash
git clone https://github.com/sujith-himself/chromiumMCP.git
cd chromiumMCP
```

Optional (only if you want `--full` mode without `npx` fetching `chrome-devtools-mcp`):

```bash
npm install
```

## 1. Launch your browser with remote debugging

Close running instances of the browser first, then start it with CDP enabled:

```bash
npm run launch
# target a specific browser:
node ./bin/chromium-mcp.mjs launch --browser=chrome
# isolated headless browser (zero focus stealing):
node ./bin/chromium-mcp.mjs launch --headless --port=9223
```

`launch` detects whether CDP is already active and polls `/json/version` for up to 5 seconds to verify the debugging port actually opened.

Check environment health and open tabs:

```bash
npm run doctor
npm run status
```

## 2. Register in your MCP client

Add `chromium-browser` to your MCP config (e.g. `~/.gemini/config/mcp_config.json`, Claude Desktop, or Cursor):

```json
{
  "mcpServers": {
    "chromium-browser": {
      "command": "npx",
      "args": ["-y", "chromium-mcp"],
      "disabled": false
    }
  }
}
```

Use `"args": ["-y", "chromium-mcp", "--full"]` if you want the full `chrome-devtools-mcp` toolset instead.

From a local clone, you can point directly to the binary instead:

```json
{
  "mcpServers": {
    "chromium-browser": {
      "command": "node",
      "args": ["/absolute/path/to/chromiumMCP/bin/chromium-mcp.mjs"],
      "disabled": false
    }
  }
}
```

## Native MCP Tools (7)

| Tool | Purpose |
| --- | --- |
| `tabs` | Compact list (`id \| title \| short_url`, strips tracking params) |
| `nav` | `open`, `go`, or `close` a tab |
| `read` | Read tab in `interactive` (default `@ref` list), `text`, or `selector` mode |
| `act` | Batch background actions (`click`, `fill`, `paste`, `key`, `scroll`, `wait`) in one call |
| `eval` | Evaluate JS in tab context and return compact truncated JSON |
| `logs` | Deduplicated console errors/warnings and failed HTTP/network requests |
| `shot` | Save PNG screenshot to disk (never dumps raw base64 into context) |

## Token-Saving Design

- **Compact `interactive` refs:** lists only visible actionable elements (`@1 [btn] Sign in`, `@2 [in:email] Email`) instead of full accessibility trees.
- **URL & output caps:** strips `utm_*` and common tracking params, compacts `data:` URIs, truncates output at `--max-chars` (default `4000`).
- **Single-call batching:** `act` runs multiple clicks, fills, pastes, key presses, scrolls, and waits sequentially in one round-trip and returns only per-step status plus final URL/title.
- **Background-first:** never calls `Page.bringToFront`; dispatches DOM events (`ClipboardEvent('paste')`, `KeyboardEvent`, React/Vue-safe input setters) inside the target tab's JS context.

## CLI Reference

```text
chromium-mcp [options]             Start native low-token MCP server (default)
chromium-mcp --full [options]      Proxy full chrome-devtools-mcp (38 tools)
chromium-mcp status [--json|--all] Check CDP health and list open tabs
chromium-mcp doctor                Verify Node.js, WebSocket, browsers, and CDP
chromium-mcp launch [options]      Launch a Chromium browser with CDP enabled
```

Environment variable: `CHROMIUM_CDP_URL` overrides `http://127.0.0.1:9222`.

## Tests

```bash
npm test
```

## Glama

View the [chromiumMCP listing on Glama](https://glama.ai/mcp/servers/sujith-himself/chromiumMCP) to browse the server's tools and check its quality score, or test it online with [MCP Inspector](https://glama.ai/mcp/inspector).

## License

MIT
