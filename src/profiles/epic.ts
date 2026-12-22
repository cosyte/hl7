/**
 * Epic Bridges Interconnect HL7 quirks. Ships non-HL7 date formats
 * (`MM/DD/YYYY HH:mm:ss`, `MM/DD/YYYY`) commonly seen in ADT outbound
 * feeds, plus two Z-segments: `ZDP` (department context) and `ZRS`
 * (result status).
 *
 * Authored from the public `defineHl7Profile()` API: zero privileged
 * internal coupling. Consumers extend this profile via
 * `defineHl7Profile({ name: '...', extends: hl7Profiles.epic, ... })`.
 *
 * @example
 * ```ts
 * import { parseHL7, hl7Profiles } from "@cosyte/hl7";
 * const msg = parseHL7(raw, hl7Profiles.epic);
 * const zdp = msg.allSegments().find((s) => s.type === "ZDP");
 * console.log(zdp?.get("departmentCode")?.value);
 * ```
 */

import { defineHl7Profile } from "./define.js";

/**
 * Built-in Epic Bridges Interconnect profile. See file header
 * for rationale; use via `parseHL7(raw, hl7Profiles.epic)`.
 *
 * @example
 * ```ts
 * import { parseHL7, hl7Profiles } from "@cosyte/hl7";
 * const msg = parseHL7(raw, hl7Profiles.epic);
 * ```
 */
const options = {
  name: "epic",
  description: "Epic Bridges Interconnect: ADT-style date formats and common Z-segments",
  dateFormats: ["MM/DD/YYYY HH:mm:ss", "MM/DD/YYYY"],
  customSegments: {
    ZDP: { fields: { departmentCode: 3, departmentName: 4 } },
    ZRS: { fields: { resultStatus: 1, statusDateTime: 2 } },
  },
};

/**
 * Build the profile above; `hl7Profiles.epic` calls it on its first read.
 *
 * @internal
 */
export const epic = () => defineHl7Profile(options);
