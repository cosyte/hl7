# Changesets

This folder is managed by [Changesets](https://github.com/changesets/changesets). Changesets drives
the **version bump**, the **publish**, and the **release section in `CHANGELOG.md`**: a release
writes its own version heading there from the changesets it consumed. So **the changeset summary
is the changelog entry**. Write it there and do not hand-edit `CHANGELOG.md`, whose sections above
`## Released before this file was generated` are generated output.

Add a changeset for every change to something in the npm tarball (`src/`, `README.md`, or a
`package.json` field npm shows). A change to `docs-content/`, tests, CI, or scripts gets none, and
an empty changeset is never written:

```bash
pnpm changeset
```

Pick **patch**, always: an addition, a fix, and a breaking change are all patches. A minor or a
major is never picked here. The summary says what the consumer gains. A change a caller must act on
(a renamed or removed export or code, a narrowed input) adds a paragraph that opens
`What a caller must change:` and says what to edit; a change that needs nothing from callers
carries no marker at all. Adding a warning or error code needs nothing from callers.
