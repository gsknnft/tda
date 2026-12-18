import { describe, expect, it } from "vitest";
import { cubicalPairs, cubicalPersistence, type CubicalPair } from "../src/index.js";
import { rng } from "./helpers.js";

// ---- brute-force oracle: explicit cubical complex + Z/2 linear algebra ----

interface Cell { dim: number; value: number; boundary: number[] }

/** Pixels are vertices; edges and squares enter with their highest pixel. */
function vComplex(w: number, h: number, f: number[]): Cell[] {
  const cells: Cell[] = f.map((value) => ({ dim: 0, value, boundary: [] }));
  const edge = new Map<string, number>();
  const addEdge = (a: number, b: number) => {
    edge.set(`${a},${b}`, cells.length);
    cells.push({ dim: 1, value: Math.max(f[a], f[b]), boundary: [a, b] });
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (x + 1 < w) addEdge(p, p + 1);
    if (y + 1 < h) addEdge(p, p + w);
  }
  for (let y = 0; y + 1 < h; y++) for (let x = 0; x + 1 < w; x++) {
    const p = y * w + x;
    cells.push({
      dim: 2,
      value: Math.max(f[p], f[p + 1], f[p + w], f[p + w + 1]),
      boundary: [edge.get(`${p},${p + 1}`)!, edge.get(`${p + w},${p + w + 1}`)!, edge.get(`${p},${p + w}`)!, edge.get(`${p + 1},${p + w + 1}`)!],
    });
  }
  return cells;
}

/** Pixels are closed unit squares; lower cells enter with their first (lowest) pixel. */
function tComplex(w: number, h: number, f: number[]): Cell[] {
  const cells: Cell[] = [];
  const pix = (x: number, y: number) => (x >= 0 && y >= 0 && x < w && y < h ? f[y * w + x] : Infinity);
  const vert = (i: number, j: number) => i * (h + 1) + j;
  for (let i = 0; i <= w; i++) for (let j = 0; j <= h; j++) {
    cells.push({ dim: 0, value: Math.min(pix(i - 1, j - 1), pix(i, j - 1), pix(i - 1, j), pix(i, j)), boundary: [] });
  }
  const hEdge = new Map<number, number>(); // (i, j) -> (i + 1, j)
  const vEdge = new Map<number, number>(); // (i, j) -> (i, j + 1)
  for (let i = 0; i <= w; i++) for (let j = 0; j <= h; j++) {
    if (i < w) {
      hEdge.set(vert(i, j), cells.length);
      cells.push({ dim: 1, value: Math.min(pix(i, j - 1), pix(i, j)), boundary: [vert(i, j), vert(i + 1, j)] });
    }
    if (j < h) {
      vEdge.set(vert(i, j), cells.length);
      cells.push({ dim: 1, value: Math.min(pix(i - 1, j), pix(i, j)), boundary: [vert(i, j), vert(i, j + 1)] });
    }
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    cells.push({
      dim: 2,
      value: f[y * w + x],
      boundary: [hEdge.get(vert(x, y))!, hEdge.get(vert(x, y + 1))!, vEdge.get(vert(x, y))!, vEdge.get(vert(x + 1, y))!],
    });
  }
  return cells;
}

const bitLength = (v: bigint) => v.toString(2).length;

/** Rank over Z/2 of bitmask vectors. */
function rank(vectors: bigint[]): number {
  const basis = new Map<number, bigint>();
  for (let vec of vectors) {
    while (vec) {
      const top = bitLength(vec);
      const b = basis.get(top);
      if (b === undefined) { basis.set(top, vec); break; }
      vec ^= b;
    }
  }
  return basis.size;
}

const mask = (ids: number[]) => ids.reduce((m, i) => m ^ (1n << BigInt(i)), 0n);

/** Cycles: kernel of the boundary map on the given k-cells, as masks over cell ids. */
function cycles(cells: Cell[], ids: number[]): bigint[] {
  const basis = new Map<number, { vec: bigint; combo: bigint }>();
  const out: bigint[] = [];
  for (const id of ids) {
    let vec = mask(cells[id].boundary);
    let combo = 1n << BigInt(id);
    while (vec) {
      const top = bitLength(vec);
      const b = basis.get(top);
      if (!b) { basis.set(top, { vec, combo }); break; }
      vec ^= b.vec;
      combo ^= b.combo;
    }
    if (!vec) out.push(combo);
  }
  return out;
}

/** rank H_k(X_s) -> H_k(X_t) = dim(Z_k(s) + B_k(t)) - dim B_k(t). */
function persistentBetti(cells: Cell[], k: number, s: number, t: number): number {
  const at = (d: number, level: number) => cells.flatMap((c, i) => (c.dim === d && c.value <= level ? [i] : []));
  const z = k === 0 ? at(0, s).map((i) => 1n << BigInt(i)) : cycles(cells, at(k, s));
  const b = at(k + 1, t).map((i) => mask(cells[i].boundary));
  return rank([...z, ...b]) - rank(b);
}

const fromDiagram = (pairs: CubicalPair[], k: number, s: number, t: number) =>
  pairs.filter((p) => p.dim === k && p.birth <= s && p.death > t).length;

function checkAgainstOracle(w: number, h: number, f: number[], connectivity: 4 | 8) {
  const { pairs } = cubicalPersistence({ width: w, height: h, data: f }, { connectivity });
  const cells = connectivity === 4 ? vComplex(w, h, f) : tComplex(w, h, f);
  const levels = [...new Set(f)].sort((a, b) => a - b);
  for (let i = 0; i < levels.length; i++) {
    for (let j = i; j < levels.length; j++) {
      for (const k of [0, 1]) {
        const expected = persistentBetti(cells, k, levels[i], levels[j]);
        const got = fromDiagram(pairs, k, levels[i], levels[j]);
        if (got !== expected) {
          throw new Error(`H${k} rank(${levels[i]} -> ${levels[j]}) = ${got}, oracle ${expected}; ${w}x${h} c${connectivity} [${f}]`);
        }
      }
    }
  }
  for (const p of pairs) {
    expect(f[p.birthAt] + 0).toBe(p.birth); // + 0: the result reports -0 as 0
    if (p.deathAt >= 0) expect(f[p.deathAt] + 0).toBe(p.death);
  }
}

describe("cubicalPersistence", () => {
  it("matches the brute-force rank invariant on random images, both constructions", () => {
    const sizes: [number, number][] = [[1, 1], [1, 6], [6, 1], [2, 2], [3, 3], [3, 5], [5, 4], [6, 6]];
    for (const connectivity of [4, 8] as const) {
      for (let seed = 1; seed <= 12; seed++) {
        const r = rng(seed);
        for (const [w, h] of sizes) {
          const ties = Array.from({ length: w * h }, () => Math.floor(r() * 4));
          const smooth = Array.from({ length: w * h }, () => Math.round(r() * 1000) / 1000);
          const signed = Array.from({ length: w * h }, () => [-0, 0, -1.5, 2, -3e-9, 1e300, -1e300][Math.floor(r() * 7)]);
          checkAgainstOracle(w, h, ties, connectivity);
          checkAgainstOracle(w, h, smooth, connectivity);
          checkAgainstOracle(w, h, signed, connectivity);
        }
      }
    }
  }, 30_000); // brute-force oracle: ~2.6 s alone, ~4.3 s with the full suite in parallel

  const ring = [
    [9, 9, 9, 9, 9],
    [9, 0, 0, 0, 9],
    [9, 0, 9, 0, 9],
    [9, 0, 0, 0, 9],
    [9, 9, 9, 9, 9],
  ];

  it("finds the hole in a ring and says where it is", () => {
    const four = cubicalPersistence(ring);
    expect(four.pairs).toEqual([
      { dim: 0, birth: 0, death: Infinity, birthAt: 6, deathAt: -1 },
      { dim: 1, birth: 0, death: 9, birthAt: 18, deathAt: 12 },
    ]);
    // with 8-connectivity the ring already closes at the diagonal touch of pixels 13 and 17
    const eight = cubicalPersistence(ring, { connectivity: 8 });
    expect(eight.pairs.filter((p) => p.dim === 1)).toEqual([{ dim: 1, birth: 0, death: 9, birthAt: 17, deathAt: 12 }]);
  });

  it("separates 4- and 8-connectivity on a diagonal", () => {
    const diagonal = [[0, 5], [5, 0]];
    expect(cubicalPersistence(diagonal).pairs.filter((p) => p.dim === 0)).toHaveLength(2);
    expect(cubicalPersistence(diagonal, { connectivity: 8 }).pairs.filter((p) => p.dim === 0)).toHaveLength(1);
  });

  it("reports basins with their minimum and spill point", () => {
    const { pairs } = cubicalPersistence([[0, 5, 1, 7, 2]]);
    expect(pairs).toEqual([
      { dim: 0, birth: 1, death: 5, birthAt: 2, deathAt: 1 },
      { dim: 0, birth: 2, death: 7, birthAt: 4, deathAt: 3 },
      { dim: 0, birth: 0, death: Infinity, birthAt: 0, deathAt: -1 },
    ]);
    expect(cubicalPersistence([[3, 3, 3]], { keepZeroPersistence: true }).pairs).toHaveLength(3);
  });

  it("returns the same bars as typed arrays, and filters short ones", () => {
    const r = rng(11);
    const grid = { width: 40, height: 30, data: Array.from({ length: 1200 }, () => r()) };
    const res = cubicalPersistence(grid);
    expect(res.bars.length).toBe(res.pairs.length);
    expect(cubicalPairs(res.bars)).toEqual(res.pairs);
    expect(res.pairs).toBe(res.pairs); // built once
    const long = cubicalPersistence(grid, { minPersistence: 0.3 }).pairs;
    expect(long).toEqual(res.pairs.filter((p) => p.death - p.birth > 0.3));
    expect(long.length).toBeLessThan(res.pairs.length);
    expect(cubicalPersistence(grid, { minPersistence: 0.3, keepZeroPersistence: true }).pairs).toEqual(long);
    expect(() => cubicalPersistence(grid, { minPersistence: -1 })).toThrow(/minPersistence/);
    expect(() => cubicalPersistence(grid, { minPersistence: Number.NaN })).toThrow(/minPersistence/);
  });

  it("accepts typed grids and validates input", () => {
    const grid = { width: 3, height: 2, data: new Float32Array([1, 0, 1, 1, 1, 1]) };
    expect(cubicalPersistence(grid).pairs).toEqual([{ dim: 0, birth: 0, death: Infinity, birthAt: 1, deathAt: -1 }]);
    expect(cubicalPersistence([]).pairs).toEqual([]);
    expect(() => cubicalPersistence({ width: 2, height: 2, data: [1, 2, 3] })).toThrow(/expected/);
    expect(() => cubicalPersistence([[1, 2], [3]])).toThrow(/row 1/);
    expect(() => cubicalPersistence([[1, Number.NaN]])).toThrow(/finite/);
    expect(() => cubicalPersistence([[1]], { connectivity: 6 as 4 })).toThrow(/connectivity/);
  });

  it("handles a megapixel heightmap in seconds", () => {
    const size = 1000;
    const r = rng(7);
    const data = new Float64Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      data[y * size + x] = Math.sin(x / 37) * Math.cos(y / 53) + 0.1 * r();
    }
    const started = performance.now();
    const { pairs } = cubicalPersistence({ width: size, height: size, data });
    expect(performance.now() - started).toBeLessThan(10000);
    expect(pairs.some((p) => p.dim === 1)).toBe(true);
    expect(pairs.filter((p) => p.death === Infinity)).toHaveLength(1);
  });
});
