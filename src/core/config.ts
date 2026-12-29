// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { parseJsonc } from "./jsonc";
import type { Severity } from "./types";

export interface Config {
  /** Lowest severity that fails the check. "never" reports only. */
  failOn: Severity | "never";
  /** Paths (globs) no check looks at, such as test fixtures. */
  ignorePaths: string[];
  /** Extra AI rules files to guard, on top of the built-in list. */
  rulesFiles: string[];
  checks: { secrets: boolean; packages: boolean; unicode: boolean; mcp: boolean; envFiles: boolean; agentConfig: boolean; workflows: boolean; installScripts: boolean; lockfiles: boolean };
  packages: {
    /** Names or globs that are never looked up, e.g. "@acme/*" or "go:corp.example.com/*". */
    allow: string[];
    /** Warn when a new package is younger than this. 0 turns it off. */
    minAgeDays: number;
    /** Warn when a new package has fewer weekly downloads than this. 0 turns it off. */
    minWeeklyDownloads: number;
  };
  /** Fingerprints of secret findings that are known false alarms. */
  allowSecrets: string[];
}

export const DEFAULT_CONFIG: Config = {
  failOn: "block",
  ignorePaths: [],
  rulesFiles: [],
  checks: { secrets: true, packages: true, unicode: true, mcp: true, envFiles: true, agentConfig: true, workflows: true, installScripts: true, lockfiles: true },
  packages: { allow: [], minAgeDays: 14, minWeeklyDownloads: 50 },
  allowSecrets: [],
};

export interface ConfigResult {
  config: Config;
  warnings: string[];
}

const KNOWN = new Set(Object.keys(DEFAULT_CONFIG));

/** Unknown keys are warnings, never silently applied: a typo must not turn a check off. */
export function parseConfig(text: string | undefined): ConfigResult {
  const warnings: string[] = [];
  if (!text) return { config: structuredClone(DEFAULT_CONFIG), warnings };
  let raw: any;
  try {
    raw = parseJsonc(text);
  } catch (e) {
    return { config: structuredClone(DEFAULT_CONFIG), warnings: [`config is not valid JSON, using defaults: ${(e as Error).message}`] };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { config: structuredClone(DEFAULT_CONFIG), warnings: ["config must be a JSON object, using defaults"] };
  for (const k of Object.keys(raw ?? {})) if (!KNOWN.has(k) && k !== "$schema") warnings.push(`unknown config key "${k}" ignored`);
  const c = structuredClone(DEFAULT_CONFIG);
  if (["block", "warn", "never"].includes(raw.failOn)) c.failOn = raw.failOn;
  else if (raw.failOn !== undefined) warnings.push(`failOn must be "block", "warn" or "never"`);
  const list = (v: unknown, name: string): string[] => {
    if (v === undefined) return [];
    if (Array.isArray(v) && v.every((x) => typeof x === "string")) return v;
    warnings.push(`${name} must be a list of strings`);
    return [];
  };
  c.ignorePaths = list(raw.ignorePaths, "ignorePaths");
  c.rulesFiles = list(raw.rulesFiles, "rulesFiles");
  c.allowSecrets = list(raw.allowSecrets, "allowSecrets");
  if (raw.checks && typeof raw.checks === "object") {
    for (const [k, v] of Object.entries(raw.checks)) {
      if (k in c.checks && typeof v === "boolean") (c.checks as any)[k] = v;
      else warnings.push(`unknown or invalid checks.${k} ignored`);
    }
  }
  if (raw.packages && typeof raw.packages === "object") {
    const p = raw.packages;
    c.packages.allow = list(p.allow, "packages.allow");
    for (const k of ["minAgeDays", "minWeeklyDownloads"] as const) {
      if (p[k] === undefined) continue;
      if (typeof p[k] === "number" && p[k] >= 0) c.packages[k] = p[k];
      else warnings.push(`packages.${k} must be a number of 0 or more`);
    }
    for (const k of Object.keys(p)) if (!["allow", "minAgeDays", "minWeeklyDownloads"].includes(k)) warnings.push(`unknown config key "packages.${k}" ignored`);
  }
  return { config: c, warnings };
}
