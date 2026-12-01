/**
 * The verdict of `scripts/check-cold-import.mjs` (`pnpm check:cold-import`) on a reading, with the
 * clock replaced by fixed readings so each case is exact.
 *
 * A reading over the budget by no more than 5% is a near miss: the gate measures again with the
 * same method and judges on the second reading, and it logs both. A reading more than 5% over
 * fails at once, with no second reading.
 */

import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { describe, expect, it } from "vitest";

interface Reading {
  readonly medianMs: number;
  readonly emptyMedianMs: number;
  readonly runs: number;
}

interface Verdict {
  readonly over: boolean;
  readonly readings: readonly Reading[];
  readonly lines: readonly string[];
}

interface Gate {
  readonly BUDGET_MS: number;
  readonly NEAR_MISS_RATIO: number;
  readonly judgeColdImport: (read: () => Reading, budgetMs?: number) => Verdict;
}

async function loadGate(): Promise<Gate> {
  const specifier = pathToFileURL(join(process.cwd(), "scripts", "check-cold-import.mjs")).href;
  return (await import(specifier)) as Gate;
}

/** A reader that hands out `medians` in order, and throws when asked for one more. */
function readings(...medians: number[]): { read: () => Reading; calls: () => number } {
  let next = 0;
  return {
    read: () => {
      const medianMs = medians[next];
      if (medianMs === undefined) throw new Error("the gate read more often than the case expects");
      next += 1;
      return { medianMs, emptyMedianMs: 1.5, runs: 20 };
    },
    calls: () => next,
  };
}

describe("the cold import verdict", () => {
  it("keeps the budget at 15 ms and the near miss margin at 5%", async () => {
    const gate = await loadGate();
    expect(gate.BUDGET_MS).toBe(15);
    expect(gate.NEAR_MISS_RATIO).toBe(0.05);
  });

  it("passes a reading within the budget, with no second reading", async () => {
    const { judgeColdImport } = await loadGate();
    const reader = readings(12.4);
    const verdict = judgeColdImport(reader.read);
    expect(verdict.over).toBe(false);
    expect(reader.calls()).toBe(1);
    expect(verdict.lines).toHaveLength(1);
    expect(verdict.lines[0]).toContain("median 12.40 ms");
    expect(verdict.lines[0]).toContain("within");
  });

  it("measures a near miss again and passes when the second reading is within the budget", async () => {
    const { judgeColdImport } = await loadGate();
    const reader = readings(15.3, 14.6);
    const verdict = judgeColdImport(reader.read);
    expect(verdict.over).toBe(false);
    expect(reader.calls()).toBe(2);
    expect(verdict.readings.map((r) => r.medianMs)).toEqual([15.3, 14.6]);
    expect(verdict.lines).toHaveLength(2);
    expect(verdict.lines[0]).toContain("median 15.30 ms");
    expect(verdict.lines[0]).toContain("near miss");
    expect(verdict.lines[1]).toContain("median 14.60 ms");
    expect(verdict.lines[1]).toContain("within");
  });

  it("measures a near miss again and fails when the second reading is still over", async () => {
    const { judgeColdImport } = await loadGate();
    const reader = readings(15.7, 15.2);
    const verdict = judgeColdImport(reader.read);
    expect(verdict.over).toBe(true);
    expect(reader.calls()).toBe(2);
    expect(verdict.lines).toHaveLength(2);
    expect(verdict.lines[0]).toContain("median 15.70 ms");
    expect(verdict.lines[1]).toContain("median 15.20 ms");
    expect(verdict.lines[1]).toContain("over");
  });

  it("fails a reading more than 5% over the budget at once, with no second reading", async () => {
    const { judgeColdImport } = await loadGate();
    const reader = readings(15.8, 10);
    const verdict = judgeColdImport(reader.read);
    expect(verdict.over).toBe(true);
    expect(reader.calls()).toBe(1);
    expect(verdict.lines).toHaveLength(1);
    expect(verdict.lines[0]).toContain("median 15.80 ms");
    expect(verdict.lines[0]).toContain("over");
  });
});
