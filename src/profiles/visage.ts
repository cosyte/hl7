/**
 * Visage 7 imaging/PACS HL7 interface quirks. Radiology/PACS order feeds
 * carry the DICOM **Study Instance UID** in a `ZDS` Z-segment (field 1,
 * first component) so the receiving image manager can correlate the HL7
 * order with the DICOM study: the classic RIS/PACS ↔ HL7 bridge segment
 * defined by the IHE Radiology Technical Framework.
 *
 * Grounded in the public **Visage 7: HL7 Interface Specification**
 * (V23.00, Jun 2026, Visage Imaging GmbH), §4.4 "ORM Messages" + the ZDS
 * segment table ("Study Instance UID … contained in the first component of
 * the first field of the ZDS Segment"): a publicly downloadable vendor
 * interface spec, not an invented quirk. Dates in that spec use
 * the HL7-native `YYYYMMDDHHMMSS` form, so this profile declares **no**
 * custom `dateFormats`: only the ZDS segment.
 *
 * Authored from the public `defineHl7Profile()` API: zero privileged internal
 * coupling. Consumers extend this profile via
 * `defineHl7Profile({ name: '...', extends: hl7Profiles.visage, ... })`.
 *
 * @example
 * ```ts
 * import { parseHL7, hl7Profiles } from "@cosyte/hl7";
 * const msg = parseHL7(raw, hl7Profiles.visage);
 * const zds = msg.allSegments().find((s) => s.type === "ZDS");
 * const study = zds?.get("studyInstanceUid")?.value; // "1.2.826.0.1.3680043.10.99999.20250326.1", synthetic
 * ```
 */

import { defineHl7Profile } from "./define.js";

/**
 * Built-in Visage 7 imaging/PACS profile. See file header for
 * rationale; use via `parseHL7(raw, hl7Profiles.visage)`.
 *
 * @example
 * ```ts
 * import { parseHL7, hl7Profiles } from "@cosyte/hl7";
 * const msg = parseHL7(raw, hl7Profiles.visage);
 * ```
 */
const options = {
  name: "visage",
  description: "Visage 7 imaging/PACS: ZDS DICOM Study Instance UID segment (IHE RAD)",
  customSegments: {
    ZDS: { fields: { studyInstanceUid: 1 } },
  },
};

/**
 * Build the profile above; `hl7Profiles.visage` calls it on its first read.
 *
 * @internal
 */
export const visage = () => defineHl7Profile(options);
