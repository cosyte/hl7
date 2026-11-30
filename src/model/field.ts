/**
 * `Field`: wrapper over a `RawField` exposing HL7 null/empty discrimination
 * (`isNull`), the raw repetitions tree, and a convenience `value` getter that
 * reads the first subcomponent of the first component of the first
 * repetition. Constructed internally by `Segment.field(n)`; user code never
 * calls `new Field(...)` directly.
 *
 * Typed composite coercions (`asXpn`, `asXad`, `asCx`, `asCwe`, `asCe`,
 * `asXtn`, `asPl`, `asTs`, `asNm`, `asHd`, `asXcn`, `asEi`, `asEip`, `asCne`,
 * `asDr`, `asMo`, `asCp`, `asCq`, `asVid`, `asMsg`, `asPt`, `asFc`) delegate
 * to the corresponding
 * composite parsers from `./types/*`. Coercions are lazy and NOT memoized
 * in v1: each call re-parses the first repetition. Empty fields
 * return empty typed objects (`{}` for optional-field composites,
 * `{ raw: "", date: undefined }` / `{ raw: "", value: undefined }` for
 * the TS/NM scalar composites).
 */

import { DEFAULT_ENCODING_CHARACTERS } from "../parser/delimiters.js";
import { emitField } from "../serialize/emit-field.js";
import { denseRepetitions } from "./dense-raw.js";
import { renderText, type RenderedText, type RenderTextOptions } from "../text/render.js";
import {
  type EncodingCharacters,
  type Hl7Position,
  type RawField,
  type RawRepetition,
} from "../parser/types.js";
import { parseCe, type CE } from "./types/ce.js";
import { parseCne, type CNE } from "./types/cne.js";
import { parseCp, type CP } from "./types/cp.js";
import { parseCq, type CQ } from "./types/cq.js";
import { parseCwe, type CWE } from "./types/cwe.js";
import { parseCx, type CX } from "./types/cx.js";
import { parseDr, type DR } from "./types/dr.js";
import { parseEi, type EI } from "./types/ei.js";
import { parseEip, type EIP } from "./types/eip.js";
import { parseFc, type FC } from "./types/fc.js";
import { parseHd, type HD } from "./types/hd.js";
import { parseMo, type MO } from "./types/mo.js";
import { parseMsg, type MSG } from "./types/msg.js";
import { parseNm, type NM } from "./types/nm.js";
import { parsePl, type PL } from "./types/pl.js";
import { parsePt, type PT } from "./types/pt.js";
import { parseVid, type VID } from "./types/vid.js";
import { parseSn, type SN } from "./types/sn.js";
import { parseTs, type TS } from "./types/ts.js";
import { parseXad, type XAD } from "./types/xad.js";
import { parseXcn, type XCN } from "./types/xcn.js";
import { parseXpn, type XPN } from "./types/xpn.js";
import { parseXtn, type XTN } from "./types/xtn.js";

/** Default position used by the shared empty-Field sentinel. @internal */
const DEFAULT_POSITION: Hl7Position = { segmentIndex: 0 };

/**
 * Shared frozen empty list for a Field built without declared date formats:
 * a hand-built Field, and the `Field.empty()` sentinel, which carries no
 * content to parse in the first place. @internal
 */
const NO_DATE_FORMATS: readonly string[] = Object.freeze([]);

/**
 * Wrapper over a `RawField` exposing HL7 null/empty discrimination
 * (`isNull`), the repetitions tree, and a decoded `value` getter.
 * `seg.field(3) === seg.field(3)`: Field instances are referentially stable
 * per segment position.
 *
 * @example
 * ```ts
 * import { parseHL7 } from "@cosyte/hl7";
 * const msg = parseHL7(raw);
 * const pid5 = msg.segments("PID")[0]?.field(5);
 * const name = pid5?.value;              // "Smith", synthetic: decoded at parse
 * console.log(pid5?.isNull);             // false: HL7 explicit null is "", absent is not
 * console.log(pid5?.repetitions.length); // 1
 * ```
 */
export class Field {
  /** HL7 null indicator: `true` iff the underlying field was the two-char literal `""`. */
  public readonly isNull: boolean;

  /**
   * The underlying `RawField.repetitions`, with a hole or `null` that a field
   * built by hand carries at any depth read as empty. No copy unless it has one.
   */
  public readonly repetitions: readonly RawRepetition[];

  /** The 5 encoding characters for this message. Exposed for composite parsers. @internal */
  public readonly enc: EncodingCharacters;

  /** Position of this field in the parent message: used for position-aware error messages. @internal */
  public readonly position: Hl7Position;

  /** The full `RawField` this wrapper wraps. Exposed for composite parsers. @internal */
  public readonly raw: RawField;

  /**
   * The date formats the caller declared for this message
   * (`Hl7ParseOptions.dateFormats` ++ the applied profile's, deduplicated
   * first-occurrence-wins), threaded down from `Hl7Message.dateFormats` so a
   * typed `TS` coercion can honor them. Empty when neither route declared
   * any, which is the strict-only parse. Read by `asTs()` and by the two
   * helper sites that parse a datetime subcomponent directly.
   * @internal
   */
  public readonly dateFormats: readonly string[];

  /**
   * Construct a new `Field`. Called internally by `Segment.field(n)`; user
   * code should obtain `Field` instances via `msg.segments(type)[i].field(n)`.
   * @internal
   */
  public constructor(
    raw: RawField,
    enc: EncodingCharacters,
    position: Hl7Position,
    dateFormats?: readonly string[],
  ) {
    this.raw = raw;
    this.isNull = raw.isNull;
    this.repetitions = denseRepetitions(raw.repetitions);
    this.enc = enc;
    this.position = position;
    this.dateFormats = dateFormats ?? NO_DATE_FORMATS;
  }

  /**
   * First-repetition, first-component, first-subcomponent value as a decoded
   * string: unescaped ONCE by the tokenizer on parse, returned verbatim here
   * (never re-unescaped). Returns `""` when the field is
   * empty or HL7 null. Equivalent to `msg.get('SEG.N')` for a top-level access.
   *
   * @example
   * ```ts
   * const pid5 = msg.segments("PID")[0]?.field(5);
   * // wire "Smith\F\Jr": the parse decoded the field separator escape:
   * const name = pid5?.value; // "Smith|Jr", synthetic
   * ```
   */
  public get value(): string {
    const rep = this.repetitions[0];
    if (rep === undefined) return "";
    const comp = rep.components[0];
    if (comp === undefined) return "";
    const sub = comp.subcomponents[0];
    if (sub === undefined) return "";
    // The tokenizer already unescaped every subcomponent on parse,
    // so the stored value is decoded: return it directly. Re-unescaping here
    // would double-decode a value whose own bytes look like an escape (a wire
    // `\E\F\E\` decodes to `\F\`, which a second pass would wrongly turn into
    // `|`). Emit fidelity is handled separately by the raw overlay.
    return sub;
  }

  /**
   * The field's **canonical wire text**: the full field re-serialized with
   * the active delimiters and re-escaped content (repetitions, components,
   * and subcomponents included). Contrast with {@link value}, which
   * returns only the first subcomponent of the first component of the first
   * repetition (decoded once at parse: never re-unescaped).
   *
   * Use this when a field must be compared or echoed as a whole: e.g.
   * correlating an ACK's MSA-2 against the inbound MSH-10, where a
   * vendor-quirk control id containing an unescaped delimiter (`ID^X`) must
   * not be truncated to its first component.
   *
   * **Byte-verbatim for parsed content.** The parse pipeline stores
   * *decoded* content, but also records the original wire bytes of any escape
   * whose decode is not byte-faithful (`RawComponent.rawSubcomponents`), so
   * re-serialization preserves the sender's exact escape bytes: hex escapes
   * stay hex (`A\X41\B`, casing intact), and recognize-and-preserve sequences
   * (`\H\`, `\N\`, formatting/charset/vendor escapes) re-emit **verbatim**
   * rather than as escaped literal text. Delimiter/newline escapes and plain
   * content round-trip byte-exact via the re-escape path. The only remaining
   * canonicalization is structural: trailing insignificant empties are
   * stripped, and a field built by hand (not parsed) re-escapes its
   * decoded value since it has no overlay.
   *
   * **MSH-1/MSH-2 caveat.** Like {@link value}, calling this on MSH-1 or
   * MSH-2 (the delimiter-definition fields) re-escapes the encoding
   * characters themselves and produces garbage: those two fields are only
   * meaningful through `Hl7Message.encodingCharacters`.
   *
   * @example
   * ```ts
   * import { parseHL7 } from "@cosyte/hl7";
   * const msg = parseHL7("MSH|^~\\&|A|B|C|D|20260101||ADT^A01|ID^X|P|2.5\r");
   * msg.segments("MSH")[0]?.field(10).value; // "ID"   (first component only)
   * msg.segments("MSH")[0]?.field(10).text;  // "ID^X" (verbatim wire text)
   * ```
   */
  public get text(): string {
    return emitField(this.raw, this.enc);
  }

  /**
   * Render this field's formatted text (HL7 v2 section 2.7 highlight + formatting
   * escapes) into a normalized {@link RenderedText} display model: plain text
   * plus highlight-aware runs. A **read projection** over the field's
   * byte-verbatim wire {@link text}: it never mutates the raw value, and it
   * never fabricates (an unrenderable escape is preserved + flagged). Use this
   * to surface a clinical narrative (an NTE / OBX-5 note) to a human without
   * the raw `\.br\` / `\H\` sentinels.
   *
   * @param opts - see {@link RenderTextOptions} (e.g. a custom line-break string).
   * @returns the normalized display model.
   *
   * @example
   * ```ts
   * const note = msg.segments("OBX")[0]?.field(5);
   * note?.render().text; // "Specimen received.\nGross exam normal."
   * ```
   */
  public render(opts?: RenderTextOptions): RenderedText {
    return renderText(this.text, this.enc, opts);
  }

  /**
   * Return a synthetic empty `Field` sentinel: used by `Segment.field(n)` to
   * honor its "never throws on missing" contract. The returned Field
   * has `isNull === false`, `repetitions === []`, and `value === ""`.
   * Referentially stable across calls (same instance returned each time).
   *
   * The `enc` argument is accepted for API symmetry but ignored: the
   * synthetic field carries no content, so unescape would be a no-op
   * regardless of the active encoding characters. For the same reason the
   * sentinel carries no declared `dateFormats`: there is no value to match one
   * against, and `asTs()` on it is the empty invalid `TS` either way.
   *
   * @example
   * ```ts
   * const empty = Field.empty(msg.encodingCharacters);
   * console.log(empty.value); // ""
   * ```
   * @internal
   */
  public static empty(_enc: EncodingCharacters): Field {
    return EMPTY_FIELD;
  }

  /**
   * Coerce this field's first repetition to a typed `XPN` (Extended Person
   * Name). Absent components are OMITTED from the result
   * (`exactOptionalPropertyTypes`). Not memoized: each call re-parses.
   *
   * @example
   * ```ts
   * const pid5 = msg.segments("PID")[0]?.field(5);
   * const name = pid5?.asXpn();
   * const family = name?.familyName; // "Smith", synthetic
   * const given = name?.givenName;   // "Jane", synthetic
   * ```
   */
  public asXpn(): XPN {
    return parseXpn(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `XAD` (Extended Address).
   *
   * @example
   * ```ts
   * const addr = msg.segments("PID")[0]?.field(11)?.asXad();
   * const street = addr?.street; // "123 Main St", synthetic
   * const city = addr?.city;     // "Boston", synthetic
   * ```
   */
  public asXad(): XAD {
    return parseXad(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `CX` (Extended Composite
   * ID). `assigningAuthority` is a nested `HD`.
   *
   * @example
   * ```ts
   * const mrn = msg.segments("PID")[0]?.field(3)?.asCx();
   * const id = mrn?.idNumber; // "MRN12345", synthetic
   * mrn?.assigningAuthority?.namespaceId; // "HOSP"
   * ```
   */
  public asCx(): CX {
    return parseCx(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `CWE` (Coded With
   * Exceptions).
   *
   * @example
   * ```ts
   * const code = msg.segments("OBX")[0]?.field(3)?.asCwe();
   * code?.identifier; // "GLU"
   * code?.text;       // "Glucose"
   * ```
   */
  public asCwe(): CWE {
    return parseCwe(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `CE` (Coded Element).
   *
   * @example
   * ```ts
   * const code = msg.segments("OBX")[0]?.field(3)?.asCe();
   * code?.identifier; // "GLU"
   * code?.text;       // "Glucose"
   * ```
   */
  public asCe(): CE {
    return parseCe(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `XTN` (Extended
   * Telecommunication Number).
   *
   * @example
   * ```ts
   * const phone = msg.segments("PID")[0]?.field(13)?.asXtn();
   * const number = phone?.telephoneNumber; // "555-0134", synthetic
   * ```
   */
  public asXtn(): XTN {
    return parseXtn(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `PL` (Person Location).
   * `facility` is a nested `HD`.
   *
   * @example
   * ```ts
   * const loc = msg.segments("PV1")[0]?.field(3)?.asPl();
   * console.log(loc?.pointOfCare, loc?.room, loc?.facility?.namespaceId);
   * ```
   */
  public asPl(): PL {
    return parsePl(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `TS` (Time Stamp): the
   * fidelity `DtmParts` (raw + parts + precision + timezone). `valid` is
   * `false` on unparseable input (no throw). Build an absolute instant only on
   * explicit request via `dtmToDate(ts)`.
   *
   * The canonical HL7 shape is tried first. A value that is not canonical is
   * then matched against the `dateFormats` the caller declared for this
   * message, and a match reports which format won on `matchedFormat`. Nothing
   * beyond those declared formats is tried, so a vendor date the caller has
   * not described stays `valid: false` rather than becoming a plausible wrong
   * date.
   *
   * @example
   * ```ts
   * const ts = msg.segments("MSH")[0]?.field(7)?.asTs();
   * console.log(ts?.precision, ts?.hasTimezone);
   *
   * // parseHL7(raw, { dateFormats: ["MM/DD/YYYY"] }) on a PID-7 of "07/05/1988":
   * const dob = msg.segments("PID")[0]?.field(7)?.asTs();
   * dob?.month; // 7, synthetic
   * dob?.matchedFormat; // "MM/DD/YYYY"
   * ```
   */
  public asTs(): TS {
    return parseTs(this.repetitions[0] ?? EMPTY_REP, this.enc, this.dateFormats);
  }

  /**
   * Coerce this field's first repetition to a typed `NM` (Numeric).
   * `{ raw, value }`: `value` is `undefined` on non-numeric input.
   *
   * @example
   * ```ts
   * const nm = msg.segments("OBX")[0]?.field(5)?.asNm();
   * const value = nm?.value; // 7.5, synthetic
   * ```
   */
  public asNm(): NM {
    return parseNm(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `SN` (Structured Numeric),
   * or `undefined` when the field carries no usable structured-numeric content.
   * Use for an OBX-5 whose OBX-2 value type is `SN` (a comparator like `>90`,
   * a range like `100-200`, or a ratio like `1:128`). `num1`/`num2` are
   * `number | undefined` (never `NaN`); the comparator is surfaced only when
   * SN.1 is a recognized operator.
   *
   * @example
   * ```ts
   * const sn = msg.segments("OBX")[0]?.field(5)?.asSn();
   * console.log(sn?.comparator, sn?.num1); // ">" 90
   * ```
   */
  public asSn(): SN | undefined {
    return parseSn(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `HD` (Hierarchic
   * Designator).
   *
   * @example
   * ```ts
   * const sending = msg.segments("MSH")[0]?.field(3)?.asHd();
   * console.log(sending?.namespaceId);
   * ```
   */
  public asHd(): HD {
    return parseHd(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `XCN` (Extended Composite
   * ID Number and Name for Persons). `assigningAuthority` is a nested `HD`.
   * Common on OBR-16 (ordering provider), PV1-7 (attending doctor), PV1-8
   * (referring doctor). An empty field gives `{}` (never throws).
   *
   * @example
   * ```ts
   * const orderedBy = msg.segments("OBR")[0]?.field(16)?.asXcn();
   * const id = orderedBy?.idNumber;         // "1234567890", synthetic
   * const family = orderedBy?.familyName;   // "Smith", synthetic
   * orderedBy?.identifierTypeCode;          // "NPI"
   * ```
   */
  public asXcn(): XCN {
    return parseXcn(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `EI` (Entity Identifier).
   * Common on MSH-21 (message profile), OBR-2 and OBR-3, ORC-2 and ORC-3
   * (placer and filler order numbers). Empty field gives `{}` (never throws).
   *
   * @example
   * ```ts
   * const placer = msg.segments("OBR")[0]?.field(2)?.asEi();
   * const id = placer?.entityIdentifier; // "ORD-001", synthetic
   * console.log(placer?.namespaceId); // "CLINIC"
   * ```
   */
  public asEi(): EI {
    return parseEi(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `EIP` (Entity Identifier
   * Pair): a placer and a filler `EI`, each read from its subcomponents.
   *
   * @example
   * ```ts
   * const parent = msg.segments("OBR")[0]?.field(29)?.asEip();
   * const filler = parent?.fillerAssignedIdentifier?.entityIdentifier; // "FL-2002", synthetic
   * ```
   */
  public asEip(): EIP {
    return parseEip(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `CNE` (Coded with No
   * Exceptions): the 22 CWE components under the same names.
   *
   * @example
   * ```ts
   * const code = msg.segments("OBX")[0]?.field(3)?.asCne();
   * code?.identifier;         // "Y"
   * code?.nameOfCodingSystem; // "HL70136"
   * ```
   */
  public asCne(): CNE {
    return parseCne(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `DR` (Date/Time Range).
   * Each endpoint is the raw datetime text.
   *
   * @example
   * ```ts
   * // A site-defined segment carrying a coverage window in its first field:
   * const range = msg.segments("ZCV")[0]?.field(1)?.asDr();
   * console.log(range?.rangeStartDateTime, range?.rangeEndDateTime);
   * ```
   */
  public asDr(): DR {
    return parseDr(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `MO` (Money). The amount
   * stays the text the sender wrote, never a `number`.
   *
   * @example
   * ```ts
   * // A site-defined segment carrying an amount in its first field:
   * const amount = msg.segments("ZBL")[0]?.field(1)?.asMo();
   * console.log(amount?.quantity, amount?.denomination);
   * ```
   */
  public asMo(): MO {
    return parseMo(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `CP` (Composite Price):
   * `price` is a nested `MO`, `rangeUnits` a nested coded element.
   *
   * @example
   * ```ts
   * const amount = msg.segments("FT1")[0]?.field(11)?.asCp();
   * console.log(amount?.price?.quantity, amount?.price?.denomination);
   * ```
   */
  public asCp(): CP {
    return parseCp(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `CQ` (Composite Quantity
   * with Units): `units` is a nested coded element.
   *
   * @example
   * ```ts
   * const quantity = msg.segments("TQ1")[0]?.field(2)?.asCq();
   * quantity?.quantity;          // "2"
   * quantity?.units?.identifier; // "TAB"
   * ```
   */
  public asCq(): CQ {
    return parseCq(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `VID` (Version
   * Identifier).
   *
   * @example
   * ```ts
   * const version = msg.segments("MSH")[0]?.field(12)?.asVid();
   * console.log(version?.versionId);
   * ```
   */
  public asVid(): VID {
    return parseVid(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `MSG` (Message Type).
   *
   * @example
   * ```ts
   * const type = msg.segments("MSH")[0]?.field(9)?.asMsg();
   * console.log(type?.messageCode, type?.triggerEvent, type?.messageStructure);
   * ```
   */
  public asMsg(): MSG {
    return parseMsg(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `PT` (Processing Type).
   *
   * @example
   * ```ts
   * const processing = msg.segments("MSH")[0]?.field(11)?.asPt();
   * console.log(processing?.processingId, processing?.processingMode);
   * ```
   */
  public asPt(): PT {
    return parsePt(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }

  /**
   * Coerce this field's first repetition to a typed `FC` (Financial Class):
   * `financialClassCode` is a nested coded element.
   *
   * @example
   * ```ts
   * const financialClass = msg.segments("PV1")[0]?.field(20)?.asFc();
   * financialClass?.financialClassCode?.identifier; // "SP"
   * ```
   */
  public asFc(): FC {
    return parseFc(this.repetitions[0] ?? EMPTY_REP, this.enc);
  }
}

const EMPTY_RAW_FIELD: RawField = Object.freeze({
  repetitions: Object.freeze([]),
  isNull: false,
});

const EMPTY_FIELD = new Field(EMPTY_RAW_FIELD, DEFAULT_ENCODING_CHARACTERS, DEFAULT_POSITION);

/**
 * Synthetic empty repetition: feeds composite parsers for empty fields so
 * they return `{}` / empty typed objects instead of throwing. Shared across
 * every `.asXxx()` coercion. Frozen so no parser can mutate the sentinel.
 * @internal
 */
const EMPTY_REP: RawRepetition = Object.freeze({
  components: Object.freeze([]),
});
