# Contributing to Watchlight

Thanks for helping. Bugs, false alarms and ideas go in [issues](../../issues/new/choose). Never post a real key.

## Set up, build and test

You need Node 20 or newer and git.

```bash
npm ci
npm run typecheck
npm test            # includes the bundled Action on a shallow checkout
npm run build       # writes dist/, which is committed: GitHub runs it from there
```

## Before you open a pull request

- `npm run typecheck` and `npm test` pass, and `dist/` is built from your change.
- A new rule comes with a test that it fires, and one that ordinary code does not set it off. A false alarm on every pull request teaches people to ignore the check.
- New secret formats need a distinctive shape that the vendor documents. Put the date you checked it next to the rule.
- Fake keys in tests are put together at run time (`test/helpers.ts`), so no scanner takes them for real ones.
- A finding never shows the key itself, and settings never come from the change being judged.
- Add a line to CHANGELOG.md under "Unreleased".

## Code of conduct

Everyone taking part agrees to follow our [Code of Conduct](CODE_OF_CONDUCT.md).
