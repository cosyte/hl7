/**
 * Cerner Millennium HL7 quirks. Ships ISO-8601-with-T format
 * (`YYYY-MM-DD[T]HH:mm:ss`, where `[T]` is the escaped literal separator)
 * plus ISO-date-only (`YYYY-MM-DD`), observed
 * across Millennium's native outbound feeds. Z-segments: `ZDS`
 * (discharge summary text) and `ZCO` (comment overflow for long fields).
 *
 * @example
 * ```ts
 * import { parseHL7, hl7Profiles } from "@cosyte/hl7";
 * const msg = parseHL7(raw, hl7Profiles.cerner);
 * const zds = msg.allSegments().find((s) => s.type === "ZDS");
 * const summary = zds?.get("summaryText")?.value; // free text: read it, never log it
 * ```
 */

import { defineHl7Profile } from "./define.js";

/**
 * Built-in Cerner Millennium profile. See file header for
 * rationale; use via `parseHL7(raw, hl7Profiles.cerner)`.
 *
 * @example
 * ```ts
 * import { parseHL7, hl7Profiles } from "@cosyte/hl7";
 * const msg = parseHL7(raw, hl7Profiles.cerner);
 * ```
 */
const options = {
  name: "cerner",
  description: "Cerner Millennium: ISO-style timestamps and common Z-segments",
  dateFormats: ["YYYY-MM-DD[T]HH:mm:ss", "YYYY-MM-DD"],
  customSegments: {
    ZDS: { fields: { summaryText: 3 } },
    ZCO: { fields: { commentText: 3, continuationFlag: 5 } },
  },
};

/**
 * Build the profile above; `hl7Profiles.cerner` calls it on its first read.
 *
 * @internal
 */
export const cerner = () => defineHl7Profile(options);
