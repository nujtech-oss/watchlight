// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { readFile, writeFile, mkdir, chmod } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { failed, run, type Report } from "../core/engine";
import { git, rangeSource, repoRoot, stagedSource, treeSource } from "../core/git";
import { CLI, CONFIG_FILE, PRODUCT, VERSION } from "../core/product";
import { registryLookup } from "../core/registry";
import { formatGithubAnnotations, formatJson, formatMarkdown, formatSarif, formatText } from "../core/report";
import { stripHidden } from "../core/unicode";

const HELP = `${PRODUCT} ${VERSION}: checks what your AI agent wrote before it merges.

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

interface Args {
  cmd: string;
  rest: string[];
  format: string;
  output?: string;
  offline: boolean;
  failOn?: string;
  fix: boolean;
  force: boolean;
}

export function parseArgs(argv: string[]): Args {
  const a: Args = { cmd: "", rest: [], format: "text", offline: false, fix: false, force: false };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i]!;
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

export function render(r: Report, format: string, tty: boolean): string {
  switch (format) {
    case "json": return formatJson(r);
    case "sarif": return formatSarif(r);
    case "markdown": return formatMarkdown(r);
    case "github": return formatGithubAnnotations(r);
    default: return formatText(r, tty);
  }
}

const HOOK_MARK = "# installed by watchlight";
const HOOK = `#!/bin/sh
${HOOK_MARK}
# Checks the staged change for leaked secrets, invented packages and hidden Unicode.
# Skip once with: git commit --no-verify
if command -v ${CLI} >/dev/null 2>&1; then exec ${CLI} staged
else exec npx --no-install ${CLI} staged
fi
`;

async function installHook(root: string, force: boolean): Promise<number> {
  // git knows best: core.hooksPath, and linked worktrees, which share the main repo's hooks.
  const hooks = (await git(root, ["rev-parse", "--git-path", "hooks"])).trim();
  const dir = isAbsolute(hooks) ? hooks : join(root, hooks);
  const file = join(dir, "pre-commit");
  if (existsSync(file)) {
    const cur = await readFile(file, "utf8");
    if (cur.includes(HOOK_MARK)) {
      console.log(`${PRODUCT} hook is already installed at ${file}`);
      return 0;
    }
    if (!force) {
      console.error(`A pre-commit hook already exists at ${file}.\nAdd "${CLI} staged" to it yourself, or run "${CLI} install-hook --force" to replace it.`);
      return 2;
    }
  }
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, HOOK);
  await chmod(file, 0o755);
  console.log(`Installed ${file}`);
  return 0;
}

export const STARTER_CONFIG = `{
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

async function initConfig(root: string, force: boolean): Promise<number> {
  const file = join(root, CONFIG_FILE);
  if (existsSync(file) && !force) {
    console.error(`${CONFIG_FILE} already exists. Run "${CLI} init --force" to replace it.`);
    return 2;
  }
  await writeFile(file, STARTER_CONFIG);
  console.log(`Wrote ${file}. Commit it on your main branch: settings take effect from the base of each change.`);
  return 0;
}

export async function main(argv: string[], cwd = process.cwd()): Promise<number> {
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
  let root: string;
  try {
    root = await repoRoot(cwd);
  } catch {
    console.error(`${PRODUCT} needs to run inside a git repository.`);
    return 2;
  }
  if (a.cmd === "install-hook") return installHook(root, a.force);
  if (a.cmd === "init") return initConfig(root, a.force);
  if (a.failOn !== undefined && !["block", "warn", "never"].includes(a.failOn)) {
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
  } else if (a.cmd === "scan") src = treeSource(root, a.rest.length ? a.rest : undefined);
  else {
    console.error(`unknown command "${a.cmd}"\n\n${HELP}`);
    return 2;
  }

  const report = await run(src, { lookup: registryLookup(), offline: a.offline });
  if (a.failOn) report.config.failOn = a.failOn as "block" | "warn" | "never";

  if (a.cmd === "scan" && a.fix) {
    const files = [...new Set(report.findings.filter((f) => f.rule === "hidden-unicode-rules-file").map((f) => f.file))];
    for (const f of files) {
      const p = join(root, f);
      await writeFile(p, stripHidden(await readFile(p, "utf8")));
      console.error(`fixed ${f}`);
    }
    if (files.length) {
      report.findings = report.findings.filter((f) => f.rule !== "hidden-unicode-rules-file");
      report.notices.push(`stripped hidden Unicode from ${files.length} rules file${files.length === 1 ? "" : "s"}; review with git diff`);
    }
  }

  const out = render(report, a.format, process.stdout.isTTY === true);
  if (out) console.log(out);
  if (a.output) await writeFile(a.output, render(report, a.format === "text" ? "json" : a.format, false));
  return failed(report) ? 1 : 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`${PRODUCT} error: ${(e as Error).message}`);
      process.exit(2);
    },
  );
}
