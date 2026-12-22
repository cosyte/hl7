/**
 * `defineHl7Profile` refuses a value it cannot print with its own error, never with the `TypeError`
 * that printing the value throws.
 */

import { describe, expect, it } from "vitest";

import {
  defineHl7Profile,
  Hl7ProfileDefinitionError,
  type DefineHl7ProfileOptions,
} from "../src/index.js";

/** Values `JSON.stringify` throws on, each with how a refusal shows it. */
const cyclic: Record<string, unknown> = {};
cyclic["self"] = cyclic;
const UNPRINTABLE: readonly (readonly [string, unknown, string])[] = [
  ["a BigInt", 1n, "[unprintable bigint]"],
  ["an object that contains itself", cyclic, "[unprintable object]"],
  [
    "an object whose conversion throws",
    {
      toJSON: (): never => {
        throw new Error("no text form");
      },
    },
    "[unprintable object]",
  ],
];

/** The error a definition throws, whatever its class. */
function thrownBy(opts: unknown): unknown {
  try {
    defineHl7Profile(opts as DefineHl7ProfileOptions);
  } catch (error) {
    return error;
  }
  return expect.unreachable("the definition was accepted");
}

function refusal(opts: unknown): Hl7ProfileDefinitionError {
  const error = thrownBy(opts);
  expect(error).toBeInstanceOf(Hl7ProfileDefinitionError);
  return error as Hl7ProfileDefinitionError;
}

describe("a profile name that cannot be printed", () => {
  it.each(UNPRINTABLE)("refuses %s with the profile error", (_label, name, shown) => {
    const error = refusal({ name });
    expect(error.message).toBe(
      `defineHl7Profile: 'name' is required and must be a non-empty string. Received: ${shown}.`,
    );
    expect(error.profileName).toBeUndefined();
    expect(error.code).toBe("HL7_PROFILE_INVALID_NAME");
  });

  it("refuses a symbol with the profile error, and shows it as undefined", () => {
    expect(refusal({ name: Symbol("site") }).message).toBe(
      "defineHl7Profile: 'name' is required and must be a non-empty string. Received: undefined.",
    );
  });
});

describe("a profile name made only of spaces", () => {
  it("is refused with a message that shows the name", () => {
    const error = refusal({ name: "  " });
    expect(error.message).toBe(
      "defineHl7Profile: 'name' is required and must be a non-empty string. Received: \"  \".",
    );
    expect(error.code).toBe("HL7_PROFILE_INVALID_NAME");
    expect(error.profileName).toBe("  ");
  });
});

describe("any other option that cannot be printed", () => {
  it.each(UNPRINTABLE)("refuses a field position that is %s", (_label, value, shown) => {
    const error = refusal({ name: "site", customSegments: { ZXX: { fields: { sample: value } } } });
    expect(error.message).toBe(
      `Profile 'site' customSegments['ZXX'].fields['sample'] must be a positive integer (1-indexed). Received: ${shown}.`,
    );
    expect(error.profileName).toBe("site");
  });

  it("refuses a date format that is a BigInt", () => {
    const error = refusal({ name: "site", dateFormats: [1n] });
    expect(error.message).toContain(
      "Profile 'site' dateFormats[0] = [unprintable bigint] is malformed: ",
    );
    expect(error.profileName).toBe("site");
  });
});
