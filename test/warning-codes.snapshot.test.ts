/**
 * Public-API stability snapshot for `HL7_WARNING_CODES` (and the Tier-3
 * `HL7_FATAL_CODES`). The set of codes the parser can emit is part of the
 * package's PUBLIC contract: consumers narrow on `warning.code` /
 * `err.code`, so renaming or removing a code is a BREAKING change.
 *
 * Snapshotting the full sorted code set turns any such change into a failing
 * test with a readable diff: a deliberate tripwire. Updating the snapshot
 * (`vitest -u`) is the explicit acknowledgement that the public surface
 * changed, and that a patch changeset is owed whose `What a caller must
 * change:` paragraph names each renamed or removed code.
 *
 * Inline snapshots (not external `.snap` files) keep the expected surface
 * reviewable directly in the diff.
 */

import { sortedCodeSet } from "@cosyte/test-utils";
import { describe, expect, it } from "vitest";

import {
  AMBIGUOUS_DATE_ORDER,
  FATAL_CODES,
  FINDING_CODES,
  HL7_AMBIGUOUS_DATE_ORDER,
  HL7_ENCODE_ERROR_CODES,
  HL7_FATAL_CODES,
  HL7_FINDING_CODES,
  HL7_PROFILE_DEFINITION_ERROR_CODES,
  HL7_SCHEMA_ERROR_CODES,
  HL7_STRUCTURE_FINDING_CODES,
  HL7_USAGE_ERROR_CODES,
  HL7_WARNING_CODES,
  HL7_XML_ERROR_CODES,
  STRUCTURE_FINDING_CODES,
  WARNING_CODES,
  XML_ERROR_CODES,
} from "../src/index.js";

/**
 * Sorted by the shared `sortedCodeSet`, which compares by code point rather than by locale, so the
 * snapshot is identical on every machine.
 */
function sortedWarningCodes(): string[] {
  return sortedCodeSet(HL7_WARNING_CODES);
}

/** Sorted list of the public Tier-3 fatal code strings, the same way. */
function sortedFatalCodes(): string[] {
  return sortedCodeSet(HL7_FATAL_CODES);
}

describe("public API: HL7_WARNING_CODES surface is stable", () => {
  it("the sorted set of Tier-2 warning codes matches the locked snapshot", () => {
    expect(sortedWarningCodes()).toMatchInlineSnapshot(`
      [
        "HL7_ACK_NO_CORRELATION_ID",
        "HL7_BATCH_COUNT_MISMATCH",
        "HL7_BATCH_MISSING_TRAILER",
        "HL7_ENCODING_MISMATCH",
        "HL7_FIELD_WHITESPACE_TRIMMED",
        "HL7_MERGE_MISSING_PRIOR_OR_SURVIVOR",
        "HL7_MISSING_EXPECTED_GROUP",
        "HL7_MLLP_FRAMING_STRIPPED",
        "HL7_NON_REPEATING_FIELD_REPEATED",
        "HL7_SEGMENT_CASE",
        "HL7_TIMESTAMP_FALLBACK_FORMAT",
        "HL7_UNKNOWN_CHARSET",
        "HL7_UNKNOWN_ESCAPE_SEQUENCE",
        "HL7_UNKNOWN_SEGMENT",
        "HL7_UNSUPPORTED_CHARSET",
        "HL7_UNTERMINATED_STREAM_MESSAGE",
      ]
    `);
  });

  it("HL7_WARNING_CODES keys equal their values (registry self-consistency)", () => {
    for (const [k, v] of Object.entries(HL7_WARNING_CODES)) expect(k).toBe(v);
  });

  it("there are exactly 16 Tier-2 warning codes", () => {
    expect(Object.keys(HL7_WARNING_CODES)).toHaveLength(16);
  });
});

describe("public API: HL7_FATAL_CODES surface is stable", () => {
  it("the sorted set of Tier-3 fatal codes matches the locked snapshot", () => {
    expect(sortedFatalCodes()).toMatchInlineSnapshot(`
      [
        "HL7_EMPTY_INPUT",
        "HL7_INVALID_ENCODING_CHARACTERS",
        "HL7_MSH_TOO_SHORT",
        "HL7_NO_MSH_SEGMENT",
      ]
    `);
  });

  it("there are exactly 4 Tier-3 fatal codes", () => {
    expect(Object.keys(HL7_FATAL_CODES)).toHaveLength(4);
  });
});

describe("public API: every code carries the package prefix", () => {
  const registries: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    HL7_FATAL_CODES,
    HL7_WARNING_CODES,
    HL7_XML_ERROR_CODES,
    HL7_ENCODE_ERROR_CODES,
    HL7_FINDING_CODES,
    HL7_STRUCTURE_FINDING_CODES,
    HL7_USAGE_ERROR_CODES,
    HL7_PROFILE_DEFINITION_ERROR_CODES,
    HL7_SCHEMA_ERROR_CODES,
  };

  it.each(Object.entries(registries))(
    "%s keys equal their values, each prefixed HL7_",
    (_, reg) => {
      for (const [k, v] of Object.entries(reg)) {
        expect(k).toBe(v);
        expect(v).toMatch(/^HL7_[A-Z0-9_]+$/u);
      }
    },
  );

  it("no code appears in two registries", () => {
    const all = Object.values(registries).flatMap((r) => Object.values(r));
    expect(new Set(all).size).toBe(all.length);
  });

  it("the ambiguity code is prefixed", () => {
    expect(HL7_AMBIGUOUS_DATE_ORDER).toBe("HL7_AMBIGUOUS_DATE_ORDER");
  });
});

describe("deprecated registries map each old name to its prefixed code", () => {
  const aliases: readonly (readonly [
    Readonly<Record<string, string>>,
    Readonly<Record<string, string>>,
    string,
  ])[] = [
    [FATAL_CODES, HL7_FATAL_CODES, "HL7_"],
    [WARNING_CODES, HL7_WARNING_CODES, "HL7_"],
    [XML_ERROR_CODES, HL7_XML_ERROR_CODES, "HL7_XML_"],
    [FINDING_CODES, HL7_FINDING_CODES, "HL7_"],
    [STRUCTURE_FINDING_CODES, HL7_STRUCTURE_FINDING_CODES, "HL7_"],
  ];

  it.each(aliases)("old keys resolve to the new values", (old, current, prefix) => {
    expect(Object.keys(old)).toHaveLength(Object.keys(current).length);
    for (const [k, v] of Object.entries(old)) expect(v).toBe(`${prefix}${k}`);
    expect(new Set(Object.values(old))).toEqual(new Set(Object.values(current)));
  });

  it("the deprecated ambiguity constant holds the prefixed code", () => {
    expect(AMBIGUOUS_DATE_ORDER).toBe(HL7_AMBIGUOUS_DATE_ORDER);
  });
});
