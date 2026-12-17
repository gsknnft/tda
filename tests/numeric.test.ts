import { expect, it, vi } from "vitest";
import { circularDistance, DistanceMatrix, embeddingDistances, phaseDistances, similarityToDistance, topologicalChanges } from "../src/index.js";
import { binom } from "../src/rips.js";
import * as matching from "../src/matching.js";

it("keeps fourth-order simplex offsets exact up to the H2 limit", () => {
  for (let i = 4; i <= 15000; i++) {
    const n = BigInt(i);
    const expected = Number(n * (n - 1n) * (n - 2n) * (n - 3n) / 24n);
    if (binom(i, 4) !== expected) throw Error("wrong offset at " + i);
  }
});

it("checks every row, diagonal, triangle and tolerance before converting a matrix", () => {
  for (const [convert, d] of [[DistanceMatrix.fromSquare, 0], [similarityToDistance, 1]] as const) {
    expect(() => convert([[NaN]])).toThrow();
    expect(() => convert([[1 - d]])).toThrow();
    expect(() => convert([[d, 0], [NaN, d]])).toThrow();
    expect(() => convert([[d, NaN], [0, d]])).toThrow();
    expect(() => convert([[d, 0], [0]])).toThrow();
    expect(() => convert([[d, 0]])).toThrow();
    for (const tolerance of [NaN, -1, Infinity]) expect(() => convert([[d]], tolerance)).toThrow();
  }
  expect(() => DistanceMatrix.fromSquare([[0, 0], [-1e-12, 0]])).toThrow();
  expect(similarityToDistance([[1, -1 - 1e-11], [-1, 1]]).get(0, 1)).toBe(2);
});

it("rejects invalid periods even without a pair of phases", () => {
  for (const period of [NaN, Infinity, 0, -1]) {
    expect(() => circularDistance(0, 1, period)).toThrow();
    expect(() => phaseDistances([1], period)).toThrow();
  }
});

it("normalizes embeddings across the full finite range", () => {
  const big = Number.MAX_VALUE, tiny = Number.MIN_VALUE;
  const dm = embeddingDistances([[big, big], [tiny, tiny], [-tiny, tiny], [-big, -big]]);
  expect(dm.get(0, 1)).toBe(0);
  expect(dm.get(0, 2)).toBeCloseTo(Math.SQRT2);
  expect(dm.get(0, 3)).toBeCloseTo(2);
});

it.each([1, 2, Infinity])("scores finite structure in raw H0 with p=%s", p => {
  const finite = Array.from({ length: 12 }, (_, i) => [{ birth: 0, death: i < 6 ? 1 : 9 }]);
  const essential = { birth: 0, death: Infinity };
  const raw = finite.map((d, i) => i === 4 ? d : [...d, essential]);
  const expected = topologicalChanges(finite, { p, side: 3 });
  expect(expected.changes).toEqual([6]);
  expect(topologicalChanges(raw, { p, side: 3 })).toEqual(expected);
  expect(topologicalChanges([[essential], []], { side: 1, p }).scores[1]).toBe(0);
  expect(() => topologicalChanges([[{ birth: NaN, death: Infinity }], []], { side: 1, p })).toThrow();
});

it("compares each pair in the window band once and never visits distant pairs", () => {
  const spy = vi.spyOn(matching, "bottleneck");
  try {
    const diagrams = Array.from({ length: 32 }, (_, birth) => [{ birth, death: birth + 1 }]);
    topologicalChanges(diagrams, { side: 2, p: Infinity });
    const gaps = spy.mock.calls.filter(([, b]) => b.length).map(([a, b]) => b[0].birth - a[0].birth);
    expect(gaps).toHaveLength(31 + 30 + 29);
    expect(Math.max(...gaps)).toBe(3);
  } finally { spy.mockRestore(); }
});
