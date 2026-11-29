/**
 * The returned model is frozen at each level it freezes (the segment list, the warnings, the
 * wrapper lists, the helper views), and an edit returns a new message. `immutabilityProperty`
 * tries one mutation per level on each generated message and fails when the message's state
 * changed. The nodes under a segment are not frozen, for the measured cost recorded in
 * `src/model/freeze.ts`.
 */

import { immutabilityProperty } from "@cosyte/test-utils";
import { describe, expect, it } from "vitest";

import { type Hl7Message, parseHL7 } from "../../src/index.js";

import { specCleanMessageRaw } from "./_arbitraries.js";

type Writable = Record<string, unknown>;

/** Everything a caller reads off the tree, by value. */
function snapshot(msg: Hl7Message): unknown {
  return {
    text: msg.toString(),
    version: msg.version,
    warnings: msg.warnings.map((w) => [w.code, w.message, { ...w.position }]),
    segments: msg.rawSegments.length,
    names: msg.allSegments().map((s) => s.type),
    meta: JSON.stringify(msg.meta),
  };
}

const levels: readonly (readonly [string, (msg: Hl7Message) => unknown])[] = [
  ["the segment list", (msg) => (msg.rawSegments as unknown[]).pop()],
  ["the warnings", (msg) => (msg.warnings as unknown[]).push({ code: "X" })],
  ["the wrapper list", (msg) => (msg.allSegments() as unknown[]).pop()],
  ["the header view", (msg) => ((msg.meta as unknown as Writable)["controlId"] = "CHANGED")],
  [
    "a nested view",
    (msg) => {
      const ts = msg.meta.timestamp as unknown as Writable | undefined;
      if (ts !== undefined) ts["raw"] = "CHANGED";
    },
  ],
  ["an edit", (msg) => msg.withField("MSH.3", "CHANGED").withSegment("NTE", ["", "x"])],
  ["a removal", (msg) => msg.withoutSegment("PID", { all: true })],
];

describe("property: the parsed model is frozen at every level", () => {
  it.each(levels)("%s cannot be changed", (_, mutate) => {
    immutabilityProperty<Hl7Message>({
      arbitrary: specCleanMessageRaw(),
      parse: (raw) => parseHL7(raw),
      mutate,
      getSnapshot: snapshot,
    });
  });

  it("an edit returns a new message holding the change", () => {
    const raw = "MSH|^~\\&|A|B|C|D|20260101||ADT^A01|1|P|2.5\rPID|1||MRN1";
    const msg = parseHL7(raw);
    const next = msg.withField("PID.3", "MRN2");
    expect(next).not.toBe(msg);
    expect(next.get("PID.3")).toBe("MRN2");
    expect(msg.get("PID.3")).toBe("MRN1");
    expect(Object.isFrozen(next.rawSegments)).toBe(true);
  });
});
