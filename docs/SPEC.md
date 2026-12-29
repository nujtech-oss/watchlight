# Watchlight spec (v0.1)

Watchlight runs Lamplighter's output guards on every pull request and every commit, not only on scheduled runs.

## Why

- AI-assisted commits leak secrets at 3.2% vs a 1.5% baseline (GitGuardian, via CSA research note, March 2026).
- About 20% of AI package suggestions in one study did not exist (slopsquatting).
- Hidden Unicode in AI rules files can steer agents into writing backdoors (Pillar Security, "rules file backdoor").

## Surfaces

| Surface | Status |
| --- | --- |
| GitHub Action `nujtech-oss/watchlight` (node24) | Done: annotations, one job summary, outputs, optional SARIF |
| Pre-commit hook (`watchlight install-hook`, pre-commit framework) | Done |
| CLI (`staged`, `range`, `scan`, `scan --fix`, `init`, `install-hook`) | Done |
| VS Code panel inside Lamplighter | Later: Lamplighter imports `src/core` |
