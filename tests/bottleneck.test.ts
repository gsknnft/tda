import { describe, expect, it } from "vitest";
import { bottleneck, cubicalPersistence, type Bar } from "../src/index.js";
import { rng } from "./helpers.js";

// The previous implementation, kept as an oracle: every candidate value, Kuhn matching on the
// dense bipartite graph. O(n^3 log n), fine for small diagrams.
const linf = (a: Bar, b: Bar) => Math.max(Math.abs(a.birth - b.birth), Math.abs(a.death - b.death));
const half = (a: Bar) => (a.death - a.birth) / 2;
function matchable(A: Bar[], B: Bar[], delta: number): boolean {
  const m = A.length, k = B.length, n = m + k;
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < k; j++) if (linf(A[i], B[j]) <= delta) adj[i].push(j);
    if (half(A[i]) <= delta) for (let l = 0; l < m; l++) adj[i].push(k + l);
  }
  for (let r = 0; r < k; r++) {
    for (let j = 0; j < k; j++) if (half(B[j]) <= delta) adj[m + r].push(j);
    for (let l = 0; l < m; l++) adj[m + r].push(k + l);
  }
  const matchCol = new Int32Array(n).fill(-1);
  for (let row = 0; row < n; row++) {
    const seen = new Uint8Array(n);
    const augment = (r: number): boolean => {
      for (const c of adj[r]) {
        if (seen[c]) continue;
        seen[c] = 1;
        if (matchCol[c] === -1 || augment(matchCol[c])) { matchCol[c] = r; return true; }
      }
      return false;
    };
    if (!augment(row)) return false;
  }
  return true;
}
function bruteBottleneck(A: Bar[], B: Bar[]): number {
  const c = new Set<number>([0]);
  for (const x of A) { c.add(half(x)); for (const y of B) c.add(linf(x, y)); }
  for (const y of B) c.add(half(y));
  const sorted = [...c].sort((x, y) => x - y);
  let lo = 0, hi = sorted.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (matchable(A, B, sorted[mid])) hi = mid;
    else lo = mid + 1;
  }
  return sorted[lo];
}

const diagram = (r: () => number, n: number, grid = 0): Bar[] =>
  Array.from({ length: n }, () => {
    const pick = () => (grid ? Math.floor(r() * grid) : r());
    const b = pick();
    return { birth: b, death: b + pick() };
  });

describe("bottleneck (Hopcroft-Karp + geometric search)", () => {
  it("equals the brute-force oracle exactly on random diagrams", () => {
    let cases = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const r = rng(seed);
      for (const grid of [0, 3, 6]) {
        const A = diagram(r, Math.floor(r() * 14), grid);
        const B = diagram(r, Math.floor(r() * 14), grid);
        expect(bottleneck(A, B), `seed ${seed} grid ${grid}`).toBe(bruteBottleneck(A, B));
        cases++;
      }
    }
    expect(cases).toBe(180);
  });

  it("equals the oracle on larger clustered diagrams", () => {
    // Clusters make the nearest-neighbour lower bound and the k-d tree work for their living.
    const r = rng(404);
    for (let seed = 0; seed < 12; seed++) {
      const cluster = (n: number, cb: number, cd: number, w: number): Bar[] =>
        Array.from({ length: n }, () => {
          const b = cb + w * (2 * r() - 1);
          return { birth: b, death: Math.max(b, cd + w * (2 * r() - 1)) };
        });
      const A = [...cluster(20, 0, 1, 0.05), ...cluster(10, 5, 6, 0.3), ...cluster(4, 2, 9, 0.01)];
      const B = [...cluster(18, 0, 1, 0.05), ...cluster(12, 5, 6, 0.3), ...cluster(4, 2, 9, 0.01)];
      expect(bottleneck(A, B), `seed ${seed}`).toBe(bruteBottleneck(A, B));
    }
  });

  it("handles identical, empty, duplicate and zero-length diagrams", () => {
    const A = [{ birth: 0, death: 2 }, { birth: 0, death: 2 }, { birth: 1, death: 1 }];
    expect(bottleneck(A, A)).toBe(0);
    expect(bottleneck([], [])).toBe(0);
    expect(bottleneck(A, [])).toBe(1);
    expect(bottleneck([], [{ birth: 0, death: 0 }])).toBe(0);
    expect(bottleneck([{ birth: 0, death: 4 }], [{ birth: 1, death: 4 }])).toBe(1);
    expect(bottleneck([{ birth: 0, death: 4 }], [{ birth: 0, death: 0.5 }])).toBe(2);
  });

  it("obeys stability on thousands of bars: shifting every endpoint by <= d moves it <= d", () => {
    const r = rng(77);
    const A = diagram(r, 3000);
    for (const d of [0.001, 0.01, 0.1]) {
      const B = A.map(({ birth, death }) => {
        const b = birth + d * (2 * r() - 1);
        return { birth: b, death: Math.max(b, death + d * (2 * r() - 1)) };
      });
      expect(bottleneck(A, B)).toBeLessThanOrEqual(d * (1 + 1e-12));
    }
  });

  it("compares two image diagrams of ~10,000 bars each in seconds", () => {
    const size = 300;
    const img = (seed: number) => {
      const r = rng(seed);
      return { width: size, height: size, data: Array.from({ length: size * size }, (_, i) => Math.sin(i / 97) + 0.3 * r()) };
    };
    const h0 = (seed: number) => cubicalPersistence(img(seed)).pairs.filter((p) => p.dim === 0 && Number.isFinite(p.death));
    const A = h0(1), B = h0(2);
    expect(Math.min(A.length, B.length)).toBeGreaterThan(9000);
    const started = performance.now();
    const d = bottleneck(A, B);
    expect(performance.now() - started).toBeLessThan(10000);
    expect(d).toBeGreaterThan(0);
    expect(d).toBeLessThanOrEqual(Math.max(...[...A, ...B].map(half)));
  }, 60000);
});
