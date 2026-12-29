// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { STARTER_CONFIG } from "../src/cli/main";
import { DEFAULT_CONFIG, parseConfig } from "../src/core/config";

describe("parseConfig", () => {
  it("defaults when there is no file", () => {
    expect(parseConfig(undefined)).toEqual({ config: DEFAULT_CONFIG, warnings: [] });
  });
  it("reads every field", () => {
    const { config, warnings } = parseConfig(
      JSON.stringify({ failOn: "warn", ignorePaths: ["fixtures/**"], rulesFiles: ["prompts/**"], allowSecrets: ["abc"], checks: { packages: false }, packages: { allow: ["@acme/*"], minAgeDays: 30, minWeeklyDownloads: 0 } }),
    );
    expect(warnings).toEqual([]);
    expect(config).toMatchObject({ failOn: "warn", ignorePaths: ["fixtures/**"], rulesFiles: ["prompts/**"], allowSecrets: ["abc"] });
    expect(config.checks.packages).toBe(false);
    expect(config.checks.secrets).toBe(true);
    expect(config.packages).toEqual({ allow: ["@acme/*"], minAgeDays: 30, minWeeklyDownloads: 0 });
  });
  it("warns on typos instead of applying them", () => {
    const { config, warnings } = parseConfig(JSON.stringify({ failon: "never", checks: { secret: false }, packages: { minAge: 1 } }));
    expect(config).toEqual(DEFAULT_CONFIG);
    expect(warnings).toHaveLength(3);
  });
  it("accepts comments and trailing commas", () => {
    const { config, warnings } = parseConfig('{\n  // strict\n  "failOn": "warn", /* why */\n  "checks": { "workflows": false, },\n}');
    expect(warnings).toEqual([]);
    expect(config.failOn).toBe("warn");
    expect(config.checks.workflows).toBe(false);
  });
  it("the starter config from watchlight init parses cleanly to the defaults", () => {
    expect(parseConfig(STARTER_CONFIG)).toEqual({ config: DEFAULT_CONFIG, warnings: [] });
  });
  it("rejects a config that is not an object", () => {
    expect(parseConfig("[]").warnings[0]).toMatch(/must be a JSON object/);
    expect(parseConfig("null").config).toEqual(DEFAULT_CONFIG);
  });
  it("survives broken JSON", () => {
    expect(parseConfig("{").warnings[0]).toMatch(/not valid JSON/);
  });
});

describe("schema/watchlight.schema.json", () => {
  it("lists every setting and every check the parser knows", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const schema = JSON.parse(readFileSync(join(__dirname, "..", "schema", "watchlight.schema.json"), "utf8"));
    expect(Object.keys(schema.properties).filter((k) => k !== "$schema").sort()).toEqual(Object.keys(DEFAULT_CONFIG).sort());
    expect(Object.keys(schema.properties.checks.properties).sort()).toEqual(Object.keys(DEFAULT_CONFIG.checks).sort());
    expect(Object.keys(schema.properties.packages.properties).sort()).toEqual(Object.keys(DEFAULT_CONFIG.packages).sort());
  });
});
