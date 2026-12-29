// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { eventRange, input } from "../src/cli/action";

describe("eventRange", () => {
  it("pull requests use base and head commits", () => {
    expect(eventRange("pull_request", { pull_request: { base: { sha: "b" }, head: { sha: "h" } } })).toEqual({ base: "b", head: "h" });
    expect(eventRange("pull_request_target", { pull_request: { base: { sha: "b" }, head: { sha: "h" } } })).toEqual({ base: "b", head: "h" });
  });
  it("merge queues and pushes", () => {
    expect(eventRange("merge_group", { merge_group: { base_sha: "b", head_sha: "h" } })).toEqual({ base: "b", head: "h" });
    expect(eventRange("push", { before: "a1", after: "b2" })).toEqual({ base: "a1", head: "b2" });
  });
  it("a new branch push or an unknown event has no range", () => {
    expect(eventRange("push", { before: "0000000000", after: "b2" })).toBeUndefined();
    expect(eventRange("schedule", {})).toBeUndefined();
  });
});

describe("input", () => {
  it("reads INPUT_ variables the way the runner sets them", () => {
    expect(input("fail-on", { "INPUT_FAIL-ON": " warn " })).toBe("warn");
    expect(input("sarif-file", {})).toBe("");
  });
});
