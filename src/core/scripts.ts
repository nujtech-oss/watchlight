// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

/**
 * Install scripts and lockfile sources: two quiet ways a change can make every `npm install`
 * run or fetch something nobody reviewed.
 */
import { DOWNLOAD_AND_RUN, lineOf, short } from "./exec";
import type { AddedLine, Finding } from "./types";

/** npm runs these on install (docs.npmjs.com, "scripts", checked 2026-12-16). */
const LIFECYCLE = ["preinstall", "install", "postinstall", "prepare", "preprepare", "postprepare"];

function scripts(text: string | undefined): Record<string, string> {
  if (!text) return {};
  try {
    const s = (JSON.parse(text) as any)?.scripts;
    return s && typeof s === "object" ? s : {};
  } catch {
    return {};
  }
}

export function scanInstallScripts(file: string, before: string | undefined, after: string | undefined): Finding[] {
  if (!/(^|\/)package\.json$/.test(file) || after === undefined) return [];
  const a = scripts(after);
  const b = scripts(before);
  const out: Finding[] = [];
  for (const name of LIFECYCLE) {
    const cmd = a[name];
    if (typeof cmd !== "string" || cmd === b[name]) continue;
    const dl = DOWNLOAD_AND_RUN.test(cmd);
    // "prepare" commonly runs a build or husky; only a download makes it interesting.
    if (!dl && name.includes("prepare")) continue;
    out.push({
      check: "install-script",
      rule: dl ? "install-script-download" : "install-script-added",
      severity: dl ? "block" : "warn",
      file,
      line: lineOf(after, `"${name}"`),
      message: dl ? `The ${name} script downloads a script and runs it on every install: ${short(cmd)}` : `A ${name} script now runs on every npm install: ${short(cmd)}`,
      hint: dl ? "Commit what it downloads, or depend on a pinned package instead." : "Install scripts run with the user's rights. Make sure the project needs it.",
    });
  }
  return out;
}

/** Hosts a public lockfile normally points at. Others are fine for a private registry, so they warn. */
const PUBLIC_REGISTRY = /^(registry\.npmjs\.org|registry\.yarnpkg\.com|registry\.npmmirror\.com|codeload\.github\.com|github\.com|npm\.pkg\.github\.com)$/i;

const LOCKFILE = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$/;
const RESOLVED = /(?:"resolved"\s*:\s*"|^\s*resolved\s+"?|\btarball:\s*["']?)((?:https?|git\+https?|git\+ssh):\/\/[^"'\s,}]+)/;

/** Registry hosts the repo itself trusts, from .npmrc and .yarnrc.yml. */
export function configuredRegistryHosts(...configs: Array<string | undefined>): string[] {
  const hosts: string[] = [];
  for (const c of configs) {
    for (const m of (c ?? "").matchAll(/(?:registry|npmRegistryServer)\s*[=:]\s*["']?(https?:\/\/[^\s"']+)/gi)) {
      try {
        hosts.push(new URL(m[1]!).host.toLowerCase());
      } catch {
        /* not a URL */
      }
    }
  }
  return hosts;
}

/** A registry the change points package installs at. It decides where every later install comes from. */
export function addedRegistries(lines: AddedLine[]): Finding[] {
  const out: Finding[] = [];
  for (const l of lines) {
    if (!/(^|\/)(\.npmrc|\.yarnrc|\.yarnrc\.yml)$/.test(l.file)) continue;
    const host = configuredRegistryHosts(l.text)[0];
    if (!host || PUBLIC_REGISTRY.test(host)) continue;
    out.push({ check: "lockfile", rule: "registry-changed", severity: "warn", file: l.file, line: l.line, message: `Packages are now installed from ${host}`, hint: "Make sure this registry is yours: packages from it are not looked up on the public registries." });
  }
  return out;
}

export function scanLockfile(lines: AddedLine[], trustedHosts: string[]): Finding[] {
  const out: Finding[] = [];
  const seen = new Set<string>();
  for (const l of lines) {
    if (!LOCKFILE.test(l.file)) continue;
    const m = RESOLVED.exec(l.text);
    if (!m) continue;
    let url: URL;
    try {
      url = new URL(m[1]!.replace(/^git\+/, ""));
    } catch {
      continue;
    }
    const host = url.host.toLowerCase();
    const insecure = url.protocol === "http:";
    if (!insecure && (PUBLIC_REGISTRY.test(host) || trustedHosts.includes(host))) continue;
    const key = `${l.file}\u0000${host}\u0000${insecure}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      check: "lockfile",
      rule: insecure ? "lockfile-insecure-url" : "lockfile-unknown-host",
      severity: "warn",
      file: l.file,
      line: l.line,
      message: insecure ? `The lockfile downloads a package over plain http from ${host}` : `The lockfile downloads a package from ${host}, which is not a public registry or one set in .npmrc`,
      hint: insecure ? "Use https so the download cannot be swapped on the way." : "If this is your private registry, set it in .npmrc. Otherwise regenerate the lockfile from the public registry.",
    });
  }
  return out;
}
