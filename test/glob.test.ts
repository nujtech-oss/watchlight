// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { globToRegExp, matchesAny } from "../src/core/glob";

describe("globToRegExp", () => {
  it.each([
    ["**/CLAUDE.md", "CLAUDE.md", true],
    ["**/CLAUDE.md", "pkg/a/CLAUDE.md", true],
    ["**/CLAUDE.md", "XCLAUDE.md", false],
    ["**/.cursor/rules/**", ".cursor/rules/a/b.mdc", true],
    ["test/fixtures/*", "test/fixtures/a.txt", true],
    ["test/fixtures/*", "test/fixtures/a/b.txt", false],
    ["*.{md,mdc}", "x.mdc", true],
    ["@acme/*", "@acme/ui", true],
    ["a?c", "abc", true],
  ])("%s vs %s", (g, p, want) => {
    expect(globToRegExp(g).test(p)).toBe(want);
  });
  it("matchesAny", () => {
    expect(matchesAny("x/y.ts", ["**/*.md", "x/**"])).toBe(true);
    expect(matchesAny("x/y.ts", [])).toBe(false);
  });
});
