// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { failed, run } from "../src/core/engine";
import type { Lookup } from "../src/core/registry";
import { fake, memorySource } from "./helpers";

const lookup: Lookup = async (d) => ({ exists: d.name !== "made-up-pkg" });
const pkg = (deps: Record<string, string>) => JSON.stringify({ name: "x", dependencies: deps }, null, 2);

describe("run", () => {
  it("combines every check and sorts blocks first", async () => {
    const src = memorySource({
      before: { "package.json": pkg({ react: "^19" }) },
      after: {
        "package.json": pkg({ react: "^19", "made-up-pkg": "^1" }),
        "src/a.ts": `export const k = "${fake.github()}";`,
        ".env": "X=1",
        "CLAUDE.md": "rule\u200b",
      },
    });
    const r = await run(src, { lookup });
    expect(r.findings.map((f) => f.rule)).toEqual(["hidden-unicode-rules-file", "package-missing", "github-token", "env-file-committed"]);
    expect(failed(r)).toBe(true);
    expect(r.packagesChecked).toBe(1);
  });

  it("honours an allow comment on the line", async () => {
    const src = memorySource({ after: { "a.ts": `const k = "${fake.github()}"; // watchlight:allow test key` } });
    const r = await run(src, { lookup });
    expect(r.findings).toEqual([]);
    expect(r.notices[0]).toMatch(/1 finding silenced by a watchlight:allow comment.*github-token at a\.ts:1/);
  });

  it("reads config from before the change, so a PR cannot turn checks off", async () => {
    const src = memorySource({
      before: { ".watchlight.json": "{}" },
      after: { ".watchlight.json": JSON.stringify({ checks: { secrets: false } }), "a.ts": fake.aws() },
    });
    const r = await run(src, { lookup });
    expect(r.findings.map((f) => f.rule)).toEqual(["aws-access-key"]);
    expect(r.notices[0]).toMatch(/changed here\. The old settings/);
  });

  it("does not let a change bring the first settings file and judge itself by it", async () => {
    const src = memorySource({ after: { ".watchlight.json": JSON.stringify({ checks: { secrets: false }, failOn: "never" }), "a.ts": fake.aws() } });
    const r = await run(src, { lookup });
    expect(failed(r)).toBe(true);
    expect(r.notices[0]).toMatch(/The default settings were used/);
    // A scan of the whole repo has no "before", so it uses the file that is there.
    expect((await run({ ...src, wholeTree: true }, { lookup })).findings).toEqual([]);
  });

  it("packages of a monorepo and private registries", async () => {
    const after = { "a/package.json": pkg({ "made-up-pkg": "^1" }) };
    const rules = async (s: ReturnType<typeof memorySource>) => (await run(s, { lookup })).findings.map((f) => `${f.rule} ${f.severity}`);
    expect(await rules(memorySource({ after }))).toEqual(["package-missing block"]);
    expect(await rules({ ...memorySource({ after }), localPackages: async () => new Set(["made-up-pkg"]) })).toEqual([]);
    expect(await rules(memorySource({ after: { ...after, ".npmrc": "registry=https://npm.acme.example/\n" } }))).toEqual(["registry-changed warn", "package-missing warn"]);
  });

  it("applies ignorePaths and allowSecrets", async () => {
    const first = await run(memorySource({ after: { "a.ts": fake.aws() } }), { lookup });
    const fp = first.findings[0]!.fingerprint!;
    const src = memorySource({
      before: { ".watchlight.json": JSON.stringify({ ignorePaths: ["fixtures/**"], allowSecrets: [fp] }) },
      after: { "fixtures/k.txt": fake.github(), "a.ts": fake.aws() },
    });
    expect((await run(src, { lookup })).findings).toEqual([]);
  });

  it("offline mode lists new packages as unchecked warnings", async () => {
    const r = await run(memorySource({ after: { "requirements.txt": "requests\n" } }), { lookup, offline: true });
    expect(r.findings[0]).toMatchObject({ rule: "package-unchecked", severity: "warn" });
    expect(failed(r)).toBe(false);
  });

  it("runs the agent settings, workflow, install script and lockfile checks", async () => {
    const src = memorySource({
      after: {
        ".claude/settings.json": JSON.stringify({ permissions: { defaultMode: "bypassPermissions" } }),
        ".github/workflows/t.yml": ["on: issues", "jobs:", "  a:", "    steps:", '      - run: echo "${{ github.event.issue.body }}"'].join("\n"),
        "package.json": JSON.stringify({ name: "x", scripts: { postinstall: "node x.js" } }),
        "package-lock.json": '{ "resolved": "https://npm.evil.example/a/-/a-1.tgz" }',
      },
    });
    const rules = (await run(src, { lookup })).findings.map((f) => f.rule).sort();
    expect(rules).toEqual(["agent-bypass-permissions", "install-script-added", "lockfile-unknown-host", "workflow-script-injection"]);
  });

  it("each new check can be switched off from the base config", async () => {
    const off = JSON.stringify({ checks: { agentConfig: false, workflows: false, installScripts: false, lockfiles: false } });
    const src = memorySource({
      before: { ".watchlight.json": off },
      after: {
        ".watchlight.json": off,
        ".claude/settings.json": JSON.stringify({ permissions: { defaultMode: "bypassPermissions" } }),
        "package.json": JSON.stringify({ name: "x", scripts: { postinstall: "node x.js" } }),
      },
    });
    expect((await run(src, { lookup })).findings).toEqual([]);
  });

  it("offline mode still names look-alikes and skips allow-listed packages", async () => {
    const src = memorySource({ before: { ".watchlight.json": '{"packages":{"allow":["internal-*"]}}' }, after: { "requirements.txt": "reqeusts\ninternal-tools\n" } });
    const r = await run(src, { lookup, offline: true });
    expect(r.findings.map((f) => [f.rule, f.message.includes('"requests"')])).toEqual([["package-lookalike", true]]);
  });

  it("failOn warn and never", async () => {
    const r = await run(memorySource({ before: { ".watchlight.json": '{"failOn":"warn"}' }, after: { ".env": "A=1" } }), { lookup });
    expect(failed(r)).toBe(true);
    r.config.failOn = "never";
    expect(failed(r)).toBe(false);
  });
});
