/**
 * Fatal error taxonomy for the `@cosyte/hl7` parser pipeline. Four
 * Tier-3 codes cover every unrecoverable structural failure; anything less
 * severe is a Tier-2 warning (see `./warnings.ts`). `Hl7ParseError` is
 * thrown directly; consumers narrow via the `code` discriminant, which is a
 * `Hl7FatalCode` or, for a warning escalated by `{ strict: true }`, that
 * warning's `Hl7WarningCode`.
 *
 * `Hl7ProfileDefinitionError` is declared here so the whole error taxonomy
 * lives in one module.
 */

import { type Hl7Position } from "./types.js";
import { type Hl7WarningCode } from "./warnings.js";

/**
 * Stable string codes for every Tier-3 fatal the parser may throw. Locked
 * at four codes: anything else MUST be a Tier-2 warning. Consumers narrow
 * on `err.code` to react to specific structural failures.
 *
 * @example
 * ```ts
 * import { parseHL7, HL7_FATAL_CODES, Hl7ParseError } from "@cosyte/hl7";
 * try {
 *   parseHL7("");
 * } catch (err) {
 *   if (err instanceof Hl7ParseError && err.code === HL7_FATAL_CODES.HL7_EMPTY_INPUT) {
 *     // handle empty input
 *   }
 * }
 * ```
 */
export const HL7_FATAL_CODES = {
  HL7_NO_MSH_SEGMENT: "HL7_NO_MSH_SEGMENT",
  HL7_MSH_TOO_SHORT: "HL7_MSH_TOO_SHORT",
  HL7_INVALID_ENCODING_CHARACTERS: "HL7_INVALID_ENCODING_CHARACTERS",
  HL7_EMPTY_INPUT: "HL7_EMPTY_INPUT",
} as const;

/**
 * The fatal codes under their names from before the `HL7_` prefix. Each key is an old name and each
 * value the prefixed code it became, so a comparison written through this object keeps working.
 *
 * @deprecated Use {@link HL7_FATAL_CODES}. This object is removed in the next minor release.
 */
export const FATAL_CODES = {
  NO_MSH_SEGMENT: HL7_FATAL_CODES.HL7_NO_MSH_SEGMENT,
  MSH_TOO_SHORT: HL7_FATAL_CODES.HL7_MSH_TOO_SHORT,
  INVALID_ENCODING_CHARACTERS: HL7_FATAL_CODES.HL7_INVALID_ENCODING_CHARACTERS,
  EMPTY_INPUT: HL7_FATAL_CODES.HL7_EMPTY_INPUT,
} as const;

/**
 * The four Tier-3 fatal codes, the type over the `HL7_FATAL_CODES` registry.
 * `HL7_FATAL_CODES` is locked at four, so an exhaustive `switch` over a
 * `Hl7FatalCode` value stays exhaustive.
 *
 * **It is not the whole type of `Hl7ParseError.code`.** Under
 * `{ strict: true }` a Tier-2 warning is thrown as an `Hl7ParseError` whose
 * `code` is that warning's {@link Hl7WarningCode}, so `Hl7ParseError.code` is
 * `Hl7FatalCode | Hl7WarningCode`. A `switch` over a caught error's `code` needs a
 * `default` branch for the escalated warnings; see {@link Hl7ParseError}.
 *
 * @example
 * ```ts
 * import type { Hl7FatalCode } from "@cosyte/hl7";
 * function describe(code: Hl7FatalCode): string {
 *   switch (code) {
 *     case "HL7_EMPTY_INPUT":
 *       return "input was empty";
 *     case "HL7_NO_MSH_SEGMENT":
 *       return "missing MSH";
 *     case "HL7_MSH_TOO_SHORT":
 *       return "MSH truncated";
 *     case "HL7_INVALID_ENCODING_CHARACTERS":
 *       return "bad MSH-1/MSH-2";
 *   }
 * }
 * ```
 */
export type Hl7FatalCode = (typeof HL7_FATAL_CODES)[keyof typeof HL7_FATAL_CODES];

/**
 * The name this type had before the `Hl7` prefix.
 *
 * @deprecated Use {@link Hl7FatalCode}. This alias is removed in the next minor release.
 */
export type FatalCode = Hl7FatalCode;

/**
 * Thrown by `parseHL7` when the input violates one of the 4 unrecoverable
 * Tier-3 structural rules (missing MSH, truncated MSH, invalid encoding
 * characters, or empty input). Carries a code and a position, and no text
 * from the input.
 *
 * @remarks
 * `message` is bounded but not absolutely content-free, and the difference is
 * worth stating because `message` is what a logger prints by default and what
 * `stack` embeds. A token lifted from the input is echoed only when it matches
 * the form the spec defines for it: a three-character segment identifier, an
 * MSH-9 type, an MSH-12 version, or a charset label the closed Table 0211
 * actually contains. Anything else becomes `<withheld>`. So a message cannot
 * carry a field's value, but it can carry a residue of up to three characters
 * when a malformed line happens to look like a segment identifier. The other
 * shapes are narrower in practice than their patterns allow, because the
 * library only ever feeds them registry-matched values, but the patterns
 * themselves admit more (a message type up to 26 characters, a version up to
 * 14), which matters if you construct warnings yourself.
 *
 * Under `{ strict: true }` an escalated Tier-2 warning is thrown as this
 * error, carrying the warning's own code (so `code` is a {@link Hl7FatalCode} or
 * a {@link Hl7WarningCode}), its bounded message and its position.
 *
 * Test for the fatal codes you handle and treat any other `code` as an
 * escalated warning: `err.code in HL7_FATAL_CODES` tells the two apart, and a
 * `switch` over `err.code` that lists the four fatal codes needs a `default`
 * branch for the escalated warnings.
 *
 * @example
 * ```ts
 * import { parseHL7, Hl7ParseError } from "@cosyte/hl7";
 * try {
 *   parseHL7("");
 * } catch (err) {
 *   if (err instanceof Hl7ParseError && err.code === "HL7_EMPTY_INPUT") {
 *     // handle empty input: err.position says where
 *   }
 * }
 * ```
 */
export class Hl7ParseError extends Error {
  /**
   * A {@link Hl7FatalCode}, or the {@link Hl7WarningCode} of a warning escalated by
   * `{ strict: true }`.
   */
  public readonly code: Hl7FatalCode | Hl7WarningCode;
  /** Where the parser stopped: the segment, and the field where one is known. */
  public readonly position: Hl7Position;
  /**
   * Always the empty string. It once held up to 40 characters of the input, which could be a
   * patient's name or record number; an error now carries no text from the input.
   *
   * @deprecated Read `code` and `position` instead. This field is removed in the next minor
   * release.
   */
  public readonly snippet: string = "";

  /**
   * Construct a new `Hl7ParseError`. Every thrower supplies the code, a bounded message and
   * the position.
   *
   * @internal
   */
  public constructor(code: Hl7FatalCode | Hl7WarningCode, message: string, position: Hl7Position) {
    super(message);
    this.name = "Hl7ParseError";
    this.code = code;
    this.position = position;
  }
}

/**
 * Every code a {@link Hl7ProfileDefinitionError} carries: which part of a parse profile or a
 * conformance profile was refused when it was defined.
 *
 * @example
 * ```ts
 * import { HL7_PROFILE_DEFINITION_ERROR_CODES, Hl7ProfileDefinitionError, defineHl7Profile } from "@cosyte/hl7";
 * try {
 *   defineHl7Profile({ name: "" });
 * } catch (err) {
 *   if (
 *     err instanceof Hl7ProfileDefinitionError &&
 *     err.code === HL7_PROFILE_DEFINITION_ERROR_CODES.HL7_PROFILE_INVALID_NAME
 *   ) {
 *     // name the profile
 *   }
 * }
 * ```
 */
export const HL7_PROFILE_DEFINITION_ERROR_CODES = {
  /** The options are not an object, or carry a key a profile does not have. */
  HL7_PROFILE_INVALID_OPTIONS: "HL7_PROFILE_INVALID_OPTIONS",
  /** The profile has no name, or a name that is not a non-empty string. */
  HL7_PROFILE_INVALID_NAME: "HL7_PROFILE_INVALID_NAME",
  /** A custom segment is not a Z-segment, or a segment override names one that is not standard. */
  HL7_PROFILE_INVALID_SEGMENT: "HL7_PROFILE_INVALID_SEGMENT",
  /** A segment's field map is malformed, or maps one name to two positions. */
  HL7_PROFILE_INVALID_FIELDS: "HL7_PROFILE_INVALID_FIELDS",
  /** A date format uses a token the grammar does not have, or is malformed. */
  HL7_PROFILE_INVALID_DATE_FORMAT: "HL7_PROFILE_INVALID_DATE_FORMAT",
  /** A conformance profile has one or more defects; the message lists them. */
  HL7_CONFORMANCE_PROFILE_INVALID: "HL7_CONFORMANCE_PROFILE_INVALID",
} as const;

/**
 * One code of {@link HL7_PROFILE_DEFINITION_ERROR_CODES}.
 *
 * @example
 * ```ts
 * import type { Hl7ProfileDefinitionErrorCode } from "@cosyte/hl7";
 * const code: Hl7ProfileDefinitionErrorCode = "HL7_PROFILE_INVALID_NAME";
 * ```
 */
export type Hl7ProfileDefinitionErrorCode =
  (typeof HL7_PROFILE_DEFINITION_ERROR_CODES)[keyof typeof HL7_PROFILE_DEFINITION_ERROR_CODES];

/**
 * The name this type had before the `Hl7` prefix.
 *
 * @deprecated Use {@link Hl7ProfileDefinitionErrorCode}. This alias is removed in the next minor release.
 */
export type ProfileDefinitionErrorCode = Hl7ProfileDefinitionErrorCode;

/**
 * Thrown by `defineHl7Profile()` and profile-validation code when a
 * profile definition is structurally invalid: e.g. references an undefined
 * parent, declares a malformed custom segment, or includes an unsupported
 * date format. Callers may optionally supply the offending profile name for
 * better diagnostics.
 *
 * @example
 * ```ts
 * import { Hl7ProfileDefinitionError, defineHl7Profile } from "@cosyte/hl7";
 * try {
 *   defineHl7Profile({ name: "" });
 * } catch (err) {
 *   if (err instanceof Hl7ProfileDefinitionError) console.log(err.code); // "HL7_PROFILE_INVALID_NAME"
 * }
 * ```
 */
export class Hl7ProfileDefinitionError extends Error {
  /** Which part of the definition was refused. */
  public readonly code: Hl7ProfileDefinitionErrorCode;
  /** The name the profile gave itself, when it gave a usable one. */
  public readonly profileName: string | undefined;

  /**
   * Construct a new `Hl7ProfileDefinitionError`. `profileName` is optional so
   * callers may omit it when the offending profile cannot be named
   * (e.g. during initial validation before a name is parsed).
   *
   * @internal
   */
  public constructor(code: Hl7ProfileDefinitionErrorCode, message: string, profileName?: string) {
    super(message);
    this.name = "Hl7ProfileDefinitionError";
    this.code = code;
    this.profileName = profileName;
  }
}

/**
 * Every code an {@link Hl7UsageError} carries: a call the library refuses because of how it was
 * made, never because of what a message holds.
 *
 * @example
 * ```ts
 * import { HL7_USAGE_ERROR_CODES, Hl7UsageError, parseHL7 } from "@cosyte/hl7";
 * try {
 *   parseHL7("MSH|^~\\&|A|B\r").get("pid.5");
 * } catch (err) {
 *   if (err instanceof Hl7UsageError && err.code === HL7_USAGE_ERROR_CODES.HL7_INVALID_PATH) {
 *     // the dot-path is malformed
 *   }
 * }
 * ```
 */
export const HL7_USAGE_ERROR_CODES = {
  /** A dot-path is malformed, or names a component where a whole field is needed. */
  HL7_INVALID_PATH: "HL7_INVALID_PATH",
  /** An edit names a segment occurrence the message does not hold. */
  HL7_SEGMENT_NOT_FOUND: "HL7_SEGMENT_NOT_FOUND",
  /** A segment name does not have the three-character shape HL7 gives one. */
  HL7_INVALID_SEGMENT_NAME: "HL7_INVALID_SEGMENT_NAME",
  /** An edit would remove the MSH segment, which every message keeps. */
  HL7_MSH_NOT_REMOVABLE: "HL7_MSH_NOT_REMOVABLE",
  /**
   * A builder's input is malformed or lacks a part the message requires: no patient, no
   * observation, an empty message type, an unknown acknowledgment code, and the like.
   */
  HL7_INVALID_BUILD_INPUT: "HL7_INVALID_BUILD_INPUT",
  /** An option has the wrong type, such as a `dateFormats` that is not an array. */
  HL7_INVALID_OPTIONS: "HL7_INVALID_OPTIONS",
  /** A streaming reader was handed something that is not a source of chunks, or a bad chunk. */
  HL7_INVALID_SOURCE: "HL7_INVALID_SOURCE",
  /** A message with no segment at all was asked to serialize. */
  HL7_NO_SEGMENTS: "HL7_NO_SEGMENTS",
  /** An internal step was called in a way the library itself never calls it. */
  HL7_INTERNAL_INVARIANT: "HL7_INTERNAL_INVARIANT",
} as const;

/**
 * One code of {@link HL7_USAGE_ERROR_CODES}.
 *
 * @example
 * ```ts
 * import type { Hl7UsageErrorCode } from "@cosyte/hl7";
 * const code: Hl7UsageErrorCode = "HL7_INVALID_PATH";
 * ```
 */
export type Hl7UsageErrorCode = (typeof HL7_USAGE_ERROR_CODES)[keyof typeof HL7_USAGE_ERROR_CODES];

/**
 * Thrown when a call is made in a way the library refuses: a malformed dot-path, an edit to a
 * segment the message does not hold, a builder input that lacks a part the message needs, or a
 * streaming source that is not one. It replaces the native `TypeError` these calls threw, so a
 * caller narrows with `instanceof` and then on `code`, as for every other error here.
 *
 * @example
 * ```ts
 * import { Hl7UsageError, buildOru } from "@cosyte/hl7";
 * try {
 *   buildOru({ sendingApplication: "LAB", observations: [] });
 * } catch (err) {
 *   if (err instanceof Hl7UsageError) console.log(err.code); // "HL7_INVALID_BUILD_INPUT"
 * }
 * ```
 */
export class Hl7UsageError extends Error {
  /** Why the call was refused. */
  public readonly code: Hl7UsageErrorCode;

  /**
   * Construct a new `Hl7UsageError`.
   *
   * @internal
   */
  public constructor(code: Hl7UsageErrorCode, message: string) {
    super(message);
    this.name = "Hl7UsageError";
    this.code = code;
  }
}

/**
 * The name this class had before the `Hl7` prefix: the same class, so `instanceof` against either
 * name matches the same errors. The error's `name` is now `"Hl7ProfileDefinitionError"`.
 *
 * @deprecated Use {@link Hl7ProfileDefinitionError}. This alias is removed in the next minor
 * release.
 */
export const ProfileDefinitionError = Hl7ProfileDefinitionError;
/**
 * The instance type under the old class name.
 *
 * @deprecated Use {@link Hl7ProfileDefinitionError}. This alias is removed in the next minor
 * release.
 */
export type ProfileDefinitionError = Hl7ProfileDefinitionError;
