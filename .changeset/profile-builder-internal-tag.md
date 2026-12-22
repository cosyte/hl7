---
"@cosyte/hl7": patch
---

The type declarations now write `@internal` on a line of its own in the comments of the eight built-in profile builders, so an editor or a documentation tool reads it as a tag. It used to sit at the end of the sentence before it. The builders are still not exported, and `hl7Profiles` works as before.
