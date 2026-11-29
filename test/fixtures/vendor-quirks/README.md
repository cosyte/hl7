# vendor-quirks fixtures

One fixture per Tier-2 warning code in
`src/parser/warnings.ts::HL7_WARNING_CODES` that a fixture can trigger. Each
fixture parses in lenient mode and (for warnings the parser currently
emits) surfaces the named code in `msg.warnings` and throws
`Hl7ParseError` under `{ strict: true }`. The count is asserted by the
sweep rather than stated here, because a number in this sentence went
stale the moment a code was added.

## Filename contract (Plan 07-04 D-12)

Each filename is the kebab-case of the UPPER_SNAKE warning code, without its `HL7_` prefix:

```
mllp-framing-stripped.hl7      →  HL7_MLLP_FRAMING_STRIPPED
field-whitespace-trimmed.hl7   →  HL7_FIELD_WHITESPACE_TRIMMED
```

`test/parser-strict-mode-sweep.test.ts` derives the expected code via
`test/_helpers/fixture-code.ts::fileToCode`.

## Source of truth

`src/parser/warnings.ts::HL7_WARNING_CODES` (lines 26 to 40) is authoritative for
the code list. Adding a fixture for a new code requires (a) adding the code
to `HL7_WARNING_CODES` first, a project-level decision (Phase 5 D-27/D-28 and
Phase 6 D-31 carry forward the no-new-codes constraint), then (b)
authoring the fixture here.

## Fixture inventory

| Filename                        | Code                            | Emits today? | Trigger / profile pairing                                       |
| ------------------------------- | ------------------------------- | ------------ | --------------------------------------------------------------- |
| `mllp-framing-stripped.hl7`     | `HL7_MLLP_FRAMING_STRIPPED`     | yes          | Wrapped in `0x0B` + body + `0x1C 0x0D` (read as Buffer)         |
| `field-whitespace-trimmed.hl7`  | `HL7_FIELD_WHITESPACE_TRIMMED`  | yes          | PID-3 leading/trailing whitespace                               |
| `unknown-escape-sequence.hl7`   | `HL7_UNKNOWN_ESCAPE_SEQUENCE`   | yes          | `\Z99\` in OBX-5                                                |
| `unknown-segment.hl7`           | `HL7_UNKNOWN_SEGMENT`           | yes          | `ZZZ` segment not in KNOWN_SEGMENTS and no profile claim        |
| `encoding-mismatch.hl7`         | `HL7_ENCODING_MISMATCH`         | yes*         | MSH-18=`UTF-8`; sweep passes `options.charset="ASCII"` override |
| `unknown-charset.hl7`           | `HL7_UNKNOWN_CHARSET`           | yes          | MSH-18=`ISO IR 999` (unknown); read as Buffer                   |
| `segment-case.hl7`              | `HL7_SEGMENT_CASE`              | yes          | Lowercase `pid`; resolves as PID and reports the case           |
| `timestamp-fallback-format.hl7` | `HL7_TIMESTAMP_FALLBACK_FORMAT` | **no**       | MSH-7 ISO-8601; emit site only fires from composite callers     |

\* `HL7_ENCODING_MISMATCH` emits only when `options.charset` is supplied and
disagrees with MSH-18 (see `resolveBufferCharset` in
`src/parser/index.ts`). The sweep wires that option for this fixture only.

## Parser emission status

Seven codes have active emit sites in the lenient default parser; **one
code has a factory function in `src/parser/warnings.ts` but no call site a
parse reaches**:

- `HL7_TIMESTAMP_FALLBACK_FORMAT`: `timestampFallbackFormat()` is emitted
  only by `parseDtmCascade` when an `emit` + `position` is supplied.
  The composite `.asTs()` call site in `src/model/types/ts.ts` uses
  `parseDtm` (strict, no fallback, silent per Phase 3 D-10). The meta builder in
  `src/helpers/meta.ts` calls `parseDtmCascade` without `emit`, so the
  warning cannot reach `msg.warnings` through `msg.meta` access either.

These are **latent Tier-2 codes**: reserved in the enum and locked by the
no-new-codes constraint (Phase 5 D-27/D-28), but not yet wired into the
parser. Wiring them is future work; the fixtures are authored now so that
when a future plan lands the emit site, the sweep automatically validates
it with zero test changes.

## Co-trigger policy (Plan 07-04 D-14)

Some fixtures emit additional warnings beyond their target. The sweep uses
`.toContain(code)` (not `.toEqual([code])`), so co-triggers do not fail the
test. `segment-case.hl7` is the case that motivated the policy: it used to
emit `HL7_UNKNOWN_SEGMENT` instead of its target, because the segment lookup was
case-sensitive and `pid` matched nothing. It now emits `HL7_SEGMENT_CASE` and no
`HL7_UNKNOWN_SEGMENT`, since `PID` is a known segment name.

## Adding a new fixture

1. Confirm the target code exists in `src/parser/warnings.ts::HL7_WARNING_CODES`.
2. Author the fixture using `\r` separators, synthetic data, and the minimum
   bytes needed to trigger the target code.
3. Name the file as the kebab-case of the code.
4. The sweep at `test/parser-strict-mode-sweep.test.ts` picks it up
   automatically (`readdirSync` + `describe.each`).
5. Update the inventory table above, including the "Emits today?" column.
6. If the fixture requires `options.charset` or another non-default call
   signature, extend the per-filename option map in the sweep.

## Byte format

All fixtures use `\r` (`0x0D`) segment separators with **no trailing
newline**, except `mllp-framing-stripped.hl7` which additionally has
`0x0B` / `0x1C 0x0D` MLLP framing bytes. Fixtures were authored by
`scripts/write-vendor-quirks.mjs` so the byte content is reproducible.

## Synthetic data

All MRNs follow the `MRN-VQ-###` pattern; patient names are `Doe^John`.
No PHI. Message control IDs are `MSGVQ001`..`MSGVQ013`.
