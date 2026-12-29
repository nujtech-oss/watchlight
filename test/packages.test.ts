// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/core/config";
import type { Dependency } from "../src/core/deps";
import { checkPackages, isAllowed } from "../src/core/packages";
import type { Lookup } from "../src/core/registry";
import { goEscape } from "../src/core/registry";

const now = new Date("2026-12-07T12:00:00Z");
const dep = (name: string, ecosystem: Dependency["ecosystem"] = "npm"): Dependency => ({ ecosystem, name, file: "package.json", line: 3 });
const table: Record<string, Awaited<ReturnType<Lookup>>> = {
  react: { exists: true, createdAt: new Date("2013-05-29"), weeklyDownloads: 40_000_000 },
  "fresh-pkg": { exists: true, createdAt: new Date("2026-12-05"), weeklyDownloads: 3 },
  expres: { exists: true, createdAt: new Date("2026-12-01"), weeklyDownloads: 12 },
  "fork-of-axios": { exists: true, createdAt: new Date("2015-01-01"), weeklyDownloads: 900_000 },
  axois: { exists: true, createdAt: new Date("2015-01-01"), weeklyDownloads: 50_000 },
};
const lookup: Lookup = async (d) => {
  if (d.name === "flaky") throw new Error("timeout");
  return table[d.name] ?? { exists: false };
};

describe("checkPackages", () => {
  it("blocks a package that does not exist", async () => {
    const f = await checkPackages([dep("react"), dep("react-auth-helperz")], DEFAULT_CONFIG, lookup, [], now);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ rule: "package-missing", severity: "block", line: 3 });
  });

  it("warns on a brand-new, rarely used package", async () => {
    const f = await checkPackages([dep("fresh-pkg")], DEFAULT_CONFIG, lookup, [], now);
    expect(f[0]).toMatchObject({ rule: "package-new-or-rare", severity: "warn" });
    expect(f[0]!.message).toContain("2 days ago");
    expect(f[0]!.message).toContain("3 downloads");
  });

  it("warns, never blocks, when the registry cannot be reached", async () => {
    expect((await checkPackages([dep("flaky")], DEFAULT_CONFIG, lookup, [], now))[0]).toMatchObject({ rule: "package-unchecked", severity: "warn" });
  });

  it("only warns for a missing Go module on a private host", async () => {
    const f = await checkPackages([dep("corp.example.com/lib", "go"), dep("github.com/nope/nope", "go")], DEFAULT_CONFIG, lookup, [], now);
    expect(f.map((x) => x.severity).sort()).toEqual(["block", "warn"]);
  });

  it("skips allow-listed names and private scopes", async () => {
    const cfg = { ...DEFAULT_CONFIG, packages: { ...DEFAULT_CONFIG.packages, allow: ["internal-*", "go:corp.example.com/*"] } };
    const f = await checkPackages([dep("internal-ui"), dep("@acme/x"), dep("corp.example.com/lib", "go")], cfg, lookup, ["@acme"], now);
    expect(f).toEqual([]);
  });
});

describe("look-alike names", () => {
  it("adds a did-you-mean to a missing package", async () => {
    const f = await checkPackages([dep("reqeusts", "pypi")], DEFAULT_CONFIG, lookup, [], now);
    expect(f[0]!.message).toContain('Did you mean "requests"?');
  });
  it("warns on an existing package one letter from a popular one, with its age", async () => {
    const f = await checkPackages([dep("expres")], DEFAULT_CONFIG, lookup, [], now);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ rule: "package-lookalike", severity: "warn" });
    expect(f[0]!.message).toContain('"express"');
    expect(f[0]!.message).toContain("6 days ago");
  });
  it("stays quiet when the look-alike is itself widely used", async () => {
    expect(await checkPackages([dep("axois")], DEFAULT_CONFIG, lookup, [], now)).toEqual([]);
  });
});

describe("isAllowed", () => {
  it("ecosystem prefixes only apply to their ecosystem", () => {
    expect(isAllowed(dep("x", "pypi"), ["npm:x"], [])).toBe(false);
    expect(isAllowed(dep("x", "npm"), ["npm:x"], [])).toBe(true);
  });
});

describe("goEscape", () => {
  it("escapes capitals", () => {
    expect(goEscape("github.com/BurntSushi/toml")).toBe("github.com/!burnt!sushi/toml");
  });
});
