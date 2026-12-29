<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/nujtech-oss/watchlight/main/images/watchlight-logo-dark.png">
    <img src="https://raw.githubusercontent.com/nujtech-oss/watchlight/main/images/watchlight-logo.png" alt="Watchlight, powered by Nujtech" width="640">
  </picture>
</p>

<p align="center"><a href="https://www.youtube.com/shorts/kgw8ooiQQ94"><img src="https://raw.githubusercontent.com/nujtech-oss/watchlight/main/images/reel-cover.jpg" alt="Play the Watchlight reel, about 30 seconds" width="220"></a></p>

# Watchlight

Watchlight checks what your AI coding agent wrote before it merges. It runs as a GitHub Action on every pull request and as a pre-commit hook on every commit, and it looks for the things agents get wrong:

- **Leaked secrets.** Over 45 key formats (AI providers, clouds, Git hosts, payment and developer services) in added lines, plus `.env` files and literal secrets in MCP configs.
- **Packages that do not exist, or nearly match a popular one.** Agents invent plausible package names, and attackers register them (slopsquatting). Watchlight looks up every new dependency on npm, PyPI, crates.io and the Go module proxy, says "did you mean `requests`?" for `reqeusts`, and warns on packages that are days old or barely used.
- **Agents giving themselves more power.** Claude Code bypass mode or `Bash(*)`, Codex with no sandbox, VS Code auto-approve, new agent hooks, and dev container or install scripts that pipe `curl` into a shell.
- **Workflows that hand a stranger your secrets.** Issue or pull request text pasted into `run:`, `pull_request_target` jobs that check out the pull request's code, and `toJSON(secrets)`.
- **Hidden Unicode in agent rules files.** Invisible characters in `CLAUDE.md`, `AGENTS.md`, Cursor rules or Copilot instructions can tell an agent to do something no reviewer sees. Watchlight blocks them and shows you the hidden text.

Free, Apache-2.0, no account, no data leaves your runner except package-name lookups to the public registries.

## GitHub Action

```yaml
# .github/workflows/watchlight.yml
name: Watchlight
on: [pull_request, merge_group]
permissions:
  contents: read
jobs:
  watchlight:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: nujtech-oss/watchlight@v0
```

Then make the **watchlight** check required in your branch rules, so a pull request cannot simply remove it.

The job fails on blocking findings, puts an annotation on each line, and writes one summary for the pull request. Want findings in the Security tab too? See [examples/watchlight-sarif.yml](https://github.com/nujtech-oss/watchlight/blob/main/examples/watchlight-sarif.yml).

| Input | Default | What it does |
| --- | --- | --- |
| `fail-on` | `block` | `block`, `warn` or `never` |
| `offline` | `false` | Skip package registry lookups |
| `mode` | `diff` | `scan` checks every tracked file instead of the change |
| `base`, `head` | from the event | Commits to compare |
| `sarif-file` | | Also write a SARIF report here |

Outputs: `blocking`, `warnings`, `failed`.

## Pre-commit hook

```sh
npm install --save-dev @nujtech/watchlight
npx watchlight install-hook
```

Or with the [pre-commit](https://pre-commit.com) framework:

```yaml
repos:
  - repo: https://github.com/nujtech-oss/watchlight
    rev: v0.1.1
    hooks:
      - id: watchlight
```

A normal commit is checked in well under a second. Registry lookups only happen when a commit adds a dependency.

## Command line

```sh
watchlight staged                  # the staged change
watchlight range origin/main       # this branch against main
watchlight scan                    # every tracked file, for a first run
watchlight scan --fix              # also strip hidden Unicode from rules files
watchlight staged --format sarif   # text, json, sarif, markdown or github
watchlight init                    # write a starter .watchlight.json
```

Exit codes: `0` passed, `1` failed, `2` usage or git error.

## What it checks

| Check | Blocks | Warns |
| --- | --- | --- |
| Secrets | AWS, GitHub, GitLab, Anthropic, OpenAI, OpenRouter, Groq, xAI, Perplexity, Replicate, Hugging Face, Google, Slack, Stripe, npm, PyPI, SendGrid, Shopify, DigitalOcean, Doppler, Databricks, Vault, Terraform Cloud, Linear, Docker Hub, Sentry, Grafana, Postman, New Relic, Supabase, Figma, Notion, Pulumi, Mapbox, Telegram, Twilio, age and Azure Storage keys; private keys; Slack and Discord webhooks | JWTs, database URLs with a password (not on localhost) |
| Env files | | A real `.env` file in the commit (`.env.example` is fine) |
| Packages | A new dependency that does not exist on its registry (with "did you mean?") | A name one keystroke from a popular package, younger than 14 days, under 50 downloads a week, a registry that could not be reached, or a missing package that may be private (another registry is set, or a Go module of the same owner) |
| MCP configs | Known key patterns, as above; a server that downloads a script and runs it | A literal value for a token, key or password in `env` or `headers`; a remote server on plain `http`. New `npx`/`uvx` servers are looked up like dependencies |
| Agent settings | Claude Code `bypassPermissions`, Codex `danger-full-access`, VS Code auto-approve for all tools or all terminal commands, hooks or dev container commands that pipe a download into a shell | Broad allow rules such as `Bash` or `Bash(curl:*)`, new hooks, `enableAllProjectMcpServers`, Codex `approval_policy = "never"`, Gemini CLI `autoAccept`, Workspace Trust off, committed `settings.local.json` |
| Workflows | Issue or pull request text inside `run:` or `script:`; `pull_request_target` or `workflow_run` plus a checkout of the pull request; `toJSON(secrets)` | `permissions: write-all` |
| Install scripts | A `preinstall`, `install` or `postinstall` script that downloads and runs something | A new `preinstall`, `install` or `postinstall` script |
| Lockfiles and registries | | A new registry in `.npmrc` or `.yarnrc`; a package downloaded from a host that is not a public registry or one set in `.npmrc`, or over plain `http` |
| Hidden Unicode | Tag characters, zero-width and bidi characters in AI rules files | Bidi controls in any other file (Trojan Source) |

Only what the change adds is reported. A setting that was already on the base branch is not flagged again.

Rules files: `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `.cursorrules`, `.cursor/rules/`, `.windsurfrules`, `.clinerules`, `.github/copilot-instructions.md`, `.github/instructions/`, `.claude/commands/`, `.claude/agents/`, `.claude/skills/`, Kiro steering, Amazon Q and Augment rules, MCP configs and more. See [src/core/unicode.ts](https://github.com/nujtech-oss/watchlight/blob/main/src/core/unicode.ts). Emoji, and the joiners that Persian, Hindi and related scripts need, are allowed.

## Settings

Put a `.watchlight.json` at the repo root (`watchlight init` writes one with every setting explained). Every key is optional, and comments are allowed. Editors can validate it with [schema/watchlight.schema.json](https://github.com/nujtech-oss/watchlight/blob/main/schema/watchlight.schema.json).

```json
{
  "failOn": "block",
  "ignorePaths": ["test/fixtures/**"],
  "rulesFiles": ["prompts/**/*.md"],
  "checks": { "workflows": true, "agentConfig": true },
  "packages": { "allow": ["@acme/*", "go:git.acme.dev/*"], "minAgeDays": 14, "minWeeklyDownloads": 50 },
  "allowSecrets": ["3f9a1c0d2b7e"]
}
```

- On a pull request, Watchlight uses the settings from the **base** branch. A pull request, or an agent, cannot switch off the checks that judge it.
- The first `.watchlight.json` also takes effect only after it is merged.
- Unknown keys are reported, never applied. A typo cannot turn a check off.
- Scopes with their own registry in `.npmrc` are never looked up on npmjs.
- Checks you can switch off under `checks`: `secrets`, `envFiles`, `packages`, `unicode`, `mcp`, `agentConfig`, `workflows`, `installScripts`, `lockfiles`.
- To silence one line, add a `watchlight:allow` comment to it. The report lists every finding silenced this way, because the comment comes from the change itself. To silence a known false-alarm secret, add its fingerprint (shown with the finding) to `allowSecrets`.

## Machine-readable output

`--format json` gives every finding with its `check`, `rule`, `severity`, `file`, `line`, `message`, `hint` and `fingerprint`. Literal MCP secrets also carry `meta.server` and `meta.key`, so a secret store can import them and replace each with a reference.

## Part of the Nujtech agent tools

Watchlight shares its secret rules with [Lamplighter](https://github.com/nujtech-oss/lamplighter), which schedules and guards unattended agent runs inside VS Code.

## Contributing and security

See [CONTRIBUTING.md](https://github.com/nujtech-oss/watchlight/blob/main/CONTRIBUTING.md). To report a way around a check, see [SECURITY.md](https://github.com/nujtech-oss/watchlight/blob/main/SECURITY.md).

## Licence

Apache-2.0. Copyright 2026 Nujtech.
