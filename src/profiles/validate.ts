/**
 * Validation helpers for `defineHl7Profile()`: the throw paths for bad
 * Z-segment names, duplicate field names, unknown option keys and
 * malformed date formats.
 *
 * Every validator returns `void` on success and throws
 * `Hl7ProfileDefinitionError` on failure. The name validator (which fails
 * fast) is split from the full options validator so
 * `defineHl7Profile()` can call it FIRST and pass `opts.name` to every
 * subsequent throw site.
 *
 * Zero runtime deps: inlined Levenshtein (~15 LoC) + regex + token match.
 *
 * @internal
 */

import {
  SUPPORTED_DATE_TOKENS,
  ambiguousAdjacency,
  isBareAlphanumericLiteral,
  tokenizeDateFormat,
  type DateFormatPart,
  type DateFormatToken,
} from "../parser/date-tokens.js";
import { HL7_PROFILE_DEFINITION_ERROR_CODES, Hl7ProfileDefinitionError } from "../parser/errors.js";
import { KNOWN_SEGMENTS, canonicalSegmentName } from "../parser/known-segments.js";
import { type CustomSegmentDefinition } from "../parser/types.js";

import { type DefineHl7ProfileOptions } from "./define.js";

/**
 * Z-segment shape: `Z` + 2 uppercase alphanumerics. Mirrors the
 * `SEGMENT_NAME_RE` convention used in `src/model/message.ts` for
 * addSegment validation: Z-segments are the allowed v1 overlay set.
 *
 * @internal
 */
const Z_SEGMENT_RE = /^Z[A-Z0-9]{2}$/u;

/**
 * Known top-level option keys accepted by `defineHl7Profile()`. Any
 * key outside this list triggers a `Hl7ProfileDefinitionError` with an
 * optional Levenshtein-based "did you mean?" hint.
 *
 * @internal
 */
const KNOWN_OPTION_KEYS: readonly string[] = [
  "name",
  "description",
  "dateFormats",
  "customSegments",
  "segmentOverrides",
  "onWarning",
  "extends",
];

/**
 * Iterative DP Levenshtein distance (edit distance) between two strings.
 * Used by `validateOptionKeys` to generate "did you mean?" hints. Zero
 * runtime deps; kept ≤ 15 LoC excluding the signature.
 *
 * @internal
 */
function levenshtein(a: string, b: string): number {
  /* v8 ignore next -- the only caller skips a key that equals a known key, so the two never match */
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  /* v8 ignore next -- b is always a known option key, and none is empty */
  if (b.length === 0) return a.length;
  let prev: number[] = [];
  for (let j = 0; j <= b.length; j++) prev.push(j);
  for (let i = 1; i <= a.length; i++) {
    const curr: number[] = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      /* v8 ignore next -- prev has b.length + 1 entries and curr has j, so every index read here is in range */
      curr.push(Math.min((prev[j] ?? 0) + 1, (curr[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost));
    }
    prev = curr;
  }
  /* v8 ignore next -- prev always has b.length + 1 entries */
  return prev[b.length] ?? 0;
}

/**
 * How a refusal shows a value it was given: as JSON, or as its type alone when it has no JSON form.
 * `JSON.stringify` throws on a BigInt, on an object that contains itself, and on one whose own
 * conversion throws, and that error would replace the refusal being written.
 *
 * @internal
 */
function shown(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return `[unprintable ${typeof value}]`;
  }
}

/**
 * Validate the profile NAME (fail-fast). Throws on null/undefined
 * opts, non-string name, empty name, whitespace-only name. Separate from
 * the full options validator so callers can trust `opts.name` by the time
 * downstream throws fire.
 *
 * @internal
 */
export function validateProfileName(opts: DefineHl7ProfileOptions): void {
  if (opts === null || opts === undefined) {
    throw new Hl7ProfileDefinitionError(
      HL7_PROFILE_DEFINITION_ERROR_CODES.HL7_PROFILE_INVALID_OPTIONS,
      "defineHl7Profile: options is required and must be an object. " +
        `Received: ${String(opts)}.`,
    );
  }
  if (typeof opts.name !== "string") {
    throw new Hl7ProfileDefinitionError(
      HL7_PROFILE_DEFINITION_ERROR_CODES.HL7_PROFILE_INVALID_NAME,
      "defineHl7Profile: 'name' is required and must be a non-empty string. " +
        `Received: ${shown((opts as { name?: unknown }).name)}.`,
    );
  }
  if (opts.name.trim().length === 0) {
    throw new Hl7ProfileDefinitionError(
      HL7_PROFILE_DEFINITION_ERROR_CODES.HL7_PROFILE_INVALID_NAME,
      "defineHl7Profile: 'name' is required and must be a non-empty string. " +
        `Received: ${shown(opts.name)}.`,
      opts.name,
    );
  }
}

/**
 * Validate TOP-LEVEL option keys. Throws on any unknown key with a
 * Levenshtein-based "did you mean?" hint when distance ≤ 2 from a known
 * key.
 *
 * @internal
 */
export function validateOptionKeys(opts: DefineHl7ProfileOptions): void {
  for (const key of Object.keys(opts)) {
    if (KNOWN_OPTION_KEYS.includes(key)) continue;
    let hint: string | undefined;
    for (const known of KNOWN_OPTION_KEYS) {
      if (levenshtein(key, known) <= 2) {
        hint = known;
        break;
      }
    }
    throw new Hl7ProfileDefinitionError(
      HL7_PROFILE_DEFINITION_ERROR_CODES.HL7_PROFILE_INVALID_OPTIONS,
      `Profile '${opts.name}' has unknown option key '${key}'. ` +
        (hint !== undefined ? `Did you mean '${hint}'? ` : "") +
        `Known keys: ${KNOWN_OPTION_KEYS.join(", ")}.`,
      opts.name,
    );
  }
}

/**
 * Validate a pre-merge customSegments map: every key MUST be a
 * Z-segment matching `/^Z[A-Z0-9]{2}$/u`, and every field position MUST
 * be a positive integer. Duplicate field-name detection is
 * deferred to post-merge validation; on the single-profile path,
 * object-literal syntax already rules out literal duplicate keys, so a
 * simple presence check is sufficient here.
 *
 * @internal
 */
export function validateCustomSegments(
  map: Readonly<Record<string, CustomSegmentDefinition>>,
  profileName: string,
): void {
  for (const key of Object.keys(map)) {
    if (!Z_SEGMENT_RE.test(key)) {
      throw new Hl7ProfileDefinitionError(
        HL7_PROFILE_DEFINITION_ERROR_CODES.HL7_PROFILE_INVALID_SEGMENT,
        `Profile '${profileName}' declares customSegments for '${key}': only Z-segments ` +
          `(Z[A-Z0-9]{2}) are allowed in v1. Typed overlays are a v2 feature.`,
        profileName,
      );
    }
    validateFieldMap(map[key], "customSegments", key, profileName);
  }
}

/**
 * Validate a `segmentOverrides` map: the standard-segment counterpart of
 * `validateCustomSegments`, and deliberately its MIRROR IMAGE on the key rule.
 * A key must be a standard HL7 v2 segment name in {@link KNOWN_SEGMENTS};
 * every field position must be a positive integer, checked by the same
 * `validateFieldMap` the custom-segment path uses so one shape rule serves both
 * maps.
 *
 * The two key refusals are separate because they need separate remedies. A
 * Z-segment key is a right declaration in the wrong map, so the message points
 * at `customSegments` rather than saying the name is unrecognized: the author
 * has the declaration, they just need the other option. Anything else
 * unrecognized names the key and, when only the SPELLING is wrong (a wire-cased
 * `pid`), names the canonical form: keys are matched exactly, so a
 * lowercase key would otherwise define a name that silently never resolves.
 *
 * Runs pre-merge and post-merge, exactly like the custom-segment validator, so
 * a hand-crafted parent profile that never went through `defineHl7Profile` cannot
 * smuggle an unvalidated key in through `extends`.
 *
 * @internal
 */
export function validateSegmentOverrides(
  map: Readonly<Record<string, CustomSegmentDefinition>>,
  profileName: string,
): void {
  for (const key of Object.keys(map)) {
    if (Z_SEGMENT_RE.test(key)) {
      throw new Hl7ProfileDefinitionError(
        HL7_PROFILE_DEFINITION_ERROR_CODES.HL7_PROFILE_INVALID_SEGMENT,
        `Profile '${profileName}' declares segmentOverrides for '${key}': that is a Z-segment. ` +
          `Declare Z-segment fields with the 'customSegments' option instead; ` +
          `'segmentOverrides' names fields on STANDARD HL7 v2 segments.`,
        profileName,
      );
    }
    if (!KNOWN_SEGMENTS.has(key)) {
      const canonical = canonicalSegmentName(key);
      const hint = KNOWN_SEGMENTS.has(canonical) ? ` Did you mean '${canonical}'?` : "";
      throw new Hl7ProfileDefinitionError(
        HL7_PROFILE_DEFINITION_ERROR_CODES.HL7_PROFILE_INVALID_SEGMENT,
        `Profile '${profileName}' declares segmentOverrides for '${key}': not a standard HL7 v2 ` +
          `segment this library recognises.${hint} Keys must be a canonical segment name from ` +
          `KNOWN_SEGMENTS (for example 'PID', 'AL1', 'RXA').`,
        profileName,
      );
    }
    validateFieldMap(map[key], "segmentOverrides", key, profileName);
  }
}

/**
 * Shared shape rule for ONE segment declaration, whichever map it came from:
 * the entry is an object carrying a `fields` map, and every position in that
 * map is a positive integer (1-indexed, per the HL7 convention
 * `Segment.field(n)` reads). `optionKey` and `segmentName` only shape the
 * error text, so a reader is pointed at the exact declaration that is wrong.
 *
 * @internal
 */
function validateFieldMap(
  entry: CustomSegmentDefinition | undefined,
  optionKey: string,
  segmentName: string,
  profileName: string,
): void {
  if (
    entry === undefined ||
    entry === null ||
    typeof entry.fields !== "object" ||
    entry.fields === null
  ) {
    throw new Hl7ProfileDefinitionError(
      HL7_PROFILE_DEFINITION_ERROR_CODES.HL7_PROFILE_INVALID_FIELDS,
      `Profile '${profileName}' ${optionKey}['${segmentName}'] must be an object with a 'fields' map.`,
      profileName,
    );
  }
  for (const fieldName of Object.keys(entry.fields)) {
    const pos = entry.fields[fieldName];
    if (typeof pos !== "number" || !Number.isInteger(pos) || pos < 1) {
      throw new Hl7ProfileDefinitionError(
        HL7_PROFILE_DEFINITION_ERROR_CODES.HL7_PROFILE_INVALID_FIELDS,
        `Profile '${profileName}' ${optionKey}['${segmentName}'].fields['${fieldName}'] ` +
          `must be a positive integer (1-indexed). Received: ${shown(pos)}.`,
        profileName,
      );
    }
  }
}

/**
 * The vocabulary, rendered for an error message. Kept as one expression so a
 * token added to the grammar reaches every diagnostic that lists it.
 *
 * @internal
 */
const TOKEN_LIST = SUPPORTED_DATE_TOKENS.join(", ");

/** @internal `true` when the part is a bare, unescaped `Y` the tokenizer left over. */
function isBareY(part: DateFormatPart | undefined): boolean {
  return (
    part !== undefined && part.kind === "literal" && part.source === "bare" && part.value === "Y"
  );
}

/**
 * Length of the MAXIMAL run of consecutive bare `Y` literals beginning at
 * `index`, or 0 when `index` is not the start of one. This is how a two-digit
 * year is told apart from a `Y`-count typo: `YYYY` tokenizes to one token and
 * leaves no run at all, `YY` leaves a run of exactly two, and `YYY` or `YYYYY`
 * leave runs of some other length. Measuring from the MIDDLE of a run would
 * read the tail of `YYY` as a `YY`, which is a typo reported as the wrong
 * refusal.
 *
 * @internal
 */
function bareYRunLength(parts: readonly DateFormatPart[], index: number): number {
  if (index > 0 && isBareY(parts[index - 1])) return 0;
  let run = 0;
  for (let i = index; i < parts.length && isBareY(parts[i]); i++) run += 1;
  return run;
}

/**
 * Validate ONE date-format string against the token grammar: every character
 * must be a token or a permitted literal, the `h`/`A` and `SSSS`/`ss` pairings
 * must hold, and two numeric tokens must not sit adjacent when either is
 * variable width. Returns the reason a format is unusable, or `undefined` when
 * it is well formed.
 *
 * The rules are checked in the order a reader would want them reported: the
 * escape that never closed, then the two-digit year (a refusal with its own
 * reason), then any other stray letter or digit, then a format holding no
 * token at all, then the pairings, then the adjacency.
 *
 * @internal
 */
function dateFormatProblem(format: string): string | undefined {
  const parts = tokenizeDateFormat(format);

  for (const part of parts) {
    if (part.kind === "literal" && part.source === "unterminated") {
      return (
        `the literal escape opened at position ${String(part.at)} is never closed. ` +
        `Write a literal letter or digit inside square brackets, e.g. [T].`
      );
    }
  }

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part === undefined || part.kind !== "literal") continue;
    if (!isBareAlphanumericLiteral(part)) continue;
    if (part.value === "Y" && bareYRunLength(parts, i) === 2) {
      return (
        `'YY' at position ${String(part.at)} is a two-digit year, which this vocabulary ` +
        `does not contain. No century window is applied, so a two-digit year cannot be ` +
        `resolved to a calendar year without guessing. Use 'YYYY'.`
      );
    }
  }

  for (const part of parts) {
    if (part.kind !== "literal" || !isBareAlphanumericLiteral(part)) continue;
    return (
      `'${part.value}' at position ${String(part.at)} is not part of any token. Every ` +
      `unescaped letter and digit must belong to one of ${TOKEN_LIST}; write a literal ` +
      `letter or digit inside square brackets, e.g. [${part.value}].`
    );
  }

  const tokens: DateFormatToken[] = [];
  for (const part of parts) if (part.kind === "token") tokens.push(part.token);
  if (tokens.length === 0) {
    return `it contains no date token. It must contain at least one of ${TOKEN_LIST}.`;
  }

  const has = (token: DateFormatToken): boolean => tokens.includes(token);
  const has12Hour = has("h") || has("hh");
  if (has12Hour && !has("A")) {
    return (
      `it uses a 12-hour token ('h' or 'hh') with no meridiem token 'A'. A 12-hour ` +
      `reading is not a clock hour until AM/PM is applied, so add 'A', or use 'H'/'HH' ` +
      `for a 24-hour clock.`
    );
  }
  if (has("A") && !has12Hour) {
    return (
      `it uses the meridiem token 'A' with no 12-hour token ('h' or 'hh'). 'A' only has ` +
      `meaning beside a 12-hour clock.`
    );
  }
  if (has("SSSS") && !has("ss")) {
    return (
      `it uses the fractional-seconds token 'SSSS' with no seconds token 'ss'. A fraction ` +
      `is only meaningful at full second precision.`
    );
  }

  const ambiguous = ambiguousAdjacency(parts);
  if (ambiguous !== undefined) {
    return (
      `the numeric tokens '${ambiguous.left}' and '${ambiguous.right}' are adjacent at ` +
      `position ${String(ambiguous.at)} with no literal between them, and at least one is ` +
      `variable width, so nothing can split the digit run deterministically. ` +
      (ambiguous.throughEmptyEscape
        ? `An empty escape '[]' matches the empty string, so it separates nothing. `
        : ``) +
      `Separate them with a literal that matches at least one character, or use fixed-width ` +
      `tokens.`
    );
  }

  return undefined;
}

/**
 * Validate date-format strings: EVERY character of each format must be
 * a supported token or a permitted literal, and the grammar's pairing and
 * adjacency rules must hold. A format that cannot be honored is refused here,
 * at profile definition time, rather than accepted and then silently never
 * matched at parse time.
 *
 * @internal
 */
export function validateDateFormats(formats: readonly string[], profileName: string): void {
  for (let i = 0; i < formats.length; i++) {
    const f = formats[i] ?? "";
    const problem = dateFormatProblem(f);
    if (problem !== undefined) {
      throw new Hl7ProfileDefinitionError(
        HL7_PROFILE_DEFINITION_ERROR_CODES.HL7_PROFILE_INVALID_DATE_FORMAT,
        `Profile '${profileName}' dateFormats[${String(i)}] = ${shown(f)} is ` +
          `malformed: ${problem}`,
        profileName,
      );
    }
  }
}

/**
 * Post-merge DEFENSE-IN-DEPTH check: within a single segment, the
 * SAME field name MUST NOT resolve to DIFFERENT positions. Cross-
 * position aliasing (two names, same position) is allowed: that's
 * intentional convenience.
 *
 * **Runtime observation:** Given the current `mergeCustomSegments`
 * strategy (accumulator keyed by position, where later layers overwrite
 * same-position entries), a name cannot survive at two positions: if a
 * parent has `{ a: 3 }` and a child has `{ a: 5 }`, the accumulator
 * produces `{ 3: "a", 5: "a" }` which lowers to `{ a: 5 }` (the second
 * assignment wins inside the final `Record`). If a parent has
 * `{ a: 3, b: 3 }` (two names at the same position: legal) and the
 * child has `{ a: 5 }`, the accumulator produces `{ 3: "b", 5: "a" }` →
 * output `{ a: 5, b: 3 }`; `a` maps to ONE position (5), no violation.
 * Therefore this validator never fires under the present strategy.
 *
 * It stays as code-level defense-in-depth because (a) it is cheap
 * (O(N) over fields of the merged map) and (b) if a future contributor
 * changes `mergeCustomSegments` to a name-keyed accumulator (e.g. to
 * preserve "last write per name" semantics that could allow a name to
 * remain at two positions), this validator becomes reachable and
 * catches the bug before the profile ships. The test suite asserts
 * the validator's presence and contract; it intentionally does NOT
 * assert that `defineHl7Profile` throws through the current merge path for
 * a duplicate-name-different-position case, because that case is
 * unreachable today.
 *
 * `optionKey` names the map under inspection in the error text. It defaults to
 * the custom-segment map so existing call sites read unchanged; the
 * standard-segment override map merges through the same reducer and so gets
 * the same guard, under its own name.
 *
 * @internal
 */
export function validateUniqueFieldNames(
  map: Readonly<Record<string, CustomSegmentDefinition>>,
  profileName: string,
  optionKey = "customSegments",
): void {
  for (const segName of Object.keys(map)) {
    const entry = map[segName];
    if (entry === undefined) continue;
    const positionsByName = new Map<string, number>();
    for (const fieldName of Object.keys(entry.fields)) {
      const pos = entry.fields[fieldName];
      /* v8 ignore next -- defineHl7Profile runs validateCustomSegments and validateSegmentOverrides on the same merged map first, and they refuse any position that is not a positive integer */
      if (pos === undefined) continue;
      const prior = positionsByName.get(fieldName);
      /* v8 ignore next -- Object.keys yields each field name once per entry, so no name is seen twice; the check stays as the guard the doc comment above describes */
      if (prior !== undefined && prior !== pos) {
        throw new Hl7ProfileDefinitionError(
          HL7_PROFILE_DEFINITION_ERROR_CODES.HL7_PROFILE_INVALID_FIELDS,
          `Profile '${profileName}' ${optionKey}['${segName}']: field name '${fieldName}' ` +
            `maps to BOTH position ${String(prior)} AND position ${String(pos)} after extends merge. ` +
            `Each field name within a segment must map to exactly one position.`,
          profileName,
        );
      }
      positionsByName.set(fieldName, pos);
    }
  }
}
