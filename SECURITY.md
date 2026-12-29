# Security policy

Watchlight decides whether a change may merge, so a way around a check is a security problem. We treat those reports as a priority.

## Reporting a problem

Please report security problems privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. Don't open a public issue, and don't include a real key.

We aim to reply within 3 working days and to ship a fix for confirmed problems within 30 days.

## Supported versions

Only the latest release gets security fixes.

## What leaves your machine

The names of newly added packages go to their public registries (npm, PyPI, crates.io and the Go module proxy) to check that they exist. Nothing else is sent, and there is no telemetry. `--offline` or `offline: true` turns the lookups off. Packages listed under `packages.allow`, and scopes with their own registry in `.npmrc`, are never looked up.

## Limits to know about

- **A pull request can edit the workflow that runs Watchlight.** Make the check required in your branch rules, so a pull request that removes it cannot merge.
- **A `watchlight:allow` comment is part of the change.** Watchlight lists every finding silenced that way in its report. Read that line.
- **It finds known patterns.** It does not replace a review, or revoking a key that was already pushed.
