#!/usr/bin/env node

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const DEFAULT_PORT = 9222;
const DEFAULT_CDP_URL = `http://127.0.0.1:${DEFAULT_PORT}`;

const BROWSER_SPECS = [
  {
    id: "brave",
    name: "Brave Browser",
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

/**
 * Resolve the chrome-devtools-mcp binary from local dependencies,
 * falling back to npx if not installed locally.
 */
function resolveMcpCommand(extraArgs) {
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
        return { cmd: process.execPath, args: [binAbs, ...extraArgs] };
      }
    }
  } catch {
    // Fall back to npx below.
  }

  const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
  return {
    cmd: npxCmd,
    args: ["-y", "chrome-devtools-mcp@latest", ...extraArgs],
  };
}

/**
 * Detect installed Chromium-based browsers on the current OS.
 */
function detectBrowsers() {
  const found = [];
  for (const spec of BROWSER_SPECS) {
    const candidates = spec.paths[process.platform] || [];
    const binary = candidates.find((p) => p && existsSync(p));
    if (binary) {
      found.push({ id: spec.id, name: spec.name, binary, spec });
    }
  }
  return found;
}

/**
 * Resolve the default user data directory for a detected browser.
 */
function defaultUserDataDir(spec) {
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

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return res.json();
}

async function runStatus(cdpUrl, asJson = false) {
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

    console.log(`CDP endpoint: ${cdpUrl}`);
    console.log(`Browser:      ${version.Browser || "unknown"}`);
    console.log(`Open tabs:    ${pages.length}`);
    for (const [idx, page] of pages.slice(0, 15).entries()) {
      console.log(`  ${idx + 1}. ${page.title || "(untitled)"} - ${page.url}`);
    }
    if (pages.length > 15) {
      console.log(`  ... and ${pages.length - 15} more`);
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
  let cdpOk = false;
  let browserName = null;

  try {
    const version = await fetchJson(`${cdpUrl}/json/version`);
    cdpOk = true;
    browserName = version.Browser || "unknown";
  } catch {
    cdpOk = false;
  }

  console.log(`Node.js:            ${process.version} (${nodeMajor >= 20 ? "ok" : "requires >=20"})`);
  console.log(
    `Detected browsers:  ${
      browsers.length
        ? browsers.map((b) => `${b.id} (${b.binary})`).join(", ")
        : "none found in standard paths"
    }`
  );
  console.log(`CDP (${cdpUrl}): ${cdpOk ? `reachable (${browserName})` : "not reachable"}`);

  if (nodeMajor < 20 || !cdpOk) {
    process.exit(1);
  }
}

function runLaunch(args) {
  const requested = getFlagValue(args, "--browser")?.toLowerCase();
  const port = Number(getFlagValue(args, "--port")) || DEFAULT_PORT;
  const browsers = detectBrowsers();

  let selected = null;
  if (requested) {
    selected = browsers.find((b) => b.id === requested) || null;
    if (!selected) {
      console.error(`Requested browser "${requested}" was not found in standard paths.`);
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

  const userDataDir = getFlagValue(args, "--user-data-dir") || defaultUserDataDir(selected.spec);
  const launchArgs = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    "--restore-last-session",
  ];

  const child = spawn(selected.binary, launchArgs, {
    detached: true,
    stdio: "ignore",
  });
  child.unref();

  console.log(`Started ${selected.name} (${selected.binary})`);
  console.log(`CDP port: ${port}`);
  console.log(`Profile:  ${userDataDir}`);
}

function printHelp() {
  console.log(`chromium-mcp - Connect MCP clients to any active Chromium-based browser session

Usage:
  chromium-mcp [options]          Start the MCP stdio server (default)
  chromium-mcp status [--json]    Check CDP connection and list open tabs
  chromium-mcp doctor             Verify Node.js, installed browsers, and CDP health
  chromium-mcp launch [options]   Launch a Chromium browser with remote debugging enabled

Options:
  --browser-url=<url>             CDP endpoint (default: ${DEFAULT_CDP_URL})
  --browser=<name>                Target browser for "launch": brave, chrome, chromium, edge, vivaldi
  --port=<port>                   CDP port for "launch" (default: ${DEFAULT_PORT})
  --user-data-dir=<path>          Browser profile directory for "launch"
  -h, --help                      Show this help message`);
}

function startServer(args) {
  const hasBrowserUrl = args.some(
    (a) => a === "--browser-url" || a.startsWith("--browser-url=")
  );
  const cdpUrl = process.env.CHROMIUM_CDP_URL || DEFAULT_CDP_URL;
  const mcpArgs = hasBrowserUrl ? args : [`--browser-url=${cdpUrl}`, ...args];

  const { cmd, args: spawnArgs } = resolveMcpCommand(mcpArgs);
  const child = spawn(cmd, spawnArgs, { stdio: "inherit" });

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

const args = process.argv.slice(2);
const command = args[0];

if (command === "-h" || command === "--help") {
  printHelp();
} else if (command === "status") {
  const rest = args.slice(1);
  const cdpUrl =
    getFlagValue(rest, "--browser-url") ||
    process.env.CHROMIUM_CDP_URL ||
    DEFAULT_CDP_URL;
  await runStatus(cdpUrl, rest.includes("--json"));
} else if (command === "doctor") {
  const cdpUrl =
    getFlagValue(args.slice(1), "--browser-url") ||
    process.env.CHROMIUM_CDP_URL ||
    DEFAULT_CDP_URL;
  await runDoctor(cdpUrl);
} else if (command === "launch") {
  runLaunch(args.slice(1));
} else {
  startServer(args);
}
