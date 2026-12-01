/**
 * The cold import gate: how long a fresh Node.js process takes to import the built package, held
 * to a budget.
 *
 *   pnpm build && pnpm check:cold-import
 *
 * Each run starts a new `node` process that times `await import()` of `dist/index.mjs` with
 * `performance.now()`, the same reading `pnpm bench:reading` reports as the cold import. Runs of
 * an empty module are interleaved with them, so a slow machine shows up as a slow empty import
 * rather than as a mystery. The gate fails when the median of the package's runs is over the
 * budget, judged as `BUDGET_MS` below describes: a near miss is measured again. CI runs it on a
 * GitHub-hosted runner after the build; on a loaded developer machine the reading is context, not
 * a verdict.
 *
 * It also fails when `dist/index.mjs` holds a character outside ASCII. One such character, even in
 * a comment, makes Node decode the whole file on its slower UTF-8 path and makes V8 keep the source
 * as a two-byte string, and both slow every import. The bundler escapes non-ASCII text in strings
 * and regular expressions, so what reaches the file is a comment.
 *
 * Plain JavaScript run by plain `node`, so nothing but Node.js itself sits between the clock and
 * the import.
 */

import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The most a cold import of the package may take, in milliseconds: the median of the runs.
 *
 * A reading over the budget by no more than `NEAR_MISS_RATIO` of it is a near miss: the gate
 * measures again with the same method and judges on the second reading, and it logs both. A
 * reading further over fails at once. We adopted this rule on 2026-11-30, after the same build
 * read from about 14.6 ms to 15.3 ms on GitHub's slowest runners and failed about one run in ten
 * with no change in its cost. The budget itself stays 15 ms.
 */
export const BUDGET_MS = 15;

/** How far over the budget a reading may be, as a fraction of it, and still be measured again. */
export const NEAR_MISS_RATIO = 0.05;

/** Fresh processes per module, as many as `@cosyte/bench` takes for its reading. */
export const RUNS = 20;

/**
 * The child program: `@cosyte/bench`'s own importer, which sits beside its entry point. Using it
 * rather than a copy keeps this gate's number the number `pnpm bench:reading` reports: what the
 * child loads before its clock starts moves an empty import by milliseconds.
 */
function childProgram() {
  // Resolved on the first reading rather than at load, so a test can import the verdict alone.
  return fileURLToPath(new URL("./import-entry.mjs", import.meta.resolve("@cosyte/bench")));
}

/** One cold import of `file` in a new process, in milliseconds. */
function oneImport(file, dir) {
  const env = { ...process.env };
  // A loader in NODE_OPTIONS (tsx, a coverage hook) would be timed with the import.
  delete env.NODE_OPTIONS;
  const out = path.join(dir, "reading.json");
  rmSync(out, { force: true });
  execFileSync(process.execPath, [childProgram(), "time", file, out], { env, stdio: "inherit" });
  const { ms } = JSON.parse(readFileSync(out, "utf8"));
  if (typeof ms !== "number" || !Number.isFinite(ms)) {
    throw new Error(`cold import: no reading from ${file}`);
  }
  return ms;
}

/** The 1-based numbers of the lines of `text` that hold a character outside ASCII. */
export function nonAsciiLines(text) {
  const lines = [];
  text.split("\n").forEach((line, i) => {
    if (/[^\x00-\x7f]/u.test(line)) lines.push(i + 1);
  });
  return lines;
}

/** The median of a non-empty list of numbers. */
export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Read `target` and an empty module `runs` times each, interleaved. */
export function readColdImport(target, runs = RUNS) {
  const dir = mkdtempSync(path.join(tmpdir(), "hl7-cold-import-"));
  try {
    const empty = path.join(dir, "empty.mjs");
    writeFileSync(empty, "export {};\n");
    const cold = [];
    const bare = [];
    for (let i = 0; i < runs; i++) {
      const order = i % 2 === 0 ? [target, empty] : [empty, target];
      for (const file of order) (file === target ? cold : bare).push(oneImport(file, dir));
    }
    return { medianMs: median(cold), emptyMedianMs: median(bare), runs };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** One line of the log for a reading, with what the gate makes of it. */
function describeReading(reading, budgetMs, verdict) {
  const { medianMs, emptyMedianMs, runs } = reading;
  return (
    `cold import of dist/index.mjs: median ${medianMs.toFixed(2)} ms over ${String(runs)} runs ` +
    `(an empty module: ${emptyMedianMs.toFixed(2)} ms); budget ${String(budgetMs)} ms: ${verdict}`
  );
}

/**
 * Judge the cold import against the budget. `read` takes one reading, as `readColdImport` does; it
 * is called once, or twice when the first reading is a near miss. Returns whether the import is
 * over the budget, the readings taken, and one log line per reading.
 */
export function judgeColdImport(read, budgetMs = BUDGET_MS) {
  const first = read();
  if (first.medianMs <= budgetMs) {
    return { over: false, readings: [first], lines: [describeReading(first, budgetMs, "within")] };
  }
  const nearMissMs = budgetMs * (1 + NEAR_MISS_RATIO);
  if (first.medianMs > nearMissMs) {
    return { over: true, readings: [first], lines: [describeReading(first, budgetMs, "over")] };
  }
  const second = read();
  const over = second.medianMs > budgetMs;
  return {
    over,
    readings: [first, second],
    lines: [
      describeReading(
        first,
        budgetMs,
        `over, a near miss (within ${String(NEAR_MISS_RATIO * 100)}%), measuring again`,
      ),
      describeReading(second, budgetMs, `${over ? "over" : "within"} on the second reading`),
    ],
  };
}

/** Run the gate; returns the exit code. */
function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const target = path.join(root, "dist", "index.mjs");
  if (!existsSync(target)) {
    process.stderr.write("check:cold-import: dist/index.mjs is missing; run pnpm build first\n");
    return 2;
  }
  const wide = nonAsciiLines(readFileSync(target, "utf8"));
  if (wide.length > 0) {
    process.stderr.write(
      `check:cold-import: dist/index.mjs holds characters outside ASCII on ` +
        `${String(wide.length)} line(s), first at line ${String(wide[0])}; write the source ` +
        `comment that reached the bundle in ASCII\n`,
    );
    return 1;
  }
  const { over, lines } = judgeColdImport(() => readColdImport(target));
  const text = lines.map((line) => `${line}\n`).join("");
  process.stdout.write(text);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary !== undefined && summary !== "") appendFileSync(summary, text);
  return over ? 1 : 0;
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = main();
}
