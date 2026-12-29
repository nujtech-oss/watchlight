// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { main } from "../src/cli/main";
import { run } from "../src/core/engine";
import { parseNameStatus, rangeSource, stagedSource, treeSource } from "../src/core/git";
import type { Lookup } from "../src/core/registry";
import { fake } from "./helpers";

const lookup: Lookup = async () => ({ exists: true });

function repo(): { dir: string; sh: (...a: string[]) => string; write: (p: string, t: string) => void } {
  const dir = mkdtempSync(join(tmpdir(), "watchlight-"));
  const sh = (...a: string[]) => execFileSync("git", a, { cwd: dir, encoding: "utf8" });
  sh("init", "-q", "-b", "main");
  sh("config", "user.email", "t@example.com");
  sh("config", "user.name", "T");
  sh("config", "commit.gpgsign", "false");
  const write = (p: string, t: string) => {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), t);
  };
  write("README.md", "hi\n");
  write("package.json", JSON.stringify({ dependencies: { react: "^19" } }, null, 2) + "\n");
  sh("add", ".");
  sh("commit", "-qm", "init");
  return { dir, sh, write };
}

describe("ways to hide a change", () => {
  it("a file marked as not diffable is still read", async () => {
    const { dir, sh, write } = repo();
    write(".gitattributes", "*.ts -diff\n");
    write("a.ts", `x\n${fake.aws()}\n`);
    writeFileSync(join(dir, "b.ts"), Buffer.from(`\0\0${fake.aws()}`)); // really binary
    sh("add", ".");
    expect((await run(stagedSource(dir), { lookup })).findings.map((f) => `${f.file}:${f.line}`)).toEqual(["a.ts:2"]);
  });
  it.each(["diff.mnemonicPrefix", "diff.noprefix"])("file names are right with %s", async (key) => {
    const { dir, sh, write } = repo();
    sh("config", key, "true");
    write("b/CLAUDE.md", "a\u200bb\n");
    sh("add", ".");
    expect((await run(stagedSource(dir), { lookup })).findings.map((f) => f.file)).toEqual(["b/CLAUDE.md"]);
  });
  it("a package named in the repo itself is known", async () => {
    const { dir, sh, write } = repo();
    write("packages/a/package.json", '{\n  "name": "sibling-a"\n}\n');
    sh("add", ".");
    expect([...(await stagedSource(dir).localPackages!())]).toEqual(["sibling-a"]);
    sh("commit", "-qm", "a");
    expect([...(await rangeSource(dir, "HEAD~1", "HEAD").localPackages!())]).toEqual(["sibling-a"]);
    expect([...(await treeSource(dir).localPackages!())]).toEqual(["sibling-a"]);
  });
  it.skipIf(process.platform === "win32")("a scan does not follow a link out of the repo", async () => {
    const { dir, sh } = repo();
    const outside = mkdtempSync(join(tmpdir(), "watchlight-out-"));
    writeFileSync(join(outside, "k"), fake.aws());
    symlinkSync(join(outside, "k"), join(dir, "link"));
    sh("add", ".");
    expect((await run(treeSource(dir), { lookup })).findings).toEqual([]);
  });
  it("the hook of a linked worktree goes where git looks for it", async () => {
    const { dir, sh } = repo();
    const wt = `${dir}-wt`;
    sh("worktree", "add", "-q", wt);
    expect(await main(["install-hook"], wt)).toBe(0);
    expect(existsSync(join(dir, ".git", "hooks", "pre-commit"))).toBe(true);
  });
});

describe("git sources (real repos)", () => {
  it("staged: sees only what is staged, with correct line numbers", async () => {
    const { dir, sh, write } = repo();
    write("README.md", "hi\nline two\n" + fake.github() + "\n");
    write("unstaged.ts", fake.aws());
    sh("add", "README.md");
    const r = await run(stagedSource(dir), { lookup });
    expect(r.findings.map((f) => [f.rule, f.file, f.line])).toEqual([["github-token", "README.md", 3]]);
  });

  it("staged: new dependencies compare against HEAD", async () => {
    const { dir, sh, write } = repo();
    write("package.json", JSON.stringify({ dependencies: { react: "^19", "nope-pkg": "1" } }, null, 2) + "\n");
    sh("add", ".");
    const seen: string[] = [];
    await run(stagedSource(dir), { lookup: async (d) => (seen.push(d.name), { exists: true }) });
    expect(seen).toEqual(["nope-pkg"]);
  });

  it("range: compares a branch with its merge base", async () => {
    const { dir, sh, write } = repo();
    sh("checkout", "-qb", "agent/fix");
    write("CLAUDE.md", "Be careful\u202e.\n");
    sh("add", ".");
    sh("commit", "-qm", "agent change");
    sh("checkout", "-q", "main");
    write("main-only.ts", fake.aws());
    sh("add", ".");
    sh("commit", "-qm", "main moves on");
    const r = await run(rangeSource(dir, "main", "agent/fix"), { lookup });
    expect(r.findings.map((f) => f.file)).toEqual(["CLAUDE.md"]);
  });

  it("a renamed manifest is compared with its old self, so its packages are not new", async () => {
    const { dir, sh } = repo();
    mkdirSync(join(dir, "web"));
    sh("mv", "package.json", "web/package.json");
    const seen: string[] = [];
    const r = await run(stagedSource(dir), { lookup: async (d) => (seen.push(d.name), { exists: true }) });
    expect(seen).toEqual([]);
    expect(r.filesChecked).toBe(1);
  });

  it("tree: scans every tracked file", async () => {
    const { dir, sh, write } = repo();
    write(".cursor/rules/a.mdc", "x\u200by\n");
    sh("add", ".");
    sh("commit", "-qm", "rules");
    const r = await run(treeSource(dir), { lookup });
    expect(r.findings.map((f) => f.file)).toEqual([".cursor/rules/a.mdc"]);
    expect(r.packagesChecked).toBe(1); // react, treated as new
  });
});

describe("parseNameStatus", () => {
  it("maps renames to their old path", () => {
    expect(parseNameStatus("M\0a.ts\0R087\0old.json\0new.json\0A\0b.ts\0")).toEqual({ files: ["a.ts", "new.json", "b.ts"], renames: new Map([["new.json", "old.json"]]) });
  });
});

describe("CLI", () => {
  it("init writes a starter config once", async () => {
    const { dir } = repo();
    expect(await main(["init"], dir)).toBe(0);
    expect(readFileSync(join(dir, ".watchlight.json"), "utf8")).toContain('"failOn": "block"');
    expect(await main(["init"], dir)).toBe(2);
    expect(await main(["init", "--force"], dir)).toBe(0);
  });

  it("rejects a bad --fail-on before doing any work", async () => {
    const { dir } = repo();
    expect(await main(["staged", "--fail-on", "sometimes"], dir)).toBe(2);
  });

  it("exit codes and json output", async () => {
    const { dir, sh, write } = repo();
    expect(await main(["staged", "--offline"], dir)).toBe(0);
    write("a.ts", fake.stripe());
    sh("add", ".");
    const out = join(dir, "report.json");
    expect(await main(["staged", "--offline", "--output", out], dir)).toBe(1);
    expect(JSON.parse(readFileSync(out, "utf8")).findings[0].rule).toBe("stripe-live-key");
    expect(await main(["staged", "--offline", "--fail-on", "never"], dir)).toBe(0);
    expect(await main(["bogus"], dir)).toBe(2);
  });

  it("scan --fix strips hidden characters from rules files", async () => {
    const { dir, sh, write } = repo();
    write("AGENTS.md", "Use pnpm.\u200b\u2063\n");
    sh("add", ".");
    sh("commit", "-qm", "agents");
    expect(await main(["scan", "--fix", "--offline"], dir)).toBe(0);
    expect(readFileSync(join(dir, "AGENTS.md"), "utf8")).toBe("Use pnpm.\n");
  });

  it("install-hook writes an executable hook and will not clobber another", async () => {
    const { dir } = repo();
    expect(await main(["install-hook"], dir)).toBe(0);
    const hook = join(dir, ".git", "hooks", "pre-commit");
    expect(existsSync(hook)).toBe(true);
    if (process.platform !== "win32") expect(statSync(hook).mode & 0o111).toBeTruthy();
    expect(await main(["install-hook"], dir)).toBe(0);
    writeFileSync(hook, "#!/bin/sh\necho mine\n");
    expect(await main(["install-hook"], dir)).toBe(2);
    expect(await main(["install-hook", "--force"], dir)).toBe(0);
  });
});
