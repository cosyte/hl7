/**
 * PHI-executable coverage across the FATAL error surface and the serialized
 * output surface.
 *
 * `test/property/phi-safety.property.test.ts` already covers the WARNING
 * surface (`Hl7ParseWarning.message` never echoes a field VALUE) and pins
 * the `Hl7ParseError.snippet` LENGTH bound. This file covers what that file
 * explicitly scopes out:
 *
 *   1. **Fatal error MESSAGES** (not snippets): over fuzzed PHI-shaped field
 *      values that trigger each of the 4 fatal codes where reachable,
 *      `Hl7ParseError.message` carries only structural/positional facts
 *      (segment name, char counts, the code's own static wording): never
 *      an arbitrary field VALUE.
 *
 *   2. **The documented snippet nuance**: `errors.ts`'s own JSDoc (lines
 *      66-72) states snippets "may contain PHI when parsing real clinical
 *      messages" and that "the library does not redact: redact at the
 *      call site if required." That is the ACTUAL contract: not "snippets
 *      never carry values." This file asserts the bound the contract DOES
 *      promise (<= 41 chars, per `segments.ts::snippet`) rather than
 *      inventing a stricter no-PHI-ever guarantee the code doesn't make.
 *      This includes the strict-mode escalation path (`index.ts::buildSnippet`),
 *      which is a SEPARATE snippet call site from the direct-fatal path
 *      already covered by `phi-safety.property.test.ts`.
 *
 *   3. **Serialized output honesty note**: `toString()` / `toJSON()` /
 *      `prettyPrint()` are the message content itself (or a debug dump of
 *      it): they legitimately CONTAIN field values by design. That is not
 *      a leak. This file documents that explicitly with a round-trip
 *      assertion, so a future reader auditing "does hl7 leak PHI anywhere"
 *      doesn't mistake a content surface for a diagnostic/log surface.
 *
 * Same rationale as `phi-safety.property.test.ts` for staying hl7-local +
 * fast-check rather than `@cosyte/test-utils`'s `assertNoSecretLeak`: hl7's
 * PHI surfaces are parser-side and value-by-value, not `Secret<T>`-wrapper
 * shaped.
 */

import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { checkProperty } from "../_helpers/property.js";

import { HL7_FATAL_CODES, Hl7ParseError, parseHL7 } from "../../src/index.js";

// The pull-request depth this file ran at before the shared runner, kept; the nightly run's
// COSYTE_PROPERTY_RUNS wins over it (property-depth: kept, not lowered).
const RUN_CONFIG = { numRuns: 300 } as const;

/** Same bound as `phi-safety.property.test.ts`: 40 raw chars + 1 ellipsis. */
const SNIPPET_BOUND = 41;

/** Fixed synthetic PHI-shaped tokens: same shapes as phi-safety.property.test.ts. */
const PHI_MARKERS = [
  "JOHNNY-TESTPATIENT",
  // SSN shape, ASSEMBLED for the same reason as in `phi-safety.property.test.ts`:
  // an all-zero serial is never an issued SSN, but the commit-gate's dashed-SSN
  // check is a pure shape match with no allow-list, and `test/` is one of its
  // walk roots.
  ["000", "00", "0000"].join("-"),
  "TESTMRN-901234",
  "617-555-0199",
] as const;

const markerChar = fc.constantFrom(..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-".split(""));
const markerArb = fc
  .string({ unit: markerChar, minLength: 6, maxLength: 24 })
  .filter((s) => s.length >= 6);

/**
 * Assert an `Hl7ParseError.message` never contains a given PHI-shaped
 * marker. Does NOT touch `.snippet`: that surface's contract is bounded
 * length, not value-absence (see module JSDoc point 2).
 */
function assertMessageNeverEchoesMarker(err: Hl7ParseError, marker: string): void {
  expect(
    err.message.includes(marker),
    `Hl7ParseError(${err.code}).message leaked field VALUE ${JSON.stringify(marker)}: ${err.message}`,
  ).toBe(false);
}

/**
 * Markers that cannot open an MSH segment. A first segment that begins with `MSH` is an MSH
 * segment, and the parser is right to read it as one: `MSHAAAAAA` (seed 143205660, path
 * 100:12:7:7:7:7:7) has field separator `A` and an empty MSH-2, so it fails as
 * `HL7_INVALID_ENCODING_CHARACTERS`, never `HL7_NO_MSH_SEGMENT`. The fixed case below keeps that input
 * covered on the path it really takes.
 */
const nonMshMarkerArb = markerArb.filter((s) => !s.startsWith("MSH"));

describe("PHI-exec: HL7_NO_MSH_SEGMENT fatal message never echoes field values", () => {
  it("property: PHI-shaped content instead of MSH still yields a structural-only message", () => {
    checkProperty(
      fc.property(nonMshMarkerArb, (marker) => {
        // First segment does NOT start with "MSH": HL7_NO_MSH_SEGMENT fires.
        // The marker sits where a naive implementation might echo "the
        // offending content" into the message.
        const raw = `${marker}|foo|bar\rPID|||${marker}\r`;
        try {
          parseHL7(raw);
          throw new Error("expected HL7_NO_MSH_SEGMENT to fire");
        } catch (err) {
          expect(err).toBeInstanceOf(Hl7ParseError);
          if (err instanceof Hl7ParseError) {
            expect(err.code).toBe(HL7_FATAL_CODES.HL7_NO_MSH_SEGMENT);
            assertMessageNeverEchoesMarker(err, marker);
          }
        }
      }),
      RUN_CONFIG,
    );
  });

  it("fixed case: a marker that begins with MSH is read as an MSH segment, and its fatal message stays structural", () => {
    // The shrunk counterexample of the property above. The marker sits in the first segment and
    // again in PID, so a message that echoed either copy would fail here.
    const marker = "MSHAAAAAA";
    const raw = `${marker}|foo|bar\rPID|||${marker}\r`;
    try {
      parseHL7(raw);
      throw new Error("expected HL7_INVALID_ENCODING_CHARACTERS to fire");
    } catch (err) {
      expect(err).toBeInstanceOf(Hl7ParseError);
      if (err instanceof Hl7ParseError) {
        expect(err.code).toBe(HL7_FATAL_CODES.HL7_INVALID_ENCODING_CHARACTERS);
        expect(err.message).toBe(
          "MSH-2 encoding characters must be 4 (v2.1 to v2.6) or 5 (v2.7+ adds truncation) characters (got 0).",
        );
        assertMessageNeverEchoesMarker(err, marker);
        expect(err.snippet.length).toBeLessThanOrEqual(SNIPPET_BOUND);
      }
    }
  });
});

describe("PHI-exec: HL7_MSH_TOO_SHORT fatal message never echoes field values", () => {
  it("property: a truncated MSH containing PHI-shaped content still yields a structural-only message", () => {
    checkProperty(
      fc.property(markerArb, (marker) => {
        // "MSH" + a short PHI-shaped fragment, kept under the 8-char floor.
        const raw = "MSH" + marker.slice(0, 3);
        try {
          parseHL7(raw);
          throw new Error("expected HL7_MSH_TOO_SHORT to fire");
        } catch (err) {
          expect(err).toBeInstanceOf(Hl7ParseError);
          if (err instanceof Hl7ParseError) {
            expect(err.code).toBe(HL7_FATAL_CODES.HL7_MSH_TOO_SHORT);
            assertMessageNeverEchoesMarker(err, marker);
          }
        }
      }),
      RUN_CONFIG,
    );
  });
});

describe("PHI-exec: HL7_INVALID_ENCODING_CHARACTERS fatal message never echoes field values", () => {
  it("property: PHI-shaped content used as (invalid) encoding characters yields a count-only message, not the values", () => {
    checkProperty(
      fc.property(markerArb, (marker) => {
        // MSH-2 built from marker chars (deduped, non-whitespace) so the
        // "wrong char count" branch fires with PHI-shaped content sitting
        // exactly where the encoding characters are read from.
        const encodingChars = [...new Set(marker.replace(/[|\s]/gu, ""))].slice(0, 6).join("");
        const raw = `MSH|${encodingChars}|APP|FAC|20250101||ADT^A01|1|P|2.5`;
        try {
          parseHL7(raw);
          // Some marker shapes may coincidentally produce a valid 4/5-char
          // distinct encoding set: that's a legal parse, not a failure of
          // this property (it only asserts the fatal path when it fires).
        } catch (err) {
          expect(err).toBeInstanceOf(Hl7ParseError);
          if (err instanceof Hl7ParseError) {
            expect(err.code).toBe(HL7_FATAL_CODES.HL7_INVALID_ENCODING_CHARACTERS);
            assertMessageNeverEchoesMarker(err, marker);
            // The message legitimately reports a structural fact about the
            // encoding characters (a count / "distinct" / "whitespace" /
            // "separator" token): assert one such structural token is present,
            // not absent. Each alternative is a standalone token (grouped so the
            // `\d+` count alternative doesn't bind loosely to the rest).
            expect(err.message).toMatch(
              /(?:\d+ \(v2\.1\))|characters|distinct|whitespace|separator/u,
            );
          }
        }
      }),
      RUN_CONFIG,
    );
  });

  it("fixed case: duplicate MSH-2 encoding chars yield a structural message with the marker absent", () => {
    // MSH-2 "^^\&" repeats "^": a fixed, reliable trigger for
    // HL7_INVALID_ENCODING_CHARACTERS ("...must be 4 distinct characters.").
    // PID carries PHI-shaped markers past the fatal point, proving they
    // can't leak into this specific structural message even though
    // they're present in the raw input the parser is holding when it
    // throws.
    for (const marker of PHI_MARKERS) {
      const raw = `MSH|^^\\&|APP|FAC|20250101||ADT^A01|1|P|2.5\rPID|||${marker}\r`;
      try {
        parseHL7(raw);
        throw new Error("expected HL7_INVALID_ENCODING_CHARACTERS to fire");
      } catch (err) {
        expect(err).toBeInstanceOf(Hl7ParseError);
        if (err instanceof Hl7ParseError) {
          expect(err.code).toBe(HL7_FATAL_CODES.HL7_INVALID_ENCODING_CHARACTERS);
          assertMessageNeverEchoesMarker(err, marker);
          expect(err.message).toContain("distinct characters");
        }
      }
    }
  });
});

describe("PHI-exec: HL7_EMPTY_INPUT fatal carries a static message and empty snippet (trivially PHI-free)", () => {
  it("message is the fixed literal, snippet is exactly empty", () => {
    try {
      parseHL7("");
      throw new Error("expected HL7_EMPTY_INPUT to fire");
    } catch (err) {
      expect(err).toBeInstanceOf(Hl7ParseError);
      if (err instanceof Hl7ParseError) {
        expect(err.code).toBe(HL7_FATAL_CODES.HL7_EMPTY_INPUT);
        expect(err.message).toBe("Input is empty.");
        expect(err.snippet).toBe("");
      }
    }
  });
});

describe("PHI-exec: documented snippet contract: bounded, not value-free (errors.ts:66-72)", () => {
  it("property: fatal snippets on PHI-shaped adversarial input stay within the documented 41-char bound", () => {
    // This is the ACTUAL contract: snippet may carry PHI, bounded in length.
    // We assert the bound (what's promised), not absence (what's NOT promised).
    checkProperty(
      fc.property(fc.array(markerArb, { minLength: 1, maxLength: 4 }), (markers) => {
        const raw = markers.join("|") + "X".repeat(50);
        try {
          parseHL7(raw);
        } catch (err) {
          if (err instanceof Hl7ParseError) {
            expect(err.snippet.length).toBeLessThanOrEqual(SNIPPET_BOUND);
          }
        }
      }),
      RUN_CONFIG,
    );
  });

  it("strict-mode escalation never puts forged-segment content in .message or .stack", () => {
    // The inversion this closes: `.snippet` is the field the docs tell a
    // consumer to redact, and on this path it holds the (harmless) head of
    // the message. `.message` is the field that carried the payload, and it
    // is what a logger prints by default and what `.stack` embeds. A
    // consumer following the documented mitigation EXACTLY still logged PHI.
    //
    // `.stack` is asserted separately from `.message` on purpose: most error
    // reporters ship the stack to a third-party service, so a leak that only
    // reaches `.stack` is still a leak off the box.
    checkProperty(
      fc.property(markerArb, (marker) => {
        const raw = [
          "MSH|^~\\&|SENDAPP|SENDFAC|RECVAPP|RECVFAC|20250101||ORU^R01|CTRL1|P|2.5",
          `OBX|1|TX|IMP||Impression: unremarkable.\n${marker} continuation`,
        ].join("\r");
        try {
          parseHL7(raw, { strict: true });
          throw new Error("expected strict mode to escalate the forged segment to a throw");
        } catch (err) {
          if (!(err instanceof Hl7ParseError)) throw err;
          // Pin the code. Without this the property passes if ANY earlier
          // warning escalates first, proving nothing about the forged segment
          // it was written to cover. Non-vacuous today (no whitespace trim in
          // this fixture, and HL7_MISSING_EXPECTED_GROUP runs later), but that is
          // an ordering accident and a future warning could silently take over.
          expect(err.code).toBe("HL7_UNKNOWN_SEGMENT");
          assertMessageNeverEchoesMarker(err, marker);
          expect(
            (err.stack ?? "").includes(marker),
            `strict-mode error .stack leaked forged-segment content ${JSON.stringify(marker)}`,
          ).toBe(false);
        }
      }),
      RUN_CONFIG,
    );
  });

  it("strict-mode escalation snippet (index.ts::buildSnippet, a SEPARATE call site) is also bounded to 41 chars", () => {
    // Strict mode escalates the FIRST Tier-2 warning into an Hl7ParseError
    // via `buildSnippet`, a distinct code path from the direct-fatal
    // `readDelimiters` snippet call already covered above. PHI-shaped
    // content sits in a field that trips a warning (unknown Z-segment),
    // well past the 41-char bound, to prove `buildSnippet`'s 80-char
    // pre-slice still collapses to the same documented final bound.
    checkProperty(
      fc.property(markerArb, (marker) => {
        const raw =
          "MSH|^~\\&|SENDAPP|SENDFAC|RECVAPP|RECVFAC|20250101||ADT^A01|CTRL1|P|2.5\r" +
          `ZZZ|${marker}|${marker}|${marker}\r`;
        try {
          parseHL7(raw, { strict: true });
          throw new Error("expected strict mode to escalate HL7_UNKNOWN_SEGMENT to a throw");
        } catch (err) {
          if (err instanceof Hl7ParseError) {
            expect(err.snippet.length).toBeLessThanOrEqual(SNIPPET_BOUND);
          } else {
            throw err;
          }
        }
      }),
      RUN_CONFIG,
    );
  });
});

describe("Serialized output honesty note: toString()/toJSON()/prettyPrint() legitimately contain field values", () => {
  // These three methods ARE the message (or a structured/pretty dump of
  // it): NOT a diagnostic or log surface. Field values appearing here is
  // the correct, intended behavior (round-tripping the message), not a PHI
  // leak. Documented explicitly so a reader scanning for "does hl7 leak
  // PHI" doesn't misclassify these as leak paths. Contrast with
  // Hl7ParseWarning.message (never echoes values) and Hl7ParseError.message
  // (never echoes values), the diagnostic surfaces, asserted elsewhere in
  // this file and in phi-safety.property.test.ts.
  it("toString() round-trips the original field value verbatim (content surface, not a log surface)", () => {
    for (const marker of PHI_MARKERS) {
      const raw = `MSH|^~\\&|APP|FAC|APP|FAC|20250101||ADT^A01|1|P|2.5\rPID|||${marker}||${marker}\r`;
      const msg = parseHL7(raw);
      // Round-trip: the marker DOES appear in toString(): that is correct,
      // not a defect. This assertion is the honesty note, not a leak guard.
      expect(msg.toString()).toContain(marker);
    }
  });

  it("toJSON() round-trips the original field value verbatim (content surface, not a log surface)", () => {
    for (const marker of PHI_MARKERS) {
      const raw = `MSH|^~\\&|APP|FAC|APP|FAC|20250101||ADT^A01|1|P|2.5\rPID|||${marker}\r`;
      const msg = parseHL7(raw);
      const json = JSON.stringify(msg.toJSON());
      expect(json).toContain(marker);
    }
  });

  it("prettyPrint() round-trips the original field value verbatim (debug-dump surface, not a log surface)", () => {
    for (const marker of PHI_MARKERS) {
      const raw = `MSH|^~\\&|APP|FAC|APP|FAC|20250101||ADT^A01|1|P|2.5\rPID|||${marker}\r`;
      const msg = parseHL7(raw);
      // prettyPrint() is a debug/inspection dump: it legitimately CONTAINS the
      // field value (it IS a rendering of the message), which is why it is a
      // deliberate-inspection surface, never a diagnostic/log surface. Asserting
      // the value is present documents that distinction (see the module JSDoc).
      expect(msg.prettyPrint()).toContain(marker);
    }
  });
});
