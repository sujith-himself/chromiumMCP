# Changelog

## 2.0.1 — 2026-12-26
- Added MCP `title` and behavior `annotations` (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) to all 7 tools to improve Glama Tool Definition Quality Score (TDQS).
- Added concise parameter descriptions (100% coverage, including nested `act` step properties), `default` hints, and `additionalProperties: false`.
- Expanded each tool description to disclose side effects, prerequisites, return format, truncation limits, and when to prefer sibling tools (6,337 bytes / ~1,584 est. tokens/turn — still ~82% smaller than `chrome-devtools-mcp`).
- Updated `test/mcp-server.test.mjs` to enforce annotations and 100% parameter description coverage.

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
