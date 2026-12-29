// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

/**
 * GitHub Action entry. Reads inputs from INPUT_* variables and the event payload directly,
 * so the bundle has no runtime dependencies.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { failed, run } from "../core/engine";
import { hasCommit, hasMergeBase, rangeSource, repoRoot, treeSource } from "../core/git";
import { PRODUCT } from "../core/product";
import { registryLookup } from "../core/registry";
import { formatGithubAnnotations, formatMarkdown, formatSarif, formatText } from "../core/report";
import type { ChangeSource } from "../core/types";

export function input(name: string, env = process.env): string {
  return (env[`INPUT_${name.replace(/ /g, "_").toUpperCase()}`] ?? "").trim();
}

export interface Range {
  base: string;
  head: string;
}

/** Base and head commits for the event that triggered the workflow. */
export function eventRange(eventName: string, payload: any): Range | undefined {
  if (eventName === "pull_request" || eventName === "pull_request_target") {
    const pr = payload?.pull_request;
    if (pr?.base?.sha && pr?.head?.sha) return { base: pr.base.sha, head: pr.head.sha };
  }
  if (eventName === "merge_group") {
    const mg = payload?.merge_group;
    if (mg?.base_sha && mg?.head_sha) return { base: mg.base_sha, head: mg.head_sha };
  }
  if (eventName === "push" && payload?.before && payload?.after && !/^0+$/.test(payload.before)) {
    return { base: payload.before, head: payload.after };
  }
  return undefined;
}

function setOutput(name: string, value: string) {
  const file = process.env.GITHUB_OUTPUT;
  if (file) appendFileSync(file, `${name}=${value}\n`);
}

async function ensureCommit(root: string, sha: string) {
  if (await hasCommit(root, sha)) return;
  // actions/checkout fetches one commit by default; fetch the others so the diff can be computed.
  execFileSync("git", ["fetch", "--no-tags", "--quiet", "--depth=200", "origin", sha], { cwd: root, stdio: "inherit" });
}

/**
 * The point where the branch left its base must be here too. Without it, changes made on the base since then
 * would look like changes in the pull request. Long-lived branches need more history than the first fetch got.
 */
async function ensureMergeBase(root: string, r: Range) {
  for (const depth of ["--deepen=1000", "--unshallow"]) {
    if (await hasMergeBase(root, r.base, r.head)) return;
    try {
      execFileSync("git", ["fetch", "--no-tags", "--quiet", depth, "origin", r.base, r.head], { cwd: root, stdio: "inherit" });
    } catch {
      return; // already complete: the two share no history
    }
  }
}

/** One of a few words, or an error: a typo in a setting must not quietly change what the check does. */
export function choice<T extends string>(name: string, allowed: T[], env = process.env): T | undefined {
  const v = input(name, env).toLowerCase();
  if (!v) return undefined;
  if (!allowed.includes(v as T)) throw new Error(`${name} must be ${allowed.join(", ")}; got "${v}"`);
  return v as T;
}

async function main(): Promise<number> {
  const mode = choice("mode", ["diff", "scan"]);
  const failOn = choice("fail-on", ["block", "warn", "never"]);
  const offline = choice("offline", ["true", "false"]) === "true";
  // In a job that runs in a container the files belong to another user, and git refuses to read them.
  Object.assign(process.env, { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "safe.directory", GIT_CONFIG_VALUE_0: "*" });
  const root = await repoRoot(process.env.GITHUB_WORKSPACE || process.cwd());
  const eventName = process.env.GITHUB_EVENT_NAME ?? "";
  const payload = process.env.GITHUB_EVENT_PATH ? JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")) : {};
  let range = input("base") ? { base: input("base"), head: input("head") || "HEAD" } : eventRange(eventName, payload);

  if (range && mode !== "scan") {
    try {
      await ensureCommit(root, range.base);
      await ensureCommit(root, range.head);
      await ensureMergeBase(root, range);
    } catch (e) {
      // After a force push the previous commit is gone from the server.
      if (eventName !== "push" || input("base")) throw e;
      range = undefined;
    }
  }

  let src: ChangeSource;
  if (mode === "scan" || !range) {
    if (!range && mode !== "scan") console.log(`${PRODUCT}: no base commit for a "${eventName}" event, so checking every tracked file.`);
    src = treeSource(root);
  } else {
    src = rangeSource(root, range.base, range.head);
  }

  const report = await run(src, { lookup: registryLookup(), offline });
  if (failOn) report.config.failOn = failOn;

  console.log(formatText(report));
  const annotations = formatGithubAnnotations(report);
  if (annotations) console.log(annotations);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, formatMarkdown(report) + "\n");
  const sarifFile = input("sarif-file");
  if (sarifFile) writeFileSync(sarifFile, formatSarif(report));

  const blocking = report.findings.filter((f) => f.severity === "block").length;
  setOutput("blocking", String(blocking));
  setOutput("warnings", String(report.findings.length - blocking));
  setOutput("failed", String(failed(report)));
  return failed(report) ? 1 : 0;
}

if (require.main === module) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      console.log(`::error title=${PRODUCT}::${(e as Error).message}`);
      process.exit(2);
    },
  );
}
