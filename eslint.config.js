import cosyte from "@cosyte/eslint-config";

export default [
  ...cosyte(import.meta.dirname, {
    files: ["src/**/*.ts", "test/**/*.ts", "scripts/**/*.ts", "*.config.ts", "examples/*.ts"],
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
