/**
 * Dot-path tokenizer and resolver for the `@cosyte/hl7` structural
 * model. Parses strings like `PID.5.1`, `OBX[2].5`, `PID.3[1].1` into a
 * discriminated-token descriptor, then resolves that descriptor against a
 * `readonly RawSegment[]` tree to produce the decoded leaf string (or
 * `undefined` on missing path). Zero runtime deps: a hand-rolled linear scan
 * (analog: `src/parser/dates.ts::matchTokenFormat`).
 *
 * Indexing conventions, the same as `Hl7Position` and every other position type:
 * - A number the standard assigns is 1-based: field, repetition, component and
 *   subcomponent. `PID.5` → `fields[5]`; `PID.3[1]` is the first repetition of
 *   PID-3, and `PID.3[0]` is refused.
 * - A count we invent is 0-based: `OBX[0]` is the first OBX segment.
 * - MSH.1 / MSH.2 are the separator char and encoding-chars string, both
 *   stored at `fields[0]` / `fields[1]` by tokenize.ts.
 * - Missing subcomponent on a single-sub component returns the component
 *   string (depth-collapse).
 * - Leaf reads return the subcomponent verbatim: the tokenizer
 *   already unescaped it once on parse, so the stored value is decoded and a
 *   second `unescape` here would double-decode it.
 */

import { HL7_USAGE_ERROR_CODES, Hl7UsageError } from "../parser/errors.js";
import { canonicalSegmentName } from "../parser/known-segments.js";
import { type EncodingCharacters, type RawSegment } from "../parser/types.js";

/**
 * Parsed representation of a dot-path string. Produced by `parsePath`,
 * consumed by `resolvePath`. `segmentIndex` is a 0-based occurrence count;
 * every number the standard assigns (field, repetition, component,
 * subcomponent) is 1-based, as in `Hl7Position`.
 *
 * @example
 * ```ts
 * import { parsePath } from "@cosyte/hl7";
 * parsePath("OBX[2].5[1].1");
 * // { segmentType: "OBX", segmentIndex: 2, fieldIndex: 5,
 * //   repetitionIndex: 1, componentIndex: 1 }
 * ```
 */
export interface DotPath {
  /** 3-char segment identifier (e.g. `"PID"`, `"OBX"`, `"ZPI"`). */
  readonly segmentType: string;
  /** 0-based occurrence of this segment type in the message. */
  readonly segmentIndex: number;
  /** 1-based HL7 field number; maps to `RawSegment.fields[fieldIndex]`. */
  readonly fieldIndex: number;
  /** 1-based repetition number, as `Hl7Position.repetitionIndex`; the first when `[N]` is omitted. */
  readonly repetitionIndex?: number;
  /** 1-based HL7 component position (within a repetition). */
  readonly componentIndex?: number;
  /** 1-based HL7 subcomponent position (within a component). */
  readonly subcomponentIndex?: number;
}

/** Mutable local view for building a `DotPath` with `exactOptionalPropertyTypes` discipline. @internal */
interface MutableDotPath {
  segmentType: string;
  segmentIndex: number;
  fieldIndex: number;
  repetitionIndex?: number;
  componentIndex?: number;
  subcomponentIndex?: number;
}

/** Segment-name shape: `[A-Z][A-Z0-9]{2}` (symmetry with addSegment). Matches standard HL7 v2 segment names (PID, PV1, OBX, NK1, DG1, IN1…) and Z-segment customs (ZPI, ZX1…). @internal */
const SEGMENT_NAME_RE = /^[A-Z][A-Z0-9]{2}$/u;

/**
 * Parse an HL7 dot-path string into a `DotPath` descriptor. Accepts shapes
 * like `SEG`, `SEG[n]`, `SEG.N`, `SEG.N[r]`, `SEG.N.C`, `SEG.N.C.S`, and all
 * combinations up to `SEG[n].N[r].C.S`. Throws `Hl7UsageError` with the offending
 * path string on any malformed input.
 *
 * @example
 * ```ts
 * import { parsePath } from "@cosyte/hl7";
 * parsePath("PID.5.1");       // { segmentType: "PID", segmentIndex: 0, fieldIndex: 5, componentIndex: 1 }
 * parsePath("OBX[2].5");      // { segmentType: "OBX", segmentIndex: 2, fieldIndex: 5 }
 * parsePath("PID.3[2].1");    // { segmentType: "PID", segmentIndex: 0, fieldIndex: 3, repetitionIndex: 2, componentIndex: 1 }
 * ```
 */
export function parsePath(path: string): DotPath {
  if (path.length === 0) {
    throw new Hl7UsageError(
      HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH,
      `Invalid HL7 dot-path: "" (empty).`,
    );
  }

  // 1. Segment name: must be 3 chars matching [A-Z][A-Z0-9]{2}.
  if (path.length < 3) {
    throw new Hl7UsageError(
      HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH,
      `Invalid HL7 dot-path: "${path}" (segment name too short).`,
    );
  }
  // NOT folded. The tolerance this parser owes is to the WIRE, where a vendor
  // chooses the spelling; a dot-path is the caller's own source text, where
  // they do. `pid.5` stays a refusal, as it always has, so every accessor
  // asks for a segment the same way.
  const segmentType = path.slice(0, 3);
  if (!SEGMENT_NAME_RE.test(segmentType)) {
    throw new Hl7UsageError(
      HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH,
      `Invalid HL7 dot-path: "${path}" (segment name must match [A-Z][A-Z0-9]{2}).`,
    );
  }
  let i = 3;

  const out: MutableDotPath = {
    segmentType,
    segmentIndex: 0,
    fieldIndex: 0,
  };

  // 2. Optional [n] segment occurrence.
  if (i < path.length && path.charAt(i) === "[") {
    const { value, next } = readBracket(path, i);
    out.segmentIndex = value;
    i = next;
  }

  // If the path ends here, the caller only asked for a segment: the
  // resolver can't produce a string value from a segment-only DotPath,
  // but we accept the shape so callers can probe structure.
  if (i === path.length) {
    // fieldIndex defaults to 0: sentinel meaning "no field component".
    return freezeDotPath(out);
  }

  // 3. Expect `.` then a field number (1-indexed), plus optional `[r]`.
  if (path.charAt(i) !== ".") {
    throw new Hl7UsageError(
      HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH,
      `Invalid HL7 dot-path: "${path}" (expected '.' after segment at position ${String(i)}).`,
    );
  }
  i += 1;
  if (i === path.length) {
    throw new Hl7UsageError(
      HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH,
      `Invalid HL7 dot-path: "${path}" (trailing dot).`,
    );
  }
  {
    const { value, next } = readDigits(path, i);
    out.fieldIndex = value;
    i = next;
  }
  if (i < path.length && path.charAt(i) === "[") {
    const { value, next } = readBracket(path, i);
    // A repetition is numbered from 1, as HL7 numbers it and as a warning's position does. `[0]`
    // was the first repetition before the numbering changed, so it is refused rather than read.
    if (value === 0) {
      throw new Hl7UsageError(
        HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH,
        `Invalid HL7 dot-path: "${path}" (repetitions are numbered from 1).`,
      );
    }
    out.repetitionIndex = value;
    i = next;
  }

  // 4. Optional `.C` component (1-indexed).
  if (i < path.length) {
    if (path.charAt(i) !== ".") {
      throw new Hl7UsageError(
        HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH,
        `Invalid HL7 dot-path: "${path}" (unexpected '${path.charAt(i)}' at position ${String(i)}).`,
      );
    }
    i += 1;
    if (i === path.length) {
      throw new Hl7UsageError(
        HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH,
        `Invalid HL7 dot-path: "${path}" (trailing dot).`,
      );
    }
    const { value, next } = readDigits(path, i);
    out.componentIndex = value;
    i = next;
  }

  // 5. Optional `.S` subcomponent (1-indexed).
  if (i < path.length) {
    if (path.charAt(i) !== ".") {
      throw new Hl7UsageError(
        HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH,
        `Invalid HL7 dot-path: "${path}" (unexpected '${path.charAt(i)}' at position ${String(i)}).`,
      );
    }
    i += 1;
    if (i === path.length) {
      throw new Hl7UsageError(
        HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH,
        `Invalid HL7 dot-path: "${path}" (trailing dot).`,
      );
    }
    const { value, next } = readDigits(path, i);
    out.subcomponentIndex = value;
    i = next;
  }

  // 6. Any trailing content → malformed (e.g. `PID.5.1.1.1`, `PID.5xyz`).
  if (i !== path.length) {
    throw new Hl7UsageError(
      HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH,
      `Invalid HL7 dot-path: "${path}" (trailing content at position ${String(i)}: too deep or malformed).`,
    );
  }

  return freezeDotPath(out);
}

/**
 * Resolve a dot-path string against a raw segment tree to its decoded
 * leaf value. Returns `undefined` whenever the path does not resolve (missing
 * segment, out-of-range field/component/subcomponent/repetition), and never
 * throws on a missing value. Throws `Hl7UsageError` only when `path` itself is
 * malformed: callers relying on "never throws" should pre-validate or wrap
 * in try/catch.
 *
 * @example
 * ```ts
 * import { parseHL7, resolvePath } from "@cosyte/hl7";
 * const msg = parseHL7(raw);
 * resolvePath("PID.5.1", msg.rawSegments, msg.encodingCharacters); // "Smith"
 * resolvePath("NOT.9", msg.rawSegments, msg.encodingCharacters);    // undefined
 * ```
 */
export function resolvePath(
  path: string,
  segments: readonly RawSegment[],
  _enc: EncodingCharacters,
): string | undefined {
  const parsed = parsePath(path);

  // A segment-only path (no field specified) has no string value.
  if (parsed.fieldIndex === 0) return undefined;

  const found = findSegment(segments, parsed.segmentType, parsed.segmentIndex);
  if (found === undefined) return undefined;

  const { seg } = found;

  // MSH indexing is offset by -1 relative to the internal `fields[]` array:
  // The tokenizer placed the field-separator char at `fields[0]` and the
  // encoding-chars string at `fields[1]`, so MSH-1 → fields[0], MSH-2 →
  // fields[1], MSH-3 → fields[2], ..., MSH-12 → fields[11]. All other
  // segments use a straight 1:1 mapping (PID.5 → fields[5]) because
  // `fields[0]` is the segment-name placeholder (verified by
  // test/parser-tokenize.test.ts).
  const rawFieldIndex = parsed.segmentType === "MSH" ? parsed.fieldIndex - 1 : parsed.fieldIndex;
  const field = seg.fields[rawFieldIndex];
  if (field === undefined) return undefined;

  // A hole or a `null` that a field built by hand carries reads as empty: an
  // empty repetition or component (nothing in it), an empty subcomponent.
  const repIndex = (parsed.repetitionIndex ?? 1) - 1;
  const rep = field.repetitions[repIndex] ?? undefined;
  if (rep === undefined) return undefined;

  const compIndex = (parsed.componentIndex ?? 1) - 1;
  const comp = rep.components[compIndex] ?? undefined;
  if (comp === undefined) return undefined;

  const subIndex = (parsed.subcomponentIndex ?? 1) - 1;
  const subcomponents = comp.subcomponents;
  const sub =
    subIndex >= 0 && subIndex < subcomponents.length ? (subcomponents[subIndex] ?? "") : undefined;

  if (sub !== undefined) {
    // The tokenizer already unescaped every subcomponent on parse,
    // so the stored value is decoded: return it directly. A second unescape
    // would double-decode a value whose own bytes look like an escape (wire
    // `\E\F\E\` → decoded `\F\`, which a second pass would wrongly turn into
    // `|`). Emit fidelity is handled separately by the raw overlay.
    return sub;
  }

  // Depth-collapse: when the caller asked for subcomponent 1 and
  // the component has exactly one subcomponent, returning
  // `comp.subcomponents[0]` already covered that case above. The edge
  // case here is when `subIndex > subcomponents.length - 1`: we fall
  // through to `undefined`. No additional branch needed.
  return undefined;
}

/**
 * Locate the `occurrence`-th segment of `segmentType` in document order.
 * Returns the matched `RawSegment`.
 *
 * @internal
 */
function findSegment(
  segments: readonly RawSegment[],
  segmentType: string,
  occurrence: number,
): { readonly seg: RawSegment } | undefined {
  // The WIRE side is folded, the query side is not: `parsePath` has already
  // validated `segmentType` to /^[A-Z][A-Z0-9]{2}$/, so it is canonical by
  // construction. This is what makes `msg.get("PID.5")` resolve a segment the
  // sender spelled `pid`, agreeing with `msg.segments("PID")[0]`. Leaving the
  // dot-path resolver case-sensitive on the wire while the typed accessors
  // folded would be the worse failure: two documented routes to one field
  // disagreeing about whether it exists.
  let seen = 0;
  // An indexed loop: `for...of` makes an iterator and a result object per step until the function
  // is optimized, and a path that names an absent segment reads every segment of the message.
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (s === undefined) continue;
    if (canonicalSegmentName(s.name) === segmentType) {
      if (seen === occurrence) return { seg: s };
      seen++;
    }
  }
  return undefined;
}

/**
 * Consume a run of ASCII digits from `path` starting at `start`. Returns the
 * parsed non-negative integer and the next cursor position. Throws
 * `Hl7UsageError` when `path[start]` is not a digit (e.g. after a trailing dot
 * with no number, or a negative sign).
 *
 * @internal
 */
function readDigits(path: string, start: number): { value: number; next: number } {
  let j = start;
  while (j < path.length) {
    const ch = path.charCodeAt(j);
    if (ch < 0x30 || ch > 0x39) break;
    j += 1;
  }
  if (j === start) {
    throw new Hl7UsageError(
      HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH,
      `Invalid HL7 dot-path: "${path}" (expected digit at position ${String(start)}).`,
    );
  }
  const slice = path.slice(start, j);
  // Safe: we just verified every char is 0-9.
  return { value: parseInt(slice, 10), next: j };
}

/**
 * Consume a `[N]` bracket expression from `path` starting at `start` (which
 * must be the `[`). Returns the non-negative integer and the next cursor
 * position. Throws `Hl7UsageError` on empty brackets, non-digit content, missing
 * close bracket, or negative index.
 *
 * @internal
 */
function readBracket(path: string, start: number): { value: number; next: number } {
  // Caller guarantees path.charAt(start) === "["
  const close = path.indexOf("]", start + 1);
  if (close === -1) {
    throw new Hl7UsageError(
      HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH,
      `Invalid HL7 dot-path: "${path}" (unclosed '[' at position ${String(start)}).`,
    );
  }
  const inner = path.slice(start + 1, close);
  if (inner.length === 0) {
    throw new Hl7UsageError(
      HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH,
      `Invalid HL7 dot-path: "${path}" (empty brackets).`,
    );
  }
  if (!/^\d+$/u.test(inner)) {
    throw new Hl7UsageError(
      HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH,
      `Invalid HL7 dot-path: "${path}" (bracket content "${inner}" is not a non-negative integer).`,
    );
  }
  return { value: parseInt(inner, 10), next: close + 1 };
}

/**
 * Return a `DotPath` from a mutable builder, honoring
 * `exactOptionalPropertyTypes`: optional keys are only present on the
 * returned object when their builder value is defined.
 *
 * @internal
 */
function freezeDotPath(m: MutableDotPath): DotPath {
  const base: {
    segmentType: string;
    segmentIndex: number;
    fieldIndex: number;
    repetitionIndex?: number;
    componentIndex?: number;
    subcomponentIndex?: number;
  } = {
    segmentType: m.segmentType,
    segmentIndex: m.segmentIndex,
    fieldIndex: m.fieldIndex,
  };
  if (m.repetitionIndex !== undefined) base.repetitionIndex = m.repetitionIndex;
  if (m.componentIndex !== undefined) base.componentIndex = m.componentIndex;
  if (m.subcomponentIndex !== undefined) base.subcomponentIndex = m.subcomponentIndex;
  return base;
}
