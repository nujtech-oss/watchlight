# Changelog

## 0.1.1

- Maintenance release. The checks are unchanged; the build tools and the GitHub Actions the project uses are up to date.
- npm releases are now published straight from GitHub with trusted publishing, so each one carries proof of the commit it was built from.

## 0.1.0

- First version: GitHub Action, pre-commit hook and `watchlight` CLI.
- Checks: secrets in added lines (over 45 formats), committed `.env` files, new dependencies that do not exist (npm, PyPI, crates.io, Go), look-alike names of popular packages with "did you mean?", new or rarely used dependencies, literal secrets, download-and-run commands and plain-http servers in MCP configs, permissive agent settings (Claude Code, Codex, VS Code, Gemini CLI, dev containers), agent hooks, workflow script injection and pwn requests, install scripts, lockfile hosts, hidden Unicode in AI rules files, bidi controls elsewhere.
- Output as text, GitHub annotations and job summary, JSON, SARIF and Markdown.
- `watchlight scan --fix` strips hidden Unicode from rules files. `watchlight init` writes a starter config.
- `.watchlight.json` accepts comments and trailing commas, and has a JSON schema.
- Settings are read from the base branch only. Findings silenced by a comment are listed.
