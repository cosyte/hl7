// Zod schemas for the @cosyte/hl7 serialized message projection: the object
// `Hl7Message.toJSON()` returns.
//
// GENERATED FILE. DO NOT EDIT BY HAND. `@cosyte/hl7` emits it from the shape
// its own serializer produces, so an edit here is an edit the emitter does not
// reproduce. Regenerate with `pnpm generate:schema`.
//
// `zod` is a dependency of YOUR project, not of @cosyte/hl7, which ships none.

import { z } from "zod";

export const SerializedEncodingCharactersSchema = z
  .object({
    field: z.string(),
    component: z.string(),
    repetition: z.string(),
    escape: z.string(),
    subcomponent: z.string(),
  })
  .strict();

export const SerializedComponentSchema = z
  .object({
    subcomponents: z.array(z.string()),
  })
  .strict();

export const SerializedRepetitionSchema = z
  .object({
    components: z.array(SerializedComponentSchema),
  })
  .strict();

export const SerializedFieldSchema = z
  .object({
    repetitions: z.array(SerializedRepetitionSchema),
    isNull: z.boolean(),
  })
  .strict();

export const SerializedSegmentSchema = z
  .object({
    name: z.string(),
    fields: z.array(SerializedFieldSchema),
  })
  .strict();

export const SerializedPositionSchema = z
  .object({
    segmentIndex: z.number().int(),
    fieldIndex: z.number().int().optional(),
    repetitionIndex: z.number().int().optional(),
    componentIndex: z.number().int().optional(),
    subcomponentIndex: z.number().int().optional(),
  })
  .strict();

export const SerializedWarningSchema = z
  .object({
    code: z.enum([
      "HL7_ACK_NO_CORRELATION_ID",
      "HL7_BATCH_COUNT_MISMATCH",
      "HL7_BATCH_MISSING_TRAILER",
      "HL7_DUPLICATE_REQUIRED_SEGMENT",
      "HL7_ENCODING_MISMATCH",
      "HL7_EXTRA_FIELDS",
      "HL7_FIELD_WHITESPACE_TRIMMED",
      "HL7_MERGE_MISSING_PRIOR_OR_SURVIVOR",
      "HL7_MISSING_EXPECTED_GROUP",
      "HL7_MISSING_REQUIRED_FIELD",
      "HL7_MLLP_FRAMING_STRIPPED",
      "HL7_NON_REPEATING_FIELD_REPEATED",
      "HL7_OUT_OF_ORDER_SEGMENT",
      "HL7_SEGMENT_CASE",
      "HL7_TIMESTAMP_FALLBACK_FORMAT",
      "HL7_UNKNOWN_CHARSET",
      "HL7_UNKNOWN_ESCAPE_SEQUENCE",
      "HL7_UNKNOWN_SEGMENT",
      "HL7_UNSUPPORTED_CHARSET",
      "HL7_UNTERMINATED_STREAM_MESSAGE",
      "HL7_VERSION_MISMATCH",
    ]),
    message: z.string(),
    position: SerializedPositionSchema,
  })
  .strict();

export const SerializedProfileSchema = z
  .object({
    name: z.string(),
    lineage: z.array(z.string()),
  })
  .strict();

export const SerializedMessageSchema = z
  .object({
    encodingCharacters: SerializedEncodingCharactersSchema,
    segments: z.array(SerializedSegmentSchema),
    warnings: z.array(SerializedWarningSchema),
    profile: SerializedProfileSchema.optional(),
  })
  .strict();

export type SerializedMessage = z.infer<typeof SerializedMessageSchema>;
