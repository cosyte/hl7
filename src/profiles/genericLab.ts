/**
 * Generic reference-laboratory shape (LabCorp / Quest-style). Ships two
 * non-HL7 date formats: `YYYYMMDD HHmm` (ASTM-era space-separated) and
 * `YYYY-MM-DD` (ISO date-only). Two Z-segments: `ZLB` (lab-override
 * flags) and `ZNT` (lab note).
 *
 * The canonical HL7 format `YYYYMMDDHHmmss` is NOT shipped here: it's
 * already the parser's primary (zero-warning) match for TS/DTM.
 *
 * @example
 * ```ts
 * import { parseHL7, hl7Profiles } from "@cosyte/hl7";
 * const msg = parseHL7(raw, hl7Profiles.genericLab);
 * const znt = msg.allSegments().find((s) => s.type === "ZNT");
 * const note = znt?.get("noteText")?.value; // free text: read it, never log it
 * ```
 */

import { defineHl7Profile } from "./define.js";

/**
 * Built-in generic reference-laboratory profile. See file
 * header for rationale; use via `parseHL7(raw, hl7Profiles.genericLab)`.
 *
 * @example
 * ```ts
 * import { parseHL7, hl7Profiles } from "@cosyte/hl7";
 * const msg = parseHL7(raw, hl7Profiles.genericLab);
 * ```
 */
const options = {
  name: "genericLab",
  description: "Generic reference-laboratory: ASTM-era + ISO-date formats + lab Z-segments",
  dateFormats: ["YYYYMMDD HHmm", "YYYY-MM-DD"],
  customSegments: {
    ZLB: { fields: { specimenOverride: 3, methodOverride: 5 } },
    ZNT: { fields: { noteText: 3 } },
  },
};

/**
 * Build the profile above; `hl7Profiles.genericLab` calls it on its first read.
 *
 * @internal
 */
export const genericLab = () => defineHl7Profile(options);
