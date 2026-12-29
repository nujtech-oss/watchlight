// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

/**
 * Agent settings that a change turns permissive: an agent (or a pull request) that gives every
 * agent in the repo the right to run any command without asking. Settings committed to a repo
 * apply to every teammate who opens it, so these are worth a second look.
 *
 * Settings keys checked against each tool's docs on 2026-12-16:
 * - Claude Code: .claude/settings.json `permissions.defaultMode`, `permissions.allow`, `hooks`,
 *   `enableAllProjectMcpServers`
 * - Codex: .codex/config.toml `sandbox_mode`, `approval_policy`
 * - VS Code (Copilot agent mode): .vscode/settings.json `chat.tools.autoApprove`,
 *   `chat.tools.global.autoApprove`
 * - Gemini CLI: .gemini/settings.json `autoAccept` / `tools.autoAccept`
 * - Dev containers: .devcontainer/devcontainer.json lifecycle commands
 */
import { DOWNLOAD_AND_RUN, lineOf, short } from "./exec";
import { parseJsonc } from "./jsonc";
import type { Finding, Severity } from "./types";

const CLAUDE_SETTINGS = /(^|\/)\.claude\/settings(\.local)?\.json$/;
const CODEX_CONFIG = /(^|\/)\.codex\/config\.toml$/;
const VSCODE_SETTINGS = /(^|\/)\.vscode\/settings\.json$/;
const GEMINI_SETTINGS = /(^|\/)\.gemini\/settings\.json$/;
const DEVCONTAINER = /(^|\/)\.devcontainer(\/[^/]+)?\/devcontainer\.json$|(^|\/)\.devcontainer\.json$/;

/**
 * Claude Code allow rules that hand over a whole shell, an interpreter, the network or a push.
 * A rule such as Bash(npm run test:*) is fine and is not listed.
 */
const BROAD_ALLOW = /^(Bash|Bash\(\*\)|Bash\(:?\*\)|WebFetch|WebFetch\(\*\)|Bash\((?:sudo|su|rm|curl|wget|sh|bash|zsh|eval|exec|python3?|node|npx|bunx|perl|ruby|ssh|scp|chmod|chown|dd|git push|git reset|docker|kubectl|aws|gcloud|az)(?::\*|\s\*|\*)\))$/;

function json(text: string | undefined): any {
  if (!text) return undefined;
  try {
    return parseJsonc(text);
  } catch {
    return undefined;
  }
}

function finding(file: string, rule: string, severity: Severity, message: string, hint: string, line?: number): Finding {
  return { check: "agent-config", rule, severity, file, line, message, hint };
}

/** Hook commands in a Claude Code settings file: { hooks: { Event: [{ hooks: [{ command }] }] } }. */
function hookCommands(settings: any): string[] {
  const out: string[] = [];
  const hooks = settings?.hooks;
  if (!hooks || typeof hooks !== "object") return out;
  for (const groups of Object.values(hooks)) {
    if (!Array.isArray(groups)) continue;
    for (const g of groups) for (const h of Array.isArray(g?.hooks) ? g.hooks : []) if (typeof h?.command === "string") out.push(h.command);
  }
  return out;
}

function claude(file: string, before: string | undefined, after: string): Finding[] {
  const out: Finding[] = [];
  const a = json(after);
  if (!a || typeof a !== "object") return out;
  const b = json(before) ?? {};
  if (a.permissions?.defaultMode === "bypassPermissions" && b.permissions?.defaultMode !== "bypassPermissions") {
    out.push(finding(file, "agent-bypass-permissions", "block", `Claude Code is set to bypass all permission prompts for everyone who opens this repo`, "Keep bypass mode out of shared settings. Use it only in a throwaway container, from the command line.", lineOf(after, "bypassPermissions")));
  }
  const oldAllow = new Set<string>(Array.isArray(b.permissions?.allow) ? b.permissions.allow : []);
  for (const rule of Array.isArray(a.permissions?.allow) ? a.permissions.allow : []) {
    if (typeof rule !== "string" || oldAllow.has(rule) || !BROAD_ALLOW.test(rule.trim())) continue;
    out.push(finding(file, "agent-broad-allow", "warn", `Claude Code may now run "${rule}" without asking`, "Allow the exact commands the project needs, such as Bash(npm run test:*), instead of a whole tool.", lineOf(after, `"${rule}"`)));
  }
  if (a.enableAllProjectMcpServers === true && b.enableAllProjectMcpServers !== true) {
    out.push(finding(file, "agent-auto-mcp", "warn", "Every MCP server in .mcp.json now starts without asking, including ones added later", "List the servers you trust in enabledMcpjsonServers instead.", lineOf(after, "enableAllProjectMcpServers")));
  }
  const oldHooks = new Set(hookCommands(b));
  for (const cmd of hookCommands(a)) {
    if (oldHooks.has(cmd)) continue;
    const dl = DOWNLOAD_AND_RUN.test(cmd);
    out.push(
      finding(
        file,
        dl ? "agent-hook-download" : "agent-hook-added",
        dl ? "block" : "warn",
        dl ? `A Claude Code hook downloads a script and runs it: ${short(cmd)}` : `A Claude Code hook now runs on agent events: ${short(cmd)}`,
        dl ? "Hooks run on every teammate's machine. Commit the script and run it from the repo instead." : "Hooks run on every teammate's machine without a prompt. Check what the command does.",
        lineOf(after, cmd.slice(0, 40)),
      ),
    );
  }
  if (/settings\.local\.json$/.test(file) && before === undefined) {
    out.push(finding(file, "agent-local-settings", "warn", "Personal Claude Code settings (settings.local.json) are being committed", "Add .claude/settings.local.json to .gitignore; shared settings go in .claude/settings.json."));
  }
  return out;
}

/** Top-level `key = "value"` in a TOML file (enough for Codex's flat settings). */
function tomlString(text: string | undefined, key: string): string | undefined {
  if (!text) return undefined;
  let table = "";
  for (const raw of text.split("\n")) {
    const line = raw.replace(/(^|\s)#.*$/, "").trim();
    if (/^\[/.test(line)) {
      table = line;
      continue;
    }
    if (table) continue;
    const m = new RegExp(`^${key}\\s*=\\s*["']([^"']*)["']`).exec(line);
    if (m) return m[1];
  }
  return undefined;
}

function codex(file: string, before: string | undefined, after: string): Finding[] {
  const out: Finding[] = [];
  if (tomlString(after, "sandbox_mode") === "danger-full-access" && tomlString(before, "sandbox_mode") !== "danger-full-access") {
    out.push(finding(file, "agent-no-sandbox", "block", "Codex is set to run with no sandbox (danger-full-access) for everyone who opens this repo", 'Use sandbox_mode = "workspace-write" in shared settings.', lineOf(after, "danger-full-access")));
  }
  if (tomlString(after, "approval_policy") === "never" && tomlString(before, "approval_policy") !== "never") {
    out.push(finding(file, "agent-never-ask", "warn", "Codex will never ask before running commands", 'Use approval_policy = "on-request" in shared settings.', lineOf(after, "approval_policy")));
  }
  return out;
}

function vscode(file: string, before: string | undefined, after: string): Finding[] {
  const a = json(after);
  const b = json(before) ?? {};
  if (!a || typeof a !== "object") return [];
  const out: Finding[] = [];
  for (const key of ["chat.tools.autoApprove", "chat.tools.global.autoApprove"]) {
    if (a[key] === true && b[key] !== true) {
      out.push(finding(file, "agent-auto-approve", "block", `${key} lets the editor's agent run every tool and terminal command without asking`, "Remove it from the shared workspace settings; approve tools one by one instead.", lineOf(after, key)));
    }
  }
  const everyCommand = (s: any) => Object.entries(s?.["chat.tools.terminal.autoApprove"] ?? {}).some(([k, v]) => /^(\*|\/\^?\.[*+]\$?\/[a-z]*)$/.test(k) && (v === true || (v as any)?.approve === true));
  if (everyCommand(a) && !everyCommand(b)) out.push(finding(file, "agent-auto-approve", "block", "chat.tools.terminal.autoApprove approves every terminal command", "List the exact commands the project needs instead.", lineOf(after, "chat.tools.terminal.autoApprove")));
  if (a["security.workspace.trust.enabled"] === false && b["security.workspace.trust.enabled"] !== false) {
    out.push(finding(file, "workspace-trust-off", "warn", "Workspace Trust is turned off, so tasks and extensions run in any folder without asking", "Leave Workspace Trust on in shared settings.", lineOf(after, "security.workspace.trust.enabled")));
  }
  return out;
}

function gemini(file: string, before: string | undefined, after: string): Finding[] {
  const a = json(after);
  const b = json(before) ?? {};
  if (!a || typeof a !== "object") return [];
  const on = (s: any) => s?.autoAccept === true || s?.tools?.autoAccept === true;
  if (!on(a) || on(b)) return [];
  return [finding(file, "agent-auto-approve", "warn", "Gemini CLI will run tool calls without asking", "Remove autoAccept from the shared settings.", lineOf(after, "autoAccept"))];
}

const DEVCONTAINER_HOOKS = ["initializeCommand", "onCreateCommand", "updateContentCommand", "postCreateCommand", "postStartCommand", "postAttachCommand"];

function devcontainer(file: string, before: string | undefined, after: string): Finding[] {
  const a = json(after);
  const b = json(before) ?? {};
  if (!a || typeof a !== "object") return [];
  const out: Finding[] = [];
  const flat = (v: unknown): string => (typeof v === "string" ? v : Array.isArray(v) ? v.join(" ") : v && typeof v === "object" ? Object.values(v).map(flat).join(" ; ") : "");
  for (const k of DEVCONTAINER_HOOKS) {
    const cmd = flat(a[k]);
    if (!cmd || cmd === flat(b[k]) || !DOWNLOAD_AND_RUN.test(cmd)) continue;
    out.push(finding(file, "devcontainer-download", "block", `Dev container ${k} downloads a script and runs it: ${short(cmd)}`, "Commit the script, or install the tool from a package with a pinned version.", lineOf(after, k)));
  }
  return out;
}

export const isAgentConfig = (f: string) => [CLAUDE_SETTINGS, CODEX_CONFIG, VSCODE_SETTINGS, GEMINI_SETTINGS, DEVCONTAINER].some((r) => r.test(f));

export function scanAgentConfig(file: string, before: string | undefined, after: string | undefined): Finding[] {
  if (after === undefined) return [];
  if (CLAUDE_SETTINGS.test(file)) return claude(file, before, after);
  if (CODEX_CONFIG.test(file)) return codex(file, before, after);
  if (VSCODE_SETTINGS.test(file)) return vscode(file, before, after);
  if (GEMINI_SETTINGS.test(file)) return gemini(file, before, after);
  if (DEVCONTAINER.test(file)) return devcontainer(file, before, after);
  return [];
}
