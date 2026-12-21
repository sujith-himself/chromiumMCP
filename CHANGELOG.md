# Changelog

## 2.0.0 — 2026-12-21
- Replaced default wrapper with zero-dependency native CDP MCP server (`src/cdp.mjs`, `src/dom.mjs`, `src/mcp-server.mjs`).
- Reduced tool schema overhead from 38 tools / 35,894 bytes (`chrome-devtools-mcp`) to 7 tools / 1,616 bytes (95.5% smaller).
- Added batched background actions (`act`), compact `@ref` snapshots (`read`), URL tracking-param stripping, and disk screenshots (`shot`).
- Moved `chrome-devtools-mcp` to `optionalDependencies` behind `--full`.
- Added MCP handler and schema-budget tests (`test/mcp-server.test.mjs`).

## 1.1.0 — 2026-12-19
- Added CDP URL normalization, `--port` validation, `PATH` browser detection, and Windows `npx.cmd` shell handling.
- Added `launch` CDP readiness polling, `--headless` isolated profile mode, `status --all`, and `doctor` runtime check.
- Added CLI smoke tests (`test/cli.test.mjs`).

## 1.0.0 — 2026-12-19
- Initial `chromiumMCP` release supporting Brave, Chrome, Chromium, Edge, and Vivaldi over CDP.
