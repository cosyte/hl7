/**
 * The bridge from a parsed HL7 datetime to the `DateParts` shape that
 * `@cosyte/dates` defines, and the older conversion helpers, kept one release.
 *
 * `toDateParts(value)` projects the components a value stated onto a frozen
 * `DateParts`: a four-digit year from 1000 to 9999, spec-native `month` 1 to
 * 12, sub-second digits as `fraction`, and `offsetMinutes` only where the value
 * carried one. Nothing is zero-filled, and a value that shape cannot hold (an
 * impossible day, a year outside the four-digit range, an offset on a value
 * with no time of day) answers `undefined`. Conversions (ISO text, an instant,
 * a Temporal value) live in `@cosyte/dates`, which takes this shape as it is.
 *
 * `toObject`, `toISO` and `toDate` are deprecated. `toObject` is now
 * `toDateParts` under its old name; `toISO` and `toDate` convert as they always
 * have, until they are removed in the next minor release.
 *
 * None of these ever throws, for any input, and none reads the host machine's
 * timezone.
 *
 * Zero runtime deps: JS stdlib only, exactly like the module it sits beside.
 */

import { dtmToDate } from "./dates.js";
import type { DtmParts, DtmToDateOptions } from "./dates.js";

/**
 * The options bag {@link toDate} accepts: `{ assumeOffsetMinutes?: number }`
 * and nothing else. An ALIAS of the pre-existing {@link DtmToDateOptions},
 * which is unchanged and still exported, so the two names denote one type and
 * a caller may use either.
 *
 * It exists because every `@cosyte` parser spells this options type
 * `ToDateOptions`, and a consumer writing across two of them should be able to
 * spell it the same way in both. Adding the alias costs nothing at runtime:
 * it is erased at compile time and no value changes.
 *
 * @example
 * ```ts
 * import { parseDtm, toDate } from "@cosyte/hl7";
 * import type { ToDateOptions } from "@cosyte/hl7";
 *
 * const assumeUtc: ToDateOptions = { assumeOffsetMinutes: 0 };
 * toDate(parseDtm("20250102"), assumeUtc)?.toISOString();
 * // "2025-01-02T00:00:00.000Z"
 * ```
 *
 * @deprecated Pass `toDateParts(value)` to `toInstant` from `@cosyte/dates`, with its
 * `ZoneOptions`. This alias is removed in the next minor release.
 */
export type ToDateOptions = DtmToDateOptions;

/**
 * The date-parts value every `@cosyte` parser hands back, field for field the
 * `DateParts` that `@cosyte/dates` defines, so a value from
 * {@link toDateParts} is accepted by `@cosyte/dates` as it is. It is declared
 * here rather than imported so this package keeps no runtime or type
 * dependency.
 *
 * Components are present from the most significant downward with no gaps,
 * and the least significant present component is the value's precision.
 * `month` is spec-native 1 to 12. An absent `offsetMinutes` means the offset is
 * unknown, which is not UTC.
 *
 * @example
 * ```ts
 * import { parseDtm, toDateParts } from "@cosyte/hl7";
 *
 * toDateParts(parseDtm("19880705"));
 * // { year: 1988, month: 7, day: 5 }: three keys, no zero-fill
 * ```
 */
export interface DateParts {
  /** Four digits, 1000 to 9999. Two-digit years are never interpreted. */
  readonly year?: number;
  /** 1 to 12, spec-native. January is 1. */
  readonly month?: number;
  /** 1 to 31, and a day that exists in the given month of the given year. */
  readonly day?: number;
  /** 0 to 23. */
  readonly hour?: number;
  /** 0 to 59. */
  readonly minute?: number;
  /** 0 to 59. Leap seconds are not representable. */
  readonly second?: number;
  /** Sub-second precision as a fraction of one second: `0 <= fraction < 1`. */
  readonly fraction?: number;
  /**
   * Signed minutes from UTC, -1439 to 1439. Absent means the offset is unknown.
   * It never means zero, and it is never filled in from the host zone.
   */
  readonly offsetMinutes?: number;
}

/**
 * The most fractional-second digits a {@link DateParts} can carry: nine, one
 * nanosecond, the finest resolution `@cosyte/dates` accepts.
 *
 * @internal
 */
const MAX_FRACTION_DIGITS = 9;

/**
 * Two-digit zero-padded rendering of a non-negative integer.
 *
 * @internal
 */
function pad2(n: number): string {
  return n.toString().padStart(2, "0");
}

/** The months that are 30 days long. February is handled on its own.
 *
 * @internal
 */
const THIRTY_DAY_MONTHS: ReadonlySet<number> = new Set([4, 6, 9, 11]);

/**
 * The widest offset from UTC this surface will report or render: 23 hours 59
 * minutes either side, in minutes.
 *
 * The bound is the rendering's own. An offset is appended as `+HH:MM` or
 * `-HH:MM`, where `HH` is a two-digit hour of the day, and that is also
 * exactly the range an ISO-8601 reader accepts: `new Date` answers an Invalid
 * Date for `+24:00` and for everything past it. So an offset outside this
 * range has no rendering here that anyone could read back, and the value
 * stating it is refused whole rather than rendered into a string that lies.
 * Every zone the world has ever kept sits far inside it; the widest in use is
 * 14 hours east.
 *
 * @internal
 */
const MAX_OFFSET_MINUTES = 23 * 60 + 59;

/**
 * Whether a year is a leap year under the proleptic Gregorian rule: divisible
 * by 4, except centuries, except centuries divisible by 400. So 2024 and 2000
 * are leap years and 2023 and 2100 are not.
 *
 * @internal
 */
function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

/**
 * The last day the given month really has. February is 29 in a leap year, 28
 * otherwise, and 29 when the value stated no year at all: with no year there
 * is no leap rule to apply, so the bound is the most permissive real one.
 *
 * @internal
 */
function longestDayOfMonth(year: number | undefined, month: number | undefined): number {
  if (month === undefined) return 31;
  if (month === 2) return year === undefined || isLeapYear(year) ? 29 : 28;
  return THIRTY_DAY_MONTHS.has(month) ? 30 : 31;
}

/**
 * Whether a stated component is a whole number inside its bounds. A component
 * the value did not state is vacuously in range: absence is a precision, not
 * an error.
 *
 * @internal
 */
function withinBounds(component: number | undefined, low: number, high: number): boolean {
  if (component === undefined) return true;
  return Number.isInteger(component) && component >= low && component <= high;
}

/**
 * Whether the components a value stated name a real point on the calendar and
 * the clock, in a real zone: year 0 to 9999, month 1 to 12, day 1 to the last
 * day THAT month has, hour 0 to 23, minute 0 to 59, second 0 to 59, and, when
 * the value claims an explicit offset, that offset within
 * {@link MAX_OFFSET_MINUTES} of UTC.
 *
 * The day bound is the one worth spelling out: `20240230` passes a 1-to-31
 * day check and still names no day, and rolling it over produces 1 March,
 * which is a date of birth off by one with nothing to notice. So the whole
 * value is refused rather than an in-range prefix of it converted.
 *
 * The offset is bounded for the same reason and by the same helper, which
 * settles the arithmetic too: a whole number of minutes inside the range is
 * one this surface can report, render and shift by, and anything else is not
 * a zone at all. From JavaScript that field can hold a string, a boolean or
 * `NaN`, none of which `Number.isInteger` accepts.
 *
 * @internal
 */
function statesARealCalendarDate(value: DtmParts): boolean {
  return (
    withinBounds(value.year, 0, 9999) &&
    withinBounds(value.month, 1, 12) &&
    withinBounds(value.day, 1, longestDayOfMonth(value.year, value.month)) &&
    withinBounds(value.hour, 0, 23) &&
    withinBounds(value.minute, 0, 59) &&
    withinBounds(value.second, 0, 59) &&
    (!value.hasTimezone ||
      withinBounds(value.offsetMinutes, -MAX_OFFSET_MINUTES, MAX_OFFSET_MINUTES))
  );
}

/**
 * Project a parsed HL7 datetime onto the shared {@link DateParts} shape: a
 * frozen plain object carrying ONLY the calendar components the value stated,
 * with the fractional-second digits as `fraction`.
 *
 * Returns `undefined` for a value the parser marked invalid, for a value
 * stating no components at all, for a value whose stated components do not
 * name a real calendar date (`20240230` names no day: February has no 30th)
 * or a real zone, and for a value the shape cannot hold: a year outside 1000
 * to 9999, an offset on a value that states no time of day, or more than nine
 * fractional digits. Never throws.
 *
 * This is a projection, not a conversion: hand the result to `@cosyte/dates`
 * (`toISO`, `toInstant`, `toTemporal`) to convert it.
 *
 * @example
 * ```ts
 * import { parseDtm, toDateParts } from "@cosyte/hl7";
 *
 * toDateParts(parseDtm("19880705"));
 * // { year: 1988, month: 7, day: 5 }
 *
 * toDateParts(parseDtm("20250102153045.0500-0430"));
 * // { year: 2025, month: 1, day: 2, hour: 15, minute: 30, second: 45,
 * //   fraction: 0.05, offsetMinutes: -270 }
 *
 * toDateParts(parseDtm("not-a-date")); // undefined
 * toDateParts(parseDtm("20240230"));   // undefined: February has no 30th
 * toDateParts(parseDtm("0050"));       // undefined: not a four-digit year from 1000
 * ```
 */
export function toDateParts(value: DtmParts | null | undefined): DateParts | undefined {
  if (value === undefined || value === null) return undefined;
  if (!value.valid) return undefined;
  if (!statesARealCalendarDate(value)) return undefined;
  if (value.year === undefined || value.year < 1000 || value.year > 9999) return undefined;
  const offset = value.hasTimezone ? value.offsetMinutes : undefined;
  if (offset !== undefined && value.hour === undefined) return undefined;
  const digits = value.fractionalSeconds;
  if (digits !== undefined && (digits.length > MAX_FRACTION_DIGITS || !/^\d+$/u.test(digits))) {
    return undefined;
  }

  const parts: DateParts = {
    year: value.year,
    ...(value.month !== undefined ? { month: value.month } : {}),
    ...(value.day !== undefined ? { day: value.day } : {}),
    ...(value.hour !== undefined ? { hour: value.hour } : {}),
    ...(value.minute !== undefined ? { minute: value.minute } : {}),
    ...(value.second !== undefined ? { second: value.second } : {}),
    ...(digits !== undefined ? { fraction: Number(`0.${digits}`) } : {}),
    // `+ 0` normalizes the `-0` that HL7's `-0000` offset parses to, so a
    // stated zero offset is present as `0` here while `formatDtm` keeps the
    // sign for its byte-exact round trip.
    ...(offset !== undefined ? { offsetMinutes: offset + 0 } : {}),
  };
  return Object.freeze(parts);
}

/**
 * {@link toDateParts} under its name from before the shared `DateParts` shape.
 * It returns the new shape: `fraction` in place of `millisecond`, and
 * `undefined` for a year below 1000.
 *
 * @deprecated Use {@link toDateParts}. This alias is removed in the next minor
 * release.
 *
 * @example
 * ```ts
 * import { parseDtm, toDateParts } from "@cosyte/hl7";
 * toDateParts(parseDtm("1970")); // { year: 1970 }
 * ```
 */
export const toObject: typeof toDateParts = toDateParts;

/**
 * Render a parsed HL7 datetime as ISO-8601 TRUNCATED TO ITS STATED PRECISION,
 * never padded out: a year-precision value renders four characters, a
 * day-precision value renders ten. Fractional digits are rendered VERBATIM as
 * stated, neither padded to three nor rounded.
 *
 * An explicit offset is appended as `Z` when it is exactly zero (including
 * HL7's `-0000`), otherwise as `+HH:MM` / `-HH:MM`. When the value carried NO
 * offset, NOTHING is appended: the string is deliberately zone-less and no `Z`
 * is fabricated. Because a zero offset renders `Z`, this is NOT a byte round
 * trip of the wire value and is not meant to be; `formatDtm` is the
 * round-trip route and is unchanged.
 *
 * Returns `undefined` for a value the parser marked invalid, for a value with
 * no stated year (the HL7 DTM datatype mandates a leading four-digit year, so
 * this parser produces no time-only value), for a value whose stated
 * components do not name a real calendar date or a real zone, and for
 * `undefined` / `null`. Never throws. A string this returns is always one an
 * ISO-8601 reader reads back: `"2024-02-30"` is never rendered, because every
 * reader silently moves it to 1 March, and neither is an offset past
 * `+23:59`, because every reader answers an Invalid Date for it.
 *
 * @example
 * ```ts
 * import { parseDtm, toISO } from "@cosyte/hl7";
 *
 * toISO(parseDtm("1970"));                        // "1970"
 * toISO(parseDtm("19700705"));                    // "1970-07-05": no fabricated Z
 * toISO(parseDtm("20250102153045.5-0500"));       // "2025-01-02T15:30:45.5-05:00"
 * toISO(parseDtm("20250102153045-0000"));         // "2025-01-02T15:30:45Z"
 * toISO(parseDtm("20230229"));                    // undefined: 2023 is not a leap year
 * toISO(parseDtm("20250102153045+2400"));         // undefined: no zone is 24 hours east
 * ```
 *
 * @deprecated Use `toISO(toDateParts(value))` from `@cosyte/dates`. This function is
 * removed in the next minor release.
 */
export function toISO(value: DtmParts | null | undefined): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (!value.valid || value.year === undefined) return undefined;
  if (!statesARealCalendarDate(value)) return undefined;

  let out = value.year.toString().padStart(4, "0");
  if (value.month !== undefined) {
    out += `-${pad2(value.month)}`;
    if (value.day !== undefined) {
      out += `-${pad2(value.day)}`;
      if (value.hour !== undefined) {
        out += `T${pad2(value.hour)}`;
        if (value.minute !== undefined) {
          out += `:${pad2(value.minute)}`;
          if (value.second !== undefined) {
            out += `:${pad2(value.second)}`;
            if (value.fractionalSeconds !== undefined) out += `.${value.fractionalSeconds}`;
          }
        }
      }
    }
  }

  if (value.hasTimezone && value.offsetMinutes !== undefined) {
    const total = value.offsetMinutes;
    if (total === 0) {
      out += "Z";
    } else {
      const abs = Math.abs(total);
      out += `${total < 0 ? "-" : "+"}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
    }
  }

  return out;
}

/**
 * Materialize an absolute-instant JS `Date` from a parsed HL7 datetime, ONLY
 * when the zone is determinate. Delegates to {@link dtmToDate}, so the rule is
 * the one this parser has always applied:
 *
 *  - the value carries an explicit offset: the exact instant from THAT offset,
 *    and `options.assumeOffsetMinutes` is ignored;
 *  - no offset and `assumeOffsetMinutes` supplied as a finite number: that
 *    offset is applied, including an explicit `0` meaning "treat this naive
 *    value as UTC";
 *  - no offset and no usable option: `undefined`. The host timezone is NEVER
 *    read and UTC is NEVER assumed.
 *
 * "Usable" is checked rather than assumed, because a published package is
 * called from JavaScript as well as from TypeScript. An options bag that is
 * `null`, or an `assumeOffsetMinutes` that is not a finite number, names no
 * zone: it answers `undefined` rather than coercing to one. A string `"0"`, a
 * `true` and an `[]` all multiply to a number in JavaScript, so a converter
 * that simply arithmetics them hands back an instant the caller never asked
 * for, and `0` in particular is silent UTC.
 *
 * The offset the VALUE states is held to the same account, one step earlier:
 * it wins outright over any assumption, so it is checked to be a zone before
 * it is allowed to win. A `hasTimezone` value whose `offsetMinutes` is a
 * string, a boolean, an array, `NaN` or a count of minutes a whole day or
 * more from UTC states no zone either, and coercing it would fabricate exactly
 * the confident instant this function exists to refuse.
 *
 * Components below the stated precision fill to their lowest legal value
 * (month to 1, day to 1, time to 0) FOR INSTANT CONSTRUCTION ONLY; the value's
 * stated precision is unchanged, and a later `toDateParts` or `toISO` on the same
 * value returns exactly what it returned before. A four-digit year below 100
 * stays that year: `0050` is year 50, never 1950.
 *
 * Returns `undefined` for an invalid value, an unresolvable zone, a value
 * whose stated components do not name a real calendar date or a real zone,
 * and for `undefined` / `null`. Never throws, for any input, on either
 * parameter. An impossible day is refused rather than rolled into the
 * following month, so no instant this returns is a day away from the value the
 * sender wrote.
 *
 * @example
 * ```ts
 * import { parseDtm, toDate } from "@cosyte/hl7";
 *
 * toDate(parseDtm("20250102"));                                  // undefined: refuses to guess
 * toDate(parseDtm("20250102"), { assumeOffsetMinutes: 0 })?.toISOString();
 * // "2025-01-02T00:00:00.000Z": the caller chose UTC
 * toDate(parseDtm("20250102153045-0500"))?.toISOString();
 * // "2025-01-02T20:30:45.000Z": exact, offset-derived
 * toDate(parseDtm("20240230"), { assumeOffsetMinutes: 0 });
 * // undefined: February has no 30th, and 1 March is not what was written
 * ```
 *
 * @deprecated Use `toInstant(toDateParts(value), { offsetMinutes })` from
 * `@cosyte/dates`. This function is removed in the next minor release.
 */
export function toDate(
  value: DtmParts | null | undefined,
  options?: ToDateOptions | null,
): Date | undefined {
  if (value === undefined || value === null) return undefined;
  if (!statesARealCalendarDate(value)) return undefined;

  // A stated offset wins outright and the assumption is ignored, so the guard
  // below must never reach a value that carries one. The guard above has
  // already established that this offset IS one: a value claiming a zone it
  // cannot name never gets this far, so winning outright is safe.
  if (value.hasTimezone) return dtmToDate(value, {});

  // `options?.` rather than a default parameter: a default fires for
  // `undefined` only, so `toDate(value, null)` would otherwise read a property
  // off `null` and throw.
  const assumed = options?.assumeOffsetMinutes;
  if (assumed === undefined) return dtmToDate(value, {});
  // `Number.isFinite` does not coerce, so a string, a boolean, an array and an
  // object are refused alongside `NaN` and the infinities.
  if (!Number.isFinite(assumed)) return undefined;
  return dtmToDate(value, { assumeOffsetMinutes: assumed });
}
