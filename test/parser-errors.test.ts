import { describe, expect, it } from "vitest";

import {
  HL7_FATAL_CODES,
  type FatalCode,
  Hl7ParseError,
  ProfileDefinitionError,
} from "../src/parser/errors.js";

describe("parser/errors: fatal codes + error classes", () => {
  it("HL7_FATAL_CODES has exactly 4 locked entries with matching key/value strings", () => {
    const entries = Object.entries(HL7_FATAL_CODES);
    expect(entries).toHaveLength(4);
    expect(Object.keys(HL7_FATAL_CODES).sort()).toEqual([
      "HL7_EMPTY_INPUT",
      "HL7_INVALID_ENCODING_CHARACTERS",
      "HL7_MSH_TOO_SHORT",
      "HL7_NO_MSH_SEGMENT",
    ]);
    for (const [k, v] of entries) expect(k).toBe(v);
  });

  it("Hl7ParseError exposes its fields, an empty snippet, and is instanceof Error", () => {
    const err = new Hl7ParseError("HL7_EMPTY_INPUT", "input empty", { segmentIndex: 0 });
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(Hl7ParseError);
    expect(err.name).toBe("Hl7ParseError");
    expect(err.code).toBe("HL7_EMPTY_INPUT");
    expect(err.message).toBe("input empty");
    expect(err.position.segmentIndex).toBe(0);
    expect(err.snippet).toBe("");
  });

  it("FatalCode narrowing rejects made-up strings at compile time", () => {
    // @ts-expect-error "FOO" is not a FatalCode
    const bad: FatalCode = "FOO";
    expect(bad).toBeDefined();
  });

  it("ProfileDefinitionError is an Error subclass with a stable name", () => {
    const err = new ProfileDefinitionError(
      "HL7_PROFILE_INVALID_OPTIONS",
      "bad profile",
      "myProfile",
    );
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(ProfileDefinitionError);
    expect(err.name).toBe("ProfileDefinitionError");
    expect(err.message).toBe("bad profile");
    expect(err.profileName).toBe("myProfile");
    expect(err.code).toBe("HL7_PROFILE_INVALID_OPTIONS");
  });
});
