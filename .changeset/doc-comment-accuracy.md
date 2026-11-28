---
"@cosyte/hl7": patch
---

The doc comment of `OnWarningCallback` now says what the parser does: the callback runs once per warning, after the warning is recorded for `Hl7Message.warnings`, with a profile's `onWarning` first, and a handler that throws cannot fail the parse. It used to say the callback fired before the warning was recorded.

The typed builders (`buildAdt`, `buildOru`, `buildOrm`, `buildSiu`, `buildMdm`, `buildDft` and `buildVxu`) now name the error they throw as `@throws {TypeError}`, the modules behind `readMessages`, `readSegments`, `toBytes` and the conformance profile functions are no longer marked internal, and no doc comment example imports a name the package root does not export.
