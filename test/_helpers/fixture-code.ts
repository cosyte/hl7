/**
 * Derive the UPPER_SNAKE code name from a kebab-case fixture filename.
 * Used by vendor-quirks and malformed sweeps to map a filename like
 * `mllp-framing-stripped.hl7` to its expected enum value
 * `HL7_MLLP_FRAMING_STRIPPED`. Pure string transform: does not validate
 * against any enum, so it serves both `Hl7WarningCode` and
 * `Hl7FatalCode` sweeps.
 *
 * @example
 * ```ts
 * fileToCode("mllp-framing-stripped.hl7"); // "HL7_MLLP_FRAMING_STRIPPED"
 * fileToCode("empty-input.hl7");           // "HL7_EMPTY_INPUT"
 * ```
 */
export function fileToCode(filename: string): string {
  return `HL7_${filename
    .replace(/\.hl7$/, "")
    .replace(/-/g, "_")
    .toUpperCase()}`;
}
