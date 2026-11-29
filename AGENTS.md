# AGENTS.md

`@cosyte/hl7` is our HL7 v2 parser and utility library for Node.js and TypeScript, published on npm
under MIT with zero runtime dependencies. It reads real-world, vendor-quirky messages leniently and
serializes spec-clean HL7, with builders, validation, and vendor profiles on the same model.

## Build and test

Use Node.js 22.22.2 or later (the floor of the shared build tools in `@cosyte/process`) and the
pnpm that `packageManager` in `package.json` pins. The published package itself runs on Node.js 22
or later.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
```

## The gate

CI runs these checks on every pull request, and you run them from the repository root, in this
order, before you push. Use the pnpm that `packageManager` pins (pnpm 10): a newer pnpm refuses the
frozen install, and some tests spawn a bare `pnpm`. The comment above each group names the CI job
that runs it. CI also runs `verify` on Node 22, 24, and 26, the suite under Bun and Deno, a dual
ESM and CJS smoke of the build, and an install of the packed tarball into a clean directory.

```sh
# verify
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm format:check
pnpm phi-scan
pnpm test
pnpm test:coverage
pnpm build
pnpm attw
# coverage-ratchet (after test:coverage)
pnpm quality:check --base origin/main
# mutation (pull requests only)
pnpm mutate changed --base origin/main
pnpm quality:mutation --base origin/main
# scaling-gate
pnpm test:perf
# extras
pnpm check:process
pnpm test:eager
pnpm build
pnpm check:cold-import
pnpm examples
(cd examples/profile-starter-kit && pnpm install --no-frozen-lockfile && pnpm typecheck \
  && pnpm lint && pnpm test && pnpm build)
# documents
pnpm check:readme
pnpm check:claude-card
pnpm check:catalog
pnpm check:docs-content
pnpm check:docs-reference
# check-docs
pnpm check:docs
# no-emdash and no-internal-refs (run the dash gate after git add: it reads tracked files)
pnpm check:no-emdash
pnpm check:no-internal-refs
```

## Rules

- Synthetic data only. Real patient data never enters this repository: not in a fixture, a test, a
  log, an issue, or a commit. `pnpm phi-scan` runs on every commit.
- `docs-content/api/` is generated from the TSDoc of the three entry points: after a change to an
  export or its comment, run `pnpm docs:reference` and commit the pages.
  `pnpm check:docs-reference` fails on a stale page or an export with no TSDoc summary.
- `release/public-api.json`, `release/public-api-arbitraries.json`, and
  `release/public-api-tables.json` record the type surfaces of the three entry points
  (`@cosyte/hl7`, `@cosyte/hl7/arbitraries`, and `@cosyte/hl7/tables`), and
  `test/scripts/api-surface.test.ts` fails when a fresh build differs. After an intended change,
  regenerate with `pnpm build`, then `pnpm api-surface --all --write`, and review the diff.
  `pnpm api-surface` runs `cosyte-api-surface` from `@cosyte/script-utils`.
- A change to anything in the npm tarball (`src/`, `README.md`, or a `package.json` field npm
  shows) carries a changeset (`pnpm changeset`), and every changeset is a `patch`.
  `.changeset/README.md` says how to write one.
- No em or en dashes anywhere, commit messages included.
- `@cosyte/process` owns the build, test, lint, typecheck and format tools and their versions.
  Three stay direct devDependencies, pinned to the versions it pins: `vitest`, because the tests
  import it; `typescript`, because `cosyte-api-surface` prints the surface with the compiler the
  package installs; and `prettier`, because Changesets formats `CHANGELOG.md` with the Prettier
  it finds at the repository root and otherwise falls back to its own bundled Prettier 2.

- Explanation of how something works belongs in `docs-content/`, not in this file or in
  `CLAUDE.md`: they hold commands and rules.

## Contributing

`CLAUDE.md` holds the rules that bind changes here and the failure behind each.
[CONTRIBUTING.md](CONTRIBUTING.md) adds this repository's specifics to the organization's
[contributing guide](https://github.com/cosyte/.github/blob/main/CONTRIBUTING.md).
