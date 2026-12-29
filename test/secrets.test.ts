// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { scanEnvFiles, scanSecrets } from "../src/core/secrets";
import { ALNUM, HEX, fake, fill, line } from "./helpers";

describe("scanSecrets", () => {
  it.each([
    ["github-token", fake.github()],
    ["aws-access-key", fake.aws()],
    ["anthropic-key", fake.anthropic()],
    ["openai-key", fake.openai()],
    ["npm-token", fake.npm()],
    ["stripe-live-key", fake.stripe()],
  ])("finds %s", (rule, secret) => {
    const f = scanSecrets([line("src/config.ts", `const key = "${secret}";`, 7)]);
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ rule, severity: "block", file: "src/config.ts", line: 7, column: 14 });
    expect(f[0]!.message).not.toContain(secret);
  });

  it("reports an Anthropic key once, not also as an OpenAI key", () => {
    const f = scanSecrets([line("a", fake.anthropic())]);
    expect(f.map((x) => x.rule)).toEqual(["anthropic-key"]);
  });

  it("skips documentation placeholders", () => {
    expect(scanSecrets([line("README.md", "AKIAIOSFODNN7EXAMPLE")])).toEqual([]);
    expect(scanSecrets([line("a", "postgres://app:${DB_PASSWORD}@db/app")])).toEqual([]);
  });

  it("warns on a database URL with a password and redacts only the password", () => {
    const f = scanSecrets([line("docker-compose.yml", "DATABASE_URL=postgres://app:hunter2hunter@db:5432/app")]); // watchlight:allow test value
    expect(f[0]).toMatchObject({ rule: "database-url-password", severity: "warn" });
    expect(f[0]!.message).toContain("hunt");
    expect(f[0]!.message).not.toContain("hunter2hunter");
  });

  it("finds a private key header", () => {
    const head = "-----BEGIN " + "OPENSSH PRIVATE KEY-----";
    const body = fill(ALNUM, 64);
    expect(scanSecrets([line("k.pem", head), line("k.pem", body, 2)])[0]?.rule).toBe("private-key-block");
    expect(scanSecrets([line("k.ts", `const k = "${head}\\n${body}";`)])[0]?.rule).toBe("private-key-block");
    expect(scanSecrets([line("k.ts", `"${head}\\n" +`), line("k.ts", `  "${body}\\n"`, 2)])).toHaveLength(1);
  });

  it("does not take code that looks for keys for a key", () => {
    const head = "-----BEGIN " + "PRIVATE KEY-----";
    expect(scanSecrets([line("a.sh", `case "$k" in "${head}"*) ;; *) exit 1 ;; esac`)])).toEqual([]);
    expect(scanSecrets([line("a.ts", `if (k.includes("${head}"))`), line("a.ts", "  return true;", 2)])).toEqual([]);
  });

  it("finds two different secrets on one line", () => {
    expect(scanSecrets([line("a", fake.github() + " " + fake.aws())])).toHaveLength(2);
  });
});

describe("rules added in hardening", () => {
  // Each token is assembled at run time from a prefix and filler, never stored whole.
  const cases: Array<[string, string]> = [
    ["openrouter-key", "sk-" + "or-v1-" + fill(HEX, 64)],
    ["gitlab-token", "gl" + "dt-" + fill(ALNUM, 20)],
    ["groq-key", "gs" + "k_" + fill(ALNUM, 52)],
    ["xai-key", "xa" + "i-" + fill(ALNUM, 80)],
    ["perplexity-key", "pp" + "lx-" + fill(ALNUM, 48)],
    ["replicate-token", "r8" + "_" + fill(ALNUM, 37)],
    ["slack-app-token", "xa" + "pp-1-A0" + fill("ABCDEFGHJKLMNPQRSTUVWXYZ0123456789", 9) + "-1234567890123-" + fill(HEX, 64)],
    ["shopify-token", "shp" + "at_" + fill(HEX, 32)],
    ["digitalocean-token", "do" + "p_v1_" + fill(HEX, 64)],
    ["doppler-token", "dp" + ".pt." + fill(ALNUM, 43)],
    ["databricks-token", "da" + "pi" + fill(HEX, 32)],
    ["vault-token", "hv" + "s." + fill(ALNUM, 95)],
    ["terraform-token", fill(ALNUM, 14) + ".atl" + "asv1." + fill(ALNUM, 67)],
    ["linear-key", "lin" + "_api_" + fill(ALNUM, 40)],
    ["docker-hub-token", "dc" + "kr_pat_" + fill(ALNUM, 27)],
    ["sentry-token", "sn" + "tryu_" + fill(HEX, 64)],
    ["grafana-token", "gl" + "sa_" + fill(ALNUM, 32) + "_" + fill(HEX, 8)],
    ["postman-key", "PM" + "AK-" + fill(HEX, 24) + "-" + fill(HEX, 34)],
    ["newrelic-key", "NR" + "AK-" + fill("ABCDEFGHJKLMNPQRSTUVWXYZ0123456789", 27)],
    ["supabase-token", "sb" + "p_" + fill(HEX, 40)],
    ["figma-token", "fi" + "gd_" + fill(ALNUM, 40)],
    ["notion-token", "nt" + "n_" + fill(ALNUM, 46)],
    ["pulumi-token", "pu" + "l-" + fill(HEX, 40)],
    ["stripe-webhook-secret", "wh" + "sec_" + fill(ALNUM, 32)],
    ["mapbox-secret-token", "sk" + ".eyJ" + fill(ALNUM, 40) + "." + fill(ALNUM, 22)],
    ["telegram-bot-token", "1234567890" + ":AA" + fill(ALNUM, 33)],
    ["twilio-api-key", "S" + "K" + fill(HEX, 32)],
    ["age-secret-key", "AGE-" + "SECRET-KEY-1" + fill("QPZRY9X8GF2TVDW0S3JN54KHCE6MUA7L", 58)],
    ["azure-storage-key", "DefaultEndpointsProtocol=https;AccountName=acct;Account" + "Key=" + fill(ALNUM + "+/", 86) + "=="],
  ];
  it.each(cases)("finds %s", (rule, text) => {
    const f = scanSecrets([line("a.ts", `x = "${text}"`)]);
    expect(f.map((x) => x.rule)).toEqual([rule]);
    expect(f[0]!.severity).toBe("block");
  });

  it("reports an OpenRouter key once, not also as an OpenAI key", () => {
    expect(scanSecrets([line("a", "sk-" + "or-v1-" + fill(HEX, 64))]).map((x) => x.rule)).toEqual(["openrouter-key"]);
  });

  it("leaves database URLs on the developer's own machine alone", () => {
    expect(scanSecrets([line("compose.yml", "postgres://app:devpass123@localhost:5432/app")])).toEqual([]);
    expect(scanSecrets([line("compose.yml", "redis://u:devpass123@127.0.0.1/0")])).toEqual([]);
  });

  it("does not flag short look-alikes", () => {
    expect(scanSecrets([line("a", "SK" + "123 dapi" + "12 gsk_" + "abc xai-" + "short")])).toEqual([]);
  });
});

describe("scanEnvFiles", () => {
  it("warns on real env files only", () => {
    const f = scanEnvFiles([".env", "apps/web/.env.local", ".env.example", "env.ts", "config/.env.sample"]);
    expect(f.map((x) => x.file)).toEqual([".env", "apps/web/.env.local"]);
  });
});
