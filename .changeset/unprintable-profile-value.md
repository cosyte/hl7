---
"@cosyte/hl7": patch
---

`defineHl7Profile` now throws its own `Hl7ProfileDefinitionError` when a profile's `name` is a value that cannot be printed, such as a BigInt or an object that contains itself.

Before this, writing the refusal's message threw a plain `TypeError`, or whatever the value's own conversion threw, so a caller checking for `Hl7ProfileDefinitionError` missed it. The message now shows such a value as its type, for example `[unprintable bigint]`. The same holds for the other options a refusal shows: a field position and a date format. What is accepted and every other message are unchanged.
