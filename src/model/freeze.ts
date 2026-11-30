/**
 * What a message freezes, and how. The segment list, the warnings, the wrapper lists and every
 * helper view are frozen. The nodes of the raw tree under a segment (its fields, repetitions,
 * components and subcomponent arrays) are not: freezing each one as it is built measured +151% to
 * +302% on `parseHL7(text, { lazy: false })` for messages of 280 B to 32 KiB, and +57% on a lazy
 * parse that reads the usual segments (`bench/parse.bench.mjs`, base against head, 12 interleaved
 * rounds). Freezing the list, the warnings and the views measured within +6% on the same cases.
 * Every edit builds new nodes along the path it changes and returns a new message, so no edit
 * through the API changes a node a reader holds.
 */

import { type RawField, type RawSegment } from "../parser/types.js";

/**
 * A frozen copy of a segment list.
 *
 * @example
 * ```ts
 * Object.isFrozen(freezeSegments([])); // true
 * ```
 *
 * @internal
 */
export function freezeSegments(segments: readonly RawSegment[]): readonly RawSegment[] {
  // Each entry is read once, into a list of our own: an array a caller built can answer a second
  // read differently, and the message must hold what the first read found.
  const out: RawSegment[] = [];
  for (let i = 0; i < segments.length; i++) {
    out.push(segments[i] as RawSegment);
  }
  return Object.freeze(out);
}

/**
 * A copy of a field a caller passed in, so freezing the message's copy leaves the caller's object
 * as it was.
 *
 * @example
 * ```ts
 * const mine = { repetitions: [], isNull: false };
 * copyField(mine) === mine; // false
 * ```
 *
 * @internal
 */
export function copyField(field: RawField): RawField {
  return {
    isNull: field.isNull,
    repetitions: field.repetitions.map((rep) => ({
      components: rep.components.map((comp) => ({ subcomponents: comp.subcomponents.slice() })),
    })),
  };
}

/**
 * Freeze a helper view and every plain object and array under it. A class instance it holds (a
 * `Segment`, a `Date`) is left as it is, and so is anything already visited.
 *
 * @example
 * ```ts
 * Object.isFrozen(deepFreezeView({ name: { family: "Doe" } }).name); // true
 * ```
 *
 * @internal
 */
export function deepFreezeView<T>(value: T): T {
  freezeView(value, new Set());
  return value;
}

/** The walk behind {@link deepFreezeView}. @internal */
function freezeView(value: unknown, seen: Set<object>): void {
  if (typeof value !== "object" || value === null || seen.has(value)) return;
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== Array.prototype && proto !== null) return;
  seen.add(value);
  for (const key of Object.keys(value)) freezeView((value as Record<string, unknown>)[key], seen);
  Object.freeze(value);
}
