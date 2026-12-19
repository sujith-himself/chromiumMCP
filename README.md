# chromiumMCP

Connect MCP clients to any active Chromium-based browser session over the Chrome DevTools Protocol (CDP), keeping your existing tabs, cookies, and logged-in sessions intact.

Works with **Brave**, **Google Chrome**, **Chromium**, **Microsoft Edge**, **Vivaldi**, and any other Chromium browser that exposes a CDP debugging port.

This package wraps [`chrome-devtools-mcp`](https://www.npmjs.com/package/chrome-devtools-mcp) and adds a CLI for launching a Chromium browser with remote debugging enabled, verifying CDP readiness, and checking runtime health.

## Requirements

- Node.js 20+
- Any Chromium-based browser (Brave, Chrome, Chromium, Edge, Vivaldi)

## Install

```bash
git clone https://github.com/sujith-himself/chromiumMCP.git
cd chromiumMCP
npm install
```

## 1. Start your browser with remote debugging

Close any running instances of the browser first, then launch it with `--remote-debugging-port=9222`:

```bash
npm run launch
```

To target a specific browser or run an isolated headless instance (never touches your active window):

```bash
node ./bin/chromium-mcp.mjs launch --browser=chrome
node ./bin/chromium-mcp.mjs launch --headless --port=9223
# supported: brave, chrome, chromium, edge, vivaldi
```

`launch` checks if CDP is already running and waits up to 5 seconds to confirm the debugging port actually opened.

Verify environment health and list open tabs:

```bash
npm run doctor
npm run status
```

## 2. Register in your MCP client

Add `chromium-browser` to your MCP configuration (for example `~/.gemini/config/mcp_config.json`, Claude Desktop, or Cursor):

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

Or without cloning, using `npx` directly:

```json
{
  "mcpServers": {
    "chromium-browser": {
      "command": "npx",
      "args": [
        "-y",
        "chrome-devtools-mcp@latest",
        "--browser-url=http://127.0.0.1:9222"
      ],
      "disabled": false
    }
  }
}
```

## CLI Reference

```text
chromium-mcp                      Start the MCP stdio server (default: http://127.0.0.1:9222)
chromium-mcp status [--json|--all] Check CDP health and list open tabs
chromium-mcp doctor               Verify Node.js, MCP runtime, browsers, and CDP
chromium-mcp launch [options]     Launch a Chromium browser with remote debugging
```

Key flags:

- `--browser-url=<url>` — CDP endpoint (overrides `CHROMIUM_CDP_URL`, trailing slashes normalized)
- `--port=<port>` — CDP port (`1–65535`, default `9222`)
- `--browser=<name>` — Browser for `launch`: `brave`, `chrome`, `chromium`, `edge`, `vivaldi`
- `--headless` — Launch isolated headless instance (`--headless=new` with a separate profile dir)
- `--all` — Show all open tabs in `status` text output

## Background Automation (No Focus Stealing)

When attached to your active browser window, UI input tools (`click`, `type_text`, `press_key`, and `select_page` with `bringToFront: true`) can switch tabs or steal window focus.

To run commands or read state in a background tab without interrupting your active window:

- Do not pass `bringToFront: true` to `select_page`.
- Use `evaluate_script` against the target `pageId` to read DOM state and dispatch events (for example, `ClipboardEvent('paste')` + `KeyboardEvent('keydown')` on `.xterm-helper-textarea` for web terminals) directly inside that tab's JS context.

For full mouse/keyboard/click isolation, run `chromium-mcp launch --headless --port=9223` and connect a second MCP server entry to `http://127.0.0.1:9223`.

## Tests

```bash
npm test
```

## License

MIT
