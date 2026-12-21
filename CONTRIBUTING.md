# Contributing

Keep changes small, dependency-free, and token-conscious.

## Setup

Requires Node.js 22+.

```bash
git clone https://github.com/sujith-himself/chromiumMCP.git
cd chromiumMCP
npm test
```

## Guidelines

- **Zero required dependencies:** the native server uses built-in `WebSocket` and `fetch`.
- **Schema budget:** keep total `tools/list` JSON under 1,800 bytes (`test/mcp-server.test.mjs` enforces this).
- **Background-first:** never call `Page.bringToFront` by default.
- Run `npm test` before opening a pull request.
