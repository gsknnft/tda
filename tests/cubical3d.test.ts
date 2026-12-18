import { describe, expect, it } from "vitest";
import { cubicalPersistence, cubicalPersistence3d, type CubicalPair } from "../src/index.js";
import { rng } from "./helpers.js";

// ---- brute-force oracle: the explicit cubical complex + Z/2 linear algebra ----

interface Cell { dim: number; value: number; boundary: number[] }

/**
 * Every cell of the complex on a doubled grid. 6: voxels are vertices and a cell takes its
 * highest vertex. 26: voxels are closed cubes and a cell takes its lowest incident voxel.
 */
function complex(w: number, h: number, d: number, f: number[], connectivity: 6 | 26): Cell[] {
  const T = connectivity === 26;
  const base = T ? 1 : 0;
  const [W, H, D] = [w, h, d].map((s) => 2 * s - 1 + 2 * base);
  const voxel = (x: number, y: number, z: number) => (z * h + y) * w + x;
  const id = (X: number, Y: number, Z: number) => (Z * H + Y) * W + X;
  const cells: Cell[] = [];
  for (let Z = 0; Z < D; Z++) for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    const coords = [X, Y, Z];
    const sizes = [w, h, d];
    // voxel coordinates touching this cell, per axis
    const options = coords.map((c, axis) => {
      if (!T) return c % 2 ? [(c - 1) / 2, (c + 1) / 2] : [c / 2];
      if (c % 2) return [(c - 1) / 2];
      return [c / 2 - 1, c / 2].filter((x) => x >= 0 && x < sizes[axis]);
    });
    const values: number[] = [];
    for (const z of options[2]) for (const y of options[1]) for (const x of options[0]) values.push(f[voxel(x, y, z)]);
    const boundary: number[] = [];
    coords.forEach((c, axis) => {
      if (c % 2 === 0) return;
      for (const s of [-1, 1]) {
        const q = coords.slice();
        q[axis] += s;
        boundary.push(id(q[0], q[1], q[2]));
      }
    });
    cells.push({ dim: boundary.length / 2, value: T ? Math.min(...values) : Math.max(...values), boundary });
  }
  return cells;
}

const bitLength = (v: bigint) => v.toString(2).length;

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

/** rank H_k(X_s) -> H_k(X_t). */
function persistentBetti(cells: Cell[], k: number, s: number, t: number): number {
  const at = (dim: number, level: number) => cells.flatMap((c, i) => (c.dim === dim && c.value <= level ? [i] : []));
  const z = k === 0 ? at(0, s).map((i) => 1n << BigInt(i)) : cycles(cells, at(k, s));
  const b = at(k + 1, t).map((i) => mask(cells[i].boundary));
  return rank([...z, ...b]) - rank(b);
}

const fromDiagram = (pairs: CubicalPair[], k: number, s: number, t: number) =>
  pairs.filter((p) => p.dim === k && p.birth <= s && p.death > t).length;

function checkAgainstOracle(w: number, h: number, d: number, f: number[], connectivity: 6 | 26) {
  const { pairs } = cubicalPersistence3d({ width: w, height: h, depth: d, data: f }, { connectivity });
  const cells = complex(w, h, d, f, connectivity);
  const levels = [...new Set(f.map((x) => x + 0))].sort((a, b) => a - b);
  for (let i = 0; i < levels.length; i++) {
    for (let j = i; j < levels.length; j++) {
      for (const k of [0, 1, 2]) {
        const expected = persistentBetti(cells, k, levels[i], levels[j]);
        const got = fromDiagram(pairs, k, levels[i], levels[j]);
        if (got !== expected) {
          throw new Error(`H${k} rank(${levels[i]} -> ${levels[j]}) = ${got}, oracle ${expected}; ${w}x${h}x${d} c${connectivity} [${f}]`);
        }
      }
    }
  }
  for (const p of pairs) {
    expect(f[p.birthAt] + 0).toBe(p.birth);
    if (p.deathAt >= 0) expect(f[p.deathAt] + 0).toBe(p.death);
  }
}

const key = (p: CubicalPair) => `${p.dim}:${p.birth}:${p.death}`;
const multiset = (pairs: CubicalPair[]) => pairs.map(key).sort();

describe("cubicalPersistence3d", () => {
  it("matches the brute-force rank invariant on random volumes, both constructions", () => {
    const sizes: [number, number, number][] = [[1, 1, 1], [2, 2, 2], [3, 2, 2], [1, 3, 3], [3, 3, 2], [3, 3, 3]];
    let volumes = 0;
    for (const connectivity of [6, 26] as const) {
      for (let seed = 1; seed <= 6; seed++) {
        const r = rng(seed);
        for (const [w, h, d] of sizes) {
          const n = w * h * d;
          checkAgainstOracle(w, h, d, Array.from({ length: n }, () => Math.floor(r() * 4)), connectivity);
          checkAgainstOracle(w, h, d, Array.from({ length: n }, () => [-0, 0, -1.5, 2, 1e300][Math.floor(r() * 5)]), connectivity);
          volumes += 2;
        }
      }
      // distinct values exercise the full H1 reduction; kept small for the oracle's sake
      for (let seed = 1; seed <= 4; seed++) {
        const r = rng(100 + seed);
        checkAgainstOracle(3, 3, 2, Array.from({ length: 18 }, () => Math.round(r() * 1000)), connectivity);
        volumes++;
      }
    }
    expect(volumes).toBe(152);
  }, 120000);

  it("agrees with the 2-D implementation on a one-voxel-deep volume", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const r = rng(seed);
      const w = 1 + Math.floor(r() * 12), h = 1 + Math.floor(r() * 12);
      const data = Array.from({ length: w * h }, () => (seed % 2 ? Math.floor(r() * 5) : r()));
      for (const [c2, c3] of [[4, 6], [8, 26]] as const) {
        const flat = cubicalPersistence({ width: w, height: h, data }, { connectivity: c2 }).pairs;
        const deep = cubicalPersistence3d({ width: w, height: h, depth: 1, data }, { connectivity: c3 }).pairs;
        expect(multiset(deep), `seed ${seed} c${c3}`).toEqual(multiset(flat));
      }
    }
  }, 30_000); // brute-force oracle: ~2.6 s alone, ~4.3 s with the full suite in parallel

  it("finds the void inside a hollow cube and the tunnel through a ring", () => {
    // 5^3 of 9 with a 3^3 shell of 0 around a center of 9: a sealed cavity.
    const n = 5;
    const at = (x: number, y: number, z: number) => (z * n + y) * n + x;
    const shell = new Array(n ** 3).fill(9);
    for (let z = 1; z < 4; z++) for (let y = 1; y < 4; y++) for (let x = 1; x < 4; x++) shell[at(x, y, z)] = 0;
    shell[at(2, 2, 2)] = 9;
    for (const connectivity of [6, 26] as const) {
      const bars = cubicalPersistence3d({ width: n, height: n, depth: n, data: shell }, { connectivity }).pairs;
      const voids = bars.filter((p) => p.dim === 2);
      expect(voids).toEqual([{ dim: 2, birth: 0, death: 9, birthAt: expect.any(Number), deathAt: at(2, 2, 2) }]);
      expect(bars.filter((p) => p.dim === 1)).toEqual([]);
    }

    // A flat square ring of 0 in a block of 9: one tunnel, no void.
    const ring = new Array(n ** 3).fill(9);
    for (let y = 1; y < 4; y++) for (let x = 1; x < 4; x++) if (x !== 2 || y !== 2) ring[at(x, y, 2)] = 0;
    for (const connectivity of [6, 26] as const) {
      const bars = cubicalPersistence3d({ width: n, height: n, depth: n, data: ring }, { connectivity }).pairs;
      expect(bars.filter((p) => p.dim === 1).map((p) => [p.birth, p.death])).toEqual([[0, 9]]);
      expect(bars.filter((p) => p.dim === 2)).toEqual([]);
      expect(bars.filter((p) => p.dim === 0).map((p) => [p.birth, p.death])).toEqual([[0, Infinity]]);
    }
  });

  it("separates 6- and 26-connectivity on a diagonal", () => {
    // two low voxels touching only at a corner
    const data = [0, 9, 9, 9, 9, 9, 9, 0];
    const count = (connectivity: 6 | 26) =>
      cubicalPersistence3d({ width: 2, height: 2, depth: 2, data }, { connectivity }).pairs.filter((p) => p.dim === 0 && p.death === 9).length;
    expect(count(6)).toBe(1);
    expect(count(26)).toBe(0);
  });

  it("filters short bars and validates input", () => {
    const r = rng(9);
    const data = Array.from({ length: 6 * 6 * 6 }, () => r());
    const all = cubicalPersistence3d({ width: 6, height: 6, depth: 6, data });
    const long = cubicalPersistence3d({ width: 6, height: 6, depth: 6, data }, { minPersistence: 0.3 });
    expect(long.pairs).toEqual(all.pairs.filter((p) => p.death - p.birth > 0.3));
    expect(long.bars.length).toBe(long.pairs.length);
    expect(() => cubicalPersistence3d({ width: 2, height: 2, depth: 2, data: [1] })).toThrow(/expected/);
    expect(() => cubicalPersistence3d({ width: 1, height: 1, depth: 1, data: [NaN] })).toThrow(/finite/);
    expect(() => cubicalPersistence3d({ width: 1, height: 1, depth: 1, data: [0] }, { connectivity: 8 as never })).toThrow(/6 or 26/);
    expect(cubicalPersistence3d({ width: 0, height: 4, depth: 4, data: [] }).pairs).toEqual([]);
  });
});
