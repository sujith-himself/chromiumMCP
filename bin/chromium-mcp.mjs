#!/usr/bin/env node

import { spawn } from "node:child_process";
import { accessSync, constants, existsSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { startStdioServer } from "../src/mcp-server.mjs";

const DEFAULT_PORT = 9222;
const DEFAULT_CDP_URL = `http://127.0.0.1:${DEFAULT_PORT}`;

const BROWSER_SPECS = [
  {
    id: "brave",
    name: "Brave Browser",
    bins: ["brave-browser", "brave-browser-stable", "brave"],
    paths: {
      linux: [
        "/usr/bin/brave-browser",
        "/usr/bin/brave",
        "/usr/bin/brave-browser-stable",
        "/snap/bin/brave",
        "/var/lib/flatpak/exports/bin/com.brave.Browser",
      ],
      darwin: ["/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"],
      win32: [
        path.join(process.env.PROGRAMFILES || "C:\\Program Files", "BraveSoftware\\Brave-Browser\\Application\\brave.exe"),
        path.join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "BraveSoftware\\Brave-Browser\\Application\\brave.exe"),
        path.join(process.env.LOCALAPPDATA || "", "BraveSoftware\\Brave-Browser\\Application\\brave.exe"),
      ],
    },
    profileDir: {
      linux: ".config/BraveSoftware/Brave-Browser",
      darwin: "Library/Application Support/BraveSoftware/Brave-Browser",
      win32: "BraveSoftware/Brave-Browser/User Data",
    },
  },
  {
    id: "chrome",
    name: "Google Chrome",
    bins: ["google-chrome", "google-chrome-stable", "chrome"],
    paths: {
      linux: [
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
        "/var/lib/flatpak/exports/bin/com.google.Chrome",
      ],
      darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
      win32: [
        path.join(process.env.PROGRAMFILES || "C:\\Program Files", "Google\\Chrome\\Application\\chrome.exe"),
        path.join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Google\\Chrome\\Application\\chrome.exe"),
        path.join(process.env.LOCALAPPDATA || "", "Google\\Chrome\\Application\\chrome.exe"),
      ],
    },
    profileDir: {
      linux: ".config/google-chrome",
      darwin: "Library/Application Support/Google/Chrome",
      win32: "Google/Chrome/User Data",
    },
  },
  {
    id: "chromium",
    name: "Chromium",
    bins: ["chromium", "chromium-browser"],
    paths: {
      linux: [
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/snap/bin/chromium",
        "/var/lib/flatpak/exports/bin/org.chromium.Chromium",
      ],
      darwin: ["/Applications/Chromium.app/Contents/MacOS/Chromium"],
      win32: [
        path.join(process.env.LOCALAPPDATA || "", "Chromium\\Application\\chrome.exe"),
      ],
    },
    profileDir: {
      linux: ".config/chromium",
      darwin: "Library/Application Support/Chromium",
      win32: "Chromium/User Data",
    },
  },
  {
    id: "edge",
    name: "Microsoft Edge",
    bins: ["microsoft-edge", "microsoft-edge-stable", "msedge"],
    paths: {
      linux: ["/usr/bin/microsoft-edge", "/usr/bin/microsoft-edge-stable"],
      darwin: ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
      win32: [
        path.join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Microsoft\\Edge\\Application\\msedge.exe"),
        path.join(process.env.PROGRAMFILES || "C:\\Program Files", "Microsoft\\Edge\\Application\\msedge.exe"),
      ],
    },
    profileDir: {
      linux: ".config/microsoft-edge",
      darwin: "Library/Application Support/Microsoft Edge",
      win32: "Microsoft/Edge/User Data",
    },
  },
  {
    id: "vivaldi",
    name: "Vivaldi",
    bins: ["vivaldi", "vivaldi-stable"],
    paths: {
      linux: ["/usr/bin/vivaldi", "/usr/bin/vivaldi-stable"],
      darwin: ["/Applications/Vivaldi.app/Contents/MacOS/Vivaldi"],
      win32: [
        path.join(process.env.LOCALAPPDATA || "", "Vivaldi\\Application\\vivaldi.exe"),
      ],
    },
    profileDir: {
      linux: ".config/vivaldi",
      darwin: "Library/Application Support/Vivaldi",
      win32: "Vivaldi/User Data",
    },
  },
];

function isExecutable(filePath) {
  if (!filePath || !existsSync(filePath)) return false;
  if (process.platform === "win32") return true;
  try {
    accessSync(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findInPath(names) {
  const pathEnv = process.env.PATH || "";
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  const exts =
    process.platform === "win32"
      ? (process.env.PATHEXT || ".EXE;.CMD;.BAT").split(";").filter(Boolean)
      : [""];

  for (const dir of dirs) {
    for (const name of names) {
      for (const ext of exts) {
        const candidate = path.join(dir, name.endsWith(ext) ? name : name + ext);
        if (isExecutable(candidate)) return candidate;
      }
    }
  }
  return null;
}

function normalizeCdpUrl(raw) {
  const trimmed = String(raw || "").trim().replace(/\/+$/, "");
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid CDP URL: "${raw}"`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`CDP URL must use http:// or https:// (got "${raw}")`);
  }
  return trimmed;
}

function parsePort(raw) {
  if (raw === null || raw === undefined || raw === "") return DEFAULT_PORT;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1 || num > 65535) {
    throw new Error(`Invalid port "${raw}". Expected an integer between 1 and 65535.`);
  }
  return num;
}

/**
 * Resolve the chrome-devtools-mcp binary from local dependencies,
 * falling back to npx if not installed locally.
 */
function resolveLocalMcpBin() {
  const require = createRequire(import.meta.url);
  try {
    const pkgPath = require.resolve("chrome-devtools-mcp/package.json");
    const pkgDir = path.dirname(pkgPath);
    const pkg = require(pkgPath);
    const binRel =
      typeof pkg.bin === "string"
        ? pkg.bin
        : pkg.bin?.["chrome-devtools-mcp"] || Object.values(pkg.bin || {})[0];

    if (binRel) {
      const binAbs = path.resolve(pkgDir, binRel);
      if (existsSync(binAbs)) {
        return { bin: binAbs, version: pkg.version || "unknown" };
      }
    }
  } catch {
    // Not installed locally.
  }
  return null;
}

function resolveMcpCommand(extraArgs) {
  const local = resolveLocalMcpBin();
  if (local) {
    return { cmd: process.execPath, args: [local.bin, ...extraArgs], shell: false };
  }

  const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
  return {
    cmd: npxCmd,
    args: ["-y", "chrome-devtools-mcp@latest", ...extraArgs],
    shell: process.platform === "win32",
  };
}

/**
 * Detect installed Chromium-based browsers on the current OS,
 * checking standard install paths first and falling back to PATH.
 */
function detectBrowsers() {
  const found = [];
  for (const spec of BROWSER_SPECS) {
    const candidates = spec.paths[process.platform] || [];
    const binary =
      candidates.find((p) => isExecutable(p)) || findInPath(spec.bins || []);
    if (binary) {
      found.push({ id: spec.id, name: spec.name, binary, spec });
    }
  }
  return found;
}

function defaultUserDataDir(spec, headless = false) {
  if (headless) {
    if (process.platform === "darwin") {
      return path.join(os.homedir(), "Library/Application Support/chromium-mcp-profile");
    }
    if (process.platform === "win32") {
      return path.join(
        process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData/Local"),
        "chromium-mcp-profile"
      );
    }
    return path.join(os.homedir(), ".config/chromium-mcp-profile");
  }

  const rel = spec.profileDir[process.platform] || spec.profileDir.linux;
  if (process.platform === "win32") {
    return path.join(
      process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData/Local"),
      rel
    );
  }
  return path.join(os.homedir(), rel);
}

function getFlagValue(args, name) {
  const prefix = `${name}=`;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i].startsWith(prefix)) return args[i].slice(prefix.length);
    if (args[i] === name && i + 1 < args.length) return args[i + 1];
  }
  return null;
}

function stripFlag(args, name) {
  const prefix = `${name}=`;
  const result = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i].startsWith(prefix)) continue;
    if (args[i] === name) {
      i += 1;
      continue;
    }
    result.push(args[i]);
  }
  return result;
}

async function fetchJson(url, timeoutMs = 3000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return res.json();
}

async function waitForCdp(cdpUrl, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      return await fetchJson(`${cdpUrl}/json/version`, 1000);
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  return null;
}

async function runStatus(cdpUrl, { asJson = false, showAll = false } = {}) {
  try {
    const version = await fetchJson(`${cdpUrl}/json/version`);
    const targets = await fetchJson(`${cdpUrl}/json/list`);
    const pages = targets.filter((t) => t.type === "page");

    if (asJson) {
      console.log(
        JSON.stringify(
          {
            cdpUrl,
            browser: version.Browser || "unknown",
            openTabs: pages.length,
            tabs: pages.map((p) => ({
              id: p.id,
              title: p.title || "(untitled)",
              url: p.url,
            })),
          },
          null,
          2
        )
      );
      return;
    }

    const limit = showAll ? pages.length : 15;
    console.log(`CDP endpoint: ${cdpUrl}`);
    console.log(`Browser:      ${version.Browser || "unknown"}`);
    console.log(`Open tabs:    ${pages.length}`);
    for (const [idx, page] of pages.slice(0, limit).entries()) {
      console.log(`  ${idx + 1}. ${page.title || "(untitled)"} - ${page.url}`);
    }
    if (pages.length > limit) {
      console.log(`  ... and ${pages.length - limit} more (use --all to list all)`);
    }
  } catch (err) {
    console.error(`Browser CDP is not reachable at ${cdpUrl} (${err.message}).`);
    console.error(`Run "chromium-mcp launch" or start your browser with --remote-debugging-port=${DEFAULT_PORT}.`);
    process.exit(1);
  }
}

async function runDoctor(cdpUrl) {
  const nodeMajor = Number(process.versions.node.split(".")[0]);
  const browsers = detectBrowsers();
  const localMcp = resolveLocalMcpBin();
  const npxPath = findInPath(["npx"]);
  let cdpOk = false;
  let browserName = null;

  try {
    const version = await fetchJson(`${cdpUrl}/json/version`);
    cdpOk = true;
    browserName = version.Browser || "unknown";
  } catch {
    cdpOk = false;
  }

  const mcpStatus = localMcp
    ? `native CDP + chrome-devtools-mcp (${localMcp.version}) for --full`
    : npxPath
      ? `native CDP + npx (${npxPath}) for --full`
      : "native CDP (zero-dep); npx missing for --full";

  console.log(`Node.js:            ${process.version} (${nodeMajor >= 22 ? "ok" : "requires >=22"})`);
  console.log(`Native WebSocket:   ${typeof WebSocket !== "undefined" ? "ok" : "missing"}`);
  console.log(`MCP runtime:        ${mcpStatus}`);
  console.log(
    `Detected browsers:  ${
      browsers.length
        ? browsers.map((b) => `${b.id} (${b.binary})`).join(", ")
        : "none found in standard paths or PATH"
    }`
  );
  console.log(`CDP (${cdpUrl}): ${cdpOk ? `reachable (${browserName})` : "not reachable"}`);

  if (nodeMajor < 22 || typeof WebSocket === "undefined" || !cdpOk) {
    process.exit(1);
  }
}

async function runLaunch(args) {
  const requested = getFlagValue(args, "--browser")?.toLowerCase();
  const port = parsePort(getFlagValue(args, "--port"));
  const headless = args.includes("--headless");
  const cdpUrl = `http://127.0.0.1:${port}`;
  const browsers = detectBrowsers();

  try {
    const existing = await fetchJson(`${cdpUrl}/json/version`, 1000);
    console.log(`CDP is already reachable at ${cdpUrl} (${existing.Browser || "unknown"}).`);
    return;
  } catch {
    // Port not active yet, proceed to launch.
  }

  let selected = null;
  if (requested) {
    selected = browsers.find((b) => b.id === requested) || null;
    if (!selected) {
      console.error(`Requested browser "${requested}" was not found in standard paths or PATH.`);
      if (browsers.length) {
        console.error(`Detected: ${browsers.map((b) => b.id).join(", ")}`);
      }
      process.exit(1);
    }
  } else {
    selected = browsers[0] || null;
  }

  if (!selected) {
    console.error("Could not find a supported Chromium-based browser automatically.");
    console.error(`Start your browser manually with: --remote-debugging-port=${port}`);
    process.exit(1);
  }

  const userDataDir =
    getFlagValue(args, "--user-data-dir") || defaultUserDataDir(selected.spec, headless);
  const launchArgs = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    headless ? "--headless=new" : "--restore-last-session",
  ];

  const child = spawn(selected.binary, launchArgs, {
    detached: true,
    stdio: "ignore",
  });
  child.unref();

  console.log(`Launching ${selected.name}${headless ? " (headless)" : ""} (${selected.binary})`);
  console.log(`Profile:  ${userDataDir}`);

  const ready = await waitForCdp(cdpUrl, 5000);
  if (ready) {
    console.log(`CDP ready at ${cdpUrl} (${ready.Browser || "unknown"}).`);
    return;
  }

  console.error(
    `Warning: CDP did not respond at ${cdpUrl} within 5s. ` +
      `If ${selected.name} is already open without --remote-debugging-port=${port}, ` +
      `close existing windows first or use --headless for an isolated session.`
  );
  process.exit(1);
}

function printHelp() {
  console.log(`chromium-mcp - Connect MCP clients to any active Chromium-based browser session

Usage:
  chromium-mcp [options]            Start native low-token MCP server (default)
  chromium-mcp --full [options]     Proxy full chrome-devtools-mcp (30+ tools)
  chromium-mcp status [--json|--all] Check CDP connection and list open tabs
  chromium-mcp doctor               Verify Node.js, WebSocket, browsers, and CDP
  chromium-mcp launch [options]     Launch a Chromium browser with remote debugging

Options:
  --browser-url=<url>               CDP endpoint (default: ${DEFAULT_CDP_URL})
  --browser=<name>                  Target for "launch": brave, chrome, chromium, edge, vivaldi
  --port=<port>                     CDP port (1-65535, default: ${DEFAULT_PORT})
  --max-chars=<n>                   Default output char cap in native mode (default: 4000)
  --full                            Use chrome-devtools-mcp instead of native server
  --headless                        Launch isolated headless browser (no focus stealing)
  --user-data-dir=<path>            Browser profile directory for "launch"
  --json                            Output JSON for "status"
  --all                             Show all open tabs for "status"
  -h, --help                        Show this help message`);
}

function startServer(args) {
  const fullMode = args.includes("--full");
  const cleanArgs = args.filter((a) => a !== "--full");
  const rawMaxChars = getFlagValue(cleanArgs, "--max-chars");
  const rawBrowserUrl = getFlagValue(cleanArgs, "--browser-url");
  const rawPort = getFlagValue(cleanArgs, "--port");
  let cdpUrl;
  let forwarded = stripFlag(cleanArgs, "--max-chars");

  if (rawBrowserUrl !== null) {
    cdpUrl = normalizeCdpUrl(rawBrowserUrl);
    forwarded = [`--browser-url=${cdpUrl}`, ...stripFlag(forwarded, "--browser-url")];
  } else if (rawPort !== null) {
    const port = parsePort(rawPort);
    cdpUrl = `http://127.0.0.1:${port}`;
    forwarded = [`--browser-url=${cdpUrl}`, ...stripFlag(forwarded, "--port")];
  } else {
    cdpUrl = normalizeCdpUrl(process.env.CHROMIUM_CDP_URL || DEFAULT_CDP_URL);
    forwarded = [`--browser-url=${cdpUrl}`, ...forwarded];
  }

  if (!fullMode) {
    const maxChars = rawMaxChars ? Number(rawMaxChars) : 4000;
    if (!Number.isInteger(maxChars) || maxChars < 100) {
      throw new Error(`Invalid --max-chars "${rawMaxChars}". Expected an integer >= 100.`);
    }
    startStdioServer({ cdpUrl, maxChars });
    return;
  }

  const { cmd, args: spawnArgs, shell } = resolveMcpCommand(forwarded);
  const child = spawn(cmd, spawnArgs, { stdio: "inherit", shell });

  child.on("exit", (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }
    process.exit(code ?? 0);
  });

  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => {
      if (!child.killed) child.kill(sig);
    });
  }
}

try {
  const args = process.argv.slice(2);
  const command = args[0];

  if (command === "-h" || command === "--help") {
    printHelp();
  } else if (command === "status") {
    const rest = args.slice(1);
    const cdpUrl = normalizeCdpUrl(
      getFlagValue(rest, "--browser-url") ||
        process.env.CHROMIUM_CDP_URL ||
        DEFAULT_CDP_URL
    );
    await runStatus(cdpUrl, {
      asJson: rest.includes("--json"),
      showAll: rest.includes("--all"),
    });
  } else if (command === "doctor") {
    const cdpUrl = normalizeCdpUrl(
      getFlagValue(args.slice(1), "--browser-url") ||
        process.env.CHROMIUM_CDP_URL ||
        DEFAULT_CDP_URL
    );
    await runDoctor(cdpUrl);
  } else if (command === "launch") {
    await runLaunch(args.slice(1));
  } else {
    startServer(args);
  }
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
