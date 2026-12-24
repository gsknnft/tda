import { describe, expect, it } from "vitest";
import { graphPersistence, handleRequest, lowerStarPersistence, type ComplexPair } from "../src/index.js";
import reference from "./fixtures/gudhi-complex-3.13.0.json";

// GUDHI 3.13.0 SimplexTree over Z/2 with persistence_dim_max: lower-star functions on grid
// and closed torus meshes (random and tied integer values), and weighted random graphs with
// node values, with and without flag triangles (enumerated independently in Python).
type Case = { kind: string; bars: [number, number, number | null][]; values?: number[]; triangles?: [number, number, number][];
  n?: number; nodeValues?: number[]; edges?: [number, number, number][]; flag?: boolean };
const run = (c: Case) => c.kind === "mesh"
  ? lowerStarPersistence(c.values!, c.triangles!, { representatives: true })
  : graphPersistence(c.n!, c.edges!, { nodeValues: c.nodeValues, triangles: c.flag ? "flag" : "none", representatives: true });
const key = (b: number[]) => b.join(",");

function checkCycle(p: ComplexPair, value: (u: number, v: number) => number) {
  const degree = new Map<number, number>();
  let latest = -Infinity;
  for (const [u, v] of p.cycle!) {
    degree.set(u, (degree.get(u) ?? 0) + 1);
    degree.set(v, (degree.get(v) ?? 0) + 1);
    latest = Math.max(latest, value(u, v));
  }
  expect([...degree.values()].every(d => d % 2 === 0)).toBe(true);
  expect(latest).toBe(p.birth);
  const [a, b] = p.birthSimplex;
  expect(p.cycle!.some(([u, v]) => (u === a && v === b) || (u === b && v === a))).toBe(true);
}

describe("filtered complexes match GUDHI", () => {
  it.each((reference as Case[]).map((c, i) => [`${i} ${c.kind}${c.flag ? " flag" : ""}`, c] as const))("%s", (_, c) => {
    const result = run(c);
    const ours = result.pairs.map(p => key([p.dim, p.birth, p.death])).sort();
    expect(ours).toEqual(c.bars.map(([d, b, e]) => key([d, b, e ?? Infinity])).sort());
    const weight = new Map<string, number>();
    for (const [u, v, w] of c.edges ?? []) weight.set(`${Math.min(u, v)},${Math.max(u, v)}`, Math.max(w, c.nodeValues![u], c.nodeValues![v]));
    const value = c.kind === "mesh"
      ? (u: number, v: number) => Math.max(c.values![u], c.values![v])
      : (u: number, v: number) => weight.get(`${Math.min(u, v)},${Math.max(u, v)}`)!;
    for (const p of result.pairs) if (p.dim === 1) checkCycle(p, value);
  });
});

describe("lowerStarPersistence", () => {
  const torus = (r: number, c: number) => {
    const at = (i: number, j: number) => ((i + r) % r) * c + ((j + c) % c);
    const tris: [number, number, number][] = [];
    for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) tris.push([at(i, j), at(i, j + 1), at(i + 1, j + 1)], [at(i, j), at(i + 1, j + 1), at(i + 1, j)]);
    return tris;
  };

  it("finds a closed torus: one component, two essential loops, one void", () => {
    const tris = torus(6, 7), values = Array.from({ length: 42 }, (_, i) => (i * 37) % 42);
    const essential = lowerStarPersistence(values, tris).pairs.filter(p => p.death === Infinity).map(p => p.dim);
    expect(essential).toEqual([0, 1, 1, 2]);
  });

  it("finds a crater on a mesh terrain: the rim closes at 4, the center fills at 7", () => {
    // 5x5 grid: outer border 9, a ring at 2 with one cell at 4, the center at 7.
    const values = [9, 9, 9, 9, 9, 9, 2, 2, 2, 9, 9, 2, 7, 4, 9, 9, 2, 2, 2, 9, 9, 9, 9, 9, 9];
    const tris: [number, number, number][] = [];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const a = i * 5 + j; tris.push([a, a + 1, a + 6], [a, a + 6, a + 5]); }
    const result = lowerStarPersistence(values, tris, { representatives: true });
    expect(result.pairs.filter(p => p.dim === 0)).toEqual([
      { dim: 0, birth: 2, death: Infinity, birthSimplex: [6], deathSimplex: null },
    ]);
    const loops = result.pairs.filter(p => p.dim === 1);
    expect(loops).toHaveLength(1);
    expect(loops[0]).toMatchObject({ birth: 4, death: 7 });
    expect(loops[0].birthSimplex).toContain(13);
    expect(loops[0].deathSimplex).toContain(12);
    expect(new Set(loops[0].cycle!.flat())).not.toContain(12);
  });

  it("validates input", () => {
    expect(() => lowerStarPersistence([0, NaN], [])).toThrow(/non-finite/);
    expect(() => lowerStarPersistence([0, 1], [[0, 1, 2]])).toThrow(/out of range/);
    expect(() => lowerStarPersistence([0, 1, 2], [[0, 1, 1]])).toThrow(/repeats/);
    expect(() => lowerStarPersistence([0, 1], [], { edges: [[1, 1]] })).toThrow(/self-loop/);
    expect(lowerStarPersistence([], []).pairs).toEqual([]);
  });
});

describe("graphPersistence", () => {
  it("a weighted square: the loop closes at its heaviest edge and the diagonal triangles fill it", () => {
    const edges: [number, number, number][] = [[0, 1, 1], [1, 2, 1], [2, 3, 1], [3, 0, 2], [0, 2, 3]];
    const plain = graphPersistence(4, edges, { representatives: true }).pairs.filter(p => p.dim === 1);
    expect(plain.map(p => [p.birth, p.death])).toEqual([[2, Infinity], [3, Infinity]]);
    expect(plain[0].cycle).toHaveLength(4);
    const flag = graphPersistence(4, edges, { triangles: "flag", representatives: true }).pairs.filter(p => p.dim === 1);
    expect(flag.map(p => [p.birth, p.death])).toEqual([[2, 3]]);
    expect(flag[0].deathSimplex).not.toBeNull();
  });

  it("keeps the smallest weight of repeated edges, skips infinite ones, and validates", () => {
    const result = graphPersistence(3, [[0, 1, 5], [1, 0, 2], [1, 2, Infinity]]);
    expect(result.stats.edges).toBe(1);
    expect(result.pairs.filter(p => p.dim === 0).map(p => p.death).sort()).toEqual([2, Infinity, Infinity]);
    expect(() => graphPersistence(2, [[0, 1, NaN]])).toThrow(/invalid weight/);
    expect(() => graphPersistence(2, [[0, 2, 1]])).toThrow(/out of range/);
    expect(() => graphPersistence(2, [], { nodeValues: [0] })).toThrow(/nodeValues/);
    expect(() => graphPersistence(4, [[0, 1, 0], [1, 2, 0], [0, 2, 0]], { triangles: "flag", maxTriangles: 0 })).toThrow(/maxTriangles/);
  });

  it("runs on the worker", () => {
    const args = [3, [[0, 1, 1], [1, 2, 1], [0, 2, 1]], { triangles: "flag" }];
    expect(handleRequest({ id: 1, fn: "graphPersistence", args }).response)
      .toEqual({ id: 1, ok: true, value: graphPersistence(3, [[0, 1, 1], [1, 2, 1], [0, 2, 1]], { triangles: "flag" }) });
  });
});
