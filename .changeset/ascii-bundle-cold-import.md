---
"@cosyte/hl7": patch
---

Importing `@cosyte/hl7` takes less time: the built `dist/index.mjs` and `dist/index.cjs` no longer hold any character outside ASCII, so Node decodes the module on its fast path and V8 keeps the source as a one-byte string.

Nineteen comments that reached the bundle used a section sign, an arrow, or an ellipsis character; they now use plain ASCII words and punctuation. No code, type, or behavior changes.
