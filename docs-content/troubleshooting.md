---
id: troubleshooting
title: Troubleshooting
sidebar_label: Troubleshooting
description: "Common surprises when parsing vendor-quirky HL7 v2: warnings versus errors, strict mode, the fatal codes, garbled text, batches and known limitations."
---

# Troubleshooting

`@cosyte/hl7` follows Postel's Law: the parser is **liberal** (tolerate and warn), the serializer is
**faithful** (it writes back what the parse read). Most surprises come from that split. This page covers the
common ones, then the [Known Limitations](#known-limitations) you should design around.

## "I got warnings, not an error"

That's the default and it's intentional. A vendor quirk becomes a **tolerance warning** on
`msg.warnings`. The parse still succeeds. Each warning carries a stable code you can branch on:

```ts runnable
import { parseHL7 } from "@cosyte/hl7";

// A ZZZ segment isn't a known HL7 segment: tolerated, surfaced as a warning.
const raw = "MSH|^~\\&|A|B|C|D|20260101||ADT^A01|1|P|2.5\rZZZ|1";

const msg = parseHL7(raw);

msg.warnings.some((w) => w.code === "HL7_UNKNOWN_SEGMENT"); // => true
```

The warning codes in `HL7_WARNING_CODES` are a **public, versioned contract**. They won't be renamed under you without a
breaking change. See [Warning and fatal codes](./warning-and-fatal-codes.md) for what each one
means.

## "I want failures, not warnings"

Pass `{ strict: true }`. Strict mode promotes every Tier-2 tolerance warning to a thrown
`Hl7ParseError`, so nothing quirky slips through silently:

```ts runnable throws
import { parseHL7 } from "@cosyte/hl7";

const raw = "MSH|^~\\&|A|B|C|D|20260101||ADT^A01|1|P|2.5\rZZZ|1";

// The same input that warned above now throws under strict.
parseHL7(raw, { strict: true });
```

## "It threw even though I didn't ask for strict"

Four **fatal** structural codes throw regardless of mode. They mean the input isn't recoverable as
HL7 at all: `HL7_NO_MSH_SEGMENT`, `HL7_MSH_TOO_SHORT`, `HL7_INVALID_ENCODING_CHARACTERS`, and `HL7_EMPTY_INPUT`.

```ts runnable throws
import { parseHL7 } from "@cosyte/hl7";

// No MSH, no message: fatal even in the default lenient mode.
parseHL7("");
```

Catch `Hl7ParseError` and read its `code` to distinguish them. Everything _else_ is a warning. Under
`{ strict: true }` the same class is thrown for an escalated warning, with that warning's code in
`err.code`, so treat any code outside `HL7_FATAL_CODES` as one
([When a warning becomes a throw](./tolerance-and-errors.md#when-a-warning-becomes-a-throw)).

## "Non-ASCII text comes out garbled"

Character set is declared in **MSH-18** (HL7 Table 0211). Pass the message as a `Buffer` and the
parser decodes it by that declaration; pass a `string` and it trusts the decoding you did.
`resolveCharset` and `canonicalCharset` show how a given code is treated (decoded or preserved)
before you rely on it. [Character sets](./spec-notes-charset.md) has the table.

## "A batch/file won't parse"

`parseHL7` parses **one** message. For an `FHS`/`BHS`-led batch or file envelope, use `splitBatch`,
which demarcates the individual MSH-led messages, parses each independently (a malformed message is
isolated, never dropping its siblings), and reconciles the declared `BTS-1`/`FTS-1` counts:

```ts runnable
import { splitBatch } from "@cosyte/hl7";

const message = (id: string): string =>
  `MSH|^~\\&|LAB|MAIN|EHR|REF|20260419143000||ORU^R01|${id}|P|2.5\rPID|1||MRN${id}^^^HOSP^MR\r`;

const result = splitBatch("BHS|^~\\&|LAB\r" + message("B1") + message("B2") + "BTS|2\r");

result.messages.map((entry) => entry.ok); // => [true, true]
```

[Split batches and stream large files](./split-batches-and-streams.md) covers failures inside a
batch and files too large for memory.

## Known limitations

Design around these. They're deliberate scope choices, not bugs:

- **Vendor profiles cover formats and Z-segments, not behavior.** Eight built-in profiles ship
  (see [Built-in profiles](./built-in-profiles.md)). Four cite a public interface specification;
  the Epic, Cerner, athenahealth and reference-lab profiles carry what is common in those feeds and
  cite none, so check one against your sender's specification before you rely on it.
- **A miscased segment name resolves, but is not rewritten.** A sender shipping `pid` or `obx`,
  which no segment identifier in the HL7 v2 standard does, is matched by `msg.segments("PID")`, `msg.patient`,
  `observations()` and `msg.get("PID.5")`, and reports `HL7_SEGMENT_CASE`. The comparison folds
  **ASCII** case only, so a non-ASCII lookalike (a dotless Turkish `ı`) is deliberately _not_
  folded into `PID` and surfaces as `HL7_UNKNOWN_SEGMENT` instead: guessing there would invent a
  patient identity the sender never sent. Three consequences worth designing around: the spelling
  that arrived is preserved on `RawSegment.name` and is what `toString()` re-emits, so the
  round-trip stays byte-exact rather than being silently corrected; a lowercase **`msh`** is
  still the `HL7_NO_MSH_SEGMENT` fatal, because MSH is what delimiter discovery reads before any
  segment name exists to fold; and folding necessarily widens the set of malformed lines that
  can be read as a segment at all, so an unescaped line break whose next three characters happen
  to spell a segment name in **any** case (`dg1` as well as `DG1`) yields an empty entry in the
  matching helper. That is the same three-character residue the bounded-messages note below
  describes, and the reason to treat a message carrying unescaped breaks as suspect rather than
  as data.
- **No terminology validation, no network, no bundled codesets.** `codingSystem()` reports what a
  code _claims_ (HL7 Table 0396). It does not validate a value against LOINC, SNOMED CT, RxNorm, or
  any external system, and nothing here makes a network call.
- **No v2 XML group table ships.** `toHl7Xml` takes each message structure's groups from you in
  `groups` and refuses a message without them with `HL7_XML_GROUPS_UNKNOWN`. We removed the ORU_R01 table
  we used to ship because the licence of the HL7 schema it was taken from is unsettled (see
  [Read and write the v2 XML encoding](./read-and-write-v2-xml.md)).
- **One ACK acknowledges one message.** Batch-level ACK reconciliation is out of scope; for MLLP
  transport framing and ACK correlation over the wire, use the sibling package
  [`@cosyte/mllp`](https://docs.cosyte.com/mllp).
- **Datetimes are fidelity values, not eager `Date`s.** `TS` fields preserve the raw string and a
  `precision` so timezone and precision are never silently lost; convert to a `Date` explicitly when
  you need one.
- **`Hl7ParseError.snippet` is the field to redact first.** It carries up to 40 characters of raw
  input verbatim and the library never redacts it, so scrub it at your logging edge. Under
  `{ strict: true }` the escalated error carries a `snippet` of the first 40 characters of the input,
  so it remains the field to redact on that path too.
- **Warning and error _messages_ are bounded, but not absolutely content-free.** A token lifted from
  the input is echoed **only when it matches the form the spec defines for it**: a three-character
  segment identifier, an MSH-9 type, an MSH-12 version, or a charset label the closed Table 0211
  actually contains. Anything else becomes `<withheld>`. That is what stops an unescaped line break
  inside a narrative field, which HL7 v2 requires to be sent as `\.br\` and which real senders send
  raw anyway, from forging a "segment identifier" out of a line of clinical text. A message cannot
  carry a field's value, but it can carry a residue of up to three characters when a malformed line
  happens to look like a segment identifier, so prefer logging `w.code` and `w.position` over
  `w.message` if your posture is strict.
- **Below 1.0.** The warning codes in `HL7_WARNING_CODES` are a stable contract, and so are the exported functions and
  the message and helper surfaces. Below 1.0 a breaking change can ship in a patch release, and
  the changelog says how to migrate, so pin the exact version rather than a caret range. For the
  published version, ask the registry (`npm view @cosyte/hl7 version`) rather than a doc page.

## Still stuck?

Open an issue at [github.com/cosyte/hl7/issues](https://github.com/cosyte/hl7/issues) with a
**synthetic** (never real-PHI) message that reproduces it.
