// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/core/config";
import type { Report } from "../src/core/engine";
import { formatGithubAnnotations, formatMarkdown, formatSarif, formatText } from "../src/core/report";
import { eventRange, input } from "../src/cli/action";

const report: Report = {
  config: DEFAULT_CONFIG,
  notices: [],
  filesChecked: 2,
  packagesChecked: 1,
  findings: [
    { check: "secret", rule: "github-token", severity: "block", file: "src/a,b.ts", line: 4, column: 2, message: "github-token: ghp_****", hint: "Rotate it.", fingerprint: "abc123abc123" },
    { check: "package", rule: "package-new-or-rare", severity: "warn", file: "package.json", line: 9, message: 'npm package "x|y" is new' },
  ],
};

describe("formats", () => {
  it("text", () => {
    const t = formatText(report);
    expect(t).toContain("block src/a,b.ts:4:2");
    expect(t).toContain("1 blocking, 1 warning. Check failed.");
    expect(t).toContain("abc123abc123");
  });
  it("GitHub annotations escape commas in properties", () => {
    const a = formatGithubAnnotations(report).split("\n");
    expect(a[0]).toMatch(/^::error file=src\/a%2Cb.ts,line=4,col=2,title=Watchlight%3A github-token::github-token: ghp_\*\*\*\*%0ARotate it.$/);
    expect(a[1]).toMatch(/^::warning /);
  });
  it("markdown escapes table pipes", () => {
    const m = formatMarkdown(report);
    expect(m).toContain("## Watchlight: Blocked");
    expect(m).toContain("x\\|y");
  });
  it("valid SARIF", () => {
    const s = JSON.parse(formatSarif(report));
    expect(s.version).toBe("2.1.0");
    expect(s.runs[0].results[0]).toMatchObject({ ruleId: "github-token", level: "error" });
    expect(s.runs[0].tool.driver.rules).toHaveLength(2);
  });
});

describe("action helpers", () => {
  it("eventRange", () => {
    expect(eventRange("pull_request", { pull_request: { base: { sha: "a" }, head: { sha: "b" } } })).toEqual({ base: "a", head: "b" });
    expect(eventRange("push", { before: "a", after: "b" })).toEqual({ base: "a", head: "b" });
    expect(eventRange("push", { before: "0000000", after: "b" })).toBeUndefined();
    expect(eventRange("merge_group", { merge_group: { base_sha: "a", head_sha: "b" } })).toEqual({ base: "a", head: "b" });
    expect(eventRange("workflow_dispatch", {})).toBeUndefined();
  });
  it("input", () => {
    expect(input("fail-on", { "INPUT_FAIL-ON": " warn " })).toBe("warn");
  });
});
