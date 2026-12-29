// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { failed, type Report } from "./engine";
import { CLI, PRODUCT, VERSION } from "./product";
import type { CheckId, Finding } from "./types";

const TITLES: Record<CheckId, string> = {
  secret: "Secrets",
  package: "Packages",
  unicode: "Hidden Unicode",
  "mcp-config": "MCP config",
  "env-file": "Env files",
  "agent-config": "Agent settings",
  workflow: "Workflows",
  "install-script": "Install scripts",
  lockfile: "Lockfiles",
};

/** A file name can hold anything, a line break included; it must not start a new line of output. */
const where = (f: Finding) => f.file.replace(/[\x00-\x1f\x7f]/g, "?") + (f.line ? `:${f.line}` + (f.column ? `:${f.column}` : "") : "");

export function formatText(r: Report, color = false): string {
  const c = (code: string, s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const out: string[] = [];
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

/** Escape per GitHub workflow command rules. */
function esc(s: string, prop = false): string {
  let r = s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  if (prop) r = r.replace(/:/g, "%3A").replace(/,/g, "%2C");
  return r;
}

export function formatGithubAnnotations(r: Report): string {
  return r.findings
    .map((f) => {
      const props = [`file=${esc(f.file, true)}`];
      if (f.line) props.push(`line=${f.line}`);
      if (f.column) props.push(`col=${f.column}`);
      props.push(`title=${esc(`${PRODUCT}: ${f.rule}`, true)}`);
      return `::${f.severity === "block" ? "error" : "warning"} ${props.join(",")}::${esc(f.message + (f.hint ? `\n${f.hint}` : ""))}`;
    })
    .join("\n");
}

const md = (s: string) => s.replace(/\s*\n\s*/g, " ").replace(/[|<>[\]!`]/g, (ch) => ({ "|": "\\|", "<": "&lt;", ">": "&gt;" })[ch] ?? `\\${ch}`);

/** One job summary for the pull request: the "one summary check" the spec asks for. */
export function formatMarkdown(r: Report): string {
  const b = r.findings.filter((f) => f.severity === "block").length;
  const w = r.findings.length - b;
  const out: string[] = [];
  const head = failed(r) ? "Blocked" : r.findings.length ? "Passed with warnings" : "All clear";
  out.push(`## ${PRODUCT}: ${head}`, "");
  out.push(`${r.filesChecked} file${r.filesChecked === 1 ? "" : "s"} and ${r.packagesChecked} new package${r.packagesChecked === 1 ? "" : "s"} checked. ${b} blocking, ${w} warning${w === 1 ? "" : "s"}.`, "");
  for (const n of r.notices) out.push(`> ${md(n)}`, "");
  const groups = new Map<CheckId, Finding[]>();
  for (const f of r.findings) groups.set(f.check, [...(groups.get(f.check) ?? []), f]);
  for (const [check, list] of groups) {
    out.push(`### ${TITLES[check]}`, "", "| | Where | What |", "| --- | --- | --- |");
    for (const f of list) out.push(`| ${f.severity === "block" ? "Block" : "Warn"} | <code>${md(where(f))}</code> | ${md(f.message)}${f.hint ? `<br><sub>${md(f.hint)}</sub>` : ""} |`);
    out.push("");
  }
  out.push(`<sub>${PRODUCT} ${VERSION}, powered by Nujtech</sub>`);
  return out.join("\n");
}

/** SARIF 2.1.0, for GitHub code scanning and for audit evidence. */
export function formatSarif(r: Report): string {
  const rules = [...new Map(r.findings.map((f) => [f.rule, f])).values()].map((f) => ({
    id: f.rule,
    shortDescription: { text: `${TITLES[f.check]}: ${f.rule}` },
    help: f.hint ? { text: f.hint } : undefined,
    properties: { tags: ["security", "ai-agent"] },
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
                ...(f.line ? { region: { startLine: f.line, ...(f.column ? { startColumn: f.column } : {}) } } : {}),
              },
            },
          ],
          ...(f.fingerprint ? { partialFingerprints: { watchlight: f.fingerprint } } : {}),
        })),
      },
    ],
  };
  return JSON.stringify(sarif, null, 2);
}

export function formatJson(r: Report): string {
  return JSON.stringify({ tool: PRODUCT, version: VERSION, failed: failed(r), notices: r.notices, filesChecked: r.filesChecked, packagesChecked: r.packagesChecked, findings: r.findings }, null, 2);
}
