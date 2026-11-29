/**
 * Tier-2 warning registry and factories for the `@cosyte/hl7` parser
 * pipeline. Consumers compare `warning.code === HL7_WARNING_CODES.<CODE>` to
 * narrow and react; the parser uses the factories here to construct every
 * warning it emits so that messages, payload shape, and positional context
 * stay consistent across stages.
 */

import { resolveCharset } from "./charset.js";
import { canonicalSegmentName } from "./known-segments.js";
import { WITHHELD, safeDerivedToken } from "./tokens.js";
export { safeDerivedToken } from "./tokens.js";
export type { DerivedTokenKind } from "./tokens.js";
import type { Hl7Position } from "./types.js";

/**
 * Render a **charset label** for inclusion in a warning message.
 *
 * Separate from {@link safeDerivedToken} because a shape test is structurally
 * the wrong instrument here, and no regex can be made right. Table 0211 is a
 * **closed enumerated table**, and `HL7_UNKNOWN_CHARSET` fires precisely when a
 * label is absent from it, so at the moment of the warning there is no
 * spec-defined spelling left to test against: `UNICODE UTF-8` and a patient
 * name are shape-siblings. The bound is therefore **membership**, not
 * spelling. A label is echoed only when the registry recognizes it.
 *
 * This is not hypothetical. `extractMsh18FromTentativeDecode` reads MSH-18 as
 * the 18th `|`-token of the text before the first `\r`/`\n`; on a message
 * carrying no segment terminators that token is a data field, and it arrives
 * here as the "requested" label. A shape test admitted it.
 *
 * @internal
 */
export function safeCharsetLabel(value: string): string {
  return resolveCharset(value).recognized ? value : WITHHELD;
}

/**
 * Stable string codes for every Tier-2 warning the parser may emit. The
 * registry is frozen via `as const` so TypeScript infers the exact string
 * literal union for `WarningCode`: there is zero runtime cost and no
 * magic-string comparisons for consumers.
 *
 * @example
 * ```ts
 * import { parseHL7, HL7_WARNING_CODES } from "@cosyte/hl7";
 * const msg = parseHL7(raw);
 * if (msg.warnings.some((w) => w.code === HL7_WARNING_CODES.HL7_MLLP_FRAMING_STRIPPED)) {
 *   // handle MLLP-wrapped input
 * }
 * ```
 */
export const HL7_WARNING_CODES = {
  HL7_MLLP_FRAMING_STRIPPED: "HL7_MLLP_FRAMING_STRIPPED",
  HL7_FIELD_WHITESPACE_TRIMMED: "HL7_FIELD_WHITESPACE_TRIMMED",
  HL7_UNKNOWN_ESCAPE_SEQUENCE: "HL7_UNKNOWN_ESCAPE_SEQUENCE",
  HL7_TIMESTAMP_FALLBACK_FORMAT: "HL7_TIMESTAMP_FALLBACK_FORMAT",
  HL7_SEGMENT_CASE: "HL7_SEGMENT_CASE",
  HL7_EXTRA_FIELDS: "HL7_EXTRA_FIELDS",
  HL7_UNKNOWN_SEGMENT: "HL7_UNKNOWN_SEGMENT",
  HL7_DUPLICATE_REQUIRED_SEGMENT: "HL7_DUPLICATE_REQUIRED_SEGMENT",
  HL7_ENCODING_MISMATCH: "HL7_ENCODING_MISMATCH",
  HL7_MISSING_REQUIRED_FIELD: "HL7_MISSING_REQUIRED_FIELD",
  HL7_MISSING_EXPECTED_GROUP: "HL7_MISSING_EXPECTED_GROUP",
  HL7_OUT_OF_ORDER_SEGMENT: "HL7_OUT_OF_ORDER_SEGMENT",
  HL7_VERSION_MISMATCH: "HL7_VERSION_MISMATCH",
  HL7_UNKNOWN_CHARSET: "HL7_UNKNOWN_CHARSET",
  HL7_UNSUPPORTED_CHARSET: "HL7_UNSUPPORTED_CHARSET",
  HL7_ACK_NO_CORRELATION_ID: "HL7_ACK_NO_CORRELATION_ID",
  HL7_MERGE_MISSING_PRIOR_OR_SURVIVOR: "HL7_MERGE_MISSING_PRIOR_OR_SURVIVOR",
  HL7_BATCH_COUNT_MISMATCH: "HL7_BATCH_COUNT_MISMATCH",
  HL7_BATCH_MISSING_TRAILER: "HL7_BATCH_MISSING_TRAILER",
  HL7_UNTERMINATED_STREAM_MESSAGE: "HL7_UNTERMINATED_STREAM_MESSAGE",
  HL7_NON_REPEATING_FIELD_REPEATED: "HL7_NON_REPEATING_FIELD_REPEATED",
} as const;

/**
 * The warning codes under their names from before the `HL7_` prefix. Each key is an old name and each
 * value the prefixed code it became, so a comparison written through this object keeps working.
 *
 * @deprecated Use {@link HL7_WARNING_CODES}. This object is removed in the next minor release.
 */
export const WARNING_CODES = {
  MLLP_FRAMING_STRIPPED: HL7_WARNING_CODES.HL7_MLLP_FRAMING_STRIPPED,
  FIELD_WHITESPACE_TRIMMED: HL7_WARNING_CODES.HL7_FIELD_WHITESPACE_TRIMMED,
  UNKNOWN_ESCAPE_SEQUENCE: HL7_WARNING_CODES.HL7_UNKNOWN_ESCAPE_SEQUENCE,
  TIMESTAMP_FALLBACK_FORMAT: HL7_WARNING_CODES.HL7_TIMESTAMP_FALLBACK_FORMAT,
  SEGMENT_CASE: HL7_WARNING_CODES.HL7_SEGMENT_CASE,
  EXTRA_FIELDS: HL7_WARNING_CODES.HL7_EXTRA_FIELDS,
  UNKNOWN_SEGMENT: HL7_WARNING_CODES.HL7_UNKNOWN_SEGMENT,
  DUPLICATE_REQUIRED_SEGMENT: HL7_WARNING_CODES.HL7_DUPLICATE_REQUIRED_SEGMENT,
  ENCODING_MISMATCH: HL7_WARNING_CODES.HL7_ENCODING_MISMATCH,
  MISSING_REQUIRED_FIELD: HL7_WARNING_CODES.HL7_MISSING_REQUIRED_FIELD,
  MISSING_EXPECTED_GROUP: HL7_WARNING_CODES.HL7_MISSING_EXPECTED_GROUP,
  OUT_OF_ORDER_SEGMENT: HL7_WARNING_CODES.HL7_OUT_OF_ORDER_SEGMENT,
  VERSION_MISMATCH: HL7_WARNING_CODES.HL7_VERSION_MISMATCH,
  UNKNOWN_CHARSET: HL7_WARNING_CODES.HL7_UNKNOWN_CHARSET,
  UNSUPPORTED_CHARSET: HL7_WARNING_CODES.HL7_UNSUPPORTED_CHARSET,
  ACK_NO_CORRELATION_ID: HL7_WARNING_CODES.HL7_ACK_NO_CORRELATION_ID,
  MERGE_MISSING_PRIOR_OR_SURVIVOR: HL7_WARNING_CODES.HL7_MERGE_MISSING_PRIOR_OR_SURVIVOR,
  BATCH_COUNT_MISMATCH: HL7_WARNING_CODES.HL7_BATCH_COUNT_MISMATCH,
  BATCH_MISSING_TRAILER: HL7_WARNING_CODES.HL7_BATCH_MISSING_TRAILER,
  UNTERMINATED_STREAM_MESSAGE: HL7_WARNING_CODES.HL7_UNTERMINATED_STREAM_MESSAGE,
  NON_REPEATING_FIELD_REPEATED: HL7_WARNING_CODES.HL7_NON_REPEATING_FIELD_REPEATED,
} as const;

/**
 * Discriminant type for `Hl7ParseWarning.code`. Narrowing a warning by this
 * code lets consumers write exhaustive `switch` blocks (enabled by the
 * `switch-exhaustiveness-check` lint rule) and guarantees a typo-free
 * comparison against the `HL7_WARNING_CODES` registry.
 *
 * @example
 * ```ts
 * import type { Hl7ParseWarning, WarningCode } from "@cosyte/hl7";
 * function describe(w: Hl7ParseWarning): string {
 *   const code: WarningCode = w.code;
 *   switch (code) {
 *     case "HL7_MLLP_FRAMING_STRIPPED":
 *       return "stripped MLLP framing";
 *     default:
 *       return `warning: ${code}`;
 *   }
 * }
 * ```
 */
export type WarningCode = (typeof HL7_WARNING_CODES)[keyof typeof HL7_WARNING_CODES];

/**
 * Data shape for every Tier-2 warning emitted by the parser. Warnings are
 * plain data (distinct from `Hl7ParseError`, which is a thrown `Error`
 * subclass) so they can be safely accumulated into
 * `Hl7Message.warnings` and passed to `onWarning` callbacks.
 *
 * @example
 * ```ts
 * import type { Hl7ParseWarning } from "@cosyte/hl7";
 * const w: Hl7ParseWarning = {
 *   code: "HL7_UNKNOWN_SEGMENT",
 *   message: "Unknown segment: ZZZ",
 *   position: { segmentIndex: 4 },
 * };
 * ```
 */
export interface Hl7ParseWarning {
  readonly code: WarningCode;
  readonly message: string;
  readonly position: Hl7Position;
}

/**
 * Build a `HL7_MLLP_FRAMING_STRIPPED` warning. Emitted once per parse when the
 * preprocessor detects and removes MLLP framing bytes (`0x0B` / `0x1C` /
 * trailing `0x0D`) from the input.
 *
 * @example
 * ```ts
 * import { mllpFramingStripped } from "@cosyte/hl7";
 * const w = mllpFramingStripped({ segmentIndex: 0 });
 * ```
 */
export function mllpFramingStripped(position: Hl7Position): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_MLLP_FRAMING_STRIPPED,
    message: "MLLP framing bytes (VT/FS/CR) were stripped from the input.",
    position,
  };
}

/**
 * Build a `HL7_FIELD_WHITESPACE_TRIMMED` warning. Emitted when the parser trims
 * leading or trailing whitespace from a field value (the `trimFields`
 * option, on by default). The message carries only the leading/trailing
 * character **counts**: NEVER the field value itself (before or after
 * trimming): so no PHI is exposed; the trimmed value is still preserved
 * verbatim in the parsed output.
 *
 * @example
 * ```ts
 * import { fieldWhitespaceTrimmed } from "@cosyte/hl7";
 * const w = fieldWhitespaceTrimmed({ segmentIndex: 1, fieldIndex: 5 }, 2, 1);
 * ```
 */
export function fieldWhitespaceTrimmed(
  position: Hl7Position,
  leadingCount: number,
  trailingCount: number,
): Hl7ParseWarning {
  const parts: string[] = [];
  if (leadingCount > 0) parts.push(`${String(leadingCount)} leading`);
  if (trailingCount > 0) parts.push(`${String(trailingCount)} trailing`);
  const summary = parts.length > 0 ? parts.join(" + ") : "0";
  return {
    code: HL7_WARNING_CODES.HL7_FIELD_WHITESPACE_TRIMMED,
    message: `Field had ${summary} whitespace character(s) trimmed.`,
    position,
  };
}

/**
 * The standard HL7 v2 escape-identifier letters/prefixes (§2.7): the
 * single-character escapes (`F S T R E X C M Z H N`) and the `.`-prefixed
 * formatting escapes. These are structural HL7 grammar, not sender content,
 * safe to name in a warning message even when the escape body as a whole is
 * unrecognized (e.g. a malformed `\Cxx\` or a vendor `\Z...\`).
 *
 * @internal
 */
const KNOWN_ESCAPE_TYPE_LETTERS: ReadonlySet<string> = new Set([
  "F",
  "S",
  "T",
  "R",
  "E",
  "X",
  "C",
  "M",
  "Z",
  "H",
  "N",
]);

/**
 * Identify the structural "type" of an escape-sequence body for PHI-safe
 * warning reporting: the leading character when it is one of the standard
 * HL7 escape-identifier letters (`F S T R E X C M Z H N`) or a `.`-prefixed
 * formatting escape, `null` otherwise. A `null` result means the body is not
 * recognizable HL7 escape grammar at all (i.e. it is untrusted field text
 * that happened to follow a stray escape character) and must not be named in
 * a warning.
 *
 * @internal
 */
export function classifyEscapeType(body: string): string | null {
  if (body.startsWith(".")) return ".";
  const first = body.charAt(0);
  return KNOWN_ESCAPE_TYPE_LETTERS.has(first) ? first : null;
}

/**
 * Build an `HL7_UNKNOWN_ESCAPE_SEQUENCE` warning for a **terminated** escape
 * sequence (`\..\`) whose body is not a recognized HL7 escape. The message
 * NEVER embeds the escape body: only its length and, when the body's first
 * character is a recognized HL7 escape-identifier letter (structural HL7
 * grammar, not PHI: e.g. `Z` for a vendor escape, `.` for a formatting
 * escape), that single letter. A body that doesn't start with a known escape
 * letter is untrusted field text and names no character at all. The sequence
 * itself is still preserved verbatim in the parsed output: only the WARNING
 * message is PHI-safe.
 *
 * @example
 * ```ts
 * import { unknownEscapeSequence } from "@cosyte/hl7";
 * const w = unknownEscapeSequence({ segmentIndex: 2, fieldIndex: 3 }, "Z99");
 * // message: `Unknown HL7 escape sequence of type "Z" (3 chars) preserved verbatim.`
 * ```
 */
export function unknownEscapeSequence(position: Hl7Position, body: string): Hl7ParseWarning {
  const type = classifyEscapeType(body);
  const typeClause = type !== null ? ` of type "${type}"` : "";
  return {
    code: HL7_WARNING_CODES.HL7_UNKNOWN_ESCAPE_SEQUENCE,
    message: `Unknown HL7 escape sequence${typeClause} (${String(body.length)} chars) preserved verbatim.`,
    position,
  };
}

/**
 * Build an `HL7_UNKNOWN_ESCAPE_SEQUENCE` warning for an **unterminated** escape
 * (an escape character with no closing partner before end-of-input). The
 * "body" in this case is the entire remainder of the field, so the message
 * carries NEITHER the body NOR its length (the length of a truncated tail is
 * itself derivable field-shape information): just the fact that an
 * unterminated escape was found, and the position. The remainder is still
 * preserved verbatim in the parsed output.
 *
 * @example
 * ```ts
 * import { unterminatedEscapeSequence } from "@cosyte/hl7";
 * const w = unterminatedEscapeSequence({ segmentIndex: 2, fieldIndex: 3 });
 * // message: `Unterminated HL7 escape sequence preserved verbatim.`
 * ```
 */
export function unterminatedEscapeSequence(position: Hl7Position): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_UNKNOWN_ESCAPE_SEQUENCE,
    message: "Unterminated HL7 escape sequence preserved verbatim.",
    position,
  };
}

/**
 * Build a `HL7_TIMESTAMP_FALLBACK_FORMAT` warning: a date/time value that did not
 * parse as strict HL7 but did match a fallback format.
 *
 * This is the warning's constructor, not its emit site. The only code path
 * that can raise it is the lenient cascade behind `msg.meta.timestamp`, and
 * only when a caller hands that cascade an emit callback, so a parse does not
 * put this warning on `msg.warnings` today. Read `matchedFormat` on the `TS`
 * to see which format answered a value; a typed datetime field never consults
 * the built-in fallbacks at all.
 *
 * @example
 * ```ts
 * import { timestampFallbackFormat } from "@cosyte/hl7";
 * const w = timestampFallbackFormat(
 *   { segmentIndex: 1, fieldIndex: 7 },
 *   "YYYY-MM-DD",
 * );
 * ```
 */
export function timestampFallbackFormat(
  position: Hl7Position,
  matchedFormat: string,
): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_TIMESTAMP_FALLBACK_FORMAT,
    message: `Timestamp parsed with fallback format "${matchedFormat}" (not the strict HL7 format).`,
    position,
  };
}

/**
 * Build a `HL7_SEGMENT_CASE` warning. Emitted when a segment identifier carries an
 * ASCII lowercase letter (e.g. `pid` instead of `PID`, or `Obx` instead of
 * `OBX`), which no segment identifier in the HL7 v2 standard does. The parser accepts the
 * segment and resolves it as the segment it names, so `msg.segments("PID")`,
 * `msg.patient` and `observations()` all see it; the warning is how a consumer
 * learns the sender is non-conforming.
 *
 * "Resolved as", not "rewritten to": the original spelling stays on
 * `RawSegment.name` and is what serialization re-emits, so the byte-verbatim
 * round-trip is unaffected.
 *
 * @example
 * ```ts
 * import { segmentCase } from "@cosyte/hl7";
 * const w = segmentCase({ segmentIndex: 3 }, "pid");
 * ```
 */
export function segmentCase(position: Hl7Position, observed: string): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_SEGMENT_CASE,
    message:
      `Segment identifier "${safeDerivedToken(observed, "segmentId")}" is not uppercase; ` +
      `resolved as "${safeDerivedToken(canonicalSegmentName(observed), "segmentId")}" ` +
      `(the original spelling is preserved and re-emitted verbatim).`,
    position,
  };
}

/**
 * Build an `HL7_EXTRA_FIELDS` warning. Emitted when a segment contains more
 * fields than the profile definition (or HL7 spec) declares: the extras
 * are preserved on `RawSegment.fields` but flagged for consumers.
 *
 * @example
 * ```ts
 * import { extraFields } from "@cosyte/hl7";
 * const w = extraFields({ segmentIndex: 4 }, "PID", 3);
 * ```
 */
export function extraFields(
  position: Hl7Position,
  segmentName: string,
  extraCount: number,
): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_EXTRA_FIELDS,
    message: `Segment "${safeDerivedToken(segmentName, "segmentId")}" has ${String(extraCount)} more field(s) than the profile declares.`,
    position,
  };
}

/**
 * Build an `HL7_UNKNOWN_SEGMENT` warning. Emitted when a segment identifier is
 * not in the HL7 spec's standard set and not registered in the active
 * profile's `customSegments`.
 *
 * The message states that the comparison ignored case, because the parser
 * folds a segment name to its canonical ASCII-uppercase spelling before
 * looking it up. An earlier wording read "not in HL7 spec and no profile
 * claim" while the lookup was case-SENSITIVE, so a sender shipping `obx` was
 * told its segment was absent from the standard. `OBX` is in the standard;
 * the real fault was the case, and the message sent the integrator looking
 * for a missing spec entry that was never missing.
 *
 * @example
 * ```ts
 * import { unknownSegment } from "@cosyte/hl7";
 * const w = unknownSegment({ segmentIndex: 7 }, "ZZZ");
 * ```
 */
export function unknownSegment(position: Hl7Position, segmentName: string): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_UNKNOWN_SEGMENT,
    message:
      `Unknown segment "${safeDerivedToken(segmentName, "segmentId")}": no standard HL7 segment ` +
      `of that name (compared ignoring case) and no profile claim.`,
    position,
  };
}

/**
 * Build a `HL7_DUPLICATE_REQUIRED_SEGMENT` warning. Emitted when a segment the
 * profile marks as singleton appears more than once (e.g. two `MSH`
 * segments). The parser keeps both; the warning alerts the consumer to
 * potential sender bugs.
 *
 * @example
 * ```ts
 * import { duplicateRequiredSegment } from "@cosyte/hl7";
 * const w = duplicateRequiredSegment({ segmentIndex: 1 }, "MSH");
 * ```
 */
export function duplicateRequiredSegment(
  position: Hl7Position,
  segmentName: string,
): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_DUPLICATE_REQUIRED_SEGMENT,
    message: `Required singleton segment "${safeDerivedToken(segmentName, "segmentId")}" appears more than once.`,
    position,
  };
}

/**
 * Build an `HL7_ENCODING_MISMATCH` warning. Emitted when the MSH-2 encoding
 * characters declared by the sender do not match what the parser observed
 * downstream (e.g. the sender declares `^~\&` but uses `!@#$` as actual
 * separators in later segments).
 *
 * @example
 * ```ts
 * import { encodingMismatch } from "@cosyte/hl7";
 * const w = encodingMismatch({ segmentIndex: 0 }, "MSH-2 declares ^~\\& but segment used !@#$");
 * ```
 */
export function encodingMismatch(position: Hl7Position, detail: string): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_ENCODING_MISMATCH,
    message: `Encoding mismatch: ${detail}`,
    position,
  };
}

/**
 * Build a `HL7_MISSING_REQUIRED_FIELD` warning. Emitted when a field the active
 * profile marks as required is empty or missing. Distinct from the
 * `HL7_NO_MSH_SEGMENT` fatal, which escalates a missing MSH altogether.
 *
 * @example
 * ```ts
 * import { missingRequiredField } from "@cosyte/hl7";
 * const w = missingRequiredField({ segmentIndex: 0, fieldIndex: 3 }, "MSH", 3);
 * ```
 */
export function missingRequiredField(
  position: Hl7Position,
  segmentName: string,
  fieldIndex: number,
): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_MISSING_REQUIRED_FIELD,
    message: `Required field ${safeDerivedToken(segmentName, "segmentId")}-${String(fieldIndex)} is missing or empty.`,
    position,
  };
}

/**
 * Build a `HL7_MISSING_EXPECTED_GROUP` warning. Emitted once per
 * absent Required segment group when the message's (MSH-9.1, MSH-9.2) type is
 * one the structure safety net recognizes and an expected group is entirely
 * missing: e.g. an `ORU^R01` carrying no `OBR`/`OBX` result group, the
 * signature of a truncated or misrouted feed. Tier-2 and additive: lenient
 * parse never throws on it, `strict` mode may promote it. The message carries
 * only the structural fact (message type, group name, anchor segment names),
 * never a field value: the message type is shape-checked before it is
 * interpolated, and withheld if it does not match. `position` references MSH-9.
 *
 * @example
 * ```ts
 * import { missingExpectedGroup } from "@cosyte/hl7";
 * const w = missingExpectedGroup(
 *   { segmentIndex: 0, fieldIndex: 9 },
 *   "ORU^R01",
 *   "result",
 *   ["OBR", "OBX"],
 * );
 * ```
 */
export function missingExpectedGroup(
  position: Hl7Position,
  messageType: string,
  groupName: string,
  anchorSegments: readonly string[],
): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_MISSING_EXPECTED_GROUP,
    message:
      `Message type "${safeDerivedToken(messageType, "messageType")}" is missing its expected "${groupName}" segment group ` +
      `(no ${anchorSegments.join("/")}); message may be truncated or misrouted.`,
    position,
  };
}

/**
 * Build a `HL7_MISSING_EXPECTED_GROUP` warning naming one absent required SEGMENT.
 *
 * This is what the parser emits: once per segment the published structure
 * definition gives a minimum of one and the message does not carry, e.g. an
 * `ADT^A01` with no `EVN`. It shares the code with
 * {@link missingExpectedGroup} on purpose. The code is public contract that
 * consumers narrow on, and the change here is which structural fact the
 * message names, not which class of finding it is.
 *
 * Tier-2 and additive: lenient parse never throws on it, `strict` mode may
 * promote it. The message carries only structural identifiers (the message
 * type, the segment name, the published structure id), never a field value:
 * the message type is shape-checked before it is interpolated and withheld if
 * it does not match, and the other two are registry data rather than anything
 * read off the message. `position` references MSH-9.
 *
 * @example
 * ```ts
 * import { missingRequiredSegment } from "@cosyte/hl7";
 * const w = missingRequiredSegment(
 *   { segmentIndex: 0, fieldIndex: 9 },
 *   "ADT^A01",
 *   "EVN",
 *   "ADT_A01",
 * );
 * ```
 */
export function missingRequiredSegment(
  position: Hl7Position,
  messageType: string,
  segmentName: string,
  structureId: string,
): Hl7ParseWarning {
  const source =
    structureId === ""
      ? "which its expected structure gives a minimum of one"
      : `which its published structure (${structureId}) gives a minimum of one`;
  return {
    code: HL7_WARNING_CODES.HL7_MISSING_EXPECTED_GROUP,
    message:
      `Message type "${safeDerivedToken(messageType, "messageType")}" is missing segment "${segmentName}", ` +
      `${source}; message may be truncated or misrouted.`,
    position,
  };
}

/**
 * Build an `HL7_OUT_OF_ORDER_SEGMENT` warning. Emitted when a segment appears
 * outside the order the active profile declares (e.g. `EVN` appearing
 * before `MSH` in a typical ADT message).
 *
 * @example
 * ```ts
 * import { outOfOrderSegment } from "@cosyte/hl7";
 * const w = outOfOrderSegment({ segmentIndex: 2 }, "EVN");
 * ```
 */
export function outOfOrderSegment(position: Hl7Position, segmentName: string): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_OUT_OF_ORDER_SEGMENT,
    message: `Segment "${safeDerivedToken(segmentName, "segmentId")}" appears out of the order declared by the active profile.`,
    position,
  };
}

/**
 * Build a `HL7_VERSION_MISMATCH` warning. Emitted when MSH-12 declares an HL7
 * version that does not match what the active profile or `ParseOptions`
 * expected.
 *
 * @example
 * ```ts
 * import { versionMismatch } from "@cosyte/hl7";
 * const w = versionMismatch({ segmentIndex: 0, fieldIndex: 12 }, "2.9", "2.5");
 * ```
 */
export function versionMismatch(
  position: Hl7Position,
  declared: string,
  expected: string,
): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_VERSION_MISMATCH,
    message: `HL7 version mismatch: message declares "${safeDerivedToken(declared, "version")}", expected "${expected}".`,
    position,
  };
}

/**
 * Build an `HL7_UNKNOWN_CHARSET` warning. Emitted when MSH-18 (or an
 * `options.charset` override) declares a value that is **not a recognized HL7
 * Table-0211 character set**. The parser never guesses an encoding: it reads the
 * raw bytes as `latin1` (a 1:1 byte mapping) so single-byte content stays
 * recoverable, rather than corrupting it with replacement characters. The
 * message carries the charset code only, never a decoded field value: the code
 * is shape-checked before it is interpolated, and withheld if it does not match.
 *
 * @example
 * ```ts
 * import { unknownCharset } from "@cosyte/hl7";
 * const w = unknownCharset({ segmentIndex: 0, fieldIndex: 18 }, "ISO IR 999");
 * ```
 */
export function unknownCharset(position: Hl7Position, requested: string): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_UNKNOWN_CHARSET,
    message: `Unrecognized character set "${safeCharsetLabel(requested)}"; not decoded, bytes read as latin1.`,
    position,
  };
}

/**
 * Build an `HL7_UNSUPPORTED_CHARSET` warning. Emitted when a **recognized**
 * Table-0211 character set is not decoded into text: either because this parser
 * does not decode it (the multibyte / ISO-2022-switched East-Asian sets: JIS,
 * GB 18030, KS X 1001, CNS 11643, BIG-5: and the wide Unicode transforms
 * UTF-16 / UTF-32), or because a strict decode of a decodable set **failed** (a
 * byte invalid / undefined for the declared set, or an ICU build lacking the
 * label). In every case the raw bytes are read as `latin1`, never guessed at, so
 * the parser does not emit replacement-char-corrupted text. Single-byte content
 * stays byte-recoverable; multibyte content is best-effort (a content byte can
 * coincide with a structural delimiter: see the parser's known-limitations).
 * The switch escapes (`\Cxxyy\` / `\Mxxyyzz\`) are recognized and preserved by
 * the escape layer; full stateful decoding is a documented non-goal. The message
 * carries the charset code only, never a decoded field value: the code is
 * shape-checked before it is interpolated, and withheld if it does not match.
 *
 * @example
 * ```ts
 * import { unsupportedCharset } from "@cosyte/hl7";
 * const w = unsupportedCharset({ segmentIndex: 0, fieldIndex: 18 }, "ISO IR87");
 * ```
 */
export function unsupportedCharset(position: Hl7Position, code: string): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_UNSUPPORTED_CHARSET,
    message: `Character set "${safeCharsetLabel(code)}" was not decoded; bytes read as latin1.`,
    position,
  };
}

/**
 * Build an `HL7_ACK_NO_CORRELATION_ID` warning. Emitted by `buildAck`,
 * not by the parser: the inbound message carried no MSH-10 message control ID,
 * so the generated ACK leaves MSA-2 empty and, when a positive accept was
 * requested, downgrades it to an error code rather than fabricating an
 * unverifiable `AA`/`CA`. The `position` references the inbound MSH segment.
 * The message NEVER echoes a PHI value: only the structural fact.
 *
 * @example
 * ```ts
 * import { buildAck, HL7_WARNING_CODES } from "@cosyte/hl7";
 * const ack = buildAck(inbound, { code: "AA" }); // inbound has no MSH-10
 * ack.warnings.some((w) => w.code === HL7_WARNING_CODES.HL7_ACK_NO_CORRELATION_ID); // true
 * ```
 */
export function ackNoCorrelationId(position: Hl7Position): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_ACK_NO_CORRELATION_ID,
    message:
      "Inbound message has no MSH-10 control ID; ACK MSA-2 left empty and any " +
      "positive accept downgraded to an error code (no fabricated AA/CA).",
    position,
  };
}

/**
 * Build a `HL7_NON_REPEATING_FIELD_REPEATED` warning. Emitted by `msg.patient` (a read-side view: it
 * attaches to `Patient.warnings`, never to `Hl7Message.warnings`) when PID-35 Species Code, PID-36
 * Breed Code or PID-37 Strain, none of which the standard lets repeat, holds more than one
 * repetition. The view reads the first and says so, rather than drop the rest unseen.
 *
 * The message carries only the segment id, the field number and the count, never a value.
 *
 * @example
 * ```ts
 * import { nonRepeatingFieldRepeated } from "@cosyte/hl7";
 * const w = nonRepeatingFieldRepeated({ segmentIndex: 1, fieldIndex: 35 }, "PID", 35, 2);
 * ```
 */
export function nonRepeatingFieldRepeated(
  position: Hl7Position,
  segmentName: string,
  fieldIndex: number,
  repetitions: number,
): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_NON_REPEATING_FIELD_REPEATED,
    message:
      `Field ${safeDerivedToken(segmentName, "segmentId")}-${String(fieldIndex)} may not repeat ` +
      `but holds ${String(repetitions)} repetitions; only the first is read.`,
    position,
  };
}

/**
 * Build a `HL7_MERGE_MISSING_PRIOR_OR_SURVIVOR` warning. Emitted
 * by `identityEvents()` (a read-side helper: it attaches to the returned
 * `IdentityEvent.warnings`, never to `Hl7Message.warnings`) when a merge/move
 * trigger event (A18/A34/A35/A36/A39/A40/A41/A42/A43/A44) is missing one side
 * of the spec-mandated MRG (prior) → PID (surviving) pair: or when that side
 * carries no usable identity field: no MRG segment in the patient group, no
 * PID for an orphaned MRG, or a PID/MRG whose identifier, account, and visit
 * fields are all empty or version-gated (a v2.7+ MRG whose only content was
 * the withdrawn MRG-4 must not read as "nothing to retire"). The helper
 * surfaces whatever IS present and never
 * guesses the merge direction: this warning is the signal that the pair is
 * incomplete.
 *
 * The message carries only the structural facts (trigger event code + which
 * role is missing): NEVER an identifier, name, or any other field value, so
 * no PHI is exposed (HL7 v2 Ch. 3: the PID carries surviving and the MRG
 * carries non-surviving identity information).
 *
 * @example
 * ```ts
 * import { mergeMissingPriorOrSurvivor } from "@cosyte/hl7";
 * const w = mergeMissingPriorOrSurvivor({ segmentIndex: 1 }, "A40", "prior");
 * ```
 */
export function mergeMissingPriorOrSurvivor(
  position: Hl7Position,
  eventType: string,
  missing: "prior" | "survivor",
): Hl7ParseWarning {
  const detail =
    missing === "prior"
      ? "no MRG segment carries a usable prior (non-surviving) identifier"
      : "no PID segment carries a usable surviving identifier";
  return {
    code: HL7_WARNING_CODES.HL7_MERGE_MISSING_PRIOR_OR_SURVIVOR,
    message:
      `Identity event "${safeDerivedToken(eventType, "messageType")}" is missing its ${missing} role: ${detail}. ` +
      "Surfacing what is present; the MRG->PID merge direction is not guessed.",
    position,
  };
}

/**
 * Build a `HL7_BATCH_COUNT_MISMATCH` warning. Emitted by
 * `splitBatch()`: attached to the returned `BatchSplitResult.warnings`, never
 * to `Hl7Message.warnings`: when a declared envelope count does not equal the
 * count actually split out: a **BTS-1** batch message count that differs from
 * the messages found in that batch, or an **FTS-1** file batch count that
 * differs from the batches found in the file (HL7 v2 Ch. 2 §2.10.3; BTS-1 / FTS-1
 * per the BTS / FTS segment definitions in §2.15).
 * The splitter **never drops the tail** to make the numbers agree: the
 * mismatch is surfaced and every message is still returned; the caller decides
 * whether to reject.
 *
 * The message carries only the declared-vs-actual **integers** and the unit
 * (`message` for BTS-1, `batch` for FTS-1): NEVER a field value, facility
 * identifier, or any other content, so no PHI is exposed. `position` references
 * the trailer segment (`BTS`/`FTS`) that declared the count.
 *
 * @example
 * ```ts
 * import { batchCountMismatch } from "@cosyte/hl7";
 * const w = batchCountMismatch({ segmentIndex: 4 }, "message", 3, 2);
 * ```
 */
export function batchCountMismatch(
  position: Hl7Position,
  unit: "message" | "batch",
  declared: number,
  actual: number,
): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_BATCH_COUNT_MISMATCH,
    message:
      `Batch envelope declares ${String(declared)} ${unit}(s) but ${String(actual)} ` +
      `were found; the count mismatch is surfaced and nothing was dropped.`,
    position,
  };
}

/**
 * Build a `HL7_BATCH_MISSING_TRAILER` warning. Emitted by
 * `splitBatch()` (attached to `BatchSplitResult.warnings`) when an envelope
 * header opens a scope that is never closed: a **BHS** batch header with no
 * matching **BTS** trailer, or an **FHS** file header with no matching **FTS**
 * trailer (HL7 v2 Ch. 2 §2.10.3: each envelope segment is optional, but a
 * profile such as an IIS file-submission spec may mandate the full frame).
 * `splitBatch` **does not enforce** such a rule: it splits, warns, and leaves
 * the accept/reject decision to the caller; the parse never throws for this.
 *
 * The message carries only the header/trailer segment names: NEVER a field
 * value, so no PHI is exposed. `position` references the unmatched header
 * segment (`FHS`/`BHS`).
 *
 * @example
 * ```ts
 * import { batchMissingTrailer } from "@cosyte/hl7";
 * const w = batchMissingTrailer({ segmentIndex: 0 }, "BHS", "BTS");
 * ```
 */
export function batchMissingTrailer(
  position: Hl7Position,
  header: "FHS" | "BHS",
  expectedTrailer: "FTS" | "BTS",
): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_BATCH_MISSING_TRAILER,
    message:
      `Batch envelope header "${header}" has no matching "${expectedTrailer}" trailer; ` +
      "splitBatch surfaces this but does not reject: a profile that mandates the full envelope may.",
    position,
  };
}

/**
 * Build an `HL7_UNTERMINATED_STREAM_MESSAGE` warning. Emitted by
 * `parseStream()`: attached to a {@link StreamMessageEntry}'s `streamWarnings`,
 * NOT to `Hl7Message.warnings`: when the **final** message in a stream ends
 * without a segment terminator (its last segment ran to end-of-stream with no
 * trailing `\r`/`\r\n`/`\n`). The message is still parsed and yielded **in
 * full**; this is the fail-safe signal that the tail may have been truncated
 * mid-message (a cut-off feed), never a reason to drop it and never a throw.
 * Only the last message can be unterminated: every earlier message is closed by
 * the terminator that precedes the next `MSH`/envelope boundary.
 *
 * The message carries only the structural fact, NEVER a field value, so no PHI
 * is exposed. `position` references the message's `MSH` segment index.
 *
 * @example
 * ```ts
 * import { unterminatedStreamMessage } from "@cosyte/hl7";
 * const w = unterminatedStreamMessage({ segmentIndex: 6 });
 * ```
 */
export function unterminatedStreamMessage(position: Hl7Position): Hl7ParseWarning {
  return {
    code: HL7_WARNING_CODES.HL7_UNTERMINATED_STREAM_MESSAGE,
    message:
      "The final message in the stream ended without a segment terminator; it is still yielded " +
      "in full. If the source terminates every segment, this may indicate a truncated feed.",
    position,
  };
}
