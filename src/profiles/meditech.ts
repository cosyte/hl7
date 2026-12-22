/**
 * MEDITECH (MAGIC / 6.x / Expanse) HL7 quirks. Ships minute-precision
 * timestamps (`YYYYMMDDHHmm`, no seconds) and two DFT charge-capture
 * Z-segments: `ZF1` (provider-encounter copay data) and `ZF2`
 * (encounter-procedure data).
 *
 * Grounded in **publicly downloadable** MEDITECH interface specifications,
 * not invented:
 *
 * - The **minute-precision** date/time format is confirmed by *two*
 *   public MEDITECH specs: "MEDITECH Admissions and Registration to Other
 *   Vendor Ancillary" (Version 2.4, © 2021 Medical Information Technology,
 *   Inc.) ("Date and Time in Admissions. Format is YYYYMMDDHHMM") and
 *   "MEDITECH Ancillary Charges (LAB/PHA/ITS/IDM)" (Version 2.1, © 2021),
 *   whose MSH-7 is length **12** (= `YYYYMMDDHHMM`) and whose EVN-2/PID-7
 *   are documented "Format is YYYYMMDDHHMM". Minute precision is
 *   HL7-conformant (TS/DTM permit variable precision), so declaring it here
 *   is not about accepting an illegal value: it records MEDITECH's
 *   characteristic no-seconds convention so date resolution across a
 *   MEDITECH feed is explicit rather than incidental.
 * - `ZF1` and `ZF2` are the DFT (charge) Z-segments defined verbatim in
 *   the Ancillary Charges spec (Version 2.1): `ZF1` = "PROVIDER ENCOUNTER
 *   COPAY DATA" (ZF1-1 PROVIDER ENCOUNTER, ZF1-2 MIS SERVICE GROUP, ZF1-3
 *   SERVICE GROUP COPAY, ZF1-4 VISIT COPAY, ZF1-5 COPAY MINIMUM, ZF1-6
 *   COPAY MAXIMUM); `ZF2` = "ENCOUNTER PROCEDURE DATA" (ZF2-1 SET ID, ZF2-2
 *   PROVIDER ENCOUNTER, ZF2-3 ENCOUNTER DATE, ZF2-4 ENCOUNTER PROCEDURE,
 *   ZF2-5 ENCOUNTER PROCEDURE QUANTITY, ZF2-6 ENCOUNTER PROCEDURE CHARGE,
 *   ZF2-7 PRV PROCEDURE AMOUNT PAID, ZF2-8 PRV PROCEDURE AMOUNT DUE).
 *
 * (Field positions above are transcribed directly from the spec's segment
 * tables.)
 *
 * Authored from the public `defineHl7Profile()` API: zero privileged
 * internal coupling. Consumers extend this profile via
 * `defineHl7Profile({ name: '...', extends: hl7Profiles.meditech, ... })`.
 *
 * @example
 * ```ts
 * import { parseHL7, hl7Profiles } from "@cosyte/hl7";
 * const msg = parseHL7(raw, hl7Profiles.meditech);
 * const zf1 = msg.allSegments().find((s) => s.type === "ZF1");
 * const copay = zf1?.get("visitCopay")?.value; // "20.00", synthetic
 * ```
 */

import { defineHl7Profile } from "./define.js";

/**
 * Built-in MEDITECH MAGIC/6.x/Expanse profile. See file header for
 * rationale and spec citations; use via `parseHL7(raw, hl7Profiles.meditech)`.
 *
 * @example
 * ```ts
 * import { parseHL7, hl7Profiles } from "@cosyte/hl7";
 * const msg = parseHL7(raw, hl7Profiles.meditech);
 * ```
 */
const options = {
  name: "meditech",
  description:
    "MEDITECH MAGIC/6.x/Expanse: minute-precision timestamps and DFT charge Z-segments (ZF1/ZF2)",
  dateFormats: ["YYYYMMDDHHmm"],
  customSegments: {
    ZF1: {
      fields: {
        providerEncounter: 1,
        misServiceGroup: 2,
        serviceGroupCopay: 3,
        visitCopay: 4,
        copayMinimum: 5,
        copayMaximum: 6,
      },
    },
    ZF2: {
      fields: {
        setId: 1,
        providerEncounter: 2,
        encounterDate: 3,
        encounterProcedure: 4,
        encounterProcedureQuantity: 5,
        encounterProcedureCharge: 6,
        prvProcedureAmountPaid: 7,
        prvProcedureAmountDue: 8,
      },
    },
  },
};

/**
 * Build the profile above; `hl7Profiles.meditech` calls it on its first read.
 *
 * @internal
 */
export const meditech = () => defineHl7Profile(options);
