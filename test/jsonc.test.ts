// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { parseJsonc, stripJsonc } from "../src/core/jsonc";

describe("parseJsonc", () => {
  it("accepts line and block comments and trailing commas", () => {
    const text = '{\n  // a comment\n  "a": 1, /* inline */\n  "b": [1, 2,],\n}\n';
    expect(parseJsonc(text)).toEqual({ a: 1, b: [1, 2] });
  });
  it("leaves comment-like and comma-like text inside strings alone", () => {
    expect(parseJsonc('{"url": "https://x.dev/a", "s": "a,]", "t": "/* no */", "q": "say \\"hi\\" // there"}')).toEqual({ url: "https://x.dev/a", s: "a,]", t: "/* no */", q: 'say "hi" // there' });
  });
  it("keeps line numbers", () => {
    const text = '{\n/* one\ntwo */\n"a": 1\n}';
    expect(stripJsonc(text).split("\n")).toHaveLength(text.split("\n").length);
  });
  it("skips a byte-order mark and still throws on broken JSON", () => {
    expect(parseJsonc('﻿{"a":1}')).toEqual({ a: 1 });
    expect(() => parseJsonc("{")).toThrow();
  });
});
