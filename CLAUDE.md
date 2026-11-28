# @cosyte/hl7

Our HL7 v2 parser and utility library for Node.js and TypeScript, public on npm under MIT with zero
runtime dependencies. It reads vendor-quirky messages leniently (a warning, not a throw, short of
structural corruption) and writes a parsed message back as it was read; its builders write
spec-clean HL7, and it carries validation and vendor profiles.

@AGENTS.md

## Gate

The gate is under "The gate" in `AGENTS.md`, in CI's order. Run all of it before you push. The
required checks are in the ruleset on `main`: `gh api repos/cosyte/hl7/rules/branches/main`.

## Hazard

Every message this library reads can carry a patient's identity and clinical record. The failure
that hurts is the quiet one: a field parsed wrong but plausible travels downstream as an allergy
nobody sees or a dose that is off, and nothing flags it. When a value is in doubt, warn rather than
guess, and keep message text out of errors, warnings and logs.

## Rules

- Errors, warnings and model identifiers (`Segment.type`, `Hl7Message.version`) carry bounded
  tokens from `src/parser/tokens.ts`, never raw message text: a name and a record number once
  reached `Hl7ParseWarning.message` (#70).
- Both `attw` scripts (root and starter kit) stay `cosyte-attw`: bare `attw` passes no types (#78).
- A change to anything in the npm tarball adds a changeset, always a `patch` (2026-11-07). Say
  what a consumer gains: an all-`patch` queue once hid seven additions (#113). Never hand-edit
  `CHANGELOG.md`: the summary is the entry (#87).
- A changeset's first sentence becomes the release bullet: short, for a consumer, no internal ids.
  The release refused two such sentences and published nothing (#65, #76).
- `README.md`, `docs-content/` and `/** */` comments in `src/` (they ship in `dist/*.d.ts`) carry
  no internal ids, phase language or private paths. Translate a hit; never delete a doc comment to
  pass `pnpm check:no-internal-refs` (#62, #64).
- `.github/workflows/release.yml` keeps all four grants (`actions: read`, `contents: write`,
  `id-token: write`, `pull-requests: write`): without them every release failed at startup
  (#34, #98).
- Never add the `@cosyte` exemption to the kit's `pnpm-workspace.yaml`: consumers copy it and keep
  its 24-hour release-age floor. CI's `extras` job exempts its runner copy only (2026-11-08).
