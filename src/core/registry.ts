// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { VERSION } from "./product";
import type { Dependency } from "./deps";

export interface PackageInfo {
  exists: boolean;
  /** When the package first appeared on its registry. */
  createdAt?: Date;
  /** Downloads in the last 7 days (crates.io: 90-day count divided by 13). */
  weeklyDownloads?: number;
}

export type Lookup = (dep: Dependency) => Promise<PackageInfo>;

const UA = `watchlight/${VERSION} (+https://github.com/nujtech-oss/watchlight)`;

async function get(url: string, timeoutMs: number): Promise<Response> {
  return fetch(url, { headers: { accept: "application/json", "user-agent": UA }, signal: AbortSignal.timeout(timeoutMs) });
}

async function json(url: string, timeoutMs: number): Promise<{ status: number; body?: any }> {
  const res = await get(url, timeoutMs);
  if (res.status === 404 || res.status === 410) return { status: res.status };
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return { status: res.status, body: await res.json() };
}

/** Go module proxy escaping: capital letters become "!" + lower case. */
export function goEscape(path: string): string {
  return path.replace(/[A-Z]/g, (c) => "!" + c.toLowerCase());
}

/**
 * Public registry lookups. Endpoints checked on 2026-12-07:
 * - npm: registry.npmjs.org/<name>/latest (small), api.npmjs.org downloads, full packument for age
 * - PyPI: pypi.org/pypi/<name>/json
 * - crates.io: crates.io/api/v1/crates/<name> (needs a User-Agent)
 * - Go: proxy.golang.org/<module>/@v/list (404 or 410 when unknown)
 * A network error throws, and the caller reports "could not check" as a warning, never a block.
 */
export function registryLookup(timeoutMs = 5000): Lookup {
  return async (dep) => {
    switch (dep.ecosystem) {
      case "npm": {
        const enc = dep.name.replace("/", "%2F");
        const latest = await json(`https://registry.npmjs.org/${enc}/latest`, timeoutMs);
        if (!latest.body) return { exists: false };
        let weeklyDownloads: number | undefined;
        try {
          const dl = await json(`https://api.npmjs.org/downloads/point/last-week/${dep.name}`, timeoutMs);
          weeklyDownloads = typeof dl.body?.downloads === "number" ? dl.body.downloads : undefined;
        } catch {
          /* downloads are a nice-to-have */
        }
        let createdAt: Date | undefined;
        // Popular packages are old enough; skip the (possibly large) full document for them.
        if (weeklyDownloads === undefined || weeklyDownloads < 10000) {
          try {
            const full = await json(`https://registry.npmjs.org/${enc}`, timeoutMs * 2);
            if (full.body?.time?.created) createdAt = new Date(full.body.time.created);
          } catch {
            /* age is a nice-to-have */
          }
        }
        return { exists: true, createdAt, weeklyDownloads };
      }
      case "pypi": {
        const r = await json(`https://pypi.org/pypi/${encodeURIComponent(dep.name)}/json`, timeoutMs);
        if (!r.body) return { exists: false };
        const uploads: string[] = Object.values(r.body.releases ?? {})
          .flat()
          .map((f: any) => f?.upload_time_iso_8601 ?? f?.upload_time)
          .filter(Boolean);
        uploads.sort();
        return { exists: true, createdAt: uploads[0] ? new Date(uploads[0]) : undefined };
      }
      case "crates": {
        const r = await json(`https://crates.io/api/v1/crates/${encodeURIComponent(dep.name)}`, timeoutMs);
        if (!r.body?.crate) return { exists: false };
        const c = r.body.crate;
        return {
          exists: true,
          createdAt: c.created_at ? new Date(c.created_at) : undefined,
          weeklyDownloads: typeof c.recent_downloads === "number" ? Math.round(c.recent_downloads / 13) : undefined,
        };
      }
      case "go": {
        const res = await get(`https://proxy.golang.org/${goEscape(dep.name)}/@v/list`, timeoutMs);
        if (res.status === 404 || res.status === 410) return { exists: false };
        if (!res.ok) throw new Error(`proxy.golang.org answered ${res.status}`);
        return { exists: true };
      }
    }
  };
}
