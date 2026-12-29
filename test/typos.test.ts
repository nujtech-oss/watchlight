// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { editDistance, lookalike } from "../src/core/typos";

describe("editDistance", () => {
  it("counts swaps as one edit", () => {
    expect(editDistance("reqeusts", "requests")).toBe(1);
    expect(editDistance("abc", "abc")).toBe(0);
    expect(editDistance("kitten", "sitting", 5)).toBe(3);
    expect(editDistance("a", "abcdef", 2)).toBe(3);
  });
});

describe("lookalike", () => {
  it.each([
    ["pypi", "reqeusts", "requests"],
    ["pypi", "beautifulsoup5", "beautifulsoup4"],
    ["npm", "expres", "express"],
    ["npm", "react_dom", "react-dom"],
    ["npm", "@anthropic/sdk", "@anthropic-ai/sdk"],
    ["crates", "serde_jsom", "serde_json"],
  ] as const)("%s %s looks like %s", (eco, name, want) => {
    expect(lookalike(eco, name)).toBe(want);
  });
  it("leaves popular names, short names and unrelated names alone", () => {
    expect(lookalike("npm", "react-dom")).toBeUndefined();
    expect(lookalike("npm", "preact")).toBeUndefined();
    expect(lookalike("npm", "zox")).toBeUndefined();
    expect(lookalike("npm", "left-pad")).toBeUndefined();
    expect(lookalike("npm", "@types/expres")).toBeUndefined();
    expect(lookalike("go", "github.com/x/y")).toBeUndefined();
  });
});
