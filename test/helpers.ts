// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import type { AddedLine, ChangeSource } from "../src/core/types";

/**
 * Fake secrets are assembled at run time, so this repo never holds a string that a
 * secret scanner (including GitHub push protection) would flag.
 */
export const fake = {
  github: () => "gh" + "p_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8",
  aws: () => "AK" + "IA" + "Q3EGRZ7XN2MBT4PL",
  anthropic: () => "sk-" + "ant-" + "api03-" + "Zx9Yw8Vu7Ts6Rq5Po4Nm3Lk2Ji1Hg0Fe",
  openai: () => "sk-" + "proj-" + "Ab12Cd34Ef56Gh78Ij90Kl12Mn34Op56Qr78",
  npm: () => "np" + "m_" + "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8",
  stripe: () => "sk" + "_live_" + "51Hc2RkL9vQzX8yW7uT6sR5q",
};

/** Deterministic filler from a character set, so fake tokens have the right shape. */
export function fill(chars: string, n: number, seed = 7): string {
  let out = "";
  let x = seed;
  for (let i = 0; i < n; i++) {
    x = (x * 1103515245 + 12345) % 2147483648;
    out += chars[x % chars.length];
  }
  return out;
}
export const ALNUM = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz0123456789";
export const HEX = "0123456789abcdef";

export const line = (file: string, text: string, n = 1): AddedLine => ({ file, line: n, text });

/** Unified diff that adds `lines` to `file`. */
export function addDiff(file: string, lines: string[]): string {
  return [`diff --git a/${file} b/${file}`, "--- /dev/null", `+++ b/${file}`, `@@ -0,0 +1,${lines.length} @@`, ...lines.map((l) => "+" + l)].join("\n");
}

export function memorySource(files: { before?: Record<string, string>; after: Record<string, string> }): ChangeSource {
  const before = files.before ?? {};
  const changed = Object.keys(files.after).filter((f) => files.after[f] !== before[f]);
  return {
    diff: async () =>
      changed
        .map((f) => {
          const old = new Set((before[f] ?? "").split("\n"));
          const added = files.after[f]!.split("\n").map((t, i) => ({ t, i })).filter(({ t }) => !old.has(t));
          return [`+++ b/${f}`, ...added.map(({ t, i }) => `@@ -0,0 +${i + 1},1 @@\n+${t}`)].join("\n");
        })
        .join("\n"),
    changedFiles: async () => changed,
    readBefore: async (p) => before[p],
    readAfter: async (p) => files.after[p],
  };
}
