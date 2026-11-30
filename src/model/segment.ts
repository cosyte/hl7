/**
 * `Segment`: wrapper class over a `RawSegment` that exposes `field(n)` with
 * referentially stable `Field` instances. Constructed internally by
 * `Hl7Message.segments(type)` / `Hl7Message.allSegments()`; user code never
 * calls `new Segment(...)` directly.
 *
 * The wrapper does NOT copy `raw.fields`: it holds a reference so mutations
 * through `setField` / `addSegment` / `removeSegment` stay visible.
 */

import { Field } from "./field.js";
import { canonicalSegmentName } from "../parser/known-segments.js";
import { PendingSegment, resolveSegment } from "../parser/segment-source.js";
import { boundedIdentifier } from "../parser/tokens.js";
import { type EncodingCharacters, type RawField, type RawSegment } from "../parser/types.js";

/** Shared frozen empty list for a Segment built without declared date formats. @internal */
const EMPTY_DATE_FORMATS: readonly string[] = Object.freeze([]);

/**
 * The key Node's `util.inspect` looks up for a custom view, from the global symbol registry, so the
 * library imports nothing from Node to honor it.
 * @internal
 */
export const INSPECT = Symbol.for("nodejs.util.inspect.custom");

/**
 * A plain own property holding `value`: enumerable, writable and configurable, as a class field is.
 * @internal
 */
export function ownValue(value: unknown): PropertyDescriptor {
  return { value, writable: true, enumerable: true, configurable: true };
}

/** The own `fields` and `raw` properties of a wrapper whose segment is not built yet. */
let LAZY_FIELDS: PropertyDescriptor;
let LAZY_RAW: PropertyDescriptor;

/**
 * Wrapper over a `RawSegment` exposing typed per-position `Field` instances.
 * `seg.field(3) === seg.field(3)`: referential stability is guaranteed per
 * segment instance.
 *
 * `FieldName` is the set of names {@link Segment.get} accepts. It is `string`
 * for every segment whose profile-declared field names are not statically
 * known, which is the default and covers every segment reached without a
 * statically known profile; a segment obtained for a declared segment type from
 * a message parsed with one carries that type's declared names instead.
 *
 * @template FieldName - the names `get` accepts; `string` when not known.
 *
 * @example
 * ```ts
 * import { parseHL7 } from "@cosyte/hl7";
 * const msg = parseHL7(raw);
 * const pid = msg.segments("PID")[0];
 * const name = pid?.field(5).value; // "Smith^Jane", synthetic
 * ```
 */
export class Segment<FieldName extends string = string> {
  /**
   * Segment identifier: three characters with a leading letter, e.g. `"PID"`,
   * `"OBX"`, `"ZPI"`.
   *
   * **Canonical ASCII uppercase.** A sender that ships `pid` or `Obx`, which
   * no segment identifier in the HL7 v2 standard does but which real feeds do,
   * reports here as `PID` / `OBX`, so `msg.segments("PID")` matches it and a
   * `HL7_SEGMENT_CASE` warning records the deviation. Read
   * {@link Segment.raw}`.name` for the spelling that actually arrived.
   *
   * **Bounded, and it is `"<withheld>"` when the raw name is not that shape.**
   * A line with no field separator has its whole content read as a segment
   * name, so an unescaped line break inside a narrative field forges a
   * "segment" whose name is clinical text. This field presents itself as a
   * structural identifier and consumers interpolate it into labels, loci and
   * reports, so it never carries that text. `""` still means absent, which is
   * a different fact from withheld.
   *
   * Use {@link Segment.raw}`.name` when you need the verbatim text: it is the
   * unbounded value, and it is what serialization emits, so the byte-verbatim
   * round-trip is unaffected. One consequence worth knowing: a segment whose
   * raw name fails the shape (a 4-character vendor Z-segment, which HL7 v2
   * Ch. 2 §2.5 does not permit) is not matched by `msg.segments(name)`.
   */
  declare public readonly type: string;

  /**
   * Reference to the underlying `RawSegment.fields`: 1-indexed per HL7 convention. On a lazily
   * parsed message, the first read builds this segment's tree (and only this segment's).
   */
  declare public readonly fields: readonly RawField[];

  /** The 5 encoding characters for this message. Exposed for composite parsers. @internal */
  declare public readonly enc: EncodingCharacters;

  /** Absolute index of this segment in `Hl7Message.rawSegments[]`. Used for position tracking. @internal */
  declare public readonly absoluteIndex: number;

  /**
   * The full `RawSegment` this wrapper wraps. Exposed for mutation methods. On a lazily parsed
   * message, the first read builds this segment's tree (and only this segment's).
   * @internal
   */
  declare public readonly raw: RawSegment;

  /**
   * Lookup map from profile-declared field name → 1-indexed HL7 position.
   * Absent when no profile was applied to the parent message, or when the
   * applied profile declares no field names for this segment's type in either
   * of its declaration maps (`customSegments` for a Z-segment,
   * `segmentOverrides` for a standard one). Consumed by `get(name)` to resolve
   * named-field access.
   * @internal
   */
  declare public readonly customFields: Readonly<Record<string, number>> | undefined;

  /**
   * The message's merged `dateFormats`, handed to every `Field` this
   * segment builds so a typed `TS` coercion honors what the caller declared.
   * Empty when neither `Hl7ParseOptions.dateFormats` nor the applied profile
   * declared any.
   * @internal
   */
  declare public readonly dateFormats: readonly string[];

  /** Lazy cache of Field wrappers: one per fields[] position. @internal */
  declare private _fieldWrappers: Field[] | undefined;

  /** The pending entry of a segment not built yet; cleared once it is built. @internal */
  #pending: PendingSegment | undefined;

  /**
   * Construct a new `Segment`. Called internally by `Hl7Message`; user code
   * should obtain `Segment` instances via `msg.segments(type)` or
   * `msg.allSegments()`.
   *
   * The optional `customFields` parameter is the per-segment portion of the
   * applied profile's merged declarations for this segment type. When
   * supplied, `get(name)` resolves names against it; otherwise `get(name)`
   * always returns `undefined`.
   *
   * The optional `dateFormats` parameter is the message's merged date-format
   * list; it is passed straight through to each `Field`.
   * @internal
   */
  public constructor(
    raw: RawSegment,
    enc: EncodingCharacters,
    absoluteIndex: number,
    customFields?: Readonly<Record<string, number>>,
    dateFormats?: readonly string[],
  ) {
    // Canonicalized THEN bounded, in that order, and both steps matter.
    //
    // Canonical because `type` is what every lookup compares against: not just
    // `msg.segments(type)`, but the `allSegments()` walkers behind
    // `medications()`, `notes()`, `appointments()` and `msg.structure`. Folding
    // here is what makes a sender's `obx` reach `observations()` instead of
    // vanishing. Folding is ASCII-only (see `canonicalSegmentName`) so a
    // Unicode lookalike cannot forge a segment identifier.
    //
    // Bounded because a consumer reads `type` as a structural identifier and
    // reasonably interpolates it into a label, a locus or a report. An
    // unescaped line break inside a narrative field forges a segment whose
    // "name" is the rest of that field, so this is the field that carried
    // clinical prose into a downstream package's report. Canonicalizing first
    // cannot loosen that guard: the shape test admits both cases already, and
    // ASCII-uppercasing maps `[A-Za-z]` onto `[A-Z]`, so exactly the same set
    // of names passes it. `raw.name` keeps the verbatim text for the byte-exact
    // round-trip; see the `type` field JSDoc.
    this.type = boundedIdentifier(canonicalSegmentName(raw.name), "segmentId");
    // The own properties are added here, in the order every release has had them, rather than
    // declared as class fields: a segment not built yet adds `fields` and `raw` as accessors in
    // their places, and adding an accessor keeps the wrapper as compact as a plain one, where
    // turning an existing field into one would not. Not built yet: `fields` and `raw` stay own
    // enumerable properties, as on a built segment, but each builds the segment on first read and
    // then becomes a plain value. The pending entry is held in a private field, so nothing that
    // enumerates this wrapper (a log, `JSON.stringify`, a spread) reaches the message text.
    const pending = raw instanceof PendingSegment && !raw.built ? raw : undefined;
    const built = pending === undefined ? resolveSegment(raw) : undefined;
    if (built === undefined) {
      this.#pending = pending;
      Object.defineProperty(this, "fields", LAZY_FIELDS);
    } else {
      this.fields = built.fields;
    }
    this.enc = enc;
    this.absoluteIndex = absoluteIndex;
    if (built === undefined) Object.defineProperty(this, "raw", LAZY_RAW);
    else this.raw = built;
    this.customFields = customFields;
    this.dateFormats = dateFormats ?? EMPTY_DATE_FORMATS;
    this._fieldWrappers = undefined;
  }

  /**
   * Build a wrapper's pending segment, if it still has one, and make `fields` and `raw` plain
   * values. The pending entry resolves through its source's cache: the same built segment every
   * time.
   * @internal
   */
  static #settle(segment: Segment): void {
    const pending = segment.#pending;
    if (pending === undefined) return;
    const built = resolveSegment(pending);
    segment.#pending = undefined;
    Object.defineProperty(segment, "fields", ownValue(built.fields));
    Object.defineProperty(segment, "raw", ownValue(built));
  }

  static {
    // `this`, not the class name: a class that names itself inside its own body is emitted by the
    // bundler under a renamed inner binding, which changes `Segment.name` and every log label.
    const settle = this.#settle;
    /** An own property that builds the segment on first read or write, then holds a value. */
    const lazy = (key: "fields" | "raw"): PropertyDescriptor => ({
      get(this: Segment): unknown {
        settle(this);
        return this[key];
      },
      set(this: Segment, value: unknown): void {
        settle(this);
        Object.defineProperty(this, key, ownValue(value));
      },
      enumerable: true,
      configurable: true,
    });
    LAZY_FIELDS = lazy("fields");
    LAZY_RAW = lazy("raw");
    // A log reads every own property, so `util.inspect` builds a pending segment first and then
    // prints the wrapper as it is, rather than printing `[Getter/Setter]`.
    Object.defineProperty(this.prototype, INSPECT, {
      value(this: Segment): Segment {
        settle(this);
        return this;
      },
      writable: true,
      configurable: true,
    });
  }

  /**
   * Return the `Field` wrapper at HL7 position `n`. Indexing follows the HL7
   * 1-indexed convention: `seg.field(5)` on a PID segment maps to PID-5.
   * MSH segments use the same user-facing convention: `msh.field(1)` returns
   * the field-separator (MSH-1), `msh.field(2)` returns encoding chars
   * (MSH-2), `msh.field(3)` returns MSH-3, and so on: the internal
   * `fields[N-1]` offset for MSH segments is applied here (mirrors the
   * dot-path resolver in `dot-path.ts`, keeping `msg.segments('MSH')[0].field(3)`
   * and `msg.get('MSH.3')` in agreement).
   *
   * Returns a synthetic empty `Field` (`.isNull === false`, `.value === ""`)
   * when `n` is out of range: never throws. Successive calls with
   * the same `n` return the same `Field` instance.
   *
   * @example
   * ```ts
   * const pid5 = msg.segments("PID")[0]?.field(5);
   * const name = pid5?.value; // "Smith", synthetic
   * const msh3 = msg.segments("MSH")[0]?.field(3);
   * console.log(msh3?.value); // sending application (HL7 MSH-3)
   * ```
   */
  public field(n: number): Field {
    if (this._fieldWrappers === undefined) {
      // Build the full wrapper array. O(k) where k = fields.length; cached.
      this._fieldWrappers = this.fields.map(
        (rf, i) =>
          new Field(
            rf,
            this.enc,
            {
              segmentIndex: this.absoluteIndex,
              fieldIndex: i,
            },
            this.dateFormats,
          ),
      );
    }
    // MSH offset: HL7 MSH-1 lives at fields[0] (separator), MSH-2 at fields[1]
    // (encoding chars), MSH-3 at fields[2], etc. Non-MSH segments use a
    // straight 1:1 mapping because fields[0] is the segment-name placeholder.
    const idx = this.type === "MSH" ? n - 1 : n;
    const f = this._fieldWrappers[idx];
    return f ?? Field.empty(this.enc);
  }

  /**
   * Return the `Field` at the profile-declared position for `name`, or
   * `undefined` when no custom mapping exists. Unlike `field(n)`,
   * missing names return `undefined`, NOT a synthetic empty Field, so
   * typos surface instead of silently resolving to an empty string.
   *
   * Two declaration maps feed it, and which one a name may come from depends
   * on the segment: `customSegments` names fields on a Z-segment,
   * `segmentOverrides` names fields on a standard one. Both are read-side
   * ALIASES. A name resolves to whatever `field(n)` returns for its declared
   * position and nothing else moves: the positional accessor, dot-paths, the
   * typed clinical accessors (`msg.patient`, `msg.allergies()`, ...), the
   * warning list and both serializations are unaffected by a declaration.
   *
   * For segments the profile in force declares nothing for (and for every
   * segment when no profile was applied), this method always returns
   * `undefined`.
   *
   * When the declared position is out of range for the underlying
   * `RawSegment.fields`, `get(name)` returns `undefined` (NOT a
   * synthetic-empty Field) so callers can distinguish "name not declared"
   * from "name declared but position missing in the raw message" only at
   * the presence level (both collapse to `undefined`).
   *
   * **`name` is checked at compile time when the declaration is statically
   * known.** On a segment obtained by type from a message parsed with a
   * statically known profile, `name` is scoped to the names that profile
   * declares FOR THAT SEGMENT TYPE, so a typo is a type error rather than a
   * silent `undefined`. Everywhere the declaration is not statically known
   * (no profile, a value typed as the general `Profile` interface, the
   * process-wide default profile, an undeclared segment type, an empty field
   * map, or the undifferentiated `allSegments()` walk) `name` stays `string`.
   * The return type is unchanged either way: a declared name is not a promise
   * that the wire message carried it.
   *
   * @example
   * ```ts
   * import { defineHl7Profile, parseHL7 } from "@cosyte/hl7";
   * const profile = defineHl7Profile({
   *   name: "vendor",
   *   customSegments: { ZPI: { fields: { encounterId: 3 } } },
   * });
   * const msg = parseHL7(raw, profile);
   * const encounter = msg.part("ZPI")?.get("encounterId")?.value; // narrowed, no cast
   * // msg.part("ZPI")?.get("encounterld"); // does not compile: not declared
   * const walked = msg.allSegments().find((s) => s.type === "ZPI");
   * const same = walked?.get("encounterId")?.value; // a walk takes any name
   * ```
   */
  public get(name: FieldName): Field | undefined {
    const position = this.customFields?.[name];
    if (position === undefined) return undefined;
    // Delegate to field(n) for MSH-offset + wrapper-cache consistency.
    // field(n) returns Field.empty(enc) when out-of-range; we check whether
    // the field has content and return undefined for out-of-range so typos
    // surface (not a silent-empty read).
    const f = this.field(position);
    // Treat "field has no repetitions AND not explicit-null" as out-of-range.
    if (f.repetitions.length === 0 && !f.isNull) return undefined;
    return f;
  }
}
