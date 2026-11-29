/**
 * Public entry point for the `@cosyte/hl7` package: `parseHL7`,
 * `defineHl7Profile`, the helpers and the types.
 */

/**
 * Library version string, kept equal to `package.json#version` by each
 * release.
 *
 * @example
 * ```ts
 * import { VERSION } from "@cosyte/hl7";
 * console.log(VERSION);
 * ```
 */
export const VERSION: string = "0.1.17";

export { parseHL7 } from "./parser/index.js";
export { Hl7Message } from "./model/message.js";
export {
  HL7_FATAL_CODES,
  FATAL_CODES,
  HL7_PROFILE_DEFINITION_ERROR_CODES,
  HL7_USAGE_ERROR_CODES,
  Hl7ParseError,
  Hl7UsageError,
  Hl7ProfileDefinitionError,
  ProfileDefinitionError,
} from "./parser/errors.js";
export type {
  FatalCode,
  Hl7FatalCode,
  Hl7UsageErrorCode,
  Hl7ProfileDefinitionErrorCode,
  ProfileDefinitionErrorCode,
} from "./parser/errors.js";
export {
  HL7_WARNING_CODES,
  WARNING_CODES,
  mllpFramingStripped,
  fieldWhitespaceTrimmed,
  unknownEscapeSequence,
  unterminatedEscapeSequence,
  timestampFallbackFormat,
  segmentCase,
  unknownSegment,
  encodingMismatch,
  missingExpectedGroup,
  missingRequiredSegment,
  unknownCharset,
  unsupportedCharset,
} from "./parser/warnings.js";
export type { Hl7WarningCode, WarningCode, Hl7ParseWarning } from "./parser/warnings.js";

// The frozen HL7 Table-0211 charset registry, so advanced
// consumers can inspect how an MSH-18 code is treated (decoded vs preserved).
export { resolveCharset, canonicalCharset } from "./parser/charset.js";
export type { CharsetResolution, CharsetTreatment } from "./parser/charset.js";
export { DEFAULT_ENCODING_CHARACTERS } from "./parser/delimiters.js";
export type {
  Hl7Position,
  Hl7ParseOptions,
  ParseOptions,
  OnWarningCallback,
  Profile,
  EncodingCharacters,
  RawSegment,
  RawField,
  RawRepetition,
  RawComponent,
} from "./parser/types.js";
export {
  HL7_AMBIGUOUS_DATE_ORDER,
  AMBIGUOUS_DATE_ORDER,
  BUILTIN_DATE_FALLBACKS,
  parseDtm,
  formatDtm,
  dtmToDate,
} from "./parser/dates.js";
export type {
  DtmAmbiguity,
  DtmAmbiguityCandidate,
  DtmParts,
  DtmPrecision,
  DtmToDateOptions,
} from "./parser/dates.js";

// The shared `@cosyte` datetime conversion surface: the same three names, with
// the same semantics, in every parser in the suite. A read layer over
// `DtmParts`: `formatDtm` remains the byte-exact round trip and is unchanged.
// Because the names are identical across packages, a file consuming two of
// them aliases its imports (`import { toISO as hl7ToISO } from "@cosyte/hl7"`).
// `ToDateOptions` is the suite-wide spelling of the options type; it is an
// alias of the pre-existing `DtmToDateOptions`, which is unchanged and still
// exported above.
export { toObject, toISO, toDate } from "./parser/date-conversion.js";
export type { DateParts, ToDateOptions } from "./parser/date-conversion.js";
export { unescape, reescape } from "./parser/escapes.js";

// Formatted-text rendering + first-class text codec. `renderText`
// turns §2.7 escape/formatting-bearing content into a normalized display model
// (never fabricating: unrenderable escapes are preserved + flagged); the
// `decodeText`/`encodeText` codec is the ergonomic decode + encode-safe (no
// delimiter injection) pair. All three are also bundled under the `text`
// namespace object. This is a read/encode LAYER: raw parse output is unchanged.
export { renderText } from "./text/render.js";
export type { RenderedText, TextRun, RenderTextOptions } from "./text/render.js";
export { decodeText, encodeText } from "./text/codec.js";
/**
 * The text codec as one namespace object: `text.decode`, `text.encode` and `text.render` are
 * `decodeText`, `encodeText` and `renderText` under shorter names.
 *
 * @example
 * ```ts
 * import { text } from "@cosyte/hl7";
 *
 * text.decode("Line one\\.br\\Line two"); // "Line one\nLine two"
 * ```
 */
export * as text from "./text/index.js";

// The structural model: the read path's foundation.
export { Segment } from "./model/segment.js";
export { Field } from "./model/field.js";
export { parsePath, resolvePath } from "./model/dot-path.js";
export type { DotPath } from "./model/dot-path.js";

// Typed composites: named exports for the composites (XPN, XAD, CX, CWE,
// CE, XTN, PL, TS, NM, HD) alongside their parser functions. These are ALSO
// re-exported under the `HL7` namespace below, so
// `import { HL7 } from "@cosyte/hl7"; type T = HL7.XPN` resolves to the same
// interface as the named `XPN` import.
export type { XPN } from "./model/types/xpn.js";
export { parseXpn } from "./model/types/xpn.js";
export type { XAD } from "./model/types/xad.js";
export { parseXad } from "./model/types/xad.js";
export type { CX } from "./model/types/cx.js";
export { parseCx } from "./model/types/cx.js";
export type { CWE } from "./model/types/cwe.js";
export { parseCwe } from "./model/types/cwe.js";
export type { CE } from "./model/types/ce.js";
export { parseCe } from "./model/types/ce.js";
export type { XTN } from "./model/types/xtn.js";
export { parseXtn } from "./model/types/xtn.js";
export type { PL } from "./model/types/pl.js";
export { parsePl } from "./model/types/pl.js";
export type { TS } from "./model/types/ts.js";
export { parseTs } from "./model/types/ts.js";
export type { NM } from "./model/types/nm.js";
export { parseNm } from "./model/types/nm.js";
export type { SN } from "./model/types/sn.js";
export { parseSn } from "./model/types/sn.js";
export type { HD } from "./model/types/hd.js";
export { parseHd } from "./model/types/hd.js";

// The XCN composite. Used by helpers for `visit.attendingDoctor` /
// `visit.referringDoctor` (PV1-7/8) and `order.orderedBy` (OBR-16). Structurally XPN + ID prefix + nested HD.
export type { XCN } from "./model/types/xcn.js";
export { parseXcn } from "./model/types/xcn.js";

// The common data types read by name: the entity identifier and its pair, the
// no-exceptions coded element, ranges, money, prices, quantities and the
// message-header composites. Each is also a type in the `HL7` namespace.
export type { EI } from "./model/types/ei.js";
export { parseEi } from "./model/types/ei.js";
export type { EIP } from "./model/types/eip.js";
export { parseEip } from "./model/types/eip.js";
export type { CNE } from "./model/types/cne.js";
export { parseCne } from "./model/types/cne.js";
export type { DR } from "./model/types/dr.js";
export { parseDr } from "./model/types/dr.js";
export type { MO } from "./model/types/mo.js";
export { parseMo } from "./model/types/mo.js";
export type { CP } from "./model/types/cp.js";
export { parseCp } from "./model/types/cp.js";
export type { CQ } from "./model/types/cq.js";
export { parseCq } from "./model/types/cq.js";
export type { VID } from "./model/types/vid.js";
export { parseVid } from "./model/types/vid.js";
export type { MSG } from "./model/types/msg.js";
export { parseMsg } from "./model/types/msg.js";
export type { PT } from "./model/types/pt.js";
export { parsePt } from "./model/types/pt.js";
export type { FC } from "./model/types/fc.js";
export { parseFc } from "./model/types/fc.js";

// The HL7 namespace re-export: `HL7.XPN`, `HL7.XAD`, ..., `HL7.XCN`.
/**
 * The composite data type interfaces as one type-only namespace (`HL7.XPN`, `HL7.CX`, `HL7.TS`
 * and the rest), for code that prefers `HL7.XPN` to a named `XPN` import. It holds types only:
 * the parsers (`parseXpn` and the rest) are named exports of the package.
 *
 * @example
 * ```ts
 * import type { HL7 } from "@cosyte/hl7";
 *
 * const name: HL7.XPN = { familyName: "Doe", givenName: "Jane" };
 * ```
 */
export * as HL7 from "./model/types/namespace.js";

// Named helpers: type-only exports. Runtime behavior lives on
// `Hl7Message` instance getters (`.meta`, `.patient`, `.visit`) and
// collection methods (`.observations()`, `.orders()`, `.nextOfKin()`,
// `.allergies()`, `.diagnoses()`, `.insurance()`).
export type {
  Allergy,
  AllergySource,
  AllergyUniqueIdentifier,
  Appointment,
  AppointmentResource,
  Charge,
  ClinicalDocument,
  Diagnosis,
  Immunization,
  ImmunizationAdministrationStatus,
  ImmunizationRecordOrigin,
  ImmunizationStatusBasis,
  ImmunizationStatusClass,
  ImmunizationStatusCodeSet,
  ImmunizationStatusMap,
  ImmunizationStatusTable,
  Insurance,
  Medication,
  MedicationAmount,
  MedicationComponent,
  MedicationContext,
  MedicationRoute,
  MedicationStrength,
  Meta,
  NextOfKin,
  Observation,
  ObservationBase,
  Order,
  OrderTiming,
  Patient,
  RepeatPattern,
  RepeatPatternKind,
  ResultStatusClass,
  ResultStatusClassification,
  ResultStatusMap,
  ResultStatusTable,
  TimingQuantity,
  Visit,
} from "./helpers/types.js";

// `pickMrn` is exposed as a named export so a profile's override hooks can
// substitute a profile-aware variant without patching the helper that calls
// it; this is the default the hooks replace.
export { pickMrn } from "./helpers/pick-mrn.js";

// The warning factory of the patient view's own warnings (`Patient.warnings`).
export { nonRepeatingFieldRepeated } from "./parser/warnings.js";

// Patient-identity / merge events. Runtime behavior lives on
// `Hl7Message.identityEvents()`; the typed views + the event-scoped warning
// factory are the named exports.
export type {
  IdentityEvent,
  IdentityEventKind,
  IdentityParty,
  IdentityRole,
} from "./helpers/identity.js";
export { mergeMissingPriorOrSurvivor } from "./parser/warnings.js";

// Outbound construction + serialization types.
// `buildMessage` is a top-level named export, symmetric with `parseHL7`.
// `SerializedMessage` is a top-level type export (not under the HL7
// namespace: that namespace is composite-type territory).
// The three emit methods (`toString`, `toJSON`, `prettyPrint`) land as
// instance methods on the already-exported `Hl7Message` class: no new
// named exports needed for them.
export { buildMessage } from "./builder/build-message.js";
export type { BuildMessageInput, BuildMessageInit } from "./builder/build-message.js";
export type { SerializedMessage } from "./serialize/to-json.js";
// `Hl7Message.toBytes()` writes a message in the character set MSH-18 declares and refuses a
// character the set cannot hold with this error.
export { HL7_ENCODE_ERROR_CODES, Hl7EncodeError } from "./serialize/to-bytes.js";
export type { Hl7EncodeErrorCode, ToBytesOptions } from "./serialize/to-bytes.js";

// Schema emission for the serialized projection. The library authors the
// description of the object `toJSON()` returns, so a consumer validating a
// snapshot does not have to transcribe a shape they do not own and keep the
// transcription in step by hand. `messageJsonSchema` returns a JSON Schema
// document at the 2020-12 dialect; `messageZodSource` returns Zod schemas as
// TypeScript SOURCE TEXT to paste into a consumer's own codebase, never an
// imported `zod` value: this package still ships zero runtime dependencies.
// `emitMessageSchema` is the named-target route over both, and refuses a target
// it does not support rather than returning a partial artifact.
//
// This is DESCRIPTION, not validation: nothing here evaluates a schema against
// a value, inspects a message, or produces a finding.
export {
  HL7_SCHEMA_ERROR_CODES,
  SCHEMA_EMIT_TARGETS,
  SchemaTargetError,
  emitMessageSchema,
  isSchemaEmitTarget,
} from "./serialize/schema/emit.js";
export type { SchemaEmitTarget, SchemaErrorCode } from "./serialize/schema/emit.js";
export { JSON_SCHEMA_DIALECT, messageJsonSchema } from "./serialize/schema/json-schema.js";
export type { JsonSchemaDocument, JsonSchemaNode } from "./serialize/schema/json-schema.js";
export { messageZodSource } from "./serialize/schema/zod.js";

// Typed emit symmetry: the conservative-emit mirror of the read
// helpers. `encodeComposite` (and the per-type `encodeXpn`/`encodeCx`/… it
// dispatches to) turn a typed composite into a spec-clean field using the
// encode-safe text path (no delimiter injection); the same encoding powers
// `Hl7Message.setComposite(path, kind, value)`. `buildAdt`/`buildOru` author
// spec-clean, zero-warning, structurally-complete ADT / ORU^R01 messages from
// typed inputs: never fabricating a value the caller did not supply.
export {
  encodeComposite,
  encodeCompositeReps,
  encodeXpn,
  encodeXad,
  encodeCx,
  encodeCwe,
  encodeCe,
  encodeXtn,
  encodePl,
  encodeHd,
  encodeTs,
  encodeNm,
  encodeXcn,
  encodeEi,
  encodeEip,
  encodeCne,
  encodeDr,
  encodeMo,
  encodeCp,
  encodeCq,
  encodeVid,
  encodeMsg,
  encodePt,
  encodeFc,
} from "./builder/encode-composite.js";
export type { CompositeKind, CompositeValueByKind } from "./builder/encode-composite.js";
export { buildAdt } from "./builder/build-adt.js";
export type {
  AdtEvent,
  AdtPatient,
  AdtPriorIdentity,
  AdtVisit,
  BuildAdtInput,
  BuildAdtInit,
} from "./builder/build-adt.js";
export { buildOru } from "./builder/build-oru.js";
export type {
  BuildOruInput,
  BuildOruInit,
  OruObservation,
  OruOrder,
  OruPatient,
} from "./builder/build-oru.js";

export { buildDft } from "./builder/build-dft.js";
export type {
  BuildDftInput,
  BuildDftInit,
  DftAmount,
  DftCharge,
  DftPatient,
} from "./builder/build-dft.js";
export { buildMdm } from "./builder/build-mdm.js";
export type {
  BuildMdmInput,
  BuildMdmInit,
  MdmDocument,
  MdmObservation,
  MdmPatient,
} from "./builder/build-mdm.js";
export { buildOrm } from "./builder/build-orm.js";
export type {
  BuildOrmInput,
  BuildOrmInit,
  OrmObservation,
  OrmOrder,
  OrmPatient,
} from "./builder/build-orm.js";
export { buildSiu } from "./builder/build-siu.js";
export type {
  BuildSiuInput,
  BuildSiuInit,
  SiuAppointment,
  SiuPatient,
  SiuResource,
  SiuResourceGroup,
  SiuResourceKind,
} from "./builder/build-siu.js";
export { buildVxu } from "./builder/build-vxu.js";
export type {
  BuildVxuInput,
  BuildVxuInit,
  VxuImmunization,
  VxuObservation,
  VxuPatient,
  VxuRoute,
} from "./builder/build-vxu.js";

// The published support claim for the typed builders: which (message code,
// trigger event) pairs they can author as spec-clean, zero-warning messages.
// Derived from the structure registry, so a pair whose published structure
// requires a segment no typed init can supply is excluded by construction.
export {
  SUPPORTED_BUILDER_MESSAGES,
  TYPED_BUILDER_COVERAGE,
  supportsBuilderMessage,
} from "./builder/supported-messages.js";
export type {
  SupportedBuilderMessage,
  TypedBuilderCoverage,
} from "./builder/supported-messages.js";

// ACK / response generation. `buildAck` is the single upstream ACK
// *content* primitive (`@cosyte/mllp`'s ack-from-hl7 adapts over it);
// `interpretAck` is the read-side; `detectAckMode` exposes the spec-exact
// original-vs-enhanced detection. Control vocabulary (Tables 0008/0357/0516/
// 0155) ships as frozen read-only enums.
export { buildAck, detectAckMode } from "./builder/build-ack.js";
export type { AckErrorDetail, BuildAckOptions } from "./builder/build-ack.js";
export { interpretAck } from "./helpers/acknowledgment.js";
export type { Acknowledgment, AckErrorEntry } from "./helpers/acknowledgment.js";
export {
  ACK_CODES,
  ACK_CONDITIONS,
  downgradePositiveAck,
  ERR_CONDITION_CODES,
  ERR_CONDITION_CODE_SYSTEM,
  ERR_SEVERITIES,
  isPositiveAck,
} from "./builder/ack-tables.js";
export type { AckCode, AckCondition, AckMode, ErrSeverity } from "./builder/ack-tables.js";
export { ackNoCorrelationId } from "./parser/warnings.js";

// The profile system + built-in vendor profiles.
// defineHl7Profile / setDefaultProfile / getDefaultProfile are top-level
// values; built-ins are exposed under the `hl7Profiles` namespace object, not
// as top-level named exports (`epic` is too generic a name for a top-level
// export).
export {
  defineHl7Profile,
  defineProfile,
  setDefaultProfile,
  getDefaultProfile,
  hl7Profiles,
  profiles,
} from "./profiles/index.js";
export type {
  DefineHl7ProfileOptions,
  DefineProfileOptions,
  CustomSegmentDefinition,
} from "./profiles/index.js";

// Typed custom-segment field names: a profile's `customSegments` declaration
// carried into the type system, so `seg.get(name)` on a declared segment type
// is checked against the names declared FOR THAT TYPE. Types only, no runtime
// component: the fallback is `string` everywhere a declaration is not
// statically known, so no existing caller gains a type error.
export type { DefinedProfile, ProfileFieldName, ProfiledMessage } from "./profiles/index.js";

// The SUPPORTED_DATE_TOKENS re-export so profile authors can
// introspect valid date-format tokens without reaching into internals.
export { SUPPORTED_DATE_TOKENS } from "./parser/dates.js";

// The KNOWN_SEGMENTS re-export so advanced consumers can
// inspect the HL7_UNKNOWN_SEGMENT detection set (read-only).
export { KNOWN_SEGMENTS } from "./parser/known-segments.js";

// Coding-system provenance (HL7 Table 0396, read-only). A frozen
// acronym→name map plus accessors that answer "what system does this code
// CLAIM?" over CWE/CE: alias-normalized, never validated, unknown surfaced
// verbatim with `known:false`. No lookup, no network, no bundled codeset.
export {
  KNOWN_CODING_SYSTEMS,
  codingSystem,
  codingSystemOf,
  alternateCodingSystemOf,
} from "./model/coding-system.js";
export type {
  KnownCodingSystem,
  CodingSystemInfo,
  CodedSystemFields,
} from "./model/coding-system.js";

// Typed message overlays: `msg.is("ADT^A01")` answers from the pair the parser
// extracted and narrows the message for the compiler, so a message-type check
// scopes what follows it. The published key set is derived from the structure
// registry at module load, and the narrowed accessors are scoped to the segment
// names that pair's published structure marks required.
export { SUPPORTED_OVERLAY_MESSAGES } from "./model/typed-overlays.js";
export type {
  OverlayKey,
  OverlayMessageCode,
  OverlayRequiredSegment,
  OverlayStructures,
  OverlayTriggerEvent,
  SupportedOverlayMessage,
  TypedMessage,
  TypedMeta,
} from "./model/typed-overlays.js";

// Message-type & structure awareness: a conservative misroute/
// truncation safety net. `Hl7Message.structure` surfaces the read-side
// summary; the parser emits an additive `HL7_MISSING_EXPECTED_GROUP` warning when
// a recognized type lacks a segment the published structure definition gives a
// minimum of one. The derived registry, its provenance and the pure analyzer
// are exposed read-only for introspection.
export {
  MESSAGE_STRUCTURE_DEFINITIONS,
  STRUCTURE_REGISTRY_PROVENANCE,
  analyzeMessageStructure,
  findMessageStructureDefinition,
} from "./parser/message-structure.js";
export type {
  ExpectedSegmentGroup,
  MessageStructureDefinition,
  StructureDerivation,
  StructureFamily,
  StructureGroup,
  StructurePublicationRef,
  StructureRegistryProvenance,
  StructureSnapshotFile,
  StructureSourcePair,
  MessageStructure,
} from "./parser/message-structure.js";

// The OPT-IN published-structure validator, a third structural surface beside
// the two above it. `msg.structure` asks only whether a required segment is
// present and runs on every parse; `validateAgainstProfile` runs a profile the
// CALLER authored. `validateMessageStructure` runs HL7's OWN published
// structure at segment granularity: order, occurrence counts, and segments the
// publication does not name, off the same vendored snapshot the registry is
// derived from. Nobody authors it and nobody tunes it. It is asked for
// explicitly and it changes nothing: no new warning code, no change to a parse,
// and the message is untouched. Where the publication splits a structure into
// variants, findings come back only when EVERY variant is violated, and they
// are one named variant's. `validated: false` means the publication cannot
// answer (unmodeled type, retained transcription, no readable type), which is
// not the same answer as zero findings, and zero findings is still not a
// conformance attestation.
export { validateMessageStructure } from "./structure/validate.js";
export {
  HL7_STRUCTURE_FINDING_CODES,
  STRUCTURE_FINDING_CODES,
  STRUCTURE_NOT_VALIDATED_REASONS,
  type StructureFinding,
  type StructureFindingCode,
  type StructureFindingLocus,
  type StructureNotValidatedReason,
  type StructureValidationResult,
} from "./structure/types.js";

// Batch / file envelope splitting. `splitBatch` is a
// top-level utility (symmetric with `parseHL7`) that demarcates the individual
// MSH-led messages inside an `[FHS]{[BHS]{MSH…}[BTS]}[FTS]` stream, parses each
// via parseHL7 (ok / typed-failure entries: a malformed message is isolated,
// never suppresses siblings), and reconciles the declared BTS-1/FTS-1 counts.
// The two additive Tier-2 warnings live on the returned result, never on
// Hl7Message.warnings.
export { splitBatch } from "./parser/batch.js";
export type {
  Batch,
  BatchEnvelopeName,
  BatchEnvelopeSegment,
  BatchMessageEntry,
  BatchSplitResult,
} from "./parser/batch.js";
export { batchCountMismatch, batchMissingTrailer } from "./parser/warnings.js";

// Conformance-profile TOOLING. `validateAgainstProfile` runs a
// USER-AUTHORED declarative conformance profile (usage R/RE/C/CE/O/X,
// cardinality, length, and a CONSUMER-SUPPLIED value set) against a parsed
// message and returns typed findings: never throwing, valid⇒zero findings, and
// with NO PHI in findings (locus + rule, never the offending value). hl7 ships
// NO vendor/IHE/regulatory profile and NO code set, makes NO network call, and
// "no findings" is explicitly NOT a conformance attestation. Distinct from the
// PARSE-profile system (`defineHl7Profile`/`hl7Profiles`): this validates a message
// against a conformance spec; that shapes how a message is parsed.
// `defineConformanceProfile` is the optional fail-fast authoring gate (throws
// `Hl7ProfileDefinitionError` on a malformed profile); the engine itself tolerates
// a raw profile and never throws. Also bundled under the `conformance` namespace.
// A conditionally-used rule may declare a `ConditionPredicate`, which the engine
// EVALUATES against the message to select the rule's usage outcome: a location,
// a verb from the closed set (or a presence statement), a value list the profile
// author supplies, and AND/OR/XOR connectors. Still no network call and still no
// code set; a predicate the message cannot decide is reported as
// HL7_PROFILE_CONDITION_UNEVALUATABLE rather than guessed either way.
// A field rule may additionally bind its value set to the coding system its
// codes must come from (`codingSystem`, with `codingSystemComponent` where the
// default code+2 offset does not hold). The message's own coding-system
// component is compared by RESOLVED identity through the Table 0396 provenance
// map this library already ships, so `loinc`/`LOINC`/`LN` all match a binding
// of `LN`; a mismatch, an unrecognized claim, a blank one and an absent one are
// all HL7_PROFILE_CODING_SYSTEM_MISMATCH, distinct from HL7_PROFILE_VALUE_NOT_IN_SET.
// An identifier the map does not recognize is refused when the profile is
// DEFINED, never compared against a system that cannot be resolved. Still no
// code set and no network call: it checks the sender's claim, not the code.
// A field rule may additionally declare per-component rules (`components`),
// each a 1-indexed index plus an optional usage code whose cardinality is
// IMPLIED rather than declared (`R` is [1..1], `RE`/`O` are [0..1], `X` is
// [0..0]; a component has no repetition construct, so those reduce to presence).
// Declaring them CLOSES the field's component set, so a present repetition
// carrying content at an undeclared index is HL7_PROFILE_UNDECLARED_CONTENT. A
// field rule that declares none (the member omitted, or an EMPTY list, which
// carries no component rule and so says the same thing) is checked exactly as
// before and can never emit it. The usage/cardinality coherence the methodology
// states (R needs min >= 1; a non-R usage needs min 0, RE being the documented
// exception; X admits only max 0) is refused when the profile is DEFINED, for
// segment and field rules.
// A profile may declare which of the methodology's three PROFILE LEVELS it
// claims (`level`: standard, constrainable, implementable; `PROFILE_LEVELS`
// lists them least-constrained first), and EVERY result echoes the level in
// force beside the profile name, because an empty findings list means two
// different things at two different levels: only at the implementable level has
// all optionality been removed, so only there is the assessment against that
// profile complete. Declaring none claims constrainable, the weaker claim, so
// silence never reads as implementable. A claim of implementable is CHECKED
// rather than believed: every segment, field and component rule must declare a
// usage, and it must be R/RE/X or a declared conditional whose outcomes are
// drawn from those three, else HL7_PROFILE_MALFORMED; a refused claim is never the
// level echoed. Zero findings at implementable level is still not an
// attestation, and the level changes no message check whatsoever.
export { validateAgainstProfile } from "./conformance/validate-against-profile.js";
export { defineConformanceProfile } from "./conformance/profile-shape.js";
export { usageOutcomes } from "./conformance/usage.js";
// `findMessageProfiles` finds the profile or profiles a message names in MSH-21 in a list of
// entries the CALLER supplies, each an EI identifier and a profile. The EI is matched as its data
// type defines it: equal entity identifiers under the same assigning authority, the universal ID
// deciding when both sides carry one, else the namespace ID, and an identifier with no authority
// matching only an entry with none. The result names its case (undeclared, none, one, several) and
// lists the repetitions nothing matched. Still no bundled profile, no XML and no network call.
export { findMessageProfiles } from "./conformance/message-profile.js";
export type {
  MessageProfileClaim,
  MessageProfileEntry,
  MessageProfileLookup,
  MessageProfileMatch,
  MessageProfileMiss,
} from "./conformance/message-profile.js";
export {
  HL7_FINDING_CODES,
  FINDING_CODES,
  PREDICATE_CONNECTORS,
  PREDICATE_VERBS,
  PROFILE_LEVELS,
  USAGE_CODES,
  type Cardinality,
  type ComparisonPredicate,
  type ComponentRule,
  type ConditionPredicate,
  type ConformanceFinding,
  type ConformanceProfile,
  type ConformanceResult,
  type ConnectedPredicate,
  type DeclaredConditionalUsage,
  type FieldRule,
  type FindingCode,
  type FindingLocus,
  type FindingSeverity,
  type PredicateConnector,
  type PredicateLocation,
  type PredicatePresence,
  type PredicateVerb,
  type PresencePredicate,
  type ProfileLevel,
  type SegmentRule,
  type SimpleUsageCode,
  type UsageCode,
  type UsageCodeRegistryEntry,
  type UsageOutcomes,
  type UsageResolution,
} from "./conformance/types.js";
/**
 * The conformance-profile engine as one namespace object: `validateAgainstProfile`,
 * `defineConformanceProfile`, `usageOutcomes`, `findMessageProfiles`, the registries and the profile types, each also a
 * named export of the package, plus `collectProfileDefects` and its `ProfileDefect` type, which
 * only this namespace exports.
 *
 * @example
 * ```ts
 * import { conformance, parseHL7 } from "@cosyte/hl7";
 *
 * const profile: conformance.ConformanceProfile = {
 *   name: "intake",
 *   segments: [{ segment: "PID", usage: "R" }],
 * };
 * conformance.validateAgainstProfile(parseHL7(raw), profile).findings; // []
 * ```
 */
export * as conformance from "./conformance/index.js";

// Streaming / incremental parse. `parseStream` consumes a
// chunked byte/string source (a Node `Readable`, an async-iterable, or an
// iterable of chunks) and yields one message per MSH-delimited boundary with
// O(one-message) memory: reassembling messages split across chunk boundaries,
// isolating a malformed message (typed failure entry) without dropping the tail,
// and reusing `parseHL7` for each message (no second grammar). Batch-envelope
// segments are boundaries, never yielded, so yielded count == MSH count. The
// additive `HL7_UNTERMINATED_STREAM_MESSAGE` warning surfaces a truncated final
// message on the entry's `streamWarnings` (never on `Hl7Message.warnings`).
export { parseStream } from "./parser/stream.js";
export type { Hl7StreamSource, StreamMessageEntry } from "./parser/stream.js";
export { unterminatedStreamMessage } from "./parser/warnings.js";

// The streaming readers, on the scanner every parse uses: `readMessages` yields each message of a
// batch or stream as soon as it is complete, and `readSegments` each segment of one message, from
// a string, bytes, a Node Readable or a web ReadableStream, pulling the next chunk only when asked.
export { readMessages, readSegments } from "./parser/read.js";
export type { Hl7ReadSource, ReadMessageItem, ReadSegmentItem } from "./parser/read.js";

// The HL7 v2 XML encoding: `parseHL7Xml` reads a v2 XML message into the model the pipe-delimited
// parser builds, `toHl7Xml` writes a message back as v2 XML, and `xmlDataTypes` reads from a sample
// document the data type names the writer needs.
export { DEFAULT_XML_LIMITS, V2_XML_NAMESPACE, parseHL7Xml, xmlDataTypes } from "./xml/read.js";
export type { ParseHl7XmlOptions, XmlDataTypesOptions, XmlLimits } from "./xml/read.js";
export { toHl7Xml } from "./xml/write.js";
export type { ToHl7XmlOptions } from "./xml/write.js";
export { XML_GROUP_TABLES } from "./xml/groups.js";
export type { XmlGroupDefinition, XmlMessageStructure, XmlStructureItem } from "./xml/groups.js";
export { Hl7XmlError, HL7_XML_ERROR_CODES, XML_ERROR_CODES } from "./xml/errors.js";
export type { XmlErrorCode } from "./xml/errors.js";
