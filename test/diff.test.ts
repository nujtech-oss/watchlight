// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { addedLines, fingerprint, redact } from "../src/core/diff";

describe("addedLines", () => {
  it("tracks file names and new line numbers across hunks", () => {
    const diff = ["diff --git a/a.ts b/a.ts", "--- a/a.ts", "+++ b/a.ts", "@@ -1,2 +1,3 @@", " keep", "-old", "+new1", "+new2", "@@ -10 +11,0 @@", "-gone", "@@ -20,0 +21 @@", "+late"].join("\n");
    expect(addedLines(diff)).toEqual([
      { file: "a.ts", line: 2, text: "new1" },
      { file: "a.ts", line: 3, text: "new2" },
      { file: "a.ts", line: 21, text: "late" },
    ]);
  });

  it("does not treat a removed '+++' line or deleted files as additions", () => {
    const diff = ["--- a/x", "+++ /dev/null", "@@ -1 +0,0 @@", "-bye"].join("\n");
    expect(addedLines(diff)).toEqual([]);
  });

  it("reads an added line that starts with '++ ' as content, not a file header", () => {
    const diff = ["+++ b/a.c", "@@ -0,0 +1,2 @@", "+++ i;", "+-- j;", "+++ b/b.txt", "@@ -1 +1 @@", "-x", "+y"].join("\n");
    expect(addedLines(diff)).toEqual([
      { file: "a.c", line: 1, text: "++ i;" },
      { file: "a.c", line: 2, text: "-- j;" },
      { file: "b.txt", line: 1, text: "y" },
    ]);
  });

  it("reads a removed line that starts with '-- ' as content", () => {
    const diff = ["--- a/a.sql", "+++ b/a.sql", "@@ -1,2 +1 @@", "--- old comment", " keep", "@@ -5,0 +5 @@", "+new"].join("\n");
    expect(addedLines(diff)).toEqual([{ file: "a.sql", line: 5, text: "new" }]);
  });

  it("skips 'no newline' markers", () => {
    expect(addedLines(["+++ b/n", "@@ -1 +1 @@", "-a", "\\ No newline at end of file", "+b", "\\ No newline at end of file"].join("\n"))).toEqual([{ file: "n", line: 1, text: "b" }]);
  });

  it("decodes git-quoted paths", () => {
    const diff = ['+++ "b/caf\\303\\251.md"', "@@ -0,0 +1 @@", "+hi"].join("\n");
    expect(addedLines(diff)[0]?.file).toBe("café.md");
  });

  it("strips CR from CRLF files", () => {
    expect(addedLines("+++ b/w.txt\n@@ -0,0 +1 @@\n+hello\r")[0]?.text).toBe("hello");
  });
});

describe("redact and fingerprint", () => {
  it("keeps only the first four characters", () => {
    expect(redact("abcdefghijklmnop")).toBe("abcd" + "*".repeat(12));
    expect(redact("short")).toBe("****");
  });
  it("is stable and short", () => {
    expect(fingerprint("x")).toHaveLength(12);
    expect(fingerprint("x")).toBe(fingerprint("x"));
  });
});
