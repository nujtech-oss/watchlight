// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { parseConfig, type Config } from "./config";
import { addedDependencies, defaultNpmRegistryIsPrivate, manifestKind, privateNpmScopes, type Dependency } from "./deps";
import { isAgentConfig, scanAgentConfig } from "./agentconfig";
import { addedLines } from "./diff";
import { matchesAny } from "./glob";
import { MCP_CONFIG, mcpPackages, scanMcpConfig } from "./mcp";
import { checkPackages, isAllowed } from "./packages";
import { ALLOW_MARKER, CONFIG_FILE } from "./product";
import type { Lookup } from "./registry";
import { addedRegistries, configuredRegistryHosts, scanInstallScripts, scanLockfile } from "./scripts";
import { scanEnvFiles, scanSecrets } from "./secrets";
import { lookalike } from "./typos";
import type { ChangeSource, Finding, Severity } from "./types";
import { scanUnicode } from "./unicode";
import { isWorkflow, scanWorkflow } from "./workflows";

export interface RunOptions {
  lookup: Lookup;
  /** Skip registry lookups (new packages are listed as unchecked warnings). */
  offline?: boolean;
  /** Use this config instead of reading the repo's. */
  config?: Config;
  now?: Date;
}

export interface Report {
  findings: Finding[];
  /** Config problems and notices, shown above the findings. */
  notices: string[];
  config: Config;
  filesChecked: number;
  packagesChecked: number;
}

const readsWholeFile = (f: string) => !!manifestKind(f) || MCP_CONFIG.test(f) || isAgentConfig(f) || isWorkflow(f);

/**
 * Runs every check on a change. The config is read from *before* the change, so a pull request
 * (or an agent) cannot switch off the checks that judge it.
 */
export async function run(src: ChangeSource, opts: RunOptions): Promise<Report> {
  const notices: string[] = [];
  let config = opts.config;
  if (!config) {
    const before = await src.readBefore(CONFIG_FILE);
    const after = await src.readAfter(CONFIG_FILE);
    const parsed = parseConfig(src.wholeTree ? after : before);
    config = parsed.config;
    notices.push(...parsed.warnings);
    if (!src.wholeTree && after !== before) notices.push(`${CONFIG_FILE} changed here. ${before === undefined ? "The default" : "The old"} settings were used; the new ones apply after merge.`);
  }

  const changed = (await src.changedFiles()).filter((f) => !matchesAny(f, config.ignorePaths));
  const lines = addedLines(await src.diff()).filter((l) => !matchesAny(l.file, config.ignorePaths));
  const lineText = new Map(lines.map((l) => [`${l.file}:${l.line}`, l.text]));

  const findings: Finding[] = [];
  if (config.checks.secrets) findings.push(...scanSecrets(lines));
  if (config.checks.envFiles) findings.push(...scanEnvFiles(changed));
  if (config.checks.unicode) findings.push(...scanUnicode(lines, config.rulesFiles));

  const deps: Dependency[] = [];
  for (const f of changed) {
    if (!readsWholeFile(f)) continue; // two git calls per file add up on a large change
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
    // A sibling in a monorepo may never be published; with a private default registry a miss proves nothing.
    const local = await src.localPackages?.();
    const privateNpm = defaultNpmRegistryIsPrivate(await src.readAfter(".npmrc"));
    for (const d of deps) if (d.ecosystem === "npm") Object.assign(d, { maybePrivate: privateNpm || undefined, local: local?.has(d.name) || undefined });
    if (opts.offline) {
      for (const d of deps) {
        if (d.local || isAllowed(d, config.packages.allow, privateNpmScopes(await src.readAfter(".npmrc")))) continue;
        const like = lookalike(d.ecosystem, d.name);
        findings.push(
          like
            ? { check: "package", rule: "package-lookalike", severity: "warn", file: d.file, line: d.line, message: `${d.ecosystem} package "${d.name}" looks like a typo of the popular "${like}" (not looked up: offline)`, hint: `If you meant "${like}", fix the name.` }
            : { check: "package", rule: "package-unchecked", severity: "warn", file: d.file, line: d.line, message: `new ${d.ecosystem} package "${d.name}" not checked (offline)` },
        );
      }
    } else {
      const npmrc = await src.readAfter(".npmrc");
      findings.push(...(await checkPackages(deps, config, opts.lookup, privateNpmScopes(npmrc), opts.now)));
    }
  }

  const silenced: Finding[] = [];
  const kept = findings.filter((f) => {
    if (f.fingerprint && config.allowSecrets.includes(f.fingerprint)) return false;
    const text = f.line !== undefined ? lineText.get(`${f.file}:${f.line}`) : undefined;
    if (!text || !ALLOW_MARKER.test(text)) return true;
    silenced.push(f);
    return false;
  });
  // The marker comes from the change itself, so an agent can write one. Never let it pass unseen.
  if (silenced.length) notices.push(`${silenced.length} finding${silenced.length === 1 ? "" : "s"} silenced by a watchlight:allow comment. Check: ${silenced.map((f) => `${f.rule} at ${f.file}:${f.line}`).join(", ")}`);
  kept.sort((a, b) => sevRank(b.severity) - sevRank(a.severity) || a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));
  return { findings: kept, notices, config, filesChecked: changed.length, packagesChecked: deps.length };
}

const sevRank = (s: Severity) => (s === "block" ? 2 : 1);

export function failed(report: Report): boolean {
  const { failOn } = report.config;
  if (failOn === "never") return false;
  return report.findings.some((f) => f.severity === "block" || (failOn === "warn" && f.severity === "warn"));
}
