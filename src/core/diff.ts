// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { createHash } from "node:crypto";
import type { AddedLine } from "./types";

/**
 * Added lines from a unified diff. Shared with Lamplighter's guards.
 * Hunk headers say how many lines follow, so an added line that itself starts with "++ " (and so
 * shows as "+++ ") is read as content, not as the next file's header.
 */
export function addedLines(diff: string): AddedLine[] {
  const out: AddedLine[] = [];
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
      if (raw.startsWith("\\")) continue; // "\ No newline at end of file"
      oldLeft = newLeft = 0; // malformed hunk: fall through and read this line as a header
    }
    if (raw.startsWith("+++ ")) {
      file = unquote(raw.slice(4).trim()).replace(/^b\//, "");
      continue;
    }
    if (raw.startsWith("--- ") || raw.startsWith("diff --git ")) continue;
    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw);
    if (hunk) {
      oldLeft = hunk[1] === undefined ? 1 : Number(hunk[1]);
      line = Number(hunk[2]);
      newLeft = hunk[3] === undefined ? 1 : Number(hunk[3]);
      continue;
    }
  }
  return out;
}

/** git quotes paths with unusual characters: "b/caf\303\251.md". */
function unquote(p: string): string {
  if (!p.startsWith('"')) return p;
  const bytes: number[] = [];
  const body = p.slice(1, -1);
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (c === "\\") {
      const next = body[i + 1]!;
      if (/[0-7]/.test(next)) {
        bytes.push(parseInt(body.slice(i + 1, i + 4), 8));
        i += 3;
      } else {
        const map: Record<string, string> = { n: "\n", t: "\t", '"': '"', "\\": "\\" };
        bytes.push((map[next] ?? next).charCodeAt(0));
        i++;
      }
    } else bytes.push(...Buffer.from(c));
  }
  return Buffer.from(bytes).toString("utf8");
}

/** Keep the first 4 characters of a secret so a finding can be logged safely. */
export function redact(s: string): string {
  return s.length <= 8 ? "****" : `${s.slice(0, 4)}${"*".repeat(Math.min(12, s.length - 4))}`;
}

export function fingerprint(s: string): string {
  return createHash("sha256").update(s).digest("hex").slice(0, 12);
}
