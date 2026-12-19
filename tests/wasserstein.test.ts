import { describe, expect, it } from "vitest";
import { cubicalPersistence, wasserstein, type Bar } from "../src/index.js";
import { rng } from "./helpers.js";

// The previous implementation, kept as an oracle: the dense (m + k) x (m + k) assignment,
// solved by Kuhn-Munkres with potentials. O(n^3).
function hungarian(cost: Float64Array, n: number): number {
  const u = new Float64Array(n + 1), v = new Float64Array(n + 1);
  const p = new Int32Array(n + 1), way = new Int32Array(n + 1);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(n + 1).fill(Infinity);
    const used = new Uint8Array(n + 1);
    do {
      used[j0] = 1;
      const i0 = p[j0];
      let delta = Infinity, j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = cost[(i0 - 1) * n + (j - 1)] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  let total = 0;
  for (let j = 1; j <= n; j++) total += cost[(p[j] - 1) * n + (j - 1)];
  return total;
}
const linf = (a: Bar, b: Bar) => Math.max(Math.abs(a.birth - b.birth), Math.abs(a.death - b.death));
const half = (a: Bar) => (a.death - a.birth) / 2;
function denseWasserstein(A: Bar[], B: Bar[], p: number): number {
  const m = A.length, k = B.length, n = m + k;
  if (n === 0) return 0;
  const cost = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      let c = 0;
      if (i < m && j < k) c = linf(A[i], B[j]) ** p;
      else if (i < m) c = half(A[i]) ** p;
      else if (j < k) c = half(B[j]) ** p;
      cost[i * n + j] = c;
    }
  }
  return hungarian(cost, n) ** (1 / p);
}

const diagram = (r: () => number, n: number, grid = 0): Bar[] =>
  Array.from({ length: n }, () => {
    const pick = () => (grid ? Math.floor(r() * grid) : r());
    const b = pick();
    return { birth: b, death: b + pick() };
  });
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));

describe("wasserstein (sparse shortest augmenting paths)", () => {
  it("equals the dense Hungarian oracle on random diagrams, p = 1, 2, 3", () => {
    let cases = 0;
    for (let seed = 1; seed <= 50; seed++) {
      const r = rng(seed);
      for (const grid of [0, 3, 8]) {
        const A = diagram(r, Math.floor(r() * 25), grid);
        const B = diagram(r, Math.floor(r() * 25), grid);
        for (const p of [1, 2, 3]) {
          const got = wasserstein(A, B, p), want = denseWasserstein(A, B, p);
          if (!close(got, want)) throw new Error(`seed ${seed} grid ${grid} p ${p}: ${got} vs oracle ${want}`);
          cases++;
        }
      }
    }
    expect(cases).toBe(450);
  });

  it("equals the oracle on clustered diagrams, where long augmenting paths are needed", () => {
    const r = rng(31);
    for (let seed = 0; seed < 20; seed++) {
      // two crowded clusters plus a few far points: rows must take columns from each other
      const cluster = (n: number, b0: number, d0: number, w: number): Bar[] =>
        Array.from({ length: n }, () => {
          const b = b0 + w * r();
          return { birth: b, death: Math.max(b, d0 + w * r()) };
        });
      const A = [...cluster(30, 0, 2, 0.4), ...cluster(10, 3, 9, 1), ...cluster(3, 1, 1.05, 0.02)];
      const B = [...cluster(26, 0.1, 2.1, 0.4), ...cluster(14, 3, 9, 1)];
      for (const p of [1, 2]) {
        const got = wasserstein(A, B, p), want = denseWasserstein(A, B, p);
        if (!close(got, want)) throw new Error(`seed ${seed} p ${p}: ${got} vs oracle ${want}`);
      }
    }
  });

  it("handles empty, identical, zero-length and essential bars", () => {
    const A = [{ birth: 0, death: 2 }, { birth: 1, death: 1 }, { birth: 0, death: Infinity }];
    expect(wasserstein(A, A)).toBe(0);
    expect(wasserstein([], [])).toBe(0);
    expect(wasserstein([{ birth: 0, death: 2 }], [])).toBe(1);
    expect(wasserstein([{ birth: 0, death: 4 }], [{ birth: 1, death: 4 }], 1)).toBe(1);
    expect(wasserstein([{ birth: 0, death: Infinity }], [])).toBe(Infinity);
    expect(wasserstein([{ birth: 0, death: Infinity }], [{ birth: 3, death: Infinity }], 1)).toBe(3);
  });

  it("never silently identifies unequal diagrams when powers underflow", () => {
    const wide = { birth: 0, death: 1e150 };
    const short = { birth: 0, death: 1e-20 };
    expect(() => wasserstein([{ birth: 0, death: 4 }], [{ birth: 0.01, death: 4 }], 2000))
      .toThrow(/underflow/);
    expect(() => wasserstein([wide, short], [wide], 2)).toThrow(/underflow/);
    expect(() => wasserstein([{ birth: 0, death: Number.MIN_VALUE }], [], 2))
      .toThrow(/underflow/);
    expect(wasserstein([wide, short], [short, wide, { birth: 2, death: 2 }], 2000)).toBe(0);
  });

  it("compares image diagrams of hundreds of bars quickly", () => {
    const img = (seed: number, size: number) => {
      const r = rng(seed);
      return { width: size, height: size, data: Array.from({ length: size * size }, (_, i) => Math.sin(i / 97) + 0.3 * r()) };
    };
    const h0 = (seed: number) => cubicalPersistence(img(seed, 100)).pairs.filter((p) => p.dim === 0 && Number.isFinite(p.death));
    const A = h0(1), B = h0(2);
    expect(Math.min(A.length, B.length)).toBeGreaterThan(600);
    const started = performance.now();
    const d = wasserstein(A, B, 2);
    expect(performance.now() - started).toBeLessThan(3000);
    expect(d).toBeGreaterThan(0);
  }, 60000);
});
