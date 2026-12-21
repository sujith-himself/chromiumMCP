# Security Policy

## Scope

`chromiumMCP` connects to a local browser CDP endpoint (`http://127.0.0.1:9222` by default). Remote debugging grants full control over the attached browser profile, cookies, and open tabs.

- Keep CDP bound to `127.0.0.1` — never expose `--remote-debugging-port` to a public interface.
- Use `chromium-mcp launch --headless` with an isolated profile when you do not need your main session cookies.

## Reporting

Please open a private security advisory via GitHub Security Advisories on this repository rather than a public issue.
