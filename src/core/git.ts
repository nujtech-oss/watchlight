// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { execFile } from "node:child_process";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { ChangeSource } from "./types";

const run = promisify(execFile);

/** Runs git with an argument array (never a shell string). */
export async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", ["-c", "core.quotePath=false", ...args], { cwd, maxBuffer: 256 * 1024 * 1024, encoding: "utf8" });
  return stdout;
}

async function tryGit(cwd: string, args: string[]): Promise<string | undefined> {
  try {
    return await git(cwd, args);
  } catch {
    return undefined;
  }
}

/** `git diff --name-status -z` output to the changed paths and where renamed ones came from. */
export function parseNameStatus(out: string): { files: string[]; renames: Map<string, string> } {
  const parts = out.split("\0").filter((p) => p !== "");
  const files: string[] = [];
  const renames = new Map<string, string>();
  for (let i = 0; i < parts.length; i++) {
    const status = parts[i]!;
    if (/^[RC]/.test(status)) {
      const from = parts[++i]!;
      const to = parts[++i]!;
      files.push(to);
      if (status.startsWith("R")) renames.set(to, from);
    } else files.push(parts[++i]!);
  }
  return { files, renames };
}

function memo<T>(f: () => Promise<T>): () => Promise<T> {
  let p: Promise<T> | undefined;
  return () => (p ??= f());
}

/** Files larger than this are skipped by a full scan (generated bundles, data dumps). */
const MAX_SCAN_BYTES = 2 * 1024 * 1024;

/** Prefixes are set because a person's git settings (diff.mnemonicPrefix, diff.noprefix) change them. */
const DIFF = ["--no-color", "--no-ext-diff", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", "--unified=0", "--diff-filter=AMRT", "--find-renames"];

/** A whole file as added lines, in diff form. Binary and huge files give nothing. */
function asAdded(file: string, text: string | undefined): string[] {
  if (!text || text.length > MAX_SCAN_BYTES || text.includes("\0")) return [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return [`+++ b/${file}`, `@@ -0,0 +1,${lines.length} @@`, ...lines.map((l) => "+" + l)];
}

/**
 * The diff, plus the full text of files git only calls "binary". One `*.ts -diff` line in .gitattributes
 * would otherwise hide every change to those files from the checks.
 */
async function fullDiff(cwd: string, range: string[], readAfter: (p: string) => Promise<string | undefined>): Promise<string> {
  const [diff, stat] = await Promise.all([git(cwd, ["diff", ...range, ...DIFF]), git(cwd, ["diff", ...range, ...DIFF, "--no-renames", "--numstat", "-z"])]);
  const parts = [diff];
  for (const f of stat.split("\0")) if (f.startsWith("-\t-\t")) parts.push(...asAdded(f.slice(4), await readAfter(f.slice(4))));
  return parts.join("\n");
}

/** Names of the packages in the repo itself. In a monorepo they depend on each other and may never be published. */
async function localPackages(cwd: string, at: string[]): Promise<Set<string>> {
  const out = (await tryGit(cwd, ["grep", "-hE", ...at.filter((a) => a.startsWith("-")), "-e", '^[[:space:]{]*"name"[[:space:]]*:', ...at.filter((a) => !a.startsWith("-")), "--", "package.json", "*/package.json"])) ?? "";
  return new Set([...out.matchAll(/"name"\s*:\s*"([^"]+)"/g)].map((m) => m[1]!));
}

/** The staged change, for a pre-commit hook. */
export function stagedSource(cwd: string): ChangeSource {
  const status = memo(async () => parseNameStatus(await git(cwd, ["diff", "--cached", "--name-status", "--diff-filter=AMRT", "--find-renames", "-z"])));
  const readAfter = (p: string) => tryGit(cwd, ["show", `:${p}`]);
  return {
    diff: memo(() => fullDiff(cwd, ["--cached"], readAfter)),
    changedFiles: async () => (await status()).files,
    readBefore: async (p) => tryGit(cwd, ["show", `HEAD:${(await status()).renames.get(p) ?? p}`]),
    readAfter,
    localPackages: () => localPackages(cwd, ["--cached"]),
  };
}

/** Changes from the merge base of `base` and `head` to `head`, for a pull request. */
export function rangeSource(cwd: string, base: string, head: string): ChangeSource {
  const mergeBase = memo(async () => (await tryGit(cwd, ["merge-base", base, head]))?.trim() || base);
  const status = memo(async () => parseNameStatus(await git(cwd, ["diff", "--name-status", "--diff-filter=AMRT", "--find-renames", "-z", await mergeBase(), head])));
  const readAfter = (p: string) => tryGit(cwd, ["show", `${head}:${p}`]);
  return {
    diff: memo(async () => fullDiff(cwd, [await mergeBase(), head], readAfter)),
    changedFiles: async () => (await status()).files,
    readBefore: async (p) => tryGit(cwd, ["show", `${await mergeBase()}:${(await status()).renames.get(p) ?? p}`]),
    readAfter,
    localPackages: () => localPackages(cwd, [head]),
  };
}

/**
 * Every tracked file as if it were newly added: for a first run on an existing repo
 * (`watchlight scan`). Dependencies are treated as new too, so all of them are looked up.
 */
export function treeSource(cwd: string, paths?: string[]): ChangeSource {
  const files = memo(async () => {
    const out = (await git(cwd, ["ls-files", "-z", "--", ...(paths ?? [])])).split("\0").filter(Boolean);
    return out;
  });
  const read = async (p: string) => {
    try {
      // Links are not followed: one can point anywhere on the machine.
      return (await lstat(join(cwd, p))).isFile() ? await readFile(join(cwd, p), "utf8") : undefined;
    } catch {
      return undefined;
    }
  };
  return {
    diff: memo(async () => {
      const parts: string[] = [];
      for (const f of await files()) {
        parts.push(...asAdded(f, await read(f)));
      }
      return parts.join("\n");
    }),
    changedFiles: files,
    wholeTree: true,
    localPackages: () => localPackages(cwd, []),
    readBefore: async () => undefined,
    readAfter: read,
  };
}

export async function repoRoot(cwd: string): Promise<string> {
  return (await git(cwd, ["rev-parse", "--show-toplevel"])).trim();
}

export async function hasCommit(cwd: string, rev: string): Promise<boolean> {
  return (await tryGit(cwd, ["cat-file", "-e", `${rev}^{commit}`])) !== undefined;
}

export async function hasMergeBase(cwd: string, a: string, b: string): Promise<boolean> {
  return (await tryGit(cwd, ["merge-base", a, b])) !== undefined;
}
