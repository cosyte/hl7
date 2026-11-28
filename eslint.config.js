import cosyte from "@cosyte/eslint-config";

// The shared CI, release and mutation workflows check their tooling out inside the workspace for
// the length of a job. Those checkouts are another repository's files, never linted here.
const toolingCheckouts = [
  ".cosyte-ci-tooling/**",
  ".cosyte-mutation-tooling/**",
  ".cosyte-release-tooling/**",
];

export default [
  ...cosyte(import.meta.dirname, {
    files: ["src/**/*.ts", "test/**/*.ts", "scripts/**/*.ts", "*.config.ts", "examples/*.ts"],
    ignores: toolingCheckouts,
  }),
  // The examples are scripts a reader runs: they print what they read, and they export nothing,
  // so the library rules on console output and on documented exports do not apply to them.
  {
    files: ["examples/*.ts"],
    rules: {
      "no-console": "off",
      "jsdoc/require-jsdoc": "off",
      "jsdoc/require-example": "off",
    },
  },
];
