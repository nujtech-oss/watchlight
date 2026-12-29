// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

/**
 * Finds dependencies a change adds, by parsing each manifest before and after the change.
 * Comparing whole files (not diff lines) means a moved line or a version bump is not "new",
 * and a script entry in package.json is never mistaken for a package.
 */

export type Ecosystem = "npm" | "pypi" | "crates" | "go";

export interface Dependency {
  ecosystem: Ecosystem;
  name: string;
  file: string;
  /** 1-based line in the new file, when it can be found. */
  line?: number;
  /** May come from a private registry or repo, so a miss on the public one is not proof. */
  maybePrivate?: boolean;
  /** A package of this repo has the same name, as in a monorepo. */
  local?: boolean;
}

export type ManifestKind = { ecosystem: Ecosystem; parse: (text: string) => string[] };

export function manifestKind(path: string): ManifestKind | undefined {
  const base = path.split("/").pop() ?? "";
  if (base === "package.json") return { ecosystem: "npm", parse: parsePackageJson };
  if (/^requirements[^/]*\.(txt|in)$/.test(base)) return { ecosystem: "pypi", parse: parseRequirements };
  if (base === "pyproject.toml") return { ecosystem: "pypi", parse: parsePyproject };
  if (base === "Cargo.toml") return { ecosystem: "crates", parse: parseCargo };
  if (base === "go.mod") return { ecosystem: "go", parse: parseGoMod };
  return undefined;
}

// ---------- npm ----------

const NPM_SECTIONS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
const NPM_NON_REGISTRY = /^(workspace:|file:|link:|portal:|patch:|git(\+[a-z]+)?:|github:|gitlab:|bitbucket:|https?:|\.{0,2}\/|~\/)/;

export function parsePackageJson(text: string): string[] {
  let pkg: Record<string, unknown>;
  try {
    pkg = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return [];
  }
  const names: string[] = [];
  for (const section of NPM_SECTIONS) {
    const deps = pkg[section];
    if (!deps || typeof deps !== "object") continue;
    for (const [name, spec] of Object.entries(deps as Record<string, unknown>)) {
      const s = typeof spec === "string" ? spec.trim() : "";
      if (NPM_NON_REGISTRY.test(s)) continue;
      if (/^[\w.-]+\/[\w.-]+(#.*)?$/.test(s)) continue; // GitHub shorthand user/repo
      const alias = /^npm:(@?[^@]+)/.exec(s);
      names.push(alias ? alias[1]! : name);
    }
  }
  return names;
}

// ---------- Python ----------

/** PEP 503 normalised name. */
export function normalizePy(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, "-");
}

/** Name from a PEP 508 requirement string, or undefined for URLs, paths and options. */
export function pep508Name(req: string): string | undefined {
  const r = req.trim();
  if (!r || r.startsWith("#") || r.startsWith("-") || /^[a-z+]+:\/\//i.test(r) || r.startsWith(".") || r.startsWith("/")) return undefined;
  const m = /^([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)\s*(\[[^\]]*\])?\s*(.*)$/.exec(r);
  if (!m) return undefined;
  if (/^@/.test(m[3]!.trim())) return undefined; // name @ https://... direct reference
  return normalizePy(m[1]!);
}

export function parseRequirements(text: string): string[] {
  return text
    .split("\n")
    .map((l) => pep508Name(l.replace(/\s+#.*$/, "")))
    .filter((n): n is string => !!n);
}

/** Just enough TOML for dependency lists: table headers, `key = "..."`, and string arrays. */
function tomlTables(text: string): Array<{ table: string; key: string; value: string }> {
  const out: Array<{ table: string; key: string; value: string }> = [];
  let table = "";
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.replace(/(^|\s)#.*$/, "").trim();
    if (!line) continue;
    const header = /^\[\[?\s*([^\]]+?)\s*\]\]?$/.exec(line);
    if (header) {
      table = header[1]!.replace(/["']/g, "");
      out.push({ table, key: "", value: "" });
      continue;
    }
    const kv = /^("[^"]+"|'[^']+'|[A-Za-z0-9_.-]+)\s*=\s*(.*)$/.exec(line);
    if (!kv) continue;
    let value = kv[2]!;
    // gather a multi-line array or inline table
    let depth = (value.match(/[[{]/g) ?? []).length - (value.match(/[\]}]/g) ?? []).length;
    while (depth > 0 && i + 1 < lines.length) {
      const next = lines[++i]!.replace(/(^|\s)#.*$/, "");
      value += " " + next.trim();
      depth += (next.match(/[[{]/g) ?? []).length - (next.match(/[\]}]/g) ?? []).length;
    }
    out.push({ table, key: kv[1]!.replace(/["']/g, ""), value });
  }
  return out;
}

const strings = (v: string) => [...v.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g)].map((m) => m[1] ?? m[2] ?? "");

export function parsePyproject(text: string): string[] {
  const names: string[] = [];
  const entries = tomlTables(text);
  // uv takes these from the workspace, a path or a repository, not from PyPI.
  const elsewhere = new Set(entries.filter((e) => e.table === "tool.uv.sources" && /\b(workspace|path|git|url)\s*=/.test(e.value)).map((e) => normalizePy(e.key)));
  for (const { table, key, value } of entries) {
    if (!key) continue;
    const arrays =
      (table === "project" && key === "dependencies") ||
      table === "project.optional-dependencies" ||
      table === "dependency-groups" ||
      (table === "tool.uv" && key === "dev-dependencies");
    if (arrays) {
      for (const s of strings(value.replace(/\{[^}]*\}/g, ""))) { // { include-group = "test" } names a group
        const n = pep508Name(s);
        if (n) names.push(n);
      }
    } else if (/^tool\.poetry\.(dev-)?dependencies$|^tool\.poetry\.group\.[^.]+\.dependencies$/.test(table)) {
      if (key === "python" || /\b(path|git|url)\s*=/.test(value)) continue;
      names.push(normalizePy(key));
    }
  }
  return names.filter((n) => !elsewhere.has(n));
}

// ---------- Rust ----------

export function parseCargo(text: string): string[] {
  const names: string[] = [];
  const entries = tomlTables(text);
  const isDepTable = (t: string) => /(^|\.)(dependencies|dev-dependencies|build-dependencies)$/.test(t);
  for (let i = 0; i < entries.length; i++) {
    const { table, key, value } = entries[i]!;
    if (!key && /(^|\.)(dependencies|dev-dependencies|build-dependencies)\.[^.]+$/.test(table)) {
      // [dependencies.foo] table form: look at its keys
      const crate = table.split(".").pop()!;
      const body = [];
      for (let j = i + 1; j < entries.length && entries[j]!.key; j++) body.push(entries[j]!);
      if (body.some((b) => ["path", "git", "registry"].includes(b.key) || (b.key === "workspace" && b.value.trim() === "true"))) continue;
      const pkg = body.find((b) => b.key === "package");
      names.push(pkg ? strings(pkg.value)[0] ?? crate : crate);
      continue;
    }
    if (!key || !isDepTable(table)) continue;
    if (/\b(path|git|registry)\s*=|workspace\s*=\s*true/.test(value)) continue;
    const pkg = /package\s*=\s*"([^"]+)"/.exec(value);
    names.push(pkg ? pkg[1]! : key);
  }
  return names;
}

// ---------- Go ----------

export function parseGoMod(text: string): string[] {
  const names: string[] = [];
  let inBlock = false;
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\/\/.*$/, "").trim();
    if (/^require\s*\($/.test(line)) {
      inBlock = true;
      continue;
    }
    if (inBlock && line === ")") {
      inBlock = false;
      continue;
    }
    const m = inBlock ? /^(\S+)\s+v\S+/.exec(line) : /^require\s+(\S+)\s+v\S+/.exec(line);
    if (m) names.push(m[1]!);
  }
  return names;
}

// ---------- the diff between two versions of a manifest ----------

export function addedDependencies(file: string, before: string | undefined, after: string | undefined): Dependency[] {
  const kind = manifestKind(file);
  if (!kind || after === undefined) return [];
  const old = new Set(before === undefined ? [] : kind.parse(before));
  const seen = new Set<string>();
  const out: Dependency[] = [];
  const lines = after.split("\n");
  // github.com/acme/app may well use a private github.com/acme/lib.
  const owner = kind.ecosystem === "go" ? /^module\s+([^/\s]+\/[^/\s]+)\//m.exec(after)?.[1] : undefined;
  const pyIndex = kind.ecosystem === "pypi" && /^\s*(--(extra-)?index-url|-i\s)|^\s*\[\[tool\.(uv\.index|poetry\.source)\]\]/m.test(after);
  for (const name of kind.parse(after)) {
    if (old.has(name) || seen.has(name)) continue;
    seen.add(name);
    const idx = findLine(kind.ecosystem, lines, name);
    const maybePrivate = pyIndex || (!!owner && name.startsWith(`${owner}/`));
    out.push({ ecosystem: kind.ecosystem, name, file, line: idx >= 0 ? idx + 1 : undefined, ...(maybePrivate ? { maybePrivate } : {}) });
  }
  return out;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Line that declares `name`, not just any line that mentions it (a script can say "esbuild" too). */
function findLine(eco: Ecosystem, lines: string[], name: string): number {
  const n = esc(name);
  const exact: RegExp =
    eco === "npm"
      ? new RegExp(`"${n}"\\s*:|"npm:${n}@`)
      : eco === "go"
        ? new RegExp(`(^|\\s)${n}\\s+v`)
        : eco === "crates"
          ? new RegExp(`^\\s*["']?${n}["']?\\s*=|\\.${n}\\]|package\\s*=\\s*"${n}"`)
          : /(?!)/;
  let i = lines.findIndex((l) => exact.test(l));
  if (i < 0 && eco === "pypi") i = lines.findIndex((l) => new RegExp(`^["']?${esc(name)}(?![a-z0-9-])`).test(normalizePy(l.trim().replace(/^["']/, ""))));
  if (i < 0) i = lines.findIndex((l) => l.includes(name));
  return i;
}

/** True when `.npmrc` sends every package to a registry other than npm's own. */
export function defaultNpmRegistryIsPrivate(npmrc: string | undefined): boolean {
  const url = /^\s*registry\s*=\s*(\S+)/im.exec(npmrc ?? "")?.[1];
  return !!url && !/\/\/registry\.(npmjs\.org|yarnpkg\.com)/.test(url);
}

/** Scopes served by a private registry, from an .npmrc (`@acme:registry=https://...`). */
export function privateNpmScopes(npmrc: string | undefined): string[] {
  if (!npmrc) return [];
  return [...npmrc.matchAll(/^\s*(@[a-z0-9._-]+):registry\s*=\s*(\S+)/gim)]
    .filter((m) => !/registry\.npmjs\.org/.test(m[2]!))
    .map((m) => m[1]!.toLowerCase());
}
