// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import type { Config } from "./config";
import type { Dependency } from "./deps";
import { matchesAny } from "./glob";
import type { Lookup } from "./registry";
import type { Finding } from "./types";
import { lookalike } from "./typos";

/** Go hosts the public proxy always serves. A miss elsewhere may be a private module, so it only warns. */
const PUBLIC_GO = /^(github\.com|gitlab\.com|bitbucket\.org|golang\.org|google\.golang\.org|gopkg\.in|go\.uber\.org|k8s\.io|sigs\.k8s\.io|go\.opentelemetry\.io|cloud\.google\.com)\//;

const REGISTRY: Record<Dependency["ecosystem"], string> = { npm: "npm", pypi: "PyPI", crates: "crates.io", go: "the Go module proxy" };

export function isAllowed(dep: Dependency, allow: string[], privateScopes: string[]): boolean {
  if (dep.ecosystem === "npm" && dep.name.startsWith("@") && privateScopes.includes(dep.name.split("/")[0]!.toLowerCase())) return true;
  const plain = allow.filter((a) => !/^(npm|pypi|crates|go):/.test(a));
  const scoped = allow.filter((a) => a.startsWith(dep.ecosystem + ":")).map((a) => a.slice(dep.ecosystem.length + 1));
  return matchesAny(dep.name, plain) || matchesAny(dep.name, scoped);
}

export async function checkPackages(deps: Dependency[], config: Config, lookup: Lookup, privateScopes: string[], now = new Date()): Promise<Finding[]> {
  const findings: Finding[] = [];
  const base = (d: Dependency) => ({ check: "package" as const, file: d.file, line: d.line });
  const queue = [...deps];
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await check(next);
  };
  const check = async (d: Dependency): Promise<void> => {
      if (isAllowed(d, config.packages.allow, privateScopes)) return;
      try {
        const info = await lookup(d);
        const like = lookalike(d.ecosystem, d.name);
        if (!info.exists) {
          if (d.local) return;
          const sure = !d.maybePrivate && (d.ecosystem !== "go" || PUBLIC_GO.test(d.name));
          findings.push({
            ...base(d),
            rule: "package-missing",
            severity: sure ? "block" : "warn",
            message: `${d.ecosystem} package "${d.name}" does not exist on ${REGISTRY[d.ecosystem]}` + (like ? `. Did you mean "${like}"?` : ""),
            hint: sure
              ? "AI agents sometimes invent package names, and attackers register them later (slopsquatting). Check the name, or add it to packages.allow if it comes from a private registry."
              : "This may be a private package. Add it to packages.allow if so.",
          });
          return;
        }
        const reasons: string[] = [];
        if (config.packages.minAgeDays > 0 && info.createdAt) {
          const days = Math.floor((now.getTime() - info.createdAt.getTime()) / 86400000);
          if (days < config.packages.minAgeDays) reasons.push(`first published ${days} day${days === 1 ? "" : "s"} ago`);
        }
        if (config.packages.minWeeklyDownloads > 0 && info.weeklyDownloads !== undefined && info.weeklyDownloads < config.packages.minWeeklyDownloads) {
          reasons.push(`${info.weeklyDownloads} downloads last week`);
        }
        // A look-alike that is itself widely used (say, a well-known fork) is not a slip.
        if (like && !(info.weeklyDownloads !== undefined && info.weeklyDownloads >= 10000)) {
          findings.push({
            ...base(d),
            rule: "package-lookalike",
            severity: "warn",
            message: `${d.ecosystem} package "${d.name}" looks like a typo of the popular "${like}"` + (reasons.length ? ` and is ${reasons.join(" and ")}` : ""),
            hint: `Typosquats sit on names like this. If you meant "${like}", fix the name; if not, check who publishes "${d.name}".`,
          });
          return;
        }
        if (reasons.length) {
          findings.push({
            ...base(d),
            rule: "package-new-or-rare",
            severity: "warn",
            message: `${d.ecosystem} package "${d.name}" is ${reasons.join(" and ")}`,
            hint: "Look at who publishes it and what it runs on install before you merge.",
          });
        }
      } catch (e) {
        findings.push({ ...base(d), rule: "package-unchecked", severity: "warn", message: `could not check ${d.ecosystem} package "${d.name}": ${(e as Error).message}` });
      }
  };
  // A first scan can list hundreds of packages; the registries limit how fast one address may ask.
  await Promise.all(Array.from({ length: 8 }, worker));
  return findings.sort((a, b) => a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));
}
