# Changesets

Use this folder for release notes and version intent.

For each user-facing package change, run:

```bash
pnpm changeset
```

Choose:

- `patch` for fixes, docs and package polish, and small behavior improvements
- `minor` for additive features
- `major` for breaking API, import or package changes

Commit the changeset file with the feature PR. `pnpm version-packages` applies pending changesets to `package.json` and `CHANGELOG.md`. This repository has no npm release workflow.
