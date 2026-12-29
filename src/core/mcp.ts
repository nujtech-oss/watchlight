// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import type { Dependency } from "./deps";
import type { Finding } from "./types";
import { fingerprint, redact } from "./diff";
import { DOWNLOAD_AND_RUN, lineOf, short } from "./exec";
import { parseJsonc } from "./jsonc";

/** MCP client config files (Claude Code, Claude Desktop, Cursor, VS Code, Gemini CLI, Roo Code, Kiro). Checked 2026-12-16. */
export const MCP_CONFIG = /(^|\/)(\.mcp\.json|\.cursor\/mcp\.json|\.vscode\/mcp\.json|\.gemini\/settings\.json|\.roo\/mcp\.json|\.kiro\/settings\/mcp\.json|claude_desktop_config\.json)$/;

const SECRET_NAME = /(token|secret|password|passwd|api[_-]?key|access[_-]?key|private[_-]?key|auth|bearer|credential|_pat$|^pat$)/i;
/** References that pull the value from somewhere else at run time, which is what we want. */
const REFERENCE = /^\s*(\$\{[^}]+\}|\$[A-Z_][A-Z0-9_]*|\{\{[^}]+\}\}|<[^>]+>|env:|op:\/\/|vault:|keychain:)\s*$|^\s*$|^(Bearer|Basic|token)\s+\$\{[^}]+\}$/i;

interface Server {
  name: string;
  command?: string;
  args?: string[];
  url?: string;
  env?: Record<string, unknown>;
  headers?: Record<string, unknown>;
}

function servers(text: string | undefined): Server[] {
  if (!text) return [];
  let j: any;
  try {
    j = parseJsonc(text);
  } catch {
    return [];
  }
  const block = j?.mcpServers ?? j?.servers ?? j?.mcp?.servers ?? {};
  if (typeof block !== "object") return [];
  return Object.entries(block).map(([name, s]: [string, any]) => ({
    name,
    command: typeof s?.command === "string" ? s.command : undefined,
    args: Array.isArray(s?.args) ? s.args.filter((a: unknown) => typeof a === "string") : [],
    url: typeof s?.url === "string" ? s.url : typeof s?.serverUrl === "string" ? s.serverUrl : typeof s?.httpUrl === "string" ? s.httpUrl : undefined,
    env: s?.env && typeof s.env === "object" ? s.env : undefined,
    headers: s?.headers && typeof s.headers === "object" ? s.headers : undefined,
  }));
}


/** Literal secrets in env or headers of an MCP server, new in this change. */
export function scanMcpConfig(file: string, before: string | undefined, after: string | undefined): Finding[] {
  if (!MCP_CONFIG.test(file) || !after) return [];
  const old = new Set(servers(before).flatMap((s) => Object.entries({ ...s.env, ...s.headers }).map(([k, v]) => `${s.name}\u0000${k}\u0000${String(v)}`)));
  const findings: Finding[] = [];
  for (const s of servers(after)) {
    for (const [k, v] of Object.entries({ ...s.env, ...s.headers })) {
      if (typeof v !== "string" || !SECRET_NAME.test(k) || REFERENCE.test(v)) continue;
      if (old.has(`${s.name}\u0000${k}\u0000${v}`)) continue;
      findings.push({
        check: "mcp-config",
        rule: "mcp-inline-secret",
        severity: "warn",
        file,
        line: lineOf(after, `"${k}"`),
        message: `MCP server "${s.name}" has a literal value for ${k}: ${redact(v)}`,
        hint: `Use a reference such as "\${${k}}" and keep the value in your shell or secret store, not in a file agents and teammates can read.`,
        fingerprint: fingerprint(v),
        // For hand-off to a secret store, such as Lockkeeper, which can read --format json.
        meta: { server: s.name, key: k },
      });
    }
  }
  const oldLaunch = new Set(servers(before).map((s) => launchText(s)));
  const oldUrls = new Set(servers(before).map((s) => s.url));
  for (const s of servers(after)) {
    const launch = launchText(s);
    if (launch && !oldLaunch.has(launch) && DOWNLOAD_AND_RUN.test(launch)) {
      findings.push({
        check: "mcp-config",
        rule: "mcp-download-and-run",
        severity: "block",
        file,
        line: lineOf(after, `"${s.name}"`),
        message: `MCP server "${s.name}" downloads a script and runs it on every start: ${short(launch)}`,
        hint: "Install the server from a package registry with a pinned version instead, so what runs can be reviewed.",
      });
    }
    if (s.url && !oldUrls.has(s.url) && /^http:\/\//i.test(s.url) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(s.url)) {
      findings.push({
        check: "mcp-config",
        rule: "mcp-insecure-url",
        severity: "warn",
        file,
        line: lineOf(after, s.url),
        message: `MCP server "${s.name}" is reached over plain http: ${short(s.url)}`,
        hint: "Use https, so tool calls and any tokens in headers cannot be read or changed on the way.",
      });
    }
  }
  return findings;
}

const launchText = (s: Server) => (s.command ? [s.command, ...(s.args ?? [])].join(" ") : "");

/** The package a command such as `npx -y pkg@1` or `uvx --from pkg cmd` downloads and runs. */
export function launchedPackage(argv: string[]): { ecosystem: "npm" | "pypi"; name: string } | undefined {
  let words = argv.filter(Boolean);
  const base = (w: string | undefined) => (w ?? "").split(/[\\/]/).pop()!.replace(/\.(cmd|exe)$/i, "");
  if (base(words[0]) === "cmd" && /^\/c$/i.test(words[1] ?? "")) words = words.slice(2);
  const two = `${base(words[0])} ${words[1] ?? ""}`;
  const long = ["pnpm dlx", "yarn dlx", "bun x", "npm exec", "npm x"].includes(two) ? "npm" : ["pipx run", "uv x"].includes(two) || (two === "uv tool" && words[2] === "run") ? "pypi" : undefined;
  const runner = long ?? (["npx", "bunx", "pnpx"].includes(base(words[0])) ? "npm" : base(words[0]) === "uvx" ? "pypi" : undefined);
  if (!runner) return undefined;
  const rest = words.slice(!long ? 1 : two === "uv tool" ? 3 : 2);
  const from = runner === "npm" ? ["-p", "--package"] : ["--from", "--spec"];
  const takesValue = runner === "npm" ? ["-c", "--call", "--registry", "--cache", "--prefix"] : ["--python", "-p", "--with", "--index-url", "--extra-index-url", "--index", "--with-editable"];
  let spec: string | undefined;
  for (let i = 0; i < rest.length; i++) {
    const w = rest[i]!;
    const eq = /^(--[a-z-]+)=(.+)$/.exec(w);
    if (from.includes(w) || (eq && from.includes(eq[1]!))) {
      spec = eq ? eq[2] : rest[i + 1];
      break;
    }
    if (takesValue.includes(w)) i++;
    else if (!w.startsWith("-")) {
      spec = w;
      break;
    }
  }
  // An address, a path or a GitHub shorthand is not a registry package.
  if (!spec || /:|^[./~]/.test(spec) || (runner === "npm" && /^[^@/]+\//.test(spec))) return undefined;
  const name = runner === "npm" ? spec.replace(/^(@?[^@]+)@.*$/, "$1") : spec.replace(/[<>=!~\[@].*$/, "").toLowerCase();
  return name ? { ecosystem: runner, name } : undefined;
}

/** Packages an MCP server is launched from (`npx -y pkg`, `uvx pkg`), so typo'd servers are caught too. */
export function mcpPackages(file: string, before: string | undefined, after: string | undefined): Dependency[] {
  if (!MCP_CONFIG.test(file)) return [];
  const pkgs = (text: string | undefined) => {
    const out: Array<{ ecosystem: "npm" | "pypi"; name: string }> = [];
    for (const s of servers(text)) {
      const spec = launchedPackage([s.command ?? "", ...(s.args ?? [])]);
      if (spec) out.push(spec);
    }
    return out;
  };
  const old = new Set(pkgs(before).map((p) => `${p.ecosystem}:${p.name}`));
  return pkgs(after)
    .filter((p) => !old.has(`${p.ecosystem}:${p.name}`))
    .map((p) => ({ ...p, file, line: after ? lineOf(after, p.name) : undefined }));
}
