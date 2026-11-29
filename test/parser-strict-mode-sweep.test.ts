/**
 * Strict-mode sweep. For every fixture in
 * `test/fixtures/vendor-quirks/`, asserts:
 *   - lenient parse succeeds (every fixture is a structurally valid
 *     HL7 message that the parser can accept)
 *   - if the target warning code is wired in the current parser (see
 *     `EMITTING_CODES` below), `msg.warnings` contains that code AND
 *     strict-mode parse throws `Hl7ParseError`
 *   - codes whose factory functions exist in `src/parser/warnings.ts`
 *     but have no parser call site today are registered with `it.todo`
 *     so the sweep self-documents the gap and a future plan that wires
 *     an emit site auto-promotes the todo into a passing test without
 *     touching this file.
 *
 * The fixture filename is the kebab-case of its target code; adding a new fixture file to the directory auto-joins the
 * sweep (`readdirSync` + `describe.each`). See
 * `test/fixtures/vendor-quirks/README.md` for per-fixture notes.
 *
 * Co-triggered warnings are permitted; we use `.toContain` on
 * the codes array, not `.toEqual([code])`.
 */

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { parseHL7 } from "../src/index.js";
import { Hl7ParseError } from "../src/parser/errors.js";
import type { ParseOptions } from "../src/parser/types.js";

import { fileToCode } from "./_helpers/fixture-code.js";

const VQ_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "vendor-quirks");

const fixtures = readdirSync(VQ_DIR)
  .filter((f) => f.endsWith(".hl7"))
  .sort();

/**
 * Warning codes the lenient parser actively emits today. Derived by probing
 * every fixture and recording which `msg.warnings` codes surface. Other codes
 * in `src/parser/warnings.ts::HL7_WARNING_CODES` have factory functions but no
 * call site in the parser pipeline (HL7_EXTRA_FIELDS,
 * HL7_DUPLICATE_REQUIRED_SEGMENT, HL7_MISSING_REQUIRED_FIELD, HL7_OUT_OF_ORDER_SEGMENT,
 * HL7_VERSION_MISMATCH, HL7_TIMESTAMP_FALLBACK_FORMAT).
 *
 * When a future plan wires one of those factories into the parser, move its
 * code from the `NON_EMITTING_CODES` set into `EMITTING_CODES` and the
 * sweep auto-promotes its `it.todo` blocks into full assertions.
 *
 * See `test/fixtures/vendor-quirks/README.md` for the full status matrix.
 */
const EMITTING_CODES: ReadonlySet<string> = new Set<string>([
  "HL7_MLLP_FRAMING_STRIPPED",
  "HL7_FIELD_WHITESPACE_TRIMMED",
  "HL7_UNKNOWN_ESCAPE_SEQUENCE",
  "HL7_UNKNOWN_SEGMENT",
  "HL7_ENCODING_MISMATCH",
  "HL7_UNKNOWN_CHARSET",
  // Wired when segment-name lookup became case-folding: `segment-case.hl7`
  // ships a lowercase `pid`, which now resolves as PID and reports the
  // deviation here instead of misreporting the segment as absent from the
  // HL7 standard. Promotes this fixture's two `it.todo`s into assertions.
  "HL7_SEGMENT_CASE",
]);

/**
 * Per-fixture parse options. Every fixture is read as a Buffer so the
 * HL7_UNKNOWN_CHARSET codepath in `normalizeBuffer` is exercised where
 * relevant; most fixtures parse with default options. The
 * `encoding-mismatch.hl7` fixture declares MSH-18=`UTF-8` and requires the
 * caller to override with a disagreeing `options.charset` to trigger the
 * HL7_ENCODING_MISMATCH emit site in `resolveBufferCharset`.
 */
const PER_FIXTURE_OPTIONS: Readonly<Record<string, ParseOptions>> = {
  "encoding-mismatch.hl7": { charset: "ASCII" },
};

function readAsBuffer(file: string): Buffer {
  return readFileSync(path.join(VQ_DIR, file));
}

function optionsFor(file: string, extra?: ParseOptions): ParseOptions {
  const base = PER_FIXTURE_OPTIONS[file];
  if (base === undefined && extra === undefined) return {};
  return { ...(base ?? {}), ...(extra ?? {}) };
}

describe("vendor-quirks fixture sweep", () => {
  it("the directory contains exactly 13 fixtures (one per HL7_WARNING_CODES entry)", () => {
    expect(fixtures).toHaveLength(13);
  });

  describe.each(fixtures)("vendor-quirks/%s", (file) => {
    const buf = readAsBuffer(file);
    const expectedCode = fileToCode(file);
    const lenientOptions = optionsFor(file);
    const strictOptions = optionsFor(file, { strict: true });
    const isEmitting = EMITTING_CODES.has(expectedCode);

    it("lenient mode: parse succeeds (fixture is structurally valid HL7)", () => {
      expect(() => parseHL7(buf, lenientOptions)).not.toThrow();
    });

    if (isEmitting) {
      it("lenient mode: msg.warnings contains the expected code", () => {
        const msg = parseHL7(buf, lenientOptions);
        const codes = msg.warnings.map((w) => w.code);
        expect(codes).toContain(expectedCode);
      });

      it("strict mode: throws Hl7ParseError", () => {
        expect(() => parseHL7(buf, strictOptions)).toThrow(Hl7ParseError);
      });
    } else {
      it.todo(
        `lenient mode: msg.warnings contains ${expectedCode} (factory wired, parser call site pending: see vendor-quirks/README.md)`,
      );
      it.todo(
        `strict mode: throws Hl7ParseError for ${expectedCode} (blocked on the lenient emit site landing first)`,
      );
    }
  });
});
