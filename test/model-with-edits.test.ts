/**
 * The edits that return a new message: each leaves the message it is called on as it was, and the
 * copy keeps the profile, the custom segments and the segment overrides the original was read with.
 */

import { describe, expect, it } from "vitest";

import { defineHl7Profile, parseHL7, type RawField } from "../src/index.js";
import { copyField, deepFreezeView } from "../src/model/freeze.js";

const RAW =
  "MSH|^~\\&|A|B|C|D|20260101||ADT^A01|MSG1|P|2.5\rPID|1||MRN12345^^^HOSP^MR||Doe^Jane\rZPI|1|SITE7";

describe("withComposite", () => {
  it("returns a copy holding the composite and leaves the original", () => {
    const msg = parseHL7(RAW);
    const next = msg.withComposite("PID.5", "XPN", { familyName: "Roe", givenName: "Sam" });
    expect(next.get("PID.5.1")).toBe("Roe");
    expect(msg.get("PID.5.1")).toBe("Doe");
  });
});

describe("a copy keeps what the original was read with", () => {
  const profile = defineHl7Profile({
    name: "site",
    customSegments: { ZPI: { fields: { site: 2 } } },
    segmentOverrides: { PID: { fields: { siteMrn: 3 } } },
  });

  it("keeps the profile, its custom segments and its overrides", () => {
    const msg = parseHL7(RAW, profile);
    const next = msg.withField("PID.8", "F");
    expect(next.profile).toEqual(msg.profile);
    expect(next.part("ZPI")?.get("site")?.value).toBe("SITE7");
    expect(next.part("PID")?.get("siteMrn")?.value).toBe("MRN12345");
    expect(next.warnings).toEqual(msg.warnings);
  });
});

describe("withSegment copies a field it is handed", () => {
  it("leaves the caller's field unfrozen and unchanged", () => {
    const mine: RawField = {
      repetitions: [{ components: [{ subcomponents: ["note"] }] }],
      isNull: false,
    };
    const next = parseHL7(RAW).withSegment("NTE", ["1", mine]);
    expect(next.get("NTE.2")).toBe("note");
    expect(Object.isFrozen(mine)).toBe(false);
    expect(copyField(mine)).toEqual(mine);
    expect(copyField(mine)).not.toBe(mine);
  });
});

describe("deepFreezeView", () => {
  it("freezes plain objects and arrays, and leaves class instances and visited nodes", () => {
    class Held {
      public value = 1;
    }
    const held = new Held();
    const bare = Object.create(null) as Record<string, unknown>;
    bare["x"] = { y: 1 };
    const shared = { z: 1 };
    const view = deepFreezeView({ held, bare, list: [shared, shared] });
    expect(Object.isFrozen(view)).toBe(true);
    expect(Object.isFrozen(view.list)).toBe(true);
    expect(Object.isFrozen(shared)).toBe(true);
    expect(Object.isFrozen(bare)).toBe(true);
    expect(Object.isFrozen(bare["x"])).toBe(true);
    expect(Object.isFrozen(held)).toBe(false);
  });
});
