import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DistanceMatrix, ripsPersistence } from "../src/index.js";

// Diagrams computed by C++ Ripser (via ripser.py) for fixed inputs: an independent
// implementation to check against. Ripser works in float32, so values match to ~1e-6 and
// bars shorter than 1e-6 were dropped on both sides.
interface Case {
  name: string;
  points?: number[][];
  matrix?: number[][];
  threshold?: number;
  ripser: [number, number | null][][];
}
const fixture = JSON.parse(readFileSync(new URL("./fixtures/ripser-reference.json", import.meta.url), "utf8")) as {
  generator: string;
  cases: Case[];
};

const close = (a: number, b: number) =>
  a === b || (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-5 * (1 + Math.abs(b)));

it("distinguishes an essential bar from a finite one in either direction", () => {
  expect(close(Infinity, Infinity)).toBe(true);
  expect(close(1, Infinity)).toBe(false);
  expect(close(Infinity, 1)).toBe(false);
});

describe(`agrees with ${fixture.generator}`, () => {
  for (const c of fixture.cases) {
    it(c.name, () => {
      const input = c.points ?? DistanceMatrix.fromSquare(c.matrix!);
      const { pairs } = ripsPersistence(input, { maxDim: 2, threshold: c.threshold });
      for (let k = 0; k <= 2; k++) {
        const ours = pairs
          .filter((p) => p.dim === k && p.death - p.birth > 1e-6)
          .map((p) => [p.birth, p.death] as const)
          .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        const theirs = c.ripser[k]
          .map(([b, d]) => [b, d ?? Infinity] as const)
          .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        expect(ours.length, `H${k} bar count`).toBe(theirs.length);
        ours.forEach(([b, d], i) => {
          const [tb, td] = theirs[i];
          expect(close(b, tb) && close(d, td), `H${k} bar ${i}: [${b}, ${d}) vs [${tb}, ${td})`).toBe(true);
        });
      }
    });
  }
});
