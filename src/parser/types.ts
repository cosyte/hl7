/**
 * Shared type definitions consumed across the `@cosyte/hl7` parser
 * pipeline. These types are contracts between parser stages (normalize,
 * mllp, segments, delimiters, tokenize) and the `Hl7Message` model shell.
 *
 * Every type here is deliberately readonly: the parser produces immutable
 * data structures and consumers must not mutate them. Narrowing is done via
 * the `Hl7ParseWarning.code` and `Hl7ParseError.code` discriminants defined
 * in sibling files.
 */

// Forward reference to the warning shape owned by `./warnings.ts`. Declared
// with `import type` so it contributes zero runtime cost and `./warnings.ts`
// remains the single source of truth for `Hl7ParseWarning`.
import { type Hl7ParseWarning } from "./warnings.js";

/**
 * Positional context attached to every warning and fatal error.
 * `segmentIndex` counts segments from 0, so a parsed message's MSH segment is
 * 0. The other fields are 1-indexed against the HL7 spec convention:
 * `fieldIndex: 3` on MSH is MSH-3 and `repetitionIndex: 1` is the first
 * repetition (see `RawSegment.fields` for the index 0 slot convention). All
 * fields past `segmentIndex` are optional: for a top-level fatal like
 * `HL7_EMPTY_INPUT` only `segmentIndex: 0` is populated; for a tokenizer warning
 * deep inside a subcomponent all five indices may be set.
 *
 * @remarks
 * With `exactOptionalPropertyTypes: true`, do not pass `fieldIndex: undefined`
 * explicitly: omit the key instead.
 *
 * @example
 * ```ts
 * import type { Hl7Position } from "@cosyte/hl7";
 * const pos: Hl7Position = { segmentIndex: 2, fieldIndex: 5 };
 * ```
 */
export interface Hl7Position {
  /** 0-based index of the segment in the message, counting every segment: MSH is 0. */
  readonly segmentIndex: number;
  /** 1-based HL7 field number: 3 on MSH is MSH-3. */
  readonly fieldIndex?: number;
  /** 1-based repetition number within the field, as a dot-path's `[N]` numbers it. */
  readonly repetitionIndex?: number;
  /** 1-based component number within the repetition. */
  readonly componentIndex?: number;
  /** 1-based subcomponent number within the component. */
  readonly subcomponentIndex?: number;
}

/**
 * Callback invoked inline each time the parser emits a Tier-2 warning. It fires
 * once per warning, after the warning is recorded for `Hl7Message.warnings`, in
 * the order the parser found them. A profile's `onWarning` runs before this one,
 * and a handler that throws cannot fail the parse.
 *
 * @example
 * ```ts
 * import { parseHL7, type OnWarningCallback } from "@cosyte/hl7";
 * const onWarning: OnWarningCallback = (w) => {
 *   console.warn(w.code, w.message);
 * };
 * parseHL7(raw, { onWarning });
 * ```
 */
export type OnWarningCallback = (warning: Hl7ParseWarning) => void;

/**
 * Options accepted by `parseHL7` to tune lenient/strict behavior, inject a
 * profile, and configure optional preprocessing steps. Every field is
 * optional; `parseHL7(raw, {})` is valid and produces the library defaults.
 *
 * @remarks
 * With `exactOptionalPropertyTypes: true`, callers cannot pass
 * `{ strict: undefined }`: either omit the key or pass a boolean. The
 * `profile: null` form is the explicit opt-out from the process-scoped
 * default profile; `profile` omitted means "use the
 * default if one is registered".
 *
 * @example
 * ```ts
 * import { parseHL7, type Hl7ParseOptions } from "@cosyte/hl7";
 * const opts: Hl7ParseOptions = {
 *   strict: true,
 *   onWarning: (w) => console.warn(w.code),
 *   dateFormats: ["YYYY-MM-DD"],
 * };
 * parseHL7(raw, opts);
 * ```
 */
export interface Hl7ParseOptions {
  readonly strict?: boolean;
  readonly onWarning?: OnWarningCallback;
  /**
   * Date formats your sender writes, tried in order after the canonical HL7
   * shape fails. They reach **every** datetime the library returns, from
   * `msg.meta.timestamp` to `patient.dateOfBirth` to an appointment's start
   * time, and a `TS` that matched one names it on `matchedFormat`.
   *
   * These are tried ahead of an applied profile's own `dateFormats`, and they
   * are the ONLY non-canonical formats a typed datetime field accepts: a value
   * you have not described stays `valid: false` rather than being guessed at.
   * Tokens come from `SUPPORTED_DATE_TOKENS`; an entry with no supported token
   * matches nothing rather than throwing.
   */
  readonly dateFormats?: readonly string[];
  readonly stripMllpFraming?: boolean;
  readonly trimFields?: boolean;
  /**
   * Build each segment's tree the first time something reads it (the default, `true`), or every
   * segment's tree during the parse (`false`).
   *
   * Either way the parse reads the whole message once and reports every warning before it
   * returns: `warnings`, `strict` and `onWarning` behave the same in both modes, and a problem is
   * never reported later, on first read. A lazy parse keeps the message text and where each
   * segment starts, and builds a segment's tree when `segments()`, `part()`, `get()`, a helper or
   * an edit first reads it, then keeps it on the message. Reading a few segments of a long
   * message builds those few.
   *
   * Some reads build every segment: `rawSegments`, `toString()`, `toJSON()`, `prettyPrint()`,
   * and a helper that reads every segment of a type (such as `observations()`, which reads each
   * OBX). Pass `false` to build the whole tree during the parse instead, for example to keep the
   * cost of the build inside the parse call.
   *
   * @example
   * ```ts
   * import { parseHL7 } from "@cosyte/hl7";
   * const eager = parseHL7(raw, { lazy: false });
   * ```
   */
  readonly lazy?: boolean;
  readonly profile?: Profile | null;
  /**
   * Override the character set used to decode `Buffer` input. When supplied
   * this wins over MSH-18 auto-discovery. When both are supplied and they
   * disagree (after alias normalization) the parser emits
   * `HL7_ENCODING_MISMATCH` and honors this override. Ignored for `string`
   * input. Takes any HL7 Table-0211 code and `WINDOWS-1252`, which the
   * parser decodes apart from `8859/1`: bytes 0x80 to 0x9F become the
   * Windows characters, where `8859/1` keeps them as C1 controls.
   *
   * @example
   * ```ts
   * import { parseHL7 } from "@cosyte/hl7";
   * parseHL7(buf, { charset: "ISO-8859-1" });
   * parseHL7(buf, { charset: "WINDOWS-1252" });
   * ```
   */
  readonly charset?: string;
}

/**
 * The name this type had before the `Hl7` prefix.
 *
 * @deprecated Use {@link Hl7ParseOptions}. This alias is removed in the next minor release.
 */
export type ParseOptions = Hl7ParseOptions;

/**
 * Shape of a single segment field-name declaration used by profile authoring
 * (`defineHl7Profile()`). `fields` maps a caller-visible field NAME to its
 * 1-indexed HL7 position within the segment. Declared here (alongside
 * `Profile`) to keep the parser's type module the single source of truth;
 * `src/profiles/define.ts` re-exports this type, so consumers can write
 * `import type { CustomSegmentDefinition } from "@cosyte/hl7"`.
 *
 * It is the value shape of BOTH declaration maps, and which map a declaration
 * sits in is what decides where the name may be used: `customSegments` names
 * fields on a custom Z-segment, `segmentOverrides` names fields on a standard
 * HL7 v2 segment. The shape is identical because the meaning of a position is:
 * a 1-indexed HL7 field position, read exactly as `Segment.field(n)` reads it.
 *
 * @example
 * ```ts
 * import type { CustomSegmentDefinition } from "@cosyte/hl7";
 * const zdp: CustomSegmentDefinition = {
 *   fields: { departmentCode: 3, departmentName: 4 },
 * };
 * ```
 */
export interface CustomSegmentDefinition {
  readonly fields: Readonly<Record<string, number>>;
}

/**
 * Structural placeholder for HL7 profiles. A profile bundles vendor-specific
 * tolerances, date formats, custom segment definitions, and optional
 * callbacks. Profiles are built with the `defineHl7Profile()` factory.
 *
 * `customSegments` is narrowed to the locked `CustomSegmentDefinition` shape,
 * and `Profile` carries an optional `describe?` method
 * so `defineHl7Profile()`-produced profiles can be introspected without
 * consumers needing to narrow away from the `Profile` type. The `describe`
 * method is only populated by `defineHl7Profile()`: hand-authored `Profile`
 * objects may omit it.
 *
 * @example
 * ```ts
 * import type { Profile } from "@cosyte/hl7";
 * const epic: Profile = {
 *   name: "epic",
 *   description: "Epic-specific quirks and date formats",
 *   dateFormats: ["YYYYMMDDHHmmss", "YYYYMMDD"],
 *   customSegments: {
 *     ZDP: { fields: { departmentCode: 3, departmentName: 4 } },
 *   },
 *   segmentOverrides: {
 *     PID: { fields: { siteMrn: 19 } },
 *   },
 * };
 * ```
 */
export interface Profile {
  readonly name: string;
  readonly description?: string;
  readonly lineage?: readonly string[];
  /**
   * Date formats this vendor writes. Merged after `Hl7ParseOptions.dateFormats`
   * and honored on every datetime the library returns, exactly as the option
   * form is.
   */
  readonly dateFormats?: readonly string[];
  readonly customSegments?: Readonly<Record<string, CustomSegmentDefinition>>;
  /**
   * Site-specific field NAMES bound to positions on STANDARD HL7 v2 segments,
   * keyed by canonical segment name (`PID`, `AL1`, `MSH`, ...). A separate map
   * from {@link Profile.customSegments}, which stays Z-segment-only: a
   * standard name appearing there would change which segments the parser
   * treats as profile-claimed, and an author skimming a profile literal can
   * see at a glance which declarations touch standard clinical fields.
   *
   * Read-side aliases, and ADDITIVE ONLY. A declaration here creates a new
   * name for `Segment.get(name)` to resolve on segments of that type, and
   * changes no existing read: positional access, dot-paths, the typed clinical
   * accessors, the warning list and both serializations are what they were
   * without it.
   */
  readonly segmentOverrides?: Readonly<Record<string, CustomSegmentDefinition>>;
  readonly onWarning?: OnWarningCallback;
  readonly describe?: () => string;
}

/**
 * The HL7 delimiter characters discovered from MSH-1 (field separator) and
 * MSH-2 (encoding characters). The first four: component, repetition,
 * escape, subcomponent: are mandatory across all HL7 v2 versions. The fifth,
 * `truncation`, is the v2.7+ truncation character (default `#` per spec
 * §2.5.5.2): only present when MSH-2 actually carries 5 encoding characters,
 * so messages that pre-date v2.7 round-trip with a 4-char MSH-2 unchanged.
 *
 * @example
 * ```ts
 * import type { EncodingCharacters } from "@cosyte/hl7";
 * const v25: EncodingCharacters = {
 *   field: "|",
 *   component: "^",
 *   repetition: "~",
 *   escape: "\\",
 *   subcomponent: "&",
 * };
 * const v27: EncodingCharacters = { ...v25, truncation: "#" };
 * ```
 */
export interface EncodingCharacters {
  readonly field: string;
  readonly component: string;
  readonly repetition: string;
  readonly escape: string;
  readonly subcomponent: string;
  readonly truncation?: string;
}

/**
 * A single component inside a repetition: the most deeply nested data
 * layer in the HL7 positional tree. A component is an ordered list of
 * subcomponent strings (subcomponent separator `&` by default).
 *
 * @example
 * ```ts
 * import type { RawComponent } from "@cosyte/hl7";
 * const comp: RawComponent = { subcomponents: ["Smith", "John"] };
 * ```
 */
export interface RawComponent {
  /**
   * The component's subcomponents, **HL7-decoded**: the tokenizer expands
   * escape sequences on parse so consumers read literal values (`Smith|Jones`,
   * not `Smith\F\Jones`). This is the value surface every reader uses
   * (`Field.value`, the composite parsers, dot-path, `toJSON`).
   */
  readonly subcomponents: readonly string[];
  /**
   * Escape-fidelity overlay, positionally aligned with {@link subcomponents}:
   * for each index, the subcomponent's **original wire bytes** to emit
   * verbatim instead of re-escaping the decoded form. An entry is present
   * (non-`undefined`) only when a subcomponent carried an escape whose decoded
   * form does not re-escape back to the exact wire bytes: i.e. a recognize-
   * and-preserve escape (`\H\`, `\Z..\`, charset/formatting) or a hex escape
   * (`\X41\`, or non-canonical hex casing). Delimiter escapes (`\F\`→`|`) round-
   * trip through `reescape` unchanged and get no overlay. The whole field is
   * absent when no subcomponent needs it (the overwhelming common case), so a
   * plain message's raw tree is byte-for-byte the shape it was before this
   * overlay existed.
   *
   * Consumed only by the serializer ({@link "src/serialize/emit-field.ts"});
   * never read by the value/coercion surface, so it changes no decoded value.
   *
   * @internal
   */
  readonly rawSubcomponents?: readonly (string | undefined)[];
}

/**
 * A single repetition inside a field: HL7 fields may repeat using the
 * repetition separator (`~` by default). Each repetition is an ordered list
 * of components.
 *
 * @example
 * ```ts
 * import type { RawRepetition } from "@cosyte/hl7";
 * const rep: RawRepetition = { components: [{ subcomponents: ["Smith"] }] };
 * ```
 */
export interface RawRepetition {
  readonly components: readonly RawComponent[];
}

/**
 * A positional field inside a segment. Carries its repetitions plus an
 * `isNull` discriminant that distinguishes the HL7 explicit null (`""`, a
 * two-character literal double quote) from an empty field (no content
 * between delimiters).
 *
 * @example
 * ```ts
 * import type { RawField } from "@cosyte/hl7";
 * const nullField: RawField = { repetitions: [], isNull: true };
 * const emptyField: RawField = { repetitions: [], isNull: false };
 * ```
 */
export interface RawField {
  readonly repetitions: readonly RawRepetition[];
  readonly isNull: boolean;
}

/**
 * A parsed HL7 segment: the top level of the positional tree. The `name`
 * is the three-character segment identifier (`MSH`, `PID`, `ZPI`, ...) and
 * `fields` is the 1-indexed positional field array (see the JSDoc on
 * `fields` for the index 0 slot convention).
 *
 * @example
 * ```ts
 * import type { RawSegment } from "@cosyte/hl7";
 * const pid: RawSegment = {
 *   name: "PID",
 *   fields: [
 *     { repetitions: [], isNull: false },
 *   ],
 * };
 * ```
 */
export interface RawSegment {
  readonly name: string;
  /**
   * Positional fields array using HL7 1-indexed convention for ALL segments.
   *
   * - `fields[0]` is the segment name / separator placeholder slot (never a
   *   data field).
   * - `fields[N]` for N >= 1 is the HL7 N-th field.
   *
   * Examples:
   *
   * - MSH: `fields[0]` = field-separator char, `fields[1]` = MSH-2 (encoding
   *   chars), `fields[2]` = MSH-3, ..., `fields[11]` = MSH-12.
   * - PID: `fields[0]` = "PID" name placeholder, `fields[1]` = PID-1,
   *   `fields[2]` = PID-2, ....
   */
  readonly fields: readonly RawField[];
}
