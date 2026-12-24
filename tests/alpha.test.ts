import { expect, test } from "vitest";
import { alphaPersistence2d, handleRequest, ripsPersistence } from "../src/index.js";
import reference from "./fixtures/gudhi-alpha-3.13.0.json";

// GUDHI 3.13.0 DelaunayComplex(precision="exact"), alpha filtration,
// persistence over Z/2 including the top dimension of the simplex tree.
test.each(Object.entries(reference))("matches GUDHI on %s", (_, { points, bars }) => {
  const result = alphaPersistence2d(points).pairs;
  expect(result).toHaveLength(bars.length);
  for (let i = 0; i < result.length; i++) {
    const actual = result[i];
    const [dim, birth, death] = bars[i];
    expect(actual.dim).toBe(dim);
    for (const [got, expected] of [[actual.birth, birth], [actual.death, death]]) {
      if (expected === null) expect(got).toBe(Infinity);
      else expect(Math.abs(got - expected)).toBeLessThanOrEqual(Math.abs(expected) * 2e-14);
    }
  }
});

test("returns an empty diagram or one component for empty and all-duplicate clouds", () => {
  expect(alphaPersistence2d([]).pairs).toEqual([]);
  expect(alphaPersistence2d([[0, 0], [-0, 0]]).pairs).toEqual([{ dim: 0, birth: 0, death: Infinity }]);
  expect(() => alphaPersistence2d([[0, Infinity]])).toThrow("finite");
  expect(() => alphaPersistence2d([[0, 0], [1e-200, 0]])).toThrow("rescale");
  expect(() => alphaPersistence2d([[0, 0], [1e200, 0]])).toThrow("rescale");
});

test("the worker handles the same alpha filtration", () => {
  const points = reference.square.points;
  expect(handleRequest({ id: 1, fn: "alphaPersistence2d", args: [points] }).response)
    .toEqual({ id: 1, ok: true, value: alphaPersistence2d(points) });
});

test("H0 deaths at 3,000 points are the squared minimum-spanning-tree half-lengths", () => {
  let s = 11; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const points = Array.from({ length: 3000 }, () => [r(), r()]);
  const alpha = alphaPersistence2d(points).pairs.filter(p => p.dim === 0).map(p => p.death).sort((a, b) => a - b);
  const rips = ripsPersistence(points, { maxDim: 0 }).pairs.map(p => (p.death / 2) ** 2).sort((a, b) => a - b);
  expect(alpha).toHaveLength(3000);
  for (let i = 0; i < alpha.length; i++) {
    if (rips[i] === Infinity) expect(alpha[i]).toBe(Infinity);
    else expect(Math.abs(alpha[i] - rips[i])).toBeLessThanOrEqual(rips[i] * 1e-12);
  }
}, 30_000);
