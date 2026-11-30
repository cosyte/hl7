/**
 * `Hl7Message`: the immutable parsed-message model produced by `parseHL7`.
 * A read-only shell over the raw segment tree, plus the read-path traversal
 * methods (`get`, `getAll`, `segments`, `allSegments`) on top of lazy,
 * referentially stable Segment/Field caches. `init.segments` is the
 * parser-side constructor key; the public raw-tree field is exposed as
 * `rawSegments`, which frees the name `segments` for the typed
 * `segments(type)` method.
 */

import { HL7_USAGE_ERROR_CODES, Hl7UsageError } from "../parser/errors.js";
import { parsePath, resolvePath } from "./dot-path.js";
import { copyField, deepFreezeView, freezeSegments } from "./freeze.js";
import { Segment } from "./segment.js";
import { matchesOverlayKey, type OverlayKey, type TypedMessage } from "./typed-overlays.js";
import {
  type CustomSegmentDefinition,
  type EncodingCharacters,
  type RawComponent,
  type RawField,
  type RawRepetition,
  type RawSegment,
} from "../parser/types.js";
import { canonicalSegmentName } from "../parser/known-segments.js";
import { PendingSegment, resolveSegment } from "../parser/segment-source.js";
import { boundedIdentifier } from "../parser/tokens.js";
import { INSPECT, ownValue } from "./segment.js";
import { type Hl7ParseWarning } from "../parser/warnings.js";
import { allergies as walkAllergies } from "../helpers/allergies.js";
import { appointments as walkAppointments } from "../helpers/appointments.js";
import { charges as walkCharges } from "../helpers/charges.js";
import { diagnoses as walkDiagnoses } from "../helpers/diagnoses.js";
import { documents as walkDocuments } from "../helpers/documents.js";
import { identityEvents as walkIdentityEvents, type IdentityEvent } from "../helpers/identity.js";
import { immunizations as walkImmunizations } from "../helpers/immunizations.js";
import { insurance as walkInsurance } from "../helpers/insurance.js";
import { medications as walkMedications } from "../helpers/medications.js";
import { buildMeta } from "../helpers/meta.js";
import { nextOfKin as walkNextOfKin } from "../helpers/next-of-kin.js";
import { notes as walkNotes } from "../helpers/notes.js";
import { observations as walkObservations } from "../helpers/observations.js";
import { orders as walkOrders } from "../helpers/orders.js";
import { buildPatient } from "../helpers/patient.js";
import { buildStructure } from "../helpers/structure.js";
import {
  type Allergy,
  type Appointment,
  type Charge,
  type ClinicalDocument,
  type Diagnosis,
  type Immunization,
  type Insurance,
  type Medication,
  type Meta,
  type NextOfKin,
  type Observation,
  type Order,
  type Patient,
  type Visit,
} from "../helpers/types.js";
import { type MessageStructure } from "../parser/message-structure.js";
import { buildVisit } from "../helpers/visit.js";
import { emitPrettyPrint } from "../serialize/pretty-print.js";
import { emitJson, type SerializedMessage } from "../serialize/to-json.js";

import { emitBytes, readAsBytes, type ToBytesOptions } from "../serialize/to-bytes.js";
import { emitMessage } from "../serialize/to-string.js";
import {
  encodeComposite,
  type CompositeKind,
  type CompositeValueByKind,
} from "../builder/encode-composite.js";

/**
 * HL7 segment-name shape: 3 characters, first an uppercase ASCII letter,
 * remaining two uppercase ASCII letters or digits: `[A-Z][A-Z0-9]{2}`.
 * This matches standard HL7 v2 segment names (MSH, PID, PV1, PV2, OBX,
 * OBR, NK1, AL1, DG1, IN1, IN2, IN3, …) AND Z-segment custom shapes
 * (ZPI, ZX1, …). Enforced symmetrically on `addSegment` and
 * `removeSegment` so consumers see consistent validation for any mutation
 * that takes a segment name.
 * @internal
 */
const SEGMENT_NAME_RE = /^[A-Z][A-Z0-9]{2}$/u;

/** The own `rawSegments` property of a message that still holds a segment not built yet. */
let LAZY_RAW_SEGMENTS: PropertyDescriptor;

/**
 * Shallow-copy a readonly array to a mutable one. Mutation methods rebuild
 * the affected path from leaf to root to keep the declared `readonly Raw*`
 * shapes honest: this helper is the one sanctioned bridge from readonly to
 * mutable for the mutation methods.
 * @internal
 */
function toMutableArray<T>(arr: readonly T[]): T[] {
  return arr.slice();
}

/**
 * Resolve one declaration map against a segment's WIRE name and return the
 * field-name → position slice it declares, or `undefined` when it declares
 * none.
 *
 * Canonical spelling first, then the wire spelling, and both matter. A profile
 * built by `defineHl7Profile` is keyed canonically, so a sender's `pid` finds its
 * declared names only once the name is folded; a hand-rolled `Profile` literal
 * gets no such validation and may be keyed in the sender's own lowercase. The
 * order is exactly the one the parser's profile-claim check uses, so a segment
 * cannot be claimed by the profile yet miss its own field map.
 *
 * @internal
 */
export function segmentFieldMap(
  map: Readonly<Record<string, CustomSegmentDefinition>> | undefined,
  rawName: string,
): Readonly<Record<string, number>> | undefined {
  const entry = map?.[canonicalSegmentName(rawName)] ?? map?.[rawName];
  return entry?.fields;
}

/**
 * Constructor init shape for `Hl7Message`. Exposed for advanced use (e.g.
 * constructing synthetic messages in tests or higher-level builders) but
 * most consumers should rely on `parseHL7` to produce `Hl7Message`
 * instances.
 *
 * @remarks
 * With `exactOptionalPropertyTypes: true`, callers cannot pass
 * `{ profile: undefined }`: either omit the key or pass a real profile
 * descriptor. This matches the `Hl7Message.profile` public field shape
 * (`... | undefined`).
 *
 * The init key is named `segments` (not `rawSegments`) so parser code that
 * constructs `Hl7Message` does not need to change. Inside
 * the class body the list is kept privately and handed out as `rawSegments`.
 *
 * @internal
 */
export interface Hl7MessageInit {
  readonly segments: readonly RawSegment[];
  readonly encodingCharacters: EncodingCharacters;
  readonly version: string;
  readonly warnings: readonly Hl7ParseWarning[];
  readonly profile?: { readonly name: string; readonly lineage: readonly string[] };
  /**
   * Merged customSegments map from the applied profile. Threaded
   * into Segment constructors so `seg.get(fieldName)` can resolve custom
   * positions. Absent when no profile was applied.
   */
  readonly customSegments?: Readonly<Record<string, CustomSegmentDefinition>>;
  /**
   * Merged `segmentOverrides` map from the applied profile: field names the
   * profile binds on STANDARD segment types. Threaded to the same
   * `Segment.get(name)` resolution the custom-segment map feeds, consulted only
   * where that map declares nothing for the segment, so no segment that
   * resolved a name before resolves a different one now. Absent when no
   * profile was applied, or when it declares no overrides.
   */
  readonly segmentOverrides?: Readonly<Record<string, CustomSegmentDefinition>>;
  /**
   * Whether `segments` comes from a lazy parse and may hold segments not built yet. Absent for
   * every other list, which the message then takes as it is without reading its entries.
   */
  readonly lazy?: boolean;
  /**
   * Merged `dateFormats` list: `options.dateFormats ++ profile.dateFormats`
   * deduped first-occurrence. Handed to every `Segment`, and through
   * it to every `Field`, so a typed `TS` coercion honors it; also read
   * directly by `msg.meta.timestamp`. Absent when neither
   * `options.dateFormats` nor `profile.dateFormats` was supplied.
   */
  readonly dateFormats?: readonly string[];
}

/**
 * Parsed HL7 v2 message. Produced by `parseHL7`. Exposes the raw positional
 * tree (`rawSegments`), delimiter metadata, warnings, and a typed traversal
 * surface: `get(path)` for dot-paths, `getAll(type)` / `segments(type)` /
 * `allSegments()` for wrapper-level iteration.
 *
 * @remarks
 * The `warnings` array is frozen at the model boundary so downstream
 * traversal and helpers cannot mutate parser output. The `profile`
 * field is populated when a profile is passed, and is `undefined`
 * otherwise. Segment/Field wrappers are cached per-message and
 * invalidated wholesale by the mutation methods.
 *
 * A message parsed lazily (the default; see `Hl7ParseOptions.lazy`) builds a
 * segment's tree the first time something reads that segment, and keeps it.
 * Every warning was already reported by the parse. `get(path)` builds the
 * one segment its path reaches; `segments()`, `part()` and `allSegments()`
 * build a segment when its fields are first read; an edit builds the segment
 * it changes. `rawSegments`, `toJSON()`, `prettyPrint()` and the helpers
 * that read every segment of a type (for example `observations()`) build
 * every segment they reach. `toString()` writes a segment nothing has read
 * straight from its text when that text is what its tree would write, and
 * builds only the segments it has to write from a tree.
 *
 * @example
 * ```ts
 * import { parseHL7 } from "@cosyte/hl7";
 * const msg = parseHL7(raw);
 * const family = msg.get("PID.5.1"); // "Smith", synthetic
 * const results = msg.segments("OBX").map((obx) => obx.field(5).value);
 * for (const w of msg.warnings) console.warn(w.code);
 * ```
 */
export class Hl7Message {
  /**
   * Raw positional tree produced by the parser. 1-indexed per HL7 convention
   * (`fields[0]` is the segment-name / MSH separator placeholder slot). Use
   * `segments(type)` / `allSegments()` for typed wrapper access: this field
   * is exposed for advanced callers that need the raw tree directly.
   *
   * On a lazily parsed message (the default), the first read builds every segment that has not
   * been read yet, so the whole tree is held from then on. To read a few segments of a long
   * message, use `segments(type)`, `part(type)` or `get(path)`, which build only what they reach.
   */
  public readonly rawSegments!: readonly RawSegment[];

  /**
   * The message's segments in order while any of them is still a pending entry of a lazy parse,
   * built on first read; `undefined` once `rawSegments` holds them all built. Private, so nothing
   * that enumerates the message reaches the text a pending entry builds from.
   * @internal
   */
  #lazy: readonly RawSegment[] | undefined;

  /**
   * The segment list the message was read with, kept only when the reader kept its bytes as a
   * latin1 reading: `toBytes` writes a segment still in it back as the bytes it was read from, and
   * holds any other to ASCII. `undefined` for every other message.
   * @internal
   */
  #asRead: readonly RawSegment[] | undefined;

  public readonly encodingCharacters: EncodingCharacters;
  /**
   * HL7 version the model asserts for this message, from MSH-12.1.1, e.g.
   * `"2.5"` or `"2.5.1"`.
   *
   * **Bounded, and it is `"<withheld>"` when MSH-12 does not hold a version.**
   * Same reasoning as {@link Segment.type}: it presents as an identifier and
   * consumers label with it. `meta.version` keeps MSH-12 exactly as it
   * arrived, and is what version-scoped field selection reads, so this bound
   * changes no parsing behavior.
   */
  public readonly version: string;
  public readonly warnings: readonly Hl7ParseWarning[];
  public readonly profile:
    { readonly name: string; readonly lineage: readonly string[] } | undefined;

  /**
   * Merged `dateFormats` list: `options.dateFormats ++ profile.dateFormats`
   * deduped first-occurrence. Empty array when neither source
   * supplied any formats. This is the list every datetime in the message
   * honors, from `meta.timestamp` to any `field.asTs()`, in exactly this
   * order; exposed so a caller can introspect what their options and profile
   * added up to.
   */
  public readonly dateFormats: readonly string[];

  /**
   * Merged `customSegments` map from the applied profile, stored so
   * `allSegments()` can hand per-segment portions to `Segment` constructors.
   * Undefined when no profile was applied.
   * @internal
   */
  private _customSegments: Readonly<Record<string, CustomSegmentDefinition>> | undefined;

  /**
   * Merged `segmentOverrides` map from the applied profile: the standard-segment
   * half of the same name resolution. Undefined when no profile was applied or
   * the profile declares no overrides.
   * @internal
   */
  private _segmentOverrides: Readonly<Record<string, CustomSegmentDefinition>> | undefined;

  /**
   * Lazily built cache of Segment wrappers keyed by segment type. Built on
   * first `segments(type)` call and filtered from `_allSegments` so
   * individual Segment instances are identical across both caches.
   * The mutation methods drop this cache wholesale.
   * @internal
   */
  private _segmentsByType: Map<string, readonly Segment[]> | undefined;

  /**
   * Lazily built cache of every Segment wrapper in document order. Built on
   * first `segments(type)` / `allSegments()` call. The mutation methods
   * drop this cache wholesale.
   * @internal
   */
  private _allSegments: readonly Segment[] | undefined;

  /**
   * Lazily built `Meta` view (memoized). Dropped wholesale
   * by `invalidateCaches`. `Meta` is always defined (MSH absence
   * throws `HL7_NO_MSH_SEGMENT` at parse time) so no null-sentinel is needed.
   * @internal
   */
  private _meta: Meta | undefined;

  /**
   * Lazily built `MessageStructure` view. Dropped wholesale by
   * `invalidateCaches`. Always defined: `analyzeMessageStructure` returns an
   * `recognized: false` summary for unmodeled types rather than absence.
   * @internal
   */
  private _structure: MessageStructure | undefined;

  /**
   * Lazily built `Patient | undefined` view (memoized). Uses
   * a null-sentinel cache because `undefined` means "not yet computed" while
   * `null` means "computed, absent". With no PID, the public value is `undefined`.
   * @internal
   */
  private _patient: Patient | null | undefined;

  /**
   * Lazily built `Visit | undefined` view (memoized). Same
   * null-sentinel convention as `_patient`. With no PV1, the
   * public value is `undefined`.
   * @internal
   */
  private _visit: Visit | null | undefined;

  /**
   * Construct a new `Hl7Message`. The constructor takes a plain init
   * object and freezes the warnings array so callers cannot mutate parser
   * output after handoff.
   *
   * @internal
   */
  public constructor(init: Hl7MessageInit) {
    if (init.lazy === true) {
      this.#lazy = init.segments;
      this.replaceSegments(init.segments);
    } else {
      // The list is frozen; the nodes under a segment are not, for the measured cost recorded in
      // `./freeze.ts`. An edit builds new nodes along the path it changes.
      this.rawSegments = freezeSegments(init.segments);
    }
    this.encodingCharacters = init.encodingCharacters;
    // Bounded for the same reason as `Segment.type`: this is the version the
    // model ASSERTS, and consumers label with it. `meta.version` keeps MSH-12
    // exactly as it arrived, and is what the v2.7 MRG scoping reads, so this
    // bound cannot change any clinical field-selection behavior.
    this.version = boundedIdentifier(init.version, "version");
    // Freeze the warnings array at the model boundary so downstream phases
    // cannot mutate parser output after handoff. `slice()` first to avoid
    // sharing a reference the parser may still hold internally.
    this.warnings = Object.freeze(init.warnings.map(freezeWarning));
    this.#asRead = readAsBytes(init.warnings) ? init.segments : undefined;
    // exactOptionalPropertyTypes: `init.profile` is `{...} | undefined`
    // (the optional key was omitted or the caller passed the real value).
    // The public field declares `... | undefined`, so direct assignment is
    // sound.
    this.profile = init.profile;
    // Stash the merged customSegments map so allSegments() can hand
    // per-segment slices to Segment constructors. Conditional assignment
    // under exactOptionalPropertyTypes: absent key stays undefined.
    if (init.customSegments !== undefined) this._customSegments = init.customSegments;
    // The standard-segment half of the same map. Stored separately, never
    // folded into `_customSegments`: that map also answers "did the profile
    // claim this segment?" for HL7_UNKNOWN_SEGMENT suppression, and a standard
    // name inside it would change that answer.
    if (init.segmentOverrides !== undefined) this._segmentOverrides = init.segmentOverrides;
    // Merged dateFormats list (options ++ profile). Empty array when
    // neither source supplied any formats so the public field is always
    // defined (simpler consumer contract than `readonly string[] | undefined`).
    this.dateFormats = init.dateFormats ?? [];
  }

  /**
   * The segment list as it stands, pending entries included: what every read that builds only
   * what it reaches walks.
   * @internal
   */
  private entries(): readonly RawSegment[] {
    return this.#lazy ?? this.rawSegments;
  }

  /**
   * Build every pending segment, if any is left, and make `rawSegments` a plain value holding them.
   * @internal
   */
  static #settle(message: Hl7Message): void {
    const lazy = message.#lazy;
    if (lazy === undefined) return;
    message.#lazy = undefined;
    Object.defineProperty(
      message,
      "rawSegments",
      ownValue(freezeSegments(lazy.map(resolveSegment))),
    );
  }

  static {
    // `this`, not the class name: a class that names itself inside its own body is emitted by the
    // bundler under a renamed inner binding, which changes `Hl7Message.name` and every log label.
    const settle = this.#settle;
    LAZY_RAW_SEGMENTS = {
      get(this: Hl7Message): readonly RawSegment[] {
        settle(this);
        return this.rawSegments;
      },
      set(this: Hl7Message, value: readonly RawSegment[]): void {
        this.#lazy = undefined;
        Object.defineProperty(this, "rawSegments", ownValue(value));
      },
      enumerable: true,
      configurable: true,
    };
    // A log reads every own property, so `util.inspect` builds what is pending first and then
    // prints the message as it is, rather than printing `[Getter/Setter]`.
    Object.defineProperty(this.prototype, INSPECT, {
      value(this: Hl7Message): Hl7Message {
        settle(this);
        return this;
      },
      writable: true,
      configurable: true,
    });
  }

  /**
   * Resolve a dot-path (e.g. `PID.5.1`, `OBX[2].5`, `PID.3[1].1`) to its
   * decoded leaf string (unescaped once at parse: never re-unescaped on
   * read). Returns `undefined` when the path doesn't
   * resolve: never throws on missing path. Throws `Hl7UsageError`
   * on malformed path syntax (e.g. `"pid.5"`, empty string).
   *
   * @example
   * ```ts
   * const msg = parseHL7(raw);
   * msg.get("PID.5.1");  // "Smith"
   * msg.get("OBX[2].5"); // third OBX's 5th field
   * msg.get("NOT.9.9");  // undefined
   * msg.get("MSH.12");   // "2.5": HL7 version string
   * ```
   */
  public get(path: string): string | undefined {
    return resolvePath(path, this.entries(), this.encodingCharacters);
  }

  /**
   * Return every `Segment` of `segmentType` in document order. Returns `[]`
   * (empty array, NEVER `undefined`) when no segment of that type exists.
   * Alias for `segments(segmentType)`: shares the same cache, and
   * matches segment names ignoring case exactly as it does.
   *
   * @example
   * ```ts
   * const results = msg.getAll("OBX").map((obx) => obx.field(5).value);
   * ```
   */
  public getAll(segmentType: string): readonly Segment[] {
    return this.segments(segmentType);
  }

  /**
   * Return the cached array of `Segment` wrappers for `segmentType` in
   * document order. The returned array identity and the individual Segment
   * instances are both stable across calls. Invalidated wholesale
   * by the mutation methods.
   *
   * **Segment names are matched ignoring ASCII case, on both sides.** A sender
   * that ships `obx` is returned by `segments("OBX")`, and `segments("obx")`
   * returns the same array (one cache entry, so the instance-identity guarantee
   * does not split across spellings). A `HL7_SEGMENT_CASE` warning records the
   * sender's deviation; `Segment.raw.name` is the spelling that arrived.
   *
   * @example
   * ```ts
   * const pid = msg.segments("PID")[0];
   * const name = pid?.field(5).value; // "Smith^Jane", synthetic
   * ```
   */
  public segments(segmentType: string): readonly Segment[] {
    if (this._segmentsByType === undefined) {
      this._segmentsByType = new Map();
    }
    // The QUERY is folded as well as the wire spelling, and dropping this
    // would be a silent narrowing rather than a tidy-up. Before segment names
    // were folded at all, `Segment.type` carried the wire spelling and the
    // `segmentId` shape guard accepts lowercase, so on a feed sending `obx`
    // it was `segments("obx")` that returned the segment and `segments("OBX")`
    // that returned nothing. That is precisely the workaround a consumer on
    // such a feed will have written. Folding both sides means the canonical
    // query starts working without the sender-spelled one quietly returning
    // `[]` -- and `[]` is documented as "no segment of that type exists", so a
    // consumer has no way to tell the narrowing from an empty message.
    const canonical = canonicalSegmentName(segmentType);
    const cached = this._segmentsByType.get(canonical);
    if (cached !== undefined) return cached;

    // Build from the master `_allSegments` cache so individual Segment
    // wrappers are identical across both caches (cross-cache
    // stability). `allSegments()` builds the master cache on first call.
    // Keyed by the canonical name so both spellings share one entry and the
    // array-identity guarantee does not split across them.
    const all = this.allSegments();
    // Counted first, then filled, so the list is allocated once at its final size.
    let matches = 0;
    for (let i = 0; i < all.length; i++) if ((all[i] as Segment).type === canonical) matches++;
    const filtered = new Array<Segment>(matches);
    for (let i = 0, k = 0; k < matches; i++) {
      const s = all[i] as Segment;
      if (s.type === canonical) filtered[k++] = s;
    }
    Object.freeze(filtered);
    this._segmentsByType.set(canonical, filtered);
    return filtered;
  }

  /**
   * Iterate every `Segment` in document order (MSH first, then every
   * subsequent segment). Cached per-message; same array reference and same
   * Segment instances on repeat calls. Invalidated wholesale by
   * the mutation methods.
   *
   * @example
   * ```ts
   * for (const seg of msg.allSegments()) {
   *   console.log(seg.type);
   * }
   * ```
   */
  public allSegments(): readonly Segment[] {
    if (this._allSegments !== undefined) return this._allSegments;
    // Allocated once at its final size: a list grown by `push` copies itself as it grows, and a
    // long message has many thousands of segments.
    const entries = this.entries();
    const built = new Array<Segment>(entries.length);
    let count = 0;
    for (let i = 0; i < entries.length; i++) {
      const raw = entries[i];
      if (raw === undefined) continue;
      // Hand each Segment its per-segment customFields slice so
      // `seg.get(name)` can resolve named positions.
      //
      // The CUSTOM-SEGMENT map is consulted first and the standard-segment
      // override map only where it declared nothing, which is what makes an
      // override incapable of re-pointing an existing read: every segment that
      // resolved a field map before resolves the same one, and a name reaches
      // the override map only on a segment type the custom map never claimed.
      // For a profile built by `defineHl7Profile` the two key sets cannot even
      // intersect (Z-only vs standard-only); the order is what holds the
      // property for a hand-rolled `Profile` literal, which gets no validation.
      const customFields =
        segmentFieldMap(this._customSegments, raw.name) ??
        segmentFieldMap(this._segmentOverrides, raw.name);
      // Every Segment also carries the merged dateFormats, so a typed
      // `TS` coercion anywhere in the message honors what the caller declared.
      // `customFields` rides along positionally and may be undefined: an
      // optional PARAMETER accepts undefined (unlike an optional property
      // under exactOptionalPropertyTypes), and `Segment` assigns it to a
      // `... | undefined` field either way, so the conditional pass the 4th
      // argument used to need collapses to one call.
      built[count++] = new Segment(raw, this.encodingCharacters, i, customFields, this.dateFormats);
    }
    built.length = count;
    this._allSegments = Object.freeze(built);
    return this._allSegments;
  }

  /**
   * The FIRST `Segment` named `segmentType` in document order, or `undefined`
   * when the message carries none. Shorthand for `segments(segmentType)[0]`:
   * same cache, same case-insensitive matching on both sides, same referential
   * stability.
   *
   * On a message narrowed by {@link Hl7Message.is}, `segmentType` is scoped at
   * compile time to the segment names that message type's published structure
   * marks required. It stays `Segment | undefined` there: the parser tolerates a
   * message that omits a required segment (and warns), so a required name is
   * never a presence guarantee.
   *
   * @example
   * ```ts
   * const pid = msg.part("PID");
   * const name = pid?.field(5).value; // "Smith^Jane", synthetic
   * ```
   */
  public part(segmentType: string): Segment | undefined {
    return this.segments(segmentType)[0];
  }

  /**
   * EVERY `Segment` named `segmentType` in document order, `[]` when there are
   * none. Alias for `segments(segmentType)`: same cache, same array identity,
   * same case-insensitive matching.
   *
   * On a message narrowed by {@link Hl7Message.is}, `segmentType` is scoped at
   * compile time to the segment names that message type's published structure
   * marks required; the returned list can still be empty, for the same reason
   * {@link Hl7Message.part} can still return `undefined`.
   *
   * @example
   * ```ts
   * const results = msg.parts("OBX").map((obx) => obx.field(5).value);
   * ```
   */
  public parts(segmentType: string): readonly Segment[] {
    return this.segments(segmentType);
  }

  /**
   * Is this message of the type `key` names, and if so, narrow it for the
   * compiler. The check is on the (MSH-9.1, MSH-9.2) pair the parser already
   * extracted, so a message whose MSH-9 carries the three-component form
   * `ADT^A01^ADT_A01` answers `true` to `is("ADT^A01")`.
   *
   * A key is `"<MSH-9.1>^<MSH-9.2>"` (`"ADT^A01"`), or `"<MSH-9.1>"` alone for a
   * message type the published structure registry matches on message code alone
   * (`"ACK"`, whose MSH-9.2 carries the acknowledged message's trigger event).
   * `SUPPORTED_OVERLAY_MESSAGES` enumerates every key.
   *
   * **Any other string is `false`, never a throw**: an unrecognized type, the
   * three-component form as a string, an empty string, or a value computed at
   * run time. `is` does not parse its own argument, and a caller who wants a raw
   * comparison has `msg.meta.type`.
   *
   * Read-only: it inspects `meta` and mutates nothing.
   *
   * @example
   * ```ts
   * import { parseHL7 } from "@cosyte/hl7";
   * const msg = parseHL7(raw);
   * if (msg.is("ORU^R01")) {
   *   const code: "ORU" = msg.meta.messageCode; // literal, no cast
   *   console.log(msg.part("OBR")?.field(4).value);
   * }
   * console.log(msg.is("ZZZ^Z99")); // false: not a published key
   * ```
   */
  public is<K extends OverlayKey>(key: K): this is TypedMessage<K>;
  /**
   * Answer for a key that is not known at compile time. A runtime-computed
   * string cannot narrow anything, so this form returns a plain `boolean`.
   */
  public is(key: string): boolean;
  /** Single runtime implementation behind both signatures. @internal */
  public is(key: string): boolean {
    return matchesOverlayKey(key, this.meta.messageCode, this.meta.triggerEvent);
  }

  /**
   * MSH-derived message metadata (type, controlId, timestamp, version, etc.).
   * Plain object. Memoized: `msg.meta === msg.meta` across
   * reads until mutation invalidates. Always defined (MSH absence
   * throws `HL7_NO_MSH_SEGMENT` at parse time).
   *
   * @example
   * ```ts
   * console.log(msg.meta.type);                     // "ADT^A01"
   * console.log(msg.meta.timestamp?.precision);     // "second": a fidelity TS
   * console.log(msg.meta.controlId);                // "MSG001"
   * ```
   */
  public get meta(): Meta {
    return (this._meta ??= deepFreezeView(buildMeta(this)));
  }

  /**
   * Structural-conformance summary for the common message types: a
   * misroute/truncation safety net, NOT a conformance validator.
   * Reports, per the message's recognized (MSH-9.1, MSH-9.2) type, which
   * Required segment groups are present and which are entirely absent
   * (`missingGroups`: the same set the parser flags as
   * `HL7_MISSING_EXPECTED_GROUP` warnings). For an unmodeled type, `recognized`
   * is `false` and `missingGroups` is empty. Memoized.
   *
   * @example
   * ```ts
   * console.log(msg.structure.recognized);    // true for ORU^R01, ADT^A01, ...
   * console.log(msg.structure.missingGroups); // e.g. ["result"] if no OBR/OBX
   * ```
   */
  public get structure(): MessageStructure {
    return (this._structure ??= deepFreezeView(buildStructure(this)));
  }

  /**
   * PID-derived patient view, or `undefined` when no PID segment exists.
   * Memoized. Never throws: absent fields
   * surface as `undefined` on the returned `Patient` object.
   *
   * @example
   * ```ts
   * const mrn = msg.patient?.mrn; // "MRN12345", synthetic
   * const fullName = msg.patient?.fullName; // "John Q Doe", synthetic
   * console.log(msg.patient?.dateOfBirth?.precision); // "day": a fidelity TS
   * ```
   */
  public get patient(): Patient | undefined {
    if (this._patient === undefined) {
      this._patient = deepFreezeView(buildPatient(this)) ?? null;
    }
    return this._patient === null ? undefined : this._patient;
  }

  /**
   * PV1-derived visit view, or `undefined` when no PV1 segment exists.
   * Memoized. Never throws.
   *
   * @example
   * ```ts
   * console.log(msg.visit?.patientClass);                 // "I"
   * console.log(msg.visit?.admitDateTime?.precision);   // "minute": a fidelity TS
   * const doctor = msg.visit?.attendingDoctor?.familyName; // "Smith", synthetic
   * ```
   */
  public get visit(): Visit | undefined {
    if (this._visit === undefined) {
      this._visit = deepFreezeView(buildVisit(this)) ?? null;
    }
    return this._visit === null ? undefined : this._visit;
  }

  /**
   * Every OBX segment as a typed Observation in document order. Returns
   * `[]` when no OBX present. NOT memoized: each call
   * re-walks `rawSegments`. Value type is discriminated.
   *
   * @example
   * ```ts
   * for (const obs of msg.observations()) {
   *   if (obs.valueType === "NM") console.log(typeof obs.value); // "number" or "undefined"
   * }
   * ```
   */
  public observations(): readonly Observation[] {
    return deepFreezeView(walkObservations(this));
  }

  /**
   * Every OBR as an Order with its OBX children grouped positionally and
   * its TQ1 / legacy embedded-TQ (ORC-7) `timings` (the repeat pattern is
   * surfaced verbatim, never resolved to a schedule). Returns `[]` when no
   * OBR present. Not memoized.
   *
   * @example
   * ```ts
   * for (const order of msg.orders()) {
   *   const placer = order.placerOrderNumber; // "ORD-001", synthetic
   *   console.log(order.observations.length);
   *   for (const t of order.timings) console.log(t.repeatPattern?.code); // e.g. "Q6H": verbatim
   * }
   * ```
   */
  public orders(): readonly Order[] {
    return deepFreezeView(walkOrders(this));
  }

  /**
   * Message-level NTE notes: every NTE segment with no recognized
   * preceding parent (not immediately following a `PID`, `ORC`, `OBR`, or
   * `OBX`), surfaced verbatim in document order so nothing is dropped. Notes
   * that DO attach to a specific patient / order / result are exposed on those
   * helper outputs (`msg.patient?.notes`, `order.notes`, `observation.notes`),
   * not here. Returns `[]` when there are none. NOT memoized.
   *
   * @example
   * ```ts
   * const notes = msg.notes(); // message-level narrative: read it, never log it
   * console.log(notes.length);
   * ```
   */
  public notes(): readonly string[] {
    return deepFreezeView(walkNotes(this));
  }

  /**
   * Every recognized ADT patient-identity event (merge / move / change /
   * link / unlink / person add/update), with the MRG-sourced
   * `prior` and PID/PV1-sourced `surviving` parties labeled by role and the
   * spec-constant `direction: "MRG_TO_PID"` on merge/move/change events.
   * Returns `[]` when the trigger event is not in the identity family. The
   * recognized set is floored by the published message structures: every ADT
   * trigger event whose structure requires MRG is recognized. Not
   * memoized. Never throws; incomplete merge pairs surface a
   * `HL7_MERGE_MISSING_PRIOR_OR_SURVIVOR` warning on the event.
   *
   * @example
   * ```ts
   * for (const ev of msg.identityEvents()) {
   *   if (ev.kind === "merge" && ev.prior && ev.surviving) {
   *     // retire ev.prior.identifiers in favour of ev.surviving.identifiers
   *   }
   * }
   * ```
   */
  public identityEvents(): readonly IdentityEvent[] {
    return deepFreezeView(walkIdentityEvents(this));
  }

  /**
   * Every RXO/RXE/RXD/RXA as a typed `Medication`, with RXR (route) and RXC
   * (component) segments grouped positionally under their parent. Returns
   * `[]` when no RX* parent present. Not memoized. The give
   * *amount* and give *strength* are surfaced separately and never
   * reconciled.
   *
   * Each medication also carries its TQ1 / legacy embedded-TQ (RXE-1) `timings`
   * (repeat pattern verbatim, never resolved to a schedule).
   *
   * Each medication also carries `orderControl`: ORC-1 of the ORC that opened
   * its order group (every RX* up to the next ORC shares it), exactly as sent.
   * It is never interpreted into an active, held or discontinued state, and it
   * is omitted when no ORC precedes the RX* or ORC-1 is empty, never carried
   * over from an earlier group.
   *
   * @example
   * ```ts
   * for (const med of msg.medications()) {
   *   console.log(med.orderControl); // e.g. "NW" (new) or "DC" (discontinue), verbatim
   *   const giveCode = med.giveCode?.identifier; // the drug code, such as an NDC
   *   console.log(med.context, med.giveCode?.nameOfCodingSystem);
   *   const amount = med.amount?.minimum; // the dose: read it, never log it
   *   for (const t of med.timings) console.log(t.repeatPattern?.code, t.totalOccurrences);
   * }
   * ```
   */
  public medications(): readonly Medication[] {
    return deepFreezeView(walkMedications(this));
  }

  /**
   * Every RXA of a VXU^V04 as a typed `Immunization`, with RXR (route/site)
   * and OBX children grouped positionally under the RXA and `orderControl`
   * from the preceding ORC of the VXU order group. Returns
   * `[]` when no RXA present. Not memoized. The vaccine code
   * carries its own provenance; the action code (RXA-21) is surfaced verbatim
   * and `recordOrigin` (administered vs historical) is derived only from the
   * well-known NIP001 RXA-9.1 codes: never guessed.
   *
   * @example
   * ```ts
   * for (const imm of msg.immunizations()) {
   *   const vaccine = imm.vaccineCode?.identifier; // a CVX code, such as "08"
   *   console.log(imm.vaccineCode?.nameOfCodingSystem, imm.recordOrigin);
   *   console.log(imm.actionCode, imm.completionStatus);
   * }
   * ```
   */
  public immunizations(): readonly Immunization[] {
    return deepFreezeView(walkImmunizations(this));
  }

  /**
   * Every NK1 as a NextOfKin entry in document order. Returns `[]`
   * when no NK1 present.
   *
   * @example
   * ```ts
   * for (const nk of msg.nextOfKin()) {
   *   const family = nk.name?.familyName; // "Smith", synthetic
   *   console.log(nk.relationship?.text); // "Spouse"
   * }
   * ```
   */
  public nextOfKin(): readonly NextOfKin[] {
    return deepFreezeView(walkNextOfKin(this));
  }

  /**
   * Every AL1 and every IAM as an Allergy, one entry per segment in document
   * order, each naming the segment it was read from (`source`). An ADT^A60
   * carries its allergies in IAM, so it is read here too. Returns `[]`
   * when neither is present.
   *
   * Limits: the IAR and NTE segments under an IAM are not read, nor IAM-1 or
   * IAM-8 onward (reach them with `msg.segments("IAM")`). IAM-6 is surfaced as
   * `actionCode`, and an exact `D` sets `deleteRequested`, but no action is ever
   * applied: a delete entry is still returned, an update never replaces an
   * earlier entry, and an AL1 and an IAM for the same allergen are two entries.
   *
   * @example
   * ```ts
   * for (const al of msg.allergies()) {
   *   const kind = al.deleteRequested === true ? "delete request" : "allergy";
   *   console.log(kind, al.source, al.severity, al.actionCode);
   * }
   * ```
   */
  public allergies(): readonly Allergy[] {
    return deepFreezeView(walkAllergies(this));
  }

  /**
   * Every DG1 as a Diagnosis in document order. Returns `[]` when no
   * DG1 present.
   *
   * @example
   * ```ts
   * const codes = msg.diagnoses().map((dg) => dg.code?.identifier); // ["I10"], synthetic
   * ```
   */
  public diagnoses(): readonly Diagnosis[] {
    return deepFreezeView(walkDiagnoses(this));
  }

  /**
   * Every IN1 as an Insurance entry with positional IN2/IN3 presence flags.
   * Returns `[]` when no IN1 present.
   *
   * @example
   * ```ts
   * for (const ins of msg.insurance()) console.log(ins.planId?.text);
   * ```
   */
  public insurance(): readonly Insurance[] {
    return deepFreezeView(walkInsurance(this));
  }

  /**
   * Every SCH of an SIU message as a typed `Appointment`, with
   * the AIS/AIG/AIL/AIP resource segments that follow it grouped positionally
   * under that SCH. Surfaces the placer/filler appointment ids, SCH-25 filler
   * status (Table 0278), SCH-11 start/end timing, and the resource groups
   * (service / general / location / personnel). Returns `[]` when no SCH
   * is present. Not memoized. Never throws. Not a
   * scheduling-workflow state machine: see the package known-limitations.
   *
   * @example
   * ```ts
   * for (const appt of msg.appointments()) {
   *   const id = appt.fillerAppointmentId; // "APPT-001", synthetic
   *   const status = appt.fillerStatusCode?.identifier; // "Booked"
   *   console.log(appt.resources.map((r) => r.kind)); // ["location", "personnel"]
   * }
   * ```
   */
  public appointments(): readonly Appointment[] {
    return deepFreezeView(walkAppointments(this));
  }

  /**
   * Every TXA of an MDM message as a typed `ClinicalDocument`,
   * with the OBX narrative body grouped positionally under that TXA. The
   * completion status (TXA-17) and availability status (TXA-19) are surfaced as
   * **distinct** fields and never conflated: a document can be available before
   * it is authenticated, and reading a preliminary document as final is the
   * harm. Returns `[]` when no TXA is present. Not memoized. Never
   * throws.
   *
   * @example
   * ```ts
   * for (const doc of msg.documents()) {
   *   console.log(doc.documentType, doc.completionStatus, doc.availabilityStatus);
   *   const body = doc.observations.map((obx) => obx.value); // narrative text: read it, never log it
   * }
   * ```
   */
  public documents(): readonly ClinicalDocument[] {
    return deepFreezeView(walkDocuments(this));
  }

  /**
   * Every FT1 of a DFT message as a typed `Charge`, one per
   * FT1 in document order. Surfaces billing-critical fields (FT1-6 transaction
   * type, FT1-7 code, FT1-11/12 extended/unit amount, FT1-19 diagnosis linkage)
   * with **no billing logic and no money-as-float**: amounts are the verbatim
   * CP wire text. Returns `[]` when no FT1 is present. Not memoized.
   * Never throws.
   *
   * @example
   * ```ts
   * for (const charge of msg.charges()) {
   *   const code = charge.transactionCode?.identifier; // the charge code
   *   const amount = charge.amountExtended; // "150.00^USD", synthetic: verbatim, never a number
   *   console.log(charge.transactionType); // "CG"
   * }
   * ```
   */
  public charges(): readonly Charge[] {
    return deepFreezeView(walkCharges(this));
  }

  /**
   * Emit this message as spec-clean HL7. Re-walks the segments on every
   * call (no caching). On a lazily parsed message a segment not read yet is
   * written from its own text when that text is already what its tree
   * would write, and built otherwise, so the text is the same as from an
   * eager parse and writing out a message nothing has read builds little or
   * none of its tree. Segments are joined with `\r`;
   * MSH-1 and MSH-2 are inlined verbatim from
   * `this.encodingCharacters`; every field string passes through
   * `reescape`. `RawField.isNull === true` is preserved as the
   * HL7 literal `""`. Pure: never warns, never throws.
   *
   * @example
   * ```ts
   * import { parseHL7 } from "@cosyte/hl7";
   * const msg = parseHL7(raw);
   * const wire = msg.toString(); // spec-clean, CR-separated HL7: send it, never log it
   * ```
   */
  public toString(): string {
    return emitMessage(this, this.entries());
  }

  /**
   * Write this message as bytes in the character set it declares in MSH-18 (its first
   * repetition), or in `options.charset`, the way `parseHL7` reads a `Buffer` in that set. The
   * text is what `toString()` writes, so a message read from bytes and not changed comes back as
   * the bytes it arrived as, line endings aside (below). A blank or absent MSH-18 and `UTF-8` are
   * written as UTF-8; a declared `ASCII` as 7-bit ASCII; `8859/1` one byte per character; and
   * `WINDOWS-1252` and the other ISO 8859 sets the parser decodes through their tables.
   *
   * A set the parser does not decode (`8859/9`, `8859/11`, the East Asian sets, an unrecognized
   * label) has no table here either. When the parser kept a message's bytes as a latin1 reading
   * (it raised `HL7_UNSUPPORTED_CHARSET` or `HL7_UNKNOWN_CHARSET`), a segment not edited since the read is
   * written back as the bytes it was read from, as long as MSH-18 still names the set it named then
   * (or `options.charset` names that same set). Every other segment, and a message from a string or
   * a builder that declares such a set, must be ASCII. `UNICODE UTF-16` and `UNICODE UTF-32` are
   * refused outright for anything but the segments read from bytes, since one byte per character
   * is not either of them.
   *
   * One limit holds for every message read from bytes: the reader reads line endings before it
   * frames segments, so a 0x0A byte comes back as 0x0D and a 0x0D 0x0A pair as 0x0D alone. In a
   * single-byte set those bytes are only ever line endings, and no character of an East Asian set
   * the parser keeps as bytes (ISO-2022, GB 18030, EUC, BIG-5) holds either one. In `UNICODE
   * UTF-16` and `UNICODE UTF-32` a character can hold either byte: the reader frames a segment on
   * it, and the bytes written back differ there from the bytes read.
   *
   * Throws {@link Hl7EncodeError} for a character the set cannot hold, never writing a substitute:
   * the euro sign in `8859/1`, a lone surrogate in UTF-8, a letter with an accent in a declared
   * `ASCII`, an edit that adds one to a byte reading. The error names the segment, field and set,
   * never the character. No MLLP framing is added.
   *
   * @param options - `charset` overrides MSH-18, as the same option of `parseHL7` does.
   * @returns the message bytes, typed `Uint8Array` so the signature names no Node.js type. Under
   *   Node.js the value is still a `Buffer`, but code that needs `Buffer` methods should wrap it
   *   with `Buffer.from` rather than rely on that.
   *
   * @example
   * ```ts
   * import { parseHL7 } from "@cosyte/hl7";
   * const msg = parseHL7(latin1Bytes); // MSH-18 = 8859/1
   * Buffer.from(msg.toBytes()).equals(latin1Bytes); // true: the same bytes, not UTF-8
   * ```
   */
  public toBytes(options?: ToBytesOptions): Uint8Array {
    return emitBytes(this, options, this.#asRead);
  }

  /**
   * Emit this message as a structured `SerializedMessage` JSON projection.
   * Invoked automatically by `JSON.stringify(msg)`.
   * Re-walks `rawSegments` on every call (no caching), so on a lazily
   * parsed message it builds every segment not read yet. Mirrors the
   * raw tree one-for-one, preserves `isNull`, always includes
   * `warnings: []`, and includes `profile: { name, lineage }` only when
   * `this.profile` is truthy. Pure: never warns, never throws.
   *
   * @example
   * ```ts
   * import { parseHL7 } from "@cosyte/hl7";
   * const msg = parseHL7(raw);
   * const snap = msg.toJSON();
   * console.log(snap.segments[0]?.name); // "MSH"
   * const json = JSON.stringify(msg);     // same content, auto-invokes toJSON
   * ```
   */
  public toJSON(): SerializedMessage {
    return emitJson(this);
  }

  /**
   * Emit this message as a human-readable multi-line string for logs and
   * debugging. Single opinionated format (no options):
   * header line with type / controlId / timestamp / segment count, then
   * one line per segment with labeled `[N]=value` fields. Composite
   * values render as their raw HL7 string: depth stops at field level.
   * Pure: never warns, never throws.
   *
   * **Field values render as their raw HL7 string representation.**
   * Embedded delimiters in user data appear as escape sequences: e.g.
   * a patient family name containing `|` renders as `Smith\F\Jones`
   * (NOT `Smith|Jones`). This preserves round-trip fidelity: copy-pasting
   * prettyPrint output into `parseHL7` yields a structurally equivalent
   * message. For un-escaped human display, parse the composite first via
   * typed accessors (e.g. `msg.patient?.familyName`): those return
   * already-decoded strings.
   *
   * @example
   * ```ts
   * import { parseHL7 } from "@cosyte/hl7";
   * const msg = parseHL7(raw);
   * const view = msg.prettyPrint(); // a debug view of patient data: never log it
   * // view, for a synthetic message:
   * // HL7 ADT^A01  controlId=MSG001  timestamp=2026-04-19T10:15:00Z  (5 segments)
   * // MSH  [3]=SENDAPP  [4]=SENDFAC  ...
   * // PID  [1]=1  [3]=MRN123  [5]=Doe^John
   * ```
   */
  public prettyPrint(): string {
    return emitPrettyPrint(this);
  }

  /**
   * Set the string value at a dot-path. Mutates the underlying tree and
   * returns `this` for chaining. Auto-creates missing repetitions,
   * components, and subcomponents WITHIN an existing field, but does NOT
   * auto-create segments: callers must `addSegment` first (throws
   * `Hl7UsageError` with an actionable message otherwise).
   *
   * The value is accepted verbatim: unescaped delimiter characters are NOT
   * rejected on input. Re-escaping is the serializer's concern.
   *
   * MSH-1 / MSH-2 follow the user-facing HL7 convention: `setField("MSH.3", ...)`
   * targets MSH-3 (sending application), matching `msg.get("MSH.3")`.
   *
   * Segment/Field wrapper caches are invalidated wholesale on success.
   * The frozen `warnings` array is never touched.
   *
   * @example
   * ```ts
   * msg.setField("PID.8", "F");           // patient sex is F
   * msg.setField("PID.5.1", "Jones");     // family name
   * msg.setField("PID.4[3].1", "MRN2");   // create the third repetition of PID-4
   * ```
   *
   * @deprecated Use {@link withField}, which returns a new message and leaves this one as it is.
   * This method changes the message in place and is removed in the next minor release.
   */
  public setField(path: string, value: string): this {
    this.replaceSegments(this.#fieldEdit(path, value));
    this.invalidateCaches();
    return this;
  }

  /**
   * A copy of this message with the string value at a dot-path set: the same edit as
   * {@link setField}, returned as a new message, so this one is never changed. Repetitions,
   * components and subcomponents missing WITHIN an existing field are created; a missing segment
   * is not, and throws {@link Hl7UsageError} with code `HL7_SEGMENT_NOT_FOUND` (add it first with
   * {@link withSegment}).
   *
   * The new message shares every segment the edit does not touch with this one; both are frozen.
   *
   * @throws {Hl7UsageError} When `path` is malformed or names a segment the message lacks.
   *
   * @example
   * ```ts
   * import { parseHL7 } from "@cosyte/hl7";
   * const msg = parseHL7(raw);
   * const next = msg.withField("PID.8", "F");
   * next.get("PID.8"); // "F"
   * msg.get("PID.8");  // unchanged
   * ```
   */
  public withField(path: string, value: string): this {
    return this.#derive(this.#fieldEdit(path, value));
  }

  /**
   * The segment list after setting `value` at `path`, leaving this message as it is.
   * @internal
   */
  #fieldEdit(path: string, value: string): readonly RawSegment[] {
    // parsePath throws Hl7UsageError on malformed path.
    const parsed = parsePath(path);

    // Find the target segment by type + 0-indexed occurrence. The WIRE name is
    // folded so a write targets the same segment a read found: without it,
    // `msg.segments("PID")` would resolve a wire `pid` while
    // `msg.setField("PID.5", ...)` reported it missing. `parsed.segmentType` is
    // already validated to /^[A-Z][A-Z0-9]{2}$/ by `parsePath`.
    const targetName = parsed.segmentType;
    // The segment is kept as the lookup read it, not read again from the
    // array: a hand-built array may answer differently on a second read.
    let seen = 0;
    let segIdx = -1;
    let seg: RawSegment | undefined;
    const entries = this.entries();
    // Stryker disable next-line EqualityOperator: one past the end reads undefined, which the loop skips
    for (let i = 0; i < entries.length; i++) {
      const s = entries[i];
      if (s === undefined) continue;
      if (canonicalSegmentName(s.name) === targetName) {
        if (seen === parsed.segmentIndex) {
          segIdx = i;
          // An edit builds its own segment first, and only that one.
          seg = resolveSegment(s);
          break;
        }
        seen++;
      }
    }
    if (seg === undefined) {
      throw new Hl7UsageError(
        HL7_USAGE_ERROR_CODES.HL7_SEGMENT_NOT_FOUND,
        `setField: segment "${parsed.segmentType}" (occurrence ${String(parsed.segmentIndex)}) not found. ` +
          `Add it first with addSegment("${parsed.segmentType}", [...]).`,
      );
    }

    // MSH offset: HL7 MSH-3 lives at fields[2], MSH-12 at fields[11]. Non-MSH
    // segments keep straight 1-indexed access (fields[0] = name placeholder).
    const rawFieldIndex = parsed.segmentType === "MSH" ? parsed.fieldIndex - 1 : parsed.fieldIndex;

    // Rebuild the affected path from leaf to root, keeping every Raw* shape
    // structurally immutable. The only bypass is replacing the segment list
    // on `this`: the tree is mutable through the mutation API.
    const mutSegments = toMutableArray(entries);

    const mutFields = toMutableArray(seg.fields);
    while (mutFields.length <= rawFieldIndex) {
      mutFields.push({ repetitions: [], isNull: false });
    }
    // A hole in an array a caller built by hand reads as empty, as `get` reads it.
    const field = mutFields[rawFieldIndex] ?? { repetitions: [], isNull: false };

    const mutReps = toMutableArray(field.repetitions);
    const repIdx = (parsed.repetitionIndex ?? 1) - 1;
    while (mutReps.length <= repIdx) {
      mutReps.push({ components: [] });
    }
    const rep = mutReps[repIdx] ?? { components: [] };

    const mutComps = toMutableArray(rep.components);
    const compIdx = (parsed.componentIndex ?? 1) - 1;
    while (mutComps.length <= compIdx) {
      mutComps.push({ subcomponents: [] });
    }
    const comp = mutComps[compIdx] ?? { subcomponents: [] };

    const mutSubs = toMutableArray(comp.subcomponents);
    const subIdx = (parsed.subcomponentIndex ?? 1) - 1;
    while (mutSubs.length <= subIdx) {
      mutSubs.push("");
    }
    mutSubs[subIdx] = value;

    const newComp: RawComponent = { subcomponents: mutSubs };
    mutComps[compIdx] = newComp;
    const newRep: RawRepetition = { components: mutComps };
    mutReps[repIdx] = newRep;
    const newField: RawField = { repetitions: mutReps, isNull: field.isNull };
    mutFields[rawFieldIndex] = newField;
    const newSeg: RawSegment = { name: seg.name, fields: mutFields };
    mutSegments[segIdx] = newSeg;

    return mutSegments;
  }

  /**
   * Set a **typed composite** at a field (or field-repetition) dot-path:
   * the conservative-emit mirror of the typed read accessors
   * (`asXpn`/`asCx`/...). The caller passes a structured value (an XPN name, a CX
   * identifier, a TS timestamp, ...) by its {@link CompositeKind}, and the setter
   * encodes it into a spec-clean field using the encode-safe path: any
   * delimiter embedded in a component value is **escaped, never injected**, so
   * a `familyName` of `"Smith^Jr"` re-parses to exactly that string rather than
   * forging a component boundary. No hand-assembly of `^`/`&`/`~`.
   *
   * The path must resolve to a **field** (`"PID.5"`) or a specific
   * **repetition** of a field (`"PID.11[1]"`). A component/subcomponent-level
   * path (`"PID.5.1"`) is rejected with `Hl7UsageError`: a composite occupies a
   * whole field, not a single component. Like {@link setField}, the target
   * segment must already exist (`addSegment` first); the repetition defaults to
   * the first (`[1]`) and other repetitions of the field are preserved.
   *
   * Never fabricates: an omitted optional composite field encodes to an
   * empty/absent component, never a defaulted value; an all-empty composite
   * clears the field. Segment/helper caches are invalidated on success; the
   * frozen `warnings` array is untouched.
   *
   * @example
   * ```ts
   * const msg = buildMessage({ type: "ADT^A01" }).addSegment("PID", [""]);
   * msg.setComposite("PID.5", "XPN", { familyName: "Smith", givenName: "Ann" });
   * msg.setComposite("PID.3", "CX", { idNumber: "MRN001", identifierTypeCode: "MR" });
   * msg.setComposite("PID.7", "TS", "19880705");
   * msg.get("PID.5.1"); // "Smith"
   * ```
   *
   * @deprecated Use {@link withComposite}, which returns a new message and leaves this one as it is.
   * This method changes the message in place and is removed in the next minor release.
   */
  public setComposite<K extends CompositeKind>(
    path: string,
    kind: K,
    value: CompositeValueByKind[K],
  ): this {
    this.replaceSegments(this.#compositeEdit(path, kind, value));
    this.invalidateCaches();
    return this;
  }

  /**
   * A copy of this message with a typed composite set at a field or field-repetition path: the
   * same edit as {@link setComposite}, returned as a new message, so this one is never changed.
   * Delimiters in a component value are escaped, never injected.
   *
   * @throws {Hl7UsageError} When `path` is malformed, names a component, or names a segment the
   * message lacks.
   *
   * @example
   * ```ts
   * import { buildMessage } from "@cosyte/hl7";
   * const msg = buildMessage({ type: "ADT^A01" })
   *   .withSegment("PID", [""])
   *   .withComposite("PID.5", "XPN", { familyName: "Smith", givenName: "Ann" });
   * msg.get("PID.5.1"); // "Smith"
   * ```
   */
  public withComposite<K extends CompositeKind>(
    path: string,
    kind: K,
    value: CompositeValueByKind[K],
  ): this {
    return this.#derive(this.#compositeEdit(path, kind, value));
  }

  /**
   * The segment list after setting a typed composite at `path`, leaving this message as it is.
   * @internal
   */
  #compositeEdit<K extends CompositeKind>(
    path: string,
    kind: K,
    value: CompositeValueByKind[K],
  ): readonly RawSegment[] {
    // parsePath throws Hl7UsageError on malformed path syntax.
    const parsed = parsePath(path);

    if (parsed.componentIndex !== undefined || parsed.subcomponentIndex !== undefined) {
      throw new Hl7UsageError(
        HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH,
        `setComposite: path "${path}" targets a component/subcomponent, but a typed ` +
          `composite occupies a whole field. Use a field path (e.g. "PID.5") or a ` +
          `field-repetition path (e.g. "PID.11[1]").`,
      );
    }

    // Locate the target segment by type + 0-indexed occurrence (same rule as
    // setField: the segment must already exist, and the wire name is folded so
    // a miscased segment is writable through the same path it is readable).
    const targetName = parsed.segmentType;
    // The segment is kept as the lookup read it, not read again from the
    // array: a hand-built array may answer differently on a second read.
    let seen = 0;
    let segIdx = -1;
    let seg: RawSegment | undefined;
    const entries = this.entries();
    // Stryker disable next-line EqualityOperator: one past the end reads undefined, which the loop skips
    for (let i = 0; i < entries.length; i++) {
      const s = entries[i];
      if (s === undefined) continue;
      if (canonicalSegmentName(s.name) === targetName) {
        if (seen === parsed.segmentIndex) {
          segIdx = i;
          // An edit builds its own segment first, and only that one.
          seg = resolveSegment(s);
          break;
        }
        seen++;
      }
    }
    if (seg === undefined) {
      throw new Hl7UsageError(
        HL7_USAGE_ERROR_CODES.HL7_SEGMENT_NOT_FOUND,
        `setComposite: segment "${parsed.segmentType}" (occurrence ${String(parsed.segmentIndex)}) not found. ` +
          `Add it first with addSegment("${parsed.segmentType}", [...]).`,
      );
    }

    // Encode the typed value into a spec-clean field. The single repetition it
    // produces (or none, for an all-empty composite) is placed at repIdx.
    const encoded = encodeComposite(kind, value);
    const encodedRep: RawRepetition = encoded.repetitions[0] ?? { components: [] };

    const rawFieldIndex = parsed.segmentType === "MSH" ? parsed.fieldIndex - 1 : parsed.fieldIndex;

    const mutSegments = toMutableArray(entries);

    const mutFields = toMutableArray(seg.fields);
    while (mutFields.length <= rawFieldIndex) {
      mutFields.push({ repetitions: [], isNull: false });
    }
    // A hole in an array a caller built by hand reads as empty, as `get` reads it.
    const field = mutFields[rawFieldIndex] ?? { repetitions: [], isNull: false };

    const mutReps = toMutableArray(field.repetitions);
    const repIdx = (parsed.repetitionIndex ?? 1) - 1;
    while (mutReps.length <= repIdx) {
      mutReps.push({ components: [] });
    }
    mutReps[repIdx] = encodedRep;

    const newField: RawField = { repetitions: mutReps, isNull: false };
    mutFields[rawFieldIndex] = newField;
    const newSeg: RawSegment = { name: seg.name, fields: mutFields };
    mutSegments[segIdx] = newSeg;

    return mutSegments;
  }

  /**
   * Append a new segment to the end of the message. `name` must match
   * `/^(?:[A-Z]{3}|Z[A-Z0-9]{2})$/u`: throws `Hl7UsageError` otherwise.
   *
   * `fields` is interpreted in HL7 1-indexed terms: `addSegment("NTE", [a, b, c])`
   * produces a segment whose `NTE-1 = a`, `NTE-2 = b`, `NTE-3 = c`. The
   * internal `RawSegment.fields[0]` name/separator placeholder is synthesized
   * by this method.
   *
   * Each entry may be a plain string (treated as a single-subcomponent
   * single-component single-repetition field) or a full `RawField` object
   * for advanced callers who need structured content.
   *
   * Invalidates caches on return; warnings untouched.
   *
   * @example
   * ```ts
   * msg.addSegment("NTE", ["", "note text"]);
   * msg.get("NTE.2"); // "note text"
   * ```
   *
   * @deprecated Use {@link withSegment}, which returns a new message and leaves this one as it is.
   * This method changes the message in place and is removed in the next minor release.
   */
  public addSegment(name: string, fields: readonly (string | RawField)[]): this {
    this.replaceSegments(this.#appendEdit(name, fields));
    this.invalidateCaches();
    return this;
  }

  /**
   * A copy of this message with a segment appended: the same edit as {@link addSegment},
   * returned as a new message, so this one is never changed. A `RawField` passed in is copied
   * before the copy is frozen, so the caller's object is left as it was.
   *
   * @throws {Hl7UsageError} When `name` is not a segment name.
   *
   * @example
   * ```ts
   * import { parseHL7 } from "@cosyte/hl7";
   * const next = parseHL7(raw).withSegment("NTE", ["", "note text"]);
   * next.get("NTE.2"); // "note text"
   * ```
   */
  public withSegment(name: string, fields: readonly (string | RawField)[]): this {
    return this.#derive(this.#appendEdit(name, fields));
  }

  /**
   * The segment list with a new segment appended, leaving this message as it is.
   * @internal
   */
  #appendEdit(name: string, fields: readonly (string | RawField)[]): readonly RawSegment[] {
    if (!SEGMENT_NAME_RE.test(name)) {
      throw new Hl7UsageError(
        HL7_USAGE_ERROR_CODES.HL7_INVALID_SEGMENT_NAME,
        `addSegment: invalid segment name "${name}". ` +
          `Expected 3 chars matching [A-Z][A-Z0-9]{2} (e.g. "PID", "PV1", "OBX", "ZPI").`,
      );
    }

    // fields[0] is the name-placeholder slot; user-supplied fields start at
    // position 1. An empty string becomes an empty field (no repetitions),
    // matching the natural HL7 "empty field between pipes" semantics.
    const rawFields: RawField[] = [{ repetitions: [], isNull: false }];
    for (const f of fields) {
      if (typeof f === "string") {
        if (f === "") {
          rawFields.push({ repetitions: [], isNull: false });
        } else {
          rawFields.push({
            repetitions: [{ components: [{ subcomponents: [f] }] }],
            isNull: false,
          });
        }
      } else {
        rawFields.push(copyField(f));
      }
    }

    const newSegment: RawSegment = { name, fields: rawFields };
    const mut = toMutableArray(this.entries());
    mut.push(newSegment);
    return mut;
  }

  /**
   * Remove segments by type + occurrence or by type + all. Call shapes:
   *
   * - `removeSegment("NTE")`: remove the FIRST NTE (occurrence 0).
   * - `removeSegment("OBX", 1)`: remove the SECOND OBX (0-indexed).
   * - `removeSegment("OBX", { all: true })`: remove ALL OBX segments.
   *
   * `MSH` is protected: `removeSegment("MSH")` throws `Hl7UsageError` (every
   * HL7 message must retain its MSH segment). Unknown segment types are a
   * no-op (idempotent; no throw). Segment name must match the same shape
   * regex: invalid shapes throw `Hl7UsageError` for symmetry with `addSegment`.
   *
   * Invalidates caches on return; warnings untouched.
   *
   * @example
   * ```ts
   * msg.removeSegment("NTE");                // remove first NTE
   * msg.removeSegment("OBX", 1);             // remove second OBX
   * msg.removeSegment("OBX", { all: true }); // remove all remaining OBX
   * ```
   *
   * @deprecated Use {@link withoutSegment}, which returns a new message and leaves this one as it is.
   * This method changes the message in place and is removed in the next minor release.
   */
  public removeSegment(
    segmentType: string,
    occurrenceOrOptions?: number | { readonly all?: boolean },
  ): this {
    this.replaceSegments(this.#removeEdit(segmentType, occurrenceOrOptions));
    this.invalidateCaches();
    return this;
  }

  /**
   * A copy of this message with segments removed by type and occurrence, or by type and all: the
   * same edit as {@link removeSegment}, returned as a new message, so this one is never changed.
   * An absent segment type or occurrence removes nothing.
   *
   * @throws {Hl7UsageError} When `segmentType` is not a segment name, or is `MSH`.
   *
   * @example
   * ```ts
   * import { parseHL7 } from "@cosyte/hl7";
   * const msg = parseHL7(raw);
   * const fewer = msg.withoutSegment("OBX", { all: true });
   * fewer.segments("OBX").length; // 0
   * msg.segments("OBX").length;   // unchanged
   * ```
   */
  public withoutSegment(
    segmentType: string,
    occurrenceOrOptions?: number | { readonly all?: boolean },
  ): this {
    return this.#derive(this.#removeEdit(segmentType, occurrenceOrOptions));
  }

  /**
   * The segment list with the named segments removed, leaving this message as it is.
   * @internal
   */
  #removeEdit(
    segmentType: string,
    occurrenceOrOptions: number | { readonly all?: boolean } | undefined,
  ): readonly RawSegment[] {
    if (!SEGMENT_NAME_RE.test(segmentType)) {
      throw new Hl7UsageError(
        HL7_USAGE_ERROR_CODES.HL7_INVALID_SEGMENT_NAME,
        `removeSegment: invalid segment name "${segmentType}". ` +
          `Expected 3 chars matching [A-Z][A-Z0-9]{2} (e.g. "PID", "PV1", "OBX", "ZPI").`,
      );
    }
    if (segmentType === "MSH") {
      throw new Hl7UsageError(
        HL7_USAGE_ERROR_CODES.HL7_MSH_NOT_REMOVABLE,
        `removeSegment: refusing to remove MSH (every HL7 message must have exactly one MSH segment).`,
      );
    }

    const all = typeof occurrenceOrOptions === "object" && occurrenceOrOptions.all === true;
    const targetOccurrence = typeof occurrenceOrOptions === "number" ? occurrenceOrOptions : 0;

    const mut = toMutableArray(this.entries());
    if (all) {
      // Canonical on the wire side only: `segmentType` is already validated to
      // /^[A-Z][A-Z0-9]{2}$/ above, so it is canonical by construction. This
      // is what lets `removeSegment("OBX")` remove a segment the sender spelled
      // `obx`, matching what `segments("OBX")` reports as present.
      return mut.filter((s) => canonicalSegmentName(s.name) !== segmentType);
    }
    let seen = 0;
    let removeAt = -1;
    for (let i = 0; i < mut.length; i++) {
      const s = mut[i];
      if (s === undefined) continue;
      if (canonicalSegmentName(s.name) === segmentType) {
        if (seen === targetOccurrence) {
          removeAt = i;
          break;
        }
        seen++;
      }
    }
    // An unknown segment type or an occurrence out of range removes nothing.
    if (removeAt === -1) return this.entries();
    mut.splice(removeAt, 1);
    return mut;
  }

  /**
   * A new message holding `next` and everything else this one holds: the encoding characters,
   * version, warnings, profile and date formats. A segment read as bytes and not edited still
   * writes back as those bytes.
   * @internal
   */
  #derive(next: readonly RawSegment[]): this {
    const lazy = next.some((s) => s instanceof PendingSegment && !s.built);
    // The constructor, not the class name: a class that names itself inside its own body is
    // emitted by the bundler under a renamed inner binding, which changes `Hl7Message.name`.
    const Message = this.constructor as typeof Hl7Message;
    const copy = new Message({
      segments: next,
      encodingCharacters: this.encodingCharacters,
      version: this.version,
      warnings: this.warnings,
      ...(this.profile !== undefined ? { profile: this.profile } : {}),
      dateFormats: this.dateFormats,
      ...(lazy ? { lazy } : {}),
      ...(this._customSegments !== undefined ? { customSegments: this._customSegments } : {}),
      ...(this._segmentOverrides !== undefined ? { segmentOverrides: this._segmentOverrides } : {}),
    });
    copy.#asRead = this.#asRead;
    return copy as this;
  }

  /**
   * Set the segment list, after an edit and when a lazy parse hands over its list. A list that
   * still holds a segment not built yet keeps `rawSegments` an own enumerable property that builds
   * them all on its first read; any other list is its plain value, as it always was. Only a list
   * that came from a lazy parse is read here: any other is set as it is, unread, as before.
   * @internal
   */
  private replaceSegments(next: readonly RawSegment[]): void {
    if (this.#lazy === undefined) {
      // The one bypass of `readonly`: the deprecated in-place edits replace the list.
      (this as { rawSegments: readonly RawSegment[] }).rawSegments = freezeSegments(next);
      return;
    }
    let pending = false;
    let unbuilt = false;
    for (const s of next) {
      if (s instanceof PendingSegment) {
        pending = true;
        if (!s.built) {
          unbuilt = true;
          break;
        }
      }
    }
    if (unbuilt) {
      this.#lazy = next;
      Object.defineProperty(this, "rawSegments", LAZY_RAW_SEGMENTS);
    } else {
      this.#lazy = undefined;
      Object.defineProperty(
        this,
        "rawSegments",
        ownValue(freezeSegments(pending ? next.map(resolveSegment) : next)),
      );
    }
  }

  /**
   * Drop every wrapper AND helper cache wholesale. Called by
   * every mutation method so subsequent `segments(type)` /
   * `allSegments()` / `meta` / `patient` / `visit` reads rebuild from the
   * mutated `rawSegments` tree.
   * @internal
   */
  private invalidateCaches(): void {
    this._segmentsByType = undefined;
    this._allSegments = undefined;
    this._meta = undefined;
    this._structure = undefined;
    this._patient = undefined;
    this._visit = undefined;
  }
}

/**
 * A warning frozen with its position, so a warning read off a message cannot be changed.
 * @internal
 */
function freezeWarning(warning: Hl7ParseWarning): Hl7ParseWarning {
  Object.freeze(warning.position);
  return Object.freeze(warning);
}
