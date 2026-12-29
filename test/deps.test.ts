// Copyright 2026 Nujtech
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { addedDependencies, manifestKind, parseCargo, parseGoMod, parsePackageJson, parsePyproject, parseRequirements, pep508Name, privateNpmScopes } from "../src/core/deps";

describe("package.json", () => {
  it("reads all dependency sections and skips non-registry specs", () => {
    const pkg = {
      name: "app",
      scripts: { build: "esbuild src" },
      dependencies: { react: "^19.0.0", local: "file:../local", ws: "workspace:*", gh: "user/repo", gitdep: "git+https://x/y.git", alias: "npm:real-pkg@^1" },
      devDependencies: { "@types/node": "^20" },
      peerDependencies: { vue: ">=3" },
    };
    expect(parsePackageJson(JSON.stringify(pkg)).sort()).toEqual(["@types/node", "react", "real-pkg", "vue"]);
  });
  it("tolerates broken JSON", () => {
    expect(parsePackageJson("{ nope")).toEqual([]);
  });
});

describe("Python", () => {
  it("pep508Name", () => {
    expect(pep508Name("Django_REST.framework[x]>=3; python_version>'3.8'")).toBe("django-rest-framework");
    expect(pep508Name("pkg @ https://x/pkg.whl")).toBeUndefined();
    expect(pep508Name("-r base.txt")).toBeUndefined();
    expect(pep508Name("# comment")).toBeUndefined();
  });
  it("requirements.txt", () => {
    expect(parseRequirements("requests==2.32\n# c\n-e .\nnumpy>=2  # math\n")).toEqual(["requests", "numpy"]);
  });
  it("pyproject: PEP 621, optional, groups, poetry", () => {
    const t = [
      "[project]",
      'name = "x"',
      "dependencies = [",
      '  "httpx>=0.27",',
      '  "pydantic",',
      "]",
      "[project.optional-dependencies]",
      'dev = ["pytest"]',
      "[dependency-groups]",
      'lint = ["ruff"]',
      "[tool.poetry.dependencies]",
      'python = "^3.12"',
      'rich = "^13"',
      'mylib = { path = "../mylib" }',
    ].join("\n");
    expect(parsePyproject(t).sort()).toEqual(["httpx", "pydantic", "pytest", "rich", "ruff"]);
  });
});

describe("Cargo.toml", () => {
  it("reads dependency tables, renames and the table form; skips path and git", () => {
    const t = [
      "[package]",
      'name = "x"',
      "[dependencies]",
      'serde = { version = "1", features = ["derive"] }',
      'tokio = "1"',
      'local = { path = "../local" }',
      'fork = { git = "https://github.com/a/b" }',
      'json = { package = "serde_json", version = "1" }',
      "[dev-dependencies]",
      'insta = "1"',
      "[dependencies.reqwest]",
      'version = "0.12"',
      "[target.'cfg(unix)'.dependencies]",
      'nix = "0.29"',
    ].join("\n");
    expect(parseCargo(t).sort()).toEqual(["insta", "nix", "reqwest", "serde", "serde_json", "tokio"]);
  });
});

describe("go.mod", () => {
  it("reads single and block requires", () => {
    const t = "module x\n\nrequire github.com/a/b v1.0.0\nrequire (\n\tgithub.com/spf13/cobra v1.8.0 // indirect\n\tgolang.org/x/sync v0.7.0\n)\n";
    expect(parseGoMod(t)).toEqual(["github.com/a/b", "github.com/spf13/cobra", "golang.org/x/sync"]);
  });
});

describe("addedDependencies", () => {
  it("reports only names that are new, with a line number", () => {
    const before = JSON.stringify({ dependencies: { react: "^18" } }, null, 2);
    const after = JSON.stringify({ dependencies: { react: "^19", "left-pad": "^1" } }, null, 2);
    expect(addedDependencies("web/package.json", before, after)).toEqual([{ ecosystem: "npm", name: "left-pad", file: "web/package.json", line: 4 }]);
  });
  it("points at the line that declares the package, not a script that mentions it", () => {
    const after = JSON.stringify({ scripts: { build: "esbuild src" }, devDependencies: { esbuild: "^0.25" } }, null, 2);
    expect(addedDependencies("package.json", "{}", after)[0]?.line).toBe(6);
    const req = "# uses requests-oauthlib too\nrequests-oauthlib\nrequests>=2\n";
    expect(addedDependencies("requirements.txt", "", req).map((d) => [d.name, d.line])).toEqual([["requests-oauthlib", 2], ["requests", 3]]);
  });

  it("treats a new manifest as all new and ignores unknown files", () => {
    expect(addedDependencies("requirements-dev.txt", undefined, "a\nb")).toHaveLength(2);
    expect(addedDependencies("README.md", undefined, "x")).toEqual([]);
    expect(manifestKind("x/go.mod")?.ecosystem).toBe("go");
  });
});

describe("privateNpmScopes", () => {
  it("reads scoped registries other than npmjs", () => {
    expect(privateNpmScopes("@acme:registry=https://npm.acme.dev/\n@pub:registry=https://registry.npmjs.org/\n")).toEqual(["@acme"]);
    expect(privateNpmScopes(undefined)).toEqual([]);
  });
});

describe("names that are not on the public registry for a good reason", () => {
  it("uv groups, workspace members and other indexes", () => {
    const t = '[dependency-groups]\ndev = [{include-group = "test"}, "ruff"]\n[project]\ndependencies = ["mine", "rich"]\n[tool.uv.sources]\nmine = { workspace = true }\n';
    expect(addedDependencies("pyproject.toml", undefined, t).map((d) => d.name)).toEqual(["ruff", "rich"]);
    expect(addedDependencies("requirements.txt", undefined, "--extra-index-url https://pypi.acme.example/simple\nacme-lib\n")[0]).toMatchObject({ maybePrivate: true });
  });
  it("cargo registries and Go modules of the same owner", () => {
    expect(addedDependencies("Cargo.toml", undefined, '[dependencies]\nx = { version = "1", registry = "acme" }\n')).toEqual([]);
    const go = addedDependencies("go.mod", undefined, "module github.com/acme/app\nrequire (\n\tgithub.com/acme/lib v1.0.0\n\tgithub.com/other/lib v1.0.0\n)\n");
    expect(go.map((d) => !!d.maybePrivate)).toEqual([true, false]);
  });
});
