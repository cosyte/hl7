/**
 * Conformance-profile engine tests.
 *
 * Covers the four acceptance invariants directly:
 *   - **Never throws**: malformed profile / message yields findings, not an error.
 *   - **Valid ⇒ zero findings** (and the documented "not an attestation").
 *   - **No PHI in findings**: a finding names the locus + rule, never the value.
 *   - **Read-only**: validation never mutates the message.
 * plus the per-usage-code semantics, cardinality, length, value-set, per-rule
 * severity, and the fail-fast `defineConformanceProfile` gate.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  HL7_FINDING_CODES,
  Hl7ProfileDefinitionError,
  USAGE_CODES,
  defineConformanceProfile,
  parseHL7,
  usageOutcomes,
  validateAgainstProfile,
  type ConformanceFinding,
  type ConformanceProfile,
  type FieldRule,
  type SegmentRule,
  type UsageCode,
  type UsageCodeRegistryEntry,
  type UsageResolution,
} from "../src/index.js";

const FIX = join(import.meta.dirname, "fixtures", "conformance");
const readFix = (name: string): string => readFileSync(join(FIX, name), "utf8");
const readProfile = (name: string): ConformanceProfile =>
  JSON.parse(readFix(name)) as ConformanceProfile;

const MIN_PROFILE = readProfile("profile-adt-min.json");

describe("validateAgainstProfile: fixtures (roadmap accuracy bar)", () => {
  it("a conforming message produces ZERO findings", () => {
    const msg = parseHL7(readFix("adt-pass.hl7"));
    const result = validateAgainstProfile(msg, MIN_PROFILE);
    expect(result.profileName).toBe("example-adt-min");
    expect(result.findings).toEqual([]);
  });

  it("a missing Required field is one HL7_PROFILE_REQUIRED_ABSENT finding at the right locus", () => {
    const msg = parseHL7(readFix("adt-missing-required.hl7"));
    const { findings } = validateAgainstProfile(msg, MIN_PROFILE);
    expect(findings).toHaveLength(1);
    const [f] = findings;
    expect(f?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_REQUIRED_ABSENT);
    expect(f?.severity).toBe("error");
    expect(f?.locus).toMatchObject({ segment: "PID", field: 3 });
  });

  it("too many repetitions is a HL7_PROFILE_CARDINALITY finding", () => {
    const msg = parseHL7(readFix("adt-cardinality.hl7"));
    const { findings } = validateAgainstProfile(msg, MIN_PROFILE);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_CARDINALITY);
    expect(findings[0]?.locus).toMatchObject({ segment: "PID", field: 3 });
  });

  it("a code outside the supplied value set is a HL7_PROFILE_VALUE_NOT_IN_SET finding", () => {
    const msg = parseHL7(readFix("adt-value-not-in-set.hl7"));
    const { findings } = validateAgainstProfile(msg, MIN_PROFILE);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_VALUE_NOT_IN_SET);
    expect(findings[0]?.locus).toMatchObject({ segment: "PID", field: 8, component: 1 });
  });
});

describe("validateAgainstProfile: usage-code semantics", () => {
  const raw =
    "MSH|^~\\&|A|B|C|D|20260101||ADT^A01|MSG1|P|2.5\rEVN|A01|20260101\r" +
    "PID|1||MRN12345^^^H^MR||Doe^John||19800101|M";

  it("RE absent is NOT a violation; O absent is NOT a violation", () => {
    const msg = parseHL7(raw);
    const profile: ConformanceProfile = {
      name: "re-o",
      segments: [
        {
          segment: "PID",
          usage: "R",
          fields: [
            { field: 6, name: "Mother's Maiden Name", usage: "RE" },
            { field: 10, name: "Race", usage: "O" },
          ],
        },
      ],
    };
    expect(validateAgainstProfile(msg, profile).findings).toEqual([]);
  });

  it("C / CE presence is NOT evaluated (no predicate language): absent conditional is clean", () => {
    const msg = parseHL7(raw);
    const profile: ConformanceProfile = {
      name: "conditional",
      segments: [
        {
          segment: "PID",
          usage: "R",
          fields: [
            { field: 6, usage: "C" },
            { field: 10, usage: "CE" },
          ],
        },
      ],
    };
    expect(validateAgainstProfile(msg, profile).findings).toEqual([]);
  });

  it("X field present is HL7_PROFILE_NOT_PERMITTED", () => {
    const msg = parseHL7(raw);
    const profile: ConformanceProfile = {
      name: "x-field",
      segments: [{ segment: "PID", fields: [{ field: 8, name: "Sex", usage: "X" }] }],
    };
    const { findings } = validateAgainstProfile(msg, profile);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_NOT_PERMITTED);
    expect(findings[0]?.locus).toMatchObject({ segment: "PID", field: 8 });
  });

  it("R segment absent, X segment present, and segment cardinality all fire at segment level", () => {
    const msg = parseHL7(raw); // has MSH, EVN, PID: no PV1, no OBX
    const profile: ConformanceProfile = {
      name: "seg-level",
      segments: [
        { segment: "PV1", usage: "R" }, // absent → required-absent
        { segment: "PID", usage: "X" }, // present → not-permitted
        { segment: "EVN", cardinality: { min: 2, max: 3 } }, // 1 present, min 2 → cardinality
      ],
    };
    const { findings } = validateAgainstProfile(msg, profile);
    const codes = findings.map((f) => f.code);
    expect(codes).toContain(HL7_FINDING_CODES.HL7_PROFILE_REQUIRED_ABSENT);
    expect(codes).toContain(HL7_FINDING_CODES.HL7_PROFILE_NOT_PERMITTED);
    expect(codes).toContain(HL7_FINDING_CODES.HL7_PROFILE_CARDINALITY);
    // segment-level findings carry no `field`
    for (const f of findings) expect(f.locus.field).toBeUndefined();
  });

  it("a length overflow is a HL7_PROFILE_LENGTH finding; per-rule severity downgrades it", () => {
    const msg = parseHL7(raw); // MSH-10 control id = "MSG1" (length 4)
    const profile: ConformanceProfile = {
      name: "length",
      segments: [
        {
          segment: "MSH",
          fields: [{ field: 10, name: "Control ID", length: 2, severity: "warning" }],
        },
      ],
    };
    const { findings } = validateAgainstProfile(msg, profile);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_LENGTH);
    expect(findings[0]?.severity).toBe("warning");
  });

  it("value-set membership honours a non-default component", () => {
    const msg = parseHL7(raw); // PID-3.5 (identifier type code) = "MR"
    const profile: ConformanceProfile = {
      name: "component-vs",
      segments: [
        {
          segment: "PID",
          fields: [{ field: 3, name: "ID type", component: 5, valueSet: ["PI", "PN"] }],
        },
      ],
    };
    const { findings } = validateAgainstProfile(msg, profile);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_VALUE_NOT_IN_SET);
    expect(findings[0]?.locus).toMatchObject({ segment: "PID", field: 3, component: 5 });
  });
});

describe("validateAgainstProfile: never throws, read-only, PHI-safe", () => {
  it("never throws on a malformed profile: returns HL7_PROFILE_MALFORMED findings", () => {
    const msg = parseHL7("MSH|^~\\&|A|B|C|D|20260101||ADT^A01|M1|P|2.5");
    // A deliberately broken profile passed through `any`: the engine must not throw.
    const broken = {
      name: "",
      segments: [{ segment: "pid", usage: "NOPE", fields: [{ field: 0 }] }],
    };
    const result = validateAgainstProfile(msg, broken as unknown as ConformanceProfile);
    expect(result.findings.length).toBeGreaterThan(0);
    expect(result.findings.every((f) => f.code === HL7_FINDING_CODES.HL7_PROFILE_MALFORMED)).toBe(
      true,
    );
    expect(result.profileName).toBe("(unnamed profile)");
  });

  it("never throws when handed a non-object profile", () => {
    const msg = parseHL7("MSH|^~\\&|A|B|C|D|20260101||ADT^A01|M1|P|2.5");
    for (const junk of [null, undefined, 42, "x", []]) {
      const result = validateAgainstProfile(msg, junk as unknown as ConformanceProfile);
      expect(result.findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_MALFORMED);
    }
  });

  it("validation does not mutate the message (round-trip stable)", () => {
    const msg = parseHL7(readFix("adt-value-not-in-set.hl7"));
    const before = msg.toString();
    validateAgainstProfile(msg, MIN_PROFILE);
    expect(msg.toString()).toBe(before);
  });

  it("no finding message contains the offending field value (PHI safety)", () => {
    // The offending PID-8 value is "Q"; the MRN is "MRN12345". Neither the code
    // value nor the identifier may appear in any finding message.
    const msg = parseHL7(readFix("adt-value-not-in-set.hl7"));
    const wide: ConformanceProfile = {
      name: "wide",
      segments: [
        {
          segment: "PID",
          usage: "R",
          fields: [
            { field: 3, name: "MRN", usage: "R", length: 3, valueSet: ["MRN00000^^^H^MR"] },
            { field: 8, name: "Sex", valueSet: ["M", "F"] },
          ],
        },
      ],
    };
    const { findings } = validateAgainstProfile(msg, wide);
    expect(findings.length).toBeGreaterThan(0);
    for (const f of findings) {
      expect(f.message).not.toContain("MRN12345");
      // the bare code value "Q" must not be echoed
      expect(f.message).not.toMatch(/\bQ\b/u);
    }
  });
});

describe("defineConformanceProfile: fail-fast authoring gate", () => {
  it("returns the profile unchanged when well-formed", () => {
    const p = defineConformanceProfile(MIN_PROFILE);
    expect(p).toBe(MIN_PROFILE);
  });

  it("throws Hl7ProfileDefinitionError listing the defects when malformed", () => {
    expect(() => defineConformanceProfile({ name: "x", segments: [{ segment: "pid" }] })).toThrow(
      Hl7ProfileDefinitionError,
    );
  });

  it("the throw names the shape defect, never any message value", () => {
    try {
      defineConformanceProfile({
        name: "",
        segments: [{ segment: "PID", fields: [{ field: -1 }] }],
      });
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(Hl7ProfileDefinitionError);
      expect((err as Hl7ProfileDefinitionError).message).toContain("must be a positive");
    }
  });
});

// ---------------------------------------------------------------------------
// The wider usage vocabulary: the declared conditional, `B`, and the
// caller-supplied resolutions that apply a conditional's outcome.
// ---------------------------------------------------------------------------

/** A message carrying MSH, EVN and PID, with PID-8 (administrative sex) VALUED. */
const WITH_SEX =
  "MSH|^~\\&|A|B|C|D|20260101||ADT^A01|MSG1|P|2.5\rEVN|A01|20260101\r" +
  "PID|1||MRN12345^^^H^MR||Doe^John||19800101|M";

/** The same message with PID-8 ABSENT (empty). */
const WITHOUT_SEX =
  "MSH|^~\\&|A|B|C|D|20260101||ADT^A01|MSG1|P|2.5\rEVN|A01|20260101\r" +
  "PID|1||MRN12345^^^H^MR||Doe^John||19800101|";

/** The same message with PID-8 carrying THREE repetitions. */
const THREE_SEX_REPS =
  "MSH|^~\\&|A|B|C|D|20260101||ADT^A01|MSG1|P|2.5\rEVN|A01|20260101\r" +
  "PID|1||MRN12345^^^H^MR||Doe^John||19800101|M~F~U";

/** The same message with PID-8 carrying a single four-character value. */
const LONG_SEX =
  "MSH|^~\\&|A|B|C|D|20260101||ADT^A01|MSG1|P|2.5\rEVN|A01|20260101\r" +
  "PID|1||MRN12345^^^H^MR||Doe^John||19800101|MMMM";

/** MSH only: no EVN, no PID. */
const MSH_ONLY = "MSH|^~\\&|A|B|C|D|20260101||ADT^A01|MSG1|P|2.5";

/** A profile whose only rule is PID-8 with the given usage (plus extra constraints). */
const pid8Profile = (usage: unknown, extra: Record<string, unknown> = {}): ConformanceProfile =>
  ({
    name: "pid8",
    segments: [{ segment: "PID", fields: [{ field: 8, usage, ...extra }] }],
  }) as unknown as ConformanceProfile;

/** Validate with a resolution argument the type system would refuse. */
const validateWith = (
  raw: string,
  profile: ConformanceProfile,
  resolutions: unknown,
): readonly ConformanceFinding[] =>
  validateAgainstProfile(parseHL7(raw), profile, resolutions as readonly UsageResolution[])
    .findings;

const isProfileMalformed = (f: ConformanceFinding): boolean =>
  f.code === HL7_FINDING_CODES.HL7_PROFILE_MALFORMED;

describe("usage vocabulary: the exported registry (AC3, AC4, AC5)", () => {
  it("lists exactly the eight entries, the pin's six first and the two new ones after", () => {
    expect([...USAGE_CODES]).toEqual(["R", "RE", "C", "CE", "O", "X", "C(a/b)", "B"]);
    expect(USAGE_CODES).toHaveLength(8);
  });

  it("an add / remove / overwrite attempt leaves a subsequent read identical", () => {
    const before = [...USAGE_CODES];
    const mutable = USAGE_CODES as unknown as string[];
    const attempts = [
      (): void => {
        mutable.push("ZZ");
      },
      (): void => {
        mutable.pop();
      },
      (): void => {
        mutable[0] = "ZZ";
      },
    ];
    for (const attempt of attempts) {
      try {
        attempt();
      } catch {
        // The attempt MAY raise: the calling code's own strict-mode setting
        // decides that, not this package. The asserted observable is the read.
      }
    }
    expect([...USAGE_CODES]).toEqual(before);
    expect([...USAGE_CODES]).toEqual(["R", "RE", "C", "CE", "O", "X", "C(a/b)", "B"]);
  });

  it("is a vocabulary listing, not an accept-set: C(a/b) is listed and refused", () => {
    expect([...USAGE_CODES]).toContain("C(a/b)");
    expect([...USAGE_CODES]).not.toContain("C(RE/X)");
    expect(validateWith(WITH_SEX, pid8Profile("C(a/b)"), undefined).every(isProfileMalformed)).toBe(
      true,
    );
    expect(validateWith(WITH_SEX, pid8Profile("C(RE/X)"), undefined)).toEqual([]);
  });
});

describe("usage vocabulary: what a rule may declare (AC1, AC6)", () => {
  it("accepts all seven simple codes and a declared conditional on segment and field rules", () => {
    const profile = {
      name: "wide-vocabulary",
      segments: [
        { segment: "PID", usage: "R", fields: [{ field: 8, usage: "C(RE/X)" }] },
        { segment: "EVN", usage: "B" },
        { segment: "PV1", usage: "C(O/X)" },
        {
          segment: "OBX",
          usage: "O",
          fields: [
            { field: 1, usage: "R" },
            { field: 2, usage: "RE" },
            { field: 3, usage: "C" },
            { field: 4, usage: "CE" },
            { field: 5, usage: "O" },
            { field: 6, usage: "X" },
            { field: 7, usage: "B" },
          ],
        },
      ],
    } as unknown as ConformanceProfile;
    expect(() => defineConformanceProfile(profile)).not.toThrow();
    expect(validateAgainstProfile(parseHL7(WITH_SEX), profile).findings).toEqual([]);
  });

  it("records a declared conditional's outcomes as two separate simple codes", () => {
    const fieldRule = { field: 8, usage: "C(RE/X)" } as unknown as FieldRule;
    expect(usageOutcomes(fieldRule)).toEqual({ whenTrue: "RE", whenFalse: "X" });
    const segmentRule = { segment: "PID", usage: "C(R/B)" } as unknown as SegmentRule;
    expect(usageOutcomes(segmentRule)).toEqual({ whenTrue: "R", whenFalse: "B" });
  });

  it("reports NO outcomes, without throwing, for a simple or absent usage", () => {
    expect(usageOutcomes({ field: 8, usage: "R" } as unknown as FieldRule)).toBeUndefined();
    expect(usageOutcomes({ field: 8, usage: "B" } as unknown as FieldRule)).toBeUndefined();
    expect(usageOutcomes({ field: 8 })).toBeUndefined();
    expect(usageOutcomes({ segment: "PID" })).toBeUndefined();
    const junk: readonly unknown[] = [
      null,
      undefined,
      42,
      "R",
      [],
      { usage: 7 },
      { usage: "C(a/b)" },
    ];
    for (const value of junk) {
      expect(() => usageOutcomes(value as FieldRule)).not.toThrow();
      expect(usageOutcomes(value as FieldRule)).toBeUndefined();
    }
  });
});

describe("usage vocabulary: refusing what the grammar rejects (AC2, AC7, AC8, AC14, AC15)", () => {
  it("an undefined usage code is one HL7_PROFILE_MALFORMED finding naming its position, not the code", () => {
    const findings = validateWith(WITH_SEX, pid8Profile("RQ"), undefined);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_MALFORMED);
    expect(findings[0]?.severity).toBe("error");
    expect(findings[0]?.message).toContain('segment "PID" field 8 usage is not a usage code');
    expect(findings[0]?.message).not.toContain("RQ");
    expect(findings[0]?.locus).toMatchObject({ segment: "PID", field: 8 });
  });

  it("the literal C(a/b) on a rule is EXACTLY ONE finding, never two", () => {
    // The placeholder satisfies both "the reserved notation" and "an outcome
    // that is not a simple code". A rule declares ONE usage token, so a token
    // the grammar rejects is ONE defect however many ways it is wrong.
    const findings = validateWith(WITH_SEX, pid8Profile("C(a/b)"), undefined);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_MALFORMED);
    expect(findings[0]?.message).toContain('segment "PID" field 8 usage is not a usage code');
    expect(findings[0]?.message).not.toContain("C(a/b)");
  });

  it("a bad, nested, spaced or lower-case token is one finding that never echoes the token", () => {
    for (const token of ["C(C(R/X)/O)", "c(r/x)", "C(R / X)", "C(R/ZZ)", "C(R/X", "C(R/X/O)"]) {
      const findings = validateWith(WITH_SEX, pid8Profile(token), undefined);
      expect(findings, token).toHaveLength(1);
      expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_MALFORMED);
      expect(findings[0]?.message, token).toContain("usage is not a usage code");
      expect(findings[0]?.message, token).not.toContain(token);
    }
  });

  it("a malformed usage yields NO message-level finding", () => {
    // PID-20 would be a HL7_PROFILE_REQUIRED_ABSENT if the profile were trusted.
    const profile = {
      name: "malformed-plus-violation",
      segments: [
        {
          segment: "PID",
          fields: [
            { field: 8, usage: "RQ" },
            { field: 20, usage: "R" },
          ],
        },
      ],
    } as unknown as ConformanceProfile;
    const findings = validateWith(WITH_SEX, profile, undefined);
    expect(findings).toHaveLength(1);
    expect(findings.every(isProfileMalformed)).toBe(true);
  });

  it("an over-length token is not echoed, not even its first characters", () => {
    const garbage = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcd"; // 40 characters
    const token = `C(R/${garbage})`;
    const findings = validateWith(WITH_SEX, pid8Profile(token), undefined);
    expect(findings).toHaveLength(1);
    const message = findings[0]?.message ?? "";
    expect(message).toContain("usage is not a usage code");
    expect(message).not.toContain(garbage.slice(0, 4));
  });

  it("a non-string usage names the offending value's TYPE, never its content", () => {
    const findings = validateWith(WITH_SEX, pid8Profile(12_345_678), undefined);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_MALFORMED);
    expect(findings[0]?.message).toContain("number");
    expect(findings[0]?.message).not.toContain("12345678");
  });

  it("no finding message carries a value read from the message", () => {
    const findings = validateWith(WITH_SEX, pid8Profile("C(a/b)"), [
      { segment: "PID", field: 8, outcome: true },
    ]);
    expect(findings.length).toBeGreaterThan(0);
    for (const f of findings) {
      expect(f.message).not.toContain("MRN12345");
      expect(f.message).not.toContain("Doe");
      expect(f.message).not.toContain("19800101");
    }
  });
});

describe("declared conditionals: applying a caller-supplied outcome (AC1, AC9)", () => {
  it("a true resolution evaluates the rule exactly as its true outcome", () => {
    const findings = validateWith(WITHOUT_SEX, pid8Profile("C(R/X)"), [
      { segment: "PID", field: 8, outcome: true },
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_REQUIRED_ABSENT);
    expect(findings[0]?.locus).toMatchObject({ segment: "PID", field: 8 });
  });

  it("a false resolution evaluates the rule exactly as its false outcome", () => {
    const findings = validateWith(WITH_SEX, pid8Profile("C(R/X)"), [
      { segment: "PID", field: 8, outcome: false },
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_NOT_PERMITTED);
    expect(findings[0]?.locus).toMatchObject({ segment: "PID", field: 8 });
  });

  it("a resolved rule is findings-identical to the same rule declared with that outcome", () => {
    const cases = [
      ["C(R/X)", true, "R"],
      ["C(R/X)", false, "X"],
      ["C(RE/B)", true, "RE"],
      ["C(RE/B)", false, "B"],
    ] as const;
    for (const [token, outcome, plain] of cases) {
      for (const raw of [WITH_SEX, WITHOUT_SEX, THREE_SEX_REPS]) {
        const resolved = validateWith(raw, pid8Profile(token), [
          { segment: "PID", field: 8, outcome },
        ]);
        const direct = validateWith(raw, pid8Profile(plain), undefined);
        expect(resolved, `${token} ${String(outcome)}`).toEqual(direct);
      }
    }
  });

  it("a segment-rule resolution applies to EVERY occurrence of that segment", () => {
    const raw =
      "MSH|^~\\&|A|B|C|D|20260101||ADT^A01|MSG1|P|2.5\rOBX|1|NM|WBC^^LN||7.5\rOBX|2|NM|RBC^^LN||4.2";
    const profile = {
      name: "seg-resolution",
      segments: [{ segment: "OBX", usage: "C(X/O)", fields: [{ field: 1, usage: "R" }] }],
    } as unknown as ConformanceProfile;
    const findings = validateWith(raw, profile, [{ segment: "OBX", outcome: true }]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_NOT_PERMITTED);
    expect(findings[0]?.locus.field).toBeUndefined();
  });
});

describe("unresolved conditionals and B behave exactly as C (AC10, AC11)", () => {
  const unresolved = [
    ["C(R/X)", "an unresolved declared conditional"],
    ["B", "a Backward Compatible rule"],
  ] as const;

  // These fixtures declare a MAXIMUM and no minimum. They used to declare
  // `{ min: 1, max: 2 }`, which the profile-shape collector now refuses for any
  // declared usage other than R and RE: the methodology fixes a non-Required
  // element's minimum cardinality at 0 and names RE as its one exception, so
  // that pairing was never a profile an author could have meant. What each test
  // below asserts is unchanged; only the pairing it asserts it through is.
  // `conformance-components.test.ts` pins the refusal itself.
  for (const [token, label] of unresolved) {
    it(`${label} is findings-identical to the same rule declared C`, () => {
      for (const raw of [WITH_SEX, WITHOUT_SEX, THREE_SEX_REPS, LONG_SEX]) {
        for (const extra of [{}, { cardinality: { max: 2 } }, { length: 3 }]) {
          expect(validateWith(raw, pid8Profile(token, extra), undefined)).toEqual(
            validateWith(raw, pid8Profile("C", extra), undefined),
          );
        }
      }
    });

    it(`${label}: an absent element yields ZERO findings under a declared cardinality`, () => {
      const profile = pid8Profile(token, { cardinality: { max: 2 } });
      expect(validateWith(WITHOUT_SEX, profile, undefined)).toEqual([]);
    });

    it(`${label}: three repetitions yield exactly one HL7_PROFILE_CARDINALITY`, () => {
      const profile = pid8Profile(token, { cardinality: { max: 2 } });
      const findings = validateWith(THREE_SEX_REPS, profile, undefined);
      expect(findings).toHaveLength(1);
      expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_CARDINALITY);
    });

    it(`${label}: one over-long repetition yields exactly one HL7_PROFILE_LENGTH`, () => {
      const profile = pid8Profile(token, { cardinality: { max: 2 }, length: 3 });
      const findings = validateWith(LONG_SEX, profile, undefined);
      expect(findings).toHaveLength(1);
      expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_LENGTH);
    });
  }

  it("a B segment rule with a declared cardinality whose segment is absent yields zero findings", () => {
    const profile = {
      name: "b-segment",
      segments: [{ segment: "PV1", usage: "B", cardinality: { max: 1 } }],
    } as unknown as ConformanceProfile;
    expect(validateWith(WITH_SEX, profile, undefined)).toEqual([]);
  });
});

describe("resolutions: what is refused, and how many findings that is (AC12, AC13, AC20, AC21)", () => {
  it("a locus matching no declared rule is one finding at that locus", () => {
    const findings = validateWith(WITHOUT_SEX, pid8Profile("C(R/X)"), [
      { segment: "ZZZ", outcome: true },
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_MALFORMED);
    expect(findings[0]?.locus).toMatchObject({ segment: "ZZZ" });
  });

  it("a locus whose one declared rule is NOT a declared conditional is one finding", () => {
    const findings = validateWith(WITHOUT_SEX, pid8Profile("R"), [
      { segment: "PID", field: 8, outcome: true },
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_MALFORMED);
    expect(findings[0]?.locus).toMatchObject({ segment: "PID", field: 8 });
  });

  it("N duplicates at one locus are ONE finding however large N is, agreeing or not", () => {
    const outcomeSets = [
      [true, true],
      [true, false],
      [false, false, true, true, false],
    ];
    for (const outcomes of outcomeSets) {
      const findings = validateWith(
        WITHOUT_SEX,
        pid8Profile("C(R/X)"),
        outcomes.map((outcome) => ({ segment: "PID", field: 8, outcome })),
      );
      expect(findings, JSON.stringify(outcomes)).toHaveLength(1);
      expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_MALFORMED);
      expect(findings[0]?.locus).toMatchObject({ segment: "PID", field: 8 });
    }
  });

  it("a locus matching MORE THAN ONE declared rule is one finding at that locus", () => {
    const profile = {
      name: "two-obx-rules",
      segments: [
        { segment: "OBX", usage: "C(R/X)" },
        { segment: "OBX", usage: "O" },
      ],
    } as unknown as ConformanceProfile;
    const findings = validateWith(WITH_SEX, profile, [{ segment: "OBX", outcome: true }]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_MALFORMED);
    expect(findings[0]?.locus).toMatchObject({ segment: "OBX" });
    expect(findings[0]?.locus.field).toBeUndefined();
  });

  it("a locus both DUPLICATED and AMBIGUOUS is exactly one finding, the ambiguity one", () => {
    const profile = {
      name: "two-obx-conditionals",
      segments: [
        { segment: "OBX", usage: "C(R/X)" },
        { segment: "OBX", usage: "C(O/X)" },
      ],
    } as unknown as ConformanceProfile;
    const findings = validateWith(WITH_SEX, profile, [
      { segment: "OBX", outcome: true },
      { segment: "OBX", outcome: false },
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain("no single rule");
  });

  it("a locus both DUPLICATED and aimed at a NON-CONDITIONAL rule is exactly one finding", () => {
    // Two resolutions at PID-5, whose declared usage is `R`. The target is not a
    // declared conditional, which makes the resolution unusable whatever its
    // outcome and however often it was supplied: ONE finding, that one.
    const profile = {
      name: "pid5-required",
      segments: [{ segment: "PID", fields: [{ field: 5, usage: "R" }] }],
    } as unknown as ConformanceProfile;
    const findings = validateWith(WITH_SEX, profile, [
      { segment: "PID", field: 5, outcome: true },
      { segment: "PID", field: 5, outcome: false },
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_MALFORMED);
    expect(findings[0]?.locus).toMatchObject({ segment: "PID", field: 5 });
    expect(findings[0]?.message).toContain("not a declared conditional");
  });

  it("a resolution argument that is not a list is one finding at the profile sentinel", () => {
    const junk: readonly unknown[] = [
      "PID/8=true",
      null,
      42,
      true,
      { segment: "PID", field: 8, outcome: true },
    ];
    for (const value of junk) {
      const findings = validateWith(WITHOUT_SEX, pid8Profile("C(R/X)"), value);
      expect(findings, JSON.stringify(value)).toHaveLength(1);
      expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_MALFORMED);
      expect(findings[0]?.locus).toMatchObject({ segment: "(profile)" });
    }
  });

  it("a list member that is not a well-formed resolution is one finding at the sentinel", () => {
    const badMembers: readonly unknown[] = [
      "PID",
      null,
      42,
      [],
      {},
      { segment: "PID", field: 8 },
      { segment: 8, outcome: true },
      { segment: "", outcome: true },
      { segment: "PID", field: null, outcome: true },
      { segment: "PID", field: "8", outcome: true },
      { segment: "PID", field: [], outcome: true },
      { segment: "PID", field: 0, outcome: true },
      { segment: "PID", field: 1.5, outcome: true },
      { segment: "PID", field: 8, outcome: "ZQVYES" },
      { segment: "PID", field: 8, outcome: null },
    ];
    for (const member of badMembers) {
      const findings = validateWith(WITHOUT_SEX, pid8Profile("C(R/X)"), [member]);
      expect(findings, JSON.stringify(member)).toHaveLength(1);
      expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_MALFORMED);
      expect(findings[0]?.locus).toMatchObject({ segment: "(profile)" });
      expect(findings[0]?.message, JSON.stringify(member)).not.toContain("ZQVYES");
    }
  });

  it("a malformed resolution never degrades to 'no resolutions supplied'", () => {
    // The clean result this must NOT return: PID-8 is absent and unresolved, so
    // "no resolutions" would be zero findings for an element nothing checked.
    expect(validateWith(WITHOUT_SEX, pid8Profile("C(R/X)"), undefined)).toEqual([]);
    expect(validateWith(WITHOUT_SEX, pid8Profile("C(R/X)"), "PID/8=true")).toHaveLength(1);
  });

  it("shape defects come first, then resolution defects in supply order", () => {
    const profile = {
      name: "shape-and-resolutions",
      segments: [{ segment: "PID", fields: [{ field: 8, usage: "RQ" }] }],
    } as unknown as ConformanceProfile;
    const findings = validateWith(WITH_SEX, profile, [
      { segment: "ZZA", outcome: true },
      { segment: "ZZB", outcome: true },
    ]);
    expect(findings).toHaveLength(3);
    expect(findings.every(isProfileMalformed)).toBe(true);
    expect(findings.map((f) => f.locus.segment)).toEqual(["PID", "ZZA", "ZZB"]);
  });

  it("a bad locus supplied BEFORE an ill-typed member is reported BEFORE it", () => {
    // The two kinds are found by different checks (a member's shape, then its
    // locus), but they are ONE supply-ordered group: index 0 is reported first
    // whichever kind it is.
    const findings = validateWith(WITHOUT_SEX, pid8Profile("C(R/X)"), [
      { segment: "ZZA", outcome: true },
      42,
    ]);
    expect(findings).toHaveLength(2);
    expect(findings.every(isProfileMalformed)).toBe(true);
    expect(findings.map((f) => f.locus.segment)).toEqual(["ZZA", "(profile)"]);
  });

  it("resolution defects of both kinds interleave in supply order", () => {
    const findings = validateWith(WITHOUT_SEX, pid8Profile("C(R/X)"), [
      { segment: "ZZA", outcome: true },
      "junk",
      { segment: "ZZB", outcome: true },
    ]);
    expect(findings).toHaveLength(3);
    expect(findings.every(isProfileMalformed)).toBe(true);
    expect(findings.map((f) => f.locus.segment)).toEqual(["ZZA", "(profile)", "ZZB"]);
  });

  it("a locus is reported where it FIRST appears, not where its duplicate does", () => {
    // PID-8 is supplied at index 0 and again at index 3, so its ONE duplicate
    // finding stands at index 0's position: ahead of the ill-typed member at
    // index 1 and the bad locus at index 2.
    const findings = validateWith(WITHOUT_SEX, pid8Profile("C(R/X)"), [
      { segment: "PID", field: 8, outcome: true },
      42,
      { segment: "ZZB", outcome: true },
      { segment: "PID", field: 8, outcome: false },
    ]);
    expect(findings).toHaveLength(3);
    expect(findings.every(isProfileMalformed)).toBe(true);
    expect(findings.map((f) => f.locus.segment)).toEqual(["PID", "(profile)", "ZZB"]);
    expect(findings[0]?.locus.field).toBe(8);
    expect(findings[0]?.message).toContain("2 resolutions were supplied");
  });

  it("shape defects still precede an INTERLEAVED run of resolution defects", () => {
    const profile = {
      name: "shape-then-interleaved",
      segments: [{ segment: "PID", fields: [{ field: 8, usage: "RQ" }] }],
    } as unknown as ConformanceProfile;
    const findings = validateWith(WITH_SEX, profile, [
      { segment: "ZZA", outcome: true },
      42,
      { segment: "ZZB", outcome: true },
    ]);
    expect(findings).toHaveLength(4);
    expect(findings.every(isProfileMalformed)).toBe(true);
    expect(findings.map((f) => f.locus.segment)).toEqual(["PID", "ZZA", "(profile)", "ZZB"]);
  });

  it("N ill-typed members are N findings at the sentinel, one per member", () => {
    // The per-locus rule collapses defects at ONE locus. An ill-typed member has
    // no locus: `(profile)` is where a finding with none is hung, not a locus
    // these share, so three bad members stay three findings naming three indexes.
    const findings = validateWith(WITHOUT_SEX, pid8Profile("C(R/X)"), [42, "junk", null]);
    expect(findings).toHaveLength(3);
    expect(findings.every(isProfileMalformed)).toBe(true);
    expect(findings.every((f) => f.locus.segment === "(profile)")).toBe(true);
    expect(findings[0]?.message).toContain("resolutions[0]");
    expect(findings[1]?.message).toContain("resolutions[1]");
    expect(findings[2]?.message).toContain("resolutions[2]");
  });

  it("every resolution defect carries severity error", () => {
    const findings = validateWith(WITHOUT_SEX, pid8Profile("C(R/X)"), [
      { segment: "ZZZ", outcome: true },
      "junk",
    ]);
    expect(findings).toHaveLength(2);
    for (const f of findings) expect(f.severity).toBe("error");
  });

  it("a resolution segment that is not a segment name is refused by position, never echoed", () => {
    const long = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcd";
    const findings = validateWith(WITHOUT_SEX, pid8Profile("C(R/X)"), [
      { segment: long, outcome: true },
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.locus.segment).toBe("(profile)");
    expect(findings[0]?.message).toContain(
      "resolutions[0].segment must be a valid segment name ([A-Z][A-Z0-9]{2}).",
    );
    expect(findings[0]?.message).not.toContain(long.slice(0, 4));
  });
});

describe("the engine never throws for any resolution argument (AC16)", () => {
  it("returns a result for every shape of garbage", () => {
    const msg = parseHL7(WITH_SEX);
    const junk: readonly unknown[] = [
      undefined,
      null,
      "",
      "PID",
      0,
      Number.NaN,
      true,
      [],
      [null],
      [[]],
      [{ segment: "PID", field: Number.POSITIVE_INFINITY, outcome: true }],
      { length: 3 },
      new Map(),
      Symbol("x"),
      (): boolean => true,
    ];
    for (const value of junk) {
      const run = (): unknown =>
        validateAgainstProfile(msg, pid8Profile("C(R/X)"), value as readonly UsageResolution[]);
      expect(run).not.toThrow();
      const result = validateAgainstProfile(
        msg,
        pid8Profile("C(R/X)"),
        value as readonly UsageResolution[],
      );
      expect(Array.isArray(result.findings)).toBe(true);
    }
  });

  it("returns a result for a garbage profile AND a garbage resolution argument together", () => {
    const msg = parseHL7(WITH_SEX);
    expect(() =>
      validateAgainstProfile(
        msg,
        null as unknown as ConformanceProfile,
        "nope" as unknown as readonly UsageResolution[],
      ),
    ).not.toThrow();
  });
});

describe("the fail-fast gate refuses exactly what validation refuses (AC17, AC23)", () => {
  it("raises on a typo and names its position, never the token", () => {
    expect(() => defineConformanceProfile(pid8Profile("RQ"))).toThrow(Hl7ProfileDefinitionError);
    try {
      defineConformanceProfile(pid8Profile("RQ"));
      expect.unreachable("should have thrown");
    } catch (err) {
      const { message } = err as Hl7ProfileDefinitionError;
      expect(message).toContain('segment "PID" field 8 usage is not a usage code');
      expect(message).not.toContain("RQ");
    }
  });

  it("raises on every token the validation path refuses", () => {
    for (const token of ["RQ", "C(a/b)", "c(r/x)", "C(C(R/X)/O)", "C(R / X)"]) {
      expect(() => defineConformanceProfile(pid8Profile(token)), token).toThrow(
        Hl7ProfileDefinitionError,
      );
    }
    expect(() => defineConformanceProfile(pid8Profile(7))).toThrow(Hl7ProfileDefinitionError);
  });

  it("names EVERY usage defect it found, by position, echoing none of them", () => {
    const garbage = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcd";
    const long = `C(R/${garbage})`;
    const profile = {
      name: "many-defects",
      segments: [
        { segment: "PID", usage: "RQ", fields: [{ field: 8, usage: "c(r/x)" }] },
        { segment: "PV1", usage: long },
      ],
    } as unknown as ConformanceProfile;
    try {
      defineConformanceProfile(profile);
      expect.unreachable("should have thrown");
    } catch (err) {
      const { message } = err as Hl7ProfileDefinitionError;
      expect(message).toContain('segment "PID" usage is not a usage code');
      expect(message).toContain('segment "PID" field 8 usage is not a usage code');
      expect(message).toContain('segment "PV1" usage is not a usage code');
      expect(message).not.toContain("RQ");
      expect(message).not.toContain("c(r/x)");
      expect(message).not.toContain(garbage.slice(0, 4));
    }
  });

  it("does NOT raise on an omitted usage, and accepts every declarable token", () => {
    expect(() =>
      defineConformanceProfile({
        name: "omitted",
        segments: [{ segment: "PID", fields: [{ field: 8, length: 3 }] }],
      }),
    ).not.toThrow();
    for (const token of ["R", "RE", "C", "CE", "O", "X", "B", "C(RE/X)", "C(B/B)"]) {
      expect(() => defineConformanceProfile(pid8Profile(token)), token).not.toThrow();
    }
  });
});

describe("profile shapes this change must leave alone (AC18, AC19, AC22, AC23)", () => {
  it("an empty list of segment rules is zero findings and no throw", () => {
    const profile: ConformanceProfile = { name: "empty", segments: [] };
    expect(() => validateAgainstProfile(parseHL7(WITH_SEX), profile)).not.toThrow();
    expect(validateAgainstProfile(parseHL7(WITH_SEX), profile).findings).toEqual([]);
    expect(() => defineConformanceProfile(profile)).not.toThrow();
  });

  it("a segment rule with NO field rules is not a defect and still fires its own usage", () => {
    const profile: ConformanceProfile = {
      name: "fieldless",
      segments: [{ segment: "PID", usage: "R" }],
    };
    expect(() => defineConformanceProfile(profile)).not.toThrow();
    const { findings } = validateAgainstProfile(parseHL7(MSH_ONLY), profile);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_REQUIRED_ABSENT);
    expect(findings[0]?.locus).toMatchObject({ segment: "PID" });
  });

  it("an omitted usage is accepted and evaluated exactly as it was before", () => {
    const profile: ConformanceProfile = {
      name: "omitted-usage",
      segments: [{ segment: "PID", usage: "R", fields: [{ field: 8, length: 3 }] }],
    };
    expect(() => defineConformanceProfile(profile)).not.toThrow();
    expect(validateAgainstProfile(parseHL7(WITHOUT_SEX), profile).findings).toEqual([]);
    const { findings } = validateAgainstProfile(parseHL7(LONG_SEX), profile);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(HL7_FINDING_CODES.HL7_PROFILE_LENGTH);
  });

  it("absent, undefined and an empty list are the same argument", () => {
    const profile: ConformanceProfile = {
      name: "pin-vocabulary",
      segments: [
        { segment: "PV1", usage: "R" },
        { segment: "PID", usage: "X" },
        { segment: "EVN", cardinality: { min: 2, max: 3 } },
        {
          segment: "PID",
          fields: [
            { field: 3, usage: "R", length: 3 },
            { field: 8, usage: "RE", valueSet: ["M", "F"] },
            { field: 6, usage: "C" },
            { field: 10, usage: "O" },
            { field: 20 },
          ],
        },
      ],
    };
    const msg = parseHL7(WITH_SEX);
    const absent = validateAgainstProfile(msg, profile).findings;
    const undef = validateAgainstProfile(msg, profile, undefined).findings;
    const empty = validateAgainstProfile(msg, profile, []).findings;
    expect(absent.length).toBeGreaterThan(0);
    expect(undef).toEqual(absent);
    expect(empty).toEqual(absent);
  });
});

describe("the exported shapes are separate types (AC24)", () => {
  it("accepts a simple code, B, and a declared conditional where a usage is expected", () => {
    const simple: UsageCode = "R";
    const backward: UsageCode = "B";
    const conditional: UsageCode = "C(RE/X)";
    expect([simple, backward, conditional]).toEqual(["R", "B", "C(RE/X)"]);
  });

  it("rejects a typo and the placeholder at compile time", () => {
    // @ts-expect-error "RQ" is not a usage code a rule may declare
    const typo: UsageCode = "RQ";
    // @ts-expect-error the placeholder notation is a listing entry, never a declarable usage
    const placeholder: UsageCode = "C(a/b)";
    expect([typo, placeholder]).toEqual(["RQ", "C(a/b)"]);
  });

  it("does not type the registry as the type a rule's usage is declared with", () => {
    const entry: UsageCodeRegistryEntry = "C(a/b)";
    // @ts-expect-error a registry entry is not assignable where a rule usage is expected
    const asUsage: UsageCode = entry;
    expect(asUsage).toBe("C(a/b)");
  });

  it("neither exported shape widens to a bare string", () => {
    const loose: string = "anything";
    // @ts-expect-error the declarable-usage type is not a bare string
    const asUsage: UsageCode = loose;
    // @ts-expect-error the registry's element type is not a bare string either
    const asEntry: UsageCodeRegistryEntry = loose;
    expect([asUsage, asEntry]).toEqual(["anything", "anything"]);
  });
});

// ---------------------------------------------------------------------------
// The NO-PREDICATE path, pinned where it already lived. Condition predicates
// arrived after everything above, and every expectation above is deliberately
// untouched: a rule that declares no predicate has to behave exactly as it did
// before predicates existed, and a suite that was edited to agree with a new
// behaviour cannot say so. These add to it instead.
// ---------------------------------------------------------------------------

describe("a rule with NO condition predicate is untouched by predicates existing", () => {
  const NO_PRESENCE_EVALUATION = ["C", "CE", "B", "C(R/X)", "C(RE/X)"] as const;

  for (const token of NO_PRESENCE_EVALUATION) {
    it(`${token} with no predicate still has its presence NOT evaluated`, () => {
      for (const raw of [WITH_SEX, WITHOUT_SEX, THREE_SEX_REPS, LONG_SEX, MSH_ONLY]) {
        expect(validateWith(raw, pid8Profile(token), undefined), `${token} presence`).toEqual([]);
      }
    });

    it(`${token} with no predicate still applies every OTHER constraint`, () => {
      // Three repetitions against a max of 2, and one four-character value
      // against a max of 3: both still fire, exactly as they did before. The
      // cardinality declares no minimum, because none of these tokens is R or
      // RE and the collector now refuses a positive minimum on the rest.
      expect(
        validateWith(
          THREE_SEX_REPS,
          pid8Profile(token, { cardinality: { max: 2 } }),
          undefined,
        ).map((f) => f.code),
        `${token} cardinality`,
      ).toEqual([HL7_FINDING_CODES.HL7_PROFILE_CARDINALITY]);
      expect(
        validateWith(LONG_SEX, pid8Profile(token, { length: 3 }), undefined).map((f) => f.code),
        `${token} length`,
      ).toEqual([HL7_FINDING_CODES.HL7_PROFILE_LENGTH]);
      expect(
        validateWith(LONG_SEX, pid8Profile(token, { valueSet: ["M", "F", "U"] }), undefined).map(
          (f) => f.code,
        ),
        `${token} value set`,
      ).toEqual([HL7_FINDING_CODES.HL7_PROFILE_VALUE_NOT_IN_SET]);
    });
  }

  it("a caller-supplied resolution still selects the outcome for a predicate-free rule", () => {
    expect(
      validateWith(WITHOUT_SEX, pid8Profile("C(R/X)"), [
        { segment: "PID", field: 8, outcome: true },
      ]).map((f) => f.code),
    ).toEqual([HL7_FINDING_CODES.HL7_PROFILE_REQUIRED_ABSENT]);
    expect(
      validateWith(WITH_SEX, pid8Profile("C(R/X)"), [
        { segment: "PID", field: 8, outcome: false },
      ]).map((f) => f.code),
    ).toEqual([HL7_FINDING_CODES.HL7_PROFILE_NOT_PERMITTED]);
  });

  it("a resolution is still refused where it always was, with a predicate nowhere in sight", () => {
    // Targets a rule whose usage is not a declared conditional.
    expect(
      validateWith(WITHOUT_SEX, pid8Profile("R"), [
        { segment: "PID", field: 8, outcome: true },
      ]).every(isProfileMalformed),
    ).toBe(true);
    // Duplicated at one locus.
    expect(
      validateWith(WITHOUT_SEX, pid8Profile("C(R/X)"), [
        { segment: "PID", field: 8, outcome: true },
        { segment: "PID", field: 8, outcome: true },
      ]),
    ).toHaveLength(1);
  });

  it("a whole profile drawn from the pin's vocabulary validates to the same findings", () => {
    // A profile using nothing this change added, run over the fixture corpus:
    // if predicates had leaked into the no-predicate path, this is where it
    // would show, because every usage code and every constraint is exercised.
    const profile = {
      name: "pin-vocabulary",
      segments: [
        { segment: "MSH", usage: "R", fields: [{ field: 10, usage: "R" }] },
        {
          segment: "PID",
          usage: "R",
          cardinality: { min: 1, max: 1 },
          fields: [
            { field: 3, usage: "R", cardinality: { min: 1, max: 1 } },
            { field: 5, usage: "RE" },
            { field: 7, usage: "C" },
            { field: 8, usage: "CE", valueSet: ["M", "F", "U"], length: 1 },
            { field: 20, usage: "B" },
            { field: 30, usage: "X" },
          ],
        },
        { segment: "EVN", usage: "O" },
        { segment: "ZZZ", usage: "X" },
      ],
    } as unknown as ConformanceProfile;
    for (const raw of [WITH_SEX, WITHOUT_SEX, THREE_SEX_REPS, LONG_SEX]) {
      const findings = validateWith(raw, profile, undefined);
      // Nothing here can produce the new code: no rule declares a predicate.
      expect(
        findings.some((f) => f.code === HL7_FINDING_CODES.HL7_PROFILE_CONDITION_UNEVALUATABLE),
        raw,
      ).toBe(false);
    }
    expect(validateWith(WITH_SEX, profile, undefined)).toEqual([]);
    expect(validateWith(LONG_SEX, profile, undefined).map((f) => f.code)).toEqual([
      HL7_FINDING_CODES.HL7_PROFILE_LENGTH,
      HL7_FINDING_CODES.HL7_PROFILE_VALUE_NOT_IN_SET,
    ]);
  });

  it("the fail-fast gate still accepts a profile that declares no predicate", () => {
    for (const token of NO_PRESENCE_EVALUATION) {
      expect(() => defineConformanceProfile(pid8Profile(token))).not.toThrow();
    }
  });
});

describe("a bare value-set rule is untouched by coding-system bindings existing", () => {
  /** A profile whose only rule is the bare-array value-set form: no binding anywhere. */
  const BARE: ConformanceProfile = {
    name: "bare-value-set",
    segments: [{ segment: "PID", fields: [{ field: 8, valueSet: ["M", "F", "U"], length: 1 }] }],
  };

  it("produces exactly the codes, messages, severities and order it always did", () => {
    // PID-8 is "MMMM": too long AND not in the set, in that order.
    const findings = validateWith(LONG_SEX, BARE, undefined);
    expect(findings.map((f) => f.code)).toEqual([
      HL7_FINDING_CODES.HL7_PROFILE_LENGTH,
      HL7_FINDING_CODES.HL7_PROFILE_VALUE_NOT_IN_SET,
    ]);
    expect(findings.map((f) => f.severity)).toEqual(["error", "error"]);
    expect(findings[0]?.message).toBe(
      "PID-8 rep 0 component 1 value length 4 exceeds the declared maximum of 1.",
    );
    expect(findings[1]?.message).toBe(
      "PID-8 rep 0 component 1 value is not in the profile value set (3 permitted code(s)).",
    );
    expect(findings.map((f) => f.locus)).toEqual([
      { segment: "PID", field: 8, component: 1, repetition: 0, occurrence: 0 },
      { segment: "PID", field: 8, component: 1, repetition: 0, occurrence: 0 },
    ]);
  });

  it("emits no coding-system finding for ANY message in the corpus", () => {
    for (const raw of [WITH_SEX, WITHOUT_SEX, THREE_SEX_REPS, LONG_SEX, MSH_ONLY]) {
      expect(
        validateWith(raw, BARE, undefined).some(
          (f) => f.code === HL7_FINDING_CODES.HL7_PROFILE_CODING_SYSTEM_MISMATCH,
        ),
        raw,
      ).toBe(false);
    }
  });

  it("a coded field whose coding-system component is plainly wrong still validates clean", () => {
    // This is the false negative the binding exists to close, and the point of
    // the test is that WITHOUT a binding it stays exactly as it was: a bare
    // value-set rule has no opinion about provenance, and gains none.
    const raw =
      "MSH|^~\\&|LAB|MAIN|EHR|REF|20260101||ORU^R01|MSG1|P|2.5\rOBX|1|NM|WBC^White^SCT||7.5";
    const profile: ConformanceProfile = {
      name: "bare-coded",
      segments: [{ segment: "OBX", fields: [{ field: 3, valueSet: ["WBC", "RBC"] }] }],
    };
    expect(validateWith(raw, profile, undefined)).toEqual([]);
  });

  it("the fail-fast gate still accepts the bare form", () => {
    expect(() => defineConformanceProfile(BARE)).not.toThrow();
  });
});

describe("a field rule that declares no component rules is untouched by component rules existing", () => {
  // Declaring component rules is what CLOSES a field's component set, so a rule
  // that declares none declares no depth: undeclared-content detection has
  // nothing to measure against and can never fire for it. That is the boundary
  // the whole check rests on, so it is asserted rather than assumed.
  const MULTI_COMPONENT = [
    "MSH|^~\\&|A|B|C|D|20260101||ADT^A01|MSG1|P|2.5",
    // PID-3 carries five components and PID-5 carries three: a rule declaring
    // no components sees all of them and has an opinion about none.
    "PID|1||MRN12345^^^H^MR||Doe^John^Q||19800101|M",
  ].join("\r");
  const BARE_VALUE_SET: ConformanceProfile = {
    name: "bare-value-set",
    segments: [{ segment: "PID", fields: [{ field: 8, valueSet: ["M", "F", "U"], length: 1 }] }],
  };
  // An EMPTY `components` list carries no component rule, so the rule declares
  // none: "declares no component rules" is a statement about the RULES, not
  // about the key being absent. Reading `[]` as a declaration of depth ZERO
  // would make every non-empty component undeclared content, which is the
  // false-positive storm the check is scoped to avoid, and `[]` is reachable
  // with no cast at all (a list built by a filter, or read from configuration).
  const EMPTY_COMPONENTS: ConformanceProfile = {
    name: "empty-components",
    segments: [{ segment: "PID", fields: [{ field: 3, usage: "R", components: [] }] }],
  };
  /** The same rule with the member left out: the behaviour `[]` has to match. */
  const NO_COMPONENTS_KEY: ConformanceProfile = {
    name: "empty-components",
    segments: [{ segment: "PID", fields: [{ field: 3, usage: "R" }] }],
  };

  it("emits no HL7_PROFILE_UNDECLARED_CONTENT for ANY message in the corpus", () => {
    for (const raw of [
      WITH_SEX,
      WITHOUT_SEX,
      THREE_SEX_REPS,
      LONG_SEX,
      MSH_ONLY,
      MULTI_COMPONENT,
    ]) {
      for (const profile of [
        MIN_PROFILE,
        BARE_VALUE_SET,
        pid8Profile("R"),
        pid8Profile("X"),
        EMPTY_COMPONENTS,
      ]) {
        expect(
          validateWith(raw, profile, undefined).some(
            (f) => f.code === HL7_FINDING_CODES.HL7_PROFILE_UNDECLARED_CONTENT,
          ),
          raw,
        ).toBe(false);
      }
    }
  });

  it("a field carrying content in every component validates clean against a rule with no components", () => {
    const profile: ConformanceProfile = {
      name: "no-component-rules",
      // `component: 3` names where the value-set check READS; it declares no
      // component rule and closes nothing.
      segments: [
        { segment: "PID", fields: [{ field: 3, usage: "R", component: 3 }, { field: 5 }] },
      ],
    };
    expect(validateWith(MULTI_COMPONENT, profile, undefined)).toEqual([]);
  });

  it("an EMPTY `components` list declares no component rules, so nothing fires", () => {
    expect(validateWith(MULTI_COMPONENT, EMPTY_COMPONENTS, undefined)).toEqual([]);
  });

  it("an EMPTY list and an omitted one are findings-identical, across the corpus", () => {
    for (const raw of [WITH_SEX, WITHOUT_SEX, THREE_SEX_REPS, MSH_ONLY, MULTI_COMPONENT]) {
      expect(validateWith(raw, EMPTY_COMPONENTS, undefined), raw).toEqual(
        validateWith(raw, NO_COMPONENTS_KEY, undefined),
      );
    }
  });

  it("an EMPTY list fires nothing across every repetition and every occurrence either", () => {
    // Two PID occurrences, two repetitions each, four components each: the
    // shape that would render 16 findings from a rule constraining nothing.
    const raw = [
      "MSH|^~\\&|A|B|C|D|20260101||ADT^A01|MSG1|P|2.5",
      "PID|1||MRN12345^^^H~MRN67890^^^H||Doe^John^Q",
      "PID|2||MRN22222^^^H~MRN33333^^^H||Roe^Jane^Q",
    ].join("\r");
    expect(validateWith(raw, EMPTY_COMPONENTS, undefined)).toEqual([]);
  });

  it("an EMPTY list is accepted at profile-definition time, exactly as an omitted one is", () => {
    expect(() => defineConformanceProfile(EMPTY_COMPONENTS)).not.toThrow();
    expect(
      validateWith(MULTI_COMPONENT, EMPTY_COMPONENTS, undefined).some(isProfileMalformed),
    ).toBe(false);
  });

  it("the fixture corpus produces exactly the findings it always did", () => {
    expect(validateAgainstProfile(parseHL7(readFix("adt-pass.hl7")), MIN_PROFILE).findings).toEqual(
      [],
    );
    for (const [fixture, code] of [
      ["adt-missing-required.hl7", HL7_FINDING_CODES.HL7_PROFILE_REQUIRED_ABSENT],
      ["adt-cardinality.hl7", HL7_FINDING_CODES.HL7_PROFILE_CARDINALITY],
      ["adt-value-not-in-set.hl7", HL7_FINDING_CODES.HL7_PROFILE_VALUE_NOT_IN_SET],
    ] as const) {
      const findings = validateAgainstProfile(parseHL7(readFix(fixture)), MIN_PROFILE).findings;
      expect(
        findings.map((f) => f.code),
        fixture,
      ).toEqual([code]);
    }
  });
});

describe("a profile that declares no level is untouched by levels existing", () => {
  // A level is a CLAIM plus its gate, and a profile authored before the
  // declaration existed makes no claim. So every such profile must produce
  // exactly the findings it produced before, for every message: the level is
  // additive or it is a regression, and there is no third option. The fixture
  // profile and every inline profile in this file declare no level, so the
  // sweep below is the whole corpus this suite already pins.
  const CORPUS = [WITH_SEX, WITHOUT_SEX, THREE_SEX_REPS, LONG_SEX, MSH_ONLY];
  const PROFILES: readonly ConformanceProfile[] = [
    MIN_PROFILE,
    pid8Profile("R"),
    pid8Profile("RE"),
    pid8Profile("C"),
    pid8Profile("CE"),
    pid8Profile("O"),
    pid8Profile("X"),
    pid8Profile("B"),
    pid8Profile("C(RE/X)"),
    pid8Profile("R", { valueSet: ["M", "F", "U"], length: 1 }),
  ];

  it("every profile x message pair in the corpus is assessed as constrainable", () => {
    for (const raw of CORPUS) {
      for (const profile of PROFILES) {
        expect(validateAgainstProfile(parseHL7(raw), profile).level, raw).toBe("constrainable");
      }
    }
  });

  it("declaring constrainable explicitly changes not one finding", () => {
    for (const raw of CORPUS) {
      for (const profile of PROFILES) {
        const declared: ConformanceProfile = { ...profile, level: "constrainable" };
        expect(validateAgainstProfile(parseHL7(raw), declared).findings, raw).toEqual(
          validateAgainstProfile(parseHL7(raw), profile).findings,
        );
      }
    }
  });

  it("the fixture corpus still produces exactly the findings it always did, and echoes constrainable", () => {
    const pass = validateAgainstProfile(parseHL7(readFix("adt-pass.hl7")), MIN_PROFILE);
    expect(pass.findings).toEqual([]);
    expect(pass.level).toBe("constrainable");
    for (const [fixture, code] of [
      ["adt-missing-required.hl7", HL7_FINDING_CODES.HL7_PROFILE_REQUIRED_ABSENT],
      ["adt-cardinality.hl7", HL7_FINDING_CODES.HL7_PROFILE_CARDINALITY],
      ["adt-value-not-in-set.hl7", HL7_FINDING_CODES.HL7_PROFILE_VALUE_NOT_IN_SET],
    ] as const) {
      const result = validateAgainstProfile(parseHL7(readFix(fixture)), MIN_PROFILE);
      expect(
        result.findings.map((f) => f.code),
        fixture,
      ).toEqual([code]);
      expect(result.level, fixture).toBe("constrainable");
    }
  });
});
