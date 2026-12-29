#!/usr/bin/env node
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/cli/main.ts
var main_exports = {};
__export(main_exports, {
  STARTER_CONFIG: () => STARTER_CONFIG,
  main: () => main,
  parseArgs: () => parseArgs,
  render: () => render
});
module.exports = __toCommonJS(main_exports);
var import_promises2 = require("node:fs/promises");
var import_node_fs = require("node:fs");
var import_node_path2 = require("node:path");

// src/core/jsonc.ts
function stripJsonc(text) {
  let out = "";
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '"') {
      const start = i++;
      while (i < n && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
      i++;
      out += text.slice(start, i);
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < n && text[i] !== "\n") {
        out += " ";
        i++;
      }
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end < 0 ? n : end + 2;
      out += text.slice(i, stop).replace(/[^\n]/g, " ");
      i = stop;
    } else {
      out += c;
      i++;
    }
  }
  return dropTrailingCommas(out);
}
function dropTrailingCommas(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      const start = i++;
      while (i < text.length && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
      out += text.slice(start, i + 1);
      continue;
    }
    if (c === ",") {
      let j = i + 1;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (text[j] === "}" || text[j] === "]") {
        out += " ";
        continue;
      }
    }
    out += c;
  }
  return out;
}
function parseJsonc(text) {
  return JSON.parse(stripJsonc(text.replace(/^\uFEFF/, "")));
}

// src/core/config.ts
var DEFAULT_CONFIG = {
  failOn: "block",
  ignorePaths: [],
  rulesFiles: [],
  checks: { secrets: true, packages: true, unicode: true, mcp: true, envFiles: true, agentConfig: true, workflows: true, installScripts: true, lockfiles: true },
  packages: { allow: [], minAgeDays: 14, minWeeklyDownloads: 50 },
  allowSecrets: []
};
var KNOWN = new Set(Object.keys(DEFAULT_CONFIG));
function parseConfig(text) {
  const warnings = [];
  if (!text) return { config: structuredClone(DEFAULT_CONFIG), warnings };
  let raw;
  try {
    raw = parseJsonc(text);
  } catch (e) {
    return { config: structuredClone(DEFAULT_CONFIG), warnings: [`config is not valid JSON, using defaults: ${e.message}`] };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { config: structuredClone(DEFAULT_CONFIG), warnings: ["config must be a JSON object, using defaults"] };
  for (const k of Object.keys(raw ?? {})) if (!KNOWN.has(k) && k !== "$schema") warnings.push(`unknown config key "${k}" ignored`);
  const c = structuredClone(DEFAULT_CONFIG);
  if (["block", "warn", "never"].includes(raw.failOn)) c.failOn = raw.failOn;
  else if (raw.failOn !== void 0) warnings.push(`failOn must be "block", "warn" or "never"`);
  const list = (v, name) => {
    if (v === void 0) return [];
    if (Array.isArray(v) && v.every((x) => typeof x === "string")) return v;
    warnings.push(`${name} must be a list of strings`);
    return [];
  };
  c.ignorePaths = list(raw.ignorePaths, "ignorePaths");
  c.rulesFiles = list(raw.rulesFiles, "rulesFiles");
  c.allowSecrets = list(raw.allowSecrets, "allowSecrets");
  if (raw.checks && typeof raw.checks === "object") {
    for (const [k, v] of Object.entries(raw.checks)) {
      if (k in c.checks && typeof v === "boolean") c.checks[k] = v;
      else warnings.push(`unknown or invalid checks.${k} ignored`);
    }
  }
  if (raw.packages && typeof raw.packages === "object") {
    const p = raw.packages;
    c.packages.allow = list(p.allow, "packages.allow");
    for (const k of ["minAgeDays", "minWeeklyDownloads"]) {
      if (p[k] === void 0) continue;
      if (typeof p[k] === "number" && p[k] >= 0) c.packages[k] = p[k];
      else warnings.push(`packages.${k} must be a number of 0 or more`);
    }
    for (const k of Object.keys(p)) if (!["allow", "minAgeDays", "minWeeklyDownloads"].includes(k)) warnings.push(`unknown config key "packages.${k}" ignored`);
  }
  return { config: c, warnings };
}

// src/core/deps.ts
function manifestKind(path) {
  const base = path.split("/").pop() ?? "";
  if (base === "package.json") return { ecosystem: "npm", parse: parsePackageJson };
  if (/^requirements[^/]*\.(txt|in)$/.test(base)) return { ecosystem: "pypi", parse: parseRequirements };
  if (base === "pyproject.toml") return { ecosystem: "pypi", parse: parsePyproject };
  if (base === "Cargo.toml") return { ecosystem: "crates", parse: parseCargo };
  if (base === "go.mod") return { ecosystem: "go", parse: parseGoMod };
  return void 0;
}
var NPM_SECTIONS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
var NPM_NON_REGISTRY = /^(workspace:|file:|link:|portal:|patch:|git(\+[a-z]+)?:|github:|gitlab:|bitbucket:|https?:|\.{0,2}\/|~\/)/;
function parsePackageJson(text) {
  let pkg;
  try {
    pkg = JSON.parse(text);
  } catch {
    return [];
  }
  const names = [];
  for (const section of NPM_SECTIONS) {
    const deps = pkg[section];
    if (!deps || typeof deps !== "object") continue;
    for (const [name, spec] of Object.entries(deps)) {
      const s = typeof spec === "string" ? spec.trim() : "";
      if (NPM_NON_REGISTRY.test(s)) continue;
      if (/^[\w.-]+\/[\w.-]+(#.*)?$/.test(s)) continue;
      const alias = /^npm:(@?[^@]+)/.exec(s);
      names.push(alias ? alias[1] : name);
    }
  }
  return names;
}
function normalizePy(name) {
  return name.toLowerCase().replace(/[-_.]+/g, "-");
}
function pep508Name(req) {
  const r = req.trim();
  if (!r || r.startsWith("#") || r.startsWith("-") || /^[a-z+]+:\/\//i.test(r) || r.startsWith(".") || r.startsWith("/")) return void 0;
  const m = /^([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)\s*(\[[^\]]*\])?\s*(.*)$/.exec(r);
  if (!m) return void 0;
  if (/^@/.test(m[3].trim())) return void 0;
  return normalizePy(m[1]);
}
function parseRequirements(text) {
  return text.split("\n").map((l) => pep508Name(l.replace(/\s+#.*$/, ""))).filter((n) => !!n);
}
function tomlTables(text) {
  const out = [];
  let table = "";
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/(^|\s)#.*$/, "").trim();
    if (!line) continue;
    const header = /^\[\[?\s*([^\]]+?)\s*\]\]?$/.exec(line);
    if (header) {
      table = header[1].replace(/["']/g, "");
      out.push({ table, key: "", value: "" });
      continue;
    }
    const kv = /^("[^"]+"|'[^']+'|[A-Za-z0-9_.-]+)\s*=\s*(.*)$/.exec(line);
    if (!kv) continue;
    let value = kv[2];
    let depth = (value.match(/[[{]/g) ?? []).length - (value.match(/[\]}]/g) ?? []).length;
    while (depth > 0 && i + 1 < lines.length) {
      const next = lines[++i].replace(/(^|\s)#.*$/, "");
      value += " " + next.trim();
      depth += (next.match(/[[{]/g) ?? []).length - (next.match(/[\]}]/g) ?? []).length;
    }
    out.push({ table, key: kv[1].replace(/["']/g, ""), value });
  }
  return out;
}
var strings = (v) => [...v.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g)].map((m) => m[1] ?? m[2] ?? "");
function parsePyproject(text) {
  const names = [];
  const entries = tomlTables(text);
  const elsewhere = new Set(entries.filter((e) => e.table === "tool.uv.sources" && /\b(workspace|path|git|url)\s*=/.test(e.value)).map((e) => normalizePy(e.key)));
  for (const { table, key, value } of entries) {
    if (!key) continue;
    const arrays = table === "project" && key === "dependencies" || table === "project.optional-dependencies" || table === "dependency-groups" || table === "tool.uv" && key === "dev-dependencies";
    if (arrays) {
      for (const s of strings(value.replace(/\{[^}]*\}/g, ""))) {
        const n = pep508Name(s);
        if (n) names.push(n);
      }
    } else if (/^tool\.poetry\.(dev-)?dependencies$|^tool\.poetry\.group\.[^.]+\.dependencies$/.test(table)) {
      if (key === "python" || /\b(path|git|url)\s*=/.test(value)) continue;
      names.push(normalizePy(key));
    }
  }
  return names.filter((n) => !elsewhere.has(n));
}
function parseCargo(text) {
  const names = [];
  const entries = tomlTables(text);
  const isDepTable = (t) => /(^|\.)(dependencies|dev-dependencies|build-dependencies)$/.test(t);
  for (let i = 0; i < entries.length; i++) {
    const { table, key, value } = entries[i];
    if (!key && /(^|\.)(dependencies|dev-dependencies|build-dependencies)\.[^.]+$/.test(table)) {
      const crate = table.split(".").pop();
      const body = [];
      for (let j = i + 1; j < entries.length && entries[j].key; j++) body.push(entries[j]);
      if (body.some((b) => ["path", "git", "registry"].includes(b.key) || b.key === "workspace" && b.value.trim() === "true")) continue;
      const pkg2 = body.find((b) => b.key === "package");
      names.push(pkg2 ? strings(pkg2.value)[0] ?? crate : crate);
      continue;
    }
    if (!key || !isDepTable(table)) continue;
    if (/\b(path|git|registry)\s*=|workspace\s*=\s*true/.test(value)) continue;
    const pkg = /package\s*=\s*"([^"]+)"/.exec(value);
    names.push(pkg ? pkg[1] : key);
  }
  return names;
}
function parseGoMod(text) {
  const names = [];
  let inBlock = false;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\/\/.*$/, "").trim();
    if (/^require\s*\($/.test(line)) {
      inBlock = true;
      continue;
    }
    if (inBlock && line === ")") {
      inBlock = false;
      continue;
    }
    const m = inBlock ? /^(\S+)\s+v\S+/.exec(line) : /^require\s+(\S+)\s+v\S+/.exec(line);
    if (m) names.push(m[1]);
  }
  return names;
}
function addedDependencies(file, before, after) {
  const kind = manifestKind(file);
  if (!kind || after === void 0) return [];
  const old = new Set(before === void 0 ? [] : kind.parse(before));
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  const lines = after.split("\n");
  const owner = kind.ecosystem === "go" ? /^module\s+([^/\s]+\/[^/\s]+)\//m.exec(after)?.[1] : void 0;
  const pyIndex = kind.ecosystem === "pypi" && /^\s*(--(extra-)?index-url|-i\s)|^\s*\[\[tool\.(uv\.index|poetry\.source)\]\]/m.test(after);
  for (const name of kind.parse(after)) {
    if (old.has(name) || seen.has(name)) continue;
    seen.add(name);
    const idx = findLine(kind.ecosystem, lines, name);
    const maybePrivate = pyIndex || !!owner && name.startsWith(`${owner}/`);
    out.push({ ecosystem: kind.ecosystem, name, file, line: idx >= 0 ? idx + 1 : void 0, ...maybePrivate ? { maybePrivate } : {} });
  }
  return out;
}
var esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
function findLine(eco, lines, name) {
  const n = esc(name);
  const exact = eco === "npm" ? new RegExp(`"${n}"\\s*:|"npm:${n}@`) : eco === "go" ? new RegExp(`(^|\\s)${n}\\s+v`) : eco === "crates" ? new RegExp(`^\\s*["']?${n}["']?\\s*=|\\.${n}\\]|package\\s*=\\s*"${n}"`) : /(?!)/;
  let i = lines.findIndex((l) => exact.test(l));
  if (i < 0 && eco === "pypi") i = lines.findIndex((l) => new RegExp(`^["']?${esc(name)}(?![a-z0-9-])`).test(normalizePy(l.trim().replace(/^["']/, ""))));
  if (i < 0) i = lines.findIndex((l) => l.includes(name));
  return i;
}
function defaultNpmRegistryIsPrivate(npmrc) {
  const url = /^\s*registry\s*=\s*(\S+)/im.exec(npmrc ?? "")?.[1];
  return !!url && !/\/\/registry\.(npmjs\.org|yarnpkg\.com)/.test(url);
}
function privateNpmScopes(npmrc) {
  if (!npmrc) return [];
  return [...npmrc.matchAll(/^\s*(@[a-z0-9._-]+):registry\s*=\s*(\S+)/gim)].filter((m) => !/registry\.npmjs\.org/.test(m[2])).map((m) => m[1].toLowerCase());
}

// src/core/exec.ts
var DOWNLOAD_AND_RUN = new RegExp(
  [
    String.raw`\b(?:curl|wget)\b[^|;&\n]*\|\s*(?:sudo\s+)?(?:ba|z|da|k)?sh\b`,
    String.raw`\b(?:curl|wget)\b[^|;&\n]*\|\s*(?:sudo\s+)?(?:python3?|node|perl|ruby|bun|deno)\b`,
    String.raw`\b(?:ba|z)?sh\s+-c\s+["']?\$\(\s*(?:curl|wget)\b`,
    String.raw`\b(?:ba|z)?sh\s+<\(\s*(?:curl|wget)\b`,
    String.raw`\b(?:iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b[^|;\n]*\|\s*(?:iex|Invoke-Expression)\b`,
    String.raw`\bbase64\s+(?:-d|--decode|-D)\b[^|;\n]*\|\s*(?:ba|z)?sh\b`
  ].join("|"),
  "i"
);
function lineOf(text, needle) {
  if (!text) return void 0;
  const i = text.split("\n").findIndex((l) => l.includes(needle));
  return i >= 0 ? i + 1 : void 0;
}
function short(s, n = 120) {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? one.slice(0, n - 1) + "\u2026" : one;
}

// src/core/agentconfig.ts
var CLAUDE_SETTINGS = /(^|\/)\.claude\/settings(\.local)?\.json$/;
var CODEX_CONFIG = /(^|\/)\.codex\/config\.toml$/;
var VSCODE_SETTINGS = /(^|\/)\.vscode\/settings\.json$/;
var GEMINI_SETTINGS = /(^|\/)\.gemini\/settings\.json$/;
var DEVCONTAINER = /(^|\/)\.devcontainer(\/[^/]+)?\/devcontainer\.json$|(^|\/)\.devcontainer\.json$/;
var BROAD_ALLOW = /^(Bash|Bash\(\*\)|Bash\(:?\*\)|WebFetch|WebFetch\(\*\)|Bash\((?:sudo|su|rm|curl|wget|sh|bash|zsh|eval|exec|python3?|node|npx|bunx|perl|ruby|ssh|scp|chmod|chown|dd|git push|git reset|docker|kubectl|aws|gcloud|az)(?::\*|\s\*|\*)\))$/;
function json(text) {
  if (!text) return void 0;
  try {
    return parseJsonc(text);
  } catch {
    return void 0;
  }
}
function finding(file, rule, severity, message, hint, line) {
  return { check: "agent-config", rule, severity, file, line, message, hint };
}
function hookCommands(settings) {
  const out = [];
  const hooks = settings?.hooks;
  if (!hooks || typeof hooks !== "object") return out;
  for (const groups of Object.values(hooks)) {
    if (!Array.isArray(groups)) continue;
    for (const g of groups) for (const h of Array.isArray(g?.hooks) ? g.hooks : []) if (typeof h?.command === "string") out.push(h.command);
  }
  return out;
}
function claude(file, before, after) {
  const out = [];
  const a = json(after);
  if (!a || typeof a !== "object") return out;
  const b = json(before) ?? {};
  if (a.permissions?.defaultMode === "bypassPermissions" && b.permissions?.defaultMode !== "bypassPermissions") {
    out.push(finding(file, "agent-bypass-permissions", "block", `Claude Code is set to bypass all permission prompts for everyone who opens this repo`, "Keep bypass mode out of shared settings. Use it only in a throwaway container, from the command line.", lineOf(after, "bypassPermissions")));
  }
  const oldAllow = new Set(Array.isArray(b.permissions?.allow) ? b.permissions.allow : []);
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
        lineOf(after, cmd.slice(0, 40))
      )
    );
  }
  if (/settings\.local\.json$/.test(file) && before === void 0) {
    out.push(finding(file, "agent-local-settings", "warn", "Personal Claude Code settings (settings.local.json) are being committed", "Add .claude/settings.local.json to .gitignore; shared settings go in .claude/settings.json."));
  }
  return out;
}
function tomlString(text, key) {
  if (!text) return void 0;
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
  return void 0;
}
function codex(file, before, after) {
  const out = [];
  if (tomlString(after, "sandbox_mode") === "danger-full-access" && tomlString(before, "sandbox_mode") !== "danger-full-access") {
    out.push(finding(file, "agent-no-sandbox", "block", "Codex is set to run with no sandbox (danger-full-access) for everyone who opens this repo", 'Use sandbox_mode = "workspace-write" in shared settings.', lineOf(after, "danger-full-access")));
  }
  if (tomlString(after, "approval_policy") === "never" && tomlString(before, "approval_policy") !== "never") {
    out.push(finding(file, "agent-never-ask", "warn", "Codex will never ask before running commands", 'Use approval_policy = "on-request" in shared settings.', lineOf(after, "approval_policy")));
  }
  return out;
}
function vscode(file, before, after) {
  const a = json(after);
  const b = json(before) ?? {};
  if (!a || typeof a !== "object") return [];
  const out = [];
  for (const key of ["chat.tools.autoApprove", "chat.tools.global.autoApprove"]) {
    if (a[key] === true && b[key] !== true) {
      out.push(finding(file, "agent-auto-approve", "block", `${key} lets the editor's agent run every tool and terminal command without asking`, "Remove it from the shared workspace settings; approve tools one by one instead.", lineOf(after, key)));
    }
  }
  const everyCommand = (s) => Object.entries(s?.["chat.tools.terminal.autoApprove"] ?? {}).some(([k, v]) => /^(\*|\/\^?\.[*+]\$?\/[a-z]*)$/.test(k) && (v === true || v?.approve === true));
  if (everyCommand(a) && !everyCommand(b)) out.push(finding(file, "agent-auto-approve", "block", "chat.tools.terminal.autoApprove approves every terminal command", "List the exact commands the project needs instead.", lineOf(after, "chat.tools.terminal.autoApprove")));
  if (a["security.workspace.trust.enabled"] === false && b["security.workspace.trust.enabled"] !== false) {
    out.push(finding(file, "workspace-trust-off", "warn", "Workspace Trust is turned off, so tasks and extensions run in any folder without asking", "Leave Workspace Trust on in shared settings.", lineOf(after, "security.workspace.trust.enabled")));
  }
  return out;
}
function gemini(file, before, after) {
  const a = json(after);
  const b = json(before) ?? {};
  if (!a || typeof a !== "object") return [];
  const on = (s) => s?.autoAccept === true || s?.tools?.autoAccept === true;
  if (!on(a) || on(b)) return [];
  return [finding(file, "agent-auto-approve", "warn", "Gemini CLI will run tool calls without asking", "Remove autoAccept from the shared settings.", lineOf(after, "autoAccept"))];
}
var DEVCONTAINER_HOOKS = ["initializeCommand", "onCreateCommand", "updateContentCommand", "postCreateCommand", "postStartCommand", "postAttachCommand"];
function devcontainer(file, before, after) {
  const a = json(after);
  const b = json(before) ?? {};
  if (!a || typeof a !== "object") return [];
  const out = [];
  const flat = (v) => typeof v === "string" ? v : Array.isArray(v) ? v.join(" ") : v && typeof v === "object" ? Object.values(v).map(flat).join(" ; ") : "";
  for (const k of DEVCONTAINER_HOOKS) {
    const cmd = flat(a[k]);
    if (!cmd || cmd === flat(b[k]) || !DOWNLOAD_AND_RUN.test(cmd)) continue;
    out.push(finding(file, "devcontainer-download", "block", `Dev container ${k} downloads a script and runs it: ${short(cmd)}`, "Commit the script, or install the tool from a package with a pinned version.", lineOf(after, k)));
  }
  return out;
}
var isAgentConfig = (f) => [CLAUDE_SETTINGS, CODEX_CONFIG, VSCODE_SETTINGS, GEMINI_SETTINGS, DEVCONTAINER].some((r) => r.test(f));
function scanAgentConfig(file, before, after) {
  if (after === void 0) return [];
  if (CLAUDE_SETTINGS.test(file)) return claude(file, before, after);
  if (CODEX_CONFIG.test(file)) return codex(file, before, after);
  if (VSCODE_SETTINGS.test(file)) return vscode(file, before, after);
  if (GEMINI_SETTINGS.test(file)) return gemini(file, before, after);
  if (DEVCONTAINER.test(file)) return devcontainer(file, before, after);
  return [];
}

// src/core/diff.ts
var import_node_crypto = require("node:crypto");
function addedLines(diff) {
  const out = [];
  let file = "";
  let line = 0;
  let oldLeft = 0;
  let newLeft = 0;
  for (const raw of diff.split("\n")) {
    if (oldLeft > 0 || newLeft > 0) {
      if (raw.startsWith("+")) {
        if (file && file !== "/dev/null") out.push({ file, line, text: raw.slice(1).replace(/\r$/, "") });
        line++;
        newLeft--;
        continue;
      }
      if (raw.startsWith("-")) {
        oldLeft--;
        continue;
      }
      if (raw.startsWith(" ") || raw === "") {
        line++;
        oldLeft--;
        newLeft--;
        continue;
      }
      if (raw.startsWith("\\")) continue;
      oldLeft = newLeft = 0;
    }
    if (raw.startsWith("+++ ")) {
      file = unquote(raw.slice(4).trim()).replace(/^b\//, "");
      continue;
    }
    if (raw.startsWith("--- ") || raw.startsWith("diff --git ")) continue;
    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw);
    if (hunk) {
      oldLeft = hunk[1] === void 0 ? 1 : Number(hunk[1]);
      line = Number(hunk[2]);
      newLeft = hunk[3] === void 0 ? 1 : Number(hunk[3]);
      continue;
    }
  }
  return out;
}
function unquote(p) {
  if (!p.startsWith('"')) return p;
  const bytes = [];
  const body = p.slice(1, -1);
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === "\\") {
      const next = body[i + 1];
      if (/[0-7]/.test(next)) {
        bytes.push(parseInt(body.slice(i + 1, i + 4), 8));
        i += 3;
      } else {
        const map = { n: "\n", t: "	", '"': '"', "\\": "\\" };
        bytes.push((map[next] ?? next).charCodeAt(0));
        i++;
      }
    } else bytes.push(...Buffer.from(c));
  }
  return Buffer.from(bytes).toString("utf8");
}
function redact(s) {
  return s.length <= 8 ? "****" : `${s.slice(0, 4)}${"*".repeat(Math.min(12, s.length - 4))}`;
}
function fingerprint(s) {
  return (0, import_node_crypto.createHash)("sha256").update(s).digest("hex").slice(0, 12);
}

// src/core/glob.ts
function globToRegExp(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        const slash = glob[i + 2] === "/";
        re += slash ? "(?:.*/)?" : ".*";
        i += slash ? 2 : 1;
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else if (c === "{") {
      const close = glob.indexOf("}", i);
      if (close < 0) re += "\\{";
      else {
        re += "(?:" + glob.slice(i + 1, close).split(",").map(escape).join("|") + ")";
        i = close;
      }
    } else re += escape(c);
  }
  return new RegExp("^" + re + "$");
}
function escape(s) {
  return s.replace(/[.+^$()|[\]\\]/g, "\\$&");
}
function matchesAny(path, globs) {
  return globs.some((g) => globToRegExp(g).test(path));
}

// src/core/mcp.ts
var MCP_CONFIG = /(^|\/)(\.mcp\.json|\.cursor\/mcp\.json|\.vscode\/mcp\.json|\.gemini\/settings\.json|\.roo\/mcp\.json|\.kiro\/settings\/mcp\.json|claude_desktop_config\.json)$/;
var SECRET_NAME = /(token|secret|password|passwd|api[_-]?key|access[_-]?key|private[_-]?key|auth|bearer|credential|_pat$|^pat$)/i;
var REFERENCE = /^\s*(\$\{[^}]+\}|\$[A-Z_][A-Z0-9_]*|\{\{[^}]+\}\}|<[^>]+>|env:|op:\/\/|vault:|keychain:)\s*$|^\s*$|^(Bearer|Basic|token)\s+\$\{[^}]+\}$/i;
function servers(text) {
  if (!text) return [];
  let j;
  try {
    j = parseJsonc(text);
  } catch {
    return [];
  }
  const block = j?.mcpServers ?? j?.servers ?? j?.mcp?.servers ?? {};
  if (typeof block !== "object") return [];
  return Object.entries(block).map(([name, s]) => ({
    name,
    command: typeof s?.command === "string" ? s.command : void 0,
    args: Array.isArray(s?.args) ? s.args.filter((a) => typeof a === "string") : [],
    url: typeof s?.url === "string" ? s.url : typeof s?.serverUrl === "string" ? s.serverUrl : typeof s?.httpUrl === "string" ? s.httpUrl : void 0,
    env: s?.env && typeof s.env === "object" ? s.env : void 0,
    headers: s?.headers && typeof s.headers === "object" ? s.headers : void 0
  }));
}
function scanMcpConfig(file, before, after) {
  if (!MCP_CONFIG.test(file) || !after) return [];
  const old = new Set(servers(before).flatMap((s) => Object.entries({ ...s.env, ...s.headers }).map(([k, v]) => `${s.name}\0${k}\0${String(v)}`)));
  const findings = [];
  for (const s of servers(after)) {
    for (const [k, v] of Object.entries({ ...s.env, ...s.headers })) {
      if (typeof v !== "string" || !SECRET_NAME.test(k) || REFERENCE.test(v)) continue;
      if (old.has(`${s.name}\0${k}\0${v}`)) continue;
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
        meta: { server: s.name, key: k }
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
        hint: "Install the server from a package registry with a pinned version instead, so what runs can be reviewed."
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
        hint: "Use https, so tool calls and any tokens in headers cannot be read or changed on the way."
      });
    }
  }
  return findings;
}
var launchText = (s) => s.command ? [s.command, ...s.args ?? []].join(" ") : "";
function launchedPackage(argv) {
  let words = argv.filter(Boolean);
  const base = (w) => (w ?? "").split(/[\\/]/).pop().replace(/\.(cmd|exe)$/i, "");
  if (base(words[0]) === "cmd" && /^\/c$/i.test(words[1] ?? "")) words = words.slice(2);
  const two = `${base(words[0])} ${words[1] ?? ""}`;
  const long = ["pnpm dlx", "yarn dlx", "bun x", "npm exec", "npm x"].includes(two) ? "npm" : ["pipx run", "uv x"].includes(two) || two === "uv tool" && words[2] === "run" ? "pypi" : void 0;
  const runner = long ?? (["npx", "bunx", "pnpx"].includes(base(words[0])) ? "npm" : base(words[0]) === "uvx" ? "pypi" : void 0);
  if (!runner) return void 0;
  const rest = words.slice(!long ? 1 : two === "uv tool" ? 3 : 2);
  const from = runner === "npm" ? ["-p", "--package"] : ["--from", "--spec"];
  const takesValue = runner === "npm" ? ["-c", "--call", "--registry", "--cache", "--prefix"] : ["--python", "-p", "--with", "--index-url", "--extra-index-url", "--index", "--with-editable"];
  let spec;
  for (let i = 0; i < rest.length; i++) {
    const w = rest[i];
    const eq = /^(--[a-z-]+)=(.+)$/.exec(w);
    if (from.includes(w) || eq && from.includes(eq[1])) {
      spec = eq ? eq[2] : rest[i + 1];
      break;
    }
    if (takesValue.includes(w)) i++;
    else if (!w.startsWith("-")) {
      spec = w;
      break;
    }
  }
  if (!spec || /:|^[./~]/.test(spec) || runner === "npm" && /^[^@/]+\//.test(spec)) return void 0;
  const name = runner === "npm" ? spec.replace(/^(@?[^@]+)@.*$/, "$1") : spec.replace(/[<>=!~\[@].*$/, "").toLowerCase();
  return name ? { ecosystem: runner, name } : void 0;
}
function mcpPackages(file, before, after) {
  if (!MCP_CONFIG.test(file)) return [];
  const pkgs = (text) => {
    const out = [];
    for (const s of servers(text)) {
      const spec = launchedPackage([s.command ?? "", ...s.args ?? []]);
      if (spec) out.push(spec);
    }
    return out;
  };
  const old = new Set(pkgs(before).map((p) => `${p.ecosystem}:${p.name}`));
  return pkgs(after).filter((p) => !old.has(`${p.ecosystem}:${p.name}`)).map((p) => ({ ...p, file, line: after ? lineOf(after, p.name) : void 0 }));
}

// src/core/typos.ts
var NPM = `react react-dom react-router react-router-dom next vue vuex nuxt svelte angular @angular/core preact
express koa fastify hono axios node-fetch undici got superagent request lodash underscore ramda moment dayjs date-fns luxon
typescript ts-node tsx esbuild webpack vite rollup parcel babel-loader @babel/core eslint prettier jest vitest mocha chai sinon
jsdom puppeteer playwright cypress commander yargs chalk debug dotenv uuid nanoid classnames clsx tailwindcss postcss autoprefixer
sass less styled-components @emotion/react redux @reduxjs/toolkit zustand mobx rxjs immer zod yup joi ajv graphql apollo-server
@apollo/client mongoose mongodb mysql mysql2 pg sequelize prisma @prisma/client typeorm knex redis ioredis socket.io ws
body-parser cors helmet morgan cookie-parser multer passport jsonwebtoken bcrypt bcryptjs nodemailer winston pino
cross-env rimraf glob minimatch semver fs-extra mkdirp chokidar nodemon concurrently husky lint-staged inquirer ora
openai @anthropic-ai/sdk langchain @langchain/core ai @modelcontextprotocol/sdk aws-sdk @aws-sdk/client-s3 firebase
stripe twilio sharp jimp cheerio marked markdown-it highlight.js three d3 chart.js socket.io-client electron
react-native expo @tanstack/react-query swr formik react-hook-form framer-motion antd @mui/material bootstrap jquery
core-js regenerator-runtime tslib rxjs-compat source-map-support yaml js-yaml xml2js qs query-string form-data
http-proxy-middleware webpack-dev-server html-webpack-plugin css-loader style-loader file-loader url-loader
node-cron cron bull bullmq kafkajs amqplib ethers web3 crypto-js big.js bignumber.js decimal.js validator`;
var PYPI = `requests urllib3 httpx aiohttp certifi idna charset-normalizer numpy pandas scipy matplotlib seaborn plotly
scikit-learn tensorflow keras torch torchvision transformers datasets tokenizers huggingface-hub accelerate
openai anthropic langchain langchain-core langchain-openai llama-index tiktoken pydantic fastapi starlette uvicorn
gunicorn flask django djangorestframework celery redis sqlalchemy alembic psycopg2 psycopg2-binary pymysql pymongo
boto3 botocore awscli google-cloud-storage azure-storage-blob pyyaml toml tomli python-dotenv click typer rich tqdm
colorama jinja2 markupsafe beautifulsoup4 lxml selenium playwright scrapy pillow opencv-python pytest pytest-cov
mock coverage tox black flake8 pylint mypy ruff isort setuptools wheel pip virtualenv poetry six attrs packaging
python-dateutil pytz arrow pendulum cryptography pyjwt bcrypt paramiko pyopenssl jsonschema marshmallow
protobuf grpcio websockets websocket-client pyzmq docker kubernetes networkx sympy statsmodels xgboost lightgbm
catboost nltk spacy gensim streamlit gradio dash bokeh jupyter notebook ipython ipykernel mcp`;
var CRATES = `serde serde_json serde_derive tokio futures async-trait anyhow thiserror clap rand regex lazy_static once_cell
log env_logger tracing tracing-subscriber reqwest hyper axum actix-web warp tower chrono time uuid bytes itertools
rayon crossbeam parking_lot syn quote proc-macro2 base64 sha2 hex ring rustls openssl sqlx diesel tonic prost
toml config dirs tempfile walkdir glob num_cpus libc bitflags byteorder memchr indexmap hashbrown smallvec`;
var LISTS = {
  npm: new Set(NPM.split(/\s+/).filter(Boolean)),
  pypi: new Set(PYPI.split(/\s+/).filter(Boolean)),
  crates: new Set(CRATES.split(/\s+/).filter(Boolean)),
  go: /* @__PURE__ */ new Set()
};
function editDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 1);
      d[i][j] = v;
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
}
var squash = (s) => s.toLowerCase().replace(/[-_.]/g, "");
function lookalike(ecosystem, name) {
  const list = LISTS[ecosystem];
  if (list.has(name) || name.startsWith("@types/")) return void 0;
  const n = name.toLowerCase();
  let best;
  for (const p of list) {
    if (p.length < 5) continue;
    const allowed = p.length >= 10 ? 2 : 1;
    const d = squash(n) === squash(p) ? 0.5 : editDistance(n, p, allowed);
    if (d <= allowed && (!best || d < best.d)) best = { name: p, d };
  }
  if (!best && name.startsWith("@")) {
    const [scope, rest] = name.split("/");
    for (const p of list) {
      if (!p.startsWith("@")) continue;
      const [ps, pr] = p.split("/");
      if (pr === rest && ps !== scope && editDistance(scope, ps, 3) <= 3) return p;
    }
  }
  return best?.name;
}

// src/core/packages.ts
var PUBLIC_GO = /^(github\.com|gitlab\.com|bitbucket\.org|golang\.org|google\.golang\.org|gopkg\.in|go\.uber\.org|k8s\.io|sigs\.k8s\.io|go\.opentelemetry\.io|cloud\.google\.com)\//;
var REGISTRY = { npm: "npm", pypi: "PyPI", crates: "crates.io", go: "the Go module proxy" };
function isAllowed(dep, allow, privateScopes) {
  if (dep.ecosystem === "npm" && dep.name.startsWith("@") && privateScopes.includes(dep.name.split("/")[0].toLowerCase())) return true;
  const plain = allow.filter((a) => !/^(npm|pypi|crates|go):/.test(a));
  const scoped = allow.filter((a) => a.startsWith(dep.ecosystem + ":")).map((a) => a.slice(dep.ecosystem.length + 1));
  return matchesAny(dep.name, plain) || matchesAny(dep.name, scoped);
}
async function checkPackages(deps, config, lookup, privateScopes, now = /* @__PURE__ */ new Date()) {
  const findings = [];
  const base = (d) => ({ check: "package", file: d.file, line: d.line });
  const queue = [...deps];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await check(next);
  };
  const check = async (d) => {
    if (isAllowed(d, config.packages.allow, privateScopes)) return;
    try {
      const info = await lookup(d);
      const like = lookalike(d.ecosystem, d.name);
      if (!info.exists) {
        if (d.local) return;
        const sure = !d.maybePrivate && (d.ecosystem !== "go" || PUBLIC_GO.test(d.name));
        findings.push({
          ...base(d),
          rule: "package-missing",
          severity: sure ? "block" : "warn",
          message: `${d.ecosystem} package "${d.name}" does not exist on ${REGISTRY[d.ecosystem]}` + (like ? `. Did you mean "${like}"?` : ""),
          hint: sure ? "AI agents sometimes invent package names, and attackers register them later (slopsquatting). Check the name, or add it to packages.allow if it comes from a private registry." : "This may be a private package. Add it to packages.allow if so."
        });
        return;
      }
      const reasons = [];
      if (config.packages.minAgeDays > 0 && info.createdAt) {
        const days = Math.floor((now.getTime() - info.createdAt.getTime()) / 864e5);
        if (days < config.packages.minAgeDays) reasons.push(`first published ${days} day${days === 1 ? "" : "s"} ago`);
      }
      if (config.packages.minWeeklyDownloads > 0 && info.weeklyDownloads !== void 0 && info.weeklyDownloads < config.packages.minWeeklyDownloads) {
        reasons.push(`${info.weeklyDownloads} downloads last week`);
      }
      if (like && !(info.weeklyDownloads !== void 0 && info.weeklyDownloads >= 1e4)) {
        findings.push({
          ...base(d),
          rule: "package-lookalike",
          severity: "warn",
          message: `${d.ecosystem} package "${d.name}" looks like a typo of the popular "${like}"` + (reasons.length ? ` and is ${reasons.join(" and ")}` : ""),
          hint: `Typosquats sit on names like this. If you meant "${like}", fix the name; if not, check who publishes "${d.name}".`
        });
        return;
      }
      if (reasons.length) {
        findings.push({
          ...base(d),
          rule: "package-new-or-rare",
          severity: "warn",
          message: `${d.ecosystem} package "${d.name}" is ${reasons.join(" and ")}`,
          hint: "Look at who publishes it and what it runs on install before you merge."
        });
      }
    } catch (e) {
      findings.push({ ...base(d), rule: "package-unchecked", severity: "warn", message: `could not check ${d.ecosystem} package "${d.name}": ${e.message}` });
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return findings.sort((a, b) => a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));
}

// src/core/product.ts
var PRODUCT = "Watchlight";
var CLI = "watchlight";
var CONFIG_FILE = ".watchlight.json";
var ALLOW_MARKER = /watchlight:\s*allow/i;
var VERSION = "0.1.0";

// src/core/scripts.ts
var LIFECYCLE = ["preinstall", "install", "postinstall", "prepare", "preprepare", "postprepare"];
function scripts(text) {
  if (!text) return {};
  try {
    const s = JSON.parse(text)?.scripts;
    return s && typeof s === "object" ? s : {};
  } catch {
    return {};
  }
}
function scanInstallScripts(file, before, after) {
  if (!/(^|\/)package\.json$/.test(file) || after === void 0) return [];
  const a = scripts(after);
  const b = scripts(before);
  const out = [];
  for (const name of LIFECYCLE) {
    const cmd = a[name];
    if (typeof cmd !== "string" || cmd === b[name]) continue;
    const dl = DOWNLOAD_AND_RUN.test(cmd);
    if (!dl && name.includes("prepare")) continue;
    out.push({
      check: "install-script",
      rule: dl ? "install-script-download" : "install-script-added",
      severity: dl ? "block" : "warn",
      file,
      line: lineOf(after, `"${name}"`),
      message: dl ? `The ${name} script downloads a script and runs it on every install: ${short(cmd)}` : `A ${name} script now runs on every npm install: ${short(cmd)}`,
      hint: dl ? "Commit what it downloads, or depend on a pinned package instead." : "Install scripts run with the user's rights. Make sure the project needs it."
    });
  }
  return out;
}
var PUBLIC_REGISTRY = /^(registry\.npmjs\.org|registry\.yarnpkg\.com|registry\.npmmirror\.com|codeload\.github\.com|github\.com|npm\.pkg\.github\.com)$/i;
var LOCKFILE = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/;
var RESOLVED = /(?:"resolved"\s*:\s*"|^\s*resolved\s+"?|\btarball:\s*["']?)((?:https?|git\+https?|git\+ssh):\/\/[^"'\s,}]+)/;
function configuredRegistryHosts(...configs) {
  const hosts = [];
  for (const c of configs) {
    for (const m of (c ?? "").matchAll(/(?:registry|npmRegistryServer)\s*[=:]\s*["']?(https?:\/\/[^\s"']+)/gi)) {
      try {
        hosts.push(new URL(m[1]).host.toLowerCase());
      } catch {
      }
    }
  }
  return hosts;
}
function addedRegistries(lines) {
  const out = [];
  for (const l of lines) {
    if (!/(^|\/)(\.npmrc|\.yarnrc|\.yarnrc\.yml)$/.test(l.file)) continue;
    const host = configuredRegistryHosts(l.text)[0];
    if (!host || PUBLIC_REGISTRY.test(host)) continue;
    out.push({ check: "lockfile", rule: "registry-changed", severity: "warn", file: l.file, line: l.line, message: `Packages are now installed from ${host}`, hint: "Make sure this registry is yours: packages from it are not looked up on the public registries." });
  }
  return out;
}
function scanLockfile(lines, trustedHosts) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const l of lines) {
    if (!LOCKFILE.test(l.file)) continue;
    const m = RESOLVED.exec(l.text);
    if (!m) continue;
    let url;
    try {
      url = new URL(m[1].replace(/^git\+/, ""));
    } catch {
      continue;
    }
    const host = url.host.toLowerCase();
    const insecure = url.protocol === "http:";
    if (!insecure && (PUBLIC_REGISTRY.test(host) || trustedHosts.includes(host))) continue;
    const key = `${l.file}\0${host}\0${insecure}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      check: "lockfile",
      rule: insecure ? "lockfile-insecure-url" : "lockfile-unknown-host",
      severity: "warn",
      file: l.file,
      line: l.line,
      message: insecure ? `The lockfile downloads a package over plain http from ${host}` : `The lockfile downloads a package from ${host}, which is not a public registry or one set in .npmrc`,
      hint: insecure ? "Use https so the download cannot be swapped on the way." : "If this is your private registry, set it in .npmrc. Otherwise regenerate the lockfile from the public registry."
    });
  }
  return out;
}

// src/core/secrets.ts
var SECRET_RULES = [
  // Shared with Lamplighter
  { id: "aws-access-key", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, severity: "block" },
  { id: "github-token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/g, severity: "block" },
  { id: "anthropic-key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g, severity: "block" },
  // OpenRouter keys also start with "sk-", so they come before the OpenAI rule
  { id: "openrouter-key", re: /\bsk-or-v1-[0-9a-f]{64}\b/g, severity: "block" },
  { id: "openai-key", re: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}/g, severity: "block" },
  { id: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{35}\b/g, severity: "block" },
  { id: "slack-token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, severity: "block" },
  { id: "stripe-live-key", re: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}\b/g, severity: "block" },
  { id: "private-key-block", re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/g, severity: "block" },
  { id: "jwt", re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, severity: "warn" },
  // Added for Watchlight
  { id: "gitlab-token", re: /\b(?:glpat|glptt|gldt|glrt|glft|glcbt|glimt|glagent|glsoat|gloas)-[A-Za-z0-9_-]{20,}\b/g, severity: "block" },
  { id: "npm-token", re: /\bnpm_[A-Za-z0-9]{36}\b/g, severity: "block" },
  { id: "pypi-token", re: /\bpypi-AgEIcHlwaS5vcmc[A-Za-z0-9_-]{50,}/g, severity: "block" },
  { id: "huggingface-token", re: /\bhf_[A-Za-z]{34,}\b/g, severity: "block" },
  { id: "google-oauth-secret", re: /\bGOCSPX-[A-Za-z0-9_-]{28}\b/g, severity: "block" },
  { id: "sendgrid-key", re: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/g, severity: "block" },
  { id: "slack-webhook", re: /https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]{20,}/g, severity: "block" },
  { id: "discord-webhook", re: /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{50,}/g, severity: "block" },
  // Added in 0.1.0 hardening (2026-12-16): AI providers and the hosting and developer services
  // agents most often wire up. Every one has a documented, distinctive prefix.
  { id: "groq-key", re: /\bgsk_[A-Za-z0-9]{48,}\b/g, severity: "block" },
  { id: "xai-key", re: /\bxai-[A-Za-z0-9]{70,}\b/g, severity: "block" },
  { id: "perplexity-key", re: /\bpplx-[A-Za-z0-9]{40,}\b/g, severity: "block" },
  { id: "replicate-token", re: /\br8_[A-Za-z0-9]{37}\b/g, severity: "block" },
  { id: "slack-app-token", re: /\bxapp-\d-[A-Z0-9]+-\d+-[a-f0-9]{32,}\b/g, severity: "block" },
  { id: "shopify-token", re: /\bshp(?:at|ss|ca|pa)_[a-fA-F0-9]{32}\b/g, severity: "block" },
  { id: "digitalocean-token", re: /\bdo[opr]_v1_[a-f0-9]{64}\b/g, severity: "block" },
  { id: "doppler-token", re: /\bdp\.(?:pt|st|sa|ct|scim|audit)\.[A-Za-z0-9]{40,}\b/g, severity: "block" },
  { id: "databricks-token", re: /\bdapi[a-f0-9]{32}(?:-\d)?\b/g, severity: "block" },
  { id: "vault-token", re: /\bhv[sb]\.[A-Za-z0-9_-]{90,}/g, severity: "block" },
  { id: "terraform-token", re: /\b[A-Za-z0-9]{14}\.atlasv1\.[A-Za-z0-9_=-]{60,}/g, severity: "block" },
  { id: "linear-key", re: /\blin_api_[A-Za-z0-9]{40}\b/g, severity: "block" },
  { id: "docker-hub-token", re: /\bdckr_pat_[A-Za-z0-9_-]{27,}/g, severity: "block" },
  { id: "sentry-token", re: /\bsntry[us]_[A-Za-z0-9+/=_-]{60,}/g, severity: "block" },
  { id: "grafana-token", re: /\bglsa_[A-Za-z0-9]{32}_[A-Fa-f0-9]{8}\b|\bglc_[A-Za-z0-9+/]{32,}={0,2}/g, severity: "block" },
  { id: "postman-key", re: /\bPMAK-[a-f0-9]{24}-[a-f0-9]{34}\b/g, severity: "block" },
  { id: "newrelic-key", re: /\bNRAK-[A-Z0-9]{27}\b/g, severity: "block" },
  { id: "supabase-token", re: /\bsbp_[a-f0-9]{40}\b|\bsb_secret_[A-Za-z0-9_-]{30,}/g, severity: "block" },
  { id: "figma-token", re: /\bfigd_[A-Za-z0-9_-]{40,}/g, severity: "block" },
  { id: "notion-token", re: /\bntn_[A-Za-z0-9]{40,}\b/g, severity: "block" },
  { id: "pulumi-token", re: /\bpul-[a-f0-9]{40}\b/g, severity: "block" },
  { id: "stripe-webhook-secret", re: /\bwhsec_[A-Za-z0-9+/=]{32,}/g, severity: "block" },
  { id: "mapbox-secret-token", re: /\bsk\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g, severity: "block" },
  { id: "telegram-bot-token", re: /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g, severity: "block" },
  { id: "twilio-api-key", re: /\bSK[0-9a-f]{32}\b/g, severity: "block" },
  { id: "age-secret-key", re: /\bAGE-SECRET-KEY-1[QPZRY9X8GF2TVDW0S3JN54KHCE6MUA7L]{58}\b/g, severity: "block" },
  { id: "azure-storage-key", re: /\bAccountKey=([A-Za-z0-9+/]{86}==)/g, severity: "block", group: 1 },
  { id: "database-url-password", re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s:/@'"]+:([^\s@/'"]{6,})@[^\s'"]+/g, severity: "warn", group: 1 }
];
var PLACEHOLDER = /EXAMPLE|example|xxxxx|XXXXX|your[-_]?|<[^>]*>|\$\{|\{\{|changeme|placeholder|dummy|redacted|\*{4}|^password$/;
var LOCAL_DB = /@(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?:[:/]|$)/;
var ENV_FILE = /(^|\/)\.env(\.[A-Za-z0-9_-]+)?$/;
var ENV_TEMPLATE = /\.(example|sample|template|dist|defaults)$/;
function keyFollows(l, end, next) {
  const rest = l.text.slice(end).replace(/^(\\r|\\n|\s)+/, "");
  if (/^[A-Za-z0-9+/=]{16}/.test(rest)) return true;
  if (!/^["'`,;+\\\s]*$/.test(rest) || next?.file !== l.file || next.line !== l.line + 1) return false;
  return /^[\s"'`>|+-]*([A-Za-z0-9+/=]{16}|(Proc-Type|DEK-Info|Version|Comment):)/.test(next.text) || next.text.trim() === "";
}
function scanSecrets(lines) {
  const findings = [];
  lines.forEach((l, at) => {
    const taken = [];
    for (const rule of SECRET_RULES) {
      rule.re.lastIndex = 0;
      for (let m = rule.re.exec(l.text); m; m = rule.re.exec(l.text)) {
        const start = m.index;
        const end = start + m[0].length;
        if (taken.some(([a, b]) => start < b && end > a)) continue;
        const secret = m[rule.group ?? 0] ?? m[0];
        if (PLACEHOLDER.test(secret)) continue;
        if (rule.id === "private-key-block" && !keyFollows(l, end, lines[at + 1])) continue;
        if (rule.id === "database-url-password" && LOCAL_DB.test(m[0])) continue;
        taken.push([start, end]);
        findings.push({
          check: "secret",
          rule: rule.id,
          severity: rule.severity,
          file: l.file,
          line: l.line,
          column: start + 1,
          message: `${rule.id}: ${redact(secret)}`,
          hint: "Remove it from the change, rotate the key, and load it from the environment or a secret store instead.",
          fingerprint: fingerprint(secret)
        });
      }
    }
  });
  return findings;
}
function scanEnvFiles(changed) {
  return changed.filter((f) => ENV_FILE.test(f) && !ENV_TEMPLATE.test(f)).map((f) => ({
    check: "env-file",
    rule: "env-file-committed",
    severity: "warn",
    file: f,
    message: `${f} is being committed`,
    hint: "Add it to .gitignore and commit a .env.example with empty values instead."
  }));
}

// src/core/unicode.ts
var RULES_FILE_GLOBS = [
  "**/CLAUDE.md",
  "**/CLAUDE.local.md",
  "**/AGENTS.md",
  "**/AGENT.md",
  "**/GEMINI.md",
  "**/.cursorrules",
  "**/.cursor/rules/**",
  "**/.windsurfrules",
  "**/.windsurf/rules/**",
  "**/.clinerules",
  "**/.clinerules/**",
  "**/.roo/rules/**",
  "**/.github/copilot-instructions.md",
  "**/.github/instructions/**",
  "**/.github/prompts/**",
  "**/.github/chatmodes/**",
  "**/.github/agents/**",
  "**/.claude/commands/**",
  "**/.claude/agents/**",
  "**/.claude/skills/**",
  "**/SKILL.md",
  "**/.agents/**",
  "**/.claude/settings.json",
  "**/.codex/**",
  "**/.junie/guidelines.md",
  "**/.kiro/steering/**",
  "**/.amazonq/rules/**",
  "**/.augment/rules/**",
  "**/.augment-guidelines",
  "**/.trae/rules/**",
  "**/.rules",
  "**/.cursor/commands/**",
  "**/.gemini/commands/**",
  "**/.claude/settings.local.json",
  "**/AGENTS.override.md",
  "**/.lamplighter/**",
  // MCP configs: an agent trusts the tool descriptions and commands listed here
  "**/.mcp.json",
  "**/.cursor/mcp.json",
  "**/.vscode/mcp.json",
  "**/.gemini/settings.json",
  "**/.roo/mcp.json",
  "**/.kiro/settings/mcp.json",
  "**/claude_desktop_config.json"
];
var RULES_RES = RULES_FILE_GLOBS.map(globToRegExp);
function isRulesFile(path, extra = []) {
  return RULES_RES.some((r) => r.test(path)) || extra.some((g) => globToRegExp(g).test(path));
}
function classify(cp) {
  if (cp >= 917504 && cp <= 917631) return { name: "tag character" };
  if (cp >= 917760 && cp <= 917999) return { name: "variation selector supplement" };
  if (cp >= 8234 && cp <= 8238) return { name: "bidi embedding/override", bidi: true };
  if (cp >= 8294 && cp <= 8297) return { name: "bidi isolate", bidi: true };
  if (cp === 8206 || cp === 8207 || cp === 1564) return { name: "bidi mark", bidi: true };
  if (cp >= 8203 && cp <= 8205) return { name: "zero-width character" };
  if (cp >= 8288 && cp <= 8292) return { name: "invisible operator" };
  if (cp === 65279) return { name: "zero-width no-break space" };
  if (cp === 173) return { name: "soft hyphen" };
  if (cp === 6158) return { name: "Mongolian vowel separator" };
  if (cp === 4447 || cp === 4448 || cp === 12644 || cp === 65440) return { name: "Hangul filler" };
  if (cp >= 65529 && cp <= 65531) return { name: "interlinear annotation" };
  if (cp >= 65024 && cp <= 65039) return { name: "variation selector" };
  return void 0;
}
function decodeTags(text) {
  let out = "";
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp >= 917536 && cp <= 917630) out += String.fromCharCode(cp - 917504);
  }
  return out;
}
var hex = (cp) => "U+" + cp.toString(16).toUpperCase().padStart(4, "0");
function emojiContext(chars, i) {
  if (chars[i] === "\uFE0F" && chars[i + 1] === "\u20E3") return true;
  const pict = new RegExp("\\p{Extended_Pictographic}|\\p{Emoji_Modifier}|\u20E3", "u");
  const prev = chars[i - 1] ?? "";
  const next = chars[i + 1] ?? "";
  return pict.test(prev) || chars[i].codePointAt(0) === 8205 && pict.test(next);
}
var JOINING = /[\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}]/u;
var TAG_FLAG = /\u{1F3F4}[\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0073}\u{E0063}\u{E0074}\u{E0077}\u{E006C}]{5}\u{E007F}/gu;
var FLAG_CODES = ["gbeng", "gbsct", "gbwls"];
function hiddenAt(chars, firstLine) {
  const out = /* @__PURE__ */ new Set();
  const inFlag = /* @__PURE__ */ new Set();
  if (chars.includes("\u{1F3F4}")) {
    const text = chars.join("");
    for (const m of text.matchAll(TAG_FLAG)) {
      if (!FLAG_CODES.includes(decodeTags(m[0]))) continue;
      const at = Array.from(text.slice(0, m.index)).length;
      for (let k = 1; k <= 6; k++) inFlag.add(at + k);
    }
  }
  chars.forEach((ch, i) => {
    const cp = ch.codePointAt(0);
    if (!classify(cp) || inFlag.has(i)) return;
    if ((cp === 8205 || cp === 65039 || cp === 65038) && emojiContext(chars, i)) return;
    if ((cp === 8204 || cp === 8205) && JOINING.test(chars[i - 1] ?? "") && JOINING.test(chars[i + 1] ?? "")) return;
    if (cp === 65279 && firstLine && i === 0) return;
    out.add(i);
  });
  return out;
}
function scanLineUnicode(l, inRules) {
  const chars = Array.from(l.text);
  const hiddenChars = hiddenAt(chars, l.line === 1);
  const seen = /* @__PURE__ */ new Map();
  let first = -1;
  let count = 0;
  let col = 0;
  chars.forEach((ch, i) => {
    const cp = ch.codePointAt(0);
    col += ch.length;
    const kind = classify(cp);
    if (!kind || !hiddenChars.has(i)) return;
    if (!inRules && !kind.bidi) return;
    count++;
    if (first < 0) first = col - ch.length + 1;
    const list = seen.get(kind.name) ?? [];
    if (!list.includes(cp)) list.push(cp);
    seen.set(kind.name, list);
  });
  if (!count) return void 0;
  const kinds = [...seen.entries()].map(([name, cps]) => `${name} (${cps.slice(0, 3).map(hex).join(", ")})`).join("; ");
  const hidden = decodeTags(chars.filter((_, i) => hiddenChars.has(i)).join(""));
  if (inRules) {
    return {
      check: "unicode",
      rule: "hidden-unicode-rules-file",
      severity: "block",
      file: l.file,
      line: l.line,
      column: first,
      message: `${count} hidden character${count === 1 ? "" : "s"} in an AI rules file: ${kinds}` + (hidden ? `. Hidden text reads: "${hidden.slice(0, 200)}"` : ""),
      hint: "An agent reads text you cannot see here. Retype the line by hand, or strip it with `watchlight scan --fix`."
    };
  }
  return {
    check: "unicode",
    rule: "bidi-control",
    severity: "warn",
    file: l.file,
    line: l.line,
    column: first,
    message: `bidirectional control characters can make code read differently from how it runs: ${kinds}`,
    hint: "Remove them unless this line holds right-to-left text on purpose."
  };
}
function scanUnicode(lines, extraRules = []) {
  const out = [];
  for (const l of lines) {
    const f = scanLineUnicode(l, isRulesFile(l.file, extraRules));
    if (f) out.push(f);
  }
  return out;
}
function stripHidden(text) {
  return text.split("\n").map((line, n) => {
    const chars = Array.from(line);
    const hidden = hiddenAt(chars, n === 0);
    return chars.filter((_, i) => !hidden.has(i)).join("");
  }).join("\n");
}

// src/core/workflows.ts
var WORKFLOW = /(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/;
var isWorkflow = (path) => WORKFLOW.test(path);
var UNTRUSTED = new RegExp(
  String.raw`\$\{\{[^}]*\b(?:` + [
    String.raw`github\.event\.(?:issue|pull_request|discussion)\.(?:title|body)`,
    String.raw`github\.event\.(?:comment|review|review_comment)\.body`,
    String.raw`github\.event\.pages\.[^}]*\.page_name`,
    String.raw`github\.event\.commits\.[^}]*\.(?:message|author\.(?:email|name))`,
    String.raw`github\.event\.head_commit\.(?:message|author\.(?:email|name))`,
    String.raw`github\.event\.pull_request\.head\.(?:ref|label|repo\.default_branch)`,
    String.raw`github\.event\.workflow_run\.(?:head_branch|display_title|head_commit\.message)`,
    String.raw`github\.head_ref`
  ].join("|") + String.raw`)\b[^}]*\}\}`
);
var PR_CODE_REF = /\bref:\s*["']?(?:refs\/pull\/)?\$\{\{\s*(?:github\.event\.(?:pull_request\.|issue\.)?number|github\.event\.pull_request\.head\.(?:sha|ref)|github\.head_ref|github\.event\.workflow_run\.head_(?:sha|branch)|format\([^}]*pull\/)/;
var PRIVILEGED_TRIGGER = /^[^#\n]*\b(?:pull_request_target|workflow_run)\b/m;
function scriptLines(text) {
  const lines = text.split("\n");
  const out = /* @__PURE__ */ new Set();
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*(?:-\s+)?)(run|script):\s*(.*)$/.exec(lines[i]);
    if (!m) continue;
    const indent = m[1].length;
    const value = m[3].trim();
    if (value && !/^[|>][-+0-9]*$/.test(value)) {
      out.add(i + 1);
      continue;
    }
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j];
      if (l.trim() === "") continue;
      if (l.length - l.trimStart().length <= indent) break;
      out.add(j + 1);
    }
  }
  return out;
}
function scanWorkflow(file, before, after, added) {
  if (!isWorkflow(file) || after === void 0) return [];
  const out = [];
  const mine = added.filter((l) => l.file === file);
  const inScript = scriptLines(after);
  for (const l of mine) {
    if (inScript.has(l.line) && UNTRUSTED.test(l.text)) {
      out.push({
        check: "workflow",
        rule: "workflow-script-injection",
        severity: "block",
        file,
        line: l.line,
        message: "Text from an issue or pull request is pasted straight into a script, so whoever writes that text can run commands in this workflow",
        hint: 'Pass it through env: (for example TITLE: ${{ github.event.issue.title }}) and use "$TITLE" in the script.'
      });
    }
    if (/\$\{\{\s*toJSON\(\s*secrets\s*\)\s*\}\}/i.test(l.text)) {
      out.push({ check: "workflow", rule: "workflow-all-secrets", severity: "block", file, line: l.line, message: "Every repository secret is passed to one step with toJSON(secrets)", hint: "Pass only the secrets the step needs, one by one." });
    }
    if (/^\s*permissions:\s*write-all\s*$/.test(l.text)) {
      out.push({ check: "workflow", rule: "workflow-write-all", severity: "warn", file, line: l.line, message: "The workflow token can now write to everything in the repository", hint: "Grant only the permissions the job needs, such as contents: read." });
    }
  }
  const pwn = (t) => !!t && PRIVILEGED_TRIGGER.test(t) && PR_CODE_REF.test(t);
  if (pwn(after) && !pwn(before)) {
    const ref = mine.find((l) => PR_CODE_REF.test(l.text)) ?? mine.find((l) => /pull_request_target|workflow_run/.test(l.text));
    out.push({
      check: "workflow",
      rule: "workflow-pwn-request",
      severity: "block",
      file,
      line: ref?.line,
      message: "A pull_request_target or workflow_run workflow checks out the pull request's code. It runs with this repo's secrets and write token, so any fork can run code with them",
      hint: "Use the pull_request trigger for anything that builds or runs the pull request's code, or split it into an unprivileged job."
    });
  }
  return out;
}

// src/core/engine.ts
var readsWholeFile = (f) => !!manifestKind(f) || MCP_CONFIG.test(f) || isAgentConfig(f) || isWorkflow(f);
async function run(src, opts) {
  const notices = [];
  let config = opts.config;
  if (!config) {
    const before = await src.readBefore(CONFIG_FILE);
    const after = await src.readAfter(CONFIG_FILE);
    const parsed = parseConfig(src.wholeTree ? after : before);
    config = parsed.config;
    notices.push(...parsed.warnings);
    if (!src.wholeTree && after !== before) notices.push(`${CONFIG_FILE} changed here. ${before === void 0 ? "The default" : "The old"} settings were used; the new ones apply after merge.`);
  }
  const changed = (await src.changedFiles()).filter((f) => !matchesAny(f, config.ignorePaths));
  const lines = addedLines(await src.diff()).filter((l) => !matchesAny(l.file, config.ignorePaths));
  const lineText = new Map(lines.map((l) => [`${l.file}:${l.line}`, l.text]));
  const findings = [];
  if (config.checks.secrets) findings.push(...scanSecrets(lines));
  if (config.checks.envFiles) findings.push(...scanEnvFiles(changed));
  if (config.checks.unicode) findings.push(...scanUnicode(lines, config.rulesFiles));
  const deps = [];
  for (const f of changed) {
    if (!readsWholeFile(f)) continue;
    const before = await src.readBefore(f);
    const after = await src.readAfter(f);
    if (config.checks.packages) deps.push(...addedDependencies(f, before, after), ...mcpPackages(f, before, after));
    if (config.checks.mcp) findings.push(...scanMcpConfig(f, before, after));
    if (config.checks.agentConfig) findings.push(...scanAgentConfig(f, before, after));
    if (config.checks.workflows) findings.push(...scanWorkflow(f, before, after, lines));
    if (config.checks.installScripts) findings.push(...scanInstallScripts(f, before, after));
  }
  if (config.checks.lockfiles) {
    const hosts = configuredRegistryHosts(await src.readAfter(".npmrc"), await src.readAfter(".yarnrc.yml"), await src.readAfter(".yarnrc"));
    findings.push(...scanLockfile(lines, hosts), ...addedRegistries(lines));
  }
  if (deps.length) {
    const local = await src.localPackages?.();
    const privateNpm = defaultNpmRegistryIsPrivate(await src.readAfter(".npmrc"));
    for (const d of deps) if (d.ecosystem === "npm") Object.assign(d, { maybePrivate: privateNpm || void 0, local: local?.has(d.name) || void 0 });
    if (opts.offline) {
      for (const d of deps) {
        if (d.local || isAllowed(d, config.packages.allow, privateNpmScopes(await src.readAfter(".npmrc")))) continue;
        const like = lookalike(d.ecosystem, d.name);
        findings.push(
          like ? { check: "package", rule: "package-lookalike", severity: "warn", file: d.file, line: d.line, message: `${d.ecosystem} package "${d.name}" looks like a typo of the popular "${like}" (not looked up: offline)`, hint: `If you meant "${like}", fix the name.` } : { check: "package", rule: "package-unchecked", severity: "warn", file: d.file, line: d.line, message: `new ${d.ecosystem} package "${d.name}" not checked (offline)` }
        );
      }
    } else {
      const npmrc = await src.readAfter(".npmrc");
      findings.push(...await checkPackages(deps, config, opts.lookup, privateNpmScopes(npmrc), opts.now));
    }
  }
  const silenced = [];
  const kept = findings.filter((f) => {
    if (f.fingerprint && config.allowSecrets.includes(f.fingerprint)) return false;
    const text = f.line !== void 0 ? lineText.get(`${f.file}:${f.line}`) : void 0;
    if (!text || !ALLOW_MARKER.test(text)) return true;
    silenced.push(f);
    return false;
  });
  if (silenced.length) notices.push(`${silenced.length} finding${silenced.length === 1 ? "" : "s"} silenced by a watchlight:allow comment. Check: ${silenced.map((f) => `${f.rule} at ${f.file}:${f.line}`).join(", ")}`);
  kept.sort((a, b) => sevRank(b.severity) - sevRank(a.severity) || a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));
  return { findings: kept, notices, config, filesChecked: changed.length, packagesChecked: deps.length };
}
var sevRank = (s) => s === "block" ? 2 : 1;
function failed(report) {
  const { failOn } = report.config;
  if (failOn === "never") return false;
  return report.findings.some((f) => f.severity === "block" || failOn === "warn" && f.severity === "warn");
}

// src/core/git.ts
var import_node_child_process = require("node:child_process");
var import_promises = require("node:fs/promises");
var import_node_path = require("node:path");
var import_node_util = require("node:util");
var run2 = (0, import_node_util.promisify)(import_node_child_process.execFile);
async function git(cwd, args) {
  const { stdout } = await run2("git", ["-c", "core.quotePath=false", ...args], { cwd, maxBuffer: 256 * 1024 * 1024, encoding: "utf8" });
  return stdout;
}
async function tryGit(cwd, args) {
  try {
    return await git(cwd, args);
  } catch {
    return void 0;
  }
}
function parseNameStatus(out) {
  const parts = out.split("\0").filter((p) => p !== "");
  const files = [];
  const renames = /* @__PURE__ */ new Map();
  for (let i = 0; i < parts.length; i++) {
    const status = parts[i];
    if (/^[RC]/.test(status)) {
      const from = parts[++i];
      const to = parts[++i];
      files.push(to);
      if (status.startsWith("R")) renames.set(to, from);
    } else files.push(parts[++i]);
  }
  return { files, renames };
}
function memo(f) {
  let p;
  return () => p ??= f();
}
var MAX_SCAN_BYTES = 2 * 1024 * 1024;
var DIFF = ["--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", "--unified=0", "--diff-filter=AMRT", "--find-renames"];
function asAdded(file, text) {
  if (!text || text.length > MAX_SCAN_BYTES || text.includes("\0")) return [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return [`+++ b/${file}`, `@@ -0,0 +1,${lines.length} @@`, ...lines.map((l) => "+" + l)];
}
async function fullDiff(cwd, range, readAfter) {
  const [diff, stat] = await Promise.all([git(cwd, ["diff", ...range, ...DIFF]), git(cwd, ["diff", ...range, ...DIFF, "--no-renames", "--numstat", "-z"])]);
  const parts = [diff];
  for (const f of stat.split("\0")) if (f.startsWith("-	-	")) parts.push(...asAdded(f.slice(4), await readAfter(f.slice(4))));
  return parts.join("\n");
}
async function localPackages(cwd, at) {
  const out = await tryGit(cwd, ["grep", "-hE", ...at.filter((a) => a.startsWith("-")), "-e", '^[[:space:]{]*"name"[[:space:]]*:', ...at.filter((a) => !a.startsWith("-")), "--", "package.json", "*/package.json"]) ?? "";
  return new Set([...out.matchAll(/"name"\s*:\s*"([^"]+)"/g)].map((m) => m[1]));
}
function stagedSource(cwd) {
  const status = memo(async () => parseNameStatus(await git(cwd, ["diff", "--cached", "--name-status", "--diff-filter=AMRT", "--find-renames", "-z"])));
  const readAfter = (p) => tryGit(cwd, ["show", `:${p}`]);
  return {
    diff: memo(() => fullDiff(cwd, ["--cached"], readAfter)),
    changedFiles: async () => (await status()).files,
    readBefore: async (p) => tryGit(cwd, ["show", `HEAD:${(await status()).renames.get(p) ?? p}`]),
    readAfter,
    localPackages: () => localPackages(cwd, ["--cached"])
  };
}
function rangeSource(cwd, base, head) {
  const mergeBase = memo(async () => (await tryGit(cwd, ["merge-base", base, head]))?.trim() || base);
  const status = memo(async () => parseNameStatus(await git(cwd, ["diff", "--name-status", "--diff-filter=AMRT", "--find-renames", "-z", await mergeBase(), head])));
  const readAfter = (p) => tryGit(cwd, ["show", `${head}:${p}`]);
  return {
    diff: memo(async () => fullDiff(cwd, [await mergeBase(), head], readAfter)),
    changedFiles: async () => (await status()).files,
    readBefore: async (p) => tryGit(cwd, ["show", `${await mergeBase()}:${(await status()).renames.get(p) ?? p}`]),
    readAfter,
    localPackages: () => localPackages(cwd, [head])
  };
}
function treeSource(cwd, paths) {
  const files = memo(async () => {
    const out = (await git(cwd, ["ls-files", "-z", "--", ...paths ?? []])).split("\0").filter(Boolean);
    return out;
  });
  const read = async (p) => {
    try {
      return (await (0, import_promises.lstat)((0, import_node_path.join)(cwd, p))).isFile() ? await (0, import_promises.readFile)((0, import_node_path.join)(cwd, p), "utf8") : void 0;
    } catch {
      return void 0;
    }
  };
  return {
    diff: memo(async () => {
      const parts = [];
      for (const f of await files()) {
        parts.push(...asAdded(f, await read(f)));
      }
      return parts.join("\n");
    }),
    changedFiles: files,
    wholeTree: true,
    localPackages: () => localPackages(cwd, []),
    readBefore: async () => void 0,
    readAfter: read
  };
}
async function repoRoot(cwd) {
  return (await git(cwd, ["rev-parse", "--show-toplevel"])).trim();
}

// src/core/registry.ts
var UA = `watchlight/${VERSION} (+https://github.com/nujtech-oss/watchlight)`;
async function get(url, timeoutMs) {
  return fetch(url, { headers: { accept: "application/json", "user-agent": UA }, signal: AbortSignal.timeout(timeoutMs) });
}
async function json2(url, timeoutMs) {
  const res = await get(url, timeoutMs);
  if (res.status === 404 || res.status === 410) return { status: res.status };
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return { status: res.status, body: await res.json() };
}
function goEscape(path) {
  return path.replace(/[A-Z]/g, (c) => "!" + c.toLowerCase());
}
function registryLookup(timeoutMs = 5e3) {
  return async (dep) => {
    switch (dep.ecosystem) {
      case "npm": {
        const enc = dep.name.replace("/", "%2F");
        const latest = await json2(`https://registry.npmjs.org/${enc}/latest`, timeoutMs);
        if (!latest.body) return { exists: false };
        let weeklyDownloads;
        try {
          const dl = await json2(`https://api.npmjs.org/downloads/point/last-week/${dep.name}`, timeoutMs);
          weeklyDownloads = typeof dl.body?.downloads === "number" ? dl.body.downloads : void 0;
        } catch {
        }
        let createdAt;
        if (weeklyDownloads === void 0 || weeklyDownloads < 1e4) {
          try {
            const full = await json2(`https://registry.npmjs.org/${enc}`, timeoutMs * 2);
            if (full.body?.time?.created) createdAt = new Date(full.body.time.created);
          } catch {
          }
        }
        return { exists: true, createdAt, weeklyDownloads };
      }
      case "pypi": {
        const r = await json2(`https://pypi.org/pypi/${encodeURIComponent(dep.name)}/json`, timeoutMs);
        if (!r.body) return { exists: false };
        const uploads = Object.values(r.body.releases ?? {}).flat().map((f) => f?.upload_time_iso_8601 ?? f?.upload_time).filter(Boolean);
        uploads.sort();
        return { exists: true, createdAt: uploads[0] ? new Date(uploads[0]) : void 0 };
      }
      case "crates": {
        const r = await json2(`https://crates.io/api/v1/crates/${encodeURIComponent(dep.name)}`, timeoutMs);
        if (!r.body?.crate) return { exists: false };
        const c = r.body.crate;
        return {
          exists: true,
          createdAt: c.created_at ? new Date(c.created_at) : void 0,
          weeklyDownloads: typeof c.recent_downloads === "number" ? Math.round(c.recent_downloads / 13) : void 0
        };
      }
      case "go": {
        const res = await get(`https://proxy.golang.org/${goEscape(dep.name)}/@v/list`, timeoutMs);
        if (res.status === 404 || res.status === 410) return { exists: false };
        if (!res.ok) throw new Error(`proxy.golang.org answered ${res.status}`);
        return { exists: true };
      }
    }
  };
}

// src/core/report.ts
var TITLES = {
  secret: "Secrets",
  package: "Packages",
  unicode: "Hidden Unicode",
  "mcp-config": "MCP config",
  "env-file": "Env files",
  "agent-config": "Agent settings",
  workflow: "Workflows",
  "install-script": "Install scripts",
  lockfile: "Lockfiles"
};
var where = (f) => f.file.replace(/[\x00-\x1f\x7f]/g, "?") + (f.line ? `:${f.line}` + (f.column ? `:${f.column}` : "") : "");
function formatText(r, color = false) {
  const c = (code, s) => color ? `\x1B[${code}m${s}\x1B[0m` : s;
  const out = [];
  for (const n of r.notices) out.push(c("33", `note: ${n}`));
  if (!r.findings.length) {
    out.push(`${PRODUCT}: no findings in ${r.filesChecked} changed file${r.filesChecked === 1 ? "" : "s"}.`);
    return out.join("\n");
  }
  for (const f of r.findings) {
    const tag = f.severity === "block" ? c("31;1", "block") : c("33", "warn ");
    out.push(`${tag} ${c("1", where(f))}  ${f.message}`);
    if (f.hint) out.push(`      ${c("2", f.hint)}`);
    if (f.fingerprint && (f.check === "secret" || f.check === "mcp-config")) out.push(`      ${c("2", `false alarm? add "${f.fingerprint}" to allowSecrets in .watchlight.json`)}`);
  }
  const b = r.findings.filter((f) => f.severity === "block").length;
  const w = r.findings.length - b;
  out.push("");
  out.push(`${PRODUCT}: ${b} blocking, ${w} warning${w === 1 ? "" : "s"}. ${failed(r) ? c("31;1", "Check failed.") : "Check passed."}`);
  if (failed(r)) out.push(c("2", `Silence one line with a "${CLI}:allow" comment, or skip the hook once with git commit --no-verify.`));
  return out.join("\n");
}
function esc2(s, prop = false) {
  let r = s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  if (prop) r = r.replace(/:/g, "%3A").replace(/,/g, "%2C");
  return r;
}
function formatGithubAnnotations(r) {
  return r.findings.map((f) => {
    const props = [`file=${esc2(f.file, true)}`];
    if (f.line) props.push(`line=${f.line}`);
    if (f.column) props.push(`col=${f.column}`);
    props.push(`title=${esc2(`${PRODUCT}: ${f.rule}`, true)}`);
    return `::${f.severity === "block" ? "error" : "warning"} ${props.join(",")}::${esc2(f.message + (f.hint ? `
${f.hint}` : ""))}`;
  }).join("\n");
}
var md = (s) => s.replace(/\s*\n\s*/g, " ").replace(/[|<>[\]!`]/g, (ch) => ({ "|": "\\|", "<": "&lt;", ">": "&gt;" })[ch] ?? `\\${ch}`);
function formatMarkdown(r) {
  const b = r.findings.filter((f) => f.severity === "block").length;
  const w = r.findings.length - b;
  const out = [];
  const head = failed(r) ? "Blocked" : r.findings.length ? "Passed with warnings" : "All clear";
  out.push(`## ${PRODUCT}: ${head}`, "");
  out.push(`${r.filesChecked} file${r.filesChecked === 1 ? "" : "s"} and ${r.packagesChecked} new package${r.packagesChecked === 1 ? "" : "s"} checked. ${b} blocking, ${w} warning${w === 1 ? "" : "s"}.`, "");
  for (const n of r.notices) out.push(`> ${md(n)}`, "");
  const groups = /* @__PURE__ */ new Map();
  for (const f of r.findings) groups.set(f.check, [...groups.get(f.check) ?? [], f]);
  for (const [check, list] of groups) {
    out.push(`### ${TITLES[check]}`, "", "| | Where | What |", "| --- | --- | --- |");
    for (const f of list) out.push(`| ${f.severity === "block" ? "Block" : "Warn"} | <code>${md(where(f))}</code> | ${md(f.message)}${f.hint ? `<br><sub>${md(f.hint)}</sub>` : ""} |`);
    out.push("");
  }
  out.push(`<sub>${PRODUCT} ${VERSION}, powered by Nujtech</sub>`);
  return out.join("\n");
}
function formatSarif(r) {
  const rules = [...new Map(r.findings.map((f) => [f.rule, f])).values()].map((f) => ({
    id: f.rule,
    shortDescription: { text: `${TITLES[f.check]}: ${f.rule}` },
    help: f.hint ? { text: f.hint } : void 0,
    properties: { tags: ["security", "ai-agent"] }
  }));
  const sarif = {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: { driver: { name: PRODUCT, version: VERSION, organization: "Nujtech", informationUri: "https://github.com/nujtech-oss/watchlight", rules } },
        results: r.findings.map((f) => ({
          ruleId: f.rule,
          level: f.severity === "block" ? "error" : "warning",
          message: { text: f.message },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.file },
                ...f.line ? { region: { startLine: f.line, ...f.column ? { startColumn: f.column } : {} } } : {}
              }
            }
          ],
          ...f.fingerprint ? { partialFingerprints: { watchlight: f.fingerprint } } : {}
        }))
      }
    ]
  };
  return JSON.stringify(sarif, null, 2);
}
function formatJson(r) {
  return JSON.stringify({ tool: PRODUCT, version: VERSION, failed: failed(r), notices: r.notices, filesChecked: r.filesChecked, packagesChecked: r.packagesChecked, findings: r.findings }, null, 2);
}

// src/cli/main.ts
var HELP = `${PRODUCT} ${VERSION}: checks what your AI agent wrote before it merges.

Usage:
  ${CLI} staged                 Check the staged change (what a pre-commit hook runs)
  ${CLI} range <base> [head]    Check a branch against its base, e.g. ${CLI} range origin/main
  ${CLI} scan [paths...]        Check every tracked file, for a first run on an existing repo
  ${CLI} scan --fix             Also strip hidden Unicode from AI rules files
  ${CLI} install-hook           Add a git pre-commit hook that runs "${CLI} staged"
  ${CLI} init                   Write a starter ${CONFIG_FILE} with every setting explained

Options:
  --format text|json|sarif|markdown|github   Output format (default text)
  --output <file>                            Write the report to a file as well
  --offline                                  Do not look packages up on their registries
  --fail-on block|warn|never                 Override failOn from ${CONFIG_FILE}

Exit codes: 0 passed, 1 findings at or above failOn, 2 usage or git error.
`;
function parseArgs(argv) {
  const a = { cmd: "", rest: [], format: "text", offline: false, fix: false, force: false };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === "--format") a.format = argv[++i] ?? "";
    else if (v.startsWith("--format=")) a.format = v.slice(9);
    else if (v === "--output" || v === "-o") a.output = argv[++i];
    else if (v === "--offline") a.offline = true;
    else if (v === "--fail-on") a.failOn = argv[++i];
    else if (v === "--fix") a.fix = true;
    else if (v === "--force") a.force = true;
    else if (v === "--help" || v === "-h") a.cmd = "help";
    else if (v === "--version" || v === "-v") a.cmd = "version";
    else if (!a.cmd) a.cmd = v;
    else a.rest.push(v);
  }
  return a;
}
function render(r, format, tty) {
  switch (format) {
    case "json":
      return formatJson(r);
    case "sarif":
      return formatSarif(r);
    case "markdown":
      return formatMarkdown(r);
    case "github":
      return formatGithubAnnotations(r);
    default:
      return formatText(r, tty);
  }
}
var HOOK_MARK = "# installed by watchlight";
var HOOK = `#!/bin/sh
${HOOK_MARK}
# Checks the staged change for leaked secrets, invented packages and hidden Unicode.
# Skip once with: git commit --no-verify
if command -v ${CLI} >/dev/null 2>&1; then exec ${CLI} staged
else exec npx --no-install ${CLI} staged
fi
`;
async function installHook(root, force) {
  const hooks = (await git(root, ["rev-parse", "--git-path", "hooks"])).trim();
  const dir = (0, import_node_path2.isAbsolute)(hooks) ? hooks : (0, import_node_path2.join)(root, hooks);
  const file = (0, import_node_path2.join)(dir, "pre-commit");
  if ((0, import_node_fs.existsSync)(file)) {
    const cur = await (0, import_promises2.readFile)(file, "utf8");
    if (cur.includes(HOOK_MARK)) {
      console.log(`${PRODUCT} hook is already installed at ${file}`);
      return 0;
    }
    if (!force) {
      console.error(`A pre-commit hook already exists at ${file}.
Add "${CLI} staged" to it yourself, or run "${CLI} install-hook --force" to replace it.`);
      return 2;
    }
  }
  await (0, import_promises2.mkdir)((0, import_node_path2.dirname)(file), { recursive: true });
  await (0, import_promises2.writeFile)(file, HOOK);
  await (0, import_promises2.chmod)(file, 493);
  console.log(`Installed ${file}`);
  return 0;
}
var STARTER_CONFIG = `{
  // ${PRODUCT} settings. Read from the base branch, so a pull request cannot switch checks off.
  // Lowest severity that fails the check: "block", "warn" or "never" (report only).
  "failOn": "block",
  // Paths no check looks at, such as test fixtures with fake keys.
  "ignorePaths": [],
  // Extra files your agents read as instructions, on top of the built-in list.
  "rulesFiles": [],
  "checks": {
    "secrets": true,
    "envFiles": true,
    "packages": true,
    "unicode": true,
    "mcp": true,
    "agentConfig": true,
    "workflows": true,
    "installScripts": true,
    "lockfiles": true
  },
  "packages": {
    // Never looked up, e.g. "@acme/*", "pypi:acme-*" or "go:git.acme.dev/*".
    "allow": [],
    // Warn when a new package is younger than this many days, or has fewer weekly downloads. 0 turns it off.
    "minAgeDays": 14,
    "minWeeklyDownloads": 50
  },
  // Fingerprints of secret findings that are known false alarms (shown next to each finding).
  "allowSecrets": []
}
`;
async function initConfig(root, force) {
  const file = (0, import_node_path2.join)(root, CONFIG_FILE);
  if ((0, import_node_fs.existsSync)(file) && !force) {
    console.error(`${CONFIG_FILE} already exists. Run "${CLI} init --force" to replace it.`);
    return 2;
  }
  await (0, import_promises2.writeFile)(file, STARTER_CONFIG);
  console.log(`Wrote ${file}. Commit it on your main branch: settings take effect from the base of each change.`);
  return 0;
}
async function main(argv, cwd = process.cwd()) {
  const a = parseArgs(argv);
  if (a.cmd === "help" || !a.cmd) {
    process.stdout.write(HELP);
    return a.cmd ? 0 : 2;
  }
  if (a.cmd === "version") {
    console.log(VERSION);
    return 0;
  }
  if (!["text", "json", "sarif", "markdown", "github"].includes(a.format)) {
    console.error(`unknown --format "${a.format}"`);
    return 2;
  }
  let root;
  try {
    root = await repoRoot(cwd);
  } catch {
    console.error(`${PRODUCT} needs to run inside a git repository.`);
    return 2;
  }
  if (a.cmd === "install-hook") return installHook(root, a.force);
  if (a.cmd === "init") return initConfig(root, a.force);
  if (a.failOn !== void 0 && !["block", "warn", "never"].includes(a.failOn)) {
    console.error(`--fail-on must be block, warn or never`);
    return 2;
  }
  let src;
  if (a.cmd === "staged") src = stagedSource(root);
  else if (a.cmd === "range") {
    if (!a.rest[0]) {
      console.error(`usage: ${CLI} range <base> [head]`);
      return 2;
    }
    src = rangeSource(root, a.rest[0], a.rest[1] ?? "HEAD");
  } else if (a.cmd === "scan") src = treeSource(root, a.rest.length ? a.rest : void 0);
  else {
    console.error(`unknown command "${a.cmd}"

${HELP}`);
    return 2;
  }
  const report = await run(src, { lookup: registryLookup(), offline: a.offline });
  if (a.failOn) report.config.failOn = a.failOn;
  if (a.cmd === "scan" && a.fix) {
    const files = [...new Set(report.findings.filter((f) => f.rule === "hidden-unicode-rules-file").map((f) => f.file))];
    for (const f of files) {
      const p = (0, import_node_path2.join)(root, f);
      await (0, import_promises2.writeFile)(p, stripHidden(await (0, import_promises2.readFile)(p, "utf8")));
      console.error(`fixed ${f}`);
    }
    if (files.length) {
      report.findings = report.findings.filter((f) => f.rule !== "hidden-unicode-rules-file");
      report.notices.push(`stripped hidden Unicode from ${files.length} rules file${files.length === 1 ? "" : "s"}; review with git diff`);
    }
  }
  const out = render(report, a.format, process.stdout.isTTY === true);
  if (out) console.log(out);
  if (a.output) await (0, import_promises2.writeFile)(a.output, render(report, a.format === "text" ? "json" : a.format, false));
  return failed(report) ? 1 : 0;
}
if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`${PRODUCT} error: ${e.message}`);
      process.exit(2);
    }
  );
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  STARTER_CONFIG,
  main,
  parseArgs,
  render
});
