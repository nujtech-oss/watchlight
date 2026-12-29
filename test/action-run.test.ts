// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

/** The bundled Action, run the way GitHub runs it: a shallow checkout and an event file. */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { beforeAll, describe, expect, it } from "vitest";
import { VERSION } from "../src/core/product";
import { fake } from "./helpers";

const T = mkdtempSync(join(tmpdir(), "watchlight-action-"));
const origin = join(T, "origin");
const bundle = join(T, "action.js");
const sh = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const put = (file: string, text: string) => writeFileSync(join(origin, file), text);
const commit = (msg: string) => {
  sh(origin, "add", "-A");
  sh(origin, "commit", "-qm", msg);
  return sh(origin, "rev-parse", "HEAD");
};
let base = "";
let head = "";

beforeAll(async () => {
  await build({ entryPoints: [join(__dirname, "..", "src", "cli", "action.ts")], bundle: true, platform: "node", format: "cjs", outfile: bundle, logLevel: "silent" });
  mkdirSync(origin);
  sh(origin, "init", "-q", "-b", "main");
  for (const [k, v] of [["user.email", "t@example.com"], ["user.name", "T"], ["uploadpack.allowAnySHA1InWant", "true"]]) sh(origin, "config", k!, v!);
  put("old.txt", `k = ${fake.stripe()}\n`);
  commit("start");
  sh(origin, "switch", "-qc", "pr");
  put("x.ts", `const k = "${fake.aws()}";\n`);
  head = commit("agent work");
  sh(origin, "switch", "-q", "main");
  // Main moves on for longer than the first fetch reaches, and drops the old key.
  put("old.txt", "clean\n");
  commit("remove key");
  for (let i = 0; i < 210; i++) sh(origin, "commit", "-q", "--allow-empty", "-m", `m${i}`);
  base = sh(origin, "rev-parse", "HEAD");
}, 60_000);

function runAction(event: string, payload: unknown, inputs: Record<string, string> = {}) {
  const dir = mkdtempSync(join(T, "w-"));
  execFileSync("git", ["clone", "-q", "--depth=1", pathToFileURL(origin).href, join(dir, "repo")]);
  writeFileSync(join(dir, "event.json"), JSON.stringify(payload));
  for (const f of ["out", "sum"]) writeFileSync(join(dir, f), "");
  const env = { ...process.env, GITHUB_WORKSPACE: join(dir, "repo"), GITHUB_EVENT_NAME: event, GITHUB_EVENT_PATH: join(dir, "event.json"), GITHUB_OUTPUT: join(dir, "out"), GITHUB_STEP_SUMMARY: join(dir, "sum"), ...inputs };
  const r = spawnSync(process.execPath, [bundle], { env, encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr, outputs: readFileSync(join(dir, "out"), "utf8"), summary: readFileSync(join(dir, "sum"), "utf8") };
}

describe("the Action on a shallow checkout", () => {
  it("reports the pull request's own change only, though main has moved far ahead", () => {
    const r = runAction("pull_request", { pull_request: { base: { sha: base }, head: { sha: head } } });
    expect(r.out).toContain("::error file=x.ts,line=1");
    expect(r.out).not.toContain("old.txt");
    expect(r.code).toBe(1);
    expect(r.outputs).toBe("blocking=1\nwarnings=0\nfailed=true\n");
    expect(r.summary).toContain("## Watchlight: Blocked");
  }, 60_000);
  it("fail-on never reports and passes; a typo in a setting is an error", () => {
    const pr = { pull_request: { base: { sha: base }, head: { sha: head } } };
    expect(runAction("pull_request", pr, { "INPUT_FAIL-ON": "never" }).code).toBe(0);
    const bad = runAction("pull_request", pr, { "INPUT_FAIL-ON": "nevr" });
    expect(bad.code).toBe(2);
    expect(bad.out).toMatch(/fail-on must be block, warn, never/);
  }, 60_000);
  it("checks the whole repo after a force push whose old commit is gone", () => {
    const r = runAction("push", { before: "1".repeat(40), after: base });
    expect(r.out).toMatch(/checking every tracked file/);
    expect(r.code).toBe(0);
  }, 60_000);
});

describe("the files GitHub and npm read", () => {
  const root = join(__dirname, "..");
  it("action.yml has no unquoted text that YAML would misread", () => {
    for (const l of readFileSync(join(root, "action.yml"), "utf8").split(/\r?\n/)) {
      const v = /^\s*[\w-]+: (.+)$/.exec(l)?.[1];
      if (v && !/^(['"]).*\1$/.test(v)) expect(v, l).not.toMatch(/: | #|^[@`%&*!|>[{]/);
    }
  });
  it("the version is the same everywhere", () => {
    expect(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version).toBe(VERSION);
  });
});
