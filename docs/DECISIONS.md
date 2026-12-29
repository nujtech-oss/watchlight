# Decisions

## 2026-12-07: Name

"Agent guard" was the working name. At least four AI security tools already use AgentGuard, one of them a GitHub Action, so the build uses **Watchlight** (fits Halflight and Lamplighter). A rename touches `src/core/product.ts`, `action.yml`, `package.json`, `.pre-commit-hooks.yaml`, `tools/build_icon.py` and the docs.

## 2026-12-07: Compare manifests, not diff lines

Lamplighter guesses new dependencies from added lines in package.json, which mistakes script entries for packages and calls a version bump "new". Watchlight parses the manifest before and after.

## 2026-12-07: No runtime dependencies, dist/ committed

A JavaScript Action must ship its code in the repo. The esbuild bundles in `dist/` are committed and CI fails when they are stale. No TOML library: the small parser in `deps.ts` only reads dependency tables.

## 2026-12-07: Config from the base branch

Reading `.watchlight.json` from the pull request would let the pull request (or an agent) disable the check. The base version is used and a notice says when the file changed.

## 2026-12-07: Warn, don't block, on

- JWTs and database URLs with passwords (often local dev values).
- Literal values in MCP config env (could be non-secret; real key formats still block through the secret rules).
- Missing Go modules outside well-known public hosts (could be private).
- Registry errors.

## 2026-12-07: node24

GitHub removed Node 20 from Actions runners in September 2026, so `action.yml` uses `node24`. The bundle targets Node 20 so the CLI still runs on Node 20 machines.

## 2026-12-16: What else an agent guard should catch

Agents now change their own settings, hooks and CI. Added checks for the changes that widen what an agent (or a stranger's pull request) can do, each based on the vendor's own docs or GitHub's security guidance. Rules:
- Only report what the change adds. A setting already on the base branch is the team's decision.
- Block only when the result is plainly dangerous for every teammate: bypass or no-sandbox modes, editor auto-approve, download-and-run in hooks, install or dev container scripts, script injection, pwn requests, `toJSON(secrets)`.
- Warn for things that are sometimes right: broad allow rules, new hooks, new install scripts, unknown lockfile hosts, `write-all`.

## 2026-12-16: Look-alike packages

A short hand-picked list of the most used packages per registry, edit distance 1 (2 for names of 10+ characters), names under 5 characters skipped. A look-alike that itself has 10,000+ weekly downloads is not flagged (well-known forks). Works offline, so the pre-commit hook catches typos with no network.

## 2026-12-29: The change never brings its own rules

Settings came from the base branch only when a file was already there, so a pull request could add the first `.watchlight.json` and switch every check off. Now the defaults apply until the file is merged. A `watchlight:allow` comment still works, because people need it, but the report lists what it silenced. A new registry in `.npmrc` is reported for the same reason.

## 2026-12-29: A miss is proof only for a public name

A package that is missing from its public registry does not block when it may be private: a sibling in a monorepo, a Go module of the same owner, or a project that sets another registry. Checked with live lookups of about 1,150 packages in two public repos: no false block.
