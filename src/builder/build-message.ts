/**
 * `buildMessage`: top-level outbound factory for the `@cosyte/hl7`
 * package. Synthesizes a complete MSH `RawSegment` from `BuildMessageInput`
 * and returns a real `Hl7Message` (not a builder subtype). Callers chain
 * `.addSegment(...)` (mutation method) to append PID,
 * OBX, etc. Symmetric with `parseHL7`.
 *
 * `BuildMessageInput` is exported from this module and re-exported from
 * `src/index.ts`, so consumers can reference the type directly.
 *
 * Decisions:
 * - Top-level named export from `src/index.ts`.
 * - `BuildMessageInput` shape below.
 * - Internally synthesizes a complete MSH `RawSegment` and hands to
 *   `new Hl7Message({...})`.
 * - ControlId auto-gen: YYYYMMDDHHmmssSSS + 6 alnum = 23 chars.
 * - `timestamp` accepts `Date | string`; `Date` formats to
 *   `YYYYMMDDHHmmss` UTC.
 * - Encoding chars always `DEFAULT_ENCODING_CHARACTERS`.
 * - Subsequent `.addSegment(name, fields)` takes `readonly string[]`
 *   field input.
 * - Missing/empty `type` throws `Hl7UsageError`.
 *
 * **Absent vs. explicit null at the wire level:** at the HL7 wire level,
 * an empty-string field and an omitted field produce IDENTICAL output
 * (both emit as absent: `||` in the line). If you need to distinguish
 * "explicitly null" (HL7 `""`) from "absent" in an outbound message, use
 * `buildMessage({...}).setField(path, '""')` after construction: the
 * `setField` mutation method sets `RawField.isNull = true`, which
 * the emitter preserves as the literal two-char string `""`.
 */

import { HL7_USAGE_ERROR_CODES, Hl7UsageError } from "../parser/errors.js";
import { Hl7Message } from "../model/message.js";
import { DEFAULT_ENCODING_CHARACTERS } from "../parser/delimiters.js";
import { type RawField, type RawSegment } from "../parser/types.js";

import { generateControlId } from "./control-id.js";
import { formatHl7Timestamp } from "./format-timestamp.js";

/**
 * Input shape for `buildMessage`. Mirrors `msg.meta` 1-for-1 so
 * read and write surfaces share field names (`sendingApp`, `sendingFacility`,
 * `receivingApp`, `receivingFacility`, `controlId`, `timestamp`, `version`,
 * `processingId`). `type` is the only required field.
 *
 * **Empty string vs. undefined semantics:** omitting a field and passing an
 * empty string produce IDENTICAL wire output (both emit as an absent
 * positional field). To emit an HL7 explicit null (`""`) at a specific
 * position in an outbound message, build the message first and then call
 * `.setField(path, '""')`: the mutation method sets `isNull=true`
 * on the underlying `RawField`, and the emitter preserves that as the
 * literal two-char output.
 *
 * @example
 * ```ts
 * import { buildMessage } from "@cosyte/hl7";
 * const msg = buildMessage({
 *   type: "ADT^A01",
 *   sendingApp: "CLINIC",
 *   sendingFacility: "MAIN",
 *   receivingApp: "LAB",
 *   receivingFacility: "REF",
 *   timestamp: new Date("2026-04-19T10:15:00Z"),
 * })
 *   .addSegment("PID", ["", "", "MRN123", "", "Doe^John"]); // synthetic values
 * const wire = msg.toString(); // send it, never log it
 *
 * // To emit HL7 explicit null ("") instead of absent:
 * //   msg.setField("PID.2", '""');   // distinct from empty/omitted
 * ```
 */
export interface BuildMessageInput {
  /**
   * HL7 message type, e.g. `"ADT^A01"` (code + trigger) or
   * `"ORU^R01^ORU_R01"` (code + trigger + structure). Required.
   *
   * The string is split on `^` into MSH-9 components; each component is
   * emitted verbatim. Literal `^` characters in a component are NOT
   * representable via this field: splitting is unconditional. Callers
   * needing that edge case should build the message and then use
   * `.setField("MSH.9.1", ...)` etc. after construction.
   *
   * Rejected at runtime:
   * - empty string `""` or whitespace-only `"   "`;
   * - strings whose every `^`-split component is empty/whitespace
   *   (e.g. `"^"`, `"^^"`, `"   ^   "`).
   */
  readonly type: string;
  readonly sendingApp?: string;
  readonly sendingFacility?: string;
  readonly receivingApp?: string;
  readonly receivingFacility?: string;
  /** Auto-generated via `generateControlId()` when omitted. */
  readonly controlId?: string;
  /**
   * `Date` formatted to HL7 `YYYYMMDDHHmmss` (UTC, seconds) when supplied;
   * pre-formatted HL7 TS string passed through verbatim. Defaults to
   * `new Date()`.
   */
  readonly timestamp?: Date | string;
  /** Defaults to `"2.5"`. */
  readonly version?: string;
  /** Defaults to `"P"` (production). */
  readonly processingId?: string;
}

/**
 * The name this type had before the builder inputs were named `Input`.
 *
 * @deprecated Use {@link BuildMessageInput}. This alias is removed in the next minor release.
 */
export type BuildMessageInit = BuildMessageInput;

/**
 * Construct an outbound `Hl7Message` from semantic MSH fields.
 * Synthesizes a complete MSH `RawSegment` and hands it to
 * `new Hl7Message({...})`. Callers chain `.addSegment(name, fields)`
 * (mutation method) to append PID, OBX, etc.
 *
 * Defaults applied when fields are omitted:
 * - `controlId` → `generateControlId()`
 * - `timestamp` → `formatHl7Timestamp(new Date())`
 * - `version` → `"2.5"`
 * - `processingId` → `"P"`
 * - `sendingApp`/`sendingFacility`/`receivingApp`/`receivingFacility` → empty
 *
 * Encoding characters are always `DEFAULT_ENCODING_CHARACTERS`; no
 * option to customize in v1.
 *
 * **Empty string vs. omitted field:** at the HL7 wire level, passing
 * `sendingApp: ""` and omitting `sendingApp` produce IDENTICAL output
 * (both emit as absent: `||` at the MSH-3 position). If you need to
 * emit an HL7 explicit null (`""`, the two-char literal) at a specific
 * position, build the message first, then use `setField`:
 *
 * ```ts
 * const msg = buildMessage({ type: "ADT^A01" });
 * msg.setField("MSH.3", '""');  // sets RawField.isNull = true
 * // msg.toString() now emits MSH-3 as `""` (2 chars), not as absent.
 * ```
 *
 * `BuildMessageInput` carries the same note on the input shape.
 *
 * @example
 * ```ts
 * import { buildMessage, parseHL7 } from "@cosyte/hl7";
 * const msg = buildMessage({
 *   type: "ADT^A01",
 *   sendingApp: "CLINIC",
 *   sendingFacility: "MAIN",
 *   receivingApp: "LAB",
 *   receivingFacility: "REF",
 * }).addSegment("PID", ["", "", "MRN123", "", "Doe^John"]);
 *
 * // Spec-clean HL7 string round-trips through parseHL7:
 * const round = parseHL7(msg.toString());
 * console.log(round.meta.type); // "ADT^A01"
 * ```
 */
export function buildMessage(init: BuildMessageInput): Hl7Message {
  // Validation: type must be a non-empty, non-whitespace string.
  // `init` may be `null`/`undefined` at runtime if a JS caller bypasses the
  // type: guard defensively.
  if (
    init === null ||
    init === undefined ||
    typeof init.type !== "string" ||
    init.type.trim().length === 0
  ) {
    throw new Hl7UsageError(
      HL7_USAGE_ERROR_CODES.HL7_INVALID_BUILD_INPUT,
      "buildMessage: `type` is required and must be a non-empty string " +
        '(e.g. "ADT^A01" or "ORU^R01^ORU_R01"). ' +
        `Received: ${JSON.stringify(init === null || init === undefined ? init : init.type)}.`,
    );
  }

  // Tighter still: split on `^` and reject a string whose every
  // component is empty/whitespace (e.g. `"^"`, `"   ^   "`, `"^^"`). The
  // outer `.trim().length === 0` check above catches `""` and `"   "`, but
  // passes `"^"` (split → `["",""]` → MSH-9 emits as `^` which round-trips
  // but is malformed). Reject at the factory instead of letting garbage
  // through.
  const typeParts = init.type.split("^");
  if (typeParts.every((p) => p.trim().length === 0)) {
    throw new Hl7UsageError(
      HL7_USAGE_ERROR_CODES.HL7_INVALID_BUILD_INPUT,
      "buildMessage: `type` must contain at least one non-empty component " +
        '(e.g. "ADT^A01", not "^" or "^^"). ' +
        `Received: ${JSON.stringify(init.type)}.`,
    );
  }

  const enc = DEFAULT_ENCODING_CHARACTERS; // a built message uses the default delimiters

  // Resolve timestamp.
  const tsString: string = resolveTimestamp(init.timestamp);

  // Resolve controlId.
  const controlId = init.controlId ?? generateControlId();

  // Resolve version + processingId defaults.
  const version = init.version ?? "2.5";
  const processingId = init.processingId ?? "P";

  // Build MSH fields[0..11] per the positional mapping documented in
  // the `RawSegment.fields` doc comment.
  //
  //   fields[0]  = field-separator placeholder  (content: "|")
  //   fields[1]  = MSH-2 encoding chars          (content: "^~\\&")
  //   fields[2]  = MSH-3 sendingApp
  //   fields[3]  = MSH-4 sendingFacility
  //   fields[4]  = MSH-5 receivingApp
  //   fields[5]  = MSH-6 receivingFacility
  //   fields[6]  = MSH-7 timestamp
  //   fields[7]  = MSH-8 (unused) empty
  //   fields[8]  = MSH-9 = message type (possibly composite).
  //   fields[9]  = MSH-10 controlId
  //   fields[10] = MSH-11 processingId
  //   fields[11] = MSH-12 version
  //
  // W1: `scalarField("")` produces an absent RawField (zero repetitions,
  // isNull:false): identical to omitting the field. That's the correct
  // wire semantic; callers who want explicit null use `.setField("MSH.N",
  // '""')` after construction.
  const mshFields: RawField[] = [
    scalarField(enc.field), // fields[0]
    scalarField(
      enc.component + enc.repetition + enc.escape + enc.subcomponent + (enc.truncation ?? ""),
    ), // fields[1] MSH-2 (5th char only when truncation is set, v2.7+)
    scalarField(init.sendingApp ?? ""), // MSH-3
    scalarField(init.sendingFacility ?? ""), // MSH-4
    scalarField(init.receivingApp ?? ""), // MSH-5
    scalarField(init.receivingFacility ?? ""), // MSH-6
    scalarField(tsString), // MSH-7
    absentField(), // MSH-8
    compositeField(init.type), // MSH-9 (split on ^)
    scalarField(controlId), // MSH-10
    scalarField(processingId), // MSH-11
    scalarField(version), // MSH-12
  ];

  const mshSegment: RawSegment = {
    name: "MSH",
    fields: mshFields,
  };

  // Construct the Hl7Message with the synthesized MSH as the sole
  // initial segment. Subsequent .addSegment() calls append PID/OBX/etc.
  return new Hl7Message({
    segments: [mshSegment],
    encodingCharacters: enc,
    version,
    warnings: [],
  });
}

/**
 * `Date` formats to HL7 `YYYYMMDDHHmmss` UTC; string passes through
 * verbatim; omitted defaults to `formatHl7Timestamp(new Date())`.
 * @internal
 */
function resolveTimestamp(ts: Date | string | undefined): string {
  if (ts === undefined) return formatHl7Timestamp(new Date());
  if (typeof ts === "string") return ts;
  return formatHl7Timestamp(ts);
}

/**
 * Build a RawField carrying a single plain-string value (one repetition,
 * one component, one subcomponent). Empty string → absent field (on the
 * wire, empty and omitted are indistinguishable on the wire).
 * @internal
 */
function scalarField(value: string): RawField {
  if (value === "") return { repetitions: [], isNull: false };
  return {
    repetitions: [
      {
        components: [{ subcomponents: [value] }],
      },
    ],
    isNull: false,
  };
}

/**
 * Build an absent RawField (no content, not null).
 * @internal
 */
function absentField(): RawField {
  return { repetitions: [], isNull: false };
}

/**
 * Build MSH-9 from a `^`-delimited type string (accept a single string,
 * split on `^` for component decomposition). Empty trailing parts are
 * stripped at emit time, as the serializer strips every trailing empty.
 * @internal
 */
function compositeField(typeString: string): RawField {
  const parts = typeString.split("^");
  const components = parts.map((p) => ({ subcomponents: [p] }));
  return {
    repetitions: [{ components }],
    isNull: false,
  };
}
